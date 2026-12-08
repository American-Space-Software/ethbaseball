import type { CreateWithId, Universe } from "./dtos.js"
import { inject, injectable } from "inversify"

import type { Database } from "better-sqlite3"

@injectable()
class UniverseRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): Universe | undefined {
        const row = this.database.prepare(`
            SELECT * FROM universe WHERE _id = ?
        `).get(_id) as Universe | undefined
        return row
    }

    public getActive(): Universe | undefined {
        const row = this.database.prepare(`
            SELECT * FROM universe LIMIT 1
        `).get() as Universe | undefined
        return row
    }

    public getByDiamondAddress(diamondAddress: string): Universe | undefined {
        const row = this.database.prepare(`
            SELECT * FROM universe WHERE diamondAddress = ? LIMIT 1
        `).get(diamondAddress) as Universe | undefined
        return row
    }

    public create(data: CreateWithId<Universe>): Universe {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(data._id)) throw new Error("Universe already exists.")
            return this.put({ ...data, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(universe: Universe): Universe {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO universe (
                _id, diamondAddress, adminAddress, minterAddress, name, symbol,
                ipfsCid, descriptionMarkdown, coverImageId, currentDate, lastUpdated, dateCreated
            ) VALUES (
                @_id, @diamondAddress, @adminAddress, @minterAddress, @name, @symbol,
                @ipfsCid, @descriptionMarkdown, @coverImageId, @currentDate, @lastUpdated, @dateCreated
            ) ON CONFLICT(_id) DO UPDATE SET
                diamondAddress = excluded.diamondAddress,
                adminAddress = excluded.adminAddress,
                minterAddress = excluded.minterAddress,
                name = excluded.name,
                symbol = excluded.symbol,
                ipfsCid = excluded.ipfsCid,
                descriptionMarkdown = excluded.descriptionMarkdown,
                coverImageId = excluded.coverImageId,
                currentDate = excluded.currentDate,
                lastUpdated = excluded.lastUpdated
            RETURNING *
        `).get({
            _id: universe._id,
            diamondAddress: universe.diamondAddress ?? null,
            adminAddress: universe.adminAddress,
            minterAddress: universe.minterAddress,
            name: universe.name,
            symbol: universe.symbol,
            ipfsCid: universe.ipfsCid ?? null,
            descriptionMarkdown: universe.descriptionMarkdown ?? null,
            coverImageId: universe.coverImageId ?? null,
            currentDate: universe.currentDate ?? null,
            lastUpdated: now,
            dateCreated: universe.dateCreated ?? now
        }) as Universe
        return row
    }

    public list(limit: number, offset: number): Universe[] {
        const rows = this.database.prepare(`
            SELECT * FROM universe ORDER BY dateCreated DESC LIMIT ? OFFSET ?
        `).all(limit, offset) as Universe[]
        return rows
    }

}

export { UniverseRepository }
