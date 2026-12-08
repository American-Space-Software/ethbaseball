import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import dayjs from "dayjs"
import type { HitResultCount } from "baseball-sim-engine"
import type { CreateWithId, Game, GameHitResult, GameHitResultRow, PaginationOptions, Player, Season } from "./dtos.js"


const SUM_QUERY_FIELDS = `
    SUM(r.pa) AS pa,
    SUM(r.assists) AS assists,
    SUM(r.atBats) AS atBats,
    SUM(r.hits) AS hits,
    SUM(r.runs) AS runs,
    SUM(r.bb) AS bb,
    SUM(r.cs) AS cs,
    SUM(r.singles) AS singles,
    SUM(r.doubles) AS doubles,
    SUM(r.triples) AS triples,
    SUM(r.e) AS e,
    SUM(r.flyBalls) AS flyBalls,
    SUM(r.flyOuts) AS flyOuts,
    SUM(r.gidp) AS gidp,
    SUM(r.passedBalls) AS passedBalls,
    SUM(r.groundBalls) AS groundBalls,
    SUM(r.groundOuts) AS groundOuts,
    SUM(r.hbp) AS hbp,
    SUM(r.homeRuns) AS homeRuns,
    SUM(r.lineDrives) AS lineDrives,
    SUM(r.lineOuts) AS lineOuts,
    SUM(r.outs) AS outs,
    SUM(r.lob) AS lob,
    SUM(r.po) AS po,
    SUM(r.rbi) AS rbi,
    SUM(r.sacBunts) AS sacBunts,
    SUM(r.sacFlys) AS sacFlys,
    SUM(r.sb) AS sb,
    SUM(r.so) AS so,
    SUM(r.wpa) AS wpa,
    SUM(r.teamWins) AS teamWins,
    SUM(r.teamLosses) AS teamLosses,
    SUM(r.pitches) AS pitches,
    SUM(r.balls) AS balls,
    SUM(r.strikes) AS strikes,
    SUM(r.fouls) AS fouls,
    SUM(r.swings) AS swings,
    SUM(r.swingAtBalls) AS swingAtBalls,
    SUM(r.swingAtStrikes) AS swingAtStrikes,
    SUM(r.inZoneContact) AS inZoneContact,
    SUM(r.outZoneContact) AS outZoneContact,
    SUM(r.inZone) AS inZone,
    SUM(r.ballsInPlay) AS ballsInPlay,
    SUM(r.sbAttempts) AS sbAttempts,
    SUM(r.totalPitchQuality) AS totalPitchQuality,
    SUM(r.totalPitchPowerQuality) AS totalPitchPowerQuality,
    SUM(r.totalPitchLocationQuality) AS totalPitchLocationQuality,
    SUM(r.totalPitchMovementQuality) AS totalPitchMovementQuality,
    SUM(r.csDefense) AS csDefense,
    SUM(r.doublePlays) AS doublePlays
`


@injectable()
class GameHitResultRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(game: Game, player: Player): GameHitResult | undefined {
        return this.getByIds(game._id, player._id)
    }

    private getByIds(gameId: string, playerId: string): GameHitResult | undefined {
        const row = this.database.prepare(`SELECT * FROM game_hit_result WHERE gameId = ? AND playerId = ?`).get(gameId, playerId) as GameHitResultRow | undefined
        return row ? this.map(row) : undefined
    }

    public create(data: CreateWithId<GameHitResult>): GameHitResult {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.getByIds(data.gameId, data.playerId)) throw new Error("GameHitResult already exists.")
            return this.put({ ...data, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: GameHitResult): GameHitResult {
        return this.save(record, false)
    }

    private save(record: GameHitResult, bulk: boolean): GameHitResult {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "game_hit_result" ("gameId", "teamId", "playerId", "age", "teamWins", "teamLosses", "pa", "atBats", "hits", "singles", "doubles", "triples", "homeRuns", "runs", "rbi", "bb", "sbAttempts", "sb", "cs", "hbp", "so", "lob", "sacBunts", "sacFlys", "groundOuts", "flyOuts", "lineOuts", "outs", "groundBalls", "lineDrives", "flyBalls", "gidp", "po", "assists", "outfieldAssists", "csDefense", "doublePlays", "e", "passedBalls", "wpa", "pitches", "balls", "strikes", "fouls", "inZone", "swings", "swingAtBalls", "swingAtStrikes", "ballsInPlay", "inZoneContact", "outZoneContact", "totalPitchQuality", "totalPitchPowerQuality", "totalPitchLocationQuality", "totalPitchMovementQuality", "overallRatingBefore", "overallRatingAfter", "careerStats", "startDate", "lastUpdated", "dateCreated")
            VALUES (@gameId, @teamId, @playerId, @age, @teamWins, @teamLosses, @pa, @atBats, @hits, @singles, @doubles, @triples, @homeRuns, @runs, @rbi, @bb, @sbAttempts, @sb, @cs, @hbp, @so, @lob, @sacBunts, @sacFlys, @groundOuts, @flyOuts, @lineOuts, @outs, @groundBalls, @lineDrives, @flyBalls, @gidp, @po, @assists, @outfieldAssists, @csDefense, @doublePlays, @e, @passedBalls, @wpa, @pitches, @balls, @strikes, @fouls, @inZone, @swings, @swingAtBalls, @swingAtStrikes, @ballsInPlay, @inZoneContact, @outZoneContact, @totalPitchQuality, @totalPitchPowerQuality, @totalPitchLocationQuality, @totalPitchMovementQuality, @overallRatingBefore, @overallRatingAfter, @careerStats, @startDate, @lastUpdated, @dateCreated)
            ON CONFLICT ("gameId", "playerId") DO UPDATE SET
                ${bulk ? "" : '"teamId" = excluded."teamId",'}
                "age" = excluded."age",
                "teamWins" = excluded."teamWins",
                "teamLosses" = excluded."teamLosses",
                "pa" = excluded."pa",
                "atBats" = excluded."atBats",
                "hits" = excluded."hits",
                "singles" = excluded."singles",
                "doubles" = excluded."doubles",
                "triples" = excluded."triples",
                "homeRuns" = excluded."homeRuns",
                "runs" = excluded."runs",
                "rbi" = excluded."rbi",
                "bb" = excluded."bb",
                "sbAttempts" = excluded."sbAttempts",
                "sb" = excluded."sb",
                "cs" = excluded."cs",
                "hbp" = excluded."hbp",
                "so" = excluded."so",
                "lob" = excluded."lob",
                "sacBunts" = excluded."sacBunts",
                "sacFlys" = excluded."sacFlys",
                "groundOuts" = excluded."groundOuts",
                "flyOuts" = excluded."flyOuts",
                "lineOuts" = excluded."lineOuts",
                "outs" = excluded."outs",
                "groundBalls" = excluded."groundBalls",
                "lineDrives" = excluded."lineDrives",
                "flyBalls" = excluded."flyBalls",
                "gidp" = excluded."gidp",
                "po" = excluded."po",
                "assists" = excluded."assists",
                "outfieldAssists" = excluded."outfieldAssists",
                "csDefense" = excluded."csDefense",
                "doublePlays" = excluded."doublePlays",
                "e" = excluded."e",
                "passedBalls" = excluded."passedBalls",
                "wpa" = excluded."wpa",
                "pitches" = excluded."pitches",
                "balls" = excluded."balls",
                "strikes" = excluded."strikes",
                "fouls" = excluded."fouls",
                "inZone" = excluded."inZone",
                "swings" = excluded."swings",
                "swingAtBalls" = excluded."swingAtBalls",
                "swingAtStrikes" = excluded."swingAtStrikes",
                "ballsInPlay" = excluded."ballsInPlay",
                "inZoneContact" = excluded."inZoneContact",
                "outZoneContact" = excluded."outZoneContact",
                "totalPitchQuality" = excluded."totalPitchQuality",
                "totalPitchPowerQuality" = excluded."totalPitchPowerQuality",
                "totalPitchLocationQuality" = excluded."totalPitchLocationQuality",
                "totalPitchMovementQuality" = excluded."totalPitchMovementQuality",
                "overallRatingBefore" = excluded."overallRatingBefore",
                "overallRatingAfter" = excluded."overallRatingAfter",
                "careerStats" = excluded."careerStats",
                "startDate" = excluded."startDate",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            gameId: record.gameId,
            teamId: record.teamId,
            playerId: record.playerId,
            age: record.age,
            teamWins: record.teamWins,
            teamLosses: record.teamLosses,
            pa: record.pa,
            atBats: record.atBats,
            hits: record.hits,
            singles: record.singles,
            doubles: record.doubles,
            triples: record.triples,
            homeRuns: record.homeRuns,
            runs: record.runs,
            rbi: record.rbi,
            bb: record.bb,
            sbAttempts: record.sbAttempts,
            sb: record.sb,
            cs: record.cs,
            hbp: record.hbp,
            so: record.so,
            lob: record.lob,
            sacBunts: record.sacBunts,
            sacFlys: record.sacFlys,
            groundOuts: record.groundOuts,
            flyOuts: record.flyOuts,
            lineOuts: record.lineOuts,
            outs: record.outs,
            groundBalls: record.groundBalls,
            lineDrives: record.lineDrives,
            flyBalls: record.flyBalls,
            gidp: record.gidp,
            po: record.po,
            assists: record.assists,
            outfieldAssists: record.outfieldAssists,
            csDefense: record.csDefense,
            doublePlays: record.doublePlays,
            e: record.e,
            passedBalls: record.passedBalls,
            wpa: record.wpa ?? null,
            pitches: record.pitches,
            balls: record.balls,
            strikes: record.strikes,
            fouls: record.fouls,
            inZone: record.inZone,
            swings: record.swings,
            swingAtBalls: record.swingAtBalls,
            swingAtStrikes: record.swingAtStrikes,
            ballsInPlay: record.ballsInPlay,
            inZoneContact: record.inZoneContact,
            outZoneContact: record.outZoneContact,
            totalPitchQuality: record.totalPitchQuality,
            totalPitchPowerQuality: record.totalPitchPowerQuality,
            totalPitchLocationQuality: record.totalPitchLocationQuality,
            totalPitchMovementQuality: record.totalPitchMovementQuality,
            overallRatingBefore: record.overallRatingBefore ?? null,
            overallRatingAfter: record.overallRatingAfter ?? null,
            careerStats: record.careerStats == null ? null : JSON.stringify(record.careerStats),
            startDate: record.startDate ?? null,
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as GameHitResultRow
        return this.map(row)
    }

    public getByPlayer(player: Player, options: PaginationOptions = {}): GameHitResult[] {
        const rows = this.database.prepare(`SELECT r.* FROM game_hit_result r JOIN game g ON g._id = r.gameId WHERE r.playerId = ? ORDER BY r.startDate DESC LIMIT ? OFFSET ?`).all(player._id, options.limit ?? -1, options.offset ?? 0) as GameHitResultRow[]
        return rows.map(row => this.map(row))
    }

    public getPlayersCareerHitResults(playerIds: string[]): HitResultCount[] {
        return this.database.prepare(`SELECT r.playerId, COUNT(*) AS games, ${SUM_QUERY_FIELDS} FROM game_hit_result r WHERE r.playerId IN (SELECT value FROM json_each(?)) GROUP BY r.playerId`).all(JSON.stringify(playerIds)) as HitResultCount[]
    }

    public getPlayersSeasonHitResults(playerIds: string[], seasonId: string): HitResultCount[] {
        return this.database.prepare(`SELECT r.playerId, COUNT(*) AS games, ${SUM_QUERY_FIELDS} FROM game_hit_result r JOIN game g ON g._id = r.gameId WHERE g.seasonId = ? AND r.playerId IN (SELECT value FROM json_each(?)) GROUP BY r.playerId`).all(seasonId, JSON.stringify(playerIds)) as HitResultCount[]
    }

    public getPlayerCareerHitResult(player: Player): HitResultCount | undefined {
        return this.getPlayersCareerHitResults([player._id])[0]
    }

    public getPlayerSeasonHitResult(player: Player, season: Season): HitResultCount | undefined {
        return this.getPlayersSeasonHitResults([player._id], season._id)[0]
    }

    public getGlobalHitResult(): HitResultCount {
        return this.database.prepare(`SELECT COUNT(*) AS games, COUNT(DISTINCT r.gameId) AS uniqueGames, ${SUM_QUERY_FIELDS} FROM game_hit_result r`).get() as HitResultCount
    }

    public getSumsByPlayerAndDate(player: Player, date: Date | string): HitResultCount {
        return this.database.prepare(`SELECT COUNT(*) AS games, ${SUM_QUERY_FIELDS} FROM game_hit_result r JOIN game g ON g._id = r.gameId WHERE date(g.gameDate) = date(?) AND r.playerId = ?`).get(dayjs(date).format("YYYY-MM-DD"), player._id) as HitResultCount
    }

    public updateGameHitResults(records: GameHitResult[]): void {
        this.database.transaction(() => {
            for (const record of records) this.save(record, true)
        })()
    }

    private map(row: GameHitResultRow): GameHitResult {
        return {
            ...row,
            careerStats: row.careerStats == null ? null : JSON.parse(String(row.careerStats))
        }
    }

}


export {
    GameHitResultRepository
}
