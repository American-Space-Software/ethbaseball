import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { StadiumRepository } from "../../src/repository/stadium-repository.js"
import type { Stadium } from "../../src/repository/dtos.js"


describe("StadiumRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: StadiumRepository

    function createStadium(_id: string = "stadium-1"): Stadium {
        return {
            _id: _id,
            name: "Test Stadium",
            capacity: 40000
        }
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<StadiumRepository>("StadiumRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when a stadium does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates and retrieves a stadium", () => {
        const stadium = repository.put(createStadium())

        assert.equal(stadium._id, "stadium-1")
        assert.equal(stadium.name, "Test Stadium")
        assert.equal(stadium.capacity, 40000)
        assert.ok(stadium.dateCreated)
        assert.ok(stadium.lastUpdated)

        assert.deepEqual(repository.get(stadium._id), stadium)
    })

    it("supports nullable fields", () => {
        const stadium = repository.put(createStadium())

        assert.equal(stadium.ownerId, null)
        assert.equal(stadium.transactionHash, null)
    })

    it("persists owner and transaction information", () => {
        const stadium = repository.put({
            ...createStadium(),
            ownerId: "owner-1",
            transactionHash: "transaction-1"
        })

        assert.equal(stadium.ownerId, "owner-1")
        assert.equal(stadium.transactionHash, "transaction-1")

        assert.deepEqual(repository.get(stadium._id), stadium)
    })

    it("updates an existing stadium", () => {
        const stadium = repository.put(createStadium())

        stadium.name = "Updated Stadium"
        stadium.capacity = 50000
        stadium.ownerId = "owner-1"
        stadium.transactionHash = "transaction-1"

        const updated = repository.put(stadium)

        assert.equal(updated._id, stadium._id)
        assert.equal(updated.name, "Updated Stadium")
        assert.equal(updated.capacity, 50000)
        assert.equal(updated.ownerId, "owner-1")
        assert.equal(updated.transactionHash, "transaction-1")

        assert.deepEqual(repository.get(stadium._id), updated)
    })

    it("does not create duplicate records when updating", () => {
        const stadium = repository.put(createStadium())

        stadium.capacity = 50000

        repository.put(stadium)

        const row = schemaService.getDatabase().prepare(`
            SELECT COUNT(*) AS count
            FROM stadium
        `).get() as { count: number }

        assert.equal(row.count, 1)
    })

    it("does not modify unrelated stadiums when updating", () => {
        const first = repository.put(createStadium("stadium-1"))
        const second = repository.put(createStadium("stadium-2"))

        first.name = "Updated Stadium"
        first.capacity = 50000

        repository.put(first)

        assert.deepEqual(repository.get(second._id), second)
    })

    it("clears nullable fields when updating", () => {
        const stadium = repository.put({
            ...createStadium(),
            ownerId: "owner-1",
            transactionHash: "transaction-1"
        })

        stadium.ownerId = null
        stadium.transactionHash = null

        const updated = repository.put(stadium)

        assert.equal(updated.ownerId, null)
        assert.equal(updated.transactionHash, null)
    })

    it("preserves the original creation date when updating", () => {
        const stadium = repository.put({
            ...createStadium(),
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        stadium.dateCreated = "2026-01-01T00:00:00.000Z"
        stadium.capacity = 50000

        const updated = repository.put(stadium)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const stadium = repository.put(createStadium())

        schemaService.getDatabase().prepare(`
            UPDATE stadium
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", stadium._id)

        stadium.capacity = 50000

        const updated = repository.put(stadium)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("rejects a null stadium id", () => {
        assert.throws(() => {
            repository.put({
                ...createStadium(),
                _id: null as unknown as string
            })
        }, /NOT NULL constraint failed/)
    })

    it("rejects a null stadium name", () => {
        assert.throws(() => {
            repository.put({
                ...createStadium(),
                name: null as unknown as string
            })
        }, /NOT NULL constraint failed/)
    })

    it("rejects a null stadium capacity", () => {
        assert.throws(() => {
            repository.put({
                ...createStadium(),
                capacity: null as unknown as number
            })
        }, /NOT NULL constraint failed/)
    })

    it("supports zero capacity", () => {
        const stadium = repository.put({
            ...createStadium(),
            capacity: 0
        })

        assert.equal(stadium.capacity, 0)
    })

    it("commits a stadium created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put(createStadium())
        })

        assert.ok(repository.get("stadium-1"))
    })

    it("rolls back a stadium created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put(createStadium())

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.get("stadium-1"), undefined)
    })

    it("rolls back changes to an existing stadium", () => {
        const original = repository.put(createStadium())

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...original,
                    name: "Updated Stadium",
                    capacity: 50000
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(original._id), original)
    })

})