import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { ConnectLinkRepository } from "../../src/repository/connect-link-repository.js"


describe("ConnectLinkRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: ConnectLinkRepository

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<ConnectLinkRepository>("ConnectLinkRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when a connect link does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates a connect link", () => {
        const connectLink = repository.put({
            discordId: "discord-1",
            discordUsername: "username-1",
            discordMessageId: "message-1",
            discordChannelId: "channel-1",
            discordGuildId: "guild-1"
        })

        assert.ok(connectLink._id)
        assert.ok(connectLink.dateCreated)
        assert.ok(connectLink.lastUpdated)
        assert.equal(connectLink.discordId, "discord-1")
        assert.equal(connectLink.discordUsername, "username-1")
        assert.equal(connectLink.discordMessageId, "message-1")
        assert.equal(connectLink.discordChannelId, "channel-1")
        assert.equal(connectLink.discordGuildId, "guild-1")
    })

    it("retrieves a saved connect link", () => {
        const connectLink = repository.put({
            discordId: "discord-1",
            discordUsername: "username-1"
        })

        assert.deepEqual(repository.get(connectLink._id!), connectLink)
    })

    it("preserves an explicitly assigned id", () => {
        const connectLink = repository.put({
            _id: "connect-link-1",
            discordId: "discord-1",
            discordUsername: "username-1"
        })

        assert.equal(connectLink._id, "connect-link-1")
    })

    it("supports nullable Discord fields", () => {
        const connectLink = repository.put({
            discordId: "discord-1",
            discordUsername: "username-1"
        })

        assert.equal(connectLink.discordMessageId, null)
        assert.equal(connectLink.discordChannelId, null)
        assert.equal(connectLink.discordGuildId, null)
    })

    it("updates an existing connect link", () => {
        const connectLink = repository.put({
            discordId: "discord-1",
            discordUsername: "username-1",
            discordMessageId: "message-1",
            discordChannelId: "channel-1",
            discordGuildId: "guild-1"
        })

        connectLink.discordId = "discord-2"
        connectLink.discordUsername = "username-2"
        connectLink.discordMessageId = "message-2"
        connectLink.discordChannelId = "channel-2"
        connectLink.discordGuildId = "guild-2"

        repository.put(connectLink)

        const saved = repository.get(connectLink._id!)

        assert.equal(saved?.discordId, "discord-2")
        assert.equal(saved?.discordUsername, "username-2")
        assert.equal(saved?.discordMessageId, "message-2")
        assert.equal(saved?.discordChannelId, "channel-2")
        assert.equal(saved?.discordGuildId, "guild-2")
    })

    it("clears nullable Discord fields when updating", () => {
        const connectLink = repository.put({
            discordId: "discord-1",
            discordUsername: "username-1",
            discordMessageId: "message-1",
            discordChannelId: "channel-1",
            discordGuildId: "guild-1"
        })

        connectLink.discordMessageId = null
        connectLink.discordChannelId = null
        connectLink.discordGuildId = null

        const updated = repository.put(connectLink)

        assert.equal(updated.discordMessageId, null)
        assert.equal(updated.discordChannelId, null)
        assert.equal(updated.discordGuildId, null)
    })

    it("preserves the original creation date when updating", () => {
        const connectLink = repository.put({
            discordId: "discord-1",
            discordUsername: "username-1",
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        connectLink.discordUsername = "updated-username"
        connectLink.dateCreated = "2026-01-01T00:00:00.000Z"

        const updated = repository.put(connectLink)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const connectLink = repository.put({
            discordId: "discord-1",
            discordUsername: "username-1"
        })

        schemaService.getDatabase().prepare(`
            UPDATE connect_link
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", connectLink._id)

        connectLink.discordUsername = "updated-username"

        const updated = repository.put(connectLink)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("retrieves a connect link by Discord id", () => {
        const connectLink = repository.put({
            discordId: "discord-1",
            discordUsername: "username-1"
        })

        const result = repository.getByDiscordId("discord-1")

        assert.deepEqual(result, [connectLink])
    })

    it("retrieves multiple connect links with the same Discord id", () => {
        const first = repository.put({
            discordId: "discord-1",
            discordUsername: "username-1",
            discordMessageId: "message-1"
        })

        const second = repository.put({
            discordId: "discord-1",
            discordUsername: "username-1",
            discordMessageId: "message-2"
        })

        repository.put({
            discordId: "discord-2",
            discordUsername: "username-2"
        })

        const result = repository.getByDiscordId("discord-1")

        assert.equal(result.length, 2)
        assert.ok(result.some(connectLink => connectLink._id === first._id))
        assert.ok(result.some(connectLink => connectLink._id === second._id))
    })

    it("returns an empty collection when no Discord ids match", () => {
        repository.put({
            discordId: "discord-1",
            discordUsername: "username-1"
        })

        assert.deepEqual(repository.getByDiscordId("missing"), [])
    })

    it("deletes a connect link", () => {
        const connectLink = repository.put({
            discordId: "discord-1",
            discordUsername: "username-1"
        })

        repository.delete(connectLink)

        assert.equal(repository.get(connectLink._id!), undefined)
        assert.deepEqual(repository.getByDiscordId("discord-1"), [])
    })

    it("does not delete unrelated connect links", () => {
        const first = repository.put({
            discordId: "discord-1",
            discordUsername: "username-1"
        })

        const second = repository.put({
            discordId: "discord-1",
            discordUsername: "username-1"
        })

        repository.delete(first)

        assert.equal(repository.get(first._id!), undefined)
        assert.deepEqual(repository.get(second._id!), second)
        assert.deepEqual(repository.getByDiscordId("discord-1"), [second])
    })

    it("accepts deleting a connect link that does not exist", () => {
        assert.doesNotThrow(() => {
            repository.delete({
                _id: "missing",
                discordId: "discord-1",
                discordUsername: "username-1"
            })
        })
    })

    it("rejects deleting a connect link without an id", () => {
        assert.throws(() => {
            repository.delete({
                discordId: "discord-1",
                discordUsername: "username-1"
            })
        }, /Connect link id is required/)
    })

    it("commits a connect link created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put({
                _id: "connect-link-1",
                discordId: "discord-1",
                discordUsername: "username-1"
            })
        })

        assert.ok(repository.get("connect-link-1"))
    })

    it("rolls back a connect link created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    _id: "connect-link-1",
                    discordId: "discord-1",
                    discordUsername: "username-1"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.get("connect-link-1"), undefined)
    })

    it("rolls back changes to an existing connect link", () => {
        const connectLink = repository.put({
            discordId: "discord-1",
            discordUsername: "username-1"
        })

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...connectLink,
                    discordUsername: "updated-username"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(connectLink._id!), connectLink)
    })

    it("rolls back a deleted connect link inside a failed transaction", () => {
        const connectLink = repository.put({
            discordId: "discord-1",
            discordUsername: "username-1"
        })

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.delete(connectLink)

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(connectLink._id!), connectLink)
    })

})