import { Team, TeamRating, Game, League, Season, TeamLeagueSeason, PlayerLeagueSeason, Player, Universe, GameHitResult, GamePitchResult, Create, CreateWithId, OffchainEvent, Notification } from "../repository/dtos.js"
import { inject, injectable } from "inversify"
import { SchemaService } from "./data/schema-service.js"

import { PlayerService } from "./data/player-service.js"

import { GameService } from "./data/game-service.js"

import {  MINIMUM_PLAYER_POOL, Rating, ContractType, TeamSeasonId, PLAYER_LEAGUE_AVERAGE_RATING, GLICKO_SETTINGS, PLAYER_RETIREMENT_AGE, FinanceSeason, WIN_EXPECTANCY_CHART, Lineup, DEFAULT_MAX_PITCH_COUNT, NotificationEntityType, NotificationEventType, NotificationChannel, NotificationStatus, ContractYear } from "./enums.js"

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
import { ethers } from "ethers"
import { ScheduleService } from "./schedule-service.js"
import { TeamTransactionService } from "./data/team-transaction-service.js"
import { AITeamService } from "./ai-team-service.js"

import { Game as SimGame, GamePlayer, HitResultCount, PitchResultCount, Position, HomeAway, RotationPitcher, Lineup as SimLineup, PitchingRoleType }  from 'baseball-sim-engine';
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
        private scheduleService:ScheduleService,
        private simSharedService:SimSharedService,
        private playerSharedService:PlayerSharedService,
        private teamTransactionService:TeamTransactionService,
        private aiTeamService:AITeamService
    ) {}


    private simulateDay(date:Date, leagues:League[], season:Season): { allGameIds:string[], startedGameIds:string[] } {
        const games = this.gameService.getByIds(leagues.flatMap(league => this.gameService.getUnfinishedByDateAndLeagueIds(date, league)))
        const teams = this.teamService.getByIds([...new Set(games.flatMap(game => [game.home._id, game.away._id]))])
        const tlss = this.teamLeagueSeasonService.listBySeason(season)
        const plss = this.playerLeagueSeasonService.getMostRecentByTeamsSeason(teams, season)
        const context:DailyWork = {
            teams: new Map(teams.map(team => [team._id, team])),
            tlss: new Map(tlss.map(tls => [tls.teamId, tls])),
            rosters: new Map(teams.map(team => [team._id, plss.filter(pls => pls.teamId == team._id)])),
            players: new Map(plss.map(pls => [pls.playerId, pls.player])),


            events: [],
            notifications: [],
            completedPlayers: new Map(),
            balances: new Map(),
            changedTeams: new Set()
        }
        const startedGameIds:string[] = []
        const allGameIds:string[] = []
        for (const game of games) {
            const league = leagues.find(league => league._id == game.leagueId)
            if (!league || game.seasonId != season._id) throw new Error(`Invalid scheduled game ${game._id}.`)
            let simulation:SimGame
            if (!game.isStarted) {
                simulation = this.startDailyGame(game, league, season, context)
                startedGameIds.push(game._id)
            } else {
                simulation = game.isComplete ? this.gameService.replayGame(game) : this.gameService.createSimulation(game)
            }
            if (!game.isComplete) this.gameService.incrementGame(simulation, true, this.seedService.getRNG(game.seed))
            this.finishGame(game, simulation, context)
            allGameIds.push(game._id)
        }
        this.gameService.putAll(games)
        this.offchainEventService.createAll(context.events)
        this.playerService.updateGameFields([...context.players.values()])
        this.playerLeagueSeasonService.updateGameFields([...context.completedPlayers.values()])
        this.teamService.putAll(teams)
        this.teamLeagueSeasonService.putAll(tlss.filter(tls => context.changedTeams.has(tls.teamId)))
        this.notificationsRepository.createAll(context.notifications)
        return { allGameIds: allGameIds, startedGameIds: startedGameIds }
    }

    private mergeGameStats(player:Player, pls:PlayerLeagueSeason, hitResult:GameHitResult, pitchResult:GamePitchResult): void {
        const hitting:HitResultCount = { ...hitResult, games: 1 }
        const pitching:PitchResultCount = { ...pitchResult, games: 1 }

        player.careerStats = {
            hitting: this.statService.mergeHitResultsToStatLine(player.careerStats?.hitting ?? {} as HitResultCount, hitting),
            pitching: this.statService.mergePitchResultsToStatLine(player.careerStats?.pitching ?? {} as PitchResultCount, pitching)
        }

        pls.seasonStats = {
            hitting: this.statService.mergeHitResultsToStatLine(pls.seasonStats?.hitting ?? {} as HitResultCount, hitting),
            pitching: this.statService.mergePitchResultsToStatLine(pls.seasonStats?.pitching ?? {} as PitchResultCount, pitching)
        }

        pls.stats = {
            hitting: this.statService.mergeHitResultsToStatLine(pls.stats?.hitting ?? {} as HitResultCount, hitting),
            pitching: this.statService.mergePitchResultsToStatLine(pls.stats?.pitching ?? {} as PitchResultCount, pitching)
        }
    }

    private startDailyGame(game:Game, league:League, season:Season, context:DailyWork): SimGame {
        const home = context.teams.get(game.home._id)
        const away = context.teams.get(game.away._id)
        const homeBundle = this.getTeamBundle(home, season, context)
        const awayBundle = this.getTeamBundle(away, season, context)
        const homeFinances = this.financeService.calculateGameFinances(homeBundle.tls, league, homeBundle.tls.city, homeBundle.tls.stadium, homeBundle.plss, true, home.developmentStrategy.budgetPercent)
        const awayFinances = this.financeService.calculateGameFinances(awayBundle.tls, league, awayBundle.tls.city, awayBundle.tls.stadium, awayBundle.plss, false, away.developmentStrategy.budgetPercent)
        const simulation = this.startScheduledGame(game, homeBundle, awayBundle, league, season, new Date(game.startDate), context)
        game.home.finances = homeFinances
        game.away.finances = awayFinances
        context.notifications.push(this.gameNotification(game, NotificationEventType.GAME_STARTED))
        return simulation
    }

    private gameNotification(game:Game, eventType:NotificationEventType): Create<Notification> {
        return {
            entityType: NotificationEntityType.GAME,
            entityId: game._id,
            eventType: eventType,
            channel: NotificationChannel.DISCORD,
            status: NotificationStatus.PENDING,
            attempts: 0,
            lastError: null,
            processedAt: null,
            lastAttemptedAt: null
        }
    }

    private updateDailyRecords(game:Game, context:DailyWork): void {
        const records = [...context.tlss.values()].filter(tls => tls.leagueId == game.leagueId)
        for (const tls of records) {
            if (tls.teamId == game.winningTeamId) tls.overallRecord.wins++
            if (tls.teamId == game.losingTeamId) tls.overallRecord.losses++
            const record = tls.overallRecord
            record.winPercent = record.wins + record.losses ? record.wins / (record.wins + record.losses) : 0
        }
        const ranked = records.filter(tls => tls.overallRecord.wins + tls.overallRecord.losses > 0)
        const maxWins = Math.max(...ranked.map(tls => tls.overallRecord.wins))
        const minLosses = Math.min(...ranked.map(tls => tls.overallRecord.losses))
        for (const tls of ranked) {
            const record = tls.overallRecord
            record.rank = 1 + ranked.filter(other => other.overallRecord.winPercent > record.winPercent).length
            record.gamesBehind = (maxWins - record.wins + record.losses - minLosses) / 2
            context.changedTeams.add(tls.teamId)
        }
    }

    private queueEvent(context:DailyWork, event:CreateWithId<OffchainEvent>): void {
        context.events.push(event)
        if (event.contractType != ContractType.DIAMONDS) return
        for (const id of [event.fromTeamId, event.toTeamId]) {
            if (!id) continue
            const balance = context.balances.get(id) ?? BigInt(this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, id))
            context.balances.set(id, balance + (id == event.toTeamId ? BigInt(event.amount) : -BigInt(event.amount)))
        }
    }

    runGameRunner(universeId:string) : { allGameIds: string[], startedGameIds: string[]} {

        let allGameIds:string[] = []
        let startedGameIds:string[] = []

        this.schemaService.transaction(() => {

            const universe:Universe = this.universeRepository.get(universeId)

            if (!universe?.currentDate) return

            const date = this.getScheduleDate(universe.currentDate)

            if (!this.isDateBeforeOrEqualToToday(date)) return

            const leagues:League[] = this.leagueService.listByRankAsc()
            const season:Season = this.seasonService.getByDate(date)

            if (!season) {
                throw new Error("No season exists for the current simulation date.")
            }

            if (!season.isComplete) {

                if (!season.isInitialized) {
                    throw new Error(`Season ${season._id} has not been initialized.`)
                }

                const result = this.simulateDay(date, leagues, season)
                startedGameIds.push(...result.startedGameIds)
                allGameIds.push(...result.allGameIds)

                if (date.toISOString().slice(0, 10) == season.endDate.slice(0, 10)) {
                    this.finishSeason(season, leagues)
                }
            }

            if (this.shouldStartDay(universe)) {
                this.startDay(universe)
            }
        })

        return {
            allGameIds: allGameIds,
            startedGameIds: startedGameIds
        }
    }

    private getScheduleDate(date: string | Date): Date {
        const day = typeof date == "string" ? date.slice(0, 10) : date.toISOString().slice(0, 10)
        return new Date(day + "T12:00:00.000Z")
    }

    private startDay(universe:Universe): void {

        const date = this.getScheduleDate(universe.currentDate)
        date.setUTCDate(date.getUTCDate() + 1)

        const season = this.seasonService.getByDate(date)

        if (!season || !season.isInitialized) {
            throw new Error(`No initialized season for ${date.toISOString().slice(0, 10)}.`)
        }

        universe.currentDate = date.toISOString()
        this.universeRepository.put(universe)

        this.aiTeamService.runDailyManagement(season, date)

        console.log(`Started day ${date.toISOString().slice(0, 10)}`)
    }

    private shouldStartDay(universe: Universe): boolean {

        const nextDate = this.getScheduleDate(universe.currentDate)
        nextDate.setUTCDate(nextDate.getUTCDate() + 1)

        const nextDay = nextDate.toISOString().slice(0, 10)
        const startTimeEt = dayjs.tz(`${nextDay} 09:30`, "America/New_York")

        return !dayjs().isBefore(startTimeEt)
    }

    public scheduleSeason(season: Season, leagues: League[]): Game[] {

        const games:Game[] = []

        this.schemaService.transaction(() => {
            for (const league of leagues) {
                const tlss = this.teamLeagueSeasonService.listByLeagueAndSeason(league, season)
                games.push(...this.scheduleService.scheduleLeague(tlss, league, season))
            }
        })

        return games
    }

    private isDateBeforeOrEqualToToday(date: Date): boolean {

        const compare = new Date(date)
        const now = new Date(new Date().toUTCString())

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
            
            let gameIds:string[] = this.gameService.getUnfinishedByDateAndLeagueIds(date, league)
            if (gameIds.length == 0) continue            


            console.time(`Processing ${dayjs(date).format("YYYY/MM/DD")} and league #${league.rank} (${gameIds.length} games)`)
            
            let inProgressGames:Game[] = this.gameService.getByIds(gameIds)

            for (let game of inProgressGames) {
                if (!game.isStarted) continue

                this.processGame(game, rng, completeGames)
                allGameIds.push(game._id)
            }

            console.timeEnd(`Processing ${dayjs(date).format("YYYY/MM/DD")} and league #${league.rank} (${gameIds.length} games)`)

        }

        return allGameIds

    }

    processGame(game:Game, rng, completeGame:boolean) {

        if (game.isFinished || !game.isStarted) return

        const simulation = game.isComplete ? this.gameService.replayGame(game) : this.gameService.createSimulation(game)
        if (!game.isComplete) this.gameService.incrementGame(simulation, true, this.seedService.getRNG(game.seed))
        this.finishGame(game, simulation)

        this.gameService.put(game)
        
    }

    private startGames(currentDate:Date, league:League, season:Season) : string[] {

        const gameIds:string[] = []
        const scheduledIds = this.gameService.getUnfinishedByDateAndLeagueIds(currentDate, league)
        const scheduledGames = this.gameService.getByIds(scheduledIds)
        const now = new Date(new Date().toUTCString())

        for (const game of scheduledGames) {

            if (game.seasonId != season._id || game.isStarted || game.isComplete || game.isFinished) continue
            if (!game.startDate || new Date(game.startDate) > now) continue

            const home = this.teamService.get(game.home._id)
            const away = this.teamService.get(game.away._id)

            if (!home || !away) {
                throw new Error(`Missing team for scheduled game ${game._id}.`)
            }

            const homeBundle = this.getTeamBundle(home, season)
            const awayBundle = this.getTeamBundle(away, season)

            if (homeBundle.tls.leagueId != league._id || awayBundle.tls.leagueId != league._id) {
                throw new Error(`Invalid league assignment for scheduled game ${game._id}.`)
            }

            const homeFinances = this.financeService.calculateGameFinances(homeBundle.tls, league, homeBundle.tls.city, homeBundle.tls.stadium, homeBundle.plss, true, home.developmentStrategy.budgetPercent)
            const awayFinances = this.financeService.calculateGameFinances(awayBundle.tls, league, awayBundle.tls.city, awayBundle.tls.stadium, awayBundle.plss, false, away.developmentStrategy.budgetPercent)

            this.startScheduledGame(game, homeBundle, awayBundle, league, season, new Date(game.startDate))

            game.home.finances = homeFinances
            game.away.finances = awayFinances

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

            this.teamLeagueSeasonService.put(homeBundle.tls)
            this.teamLeagueSeasonService.put(awayBundle.tls)

            gameIds.push(game._id)
        }

        return gameIds
    }

    private startScheduledGame(game:Game, homeBundle:TeamBundle, awayBundle:TeamBundle, league:League, season:Season, date:Date, context?:DailyWork): SimGame {

        const plss = awayBundle.plss.concat(homeBundle.plss)
        const players: Player[] = plss.map(pls => pls.player)
        const seasonDay = this.playerLeagueSeasonService.getSeasonDay(date, season)
        const changedPLSS: PlayerLeagueSeason[] = []

        // A lineup change can reduce a pitcher's maximum pitch count before the game.
        // Capture the actual starting condition on the game day, not the following day.
        for (const pls of plss) {
            const player = pls.player
            if (player.primaryPosition != Position.PITCHER) continue

            const ratings = this.playerLeagueSeasonService.getRatingsForSeasonDay(pls, seasonDay)

            if (ratings.stamina != player.stamina || ratings.maxPitchCount != player.maxPitchCount) {
                this.playerLeagueSeasonService.updateRatingHistory(pls, player, seasonDay)
                changedPLSS.push(pls)
            }
        }

        if (context) {
            for (const pls of changedPLSS) context.completedPlayers.set(pls.playerId, pls)
        } else if (changedPLSS.length > 0) {
            this.playerLeagueSeasonService.updateGameFields(changedPLSS)
        }


        game.home = this.gameService.buildTeamInfo(homeBundle.tls, homeBundle.team.colors.color1, homeBundle.team.colors.color2, HomeAway.HOME)
        game.away = this.gameService.buildTeamInfo(awayBundle.tls, awayBundle.team.colors.color1, awayBundle.team.colors.color2, HomeAway.AWAY)

        game.home.seasonRating.before = homeBundle.team.seasonRating.rating
        game.away.seasonRating.before = awayBundle.team.seasonRating.rating
        game.home.longTermRating.before = homeBundle.team.longTermRating.rating
        game.away.longTermRating.before = awayBundle.team.longTermRating.rating

        game.home.startingLineup = this.translateLineupToSimLineup(homeBundle.tls.lineups[0], homeBundle.startingPitcher)
        game.away.startingLineup = this.translateLineupToSimLineup(awayBundle.tls.lineups[0], awayBundle.startingPitcher)
        game.home.currentPitcherId = homeBundle.startingPitcher._id
        game.away.currentPitcherId = awayBundle.startingPitcher._id
        game.home.availablePitchers = structuredClone(homeBundle.tls.lineups[0].availablePitchers ?? [])
        game.away.availablePitchers = structuredClone(awayBundle.tls.lineups[0].availablePitchers ?? [])

        game.seed = Math.floor(Math.random() * Number.MAX_SAFE_INTEGER)
        game.useDH = false
        game.isStarted = true

        const simulation = this.gameService.createSimulation(game, plss, season)

        homeBundle.team.lastGamePlayed = date.toISOString()
        awayBundle.team.lastGamePlayed = date.toISOString()

        if (!context) {
            this.teamService.put(homeBundle.team)
            this.teamService.put(awayBundle.team)
        }

        for (const player of players) {
            player.lastGamePlayed = date.toISOString()
        }

        const homePitcher = players.find(p => p._id === homeBundle.startingPitcher._id) as Player
        homePitcher.lastGamePitched = date.toISOString()

        const awayPitcher = players.find(p => p._id === awayBundle.startingPitcher._id) as Player
        awayPitcher.lastGamePitched = date.toISOString()

        if (!context) this.playerService.updateGameFields(players)

        return simulation
    }

    private translateLineupToSimLineup(lineup:Lineup, startingPitcher:RotationPitcher) : SimLineup {

        let order = JSON.parse(JSON.stringify(lineup.order))

        order.find(o => o.position === Position.PITCHER)._id = startingPitcher._id

        return {
            order: order,
            valid: lineup.valid
        }

    }

    private getTeamBundle( theTeam: Team, season: Season, context?:DailyWork) : TeamBundle {

        const tls: TeamLeagueSeason = context ? context.tlss.get(theTeam._id) : this.teamLeagueSeasonService.getByTeamSeason(theTeam, season)

        const tlsPlain: TeamLeagueSeason = tls

        const plss: PlayerLeagueSeason[] = context ? context.rosters.get(theTeam._id) : this.playerLeagueSeasonService.getMostRecentByTeamSeason(theTeam, season)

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




    finishGame(game:Game, simulation:SimGame, context?:DailyWork) {

        let season:Season = this.seasonService.get(game.seasonId)
        
        let away:Team = context ? context.teams.get(game.away._id) : this.teamService.get(game.away._id)
        let home:Team = context ? context.teams.get(game.home._id) : this.teamService.get(game.home._id)

        let awayTLS:TeamLeagueSeason = context ? context.tlss.get(away._id) : this.teamLeagueSeasonService.getByTeamSeason(away, season)
        let homeTLS:TeamLeagueSeason = context ? context.tlss.get(home._id) : this.teamLeagueSeasonService.getByTeamSeason(home, season)

        const gamePlayerIds = [...simulation.home.players, ...simulation.away.players].map(player => player._id)
        const missingPlayerIds = context ? gamePlayerIds.filter(id => !context.players.has(id)) : gamePlayerIds
        const loadedPlayers = missingPlayerIds.length ? this.playerService.getByIds(missingPlayerIds) : []
        if (context) {
            for (const player of loadedPlayers) context.players.set(player._id, player)
        }

        const players = context ? gamePlayerIds.map(id => context.players.get(id)) : loadedPlayers
        const cachedPLSS = context ? [...(context.rosters.get(home._id) ?? []), ...(context.rosters.get(away._id) ?? [])] : []
        const gameTeamIds = new Map([...simulation.home.players, ...simulation.away.players].map(player => [player._id, player.teamId]))
        const gameStart = new Date(game.startDate).getTime()
        let plss = cachedPLSS.filter(pls => gameTeamIds.get(pls.playerId) == pls.teamId && new Date(pls.startDate).getTime() <= gameStart)

        if (plss.length != gamePlayerIds.length) {
            plss = this.playerLeagueSeasonService.getByTeamsSeasonAtDate([home, away], season, new Date(game.startDate))
                .filter(pls => gameTeamIds.get(pls.playerId) == pls.teamId)
        }

        if (players.some(player => !player) || players.length != gamePlayerIds.length || plss.length != gamePlayerIds.length) {
            throw new Error(`Missing roster for completed game ${game._id}.`)
        }

        if (!simulation.isComplete) throw new Error(`Game ${game._id} did not complete.`)
        if (!simulation.isFinished) this.simSharedService.finishGame(simulation)

        game.score = structuredClone(simulation.score)
        game.isStarted = simulation.isStarted
        game.isComplete = simulation.isComplete
        game.isFinished = simulation.isFinished
        game.winningTeamId = simulation.winningTeamId ?? null
        game.losingTeamId = simulation.losingTeamId ?? null
        game.winningPitcherId = simulation.winningPitcherId ?? null
        game.losingPitcherId = simulation.losingPitcherId ?? null
        game.currentSimDate = simulation.currentSimDate?.toISOString() ?? null


        //WPA rewards
        let rewards:WPAReward[] = this.simSharedService.generateWPA(simulation)

        let gamePlayers:GamePlayer[] = [].concat(simulation.away.players).concat(simulation.home.players)

        for (let gamePlayer of gamePlayers) {

            let hittingRewards = rewards.find(r => r.hitting == true && r.playerId == gamePlayer._id)
            let pitchingRewards = rewards.find(r => r.hitting == false && r.playerId == gamePlayer._id)

            gamePlayer.hitResult.wpa = hittingRewards?.reward || 0
            gamePlayer.pitchResult.wpa = pitchingRewards?.reward || 0
            
        }



        if (!context) this.gameService.put(game)

        //Update results for players
        let ghr:GameHitResult[] = []
        let gpr:GamePitchResult[] = []

        for (let gp of [].concat(simulation.home.players).concat(simulation.away.players)) {
            ghr.push(this.gameService.createHitResult(game, gp))
            gpr.push(this.gameService.createPitchResult(game, gp))
        }

        
        if (game.seasonId != undefined) {
            this.finishSeasonGame(away, awayTLS, home, homeTLS, season, game, simulation, players, plss, ghr, gpr, context)
        } else {
            this.finishNonSeasonGame(away, home, game)
        }

    }


    private finishSeasonGame(away: Team, awayTLS: TeamLeagueSeason, home: Team, homeTLS: TeamLeagueSeason, season: Season, game: Game, simulation: SimGame, players: Player[], plss: PlayerLeagueSeason[], ghr: GameHitResult[], gpr: GamePitchResult[], context?:DailyWork) {

        //Update team record.
        if (context) this.updateDailyRecords(game, context)
        let homeRecord = context ? homeTLS.overallRecord : this.teamService.updateSeasonRecord(home, season, homeTLS, game.leagueId)
        let awayRecord = context ? awayTLS.overallRecord : this.teamService.updateSeasonRecord(away, season, awayTLS, game.leagueId)

        game.home.overallRecord.after = JSON.parse(JSON.stringify(homeRecord))
        game.away.overallRecord.after = JSON.parse(JSON.stringify(awayRecord))

        const txId = uuidv4()
        const league = this.leagueService.get(game.leagueId)

        // Development spending is based on gross revenue, regardless of operating profit.
        const awayDevelopmentExpense = this.teamService.getDevelopmentExpenseForReward(away, BigInt(game.away.finances.totalRevenue))
        const homeDevelopmentExpense = this.teamService.getDevelopmentExpenseForReward(home, BigInt(game.home.finances.totalRevenue))

        game.away.finances.playerDevelopment = awayDevelopmentExpense.toString()
        game.home.finances.playerDevelopment = homeDevelopmentExpense.toString()

        // Settle operating profit separately from development so the development burn is not counted twice.
        const awayOperatingProfit = this.financeService.calculateGameProfit(game.away.finances) + awayDevelopmentExpense
        const homeOperatingProfit = this.financeService.calculateGameProfit(game.home.finances) + homeDevelopmentExpense

        for (const entry of [{ team: away, tls: awayTLS, finances: game.away.finances, profit: awayOperatingProfit, isHome: false }, { team: home, tls: homeTLS, finances: game.home.finances, profit: homeOperatingProfit, isHome: true }]) {
            const source = { type: "gameProfit", fromGameId: game._id, fromDate: new Date(game.gameDate) }
            if (entry.profit > 0n) {
                if (context) this.queueEvent(context, this.offchainEventService.buildTeamMintEvent(entry.team._id, entry.profit.toString(), source, txId))
                else this.offchainEventService.createTeamMintEvent(entry.team._id, entry.profit.toString(), source, txId)
            } else if (entry.profit < 0n) {
                if (context) this.queueEvent(context, this.offchainEventService.buildTeamBurnEventWithSource(entry.team._id, (-entry.profit).toString(), txId, source))
                else this.offchainEventService.createTeamBurnEventWithSource(entry.team._id, (-entry.profit).toString(), txId, source)
            }
            this.financeService.recordCompletedGame(entry.tls.financeSeason, entry.finances, entry.isHome)
        }

        if (awayDevelopmentExpense > 0n && context) this.queueEvent(context, this.offchainEventService.buildTeamBurnEventWithSource(away._id, awayDevelopmentExpense.toString(), txId, { fromGameId: game._id, type: "playerDevelopment" }))
                else if (awayDevelopmentExpense > 0n) this.offchainEventService.createTeamBurnEventWithSource(away._id, awayDevelopmentExpense.toString(), txId, { fromGameId: game._id, type: "playerDevelopment" })
        if (homeDevelopmentExpense > 0n && context) this.queueEvent(context, this.offchainEventService.buildTeamBurnEventWithSource(home._id, homeDevelopmentExpense.toString(), txId, { fromGameId: game._id, type: "playerDevelopment" }))
                else if (homeDevelopmentExpense > 0n) this.offchainEventService.createTeamBurnEventWithSource(home._id, homeDevelopmentExpense.toString(), txId, { fromGameId: game._id, type: "playerDevelopment" })

        const awayDevelopmentXpMultiplier = this.teamService.getDevelopmentXpMultiplier(away)
        const homeDevelopmentXpMultiplier = this.teamService.getDevelopmentXpMultiplier(home)

        const hitResultByPlayerId = new Map(ghr.map(r => [r.playerId, r]))
        const pitchResultByPlayerId = new Map(gpr.map(r => [r.playerId, r]))

        const ratingSeasonDay = this.playerLeagueSeasonService.getSeasonDay(game.gameDate ?? game.startDate, season) + 1

        //Update the player's season and career stats
        const gamePlayers = [].concat(simulation.home.players).concat(simulation.away.players)

        for (const player of players) {

            let pls = plss.find(p => p.playerId == player._id)

            this.mergeGameStats(player, pls, hitResultByPlayerId.get(player._id), pitchResultByPlayerId.get(player._id))
            if (context) context.completedPlayers.set(player._id, pls)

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

                player.totalExperience = (BigInt(player.totalExperience ?? "0") + gameExperience).toString()

                player.potentialOverallRating = this.playerService.experienceToOverallRating(BigInt(player.totalExperience))

                this.playerService.updateHittingPitchingRatings(player)

                pls.potentialOverallRating = player.potentialOverallRating
                pls.potentialHittingRatings = player.potentialHittingRatings
                pls.potentialPitchRatings = player.potentialPitchRatings

            }

            //Adjust stamina
            this.adjustPitcherStamina(game, gamePlayer, player)

            if (xpPercent > 0n || player.primaryPosition == Position.PITCHER) {
                this.playerLeagueSeasonService.updateRatingHistory(pls, player, ratingSeasonDay)
            }

        }


        if (!context) {
            this.playerLeagueSeasonService.updateGameFields(plss)
            this.playerService.updateGameFields(players)
        }

        let teams = [away, home]
        let tlss = [awayTLS, homeTLS]

        this.updateTeamRankings(teams, tlss, game)

        for (const tls of tlss) {
            tls.financeSeason.diamondBalance = (context?.balances.get(tls.teamId) ?? this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, tls.teamId)).toString()
            const team = teams.find(team => team._id == tls.teamId)
            const roster = context ? context.rosters.get(team._id) : this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)
            this.financeService.setFinancialProjections(tls, league, tls.city, tls.stadium, this.financeService.calculateProjectedPayroll(roster), team.developmentStrategy.budgetPercent)
        }


        if (!context) {
            this.teamService.putAll(teams)
            this.teamLeagueSeasonService.putAll(tlss)
        }

        game.home.seasonRating.after = home.seasonRating.rating
        game.away.seasonRating.after = away.seasonRating.rating

        game.home.longTermRating.after = home.longTermRating.rating
        game.away.longTermRating.after = away.longTermRating.rating

        const notification = this.gameNotification(game, NotificationEventType.GAME_FINISHED)
        if (context) context.notifications.push(notification)
        else this.notificationsRepository.create(notification)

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

            let relegationCandidates = [...higherOriginal.teamInfo]
                .reverse()
                .filter(candidate => !movedTeamIds.has(candidate.teamId))

            let toPromote: { cityId: string, teamId: string, previousRank: number, previousLeagueId: string }[] = []
            let toRelegate: { cityId: string, teamId: string, previousRank: number, previousLeagueId: string }[] = []

            for (let count = Math.min(teamsToMove, relegationCandidates.length); count > 0; count--) {

                let relegations = relegationCandidates.slice(0, count)
                let remainingHigherTeams = higherAfterPlannedMoves.filter(teamInfo => !relegations.some(candidate => candidate.teamId == teamInfo.teamId))
                let promotions: { cityId: string, teamId: string, previousRank: number, previousLeagueId: string }[] = []

                for (let candidate of lowerOriginal.teamInfo) {

                    if (promotions.length >= count) {
                        break
                    }

                    if (movedTeamIds.has(candidate.teamId)) {
                        continue
                    }

                    let currentCityCount = remainingHigherTeams.filter(ti => ti.cityId == candidate.cityId).length + promotions.filter(ti => ti.cityId == candidate.cityId).length

                    if (currentCityCount < 2) {
                        promotions.push(candidate)
                    }
                }

                if (promotions.length == count) {
                    toPromote = promotions
                    toRelegate = relegations
                    break
                }
            }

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

        for (const league of leagues) {
            const ids = this.gameService.getIdsByLeagueAndSeason(league, season)
            if (ids.length == 0) {
                throw new Error(`No schedule exists for league ${league._id} and season ${season._id}.`)
            }
            if (this.gameService.getByIds(ids).some(game => !game.isFinished)) {
                throw new Error(`Cannot finish season ${season._id} with unfinished games.`)
            }
        }

        let nextLeagueStructure = this.buildNextSeasonLeagueStructure(season, leagues, TEAMS_TO_RELEGATE)

        const scheduleLengths = nextLeagueStructure.structure.map(info => {
            return this.scheduleService.getScheduleLength(info.teamInfo.length)
        })

        const seasonLength = Math.max(...scheduleLengths)

        const nextStart = this.getScheduleDate(season.endDate)
        nextStart.setUTCDate(nextStart.getUTCDate() + 1)
        const nextEnd = new Date(nextStart.getTime())
        nextEnd.setUTCDate(nextEnd.getUTCDate() + seasonLength - 1)

        let nextSeasonStartDate = nextStart.toISOString().slice(0, 10)

        let nextSeason:Season = {
            _id: uuidv4(),
            startDate: nextSeasonStartDate,
            endDate: nextEnd.toISOString().slice(0, 10),
            isComplete: false,
            isInitialized: false,
            promotionRelegationLog: null,
            dateCreated: null,
            lastUpdated: null
        }

        nextSeason = this.seasonService.put(nextSeason)

        season.promotionRelegationLog = nextLeagueStructure.promotionRelegationLog

        let nextLeagueByTeamId = new Map<string, League>()
        let scheduleLengthByLeagueId = new Map(nextLeagueStructure.structure.map((info, index) => [info.league._id, scheduleLengths[index]]))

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

        const previousSeasonPLSS = Array.from(currentPLSSByTeamId.values()).flat()
        const contractAveragesByLeague = new Map(leagues.map(league => [league._id, this.getLeagueContractAverages(league, previousSeasonPLSS)]))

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
                currentPLSSByTeamId.get(teamId) || [],
                scheduleLengthByLeagueId.get(nextLeague._id)!,
                contractAveragesByLeague.get(nextLeague._id)!
            )

        }

        this.rolloverFreeAgentsToNextSeason(freeAgentPLSS, nextSeason)

        this.scheduleSeason(nextSeason, leagues)

        season.isComplete = true
        this.seasonService.put(season)

        nextSeason.isInitialized = true

        this.seasonService.put(nextSeason)

    }

    private getLeagueContractAverages(league:League, plss:PlayerLeagueSeason[]): { rating:number, salary:bigint } {
        const leaguePLSS = plss.filter(pls => pls.teamId && pls.leagueId == league._id && pls.contractYear?.salary != null)
        if (leaguePLSS.length == 0) {
            return { rating: PLAYER_LEAGUE_AVERAGE_RATING, salary: this.playerService.getRookieSalary(league.rank) }
        }
        const rating = leaguePLSS.reduce((total, pls) => total + pls.overallRating, 0) / leaguePLSS.length
        const salary = leaguePLSS.reduce((total, pls) => total + BigInt(pls.contractYear.salary), 0n) / BigInt(leaguePLSS.length)
        return { rating: rating, salary: salary }
    }

    rolloverTeamToNextSeason(team: Team, season: Season, nextSeason: Season, nextLeague: League, currentPLSS: PlayerLeagueSeason[], games: number, contractAverages?:{ rating:number, salary:bigint }): { tls: TeamLeagueSeason, plss: PlayerLeagueSeason[] } {

        return this.schemaService.transaction(() => {
            let teamSeasonId: TeamSeasonId = {
                teamId: team._id,
                seasonId: season._id
            }

            let lastSeason: TeamLeagueSeason = this.teamLeagueSeasonService.getByTeamSeasonId(teamSeasonId)

            if (!lastSeason) {
                throw new Error("Team does not have a league season record for the previous season.")
            }

            let tls: TeamLeagueSeason = this.createTeamLeagueSeasonForNextSeason(team, lastSeason, nextSeason, nextLeague, games)

            let nextPLSS: PlayerLeagueSeason[] = []

            const averages = contractAverages ?? this.getLeagueContractAverages(nextLeague, this.playerLeagueSeasonService.getMostRecentBySeason(season))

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
                    nextLeague._id,
                    averages.rating,
                    averages.salary
                )

                if (!nextPLS || !nextPLS.teamId) {
                    this.teamTransactionService.cancelPendingMarketOffersForPlayer(player)
                    this.removeExpiredPlayerFromRoster(tls, pls.playerId)
                    this.offchainEventService.createPlayerDropTransferEvent(team._id, player._id, uuidv4())
                }

                if (nextPLS) {
                    nextPLSS.push(nextPLS)
                }
            }

            let roster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, nextSeason)

            this.financeService.setFinancialProjections(tls, nextLeague, lastSeason.city, lastSeason.stadium, this.financeService.calculateProjectedPayroll(roster), team.developmentStrategy.budgetPercent)

            this.teamLeagueSeasonService.put(tls)

            return {
                tls: tls,
                plss: nextPLSS
            }
        })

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

    private createTeamLeagueSeasonForNextSeason(team: Team, lastSeason: TeamLeagueSeason, nextSeason: Season, league: League, games: number): TeamLeagueSeason {

        let existing: TeamLeagueSeason = this.teamLeagueSeasonService.getByTeamSeason(team, nextSeason)

        if (existing) {
            return existing
        }

        let financeSeason: FinanceSeason = this.financeService.getDefaultFinanceSeason(games)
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

    private removeExpiredPlayerFromRoster(tls:TeamLeagueSeason, playerId:string): void {

        for (let lineup of tls.lineups) {
            lineup.order = lineup.order.map(p => p?._id == playerId ? { position: p.position } : p)
            lineup.rotation = lineup.rotation.map(p => p?._id == playerId ? {} : p)
            lineup.availableHitters = (lineup.availableHitters ?? []).filter(p => p?._id != playerId)
            lineup.availablePitchers = (lineup.availablePitchers ?? []).filter(p => p?.playerId != playerId)
            lineup.valid = false
        }

        tls.hasValidLineup = false
    }

    private createPlayerLeagueSeasonForNextSeason(pls: PlayerLeagueSeason, player: Player, nextSeason: Season, leagueId: string, leagueAverageRating?:number, leagueAverageSalary?:bigint): PlayerLeagueSeason {

        if (player.isRetired) return undefined

        let previousSeason = this.seasonService.get(pls.seasonId)
        if (!previousSeason?.endDate || !nextSeason.endDate) throw new Error("Season must have an end date.")

        const previousEndDate = dayjs(previousSeason.endDate).format("YYYY-MM-DD")
        const nextStartDate = dayjs(nextSeason.startDate).format("YYYY-MM-DD")
        const nextEndDate = dayjs(nextSeason.endDate).format("YYYY-MM-DD")

        player.age = pls.age + 1
        player.isRetired = player.age > PLAYER_RETIREMENT_AGE

        let contractYear:ContractYear | null = null
        let askingPrice:number | null = null
        let teamId = pls.teamId
        let userId = pls.userId

        if (teamId) {
            let contract = player.contract
            let currentYear = contract?.years.find(year => !year.complete)

            if (!contract?.startDate || !currentYear?.salary || !pls.contractYear || currentYear.startDate != pls.contractYear.startDate) {
                throw new Error(`Player ${player._id} does not have a valid current contract year.`)
            }

            currentYear.complete = true
            currentYear.endDate = previousEndDate
            pls.contractYear = { ...currentYear }

            let nextYear = contract.years.find(year => !year.complete)

            if (player.isRetired || !nextYear) {
                contract.endDate = previousEndDate
                player.completeContracts = [...(player.completeContracts ?? []), contract]
                player.contract = null
                teamId = null
                userId = null
                leagueId = null
                player.lastTeamChange = nextSeason.startDate
            } else {
                let league = this.leagueService.get(leagueId)
                if (!league) throw new Error("Next contract league not found.")

                nextYear.startDate = nextStartDate
                nextYear.endDate = nextEndDate

                const rookieSalary = this.playerService.getRookieSalary(league.rank)
                if (nextYear.isPreArbitration) {
                    nextYear.salary = rookieSalary.toString()
                } else if (nextYear.isArbitration) {
                    if (leagueAverageRating == null || leagueAverageSalary == null) throw new Error("Missing league arbitration averages.")
                    const salary = this.playerService.getArbitrationSalary(player.overallRating, leagueAverageRating, leagueAverageSalary, rookieSalary)
                    nextYear.salary = salary.toString()
                }

                if (nextYear.salary == null) throw new Error("Next contract year does not have a salary.")
                contractYear = { ...nextYear }
            }
        } else if (userId || player.contract?.startDate) {
            throw new Error(`Player ${player._id} has a signed contract without a team.`)
        }

        pls.endDate = previousSeason.endDate
        this.playerLeagueSeasonService.put(pls)

        if (player.isRetired) {
            player.contract = null
            this.playerService.put(player)
            return undefined
        }

        if (!teamId) {
            leagueId = null
            userId = null
            player.lastTeamChange = player.lastTeamChange ?? pls.startDate
            const daysFreeAgent = this.playerService.getDaysFreeAgent(player, pls.startDate, new Date(nextSeason.startDate))
            this.playerService.createFreeAgentContract(player, PLAYER_LEAGUE_AVERAGE_RATING, daysFreeAgent, this.playerService.getYearsContractAsk(player.age))
            askingPrice = Number(ethers.formatUnits(player.contract.years[0].salary, "ether"))
        }

        let nextSeasonPLS:PlayerLeagueSeason = {
            _id: uuidv4(),
            playerId: pls.playerId,
            seasonId: nextSeason._id,
            leagueId: leagueId,
            teamId: teamId,
            userId: userId,
            contractYear: contractYear,
            askingPrice: askingPrice,
            seasonIndex: 1,
            primaryPosition: pls.primaryPosition,
            overallRating: player.overallRating,
            hittingRatings: player.hittingRatings,
            pitchRatings: player.pitchRatings,
            ratingHistory: this.playerLeagueSeasonService.createRatingHistory(player, 1),
            potentialOverallRating: pls.potentialOverallRating,
            potentialHittingRatings: pls.potentialHittingRatings,
            potentialPitchRatings: pls.potentialPitchRatings,
            startDate: nextSeason.startDate,
            endDate: nextSeason.endDate,
            age: player.age,
            percentileRatings: null,
            dateCreated: null,
            lastUpdated: null,
            seasonStats: {
                //@ts-ignore
                hitting: this.statService.mergeHitResultsToStatLine({}, {}),
                //@ts-ignore
                pitching: this.statService.mergePitchResultsToStatLine({}, {})
            },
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


                this.playerService.createFreeAgentContract(player, PLAYER_LEAGUE_AVERAGE_RATING, 0, years)
                player.lastTeamChange = season.startDate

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




interface DailyWork {
    teams: Map<string, Team>
    tlss: Map<string, TeamLeagueSeason>
    rosters: Map<string, PlayerLeagueSeason[]>
    players: Map<string, Player>


    events: CreateWithId<OffchainEvent>[]
    notifications: Create<Notification>[]
    completedPlayers: Map<string, PlayerLeagueSeason>
    balances: Map<string, bigint>
    changedTeams: Set<string>
}
