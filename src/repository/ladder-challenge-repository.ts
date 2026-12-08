import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import { randomUUID } from "node:crypto"
import type { Create, LadderChallenge, Team } from "./dtos.js"


@injectable()
class LadderChallengeRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(_id: string): LadderChallenge | undefined {
        const row = this.database.prepare(`SELECT * FROM "ladder_challenge" WHERE "_id" = ?`).get(_id) as LadderChallenge | undefined
        return row
    }

    public create(data: Create<LadderChallenge>): LadderChallenge {
        const _id = randomUUID()
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(_id)) throw new Error("LadderChallenge already exists.")
            return this.put({ ...data, _id: _id, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(record: LadderChallenge): LadderChallenge {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "ladder_challenge" ("_id", "fromId", "toId", "gameId", "lastUpdated", "dateCreated")
            VALUES (@_id, @fromId, @toId, @gameId, @lastUpdated, @dateCreated)
            ON CONFLICT ("_id") DO UPDATE SET
                "fromId" = excluded."fromId",
                "toId" = excluded."toId",
                "gameId" = excluded."gameId",
                "lastUpdated" = excluded."lastUpdated"
            RETURNING *
        `).get({
            _id: record._id,
            fromId: record.fromId,
            toId: record.toId ?? null,
            gameId: record.gameId ?? null,
            lastUpdated: now,
            dateCreated: record.dateCreated ?? now
        }) as LadderChallenge
        return row
    }

    public getSentByTeam(team: Team): LadderChallenge[] {
        const rows = this.database.prepare(`SELECT * FROM "ladder_challenge" WHERE fromId = ? AND gameId IS NULL`).all(team._id) as LadderChallenge[]
        return rows
    }

    public getReceivedByTeam(team: Team): LadderChallenge[] {
        const rows = this.database.prepare(`SELECT * FROM "ladder_challenge" WHERE toId = ? AND gameId IS NULL`).all(team._id) as LadderChallenge[]
        return rows
    }

}


export {
    LadderChallengeRepository
}
