import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import type { Block, Create } from "./dtos.js"


@injectable()
class BlockRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): Block | undefined {
        const row = this.database.prepare(`SELECT * FROM "block" WHERE "_id" = ?`).get(_id) as Block | undefined
        return row ? this.map(row) : undefined
    }

    public create(data: Create<Block>): Block {
        if (data.number === null) throw new Error("Block number is required to derive its ID.")
        const _id = data.number.toString()
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(_id)) throw new Error("Block already exists.")
            return this.put({ ...data, _id: _id, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: Block): Block {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "block" ("_id", "hash", "parentHash", "number", "ethUSDPrice", "timestamp", "nonce", "difficulty", "gasLimit", "gasUsed", "miner", "extraData", "baseFeePerGas", "lastUpdated", "dateCreated")
            VALUES (@_id, @hash, @parentHash, @number, @ethUSDPrice, @timestamp, @nonce, @difficulty, @gasLimit, @gasUsed, @miner, @extraData, @baseFeePerGas, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "hash" = excluded."hash",
                "parentHash" = excluded."parentHash",
                "number" = excluded."number",
                "ethUSDPrice" = excluded."ethUSDPrice",
                "timestamp" = excluded."timestamp",
                "nonce" = excluded."nonce",
                "difficulty" = excluded."difficulty",
                "gasLimit" = excluded."gasLimit",
                "gasUsed" = excluded."gasUsed",
                "miner" = excluded."miner",
                "extraData" = excluded."extraData",
                "baseFeePerGas" = excluded."baseFeePerGas",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            hash: record.hash ?? null,
            parentHash: record.parentHash ?? null,
            number: record.number ?? null,
            ethUSDPrice: record.ethUSDPrice ?? null,
            timestamp: record.timestamp ?? null,
            nonce: record.nonce ?? null,
            difficulty: record.difficulty ?? null,
            gasLimit: record.gasLimit == null ? null : JSON.stringify(record.gasLimit),
            gasUsed: record.gasUsed == null ? null : JSON.stringify(record.gasUsed),
            miner: record.miner ?? null,
            extraData: record.extraData ?? null,
            baseFeePerGas: record.baseFeePerGas == null ? null : JSON.stringify(record.baseFeePerGas),
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as Block
        return this.map(row)
    }

    public putAll(records: Block[]): void {
        this.database.transaction(() => {
            for (const record of records) this.put(record)
        })()
    }

    public remove(record: Block): void {
        this.database.prepare(`DELETE FROM "block" WHERE "_id" = ?`).run(record._id)
    }

    public findBetweenBlocks(startBlock: number, endBlock: number): Block[] {
        const rows = this.database.prepare(`SELECT * FROM "block" WHERE number BETWEEN ? AND ? ORDER BY number ASC`).all(startBlock, endBlock) as Block[]
        return rows.map(row => this.map(row))
    }

    private map(row: Block): Block {
        return {
            ...row,
            gasLimit: row.gasLimit == null ? null : JSON.parse(String(row.gasLimit)),
            gasUsed: row.gasUsed == null ? null : JSON.parse(String(row.gasUsed)),
            baseFeePerGas: row.baseFeePerGas == null ? null : JSON.parse(String(row.baseFeePerGas))
        }
    }

}


export {
    BlockRepository
}
