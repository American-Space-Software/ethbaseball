import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { ContractStateRepository } from "../../src/repository/contract-state-repository.js"


describe("ContractStateRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: ContractStateRepository

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<ContractStateRepository>("ContractStateRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when a contract state does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates a contract state", () => {
        const contractState = repository.put({
            _id: "contract-1",
            indexRate: 100,
            startBlock: 1000,
            lastIndexedBlock: 1500
        })

        assert.equal(contractState._id, "contract-1")
        assert.equal(contractState.indexRate, 100)
        assert.equal(contractState.startBlock, 1000)
        assert.equal(contractState.lastIndexedBlock, 1500)
        assert.ok(contractState.dateCreated)
        assert.ok(contractState.lastUpdated)
    })

    it("retrieves a saved contract state", () => {
        const contractState = repository.put({
            _id: "contract-1",
            indexRate: 100,
            startBlock: 1000,
            lastIndexedBlock: 1500
        })

        assert.deepEqual(repository.get(contractState._id), contractState)
    })

    it("updates an existing contract state", () => {
        const contractState = repository.put({
            _id: "contract-1",
            indexRate: 100,
            startBlock: 1000,
            lastIndexedBlock: 1500
        })

        contractState.indexRate = 200
        contractState.startBlock = 2000
        contractState.lastIndexedBlock = 2500

        repository.put(contractState)

        const saved = repository.get("contract-1")

        assert.equal(saved?.indexRate, 200)
        assert.equal(saved?.startBlock, 2000)
        assert.equal(saved?.lastIndexedBlock, 2500)
    })

    it("supports multiple contract states", () => {
        const first = repository.put({
            _id: "contract-1",
            indexRate: 100,
            startBlock: 1000,
            lastIndexedBlock: 1500
        })

        const second = repository.put({
            _id: "contract-2",
            indexRate: 200,
            startBlock: 2000,
            lastIndexedBlock: 2500
        })

        assert.deepEqual(repository.get("contract-1"), first)
        assert.deepEqual(repository.get("contract-2"), second)
    })

    it("does not modify unrelated contract states when updating", () => {
        const first = repository.put({
            _id: "contract-1",
            indexRate: 100,
            startBlock: 1000,
            lastIndexedBlock: 1500
        })

        const second = repository.put({
            _id: "contract-2",
            indexRate: 200,
            startBlock: 2000,
            lastIndexedBlock: 2500
        })

        first.lastIndexedBlock = 3000

        repository.put(first)

        assert.equal(repository.get("contract-1")?.lastIndexedBlock, 3000)
        assert.deepEqual(repository.get("contract-2"), second)
    })

    it("supports nullable numeric fields", () => {
        const contractState = repository.put({
            _id: "contract-1",
            indexRate: null,
            startBlock: null,
            lastIndexedBlock: null
        })

        assert.equal(contractState.indexRate, null)
        assert.equal(contractState.startBlock, null)
        assert.equal(contractState.lastIndexedBlock, null)

        assert.deepEqual(repository.get("contract-1"), contractState)
    })

    it("supports a combination of null and non-null numeric fields", () => {
        const contractState = repository.put({
            _id: "contract-1",
            indexRate: 100,
            startBlock: 1000,
            lastIndexedBlock: null
        })

        assert.equal(contractState.indexRate, 100)
        assert.equal(contractState.startBlock, 1000)
        assert.equal(contractState.lastIndexedBlock, null)

        assert.deepEqual(repository.get("contract-1"), contractState)
    })

    it("clears numeric fields when updating", () => {
        const contractState = repository.put({
            _id: "contract-1",
            indexRate: 100,
            startBlock: 1000,
            lastIndexedBlock: 1500
        })

        contractState.indexRate = null
        contractState.startBlock = null
        contractState.lastIndexedBlock = null

        const updated = repository.put(contractState)

        assert.equal(updated.indexRate, null)
        assert.equal(updated.startBlock, null)
        assert.equal(updated.lastIndexedBlock, null)

        assert.deepEqual(repository.get("contract-1"), updated)
    })

    it("updates previously null numeric fields", () => {
        const contractState = repository.put({
            _id: "contract-1",
            indexRate: null,
            startBlock: null,
            lastIndexedBlock: null
        })

        contractState.indexRate = 100
        contractState.startBlock = 1000
        contractState.lastIndexedBlock = 1500

        const updated = repository.put(contractState)

        assert.equal(updated.indexRate, 100)
        assert.equal(updated.startBlock, 1000)
        assert.equal(updated.lastIndexedBlock, 1500)

        assert.deepEqual(repository.get("contract-1"), updated)
    })

    it("supports zero values", () => {
        const contractState = repository.put({
            _id: "contract-1",
            indexRate: 0,
            startBlock: 0,
            lastIndexedBlock: 0
        })

        assert.equal(contractState.indexRate, 0)
        assert.equal(contractState.startBlock, 0)
        assert.equal(contractState.lastIndexedBlock, 0)
    })

    it("preserves large integer values", () => {
        const contractState = repository.put({
            _id: "contract-1",
            indexRate: 100,
            startBlock: 5000000000,
            lastIndexedBlock: 6000000000
        })

        const saved = repository.get(contractState._id)

        assert.equal(saved?.startBlock, 5000000000)
        assert.equal(saved?.lastIndexedBlock, 6000000000)
    })

    it("preserves the original creation date when updating", () => {
        const contractState = repository.put({
            _id: "contract-1",
            indexRate: 100,
            startBlock: 1000,
            lastIndexedBlock: 1500,
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        contractState.lastIndexedBlock = 2000
        contractState.dateCreated = "2026-01-01T00:00:00.000Z"

        const updated = repository.put(contractState)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const contractState = repository.put({
            _id: "contract-1",
            indexRate: 100,
            startBlock: 1000,
            lastIndexedBlock: 1500
        })

        schemaService.getDatabase().prepare(`
            UPDATE contract_state
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", contractState._id)

        contractState.lastIndexedBlock = 2000

        const updated = repository.put(contractState)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("commits a contract state created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put({
                _id: "contract-1",
                indexRate: 100,
                startBlock: 1000,
                lastIndexedBlock: 1500
            })
        })

        assert.ok(repository.get("contract-1"))
    })

    it("rolls back a contract state created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    _id: "contract-1",
                    indexRate: 100,
                    startBlock: 1000,
                    lastIndexedBlock: 1500
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.get("contract-1"), undefined)
    })

    it("rolls back changes to an existing contract state", () => {
        const contractState = repository.put({
            _id: "contract-1",
            indexRate: 100,
            startBlock: 1000,
            lastIndexedBlock: 1500
        })

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...contractState,
                    lastIndexedBlock: 2000
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get("contract-1"), contractState)
    })

})