import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { DiamondMintPassRepository } from "../../src/repository/diamond-mint-pass-repository.js"
import type { DiamondMintPass, User } from "../../src/repository/dtos.js"


describe("DiamondMintPassRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: DiamondMintPassRepository

    const user: User = {
        _id: "user-1"
    }

    const otherUser: User = {
        _id: "user-2"
    }

    function createMintPass(_id: string, toUserId: string = "user-1"): DiamondMintPass {
        return {
            _id: _id,
            toUserId: toUserId,
            toAddress: "0x0000000000000000000000000000000000000001",
            amount: "1000000000000000000",
            expires: 2000000000
        }
    }

    function createProcessedTransaction(_id: string): void {
        schemaService.getDatabase().prepare(`
            INSERT INTO processed_transaction (_id)
            VALUES (?)
        `).run(_id)
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<DiamondMintPassRepository>("DiamondMintPassRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when a mint pass does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates a mint pass", () => {
        const mintPass = createMintPass("100")

        const saved = repository.put(mintPass)

        assert.equal(saved._id, mintPass._id)
        assert.equal(saved.toUserId, mintPass.toUserId)
        assert.equal(saved.toAddress, mintPass.toAddress)
        assert.equal(saved.amount, mintPass.amount)
        assert.equal(saved.expires, mintPass.expires)
        assert.ok(saved.dateCreated)
        assert.ok(saved.lastUpdated)
    })

    it("retrieves a saved mint pass", () => {
        const mintPass = repository.put(createMintPass("100"))

        assert.deepEqual(repository.get("100"), mintPass)
    })

    it("preserves 256-bit mint pass ids", () => {
        const id = "115792089237316195423570985008687907853269984665640564039457584007913129639935"

        const mintPass = repository.put(createMintPass(id))

        assert.equal(mintPass._id, id)
        assert.deepEqual(repository.get(id), mintPass)
    })

    it("preserves large diamond amounts without losing precision", () => {
        const mintPass = createMintPass("100")

        mintPass.amount = "123456789012345678901234567890"

        repository.put(mintPass)

        assert.equal(repository.get("100")?.amount, mintPass.amount)
    })

    it("supports nullable fields", () => {
        const mintPass = repository.put({
            _id: "100",
            toUserId: "user-1",
            toAddress: "0x0000000000000000000000000000000000000001",
            amount: "100"
        })

        assert.equal(mintPass.expires, null)
        assert.equal(mintPass.r, null)
        assert.equal(mintPass.s, null)
        assert.equal(mintPass.v, null)
        assert.equal(mintPass.processedTransactionId, null)
    })

    it("updates an existing mint pass", () => {
        const mintPass = repository.put(createMintPass("100"))

        mintPass.toUserId = "user-2"
        mintPass.toAddress = "0x0000000000000000000000000000000000000002"
        mintPass.amount = "200"
        mintPass.expires = 2100000000

        repository.put(mintPass)

        const saved = repository.get("100")

        assert.equal(saved?.toUserId, mintPass.toUserId)
        assert.equal(saved?.toAddress, mintPass.toAddress)
        assert.equal(saved?.amount, mintPass.amount)
        assert.equal(saved?.expires, mintPass.expires)
    })

    it("updates signature fields", () => {
        const mintPass = repository.put(createMintPass("100"))

        mintPass.r = "signature-r"
        mintPass.s = "signature-s"
        mintPass.v = 27

        repository.put(mintPass)

        const saved = repository.get("100")

        assert.equal(saved?.r, "signature-r")
        assert.equal(saved?.s, "signature-s")
        assert.equal(saved?.v, 27)
    })

    it("clears signature fields when updating", () => {
        const mintPass = createMintPass("100")

        mintPass.r = "signature-r"
        mintPass.s = "signature-s"
        mintPass.v = 27

        repository.put(mintPass)

        mintPass.r = null
        mintPass.s = null
        mintPass.v = null

        const updated = repository.put(mintPass)

        assert.equal(updated.r, null)
        assert.equal(updated.s, null)
        assert.equal(updated.v, null)
    })

    it("associates a mint pass with a processed transaction", () => {
        createProcessedTransaction("transaction-1")

        const mintPass = repository.put(createMintPass("100"))

        mintPass.processedTransactionId = "transaction-1"

        repository.put(mintPass)

        assert.equal(repository.get("100")?.processedTransactionId, "transaction-1")
    })

    it("rejects a nonexistent processed transaction", () => {
        const mintPass = createMintPass("100")

        mintPass.processedTransactionId = "missing"

        assert.throws(() => {
            repository.put(mintPass)
        }, /FOREIGN KEY constraint failed/)
    })

    it("clears a processed transaction association", () => {
        createProcessedTransaction("transaction-1")

        const mintPass = createMintPass("100")

        mintPass.processedTransactionId = "transaction-1"

        repository.put(mintPass)

        mintPass.processedTransactionId = null

        const updated = repository.put(mintPass)

        assert.equal(updated.processedTransactionId, null)
    })

    it("preserves the original creation date when updating", () => {
        const mintPass = createMintPass("100")

        mintPass.dateCreated = "2025-01-01T00:00:00.000Z"

        repository.put(mintPass)

        mintPass.dateCreated = "2026-01-01T00:00:00.000Z"
        mintPass.amount = "200"

        const updated = repository.put(mintPass)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const mintPass = repository.put(createMintPass("100"))

        schemaService.getDatabase().prepare(`
            UPDATE diamond_mint_pass
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", mintPass._id)

        mintPass.amount = "200"

        const updated = repository.put(mintPass)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("retrieves mint passes belonging to a user", () => {
        const first = repository.put(createMintPass("100"))
        const second = repository.put(createMintPass("200"))

        repository.put(createMintPass("300", "user-2"))

        assert.deepEqual(repository.getByUser(user), [
            second,
            first
        ])
    })

    it("sorts mint passes by id descending", () => {
        repository.put(createMintPass("100"))
        repository.put(createMintPass("300"))
        repository.put(createMintPass("200"))

        const result = repository.getByUser(user)

        assert.deepEqual(
            result.map(mintPass => mintPass._id),
            ["300", "200", "100"]
        )
    })

    it("returns an empty collection when a user has no mint passes", () => {
        repository.put(createMintPass("100"))

        assert.deepEqual(repository.getByUser(otherUser), [])
    })

    it("retrieves both minted and unminted passes by user", () => {
        createProcessedTransaction("transaction-1")

        const unminted = repository.put(createMintPass("100"))

        const mintPass = createMintPass("200")

        mintPass.processedTransactionId = "transaction-1"

        const minted = repository.put(mintPass)

        assert.deepEqual(repository.getByUser(user), [
            minted,
            unminted
        ])
    })

    it("retrieves only unminted passes belonging to a user", () => {
        createProcessedTransaction("transaction-1")

        const unminted = repository.put(createMintPass("100"))

        const minted = createMintPass("200")

        minted.processedTransactionId = "transaction-1"

        repository.put(minted)
        repository.put(createMintPass("300", "user-2"))

        assert.deepEqual(repository.getUnmintedByUser(user), [unminted])
    })

    it("includes signed passes that have not been minted", () => {
        const mintPass = createMintPass("100")

        mintPass.r = "signature-r"
        mintPass.s = "signature-s"
        mintPass.v = 27

        const saved = repository.put(mintPass)

        assert.deepEqual(repository.getUnmintedByUser(user), [saved])
    })

    it("sorts unminted passes by id descending", () => {
        repository.put(createMintPass("100"))
        repository.put(createMintPass("300"))
        repository.put(createMintPass("200"))

        const result = repository.getUnmintedByUser(user)

        assert.deepEqual(
            result.map(mintPass => mintPass._id),
            ["300", "200", "100"]
        )
    })

    it("returns an empty collection when all passes have been minted", () => {
        createProcessedTransaction("transaction-1")

        const mintPass = createMintPass("100")

        mintPass.processedTransactionId = "transaction-1"

        repository.put(mintPass)

        assert.deepEqual(repository.getUnmintedByUser(user), [])
    })

    it("retrieves unsigned mint passes", () => {
        const unsigned = repository.put(createMintPass("100"))

        const signed = createMintPass("200")

        signed.r = "signature-r"
        signed.s = "signature-s"
        signed.v = 27

        repository.put(signed)

        assert.deepEqual(repository.getUnsigned(), [unsigned])
    })

    it("excludes partially signed mint passes from unsigned results", () => {
        const unsigned = repository.put(createMintPass("100"))

        const first = createMintPass("200")
        first.r = "signature-r"

        const second = createMintPass("300")
        second.s = "signature-s"

        const third = createMintPass("400")
        third.v = 27

        repository.put(first)
        repository.put(second)
        repository.put(third)

        assert.deepEqual(repository.getUnsigned(), [unsigned])
    })

    it("sorts unsigned mint passes by creation date descending", () => {
        const first = createMintPass("100")
        first.dateCreated = "2025-01-01T00:00:00.000Z"

        const second = createMintPass("200")
        second.dateCreated = "2025-03-01T00:00:00.000Z"

        const third = createMintPass("300")
        third.dateCreated = "2025-02-01T00:00:00.000Z"

        repository.put(first)
        repository.put(second)
        repository.put(third)

        assert.deepEqual(
            repository.getUnsigned().map(mintPass => mintPass._id),
            ["200", "300", "100"]
        )
    })

    it("returns an empty collection when no unsigned passes exist", () => {
        const mintPass = createMintPass("100")

        mintPass.r = "signature-r"
        mintPass.s = "signature-s"
        mintPass.v = 27

        repository.put(mintPass)

        assert.deepEqual(repository.getUnsigned(), [])
    })

    it("commits a mint pass created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put(createMintPass("100"))
        })

        assert.ok(repository.get("100"))
    })

    it("rolls back a mint pass created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put(createMintPass("100"))

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.get("100"), undefined)
    })

    it("rolls back changes to an existing mint pass", () => {
        const mintPass = repository.put(createMintPass("100"))

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...mintPass,
                    amount: "200",
                    r: "signature-r",
                    s: "signature-s",
                    v: 27
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get("100"), mintPass)
    })

})