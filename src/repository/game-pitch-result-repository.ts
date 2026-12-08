import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import dayjs from "dayjs"
import type { PitchResultCount } from "baseball-sim-engine"
import type { CreateWithId, Game, GamePitchResult, GamePitchResultRow, PaginationOptions, Player, Season } from "./dtos.js"


const SUM_QUERY_FIELDS = `
    SUM(r.atBats) AS atBats,
    SUM(r.hits) AS hits,
    SUM(r.battersFaced) AS battersFaced,
    SUM(r.bb) AS bb,
    SUM(r.bs) AS bs,
    SUM(r.cg) AS cg,
    SUM(r.doubles) AS doubles,
    SUM(r.er) AS er,
    SUM(r.flyBalls) AS flyBalls,
    SUM(r.flyOuts) AS flyOuts,
    SUM(r.groundBalls) AS groundBalls,
    SUM(r.groundOuts) AS groundOuts,
    SUM(r.hbp) AS hbp,
    SUM(r.homeRuns) AS homeRuns,
    SUM(r.lineDrives) AS lineDrives,
    SUM(r.lineOuts) AS lineOuts,
    SUM(r.losses) AS losses,
    SUM(r.outs) AS outs,
    SUM(r.runs) AS runs,
    SUM(r.saves) AS saves,
    SUM(r.sho) AS sho,
    SUM(r.singles) AS singles,
    SUM(r.so) AS so,
    SUM(r.starts) AS starts,
    SUM(r.triples) AS triples,
    SUM(r.wins) AS wins,
    SUM(r.wpa) AS wpa,
    SUM(r.balls) AS balls,
    SUM(r.strikes) AS strikes,
    SUM(r.fouls) AS fouls,
    SUM(r.pitches) AS pitches,
    SUM(r.wildPitches) AS wildPitches,
    SUM(r.swings) AS swings,
    SUM(r.swingAtBalls) AS swingAtBalls,
    SUM(r.swingAtStrikes) AS swingAtStrikes,
    SUM(r.inZoneContact) AS inZoneContact,
    SUM(r.outZoneContact) AS outZoneContact,
    SUM(r.inZone) AS inZone,
    SUM(r.ballsInPlay) AS ballsInPlay,
    SUM(r.sacFlys) AS sacFlys,
    SUM(r.totalPitchQuality) AS totalPitchQuality,
    SUM(r.totalPitchPowerQuality) AS totalPitchPowerQuality,
    SUM(r.totalPitchLocationQuality) AS totalPitchLocationQuality,
    SUM(r.totalPitchMovementQuality) AS totalPitchMovementQuality
`


@injectable()
class GamePitchResultRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(game: Game, player: Player): GamePitchResult | undefined {
        return this.getByIds(game._id, player._id)
    }

    private getByIds(gameId: string, playerId: string): GamePitchResult | undefined {
        const row = this.database.prepare(`SELECT * FROM game_pitch_result WHERE gameId = ? AND playerId = ?`).get(gameId, playerId) as GamePitchResultRow | undefined
        return row ? this.map(row) : undefined
    }

    public create(data: CreateWithId<GamePitchResult>): GamePitchResult {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.getByIds(data.gameId, data.playerId)) throw new Error("GamePitchResult already exists.")
            return this.put({ ...data, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: GamePitchResult): GamePitchResult {
        return this.save(record, false)
    }

    private save(record: GamePitchResult, bulk: boolean): GamePitchResult {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "game_pitch_result" ("gameId", "teamId", "playerId", "age", "teamWins", "teamLosses", "starts", "wins", "losses", "saves", "bs", "outs", "er", "so", "hits", "bb", "sho", "cg", "hbp", "singles", "doubles", "triples", "battersFaced", "atBats", "runs", "homeRuns", "groundOuts", "flyOuts", "lineOuts", "groundBalls", "lineDrives", "flyBalls", "sacFlys", "wpa", "wildPitches", "pitches", "strikes", "balls", "fouls", "inZone", "swings", "swingAtBalls", "swingAtStrikes", "ballsInPlay", "inZoneContact", "outZoneContact", "totalPitchQuality", "totalPitchPowerQuality", "totalPitchLocationQuality", "totalPitchMovementQuality", "overallRatingBefore", "overallRatingAfter", "careerStats", "startDate", "lastUpdated", "dateCreated")
            VALUES (@gameId, @teamId, @playerId, @age, @teamWins, @teamLosses, @starts, @wins, @losses, @saves, @bs, @outs, @er, @so, @hits, @bb, @sho, @cg, @hbp, @singles, @doubles, @triples, @battersFaced, @atBats, @runs, @homeRuns, @groundOuts, @flyOuts, @lineOuts, @groundBalls, @lineDrives, @flyBalls, @sacFlys, @wpa, @wildPitches, @pitches, @strikes, @balls, @fouls, @inZone, @swings, @swingAtBalls, @swingAtStrikes, @ballsInPlay, @inZoneContact, @outZoneContact, @totalPitchQuality, @totalPitchPowerQuality, @totalPitchLocationQuality, @totalPitchMovementQuality, @overallRatingBefore, @overallRatingAfter, @careerStats, @startDate, @lastUpdated, @dateCreated)
            ON CONFLICT ("gameId", "playerId") DO UPDATE SET
                "teamId" = excluded."teamId",
                "age" = excluded."age",
                "teamWins" = excluded."teamWins",
                "teamLosses" = excluded."teamLosses",
                "starts" = excluded."starts",
                "wins" = excluded."wins",
                "losses" = excluded."losses",
                "saves" = excluded."saves",
                "bs" = excluded."bs",
                "outs" = excluded."outs",
                "er" = excluded."er",
                "so" = excluded."so",
                "hits" = excluded."hits",
                "bb" = excluded."bb",
                "sho" = excluded."sho",
                "cg" = excluded."cg",
                "hbp" = excluded."hbp",
                "singles" = excluded."singles",
                "doubles" = excluded."doubles",
                "triples" = excluded."triples",
                "battersFaced" = excluded."battersFaced",
                "atBats" = excluded."atBats",
                "runs" = excluded."runs",
                "homeRuns" = excluded."homeRuns",
                "groundOuts" = excluded."groundOuts",
                "flyOuts" = excluded."flyOuts",
                "lineOuts" = excluded."lineOuts",
                "groundBalls" = excluded."groundBalls",
                "lineDrives" = excluded."lineDrives",
                "flyBalls" = excluded."flyBalls",
                "sacFlys" = excluded."sacFlys",
                "wpa" = excluded."wpa",
                "wildPitches" = excluded."wildPitches",
                "pitches" = excluded."pitches",
                "strikes" = excluded."strikes",
                "balls" = excluded."balls",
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
                ${bulk ? '"dateCreated" = excluded."dateCreated",' : ""}
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            gameId: record.gameId,
            teamId: record.teamId,
            playerId: record.playerId,
            age: record.age,
            teamWins: record.teamWins,
            teamLosses: record.teamLosses,
            starts: record.starts,
            wins: record.wins,
            losses: record.losses,
            saves: record.saves,
            bs: record.bs,
            outs: record.outs,
            er: record.er,
            so: record.so,
            hits: record.hits,
            bb: record.bb,
            sho: record.sho,
            cg: record.cg,
            hbp: record.hbp,
            singles: record.singles,
            doubles: record.doubles,
            triples: record.triples,
            battersFaced: record.battersFaced,
            atBats: record.atBats,
            runs: record.runs,
            homeRuns: record.homeRuns,
            groundOuts: record.groundOuts,
            flyOuts: record.flyOuts,
            lineOuts: record.lineOuts,
            groundBalls: record.groundBalls,
            lineDrives: record.lineDrives,
            flyBalls: record.flyBalls,
            sacFlys: record.sacFlys,
            wpa: record.wpa ?? null,
            wildPitches: record.wildPitches,
            pitches: record.pitches,
            strikes: record.strikes,
            balls: record.balls,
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
        }) as GamePitchResultRow
        return this.map(row)
    }

    public getByPlayer(player: Player, options: PaginationOptions = {}): GamePitchResult[] {
        const rows = this.database.prepare(`SELECT r.* FROM game_pitch_result r JOIN game g ON g._id = r.gameId WHERE r.playerId = ? ORDER BY r.startDate DESC LIMIT ? OFFSET ?`).all(player._id, options.limit ?? -1, options.offset ?? 0) as GamePitchResultRow[]
        return rows.map(row => this.map(row))
    }

    public getStartsByPlayer(playerId: string, options: PaginationOptions = {}): GamePitchResult[] {
        const rows = this.database.prepare(`SELECT r.* FROM game_pitch_result r JOIN game g ON g._id = r.gameId WHERE r.playerId = ? AND r.starts = 1 ORDER BY r.startDate DESC LIMIT ? OFFSET ?`).all(playerId, options.limit ?? -1, options.offset ?? 0) as GamePitchResultRow[]
        return rows.map(row => this.map(row))
    }

    public getPlayersCareerPitchResults(playerIds: string[]): PitchResultCount[] {
        return this.database.prepare(`SELECT r.playerId, COUNT(*) AS games, ${SUM_QUERY_FIELDS} FROM game_pitch_result r WHERE r.playerId IN (SELECT value FROM json_each(?)) GROUP BY r.playerId`).all(JSON.stringify(playerIds)) as PitchResultCount[]
    }

    public getPlayersSeasonPitchResults(playerIds: string[], seasonId: string): PitchResultCount[] {
        return this.database.prepare(`SELECT r.playerId, COUNT(*) AS games, ${SUM_QUERY_FIELDS} FROM game_pitch_result r JOIN game g ON g._id = r.gameId WHERE g.seasonId = ? AND r.playerId IN (SELECT value FROM json_each(?)) GROUP BY r.playerId`).all(seasonId, JSON.stringify(playerIds)) as PitchResultCount[]
    }

    public getPlayerCareerPitchResult(player: Player): PitchResultCount | undefined {
        return this.getPlayersCareerPitchResults([player._id])[0]
    }

    public getPlayerSeasonPitchResult(player: Player, season: Season): PitchResultCount | undefined {
        return this.getPlayersSeasonPitchResults([player._id], season._id)[0]
    }

    public getGlobalPitchResult(): PitchResultCount {
        return this.database.prepare(`SELECT COUNT(*) AS games, COUNT(DISTINCT r.gameId) AS uniqueGames, ${SUM_QUERY_FIELDS} FROM game_pitch_result r`).get() as PitchResultCount
    }

    public getSumsByPlayerAndDate(player: Player, date: Date | string): PitchResultCount {
        return this.database.prepare(`SELECT COUNT(*) AS games, ${SUM_QUERY_FIELDS} FROM game_pitch_result r JOIN game g ON g._id = r.gameId WHERE g.seasonId IS NOT NULL AND date(g.gameDate) = date(?) AND r.playerId = ?`).get(dayjs(date).format("YYYY-MM-DD"), player._id) as PitchResultCount
    }

    public updateGamePitchResults(records: GamePitchResult[]): void {
        this.database.transaction(() => {
            for (const record of records) this.save(record, true)
        })()
    }

    private map(row: GamePitchResultRow): GamePitchResult {
        return {
            ...row,
            careerStats: row.careerStats == null ? null : JSON.parse(String(row.careerStats))
        }
    }

}


export {
    GamePitchResultRepository
}
