import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "./inversify.config.js"

import { SchemaService } from "../src/service/data/schema-service.js"
import { OffchainEventService } from "../src/service/data/offchain-event-service.js"
import { ContractType, OffChainEventSource } from "../src/service/enums.js"


describe("OffchainEventService", () => {

    let container: Container
    let service: OffchainEventService
    let schemaService: SchemaService

    const fromTeamId = "team-1"
    const toTeamId = "team-2"
    const playerId = "player-1"
    const zeroAddress = "0x0000000000000000000000000000000000000000"

    const source = {
        type: "test"
    } as OffChainEventSource

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        service = container.get(OffchainEventService)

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
        `).run(playerId)
    })

    afterEach(() => {
        schemaService.close()
    })

    it("creates a team mint event", () => {
        const created = service.createTeamMintEvent(
            toTeamId,
            "100",
            source,
            "tx-team-mint-xyz"
        )

        const fetched = service.get(created._id)

        assert.ok(fetched)
        assert.equal(fetched._id, created._id)
        assert.equal(fetched.contractType, ContractType.DIAMONDS)
        assert.equal(fetched.event, "Transfer")
        assert.equal(fetched.fromAddress, zeroAddress)
        assert.equal(fetched.toTeamId, toTeamId)
        assert.equal(fetched.amount, "100")
        assert.equal(fetched.transactionId, "tx-team-mint-xyz")
        assert.deepEqual(fetched.source, source)
    })

    it("returns the persisted mint event including timestamps", () => {
        const created = service.createTeamMintEvent(
            toTeamId,
            "100",
            source,
            "tx-team-mint-xyz"
        )

        assert.ok(created.dateCreated)
        assert.ok(created.lastUpdated)
        assert.deepEqual(service.get(created._id), created)
    })

    it("does not create a team mint event with a negative amount", () => {
        assert.throws(() => {
            service.createTeamMintEvent(
                toTeamId,
                "-1",
                source,
                "tx-team-mint-negative"
            )
        }, /Mint amount can not be negative./)

        assert.deepEqual(service.listAll(), [])
    })

    it("allows a team mint event with a zero amount", () => {
        const created = service.createTeamMintEvent(
            toTeamId,
            "0",
            source,
            "tx-team-mint-zero"
        )

        assert.equal(created.amount, "0")
        assert.equal(service.listAll().length, 1)
    })

    it("creates a team burn event", () => {
        const created = service.createTeamBurnEvent(
            fromTeamId,
            "50",
            "tx-team-burn-xyz"
        )

        const fetched = service.get(created._id)

        assert.ok(fetched)
        assert.equal(fetched._id, created._id)
        assert.equal(fetched.contractType, ContractType.DIAMONDS)
        assert.equal(fetched.event, "Transfer")
        assert.equal(fetched.toAddress, zeroAddress)
        assert.equal(fetched.fromTeamId, fromTeamId)
        assert.equal(fetched.amount, "50")
        assert.equal(fetched.transactionId, "tx-team-burn-xyz")
    })

    it("does not create a team burn event with a zero amount", () => {
        assert.throws(() => {
            service.createTeamBurnEvent(
                fromTeamId,
                "0",
                "tx-team-burn-zero"
            )
        }, /Burn amount can not be negative./)

        assert.deepEqual(service.listAll(), [])
    })

    it("does not create a team burn event with a negative amount", () => {
        assert.throws(() => {
            service.createTeamBurnEvent(
                fromTeamId,
                "-1",
                "tx-team-burn-negative"
            )
        }, /Burn amount can not be negative./)

        assert.deepEqual(service.listAll(), [])
    })

    it("creates a team burn event with a source", () => {
        const created = service.createTeamBurnEventWithSource(
            fromTeamId,
            "50",
            "tx-team-burn-xyz",
            source
        )

        const fetched = service.get(created._id)

        assert.ok(fetched)
        assert.equal(fetched.contractType, ContractType.DIAMONDS)
        assert.equal(fetched.event, "Transfer")
        assert.equal(fetched.toAddress, zeroAddress)
        assert.equal(fetched.fromTeamId, fromTeamId)
        assert.equal(fetched.amount, "50")
        assert.equal(fetched.transactionId, "tx-team-burn-xyz")
        assert.deepEqual(fetched.source, source)
    })

    it("does not create a team burn event with a source and zero amount", () => {
        assert.throws(() => {
            service.createTeamBurnEventWithSource(
                fromTeamId,
                "0",
                "tx-team-burn-zero",
                source
            )
        }, /Burn amount can not be negative./)

        assert.deepEqual(service.listAll(), [])
    })

    it("does not create a team burn event with a source and negative amount", () => {
        assert.throws(() => {
            service.createTeamBurnEventWithSource(
                fromTeamId,
                "-1",
                "tx-team-burn-negative",
                source
            )
        }, /Burn amount can not be negative./)

        assert.deepEqual(service.listAll(), [])
    })

    it("creates a player transfer event", () => {
        const created = service.createPlayerTransferEvent(
            fromTeamId,
            toTeamId,
            playerId,
            "tx-player-transfer-xyz"
        )

        const fetched = service.get(created._id)

        assert.ok(fetched)
        assert.equal(fetched._id, created._id)
        assert.equal(fetched.contractType, ContractType.PLAYERS)
        assert.equal(fetched.event, "Transfer")
        assert.equal(fetched.fromTeamId, fromTeamId)
        assert.equal(fetched.toTeamId, toTeamId)
        assert.equal(fetched.playerId, playerId)
        assert.equal(fetched.transactionId, "tx-player-transfer-xyz")
    })

    it("creates a free agent transfer event", () => {
        const created = service.createFreeAgentTransferEvent(
            toTeamId,
            playerId,
            "tx-free-agent-xyz"
        )

        const fetched = service.get(created._id)

        assert.ok(fetched)
        assert.equal(fetched._id, created._id)
        assert.equal(fetched.contractType, ContractType.PLAYERS)
        assert.equal(fetched.event, "Transfer")
        assert.equal(fetched.fromTeamId, null)
        assert.equal(fetched.toTeamId, toTeamId)
        assert.equal(fetched.playerId, playerId)
        assert.equal(fetched.transactionId, "tx-free-agent-xyz")
    })

    it("creates a player drop transfer event", () => {
        const created = service.createPlayerDropTransferEvent(
            fromTeamId,
            playerId,
            "tx-player-drop-xyz"
        )

        const fetched = service.get(created._id)

        assert.ok(fetched)
        assert.equal(fetched._id, created._id)
        assert.equal(fetched.contractType, ContractType.PLAYERS)
        assert.equal(fetched.event, "Transfer")
        assert.equal(fetched.fromTeamId, fromTeamId)
        assert.equal(fetched.toTeamId, null)
        assert.equal(fetched.playerId, playerId)
        assert.equal(fetched.transactionId, "tx-player-drop-xyz")
    })

    it("creates a player experience event", () => {
        const created = service.createPlayerExperienceEvent(
            toTeamId,
            playerId,
            "25",
            source,
            "tx-player-experience-xyz"
        )

        const fetched = service.get(created._id)

        assert.ok(fetched)
        assert.equal(fetched._id, created._id)
        assert.equal(fetched.contractType, ContractType.EXPERIENCE)
        assert.equal(fetched.event, "Transfer")
        assert.equal(fetched.toTeamId, toTeamId)
        assert.equal(fetched.playerId, playerId)
        assert.equal(fetched.amount, "25")
        assert.equal(fetched.transactionId, "tx-player-experience-xyz")
        assert.deepEqual(fetched.source, source)
    })

    it("generates separate event ids for events belonging to the same transaction", () => {
        const first = service.createTeamMintEvent(
            toTeamId,
            "100",
            source,
            "transaction-1"
        )

        const second = service.createTeamMintEvent(
            toTeamId,
            "200",
            source,
            "transaction-1"
        )

        assert.notEqual(first._id, second._id)
        assert.equal(first.transactionId, second.transactionId)
        assert.equal(service.listByPage({ limit: 1 }).length, 2)
    })

    it("preserves large mint amounts without losing precision", () => {
        const amount = "99999999999999999999999999999999999999"

        const created = service.createTeamMintEvent(
            toTeamId,
            amount,
            source,
            "tx-team-mint-large"
        )

        assert.equal(created.amount, amount)
        assert.equal(service.get(created._id)?.amount, amount)
    })

    it("normalizes burn amounts using BigInt", () => {
        const created = service.createTeamBurnEvent(
            fromTeamId,
            "00050",
            "tx-team-burn-xyz"
        )

        assert.equal(created.amount, "50")
    })

    it("normalizes experience amounts using BigInt", () => {
        const created = service.createPlayerExperienceEvent(
            toTeamId,
            playerId,
            "00025",
            source,
            "tx-player-experience-xyz"
        )

        assert.equal(created.amount, "25")
    })

    it("updates the team balance through mint and burn events", () => {
        service.createTeamMintEvent(
            toTeamId,
            "1000",
            source,
            "tx-mint"
        )

        service.createTeamBurnEvent(
            toTeamId,
            "250",
            "tx-burn"
        )

        assert.equal(
            service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId),
            "750"
        )
    })

    it("updates the player experience balance through experience events", () => {
        service.createPlayerExperienceEvent(
            toTeamId,
            playerId,
            "25",
            source,
            "tx-experience-1"
        )

        service.createPlayerExperienceEvent(
            toTeamId,
            playerId,
            "50",
            source,
            "tx-experience-2"
        )

        assert.equal(
            service.getBalanceByPlayerIdAndContractType(ContractType.EXPERIENCE, playerId),
            "75"
        )
    })

    it("rolls back events created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                service.createTeamMintEvent(
                    toTeamId,
                    "100",
                    source,
                    "tx-team-mint-xyz"
                )

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(service.listAll(), [])
    })

})