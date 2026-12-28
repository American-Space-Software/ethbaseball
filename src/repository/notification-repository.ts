import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import { randomUUID } from "node:crypto"
import { NotificationStatus } from "../service/enums.js"
import type { NotificationChannel, NotificationEntityType, NotificationEventType } from "../service/enums.js"
import type { Create, Notification, PaginationOptions } from "./dtos.js"


@injectable()
class NotificationRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): Notification | undefined {
        const row = this.database.prepare(`SELECT * FROM "notification" WHERE "_id" = ?`).get(_id) as Notification | undefined
        return row
    }

    public create(data: Create<Notification>): Notification {
        const _id = randomUUID()
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(_id)) throw new Error("Notification already exists.")
            return this.put({ ...data, _id: _id, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public createAll(records: Create<Notification>[]): void {

        if (!records.length) return

        const now = new Date().toISOString()

        const statement = this.database.prepare(`
            INSERT INTO "notification" (
                "_id",
                "entityType",
                "entityId",
                "eventType",
                "channel",
                "status",
                "attempts",
                "lastError",
                "processedAt",
                "lastAttemptedAt",
                "lastUpdated",
                "dateCreated"
            ) VALUES (
                @_id,
                @entityType,
                @entityId,
                @eventType,
                @channel,
                @status,
                @attempts,
                @lastError,
                @processedAt,
                @lastAttemptedAt,
                @lastUpdated,
                @dateCreated
            )
        `)

        this.database.transaction(() => {

            for (const record of records) {

                statement.run({
                    _id: randomUUID(),
                    entityType: record.entityType,
                    entityId: record.entityId,
                    eventType: record.eventType,
                    channel: record.channel,
                    status: record.status ?? NotificationStatus.PENDING,
                    attempts: record.attempts ?? 0,
                    lastError: record.lastError ?? null,
                    processedAt: record.processedAt ?? null,
                    lastAttemptedAt: record.lastAttemptedAt ?? null,
                    lastUpdated: now,
                    dateCreated: now
                })

            }

        })()

    }

    public put(record: Notification): Notification {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "notification" ("_id", "entityType", "entityId", "eventType", "channel", "status", "attempts", "lastError", "processedAt", "lastAttemptedAt", "lastUpdated", "dateCreated")
            VALUES (@_id, @entityType, @entityId, @eventType, @channel, @status, @attempts, @lastError, @processedAt, @lastAttemptedAt, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "entityType" = excluded."entityType",
                "entityId" = excluded."entityId",
                "eventType" = excluded."eventType",
                "channel" = excluded."channel",
                "status" = excluded."status",
                "attempts" = excluded."attempts",
                "lastError" = excluded."lastError",
                "processedAt" = excluded."processedAt",
                "lastAttemptedAt" = excluded."lastAttemptedAt",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            entityType: record.entityType,
            entityId: record.entityId,
            eventType: record.eventType,
            channel: record.channel,
            status: record.status ?? NotificationStatus.PENDING,
            attempts: record.attempts ?? 0,
            lastError: record.lastError ?? null,
            processedAt: record.processedAt ?? null,
            lastAttemptedAt: record.lastAttemptedAt ?? null,
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as Notification
        return row
    }

    public getPending(options: PaginationOptions = {}): Notification[] {
        const rows = this.database.prepare(`SELECT * FROM "notification" WHERE status = ? ORDER BY dateCreated ASC LIMIT ? OFFSET ?`).all(NotificationStatus.PENDING, options.limit ?? -1, options.offset ?? 0) as Notification[]
        return rows
    }

    public getPendingByChannel(channel: NotificationChannel, options: PaginationOptions = {}): Notification[] {
        const rows = this.database.prepare(`SELECT * FROM "notification" WHERE status = ? AND channel = ? ORDER BY dateCreated ASC LIMIT ? OFFSET ?`).all(NotificationStatus.PENDING, channel, options.limit ?? -1, options.offset ?? 0) as Notification[]
        return rows
    }

    public getByEntity(entityType: NotificationEntityType, entityId: string): Notification[] {
        const rows = this.database.prepare(`SELECT * FROM "notification" WHERE entityType = ? AND entityId = ?`).all(entityType, entityId) as Notification[]
        return rows
    }

    public getByEntityEventChannel(entityType: NotificationEntityType, entityId: string, eventType: NotificationEventType, channel: NotificationChannel): Notification | undefined {
        const row = this.database.prepare(`SELECT * FROM "notification" WHERE entityType = ? AND entityId = ? AND eventType = ? AND channel = ? LIMIT 1`).get(entityType, entityId, eventType, channel) as Notification | undefined
        return row
    }

    public getByIds(ids: string[]): Notification[] {
        const rows = this.database.prepare(`SELECT * FROM "notification" WHERE _id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)) as Notification[]
        return rows
    }

}


export {
    NotificationRepository
}
