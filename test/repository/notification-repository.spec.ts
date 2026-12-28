import { randomUUID } from "node:crypto"
import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { NotificationRepository } from "../../src/repository/notification-repository.js"
import type { Notification } from "../../src/repository/dtos.js"
import { NotificationChannel, NotificationEntityType, NotificationEventType, NotificationStatus } from "../../src/service/enums.js"


describe("NotificationRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: NotificationRepository

    const otherChannel = "TEST_CHANNEL" as NotificationChannel

    function createNotification(entityId: string = "game-1"): Notification {
        return {
            entityType: NotificationEntityType.GAME,
            entityId: entityId,
            eventType: NotificationEventType.GAME_STARTED,
            channel: NotificationChannel.DISCORD
        }
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<NotificationRepository>("NotificationRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when a notification does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates a notification with default values", () => {
        const notification = repository.create(createNotification())

        assert.ok(notification._id)
        assert.equal(notification.entityType, NotificationEntityType.GAME)
        assert.equal(notification.entityId, "game-1")
        assert.equal(notification.eventType, NotificationEventType.GAME_STARTED)
        assert.equal(notification.channel, NotificationChannel.DISCORD)
        assert.equal(notification.status, NotificationStatus.PENDING)
        assert.equal(notification.attempts, 0)
        assert.equal(notification.lastError, null)
        assert.equal(notification.processedAt, null)
        assert.equal(notification.lastAttemptedAt, null)
        assert.ok(notification.dateCreated)
        assert.ok(notification.lastUpdated)
    })

    it("retrieves a saved notification", () => {
        const notification = repository.create(createNotification())

        assert.deepEqual(repository.get(notification._id!), notification)
    })

    it("preserves an explicitly assigned id", () => {
        const notification = repository.put({
            ...createNotification(),
            _id: "notification-1"
        })

        assert.equal(notification._id, "notification-1")
        assert.deepEqual(repository.get("notification-1"), notification)
    })

    it("generates unique notification ids", () => {
        const first = repository.create(createNotification("game-1"))
        const second = repository.create(createNotification("game-2"))

        assert.ok(first._id)
        assert.ok(second._id)
        assert.notEqual(first._id, second._id)
    })

    it("supports explicitly assigned status and attempts", () => {
        const notification = repository.create({
            ...createNotification(),
            status: NotificationStatus.SENT,
            attempts: 3,
            processedAt: "2025-06-01T12:00:00.000Z",
            lastAttemptedAt: "2025-06-01T11:59:00.000Z"
        })

        assert.equal(notification.status, NotificationStatus.SENT)
        assert.equal(notification.attempts, 3)
        assert.equal(notification.processedAt, "2025-06-01T12:00:00.000Z")
        assert.equal(notification.lastAttemptedAt, "2025-06-01T11:59:00.000Z")
    })

    it("updates an existing notification", () => {
        const notification = repository.create(createNotification())

        notification.status = NotificationStatus.SENT
        notification.attempts = 1
        notification.processedAt = "2025-06-01T12:00:00.000Z"
        notification.lastAttemptedAt = "2025-06-01T11:59:00.000Z"

        const updated = repository.put(notification)

        assert.equal(updated._id, notification._id)
        assert.equal(updated.status, NotificationStatus.SENT)
        assert.equal(updated.attempts, 1)
        assert.equal(updated.processedAt, notification.processedAt)
        assert.equal(updated.lastAttemptedAt, notification.lastAttemptedAt)

        assert.deepEqual(repository.get(notification._id!), updated)
    })

    it("persists a failed notification attempt", () => {
        const notification = repository.create(createNotification())

        notification.attempts = 1
        notification.lastAttemptedAt = "2025-06-01T12:00:00.000Z"
        notification.lastError = "Discord request failed"

        const updated = repository.put(notification)

        assert.equal(updated.status, NotificationStatus.PENDING)
        assert.equal(updated.attempts, 1)
        assert.equal(updated.lastError, "Discord request failed")
        assert.equal(updated.lastAttemptedAt, notification.lastAttemptedAt)
        assert.equal(updated.processedAt, null)

        assert.deepEqual(repository.getPending(), [updated])
    })

    it("persists subsequent notification attempts", () => {
        const notification = repository.create({
            ...createNotification(),
            attempts: 2,
            lastError: "Previous attempt failed"
        })

        notification.attempts = 3
        notification.lastError = "Another attempt failed"

        const updated = repository.put(notification)

        assert.equal(updated.attempts, 3)
        assert.equal(updated.lastError, "Another attempt failed")
    })

    it("clears the last error after a successful attempt", () => {
        const notification = repository.create({
            ...createNotification(),
            attempts: 1,
            lastError: "Previous attempt failed"
        })

        notification.attempts = 2
        notification.status = NotificationStatus.SENT
        notification.lastError = null
        notification.processedAt = "2025-06-01T12:00:00.000Z"

        const updated = repository.put(notification)

        assert.equal(updated.status, NotificationStatus.SENT)
        assert.equal(updated.attempts, 2)
        assert.equal(updated.lastError, null)
        assert.ok(updated.processedAt)
    })

    it("supports clearing nullable fields", () => {
        const notification = repository.create({
            ...createNotification(),
            lastError: "Error",
            processedAt: "2025-06-01T12:00:00.000Z",
            lastAttemptedAt: "2025-06-01T12:00:00.000Z"
        })

        notification.lastError = null
        notification.processedAt = null
        notification.lastAttemptedAt = null

        const updated = repository.put(notification)

        assert.equal(updated.lastError, null)
        assert.equal(updated.processedAt, null)
        assert.equal(updated.lastAttemptedAt, null)
    })

    it("preserves the original creation date when updating", () => {
        const notification = repository.put({
            ...createNotification(),
            _id: randomUUID(),
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        notification.dateCreated = "2026-01-01T00:00:00.000Z"
        notification.attempts = 1

        const updated = repository.put(notification)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const notification = repository.create(createNotification())

        schemaService.getDatabase().prepare(`
            UPDATE notification
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", notification._id)

        notification.attempts = 1

        const updated = repository.put(notification)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("does not create duplicate records when updating a notification", () => {
        const notification = repository.create(createNotification())

        notification.attempts = 1

        repository.put(notification)

        assert.equal(repository.getPending().length, 1)
    })

    it("does not modify unrelated notifications when updating", () => {
        const first = repository.create(createNotification("game-1"))
        const second = repository.create(createNotification("game-2"))

        first.attempts = 1
        first.status = NotificationStatus.SENT

        repository.put(first)

        assert.deepEqual(repository.get(second._id!), second)
    })

    it("rejects duplicate entity event channel combinations", () => {
        repository.create(createNotification())

        assert.throws(() => {
            repository.create(createNotification())
        }, /UNIQUE constraint failed/)

        assert.equal(repository.getPending().length, 1)
    })

    it("rejects updates that create duplicate entity event channel combinations", () => {
        const first = repository.create(createNotification("game-1"))
        const second = repository.create(createNotification("game-2"))

        assert.throws(() => {
            repository.put({
                ...second,
                entityId: first.entityId
            })
        }, /UNIQUE constraint failed/)

        assert.deepEqual(repository.get(first._id!), first)
        assert.deepEqual(repository.get(second._id!), second)
    })

    it("supports different event types for the same entity and channel", () => {
        const first = repository.create(createNotification())

        const second = repository.create({
            ...createNotification(),
            eventType: NotificationEventType.GAME_FINISHED
        })

        assert.notEqual(first._id, second._id)
        assert.equal(repository.getPending().length, 2)
    })

    it("supports different channels for the same entity and event", () => {
        const first = repository.create(createNotification())

        const second = repository.create({
            ...createNotification(),
            channel: otherChannel
        })

        assert.notEqual(first._id, second._id)
        assert.equal(repository.getPending().length, 2)
    })

    it("supports different entity types sharing the same entity id", () => {
        const first = repository.create(createNotification())

        const second = repository.create({
            ...createNotification(),
            entityType: NotificationEntityType.TEAM
        })

        assert.notEqual(first._id, second._id)
        assert.equal(repository.getPending().length, 2)
    })

    it("rejects a null entity id", () => {
        assert.throws(() => {
            repository.create({
                ...createNotification(),
                entityId: null as unknown as string
            })
        }, /NOT NULL constraint failed/)
    })

    it("defaults a null status", () => {
        const saved = repository.create({
            ...createNotification(),
            status: null as unknown as NotificationStatus
        })
        assert.equal(saved.status, NotificationStatus.PENDING)
    })

    it("defaults a null attempts", () => {
        const saved = repository.create({
            ...createNotification(),
            attempts: null as unknown as number
        })
        assert.equal(saved.attempts, 0)
    })

    it("retrieves pending notifications", () => {
        const first = repository.create(createNotification("game-1"))
        const second = repository.create(createNotification("game-2"))

        repository.create({
            ...createNotification("game-3"),
            status: NotificationStatus.SENT
        })

        const result = repository.getPending()

        assert.equal(result.length, 2)
        assert.deepEqual(
            result.map(notification => notification._id).sort(),
            [first._id, second._id].sort()
        )
    })

    it("sorts pending notifications by creation date ascending", () => {
        const third = repository.put({
            ...createNotification("game-3"),
            _id: randomUUID(),
            dateCreated: "2025-06-03T12:00:00.000Z"
        })

        const first = repository.put({
            ...createNotification("game-1"),
            _id: randomUUID(),
            dateCreated: "2025-06-01T12:00:00.000Z"
        })

        const second = repository.put({
            ...createNotification("game-2"),
            _id: randomUUID(),
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        assert.deepEqual(repository.getPending(), [
            first,
            second,
            third
        ])
    })

    it("includes previously failed notifications in pending results", () => {
        const notification = repository.create({
            ...createNotification(),
            attempts: 3,
            lastError: "Previous attempt failed"
        })

        assert.deepEqual(repository.getPending(), [notification])
    })

    it("excludes a notification from pending results after it is sent", () => {
        const notification = repository.create(createNotification())

        assert.deepEqual(repository.getPending(), [notification])

        notification.status = NotificationStatus.SENT

        repository.put(notification)

        assert.deepEqual(repository.getPending(), [])
    })

    it("limits the number of pending notifications returned", () => {
        const first = repository.put({
            ...createNotification("game-1"),
            _id: randomUUID(),
            dateCreated: "2025-06-01T12:00:00.000Z"
        })

        repository.put({
            ...createNotification("game-2"),
            _id: randomUUID(),
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        assert.deepEqual(repository.getPending({ limit: 1 }), [first])
    })

    it("supports pagination of pending notifications", () => {
        repository.put({
            ...createNotification("game-1"),
            _id: randomUUID(),
            dateCreated: "2025-06-01T12:00:00.000Z"
        })

        const second = repository.put({
            ...createNotification("game-2"),
            _id: randomUUID(),
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        repository.put({
            ...createNotification("game-3"),
            _id: randomUUID(),
            dateCreated: "2025-06-03T12:00:00.000Z"
        })

        assert.deepEqual(
            repository.getPending({ limit: 1, offset: 1 }),
            [second]
        )
    })

    it("returns an empty collection when the pending limit is zero", () => {
        repository.create(createNotification())

        assert.deepEqual(repository.getPending({ limit: 0 }), [])
    })

    it("returns an empty collection when no pending notifications exist", () => {
        repository.create({
            ...createNotification(),
            status: NotificationStatus.SENT
        })

        assert.deepEqual(repository.getPending(), [])
    })

    it("retrieves pending notifications by channel", () => {
        const discord = repository.create(createNotification())

        const other = repository.create({
            ...createNotification(),
            channel: otherChannel
        })

        assert.deepEqual(
            repository.getPendingByChannel(NotificationChannel.DISCORD),
            [discord]
        )

        assert.deepEqual(
            repository.getPendingByChannel(otherChannel),
            [other]
        )
    })

    it("excludes sent notifications when retrieving pending notifications by channel", () => {
        const pending = repository.create(createNotification("game-1"))

        repository.create({
            ...createNotification("game-2"),
            status: NotificationStatus.SENT
        })

        assert.deepEqual(
            repository.getPendingByChannel(NotificationChannel.DISCORD),
            [pending]
        )
    })

    it("sorts pending notifications by channel and creation date ascending", () => {
        const second = repository.put({
            ...createNotification("game-2"),
            _id: randomUUID(),
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        const first = repository.put({
            ...createNotification("game-1"),
            _id: randomUUID(),
            dateCreated: "2025-06-01T12:00:00.000Z"
        })

        assert.deepEqual(
            repository.getPendingByChannel(NotificationChannel.DISCORD),
            [first, second]
        )
    })

    it("limits pending notifications returned for a channel", () => {
        const first = repository.put({
            ...createNotification("game-1"),
            _id: randomUUID(),
            dateCreated: "2025-06-01T12:00:00.000Z"
        })

        repository.put({
            ...createNotification("game-2"),
            _id: randomUUID(),
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        assert.deepEqual(
            repository.getPendingByChannel(NotificationChannel.DISCORD, { limit: 1 }),
            [first]
        )
    })

    it("supports pagination of pending notifications by channel", () => {
        repository.put({
            ...createNotification("game-1"),
            _id: randomUUID(),
            dateCreated: "2025-06-01T12:00:00.000Z"
        })

        const second = repository.put({
            ...createNotification("game-2"),
            _id: randomUUID(),
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        assert.deepEqual(
            repository.getPendingByChannel(NotificationChannel.DISCORD, { limit: 1, offset: 1 }),
            [second]
        )
    })

    it("returns an empty collection when a channel has no pending notifications", () => {
        repository.create(createNotification())

        assert.deepEqual(
            repository.getPendingByChannel(otherChannel),
            []
        )
    })

    it("retrieves notifications belonging to an entity", () => {
        const started = repository.create(createNotification())

        const finished = repository.create({
            ...createNotification(),
            eventType: NotificationEventType.GAME_FINISHED
        })

        repository.create(createNotification("game-2"))

        const result = repository.getByEntity(
            NotificationEntityType.GAME,
            "game-1"
        )

        assert.equal(result.length, 2)

        assert.deepEqual(
            result.map(notification => notification._id).sort(),
            [started._id, finished._id].sort()
        )
    })

    it("filters notifications by both entity type and entity id", () => {
        const gameNotification = repository.create(createNotification())

        const teamNotification = repository.create({
            ...createNotification(),
            entityType: NotificationEntityType.TEAM,
            eventType: NotificationEventType.FRANCHISE_CREATED
        })

        assert.deepEqual(
            repository.getByEntity(NotificationEntityType.GAME, "game-1"),
            [gameNotification]
        )

        assert.deepEqual(
            repository.getByEntity(NotificationEntityType.TEAM, "game-1"),
            [teamNotification]
        )
    })

    it("includes sent notifications when retrieving by entity", () => {
        const notification = repository.create({
            ...createNotification(),
            status: NotificationStatus.SENT
        })

        assert.deepEqual(
            repository.getByEntity(NotificationEntityType.GAME, "game-1"),
            [notification]
        )
    })

    it("includes notifications from different channels when retrieving by entity", () => {
        repository.create(createNotification())

        repository.create({
            ...createNotification(),
            channel: otherChannel
        })

        assert.equal(
            repository.getByEntity(NotificationEntityType.GAME, "game-1").length,
            2
        )
    })

    it("returns an empty collection when no notifications match an entity", () => {
        repository.create(createNotification())

        assert.deepEqual(
            repository.getByEntity(NotificationEntityType.GAME, "missing"),
            []
        )
    })

    it("retrieves a notification by entity event and channel", () => {
        const notification = repository.create(createNotification())

        repository.create({
            ...createNotification(),
            eventType: NotificationEventType.GAME_FINISHED
        })

        repository.create({
            ...createNotification(),
            channel: otherChannel
        })

        assert.deepEqual(
            repository.getByEntityEventChannel(
                NotificationEntityType.GAME,
                "game-1",
                NotificationEventType.GAME_STARTED,
                NotificationChannel.DISCORD
            ),
            notification
        )
    })

    it("returns undefined when the entity type does not match", () => {
        repository.create(createNotification())

        assert.equal(
            repository.getByEntityEventChannel(
                NotificationEntityType.TEAM,
                "game-1",
                NotificationEventType.GAME_STARTED,
                NotificationChannel.DISCORD
            ),
            undefined
        )
    })

    it("returns undefined when the entity id does not match", () => {
        repository.create(createNotification())

        assert.equal(
            repository.getByEntityEventChannel(
                NotificationEntityType.GAME,
                "missing",
                NotificationEventType.GAME_STARTED,
                NotificationChannel.DISCORD
            ),
            undefined
        )
    })

    it("returns undefined when the event type does not match", () => {
        repository.create(createNotification())

        assert.equal(
            repository.getByEntityEventChannel(
                NotificationEntityType.GAME,
                "game-1",
                NotificationEventType.GAME_FINISHED,
                NotificationChannel.DISCORD
            ),
            undefined
        )
    })

    it("returns undefined when the channel does not match", () => {
        repository.create(createNotification())

        assert.equal(
            repository.getByEntityEventChannel(
                NotificationEntityType.GAME,
                "game-1",
                NotificationEventType.GAME_STARTED,
                otherChannel
            ),
            undefined
        )
    })

    it("retrieves sent notifications by entity event and channel", () => {
        const notification = repository.create({
            ...createNotification(),
            status: NotificationStatus.SENT
        })

        assert.deepEqual(
            repository.getByEntityEventChannel(
                NotificationEntityType.GAME,
                "game-1",
                NotificationEventType.GAME_STARTED,
                NotificationChannel.DISCORD
            ),
            notification
        )
    })

    it("retrieves multiple notifications by id", () => {
        const first = repository.create(createNotification("game-1"))
        const second = repository.create(createNotification("game-2"))

        repository.create(createNotification("game-3"))

        const result = repository.getByIds([
            first._id!,
            second._id!
        ])

        assert.equal(result.length, 2)

        assert.deepEqual(
            result.map(notification => notification._id).sort(),
            [first._id, second._id].sort()
        )
    })

    it("ignores nonexistent notification ids", () => {
        const notification = repository.create(createNotification())

        assert.deepEqual(
            repository.getByIds([notification._id!, "missing"]),
            [notification]
        )
    })

    it("does not return duplicate notifications when ids are repeated", () => {
        const notification = repository.create(createNotification())

        assert.deepEqual(
            repository.getByIds([
                notification._id!,
                notification._id!
            ]),
            [notification]
        )
    })

    it("returns an empty collection when no ids are supplied", () => {
        repository.create(createNotification())

        assert.deepEqual(repository.getByIds([]), [])
    })

    it("returns an empty collection when no ids match", () => {
        repository.create(createNotification())

        assert.deepEqual(repository.getByIds(["missing"]), [])
    })

    it("commits a notification created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put({
                ...createNotification(),
                _id: "notification-1"
            })
        })

        assert.ok(repository.get("notification-1"))
    })

    it("rolls back a notification created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...createNotification(),
                    _id: "notification-1"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.get("notification-1"), undefined)
    })

    it("rolls back changes to an existing notification", () => {
        const original = repository.create(createNotification())

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...original,
                    status: NotificationStatus.SENT,
                    attempts: 1,
                    processedAt: "2025-06-01T12:00:00.000Z"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(original._id!), original)
    })

    it("rolls back earlier inserts when a duplicate notification causes a transaction to fail", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.create(createNotification())
                repository.create(createNotification())
            })
        }, /UNIQUE constraint failed/)

        assert.deepEqual(repository.getPending(), [])
    })

    it("creates a batch with unique ids and default values", () => {
        repository.createAll([createNotification("a"), createNotification("b")])
        const records = repository.getPending()
        assert.equal(records.length, 2)
        assert.notEqual(records[0]._id, records[1]._id)
        for (const record of records) {
            assert.ok(record._id)
            assert.equal(record.status, NotificationStatus.PENDING)
            assert.equal(record.attempts, 0)
            assert.equal(record.lastError, null)
            assert.ok(record.dateCreated)
            assert.ok(record.lastUpdated)
        }
        repository.createAll([])
        assert.equal(repository.getPending().length, 2)
    })

    it("rolls back a batch containing a duplicate notification", () => {
        const original = repository.create(createNotification("existing"))
        assert.throws(() => repository.createAll([
            createNotification("new"),
            createNotification("existing")
        ]), /UNIQUE constraint failed/)
        assert.deepEqual(repository.getPending(), [original])
    })

})
