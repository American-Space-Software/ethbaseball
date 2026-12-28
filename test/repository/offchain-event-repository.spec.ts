import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { OffchainEventRepository } from "../../src/repository/offchain-event-repository.js"
import type { OffchainEvent, Owner, Team, Season } from "../../src/repository/dtos.js"
import { ContractType, OffChainEventSource } from "../../src/service/enums.js"



describe("OffchainEventRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: OffchainEventRepository

    const owner = { _id: "owner-1" } as Owner
    const team = { _id: "team-1" } as Team

    const season = {
        _id: "season-1",
        startDate: "2025-01-01T00:00:00.000Z",
        endDate: "2026-01-01T00:00:00.000Z"
    } as Season

    function createEvent(_id: string = "event-1"): OffchainEvent {
        return {
            _id: _id,
            transactionId: "transaction-1",
            contractType: ContractType.DIAMONDS,
            amount: "100",
            fromAddress: "owner-1",
            toAddress: "owner-2",
            fromTeamId: "team-1",
            toTeamId: "team-2",
            event: "Transfer",
            source: { type: "test" } as OffChainEventSource,
            dateCreated: "2025-06-01T12:00:00.000Z"
        }
    }

    function createReward(_id: string, amount: string, fromDate: string = "2025-06-01T12:00:00.000Z"): OffchainEvent {
        return {
            _id: _id,
            contractType: ContractType.DIAMONDS,
            amount: amount,
            toTeamId: "team-1",
            event: "Transfer",
            source: {
                type: "reward",
                rewardType: "daily",
                fromDate: fromDate
            } as OffChainEventSource,
            dateCreated: fromDate
        }
    }

    function createPlayer(_id: string): void {
        schemaService.getDatabase().prepare(`
            INSERT INTO player (
                _id, firstName, lastName, primaryPosition,
                zodiacSign, personalityType, pitchingProfile,
                hittingProfile, throws, hits, isRetired,
                age, stamina, overallRating, pitchRatings,
                hittingRatings, potentialOverallRating,
                potentialPitchRatings, potentialHittingRatings
            )
            VALUES (
                ?, 'Test', 'Player', 'P',
                'Taurus', 'ENFJ', '{}',
                '{}', 'R', 'R', 0,
                25, 100, 50, '{}',
                '{}', 60, '{}', '{}'
            )
        `).run(_id)
    }

    function createProcessedEvent(_id: string): void {
        const database = schemaService.getDatabase()

        database.prepare(`
            INSERT INTO processed_transaction (_id)
            VALUES (?)
            ON CONFLICT(_id) DO NOTHING
        `).run("processed-transaction-1")

        database.prepare(`
            INSERT INTO processed_event (_id, processedTransactionId)
            VALUES (?, ?)
        `).run(_id, "processed-transaction-1")
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<OffchainEventRepository>("OffchainEventRepository")

        createPlayer("player-1")
        createPlayer("player-2")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when an event does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates an offchain event", () => {
        const event = createEvent()
        const saved = repository.put(event)

        assert.equal(saved._id, event._id)
        assert.equal(saved.transactionId, event.transactionId)
        assert.equal(saved.contractType, event.contractType)
        assert.equal(saved.amount, event.amount)
        assert.equal(saved.fromAddress, event.fromAddress)
        assert.equal(saved.toAddress, event.toAddress)
        assert.equal(saved.fromTeamId, event.fromTeamId)
        assert.equal(saved.toTeamId, event.toTeamId)
        assert.equal(saved.event, event.event)
        assert.deepEqual(saved.source, event.source)
        assert.ok(saved.dateCreated)
        assert.ok(saved.lastUpdated)
    })

    it("retrieves a saved event", () => {
        const saved = repository.put(createEvent())

        assert.deepEqual(repository.get(saved._id), saved)
    })

    it("supports nullable fields", () => {
        const saved = repository.put({
            _id: "event-1"
        })

        assert.equal(saved.transactionId, null)
        assert.equal(saved.contractType, null)
        assert.equal(saved.amount, null)
        assert.equal(saved.fromAddress, null)
        assert.equal(saved.toAddress, null)
        assert.equal(saved.fromTeamId, null)
        assert.equal(saved.toTeamId, null)
        assert.equal(saved.event, null)
        assert.equal(saved.source, null)
        assert.equal(saved.playerId, null)
        assert.equal(saved.processedEventId, null)
    })

    it("updates an existing event", () => {
        const event = repository.put(createEvent())

        event.amount = "250"
        event.toTeamId = "team-3"
        event.transactionId = "transaction-2"

        const updated = repository.put(event)

        assert.equal(updated.amount, "250")
        assert.equal(updated.toTeamId, "team-3")
        assert.equal(updated.transactionId, "transaction-2")
        assert.deepEqual(repository.get(event._id), updated)
    })

    it("does not create duplicate records when updating", () => {
        const event = repository.put(createEvent())

        event.amount = "250"

        repository.put(event)

        assert.equal(repository.listAll().length, 1)
    })

    it("preserves large integer amounts", () => {
        const amount = "115792089237316195423570985008687907853269984665640564039457584007913129639935"

        const event = repository.put({
            ...createEvent(),
            amount: amount
        })

        assert.equal(event.amount, amount)
        assert.equal(repository.get(event._id)?.amount, amount)
    })

    it("serializes and deserializes event sources", () => {
        const event = createReward("event-1", "100")
        const saved = repository.put(event)

        assert.deepEqual(saved.source, event.source)
        assert.deepEqual(repository.get(event._id)?.source, event.source)
    })

    it("clears nullable fields when updating", () => {
        const event = repository.put({
            ...createEvent(),
            playerId: "player-1"
        })

        event.transactionId = null
        event.amount = null
        event.fromAddress = null
        event.toAddress = null
        event.fromTeamId = null
        event.toTeamId = null
        event.source = null
        event.playerId = null

        const updated = repository.put(event)

        assert.equal(updated.transactionId, null)
        assert.equal(updated.amount, null)
        assert.equal(updated.fromAddress, null)
        assert.equal(updated.toAddress, null)
        assert.equal(updated.fromTeamId, null)
        assert.equal(updated.toTeamId, null)
        assert.equal(updated.source, null)
        assert.equal(updated.playerId, null)
    })

    it("preserves the original creation date when updating", () => {
        const event = repository.put(createEvent())

        event.dateCreated = "2026-01-01T00:00:00.000Z"
        event.amount = "200"

        const updated = repository.put(event)

        assert.equal(updated.dateCreated, "2025-06-01T12:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const event = repository.put(createEvent())

        schemaService.getDatabase().prepare(`
            UPDATE offchain_event
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", event._id)

        event.amount = "200"

        const updated = repository.put(event)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("associates an event with a player", () => {
        const event = repository.put({
            ...createEvent(),
            playerId: "player-1"
        })

        assert.equal(event.playerId, "player-1")
    })

    it("rejects a nonexistent player", () => {
        assert.throws(() => {
            repository.put({
                ...createEvent(),
                playerId: "missing"
            })
        }, /FOREIGN KEY constraint failed/)
    })

    it("associates an offchain event with a processed event", () => {
        createProcessedEvent("processed-event-1")

        const event = repository.put({
            ...createEvent(),
            processedEventId: "processed-event-1"
        })

        assert.equal(event.processedEventId, "processed-event-1")
    })

    it("rejects a nonexistent processed event", () => {
        assert.throws(() => {
            repository.put({
                ...createEvent(),
                processedEventId: "missing"
            })
        }, /FOREIGN KEY constraint failed/)
    })

    it("rejects duplicate processed event associations", () => {
        createProcessedEvent("processed-event-1")

        repository.put({
            ...createEvent("event-1"),
            processedEventId: "processed-event-1"
        })

        assert.throws(() => {
            repository.put({
                ...createEvent("event-2"),
                processedEventId: "processed-event-1"
            })
        }, /UNIQUE constraint failed/)
    })

    it("removes associated events when a player is deleted", () => {
        repository.put({
            ...createEvent(),
            playerId: "player-1"
        })

        schemaService.getDatabase().prepare(`
            DELETE FROM player WHERE _id = ?
        `).run("player-1")

        assert.equal(repository.get("event-1"), undefined)
    })

    it("removes associated events when a processed event is deleted", () => {
        createProcessedEvent("processed-event-1")

        repository.put({
            ...createEvent(),
            processedEventId: "processed-event-1"
        })

        schemaService.getDatabase().prepare(`
            DELETE FROM processed_event WHERE _id = ?
        `).run("processed-event-1")

        assert.equal(repository.get("event-1"), undefined)
    })

    it("retrieves events sent and received by an owner", () => {
        const sent = repository.put(createEvent("event-1"))

        const received = repository.put({
            ...createEvent("event-2"),
            fromAddress: "owner-2",
            toAddress: "owner-1",
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        repository.put({
            ...createEvent("event-3"),
            fromAddress: "owner-2",
            toAddress: "owner-3"
        })

        repository.put({
            ...createEvent("event-4"),
            contractType: ContractType.EXPERIENCE
        })

        assert.deepEqual(
            repository.getByOwner(ContractType.DIAMONDS, owner),
            [received, sent]
        )
    })

    it("supports pagination when retrieving owner events", () => {
        const first = repository.put(createEvent("event-1"))

        repository.put({
            ...createEvent("event-2"),
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        assert.deepEqual(
            repository.getByOwner(ContractType.DIAMONDS, owner, { limit: 1, offset: 1 }),
            [first]
        )
    })

    it("retrieves events sent and received by a team", () => {
        const sent = repository.put(createEvent("event-1"))

        const received = repository.put({
            ...createEvent("event-2"),
            fromTeamId: "team-2",
            toTeamId: "team-1",
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        repository.put({
            ...createEvent("event-3"),
            fromTeamId: "team-2",
            toTeamId: "team-3"
        })

        assert.deepEqual(
            repository.getByTeamId("team-1"),
            [received, sent]
        )
    })

    it("filters team events by contract type", () => {
        const diamonds = repository.put(createEvent("event-1"))

        repository.put({
            ...createEvent("event-2"),
            contractType: ContractType.EXPERIENCE
        })

        assert.deepEqual(
            repository.getByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"),
            [diamonds]
        )

        assert.equal(repository.getByTeamId("team-1").length, 2)
    })

    it("supports pagination when retrieving team events", () => {
        const first = repository.put(createEvent("event-1"))

        repository.put({
            ...createEvent("event-2"),
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        assert.deepEqual(
            repository.getByTeamId("team-1", { limit: 1, offset: 1 }),
            [first]
        )

        assert.deepEqual(
            repository.getByTeamIdAndContractType(ContractType.DIAMONDS, "team-1", { limit: 1, offset: 1 }),
            [first]
        )
    })

    it("returns empty results for an unrelated team or owner", () => {
        repository.put(createEvent())

        assert.deepEqual(repository.getByTeamId("missing"), [])

        assert.deepEqual(
            repository.getByTeamIdAndContractType(ContractType.DIAMONDS, "missing"),
            []
        )

        assert.deepEqual(
            repository.getByOwner(ContractType.DIAMONDS, { _id: "missing" } as Owner),
            []
        )
    })

    it("lists events by contract type in descending creation order", () => {
        const first = repository.put(createEvent("event-1"))

        const second = repository.put({
            ...createEvent("event-2"),
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        repository.put({
            ...createEvent("event-3"),
            contractType: ContractType.EXPERIENCE
        })

        assert.deepEqual(
            repository.list(ContractType.DIAMONDS),
            [second, first]
        )
    })

    it("lists all events in descending creation order", () => {
        const first = repository.put(createEvent("event-1"))

        const second = repository.put({
            ...createEvent("event-2"),
            contractType: ContractType.EXPERIENCE,
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        assert.deepEqual(repository.listAll(), [second, first])
    })

    it("supports pagination when listing events", () => {
        const first = repository.put(createEvent("event-1"))

        repository.put({
            ...createEvent("event-2"),
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        assert.deepEqual(
            repository.listAll({ limit: 1, offset: 1 }),
            [first]
        )

        assert.deepEqual(
            repository.list(ContractType.DIAMONDS, { limit: 1, offset: 1 }),
            [first]
        )
    })

    it("returns empty lists when no events exist", () => {
        assert.deepEqual(repository.listAll(), [])
        assert.deepEqual(repository.list(ContractType.DIAMONDS), [])
        assert.deepEqual(repository.listByPage(), [])
    })

    it("paginates by transaction rather than individual event", () => {
        repository.put({
            ...createEvent("event-1"),
            transactionId: "transaction-1",
            dateCreated: "2025-06-01T12:00:00.000Z"
        })

        const second = repository.put({
            ...createEvent("event-2"),
            transactionId: "transaction-2",
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        const third = repository.put({
            ...createEvent("event-3"),
            transactionId: "transaction-2",
            dateCreated: "2025-06-03T12:00:00.000Z"
        })

        assert.deepEqual(
            repository.listByPage({ limit: 1 }),
            [third, second]
        )
    })

    it("supports offsets when paginating transaction groups", () => {
        const first = repository.put({
            ...createEvent("event-1"),
            transactionId: "transaction-1"
        })

        repository.put({
            ...createEvent("event-2"),
            transactionId: "transaction-2",
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        assert.deepEqual(
            repository.listByPage({ limit: 1, offset: 1 }),
            [first]
        )
    })

    it("treats events without transaction ids as individual groups", () => {
        const first = repository.put({
            ...createEvent("event-1"),
            transactionId: null
        })

        const second = repository.put({
            ...createEvent("event-2"),
            transactionId: null,
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        assert.deepEqual(repository.listByPage({ limit: 1 }), [second])

        assert.deepEqual(
            repository.listByPage({ limit: 1, offset: 1 }),
            [first]
        )
    })

    it("orders transaction groups by their most recent event", () => {
        const first = repository.put({
            ...createEvent("event-1"),
            transactionId: "transaction-1"
        })

        repository.put({
            ...createEvent("event-2"),
            transactionId: "transaction-2",
            dateCreated: "2025-06-02T12:00:00.000Z"
        })

        const third = repository.put({
            ...createEvent("event-3"),
            transactionId: "transaction-1",
            dateCreated: "2025-06-03T12:00:00.000Z"
        })

        assert.deepEqual(
            repository.listByPage({ limit: 1 }),
            [third, first]
        )
    })

    it("defaults to 25 transaction groups per page", () => {
        for (let i = 0; i < 30; i++) {
            repository.put({
                ...createEvent(`event-${i}`),
                transactionId: `transaction-${i}`
            })
        }

        assert.equal(repository.listByPage().length, 25)
        assert.equal(repository.listByPage({ offset: 25 }).length, 5)
    })

    it("returns an empty page when the limit is zero", () => {
        repository.put(createEvent())

        assert.deepEqual(repository.listByPage({ limit: 0 }), [])
    })

    it("retrieves a daily diamond reward for a specific date", () => {
        const reward = repository.put(createReward(
            "event-1",
            "100",
            "2025-06-01T12:00:00.000Z"
        ))

        repository.put(createReward(
            "event-2",
            "200",
            "2025-06-02T12:00:00.000Z"
        ))

        assert.deepEqual(
            repository.getDailyDiamondRewardByTeamIdForDate("team-1", "2025-06-01"),
            reward
        )
    })

    it("filters daily rewards using source date rather than creation date", () => {
        const reward = repository.put({
            ...createReward("event-1", "100"),
            dateCreated: "2025-06-03T12:00:00.000Z"
        })

        assert.deepEqual(
            repository.getDailyDiamondRewardByTeamIdForDate("team-1", "2025-06-01"),
            reward
        )
    })

    it("returns null when no daily reward matches the date", () => {
        repository.put(createReward("event-1", "100"))

        assert.equal(
            repository.getDailyDiamondRewardByTeamIdForDate("team-1", "2025-06-05"),
            null
        )
    })

    it("excludes daily rewards belonging to unrelated teams", () => {
        repository.put(createReward("event-1", "100"))

        assert.equal(
            repository.getDailyDiamondRewardByTeamIdForDate("team-2", "2025-06-01"),
            null
        )
    })

    it("excludes non-diamond events from daily diamond rewards", () => {
        repository.put({
            ...createReward("event-1", "100"),
            contractType: ContractType.EXPERIENCE
        })

        assert.equal(
            repository.getDailyDiamondRewardByTeamIdForDate("team-1", "2025-06-01"),
            null
        )
    })

    it("excludes non-reward events and non-daily rewards", () => {
        repository.put({
            ...createReward("event-1", "100"),
            source: {
                type: "test"
            } as OffChainEventSource
        })

        repository.put({
            ...createReward("event-2", "100"),
            source: {
                type: "reward",
                rewardType: "season",
                fromDate: "2025-06-01T12:00:00.000Z"
            } as OffChainEventSource
        })

        assert.equal(
            repository.getDailyDiamondRewardByTeamIdForDate("team-1", "2025-06-01"),
            null
        )

        assert.equal(
            repository.getMostRecentDailyDiamondRewardByTeamId("team-1"),
            null
        )
    })

    it("retrieves the most recently created daily diamond reward", () => {
        repository.put(createReward("event-1", "100"))

        const recent = repository.put({
            ...createReward("event-2", "200"),
            dateCreated: "2025-06-03T12:00:00.000Z"
        })

        assert.deepEqual(
            repository.getMostRecentDailyDiamondRewardByTeamId("team-1"),
            recent
        )
    })

    it("returns null when a team has no daily diamond rewards", () => {
        assert.equal(
            repository.getMostRecentDailyDiamondRewardByTeamId("team-1"),
            null
        )
    })

    it("calculates a team's balance from incoming and outgoing transfers", () => {
        repository.put({
            ...createEvent("event-1"),
            fromTeamId: null,
            toTeamId: "team-1",
            amount: "1000"
        })

        repository.put({
            ...createEvent("event-2"),
            fromTeamId: "team-1",
            toTeamId: "team-2",
            amount: "250"
        })

        repository.put({
            ...createEvent("event-3"),
            fromTeamId: "team-2",
            toTeamId: "team-1",
            amount: "75"
        })

        assert.equal(
            repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"),
            "825"
        )
    })

    it("calculates large team balances without losing precision", () => {
        repository.put({
            ...createEvent("event-1"),
            fromTeamId: null,
            toTeamId: "team-1",
            amount: "100000000000000000000000000000000000000"
        })

        repository.put({
            ...createEvent("event-2"),
            fromTeamId: "team-1",
            toTeamId: null,
            amount: "1"
        })

        assert.equal(
            repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"),
            "99999999999999999999999999999999999999"
        )
    })

    it("supports negative team balances", () => {
        repository.put(createEvent())

        assert.equal(
            repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"),
            "-100"
        )
    })

    it("excludes unrelated contracts teams and event types from team balances", () => {
        repository.put({
            ...createEvent("event-1"),
            fromTeamId: null,
            toTeamId: "team-1",
            amount: "100"
        })

        repository.put({
            ...createEvent("event-2"),
            contractType: ContractType.EXPERIENCE
        })

        repository.put({
            ...createEvent("event-3"),
            fromTeamId: "team-2",
            toTeamId: "team-3"
        })

        repository.put({
            ...createEvent("event-4"),
            event: "OtherEvent"
        })

        assert.equal(
            repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"),
            "100"
        )
    })

    it("preserves receiving-team precedence for transfers to the same team", () => {
        repository.put({
            ...createEvent(),
            fromTeamId: "team-1",
            toTeamId: "team-1",
            amount: "100"
        })

        assert.equal(
            repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"),
            "100"
        )
    })

    it("ignores null amounts when calculating balances", () => {
        repository.put({
            ...createEvent(),
            amount: null
        })

        assert.equal(
            repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"),
            "0"
        )
    })

    it("returns zero when a team has no matching events", () => {
        assert.equal(
            repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"),
            "0"
        )
    })

    it("calculates a player's balance for a contract type", () => {
        repository.put({
            ...createEvent("event-1"),
            contractType: ContractType.EXPERIENCE,
            playerId: "player-1",
            amount: "100"
        })

        repository.put({
            ...createEvent("event-2"),
            contractType: ContractType.EXPERIENCE,
            playerId: "player-1",
            amount: "250"
        })

        repository.put({
            ...createEvent("event-3"),
            contractType: ContractType.EXPERIENCE,
            playerId: "player-2",
            amount: "500"
        })

        repository.put({
            ...createEvent("event-4"),
            contractType: ContractType.DIAMONDS,
            playerId: "player-1",
            amount: "500"
        })

        repository.put({
            ...createEvent("event-5"),
            contractType: ContractType.EXPERIENCE,
            playerId: "player-1",
            event: "OtherEvent",
            amount: "500"
        })

        assert.equal(
            repository.getBalanceByPlayerIdAndContractType(ContractType.EXPERIENCE, "player-1"),
            "350"
        )
    })

    it("calculates large player balances without losing precision", () => {
        repository.put({
            ...createEvent("event-1"),
            contractType: ContractType.EXPERIENCE,
            playerId: "player-1",
            amount: "99999999999999999999999999999999999999"
        })

        repository.put({
            ...createEvent("event-2"),
            contractType: ContractType.EXPERIENCE,
            playerId: "player-1",
            amount: "1"
        })

        assert.equal(
            repository.getBalanceByPlayerIdAndContractType(ContractType.EXPERIENCE, "player-1"),
            "100000000000000000000000000000000000000"
        )
    })

    it("returns zero when a player has no matching events", () => {
        assert.equal(
            repository.getBalanceByPlayerIdAndContractType(ContractType.EXPERIENCE, "player-1"),
            "0"
        )
    })

    it("calculates reward balances for a team and season", () => {
        repository.put(createReward("event-1", "100"))
        repository.put(createReward("event-2", "250"))

        repository.put({
            ...createReward("event-3", "500"),
            toTeamId: "team-2"
        })

        repository.put({
            ...createReward("event-4", "500"),
            source: { type: "test" } as OffChainEventSource
        })

        repository.put({
            ...createReward("event-5", "500"),
            contractType: ContractType.EXPERIENCE
        })

        assert.equal(
            repository.getRewardBalanceByTeamAndSeason(ContractType.DIAMONDS, team, season),
            "350"
        )
    })

    it("includes rewards at the season start and excludes rewards at the season end", () => {
        repository.put(createReward("event-1", "100", "2025-01-01T00:00:00.000Z"))
        repository.put(createReward("event-2", "200", "2025-12-31T23:59:59.999Z"))
        repository.put(createReward("event-3", "300", "2026-01-01T00:00:00.000Z"))
        repository.put(createReward("event-4", "400", "2024-12-31T23:59:59.999Z"))

        assert.equal(
            repository.getRewardBalanceByTeamAndSeason(ContractType.DIAMONDS, team, season),
            "300"
        )
    })

    it("supports seasons without an end date", () => {
        repository.put(createReward("event-1", "100"))
        repository.put(createReward("event-2", "200", "2026-06-01T12:00:00.000Z"))
        repository.put(createReward("event-3", "300", "2024-06-01T12:00:00.000Z"))

        assert.equal(
            repository.getRewardBalanceByTeamAndSeason(
                ContractType.DIAMONDS,
                team,
                { ...season, endDate: null }
            ),
            "300"
        )
    })

    it("uses event creation dates when calculating season reward balances", () => {
        repository.put({
            ...createReward("event-1", "100", "2024-12-31T12:00:00.000Z"),
            dateCreated: "2025-01-02T12:00:00.000Z"
        })

        assert.equal(
            repository.getRewardBalanceByTeamAndSeason(ContractType.DIAMONDS, team, season),
            "100"
        )
    })

    it("calculates large season reward balances without losing precision", () => {
        repository.put(createReward("event-1", "99999999999999999999999999999999999999"))
        repository.put(createReward("event-2", "1"))

        assert.equal(
            repository.getRewardBalanceByTeamAndSeason(ContractType.DIAMONDS, team, season),
            "100000000000000000000000000000000000000"
        )
    })

    it("returns zero when no rewards match the season", () => {
        assert.equal(
            repository.getRewardBalanceByTeamAndSeason(ContractType.DIAMONDS, team, season),
            "0"
        )
    })

    it("commits an event created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put(createEvent())
        })

        assert.ok(repository.get("event-1"))
    })

    it("rolls back an event created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put(createEvent())

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.get("event-1"), undefined)
    })

    it("rolls back changes to an existing event", () => {
        const original = repository.put(createEvent())

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...original,
                    amount: "500"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(original._id), original)
    })

    it("reflects uncommitted events in balance calculations", () => {
        schemaService.transaction(() => {
            repository.put({
                ...createEvent(),
                fromTeamId: null,
                toTeamId: "team-1",
                amount: "100"
            })

            assert.equal(
                repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"),
                "100"
            )
        })
    })

    it("restores the original balance after a transaction is rolled back", () => {
        repository.put({
            ...createEvent("event-1"),
            fromTeamId: null,
            toTeamId: "team-1",
            amount: "100"
        })

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...createEvent("event-2"),
                    fromTeamId: null,
                    toTeamId: "team-1",
                    amount: "200"
                })

                assert.equal(
                    repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"),
                    "300"
                )

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(
            repository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, "team-1"),
            "100"
        )
    })

    it("creates events in bulk without losing integer precision", () => {
        const first = { ...createEvent("bulk-a"), amount: "900719925474099312345" }
        const second = { ...createEvent("bulk-b"), amount: "900719925474099312346" }
        repository.createAll([first, second])
        assert.equal(repository.get(first._id)?.amount, first.amount)
        assert.equal(repository.get(second._id)?.amount, second.amount)
        assert.deepEqual(repository.get(first._id)?.source, first.source)
        repository.createAll([])
    })

    it("rolls back a batch containing an existing event id", () => {
        const original = repository.put(createEvent("existing"))
        assert.throws(() => repository.createAll([
            createEvent("new"),
            createEvent("existing")
        ]))
        assert.equal(repository.get("new"), undefined)
        assert.deepEqual(repository.get("existing"), original)
    })

})
