import assert from "node:assert/strict"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"

import { UserRepository } from "../../src/repository/user-repository.js"
import type { User } from "../../src/repository/dtos.js"


describe("UserRepository", () => {

    let repository: UserRepository
    let schemaService: SchemaService

    function createUser(_id: string = "user-1"): User {
        return {
            _id: _id,
            address: `${_id}-address`,
            discordId: `${_id}-discord`,
            discordRefreshToken: "refresh-token",
            discordAccessToken: "access-token",
            discordProfile: {
                id: `${_id}-discord`,
                username: "test-user",
                global_name: "Test User",
                avatar: "avatar-id"
            }
        }
    }

    beforeEach(async () => {
        const container = getContainer()

        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<UserRepository>("UserRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when a user does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates and retrieves a user", () => {
        const original = createUser()
        const user = repository.put(original)

        assert.equal(user._id, original._id)
        assert.equal(user.address, original.address)
        assert.equal(user.discordId, original.discordId)
        assert.equal(user.discordRefreshToken, original.discordRefreshToken)
        assert.equal(user.discordAccessToken, original.discordAccessToken)

        assert.deepEqual(user.discordProfile, original.discordProfile)

        assert.ok(user.dateCreated)
        assert.ok(user.lastUpdated)

        assert.deepEqual(repository.get(user._id), user)
    })

    it("supports a user without a wallet or Discord account", () => {
        const user = repository.put({
            _id: "user-1"
        })

        assert.equal(user.address, null)
        assert.equal(user.discordId, null)
        assert.equal(user.discordRefreshToken, null)
        assert.equal(user.discordAccessToken, null)
        assert.equal(user.discordProfile, null)

        assert.deepEqual(repository.get(user._id), user)
    })

    it("updates an existing user", () => {
        const user = repository.put(createUser())

        user.address = "updated-address"
        user.discordId = "updated-discord"
        user.discordRefreshToken = "updated-refresh-token"
        user.discordAccessToken = "updated-access-token"
        user.discordProfile.global_name = "Updated User"

        const updated = repository.put(user)

        assert.equal(updated._id, user._id)
        assert.equal(updated.address, "updated-address")
        assert.equal(updated.discordId, "updated-discord")
        assert.equal(updated.discordRefreshToken, "updated-refresh-token")
        assert.equal(updated.discordAccessToken, "updated-access-token")
        assert.equal(updated.discordProfile.global_name, "Updated User")

        assert.deepEqual(repository.get(user._id), updated)
        assert.equal(repository.getByAddress("user-1-address"), undefined)
        assert.equal(repository.getByDiscordId("user-1-discord"), undefined)
    })

    it("serializes and deserializes nested Discord profile data", () => {
        const profile = {
            id: "discord-1",
            username: "test-user",
            global_name: "Test User",
            avatar: null,
            verified: true,
            flags: 0,
            roles: ["role-1", "role-2"],
            metadata: {
                enabled: false
            }
        }

        const user = repository.put({
            ...createUser(),
            discordProfile: profile
        })

        assert.deepEqual(
            repository.get(user._id)?.discordProfile,
            profile
        )
    })

    it("clears nullable fields when updating", () => {
        const user = repository.put(createUser())

        user.address = null
        user.discordId = null
        user.discordRefreshToken = null
        user.discordAccessToken = null
        user.discordProfile = null

        const updated = repository.put(user)

        assert.equal(updated.address, null)
        assert.equal(updated.discordId, null)
        assert.equal(updated.discordRefreshToken, null)
        assert.equal(updated.discordAccessToken, null)
        assert.equal(updated.discordProfile, null)
    })

    it("preserves the original creation date when updating", () => {
        const user = repository.put({
            ...createUser(),
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        user.dateCreated = "2026-01-01T00:00:00.000Z"
        user.discordAccessToken = "updated-token"

        const updated = repository.put(user)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp", () => {
        const user = repository.put(createUser())

        schemaService.getDatabase().prepare(`
            UPDATE "user"
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", user._id)

        user.discordAccessToken = "updated-token"

        const updated = repository.put(user)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("retrieves a user by wallet address", () => {
        const user = repository.put(createUser("user-1"))

        repository.put(createUser("user-2"))

        assert.deepEqual(
            repository.getByAddress("user-1-address"),
            user
        )

        assert.equal(repository.getByAddress("missing"), undefined)
    })

    it("retrieves a user by Discord id", () => {
        const user = repository.put(createUser("user-1"))

        repository.put(createUser("user-2"))

        assert.deepEqual(
            repository.getByDiscordId("user-1-discord"),
            user
        )

        assert.equal(repository.getByDiscordId("missing"), undefined)
    })

    it("retrieves multiple users by ids", () => {
        const first = repository.put(createUser("user-1"))
        const second = repository.put(createUser("user-2"))

        repository.put(createUser("user-3"))

        const users = repository.getByIds([
            first._id,
            second._id,
            first._id,
            "missing"
        ])

        assert.equal(users.length, 2)

        assert.deepEqual(
            users.map(user => user._id).sort(),
            [first._id, second._id].sort()
        )
    })

    it("returns an empty collection when no user ids match", () => {
        repository.put(createUser())

        assert.deepEqual(repository.getByIds([]), [])
        assert.deepEqual(repository.getByIds(["missing"]), [])
    })

    it("rejects duplicate non-null wallet addresses", () => {
        const first = repository.put(createUser("user-1"))

        assert.throws(() => {
            repository.put({
                ...createUser("user-2"),
                address: first.address
            })
        }, /UNIQUE constraint failed/)

        assert.equal(repository.get("user-2"), undefined)
    })

    it("rejects duplicate non-null Discord ids", () => {
        const first = repository.put(createUser("user-1"))

        assert.throws(() => {
            repository.put({
                ...createUser("user-2"),
                discordId: first.discordId
            })
        }, /UNIQUE constraint failed/)

        assert.equal(repository.get("user-2"), undefined)
    })

    it("rejects updates that assign an existing address or Discord id", () => {
        const first = repository.put(createUser("user-1"))
        const second = repository.put(createUser("user-2"))

        assert.throws(() => {
            repository.put({
                ...second,
                address: first.address
            })
        }, /UNIQUE constraint failed/)

        assert.throws(() => {
            repository.put({
                ...second,
                discordId: first.discordId
            })
        }, /UNIQUE constraint failed/)

        assert.deepEqual(repository.get(first._id), first)
        assert.deepEqual(repository.get(second._id), second)
    })

    it("supports multiple users with null addresses and Discord ids", () => {
        const first = repository.put({
            _id: "user-1"
        })

        const second = repository.put({
            _id: "user-2"
        })

        assert.equal(first.address, null)
        assert.equal(second.address, null)
        assert.equal(first.discordId, null)
        assert.equal(second.discordId, null)

        assert.equal(
            repository.getByIds([first._id, second._id]).length,
            2
        )
    })

    it("requires a user id", () => {
        assert.throws(() => {
            repository.put({
                _id: null as unknown as string
            })
        }, /NOT NULL constraint failed/)
    })

    it("deletes a user without deleting unrelated users", () => {
        const first = repository.put(createUser("user-1"))
        const second = repository.put(createUser("user-2"))

        repository.delete(first)

        assert.equal(repository.get(first._id), undefined)
        assert.equal(repository.getByAddress(first.address!), undefined)
        assert.equal(repository.getByDiscordId(first.discordId!), undefined)

        assert.deepEqual(repository.get(second._id), second)
    })

    it("allows deleting a nonexistent user", () => {
        assert.doesNotThrow(() => {
            repository.delete(createUser("missing"))
        })
    })

    it("allows an address and Discord id to be reused after deletion", () => {
        const first = repository.put(createUser("user-1"))

        repository.delete(first)

        const second = repository.put({
            ...createUser("user-2"),
            address: first.address,
            discordId: first.discordId
        })

        assert.deepEqual(
            repository.getByAddress(first.address!),
            second
        )

        assert.deepEqual(
            repository.getByDiscordId(first.discordId!),
            second
        )
    })

    it("rolls back user inserts, updates, and deletions", () => {
        const first = repository.put(createUser("user-1"))
        const second = repository.put(createUser("user-2"))

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...first,
                    discordAccessToken: "updated-token"
                })

                repository.delete(second)
                repository.put(createUser("user-3"))

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(first._id), first)
        assert.deepEqual(repository.get(second._id), second)
        assert.equal(repository.get("user-3"), undefined)
    })

})