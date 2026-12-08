import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import { randomUUID } from "node:crypto"
import type { Animation, Create } from "./dtos.js"


@injectable()
class AnimationRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): Animation | undefined {
        const row = this.database.prepare(`SELECT * FROM "animation" WHERE "_id" = ?`).get(_id) as Animation | undefined
        return row
    }

    public create(data: Create<Animation>): Animation {
        const _id = randomUUID()
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(_id)) throw new Error("Animation already exists.")
            return this.put({ ...data, _id: _id, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: Animation): Animation {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "animation" ("_id", "content", "cid", "lastUpdated", "dateCreated")
            VALUES (@_id, @content, @cid, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "content" = excluded."content",
                "cid" = excluded."cid",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            content: record.content,
            cid: record.cid,
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as Animation
        return row
    }

}


export {
    AnimationRepository
}
