import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import { randomUUID } from "node:crypto"
import type { Create, League, Team, TeamQueue, TeamQueueRow } from "./dtos.js"


@injectable()
class TeamQueueRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): TeamQueue | undefined {
        const row = this.database.prepare(`SELECT * FROM "team_queue" WHERE "_id" = ?`).get(_id) as TeamQueueRow | undefined
        return row ? this.map(row) : undefined
    }

    public create(data: Create<TeamQueue>): TeamQueue {
        const _id = randomUUID()
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(_id)) throw new Error("TeamQueue already exists.")
            return this.put({ ...data, _id: _id, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: TeamQueue): TeamQueue {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "team_queue" ("_id", "teamId", "leagueId", "teamRating", "maxRatingDiff", "expandRange", "lastUpdated", "dateCreated")
            VALUES (@_id, @teamId, @leagueId, @teamRating, @maxRatingDiff, @expandRange, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "teamId" = excluded."teamId",
                "leagueId" = excluded."leagueId",
                "teamRating" = excluded."teamRating",
                "maxRatingDiff" = excluded."maxRatingDiff",
                "expandRange" = excluded."expandRange",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            teamId: record.teamId,
            leagueId: record.leagueId,
            teamRating: record.teamRating,
            maxRatingDiff: record.maxRatingDiff,
            expandRange: record.expandRange == null ? null : Number(record.expandRange),
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as TeamQueueRow
        return this.map(row)
    }

    public delete(record: TeamQueue): void {
        this.database.prepare(`DELETE FROM "team_queue" WHERE "_id" = ?`).run(record._id)
    }

    public list(limit: number = -1, offset: number = 0): TeamQueue[] {
        const rows = this.database.prepare(`SELECT * FROM "team_queue" ORDER BY dateCreated DESC LIMIT ? OFFSET ?`).all(limit, offset) as TeamQueueRow[]
        return rows.map(row => this.map(row))
    }

    public listByLeague(league: League, limit: number = -1, offset: number = 0): TeamQueue[] {
        const rows = this.database.prepare(`SELECT * FROM "team_queue" WHERE leagueId = ? ORDER BY dateCreated DESC LIMIT ? OFFSET ?`).all(league._id, limit, offset) as TeamQueueRow[]
        return rows.map(row => this.map(row))
    }

    public listByLeagueTeamRatingDesc(league: League, limit: number = -1, offset: number = 0): TeamQueue[] {
        const rows = this.database.prepare(`SELECT * FROM "team_queue" WHERE leagueId = ? ORDER BY teamRating DESC LIMIT ? OFFSET ?`).all(league._id, limit, offset) as TeamQueueRow[]
        return rows.map(row => this.map(row))
    }

    public getByTeam(team: Team): TeamQueue | undefined {
        const row = this.database.prepare(`SELECT * FROM "team_queue" WHERE teamId = ? ORDER BY dateCreated DESC LIMIT 1`).get(team._id) as TeamQueueRow | undefined
        return row ? this.map(row) : undefined
    }

    public getByIds(ids: string[]): TeamQueue[] {
        const rows = this.database.prepare(`SELECT * FROM "team_queue" WHERE _id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)) as TeamQueueRow[]
        return rows.map(row => this.map(row))
    }

    public clear(): void {
        this.database.prepare(`DELETE FROM team_queue`).run()
    }

    public isTeamQueued(team: Team): boolean {
        return this.getByTeam(team) !== undefined
    }

    public count(): number {
        const row = this.database.prepare(`SELECT COUNT(*) AS count FROM team_queue`).get() as { count: number }
        return row.count
    }

    private map(row: TeamQueueRow): TeamQueue {
        return {
            ...row,
            expandRange: row.expandRange == null ? null : Boolean(row.expandRange)
        }
    }

}


export {
    TeamQueueRepository
}
