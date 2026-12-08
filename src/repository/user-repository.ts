import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import type { CreateWithId, User, UserRow } from "./dtos.js"


@injectable()
class UserRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): User | undefined {
        const row = this.database.prepare(`SELECT * FROM "user" WHERE "_id" = ?`).get(_id) as UserRow | undefined
        return row ? this.map(row) : undefined
    }

    public create(data: CreateWithId<User>): User {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(data._id)) throw new Error("User already exists.")
            return this.put({ ...data, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: User): User {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "user" ("_id", "address", "discordId", "discordRefreshToken", "discordAccessToken", "discordProfile", "lastUpdated", "dateCreated")
            VALUES (@_id, @address, @discordId, @discordRefreshToken, @discordAccessToken, @discordProfile, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "address" = excluded."address",
                "discordId" = excluded."discordId",
                "discordRefreshToken" = excluded."discordRefreshToken",
                "discordAccessToken" = excluded."discordAccessToken",
                "discordProfile" = excluded."discordProfile",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            address: record.address ?? null,
            discordId: record.discordId ?? null,
            discordRefreshToken: record.discordRefreshToken ?? null,
            discordAccessToken: record.discordAccessToken ?? null,
            discordProfile: record.discordProfile == null ? null : JSON.stringify(record.discordProfile),
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as UserRow
        return this.map(row)
    }

    public delete(record: User): void {
        this.database.prepare(`DELETE FROM "user" WHERE "_id" = ?`).run(record._id)
    }

    public getByIds(ids: string[]): User[] {
        const rows = this.database.prepare(`SELECT * FROM "user" WHERE _id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)) as UserRow[]
        return rows.map(row => this.map(row))
    }

    public getByAddress(address: string): User | undefined {
        const row = this.database.prepare(`SELECT * FROM "user" WHERE address = ? LIMIT 1`).get(address) as UserRow | undefined
        return row ? this.map(row) : undefined
    }

    public getByDiscordId(discordId: string): User | undefined {
        const row = this.database.prepare(`SELECT * FROM "user" WHERE discordId = ? LIMIT 1`).get(discordId) as UserRow | undefined
        return row ? this.map(row) : undefined
    }

    private map(row: UserRow): User {
        return {
            ...row,
            discordProfile: row.discordProfile == null ? null : JSON.parse(String(row.discordProfile))
        }
    }

}


export {
    UserRepository
}
