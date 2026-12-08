import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { GamePlayerRepository } from "../../src/repository/game-player-repository.js"
import type { GamePlayer } from "../../src/repository/dtos.js"


describe("GamePlayerRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: GamePlayerRepository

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

    function createPlayer(_id: string): void {
        schemaService.getDatabase().prepare(`
            INSERT INTO player (
                _id,
                firstName,
                lastName,
                primaryPosition,
                zodiacSign,
                personalityType,
                pitchingProfile,
                hittingProfile,
                throws,
                hits,
                isRetired,
                age,
                stamina,
                overallRating,
                pitchRatings,
                hittingRatings,
                potentialOverallRating,
                potentialPitchRatings,
                potentialHittingRatings
            )
            VALUES (
                @_id,
                @firstName,
                @lastName,
                @primaryPosition,
                @zodiacSign,
                @personalityType,
                @pitchingProfile,
                @hittingProfile,
                @throws,
                @hits,
                @isRetired,
                @age,
                @stamina,
                @overallRating,
                @pitchRatings,
                @hittingRatings,
                @potentialOverallRating,
                @potentialPitchRatings,
                @potentialHittingRatings
            )
        `).run({
            _id: _id,
            firstName: "Test",
            lastName: "Player",
            primaryPosition: "P",
            zodiacSign: "Taurus",
            personalityType: "Test",
            pitchingProfile: JSON.stringify({}),
            hittingProfile: JSON.stringify({}),
            throws: "R",
            hits: "R",
            isRetired: 0,
            age: 25,
            stamina: 100,
            overallRating: 50,
            pitchRatings: JSON.stringify({}),
            hittingRatings: JSON.stringify({}),
            potentialOverallRating: 60,
            potentialPitchRatings: JSON.stringify({}),
            potentialHittingRatings: JSON.stringify({})
        })
    }

    function getGamePlayer(gameId: string, playerId: string): GamePlayer | undefined {
        return schemaService.getDatabase().prepare(`
            SELECT *
            FROM game_player
            WHERE gameId = ?
            AND playerId = ?
        `).get(gameId, playerId) as GamePlayer | undefined
    }

    function getCount(): number {
        const row = schemaService.getDatabase().prepare(`
            SELECT COUNT(*) AS count
            FROM game_player
        `).get() as { count: number }

        return row.count
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<GamePlayerRepository>("GamePlayerRepository")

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
        createPlayer("player-1")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("creates a game player association", () => {
        const gamePlayer = repository.put({
            gameId: "game-1",
            playerId: "player-1"
        })

        assert.equal(gamePlayer.gameId, "game-1")
        assert.equal(gamePlayer.playerId, "player-1")
        assert.ok(gamePlayer.createdAt)
        assert.ok(gamePlayer.updatedAt)
    })

    it("persists a game player association", () => {
        const gamePlayer = repository.put({
            gameId: "game-1",
            playerId: "player-1"
        })

        assert.deepEqual(getGamePlayer("game-1", "player-1"), gamePlayer)
    })

    it("supports multiple players belonging to the same game", () => {
        createPlayer("player-2")

        const first = repository.put({
            gameId: "game-1",
            playerId: "player-1"
        })

        const second = repository.put({
            gameId: "game-1",
            playerId: "player-2"
        })

        assert.deepEqual(getGamePlayer("game-1", "player-1"), first)
        assert.deepEqual(getGamePlayer("game-1", "player-2"), second)
        assert.equal(getCount(), 2)
    })

    it("supports the same player belonging to multiple games", () => {
        createGame("game-2")

        const first = repository.put({
            gameId: "game-1",
            playerId: "player-1"
        })

        const second = repository.put({
            gameId: "game-2",
            playerId: "player-1"
        })

        assert.deepEqual(getGamePlayer("game-1", "player-1"), first)
        assert.deepEqual(getGamePlayer("game-2", "player-1"), second)
        assert.equal(getCount(), 2)
    })

    it("does not create duplicate game player associations", () => {
        repository.put({
            gameId: "game-1",
            playerId: "player-1"
        })

        repository.put({
            gameId: "game-1",
            playerId: "player-1"
        })

        assert.equal(getCount(), 1)
    })

    it("preserves an explicitly assigned creation timestamp", () => {
        const gamePlayer = repository.put({
            gameId: "game-1",
            playerId: "player-1",
            createdAt: "2025-01-01T00:00:00.000Z"
        })

        assert.equal(gamePlayer.createdAt, "2025-01-01T00:00:00.000Z")
    })

    it("preserves the original creation timestamp when updating", () => {
        repository.put({
            gameId: "game-1",
            playerId: "player-1",
            createdAt: "2025-01-01T00:00:00.000Z"
        })

        const updated = repository.put({
            gameId: "game-1",
            playerId: "player-1",
            createdAt: "2026-01-01T00:00:00.000Z"
        })

        assert.equal(updated.createdAt, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        repository.put({
            gameId: "game-1",
            playerId: "player-1"
        })

        schemaService.getDatabase().prepare(`
            UPDATE game_player
            SET updatedAt = ?
            WHERE gameId = ?
            AND playerId = ?
        `).run(
            "2025-01-01T00:00:00.000Z",
            "game-1",
            "player-1"
        )

        const updated = repository.put({
            gameId: "game-1",
            playerId: "player-1"
        })

        assert.ok(updated.updatedAt)
        assert.ok(updated.updatedAt > "2025-01-01T00:00:00.000Z")
    })

    it("inserts multiple game player associations", () => {
        createPlayer("player-2")
        createPlayer("player-3")

        repository.insertAll([
            {
                gameId: "game-1",
                playerId: "player-1"
            },
            {
                gameId: "game-1",
                playerId: "player-2"
            },
            {
                gameId: "game-1",
                playerId: "player-3"
            }
        ])

        assert.equal(getCount(), 3)
        assert.ok(getGamePlayer("game-1", "player-1"))
        assert.ok(getGamePlayer("game-1", "player-2"))
        assert.ok(getGamePlayer("game-1", "player-3"))
    })

    it("assigns timestamps when inserting multiple associations", () => {
        createPlayer("player-2")

        repository.insertAll([
            {
                gameId: "game-1",
                playerId: "player-1"
            },
            {
                gameId: "game-1",
                playerId: "player-2"
            }
        ])

        const first = getGamePlayer("game-1", "player-1")
        const second = getGamePlayer("game-1", "player-2")

        assert.ok(first?.createdAt)
        assert.ok(first?.updatedAt)
        assert.ok(second?.createdAt)
        assert.ok(second?.updatedAt)

        assert.equal(first.createdAt, second.createdAt)
        assert.equal(first.updatedAt, second.updatedAt)
    })

    it("supports associations across multiple games when inserting a batch", () => {
        createGame("game-2")
        createPlayer("player-2")

        repository.insertAll([
            {
                gameId: "game-1",
                playerId: "player-1"
            },
            {
                gameId: "game-2",
                playerId: "player-1"
            },
            {
                gameId: "game-2",
                playerId: "player-2"
            }
        ])

        assert.equal(getCount(), 3)
        assert.ok(getGamePlayer("game-1", "player-1"))
        assert.ok(getGamePlayer("game-2", "player-1"))
        assert.ok(getGamePlayer("game-2", "player-2"))
    })

    it("does not create duplicate associations when inserting a batch", () => {
        repository.insertAll([
            {
                gameId: "game-1",
                playerId: "player-1"
            },
            {
                gameId: "game-1",
                playerId: "player-1"
            }
        ])

        assert.equal(getCount(), 1)
    })

    it("preserves existing associations when inserting a batch", () => {
        createPlayer("player-2")

        repository.put({
            gameId: "game-1",
            playerId: "player-1",
            createdAt: "2025-01-01T00:00:00.000Z"
        })

        schemaService.getDatabase().prepare(`
            UPDATE game_player
            SET updatedAt = ?
            WHERE gameId = ?
            AND playerId = ?
        `).run(
            "2025-01-01T00:00:00.000Z",
            "game-1",
            "player-1"
        )

        const original = getGamePlayer("game-1", "player-1")

        repository.insertAll([
            {
                gameId: "game-1",
                playerId: "player-1"
            },
            {
                gameId: "game-1",
                playerId: "player-2"
            }
        ])

        assert.equal(getCount(), 2)
        assert.deepEqual(getGamePlayer("game-1", "player-1"), original)
        assert.ok(getGamePlayer("game-1", "player-2"))
    })

    it("accepts an empty collection of associations", () => {
        repository.insertAll([])

        assert.equal(getCount(), 0)
    })

    it("rejects an association with a nonexistent game", () => {
        assert.throws(() => {
            repository.put({
                gameId: "missing",
                playerId: "player-1"
            })
        }, /FOREIGN KEY constraint failed/)

        assert.equal(getCount(), 0)
    })

    it("rejects an association with a nonexistent player", () => {
        assert.throws(() => {
            repository.put({
                gameId: "game-1",
                playerId: "missing"
            })
        }, /FOREIGN KEY constraint failed/)

        assert.equal(getCount(), 0)
    })

    it("rolls back an entire batch when a player does not exist", () => {
        assert.throws(() => {
            repository.insertAll([
                {
                    gameId: "game-1",
                    playerId: "player-1"
                },
                {
                    gameId: "game-1",
                    playerId: "missing"
                }
            ])
        }, /FOREIGN KEY constraint failed/)

        assert.equal(getCount(), 0)
    })

    it("rolls back an entire batch when a game does not exist", () => {
        assert.throws(() => {
            repository.insertAll([
                {
                    gameId: "game-1",
                    playerId: "player-1"
                },
                {
                    gameId: "missing",
                    playerId: "player-1"
                }
            ])
        }, /FOREIGN KEY constraint failed/)

        assert.equal(getCount(), 0)
    })

    it("removes associations when their game is deleted", () => {
        createPlayer("player-2")

        repository.insertAll([
            {
                gameId: "game-1",
                playerId: "player-1"
            },
            {
                gameId: "game-1",
                playerId: "player-2"
            }
        ])

        schemaService.getDatabase().prepare(`
            DELETE FROM game
            WHERE _id = ?
        `).run("game-1")

        assert.equal(getCount(), 0)
    })

    it("removes associations when their player is deleted", () => {
        createGame("game-2")

        repository.insertAll([
            {
                gameId: "game-1",
                playerId: "player-1"
            },
            {
                gameId: "game-2",
                playerId: "player-1"
            }
        ])

        schemaService.getDatabase().prepare(`
            DELETE FROM player
            WHERE _id = ?
        `).run("player-1")

        assert.equal(getCount(), 0)
    })

    it("commits an association created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put({
                gameId: "game-1",
                playerId: "player-1"
            })
        })

        assert.ok(getGamePlayer("game-1", "player-1"))
    })

    it("rolls back an association created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    gameId: "game-1",
                    playerId: "player-1"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(getCount(), 0)
    })

    it("rolls back changes to an existing association", () => {
        repository.put({
            gameId: "game-1",
            playerId: "player-1"
        })

        schemaService.getDatabase().prepare(`
            UPDATE game_player
            SET updatedAt = ?
            WHERE gameId = ?
            AND playerId = ?
        `).run(
            "2025-01-01T00:00:00.000Z",
            "game-1",
            "player-1"
        )

        const original = getGamePlayer("game-1", "player-1")

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    gameId: "game-1",
                    playerId: "player-1"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(getGamePlayer("game-1", "player-1"), original)
    })

    it("commits a batch inserted inside a successful transaction", () => {
        createPlayer("player-2")

        schemaService.transaction(() => {
            repository.insertAll([
                {
                    gameId: "game-1",
                    playerId: "player-1"
                },
                {
                    gameId: "game-1",
                    playerId: "player-2"
                }
            ])
        })

        assert.equal(getCount(), 2)
    })

    it("rolls back a batch inserted inside a failed transaction", () => {
        createPlayer("player-2")

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.insertAll([
                    {
                        gameId: "game-1",
                        playerId: "player-1"
                    },
                    {
                        gameId: "game-1",
                        playerId: "player-2"
                    }
                ])

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(getCount(), 0)
    })

})