import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import { randomUUID } from "node:crypto"
import dayjs from "dayjs"
import type { Create, Season, SeasonRow } from "./dtos.js"


@injectable()
class SeasonRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): Season | undefined {
        const row = this.database.prepare(`SELECT * FROM "season" WHERE "_id" = ?`).get(_id) as SeasonRow | undefined
        return row ? this.map(row) : undefined
    }

    public create(data: Create<Season>): Season {
        const _id = randomUUID()
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(_id)) throw new Error("Season already exists.")
            return this.put({ ...data, _id: _id, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: Season): Season {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "season" ("_id", "startDate", "endDate", "isInitialized", "isComplete", "promotionRelegationLog", "lastUpdated", "dateCreated")
            VALUES (@_id, @startDate, @endDate, @isInitialized, @isComplete, @promotionRelegationLog, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "startDate" = excluded."startDate",
                "endDate" = excluded."endDate",
                "isInitialized" = excluded."isInitialized",
                "isComplete" = excluded."isComplete",
                "promotionRelegationLog" = excluded."promotionRelegationLog",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            startDate: record.startDate,
            endDate: record.endDate ?? null,
            isInitialized: record.isInitialized == null ? null : Number(record.isInitialized),
            isComplete: record.isComplete == null ? null : Number(record.isComplete),
            promotionRelegationLog: record.promotionRelegationLog == null ? null : JSON.stringify(record.promotionRelegationLog),
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as SeasonRow
        return this.map(row)
    }

    public getMostRecentCompleted(): Season | undefined {
        const row = this.database.prepare(`SELECT * FROM "season" WHERE isComplete = 1 ORDER BY startDate DESC LIMIT 1`).get() as SeasonRow | undefined
        return row ? this.map(row) : undefined
    }

    public getMostRecent(): Season | undefined {
        const row = this.database.prepare(`SELECT * FROM "season" ORDER BY startDate DESC LIMIT 1`).get() as SeasonRow | undefined
        return row ? this.map(row) : undefined
    }

    public getCurrent(): Season | undefined {
        const row = this.database.prepare(`SELECT * FROM "season" WHERE startDate >= ? AND endDate IS NULL ORDER BY startDate DESC LIMIT 1`).get(new Date().toISOString()) as SeasonRow | undefined
        return row ? this.map(row) : undefined
    }

    public getByDate(date: Date | string): Season | undefined {
        const row = this.database.prepare(`SELECT * FROM "season" WHERE date(startDate) <= date(?) AND date(endDate) >= date(?) ORDER BY startDate DESC LIMIT 1`).get(dayjs(date).format("YYYY-MM-DD"), dayjs(date).format("YYYY-MM-DD")) as SeasonRow | undefined
        return row ? this.map(row) : undefined
    }

    public list(limit: number = -1, offset: number = 0): Season[] {
        const rows = this.database.prepare(`SELECT * FROM "season" ORDER BY startDate DESC LIMIT ? OFFSET ?`).all(limit, offset) as SeasonRow[]
        return rows.map(row => this.map(row))
    }

    public getByIds(ids: string[]): Season[] {
        const rows = this.database.prepare(`SELECT * FROM "season" WHERE _id IN (SELECT value FROM json_each(?)) ORDER BY startDate DESC`).all(JSON.stringify(ids)) as SeasonRow[]
        return rows.map(row => this.map(row))
    }

    private map(row: SeasonRow): Season {
        return {
            ...row,
            isInitialized: row.isInitialized == null ? null : Boolean(row.isInitialized),
            isComplete: row.isComplete == null ? null : Boolean(row.isComplete),
            promotionRelegationLog: row.promotionRelegationLog == null ? null : JSON.parse(String(row.promotionRelegationLog))
        }
    }

}


export {
    SeasonRepository
}
