import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "./inversify.config.js"
import { SchemaService } from "../src/service/data/schema-service.js"
import { SignatureTokenService } from "../src/service/data/signature-token-service.js"


describe("SignatureTokenService", () => {

    let container: Container
    let schemaService: SchemaService
    let service: SignatureTokenService

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        service = container.get(SignatureTokenService)
    })

    afterEach(() => {
        schemaService.close()
    })

    it("generates a signature token for a new address", () => {
        const token = service.getOrCreate("address-1")

        assert.equal(token._id, "address-1")
        assert.ok(token.token)

        assert.match(
            token.token,
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        )

        assert.deepEqual(service.get("address-1"), token)
    })

    it("generates a token that expires in 30 minutes", () => {
        const before = new Date(new Date().toUTCString()).getTime()

        const token = service.getOrCreate("address-1")

        const after = new Date(new Date().toUTCString()).getTime()

        assert.ok(token.expires)

        const expires = new Date(token.expires).getTime()

        assert.ok(expires >= before + 30 * 60 * 1000)
        assert.ok(expires <= after + 30 * 60 * 1000)
    })

    it("generates a new token for an existing address", () => {
        const first = service.getOrCreate("address-1")
        const second = service.getOrCreate("address-1")

        assert.equal(first._id, second._id)
        assert.notEqual(first.token, second.token)
        assert.equal(first.dateCreated, second.dateCreated)

        assert.deepEqual(service.get("address-1"), second)
    })

    it("replaces an expired token and renews its expiration", () => {
        const first = service.getOrCreate("address-1")

        schemaService.getDatabase().prepare(`
            UPDATE signature_token
            SET expires = ?
            WHERE _id = ?
        `).run("2000-01-01T00:00:00.000Z", first._id)

        const renewed = service.getOrCreate("address-1")

        assert.notEqual(renewed.token, first.token)
        assert.ok(renewed.expires)
        assert.ok(new Date(renewed.expires).getTime() > Date.now())

        assert.deepEqual(service.get("address-1"), renewed)
    })

    it("generates different tokens for different addresses", () => {
        const first = service.getOrCreate("address-1")
        const second = service.getOrCreate("address-2")

        assert.notEqual(first.token, second.token)
        assert.deepEqual(service.get("address-1"), first)
        assert.deepEqual(service.get("address-2"), second)
    })

    it("does not replace tokens belonging to unrelated addresses", () => {
        service.getOrCreate("address-1")

        const second = service.getOrCreate("address-2")

        service.getOrCreate("address-1")

        assert.deepEqual(service.get("address-2"), second)
    })

})