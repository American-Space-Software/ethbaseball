import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import { randomUUID } from "node:crypto"
import type { City, Create } from "./dtos.js"


@injectable()
class CityRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): City | undefined {
        const row = this.database.prepare(`SELECT * FROM "city" WHERE "_id" = ?`).get(_id) as City | undefined
        return row
    }

    public create(data: Create<City>): City {
        const _id = randomUUID()
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(_id)) throw new Error("City already exists.")
            return this.put({ ...data, _id: _id, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: City): City {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "city" ("_id", "name", "state", "population", "lastUpdated", "dateCreated")
            VALUES (@_id, @name, @state, @population, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "name" = excluded."name",
                "state" = excluded."state",
                "population" = excluded."population",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            name: record.name,
            state: record.state,
            population: record.population,
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as City
        return row
    }

    public getByIds(ids: string[]): City[] {
        const rows = this.database.prepare(`SELECT * FROM "city" WHERE _id IN (SELECT value FROM json_each(?)) ORDER BY name DESC`).all(JSON.stringify(ids)) as City[]
        return rows
    }

    public list(limit: number = -1, offset: number = 0): City[] {
        const rows = this.database.prepare(`SELECT * FROM "city" ORDER BY population DESC LIMIT ? OFFSET ?`).all(limit, offset) as City[]
        return rows
    }

}


export {
    CityRepository
}
