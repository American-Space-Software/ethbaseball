import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import type { CreateWithId, Transaction, TransactionRow } from "./dtos.js"


@injectable()
class TransactionRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): Transaction | undefined {
        const row = this.database.prepare(`SELECT * FROM "transaction" WHERE "_id" = ?`).get(_id) as TransactionRow | undefined
        return row ? this.map(row) : undefined
    }

    public create(data: CreateWithId<Transaction>): Transaction {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(data._id)) throw new Error("Transaction already exists.")
            return this.put({ ...data, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: Transaction): Transaction {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "transaction" ("_id", "_rev", "hash", "blockHash", "blockNumber", "transactionIndex", "data", "from", "gasLimit", "gasPrice", "nonce", "value", "networkId", "r", "s", "v", "raw", "receipt", "lastUpdated", "dateCreated")
            VALUES (@_id, @_rev, @hash, @blockHash, @blockNumber, @transactionIndex, @data, @from, @gasLimit, @gasPrice, @nonce, @value, @networkId, @r, @s, @v, @raw, @receipt, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "_rev" = excluded."_rev",
                "hash" = excluded."hash",
                "blockHash" = excluded."blockHash",
                "blockNumber" = excluded."blockNumber",
                "transactionIndex" = excluded."transactionIndex",
                "data" = excluded."data",
                "from" = excluded."from",
                "gasLimit" = excluded."gasLimit",
                "gasPrice" = excluded."gasPrice",
                "nonce" = excluded."nonce",
                "value" = excluded."value",
                "networkId" = excluded."networkId",
                "r" = excluded."r",
                "s" = excluded."s",
                "v" = excluded."v",
                "raw" = excluded."raw",
                "receipt" = excluded."receipt",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            _rev: record._rev ?? null,
            hash: record.hash ?? null,
            blockHash: record.blockHash ?? null,
            blockNumber: record.blockNumber ?? null,
            transactionIndex: record.transactionIndex ?? null,
            data: record.data ?? null,
            from: record.from ?? null,
            gasLimit: record.gasLimit == null ? null : JSON.stringify(record.gasLimit),
            gasPrice: record.gasPrice == null ? null : JSON.stringify(record.gasPrice),
            nonce: record.nonce ?? null,
            value: record.value == null ? null : JSON.stringify(record.value),
            networkId: record.networkId ?? null,
            r: record.r ?? null,
            s: record.s ?? null,
            v: record.v ?? null,
            raw: record.raw ?? null,
            receipt: record.receipt == null ? null : JSON.stringify(record.receipt),
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as TransactionRow
        return this.map(row)
    }

    public putAll(records: Transaction[]): void {
        this.database.transaction(() => {
            for (const record of records) this.put(record)
        })()
    }

    public remove(record: Transaction): void {
        this.database.prepare(`DELETE FROM "transaction" WHERE "_id" = ?`).run(record._id)
    }

    public list(limit: number, skip: number): Transaction[] {
        const rows = this.database.prepare(`SELECT * FROM "transaction" ORDER BY blockNumber DESC, transactionIndex DESC LIMIT ? OFFSET ?`).all(limit, skip) as TransactionRow[]
        return rows.map(row => this.map(row))
    }

    public findBetweenBlocks(startBlock: number, endBlock: number): Transaction[] {
        const rows = this.database.prepare(`SELECT * FROM "transaction" WHERE blockNumber BETWEEN ? AND ?`).all(startBlock, endBlock) as TransactionRow[]
        return rows.map(row => this.map(row))
    }

    private map(row: TransactionRow): Transaction {
        return {
            ...row,
            gasLimit: row.gasLimit == null ? null : JSON.parse(String(row.gasLimit)),
            gasPrice: row.gasPrice == null ? null : JSON.parse(String(row.gasPrice)),
            value: row.value == null ? null : JSON.parse(String(row.value)),
            receipt: row.receipt == null ? null : JSON.parse(String(row.receipt))
        }
    }

}


export {
    TransactionRepository
}
