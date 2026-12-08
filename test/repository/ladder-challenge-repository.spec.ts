import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { LadderChallengeRepository } from "../../src/repository/ladder-challenge-repository.js"
import type { LadderChallenge, Team } from "../../src/repository/dtos.js"



describe("LadderChallengeRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: LadderChallengeRepository

    const fromTeam = { _id: "team-1" } as Team
    const toTeam = { _id: "team-2" } as Team
    const otherTeam = { _id: "team-3" } as Team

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

    function createChallenge(): LadderChallenge {
        return {
            fromId: "team-1",
            toId: "team-2"
        }
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<LadderChallengeRepository>("LadderChallengeRepository")

        const database = schemaService.getDatabase()

        database.prepare(`
            INSERT INTO season (_id, startDate)
            VALUES (?, ?)
        `).run("season-1", "2025-01-01")

        database.prepare(`
            INSERT INTO league (_id)
            VALUES (?)
        `).run("league-1")

        createTeam("team-1")
        createTeam("team-2")
        createTeam("team-3")

        createGame("game-1")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when a challenge does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates a ladder challenge", () => {
        const challenge = repository.put(createChallenge())

        assert.ok(challenge._id)
        assert.equal(challenge.fromId, "team-1")
        assert.equal(challenge.toId, "team-2")
        assert.equal(challenge.gameId, null)
        assert.ok(challenge.dateCreated)
        assert.ok(challenge.lastUpdated)
    })

    it("retrieves a saved ladder challenge", () => {
        const challenge = repository.put(createChallenge())

        assert.deepEqual(repository.get(challenge._id!), challenge)
    })

    it("generates unique ids for new challenges", () => {
        const first = repository.put(createChallenge())
        const second = repository.put(createChallenge())

        assert.ok(first._id)
        assert.ok(second._id)
        assert.notEqual(first._id, second._id)
    })

    it("preserves an explicitly assigned id", () => {
        const challenge = repository.put({
            _id: "challenge-1",
            fromId: "team-1",
            toId: "team-2"
        })

        assert.equal(challenge._id, "challenge-1")
        assert.deepEqual(repository.get("challenge-1"), challenge)
    })

    it("supports a challenge without a receiving team", () => {
        const challenge = repository.put({
            fromId: "team-1"
        })

        assert.equal(challenge.fromId, "team-1")
        assert.equal(challenge.toId, null)
        assert.equal(challenge.gameId, null)

        assert.deepEqual(repository.get(challenge._id!), challenge)
    })

    it("supports a challenge without an associated game", () => {
        const challenge = repository.put(createChallenge())

        assert.equal(challenge.gameId, null)
    })

    it("updates the sending team", () => {
        const challenge = repository.put(createChallenge())

        challenge.fromId = "team-3"

        const updated = repository.put(challenge)

        assert.equal(updated.fromId, "team-3")
        assert.deepEqual(repository.get(challenge._id!), updated)
    })

    it("updates the receiving team", () => {
        const challenge = repository.put(createChallenge())

        challenge.toId = "team-3"

        const updated = repository.put(challenge)

        assert.equal(updated.toId, "team-3")
        assert.deepEqual(repository.get(challenge._id!), updated)
    })

    it("assigns a receiving team to an open challenge", () => {
        const challenge = repository.put({
            fromId: "team-1"
        })

        challenge.toId = "team-2"

        const updated = repository.put(challenge)

        assert.equal(updated.toId, "team-2")
    })

    it("clears the receiving team", () => {
        const challenge = repository.put(createChallenge())

        challenge.toId = null

        const updated = repository.put(challenge)

        assert.equal(updated.toId, null)
    })

    it("associates a challenge with a game", () => {
        const challenge = repository.put(createChallenge())

        challenge.gameId = "game-1"

        const updated = repository.put(challenge)

        assert.equal(updated.gameId, "game-1")
        assert.deepEqual(repository.get(challenge._id!), updated)
    })

    it("clears a challenge's game association", () => {
        const challenge = repository.put({
            ...createChallenge(),
            gameId: "game-1"
        })

        challenge.gameId = null

        const updated = repository.put(challenge)

        assert.equal(updated.gameId, null)
    })

    it("preserves the original creation date when updating", () => {
        const challenge = repository.put({
            ...createChallenge(),
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        challenge.dateCreated = "2026-01-01T00:00:00.000Z"
        challenge.gameId = "game-1"

        const updated = repository.put(challenge)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const challenge = repository.put(createChallenge())

        schemaService.getDatabase().prepare(`
            UPDATE ladder_challenge
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", challenge._id)

        challenge.gameId = "game-1"

        const updated = repository.put(challenge)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("retrieves challenges sent by a team", () => {
        const first = repository.put({
            fromId: "team-1",
            toId: "team-2"
        })

        const second = repository.put({
            fromId: "team-1",
            toId: "team-3"
        })

        repository.put({
            fromId: "team-2",
            toId: "team-3"
        })

        const result = repository.getSentByTeam(fromTeam)

        assert.equal(result.length, 2)

        assert.deepEqual(
            result.map(challenge => challenge._id).sort(),
            [first._id, second._id].sort()
        )
    })

    it("includes sent challenges without a receiving team", () => {
        const challenge = repository.put({
            fromId: "team-1"
        })

        assert.deepEqual(repository.getSentByTeam(fromTeam), [challenge])
    })

    it("excludes received challenges from sent results", () => {
        repository.put({
            fromId: "team-2",
            toId: "team-1"
        })

        assert.deepEqual(repository.getSentByTeam(fromTeam), [])
    })

    it("excludes challenges associated with a game from sent results", () => {
        const open = repository.put(createChallenge())

        repository.put({
            ...createChallenge(),
            gameId: "game-1"
        })

        assert.deepEqual(repository.getSentByTeam(fromTeam), [open])
    })

    it("returns an empty collection when a team has not sent any challenges", () => {
        repository.put(createChallenge())

        assert.deepEqual(repository.getSentByTeam(otherTeam), [])
    })

    it("retrieves challenges received by a team", () => {
        const first = repository.put({
            fromId: "team-1",
            toId: "team-2"
        })

        const second = repository.put({
            fromId: "team-3",
            toId: "team-2"
        })

        repository.put({
            fromId: "team-1",
            toId: "team-3"
        })

        const result = repository.getReceivedByTeam(toTeam)

        assert.equal(result.length, 2)

        assert.deepEqual(
            result.map(challenge => challenge._id).sort(),
            [first._id, second._id].sort()
        )
    })

    it("excludes sent challenges from received results", () => {
        repository.put({
            fromId: "team-2",
            toId: "team-1"
        })

        assert.deepEqual(repository.getReceivedByTeam(toTeam), [])
    })

    it("excludes challenges without a receiving team from received results", () => {
        repository.put({
            fromId: "team-1"
        })

        assert.deepEqual(repository.getReceivedByTeam(toTeam), [])
    })

    it("excludes challenges associated with a game from received results", () => {
        const open = repository.put(createChallenge())

        repository.put({
            ...createChallenge(),
            gameId: "game-1"
        })

        assert.deepEqual(repository.getReceivedByTeam(toTeam), [open])
    })

    it("returns an empty collection when a team has not received any challenges", () => {
        repository.put(createChallenge())

        assert.deepEqual(repository.getReceivedByTeam(otherTeam), [])
    })

    it("removes a challenge from sent and received results when a game is assigned", () => {
        const challenge = repository.put(createChallenge())

        assert.deepEqual(repository.getSentByTeam(fromTeam), [challenge])
        assert.deepEqual(repository.getReceivedByTeam(toTeam), [challenge])

        challenge.gameId = "game-1"

        repository.put(challenge)

        assert.deepEqual(repository.getSentByTeam(fromTeam), [])
        assert.deepEqual(repository.getReceivedByTeam(toTeam), [])
    })

    it("includes a challenge in sent and received results when its game is cleared", () => {
        const challenge = repository.put({
            ...createChallenge(),
            gameId: "game-1"
        })

        assert.deepEqual(repository.getSentByTeam(fromTeam), [])
        assert.deepEqual(repository.getReceivedByTeam(toTeam), [])

        challenge.gameId = null

        const updated = repository.put(challenge)

        assert.deepEqual(repository.getSentByTeam(fromTeam), [updated])
        assert.deepEqual(repository.getReceivedByTeam(toTeam), [updated])
    })

    it("rejects a nonexistent sending team", () => {
        assert.throws(() => {
            repository.put({
                fromId: "missing",
                toId: "team-2"
            })
        }, /FOREIGN KEY constraint failed/)
    })

    it("rejects a nonexistent receiving team", () => {
        assert.throws(() => {
            repository.put({
                fromId: "team-1",
                toId: "missing"
            })
        }, /FOREIGN KEY constraint failed/)
    })

    it("rejects a nonexistent game", () => {
        assert.throws(() => {
            repository.put({
                ...createChallenge(),
                gameId: "missing"
            })
        }, /FOREIGN KEY constraint failed/)
    })

    it("rejects a null sending team", () => {
        assert.throws(() => {
            repository.put({
                fromId: null as unknown as string,
                toId: "team-2"
            })
        }, /NOT NULL constraint failed/)
    })

    it("commits a challenge created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put({
                ...createChallenge(),
                _id: "challenge-1"
            })
        })

        assert.ok(repository.get("challenge-1"))
    })

    it("rolls back a challenge created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...createChallenge(),
                    _id: "challenge-1"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.get("challenge-1"), undefined)
    })

    it("rolls back changes to an existing challenge", () => {
        const original = repository.put(createChallenge())

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...original,
                    gameId: "game-1"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(original._id!), original)
    })

})