import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import type { CreateWithId, GamePlayer } from "./dtos.js"


@injectable()
class GamePlayerRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(gameId: string, playerId: string): GamePlayer | undefined {
        const row = this.database.prepare(`SELECT * FROM "game_player" WHERE "gameId" = ? AND "playerId" = ?`).get(gameId, playerId) as GamePlayer | undefined
        return row
    }

    public create(data: CreateWithId<GamePlayer>): GamePlayer {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(data.gameId, data.playerId)) throw new Error("GamePlayer already exists.")
            return this.put({ ...data, createdAt: now, updatedAt: now })
        }).immediate()
    }

    public put(record: GamePlayer): GamePlayer {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "game_player" ("gameId", "playerId", "createdAt", "updatedAt")
            VALUES (@gameId, @playerId, @createdAt, @updatedAt)
            ON CONFLICT ("gameId", "playerId") DO UPDATE SET
                "updatedAt" = excluded."updatedAt"
            RETURNING *
        `).get({
            gameId: record.gameId,
            playerId: record.playerId,
            createdAt: record.createdAt ?? now,
            updatedAt: now
        }) as GamePlayer
        return row
    }

    public insertAll(records: CreateWithId<GamePlayer>[]): void {
        this.database.transaction(() => {
            const now = new Date().toISOString()
            const statement = this.database.prepare(`INSERT INTO game_player (gameId, playerId, createdAt, updatedAt) VALUES (?, ?, ?, ?) ON CONFLICT(gameId, playerId) DO NOTHING`)
            for (const record of records) statement.run(record.gameId, record.playerId, now, now)
        })()
    }

}


export {
    GamePlayerRepository
}
