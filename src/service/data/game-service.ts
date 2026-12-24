import { inject, injectable } from "inversify"

import {  BaseRunners, TeamInfo,  OverallRecord, STANDARD_INNINGS, } from "../enums.js"

import { GameRepository } from "../../repository/game-repository.js"
import { SeedService } from "./seed-service.js"


import { GameTeamRepository } from "../../repository/game-team-repository.js"

import { GamePlayerRepository } from "../../repository/game-player-repository.js"
import { GameSharedService } from "../shared/game-shared-service.js"
import type { LastPlay, UpcomingMatchup, GamePlayer, Play, Score } from 'baseball-sim-engine';
import { AtBatInfo, HomeAway, PitchingRoleType } from 'baseball-sim-engine';

import { v4 as uuidv4 } from 'uuid';
import { SimSharedService } from "../shared/sim-shared-service.js"
import { Team, League, Season, TeamLeagueSeason, GamePitchResult, GameHitResult, Game, GameTeam, GamePlayer as GP, CreateWithId } from "../../repository/dtos.js"


@injectable()
class GameService {

    @inject("GameRepository")
    private gameRepository:GameRepository

    @inject("GameTeamRepository")
    private gameTeamRepository:GameTeamRepository

    @inject("GamePlayerRepository")
    private gamePlayerRepository: GamePlayerRepository


    constructor(
        private seedService:SeedService,
        private gameSharedService:GameSharedService,
        private simSharedService:SimSharedService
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

    getNoSummary(options: { limit?: number, offset?: number } = {}) {

        let ids = this.gameRepository.getIdsNoSummary(options)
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

    incrementGame(game:Game, completeGame:boolean, rng) {
        
        game.isStarted = true
        game.currentSimDate = new Date(new Date().toUTCString()).toISOString()
        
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

    getGameViewModel(game:Game) : GameViewModel {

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


    getLineScore(game:Game) {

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


    getBaserunners(game:Game) : BaseRunners {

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

        let linescore = this.getLineScore(game)
        let baseRunners:BaseRunners = this.getBaserunners(game)
        
        let matchup:UpcomingMatchup 

        if (game.isStarted) {
            matchup = this.simSharedService.getUpcomingMatchup(game)
        }

        let plays:LastPlay[] = this.simSharedService.getLastPlays(game)

        let play = plays?.length > 0 ? plays[plays.length -1] : undefined

        let awayPitcher = game.away.players?.find(p => p._id == game.away.currentPitcherId)
        let homePitcher = game.home.players?.find(p => p._id == game.home.currentPitcherId)

        let wpa 

        if (play?.play?.result) {
            wpa = this.simSharedService.getWPAFromPlay(play.play, matchup.hitter, matchup.pitcher, game.isComplete)
        }

        let result:GameSummaryViewModel = {
            _id: game._id,
            isStarted: game.isStarted,
            isFinished: game.isFinished,
            isTopInning: game.isTopInning,
            currentInning: game.currentInning,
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
                currentInning: game.currentInning,
                isTopInning: game.isTopInning,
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
   
    buildTeamInfo(tls:TeamLeagueSeason, color1:string, color2:string, homeAway:HomeAway) : TeamInfo {

        let teamInfo:TeamInfo = {
            finances: {},
            logoId: tls.logoId,
            _id: tls.team._id,
            name: tls.team.name,
            abbrev: tls.team.abbrev,
            cityName: tls.city?.name,


            seasonRating: {
                before:tls.seasonRating.rating
            },
        
            longTermRating: {
                before:tls.longTermRating.rating
            },
        
            overallRecord: {
                before: tls.overallRecord,
            },

            currentHitterIndex: 0,

            runner1BId: undefined,
            runner2BId: undefined,
            runner3BId: undefined,

            homeAway: homeAway,

            color1: color1,
            color2: color2

        }


        return teamInfo

    }
    
    scheduleGame(command:GameScheduleCommand) : Game {
        
        let game:Game = {
            _id: uuidv4(),
            away: null,
            home: null,
            count: null,
            score: null,
            halfInnings: null,
            playIndex: 0,
            pitchEnvironmentTarget: null,
            summary: null,
            currentInning: null,
            isStarted: null,
            isTopInning: null,
            isComplete: null,
            isFinished: null,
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
            substitutions: null,
            useDH: false,
            lastUpdated: null,
            dateCreated: null
        }

        this.simSharedService.initGame(game)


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

    createGamePlayers(game:Game, playerIds:string[]) {

        let gamePlayers:CreateWithId<GP>[] = []

        for (let id of playerIds) {
            let gp:CreateWithId<GP> = {
                gameId: game._id,
                playerId: id
            }
            gamePlayers.push(gp)
        }

        this.gamePlayerRepository.insertAll(gamePlayers)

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
    game:Game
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





interface SimGameCommand {

}

export {
    GameService, SimGameCommand, LastPlay, GameViewModel, GameSummaryViewModel
}

