import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import type { ContractState, CreateWithId } from "./dtos.js"


@injectable()
class ContractStateRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): ContractState | undefined {
        const row = this.database.prepare(`SELECT * FROM "contract_state" WHERE "_id" = ?`).get(_id) as ContractState | undefined
        return row
    }

    public create(data: CreateWithId<ContractState>): ContractState {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(data._id)) throw new Error("ContractState already exists.")
            return this.put({ ...data, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: ContractState): ContractState {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "contract_state" ("_id", "indexRate", "startBlock", "lastIndexedBlock", "lastUpdated", "dateCreated")
            VALUES (@_id, @indexRate, @startBlock, @lastIndexedBlock, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "indexRate" = excluded."indexRate",
                "startBlock" = excluded."startBlock",
                "lastIndexedBlock" = excluded."lastIndexedBlock",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            indexRate: record.indexRate ?? null,
            startBlock: record.startBlock ?? null,
            lastIndexedBlock: record.lastIndexedBlock ?? null,
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as ContractState
        return row
    }

}


export {
    ContractStateRepository
}
