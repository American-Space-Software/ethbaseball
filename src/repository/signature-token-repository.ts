import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import type { CreateWithId, SignatureToken } from "./dtos.js"


@injectable()
class SignatureTokenRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): SignatureToken | undefined {
        const row = this.database.prepare(`SELECT * FROM "signature_token" WHERE "_id" = ?`).get(_id) as SignatureToken | undefined
        return row
    }

    public create(data: CreateWithId<SignatureToken>): SignatureToken {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(data._id)) throw new Error("SignatureToken already exists.")
            return this.put({ ...data, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: SignatureToken): SignatureToken {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "signature_token" ("_id", "token", "expires", "lastUpdated", "dateCreated")
            VALUES (@_id, @token, @expires, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "token" = excluded."token",
                "expires" = excluded."expires",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            token: record.token ?? null,
            expires: record.expires ?? null,
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as SignatureToken
        return row
    }

}


export {
    SignatureTokenRepository
}
