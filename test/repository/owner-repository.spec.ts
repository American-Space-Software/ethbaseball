import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { OwnerRepository } from "../../src/repository/owner-repository.js"
import type { Owner } from "../../src/repository/dtos.js"


describe("OwnerRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: OwnerRepository

    function createOwner(_id: string = "owner-1"): Owner {
        return {
            _id: _id,
            diamondBalance: "10000000000000000000",
            diamondBalanceDecimal: 10,
            offChainDiamondBalance: "20000000000000000000",
            offChainDiamondBalanceDecimal: 20,
            count: 5,
            transactionCount: 10,
            tokenIds: [1, 2, 3, 4, 5],
            lastActive: "2025-06-01T12:00:00.000Z"
        }
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<OwnerRepository>("OwnerRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when an owner does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates an owner", () => {
        const owner = createOwner()

        const saved = repository.put(owner)

        assert.deepEqual(saved, {
            ...owner,
            dateCreated: saved.dateCreated,
            lastUpdated: saved.lastUpdated
        })

        assert.ok(saved.dateCreated)
        assert.ok(saved.lastUpdated)
    })

    it("retrieves a saved owner", () => {
        const owner = repository.put(createOwner())

        assert.deepEqual(repository.get(owner._id), owner)
    })

    it("preserves the assigned wallet address", () => {
        const address = "0x1234567890123456789012345678901234567890"

        const owner = repository.put(createOwner(address))

        assert.equal(owner._id, address)
        assert.deepEqual(repository.get(address), owner)
    })

    it("supports nullable fields", () => {
        const owner = repository.put({
            _id: "owner-1"
        })

        assert.equal(owner.diamondBalance, null)
        assert.equal(owner.diamondBalanceDecimal, null)
        assert.equal(owner.offChainDiamondBalance, null)
        assert.equal(owner.offChainDiamondBalanceDecimal, null)
        assert.equal(owner.count, null)
        assert.equal(owner.transactionCount, null)
        assert.equal(owner.tokenIds, null)
        assert.equal(owner.lastActive, null)

        assert.deepEqual(repository.get(owner._id), owner)
    })

    it("supports zero balances and counts", () => {
        const owner = repository.put({
            _id: "owner-1",
            diamondBalance: "0",
            diamondBalanceDecimal: 0,
            offChainDiamondBalance: "0",
            offChainDiamondBalanceDecimal: 0,
            count: 0,
            transactionCount: 0,
            tokenIds: []
        })

        assert.equal(owner.diamondBalance, "0")
        assert.equal(owner.diamondBalanceDecimal, 0)
        assert.equal(owner.offChainDiamondBalance, "0")
        assert.equal(owner.offChainDiamondBalanceDecimal, 0)
        assert.equal(owner.count, 0)
        assert.equal(owner.transactionCount, 0)
        assert.deepEqual(owner.tokenIds, [])
    })

    it("preserves large diamond balances without losing precision", () => {
        const balance = "115792089237316195423570985008687907853269984665640564039457584007913129639935"

        const owner = repository.put({
            ...createOwner(),
            diamondBalance: balance,
            offChainDiamondBalance: balance
        })

        assert.equal(owner.diamondBalance, balance)
        assert.equal(owner.offChainDiamondBalance, balance)

        const fetched = repository.get(owner._id)

        assert.equal(fetched?.diamondBalance, balance)
        assert.equal(fetched?.offChainDiamondBalance, balance)
    })

    it("preserves fractional decimal balances", () => {
        const owner = repository.put({
            ...createOwner(),
            diamondBalanceDecimal: 12.345678,
            offChainDiamondBalanceDecimal: 0.000123
        })

        assert.equal(owner.diamondBalanceDecimal, 12.345678)
        assert.equal(owner.offChainDiamondBalanceDecimal, 0.000123)
    })

    it("supports negative balances", () => {
        const owner = repository.put({
            ...createOwner(),
            diamondBalance: "-1000000000000000000",
            diamondBalanceDecimal: -1,
            offChainDiamondBalance: "-2500000000000000000",
            offChainDiamondBalanceDecimal: -2.5
        })

        assert.equal(owner.diamondBalance, "-1000000000000000000")
        assert.equal(owner.diamondBalanceDecimal, -1)
        assert.equal(owner.offChainDiamondBalance, "-2500000000000000000")
        assert.equal(owner.offChainDiamondBalanceDecimal, -2.5)
    })

    it("stores decimal balances as text in SQLite", () => {
        const owner = repository.put(createOwner())

        const row = schemaService.getDatabase().prepare(`
            SELECT
                typeof(diamondBalanceDecimal) AS diamondType,
                typeof(offChainDiamondBalanceDecimal) AS offChainType
            FROM owner
            WHERE _id = ?
        `).get(owner._id) as {
            diamondType: string
            offChainType: string
        }

        assert.equal(row.diamondType, "text")
        assert.equal(row.offChainType, "text")
    })

    it("serializes and deserializes token ids", () => {
        const owner = repository.put({
            ...createOwner(),
            tokenIds: [10, 20, 30]
        })

        assert.deepEqual(owner.tokenIds, [10, 20, 30])
        assert.deepEqual(repository.get(owner._id)?.tokenIds, [10, 20, 30])
    })

    it("distinguishes an empty token collection from null", () => {
        const first = repository.put({
            _id: "owner-1",
            tokenIds: []
        })

        const second = repository.put({
            _id: "owner-2",
            tokenIds: null
        })

        assert.deepEqual(repository.get(first._id)?.tokenIds, [])
        assert.equal(repository.get(second._id)?.tokenIds, null)
    })

    it("updates an existing owner", () => {
        const owner = repository.put(createOwner())

        owner.diamondBalance = "15000000000000000000"
        owner.diamondBalanceDecimal = 15
        owner.offChainDiamondBalance = "30000000000000000000"
        owner.offChainDiamondBalanceDecimal = 30
        owner.count = 6
        owner.transactionCount = 11
        owner.tokenIds = [1, 2, 3, 4, 5, 6]
        owner.lastActive = "2025-06-02T12:00:00.000Z"

        const updated = repository.put(owner)

        assert.equal(updated._id, owner._id)
        assert.equal(updated.diamondBalance, owner.diamondBalance)
        assert.equal(updated.diamondBalanceDecimal, 15)
        assert.equal(updated.offChainDiamondBalance, owner.offChainDiamondBalance)
        assert.equal(updated.offChainDiamondBalanceDecimal, 30)
        assert.equal(updated.count, 6)
        assert.equal(updated.transactionCount, 11)
        assert.deepEqual(updated.tokenIds, [1, 2, 3, 4, 5, 6])
        assert.equal(updated.lastActive, owner.lastActive)

        assert.deepEqual(repository.get(owner._id), updated)
    })

    it("does not create duplicate owners when updating", () => {
        const owner = repository.put(createOwner())

        owner.count = 10

        repository.put(owner)

        assert.equal(repository.count(), 1)
    })

    it("does not modify unrelated owners when updating", () => {
        const first = repository.put(createOwner("owner-1"))
        const second = repository.put(createOwner("owner-2"))

        first.count = 20

        repository.put(first)

        assert.deepEqual(repository.get(second._id), second)
    })

    it("clears nullable fields when updating", () => {
        const owner = repository.put(createOwner())

        owner.diamondBalance = null
        owner.diamondBalanceDecimal = null
        owner.offChainDiamondBalance = null
        owner.offChainDiamondBalanceDecimal = null
        owner.count = null
        owner.transactionCount = null
        owner.tokenIds = null
        owner.lastActive = null

        const updated = repository.put(owner)

        assert.equal(updated.diamondBalance, null)
        assert.equal(updated.diamondBalanceDecimal, null)
        assert.equal(updated.offChainDiamondBalance, null)
        assert.equal(updated.offChainDiamondBalanceDecimal, null)
        assert.equal(updated.count, null)
        assert.equal(updated.transactionCount, null)
        assert.equal(updated.tokenIds, null)
        assert.equal(updated.lastActive, null)
    })

    it("preserves the original creation date when updating", () => {
        const owner = repository.put({
            ...createOwner(),
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        owner.dateCreated = "2026-01-01T00:00:00.000Z"
        owner.count = 10

        const updated = repository.put(owner)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const owner = repository.put(createOwner())

        schemaService.getDatabase().prepare(`
            UPDATE owner
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", owner._id)

        owner.count = 10

        const updated = repository.put(owner)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("lists owners by count descending", () => {
        const first = repository.put({
            _id: "owner-1",
            count: 5
        })

        const second = repository.put({
            _id: "owner-2",
            count: 20
        })

        const third = repository.put({
            _id: "owner-3",
            count: 10
        })

        assert.deepEqual(repository.listByCount(), [
            second,
            third,
            first
        ])
    })

    it("sorts null counts after numeric counts", () => {
        const first = repository.put({
            _id: "owner-1",
            count: null
        })

        const second = repository.put({
            _id: "owner-2",
            count: 0
        })

        assert.deepEqual(repository.listByCount(), [
            second,
            first
        ])
    })

    it("supports pagination when listing owners by count", () => {
        repository.put({
            _id: "owner-1",
            count: 20
        })

        const second = repository.put({
            _id: "owner-2",
            count: 10
        })

        repository.put({
            _id: "owner-3",
            count: 5
        })

        assert.deepEqual(
            repository.listByCount({ limit: 1, offset: 1 }),
            [second]
        )
    })

    it("lists owners by diamond balance descending", () => {
        const first = repository.put({
            _id: "owner-1",
            diamondBalanceDecimal: 5
        })

        const second = repository.put({
            _id: "owner-2",
            diamondBalanceDecimal: 20
        })

        const third = repository.put({
            _id: "owner-3",
            diamondBalanceDecimal: 10
        })

        assert.deepEqual(repository.listByDiamonds(), [
            second,
            third,
            first
        ])
    })

    it("sorts decimal diamond balances numerically", () => {
        repository.put({
            _id: "owner-1",
            diamondBalanceDecimal: 2
        })

        repository.put({
            _id: "owner-2",
            diamondBalanceDecimal: 100
        })

        repository.put({
            _id: "owner-3",
            diamondBalanceDecimal: 10
        })

        assert.deepEqual(
            repository.listByDiamonds().map(owner => owner.diamondBalanceDecimal),
            [100, 10, 2]
        )
    })

    it("sorts fractional diamond balances numerically", () => {
        repository.put({
            _id: "owner-1",
            diamondBalanceDecimal: 0.9
        })

        repository.put({
            _id: "owner-2",
            diamondBalanceDecimal: 0.12
        })

        repository.put({
            _id: "owner-3",
            diamondBalanceDecimal: 0.02
        })

        assert.deepEqual(
            repository.listByDiamonds().map(owner => owner.diamondBalanceDecimal),
            [0.9, 0.12, 0.02]
        )
    })

    it("sorts negative and null diamond balances", () => {
        repository.put({
            _id: "owner-1",
            diamondBalanceDecimal: null
        })

        repository.put({
            _id: "owner-2",
            diamondBalanceDecimal: -10
        })

        repository.put({
            _id: "owner-3",
            diamondBalanceDecimal: -2
        })

        repository.put({
            _id: "owner-4",
            diamondBalanceDecimal: 0
        })

        assert.deepEqual(
            repository.listByDiamonds().map(owner => owner.diamondBalanceDecimal),
            [0, -2, -10, null]
        )
    })

    it("supports pagination when listing owners by diamond balance", () => {
        repository.put({
            _id: "owner-1",
            diamondBalanceDecimal: 100
        })

        const second = repository.put({
            _id: "owner-2",
            diamondBalanceDecimal: 50
        })

        repository.put({
            _id: "owner-3",
            diamondBalanceDecimal: 10
        })

        assert.deepEqual(
            repository.listByDiamonds({ limit: 1, offset: 1 }),
            [second]
        )
    })

    it("lists owners by offchain diamond balance descending", () => {
        const first = repository.put({
            _id: "owner-1",
            diamondBalanceDecimal: 100,
            offChainDiamondBalanceDecimal: 5
        })

        const second = repository.put({
            _id: "owner-2",
            diamondBalanceDecimal: 10,
            offChainDiamondBalanceDecimal: 20
        })

        const third = repository.put({
            _id: "owner-3",
            diamondBalanceDecimal: 50,
            offChainDiamondBalanceDecimal: 10
        })

        assert.deepEqual(repository.listByOffChainDiamonds(), [
            second,
            third,
            first
        ])
    })

    it("sorts offchain decimal balances numerically", () => {
        repository.put({
            _id: "owner-1",
            offChainDiamondBalanceDecimal: 2
        })

        repository.put({
            _id: "owner-2",
            offChainDiamondBalanceDecimal: 100
        })

        repository.put({
            _id: "owner-3",
            offChainDiamondBalanceDecimal: 10
        })

        assert.deepEqual(
            repository.listByOffChainDiamonds().map(owner => owner.offChainDiamondBalanceDecimal),
            [100, 10, 2]
        )
    })

    it("supports pagination when listing owners by offchain balance", () => {
        repository.put({
            _id: "owner-1",
            offChainDiamondBalanceDecimal: 100
        })

        const second = repository.put({
            _id: "owner-2",
            offChainDiamondBalanceDecimal: 50
        })

        repository.put({
            _id: "owner-3",
            offChainDiamondBalanceDecimal: 10
        })

        assert.deepEqual(
            repository.listByOffChainDiamonds({ limit: 1, offset: 1 }),
            [second]
        )
    })

    it("returns empty collections when no owners exist", () => {
        assert.deepEqual(repository.listByCount(), [])
        assert.deepEqual(repository.listByDiamonds(), [])
        assert.deepEqual(repository.listByOffChainDiamonds(), [])
    })

    it("returns empty collections when the limit is zero", () => {
        repository.put(createOwner())

        assert.deepEqual(repository.listByCount({ limit: 0 }), [])
        assert.deepEqual(repository.listByDiamonds({ limit: 0 }), [])
        assert.deepEqual(repository.listByOffChainDiamonds({ limit: 0 }), [])
    })

    it("retrieves multiple owners by id", () => {
        const first = repository.put({
            _id: "owner-1",
            count: 5
        })

        const second = repository.put({
            _id: "owner-2",
            count: 10
        })

        repository.put({
            _id: "owner-3",
            count: 20
        })

        assert.deepEqual(
            repository.getByIds(["owner-1", "owner-2"]),
            [second, first]
        )
    })

    it("sorts owners retrieved by ids by count descending", () => {
        repository.put({
            _id: "owner-1",
            count: 5
        })

        repository.put({
            _id: "owner-2",
            count: 20
        })

        repository.put({
            _id: "owner-3",
            count: 10
        })

        assert.deepEqual(
            repository.getByIds([
                "owner-1",
                "owner-2",
                "owner-3"
            ]).map(owner => owner._id),
            ["owner-2", "owner-3", "owner-1"]
        )
    })

    it("ignores nonexistent owner ids", () => {
        const owner = repository.put(createOwner())

        assert.deepEqual(
            repository.getByIds([owner._id, "missing"]),
            [owner]
        )
    })

    it("does not return duplicate owners when ids are repeated", () => {
        const owner = repository.put(createOwner())

        assert.deepEqual(
            repository.getByIds([owner._id, owner._id]),
            [owner]
        )
    })

    it("returns an empty collection when no ids are supplied", () => {
        repository.put(createOwner())

        assert.deepEqual(repository.getByIds([]), [])
    })

    it("returns an empty collection when no ids match", () => {
        repository.put(createOwner())

        assert.deepEqual(repository.getByIds(["missing"]), [])
    })

    it("supports pagination when retrieving owners by ids", () => {
        repository.put({
            _id: "owner-1",
            count: 20
        })

        const second = repository.put({
            _id: "owner-2",
            count: 10
        })

        repository.put({
            _id: "owner-3",
            count: 5
        })

        assert.deepEqual(
            repository.getByIds(
                ["owner-1", "owner-2", "owner-3"],
                { limit: 1, offset: 1 }
            ),
            [second]
        )
    })

    it("retrieves owners updated since a specific date", () => {
        repository.put(createOwner("owner-1"))
        repository.put(createOwner("owner-2"))
        repository.put(createOwner("owner-3"))

        const statement = schemaService.getDatabase().prepare(`
            UPDATE owner
            SET lastUpdated = ?
            WHERE _id = ?
        `)

        statement.run("2025-06-01T12:00:00.000Z", "owner-1")
        statement.run("2025-06-02T12:00:00.000Z", "owner-2")
        statement.run("2025-06-03T12:00:00.000Z", "owner-3")

        const result = repository.getUpdatedSince(
            new Date("2025-06-02T12:00:00.000Z")
        )

        assert.deepEqual(
            result.map(owner => owner._id),
            ["owner-3", "owner-2"]
        )
    })

    it("includes owners updated exactly at the requested timestamp", () => {
        repository.put(createOwner())

        schemaService.getDatabase().prepare(`
            UPDATE owner
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-06-01T12:00:00.000Z", "owner-1")

        const result = repository.getUpdatedSince(
            new Date("2025-06-01T12:00:00.000Z")
        )

        assert.equal(result.length, 1)
        assert.equal(result[0]._id, "owner-1")
    })

    it("excludes owners with null last updated timestamps", () => {
        repository.put(createOwner())

        schemaService.getDatabase().prepare(`
            UPDATE owner
            SET lastUpdated = NULL
            WHERE _id = ?
        `).run("owner-1")

        assert.deepEqual(
            repository.getUpdatedSince(new Date("2025-01-01T00:00:00.000Z")),
            []
        )
    })

    it("supports pagination when retrieving updated owners", () => {
        repository.put(createOwner("owner-1"))
        repository.put(createOwner("owner-2"))

        const statement = schemaService.getDatabase().prepare(`
            UPDATE owner
            SET lastUpdated = ?
            WHERE _id = ?
        `)

        statement.run("2025-06-01T12:00:00.000Z", "owner-1")
        statement.run("2025-06-02T12:00:00.000Z", "owner-2")

        const result = repository.getUpdatedSince(
            new Date("2025-01-01T00:00:00.000Z"),
            { limit: 1, offset: 1 }
        )

        assert.equal(result.length, 1)
        assert.equal(result[0]._id, "owner-1")
    })

    it("returns an empty collection when no owners were updated", () => {
        repository.put(createOwner())

        assert.deepEqual(
            repository.getUpdatedSince(new Date("9999-01-01T00:00:00.000Z")),
            []
        )
    })

    it("returns a count of zero when no owners exist", () => {
        assert.equal(repository.count(), 0)
    })

    it("counts all owners", () => {
        repository.put(createOwner("owner-1"))
        repository.put(createOwner("owner-2"))
        repository.put(createOwner("owner-3"))

        assert.equal(repository.count(), 3)
    })

    it("inserts multiple owners in a batch", () => {
        repository.putAll([
            createOwner("owner-1"),
            createOwner("owner-2"),
            createOwner("owner-3")
        ])

        assert.equal(repository.count(), 3)
        assert.ok(repository.get("owner-1"))
        assert.ok(repository.get("owner-2"))
        assert.ok(repository.get("owner-3"))
    })

    it("updates existing owners in a batch", () => {
        const first = repository.put(createOwner("owner-1"))
        const second = repository.put(createOwner("owner-2"))

        first.count = 10
        second.count = 20

        repository.putAll([first, second])

        assert.equal(repository.count(), 2)
        assert.equal(repository.get("owner-1")?.count, 10)
        assert.equal(repository.get("owner-2")?.count, 20)
    })

    it("supports inserting and updating owners in the same batch", () => {
        const first = repository.put(createOwner("owner-1"))

        first.count = 10

        repository.putAll([
            first,
            createOwner("owner-2")
        ])

        assert.equal(repository.count(), 2)
        assert.equal(repository.get("owner-1")?.count, 10)
        assert.equal(repository.get("owner-2")?.count, 5)
    })

    it("preserves creation dates when updating owners in a batch", () => {
        const owner = repository.put({
            ...createOwner(),
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        owner.dateCreated = "2026-01-01T00:00:00.000Z"
        owner.count = 10

        repository.putAll([owner])

        assert.equal(
            repository.get(owner._id)?.dateCreated,
            "2025-01-01T00:00:00.000Z"
        )

        assert.equal(repository.get(owner._id)?.count, 10)
    })

    it("does not create duplicates when an owner appears twice in a batch", () => {
        const first = createOwner()
        const second = createOwner()

        second.count = 10

        repository.putAll([first, second])

        assert.equal(repository.count(), 1)
        assert.equal(repository.get("owner-1")?.count, 10)
    })

    it("accepts an empty batch", () => {
        assert.doesNotThrow(() => {
            repository.putAll([])
        })

        assert.equal(repository.count(), 0)
    })

    it("rejects a null owner id", () => {
        assert.throws(() => {
            repository.put({
                _id: null as unknown as string
            })
        }, /NOT NULL constraint failed/)

        assert.equal(repository.count(), 0)
    })

    it("rolls back an entire batch when a required field is null", () => {
        assert.throws(() => {
            repository.putAll([
                createOwner("owner-1"),
                {
                    _id: null as unknown as string
                }
            ])
        }, /NOT NULL constraint failed/)

        assert.equal(repository.count(), 0)
    })

    it("rolls back updates to existing owners when another record in the batch fails", () => {
        const original = repository.put(createOwner())

        assert.throws(() => {
            repository.putAll([
                {
                    ...original,
                    count: 20
                },
                {
                    _id: null as unknown as string
                }
            ])
        }, /NOT NULL constraint failed/)

        assert.deepEqual(repository.get(original._id), original)
    })

    it("commits an owner created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put(createOwner())
        })

        assert.ok(repository.get("owner-1"))
    })

    it("rolls back an owner created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put(createOwner())

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.get("owner-1"), undefined)
    })

    it("rolls back changes to an existing owner", () => {
        const original = repository.put(createOwner())

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...original,
                    count: 20,
                    diamondBalance: "50000000000000000000",
                    diamondBalanceDecimal: 50
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(original._id), original)
    })

    it("commits a batch inside a successful outer transaction", () => {
        schemaService.transaction(() => {
            repository.putAll([
                createOwner("owner-1"),
                createOwner("owner-2")
            ])
        })

        assert.equal(repository.count(), 2)
    })

    it("rolls back a batch inside a failed outer transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.putAll([
                    createOwner("owner-1"),
                    createOwner("owner-2")
                ])

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.count(), 0)
    })

})