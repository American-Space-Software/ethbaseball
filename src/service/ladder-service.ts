import { Team, TeamRating, Game, League, Season, TeamLeagueSeason, PlayerLeagueSeason, Player, Universe, GameHitResult, GamePitchResult, TeamQueueMatchup } from "../repository/dtos.js"
import { inject, injectable } from "inversify"
import { SchemaService } from "./data/schema-service.js"

import { PlayerService } from "./data/player-service.js"

import { GameService } from "./data/game-service.js"

import {  MINIMUM_PLAYER_POOL, Rating, ContractType, TeamSeasonId, DIAMONDS_PER_DAY, RewardPerTeam, OffChainEventSource, PLAYER_LEAGUE_AVERAGE_RATING, GLICKO_SETTINGS, PLAYER_RETIREMENT_AGE, FinanceSeason, WIN_EXPECTANCY_CHART, DEFAULT_PLAYER_STARTING_AGE, Lineup, DEFAULT_MAX_PITCH_COUNT, NotificationEntityType, NotificationEventType, NotificationChannel, NotificationStatus } from "./enums.js"

import { TeamService } from "./data/team-service.js"

import dayjs from "dayjs"

import glicko2 from "glicko2"
import { LeagueService } from "./data/league-service.js"

import { SeasonService } from "./data/season-service.js"

import { FinanceService } from "./finance-service.js"

import { TeamLeagueSeasonService } from "./data/team-league-season-service.js"
import { PlayerLeagueSeasonService } from "./data/player-league-season-service.js"

import { v4 as uuidv4 } from 'uuid';

import { SeedService } from "./data/seed-service.js"
import { UniverseRepository } from "../repository/universe-repository.js"
import { StatService } from "./stat-service.js"
import { faker } from '@faker-js/faker'
import { OffchainEventService } from "./data/offchain-event-service.js"
import { GameHitResultRepository } from "../repository/game-hit-result-repository.js"
import { GamePitchResultRepository } from "../repository/game-pitch-result-repository.js"
import { ethers } from "ethers"
import { TeamQueueService } from "./data/team-queue-service.js"

import { GamePlayer, HitResultCount, PitchResultCount, Position, Rolls, RotationPitcher, Player as SimPlayer, Lineup as SimLineup, PitchingRoleType }  from 'baseball-sim-engine';
import { SimSharedService, WPAReward } from "./shared/sim-shared-service.js"
import { PlayerSharedService } from "./shared/player-shared-service.js"
import { NotificationService } from "./data/notification-service.js"
import { NotificationRepository } from "../repository/notification-repository.js"


@injectable()
class LadderService {

    @inject(SchemaService)
    private schemaService:SchemaService

    @inject("UniverseRepository")
    private universeRepository: UniverseRepository

    @inject("GameHitResultRepository")
    private gameHitResultRepository:GameHitResultRepository

    @inject("GamePitchResultRepository")
    private gamePitchResultRepository:GamePitchResultRepository

    @inject("NotificationRepository")
    private notificationsRepository:NotificationRepository //just need to get around a circular dependency issue. not great.

    constructor(
        private playerService:PlayerService,
        private teamService:TeamService,
        private gameService:GameService,
        private leagueService:LeagueService,
        private seasonService:SeasonService,
        private teamLeagueSeasonService:TeamLeagueSeasonService,
        private playerLeagueSeasonService:PlayerLeagueSeasonService,
        private seedService:SeedService,
        private financeService:FinanceService,
        private statService:StatService,
        private offchainEventService:OffchainEventService,
        private teamQueueService:TeamQueueService,
        private simSharedService:SimSharedService,
        private playerSharedService:PlayerSharedService
    ) {}


    runGameRunner(universeId:string) : { allGameIds: string[], startedGameIds: string[]} {

        let allGameIds:string[] = []
        let startedGameIds:string[] = []

        this.schemaService.transaction(() => {

            let rng = this.seedService.getRNG()

            let universe:Universe = this.universeRepository.get(universeId)

            if (!universe?.currentDate) return

            if (!this.isDateBeforeOrEqualToToday(new Date(universe.currentDate))) return

            let leagues:League[] = this.leagueService.listByRankAsc()
            let season:Season = this.seasonService.getByDate(new Date(universe.currentDate))

            if (!season) {
                
                let mostRecentSeason:Season = this.seasonService.getMostRecent()

                if (mostRecentSeason.isComplete) {
                    throw new Error("Season is complete but no new season has been created. Something went wrong.")
                }

                console.time(`Finishing season...`)
                this.finishSeason(mostRecentSeason, leagues)
                console.timeEnd(`Finishing season...`)

                // startDay() / finishSeason() may move us into a new season
                season = this.seasonService.getByDate(new Date(universe.currentDate))

            }


            const shouldStartDay = this.shouldStartDay(universe)

            if (shouldStartDay) {
                this.startDay(universe)
            }

            let logDate = dayjs(universe.currentDate).format("YYYY/MM/DD")
            console.time(`Running game runner (${logDate})...`)

            //Start games
            for (let league of leagues) {
                startedGameIds.push(...this.startGames(new Date(universe.currentDate), league, season, rng))
            }
            
            // Play games
            allGameIds.push(...this.processGames(leagues, new Date(universe.currentDate), false, rng))

            console.timeEnd(`Running game runner (${logDate})...`)

        })

        return {
            allGameIds: allGameIds,
            startedGameIds: startedGameIds
        }

    }

    private startDay(universe: Universe) {

        universe.currentDate = dayjs.utc(universe.currentDate).add(1, "day").toISOString()        
        this.universeRepository.put(universe)

        const newDay = dayjs(universe.currentDate).format("YYYY-MM-DD")
        console.log(`Started day ${newDay} `)


    }

    private shouldStartDay(universe: Universe): boolean {

        const nowEt = dayjs().tz("America/New_York")
        const todayEt = nowEt.startOf("day")

        const currentDateEt = dayjs(universe.currentDate).tz("America/New_York").startOf("day")
       
        if (currentDateEt.isBefore(todayEt, "day")) return true

        const nextDay = currentDateEt.add(1, "day").format("YYYY-MM-DD")
        const startTimeEt = dayjs.tz(`${nextDay} 09:30`, "America/New_York")

        return nowEt.isSame(startTimeEt) || nowEt.isAfter(startTimeEt)

    }

    private distributeRewards(rewardsPerTeam:RewardPerTeam[], rewardTeams:Team[], rewardTlss:TeamLeagueSeason[], season:Season, source:OffChainEventSource, offChainEventTransactionId:string) {
        
        //Distribute rewards and save.
        for (let team of rewardTeams) {

            let reward = rewardsPerTeam.find( r => r._id == team._id)

            if (reward) {

                let tls = rewardTlss.find( t => t.teamId == team._id)
                let rewardTotal = ethers.parseUnits(reward.amount.toString(), 'ether')

                this.distributeReward(team, tls, season, rewardTotal, source, offChainEventTransactionId )
            
            }

        }

    }

    private distributeReward(team:Team, tls:TeamLeagueSeason, season:Season, rewardAmount:bigint, source:OffChainEventSource, offChainEventTransactionId:string) {

        this.offchainEventService.createTeamMintEvent(team._id, rewardAmount.toString(), source, offChainEventTransactionId )

        //Calculate my season rewards
        let seasonRewards = this.offchainEventService.getRewardsForTeamSeason(ContractType.DIAMONDS, team, season)
        let diamondBalance = this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)

        tls.financeSeason.revenue.seasonToDate.total = BigInt(seasonRewards).toString()
        tls.financeSeason.diamondBalance = BigInt(diamondBalance).toString()

    }

    private isDateBeforeOrEqualToToday(date: Date): boolean {

        const compare = new Date(date)
        const now = new Date()

        const compareUTC = Date.UTC(
            compare.getUTCFullYear(),
            compare.getUTCMonth(),
            compare.getUTCDate()
        )

        const todayUTC = Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth(),
            now.getUTCDate()
        )

        return compareUTC <= todayUTC
    }

    processGames(leagues:League[], date:Date, completeGames:boolean, rng) : string[] {

        let allGameIds:string[] = []

        for (let league of leagues) {
            
            let gameIds:string[] = this.gameService.getUnfinishedByLeagueIds(league)
            if (gameIds.length == 0) continue            

            allGameIds.push(...gameIds)

            console.time(`Processing ${dayjs(date).format("YYYY/MM/DD")} and league #${league.rank} (${gameIds.length} games)`)
            
            let inProgressGames:Game[] = this.gameService.getByIds(gameIds)

            for (let game of inProgressGames) {
                this.processGame(game, rng, completeGames)
            }

            console.timeEnd(`Processing ${dayjs(date).format("YYYY/MM/DD")} and league #${league.rank} (${gameIds.length} games)`)

        }

        return allGameIds

    }

    processGame(game:Game, rng, completeGame:boolean) {

        this.gameService.incrementGame(game, completeGame, rng)

        if (game.isComplete == true && game.isFinished == false) {
            this.finishGame(game)
        }

        this.gameService.put(game)
        
    }

    private startGames(currentDate:Date, league:League, season:Season, rng) : string[] {

        let gameIds:string[] = []

        let pairs:TeamQueueMatchup[] =  this.teamQueueService.processQueuePairs(league)

        for (let pair of pairs) {

            //Get team1 deets
            let team1 = this.teamService.get(pair.team1.teamId)
            let team1Bundle = this.getTeamBundle(team1, season)
            
            //Get team2
            let team2 = this.teamService.get(pair.team2.teamId)
            let team2Bundle = this.getTeamBundle(team2, season)

            const [home, away] = Rolls.getRoll(rng, 0, 1) === 0 ? [team1Bundle, team2Bundle] : [team2Bundle, team1Bundle]


            //Clear teams from queue
            this.teamQueueService.dequeueTeam(team1)
            this.teamQueueService.dequeueTeam(team2)


            //Calculate and distribute rewards
            const baseReward = Number(league.baseDiamondReward)

            const team1GapDown = Math.max(0, pair.team1.teamRating - pair.team2.teamRating)
            const team2GapDown = Math.max(0, pair.team2.teamRating - pair.team1.teamRating)

            const team1RewardAmount = pair.rewardAsCloseMatchup ? baseReward : this.teamService.calculateProjectedReward(baseReward, team1GapDown)
            const team2RewardAmount = pair.rewardAsCloseMatchup  ? baseReward : this.teamService.calculateProjectedReward(baseReward, team2GapDown)

            //Create game
            let game:Game = this.createGame(home, away, league, season, currentDate)

            //Set finances for each team so we can access it when the game finishes.
            if (game.away._id == team1._id) {
                game.away.finances.totalRevenue = team1RewardAmount.toString()
                game.home.finances.totalRevenue = team2RewardAmount.toString()
            } else {
                game.home.finances.totalRevenue = team1RewardAmount.toString()
                game.away.finances.totalRevenue = team2RewardAmount.toString()
            }

            this.gameService.put(game)


            this.notificationsRepository.create({
                entityType: NotificationEntityType.GAME,
                entityId: game._id,
                eventType: NotificationEventType.GAME_STARTED,
                channel: NotificationChannel.DISCORD,
                status: NotificationStatus.PENDING,
                attempts: 0,
                lastError: null,
                processedAt: null,
                lastAttemptedAt: null
            })


            this.teamLeagueSeasonService.put(team1Bundle.tls)
            this.teamLeagueSeasonService.put(team2Bundle.tls)

            gameIds.push(game._id)

        }

        return gameIds
    }

    private createGame( homeBundle: TeamBundle, awayBundle:TeamBundle, league: League, season: Season, date: Date) {

        const game: Game = this.gameService.scheduleGame({
            league,
            season,
            awayTLS: awayBundle.tlsPlain,
            homeTLS: homeBundle.tlsPlain,
            startDate: date,
        })

        const playerIds = []
            .concat(awayBundle.plss.map(pls => pls.playerId))
            .concat(homeBundle.plss.map(pls => pls.playerId))

        const players: Player[] = this.playerService.getByIds(playerIds)

        this.gameService.createGamePlayers(game, playerIds)


        const getTeamOptions = (teamBundle:TeamBundle) => {

            return {

                logoId: teamBundle.tls.logoId,
                owner: {
                    _id: teamBundle.team.userId,
                },
                finances: {},
                cityName: teamBundle.tls?.city?.name,

                seasonRating: {
                    before:teamBundle.team.seasonRating.rating
                },
            
                longTermRating: {
                    before:teamBundle.team.longTermRating.rating
                },
            
                overallRecord: {
                    before:teamBundle.tls.overallRecord
                }           
            }
        }


        const awayPlayers = awayBundle.plss.map(pls => pls.player).map(player => this.translatePlayerToSimPlayer(player))
        const homePlayers = homeBundle.plss.map(pls => pls.player).map(player => this.translatePlayerToSimPlayer(player))

        const awayLineup = this.translateLineupToSimLineup(awayBundle.tls.lineups[0], awayBundle.startingPitcher) 
        const homeLineup = this.translateLineupToSimLineup(homeBundle.tls.lineups[0], homeBundle.startingPitcher) 

        const useDH = false

        this.simSharedService.startGame({

            game,

            awayPlayers: awayPlayers,
            homePlayers: homePlayers,

            away: awayBundle.team,
            awayTeamOptions: getTeamOptions(awayBundle),
            awayLineup: awayLineup,
            awayAvailablePitchers: awayBundle.tls.lineups[0].availablePitchers,

            home: homeBundle.team,
            homeTeamOptions: getTeamOptions(homeBundle),
            homeLineup: homeLineup,
            homeAvailablePitchers: homeBundle.tls.lineups[0].availablePitchers,

            awayStartingPitcher: awayBundle.startingPitcher,
            homeStartingPitcher: homeBundle.startingPitcher,

            pitchEnvironmentTarget: league.pitchEnvironmentTarget,

            useDH: useDH,

            date

        })

        this.gameService.put(game)

        homeBundle.team.lastGamePlayed = date.toISOString()
        awayBundle.team.lastGamePlayed = date.toISOString()

        this.teamService.put(homeBundle.team)
        this.teamService.put(awayBundle.team)

        for (const player of players) {
            player.lastGamePlayed = game.startDate
        }

        const homePitcher = players.find(p => p._id === homeBundle.startingPitcher._id) as Player
        homePitcher.lastGamePitched = date.toISOString()

        const awayPitcher = players.find(p => p._id === awayBundle.startingPitcher._id) as Player
        awayPitcher.lastGamePitched = date.toISOString()

        this.playerService.updateGameFields(players)

        return game
    }

    private translateLineupToSimLineup(lineup:Lineup, startingPitcher:RotationPitcher) : SimLineup {

        let order = JSON.parse(JSON.stringify(lineup.order))

        order.find(o => o.position === Position.PITCHER)._id = startingPitcher._id

        return {
            order: order,
            valid: lineup.valid
        }

    }

    private translatePlayerToSimPlayer(player: Player) : SimPlayer {

        return {
            _id: player._id,
            tokenId: player.tokenId,
            transactionHash: player.transactionHash,

            firstName: player.firstName,
            lastName: player.lastName,

            fullName: player.fullName,
            displayName: player.displayName,

            primaryPosition: player.primaryPosition,
            zodiacSign: player.zodiacSign,

            throws: player.throws,
            hits: player.hits,

            isRetired: player.isRetired,

            stamina: player.stamina,
            maxPitchCount: player.maxPitchCount,
            overallRating: player.overallRating,

            pitchRatings: JSON.parse(JSON.stringify(player.pitchRatings)),
            hittingRatings: JSON.parse(JSON.stringify(player.hittingRatings)),

            age: player.age,

            lastGamePitched: player.lastGamePitched,
            lastGamePlayed: player.lastGamePlayed,
            lastTeamChange: player.lastTeamChange,

            lastUpdated: player.lastUpdated,
            dateCreated: player.dateCreated
        } 
    }


    private getTeamBundle( theTeam: Team, season: Season) : TeamBundle {

        const tls: TeamLeagueSeason = this.teamLeagueSeasonService.getByTeamSeason(theTeam, season)

        const tlsPlain: TeamLeagueSeason = tls

        const plss: PlayerLeagueSeason[] = this.playerLeagueSeasonService.getMostRecentByTeamSeason(theTeam, season)

        const plssPlain = plss.map(pls => pls)

        const startingPitcher: RotationPitcher = this.teamService.getStartingPitcherFromPLS( tls.lineups[0].rotation, plssPlain )

        return {
            team: theTeam,
            tls,
            tlsPlain,
            plss,
            plssPlain,
            startingPitcher
        }
    }




    finishGame(game:Game) {

        let season:Season = this.seasonService.get(game.seasonId)
        
        let away:Team = this.teamService.get(game.away._id)
        let home:Team = this.teamService.get(game.home._id)

        let awayTLS:TeamLeagueSeason = this.teamLeagueSeasonService.getByTeamSeason(away, season)
        let homeTLS:TeamLeagueSeason = this.teamLeagueSeasonService.getByTeamSeason(home, season)

        let players:Player[] = []
        let plss:PlayerLeagueSeason[] = []

        for (let team of [game.home, game.away]) {

            let teamPlayers = this.playerService.getByIds( team.players.map( p => p._id) )
            let t = [home, away].find( t => t._id == team._id)
            
            players.push(...teamPlayers)
            plss.push(...this.playerLeagueSeasonService.getMostRecentByPlayersTeamSeason(teamPlayers, t,  season))

        }

        this.simSharedService.finishGame(game)


        //WPA rewards
        let rewards:WPAReward[] = this.simSharedService.generateWPA(game)

        let gamePlayers:GamePlayer[] = [].concat(game.away.players).concat(game.home.players)

        for (let gamePlayer of gamePlayers) {

            let hittingRewards = rewards.find(r => r.hitting == true && r.playerId == gamePlayer._id)
            let pitchingRewards = rewards.find(r => r.hitting == false && r.playerId == gamePlayer._id)

            gamePlayer.hitResult.wpa = hittingRewards?.reward || 0
            gamePlayer.pitchResult.wpa = pitchingRewards?.reward || 0
            
        }



        this.gameService.put(game)

        //Update results for players
        let ghr:GameHitResult[] = []
        let gpr:GamePitchResult[] = []

        for (let gp of [].concat(game.home.players).concat(game.away.players)) {
            ghr.push(this.gameService.createHitResult(game, gp))
            gpr.push(this.gameService.createPitchResult(game, gp))
        }

        this.gameHitResultRepository.updateGameHitResults(ghr)
        this.gamePitchResultRepository.updateGamePitchResults(gpr)
        
        if (game.seasonId != undefined) {
            this.finishSeasonGame(away, awayTLS, home, homeTLS, season, game, players, plss, ghr, gpr)
        } else {
            this.finishNonSeasonGame(away, home, game)
        }

    }


    private finishSeasonGame(away: Team, awayTLS: TeamLeagueSeason, home: Team, homeTLS: TeamLeagueSeason, season: Season, game: Game, players: Player[], plss: PlayerLeagueSeason[], ghr: GameHitResult[], gpr: GamePitchResult[]) {

        //Update team record.
        let homeRecord = this.teamService.updateSeasonRecord(home, season, homeTLS)
        let awayRecord = this.teamService.updateSeasonRecord(away, season, awayTLS)

        game.home.overallRecord.after = JSON.parse(JSON.stringify(homeRecord))
        game.away.overallRecord.after = JSON.parse(JSON.stringify(awayRecord))

        //Distribute rewards to teams.
        const txId = uuidv4()

        this.distributeReward(away, awayTLS, season, BigInt(game.away.finances.totalRevenue), { type: "reward", rewardType: "game", fromDate: new Date(game.gameDate), fromGameId: game._id }, txId)
        this.distributeReward(home, homeTLS, season, BigInt(game.home.finances.totalRevenue), { type: "reward", rewardType: "game", fromDate: new Date(game.gameDate), fromGameId: game._id }, txId)

        //Spend development budget
        const awayDevelopmentExpense = this.teamService.getDevelopmentExpenseForReward(away, BigInt(game.away.finances.totalRevenue))
        const homeDevelopmentExpense = this.teamService.getDevelopmentExpenseForReward(home, BigInt(game.home.finances.totalRevenue))

        this.offchainEventService.createTeamBurnEventWithSource(away._id, awayDevelopmentExpense.toString(), txId, { fromGameId: game._id, type: "playerDevelopment" })
        this.offchainEventService.createTeamBurnEventWithSource(home._id, homeDevelopmentExpense.toString(), txId, { fromGameId: game._id, type: "playerDevelopment" })

        const awayDevelopmentXpMultiplier = this.teamService.getDevelopmentXpMultiplier(away)
        const homeDevelopmentXpMultiplier = this.teamService.getDevelopmentXpMultiplier(home)

        const hitResultByPlayerId = new Map(ghr.map(r => [r.playerId, r]))
        const pitchResultByPlayerId = new Map(gpr.map(r => [r.playerId, r]))

        //Update the player's season and career stats
        const playerIds = players.map(p => p._id)

        const careerHitRows = this.gameHitResultRepository.getPlayersCareerHitResults(playerIds)
        const seasonHitRows = this.gameHitResultRepository.getPlayersSeasonHitResults(playerIds, season._id)

        const careerPitchRows = this.gamePitchResultRepository.getPlayersCareerPitchResults(playerIds)
        const seasonPitchRows = this.gamePitchResultRepository.getPlayersSeasonPitchResults(playerIds, season._id)

        const careerHitByPlayerId = new Map((careerHitRows as any).map(r => [r.playerId, r]))
        const seasonHitByPlayerId = new Map((seasonHitRows as any).map(r => [r.playerId, r]))

        const careerPitchByPlayerId = new Map((careerPitchRows as any).map(r => [r.playerId, r]))
        const seasonPitchByPlayerId = new Map((seasonPitchRows as any).map(r => [r.playerId, r]))

        const gamePlayers = [].concat(game.home.players).concat(game.away.players)

        for (const player of players) {

            let pls = plss.find(p => p.playerId == player._id)

            const careerHitResult: HitResultCount = careerHitByPlayerId.get(player._id) as HitResultCount
            const seasonHitResult: HitResultCount = seasonHitByPlayerId.get(player._id) as HitResultCount

            const careerPitchResult: PitchResultCount = careerPitchByPlayerId.get(player._id) as PitchResultCount
            const seasonPitchResult: PitchResultCount = seasonPitchByPlayerId.get(player._id) as PitchResultCount

            player.careerStats = {
                hitting: this.statService.hitResultToHitterStatLine(careerHitResult),
                pitching: this.statService.pitchResultToPitcherStatLine(careerPitchResult)
            }

            pls.stats = {
                hitting: this.statService.hitResultToHitterStatLine(seasonHitResult),
                pitching: this.statService.pitchResultToPitcherStatLine(seasonPitchResult)
            }

            let gamePlayer: GamePlayer = gamePlayers.find(gp => gp._id == player._id)

            let xpPercent = 0n

            if (player.primaryPosition == Position.PITCHER) {

                let pitchesThrown = gamePlayer.pitchResult?.pitches || 0
                let pitchingRole = this.gameService.getPitchingRole(game, gamePlayer)
                
                if (pitchesThrown > 0) {

                    if (pitchingRole == PitchingRoleType.STARTER) {

                        let maxPitchCount = player.maxPitchCount || DEFAULT_MAX_PITCH_COUNT

                        xpPercent = BigInt(
                            Math.min(
                                100,
                                Math.round((pitchesThrown / maxPitchCount) * 100)
                            )
                        )

                    } else {

                        let maxPitchCount = player.maxPitchCount || 30

                        xpPercent = BigInt(
                            Math.max(
                                5,
                                Math.round((pitchesThrown / maxPitchCount) * 20)
                            )
                        )

                    }

                } else if (pitchingRole != PitchingRoleType.STARTER) {

                    xpPercent = 5n

                }

            } else {

                xpPercent = gamePlayer.hitResult.pa > 0 ? 100n : 50n

            }

            if (xpPercent > 0n) {

                //Update overall rating.
                const positiveGame = player.primaryPosition == Position.PITCHER ? pitchResultByPlayerId.get(player._id).wpa > 0 : hitResultByPlayerId.get(player._id).wpa > 0

                //Calculate the base level of XP for this player.
                let gameExperience: bigint = this.playerService.getExperiencePerGame(positiveGame, player.primaryPosition == Position.PITCHER)

                gameExperience = gameExperience * xpPercent / 100n

                //Modify XP by their age-based learning modifier. Aka old players learn slow.
                const learningModifier = this.playerService.getAgeLearningModifier(player.age)
                const scaledModifier = Math.round(learningModifier * 100)
                gameExperience = gameExperience * BigInt(scaledModifier) / 100n

                //Modify by the team's budget spend on development.
                const teamDevelopmentXpMultiplier = pls.teamId == away._id ? awayDevelopmentXpMultiplier : homeDevelopmentXpMultiplier
                gameExperience = gameExperience * teamDevelopmentXpMultiplier / 100n

                this.offchainEventService.createPlayerExperienceEvent(pls.teamId, player._id, gameExperience.toString(), { fromGameId: game._id }, txId)

                player.totalExperience = this.offchainEventService.getBalanceByPlayerIdAndContractType(ContractType.EXPERIENCE, player._id)

                player.potentialOverallRating = this.playerService.experienceToOverallRating(BigInt(player.totalExperience))

                this.playerService.updateHittingPitchingRatings(player)

                pls.overallRating = player.overallRating
                pls.hittingRatings = player.hittingRatings
                pls.pitchRatings = player.pitchRatings

                pls.potentialOverallRating = player.potentialOverallRating
                pls.potentialHittingRatings = player.potentialHittingRatings
                pls.potentialPitchRatings = player.potentialPitchRatings

            }

            //Adjust stamina
            this.adjustPitcherStamina(game, gamePlayer, player)

        }


        this.playerLeagueSeasonService.updateGameFields(plss)
        this.playerService.updateGameFields(players)

        let teams = [away, home]
        let tlss = [awayTLS, homeTLS]

        this.updateTeamRankings(teams, tlss, game)

        for (let team of teams) {
            this.teamService.put(team)
        }

        for (let tls of tlss) {
            this.teamLeagueSeasonService.put(tls)
        }

        game.home.seasonRating.after = home.seasonRating.rating
        game.away.seasonRating.after = away.seasonRating.rating

        game.home.longTermRating.after = home.longTermRating.rating
        game.away.longTermRating.after = away.longTermRating.rating

        this.notificationsRepository.create({
            entityType: NotificationEntityType.GAME,
            entityId: game._id,
            eventType: NotificationEventType.GAME_FINISHED,
            channel: NotificationChannel.DISCORD,
            status: NotificationStatus.PENDING,
            attempts: 0,
            lastError: null,
            processedAt: null,
            lastAttemptedAt: null
        })

    }

    public adjustPitcherStamina(game: Game, gamePlayer: GamePlayer, player: Player) {

        if (player.primaryPosition != Position.PITCHER) {
            return
        }

        let role = this.gameService.getPitchingRole(game, gamePlayer)

        let targetMaxPitchCount = role == PitchingRoleType.STARTER
            ? DEFAULT_MAX_PITCH_COUNT
            : this.playerService.getMaxPitchCountForBullpenRole(role)

        let recovery = role == PitchingRoleType.STARTER ? 0.2 : 0.33

        let pitchesThrown = gamePlayer.pitchResult?.pitches ?? 0
        let currentMaxPitchCount = player.maxPitchCount ?? DEFAULT_MAX_PITCH_COUNT

        if (pitchesThrown > 0) {

            player.stamina = Math.max(0, (currentMaxPitchCount - pitchesThrown) / currentMaxPitchCount)

            if (pitchesThrown >= currentMaxPitchCount && currentMaxPitchCount < targetMaxPitchCount) {
                player.maxPitchCount = Math.min(targetMaxPitchCount, currentMaxPitchCount + 10)
            }

        } else {
            player.stamina = Math.min(1, player.stamina + recovery)
        }

        player.stamina = Number(player.stamina.toFixed(2))

    }

    private finishNonSeasonGame(away:Team, home:Team,game:Game) {

        //Distribute 1 to teams.
        const txId = uuidv4()

        this.offchainEventService.createTeamMintEvent(away._id, ethers.parseUnits("1", "ether").toString(), { type: "reward", rewardType: "exhibition", fromDate: new Date(game.gameDate), fromGameId: game._id  }, txId )
        this.offchainEventService.createTeamMintEvent(home._id, ethers.parseUnits("1", "ether").toString(), { type: "reward", rewardType: "exhibition", fromDate: new Date(game.gameDate), fromGameId: game._id  }, txId )

        game.home.seasonRating.after = home.seasonRating.rating
        game.away.seasonRating.after = away.seasonRating.rating

        game.home.longTermRating.after = home.longTermRating.rating
        game.away.longTermRating.after = away.longTermRating.rating        

    }

    buildNextSeasonLeagueStructure(season: Season, leagues: League[], teamsToMove: number): { structure: { league: League, teamInfo: { cityId: string, teamId: string, previousRank: number, previousLeagueId: string }[] }[], promotionRelegationLog: { _id: string, rank: number, previousRank: number }[] } {

        let sortedLeagues = [...leagues].sort((a, b) => a.rank - b.rank)

        for (let i = 1; i < sortedLeagues.length; i++) {
            if (sortedLeagues[i].rank != sortedLeagues[i - 1].rank + 1) {
                throw new Error("League ranks must be contiguous.")
            }
        }

        let allTls = this.teamLeagueSeasonService.listBySeason(season)

        let originalStructure = sortedLeagues.map(league => {

            let leagueTLS = allTls
                .filter(tls => tls.leagueId == league._id)
                .sort((a, b) => {
                    let aRank = a.overallRecord?.rank ?? Number.MAX_SAFE_INTEGER
                    let bRank = b.overallRecord?.rank ?? Number.MAX_SAFE_INTEGER

                    return aRank - bRank
                })

            return {
                league: league,
                teamInfo: leagueTLS.map(tls => {
                    return {
                        cityId: tls.cityId,
                        teamId: tls.teamId,
                        previousRank: league.rank,
                        previousLeagueId: league._id
                    }
                })
            }

        })

        let updatedStructure = originalStructure.map(leagueInfo => {
            return {
                league: leagueInfo.league,
                teamInfo: [...leagueInfo.teamInfo]
            }
        })

        let promotionRelegationLog: { _id: string, rank: number, previousRank: number }[] = []
        let plannedMoves: { teamInfo: { cityId: string, teamId: string, previousRank: number, previousLeagueId: string }, fromIndex: number, toIndex: number }[] = []
        let movedTeamIds = new Set<string>()

        for (let i = 0; i < sortedLeagues.length - 1; i++) {

            let higherOriginal = originalStructure[i]
            let lowerOriginal = originalStructure[i + 1]

            let higherAfterPlannedMoves = [
                ...higherOriginal.teamInfo,
                ...plannedMoves
                    .filter(move => move.toIndex == i)
                    .map(move => move.teamInfo)
            ].filter(teamInfo => {
                return !plannedMoves.some(move => move.fromIndex == i && move.teamInfo.teamId == teamInfo.teamId)
            })

            let toPromote: { cityId: string, teamId: string, previousRank: number, previousLeagueId: string }[] = []

            for (let candidate of lowerOriginal.teamInfo) {
                if (toPromote.length >= teamsToMove) {
                    break
                }

                if (movedTeamIds.has(candidate.teamId)) {
                    continue
                }

                let currentCityCount = higherAfterPlannedMoves.filter(ti => ti.cityId == candidate.cityId).length + toPromote.filter(ti => ti.cityId == candidate.cityId).length

                if (currentCityCount < 2) {
                    toPromote.push(candidate)
                }
            }

            let toRelegate = [...higherOriginal.teamInfo]
                .reverse()
                .filter(candidate => !movedTeamIds.has(candidate.teamId))
                .slice(0, teamsToMove)

            for (let teamInfo of toPromote) {
                movedTeamIds.add(teamInfo.teamId)

                plannedMoves.push({
                    teamInfo: teamInfo,
                    fromIndex: i + 1,
                    toIndex: i
                })

                promotionRelegationLog.push({
                    _id: teamInfo.teamId,
                    rank: higherOriginal.league.rank,
                    previousRank: teamInfo.previousRank
                })
            }

            for (let teamInfo of toRelegate) {
                movedTeamIds.add(teamInfo.teamId)

                plannedMoves.push({
                    teamInfo: teamInfo,
                    fromIndex: i,
                    toIndex: i + 1
                })

                promotionRelegationLog.push({
                    _id: teamInfo.teamId,
                    rank: lowerOriginal.league.rank,
                    previousRank: teamInfo.previousRank
                })
            }

        }

        for (let move of plannedMoves) {
            updatedStructure[move.fromIndex].teamInfo = updatedStructure[move.fromIndex].teamInfo.filter(ti => ti.teamId != move.teamInfo.teamId)
            updatedStructure[move.toIndex].teamInfo.push(move.teamInfo)
        }

        return {
            structure: updatedStructure,
            promotionRelegationLog: promotionRelegationLog
        }

    }

    finishSeason(season: Season, leagues: League[]) {

        const TEAMS_TO_RELEGATE = 3

        let rewardTlss: TeamLeagueSeason[] = []

        for (let league of leagues) {
            rewardTlss.push(...this.teamLeagueSeasonService.listQualifyingTeamsByLeagueAndSeason(league, season, new Date(season.endDate)))
        }

        let leagueById = new Map<string, League>(leagues.map(league => [league._id, league]))

        let offChainEventTransactionId = uuidv4()

        for (let tls of rewardTlss) {

            let team: Team = this.teamService.get(tls.teamId)
            let league: League = leagueById.get(tls.leagueId)

            if (!league) {
                throw new Error(`Could not find league ${tls.leagueId} for season end reward.`)
            }

            let wins = BigInt(tls.overallRecord.wins)
            let baseDiamondReward = BigInt(league.baseDiamondReward)
            let rewardAmount = (baseDiamondReward * wins) / 2n

            if (rewardAmount <= 0n) {
                continue
            }

            this.distributeReward(
                team,
                tls,
                season,
                rewardAmount,
                {
                    type: "reward",
                    rewardType: "season",
                    fromDate: new Date(season.endDate)
                },
                offChainEventTransactionId
            )

        }

        let nextSeasonStartDate = dayjs(season.endDate).add(1, "days").toISOString()

        let nextSeason:Season = {
            _id: uuidv4(),
            startDate: nextSeasonStartDate,
            endDate: dayjs(nextSeasonStartDate).add(161, "day").toISOString(),
            isComplete: false,
            isInitialized: false,
            promotionRelegationLog: null,
            dateCreated: null,
            lastUpdated: null
        }

        nextSeason = this.seasonService.put(nextSeason)

        let nextLeagueStructure = this.buildNextSeasonLeagueStructure(season, leagues, TEAMS_TO_RELEGATE)

        season.promotionRelegationLog = nextLeagueStructure.promotionRelegationLog

        let nextLeagueByTeamId = new Map<string, League>()

        for (let leagueInfo of nextLeagueStructure.structure) {
            for (let teamInfo of leagueInfo.teamInfo) {
                nextLeagueByTeamId.set(teamInfo.teamId, leagueInfo.league)
            }
        }

        let rolloverTeamIds = Array.from(nextLeagueByTeamId.keys())

        let currentPLSIds = this.playerLeagueSeasonService.getMostRecentIdsBySeason(season)
        let currentPLSSByTeamId = new Map<string, PlayerLeagueSeason[]>()
        let freeAgentPLSS: PlayerLeagueSeason[] = []

        for (let plsId of currentPLSIds) {

            let pls: PlayerLeagueSeason = this.playerLeagueSeasonService.getById(plsId)

            if (!pls.teamId) {
                freeAgentPLSS.push(pls)
                continue
            }

            if (!currentPLSSByTeamId.has(pls.teamId)) {
                currentPLSSByTeamId.set(pls.teamId, [])
            }

            currentPLSSByTeamId.get(pls.teamId).push(pls)

        }

        for (let teamId of rolloverTeamIds) {

            let team: Team = this.teamService.get(teamId)

            let teamSeasonId: TeamSeasonId = {
                teamId: teamId,
                seasonId: season._id
            }

            let lastSeason: TeamLeagueSeason = this.teamLeagueSeasonService.getByTeamSeasonId(teamSeasonId)

            if (!lastSeason) {
                throw new Error(`Team ${teamId} does not have a league season record for season ${season._id}.`)
            }

            let nextLeague: League = nextLeagueByTeamId.get(teamId) ?? leagues.find(league => league._id == lastSeason.leagueId)

            if (!nextLeague) {
                throw new Error(`Could not determine next league for team ${teamId}.`)
            }

            this.rolloverTeamToNextSeason(
                team,
                season,
                nextSeason,
                nextLeague,
                currentPLSSByTeamId.get(teamId) || []
            )

        }

        this.rolloverFreeAgentsToNextSeason(freeAgentPLSS, nextSeason)

        season.isComplete = true
        this.seasonService.put(season)

        nextSeason.isInitialized = true

        this.seasonService.put(nextSeason)

    }

    rolloverTeamToNextSeason(team: Team, season: Season, nextSeason: Season, nextLeague: League, currentPLSS: PlayerLeagueSeason[]): { tls: TeamLeagueSeason, plss: PlayerLeagueSeason[] } {

        let teamSeasonId: TeamSeasonId = {
            teamId: team._id,
            seasonId: season._id
        }

        let lastSeason: TeamLeagueSeason = this.teamLeagueSeasonService.getByTeamSeasonId(teamSeasonId)

        if (!lastSeason) {
            throw new Error("Team does not have a league season record for the previous season.")
        }

        let tls: TeamLeagueSeason = this.createTeamLeagueSeasonForNextSeason(team, lastSeason, nextSeason, nextLeague)

        let nextPLSS: PlayerLeagueSeason[] = []

        for (let pls of currentPLSS) {
            let player: Player = this.playerService.get(pls.playerId)

            let existingPLSS: PlayerLeagueSeason[] = this.playerLeagueSeasonService.getByPlayersSeason([player], nextSeason)
            let existingPLS: PlayerLeagueSeason = existingPLSS.find(existing => existing.playerId == pls.playerId)

            if (existingPLS) {
                nextPLSS.push(existingPLS)
                continue
            }

            let nextPLS: PlayerLeagueSeason = this.createPlayerLeagueSeasonForNextSeason(
                pls,
                player,
                nextSeason,
                nextLeague._id
            )

            if (nextPLS) {
                nextPLSS.push(nextPLS)
            }
        }

        return {
            tls: tls,
            plss: nextPLSS
        }

    }

    public getGameExperiencePercent(player: Player, gamePlayer: GamePlayer, pitchingRole?: PitchingRoleType): bigint {

        if (player.primaryPosition != Position.PITCHER) {
            return gamePlayer.hitResult?.pa > 0 ? 100n : 50n
        }

        let pitchesThrown = gamePlayer.pitchResult?.pitches || 0

        if (pitchesThrown <= 0) {
            return pitchingRole && pitchingRole != PitchingRoleType.STARTER ? 5n : 0n
        }

        if (pitchingRole == PitchingRoleType.STARTER) {

            let maxPitchCount = player.maxPitchCount || DEFAULT_MAX_PITCH_COUNT

            return BigInt(
                Math.min(
                    100,
                    Math.round((pitchesThrown / maxPitchCount) * 100)
                )
            )

        }

        let maxPitchCount = player.maxPitchCount || 30

        return BigInt(
            Math.max(
                5,
                Math.round((pitchesThrown / maxPitchCount) * 20)
            )
        )

    }


    private rolloverFreeAgentsToNextSeason(freeAgentPLSS: PlayerLeagueSeason[], nextSeason: Season): PlayerLeagueSeason[] {

        let nextPLSS: PlayerLeagueSeason[] = []

        for (let pls of freeAgentPLSS) {
            let player: Player = this.playerService.get(pls.playerId)

            let existingPLSS: PlayerLeagueSeason[] = this.playerLeagueSeasonService.getByPlayersSeason([player], nextSeason)
            let existingPLS: PlayerLeagueSeason = existingPLSS.find(existing => existing.playerId == pls.playerId)

            if (existingPLS) {
                nextPLSS.push(existingPLS)
                continue
            }

            let nextPLS: PlayerLeagueSeason = this.createPlayerLeagueSeasonForNextSeason(
                pls,
                player,
                nextSeason,
                pls.leagueId
            )

            if (nextPLS) {
                nextPLSS.push(nextPLS)
            }
        }

        return nextPLSS

    }

    private createTeamLeagueSeasonForNextSeason(team: Team, lastSeason: TeamLeagueSeason, nextSeason: Season, league: League): TeamLeagueSeason {

        let existing: TeamLeagueSeason = this.teamLeagueSeasonService.getByTeamSeason(team, nextSeason)

        if (existing) {
            return existing
        }

        let financeSeason: FinanceSeason = this.financeService.getDefaultFinanceSeason()
        financeSeason.diamondBalance = lastSeason.financeSeason.diamondBalance

        let tls: TeamLeagueSeason = this.teamLeagueSeasonService.init(lastSeason, team, financeSeason)

        tls.leagueId = league._id
        tls.league = league
        tls.seasonId = nextSeason._id
        tls.season = nextSeason
        tls.logoId = lastSeason.logoId
        tls.longTermRating = lastSeason.longTermRating
        tls.seasonRating = { rating: 1500, ratingDeviation: GLICKO_SETTINGS.rd, volatility: GLICKO_SETTINGS.vol }

        tls = this.teamLeagueSeasonService.put(tls)

        team.longTermRating = tls.longTermRating
        team.seasonRating = tls.seasonRating

        this.teamService.put(team)

        return tls

    }

    private createPlayerLeagueSeasonForNextSeason(pls: PlayerLeagueSeason, player: Player, nextSeason: Season, leagueId: string): PlayerLeagueSeason {

        let playerSeasons = this.playerLeagueSeasonService.getUniqueSeasonCountByPlayer(player)

        player.age = DEFAULT_PLAYER_STARTING_AGE + playerSeasons

        if (player.age > PLAYER_RETIREMENT_AGE) {
            player.isRetired = true
            this.playerService.put(player)
            return undefined
        }

        let nextSeasonPLS:PlayerLeagueSeason = {
            _id: uuidv4(),
            playerId: pls.playerId,
            seasonId: nextSeason._id,
            leagueId: leagueId,
            teamId: pls.teamId,
            userId: pls.userId,
            seasonIndex: 1,
            primaryPosition: pls.primaryPosition,
            overallRating: pls.overallRating,
            hittingRatings: pls.hittingRatings,
            pitchRatings: pls.pitchRatings,
            potentialOverallRating: pls.potentialOverallRating,
            potentialHittingRatings: pls.potentialHittingRatings,
            potentialPitchRatings: pls.potentialPitchRatings,
            startDate: nextSeason.startDate,
            endDate: nextSeason.endDate,
            age: player.age,
            percentileRatings: null,
            dateCreated: null,
            lastUpdated: null,
            stats: {
                //@ts-ignore
                hitting: this.statService.mergeHitResultsToStatLine({}, {}),
                //@ts-ignore
                pitching: this.statService.mergePitchResultsToStatLine({}, {})
            }
        }

        let savedPLS: PlayerLeagueSeason = this.playerLeagueSeasonService.put(nextSeasonPLS)

        this.playerService.put(player)

        return savedPLS

    }

    updateRatings(teamRatings:{ rating:Rating, _id:string }[] , games:{ winningTeamId:string, losingTeamId:string }[]) : TeamRating[] {

        let ranking = new glicko2.Glicko2(GLICKO_SETTINGS)

        const idMap = {}
        const matches = []

        //Add all the matches
        for (let game of games) {

            let winningTR = teamRatings.find(tr => tr._id == game.winningTeamId)
            let losingTR = teamRatings.find(tr => tr._id == game.losingTeamId)

            const winningP = ranking.makePlayer(winningTR.rating.rating, winningTR.rating.ratingDeviation, winningTR.rating.volatility)
            const losingP = ranking.makePlayer(losingTR.rating.rating, losingTR.rating.ratingDeviation, losingTR.rating.volatility)

            idMap[winningP.id] = winningTR._id
            idMap[losingP.id] = losingTR._id

            matches.push([
                winningP,
                losingP,
                1
            ])

        }

        //All teams get updated not just the ones that get played. To increase their rating deviation over time.
        for (let tr of teamRatings) {

            //Check that it's not already added.
            if (idMap[tr._id] == undefined) {
                ranking.makePlayer(tr.rating.rating, tr.rating.ratingDeviation, tr.rating.volatility)
            }

        }

        ranking.updateRatings(matches)


        let updatedRatings:TeamRating[] = []

        for (let rankPlayer of ranking.getPlayers()) {

            if (idMap[rankPlayer.id]) {

                updatedRatings.push({
                    _id: idMap[rankPlayer.id],
                    rating: { rating: rankPlayer.getRating(), ratingDeviation: rankPlayer.getRd(), volatility: rankPlayer.getVol() },
                })
            }

        }

        return updatedRatings
    }

    normalizeRatings(teamRatings: TeamRating[]) {

        const baseRating = 1500 // The average rating and where new players start
        const averageNormalized = 0.50; // Normalized value for 1500

        return teamRatings.map(v => {
            const normalizedRating = (v.rating.rating / baseRating) - 1
            return {
                _id: v._id,
                rating: averageNormalized + normalizedRating // Converting to a fixed-point number for clarity
            }
        })

    }




    updateTeamRankings(teams:Team[], tlss:TeamLeagueSeason[], result:Game)  {
        
        let results = [{ winningTeamId: result.winningTeamId, losingTeamId: result.losingTeamId }]

        let seasonRatings = teams.map( t =>  { return { rating: t.seasonRating, _id: t._id} })
        let longTermRatings = teams.map( t =>  { return { rating: t.longTermRating, _id: t._id} })

        let updatedSeasonRatings:TeamRating[] = this.updateRatings(seasonRatings, results)
        let updatedLongTermRatings:TeamRating[] = this.updateRatings(longTermRatings, results)

        let normalizedSeasonRatings = this.normalizeRatings(  updatedSeasonRatings   )
        let normalizedLongTermRatings = this.normalizeRatings(  updatedLongTermRatings  )

        //Get updated team records
        // let teamRecords = this.teamService.getOverallRecordsBySeason(season)

        //Set team ratings
        for (let seasonRating of updatedSeasonRatings) {

            let team:Team = teams.find( t => t._id == seasonRating._id)
            let tls = tlss.find( tls => tls.teamId == seasonRating._id)
            // let tr = teamRecords.find( tr => tr._id == tls.teamId)
            let longTermRating = updatedLongTermRatings.find( tr => tr._id == seasonRating._id)

            let normalizedSeasonRating:number = normalizedSeasonRatings.find( tr => tr._id == seasonRating._id).rating
            let normalizedLongTermRating:number = normalizedLongTermRatings.find( tr => tr._id == seasonRating._id).rating

            team.seasonRating = seasonRating.rating
            team.longTermRating = longTermRating.rating
            tls.seasonRating = seasonRating.rating
            tls.longTermRating = longTermRating.rating
            // tls.overallRecord = tr.overallRecord
            
            tls.fanInterestShortTerm = normalizedSeasonRating
            tls.fanInterestLongTerm = normalizedLongTermRating

        }

    }

    


    //This should probably move
    generatePlayerPool(season:Season) {

        let created = 0
        let preparedPlayers: Player[] = []

        while (created < MINIMUM_PLAYER_POOL ) {

            let players = this.playerService.scoutTeam(dayjs(season.startDate).format("YYYY-MM-DD"))

            for (let player of players) {

                player.age = faker.helpers.weightedArrayElement([
                    { weight: 25, value: 24 }, 
                    { weight: 18, value: 25 },
                    { weight: 15, value: 26 },
                    { weight: 12, value: 27 },
                    { weight: 10, value: 28 },
                    { weight: 7, value: 29 },
                    { weight: 5, value: 30 },
                    { weight: 3, value: 31 },
                    { weight: 2, value: 32 },
                    { weight: 1, value: 33 },
                    { weight: 1, value: 34 },
                    { weight: 0.5, value: 35 },
                    { weight: 0.5, value: 36 }
                ])


                player.overallRating = faker.helpers.weightedArrayElement([
                    { weight: 30, value: 60 }, 
                    { weight: 20, value: 65 },
                    { weight: 15, value: 70 },
                    { weight: 12, value: 75 },
                    { weight: 10, value: 80 },
                    { weight: 6, value: 85 },
                    { weight: 5, value: 90 },
                    { weight: 2, value: 95 },
                ])


                this.playerService.updateHittingPitchingRatings( player)

                
                //Random contract years
                let years = faker.helpers.weightedArrayElement([
                    { weight: 20, value: 2 }, 
                    { weight: 20, value: 3 },
                    { weight: 20, value: 4 },
                    { weight: 20, value: 5 },
                    { weight: 20, value: 6 }
                ])


                // this.playerService.createFreeAgentContract(player, 65, MIN_AAV_CONTRACT * 5, years, 1)
                // pls.askingPrice = parseFloat(ethers.formatUnits(player.contract.years[0].salary, "ether")) 

                preparedPlayers.push(player)                

                created++

            }
        }


        this.schemaService.transaction(() => {
            for (let player of preparedPlayers) {
                this.playerService.put(player)
                this.playerLeagueSeasonService.createPlayerLeagueSeason(player, season, 1)
            }
        })

    }

}

interface TeamBundle {
    team: Team
    tls: TeamLeagueSeason
    tlsPlain: TeamLeagueSeason
    plss: PlayerLeagueSeason[]
    plssPlain: PlayerLeagueSeason[]
    startingPitcher: RotationPitcher
}

export {
    LadderService
}



