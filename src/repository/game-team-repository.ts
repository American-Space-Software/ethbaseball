import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import type { CreateWithId, GameTeam } from "./dtos.js"


@injectable()
class GameTeamRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(gameId: string, teamId: string): GameTeam | undefined {
        const row = this.database.prepare(`SELECT * FROM "game_team" WHERE "gameId" = ? AND "teamId" = ?`).get(gameId, teamId) as GameTeam | undefined
        return row
    }

    public create(data: CreateWithId<GameTeam>): GameTeam {
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(data.gameId, data.teamId)) throw new Error("GameTeam already exists.")
            return this.put({ ...data, createdAt: now, updatedAt: now })
        }).immediate()
    }

    public put(record: GameTeam): GameTeam {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO "game_team" ("gameId", "teamId", "createdAt", "updatedAt")
            VALUES (@gameId, @teamId, @createdAt, @updatedAt)
            ON CONFLICT ("gameId", "teamId") DO UPDATE SET
                "updatedAt" = excluded."updatedAt"
            RETURNING *
        `).get({
            gameId: record.gameId,
            teamId: record.teamId,
            createdAt: record.createdAt ?? now,
            updatedAt: now
        }) as GameTeam
        return row
    }

}


export {
    GameTeamRepository
}
