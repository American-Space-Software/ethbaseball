import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import dayjs from "dayjs"
import { ContractType } from "../service/enums.js"
import type { CreateWithId, OffchainEvent, OffchainEventRow, Owner, PaginationOptions, Season, Team } from "./dtos.js"


@injectable()
class OffchainEventRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): OffchainEvent | undefined {
        const row = this.database.prepare(`SELECT * FROM "offchain_event" WHERE "_id" = ?`).get(_id) as OffchainEventRow | undefined
        return row ? this.map(row) : undefined
    }

    public create(data: CreateWithId<OffchainEvent>): OffchainEvent {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(data._id)) throw new Error("OffchainEvent already exists.")
            return this.put({ ...data, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: OffchainEvent): OffchainEvent {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "offchain_event" ("_id", "transactionId", "playerId", "amount", "contractType", "fromAddress", "toAddress", "fromTeamId", "toTeamId", "event", "source", "processedEventId", "lastUpdated", "dateCreated")
            VALUES (@_id, @transactionId, @playerId, @amount, @contractType, @fromAddress, @toAddress, @fromTeamId, @toTeamId, @event, @source, @processedEventId, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "transactionId" = excluded."transactionId",
                "playerId" = excluded."playerId",
                "amount" = excluded."amount",
                "contractType" = excluded."contractType",
                "fromAddress" = excluded."fromAddress",
                "toAddress" = excluded."toAddress",
                "fromTeamId" = excluded."fromTeamId",
                "toTeamId" = excluded."toTeamId",
                "event" = excluded."event",
                "source" = excluded."source",
                "processedEventId" = excluded."processedEventId",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            transactionId: record.transactionId ?? null,
            playerId: record.playerId ?? null,
            amount: record.amount ?? null,
            contractType: record.contractType ?? null,
            fromAddress: record.fromAddress ?? null,
            toAddress: record.toAddress ?? null,
            fromTeamId: record.fromTeamId ?? null,
            toTeamId: record.toTeamId ?? null,
            event: record.event ?? null,
            source: record.source == null ? null : JSON.stringify(record.source),
            processedEventId: record.processedEventId ?? null,
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as OffchainEventRow
        return this.map(row)
    }

    public createAll(records: CreateWithId<OffchainEvent>[]): void {

        if (!records.length) return

        const now = new Date().toISOString()

        const statement = this.database.prepare(`
            INSERT INTO "offchain_event" (
                "_id",
                "transactionId",
                "playerId",
                "amount",
                "contractType",
                "fromAddress",
                "toAddress",
                "fromTeamId",
                "toTeamId",
                "event",
                "source",
                "processedEventId",
                "lastUpdated",
                "dateCreated"
            ) VALUES (
                @_id,
                @transactionId,
                @playerId,
                @amount,
                @contractType,
                @fromAddress,
                @toAddress,
                @fromTeamId,
                @toTeamId,
                @event,
                @source,
                @processedEventId,
                @lastUpdated,
                @dateCreated
            )
        `)

        this.database.transaction(() => {

            for (const record of records) {

                statement.run({
                    _id: record._id,
                    transactionId: record.transactionId ?? null,
                    playerId: record.playerId ?? null,
                    amount: record.amount ?? null,
                    contractType: record.contractType ?? null,
                    fromAddress: record.fromAddress ?? null,
                    toAddress: record.toAddress ?? null,
                    fromTeamId: record.fromTeamId ?? null,
                    toTeamId: record.toTeamId ?? null,
                    event: record.event ?? null,
                    source: record.source == null ? null : JSON.stringify(record.source),
                    processedEventId: record.processedEventId ?? null,
                    lastUpdated: now,
                    dateCreated: now
                })

            }

        })()

    }


    public getByOwner(contractType: string, owner: Owner, options: PaginationOptions = {}): OffchainEvent[] {
        const rows = this.database.prepare(`SELECT * FROM "offchain_event" WHERE contractType = ? AND (fromAddress = ? OR toAddress = ?) ORDER BY dateCreated DESC LIMIT ? OFFSET ?`).all(contractType, owner._id, owner._id, options.limit ?? -1, options.offset ?? 0) as OffchainEventRow[]
        return rows.map(row => this.map(row))
    }

    public getByTeamId(teamId: string, options: PaginationOptions = {}): OffchainEvent[] {
        const rows = this.database.prepare(`
            SELECT * FROM offchain_event
            WHERE fromTeamId = ? OR toTeamId = ?
            ORDER BY dateCreated DESC LIMIT ? OFFSET ?
        `).all(teamId, teamId, options.limit ?? -1, options.offset ?? 0) as OffchainEventRow[]
        return rows.map(row => this.map(row))
    }

    public getByTeamIdAndContractType(contractType: string, teamId: string, options: PaginationOptions = {}): OffchainEvent[] {
        const rows = this.database.prepare(`
            SELECT * FROM offchain_event
            WHERE contractType = ? AND (fromTeamId = ? OR toTeamId = ?)
            ORDER BY dateCreated DESC LIMIT ? OFFSET ?
        `).all(contractType, teamId, teamId, options.limit ?? -1, options.offset ?? 0) as OffchainEventRow[]
        return rows.map(row => this.map(row))
    }

    public getRewardBalanceByTeamAndSeason(contractType: string, team: Team, season: Season): string {
        const rows = this.database.prepare(`
            SELECT amount FROM offchain_event
            WHERE contractType = ? AND toTeamId = ?
            AND json_extract(source, '$.type') = 'reward'
            AND julianday(dateCreated) >= julianday(?)
            AND (? IS NULL OR julianday(dateCreated) < julianday(?))
        `).iterate(contractType, team._id, season.startDate, season.endDate, season.endDate) as Iterable<{ amount: string | null }>
        let total = 0n
        for (const row of rows) total += BigInt(row.amount ?? "0")
        return total.toString()
    }

    public getDailyDiamondRewardByTeamIdForDate(teamId: string, forDate: string): OffchainEvent | null {
        const row = this.database.prepare(`
            SELECT * FROM offchain_event
            WHERE (fromTeamId = ? OR toTeamId = ?) AND contractType = ?
            AND json_extract(source, '$.type') = 'reward'
            AND json_extract(source, '$.rewardType') = 'daily'
            AND julianday(json_extract(source, '$.fromDate')) >= julianday(?)
            AND julianday(json_extract(source, '$.fromDate')) < julianday(?)
            ORDER BY dateCreated DESC LIMIT 1
        `).get(teamId, teamId, ContractType.DIAMONDS, dayjs(forDate).startOf("day").toISOString(), dayjs(forDate).startOf("day").add(1, "day").toISOString()) as OffchainEventRow | undefined
        return row ? this.map(row) : null
    }

    public getMostRecentDailyDiamondRewardByTeamId(teamId: string): OffchainEvent | null {
        const row = this.database.prepare(`
            SELECT * FROM offchain_event
            WHERE (fromTeamId = ? OR toTeamId = ?) AND contractType = ?
            AND json_extract(source, '$.type') = 'reward'
            AND json_extract(source, '$.rewardType') = 'daily'
            ORDER BY dateCreated DESC LIMIT 1
        `).get(teamId, teamId, ContractType.DIAMONDS) as OffchainEventRow | undefined
        return row ? this.map(row) : null
    }

    public getBalanceByTeamIdAndContractType(contractType: string, teamId: string): string {
        const rows = this.database.prepare(`
            SELECT toTeamId, amount FROM offchain_event
            WHERE contractType = ? AND (fromTeamId = ? OR toTeamId = ?)
        `).iterate(contractType, teamId, teamId) as Iterable<{ toTeamId: string | null, amount: string | null }>
        let balance = 0n
        for (const row of rows) {
            const amount = BigInt(row.amount ?? "0")
            balance += row.toTeamId === teamId ? amount : -amount
        }
        return balance.toString()
    }

    public getBalancesByTeamIdsAndContractType(contractType:string, teamIds:string[]): Map<string, bigint> {
        const balances = new Map<string, bigint>(teamIds.map(id => [id, 0n]))
        if (!teamIds.length) return balances
        const ids = JSON.stringify(teamIds)
        const rows = this.database.prepare(`
            SELECT fromTeamId, toTeamId, amount FROM offchain_event
            WHERE contractType = ? AND (fromTeamId IN (SELECT value FROM json_each(?)) OR toTeamId IN (SELECT value FROM json_each(?)))
        `).iterate(contractType, ids, ids) as Iterable<{ fromTeamId: string | null, toTeamId: string | null, amount: string | null }>
        for (const row of rows) {
            const amount = BigInt(row.amount ?? "0")
            if (row.toTeamId != null && balances.has(row.toTeamId)) balances.set(row.toTeamId, balances.get(row.toTeamId)! + amount)
            if (row.fromTeamId != null && row.fromTeamId != row.toTeamId && balances.has(row.fromTeamId)) balances.set(row.fromTeamId, balances.get(row.fromTeamId)! - amount)
        }
        return balances
    }

    public getBalanceByPlayerIdAndContractType(contractType: string, playerId: string): string {
        const rows = this.database.prepare(`
            SELECT amount FROM offchain_event WHERE contractType = ? AND playerId = ? AND event = 'Transfer'
        `).iterate(contractType, playerId) as Iterable<{ amount: string | null }>
        let balance = 0n
        for (const row of rows) balance += BigInt(row.amount ?? "0")
        return balance.toString()
    }

    public list(contractType: string, options: PaginationOptions = {}): OffchainEvent[] {
        const rows = this.database.prepare(`SELECT * FROM "offchain_event" WHERE contractType = ? ORDER BY dateCreated DESC LIMIT ? OFFSET ?`).all(contractType, options.limit ?? -1, options.offset ?? 0) as OffchainEventRow[]
        return rows.map(row => this.map(row))
    }

    public listAll(options: PaginationOptions = {}): OffchainEvent[] {
        const rows = this.database.prepare(`SELECT * FROM "offchain_event" ORDER BY dateCreated DESC LIMIT ? OFFSET ?`).all(options.limit ?? -1, options.offset ?? 0) as OffchainEventRow[]
        return rows.map(row => this.map(row))
    }

    public listByPage(options: PaginationOptions = {}): OffchainEvent[] {
        const rows = this.database.prepare(`
            WITH page AS (
                SELECT COALESCE(transactionId, _id) AS groupId, MAX(dateCreated) AS groupDate
                FROM offchain_event GROUP BY COALESCE(transactionId, _id)
                ORDER BY groupDate DESC, groupId DESC LIMIT ? OFFSET ?
            )
            SELECT oce.* FROM offchain_event oce JOIN page ON page.groupId = COALESCE(oce.transactionId, oce._id)
            ORDER BY page.groupDate DESC, page.groupId DESC, oce.dateCreated DESC, oce._id DESC
        `).all(options.limit ?? 25, options.offset ?? 0) as OffchainEventRow[]
        return rows.map(row => this.map(row))
    }

    private map(row: OffchainEventRow): OffchainEvent {
        return {
            ...row,
            source: row.source == null ? null : JSON.parse(String(row.source))
        }
    }

}


export {
    OffchainEventRepository
}
