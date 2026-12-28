import type { Create, League, PaginationOptions, Player, PlayerLeagueSeason, PlayerLeagueSeasonRow, Season, Team, User } from "./dtos.js"
import { inject, injectable } from "inversify"
import { randomUUID } from "crypto"
import dayjs from "dayjs"
import type { Database } from "better-sqlite3"
import type { Position } from "baseball-sim-engine"
import { PLAYER_STATS_SORT_EXPRESSION } from "../service/enums.js"


const SELECT_WITH_ASSOCIATIONS = `
    SELECT pls.*,
        CASE WHEN p._id IS NULL THEN NULL ELSE json_object(
            '_id', p."_id",
            'transactionHash', p."transactionHash",
            'firstName', p."firstName",
            'lastName', p."lastName",
            'primaryPosition', p."primaryPosition",
            'tokenId', p."tokenId",
            'zodiacSign', p."zodiacSign",
            'personalityType', p."personalityType",
            'ownerId', p."ownerId",
            'pitchingProfile', p."pitchingProfile",
            'hittingProfile', p."hittingProfile",
            'throws', p."throws",
            'hits', p."hits",
            'isRetired', p."isRetired",
            'careerStats', p."careerStats",
            'contract', p."contract",
            'completeContracts', p."completeContracts",
            'coverImageCid', p."coverImageCid",
            'age', p."age",
            'stamina', p."stamina",
            'maxPitchCount', p."maxPitchCount",
            'overallRating', p."overallRating",
            'pitchRatings', p."pitchRatings",
            'hittingRatings', p."hittingRatings",
            'potentialOverallRating', p."potentialOverallRating",
            'potentialPitchRatings', p."potentialPitchRatings",
            'potentialHittingRatings', p."potentialHittingRatings",
            'percentileRatings', p."percentileRatings",
            'totalExperience', p."totalExperience",
            'lastGamePitched', p."lastGamePitched",
            'lastGamePlayed', p."lastGamePlayed",
            'lastTeamChange', p."lastTeamChange",
            'lastUpdated', p."lastUpdated",
            'dateCreated', p."dateCreated"
        ) END AS playerJson,
        CASE WHEN l._id IS NULL THEN NULL ELSE json_object(
            '_id', l."_id",
            'rank', l."rank",
            'name', l."name",
            'baseDiamondReward', l."baseDiamondReward",
            'pitchEnvironmentTarget', l."pitchEnvironmentTarget",
            'lastUpdated', l."lastUpdated",
            'dateCreated', l."dateCreated"
        ) END AS leagueJson,
        CASE WHEN s._id IS NULL THEN NULL ELSE json_object(
            '_id', s."_id",
            'startDate', s."startDate",
            'endDate', s."endDate",
            'isInitialized', s."isInitialized",
            'isComplete', s."isComplete",
            'promotionRelegationLog', s."promotionRelegationLog",
            'lastUpdated', s."lastUpdated",
            'dateCreated', s."dateCreated"
        ) END AS seasonJson,
        CASE WHEN t._id IS NULL THEN NULL ELSE json_object(
            '_id', t."_id",
            'name', t."name",
            'abbrev', t."abbrev",
            'mintKey', t."mintKey",
            'longTermRating', t."longTermRating",
            'seasonRating', t."seasonRating",
            'developmentStrategy', t."developmentStrategy",
            'userId', t."userId",
            'colors', t."colors",
            'lastGamePlayed', t."lastGamePlayed",
            'lastUpdated', t."lastUpdated",
            'dateCreated', t."dateCreated"
        ) END AS teamJson
    FROM player_league_season pls
    LEFT JOIN player p ON p._id = pls.playerId
    LEFT JOIN league l ON l._id = pls.leagueId
    LEFT JOIN season s ON s._id = pls.seasonId
    LEFT JOIN team t ON t._id = pls.teamId
`

const INSERT_FIELDS = `
    _id, playerId, leagueId, seasonId, teamId, userId,
    seasonIndex, primaryPosition, age, startDate, endDate,
    contractYear, askingPrice, tradeStrategy,
    overallRating, pitchRatings, hittingRatings, ratingHistory,
    potentialOverallRating, potentialPitchRatings, potentialHittingRatings,
    percentileRatings, seasonStats, stats, lastUpdated, dateCreated
`

const INSERT_VALUES = `
    @_id, @playerId, @leagueId, @seasonId, @teamId, @userId,
    @seasonIndex, @primaryPosition, @age, @startDate, @endDate,
    @contractYear, @askingPrice, @tradeStrategy,
    @overallRating, @pitchRatings, @hittingRatings, @ratingHistory,
    @potentialOverallRating, @potentialPitchRatings, @potentialHittingRatings,
    @percentileRatings, @seasonStats, @stats, @lastUpdated, @dateCreated
`

const UPDATE_FIELDS = `
    playerId = excluded.playerId,
    leagueId = excluded.leagueId,
    seasonId = excluded.seasonId,
    teamId = excluded.teamId,
    userId = excluded.userId,
    seasonIndex = excluded.seasonIndex,
    primaryPosition = excluded.primaryPosition,
    age = excluded.age,
    startDate = excluded.startDate,
    endDate = excluded.endDate,
    contractYear = excluded.contractYear,
    askingPrice = excluded.askingPrice,
    tradeStrategy = excluded.tradeStrategy,
    overallRating = excluded.overallRating,
    pitchRatings = excluded.pitchRatings,
    hittingRatings = excluded.hittingRatings,
    ratingHistory = excluded.ratingHistory,
    potentialOverallRating = excluded.potentialOverallRating,
    potentialPitchRatings = excluded.potentialPitchRatings,
    potentialHittingRatings = excluded.potentialHittingRatings,
    percentileRatings = excluded.percentileRatings,
    seasonStats = excluded.seasonStats,
    stats = excluded.stats,
    lastUpdated = excluded.lastUpdated
`

const GAME_UPDATE_FIELDS = `
    age = excluded.age,
    overallRating = excluded.overallRating,
    pitchRatings = excluded.pitchRatings,
    hittingRatings = excluded.hittingRatings,
    ratingHistory = excluded.ratingHistory,
    potentialOverallRating = excluded.potentialOverallRating,
    potentialPitchRatings = excluded.potentialPitchRatings,
    potentialHittingRatings = excluded.potentialHittingRatings,
    percentileRatings = excluded.percentileRatings,
    seasonStats = excluded.seasonStats,
    stats = excluded.stats,
    lastUpdated = excluded.lastUpdated
`


@injectable()
class PlayerLeagueSeasonRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public create(data: Create<PlayerLeagueSeason>): PlayerLeagueSeason {
        const _id = randomUUID()
        const now = new Date(new Date().toUTCString()).toISOString()

        return this.database.transaction(() => {
            if (this.getById(_id)) throw new Error("PlayerLeagueSeason already exists.")

            return this.put({
                ...data,
                _id: _id,
                dateCreated: now,
                lastUpdated: now
            })
        }).immediate()
    }

    public put(pls: PlayerLeagueSeason): PlayerLeagueSeason {
        const row = this.database.prepare(`
            INSERT INTO player_league_season (${INSERT_FIELDS})
            VALUES (${INSERT_VALUES})
            ON CONFLICT(_id) DO UPDATE SET ${UPDATE_FIELDS}
            RETURNING *
        `).get(this.toRow(pls, new Date(new Date().toUTCString()).toISOString())) as PlayerLeagueSeasonRow

        return this.map(row)
    }

    public updateGameFields(plss: PlayerLeagueSeason[]): void {
        const now = new Date(new Date().toUTCString()).toISOString()

        const statement = this.database.prepare(`
            INSERT INTO player_league_season (${INSERT_FIELDS})
            VALUES (${INSERT_VALUES})
            ON CONFLICT(_id) DO UPDATE SET ${GAME_UPDATE_FIELDS}
        `)

        this.database.transaction(() => {
            for (const pls of plss) {
                statement.run(this.toRow(pls, now))
            }
        })()
    }

    public delete(pls: PlayerLeagueSeason): void {
        this.database.prepare("DELETE FROM player_league_season WHERE _id = ?").run(pls._id)
    }

    public getById(_id: string): PlayerLeagueSeason | undefined {
        return this.select("WHERE pls._id = ?", [_id])[0]
    }

    public getByIds(ids: string[], options: PaginationOptions = {}): PlayerLeagueSeason[] {
        return this.select("WHERE pls._id IN (SELECT value FROM json_each(?))", [JSON.stringify(ids)], options)
    }

    public get(player: Player, league: League, season: Season, options: PaginationOptions = {}): PlayerLeagueSeason[] {
        return this.select("WHERE pls.playerId = ? AND pls.leagueId = ? AND pls.seasonId = ?", [player._id, league._id, season._id], options)
    }

    public getByPlayer(player: Player, options: PaginationOptions = {}): PlayerLeagueSeason[] {
        return this.select("WHERE pls.playerId = ? ORDER BY pls.startDate ASC, pls.seasonIndex ASC", [player._id], options)
    }

    public getIdByPlayerSeason(player: Player, season: Season): string | undefined {
        const row = this.database.prepare(`
            SELECT pls.*
            FROM player_league_season pls
            WHERE
                pls.seasonId = :seasonId AND pls.playerId = :playerId
            ORDER BY pls.startDate DESC, pls.seasonIndex DESC
            LIMIT 1
        `).get({
            playerId: player._id,
            seasonId: season._id
        }) as { _id: string } | undefined

        return row?._id
    }

    public getIdsByPlayersSeason(players: Player[], season: Season): string[] {
        const rows = this.database.prepare(`
            SELECT
                pls._id
            FROM player_league_season pls
            WHERE
                pls.seasonId = :seasonId AND pls.playerId IN (SELECT value FROM json_each(:playerIds))
            ORDER BY pls.startDate DESC, pls.seasonIndex DESC
        `).all({
            playerIds: JSON.stringify(players.map(p => p._id)),
            seasonId: season._id
        }) as { _id: string }[]

        const ids = rows.map(row => row._id)

        return ids
    }

    public getIdsBySeason(season: Season): string[] {
        const rows = this.database.prepare(`
            SELECT
                pls._id
            FROM player_league_season pls
            WHERE
                pls.seasonId = :seasonId
            ORDER BY pls.startDate DESC, pls.seasonIndex DESC
        `).all({
            seasonId: season._id
        }) as { _id: string }[]

        const ids = rows.map(row => row._id)

        return ids
    }

    public getCurrentByTeam(team: Team, options: PaginationOptions = {}): PlayerLeagueSeason[] {
        const rows = this.database.prepare(`
            WITH ranked_seasons AS (
                SELECT pls._id, pls.playerId, pls.teamId, pls.seasonIndex, pls.startDate, pls.endDate,
                    ROW_NUMBER() OVER (PARTITION BY pls.playerId, pls.teamId ORDER BY pls.seasonIndex DESC, pls.startDate DESC) AS row_num
                FROM player_league_season pls
                WHERE pls.teamId = :teamId
                AND pls.startDate IS NOT NULL
                AND julianday(pls.startDate) <= julianday(:today)
                AND (julianday(pls.endDate) >= julianday(:today) OR pls.endDate IS NULL)
            )
            SELECT _id
            FROM ranked_seasons
            WHERE row_num = 1
            ORDER BY startDate DESC, seasonIndex DESC
        `).all({
            teamId: team._id,
            today: dayjs().format("YYYY-MM-DD")
        }) as { _id: string }[]

        const ids = rows.map(row => row._id)

        return this.getOrderedByIds(ids, options)
    }

    public getMostRecentByTeam(team: Team, options: PaginationOptions = {}): PlayerLeagueSeason[] {
        const rows = this.database.prepare(`
            WITH ranked_seasons AS (
                SELECT pls._id, pls.playerId, pls.teamId, pls.seasonIndex, pls.startDate,
                    ROW_NUMBER() OVER (PARTITION BY pls.playerId, pls.teamId ORDER BY pls.seasonIndex DESC) AS row_num
                FROM player_league_season pls
                WHERE pls.teamId = :teamId
            )
            SELECT _id
            FROM ranked_seasons
            WHERE row_num = 1
            ORDER BY startDate DESC, seasonIndex DESC
        `).all({
            teamId: team._id
        }) as { _id: string }[]

        const ids = rows.map(row => row._id)

        return this.getOrderedByIds(ids, options)
    }

    public getMostRecentByTeamSeason(team: Team, season: Season, options: PaginationOptions = {}): PlayerLeagueSeason[] {
        const rows = this.database.prepare(`
            SELECT pls._id
            FROM player_league_season pls
            WHERE pls.seasonId = :seasonId
                AND pls.teamId = :teamId
                AND pls.seasonIndex = (
                    SELECT MAX(latest.seasonIndex)
                    FROM player_league_season latest
                    WHERE latest.seasonId = pls.seasonId
                        AND latest.playerId = pls.playerId
                )
            ORDER BY pls.startDate DESC, pls.seasonIndex DESC
        `).all({
            teamId: team._id,
            seasonId: season._id
        }) as { _id: string }[]

        const ids = rows.map(row => row._id)

        return this.getOrderedByIds(ids, options)
    }

    public getByTeamsSeasonAtDate(teams: { _id: string }[], season: Season, date: Date, options: PaginationOptions = {}): PlayerLeagueSeason[] {
        if (teams.length == 0) return []

        const rows = this.database.prepare(`
            SELECT pls._id
            FROM player_league_season pls
            WHERE pls.seasonId = :seasonId
                AND pls.teamId IN (SELECT value FROM json_each(:teamIds))
                AND julianday(pls.startDate) <= julianday(:date)
                AND (
                    pls.endDate IS NULL
                    OR julianday(:date) < CASE
                        WHEN length(pls.endDate) = 10 THEN julianday(pls.endDate, '+1 day')
                        ELSE julianday(pls.endDate)
                    END
                )
                AND pls.seasonIndex = (
                    SELECT MAX(latest.seasonIndex)
                    FROM player_league_season latest
                    WHERE latest.seasonId = pls.seasonId
                        AND latest.playerId = pls.playerId
                        AND julianday(latest.startDate) <= julianday(:date)
                )
            ORDER BY pls.teamId, pls.playerId
        `).all({
            seasonId: season._id,
            teamIds: JSON.stringify(teams.map(team => team._id)),
            date: date.toISOString()
        }) as { _id: string }[]

        return this.getOrderedByIds(rows.map(row => row._id), options)
    }

    public getMostRecentByTeamsSeason(teams: Team[], season: Season, options: PaginationOptions = {}): PlayerLeagueSeason[] {
        const rows = this.database.prepare(`
            SELECT pls._id
            FROM player_league_season pls
            WHERE pls.seasonId = :seasonId
                AND pls.teamId IN (SELECT value FROM json_each(:teamIds))
                AND pls.seasonIndex = (
                    SELECT MAX(latest.seasonIndex)
                    FROM player_league_season latest
                    WHERE latest.seasonId = pls.seasonId
                        AND latest.playerId = pls.playerId
                )
            ORDER BY pls.startDate DESC, pls.seasonIndex DESC
        `).all({
            teamIds: JSON.stringify(teams.map(team => team._id)),
            seasonId: season._id
        }) as { _id: string }[]

        const ids = rows.map(row => row._id)

        return this.getOrderedByIds(ids, options)
    }

    public getMostRecentInactiveByUserSeason(user: User, season: Season, options: PaginationOptions = {}): PlayerLeagueSeason[] {
        const rows = this.database.prepare(`
            SELECT pls._id
            FROM player_league_season pls
            JOIN (
                SELECT playerId, MAX(seasonIndex) AS maxSeasonIndex
                FROM player_league_season
                WHERE seasonId = :seasonId
                GROUP BY playerId
            ) latest
                ON latest.playerId = pls.playerId
                AND latest.maxSeasonIndex = pls.seasonIndex
            WHERE pls.seasonId = :seasonId
                AND pls.userId = :userId
                AND pls.teamId IS NULL
            ORDER BY pls.startDate DESC, pls.seasonIndex DESC
        `).all({
            userId: user._id,
            seasonId: season._id
        }) as { _id: string }[]

        const ids = rows.map(row => row._id)

        return this.getOrderedByIds(ids, options)
    }

    public getMostRecentByLeagueSeason(league: League, season: Season, options: PaginationOptions = {}): PlayerLeagueSeason[] {
        const rows = this.database.prepare(`
            WITH ranked_seasons AS (
                SELECT pls._id, pls.playerId, pls.leagueId, pls.seasonIndex, pls.startDate,
                    ROW_NUMBER() OVER (PARTITION BY pls.playerId ORDER BY pls.seasonIndex DESC) AS row_num
                FROM player_league_season pls
                WHERE pls.seasonId = :seasonId
                AND pls.leagueId = :leagueId
            )
            SELECT _id
            FROM ranked_seasons
            WHERE row_num = 1
            ORDER BY startDate DESC, seasonIndex DESC
        `).all({
            leagueId: league._id,
            seasonId: season._id
        }) as { _id: string }[]

        const ids = rows.map(row => row._id)

        return this.getOrderedByIds(ids, options)
    }

    public getMostRecentIdsBySeason(season: Season): string[] {
        const rows = this.database.prepare(`
            WITH ranked_seasons AS (
                SELECT
                    pls._id,
                    pls.playerId,
                    pls.seasonIndex,
                    pls.startDate,
                    ROW_NUMBER() OVER (
                        PARTITION BY pls.playerId
                        ORDER BY COALESCE(pls.seasonIndex, 0) DESC, pls.startDate DESC, pls._id DESC
                    ) AS row_num
                FROM player_league_season pls
                WHERE pls.seasonId = :seasonId
            )
            SELECT _id
            FROM ranked_seasons
            WHERE row_num = 1
            ORDER BY startDate DESC, COALESCE(seasonIndex, 0) DESC
        `).all({
            seasonId: season._id
        }) as { _id: string }[]

        const ids = rows.map(row => row._id)

        return ids
    }

    public getMostRecentByPlayerSeason(player: Player, season: Season): PlayerLeagueSeason | undefined {
        const row = this.database.prepare(`
            WITH ranked_seasons AS (
                SELECT pls._id, pls.playerId, pls.seasonIndex, pls.startDate,
                    ROW_NUMBER() OVER (PARTITION BY pls.playerId ORDER BY pls.seasonIndex DESC) AS row_num
                FROM player_league_season pls
                WHERE pls.seasonId = :seasonId
                AND pls.playerId = :playerId
            )
            SELECT _id
            FROM ranked_seasons
            WHERE row_num = 1
            ORDER BY startDate DESC, seasonIndex DESC
            LIMIT 1
        `).get({
            playerId: player._id,
            seasonId: season._id
        }) as { _id: string } | undefined

        return row ? this.getById(row._id) : undefined
    }

    public getMostRecentByPlayersSeason(players: Player[], season: Season, options: PaginationOptions = {}): PlayerLeagueSeason[] {
        const rows = this.database.prepare(`
            WITH ranked_seasons AS (
                SELECT
                    pls._id,
                    pls.playerId,
                    pls.seasonIndex,
                    pls.startDate,
                    ROW_NUMBER() OVER (
                        PARTITION BY pls.playerId
                        ORDER BY pls.seasonIndex DESC
                    ) AS row_num
                FROM player_league_season pls
                WHERE pls.seasonId = :seasonId
                    AND pls.playerId IN (SELECT value FROM json_each(:playerIds))
            )
            SELECT _id
            FROM ranked_seasons
            WHERE row_num = 1
            ORDER BY startDate DESC, seasonIndex DESC
        `).all({
            playerIds: JSON.stringify(players.map(p => p._id)),
            seasonId: season._id
        }) as { _id: string }[]

        const ids = rows.map(row => row._id)

        return this.getOrderedByIds(ids, options)
    }

    public getMostRecentByPlayersTeamSeason(players: Player[], team: Team, season: Season, options: PaginationOptions = {}): PlayerLeagueSeason[] {
        const rows = this.database.prepare(`
            WITH ranked_seasons AS (
                SELECT
                    pls._id,
                    pls.playerId,
                    pls.seasonIndex,
                    pls.startDate,
                    ROW_NUMBER() OVER (
                        PARTITION BY pls.playerId
                        ORDER BY pls.seasonIndex DESC
                    ) AS row_num
                FROM player_league_season pls
                WHERE pls.seasonId = :seasonId
                    AND pls.teamId = :teamId
                    AND pls.playerId IN (SELECT value FROM json_each(:playerIds))
            )
            SELECT _id
            FROM ranked_seasons
            WHERE row_num = 1
            ORDER BY startDate DESC, seasonIndex DESC
        `).all({
            playerIds: JSON.stringify(players.map(p => p._id)),
            teamId: team._id,
            seasonId: season._id
        }) as { _id: string }[]

        const ids = rows.map(row => row._id)

        return this.getOrderedByIds(ids, options)
    }

    public getByLeagueSeason(league: League, season: Season, positions: Position[], sortColumn: string, sortDirection: string, options: PaginationOptions = {}): PlayerLeagueSeason[] {
        const expr = this.getSortExpression(sortColumn)
        const safeDir = sortDirection == "ASC" ? "ASC" : "DESC"

        const rows = this.database.prepare(`
            SELECT pls._id
            FROM player_league_season pls
            JOIN (
                SELECT playerId, MAX(seasonIndex) AS maxSeasonIndex
                FROM player_league_season
                WHERE seasonId = :seasonId
                GROUP BY playerId
            ) latest
                ON latest.playerId = pls.playerId
                AND latest.maxSeasonIndex = pls.seasonIndex
            JOIN player p
                ON p._id = pls.playerId
            WHERE pls.leagueId = :leagueId
            AND pls.seasonId = :seasonId
            AND pls.primaryPosition IN (SELECT value FROM json_each(:positions))
            AND pls.teamId IS NOT NULL
            ORDER BY ${expr} ${safeDir}
            LIMIT :limit OFFSET :offset
        `).all({
            leagueId: league._id,
            seasonId: season._id,
            positions: JSON.stringify(positions),
            limit: options.limit ?? -1,
            offset: options.offset ?? 0
        }) as { _id: string }[]

        const ids = rows.map(row => row._id)

        return this.getOrderedByIds(ids)
    }

    public getFreeAgentsByPosition(position: Position, season: Season, limit: number, offset: number): PlayerLeagueSeason[] {
        const rows = this.database.prepare(`
            SELECT pls.*
            FROM player_league_season pls
            JOIN (
                SELECT playerId, MAX(seasonIndex) AS maxSeasonIndex
                FROM player_league_season
                WHERE seasonId = :seasonId
                GROUP BY playerId
            ) latest
                ON latest.playerId = pls.playerId
                AND latest.maxSeasonIndex = pls.seasonIndex
            INNER JOIN player p ON pls.playerId = p._id
            WHERE pls.primaryPosition = :position
            AND pls.seasonId = :seasonId
            AND pls.teamId IS NULL
            AND pls.userId IS NULL
            AND p.isRetired = 0
            ORDER BY pls.startDate DESC, pls.seasonIndex DESC, p.overallRating DESC, pls._id ASC
            LIMIT :limit OFFSET :offset
        `).all({
            position: position.toString(),
            seasonId: season._id,
            limit: limit,
            offset: offset
        }) as PlayerLeagueSeasonRow[]

        return rows.map(row => this.map(row))
    }

    public getFreeAgentsBySeason(season: Season, positions: Position[], sortColumn: string, sortDirection: string, options: PaginationOptions = {}): PlayerLeagueSeason[] {
        const expr = this.getSortExpression(sortColumn)
        const safeDir = sortDirection == "ASC" ? "ASC" : "DESC"

        const rows = this.database.prepare(`
            SELECT pls._id
            FROM player_league_season pls
            JOIN (
                SELECT playerId, MAX(seasonIndex) AS maxSeasonIndex
                FROM player_league_season
                WHERE seasonId = :seasonId
                GROUP BY playerId
            ) latest
                ON latest.playerId = pls.playerId
                AND latest.maxSeasonIndex = pls.seasonIndex
            JOIN player p ON p._id = pls.playerId
            WHERE pls.seasonId = :seasonId
            AND pls.teamId IS NULL
            AND pls.userId IS NULL
            AND p.isRetired = 0
            AND pls.primaryPosition IN (SELECT value FROM json_each(:positions))
            ORDER BY ${expr} ${safeDir} NULLS LAST, pls._id ASC
            LIMIT :limit OFFSET :offset
        `).all({
            seasonId: season._id,
            positions: JSON.stringify(positions),
            limit: options.limit ?? -1,
            offset: options.offset ?? 0
        }) as { _id: string }[]

        const ids = rows.map(row => row._id)

        return this.getOrderedByIds(ids)
    }

    public getUniqueSeasonCountByPlayer(player: Player): number {
        const row = this.database.prepare(`
            SELECT COUNT(DISTINCT pls.seasonId) AS seasonCount
            FROM player_league_season pls
            WHERE pls.playerId = :playerId
        `).get({
            playerId: player._id
        }) as { seasonCount: number }

        return row.seasonCount
    }

    public getMostRecentCountByUserSeason(userId: string, season: Season): number {
        const row = this.database.prepare(`
            SELECT COUNT(*) AS rosterCount
            FROM player_league_season pls
            JOIN (
                SELECT playerId, MAX(seasonIndex) AS maxSeasonIndex
                FROM player_league_season
                WHERE seasonId = :seasonId
                GROUP BY playerId
            ) latest
                ON latest.playerId = pls.playerId
                AND latest.maxSeasonIndex = pls.seasonIndex
            WHERE pls.seasonId = :seasonId
            AND pls.userId = :userId
        `).get({
            userId: userId,
            seasonId: season._id
        }) as { rosterCount: number }

        return row.rosterCount
    }

    public getMostRecentBySeason(season: Season, options: PaginationOptions = {}): PlayerLeagueSeason[] {
        return this.getOrderedByIds(this.getMostRecentIdsBySeason(season), options)
    }

    private getOrderedByIds(ids: string[], options: PaginationOptions = {}): PlayerLeagueSeason[] {
        const records = this.getByIds(ids)
        const byId = new Map(records.map(record => [record._id, record]))
        const ordered = ids.map(id => byId.get(id)).filter(record => record != undefined) as PlayerLeagueSeason[]
        const offset = options.offset ?? 0

        return ordered.slice(offset, options.limit == null ? undefined : offset + options.limit)
    }

    private select(clause: string, bindings: (string | number | null | undefined)[], options: PaginationOptions = {}): PlayerLeagueSeason[] {
        const rows = this.database.prepare(`
            ${SELECT_WITH_ASSOCIATIONS}
            ${clause}
            LIMIT ? OFFSET ?
        `).all(...bindings, options.limit ?? -1, options.offset ?? 0) as PlayerLeagueSeasonRow[]

        return rows.map(row => this.map(row))
    }

    private getSortExpression(sortColumn: string): string {

        if (sortColumn == "askingPrice") {
            return "pls.askingPrice"
        }

        const key = Object.prototype.hasOwnProperty.call(PLAYER_STATS_SORT_EXPRESSION, sortColumn) ? sortColumn : "overallRating"

        return PLAYER_STATS_SORT_EXPRESSION[key]
    }

    private toRow(pls: PlayerLeagueSeason, now: string): PlayerLeagueSeasonRow {
        return {
            _id: pls._id,
            playerId: pls.playerId,
            leagueId: pls.leagueId ?? null,
            seasonId: pls.seasonId,
            teamId: pls.teamId ?? null,
            userId: pls.userId ?? null,
            seasonIndex: pls.seasonIndex,
            primaryPosition: pls.primaryPosition,
            age: pls.age,
            startDate: pls.startDate ?? null,
            endDate: pls.endDate ?? null,
            contractYear: pls.contractYear == null ? null : JSON.stringify(pls.contractYear),
            askingPrice: pls.askingPrice ?? null,
            tradeStrategy: pls.tradeStrategy == null ? null : JSON.stringify(pls.tradeStrategy),
            ratingHistory: JSON.stringify(pls.ratingHistory),
            overallRating: pls.overallRating,
            pitchRatings: pls.pitchRatings == null ? null : JSON.stringify(pls.pitchRatings),
            hittingRatings: pls.hittingRatings == null ? null : JSON.stringify(pls.hittingRatings),
            potentialOverallRating: pls.potentialOverallRating,
            potentialPitchRatings: pls.potentialPitchRatings == null ? null : JSON.stringify(pls.potentialPitchRatings),
            potentialHittingRatings: pls.potentialHittingRatings == null ? null : JSON.stringify(pls.potentialHittingRatings),
            percentileRatings: pls.percentileRatings == null ? null : JSON.stringify(pls.percentileRatings),
            seasonStats: pls.seasonStats == null ? null : JSON.stringify(pls.seasonStats),
            stats: pls.stats == null ? null : JSON.stringify(pls.stats),
            lastUpdated: now,
            dateCreated: pls.dateCreated ?? now
        }
    }

    private map(row: PlayerLeagueSeasonRow): PlayerLeagueSeason {

        const result: PlayerLeagueSeason = {
            _id: row._id,
            playerId: row.playerId,
            leagueId: row.leagueId,
            seasonId: row.seasonId,
            teamId: row.teamId,
            userId: row.userId,
            seasonIndex: row.seasonIndex,
            primaryPosition: row.primaryPosition,
            age: row.age,
            startDate: row.startDate,
            endDate: row.endDate,
            contractYear: row.contractYear == null ? null : JSON.parse(row.contractYear),
            askingPrice: row.askingPrice ?? null,
            tradeStrategy: row.tradeStrategy == null ? null : JSON.parse(row.tradeStrategy),
            ratingHistory: JSON.parse(row.ratingHistory),
            overallRating: row.overallRating,
            pitchRatings: JSON.parse(row.pitchRatings),
            hittingRatings: JSON.parse(row.hittingRatings),
            potentialOverallRating: row.potentialOverallRating,
            potentialPitchRatings: JSON.parse(row.potentialPitchRatings),
            potentialHittingRatings: JSON.parse(row.potentialHittingRatings),
            percentileRatings: row.percentileRatings == null ? null : JSON.parse(row.percentileRatings),
            seasonStats: JSON.parse(row.seasonStats),
            stats: JSON.parse(row.stats),
            lastUpdated: row.lastUpdated,
            dateCreated: row.dateCreated
        }

        if (row.playerJson !== undefined) {

            const player = row.playerJson == null ? null : JSON.parse(row.playerJson)

            if (player) {

                for (const key of [
                    "pitchingProfile",
                    "hittingProfile",
                    "careerStats",
                    "contract",
                    "completeContracts",
                    "pitchRatings",
                    "hittingRatings",
                    "potentialPitchRatings",
                    "potentialHittingRatings",
                    "percentileRatings"
                ]) {
                    player[key] = player[key] == null ? null : JSON.parse(player[key])
                }

                player.isRetired = player.isRetired == 1

                result.player = {
                    ...player,
                    get fullName() {
                        return `${this.firstName} ${this.lastName}`
                    },
                    get displayName() {
                        return `${this.firstName.substring(0, 1).toUpperCase()}. ${this.lastName}`
                    }
                }

            } else {
                result.player = null
            }

            const league = row.leagueJson == null ? null : JSON.parse(row.leagueJson)

            if (league) {
                league.pitchEnvironmentTarget = league.pitchEnvironmentTarget == null ? null : JSON.parse(league.pitchEnvironmentTarget)
            }

            result.league = league

            const season = row.seasonJson == null ? null : JSON.parse(row.seasonJson)

            if (season) {
                season.isInitialized = season.isInitialized == null ? null : season.isInitialized == 1
                season.isComplete = season.isComplete == null ? null : season.isComplete == 1
                season.promotionRelegationLog = season.promotionRelegationLog == null ? null : JSON.parse(season.promotionRelegationLog)
            }

            result.season = season

            const team = row.teamJson == null ? null : JSON.parse(row.teamJson)

            if (team) {
                for (const key of ["longTermRating", "seasonRating", "developmentStrategy", "colors"]) {
                    team[key] = JSON.parse(team[key])
                }
            }

            result.team = team
        }

        return result
    }

}

export { PlayerLeagueSeasonRepository }