import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import { Buffer } from "node:buffer"
import type { Create, Image } from "./dtos.js"


@injectable()
class ImageRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): Image | undefined {
        const row = this.database.prepare(`SELECT * FROM "image" WHERE "_id" = ?`).get(_id) as Image | undefined
        return row
    }

    public create(data: Create<Image>): Image {
        const _id = data.cid
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(_id)) throw new Error("Image already exists.")
            return this.put({ ...data, _id: _id, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: Image): Image {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "image" ("_id", "svg", "dataFull", "data1024x1024", "data100x100", "data60x60", "cid", "lastUpdated", "dateCreated")
            VALUES (@_id, @svg, @dataFull, @data1024x1024, @data100x100, @data60x60, @cid, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "svg" = excluded."svg",
                "dataFull" = excluded."dataFull",
                "data1024x1024" = excluded."data1024x1024",
                "data100x100" = excluded."data100x100",
                "data60x60" = excluded."data60x60",
                "cid" = excluded."cid",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            svg: record.svg ?? null,
            dataFull: record.dataFull == null ? null : Buffer.from(record.dataFull),
            data1024x1024: record.data1024x1024 == null ? null : Buffer.from(record.data1024x1024),
            data100x100: record.data100x100 == null ? null : Buffer.from(record.data100x100),
            data60x60: record.data60x60 == null ? null : Buffer.from(record.data60x60),
            cid: record.cid,
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as Image
        return row
    }

}


export {
    ImageRepository
}
