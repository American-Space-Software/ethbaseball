import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { GameTeamRepository } from "../../src/repository/game-team-repository.js"
import type { GameTeam } from "../../src/repository/dtos.js"


describe("GameTeamRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: GameTeamRepository

    function createGame(_id: string): void {
        schemaService.getDatabase().prepare(`
            INSERT INTO game (
                _id,
                playIndex,
                seasonId,
                leagueId
            )
            VALUES (?, ?, ?, ?)
        `).run(_id, 0, "season-1", "league-1")
    }

    function createTeam(_id: string): void {
        schemaService.getDatabase().prepare(`
            INSERT INTO team (
                _id,
                longTermRating,
                seasonRating,
                developmentStrategy,
                colors
            )
            VALUES (?, ?, ?, ?, ?)
        `).run(
            _id,
            JSON.stringify({ rating: 1500 }),
            JSON.stringify({ rating: 1500 }),
            JSON.stringify({}),
            JSON.stringify({
                color1: "#000000",
                color2: "#ffffff"
            })
        )
    }

    function getGameTeam(gameId: string, teamId: string): GameTeam | undefined {
        return schemaService.getDatabase().prepare(`
            SELECT *
            FROM game_team
            WHERE gameId = ?
            AND teamId = ?
        `).get(gameId, teamId) as GameTeam | undefined
    }

    function getCount(): number {
        const row = schemaService.getDatabase().prepare(`
            SELECT COUNT(*) AS count
            FROM game_team
        `).get() as { count: number }

        return row.count
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<GameTeamRepository>("GameTeamRepository")

        const database = schemaService.getDatabase()

        database.prepare(`
            INSERT INTO season (_id, startDate)
            VALUES (?, ?)
        `).run("season-1", "2026-01-01")

        database.prepare(`
            INSERT INTO league (_id)
            VALUES (?)
        `).run("league-1")

        createGame("game-1")
        createTeam("team-1")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("creates a game team association", () => {
        const gameTeam = repository.put({
            gameId: "game-1",
            teamId: "team-1"
        })

        assert.equal(gameTeam.gameId, "game-1")
        assert.equal(gameTeam.teamId, "team-1")
        assert.ok(gameTeam.createdAt)
        assert.ok(gameTeam.updatedAt)
    })

    it("persists a game team association", () => {
        const gameTeam = repository.put({
            gameId: "game-1",
            teamId: "team-1"
        })

        assert.deepEqual(getGameTeam("game-1", "team-1"), gameTeam)
    })

    it("supports multiple teams belonging to the same game", () => {
        createTeam("team-2")

        const first = repository.put({
            gameId: "game-1",
            teamId: "team-1"
        })

        const second = repository.put({
            gameId: "game-1",
            teamId: "team-2"
        })

        assert.deepEqual(getGameTeam("game-1", "team-1"), first)
        assert.deepEqual(getGameTeam("game-1", "team-2"), second)
        assert.equal(getCount(), 2)
    })

    it("supports the same team belonging to multiple games", () => {
        createGame("game-2")

        const first = repository.put({
            gameId: "game-1",
            teamId: "team-1"
        })

        const second = repository.put({
            gameId: "game-2",
            teamId: "team-1"
        })

        assert.deepEqual(getGameTeam("game-1", "team-1"), first)
        assert.deepEqual(getGameTeam("game-2", "team-1"), second)
        assert.equal(getCount(), 2)
    })

    it("does not create duplicate game team associations", () => {
        repository.put({
            gameId: "game-1",
            teamId: "team-1"
        })

        repository.put({
            gameId: "game-1",
            teamId: "team-1"
        })

        assert.equal(getCount(), 1)
    })

    it("preserves an explicitly assigned creation timestamp", () => {
        const gameTeam = repository.put({
            gameId: "game-1",
            teamId: "team-1",
            createdAt: "2025-01-01T00:00:00.000Z"
        })

        assert.equal(gameTeam.createdAt, "2025-01-01T00:00:00.000Z")
    })

    it("preserves the original creation timestamp when updating", () => {
        repository.put({
            gameId: "game-1",
            teamId: "team-1",
            createdAt: "2025-01-01T00:00:00.000Z"
        })

        const updated = repository.put({
            gameId: "game-1",
            teamId: "team-1",
            createdAt: "2026-01-01T00:00:00.000Z"
        })

        assert.equal(updated.createdAt, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        repository.put({
            gameId: "game-1",
            teamId: "team-1"
        })

        schemaService.getDatabase().prepare(`
            UPDATE game_team
            SET updatedAt = ?
            WHERE gameId = ?
            AND teamId = ?
        `).run(
            "2025-01-01T00:00:00.000Z",
            "game-1",
            "team-1"
        )

        const updated = repository.put({
            gameId: "game-1",
            teamId: "team-1"
        })

        assert.ok(updated.updatedAt)
        assert.ok(updated.updatedAt > "2025-01-01T00:00:00.000Z")
    })

    it("rejects an association with a nonexistent game", () => {
        assert.throws(() => {
            repository.put({
                gameId: "missing",
                teamId: "team-1"
            })
        }, /FOREIGN KEY constraint failed/)

        assert.equal(getCount(), 0)
    })

    it("rejects an association with a nonexistent team", () => {
        assert.throws(() => {
            repository.put({
                gameId: "game-1",
                teamId: "missing"
            })
        }, /FOREIGN KEY constraint failed/)

        assert.equal(getCount(), 0)
    })

    it("removes the association when its game is deleted", () => {
        repository.put({
            gameId: "game-1",
            teamId: "team-1"
        })

        schemaService.getDatabase().prepare(`
            DELETE FROM game
            WHERE _id = ?
        `).run("game-1")

        assert.equal(getCount(), 0)
    })

    it("removes the association when its team is deleted", () => {
        repository.put({
            gameId: "game-1",
            teamId: "team-1"
        })

        schemaService.getDatabase().prepare(`
            DELETE FROM team
            WHERE _id = ?
        `).run("team-1")

        assert.equal(getCount(), 0)
    })

    it("commits an association created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put({
                gameId: "game-1",
                teamId: "team-1"
            })
        })

        assert.ok(getGameTeam("game-1", "team-1"))
    })

    it("rolls back an association created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    gameId: "game-1",
                    teamId: "team-1"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(getCount(), 0)
    })

    it("rolls back changes to an existing association", () => {
        repository.put({
            gameId: "game-1",
            teamId: "team-1"
        })

        schemaService.getDatabase().prepare(`
            UPDATE game_team
            SET updatedAt = ?
            WHERE gameId = ?
            AND teamId = ?
        `).run(
            "2025-01-01T00:00:00.000Z",
            "game-1",
            "team-1"
        )

        const original = getGameTeam("game-1", "team-1")

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    gameId: "game-1",
                    teamId: "team-1"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(getGameTeam("game-1", "team-1"), original)
    })

})