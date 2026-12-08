import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import { randomUUID } from "node:crypto"
import type { Create, League, LeagueRow } from "./dtos.js"


@injectable()
class LeagueRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): League | undefined {
        const row = this.database.prepare(`SELECT * FROM "league" WHERE "_id" = ?`).get(_id) as LeagueRow | undefined
        return row ? this.map(row) : undefined
    }

    public create(data: Create<League>): League {
        const _id = randomUUID()
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(_id)) throw new Error("League already exists.")
            return this.put({ ...data, _id: _id, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: League): League {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "league" ("_id", "rank", "name", "baseDiamondReward", "pitchEnvironmentTarget", "lastUpdated", "dateCreated")
            VALUES (@_id, @rank, @name, @baseDiamondReward, @pitchEnvironmentTarget, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "rank" = excluded."rank",
                "name" = excluded."name",
                "baseDiamondReward" = excluded."baseDiamondReward",
                "pitchEnvironmentTarget" = excluded."pitchEnvironmentTarget",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            rank: record.rank ?? null,
            name: record.name ?? null,
            baseDiamondReward: record.baseDiamondReward ?? null,
            pitchEnvironmentTarget: record.pitchEnvironmentTarget == null ? null : JSON.stringify(record.pitchEnvironmentTarget),
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as LeagueRow
        return this.map(row)
    }

    public getByRank(rank: number): League | undefined {
        const row = this.database.prepare(`SELECT * FROM "league" WHERE rank = ? LIMIT 1`).get(rank) as LeagueRow | undefined
        return row ? this.map(row) : undefined
    }

    public list(): League[] {
        const rows = this.database.prepare(`SELECT * FROM "league"`).all() as LeagueRow[]
        return rows.map(row => this.map(row))
    }

    public listByRankAsc(): League[] {
        const rows = this.database.prepare(`SELECT * FROM "league" ORDER BY rank ASC`).all() as LeagueRow[]
        return rows.map(row => this.map(row))
    }

    private map(row: LeagueRow): League {
        return {
            ...row,
            pitchEnvironmentTarget: row.pitchEnvironmentTarget == null ? null : JSON.parse(String(row.pitchEnvironmentTarget))
        }
    }

}


export {
    LeagueRepository
}
