import type { CreateWithId, Game, GameCounts, GameRow, League, PaginationOptions, Season, Team } from "./dtos.js"
import { inject, injectable } from "inversify"
import dayjs from "dayjs"

import type { Database } from "better-sqlite3"


@injectable()
class GameRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): Game | undefined {
        const row = this.database.prepare(`
            SELECT * FROM game WHERE _id = ?
        `).get(_id) as GameRow | undefined

        return row ? this.map(row) : undefined
    }

    public create(data: CreateWithId<Game>): Game {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(data._id)) throw new Error("Game already exists.")
            return this.put({ ...data, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(game: Game): Game {
        const now = new Date().toISOString()

        const row = this.database.prepare(`
            INSERT INTO game (
                "_id",
                "away",
                "home",
                "count",
                "score",
                "halfInnings",
                "playIndex",
                "pitchEnvironmentTarget",
                "summary",
                "currentInning",
                "isStarted",
                "isTopInning",
                "isComplete",
                "isFinished",
                "seasonId",
                "leagueId",
                "stadiumId",
                "winningPitcherId",
                "losingPitcherId",
                "winningTeamId",
                "losingTeamId",
                "currentSimDate",
                "startDate",
                "gameDate",
                "substitutions",
                "useDH",
                "lastUpdated",
                "dateCreated"
            )
            VALUES (
                @_id,
                @away,
                @home,
                @count,
                @score,
                @halfInnings,
                @playIndex,
                @pitchEnvironmentTarget,
                @summary,
                @currentInning,
                @isStarted,
                @isTopInning,
                @isComplete,
                @isFinished,
                @seasonId,
                @leagueId,
                @stadiumId,
                @winningPitcherId,
                @losingPitcherId,
                @winningTeamId,
                @losingTeamId,
                @currentSimDate,
                @startDate,
                @gameDate,
                @substitutions,
                @useDH,
                @lastUpdated,
                @dateCreated
            )
            ON CONFLICT(_id) DO UPDATE SET
                "away" = excluded."away",
                "home" = excluded."home",
                "count" = excluded."count",
                "score" = excluded."score",
                "halfInnings" = excluded."halfInnings",
                "playIndex" = excluded."playIndex",
                "pitchEnvironmentTarget" = excluded."pitchEnvironmentTarget",
                "summary" = excluded."summary",
                "currentInning" = excluded."currentInning",
                "isStarted" = excluded."isStarted",
                "isTopInning" = excluded."isTopInning",
                "isComplete" = excluded."isComplete",
                "isFinished" = excluded."isFinished",
                "seasonId" = excluded."seasonId",
                "leagueId" = excluded."leagueId",
                "stadiumId" = excluded."stadiumId",
                "winningPitcherId" = excluded."winningPitcherId",
                "losingPitcherId" = excluded."losingPitcherId",
                "winningTeamId" = excluded."winningTeamId",
                "losingTeamId" = excluded."losingTeamId",
                "currentSimDate" = excluded."currentSimDate",
                "startDate" = excluded."startDate",
                "gameDate" = excluded."gameDate",
                "substitutions" = excluded."substitutions",
                "useDH" = excluded."useDH",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: game._id,
            away: game.away == null ? null : JSON.stringify(game.away),
            home: game.home == null ? null : JSON.stringify(game.home),
            count: game.count == null ? null : JSON.stringify(game.count),
            score: game.score == null ? null : JSON.stringify(game.score),
            halfInnings: game.halfInnings == null ? null : JSON.stringify(game.halfInnings),
            playIndex: game.playIndex,
            pitchEnvironmentTarget: game.pitchEnvironmentTarget == null ? null : JSON.stringify(game.pitchEnvironmentTarget),
            summary: game.summary == null ? null : JSON.stringify(game.summary),
            currentInning: game.currentInning ?? null,
            isStarted: game.isStarted == null ? null : Number(game.isStarted),
            isTopInning: game.isTopInning == null ? null : Number(game.isTopInning),
            isComplete: game.isComplete == null ? null : Number(game.isComplete),
            isFinished: game.isFinished == null ? null : Number(game.isFinished),
            seasonId: game.seasonId,
            leagueId: game.leagueId,
            stadiumId: game.stadiumId ?? null,
            winningPitcherId: game.winningPitcherId ?? null,
            losingPitcherId: game.losingPitcherId ?? null,
            winningTeamId: game.winningTeamId ?? null,
            losingTeamId: game.losingTeamId ?? null,
            currentSimDate: game.currentSimDate ?? null,
            startDate: game.startDate ?? null,
            gameDate: game.gameDate == null ? null : dayjs(game.gameDate).format("YYYY-MM-DD"),
            substitutions: game.substitutions == null ? null : JSON.stringify(game.substitutions),
            useDH: game.useDH === undefined ? 0 : game.useDH === null ? null : Number(game.useDH),
            lastUpdated: now,
            dateCreated: game.dateCreated ?? now
        }) as GameRow

        return this.map(row)
    }

    public getIdsNoSummary(options: PaginationOptions = {}): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            WHERE
            g.summary is null
            ORDER BY g.lastUpdated DESC
            LIMIT @limit OFFSET @offset
        `, {
            limit: options.limit ?? 25,
            offset: options.offset ?? 0
        })
    }

    public getIdsUpdatedSince(lastUpdated: Date): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            WHERE
            g.lastUpdated > @lastUpdated
            ORDER BY g.lastUpdated DESC
        `, {
            lastUpdated: lastUpdated.toISOString()
        })
    }

    public getIdsCreatedSince(dateCreated: Date): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            where g.dateCreated > @dateCreated
            ORDER BY g.dateCreated desc
        `, {
            dateCreated: dateCreated.toISOString()
        })
    }

    public getInProgressIds(): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            WHERE g.isComplete = 0 AND g.isStarted = 1
            ORDER BY g.startDate ASC
        `)
    }

    public getInProgressIdsByDate(date: Date): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            WHERE DATE(g.startDate) = @theDate AND g.isStarted = 1
            ORDER BY g.startDate ASC
        `, {
            theDate: dayjs(date).format("YYYY-MM-DD")
        })
    }

    public getInProgressIdsByTeam(team: Team): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            INNER JOIN game_team gt on gt.gameId = g._id
            WHERE
            gt.teamId = @teamId AND
            g.isComplete = 0 AND g.isStarted = 1
            ORDER BY g.startDate ASC
        `, {
            teamId: team._id
        })
    }

    public getReadyForIncrementIds(): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            WHERE g.isComplete = 0 AND g.startDate < @now
            ORDER BY g.startDate ASC
        `, {
            now: new Date().toISOString()
        })
    }

    public getIdsByTeam(team: Team, limit: number = -1, offset: number = 0): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            INNER JOIN game_team gt on gt.gameId = g._id
            WHERE
            gt.teamId = @teamId
            ORDER BY gt.updatedAt DESC

            LIMIT @limit OFFSET @offset
        `, {
            teamId: team._id,
            limit: limit,
            offset: offset
        })
    }

    public getRecentIdsByTeam(team: Team, limit: number = -1, offset: number = 0): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            INNER JOIN game_team gt on gt.gameId = g._id
            WHERE
            gt.teamId = @teamId AND
            DATE(g.startDate) <= @theDate
            ORDER BY g.startDate DESC

            LIMIT @limit OFFSET @offset
        `, {
            teamId: team._id,
            theDate: dayjs().format("YYYY-MM-DD"),
            limit: limit,
            offset: offset
        })
    }

    public getUpcomingIdsByTeam(team: Team, limit: number = -1, offset: number = 0): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            INNER JOIN game_team gt on gt.gameId = g._id
            WHERE
            gt.teamId = @teamId AND
            DATE(g.startDate) >= @theDate
            ORDER BY g.startDate ASC

            LIMIT @limit OFFSET @offset
        `, {
            teamId: team._id,
            theDate: dayjs().format("YYYY-MM-DD"),
            limit: limit,
            offset: offset
        })
    }

    public getIdsByTeamAndPeriod(team: Team, start: Date, end: Date): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            INNER JOIN game_team gt on gt.gameId = g._id
            WHERE
            gt.teamId = @teamId AND
            g.gameDate >= @start AND g.gameDate <= @end
            ORDER BY g.gameDate, g.currentSimDate ASC
        `, {
            teamId: team._id,
            start: dayjs(start).format("YYYY-MM-DD"),
            end: dayjs(end).format("YYYY-MM-DD")
        })
    }

    public getIdsByTeamAndSeason(team: Team, season: Season): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            INNER JOIN game_team gt ON gt.gameId = g._id
            WHERE gt.teamId = @teamId AND g.seasonId = @seasonId
            ORDER BY g.startDate ASC, g._id ASC
        `, {
            teamId: team._id,
            seasonId: season._id
        })
    }

    public getIdsByLeagueAndSeason(league: League, season: Season): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            WHERE g.leagueId = @leagueId AND g.seasonId = @seasonId
            ORDER BY g.startDate ASC, g._id ASC
        `, {
            leagueId: league._id,
            seasonId: season._id
        })
    }

    public getByDateIds(date: Date): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            WHERE DATE(g.gameDate) = @theDate
            ORDER BY g.startDate ASC
        `, {
            theDate: dayjs(date).format("YYYY-MM-DD")
        })
    }

    public getByDateAndLeagueIds(date: Date, league: League): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            WHERE g.gameDate = @theDate AND g.leagueId = @leagueId
            ORDER BY g.startDate ASC
        `, {
            leagueId: league._id,
            theDate: dayjs(date).format("YYYY-MM-DD")
        })
    }

    public getByLeagueIds(league: League, options: PaginationOptions = {}): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            WHERE g.leagueId = @leagueId
            ORDER BY g.dateCreated DESC

            LIMIT @limit OFFSET @offset
        `, {
            leagueId: league._id,
            limit: options.limit ?? -1,
            offset: options.offset ?? 0
        })
    }

    public getByDateAndTeamIds(date: Date, teams: Team[]): string[] {
        return this.getIds(`
            SELECT DISTINCT g._id
            FROM game g
            INNER JOIN game_team gt on gt.gameId = g._id
            WHERE g.gameDate = @theDate and gt.teamId IN (SELECT value FROM json_each(@teamIds))
            ORDER BY g.startDate ASC
        `, {
            theDate: dayjs(date).format("YYYY-MM-DD"),
            teamIds: JSON.stringify(teams.map(team => team._id))
        })
    }

    public getByDatesAndTeamIds(dates: Date[], teams: Team[]): string[] {
        return this.getIds(`
            SELECT DISTINCT g._id
            FROM game g
            INNER JOIN game_team gt on gt.gameId = g._id
            WHERE g.gameDate IN (SELECT value FROM json_each(@theDates)) and gt.teamId IN (SELECT value FROM json_each(@teamIds))
            ORDER BY g.startDate ASC
        `, {
            teamIds: JSON.stringify(teams.map(team => team._id)),
            theDates: JSON.stringify(dates.map(date => dayjs(date).format("YYYY-MM-DD")))
        })
    }

    public getUnfinishedByDateIds(date: Date): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            WHERE g.gameDate = @theDate AND g.isFinished = 0
            ORDER BY g.startDate ASC
        `, {
            theDate: dayjs(date).format("YYYY-MM-DD")
        })
    }

    public getUnfinishedByDateAndLeagueIds(date: Date, league: League): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            WHERE g.gameDate = @theDate AND g.isFinished = 0 AND g.leagueId = @leagueId
            ORDER BY g.startDate ASC
        `, {
            leagueId: league._id,
            theDate: dayjs(date).format("YYYY-MM-DD")
        })
    }

    public getUnfinishedByLeagueIds(league: League): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            WHERE g.isFinished = 0 AND g.leagueId = @leagueId
            ORDER BY g.startDate ASC
        `, {
            leagueId: league._id
        })
    }

    public getCompleteAndUnfinishedByDateIds(date: Date): string[] {
        return this.getIds(`
            SELECT g._id
            FROM game g
            WHERE DATE(g.startDate) = @theDate AND g.isComplete = 1 AND g.isFinished = 0
            ORDER BY g.startDate ASC
        `, {
            theDate: dayjs(date).format("YYYY-MM-DD")
        })
    }

    public getByIds(ids: string[]): Game[] {
        if (ids.length === 0) {
            return []
        }

        const rows = this.database.prepare(`
            SELECT * FROM game
            WHERE _id IN (SELECT value FROM json_each(?))
        `).all(JSON.stringify(ids)) as GameRow[]

        return rows.map(row => this.map(row))
    }

    public getLastUpdate(): Date | undefined {
        const row = this.database.prepare(`
            SELECT MAX(currentSimDate) AS value FROM game
        `).get() as { value: string | null }

        return row.value == null ? undefined : new Date(row.value)
    }

    public getRecentScheduledDate(): Date | undefined {
        const row = this.database.prepare(`
            SELECT MAX(startDate) AS value FROM game
        `).get() as { value: string | null }

        return row.value == null ? undefined : new Date(row.value)
    }

    public getResultsByDate(date: Date): { winningTeamId: string | null, losingTeamId: string | null }[] {
        return this.database.prepare(`
            SELECT winningTeamId, losingTeamId FROM game
            WHERE gameDate = ? AND isFinished = 1
            ORDER BY startDate ASC
        `).all(dayjs(date).format("YYYY-MM-DD")) as { winningTeamId: string | null, losingTeamId: string | null }[]
    }

    public getPreviousDatesWithUnfinishedGames(date: Date): string[] {
        const rows = this.database.prepare(`
            SELECT DISTINCT DATE(startDate) AS uniqueDate FROM game
            WHERE DATE(startDate) < ? AND isFinished = 0
            ORDER BY uniqueDate ASC
        `).all(dayjs(date).format("YYYY-MM-DD")) as { uniqueDate: string }[]

        return rows.map(row => row.uniqueDate)
    }

    public updateGameRatings(games: Game[]): void {
        const statement = this.database.prepare(`
            INSERT INTO game (_id, home, away, playIndex, seasonId, leagueId, stadiumId, dateCreated, lastUpdated)
            VALUES (@_id, @home, @away, @playIndex, @seasonId, @leagueId, @stadiumId, @dateCreated, @lastUpdated)
            ON CONFLICT(_id) DO UPDATE SET
                home = excluded.home,
                away = excluded.away
        `)

        this.database.transaction(() => {
            for (const game of games) {
                const now = new Date().toISOString()
                statement.run({
                    _id: game._id,
                    home: game.home == null ? null : JSON.stringify(game.home),
                    away: game.away == null ? null : JSON.stringify(game.away),
                    playIndex: game.playIndex,
                    seasonId: game.seasonId,
                    leagueId: game.leagueId,
                    stadiumId: game.stadiumId ?? null,
                    dateCreated: now,
                    lastUpdated: now
                })
            }
        })()
    }

    public getGameCountsByTeamSeason(team: Team, season: Season, date: Date): GameCounts {
        return this.database.prepare(`
            WITH scheduled AS (
                SELECT
                    CASE WHEN g.isFinished = 1 AND g.gameDate <= @currentDate THEN 1 ELSE 0 END AS played,
                    CASE WHEN json_extract(g.home, '$._id') = @teamId THEN 1 ELSE 0 END AS home
                FROM game g
                JOIN game_team gt ON gt.gameId = g._id
                WHERE gt.teamId = @teamId
                AND g.seasonId = @seasonId
                AND g.gameDate IS NOT NULL
            )
            SELECT
                COALESCE(SUM(played), 0) AS totalGamesPlayed,
                COALESCE(SUM(1 - played), 0) AS totalGamesRemaining,
                COALESCE(SUM(played * home), 0) AS homeGamesPlayed,
                COALESCE(SUM((1 - played) * home), 0) AS homeGamesRemaining
            FROM scheduled
        `).get({
            teamId: team._id,
            seasonId: season._id,
            currentDate: dayjs(date).format("YYYY-MM-DD")
        }) as GameCounts
    }

    private getIds(sql: string, parameters: Record<string, string | number> = {}): string[] {
        const statement = this.database.prepare(sql)
        const rows = (Object.keys(parameters).length ? statement.all(parameters) : statement.all()) as { _id: string }[]
        return rows.map(row => row._id)
    }

    private map(row: GameRow): Game {
        return {
            ...row,
            away: row.away == null ? null : JSON.parse(row.away),
            home: row.home == null ? null : JSON.parse(row.home),
            count: row.count == null ? null : JSON.parse(row.count),
            score: row.score == null ? null : JSON.parse(row.score),
            halfInnings: row.halfInnings == null ? null : JSON.parse(row.halfInnings),
            pitchEnvironmentTarget: row.pitchEnvironmentTarget == null ? null : JSON.parse(row.pitchEnvironmentTarget),
            summary: row.summary == null ? null : JSON.parse(String(row.summary)),
            isStarted: row.isStarted == null ? null : row.isStarted !== 0,
            isTopInning: row.isTopInning == null ? null : row.isTopInning !== 0,
            isComplete: row.isComplete == null ? null : row.isComplete !== 0,
            isFinished: row.isFinished == null ? null : row.isFinished !== 0,
            substitutions: row.substitutions == null ? null : JSON.parse(row.substitutions),
            useDH: row.useDH == null ? null : row.useDH !== 0
        }
    }

}


export {
    GameRepository
}
