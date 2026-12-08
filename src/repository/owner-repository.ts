import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import type { CreateWithId, Owner, OwnerRow, PaginationOptions } from "./dtos.js"


@injectable()
class OwnerRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): Owner | undefined {
        const row = this.database.prepare(`SELECT * FROM "owner" WHERE "_id" = ?`).get(_id) as OwnerRow | undefined
        return row ? this.map(row) : undefined
    }

    public create(data: CreateWithId<Owner>): Owner {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(data._id)) throw new Error("Owner already exists.")
            return this.put({ ...data, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: Owner): Owner {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "owner" ("_id", "count", "diamondBalance", "diamondBalanceDecimal", "offChainDiamondBalance", "offChainDiamondBalanceDecimal", "transactionCount", "tokenIds", "lastActive", "lastUpdated", "dateCreated")
            VALUES (@_id, @count, @diamondBalance, @diamondBalanceDecimal, @offChainDiamondBalance, @offChainDiamondBalanceDecimal, @transactionCount, @tokenIds, @lastActive, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "count" = excluded."count",
                "diamondBalance" = excluded."diamondBalance",
                "diamondBalanceDecimal" = excluded."diamondBalanceDecimal",
                "offChainDiamondBalance" = excluded."offChainDiamondBalance",
                "offChainDiamondBalanceDecimal" = excluded."offChainDiamondBalanceDecimal",
                "transactionCount" = excluded."transactionCount",
                "tokenIds" = excluded."tokenIds",
                "lastActive" = excluded."lastActive",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            count: record.count ?? null,
            diamondBalance: record.diamondBalance ?? null,
            diamondBalanceDecimal: record.diamondBalanceDecimal == null ? null : String(record.diamondBalanceDecimal),
            offChainDiamondBalance: record.offChainDiamondBalance ?? null,
            offChainDiamondBalanceDecimal: record.offChainDiamondBalanceDecimal == null ? null : String(record.offChainDiamondBalanceDecimal),
            transactionCount: record.transactionCount ?? null,
            tokenIds: record.tokenIds == null ? null : JSON.stringify(record.tokenIds),
            lastActive: record.lastActive ?? null,
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as OwnerRow
        return this.map(row)
    }

    public putAll(records: Owner[]): void {
        this.database.transaction(() => {
            for (const record of records) this.put(record)
        })()
    }

    public listByCount(options: PaginationOptions = {}): Owner[] {
        const rows = this.database.prepare(`SELECT * FROM "owner" ORDER BY count DESC LIMIT ? OFFSET ?`).all(options.limit ?? -1, options.offset ?? 0) as OwnerRow[]
        return rows.map(row => this.map(row))
    }

    public listByDiamonds(options: PaginationOptions = {}): Owner[] {
        const rows = this.database.prepare(`SELECT * FROM "owner" ORDER BY CAST(diamondBalanceDecimal AS REAL) DESC LIMIT ? OFFSET ?`).all(options.limit ?? -1, options.offset ?? 0) as OwnerRow[]
        return rows.map(row => this.map(row))
    }

    public listByOffChainDiamonds(options: PaginationOptions = {}): Owner[] {
        const rows = this.database.prepare(`SELECT * FROM "owner" ORDER BY CAST(offChainDiamondBalanceDecimal AS REAL) DESC LIMIT ? OFFSET ?`).all(options.limit ?? -1, options.offset ?? 0) as OwnerRow[]
        return rows.map(row => this.map(row))
    }

    public getByIds(ids: string[], options: PaginationOptions = {}): Owner[] {
        const rows = this.database.prepare(`SELECT * FROM "owner" WHERE _id IN (SELECT value FROM json_each(?)) ORDER BY count DESC LIMIT ? OFFSET ?`).all(JSON.stringify(ids), options.limit ?? -1, options.offset ?? 0) as OwnerRow[]
        return rows.map(row => this.map(row))
    }

    public getUpdatedSince(lastUpdated: Date, options: PaginationOptions = {}): Owner[] {
        const rows = this.database.prepare(`SELECT * FROM "owner" WHERE lastUpdated >= ? ORDER BY lastUpdated DESC LIMIT ? OFFSET ?`).all(lastUpdated.toISOString(), options.limit ?? -1, options.offset ?? 0) as OwnerRow[]
        return rows.map(row => this.map(row))
    }

    public count(): number {
        const row = this.database.prepare(`SELECT COUNT(*) AS count FROM owner`).get() as { count: number }
        return row.count
    }

    private map(row: OwnerRow): Owner {
        return {
            ...row,
            diamondBalanceDecimal: row.diamondBalanceDecimal == null ? null : Number(row.diamondBalanceDecimal),
            offChainDiamondBalanceDecimal: row.offChainDiamondBalanceDecimal == null ? null : Number(row.offChainDiamondBalanceDecimal),
            tokenIds: row.tokenIds == null ? null : JSON.parse(String(row.tokenIds))
        }
    }

}


export {
    OwnerRepository
}
