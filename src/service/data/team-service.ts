import { inject, injectable } from "inversify";

import { Team, Player, TeamRecord, Game, League, Season, TeamLeagueSeason, PlayerLeagueSeason, User } from "../../repository/dtos.js";
import { TEAM_COLORS } from "../../repository/team-repository.js";

import { TeamRepository } from "../../repository/team-repository.js";

import {   PlayerService } from "./player-service.js";
import {  ContractType, DEFAULT_ROSTER_CONSTRAINTS, DevelopmentStrategy, FinanceSeason, GLICKO_SETTINGS, Lineup, OverallRecord, PlayerRowViewModel, Rating, SeasonInfo, TEAMS_PER_TIER, TeamViewModel, PLAYER_LEAGUE_AVERAGE_RATING } from "../enums.js";
import { GameRepository } from "../../repository/game-repository.js";
import dayjs from "dayjs";
import { FinanceService } from "../finance-service.js";
import {  ethers, Wallet } from "ethers";
import { TeamLeagueSeasonService } from "./team-league-season-service.js";
import { PlayerLeagueSeasonService } from "./player-league-season-service.js";
import { OffchainEventService } from "./offchain-event-service.js";
import { GameService, GameSummaryViewModel } from "./game-service.js";
import { v4 as uuidv4 } from 'uuid';
import { ImageService } from "./image-service.js";
import { LineupService } from "../lineup-service.js";
import { TeamQueueService } from "./team-queue-service.js";
import { StatService } from "../stat-service.js";
import { TeamSharedService } from "../shared/team-shared-service.js";
import { Colors, PitchingRoleType, Position, RotationPitcher } from 'baseball-sim-engine';
import { SeasonService } from "./season-service.js";


const MAX_ROSTER_SIZE = 13

@injectable()
class TeamService {

    @inject("TeamRepository")
    private teamRepository: TeamRepository

    @inject("GameRepository")
    private gameRepository: GameRepository


    constructor(
        private playerService: PlayerService,
        private teamLeagueSeasonService: TeamLeagueSeasonService,
        private playerLeagueSeasonService: PlayerLeagueSeasonService,
        private financeService: FinanceService,
        private seasonService:SeasonService,
        private offchainEventService:OffchainEventService,
        private gameService:GameService,
        private imageService:ImageService,
        private teamQueueService:TeamQueueService,
        private statService:StatService,
        private teamSharedService:TeamSharedService
    ) { }


    get(_id: string) : Team | undefined {
        return this.teamRepository.get(_id)
    }

    getByIds(_ids: string[]) : Team[] {
        return this.teamRepository.getByIds(_ids)
    }

    getWithCityAndStadium(_id: string) : Team | undefined {
        return this.teamRepository.getWithCityAndStadium(_id)
    }

    put(team: Team) {
        return this.teamRepository.put(team)
    }

    putAll(teams: Team[]): void {
        this.teamRepository.putAll(teams)
    }

    getByUser(user: User) : Team[] {
        return this.teamRepository.getByUser(user)
    }

    getRatings() {
        return this.teamRepository.getRatings()
    }

    getUpdatedSince(lastUpdated: Date) : Team[] {
        return this.teamRepository.getUpdatedSince(lastUpdated)
    }

    getOverallRecordsBySeason(season: Season) : TeamRecord[] {
        return this.teamRepository.getOverallRecordsBySeason(season)
    }


    getOverallRecordBySeason(team:Team, season:Season, leagueId?:string) : TeamRecord | undefined {
        return this.teamRepository.getOverallRecordBySeason(team, season, leagueId)
    }

    listByLeagueAndSeason(league: League, season: Season) {
        return this.teamRepository.listByLeagueAndSeason(league, season)
    }

    listBySeason(season: Season) : Team[] {
        return this.teamRepository.listBySeason(season)
    }

    public listUnownedTeamsBySeason(season:Season): Team[] {
        return this.teamRepository.listUnownedTeamsBySeason(season)
    }


    list(limit: number, offset: number) {
        return this.teamRepository.list(limit, offset)
    }

    count() : number {
        return this.teamRepository.count()
    }

    countByLeague(league: League) : number {
        return this.teamRepository.countByLeague(league)
    }

    getClosetRatedBot(rating:number) : Team | undefined {
        return this.teamRepository.getClosetRatedBot(rating)
    }


    getTeamIdsBySeason(season:Season) : string[] {
        return this.teamRepository.getTeamIdsBySeason(season)
    }

    getTeamIdsByGameDate(date:Date) : string[] {
        return this.teamRepository.getTeamIdsByGameDate(date)
    }

    getRatingsForIds(teamIds:string[]) {
        return this.teamRepository.getRatingsForIds(teamIds)
    }

    getSeasonHistory(team: Team) : SeasonHistory[] {

        let tlss: TeamLeagueSeason[] = this.teamLeagueSeasonService.getByTeam(team)

        return tlss.map(tls => {

            let t: TeamLeagueSeason = tls

            return {
                overallRecord: t.overallRecord,
                startDate: t.season?.startDate,
                endDate: t.season?.endDate,
                leagueRank: t.league.rank,
                rating: t.seasonRating,
                financeSeason: t.financeSeason
            }
        })
    }

    getTeamViewModel(team: Team, season: Season, seasonInfo:SeasonInfo, userOwner:User) : TeamViewModel {

        let tls: TeamLeagueSeason = this.teamLeagueSeasonService.getByTeamSeason(team, season)
        let plss: PlayerLeagueSeason[] = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)

        let t = tls

        let diamondBalance = this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)
        let nextStarter:RotationPitcher = this.getStartingPitcherFromPLS(tls.lineups[0].rotation, plss)

        let isQueued = this.teamQueueService.isTeamQueued(team)

        let games:Game[] = this.gameService.getRecentByTeam(team, Object.assign({ limit: 5 }) )

        let minimumPlayerSalary = this.playerService.getFreeAgentSalary(1, PLAYER_LEAGUE_AVERAGE_RATING, 365)

        let events = this.offchainEventService.getByTeamId(team._id, Object.assign({ limit: 5, offset: 0 }) )
        let eventsViewModel = this.offchainEventService.getOffChainEventViewModels(events, season)
        
        let plainPLSS = plss

        let inProgressGame = games.find(g => g.isStarted && !g.isFinished)

        let teamViewModel = {
            
            team: {
                _id: team._id,
                diamondBalance: diamondBalance,
                minimumPlayerSalary: minimumPlayerSalary,
                logoId: tls.logoId,
                name: team.name,
                colors: team.colors,
                abbrev: team.abbrev,
                city: t.city,
                stadium: t.stadium,
                lineups: t.lineups,
                seasonRating: t.seasonRating,
                longTermRating: t.longTermRating,
                fanInterestShortTerm: t.fanInterestShortTerm,
                fanInterestLongTerm: t.fanInterestLongTerm,
                hasValidLineup: t.hasValidLineup,
                leagueRank: t.league.rank,
                overallRank: t.overallRecord.rank + ((t.league.rank - 1) * TEAMS_PER_TIER),
                overallRecord: t.overallRecord,
                financeSeason: t.financeSeason,
                isQueued: isQueued,
                developmentStrategy: team.developmentStrategy,

                owner: {
                    _id: team.userId,
                    discordId: userOwner?.discordId,
                    discordUsername: userOwner?.discordProfile?.global_name
                }
            },
            players: plainPLSS.map(pls => this.translatePLSToPlayerRowViewModel(pls.player, pls, pls.player._id == nextStarter?._id) ),

            completedGames: games?.filter(g => g.isFinished == true).map( g => this.gameService.getGameSummaryViewModel(g)),
            inProgressGame: inProgressGame,
            eventsViewModel: eventsViewModel
        }


        return teamViewModel

    }

    public translatePLSToPlayerRowViewModel(player:Player, pls:PlayerLeagueSeason, isNextStarter:boolean): PlayerRowViewModel {

        return {
            _id: pls.playerId,
            coverImageCid: player.coverImageCid,
            fullName: `${player.firstName} ${player.lastName}`,
            firstName: player.firstName,
            lastName: player.lastName,
            primaryPosition: pls.primaryPosition,
            age: pls.age,
            zodiacSign: player.zodiacSign,
            throws: player.throws,
            hits: player.hits,
            lastGamePlayed: player.lastGamePlayed ? new Date(player.lastGamePlayed) : undefined,
            lastGamePitched: player.lastGamePitched ? new Date(player.lastGamePitched) : undefined,

            overallRating: player.overallRating,
            pitchRatings: pls.pitchRatings,
            hittingRatings: pls.hittingRatings,

            potentialOverallRating: player.potentialOverallRating,
            potentialPitchRatings: pls.potentialPitchRatings,
            potentialHittingRatings: pls.potentialHittingRatings,

            careerStats: player.careerStats,
            seasonStats: pls.seasonStats,
            isNextStarter: isNextStarter,
            stamina: player.stamina,
            maxPitchCount: player.maxPitchCount

        }

    }

    getBasicTeamViewModel(team: Team, season:Season) {

        let tls: TeamLeagueSeason = this.teamLeagueSeasonService.getByTeamSeason(team, season)

        let tlsPlain = tls

        return {
            _id: team._id,
            logoId: tlsPlain.logoId,
            name: team.name,
            colors: team.colors,
            abbrev: team.abbrev,
            city: tlsPlain.city,
            stadium: tlsPlain.stadium,
            leagueRank: tlsPlain.league.rank,
            userId: team.userId,
            overallRank: tls.overallRecord.rank + ((tlsPlain.league.rank - 1) * TEAMS_PER_TIER),
            overallRecord: tls.overallRecord,
            financeSeason: tls.financeSeason
        }

    }

    getTeamGameLogViewModels(team: Team, start: Date, end: Date) : GameSummaryViewModel[] {

        let gameIds = this.gameRepository.getIdsByTeamAndPeriod(team, start, end)

        if (gameIds.length == 0) return []

        return this.getTeamGameViewModelsById(gameIds)

    }

    private getTeamGameViewModelsById(gameIds) {

        let games: Game[] = this.gameRepository.getByIds(gameIds)

        //Sort so it matches ids order
        games.sort(function (a, b) {
            return gameIds.indexOf(a._id) - gameIds.indexOf(b._id)
        })

        return games.map(g => { return this.gameService.getGameSummaryViewModel(g) })
    }

    createTeamGameViewModel(team:Team, g:Game) {

        let teamInfo = [g.home, g.away].find(t => t._id == team._id)
        let oppTeamInfo = [g.home, g.away].find(t => t._id != team._id)

        let teamFinances = g.home._id == team._id ? g.home.finances : g.away.finances
        let oppFinances = g.home._id == team._id ? g.away.finances : g.home.finances

        const pitcherIds = [
            g.winningPitcherId,
            g.losingPitcherId
        ].filter(id => id != null)

        const pitchers = pitcherIds.length ? this.playerService.getByIds(pitcherIds) : []

        const winningPitcher = pitchers.find(p => p._id == g.winningPitcherId)
        const losingPitcher = pitchers.find(p => p._id == g.losingPitcherId)

        return {
            _id: g._id,
            isHome: g.home._id == team._id,
            isComplete: g.isComplete,
            startDate: g.startDate,

            winningPitcher: winningPitcher ? {
                _id: winningPitcher._id,
                name: winningPitcher.displayName
            } : undefined,

            losingPitcher: losingPitcher ? {
                _id: losingPitcher._id,
                name: losingPitcher.displayName
            } : undefined,

            team: {
                _id: teamInfo._id,
                abbrev: teamInfo.abbrev,
                name: teamInfo.name,
                seasonRating: teamInfo.seasonRating,
                longTermRating: teamInfo.longTermRating,
                wins: g.isComplete ? teamInfo.overallRecord.after?.wins : teamInfo.overallRecord.before?.wins,
                losses: g.isComplete ? teamInfo.overallRecord.after?.losses : teamInfo.overallRecord.before?.losses,
                runs: g.home._id == team._id ? g.score.home : g.score.away,
                isWinner: g.winningTeamId == teamInfo._id,
                isHome: g.home._id == teamInfo._id,
                cityName: teamInfo.cityName,
                finances: teamFinances,
                owner: teamInfo.owner
            },

            opp: {
                _id: oppTeamInfo._id,
                abbrev: oppTeamInfo.abbrev,
                name: oppTeamInfo.name,
                seasonRating: teamInfo.seasonRating,
                longTermRating: teamInfo.longTermRating,
                wins: g.isComplete ? oppTeamInfo.overallRecord.after?.wins : oppTeamInfo.overallRecord.before?.wins,
                losses: g.isComplete ? oppTeamInfo.overallRecord.after?.losses : oppTeamInfo.overallRecord.before?.losses,
                runs: g.home._id == team._id ? g.score.away : g.score.home,
                isWinner: g.winningTeamId == oppTeamInfo._id,
                isHome: g.home._id == oppTeamInfo._id,
                cityName: oppTeamInfo.cityName,
                finances: oppFinances,
                owner: oppTeamInfo.owner
            }
        }

    }

    getTeamStandingsViewModel(tls:TeamLeagueSeason, team:Team, rank:number) {
    
        return {
            _id: team._id,
            logoId: tls.logoId,
            name: team.name,
            abbrev: team.abbrev,
            city: tls.city,
            owner: {
                _id: team.userId
            },
            seasonRating: tls.seasonRating,
            longTermRating: tls.longTermRating,
            rank: rank,
            fanInterestShortTerm: tls.fanInterestShortTerm,
            fanInterestLongTerm: tls.fanInterestLongTerm,
            hasValidLineup: tls.hasValidLineup,
            overallRecord: tls.overallRecord,
            financeSeason: tls.financeSeason,
            financeSeasonDecimal: {
                diamondBalance: parseFloat(ethers.formatUnits(tls.financeSeason.diamondBalance, "ether")),
                revenue: parseFloat(ethers.formatUnits(tls.financeSeason.revenue.seasonToDate.total, "ether")),
                projectedTotalRevenue: parseFloat(ethers.formatUnits(tls.financeSeason.revenue.projectedTotal.total, "ether")),
            }
        }


    }

    getStandingsViewModel(currentDate:Date, seasons: Season[], leagues:League[], league: League, season: Season) {

        let teams = this.teamLeagueSeasonService.listByLeagueAndSeason(league, season)

        // The stored standings rank is authoritative once games have been played.
        teams.sort((a, b) => {
            let aRank = a.overallRecord.rank > 0 ? a.overallRecord.rank : Number.MAX_SAFE_INTEGER
            let bRank = b.overallRecord.rank > 0 ? b.overallRecord.rank : Number.MAX_SAFE_INTEGER
            return aRank - bRank
        })

        let viewModels = teams.map((tls, index) => {
            return this.getTeamStandingsViewModel(tls, tls.team, index + 1)
        })

        let seasonInfo:SeasonInfo = this.seasonService.getSeasonInfo(season, currentDate)

        return {
            season: season,
            seasonInfo: seasonInfo,
            seasons: seasons.map(s => {
                return {
                    _id: s._id,
                    startDate: dayjs(s.startDate).format("YYYY-MM-DD")
                }
            }),
            leagueVm: {
                league: league,
                viewModels: viewModels
            },
            leagues: leagues.map(l => {
                return {
                    _id: l._id,
                    name: l.name,
                    rank: l.rank
                }
            })
        }

    }

    listBasicViewModels(leagues: League[], season: Season) {

        let leagueVms = []

        for (let league of leagues) {

            let teams: TeamLeagueSeason[] = this.teamLeagueSeasonService.listByLeagueAndSeason(league, season)

            let teamViewModels = teams.map((t, index) => {

                return {
                    _id: t.team._id,
                    name: t.team.name,
                    city: {
                        name: t.city.name,
                        state: t.city.state
                    },
                    colors: t.team.colors,
                    rank: index + 1

                }

            })

            leagueVms.push({
                league: {
                    name: league.name,
                    rank: league.rank
                },
                teams: teamViewModels,
            })

        }

        return leagueVms

    }

    public listRequiredRosterSpots(roster:PlayerLeagueSeason[]): Position[] {

        let required: Position[] = []
        let positions = roster.map(pls => pls.primaryPosition)

        let startingLineup = [
            Position.CATCHER,
            Position.FIRST_BASE,
            Position.SECOND_BASE,
            Position.SHORTSTOP,
            Position.THIRD_BASE,
            Position.LEFT_FIELD,
            Position.RIGHT_FIELD,
            Position.CENTER_FIELD
        ]

        let infieldBench = [
            Position.FIRST_BASE,
            Position.SECOND_BASE,
            Position.SHORTSTOP,
            Position.THIRD_BASE
        ]

        let outfieldBench = [
            Position.LEFT_FIELD,
            Position.RIGHT_FIELD,
            Position.CENTER_FIELD
        ]

        for (let position of startingLineup) {
            if (!positions.includes(position)) {
                required.push(position)
                positions.push(position)
            }
        }

        while (positions.filter(p => p == Position.PITCHER).length < DEFAULT_ROSTER_CONSTRAINTS.minPitchers) {
            required.push(Position.PITCHER)
            positions.push(Position.PITCHER)
        }

        while (positions.filter(p => infieldBench.includes(p)).length < 7) {
            let position = infieldBench[Math.floor(Math.random() * infieldBench.length)]

            required.push(position)
            positions.push(position)
        }

        while (positions.filter(p => outfieldBench.includes(p)).length < 5) {
            let position = outfieldBench[Math.floor(Math.random() * outfieldBench.length)]

            required.push(position)
            positions.push(position)
        }

        return required

    }

    public getWeakestPlayer(roster:PlayerLeagueSeason[], position:Position): PlayerLeagueSeason | undefined {

        let weakest:PlayerLeagueSeason | undefined

        for (let pls of roster) {
            if (pls.primaryPosition != position) continue

            if (!weakest || pls.overallRating < weakest.overallRating) {
                weakest = pls
            }
        }

        return weakest

    }

    public canRemovePlayer(roster:PlayerLeagueSeason[], pls:PlayerLeagueSeason): boolean {

        if (!roster.some(player => player.playerId == pls.playerId)) return false

        let remainingRoster = roster.filter(player => player.playerId != pls.playerId)

        return this.listRequiredRosterSpots(remainingRoster).length == 0

    }

    // validateRoster(owner:User, players: Player[]) {

    //     //Make sure there's the right number of players
    //     if (players.length > MAX_ROSTER_SIZE) {
    //         throw new Error(`Roster must have ${MAX_ROSTER_SIZE} players.`)
    //     }

    //     //Make sure they're owned by the right owner and eligible
    //     for (let player of players) {

    //         if (player.ownerId != owner.address) {
    //             throw new Error(`Can not add unowned player to team roster.`)
    //         }

    //     }

    // }

    // validateLineups(team:Team, tls: TeamLeagueSeason, plss: PlayerLeagueSeason[], gameDate: Date) {

    //     tls.hasValidLineup = false

    //     for (let lineup of tls.lineups) {

    //         let startingPitcher: RotationPitcher = this.getStartingPitcherFromPLS(lineup.rotation, plss)

    //         this.validateLineup(team, lineup, plss, startingPitcher)

    //         if (lineup.valid == true) {
    //             tls.hasValidLineup = true
    //         }
    //     }

    // }

    setLineupValidityAllowTiredStarters(team: Team, tls: TeamLeagueSeason, plss: PlayerLeagueSeason[]) {

        tls.hasValidLineup = false

        for (let lineup of tls.lineups) {

            try {

                this.validateLineupAllowTiredStarters(team, lineup, plss)

                if (lineup.valid == true) {
                    tls.hasValidLineup = true
                }

            } catch (ex) { }

        }

    }


    validateLineup(team: Team, lineup: Lineup, plss: PlayerLeagueSeason[], startingPitcher: RotationPitcher) {

        lineup.valid = false

        let orderIds = lineup.order.filter(p => p._id != undefined).map(p => p._id)
        if (orderIds?.length != 8) {
            throw new Error("Lineup must have 9 players.")
        }

        let rotationIds = lineup.rotation.filter(p => p._id != undefined).map(p => p._id)
        if (rotationIds?.length != DEFAULT_ROSTER_CONSTRAINTS.minRotationPitchers) {
            throw new Error(`Rotation must have ${DEFAULT_ROSTER_CONSTRAINTS.minRotationPitchers} players.`)
        }

        let filledSpots = lineup.order.filter(o => o.position != undefined)
        let filledPositions = new Set(filledSpots.map(o => o.position))

        if (filledPositions.size != filledSpots.length) {
            throw new Error("Duplicate position players.")
        }

        let usedPlayerIds = new Set<string>()

        for (let p of lineup.order) {

            if (p?._id == undefined) continue

            let pls = plss.find(p2 => p2.player._id == p._id)

            if ((!pls || pls.teamId != team._id) && p.position != Position.PITCHER) {
                throw new Error("Invalid player in lineup.")
            }

            if (p.position == Position.PITCHER) {
                if (p._id) throw new Error("Pitcher set to specific ID. Invalid.")
            }

            if (usedPlayerIds.has(p._id)) {
                throw new Error("Duplicate player assignment.")
            }

            usedPlayerIds.add(p._id)

        }

        for (let p of lineup.rotation) {

            if (p?._id == undefined) continue

            let pls = plss.find(p2 => p2.player._id == p._id)

            if ((!pls || pls.teamId != team._id) || pls.player.primaryPosition != Position.PITCHER) {
                throw new Error("Invalid player in rotation.")
            }

            if (usedPlayerIds.has(p._id)) {
                throw new Error("Duplicate player assignment.")
            }

            usedPlayerIds.add(p._id)

        }

        this.validateBullpen(team, lineup, plss, usedPlayerIds)

        if (!startingPitcher) {
            throw new Error(`No valid starting pitcher`)
        }

        if (
            lineup.order.filter(p => p._id != undefined).length == 8 &&
            lineup.order.filter(p => p._id == undefined && p.position == Position.PITCHER).length == 1 &&
            lineup.rotation.filter(p => p._id != undefined).length == DEFAULT_ROSTER_CONSTRAINTS.minRotationPitchers &&
            lineup.availablePitchers.filter(p => p.playerId != undefined).length >= DEFAULT_ROSTER_CONSTRAINTS.minBullpenPitchers
        ) {
            lineup.valid = true
        }

    }

    validateLineupAllowTiredStarters(team: Team, lineup: Lineup, plss: PlayerLeagueSeason[]) {

        lineup.valid = false

        let orderIds = lineup.order.filter(p => p._id != undefined).map(p => p._id)
        if (orderIds?.length != 8) {
            throw new Error("Lineup must have 9 players.")
        }

        let rotationIds = lineup.rotation.filter(p => p._id != undefined).map(p => p._id)
        if (rotationIds?.length != DEFAULT_ROSTER_CONSTRAINTS.minRotationPitchers) {
            throw new Error(`Rotation must have ${DEFAULT_ROSTER_CONSTRAINTS.minRotationPitchers} players.`)
        }

        let filledSpots = lineup.order.filter(o => o.position != undefined)
        let filledPositions = new Set(filledSpots.map(o => o.position))

        if (filledPositions.size != filledSpots.length) {
            throw new Error("Duplicate position players.")
        }

        let usedPlayerIds = new Set<string>()

        for (let p of lineup.order) {

            if (p?._id == undefined) continue

            let pls = plss.find(p2 => p2.player._id == p._id)

            if ((!pls || pls.teamId != team._id) && p.position != Position.PITCHER) {
                throw new Error("Invalid player in lineup.")
            }

            if (p.position == Position.PITCHER) {
                if (p._id) throw new Error("Pitcher set to specific ID. Invalid.")
            }

            if (usedPlayerIds.has(p._id)) {
                throw new Error("Duplicate player assignment.")
            }

            usedPlayerIds.add(p._id)

        }

        for (let p of lineup.rotation) {

            if (p?._id == undefined) continue

            let pls = plss.find(p2 => p2.player._id == p._id)

            if ((!pls || pls.teamId != team._id) || pls.player.primaryPosition != Position.PITCHER) {
                throw new Error("Invalid player in rotation.")
            }

            if (usedPlayerIds.has(p._id)) {
                throw new Error("Duplicate player assignment.")
            }

            usedPlayerIds.add(p._id)

        }

        this.validateBullpen(team, lineup, plss, usedPlayerIds)

        if (
            lineup.order.filter(p => p._id != undefined).length == 8 &&
            lineup.order.filter(p => p._id == undefined && p.position == Position.PITCHER).length == 1 &&
            lineup.rotation.filter(p => p._id != undefined).length == DEFAULT_ROSTER_CONSTRAINTS.minRotationPitchers &&
            lineup.availablePitchers.filter(p => p.playerId != undefined).length >= DEFAULT_ROSTER_CONSTRAINTS.minBullpenPitchers
        ) {
            lineup.valid = true
        }

    }

    validateBullpen(team: Team, lineup: Lineup, plss: PlayerLeagueSeason[], usedPlayerIds: Set<string>) {

        if (!lineup.availablePitchers) {
            throw new Error("Bullpen is missing.")
        }

        let bullpenIds = lineup.availablePitchers.filter(p => p.playerId != undefined).map(p => p.playerId)

        if (bullpenIds.length < DEFAULT_ROSTER_CONSTRAINTS.minBullpenPitchers) {
            throw new Error(`Bullpen must have ${DEFAULT_ROSTER_CONSTRAINTS.minBullpenPitchers} pitchers.`)
        }

        let closers = 0
        let setup = 0
        let middle = 0
        let long = 0
        let mopUp = 0

        for (let p of lineup.availablePitchers) {

            if (!p.playerId) {
                throw new Error("Invalid bullpen pitcher.")
            }

            let pls = plss.find(p2 => p2.player._id == p.playerId)

            if ((!pls || pls.teamId != team._id) || pls.player.primaryPosition != Position.PITCHER) {
                throw new Error("Invalid player in bullpen.")
            }

            if (usedPlayerIds.has(p.playerId)) {
                throw new Error("Duplicate player assignment.")
            }

            if (!p.role) {
                throw new Error("Bullpen pitcher is missing role.")
            }

            if (!p.priority || p.priority < 1) {
                throw new Error("Bullpen pitcher is missing priority.")
            }

            if (p.role == PitchingRoleType.CLOSER) closers++
            if (p.role == PitchingRoleType.SETUP) setup++
            if (p.role == PitchingRoleType.MIDDLE) middle++
            if (p.role == PitchingRoleType.LONG) long++
            if (p.role == PitchingRoleType.MOP_UP) mopUp++

            usedPlayerIds.add(p.playerId)

        }

        if (closers < DEFAULT_ROSTER_CONSTRAINTS.minClosers) {
            throw new Error("Bullpen is missing closer.")
        }

        if (setup < DEFAULT_ROSTER_CONSTRAINTS.minSetupRelievers) {
            throw new Error("Bullpen is missing setup relievers.")
        }

        if (middle < DEFAULT_ROSTER_CONSTRAINTS.minMiddleRelievers) {
            throw new Error("Bullpen is missing middle relievers.")
        }

        if (long < DEFAULT_ROSTER_CONSTRAINTS.minLongRelievers) {
            throw new Error("Bullpen is missing long relievers.")
        }

        if (mopUp < DEFAULT_ROSTER_CONSTRAINTS.minMopUpRelievers) {
            throw new Error("Bullpen is missing mop-up relievers.")
        }

    }


    getStartingPitcherFromPLS(rotation: RotationPitcher[], plss: PlayerLeagueSeason[]): RotationPitcher {

        const getPlayer = (pls?: PlayerLeagueSeason) => {
            if (!pls) return undefined
            return pls.player
        }

        let selected: RotationPitcher | undefined
        let bestStamina = -Infinity

        for (const pitcher of rotation) {

            if (!pitcher?._id) {
                continue
            }

            const pls = plss.find(p => p.playerId === pitcher._id)
            const player = getPlayer(pls)

            if (!player) {
                continue
            }

            if ("isNextStarter" in player && player.isNextStarter === true) {
                return JSON.parse(JSON.stringify(pitcher))
            }

            const stamina = player.stamina ?? 0

            if (stamina > bestStamina) {
                bestStamina = stamina
                selected = JSON.parse(JSON.stringify(pitcher))
            }

        }

        if (!selected) {
            throw new Error("No starting pitcher found from rotation.")
        }

        return selected

    }

    getNextStartDate(team: Team): Date {

        let mostRecentStartDate = team.lastGamePlayed

        let nextStartDate

        if (mostRecentStartDate) {
            nextStartDate = dayjs(mostRecentStartDate).add(1, 'days').toDate()
            nextStartDate.setHours(0, 0, 0)
            return nextStartDate
        }

        nextStartDate = new Date(new Date().toUTCString())

        if (nextStartDate.getHours() >= 13) {
            //If it's past 1pm
            nextStartDate = dayjs(nextStartDate).add(1, 'days').toDate()
        }

        nextStartDate.setHours(0, 0, 0)

        return nextStartDate

    }


    getTeamCost(financeSeason:FinanceSeason) {

        let revenueWithMultiplier = BigInt(financeSeason.revenue.projectedTotal.total) * BigInt(10)
        let totalDiamonds = revenueWithMultiplier + BigInt(financeSeason.diamondBalance)
  
        let eth = totalDiamonds / BigInt(40000000)
  
        return {
            revenueWithMultiplier: revenueWithMultiplier.toString(),
            totalDiamonds: totalDiamonds.toString(),
            ethCost: eth.toString(),
            ethCostDecimal: parseFloat(eth.toString())
        }

    }

    optimizeLineup(team:Team, tls:TeamLeagueSeason, plss:PlayerLeagueSeason[], date:Date): boolean {

        const existing = tls.lineups?.[0]
        if (!existing) return false
        const roster = plss.filter(pls => pls.teamId == team._id && pls.player)
        if (this.listRequiredRosterSpots(roster).length) return false

        const rating = (pls:PlayerLeagueSeason) => pls.player.overallRating
        const compare = (a:PlayerLeagueSeason, b:PlayerLeagueSeason) => rating(b) - rating(a) || a.playerId.localeCompare(b.playerId)
        const hitting = (pls:PlayerLeagueSeason) => {
            const r = pls.player.hittingRatings
            return r?.vsL && r?.vsR ? (r.vsL.contact + r.vsR.contact + r.vsL.plateDiscipline + r.vsR.plateDiscipline + r.vsL.gapPower + r.vsR.gapPower + r.vsL.homerunPower + r.vsR.homerunPower) / 8 : rating(pls)
        }
        const endurance = (pls:PlayerLeagueSeason) => pls.player.maxPitchCount ?? 0
        const hitters = roster.filter(pls => pls.primaryPosition != Position.PITCHER).sort(compare)
        const pitchers = roster.filter(pls => pls.primaryPosition == Position.PITCHER).sort(compare)
        const positions = [Position.CATCHER, Position.FIRST_BASE, Position.SECOND_BASE, Position.SHORTSTOP, Position.THIRD_BASE, Position.LEFT_FIELD, Position.CENTER_FIELD, Position.RIGHT_FIELD]
        const starters = positions.map(position => hitters.find(pls => pls.primaryPosition == position)!)
        starters.sort((a, b) => hitting(b) - hitting(a) || compare(a, b))
        const starterIds = new Set(starters.map(pls => pls.playerId))
        const rotation = [...pitchers].sort((a, b) => (rating(b) + endurance(b) / 2) - (rating(a) + endurance(a) / 2) || compare(a, b)).slice(0, DEFAULT_ROSTER_CONSTRAINTS.minRotationPitchers)
        const rotationIds = new Set(rotation.map(pls => pls.playerId))
        const relievers = pitchers.filter(pls => !rotationIds.has(pls.playerId))
        const availablePitchers:Lineup["availablePitchers"] = []
        const roles = [
            { role: PitchingRoleType.CLOSER, count: DEFAULT_ROSTER_CONSTRAINTS.minClosers },
            { role: PitchingRoleType.SETUP, count: DEFAULT_ROSTER_CONSTRAINTS.minSetupRelievers },
            { role: PitchingRoleType.LONG, count: DEFAULT_ROSTER_CONSTRAINTS.minLongRelievers },
            { role: PitchingRoleType.MIDDLE, count: DEFAULT_ROSTER_CONSTRAINTS.minMiddleRelievers },
            { role: PitchingRoleType.MOP_UP, count: DEFAULT_ROSTER_CONSTRAINTS.minMopUpRelievers }
        ]
        for (const entry of roles) {
            relievers.sort(compare)
            for (let priority = 1; priority <= entry.count; priority++) {
                const pls = relievers.shift()!
                availablePitchers.push({ playerId: pls.playerId, role: entry.role, priority: priority })
            }
        }
        let priority = DEFAULT_ROSTER_CONSTRAINTS.minMopUpRelievers
        for (const pls of relievers) availablePitchers.push({ playerId: pls.playerId, role: PitchingRoleType.MOP_UP, priority: ++priority })
        const lineup:Lineup = {
            ...existing,
            order: [...starters.map(pls => ({ _id: pls.playerId, position: pls.primaryPosition })), { position: Position.PITCHER, _id: undefined }],
            rotation: rotation.map(pls => ({ _id: pls.playerId })),
            availableHitters: hitters.filter(pls => !starterIds.has(pls.playerId)).map(pls => ({ _id: pls.playerId })),
            availablePitchers: availablePitchers,
            valid: false
        }
        this.validateLineupAllowTiredStarters(team, lineup, roster)
        if (!lineup.valid) return false
        if (tls.hasValidLineup && JSON.stringify(existing) == JSON.stringify(lineup)) return false

        const changedPlayers:Player[] = []
        for (const assignment of availablePitchers) {
            const player = roster.find(pls => pls.playerId == assignment.playerId)!.player
            const maximum = this.playerService.getMaxPitchCountForBullpenRole(assignment.role)
            if (player.maxPitchCount > maximum) {
                player.maxPitchCount = maximum
                changedPlayers.push(player)
            }
        }
        if (changedPlayers.length) this.playerService.updateGameFields(changedPlayers)
        tls.lineups[0] = lineup
        tls.hasValidLineup = true
        return true

    }

    createForUser(user:User, league:League, season:Season) : {team:Team, tls:TeamLeagueSeason} {

        let tlss = this.teamLeagueSeasonService.listByLeagueAndSeason(league, season)

        let tls = tlss.find(candidate => {
            let team = this.get(candidate.teamId)
            if (!team || team.userId) return false
            return this.gameRepository.getIdsByTeamAndSeason(team, season).length > 0
        })

        if (!tls) {
            throw new Error("No available scheduled franchise in this league.")
        }

        let team = this.get(tls.teamId)
        team.userId = user._id
        team = this.put(team)

        let roster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)
        for (let pls of roster) {
            pls.userId = user._id
            this.playerLeagueSeasonService.put(pls)
        }

        return {
            team: team,
            tls: this.teamLeagueSeasonService.getByTeamSeason(team, season)
        }

    }


    updateSeasonRecord(team:Team, season:Season, tls:TeamLeagueSeason, leagueId?:string) : OverallRecord {

        let result = this.getOverallRecordBySeason(team, season, leagueId)

        tls.overallRecord = JSON.parse(JSON.stringify(result.overallRecord))

        return tls.overallRecord

    }

    getDevelopmentExpenseForReward(team: Team, rewardAmount: bigint): bigint {
        return this.financeService.calculateDevelopmentExpense(rewardAmount, team.developmentStrategy.budgetPercent)
    }

    getDevelopmentXpMultiplier(team: Team): bigint {
        return this.teamSharedService.getDevelopmentXpMultiplier(this.financeService.getEffectiveDevelopmentBudgetPercent(team.developmentStrategy.budgetPercent))
    }

    calculateProjectedReward(baseDiamondReward: number, maxRatingDiff: number): bigint {
      return this.teamSharedService.calculateProjectedReward(baseDiamondReward, maxRatingDiff)
    }


    transferPlayerToTeam(player:Player, fromTeam:Team, toTeam:Team, season:Season, offChainEventTransactionId:string, nowDate:Date = new Date(new Date().toUTCString())) : void {

        let pls:PlayerLeagueSeason = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        if (pls.teamId != fromTeam._id) {
            throw new Error("Player is not currently on this team.")
        }

        let toTls:TeamLeagueSeason = this.teamLeagueSeasonService.getByTeamSeason(toTeam, season)

        if (!toTls) throw new Error("Destination team does not have a season record.")
        if (!pls.contractYear?.salary) throw new Error("Player does not have a signed contract year.")
        if (this.playerLeagueSeasonService.getMostRecentByTeamSeason(toTeam, season).length >= DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize) throw new Error("Team roster is full.")

        let seasonDay = this.playerLeagueSeasonService.getSeasonDay(nowDate, season)

        pls.endDate = nowDate.toISOString()

        this.playerLeagueSeasonService.put(pls)

        let nextPLS: PlayerLeagueSeason = {
            _id: uuidv4(),
            playerId: pls.playerId,
            seasonId: season._id,
            leagueId: toTls.leagueId,
            teamId: toTls.teamId,
            userId: toTeam.userId,
            contractYear: pls.contractYear,
            askingPrice: null,
            seasonIndex: pls.seasonIndex + 1,
            primaryPosition: pls.primaryPosition,
            overallRating: player.overallRating,
            ratingHistory: this.playerLeagueSeasonService.createRatingHistory(player, seasonDay),
            hittingRatings: player.hittingRatings,
            pitchRatings: player.pitchRatings,
            potentialOverallRating: pls.potentialOverallRating,
            potentialHittingRatings: pls.potentialHittingRatings,
            potentialPitchRatings: pls.potentialPitchRatings,
            percentileRatings: null,
            startDate: nowDate.toISOString(),
            endDate: season.endDate,
            age: player.age,
            dateCreated: null,
            lastUpdated: null,
            seasonStats: structuredClone(pls.seasonStats),
            stats: {
                //@ts-ignore
                hitting: this.statService.mergeHitResultsToStatLine({}, {}),
                //@ts-ignore
                pitching: this.statService.mergePitchResultsToStatLine({}, {})
            }
        }

        this.playerLeagueSeasonService.put(nextPLS)

        this.offchainEventService.createPlayerTransferEvent(
            fromTeam._id,
            toTeam._id,
            player._id,
            offChainEventTransactionId
        )

        player.lastTeamChange = nowDate.toISOString()
        this.playerService.put(player)

    }

}




interface SeasonHistory {
    rating: Rating
    leagueRank: number
    startDate: string
    endDate: string
    overallRecord?: {
        wins: number
        losses: number
    }
    financeSeason: FinanceSeason
}

interface TeamGame {
    _id: string
    isComplete: boolean
    startDate: string
    winningPitcher?: {
        _id: string
        name: string
    },
    losingPitcher?: {
        _id: string
        name: string
    },

    team: {
        _id: string
        name: string
        abbrev: string
        seasonRating:{
            before?:number
            after?:number
        }
        longTermRating:{
            before?:number
            after?:number
        }
        wins: number
        losses: number
        runs: number
        isWinner: boolean
        isHome: boolean
    }

    opp: {
        _id: string
        name: string
        abbrev: string
        seasonRating:{
            before?:number
            after?:number
        }
        longTermRating:{
            before?:number
            after?:number
        }
        wins: number
        losses: number
        runs: number
        isWinner: boolean
        isHome: boolean
    }

}

export {
    TeamService, TeamGame
}