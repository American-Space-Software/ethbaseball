import type { City, CreateWithId, Owner, PaginationOptions, Player, PlayerData, PlayerRow, PlayerTeamRow, PlayerWithTeam, Team } from "./dtos.js"
import { inject, injectable } from "inversify"
import dayjs from "dayjs"

import type { Database } from "better-sqlite3"
import { Position } from "baseball-sim-engine"
import type { HittingRatings, PitchRatings } from "baseball-sim-engine"
import type { PlayerPercentileRatings } from "../service/enums.js"
import { ethers } from "ethers"


const INSERT_FIELDS = `
    _id, transactionHash, firstName, lastName, primaryPosition,
    tokenId, zodiacSign, personalityType, ownerId, pitchingProfile,
    hittingProfile, throws, hits, isRetired, careerStats,
    contract, completeContracts,
    coverImageCid, age, stamina, maxPitchCount, overallRating,
    pitchRatings, hittingRatings, potentialOverallRating, potentialPitchRatings, potentialHittingRatings,
    percentileRatings, totalExperience, lastGamePitched, lastGamePlayed, lastTeamChange,
    lastUpdated, dateCreated
`

const INSERT_VALUES = `
    @_id, @transactionHash, @firstName, @lastName, @primaryPosition,
    @tokenId, @zodiacSign, @personalityType, @ownerId, @pitchingProfile,
    @hittingProfile, @throws, @hits, @isRetired, @careerStats,
    @contract, @completeContracts,
    @coverImageCid, @age, @stamina, @maxPitchCount, @overallRating,
    @pitchRatings, @hittingRatings, @potentialOverallRating, @potentialPitchRatings, @potentialHittingRatings,
    @percentileRatings, @totalExperience, @lastGamePitched, @lastGamePlayed, @lastTeamChange,
    @lastUpdated, @dateCreated
`

const UPDATE_FIELDS = `
    transactionHash = excluded.transactionHash,
    firstName = excluded.firstName,
    lastName = excluded.lastName,
    primaryPosition = excluded.primaryPosition,
    tokenId = excluded.tokenId,
    zodiacSign = excluded.zodiacSign,
    personalityType = excluded.personalityType,
    ownerId = excluded.ownerId,
    pitchingProfile = excluded.pitchingProfile,
    hittingProfile = excluded.hittingProfile,
    throws = excluded.throws,
    hits = excluded.hits,
    isRetired = excluded.isRetired,
    careerStats = excluded.careerStats,
    contract = excluded.contract,
    completeContracts = excluded.completeContracts,
    coverImageCid = excluded.coverImageCid,
    age = excluded.age,
    stamina = excluded.stamina,
    maxPitchCount = excluded.maxPitchCount,
    overallRating = excluded.overallRating,
    pitchRatings = excluded.pitchRatings,
    hittingRatings = excluded.hittingRatings,
    potentialOverallRating = excluded.potentialOverallRating,
    potentialPitchRatings = excluded.potentialPitchRatings,
    potentialHittingRatings = excluded.potentialHittingRatings,
    percentileRatings = excluded.percentileRatings,
    totalExperience = excluded.totalExperience,
    lastGamePitched = excluded.lastGamePitched,
    lastGamePlayed = excluded.lastGamePlayed,
    lastTeamChange = excluded.lastTeamChange,
    lastUpdated = excluded.lastUpdated
`

const GAME_UPDATE_FIELDS = `
    overallRating = excluded.overallRating,
    hittingRatings = excluded.hittingRatings,
    pitchRatings = excluded.pitchRatings,
    potentialOverallRating = excluded.potentialOverallRating,
    potentialPitchRatings = excluded.potentialPitchRatings,
    potentialHittingRatings = excluded.potentialHittingRatings,
    careerStats = excluded.careerStats,
    lastGamePlayed = excluded.lastGamePlayed,
    lastGamePitched = excluded.lastGamePitched,
    age = excluded.age,
    stamina = excluded.stamina,
    totalExperience = excluded.totalExperience
`

const TEAM_SELECT = `
    SELECT p.*, t._id AS joinedTeamId, t.name AS joinedTeamName, c.name AS joinedCityName,
        CASE WHEN t._id IS NULL THEN NULL ELSE json_object(
            '_id', t._id,
            'name', t.name,
            'abbrev', t.abbrev,
            'mintKey', t.mintKey,
            'longTermRating', t.longTermRating,
            'seasonRating', t.seasonRating,
            'developmentStrategy', t.developmentStrategy,
            'userId', t.userId,
            'colors', t.colors,
            'lastGamePlayed', t.lastGamePlayed,
            'lastUpdated', t.lastUpdated,
            'dateCreated', t.dateCreated
        ) END AS teamJson,
        CASE WHEN c._id IS NULL THEN NULL ELSE json_object(
            '_id', c._id,
            'name', c.name,
            'state', c.state,
            'population', c.population,
            'lastUpdated', c.lastUpdated,
            'dateCreated', c.dateCreated
        ) END AS cityJson
    FROM player p
    LEFT JOIN player_league_season pls ON pls._id = (
        SELECT assignment._id
        FROM player_league_season assignment
        WHERE assignment.playerId = p._id
        AND date(assignment.startDate) <= date('now')
        AND (assignment.endDate IS NULL OR date(assignment.endDate) >= date('now'))
        ORDER BY assignment.startDate DESC, assignment.seasonIndex DESC, assignment._id DESC
        LIMIT 1
    )
    LEFT JOIN team t ON t._id = pls.teamId
    LEFT JOIN team_league_season tls ON tls.teamId = pls.teamId
        AND tls.seasonId = pls.seasonId AND tls.leagueId = pls.leagueId
    LEFT JOIN city c ON c._id = tls.cityId
`


@injectable()
class PlayerRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(id: string): Player | undefined {
        const row = this.database.prepare(`SELECT * FROM player WHERE _id = ?`).get(id) as PlayerRow | undefined
        return row ? this.map(row) : undefined
    }

    public create(data: CreateWithId<PlayerData>): Player {

        const now = new Date().toISOString()

        return this.database.transaction(() => {

            if (this.get(data._id)) throw new Error("Player already exists.")

            const player: Player = {
                ...data,
                dateCreated: now,
                lastUpdated: now,
                get fullName() {
                    return `${this.firstName} ${this.lastName}`
                },
                get displayName() {
                    return `${this.firstName.substring(0, 1).toUpperCase()}. ${this.lastName}`
                }
            }

            return this.put(player)

        }).immediate()
    }

    public put(player: Player): Player {
        const row = this.database.prepare(`
            INSERT INTO player (${INSERT_FIELDS}) VALUES (${INSERT_VALUES})
            ON CONFLICT(_id) DO UPDATE SET ${UPDATE_FIELDS}
            RETURNING *
        `).get(this.toRow(player, new Date().toISOString())) as PlayerRow
        return this.map(row)
    }

    public putAll(players: Player[]): void {
        const statement = this.database.prepare(`
            INSERT INTO player (${INSERT_FIELDS}) VALUES (${INSERT_VALUES})
            ON CONFLICT(_id) DO UPDATE SET ${UPDATE_FIELDS}
        `)

        this.database.transaction(() => {
            for (const player of players) {
                statement.run(this.toRow(player, new Date().toISOString()))
            }
        })()
    }

    public updateGameFields(players: Player[]): void {
        const now = new Date().toISOString()
        const statement = this.database.prepare(`
            INSERT INTO player (${INSERT_FIELDS}) VALUES (${INSERT_VALUES})
            ON CONFLICT(_id) DO UPDATE SET ${GAME_UPDATE_FIELDS}
        `)

        this.database.transaction(() => {
            for (const player of players) {
                statement.run(this.toRow(player, now))
            }
        })()
    }

    public delete(player: Player): void {
        this.database.prepare(`DELETE FROM player WHERE _id = ?`).run(player._id)
    }

    public getByTokenId(tokenId: number, options: PaginationOptions = {}): Player | undefined {
        const row = this.database.prepare(`SELECT * FROM player WHERE tokenId = ? ORDER BY tokenId DESC LIMIT 1 OFFSET ?`).get(tokenId, options.offset ?? 0) as PlayerRow | undefined
        return row ? this.map(row) : undefined
    }

    public getByTokenIdWithTeam(tokenId: number, options: PaginationOptions = {}): Player | undefined {
        const row = this.database.prepare(`${TEAM_SELECT} WHERE p.tokenId = ? ORDER BY p.tokenId DESC LIMIT 1 OFFSET ?`).get(tokenId, options.offset ?? 0) as PlayerTeamRow | undefined
        return row ? this.mapWithTeam(row) : undefined
    }

    public getWithTeam(id: string): Player | undefined {
        const row = this.database.prepare(`${TEAM_SELECT} WHERE p._id = ?`).get(id) as PlayerTeamRow | undefined
        return row ? this.mapWithTeam(row) : undefined
    }

    public getWithTeamByIds(ids: string[]): PlayerWithTeam[] {
        return this.database.prepare(`${TEAM_SELECT} WHERE p._id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)).map(row => this.mapWithTeam(row as PlayerTeamRow))
    }

    public getByTokenIds(tokenIds: number[], options: PaginationOptions = {}): Player[] {
        return this.listPlayers(`SELECT * FROM player WHERE tokenId IN (SELECT value FROM json_each(?)) ORDER BY overallRating DESC`, [JSON.stringify(tokenIds)], options)
    }

    public getByIds(ids: string[], options: PaginationOptions = {}): Player[] {
        return this.listPlayers(`SELECT * FROM player WHERE _id IN (SELECT value FROM json_each(?)) ORDER BY overallRating DESC`, [JSON.stringify(ids)], options)
    }

    public getByOwner(owner: Owner, options: PaginationOptions = {}): Player[] {
        return this.listPlayers(`SELECT * FROM player WHERE ownerId = ? ORDER BY lastName ASC, firstName ASC`, [owner._id], options)
    }

    public list(options: PaginationOptions = {}): Player[] {
        return this.listPlayers(`SELECT * FROM player ORDER BY overallRating DESC`, [], options)
    }

    public listWithTeams(options: PaginationOptions = {}): PlayerWithTeam[] {
        const rows = this.database.prepare(`${TEAM_SELECT} ORDER BY p.overallRating DESC LIMIT ? OFFSET ?`).all(options.limit ?? -1, options.offset ?? 0) as PlayerTeamRow[]
        return rows.map(row => this.mapWithTeam(row))
    }

    public listByOwnerWithTeams(owner: Owner, options: PaginationOptions = {}): PlayerWithTeam[] {
        const rows = this.database.prepare(`${TEAM_SELECT} WHERE p.ownerId = ? ORDER BY p.overallRating DESC LIMIT ? OFFSET ?`).all(owner._id, options.limit ?? -1, options.offset ?? 0) as PlayerTeamRow[]
        return rows.map(row => this.mapWithTeam(row))
    }

    public count(): number {
        return (this.database.prepare(`SELECT COUNT(*) AS count FROM player`).get() as { count: number }).count
    }

    public countActive(): number {
        return (this.database.prepare(`SELECT COUNT(*) AS count FROM player WHERE isRetired = 0`).get() as { count: number }).count
    }

    public countByOwner(owner: Owner): number {
        return (this.database.prepare(`SELECT COUNT(*) AS count FROM player WHERE ownerId = ?`).get(owner._id) as { count: number }).count
    }

    public getMaxTokenId(): number {
        return (this.database.prepare(`SELECT COALESCE(MAX(tokenId), 0) AS maximum FROM player`).get() as { maximum: number }).maximum
    }

    public getUpdatedLastGameSince(lastUpdated: Date, options: PaginationOptions = {}): Player[] {
        return this.listPlayers(`SELECT * FROM player WHERE lastGamePlayed >= ? ORDER BY lastGamePlayed DESC`, [lastUpdated.toISOString()], options)
    }

    public getIds(): string[] {
        return this.getIdRows(`SELECT _id FROM player ORDER BY overallRating DESC`)
    }

    public getHitterIds(): string[] {
        return this.getIdRows(`SELECT _id FROM player WHERE primaryPosition != ? ORDER BY overallRating DESC`, Position.PITCHER)
    }

    public getPitcherIds(): string[] {
        return this.getIdRows(`SELECT _id FROM player WHERE primaryPosition = ? ORDER BY overallRating DESC`, Position.PITCHER)
    }

    public getHitterIdsByOwner(owner: Owner): string[] {
        return this.getIdRows(`SELECT _id FROM player WHERE primaryPosition != ? AND ownerId = ?`, Position.PITCHER, owner._id)
    }

    public getPitcherIdsByOwner(owner: Owner): string[] {
        return this.getIdRows(`SELECT _id FROM player WHERE primaryPosition = ? AND ownerId = ?`, Position.PITCHER, owner._id)
    }

    public getFreeAgentPitcherIds(date: Date, options: PaginationOptions = {}): string[] {
        return this.getFreeAgentIds(Position.PITCHER, false, date, options)
    }

    public getFreeAgentHitterIds(date: Date, options: PaginationOptions = {}): string[] {
        return this.getFreeAgentIds(Position.PITCHER, true, date, options)
    }

    public getFreeAgentIdsByPositionAndSalary(position: Position, salary: bigint, date: Date, limit: number, offset: number): string[] {
        return this.getFreeAgentIds(position, false, date, { limit: limit, offset: offset }, salary)
    }

    public getPlayerIdsByGameDate(date: Date): string[] {
        return this.getIdRows(`
            SELECT DISTINCT pls.playerId AS _id
            FROM game g
            INNER JOIN game_team gt ON gt.gameId = g._id
            INNER JOIN player_league_season pls
                ON pls.seasonId = g.seasonId
                AND pls.teamId = gt.teamId
            WHERE g.gameDate = ?
                AND g.isStarted = 1
                AND julianday(pls.startDate) <= julianday(g.startDate)
                AND (
                    pls.endDate IS NULL
                    OR julianday(g.startDate) < CASE
                        WHEN length(pls.endDate) = 10 THEN julianday(pls.endDate, '+1 day')
                        ELSE julianday(pls.endDate)
                    END
                )
                AND pls.seasonIndex = (
                    SELECT MAX(latest.seasonIndex)
                    FROM player_league_season latest
                    WHERE latest.seasonId = pls.seasonId
                        AND latest.playerId = pls.playerId
                        AND julianday(latest.startDate) <= julianday(g.startDate)
                )
            ORDER BY pls.playerId
        `, dayjs(date).format("YYYY-MM-DD"))
    }

    public getPlayerPercentileRatings(): PlayerPercentileRatings[] {
        const rows = this.database.prepare(`
            WITH base AS (
                SELECT
                    p._id AS player_id,
                    p.overallRating AS overall_n,

                    /* hitting (player.hittingRatings) */
                    CAST(p.hittingRatings->>"$.arm"                 AS DECIMAL(10,4)) AS arm_n,
                    CAST(p.hittingRatings->>"$.defense"             AS DECIMAL(10,4)) AS defense_n,
                    CAST(p.hittingRatings->>"$.speed"               AS DECIMAL(10,4)) AS speed_n,
                    CAST(p.hittingRatings->>"$.steals"              AS DECIMAL(10,4)) AS steals_n,

                    CAST(p.hittingRatings->>"$.vsR.plateDiscipline" AS DECIMAL(10,4)) AS r_plateDiscipline_n,
                    CAST(p.hittingRatings->>"$.vsR.contact"         AS DECIMAL(10,4)) AS r_contact_n,
                    CAST(p.hittingRatings->>"$.vsR.gapPower"        AS DECIMAL(10,4)) AS r_gapPower_n,
                    CAST(p.hittingRatings->>"$.vsR.homerunPower"    AS DECIMAL(10,4)) AS r_homerunPower_n,

                    CAST(p.hittingRatings->>"$.vsL.plateDiscipline" AS DECIMAL(10,4)) AS l_plateDiscipline_n,
                    CAST(p.hittingRatings->>"$.vsL.contact"         AS DECIMAL(10,4)) AS l_contact_n,
                    CAST(p.hittingRatings->>"$.vsL.gapPower"        AS DECIMAL(10,4)) AS l_gapPower_n,
                    CAST(p.hittingRatings->>"$.vsL.homerunPower"    AS DECIMAL(10,4)) AS l_homerunPower_n,

                    /* pitching (player_league_season.pitchRatings) */
                    CAST(pls.pitchRatings->>"$.power"               AS DECIMAL(10,4)) AS power_n,
                    CAST(pls.pitchRatings->>"$.vsR.control"         AS DECIMAL(10,4)) AS r_control_n,
                    CAST(pls.pitchRatings->>"$.vsR.movement"        AS DECIMAL(10,4)) AS r_movement_n,
                    CAST(pls.pitchRatings->>"$.vsL.control"         AS DECIMAL(10,4)) AS l_control_n,
                    CAST(pls.pitchRatings->>"$.vsL.movement"        AS DECIMAL(10,4)) AS l_movement_n

                FROM player p
                JOIN player_league_season pls
                    ON pls.playerId = p._id
                )
                SELECT
                b.player_id,

                /* overall */
                ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.overall_n IS NOT NULL) ORDER BY b.overall_n), 1) AS overallRating_pct,

                /* hitting percentiles */
                CASE WHEN b.arm_n IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.arm_n IS NOT NULL) ORDER BY b.arm_n), 1) END AS arm_pct,
                CASE WHEN b.defense_n IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.defense_n IS NOT NULL) ORDER BY b.defense_n), 1) END AS defense_pct,
                CASE WHEN b.speed_n IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.speed_n IS NOT NULL) ORDER BY b.speed_n), 1) END AS speed_pct,
                CASE WHEN b.steals_n IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.steals_n IS NOT NULL) ORDER BY b.steals_n), 1) END AS steals_pct,

                CASE WHEN b.r_plateDiscipline_n IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.r_plateDiscipline_n IS NOT NULL) ORDER BY b.r_plateDiscipline_n), 1) END AS r_plateDiscipline_pct,
                CASE WHEN b.r_contact_n          IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.r_contact_n          IS NOT NULL) ORDER BY b.r_contact_n),          1) END AS r_contact_pct,
                CASE WHEN b.r_gapPower_n         IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.r_gapPower_n         IS NOT NULL) ORDER BY b.r_gapPower_n),         1) END AS r_gapPower_pct,
                CASE WHEN b.r_homerunPower_n     IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.r_homerunPower_n     IS NOT NULL) ORDER BY b.r_homerunPower_n),     1) END AS r_homerunPower_pct,

                CASE WHEN b.l_plateDiscipline_n IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.l_plateDiscipline_n IS NOT NULL) ORDER BY b.l_plateDiscipline_n), 1) END AS l_plateDiscipline_pct,
                CASE WHEN b.l_contact_n          IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.l_contact_n          IS NOT NULL) ORDER BY b.l_contact_n),          1) END AS l_contact_pct,
                CASE WHEN b.l_gapPower_n         IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.l_gapPower_n         IS NOT NULL) ORDER BY b.l_gapPower_n),         1) END AS l_gapPower_pct,
                CASE WHEN b.l_homerunPower_n     IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.l_homerunPower_n     IS NOT NULL) ORDER BY b.l_homerunPower_n),     1) END AS l_homerunPower_pct,

                /* pitching percentiles */
                CASE WHEN b.power_n      IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.power_n      IS NOT NULL) ORDER BY b.power_n),      1) END AS power_pct,
                CASE WHEN b.r_control_n  IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.r_control_n  IS NOT NULL) ORDER BY b.r_control_n),  1) END AS r_control_pct,
                CASE WHEN b.r_movement_n IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.r_movement_n IS NOT NULL) ORDER BY b.r_movement_n), 1) END AS r_movement_pct,
                CASE WHEN b.l_control_n  IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.l_control_n  IS NOT NULL) ORDER BY b.l_control_n),  1) END AS l_control_pct,
                CASE WHEN b.l_movement_n IS NULL THEN NULL ELSE ROUND(100 * CUME_DIST() OVER (PARTITION BY (b.l_movement_n IS NOT NULL) ORDER BY b.l_movement_n), 1) END AS l_movement_pct
                FROM base b
        `).all() as any[]

        const num = (v: any): number | undefined => (v == null ? undefined : Number(v))
        const nonEmpty = <T extends object>(o: T): T | undefined => Object.values(o as any).some(v => v != undefined) ? o : undefined

        const mapRowToPlayerRatingPercentiles = (row: any): PlayerPercentileRatings => {

            const hittingVsR = nonEmpty({
                plateDiscipline: num(row.r_plateDiscipline_pct),
                contact: num(row.r_contact_pct),
                gapPower: num(row.r_gapPower_pct),
                homerunPower: num(row.r_homerunPower_pct),
            })

            const hittingVsL = nonEmpty({
                plateDiscipline: num(row.l_plateDiscipline_pct),
                contact: num(row.l_contact_pct),
                gapPower: num(row.l_gapPower_pct),
                homerunPower: num(row.l_homerunPower_pct),
            })

            const pitchVsR = nonEmpty({
                control: num(row.r_control_pct),
                movement: num(row.r_movement_pct),
            })

            const pitchVsL = nonEmpty({
                control: num(row.l_control_pct),
                movement: num(row.l_movement_pct),
            })


            const hittingRatings: HittingRatings = {
                defense: num(row.defense_pct),
                arm: num(row.arm_pct),
                speed: num(row.speed_pct),
                steals: num(row.steals_pct),
                ...(hittingVsR ? { vsR: hittingVsR } : {}),
                ...(hittingVsL ? { vsL: hittingVsL } : {}),
            }


            const pitchRatings: PitchRatings = {
                power: num(row.power_pct),
                ...(pitchVsR ? { vsR: pitchVsR } : {}),
                ...(pitchVsL ? { vsL: pitchVsL } : {}),
            }


            return {
                _id: String(row.player_id),
                overallRating_pct: row.overallRating_pct ?? null,
                hittingRatings: hittingRatings,
                pitchRatings: pitchRatings,
            }
        }

        return rows.map(mapRowToPlayerRatingPercentiles)
    }

    private getFreeAgentIds(position: Position, excludePosition: boolean, date: Date, options: PaginationOptions, salary?: bigint): string[] {

        const theDate = date.toISOString()

        const salaryFilter = salary != undefined
            ? "AND pls.askingPrice IS NOT NULL AND pls.askingPrice <= ?"
            : ""

        const parameters: (string | number)[] = [
            theDate,
            theDate,
            position
        ]

        if (salary != undefined) {
            parameters.push(Number(ethers.formatUnits(salary, "ether")))
        }

        parameters.push(options.limit ?? -1, options.offset ?? 0)

        return this.getIdRows(`
            SELECT p._id
            FROM player p
            INNER JOIN player_league_season pls ON pls._id = (
                SELECT assignment._id
                FROM player_league_season assignment
                WHERE assignment.playerId = p._id
                AND julianday(assignment.startDate) <= julianday(?)
                AND (
                    julianday(assignment.endDate) >= julianday(?)
                    OR assignment.endDate IS NULL
                )
                ORDER BY
                    assignment.startDate DESC,
                    assignment.seasonIndex DESC,
                    assignment._id DESC
                LIMIT 1
            )
            WHERE p.primaryPosition ${excludePosition ? "!=" : "="} ?
            AND p.isRetired = 0
            AND pls.teamId IS NULL
            AND pls.userId IS NULL
            ${salaryFilter}
            ORDER BY p.overallRating DESC
            LIMIT ? OFFSET ?
        `, ...parameters)
    }

    private getIdRows(sql: string, ...parameters: (string | number)[]): string[] {
        const rows = this.database.prepare(sql).all(...parameters) as { _id: string }[]
        return rows.map(row => row._id)
    }

    private listPlayers(sql: string, parameters: (string | number)[], options: PaginationOptions): Player[] {
        const rows = this.database.prepare(`${sql} LIMIT ? OFFSET ?`).all(...parameters, options.limit ?? -1, options.offset ?? 0) as PlayerRow[]
        return rows.map(row => this.map(row))
    }

    private toRow(player: Player, now: string): PlayerRow {
        return {
            _id: player._id,
            transactionHash: player.transactionHash ?? null,
            firstName: player.firstName,
            lastName: player.lastName,
            primaryPosition: player.primaryPosition,
            tokenId: player.tokenId ?? null,
            zodiacSign: player.zodiacSign,
            personalityType: player.personalityType,
            ownerId: player.ownerId ?? null,
            pitchingProfile: JSON.stringify(player.pitchingProfile),
            hittingProfile: JSON.stringify(player.hittingProfile),
            throws: player.throws,
            hits: player.hits,
            isRetired: player.isRetired == null ? null : Number(player.isRetired),
            careerStats: player.careerStats == null ? null : JSON.stringify(player.careerStats),
            contract: player.contract == null ? null : JSON.stringify(player.contract),
            completeContracts: player.completeContracts == null ? null : JSON.stringify(player.completeContracts),
            coverImageCid: player.coverImageCid ?? null,
            age: player.age,
            stamina: player.stamina,
            maxPitchCount: player.maxPitchCount ?? 0,
            overallRating: player.overallRating,
            pitchRatings: JSON.stringify(player.pitchRatings),
            hittingRatings: JSON.stringify(player.hittingRatings),
            potentialOverallRating: player.potentialOverallRating,
            potentialPitchRatings: JSON.stringify(player.potentialPitchRatings),
            potentialHittingRatings: JSON.stringify(player.potentialHittingRatings),
            percentileRatings: player.percentileRatings == null ? null : JSON.stringify(player.percentileRatings),
            totalExperience: player.totalExperience ?? "0",
            lastGamePitched: player.lastGamePitched ?? null,
            lastGamePlayed: player.lastGamePlayed ?? null,
            lastTeamChange: player.lastTeamChange ?? null,
            lastUpdated: now,
            dateCreated: player.dateCreated ?? now,
        }
    }

    private map(row: PlayerRow): Player {
        return {
            _id: row._id,
            transactionHash: row.transactionHash,
            firstName: row.firstName,
            lastName: row.lastName,
            primaryPosition: row.primaryPosition,
            tokenId: row.tokenId,
            zodiacSign: row.zodiacSign,
            personalityType: row.personalityType,
            ownerId: row.ownerId,
            pitchingProfile: JSON.parse(row.pitchingProfile),
            hittingProfile: JSON.parse(row.hittingProfile),
            throws: row.throws,
            hits: row.hits,
            isRetired: row.isRetired == 1,
            careerStats: row.careerStats == null ? null : JSON.parse(row.careerStats),
            contract: row.contract == null ? null : JSON.parse(row.contract),
            completeContracts: row.completeContracts == null ? null : JSON.parse(row.completeContracts),
            coverImageCid: row.coverImageCid,
            age: row.age,
            stamina: row.stamina,
            maxPitchCount: row.maxPitchCount,
            overallRating: row.overallRating,
            pitchRatings: JSON.parse(row.pitchRatings),
            hittingRatings: JSON.parse(row.hittingRatings),
            potentialOverallRating: row.potentialOverallRating,
            potentialPitchRatings: JSON.parse(row.potentialPitchRatings),
            potentialHittingRatings: JSON.parse(row.potentialHittingRatings),
            percentileRatings: row.percentileRatings == null ? null : JSON.parse(row.percentileRatings),
            totalExperience: row.totalExperience,
            lastGamePitched: row.lastGamePitched,
            lastGamePlayed: row.lastGamePlayed,
            lastTeamChange: row.lastTeamChange,
            lastUpdated: row.lastUpdated,
            dateCreated: row.dateCreated,
            get fullName() {
                return `${this.firstName} ${this.lastName}`
            },
            get displayName() {
                return `${this.firstName.substring(0, 1).toUpperCase()}. ${this.lastName}`
            }
        }
    }

    private mapWithTeam(row: PlayerTeamRow): PlayerWithTeam {
        const player = this.map(row)
        let team: (Team & { city?: City | null }) | null = null

        if (row.teamJson != null) {
            const data = JSON.parse(row.teamJson)
            team = {
                ...data,
                longTermRating: JSON.parse(data.longTermRating),
                seasonRating: JSON.parse(data.seasonRating),
                developmentStrategy: JSON.parse(data.developmentStrategy),
                colors: JSON.parse(data.colors),
                city: row.cityJson == null ? null : JSON.parse(row.cityJson)
            }
        }

        return Object.assign(player, {
            team: team,
            teamId: row.joinedTeamId,
            teamName: row.joinedTeamName,
            cityName: row.joinedCityName
        })
    }

}

export { PlayerRepository }