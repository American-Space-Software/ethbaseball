import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { TeamMintPassRepository } from "../../src/repository/team-mint-pass-repository.js"
import type { TeamMintPass } from "../../src/repository/dtos.js"


describe("TeamMintPassRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: TeamMintPassRepository

    function createPass(_id: string = "pass-1"): TeamMintPass {
        return {
            _id: _id,
            to: "address-1",
            tokenId: 100,
            totalDiamonds: "1000000000000000000000",
            ethCost: "50000000000000000",
            expires: 1893456000
        }
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<TeamMintPassRepository>("TeamMintPassRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when a mint pass does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates and retrieves a team mint pass", () => {
        const pass = repository.put(createPass())

        assert.equal(pass._id, "pass-1")
        assert.equal(pass.to, "address-1")
        assert.equal(pass.tokenId, 100)
        assert.equal(pass.totalDiamonds, "1000000000000000000000")
        assert.equal(pass.ethCost, "50000000000000000")
        assert.equal(pass.expires, 1893456000)

        assert.ok(pass.dateCreated)
        assert.ok(pass.lastUpdated)

        assert.deepEqual(repository.get(pass._id), pass)
    })

    it("preserves 256-bit mint pass ids without precision loss", () => {
        const id = ((1n << 256n) - 1n).toString()

        const pass = repository.put(createPass(id))

        assert.equal(pass._id, id)
        assert.deepEqual(repository.get(id), pass)
    })

    it("preserves large diamond and ETH amounts without precision loss", () => {
        const pass = repository.put({
            ...createPass(),
            totalDiamonds: "123456789012345678901234567890123456789",
            ethCost: "987654321098765432109876543210987654321"
        })

        const fetched = repository.get(pass._id)!

        assert.equal(fetched.totalDiamonds, pass.totalDiamonds)
        assert.equal(fetched.ethCost, pass.ethCost)
    })

    it("supports nullable fields", () => {
        const pass = repository.put({
            _id: "pass-1",
            to: "address-1"
        })

        assert.equal(pass.tokenId, null)
        assert.equal(pass.totalDiamonds, null)
        assert.equal(pass.ethCost, null)
        assert.equal(pass.expires, null)
        assert.equal(pass.r, null)
        assert.equal(pass.s, null)
        assert.equal(pass.v, null)
    })

    it("updates an existing mint pass", () => {
        const pass = repository.put(createPass())

        pass.totalDiamonds = "2000000000000000000000"
        pass.ethCost = "100000000000000000"
        pass.expires = 1924992000

        const updated = repository.put(pass)

        assert.equal(updated._id, pass._id)
        assert.equal(updated.totalDiamonds, pass.totalDiamonds)
        assert.equal(updated.ethCost, pass.ethCost)
        assert.equal(updated.expires, pass.expires)

        assert.deepEqual(repository.get(pass._id), updated)
        assert.equal(repository.getByAddress(pass.to).length, 1)
    })

    it("persists signature fields", () => {
        const pass = repository.put(createPass())

        pass.r = "signature-r"
        pass.s = "signature-s"
        pass.v = 27

        repository.put(pass)

        const fetched = repository.get(pass._id)!

        assert.equal(fetched.r, "signature-r")
        assert.equal(fetched.s, "signature-s")
        assert.equal(fetched.v, 27)
    })

    it("clears signature fields", () => {
        const pass = repository.put({
            ...createPass(),
            r: "signature-r",
            s: "signature-s",
            v: 27
        })

        pass.r = null
        pass.s = null
        pass.v = null

        const updated = repository.put(pass)

        assert.equal(updated.r, null)
        assert.equal(updated.s, null)
        assert.equal(updated.v, null)
    })

    it("preserves the original creation timestamp when updating", () => {
        const pass = repository.put({
            ...createPass(),
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        pass.dateCreated = "2026-01-01T00:00:00.000Z"
        pass.tokenId = 200

        const updated = repository.put(pass)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp", () => {
        const pass = repository.put(createPass())

        schemaService.getDatabase().prepare(`
            UPDATE team_mint_pass
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", pass._id)

        pass.tokenId = 200

        const updated = repository.put(pass)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("retrieves mint passes by address in descending id order", () => {
        const first = repository.put(createPass("pass-1"))
        const second = repository.put(createPass("pass-2"))

        repository.put({
            ...createPass("pass-3"),
            to: "address-2"
        })

        assert.deepEqual(repository.getByAddress("address-1"), [
            second,
            first
        ])

        assert.deepEqual(repository.getByAddress("missing"), [])
    })

    it("retrieves mint passes by token id", () => {
        const first = repository.put(createPass("pass-1"))

        const second = repository.put({
            ...createPass("pass-2"),
            to: "address-2"
        })

        repository.put({
            ...createPass("pass-3"),
            tokenId: 200
        })

        assert.deepEqual(repository.getByTokenId(100), [
            second,
            first
        ])

        assert.deepEqual(repository.getByTokenId(999), [])
    })

    it("retrieves mint passes by address and token id", () => {
        const matching = repository.put(createPass("pass-1"))

        repository.put({
            ...createPass("pass-2"),
            to: "address-2"
        })

        repository.put({
            ...createPass("pass-3"),
            tokenId: 200
        })

        assert.deepEqual(
            repository.getByAddressAndTokenId("address-1", 100),
            [matching]
        )

        assert.deepEqual(
            repository.getByAddressAndTokenId("address-2", 200),
            []
        )
    })

    it("supports token id zero", () => {
        const pass = repository.put({
            ...createPass(),
            tokenId: 0
        })

        assert.deepEqual(repository.getByTokenId(0), [pass])
    })

    it("retrieves unsigned mint passes in descending creation date order", () => {
        const first = repository.put({
            ...createPass("pass-1"),
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        const second = repository.put({
            ...createPass("pass-2"),
            dateCreated: "2025-02-01T00:00:00.000Z"
        })

        repository.put({
            ...createPass("pass-3"),
            r: "signature-r",
            s: "signature-s",
            v: 27
        })

        assert.deepEqual(repository.getUnsigned(), [
            second,
            first
        ])
    })

    it("excludes partially signed mint passes from unsigned results", () => {
        repository.put({
            ...createPass("pass-1"),
            r: "signature-r"
        })

        repository.put({
            ...createPass("pass-2"),
            s: "signature-s"
        })

        repository.put({
            ...createPass("pass-3"),
            v: 27
        })

        assert.deepEqual(repository.getUnsigned(), [])
    })

    it("excludes a mint pass after it has been signed", () => {
        const pass = repository.put(createPass())

        assert.deepEqual(repository.getUnsigned(), [pass])

        pass.r = "signature-r"
        pass.s = "signature-s"
        pass.v = 27

        repository.put(pass)

        assert.deepEqual(repository.getUnsigned(), [])
    })

    it("deletes a mint pass without deleting unrelated passes", () => {
        const first = repository.put(createPass("pass-1"))
        const second = repository.put(createPass("pass-2"))

        repository.delete(first)

        assert.equal(repository.get(first._id), undefined)
        assert.deepEqual(repository.get(second._id), second)
    })

    it("allows deleting a nonexistent mint pass", () => {
        assert.doesNotThrow(() => {
            repository.delete(createPass("missing"))
        })
    })

    it("requires a recipient address", () => {
        assert.throws(() => {
            repository.put({
                ...createPass(),
                to: null as unknown as string
            })
        }, /NOT NULL constraint failed/)
    })

    it("requires a mint pass id", () => {
        assert.throws(() => {
            repository.put({
                ...createPass(),
                _id: null as unknown as string
            })
        }, /NOT NULL constraint failed/)
    })

    it("rolls back mint pass inserts, updates, and deletions", () => {
        const first = repository.put(createPass("pass-1"))
        const second = repository.put(createPass("pass-2"))

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...first,
                    tokenId: 200
                })

                repository.delete(second)

                repository.put(createPass("pass-3"))

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(first._id), first)
        assert.deepEqual(repository.get(second._id), second)
        assert.equal(repository.get("pass-3"), undefined)
    })

})