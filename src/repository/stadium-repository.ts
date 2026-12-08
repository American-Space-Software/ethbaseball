import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import type { CreateWithId, Stadium } from "./dtos.js"


@injectable()
class StadiumRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): Stadium | undefined {
        const row = this.database.prepare(`SELECT * FROM "stadium" WHERE "_id" = ?`).get(_id) as Stadium | undefined
        return row
    }

    public create(data: CreateWithId<Stadium>): Stadium {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(data._id)) throw new Error("Stadium already exists.")
            return this.put({ ...data, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: Stadium): Stadium {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "stadium" ("_id", "ownerId", "capacity", "name", "transactionHash", "lastUpdated", "dateCreated")
            VALUES (@_id, @ownerId, @capacity, @name, @transactionHash, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "ownerId" = excluded."ownerId",
                "capacity" = excluded."capacity",
                "name" = excluded."name",
                "transactionHash" = excluded."transactionHash",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            ownerId: record.ownerId ?? null,
            capacity: record.capacity,
            name: record.name,
            transactionHash: record.transactionHash ?? null,
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as Stadium
        return row
    }

}


export {
    StadiumRepository
}
