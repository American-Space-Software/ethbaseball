import { inject, injectable } from "inversify";
import { PlayerLeagueSeasonRepository } from "../../repository/player-league-season-repository.js";
import { PlayerLeagueSeason, PaginationOptions, League, Season, Player, Team, User, Create, PlayerRatings, PlayerRatingHistory } from "../../repository/dtos.js";
import { Position, HitResultCount, PitchResultCount } from 'baseball-sim-engine';
import { ethers } from "ethers";
import dayjs from "dayjs";
import { PlayerTradeStrategy, PlayerTradeStatus } from "../enums.js";
import { StatService } from "../stat-service.js";

const DAYS_UNTIL_SHOPPING = 7
const DAYS_UNTIL_RELEASE_CANDIDATE = 21

type HistoryValue = number | string | boolean | string[] | null
type HistoryEntries = [number, HistoryValue][]
interface HistoryNode {
    [key: string]: HistoryNode | HistoryEntries
}

@injectable()
class PlayerLeagueSeasonService {
    @inject("PlayerLeagueSeasonRepository")
    private playerLeagueSeasonRepository:PlayerLeagueSeasonRepository

    constructor(private statService: StatService) {}

    get(player: Player, league: League, season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.get(player, league, season, options)
    }

    getIdsByPlayersSeason(players: Player[], season: Season): string[] {
        return this.playerLeagueSeasonRepository.getIdsByPlayersSeason(players, season)
    }

    getByPlayersSeason(players: Player[], season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        let ids = this.playerLeagueSeasonRepository.getIdsByPlayersSeason(players, season)
        return this.playerLeagueSeasonRepository.getByIds(ids, options)
    }

    updateGameFields(plss: PlayerLeagueSeason[]): void {
        return this.playerLeagueSeasonRepository.updateGameFields(plss)
    }

    getBySeason(season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        let ids = this.playerLeagueSeasonRepository.getIdsBySeason(season)
        return this.playerLeagueSeasonRepository.getByIds(ids, options)
    }

    getCurrentByTeam(team: Team, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getCurrentByTeam(team, options)
    }

    put(pls: PlayerLeagueSeason): PlayerLeagueSeason {
        return this.playerLeagueSeasonRepository.put(pls)
    }

    public getByTeamsSeasonAtDate(teams: { _id: string }[], season: Season, date: Date, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getByTeamsSeasonAtDate(teams, season, date, options)
    }

    getMostRecentByTeamsSeason(teams: Team[], season: Season, options: PaginationOptions = {}): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getMostRecentByTeamsSeason(teams, season, options)
    }

    getMostRecentByPlayerSeason(player: Player, season: Season): PlayerLeagueSeason | undefined {
        return this.playerLeagueSeasonRepository.getMostRecentByPlayerSeason(player, season)
    }

    getMostRecentByTeam(team: Team, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getMostRecentByTeam(team, options)
    }

    getMostRecentInactiveByUserSeason(user: User, season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getMostRecentInactiveByUserSeason(user, season, options)
    }

    getFreeAgentsByPosition(position: Position, season: Season, limit: number, offset: number): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getFreeAgentsByPosition(position, season, limit, offset)
    }

    getById(_id: string): PlayerLeagueSeason | undefined {
        return this.playerLeagueSeasonRepository.getById(_id)
    }

    getByIds(ids: string[], options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getByIds(ids, options)
    }

    getByLeagueSeason(league: League, season: Season, positions: Position[], sortColumn: string, sortDirection: string, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getByLeagueSeason(league, season, positions, sortColumn, sortDirection, options)
    }

    getMostRecentByTeamSeason(team: Team, season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getMostRecentByTeamSeason(team, season, options)
    }

    getMostRecentByLeagueSeason(league: League, season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getMostRecentByLeagueSeason(league, season, options)
    }

    getMostRecentByPlayersSeason(players: Player[], season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getMostRecentByPlayersSeason(players, season, options)
    }

    getMostRecentIdsBySeason(season: Season): string[] {
        return this.playerLeagueSeasonRepository.getMostRecentIdsBySeason(season)
    }

    getMostRecentByPlayersTeamSeason(players: Player[], team: Team, season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getMostRecentByPlayersTeamSeason(players, team, season, options)
    }

    getMostRecentBySeason(season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getMostRecentBySeason(season, options)
    }

    getMostRecentCountByUserSeason(userId: string, season: Season): number {
        return this.playerLeagueSeasonRepository.getMostRecentCountByUserSeason(userId, season)
    }

    getFreeAgentsBySeason(season: Season, positions: Position[], sortColumn: string, sortDirection: string, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getFreeAgentsBySeason(season, positions, sortColumn, sortDirection, options)
    }

    getByPlayer(player: Player, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getByPlayer(player, options)
    }

    getUniqueSeasonCountByPlayer(player: Player): number {
        return this.playerLeagueSeasonRepository.getUniqueSeasonCountByPlayer(player)
    }

    delete(pls: PlayerLeagueSeason): void {
        this.playerLeagueSeasonRepository.delete(pls)
    }

    public getPlayerTradeStatus(strategy:PlayerTradeStrategy | null | undefined, date:Date): PlayerTradeStatus {
        if (!strategy || strategy.status == PlayerTradeStatus.RETAIN || !strategy.availableSince) {
            return PlayerTradeStatus.RETAIN
        }
        let availableSince = dayjs(strategy.availableSince).startOf("day")
        let currentDate = dayjs(date).startOf("day")
        if (!availableSince.isValid() || !currentDate.isValid()) {
            throw new Error("Invalid player trade strategy date.")
        }
        let daysAvailable = Math.max(0, currentDate.diff(availableSince, "day"))
        if (daysAvailable >= DAYS_UNTIL_RELEASE_CANDIDATE) {
            return PlayerTradeStatus.RELEASE_CANDIDATE
        }
        if (daysAvailable >= DAYS_UNTIL_SHOPPING) {
            return PlayerTradeStatus.SHOPPING
        }
        return PlayerTradeStatus.AVAILABLE
    }

    public getSeasonDay(date: Date | string, season: Season): number {
        const utcDay = (value: Date | string): number => {
            const d = new Date(value)
            if (!Number.isFinite(d.getTime())) throw new Error("Invalid season date.")
            return Math.floor(d.getTime() / 86400000)
        }
        const day = utcDay(date) - utcDay(season.startDate) + 1
        this.validateSeasonDay(day)
        return day
    }

    public createRatingHistory(player: Player, seasonDay: number): PlayerRatingHistory {
        this.validateSeasonDay(seasonDay)
        const history: HistoryNode = {}
        this.recordRatings(history, this.getPlayerRatings(player), seasonDay)
        return history as unknown as PlayerRatingHistory
    }

    public updateRatingHistory(pls: PlayerLeagueSeason, player: Player, seasonDay: number): void {
        this.validateSeasonDay(seasonDay)
        const history = structuredClone(pls.ratingHistory) as unknown as HistoryNode
        const ratings = this.getPlayerRatings(player)
        this.recordRatings(history, ratings, seasonDay)
        pls.ratingHistory = history as unknown as PlayerRatingHistory
        pls.overallRating = ratings.overallRating
        pls.hittingRatings = ratings.hittingRatings
        pls.pitchRatings = ratings.pitchRatings
    }

    public getRatingsForSeasonDay(pls: PlayerLeagueSeason, seasonDay: number): PlayerRatings {
        this.validateSeasonDay(seasonDay)
        const ratings = this.readRatings(pls.ratingHistory as unknown as HistoryNode, seasonDay)
        if (typeof ratings.overallRating != "number" || ratings.hittingRatings == undefined || ratings.pitchRatings == undefined || typeof ratings.stamina != "number" || typeof ratings.maxPitchCount != "number") {
            throw new Error("No rating history for requested season day.")
        }
        return ratings as unknown as PlayerRatings
    }

    public getRatingsForDate(pls: PlayerLeagueSeason, season: Season, date: Date | string): PlayerRatings {
        if (pls.seasonId != season._id) throw new Error("Player league season does not match season.")
        return this.getRatingsForSeasonDay(pls, this.getSeasonDay(date, season))
    }

    private validateSeasonDay(day: number): void {
        if (!Number.isInteger(day) || day < 1) throw new Error("Invalid season day.")
    }

    private getPlayerRatings(player: Player): PlayerRatings {
        return {
            overallRating: player.overallRating,
            hittingRatings: structuredClone(player.hittingRatings),
            pitchRatings: structuredClone(player.pitchRatings),
            stamina: player.stamina,
            maxPitchCount: player.maxPitchCount
        }
    }

    private appendRating(entries: HistoryEntries, value: HistoryValue, day: number): void {
        const last = entries[entries.length - 1]
        if (last && last[0] > day) throw new Error("Rating history must be chronological.")
        if (last && JSON.stringify(last[1]) == JSON.stringify(value)) return
        if (last && last[0] == day) {
            entries.pop()
            const previous = entries[entries.length - 1]
            if (previous && JSON.stringify(previous[1]) == JSON.stringify(value)) return
        }
        entries.push([day, structuredClone(value)])
    }

    private recordRatings(history: HistoryNode, ratings: object, day: number): void {
        const values = ratings as Record<string, unknown>
        for (const key of new Set([...Object.keys(history), ...Object.keys(values)])) {
            if (key == "$present") continue
            const value = values[key]
            const existing = history[key]
            if (value != null && typeof value == "object" && !Array.isArray(value)) {
                const node = existing as unknown as HistoryNode ?? {}
                history[key] = node
                const presence = node.$present as HistoryEntries ?? []
                node.$present = presence
                this.appendRating(presence, true, day)
                this.recordRatings(node, value, day)
            } else if (existing && !Array.isArray(existing)) {
                const presence = existing.$present as HistoryEntries
                this.appendRating(presence, false, day)
            } else if (value != null || existing) {
                const entries = existing as HistoryEntries ?? []
                history[key] = entries
                this.appendRating(entries, (value ?? null) as HistoryValue, day)
            }
        }
    }

    private readRating(entries: HistoryEntries, day: number): HistoryValue | undefined {
        for (let i = entries.length - 1; i >= 0; i--) {
            if (entries[i][0] <= day) return structuredClone(entries[i][1])
        }
        return undefined
    }

    private readRatings(history: HistoryNode, day: number): Record<string, unknown> {
        const result: Record<string, unknown> = {}
        for (const key of Object.keys(history)) {
            if (key == "$present") continue
            const node = history[key]
            if (Array.isArray(node)) {
                const value = this.readRating(node, day)
                if (value != null) result[key] = value
            } else if (this.readRating(node.$present as HistoryEntries, day) == true) {
                result[key] = this.readRatings(node, day)
            }
        }
        return result
    }

    createPlayerLeagueSeason(player: Player, season: Season, seasonIndex: number, date?: Date): PlayerLeagueSeason {
        let askingPrice: number | null = null
        if (player.contract && !player.contract.startDate) {
            let salary = player.contract.years[0]?.salary
            if (salary != null) {
                askingPrice = Number(ethers.formatUnits(salary, "ether"))
            }
        }
        let pls: Create<PlayerLeagueSeason> = {
            leagueId: null,
            teamId: null,
            userId: null,
            percentileRatings: null,
            playerId: player._id,
            seasonId: season._id!,
            seasonIndex: seasonIndex,
            primaryPosition: player.primaryPosition,
            startDate: date?.toISOString() ?? season.startDate,
            endDate: season.endDate,
            contractYear: null,
            askingPrice: askingPrice,
            overallRating: player.overallRating,
            pitchRatings: player.pitchRatings,
            hittingRatings: player.hittingRatings,
            ratingHistory: this.createRatingHistory(player, date ? this.getSeasonDay(date, season) : 1),
            potentialOverallRating: player.potentialOverallRating,
            potentialPitchRatings: player.potentialPitchRatings,
            potentialHittingRatings: player.potentialHittingRatings,
            seasonStats: {
                hitting: this.statService.mergeHitResultsToStatLine({} as HitResultCount, {} as HitResultCount),
                pitching: this.statService.mergePitchResultsToStatLine({} as PitchResultCount, {} as PitchResultCount)
            },
            stats: {
                hitting: this.statService.mergeHitResultsToStatLine({} as HitResultCount, {} as HitResultCount),
                pitching: this.statService.mergePitchResultsToStatLine({} as PitchResultCount, {} as PitchResultCount)
            },
            age: player.age
        }
        let saved = this.playerLeagueSeasonRepository.create(pls)
        return this.playerLeagueSeasonRepository.getById(saved._id)!
    }
}

export { PlayerLeagueSeasonService }
