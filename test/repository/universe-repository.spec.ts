import assert from "node:assert/strict"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { UniverseRepository } from "../../src/repository/universe-repository.js"
import type { Universe } from "../../src/repository/dtos.js"


describe("UniverseRepository", () => {

    let repository: UniverseRepository
    let schemaService: SchemaService

    function createUniverse(_id: string = "universe-1"): Universe {
        return {
            _id: _id,
            name: "Test Universe",
            symbol: "TEST",
            adminAddress: "admin",
            minterAddress: "minter",
            diamondAddress: "diamond",
            ipfsCid: "cid",
            descriptionMarkdown: "# Test",
            coverImageId: "cover",
            currentDate: "2025-01-01T00:00:00.000Z"
        }
    }

    beforeEach(async () => {
        const container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()
        repository = container.get<UniverseRepository>("UniverseRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns empty results when there are no universes", () => {
        assert.equal(repository.get("missing"), undefined)
        assert.equal(repository.getActive(), undefined)
        assert.equal(repository.getByDiamondAddress("missing"), undefined)
        assert.deepEqual(repository.list(10, 0), [])
    })

    it("creates and retrieves a universe", () => {
        const original = createUniverse()
        const saved = repository.put(original)
        assert.ok(saved.dateCreated)
        assert.ok(saved.lastUpdated)
        assert.deepEqual(saved, { ...original, dateCreated: saved.dateCreated, lastUpdated: saved.lastUpdated })
        assert.deepEqual(repository.get(saved._id), saved)
    })

    it("retrieves the active universe when one exists", () => {
        const saved = repository.put(createUniverse())
        assert.deepEqual(repository.getActive(), saved)
    })

    it("retrieves a universe by its diamond address", () => {
        const first = repository.put(createUniverse())
        repository.put({ ...createUniverse("universe-2"), diamondAddress: "other" })
        assert.deepEqual(repository.getByDiamondAddress("diamond"), first)
        assert.equal(repository.getByDiamondAddress("missing"), undefined)
    })

    it("supports nullable fields", () => {
        const saved = repository.put({
            _id: "universe-1",
            name: "Test",
            symbol: "TEST",
            adminAddress: "admin",
            minterAddress: "minter"
        })
        assert.equal(saved.diamondAddress, null)
        assert.equal(saved.ipfsCid, null)
        assert.equal(saved.descriptionMarkdown, null)
        assert.equal(saved.coverImageId, null)
        assert.equal(saved.currentDate, null)
    })

    it("updates a universe and preserves its creation timestamp", () => {
        const original = repository.put({ ...createUniverse(), dateCreated: "2025-01-01T00:00:00.000Z" })
        const saved = repository.put({
            ...original,
            name: "Updated",
            diamondAddress: "new-diamond",
            currentDate: "2025-02-01T00:00:00.000Z",
            dateCreated: "2026-01-01T00:00:00.000Z"
        })
        assert.equal(saved.name, "Updated")
        assert.equal(saved.currentDate, "2025-02-01T00:00:00.000Z")
        assert.equal(saved.dateCreated, original.dateCreated)
        assert.equal(repository.getByDiamondAddress("diamond"), undefined)
        assert.deepEqual(repository.getByDiamondAddress("new-diamond"), saved)
        assert.equal(repository.list(10, 0).length, 1)
    })

    it("clears nullable fields", () => {
        const original = repository.put(createUniverse())
        const saved = repository.put({ ...original, diamondAddress: null, ipfsCid: null, descriptionMarkdown: null, coverImageId: null, currentDate: null })
        assert.equal(saved.diamondAddress, null)
        assert.equal(saved.ipfsCid, null)
        assert.equal(saved.descriptionMarkdown, null)
        assert.equal(saved.coverImageId, null)
        assert.equal(saved.currentDate, null)
    })

    it("updates the last updated timestamp", () => {
        const original = repository.put(createUniverse())
        schemaService.getDatabase().prepare(`UPDATE universe SET lastUpdated = ? WHERE _id = ?`).run("2000-01-01T00:00:00.000Z", original._id)
        const saved = repository.put(original)
        assert.ok(saved.lastUpdated && saved.lastUpdated > "2000-01-01T00:00:00.000Z")
    })

    it("lists universes by creation date with pagination", () => {
        const first = repository.put({ ...createUniverse("first"), dateCreated: "2025-01-01T00:00:00.000Z" })
        const second = repository.put({ ...createUniverse("second"), dateCreated: "2025-02-01T00:00:00.000Z" })
        assert.deepEqual(repository.list(10, 0), [second, first])
        assert.deepEqual(repository.list(1, 1), [first])
        assert.deepEqual(repository.list(1, 2), [])
    })

    for (const field of ["_id", "adminAddress", "minterAddress", "name", "symbol"] as const) {
        it(`requires ${field}`, () => {
            assert.throws(() => repository.put({ ...createUniverse(), [field]: null } as unknown as Universe), /NOT NULL constraint failed/)
        })
    }

    it("rolls back inserts and updates in a failed transaction", () => {
        const original = repository.put(createUniverse())
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({ ...original, name: "Updated" })
                repository.put(createUniverse("universe-2"))
                throw new Error("Rollback")
            })
        }, /Rollback/)
        assert.deepEqual(repository.get(original._id), original)
        assert.equal(repository.get("universe-2"), undefined)
    })
})
