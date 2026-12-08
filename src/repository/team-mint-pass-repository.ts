import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import type { CreateWithId, TeamMintPass } from "./dtos.js"


@injectable()
class TeamMintPassRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): TeamMintPass | undefined {
        const row = this.database.prepare(`SELECT * FROM "team_mint_pass" WHERE "_id" = ?`).get(_id) as TeamMintPass | undefined
        return row
    }

    public create(data: CreateWithId<TeamMintPass>): TeamMintPass {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(data._id)) throw new Error("TeamMintPass already exists.")
            return this.put({ ...data, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: TeamMintPass): TeamMintPass {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "team_mint_pass" ("_id", "to", "tokenId", "totalDiamonds", "ethCost", "expires", "r", "s", "v", "lastUpdated", "dateCreated")
            VALUES (@_id, @to, @tokenId, @totalDiamonds, @ethCost, @expires, @r, @s, @v, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "to" = excluded."to",
                "tokenId" = excluded."tokenId",
                "totalDiamonds" = excluded."totalDiamonds",
                "ethCost" = excluded."ethCost",
                "expires" = excluded."expires",
                "r" = excluded."r",
                "s" = excluded."s",
                "v" = excluded."v",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            to: record.to,
            tokenId: record.tokenId ?? null,
            totalDiamonds: record.totalDiamonds ?? null,
            ethCost: record.ethCost ?? null,
            expires: record.expires ?? null,
            r: record.r ?? null,
            s: record.s ?? null,
            v: record.v ?? null,
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as TeamMintPass
        return row
    }

    public delete(record: TeamMintPass): void {
        this.database.prepare(`DELETE FROM "team_mint_pass" WHERE "_id" = ?`).run(record._id)
    }

    public getByAddress(address: string): TeamMintPass[] {
        const rows = this.database.prepare(`SELECT * FROM "team_mint_pass" WHERE "to" = ? ORDER BY _id DESC`).all(address) as TeamMintPass[]
        return rows
    }

    public getByTokenId(tokenId: number): TeamMintPass[] {
        const rows = this.database.prepare(`SELECT * FROM "team_mint_pass" WHERE tokenId = ? ORDER BY _id DESC`).all(tokenId) as TeamMintPass[]
        return rows
    }

    public getByAddressAndTokenId(address: string, tokenId: number): TeamMintPass[] {
        const rows = this.database.prepare(`SELECT * FROM "team_mint_pass" WHERE "to" = ? AND tokenId = ? ORDER BY _id DESC`).all(address, tokenId) as TeamMintPass[]
        return rows
    }

    public getUnsigned(): TeamMintPass[] {
        const rows = this.database.prepare(`SELECT * FROM "team_mint_pass" WHERE r IS NULL AND s IS NULL AND v IS NULL ORDER BY dateCreated DESC`).all() as TeamMintPass[]
        return rows
    }

}


export {
    TeamMintPassRepository
}
