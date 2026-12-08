import assert from "node:assert/strict"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"

import { TransactionRepository } from "../../src/repository/transaction-repository.js"
import type { Transaction } from "../../src/repository/dtos.js"


describe("TransactionRepository", () => {

    let repository: TransactionRepository
    let schemaService: SchemaService

    function createTransaction(_id: string = "transaction-1", blockNumber: number = 100, transactionIndex: number = 0): Transaction {
        return {
            _id: _id,
            hash: _id,
            blockHash: "block-hash",
            blockNumber: blockNumber,
            transactionIndex: transactionIndex,
            data: "0x1234",
            from: "address-1",
            gasLimit: "21000",
            gasPrice: "1000000000",
            nonce: 1,
            value: "1000000000000000000",
            networkId: 1,
            r: "signature-r",
            s: "signature-s",
            v: 27,
            raw: "0x5678",
            receipt: {
                to: "address-2",
                contractAddress: null,
                cumulativeGasUsed: "42000",
                effectiveGasPrice: "1000000000",
                gasUsed: "21000",
                logs: [
                    {
                        address: "contract-address",
                        data: "0x",
                        topics: ["topic-1", "topic-2"]
                    }
                ]
            }
        }
    }

    beforeEach(async () => {
        const container = getContainer()

        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<TransactionRepository>("TransactionRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when a transaction does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates and retrieves a transaction", () => {
        const original = createTransaction()
        const transaction = repository.put(original)

        assert.equal(transaction._id, original._id)
        assert.equal(transaction.hash, original.hash)
        assert.equal(transaction.blockHash, original.blockHash)
        assert.equal(transaction.blockNumber, original.blockNumber)
        assert.equal(transaction.transactionIndex, original.transactionIndex)
        assert.equal(transaction.from, original.from)
        assert.equal(transaction.data, original.data)
        assert.equal(transaction.nonce, original.nonce)
        assert.equal(transaction.networkId, original.networkId)
        assert.equal(transaction.r, original.r)
        assert.equal(transaction.s, original.s)
        assert.equal(transaction.v, original.v)
        assert.equal(transaction.raw, original.raw)

        assert.deepEqual(transaction.receipt, original.receipt)

        assert.ok(transaction.dateCreated)
        assert.ok(transaction.lastUpdated)

        assert.deepEqual(repository.get(transaction._id), transaction)
    })

    it("preserves large blockchain integer values without precision loss", () => {
        const transaction = repository.put({
            ...createTransaction(),
            gasLimit: "123456789012345678901234567890",
            gasPrice: "987654321098765432109876543210",
            value: ((1n << 256n) - 1n).toString()
        })

        const fetched = repository.get(transaction._id)!

        assert.equal(fetched.gasLimit, transaction.gasLimit)
        assert.equal(fetched.gasPrice, transaction.gasPrice)
        assert.equal(fetched.value, transaction.value)
    })

    it("preserves transaction receipt JSON", () => {
        const original = createTransaction()
        const transaction = repository.put(original)

        assert.deepEqual(
            repository.get(transaction._id)?.receipt,
            original.receipt
        )
    })

    it("supports nullable fields", () => {
        const transaction = repository.put({
            _id: "transaction-1"
        })

        assert.equal(transaction._rev, null)
        assert.equal(transaction.hash, null)
        assert.equal(transaction.blockHash, null)
        assert.equal(transaction.blockNumber, null)
        assert.equal(transaction.transactionIndex, null)
        assert.equal(transaction.data, null)
        assert.equal(transaction.from, null)
        assert.equal(transaction.gasLimit, null)
        assert.equal(transaction.gasPrice, null)
        assert.equal(transaction.nonce, null)
        assert.equal(transaction.value, null)
        assert.equal(transaction.networkId, null)
        assert.equal(transaction.r, null)
        assert.equal(transaction.s, null)
        assert.equal(transaction.v, null)
        assert.equal(transaction.raw, null)
        assert.equal(transaction.receipt, null)
    })

    it("preserves zero values", () => {
        const transaction = repository.put({
            ...createTransaction(),
            blockNumber: 0,
            transactionIndex: 0,
            nonce: 0,
            networkId: 0,
            v: 0,
            gasLimit: "0",
            gasPrice: "0",
            value: "0"
        })

        assert.equal(transaction.blockNumber, 0)
        assert.equal(transaction.transactionIndex, 0)
        assert.equal(transaction.nonce, 0)
        assert.equal(transaction.networkId, 0)
        assert.equal(transaction.v, 0)
        assert.equal(transaction.gasLimit, "0")
        assert.equal(transaction.gasPrice, "0")
        assert.equal(transaction.value, "0")
    })

    it("updates an existing transaction", () => {
        const transaction = repository.put(createTransaction())

        transaction.blockNumber = 200
        transaction.transactionIndex = 5
        transaction.gasPrice = "2000000000"
        transaction.value = "5000000000000000000"

        const updated = repository.put(transaction)

        assert.equal(updated._id, transaction._id)
        assert.equal(updated.blockNumber, 200)
        assert.equal(updated.transactionIndex, 5)
        assert.equal(updated.gasPrice, "2000000000")
        assert.equal(updated.value, "5000000000000000000")

        assert.deepEqual(repository.get(transaction._id), updated)
        assert.equal(repository.list(100, 0).length, 1)
    })

    it("clears nullable fields when updating", () => {
        const transaction = repository.put(createTransaction())

        transaction.gasLimit = null
        transaction.gasPrice = null
        transaction.value = null
        transaction.receipt = null
        transaction.blockHash = null

        const updated = repository.put(transaction)

        assert.equal(updated.gasLimit, null)
        assert.equal(updated.gasPrice, null)
        assert.equal(updated.value, null)
        assert.equal(updated.receipt, null)
        assert.equal(updated.blockHash, null)
    })

    it("preserves the original creation date when updating", () => {
        const transaction = repository.put({
            ...createTransaction(),
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        transaction.dateCreated = "2026-01-01T00:00:00.000Z"
        transaction.blockNumber = 200

        const updated = repository.put(transaction)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp", () => {
        const transaction = repository.put(createTransaction())

        schemaService.getDatabase().prepare(`
            UPDATE "transaction"
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", transaction._id)

        transaction.blockNumber = 200

        const updated = repository.put(transaction)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("requires a transaction id", () => {
        assert.throws(() => {
            repository.put({
                _id: null as unknown as string
            })
        }, /NOT NULL constraint failed/)
    })

    it("inserts multiple transactions", () => {
        const first = createTransaction("transaction-1", 100, 0)
        const second = createTransaction("transaction-2", 100, 1)
        const third = createTransaction("transaction-3", 101, 0)

        repository.putAll([first, second, third])

        assert.ok(repository.get(first._id))
        assert.ok(repository.get(second._id))
        assert.ok(repository.get(third._id))

        assert.equal(repository.list(100, 0).length, 3)
    })

    it("inserts and updates transactions in the same batch", () => {
        const first = repository.put(
            createTransaction("transaction-1")
        )

        first.blockNumber = 200

        repository.putAll([
            first,
            createTransaction("transaction-2", 201)
        ])

        assert.equal(repository.get(first._id)?.blockNumber, 200)
        assert.equal(repository.get("transaction-2")?.blockNumber, 201)
        assert.equal(repository.list(100, 0).length, 2)
    })

    it("supports an empty batch", () => {
        assert.doesNotThrow(() => {
            repository.putAll([])
        })

        assert.deepEqual(repository.list(100, 0), [])
    })

    it("rolls back an entire batch when a transaction fails", () => {
        const original = repository.put(createTransaction())

        assert.throws(() => {
            repository.putAll([
                {
                    ...original,
                    blockNumber: 200
                },
                createTransaction("transaction-2"),
                {
                    _id: null as unknown as string
                }
            ])
        }, /NOT NULL constraint failed/)

        assert.deepEqual(repository.get(original._id), original)
        assert.equal(repository.get("transaction-2"), undefined)
    })

    it("lists transactions by block number and transaction index descending", () => {
        const first = repository.put(
            createTransaction("transaction-1", 100, 0)
        )

        const second = repository.put(
            createTransaction("transaction-2", 100, 1)
        )

        const third = repository.put(
            createTransaction("transaction-3", 101, 0)
        )

        const fourth = repository.put(
            createTransaction("transaction-4", 101, 2)
        )

        assert.deepEqual(repository.list(100, 0), [
            fourth,
            third,
            second,
            first
        ])
    })

    it("supports transaction list pagination", () => {
        const first = repository.put(
            createTransaction("transaction-1", 100)
        )

        const second = repository.put(
            createTransaction("transaction-2", 101)
        )

        const third = repository.put(
            createTransaction("transaction-3", 102)
        )

        assert.deepEqual(repository.list(2, 0), [third, second])
        assert.deepEqual(repository.list(2, 2), [first])
        assert.deepEqual(repository.list(2, 3), [])
        assert.deepEqual(repository.list(0, 0), [])
    })

    it("retrieves transactions between inclusive block boundaries", () => {
        repository.putAll([
            createTransaction("transaction-1", 99),
            createTransaction("transaction-2", 100),
            createTransaction("transaction-3", 101),
            createTransaction("transaction-4", 102),
            createTransaction("transaction-5", 103)
        ])

        const results = repository.findBetweenBlocks(100, 102)

        assert.deepEqual(
            results.map(transaction => transaction._id).sort(),
            [
                "transaction-2",
                "transaction-3",
                "transaction-4"
            ]
        )
    })

    it("retrieves multiple transactions from the same block", () => {
        repository.putAll([
            createTransaction("transaction-1", 100, 0),
            createTransaction("transaction-2", 100, 1),
            createTransaction("transaction-3", 101, 0)
        ])

        const results = repository.findBetweenBlocks(100, 100)

        assert.equal(results.length, 2)

        assert.ok(results.every(transaction => {
            return transaction.blockNumber === 100
        }))
    })

    it("returns an empty collection when no blocks match", () => {
        repository.put(createTransaction())

        assert.deepEqual(repository.findBetweenBlocks(200, 300), [])
        assert.deepEqual(repository.findBetweenBlocks(200, 100), [])
    })

    it("excludes transactions without block numbers from block range queries", () => {
        repository.put({
            ...createTransaction(),
            blockNumber: null
        })

        assert.deepEqual(repository.findBetweenBlocks(0, 1000), [])
    })

    it("removes a transaction without removing unrelated transactions", () => {
        const first = repository.put(
            createTransaction("transaction-1")
        )

        const second = repository.put(
            createTransaction("transaction-2")
        )

        repository.remove(first)

        assert.equal(repository.get(first._id), undefined)
        assert.deepEqual(repository.get(second._id), second)
    })

    it("allows removing a nonexistent transaction", () => {
        assert.doesNotThrow(() => {
            repository.remove(createTransaction("missing"))
        })
    })

    it("rolls back transaction inserts, updates, and removals", () => {
        const first = repository.put(
            createTransaction("transaction-1")
        )

        const second = repository.put(
            createTransaction("transaction-2")
        )

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...first,
                    blockNumber: 200
                })

                repository.remove(second)

                repository.put(
                    createTransaction("transaction-3")
                )

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(first._id), first)
        assert.deepEqual(repository.get(second._id), second)
        assert.equal(repository.get("transaction-3"), undefined)
    })

})