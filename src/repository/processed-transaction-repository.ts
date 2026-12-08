import type { CreateWithId, PaginationOptions, ProcessedEvent, ProcessedEventRow, ProcessedTransaction, ProcessedTransactionRow } from "./dtos.js"
import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"

@injectable()
class ProcessedTransactionRepository {
    public constructor(@inject("database") private readonly database: Database) {}

    public create(data: CreateWithId<ProcessedTransaction>): ProcessedTransaction {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(data._id)) throw new Error("ProcessedTransaction already exists.")
            return this.put({ ...data, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public createEvent(data: CreateWithId<ProcessedEvent>): ProcessedEvent {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.getEvent(data._id)) throw new Error("ProcessedEvent already exists.")
            return this.putEvent({ ...data, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(processedTransaction: ProcessedTransaction): ProcessedTransaction {
        return this.database.transaction(() => {
            const now = new Date().toISOString()
            const row = this.database.prepare(`
                INSERT INTO processed_transaction (_id, _rev, contractAddress, blockNumber, transactionIndex, transactionFrom, tokenTraderIds, diamondTraderIds, timestamp, tokenIds, lastUpdated, dateCreated)
                VALUES (@_id, @_rev, @contractAddress, @blockNumber, @transactionIndex, @transactionFrom, @tokenTraderIds, @diamondTraderIds, @timestamp, @tokenIds, @lastUpdated, @dateCreated)
                ON CONFLICT(_id) DO UPDATE SET
                    _rev = excluded._rev,
                    contractAddress = excluded.contractAddress,
                    blockNumber = excluded.blockNumber,
                    transactionIndex = excluded.transactionIndex,
                    transactionFrom = excluded.transactionFrom,
                    tokenTraderIds = excluded.tokenTraderIds,
                    diamondTraderIds = excluded.diamondTraderIds,
                    timestamp = excluded.timestamp,
                    tokenIds = excluded.tokenIds,
                    lastUpdated = excluded.lastUpdated
                RETURNING *
            `).get({
                _id: processedTransaction._id,
                _rev: processedTransaction._rev ?? null,
                contractAddress: processedTransaction.contractAddress ?? null,
                blockNumber: processedTransaction.blockNumber ?? null,
                transactionIndex: processedTransaction.transactionIndex ?? null,
                transactionFrom: processedTransaction.transactionFrom ?? null,
                tokenTraderIds: processedTransaction.tokenTraderIds == null ? null : JSON.stringify(processedTransaction.tokenTraderIds),
                diamondTraderIds: processedTransaction.diamondTraderIds == null ? null : JSON.stringify(processedTransaction.diamondTraderIds),
                timestamp: processedTransaction.timestamp ?? null,
                tokenIds: processedTransaction.tokenIds == null ? null : JSON.stringify(processedTransaction.tokenIds),
                lastUpdated: now,
                dateCreated: processedTransaction.dateCreated ?? now,
            }) as ProcessedTransactionRow
            const tokenStatement = this.database.prepare(`INSERT INTO processed_transaction_token (processedTransactionId, teamId, createdAt, updatedAt) VALUES (?, ?, ?, ?) ON CONFLICT(processedTransactionId, teamId) DO NOTHING`)
            for (const token of processedTransaction.tokens ?? []) {
                tokenStatement.run(processedTransaction._id, token._id, now, now)
            }
            const traderStatement = this.database.prepare(`INSERT INTO processed_transaction_trader (processedTransactionId, ownerId, createdAt, updatedAt) VALUES (?, ?, ?, ?) ON CONFLICT(processedTransactionId, ownerId) DO NOTHING`)
            for (const trader of processedTransaction.tokenTraders ?? []) {
                traderStatement.run(processedTransaction._id, trader._id, now, now)
            }
            return {
                ...this.mapProcessedTransaction(row),
                ...(processedTransaction.tokens === undefined ? {} : { tokens: processedTransaction.tokens }),
                ...(processedTransaction.tokenTraders === undefined ? {} : { tokenTraders: processedTransaction.tokenTraders }),
                ...(processedTransaction.diamondTraders === undefined ? {} : { diamondTraders: processedTransaction.diamondTraders })
            }
        })()
    }

    private mapProcessedTransaction(row: ProcessedTransactionRow): ProcessedTransaction {
        return {
            ...row,
            tokenTraderIds: row.tokenTraderIds === null ? null : JSON.parse(row.tokenTraderIds),
            diamondTraderIds: row.diamondTraderIds === null ? null : JSON.parse(row.diamondTraderIds),
            tokenIds: row.tokenIds === null ? null : JSON.parse(row.tokenIds),
        }
    }

    public putEvent(event: ProcessedEvent): ProcessedEvent {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO processed_event (_id, transactionIndex, blockNumber, processedTransactionId, offChainEventId, logIndex, isMint, isBurn, isTransfer, namedArgs, amount, data, topics, args, tokenId, contractAddress, fromAddress, toAddress, event, lastUpdated, dateCreated)
            VALUES (@_id, @transactionIndex, @blockNumber, @processedTransactionId, @offChainEventId, @logIndex, @isMint, @isBurn, @isTransfer, @namedArgs, @amount, @data, @topics, @args, @tokenId, @contractAddress, @fromAddress, @toAddress, @event, @lastUpdated, @dateCreated)
            ON CONFLICT(_id) DO UPDATE SET
                transactionIndex = excluded.transactionIndex,
                blockNumber = excluded.blockNumber,
                processedTransactionId = excluded.processedTransactionId,
                offChainEventId = excluded.offChainEventId,
                logIndex = excluded.logIndex,
                isMint = excluded.isMint,
                isBurn = excluded.isBurn,
                isTransfer = excluded.isTransfer,
                namedArgs = excluded.namedArgs,
                amount = excluded.amount,
                data = excluded.data,
                topics = excluded.topics,
                args = excluded.args,
                tokenId = excluded.tokenId,
                contractAddress = excluded.contractAddress,
                fromAddress = excluded.fromAddress,
                toAddress = excluded.toAddress,
                event = excluded.event,
                lastUpdated = excluded.lastUpdated
            RETURNING *
        `).get({
            _id: event._id,
            transactionIndex: event.transactionIndex ?? null,
            blockNumber: event.blockNumber ?? null,
            processedTransactionId: event.processedTransactionId,
            offChainEventId: event.offChainEventId ?? null,
            logIndex: event.logIndex ?? null,
            isMint: event.isMint == null ? null : Number(event.isMint),
            isBurn: event.isBurn == null ? null : Number(event.isBurn),
            isTransfer: event.isTransfer == null ? null : Number(event.isTransfer),
            namedArgs: event.namedArgs == null ? null : JSON.stringify(event.namedArgs),
            amount: event.amount ?? null,
            data: event.data ?? null,
            topics: event.topics == null ? null : JSON.stringify(event.topics),
            args: event.args == null ? null : JSON.stringify(event.args),
            tokenId: event.tokenId ?? null,
            contractAddress: event.contractAddress ?? null,
            fromAddress: event.fromAddress ?? null,
            toAddress: event.toAddress ?? null,
            event: event.event ?? null,
            lastUpdated: now,
            dateCreated: event.dateCreated ?? now,
        }) as ProcessedEventRow
        return this.mapProcessedEvent(row)
    }

    private mapProcessedEvent(row: ProcessedEventRow): ProcessedEvent {
        return {
            ...row,
            isMint: row.isMint === null ? null : Boolean(row.isMint),
            isBurn: row.isBurn === null ? null : Boolean(row.isBurn),
            isTransfer: row.isTransfer === null ? null : Boolean(row.isTransfer),
            namedArgs: row.namedArgs === null ? null : JSON.parse(row.namedArgs),
            topics: row.topics === null ? null : JSON.parse(row.topics),
            args: row.args === null ? null : JSON.parse(row.args),
        }
    }

    public putAll(processedTransactions: ProcessedTransaction[]): void {
        this.database.transaction(() => {
            for (const transaction of processedTransactions) this.put(transaction)
        })()
    }

    public putEvents(events: ProcessedEvent[]): void {
        this.database.transaction(() => {
            for (const event of events) this.putEvent(event)
        })()
    }

    public removeForReindex(processedTransaction: ProcessedTransaction): void {
        this.database.transaction(() => {
            //Keep the issued mint pass when its on-chain transaction is replayed.
            this.database.prepare(`UPDATE diamond_mint_pass SET processedTransactionId = NULL, lastUpdated = ? WHERE processedTransactionId = ?`).run(new Date().toISOString(), processedTransaction._id)
            this.remove(processedTransaction)
        })()
    }

    public remove(processedTransaction: ProcessedTransaction): void {
        this.database.transaction(() => {
            this.database.prepare(`DELETE FROM processed_event WHERE processedTransactionId = ?`).run(processedTransaction._id)
            this.database.prepare(`DELETE FROM processed_transaction WHERE _id = ?`).run(processedTransaction._id)
        })()
    }

    private transactions(sql: string, parameters: (string | number | null)[]): ProcessedTransaction[] {
        const rows = this.database.prepare(sql).all(...parameters) as ProcessedTransactionRow[]
        return rows.map(row => this.mapProcessedTransaction(row))
    }

    private events(sql: string, parameters: (string | number | null)[]): ProcessedEvent[] {
        const rows = this.database.prepare(sql).all(...parameters) as ProcessedEventRow[]
        return rows.map(row => this.mapProcessedEvent(row))
    }

    public get(_id: string): ProcessedTransaction | undefined {
        return this.transactions(`SELECT * FROM processed_transaction WHERE _id = ?`, [_id])[0]
    }

    public getEvent(_id: string): ProcessedEvent | undefined {
        return this.events(`SELECT * FROM processed_event WHERE _id = ?`, [_id])[0]
    }

    public getByIds(_ids: string[], options: PaginationOptions = {}): ProcessedTransaction[] {
        if (_ids.length === 0) return []
        return this.transactions(`SELECT * FROM processed_transaction WHERE _id IN (SELECT value FROM json_each(?)) ORDER BY blockNumber DESC, transactionIndex DESC LIMIT ? OFFSET ?`, [JSON.stringify(_ids), options.limit ?? -1, options.offset ?? 0])
    }

    public getLatest(contractAddress: string, beforeBlock?: number): ProcessedTransaction | undefined {
        return this.transactions(`SELECT * FROM processed_transaction WHERE contractAddress = ? AND (? IS NULL OR blockNumber < ?) ORDER BY blockNumber DESC, transactionIndex DESC LIMIT 1`, [contractAddress, beforeBlock ?? null, beforeBlock ?? null])[0]
    }

    public findBetweenBlocks(startBlock: number, endBlock: number): ProcessedTransaction[] {
        return this.transactions(`SELECT * FROM processed_transaction WHERE blockNumber BETWEEN ? AND ?`, [startBlock, endBlock])
    }

    public findByContractBetweenBlocks(contractAddress: string, startBlock: number, endBlock: number): ProcessedTransaction[] {
        return this.transactions(`SELECT * FROM processed_transaction WHERE contractAddress = ? AND blockNumber BETWEEN ? AND ?`, [contractAddress, startBlock, endBlock])
    }

    public findEventsBetweenBlocks(startBlock: number, endBlock: number, options: PaginationOptions = {}): ProcessedEvent[] {
        return this.events(`SELECT * FROM processed_event WHERE blockNumber BETWEEN ? AND ?  LIMIT ? OFFSET ?`, [startBlock, endBlock, options.limit ?? -1, options.offset ?? 0])
    }

    public getUnprocessedDepositEvents(contractAddress: string, options: PaginationOptions = {}): ProcessedEvent[] {
        return this.events(`SELECT * FROM processed_event WHERE contractAddress = ? AND event = 'DepositToTeam' AND offChainEventId IS NULL ORDER BY blockNumber DESC, logIndex DESC LIMIT ? OFFSET ?`, [contractAddress, options.limit ?? -1, options.offset ?? 0])
    }

    public getAllEvents(options: PaginationOptions = {}): ProcessedEvent[] {
        return this.events(`SELECT * FROM processed_event WHERE 1=1 ORDER BY blockNumber DESC, logIndex DESC LIMIT ? OFFSET ?`, [options.limit ?? -1, options.offset ?? 0])
    }

    public getAllEventsByToken(tokenId: number, options: PaginationOptions = {}): ProcessedEvent[] {
        return this.events(`SELECT * FROM processed_event WHERE tokenId = ? ORDER BY blockNumber DESC, logIndex DESC LIMIT ? OFFSET ?`, [tokenId, options.limit ?? -1, options.offset ?? 0])
    }

    public getAllEventsByAddress(address: string, options: PaginationOptions = {}): ProcessedEvent[] {
        return this.events(`SELECT * FROM processed_event WHERE (fromAddress = ? OR toAddress = ?) ORDER BY blockNumber DESC, logIndex DESC LIMIT ? OFFSET ?`, [address, address, options.limit ?? -1, options.offset ?? 0])
    }

    public getAllEventsByTransactionIds(transactionIds: string[], options: PaginationOptions = {}): ProcessedEvent[] {
        return this.events(`SELECT * FROM processed_event WHERE processedTransactionId IN (SELECT value FROM json_each(?)) ORDER BY blockNumber DESC, logIndex DESC LIMIT ? OFFSET ?`, [JSON.stringify(transactionIds), options.limit ?? -1, options.offset ?? 0])
    }

    public getEventsByToken(contractAddress: string, tokenId: number, options: PaginationOptions = {}): ProcessedEvent[] {
        return this.events(`SELECT * FROM processed_event WHERE contractAddress = ? AND tokenId = ? ORDER BY blockNumber DESC, logIndex DESC LIMIT ? OFFSET ?`, [contractAddress, tokenId, options.limit ?? -1, options.offset ?? 0])
    }

    public getEventsByTransaction(transaction: ProcessedTransaction, options: PaginationOptions = {}): ProcessedEvent[] {
        return this.events(`SELECT * FROM processed_event WHERE processedTransactionId = ?  LIMIT ? OFFSET ?`, [transaction._id, options.limit ?? -1, options.offset ?? 0])
    }

    public getEventsByTokens(tokenIds: number[], options: PaginationOptions = {}): ProcessedEvent[] {
        return this.events(`SELECT * FROM processed_event WHERE tokenId IN (SELECT value FROM json_each(?)) ORDER BY blockNumber DESC, transactionIndex DESC LIMIT ? OFFSET ?`, [JSON.stringify(tokenIds), options.limit ?? -1, options.offset ?? 0])
    }

    public getEventsByOwner(contractAddress: string, ownerId: string, options: PaginationOptions = {}): ProcessedEvent[] {
        return this.events(`SELECT * FROM processed_event WHERE contractAddress = ? AND (fromAddress = ? OR toAddress = ?) ORDER BY blockNumber ASC, logIndex ASC LIMIT ? OFFSET ?`, [contractAddress, ownerId, ownerId, options.limit ?? -1, options.offset ?? 0])
    }

    public getLastTransferByToken(contractAddress: string, tokenId: number): ProcessedEvent | undefined {
        return this.events(`SELECT * FROM processed_event WHERE contractAddress = ? AND tokenId = ? AND event = 'Transfer' ORDER BY blockNumber DESC, logIndex DESC LIMIT 1`, [contractAddress, tokenId])[0]
    }

    public list(limit: number, skip: number): ProcessedTransaction[] {
        return this.transactions(`SELECT * FROM processed_transaction ORDER BY blockNumber DESC, transactionIndex DESC LIMIT ? OFFSET ?`, [limit, skip])
    }

    public listByTokens(tokenIds: number[], options: PaginationOptions = {}): ProcessedTransaction[] {
        return this.transactions(`SELECT * FROM processed_transaction t WHERE EXISTS (SELECT 1 FROM json_each(t.tokenIds) WHERE value IN (SELECT value FROM json_each(?))) ORDER BY blockNumber DESC, transactionIndex DESC LIMIT ? OFFSET ?`, [JSON.stringify(tokenIds), options.limit ?? -1, options.offset ?? 0])
    }

    public listByTrader(owner: string, options: PaginationOptions = {}): ProcessedTransaction[] {
        return this.transactions(`SELECT t.* FROM processed_transaction t WHERE EXISTS (SELECT 1 FROM processed_transaction_trader ptt WHERE ptt.processedTransactionId = t._id AND ptt.ownerId = ?) ORDER BY blockNumber DESC, transactionIndex DESC LIMIT ? OFFSET ?`, [owner, options.limit ?? -1, options.offset ?? 0])
    }

    public getPreviousByInitiator(address: string, blockNumber: number, transactionIndex: number): ProcessedTransaction | undefined {
        return this.transactions(`SELECT * FROM processed_transaction WHERE transactionFrom = ? AND (blockNumber, transactionIndex) < (?, ?) ORDER BY blockNumber DESC, transactionIndex DESC LIMIT 1`, [address, blockNumber, transactionIndex])[0]
    }

    public listIdByToken(tokenId: number, options: PaginationOptions = {}): string[] {
        return this.listByTokens([tokenId], options).map(transaction => transaction._id)
    }

    public listIdsByTrader(owner: string, limit: number, offset: number): string[] {
        return this.listByTrader(owner, { limit: limit, offset: offset }).map(transaction => transaction._id)
    }

    public listIds(limit: number, offset: number): string[] {
        return this.list(limit, offset).map(transaction => transaction._id)
    }
}

export { ProcessedTransactionRepository }
