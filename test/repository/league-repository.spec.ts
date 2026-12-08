import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { LeagueRepository } from "../../src/repository/league-repository.js"
import type { League } from "../../src/repository/dtos.js"

import type { PitchEnvironmentTarget } from "baseball-sim-engine"


describe("LeagueRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: LeagueRepository

    function createLeague(): League {
        return {
            rank: 1,
            name: "Test League",
            baseDiamondReward: "1000000000000000000"
        }
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<LeagueRepository>("LeagueRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when a league does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates a league", () => {
        const league = repository.put(createLeague())

        assert.ok(league._id)
        assert.equal(league.rank, 1)
        assert.equal(league.name, "Test League")
        assert.equal(league.baseDiamondReward, "1000000000000000000")
        assert.equal(league.pitchEnvironmentTarget, null)
        assert.ok(league.dateCreated)
        assert.ok(league.lastUpdated)
    })

    it("retrieves a saved league", () => {
        const league = repository.put(createLeague())

        assert.deepEqual(repository.get(league._id!), league)
    })

    it("preserves an explicitly assigned id", () => {
        const league = repository.put({
            ...createLeague(),
            _id: "league-1"
        })

        assert.equal(league._id, "league-1")
        assert.deepEqual(repository.get("league-1"), league)
    })

    it("generates unique ids for new leagues", () => {
        const first = repository.put({
            name: "First League",
            rank: 1
        })

        const second = repository.put({
            name: "Second League",
            rank: 2
        })

        assert.ok(first._id)
        assert.ok(second._id)
        assert.notEqual(first._id, second._id)
    })

    it("supports nullable fields", () => {
        const league = repository.put({})

        assert.ok(league._id)
        assert.equal(league.rank, null)
        assert.equal(league.name, null)
        assert.equal(league.baseDiamondReward, null)
        assert.equal(league.pitchEnvironmentTarget, null)

        assert.deepEqual(repository.get(league._id!), league)
    })

    it("supports multiple leagues with null ranks", () => {
        const first = repository.put({
            name: "First League"
        })

        const second = repository.put({
            name: "Second League"
        })

        assert.equal(first.rank, null)
        assert.equal(second.rank, null)
        assert.notEqual(first._id, second._id)
        assert.equal(repository.list().length, 2)
    })

    it("updates an existing league", () => {
        const league = repository.put(createLeague())

        league.name = "Updated League"
        league.rank = 2
        league.baseDiamondReward = "2000000000000000000"

        const updated = repository.put(league)

        assert.equal(updated._id, league._id)
        assert.equal(updated.name, "Updated League")
        assert.equal(updated.rank, 2)
        assert.equal(updated.baseDiamondReward, "2000000000000000000")
        assert.deepEqual(repository.get(league._id!), updated)
    })

    it("does not create duplicate leagues when updating", () => {
        const league = repository.put(createLeague())

        league.name = "Updated League"

        repository.put(league)

        assert.equal(repository.list().length, 1)
    })

    it("does not modify unrelated leagues when updating", () => {
        const first = repository.put({
            rank: 1,
            name: "First League"
        })

        const second = repository.put({
            rank: 2,
            name: "Second League"
        })

        first.name = "Updated League"

        repository.put(first)

        assert.deepEqual(repository.get(second._id!), second)
    })

    it("clears nullable fields when updating", () => {
        const league = repository.put(createLeague())

        league.rank = null
        league.name = null
        league.baseDiamondReward = null

        const updated = repository.put(league)

        assert.equal(updated.rank, null)
        assert.equal(updated.name, null)
        assert.equal(updated.baseDiamondReward, null)
    })

    it("preserves large diamond rewards without losing precision", () => {
        const reward = "123456789012345678901234567890"

        const league = repository.put({
            ...createLeague(),
            baseDiamondReward: reward
        })

        assert.equal(league.baseDiamondReward, reward)
        assert.equal(repository.get(league._id!)?.baseDiamondReward, reward)
    })

    it("serializes and deserializes the pitch environment target", () => {
        const target = {
            season: 2025,
            tuning: {}
        } as PitchEnvironmentTarget

        const league = repository.put({
            ...createLeague(),
            pitchEnvironmentTarget: target
        })

        assert.deepEqual(league.pitchEnvironmentTarget, target)
        assert.deepEqual(
            repository.get(league._id!)?.pitchEnvironmentTarget,
            target
        )
    })

    it("updates the pitch environment target", () => {
        const league = repository.put({
            ...createLeague(),
            pitchEnvironmentTarget: {
                season: 2025,
                tuning: {}
            } as PitchEnvironmentTarget
        })

        league.pitchEnvironmentTarget = {
            season: 2026,
            tuning: {}
        } as PitchEnvironmentTarget

        repository.put(league)

        assert.deepEqual(
            repository.get(league._id!)?.pitchEnvironmentTarget,
            league.pitchEnvironmentTarget
        )
    })

    it("clears the pitch environment target", () => {
        const league = repository.put({
            ...createLeague(),
            pitchEnvironmentTarget: {
                season: 2025,
                tuning: {}
            } as PitchEnvironmentTarget
        })

        league.pitchEnvironmentTarget = null

        const updated = repository.put(league)

        assert.equal(updated.pitchEnvironmentTarget, null)
        assert.equal(
            repository.get(league._id!)?.pitchEnvironmentTarget,
            null
        )
    })

    it("preserves the original creation date when updating", () => {
        const league = repository.put({
            ...createLeague(),
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        league.dateCreated = "2026-01-01T00:00:00.000Z"
        league.name = "Updated League"

        const updated = repository.put(league)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const league = repository.put(createLeague())

        schemaService.getDatabase().prepare(`
            UPDATE league
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", league._id)

        league.name = "Updated League"

        const updated = repository.put(league)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("retrieves a league by rank", () => {
        repository.put({
            rank: 1,
            name: "First League"
        })

        const league = repository.put({
            rank: 2,
            name: "Second League"
        })

        assert.deepEqual(repository.getByRank(2), league)
    })

    it("returns undefined when a rank does not exist", () => {
        repository.put(createLeague())

        assert.equal(repository.getByRank(99), undefined)
    })

    it("supports a rank of zero", () => {
        const league = repository.put({
            rank: 0,
            name: "Zero Rank League"
        })

        assert.equal(league.rank, 0)
        assert.deepEqual(repository.getByRank(0), league)
    })

    it("retrieves a league by its updated rank", () => {
        const league = repository.put(createLeague())

        league.rank = 2

        const updated = repository.put(league)

        assert.equal(repository.getByRank(1), undefined)
        assert.deepEqual(repository.getByRank(2), updated)
    })

    it("rejects duplicate non-null ranks", () => {
        repository.put({
            rank: 1,
            name: "First League"
        })

        assert.throws(() => {
            repository.put({
                rank: 1,
                name: "Second League"
            })
        }, /UNIQUE constraint failed/)

        assert.equal(repository.list().length, 1)
    })

    it("rejects updating a league to an existing rank", () => {
        const first = repository.put({
            rank: 1,
            name: "First League"
        })

        const second = repository.put({
            rank: 2,
            name: "Second League"
        })

        assert.throws(() => {
            repository.put({
                ...second,
                rank: 1
            })
        }, /UNIQUE constraint failed/)

        assert.deepEqual(repository.getByRank(1), first)
        assert.deepEqual(repository.getByRank(2), second)
    })

    it("allows a previously assigned rank to be reused", () => {
        const first = repository.put({
            rank: 1,
            name: "First League"
        })

        first.rank = null

        repository.put(first)

        const second = repository.put({
            rank: 1,
            name: "Second League"
        })

        assert.deepEqual(repository.getByRank(1), second)
        assert.equal(repository.get(first._id!)?.rank, null)
    })

    it("lists all leagues", () => {
        const first = repository.put({
            rank: 1,
            name: "First League"
        })

        const second = repository.put({
            rank: 2,
            name: "Second League"
        })

        const third = repository.put({
            rank: 3,
            name: "Third League"
        })

        const leagues = repository.list()

        assert.equal(leagues.length, 3)

        assert.deepEqual(
            leagues.map(league => league._id).sort(),
            [first._id, second._id, third._id].sort()
        )
    })

    it("returns an empty collection when no leagues exist", () => {
        assert.deepEqual(repository.list(), [])
    })

    it("lists leagues by rank ascending", () => {
        const third = repository.put({
            rank: 3,
            name: "Third League"
        })

        const first = repository.put({
            rank: 1,
            name: "First League"
        })

        const second = repository.put({
            rank: 2,
            name: "Second League"
        })

        assert.deepEqual(repository.listByRankAsc(), [
            first,
            second,
            third
        ])
    })

    it("sorts ranks numerically rather than alphabetically", () => {
        repository.put({
            rank: 10,
            name: "Tenth League"
        })

        repository.put({
            rank: 2,
            name: "Second League"
        })

        repository.put({
            rank: 1,
            name: "First League"
        })

        assert.deepEqual(
            repository.listByRankAsc().map(league => league.rank),
            [1, 2, 10]
        )
    })

    it("includes leagues with null ranks when listing by rank", () => {
        const ranked = repository.put({
            rank: 1,
            name: "Ranked League"
        })

        const unranked = repository.put({
            name: "Unranked League"
        })

        assert.deepEqual(repository.listByRankAsc(), [
            unranked,
            ranked
        ])
    })

    it("returns an empty collection when listing an empty table by rank", () => {
        assert.deepEqual(repository.listByRankAsc(), [])
    })

    it("commits a league created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put({
                ...createLeague(),
                _id: "league-1"
            })
        })

        assert.ok(repository.get("league-1"))
    })

    it("rolls back a league created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...createLeague(),
                    _id: "league-1"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.get("league-1"), undefined)
    })

    it("rolls back changes to an existing league", () => {
        const original = repository.put(createLeague())

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...original,
                    name: "Updated League",
                    rank: 2
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(original._id!), original)
    })

    it("rolls back earlier inserts when a duplicate rank causes a transaction to fail", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    rank: 1,
                    name: "First League"
                })

                repository.put({
                    rank: 1,
                    name: "Second League"
                })
            })
        }, /UNIQUE constraint failed/)

        assert.deepEqual(repository.list(), [])
    })

})