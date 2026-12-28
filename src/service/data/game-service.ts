import { inject, injectable } from "inversify"

import {  BaseRunners,  OverallRecord, STANDARD_INNINGS, } from "../enums.js"

import { GameRepository } from "../../repository/game-repository.js"
import { SeedService } from "./seed-service.js"


import { GameTeamRepository } from "../../repository/game-team-repository.js"

import { GameSharedService } from "../shared/game-shared-service.js"
import type { Game as SimGame, PitchEnvironmentTarget, LastPlay, UpcomingMatchup, GamePlayer, Play, Score, StartGameCommand, Player as SimPlayer } from 'baseball-sim-engine';
import pitchEnvironmentTargetJson from "../../pitch_environment_target.json" with { type: "json" }
import { AtBatInfo, HomeAway, PitchingRoleType } from 'baseball-sim-engine';

import { v4 as uuidv4 } from 'uuid';
import { SimSharedService } from "../shared/sim-shared-service.js"
import { Team, League, Season, TeamLeagueSeason, GamePitchResult, GameHitResult, Game, GameTeam, GameTeamInfo, PlayerLeagueSeason, CreateWithId } from "../../repository/dtos.js"


import { PlayerLeagueSeasonService } from "./player-league-season-service.js"
import { SeasonService } from "./season-service.js"
import { PlayerService } from "./player-service.js"

@injectable()
class GameService {

    @inject("GameRepository")
    private gameRepository:GameRepository

    @inject("GameTeamRepository")
    private gameTeamRepository:GameTeamRepository


    constructor(
        private seedService:SeedService,
        private gameSharedService:GameSharedService,
        private simSharedService:SimSharedService,
        private playerLeagueSeasonService:PlayerLeagueSeasonService,
        private seasonService:SeasonService,
        private playerService:PlayerService
    ) { }

    get(_id:string) {
        return this.gameRepository.get(_id)
    }

    getByIds(_ids:string[]) {
        return this.gameRepository.getByIds(_ids)
    }

    put(game:Game) {
        return this.gameRepository.put(game)
    }

    putAll(games: Game[]): void {
        this.gameRepository.putAll(games)
    }

    getReadyForIncrementIds() {
        return this.gameRepository.getReadyForIncrementIds()
    }

    getLastUpdate() : Date | undefined {
        return this.gameRepository.getLastUpdate()
    }

    getUpdatedSince(date:Date) : Game[] {

        let ids = this.gameRepository.getIdsUpdatedSince(date)
        if (ids.length == 0) return []

        let games:Game[] = this.gameRepository.getByIds(ids)
        
        //Sort so it matches ids order
        games.sort(function(a,b) {
            return ids.indexOf( a._id ) - ids.indexOf( b._id )
        })

        return games

    }

    getCreatedSince(date:Date) : Game[] {

        let ids = this.gameRepository.getIdsCreatedSince(date)
        if (ids.length == 0) return []

        let games:Game[] = this.gameRepository.getByIds(ids)
        
        //Sort so it matches ids order
        games.sort(function(a,b) {
            return ids.indexOf( a._id ) - ids.indexOf( b._id )
        })

        return games

    }


    getRecentScheduledDate() : Date | undefined {
        return this.gameRepository.getRecentScheduledDate()
    }

    getByLeague(league:League, options: { limit?: number, offset?: number } = {}) {

        let ids = this.gameRepository.getByLeagueIds(league, options)
        if (ids.length == 0) return []

        let games:Game[] = this.gameRepository.getByIds(ids)
        
        //Sort so it matches ids order
        games.sort(function(a,b) {
            return ids.indexOf( a._id ) - ids.indexOf( b._id )
        })

        return games
    }

    getByDateAndTeam(date:Date, team:Team) {

        let ids = this.gameRepository.getByDateAndTeamIds(date, [team])
        if (ids.length == 0) return []

        let games:Game[] = this.gameRepository.getByIds(ids)
        
        //Sort so it matches ids order
        games.sort(function(a,b) {
            return ids.indexOf( a._id ) - ids.indexOf( b._id )
        })

        return games
    }

    getByDatesAndTeam(dates:Date[], team:Team) {

        let ids = this.gameRepository.getByDatesAndTeamIds(dates, [team])
        if (ids.length == 0) return []

        let games:Game[] = this.gameRepository.getByIds(ids)
        
        //Sort so it matches ids order
        games.sort(function(a,b) {
            return ids.indexOf( a._id ) - ids.indexOf( b._id )
        })

        return games
    }

    getByDateAndTeams(date:Date, teams:Team[]) {

        let ids = this.gameRepository.getByDateAndTeamIds(date, teams)
        if (ids.length == 0) return []

        let games:Game[] = this.gameRepository.getByIds(ids)
        
        //Sort so it matches ids order
        games.sort(function(a,b) {
            return ids.indexOf( a._id ) - ids.indexOf( b._id )
        })

        return games
    }

    getRecentByTeam(team:Team, options: { limit?: number, offset?: number } = {}) {

        let ids = this.gameRepository.getRecentIdsByTeam(team, options.limit, options.offset)
        if (ids.length == 0) return []

        let games:Game[] = this.gameRepository.getByIds(ids)
        
        //Sort so it matches ids order
        games.sort(function(a,b) {
            return ids.indexOf( a._id ) - ids.indexOf( b._id )
        })

        return games
    }

    getByDatesAndTeams(dates:Date[], teams:Team[]) {

        let ids = this.gameRepository.getByDatesAndTeamIds(dates, teams)
        if (ids.length == 0) return []

        let games:Game[] = this.gameRepository.getByIds(ids)
        
        //Sort so it matches ids order
        games.sort(function(a,b) {
            return ids.indexOf( a._id ) - ids.indexOf( b._id )
        })

        return games
    }

    getIdsByLeagueAndSeason(league: League, season: Season): string[] {
        return this.gameRepository.getIdsByLeagueAndSeason(league, season)
    }

    getByTeamAndSeason(team:Team, season:Season) {

        let ids = this.gameRepository.getIdsByTeamAndSeason(team, season)
        if (ids.length == 0) return []

        let games:Game[] = this.gameRepository.getByIds(ids)
        
        //Sort so it matches ids order
        games.sort(function(a,b) {
            return ids.indexOf( a._id ) - ids.indexOf( b._id )
        })

        return games
    }


    getIdsByDate(date:Date) {
        return this.gameRepository.getByDateIds(date)
    }

    getInProgressByTeam(team:Team) : Game[] {

        let ids = this.gameRepository.getInProgressIdsByTeam(team)
        if (ids.length == 0) return []

        let games:Game[] = this.gameRepository.getByIds(ids)
        
        //Sort so it matches ids order
        games.sort(function(a,b) {
            return ids.indexOf( a._id ) - ids.indexOf( b._id )
        })

        return games

    }

    getUnfinishedByDateIds(date:Date): string[] {
        return this.gameRepository.getUnfinishedByDateIds(date)
    }

    getUnfinishedByDateAndLeagueIds(date:Date, league:League): string[] {
        return this.gameRepository.getUnfinishedByDateAndLeagueIds(date, league)
    }

    getUnfinishedByLeagueIds(league:League): string[] {
        return this.gameRepository.getUnfinishedByLeagueIds(league)
    }

    getResultsByDate(date:Date) : { winningTeamId:string | null, losingTeamId:string | null }[]  {
        return this.gameRepository.getResultsByDate(date)
    }

    getPreviousDatesWithUnfinishedGames(date:Date): string[] {
        return this.gameRepository.getPreviousDatesWithUnfinishedGames(date)
    }

    getCompleteAndUnfinishedByDateIds(date:Date): string[] {
        return this.gameRepository.getCompleteAndUnfinishedByDateIds(date)
    }

    getInProgressIdsByDate(date:Date) : string[] {
        return this.gameRepository.getInProgressIdsByDate(date)
    }

    updateGameRatings(games:Game[]) {
        return this.gameRepository.updateGameRatings(games)
    }

    getGameCountsByTeamSeason(team:Team, season:Season, date:Date) {
        return this.gameRepository.getGameCountsByTeamSeason(team, season, date)
    }

    getGames(league:League, options: { limit?: number, offset?: number } = {}) : GameSummaryViewModel[] {

        let games = this.getByLeague(league, options)

        return games.map( g => this.getGameSummaryViewModel(g))

    }

    public createSimulation(game:Game, plss?:PlayerLeagueSeason[], season?:Season): SimGame {

        if (!game.isStarted) return this.createEmptySimulation(game)

        const command = this.getStartGameCommand(game, plss, season)
        this.simSharedService.startGame(command)

        return command.game
    }

    public getStartGameCommand(game:Game, plss?:PlayerLeagueSeason[], season?:Season): StartGameCommand {

        if (!game.startDate || !game.home?.startingLineup || !game.away?.startingLineup || !game.home.currentPitcherId || !game.away.currentPitcherId) {
            throw new Error("Game starting state is missing.")
        }

        season = season ?? this.seasonService.get(game.seasonId)

        if (!season || season._id != game.seasonId) throw new Error("Game season is missing.")

        const date = new Date(game.startDate)
        const seasonDay = this.playerLeagueSeasonService.getSeasonDay(date, season)
        const roster = plss ?? this.playerLeagueSeasonService.getByTeamsSeasonAtDate([game.home, game.away], season, date)

        const getPlayers = (team:GameTeamInfo): SimPlayer[] => {
            return roster.filter(pls => pls.teamId == team._id && pls.seasonId == season._id)
                .sort((a, b) => a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0)
                .map(pls => this.buildHistoricalPlayer(pls, seasonDay))
        }

        const getTeam = (team:GameTeamInfo) => ({
            _id: team._id,
            name: team.name,
            abbrev: team.abbrev,
            colors: { color1: team.color1, color2: team.color2 }
        })

        const getTeamOptions = (team:GameTeamInfo) => structuredClone({
            logoId: team.logoId,
            owner: team.owner,
            finances: team.finances,
            cityName: team.cityName,
            seasonRating: { before: team.seasonRating?.before },
            longTermRating: { before: team.longTermRating?.before },
            overallRecord: { before: team.overallRecord?.before }
        })

        const simulation = this.createEmptySimulation(game)

        return {
            game: simulation,
            home: getTeam(game.home),
            homeTeamOptions: getTeamOptions(game.home),
            homePlayers: getPlayers(game.home),
            homeLineup: structuredClone(game.home.startingLineup),
            homeStartingPitcher: { _id: game.home.currentPitcherId },
            homeAvailablePitchers: structuredClone(game.home.availablePitchers ?? []),
            away: getTeam(game.away),
            awayTeamOptions: getTeamOptions(game.away),
            awayPlayers: getPlayers(game.away),
            awayLineup: structuredClone(game.away.startingLineup),
            awayStartingPitcher: { _id: game.away.currentPitcherId },
            awayAvailablePitchers: structuredClone(game.away.availablePitchers ?? []),
            pitchEnvironmentTarget: simulation.pitchEnvironmentTarget,
            useDH: game.useDH ?? false,
            date: date
        }
    }

    private buildHistoricalPlayer(pls:PlayerLeagueSeason, seasonDay:number): SimPlayer {

        const player = pls.player
        const ratings = this.playerLeagueSeasonService.getRatingsForSeasonDay(pls, seasonDay)

        return {
            _id: pls.playerId,
            firstName: player.firstName,
            lastName: player.lastName,
            fullName: player.fullName,
            displayName: player.displayName,
            primaryPosition: pls.primaryPosition,
            zodiacSign: player.zodiacSign,
            throws: player.throws,
            hits: player.hits,
            isRetired: false,
            stamina: ratings.stamina,
            maxPitchCount: ratings.maxPitchCount,
            overallRating: ratings.overallRating,
            pitchRatings: structuredClone(ratings.pitchRatings),
            hittingRatings: structuredClone(ratings.hittingRatings),
            age: pls.age
        }
    }

    private createEmptySimulation(game:Game): SimGame {

        const getTeam = (team:GameTeamInfo) => {
            if (!team) return team
            const { startingLineup, ...info } = team
            return structuredClone(info)
        }

        const simulation:SimGame = {
            _id: game._id,
            away: getTeam(game.away),
            home: getTeam(game.home),
            count: { balls: 0, strikes: 0, outs: 0 },
            score: { away: 0, home: 0 },
            halfInnings: [],
            playIndex: 0,
            pitchEnvironmentTarget: structuredClone(pitchEnvironmentTargetJson as unknown as PitchEnvironmentTarget),
            currentInning: 1,
            isStarted: false,
            isTopInning: true,
            isComplete: false,
            isFinished: false,
            substitutions: [],
            useDH: game.useDH ?? false,
            startDate: game.startDate == null ? undefined : new Date(game.startDate),
            gameDate: game.gameDate == null ? undefined : new Date(game.gameDate)
        }
        this.simSharedService.initGame(simulation)
        return simulation
    }

    simulateGame(game:Game): SimGame {
        if (game.seed == null) throw new Error("Game seed is missing.")
        if (!game.isStarted) {
            throw new Error("Game starting state is missing.")
        }
        const simulation = this.createSimulation(game)
        const rng = this.seedService.getRNG(game.seed)
        this.incrementGame(simulation, true, rng)
        this.simSharedService.finishGame(simulation)
        return simulation
    }

    replayGame(game:Game): SimGame {
        if (!game.isComplete) throw new Error("Game is not complete.")
        const simulation = this.simulateGame(game)
        if (simulation.score.home != game.score?.home || simulation.score.away != game.score?.away || simulation.winningTeamId != game.winningTeamId) {
            throw new Error("Replayed game does not match the stored result.")
        }
        return simulation
    }

    incrementGame(game:SimGame, completeGame:boolean, rng) {
        
        game.isStarted = true
        game.currentSimDate = new Date(new Date().toUTCString())
        
        if (completeGame) {

            //Simulate the entire rest of the game.
            while(!game.isComplete) {
                this.simSharedService.simPitch(game, rng)
            }

        } else {

            //Just increment a single pitch
            this.simSharedService.simPitch(game, rng)
        }

        
    }

    getGameViewModel(record:Game) : GameViewModel {

        const game = record.isComplete ? this.replayGame(record) : this.createSimulation(record)

        let linescore = this.getLineScore(game)
        let baseRunners:BaseRunners = this.getBaserunners(game)
        let matchup:UpcomingMatchup = this.simSharedService.getUpcomingMatchup(game)
        let plays:LastPlay[] = this.simSharedService.getLastPlays(game)

        return {
            game: game,
            linescore: linescore,
            baseRunners: baseRunners,
            matchup: matchup,
            plays: plays
        }

    }


    getLineScore(game:SimGame) {

        let away = [game.away.name, '', '', '', '', '', '', '', '', '', 0, 0, 0]
        let home = [game.home.name, '', '', '', '', '', '', '', '', '', 0, 0, 0]

        //Set inning scores
        for (let halfInning of game.halfInnings) {

            if (halfInning.top) {

                if (halfInning.num > STANDARD_INNINGS) {
                    away.splice(halfInning.num, 0, 0)
                    home.splice(halfInning.num, 0, 0)
                }

                away[halfInning.num] = halfInning?.linescore?.runs ? halfInning?.linescore?.runs : 0
            } else {
                home[halfInning.num] = halfInning?.linescore.runs ? halfInning?.linescore?.runs : 0
            }

        }

        //Set total score
        away[Math.max(game.currentInning + 1, 10)] = game.score.away
        home[Math.max(game.currentInning + 1, 10)] = game.score.home

        //Set hits
        away[Math.max(game.currentInning + 2, 11)] = game.halfInnings.filter(i => i.top == true)?.map(i => i.plays.filter(p => AtBatInfo.isHit(p.result))?.length || 0)?.reduce((acc, num) => acc + num, 0)
        home[Math.max(game.currentInning + 2, 11)] = game.halfInnings.filter(i => i.top == false)?.map(i => i.plays.filter(p => AtBatInfo.isHit(p.result))?.length || 0)?.reduce((acc, num) => acc + num, 0)

        return {
            away: away,
            home: home 
        }

    }


    getBaserunners(game:SimGame) : BaseRunners {

        if (game.isTopInning) {

            return {
                first: game.away.runner1BId ? this.simSharedService.buildGamePlayerBio( game.away.players.find(p => p._id == game.away.runner1BId) ) : undefined,
                second: game.away.runner2BId ? this.simSharedService.buildGamePlayerBio( game.away.players.find(p => p._id == game.away.runner2BId) ) : undefined,
                third: game.away.runner3BId ? this.simSharedService.buildGamePlayerBio( game.away.players.find(p => p._id == game.away.runner3BId) ) : undefined,
            }


        } else {

            return {
                first: game.home.runner1BId ? this.simSharedService.buildGamePlayerBio( game.home.players.find(p => p._id == game.home.runner1BId) ): undefined,
                second: game.home.runner2BId ? this.simSharedService.buildGamePlayerBio( game.home.players.find(p => p._id == game.home.runner2BId) ) : undefined,
                third: game.home.runner3BId ? this.simSharedService.buildGamePlayerBio( game.home.players.find(p => p._id == game.home.runner3BId) ) : undefined,
            }

        }

    }    

    getGameSummaryViewModel(game:Game) : GameSummaryViewModel {

        const simulation = this.createEmptySimulation(game)
        simulation.score = game.score ?? { away: 0, home: 0 }
        let linescore = this.getLineScore(simulation)
        let baseRunners:BaseRunners = {} as BaseRunners
        
        let matchup:UpcomingMatchup 



        let plays:LastPlay[] = []

        let play = plays?.length > 0 ? plays[plays.length -1] : undefined

        const pitcherIds = [game.away.currentPitcherId, game.home.currentPitcherId].filter(id => id != null)
        const pitchers = pitcherIds.length ? this.playerService.getByIds(pitcherIds) : []
        const awayPitcher = pitchers.find(p => p._id == game.away.currentPitcherId)
        const homePitcher = pitchers.find(p => p._id == game.home.currentPitcherId)

        let wpa 

        if (play?.play?.result) {
            wpa = this.simSharedService.getWPAFromPlay(play.play, matchup.hitter, matchup.pitcher, game.isComplete)
        }

        let result:GameSummaryViewModel = {
            _id: game._id,
            isStarted: game.isStarted,
            isFinished: game.isFinished,
            isTopInning: simulation.isTopInning,
            currentInning: simulation.currentInning,
            score: game.score,
            away: {
                _id: game.away._id,
                logoId: game.away.logoId,
                name: game.away.name,
                cityName: game.away.cityName,
                abbrev: game.away.abbrev,
                seasonRating: game.away.seasonRating,
                longTermRating: game.away.longTermRating,
                overallRecord: {
                    before: game.away.overallRecord.before,
                    after: game.away.overallRecord.after
                },
                owner: game.away.owner,
                color1: game.away.color1,
                color2: game.away.color2
            },

            home: {
                _id: game.home._id,
                logoId: game.home.logoId,
                name: game.home.name,
                cityName: game.home.cityName,
                abbrev: game.home.abbrev,
                seasonRating: game.home.seasonRating,
                longTermRating: game.home.longTermRating,
                overallRecord: {
                    before: game.home.overallRecord.before,
                    after: game.home.overallRecord.after
                },
                owner: game.home.owner,
                color1: game.home.color1,
                color2: game.home.color2
            },
            startDate: game.startDate == null ? undefined : new Date(game.startDate),
            baseRunners: baseRunners,
            matchup: matchup,
            play: play,

            linescoreViewModel: {
                currentInning: simulation.currentInning,
                isTopInning: simulation.isTopInning,
                isComplete: game.isComplete,
                awayName: game.away.name,
                homeName: game.home.name,
                linescore: linescore,
                wpa: wpa
            }
        }

        if (awayPitcher) {
            result.away.pitcher = {
                _id: awayPitcher._id,
                name: awayPitcher.displayName
            } 
        }

        if (homePitcher) {
            result.home.pitcher = {
                _id: homePitcher._id,
                name: homePitcher.displayName
            } 
        }


        return result

    }
   
    buildTeamInfo(tls:TeamLeagueSeason, color1:string, color2:string, homeAway:HomeAway) : GameTeamInfo {

        let teamInfo:GameTeamInfo = {
            finances: {},
            logoId: tls.logoId,
            _id: tls.team._id,
            name: tls.team.name,
            abbrev: tls.team.abbrev,
            cityName: tls.city?.name,
            owner: { _id: tls.team.userId },


            seasonRating: {
                before:tls.seasonRating.rating
            },
        
            longTermRating: {
                before:tls.longTermRating.rating
            },
        
            overallRecord: {
                before: structuredClone(tls.overallRecord),
            },

            homeAway: homeAway,

            color1: color1,
            color2: color2

        }


        return teamInfo

    }
    
    scheduleGame(command:GameScheduleCommand) : Game {
        
        let game:Game = {
            _id: uuidv4(),
            seed: null,
            away: null,
            home: null,
            score: { away: 0, home: 0 },
            isStarted: false,
            isComplete: false,
            isFinished: false,
            seasonId: command.season._id,
            leagueId: command.league._id,
            stadiumId: null,
            winningPitcherId: null,
            losingPitcherId: null,
            winningTeamId: null,
            losingTeamId: null,
            currentSimDate: null,
            startDate: null,
            gameDate: null,
            useDH: false,
            lastUpdated: null,
            dateCreated: null
        }





        //Set teams on game.
        game.away = this.buildTeamInfo(command.awayTLS, command.awayTLS.team.colors.color1, command.awayTLS.team.colors.color2, HomeAway.AWAY)            
        game.home = this.buildTeamInfo(command.homeTLS, command.homeTLS.team.colors.color1, command.homeTLS.team.colors.color2, HomeAway.HOME)

        game.startDate = command.startDate?.toISOString() ?? null
        game.gameDate = command.startDate?.toISOString().slice(0, 10) ?? null
        game.seasonId = command.season._id
        game.leagueId = command.league._id
        game.stadiumId = command.homeTLS.stadiumId

        game = this.put(game)


        //Create association to teams        
        let homeGameTeam:CreateWithId<GameTeam> = {
            gameId: game._id,
            teamId: game.home._id
        }

        let awayGameTeam:CreateWithId<GameTeam> = {
            gameId: game._id,
            teamId: game.away._id
        }

        this.gameTeamRepository.create(homeGameTeam)
        this.gameTeamRepository.create(awayGameTeam)

        return game        
    }

    


    createHitResult(game:Game, player:GamePlayer) : GameHitResult {

        let result:Partial<GameHitResult> = player.hitResult

        return {
            gameId: game._id,
            teamId: player.teamId,
            playerId: player._id,
            age: player.age,
            teamWins: result.teamWins ?? 0,
            teamLosses: result.teamLosses ?? 0,
            pa: result.pa ?? 0,
            atBats: result.atBats ?? 0,
            hits: result.hits ?? 0,
            singles: result.singles ?? 0,
            doubles: result.doubles ?? 0,
            triples: result.triples ?? 0,
            homeRuns: result.homeRuns ?? 0,
            runs: result.runs ?? 0,
            rbi: result.rbi ?? 0,
            bb: result.bb ?? 0,
            sbAttempts: result.sbAttempts ?? 0,
            sb: result.sb ?? 0,
            cs: result.cs ?? 0,
            hbp: result.hbp ?? 0,
            so: result.so ?? 0,
            lob: result.lob ?? 0,
            sacBunts: result.sacBunts ?? 0,
            sacFlys: result.sacFlys ?? 0,
            groundOuts: result.groundOuts ?? 0,
            flyOuts: result.flyOuts ?? 0,
            lineOuts: result.lineOuts ?? 0,
            outs: result.outs ?? 0,
            groundBalls: result.groundBalls ?? 0,
            lineDrives: result.lineDrives ?? 0,
            flyBalls: result.flyBalls ?? 0,
            gidp: result.gidp ?? 0,
            po: result.po ?? 0,
            assists: result.assists ?? 0,
            outfieldAssists: result.outfieldAssists ?? 0,
            csDefense: result.csDefense ?? 0,
            doublePlays: result.doublePlays ?? 0,
            e: result.e ?? 0,
            passedBalls: result.passedBalls ?? 0,
            wpa: result.wpa ?? null,
            pitches: result.pitches ?? 0,
            balls: result.balls ?? 0,
            strikes: result.strikes ?? 0,
            fouls: result.fouls ?? 0,
            inZone: result.inZone ?? 0,
            swings: result.swings ?? 0,
            swingAtBalls: result.swingAtBalls ?? 0,
            swingAtStrikes: result.swingAtStrikes ?? 0,
            ballsInPlay: result.ballsInPlay ?? 0,
            inZoneContact: result.inZoneContact ?? 0,
            outZoneContact: result.outZoneContact ?? 0,
            totalPitchQuality: result.totalPitchQuality ?? 0,
            totalPitchPowerQuality: result.totalPitchPowerQuality ?? 0,
            totalPitchLocationQuality: result.totalPitchLocationQuality ?? 0,
            totalPitchMovementQuality: result.totalPitchMovementQuality ?? 0,
            overallRatingBefore: player.overallRating.before ?? null,
            overallRatingAfter: null,
            careerStats: null,
            startDate: game.startDate,
            lastUpdated: null,
            dateCreated: null
        }

    }

    createPitchResult(game:Game, player:GamePlayer) : GamePitchResult {

        let result:Partial<GamePitchResult> = player.pitchResult

        return {
            gameId: game._id,
            teamId: player.teamId,
            playerId: player._id,
            age: player.age,
            teamWins: result.teamWins ?? 0,
            teamLosses: result.teamLosses ?? 0,
            starts: result.starts ?? 0,
            wins: result.wins ?? 0,
            losses: result.losses ?? 0,
            saves: result.saves ?? 0,
            bs: result.bs ?? 0,
            outs: result.outs ?? 0,
            er: result.er ?? 0,
            so: result.so ?? 0,
            hits: result.hits ?? 0,
            bb: result.bb ?? 0,
            sho: result.sho ?? 0,
            cg: result.cg ?? 0,
            hbp: result.hbp ?? 0,
            singles: result.singles ?? 0,
            doubles: result.doubles ?? 0,
            triples: result.triples ?? 0,
            battersFaced: result.battersFaced ?? 0,
            atBats: result.atBats ?? 0,
            runs: result.runs ?? 0,
            homeRuns: result.homeRuns ?? 0,
            groundOuts: result.groundOuts ?? 0,
            flyOuts: result.flyOuts ?? 0,
            lineOuts: result.lineOuts ?? 0,
            groundBalls: result.groundBalls ?? 0,
            lineDrives: result.lineDrives ?? 0,
            flyBalls: result.flyBalls ?? 0,
            sacFlys: result.sacFlys ?? 0,
            wpa: result.wpa ?? null,
            wildPitches: result.wildPitches ?? 0,
            pitches: result.pitches ?? 0,
            strikes: result.strikes ?? 0,
            balls: result.balls ?? 0,
            fouls: result.fouls ?? 0,
            inZone: result.inZone ?? 0,
            swings: result.swings ?? 0,
            swingAtBalls: result.swingAtBalls ?? 0,
            swingAtStrikes: result.swingAtStrikes ?? 0,
            ballsInPlay: result.ballsInPlay ?? 0,
            inZoneContact: result.inZoneContact ?? 0,
            outZoneContact: result.outZoneContact ?? 0,
            totalPitchQuality: result.totalPitchQuality ?? 0,
            totalPitchPowerQuality: result.totalPitchPowerQuality ?? 0,
            totalPitchLocationQuality: result.totalPitchLocationQuality ?? 0,
            totalPitchMovementQuality: result.totalPitchMovementQuality ?? 0,
            overallRatingBefore: player.overallRating.before ?? null,
            overallRatingAfter: null,
            careerStats: null,
            startDate: game.startDate,
            lastUpdated: null,
            dateCreated: null
        }

    }


    getPlayByPlay(game) {
        return this.gameSharedService.getPlayByPlay(game)
    }

    getPlayMetadata(game, play:Play) {
        return this.gameSharedService.getPlayMetadata(game, play)
    }

    public getPitchingRole(game: Game, gamePlayer: GamePlayer): PitchingRoleType {

        let team = game.away._id == gamePlayer.teamId
            ? game.away
            : game.home

        let bullpenRole = team.availablePitchers?.find(p => p.playerId == gamePlayer._id)

        if (bullpenRole) {
            return bullpenRole.role
        }

        return PitchingRoleType.STARTER

    }    

}



interface GameScheduleCommand {
    awayTLS:TeamLeagueSeason
    homeTLS:TeamLeagueSeason
    startDate?:Date
    season:Season
    league:League
}


interface GameViewModel {
    game:SimGame
    linescore
    baseRunners:BaseRunners
    matchup:UpcomingMatchup
    plays:LastPlay[]
}

interface GameSummaryViewModel {
    _id:string
    isStarted:boolean
    isFinished:boolean
    away:TeamSummary
    home:TeamSummary
    startDate:Date
    baseRunners:BaseRunners
    matchup:UpcomingMatchup
    play:LastPlay
    linescoreViewModel
    score:Score
    isTopInning:boolean
    currentInning:number

}

// interface GamesViewModel {
//     inProgress:GameSummaryViewModel[]
//     scheduled: GameSummaryViewModel[]
//     finished: GameSummaryViewModel[]
// }

interface TeamSummary {
    _id:string
    logoId:string
    name:string
    abbrev:string
    cityName:string
    pitcher?: {
        _id:string
        name:string
    }
    seasonRating:{
        before?:number
        after?:number
    }
    longTermRating: {
        before?:number
        after?:number
    }
    overallRecord:{
        before:OverallRecord
        after:OverallRecord
    }
    color1:string
    color2:string
    owner?:{ _id:string }
}





export {
    GameService, LastPlay, GameViewModel, GameSummaryViewModel
}

