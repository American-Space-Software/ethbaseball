import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import { randomUUID } from "node:crypto"
import type { ConnectLink, Create } from "./dtos.js"


@injectable()
class ConnectLinkRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): ConnectLink | undefined {
        const row = this.database.prepare(`SELECT * FROM "connect_link" WHERE "_id" = ?`).get(_id) as ConnectLink | undefined
        return row
    }

    public create(data: Create<ConnectLink>): ConnectLink {
        const _id = randomUUID()
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(_id)) throw new Error("ConnectLink already exists.")
            return this.put({ ...data, _id: _id, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: ConnectLink): ConnectLink {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "connect_link" ("_id", "discordId", "discordUsername", "discordMessageId", "discordChannelId", "discordGuildId", "lastUpdated", "dateCreated")
            VALUES (@_id, @discordId, @discordUsername, @discordMessageId, @discordChannelId, @discordGuildId, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "discordId" = excluded."discordId",
                "discordUsername" = excluded."discordUsername",
                "discordMessageId" = excluded."discordMessageId",
                "discordChannelId" = excluded."discordChannelId",
                "discordGuildId" = excluded."discordGuildId",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            discordId: record.discordId,
            discordUsername: record.discordUsername,
            discordMessageId: record.discordMessageId ?? null,
            discordChannelId: record.discordChannelId ?? null,
            discordGuildId: record.discordGuildId ?? null,
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as ConnectLink
        return row
    }

    public getByDiscordId(discordId: string): ConnectLink[] {
        const rows = this.database.prepare(`SELECT * FROM "connect_link" WHERE discordId = ?`).all(discordId) as ConnectLink[]
        return rows
    }

    public delete(record: ConnectLink): void {
        if (!record._id) throw new Error("Connect link ID is required.")
        this.database.prepare(`DELETE FROM connect_link WHERE _id = ?`).run(record._id)
    }

}


export {
    ConnectLinkRepository
}
