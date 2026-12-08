import assert from "node:assert/strict"
import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { ProcessedTransactionRepository } from "../../src/repository/processed-transaction-repository.js"
import type { ProcessedTransaction, ProcessedEvent, Team } from "../../src/repository/dtos.js"

describe("ProcessedTransactionRepository", () => {
    let schemaService: SchemaService
    let repository: ProcessedTransactionRepository

    function transaction(_id: string = "tx-1", blockNumber: number = 10, transactionIndex: number = 0): ProcessedTransaction {
        return { _id: _id, blockNumber: blockNumber, transactionIndex: transactionIndex, contractAddress: "contract-1", transactionFrom: "owner-1", tokenIds: [1, 2], tokenTraderIds: ["owner-1"], diamondTraderIds: [] }
    }

    function event(_id: string = "event-1", processedTransactionId: string = "tx-1", logIndex: number = 0): ProcessedEvent {
        return { _id: _id, processedTransactionId: processedTransactionId, blockNumber: 10, transactionIndex: 0, logIndex: logIndex, contractAddress: "contract-1", event: "Transfer", tokenId: 1, fromAddress: "owner-1", toAddress: "owner-2", isTransfer: true, isMint: false, namedArgs: { amount: "100000000000000000001" }, amount: "100000000000000000001", topics: ["topic"], args: ["arg"] }
    }

    beforeEach(async () => {
        const container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()
        repository = container.get<ProcessedTransactionRepository>("ProcessedTransactionRepository")
    })

    afterEach(() => schemaService.close())

    it("returns undefined for missing transactions and events", () => {
        assert.equal(repository.get("missing"), undefined)
        assert.equal(repository.getEvent("missing"), undefined)
    })

    it("round trips transaction JSON and nullable columns", () => {
        const saved = repository.put(transaction())
        assert.deepEqual(repository.get(saved._id), saved)
        assert.deepEqual(saved.tokenIds, [1, 2])
        assert.deepEqual(saved.tokenTraderIds, ["owner-1"])
        assert.equal(saved.timestamp, null)
    })

    it("updates transactions without changing creation dates", () => {
        const saved = repository.put({ ...transaction(), dateCreated: "2025-01-01T00:00:00.000Z" })
        const updated = repository.put({ ...saved, tokenIds: [3], dateCreated: "2026-01-01T00:00:00.000Z" })
        assert.equal(updated.dateCreated, saved.dateCreated)
        assert.deepEqual(updated.tokenIds, [3])
    })

    it("round trips event JSON booleans and exact amounts", () => {
        repository.put(transaction())
        const saved = repository.putEvent(event())
        assert.deepEqual(repository.getEvent(saved._id), saved)
        assert.equal(saved.isMint, false)
        assert.equal(saved.isTransfer, true)
        assert.equal(saved.isBurn, null)
        assert.equal(saved.amount, "100000000000000000001")
        assert.deepEqual(saved.namedArgs, event().namedArgs)
    })

    it("updates an event and preserves creation date", () => {
        repository.put(transaction())
        const saved = repository.putEvent(event())
        const updated = repository.putEvent({ ...saved, isMint: true, args: null })
        assert.equal(updated.isMint, true)
        assert.equal(updated.args, null)
        assert.equal(updated.dateCreated, saved.dateCreated)
    })

    it("orders and paginates transactions by block and transaction index", () => {
        repository.putAll([transaction("a", 10, 0), transaction("b", 10, 1), transaction("c", 11, 0)])
        assert.deepEqual(repository.listIds(3, 0), ["c", "b", "a"])
        assert.deepEqual(repository.list(1, 1).map(t => t._id), ["b"])
        assert.deepEqual(repository.getByIds(["a", "c", "missing", "a"]).map(t => t._id), ["c", "a"])
        assert.deepEqual(repository.getByIds([]), [])
    })

    it("filters latest transaction by contract and exclusive block bound", () => {
        repository.putAll([transaction("a", 10), transaction("b", 11), { ...transaction("c", 12), contractAddress: "other" }])
        assert.equal(repository.getLatest("contract-1")?._id, "b")
        assert.equal(repository.getLatest("contract-1", 11)?._id, "a")
        assert.equal(repository.getLatest("contract-1", 0), undefined)
        assert.equal(repository.getLatest("missing"), undefined)
    })

    it("finds previous transactions by initiator and block/index tuple", () => {
        repository.putAll([transaction("a", 10, 0), transaction("b", 10, 1), { ...transaction("c", 10, 2), transactionFrom: "other" }])
        assert.equal(repository.getPreviousByInitiator("owner-1", 10, 2)?._id, "b")
        assert.equal(repository.getPreviousByInitiator("owner-1", 10, 1)?._id, "a")
        assert.equal(repository.getPreviousByInitiator("owner-1", 10, 0), undefined)
    })

    it("finds inclusive block ranges for transactions and events", () => {
        repository.putAll([transaction("a", 10), { ...transaction("b", 11), contractAddress: "other" }, transaction("c", 12)])
        repository.putEvents([{ ...event("a", "a"), blockNumber: 10 }, { ...event("b", "b"), blockNumber: 11 }, { ...event("c", "c"), blockNumber: 12 }])
        assert.deepEqual(repository.findBetweenBlocks(10, 11).map(t => t._id).sort(), ["a", "b"])
        assert.deepEqual(repository.findByContractBetweenBlocks("contract-1", 10, 11).map(t => t._id), ["a"])
        assert.deepEqual(repository.findEventsBetweenBlocks(10, 11).map(e => e._id).sort(), ["a", "b"])
    })

    it("filters events by owner token address and transaction", () => {
        repository.putAll([transaction(), transaction("tx-2")])
        repository.putEvents([event("a"), event("b", "tx-1", 1), { ...event("c", "tx-2", 2), tokenId: 2, contractAddress: "other", fromAddress: "other", toAddress: "other" }])
        assert.deepEqual(repository.getEventsByOwner("contract-1", "owner-1").map(e => e._id), ["a", "b"])
        assert.deepEqual(repository.getAllEventsByAddress("owner-2").map(e => e._id), ["b", "a"])
        assert.deepEqual(repository.getEventsByToken("contract-1", 1).map(e => e._id), ["b", "a"])
        assert.equal(repository.getAllEventsByToken(2)[0]._id, "c")
        assert.equal(repository.getEventsByTransaction(transaction()).length, 2)
        assert.equal(repository.getAllEventsByTransactionIds(["tx-2"])[0]._id, "c")
        assert.equal(repository.getEventsByTokens([1, 2]).length, 3)
        assert.deepEqual(repository.getEventsByTokens([]), [])
        assert.equal(repository.getAllEvents({ limit: 1 })[0]._id, "c")
    })

    it("finds the last transfer without including approvals", () => {
        repository.put(transaction())
        repository.putEvents([event("a"), event("b", "tx-1", 1), { ...event("c", "tx-1", 2), event: "Approval" }])
        assert.equal(repository.getLastTransferByToken("contract-1", 1)?._id, "b")
    })

    it("finds only unprocessed deposits for the specified contract", () => {
        repository.put(transaction())
        repository.putEvents([{ ...event("a"), event: "DepositToTeam" }, { ...event("b"), event: "DepositToTeam" }, event("c"), { ...event("d"), event: "DepositToTeam", contractAddress: "other" }])
        schemaService.getDatabase().prepare("INSERT INTO offchain_event (_id, processedEventId) VALUES (?, ?)").run("off-1", "b")
        repository.putEvent({ ...repository.getEvent("b")!, offChainEventId: "off-1" })
        assert.deepEqual(repository.getUnprocessedDepositEvents("contract-1").map(e => e._id), ["a"])
    })

    it("finds transactions using stored token IDs without duplicates", () => {
        repository.putAll([transaction("a"), { ...transaction("b", 11), tokenIds: [2, 3] }, { ...transaction("c", 12), tokenIds: null }])
        assert.deepEqual(repository.listByTokens([1, 2, 2]).map(t => t._id), ["b", "a"])
        assert.deepEqual(repository.listIdByToken(2, { limit: 1, offset: 1 }), ["a"])
        assert.deepEqual(repository.listByTokens([]), [])
    })

    it("persists team and trader associations idempotently", () => {
        const db = schemaService.getDatabase()
        db.prepare("INSERT INTO owner (_id) VALUES (?)").run("owner-1")
        db.prepare("INSERT INTO team (_id, longTermRating, seasonRating, developmentStrategy, colors) VALUES (?, '{}', '{}', '{}', '{}')").run("team-1")
        const input = { ...transaction(), tokens: [{ _id: "team-1" } as Team], tokenTraders: [{ _id: "owner-1" }] }
        repository.put(input)
        repository.put(input)
        assert.equal(repository.listByTrader("owner-1").length, 1)
        assert.deepEqual(repository.listIdsByTrader("owner-1", 1, 0), ["tx-1"])
        assert.equal(db.prepare("SELECT * FROM processed_transaction_token").all().length, 1)
        repository.remove(input)
        assert.equal(db.prepare("SELECT * FROM processed_transaction_token").all().length, 0)
        assert.deepEqual(repository.listByTrader("owner-1"), [])
    })

    it("deletes associated events before deleting a transaction", () => {
        const saved = repository.put(transaction())
        repository.putEvent(event())
        repository.remove(saved)
        assert.equal(repository.get(saved._id), undefined)
        assert.equal(repository.getEvent("event-1"), undefined)
    })

    it("rejects events without an existing parent transaction", () => {
        assert.throws(() => repository.putEvent(event()), /FOREIGN KEY constraint failed/)
    })

    it("rolls back an entire event batch on failure", () => {
        repository.put(transaction())
        assert.throws(() => repository.putEvents([event(), event("event-2", "missing")]), /FOREIGN KEY constraint failed/)
        assert.deepEqual(repository.getAllEvents(), [])
    })

    it("rolls back transaction writes when an association fails", () => {
        assert.throws(() => repository.put({ ...transaction(), tokenTraders: [{ _id: "missing" }] }), /FOREIGN KEY constraint failed/)
        assert.equal(repository.get("tx-1"), undefined)
    })

    it("rolls back transaction and event batches inside an outer transaction", () => {
        assert.throws(() => schemaService.transaction(() => {
            repository.putAll([transaction()])
            repository.putEvents([event()])
            throw new Error("Rollback")
        }), /Rollback/)
        assert.deepEqual(repository.listIds(10, 0), [])
        assert.deepEqual(repository.getAllEvents(), [])
    })
})
