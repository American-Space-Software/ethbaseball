import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { BlockRepository } from "../../src/repository/block-repository.js"
import type { Block } from "../../src/repository/dtos.js"


describe("BlockRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: BlockRepository

    function createBlock(blockNumber: number): Block {
        return {
            _id: blockNumber.toString(),
            number: blockNumber,
            hash: `hash-${blockNumber}`,
            parentHash: `hash-${blockNumber - 1}`,
            ethUSDPrice: 2500,
            timestamp: 1700000000 + blockNumber,
            nonce: "0x0000000000000000",
            difficulty: "0",
            gasLimit: "30000000",
            gasUsed: "15000000",
            miner: "0x0000000000000000000000000000000000000000",
            extraData: "0x",
            baseFeePerGas: "1000000000"
        }
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<BlockRepository>("BlockRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when a block does not exist", () => {
        assert.equal(repository.get(100), undefined)
    })

    it("creates a block", () => {
        const block = createBlock(100)

        const saved = repository.put(block)

        assert.equal(saved._id, "100")
        assert.equal(saved.number, 100)
        assert.equal(saved.hash, block.hash)
        assert.equal(saved.parentHash, block.parentHash)
        assert.equal(saved.ethUSDPrice, block.ethUSDPrice)
        assert.equal(saved.timestamp, block.timestamp)
        assert.equal(saved.nonce, block.nonce)
        assert.equal(saved.difficulty, block.difficulty)
        assert.equal(saved.gasLimit, block.gasLimit)
        assert.equal(saved.gasUsed, block.gasUsed)
        assert.equal(saved.miner, block.miner)
        assert.equal(saved.extraData, block.extraData)
        assert.equal(saved.baseFeePerGas, block.baseFeePerGas)
        assert.ok(saved.dateCreated)
        assert.ok(saved.lastUpdated)
    })

    it("uses the block number as the id when no id is supplied", () => {
        const block = createBlock(100)

        delete block._id

        const saved = repository.put(block)

        assert.equal(saved._id, "100")
    })

    it("retrieves a saved block", () => {
        const block = repository.put(createBlock(100))

        assert.deepEqual(repository.get(100), block)
    })

    it("updates an existing block", () => {
        const block = repository.put(createBlock(100))

        block.ethUSDPrice = 3000
        block.hash = "updated-hash"
        block.gasUsed = "20000000"

        repository.put(block)

        const saved = repository.get(100)

        assert.equal(saved?.ethUSDPrice, 3000)
        assert.equal(saved?.hash, "updated-hash")
        assert.equal(saved?.gasUsed, "20000000")
    })

    it("preserves large gas values without losing precision", () => {
        const block = createBlock(100)

        block.gasLimit = "123456789012345678901234567890"
        block.gasUsed = "987654321098765432109876543210"
        block.baseFeePerGas = "999999999999999999999999999999"

        repository.put(block)

        const saved = repository.get(100)

        assert.equal(saved?.gasLimit, block.gasLimit)
        assert.equal(saved?.gasUsed, block.gasUsed)
        assert.equal(saved?.baseFeePerGas, block.baseFeePerGas)
    })

    it("supports nullable fields", () => {
        repository.put({
            number: 100,
            timestamp: 1700000000
        })

        const saved = repository.get(100)

        assert.equal(saved?.hash, null)
        assert.equal(saved?.parentHash, null)
        assert.equal(saved?.ethUSDPrice, null)
        assert.equal(saved?.nonce, null)
        assert.equal(saved?.difficulty, null)
        assert.equal(saved?.gasLimit, null)
        assert.equal(saved?.gasUsed, null)
        assert.equal(saved?.miner, null)
        assert.equal(saved?.extraData, null)
        assert.equal(saved?.baseFeePerGas, null)
    })

    it("preserves the original creation date when updating", () => {
        const block = createBlock(100)

        block.dateCreated = "2025-01-01T00:00:00.000Z"

        repository.put(block)

        block.dateCreated = "2026-01-01T00:00:00.000Z"

        const updated = repository.put(block)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const block = repository.put(createBlock(100))

        schemaService.getDatabase().prepare(`
            UPDATE block
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", block._id)

        block.ethUSDPrice = 3000

        const updated = repository.put(block)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("creates multiple blocks", () => {
        repository.putAll([
            createBlock(100),
            createBlock(101),
            createBlock(102)
        ])

        assert.ok(repository.get(100))
        assert.ok(repository.get(101))
        assert.ok(repository.get(102))
    })

    it("updates existing blocks through putAll", () => {
        const block = repository.put(createBlock(100))

        block.ethUSDPrice = 3000

        repository.putAll([
            block,
            createBlock(101)
        ])

        assert.equal(repository.get(100)?.ethUSDPrice, 3000)
        assert.ok(repository.get(101))
    })

    it("accepts an empty collection of blocks", () => {
        repository.putAll([])

        assert.deepEqual(repository.findBetweenBlocks(100, 200), [])
    })

    it("removes a block", () => {
        const block = repository.put(createBlock(100))

        repository.remove(block)

        assert.equal(repository.get(100), undefined)
    })

    it("does not remove unrelated blocks", () => {
        const block = repository.put(createBlock(100))

        repository.put(createBlock(101))

        repository.remove(block)

        assert.equal(repository.get(100), undefined)
        assert.ok(repository.get(101))
    })

    it("finds blocks within an inclusive range", () => {
        repository.putAll([
            createBlock(99),
            createBlock(100),
            createBlock(101),
            createBlock(102),
            createBlock(103)
        ])

        const blocks = repository.findBetweenBlocks(100, 102)

        assert.deepEqual(
            blocks.map(block => block.number),
            [100, 101, 102]
        )
    })

    it("sorts blocks numerically across different digit lengths", () => {
        repository.putAll([
            createBlock(100),
            createBlock(10),
            createBlock(9),
            createBlock(99)
        ])

        const blocks = repository.findBetweenBlocks(9, 100)

        assert.deepEqual(
            blocks.map(block => block.number),
            [9, 10, 99, 100]
        )
    })

    it("supports a range containing a single block", () => {
        repository.putAll([
            createBlock(100),
            createBlock(101),
            createBlock(102)
        ])

        const blocks = repository.findBetweenBlocks(101, 101)

        assert.equal(blocks.length, 1)
        assert.equal(blocks[0].number, 101)
    })

    it("returns an empty collection when no blocks match", () => {
        repository.put(createBlock(100))

        assert.deepEqual(repository.findBetweenBlocks(200, 300), [])
    })

    it("returns an empty collection for a reversed range", () => {
        repository.put(createBlock(100))

        assert.deepEqual(repository.findBetweenBlocks(200, 50), [])
    })

    it("commits blocks created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put(createBlock(100))
            repository.put(createBlock(101))
        })

        assert.ok(repository.get(100))
        assert.ok(repository.get(101))
    })

    it("rolls back blocks created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put(createBlock(100))
                repository.put(createBlock(101))

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.get(100), undefined)
        assert.equal(repository.get(101), undefined)
    })

    it("rolls back putAll inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.putAll([
                    createBlock(100),
                    createBlock(101)
                ])

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.get(100), undefined)
        assert.equal(repository.get(101), undefined)
    })

    it("rolls back a removed block inside a failed transaction", () => {
        const block = repository.put(createBlock(100))

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.remove(block)

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(100), block)
    })

})