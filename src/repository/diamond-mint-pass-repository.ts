import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import type { CreateWithId, DiamondMintPass, User } from "./dtos.js"


@injectable()
class DiamondMintPassRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): DiamondMintPass | undefined {
        const row = this.database.prepare(`SELECT * FROM "diamond_mint_pass" WHERE "_id" = ?`).get(_id) as DiamondMintPass | undefined
        return row
    }

    public create(data: CreateWithId<DiamondMintPass>): DiamondMintPass {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(data._id)) throw new Error("DiamondMintPass already exists.")
            return this.put({ ...data, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: DiamondMintPass): DiamondMintPass {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "diamond_mint_pass" ("_id", "toUserId", "toAddress", "amount", "expires", "r", "s", "v", "processedTransactionId", "lastUpdated", "dateCreated")
            VALUES (@_id, @toUserId, @toAddress, @amount, @expires, @r, @s, @v, @processedTransactionId, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "toUserId" = excluded."toUserId",
                "toAddress" = excluded."toAddress",
                "amount" = excluded."amount",
                "expires" = excluded."expires",
                "r" = excluded."r",
                "s" = excluded."s",
                "v" = excluded."v",
                "processedTransactionId" = excluded."processedTransactionId",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            toUserId: record.toUserId,
            toAddress: record.toAddress,
            amount: record.amount,
            expires: record.expires ?? null,
            r: record.r ?? null,
            s: record.s ?? null,
            v: record.v ?? null,
            processedTransactionId: record.processedTransactionId ?? null,
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as DiamondMintPass
        return row
    }

    public getUnmintedByUser(user: User): DiamondMintPass[] {
        const rows = this.database.prepare(`SELECT * FROM "diamond_mint_pass" WHERE toUserId = ? AND processedTransactionId IS NULL ORDER BY _id DESC`).all(user._id) as DiamondMintPass[]
        return rows
    }

    public getByUser(user: User): DiamondMintPass[] {
        const rows = this.database.prepare(`SELECT * FROM "diamond_mint_pass" WHERE toUserId = ? ORDER BY _id DESC`).all(user._id) as DiamondMintPass[]
        return rows
    }

    public getUnsigned(): DiamondMintPass[] {
        const rows = this.database.prepare(`SELECT * FROM "diamond_mint_pass" WHERE r IS NULL AND s IS NULL AND v IS NULL ORDER BY dateCreated DESC`).all() as DiamondMintPass[]
        return rows
    }

}


export {
    DiamondMintPassRepository
}
