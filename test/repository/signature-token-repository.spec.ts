import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { SignatureTokenRepository } from "../../src/repository/signature-token-repository.js"
import type { SignatureToken } from "../../src/repository/dtos.js"


describe("SignatureTokenRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: SignatureTokenRepository

    function createToken(_id: string = "address-1"): SignatureToken {
        return {
            _id: _id,
            token: "token-1",
            expires: "2025-06-01T12:30:00.000Z"
        }
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<SignatureTokenRepository>("SignatureTokenRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when a signature token does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates a signature token", () => {
        const token = repository.put(createToken())

        assert.equal(token._id, "address-1")
        assert.equal(token.token, "token-1")
        assert.equal(token.expires, "2025-06-01T12:30:00.000Z")
        assert.ok(token.dateCreated)
        assert.ok(token.lastUpdated)
    })

    it("retrieves a saved signature token", () => {
        const token = repository.put(createToken())

        assert.deepEqual(repository.get(token._id), token)
    })

    it("preserves the assigned wallet address", () => {
        const address = "0x1234567890123456789012345678901234567890"

        const token = repository.put(createToken(address))

        assert.equal(token._id, address)
        assert.deepEqual(repository.get(address), token)
    })

    it("supports nullable fields", () => {
        const token = repository.put({
            _id: "address-1"
        })

        assert.equal(token.token, null)
        assert.equal(token.expires, null)
        assert.deepEqual(repository.get(token._id), token)
    })

    it("updates an existing signature token", () => {
        const token = repository.put(createToken())

        token.token = "token-2"
        token.expires = "2025-06-01T13:00:00.000Z"

        const updated = repository.put(token)

        assert.equal(updated._id, token._id)
        assert.equal(updated.token, "token-2")
        assert.equal(updated.expires, "2025-06-01T13:00:00.000Z")

        assert.deepEqual(repository.get(token._id), updated)
    })

    it("does not create duplicate records when updating", () => {
        const token = repository.put(createToken())

        token.token = "token-2"

        repository.put(token)

        const row = schemaService.getDatabase().prepare(`
            SELECT COUNT(*) AS count
            FROM signature_token
        `).get() as { count: number }

        assert.equal(row.count, 1)
    })

    it("does not modify unrelated signature tokens when updating", () => {
        const first = repository.put(createToken("address-1"))

        const second = repository.put({
            ...createToken("address-2"),
            token: "token-2"
        })

        first.token = "token-3"

        repository.put(first)

        assert.deepEqual(repository.get(second._id), second)
    })

    it("clears nullable fields when updating", () => {
        const token = repository.put(createToken())

        token.token = null
        token.expires = null

        const updated = repository.put(token)

        assert.equal(updated.token, null)
        assert.equal(updated.expires, null)
    })

    it("preserves the original creation date when updating", () => {
        const token = repository.put({
            ...createToken(),
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        token.dateCreated = "2026-01-01T00:00:00.000Z"
        token.token = "token-2"

        const updated = repository.put(token)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const token = repository.put(createToken())

        schemaService.getDatabase().prepare(`
            UPDATE signature_token
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", token._id)

        token.token = "token-2"

        const updated = repository.put(token)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("rejects duplicate non-null tokens", () => {
        repository.put(createToken("address-1"))

        assert.throws(() => {
            repository.put(createToken("address-2"))
        }, /UNIQUE constraint failed/)
    })

    it("rejects updates that assign a token belonging to another address", () => {
        const first = repository.put(createToken("address-1"))

        const second = repository.put({
            ...createToken("address-2"),
            token: "token-2"
        })

        assert.throws(() => {
            repository.put({
                ...second,
                token: first.token
            })
        }, /UNIQUE constraint failed/)

        assert.deepEqual(repository.get(first._id), first)
        assert.deepEqual(repository.get(second._id), second)
    })

    it("supports multiple records with null tokens", () => {
        const first = repository.put({
            _id: "address-1"
        })

        const second = repository.put({
            _id: "address-2"
        })

        assert.equal(first.token, null)
        assert.equal(second.token, null)
    })

    it("allows a previously assigned token to be reused after replacement", () => {
        const first = repository.put(createToken("address-1"))

        first.token = "token-2"

        repository.put(first)

        const second = repository.put(createToken("address-2"))

        assert.equal(second.token, "token-1")
    })

    it("rejects a null address", () => {
        assert.throws(() => {
            repository.put({
                _id: null as unknown as string
            })
        }, /NOT NULL constraint failed/)
    })

    it("commits a signature token created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put(createToken())
        })

        assert.ok(repository.get("address-1"))
    })

    it("rolls back a signature token created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put(createToken())

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.get("address-1"), undefined)
    })

    it("rolls back changes to an existing signature token", () => {
        const original = repository.put(createToken())

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...original,
                    token: "token-2",
                    expires: "2025-06-01T13:00:00.000Z"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(original._id), original)
    })

})