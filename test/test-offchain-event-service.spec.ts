import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "./inversify.config.js"

import { SchemaService } from "../src/service/data/schema-service.js"
import { OffchainEventService } from "../src/service/data/offchain-event-service.js"
import { OffchainEventRepository } from "../src/repository/offchain-event-repository.js"
import { OffchainBalanceRepository } from "../src/repository/offchain-balance-repository.js"
import { ContractType, OffChainEventSource } from "../src/service/enums.js"


describe("OffchainEventService", () => {

    let container: Container
    let service: OffchainEventService
    let schemaService: SchemaService
    let eventRepository: OffchainEventRepository
    let balanceRepository: OffchainBalanceRepository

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
        eventRepository = container.get<OffchainEventRepository>("OffchainEventRepository")
        balanceRepository = container.get<OffchainBalanceRepository>("OffchainBalanceRepository")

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

        const created = service.createTeamMintEvent(toTeamId, "100", source, "tx-team-mint-xyz")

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

        assert.equal(balanceRepository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, toTeamId), "100")

    })

    it("returns the persisted mint event including timestamps", () => {

        const created = service.createTeamMintEvent(toTeamId, "100", source, "tx-team-mint-xyz")

        assert.ok(created.dateCreated)
        assert.ok(created.lastUpdated)
        assert.deepEqual(service.get(created._id), created)

    })

    it("does not create a team mint event with a negative amount", () => {

        assert.throws(() => {
            service.createTeamMintEvent(toTeamId, "-1", source, "tx-team-mint-negative")
        }, /Mint amount can not be negative./)

        assert.deepEqual(service.listAll(), [])
        assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")

    })

    it("allows a team mint event with a zero amount", () => {

        const created = service.createTeamMintEvent(toTeamId, "0", source, "tx-team-mint-zero")

        assert.equal(created.amount, "0")
        assert.equal(service.listAll().length, 1)
        assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")

    })

    it("creates a team burn event", () => {

        const created = service.createTeamBurnEvent(fromTeamId, "50", "tx-team-burn-xyz")

        const fetched = service.get(created._id)

        assert.ok(fetched)
        assert.equal(fetched._id, created._id)
        assert.equal(fetched.contractType, ContractType.DIAMONDS)
        assert.equal(fetched.event, "Transfer")
        assert.equal(fetched.toAddress, zeroAddress)
        assert.equal(fetched.fromTeamId, fromTeamId)
        assert.equal(fetched.amount, "50")
        assert.equal(fetched.transactionId, "tx-team-burn-xyz")

        assert.equal(balanceRepository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, fromTeamId), "-50")

    })

    it("does not create a team burn event with a zero amount", () => {

        assert.throws(() => {
            service.createTeamBurnEvent(fromTeamId, "0", "tx-team-burn-zero")
        }, /Burn amount can not be negative./)

        assert.deepEqual(service.listAll(), [])
        assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, fromTeamId), "0")

    })

    it("does not create a team burn event with a negative amount", () => {

        assert.throws(() => {
            service.createTeamBurnEvent(fromTeamId, "-1", "tx-team-burn-negative")
        }, /Burn amount can not be negative./)

        assert.deepEqual(service.listAll(), [])
        assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, fromTeamId), "0")

    })

    it("creates a team burn event with a source", () => {

        const created = service.createTeamBurnEventWithSource(fromTeamId, "50", "tx-team-burn-xyz", source)

        const fetched = service.get(created._id)

        assert.ok(fetched)
        assert.equal(fetched.contractType, ContractType.DIAMONDS)
        assert.equal(fetched.event, "Transfer")
        assert.equal(fetched.toAddress, zeroAddress)
        assert.equal(fetched.fromTeamId, fromTeamId)
        assert.equal(fetched.amount, "50")
        assert.equal(fetched.transactionId, "tx-team-burn-xyz")
        assert.deepEqual(fetched.source, source)

        assert.equal(balanceRepository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, fromTeamId), "-50")

    })

    it("does not create a team burn event with a source and zero amount", () => {

        assert.throws(() => {
            service.createTeamBurnEventWithSource(fromTeamId, "0", "tx-team-burn-zero", source)
        }, /Burn amount can not be negative./)

        assert.deepEqual(service.listAll(), [])
        assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, fromTeamId), "0")

    })

    it("does not create a team burn event with a source and negative amount", () => {

        assert.throws(() => {
            service.createTeamBurnEventWithSource(fromTeamId, "-1", "tx-team-burn-negative", source)
        }, /Burn amount can not be negative./)

        assert.deepEqual(service.listAll(), [])
        assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, fromTeamId), "0")

    })

    it("creates a player transfer event", () => {

        const created = service.createPlayerTransferEvent(fromTeamId, toTeamId, playerId, "tx-player-transfer-xyz")

        const fetched = service.get(created._id)

        assert.ok(fetched)
        assert.equal(fetched._id, created._id)
        assert.equal(fetched.contractType, ContractType.PLAYERS)
        assert.equal(fetched.event, "Transfer")
        assert.equal(fetched.fromTeamId, fromTeamId)
        assert.equal(fetched.toTeamId, toTeamId)
        assert.equal(fetched.playerId, playerId)
        assert.equal(fetched.transactionId, "tx-player-transfer-xyz")

        assert.equal(service.getBalanceForTeamId(ContractType.PLAYERS, fromTeamId), "0")
        assert.equal(service.getBalanceForTeamId(ContractType.PLAYERS, toTeamId), "0")

    })

    it("creates a free agent transfer event", () => {

        const created = service.createFreeAgentTransferEvent(toTeamId, playerId, "tx-free-agent-xyz")

        const fetched = service.get(created._id)

        assert.ok(fetched)
        assert.equal(fetched._id, created._id)
        assert.equal(fetched.contractType, ContractType.PLAYERS)
        assert.equal(fetched.event, "Transfer")
        assert.equal(fetched.fromTeamId, null)
        assert.equal(fetched.toTeamId, toTeamId)
        assert.equal(fetched.playerId, playerId)
        assert.equal(fetched.transactionId, "tx-free-agent-xyz")

        assert.equal(service.getBalanceForTeamId(ContractType.PLAYERS, toTeamId), "0")

    })

    it("creates a player drop transfer event", () => {

        const created = service.createPlayerDropTransferEvent(fromTeamId, playerId, "tx-player-drop-xyz")

        const fetched = service.get(created._id)

        assert.ok(fetched)
        assert.equal(fetched._id, created._id)
        assert.equal(fetched.contractType, ContractType.PLAYERS)
        assert.equal(fetched.event, "Transfer")
        assert.equal(fetched.fromTeamId, fromTeamId)
        assert.equal(fetched.toTeamId, null)
        assert.equal(fetched.playerId, playerId)
        assert.equal(fetched.transactionId, "tx-player-drop-xyz")

        assert.equal(service.getBalanceForTeamId(ContractType.PLAYERS, fromTeamId), "0")

    })

    it("creates a player experience event", () => {

        const created = service.createPlayerExperienceEvent(toTeamId, playerId, "25", source, "tx-player-experience-xyz")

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

        assert.equal(service.getBalanceForTeamId(ContractType.EXPERIENCE, toTeamId), "25")
        assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")

    })

    it("generates separate event ids for events belonging to the same transaction", () => {

        const first = service.createTeamMintEvent(toTeamId, "100", source, "transaction-1")

        const second = service.createTeamMintEvent(toTeamId, "200", source, "transaction-1")

        assert.notEqual(first._id, second._id)
        assert.equal(first.transactionId, second.transactionId)
        assert.equal(service.listByPage({ limit: 1 }).length, 2)

        assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "300")

    })

    it("preserves large mint amounts without losing precision", () => {

        const amount = "99999999999999999999999999999999999999"

        const created = service.createTeamMintEvent(toTeamId, amount, source, "tx-team-mint-large")

        assert.equal(created.amount, amount)
        assert.equal(service.get(created._id)?.amount, amount)
        assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), amount)

    })

    it("normalizes burn amounts using BigInt", () => {

        const created = service.createTeamBurnEvent(fromTeamId, "00050", "tx-team-burn-xyz")

        assert.equal(created.amount, "50")
        assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, fromTeamId), "-50")

    })

    it("normalizes experience amounts using BigInt", () => {

        const created = service.createPlayerExperienceEvent(toTeamId, playerId, "00025", source, "tx-player-experience-xyz")

        assert.equal(created.amount, "25")
        assert.equal(service.getBalanceForTeamId(ContractType.EXPERIENCE, toTeamId), "25")

    })

    it("updates the team balance through mint and burn events", () => {

        service.createTeamMintEvent(toTeamId, "1000", source, "tx-mint")

        service.createTeamBurnEvent(toTeamId, "250", "tx-burn")

        assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "750")

        assert.equal(
            service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId),
            eventRepository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, toTeamId)
        )

    })

    it("updates the player experience balance through experience events", () => {

        service.createPlayerExperienceEvent(toTeamId, playerId, "25", source, "tx-experience-1")

        service.createPlayerExperienceEvent(toTeamId, playerId, "50", source, "tx-experience-2")

        assert.equal(service.getBalanceByPlayerIdAndContractType(ContractType.EXPERIENCE, playerId), "75")
        assert.equal(service.getBalanceForTeamId(ContractType.EXPERIENCE, toTeamId), "75")

    })

    it("rolls back events created inside a failed transaction", () => {

        assert.throws(() => {

            schemaService.transaction(() => {

                service.createTeamMintEvent(toTeamId, "100", source, "tx-team-mint-xyz")

                throw new Error("Rollback")

            })

        }, /Rollback/)

        assert.deepEqual(service.listAll(), [])
        assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")

    })

    describe("getBalanceForTeamId", () => {

        it("returns zero for a team without events", () => {

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")

        })

        it("allows a team to have a negative balance", () => {

            service.createTeamMintEvent(toTeamId, "100", source, "tx-mint")
            service.createTeamBurnEvent(toTeamId, "150", "tx-burn")

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "-50")

        })

        it("maintains separate balances for different teams", () => {

            service.createTeamMintEvent(fromTeamId, "100", source, "tx-mint-1")
            service.createTeamMintEvent(toTeamId, "200", source, "tx-mint-2")

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, fromTeamId), "100")
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "200")

        })

        it("maintains separate balances for different contract types", () => {

            service.createTeamMintEvent(toTeamId, "100", source, "tx-mint")
            service.createPlayerExperienceEvent(toTeamId, playerId, "25", source, "tx-experience")

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "100")
            assert.equal(service.getBalanceForTeamId(ContractType.EXPERIENCE, toTeamId), "25")

        })

        it("matches the balance calculated from event history", () => {

            service.createTeamMintEvent(toTeamId, "1000", source, "tx-mint-1")
            service.createTeamBurnEvent(toTeamId, "250", "tx-burn-1")
            service.createTeamMintEvent(toTeamId, "500", source, "tx-mint-2")
            service.createTeamBurnEventWithSource(toTeamId, "100", "tx-burn-2", source)

            const balance = service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId)

            const historicalBalance = eventRepository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, toTeamId)

            assert.equal(balance, "1150")
            assert.equal(balance, historicalBalance)

        })

    })

    describe("getBalancesForTeamIds", () => {

        it("returns an empty map when no team IDs are provided", () => {

            const balances = service.getBalancesForTeamIds(ContractType.DIAMONDS, [])

            assert.equal(balances.size, 0)

        })

        it("returns balances for multiple teams", () => {

            service.createTeamMintEvent(fromTeamId, "100", source, "tx-mint-1")
            service.createTeamMintEvent(toTeamId, "200", source, "tx-mint-2")

            const balances = service.getBalancesForTeamIds(ContractType.DIAMONDS, [fromTeamId, toTeamId])

            assert.equal(balances.size, 2)
            assert.equal(balances.get(fromTeamId), 100n)
            assert.equal(balances.get(toTeamId), 200n)

        })

        it("returns zero for teams without events", () => {

            service.createTeamMintEvent(toTeamId, "100", source, "tx-mint")

            const balances = service.getBalancesForTeamIds(ContractType.DIAMONDS, [fromTeamId, toTeamId])

            assert.equal(balances.size, 2)
            assert.equal(balances.get(fromTeamId), 0n)
            assert.equal(balances.get(toTeamId), 100n)

        })

        it("matches balances calculated from event history", () => {

            service.createTeamMintEvent(fromTeamId, "1000", source, "tx-mint-1")
            service.createTeamMintEvent(toTeamId, "500", source, "tx-mint-2")
            service.createTeamBurnEvent(fromTeamId, "250", "tx-burn-1")
            service.createTeamBurnEvent(toTeamId, "750", "tx-burn-2")

            const teamIds = [fromTeamId, toTeamId, "team-3"]

            const balances = service.getBalancesForTeamIds(ContractType.DIAMONDS, teamIds)

            const historicalBalances = eventRepository.getBalancesByTeamIdsAndContractType(ContractType.DIAMONDS, teamIds)

            assert.equal(balances.get(fromTeamId), 750n)
            assert.equal(balances.get(toTeamId), -250n)
            assert.equal(balances.get("team-3"), 0n)

            assert.deepEqual(balances, historicalBalances)

        })

    })

    describe("createAll", () => {

        it("does nothing when no events are provided", () => {

            service.createAll([])

            assert.deepEqual(service.listAll(), [])

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, fromTeamId), "0")
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")

        })

        it("does not update balances when events are only built", () => {

            service.buildTeamMintEvent(toTeamId, "100", source, "tx-mint")
            service.buildTeamBurnEventWithSource(fromTeamId, "50", "tx-burn", source)
            service.buildPlayerExperienceEvent(toTeamId, playerId, "25", source, "tx-experience")

            assert.deepEqual(service.listAll(), [])

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, fromTeamId), "0")
            assert.equal(service.getBalanceForTeamId(ContractType.EXPERIENCE, toTeamId), "0")

        })

        it("creates multiple events and updates the team balance", () => {

            const first = service.buildTeamMintEvent(toTeamId, "100", source, "tx-mint-1")
            const second = service.buildTeamMintEvent(toTeamId, "200", source, "tx-mint-2")

            service.createAll([first, second])

            assert.equal(service.listAll().length, 2)
            assert.ok(service.get(first._id))
            assert.ok(service.get(second._id))

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "300")

        })

        it("combines mint and burn events for the same team", () => {

            const mint = service.buildTeamMintEvent(toTeamId, "1000", source, "tx-mint")
            const burn = service.buildTeamBurnEventWithSource(toTeamId, "250", "tx-burn", source)

            service.createAll([mint, burn])

            assert.equal(service.listAll().length, 2)
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "750")

        })

        it("updates existing balances", () => {

            service.createTeamMintEvent(toTeamId, "100", source, "tx-initial")

            const mint = service.buildTeamMintEvent(toTeamId, "200", source, "tx-mint")
            const burn = service.buildTeamBurnEventWithSource(toTeamId, "50", "tx-burn", source)

            service.createAll([mint, burn])

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "250")

        })

        it("updates balances for multiple teams", () => {

            const first = service.buildTeamMintEvent(fromTeamId, "100", source, "tx-mint-1")
            const second = service.buildTeamMintEvent(toTeamId, "200", source, "tx-mint-2")

            service.createAll([first, second])

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, fromTeamId), "100")
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "200")

        })

        it("updates balances for multiple contract types", () => {

            const mint = service.buildTeamMintEvent(toTeamId, "100", source, "tx-mint")
            const experience = service.buildPlayerExperienceEvent(toTeamId, playerId, "25", source, "tx-experience")

            service.createAll([mint, experience])

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "100")
            assert.equal(service.getBalanceForTeamId(ContractType.EXPERIENCE, toTeamId), "25")
            assert.equal(service.getBalanceByPlayerIdAndContractType(ContractType.EXPERIENCE, playerId), "25")

        })

        it("updates both team balances for a transfer event", () => {

            service.createTeamMintEvent(fromTeamId, "1000", source, "tx-mint")

            const transfer = service.buildTeamMintEvent(toTeamId, "250", source, "tx-transfer")

            transfer.fromAddress = null
            transfer.fromTeamId = fromTeamId

            service.createAll([transfer])

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, fromTeamId), "750")
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "250")

        })

        it("preserves the historical behavior of same-team events", () => {

            const event = service.buildTeamMintEvent(toTeamId, "100", source, "tx-same-team")

            event.fromAddress = null
            event.fromTeamId = toTeamId

            service.createAll([event])

            const historicalBalance = eventRepository.getBalanceByTeamIdAndContractType(ContractType.DIAMONDS, toTeamId)

            assert.equal(historicalBalance, "100")
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), historicalBalance)

        })

        it("preserves precision when aggregating large amounts", () => {

            const first = service.buildTeamMintEvent(toTeamId, "100000000000000000000000000000", source, "tx-mint-1")
            const second = service.buildTeamMintEvent(toTeamId, "1", source, "tx-mint-2")

            service.createAll([first, second])

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "100000000000000000000000000001")

        })

        it("matches historical balances after creating a batch of events", () => {

            const first = service.buildTeamMintEvent(fromTeamId, "1000", source, "tx-mint-1")
            const second = service.buildTeamMintEvent(toTeamId, "500", source, "tx-mint-2")
            const third = service.buildTeamBurnEventWithSource(fromTeamId, "250", "tx-burn-1", source)
            const fourth = service.buildTeamBurnEventWithSource(toTeamId, "750", "tx-burn-2", source)

            service.createAll([first, second, third, fourth])

            const teamIds = [fromTeamId, toTeamId]

            const balances = service.getBalancesForTeamIds(ContractType.DIAMONDS, teamIds)

            const historicalBalances = eventRepository.getBalancesByTeamIdsAndContractType(ContractType.DIAMONDS, teamIds)

            assert.deepEqual(balances, historicalBalances)

        })

        it("rolls back all events and balances when a batch contains duplicate IDs", () => {

            const event = service.buildTeamMintEvent(toTeamId, "100", source, "tx-mint")

            assert.throws(() => {

                service.createAll([event, event])

            })

            assert.deepEqual(service.listAll(), [])
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")

        })

        it("preserves existing events and balances when a batch fails", () => {

            service.createTeamMintEvent(toTeamId, "500", source, "tx-initial")

            const event = service.buildTeamMintEvent(toTeamId, "100", source, "tx-mint")

            assert.throws(() => {

                service.createAll([event, event])

            })

            assert.equal(service.listAll().length, 1)
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "500")

        })

        it("rolls back events and balances when an outer transaction fails", () => {

            service.createTeamMintEvent(toTeamId, "500", source, "tx-initial")

            const mint = service.buildTeamMintEvent(toTeamId, "100", source, "tx-mint")
            const burn = service.buildTeamBurnEventWithSource(toTeamId, "50", "tx-burn", source)

            assert.throws(() => {

                schemaService.transaction(() => {

                    service.createAll([mint, burn])

                    throw new Error("Rollback")

                })

            }, /Rollback/)

            assert.equal(service.listAll().length, 1)
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "500")

        })

        it("rolls back events when a balance adjustment fails", () => {

            const mint = service.buildTeamMintEvent(toTeamId, "100", source, "tx-mint")

            schemaService.getDatabase().exec(`
                CREATE TRIGGER fail_balance_insert
                BEFORE INSERT ON offchain_balance
                BEGIN
                    SELECT RAISE(ABORT, 'Balance adjustment failed');
                END;
            `)

            assert.throws(() => {

                service.createAll([mint])

            }, /Balance adjustment failed/)

            assert.deepEqual(service.listAll(), [])
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")

        })

    })

    describe("put", () => {

        it("creates a new event and updates its balance", () => {

            const event = service.buildTeamMintEvent(toTeamId, "100", source, "tx-mint")

            const created = service.put({
                ...event,
                dateCreated: new Date().toISOString(),
                lastUpdated: new Date().toISOString()
            })

            assert.ok(service.get(created._id))
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "100")

        })

        it("updates the balance when an existing mint amount changes", () => {

            const event = service.createTeamMintEvent(toTeamId, "100", source, "tx-mint")

            event.amount = "250"

            service.put(event)

            assert.equal(service.listAll().length, 1)
            assert.equal(service.get(event._id)?.amount, "250")
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "250")

        })

        it("updates the balance when an existing burn amount changes", () => {

            service.createTeamMintEvent(toTeamId, "1000", source, "tx-mint")

            const event = service.createTeamBurnEvent(toTeamId, "100", "tx-burn")

            event.amount = "250"

            service.put(event)

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "750")

        })

        it("does not change the balance when an identical event is put again", () => {

            const event = service.createTeamMintEvent(toTeamId, "100", source, "tx-mint")

            service.put(event)
            service.put(event)

            assert.equal(service.listAll().length, 1)
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "100")

        })

        it("updates both balances when the receiving team changes", () => {

            const event = service.createTeamMintEvent(toTeamId, "100", source, "tx-mint")

            event.toTeamId = fromTeamId

            service.put(event)

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, fromTeamId), "100")

        })

        it("updates both balances when the sending team changes", () => {

            const event = service.createTeamBurnEvent(fromTeamId, "100", "tx-burn")

            event.fromTeamId = toTeamId

            service.put(event)

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, fromTeamId), "0")
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "-100")

        })

        it("updates both balances when the contract type changes", () => {

            const event = service.createTeamMintEvent(toTeamId, "100", source, "tx-mint")

            event.contractType = ContractType.EXPERIENCE

            service.put(event)

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")
            assert.equal(service.getBalanceForTeamId(ContractType.EXPERIENCE, toTeamId), "100")

        })

        it("reverses the balance adjustment when the amount becomes null", () => {

            const event = service.createTeamMintEvent(toTeamId, "100", source, "tx-mint")

            event.amount = null

            service.put(event)

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")

        })

        it("reverses the balance adjustment when the amount becomes zero", () => {

            const event = service.createTeamMintEvent(toTeamId, "100", source, "tx-mint")

            event.amount = "0"

            service.put(event)

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")

        })

        it("reverses the balance adjustment when the contract type becomes null", () => {

            const event = service.createTeamMintEvent(toTeamId, "100", source, "tx-mint")

            event.contractType = null

            service.put(event)

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")

        })

        it("reverses the balance adjustment when the receiving team becomes null", () => {

            const event = service.createTeamMintEvent(toTeamId, "100", source, "tx-mint")

            event.toTeamId = null

            service.put(event)

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")

        })

        it("updates both balances when a transfer amount changes", () => {

            service.createTeamMintEvent(fromTeamId, "1000", source, "tx-mint")

            const transfer = service.buildTeamMintEvent(toTeamId, "100", source, "tx-transfer")

            transfer.fromAddress = null
            transfer.fromTeamId = fromTeamId

            service.createAll([transfer])

            const event = service.get(transfer._id)

            assert.ok(event)

            event.amount = "250"

            service.put(event)

            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, fromTeamId), "750")
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "250")

        })

        it("matches historical balances after replacing events", () => {

            const first = service.createTeamMintEvent(fromTeamId, "1000", source, "tx-mint-1")
            const second = service.createTeamMintEvent(toTeamId, "500", source, "tx-mint-2")

            first.amount = "1500"
            second.amount = "750"

            service.put(first)
            service.put(second)

            const teamIds = [fromTeamId, toTeamId]

            const balances = service.getBalancesForTeamIds(ContractType.DIAMONDS, teamIds)

            const historicalBalances = eventRepository.getBalancesByTeamIdsAndContractType(ContractType.DIAMONDS, teamIds)

            assert.deepEqual(balances, historicalBalances)

        })

        it("rolls back event changes and balance adjustments when an outer transaction fails", () => {

            const event = service.createTeamMintEvent(toTeamId, "100", source, "tx-mint")

            event.amount = "250"

            assert.throws(() => {

                schemaService.transaction(() => {

                    service.put(event)

                    throw new Error("Rollback")

                })

            }, /Rollback/)

            assert.equal(service.get(event._id)?.amount, "100")
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "100")

        })

        it("rolls back event changes when a balance adjustment fails", () => {

            const event = service.createTeamMintEvent(toTeamId, "100", source, "tx-mint")

            schemaService.getDatabase().exec(`
                CREATE TRIGGER fail_balance_update
                BEFORE UPDATE ON offchain_balance
                BEGIN
                    SELECT RAISE(ABORT, 'Balance adjustment failed');
                END;
            `)

            event.amount = "250"

            assert.throws(() => {

                service.put(event)

            }, /Balance adjustment failed/)

            assert.equal(service.get(event._id)?.amount, "100")
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "100")

        })

    })

    describe("transaction consistency", () => {

        it("rolls back an individual event when a balance adjustment fails", () => {

            schemaService.getDatabase().exec(`
                CREATE TRIGGER fail_balance_insert
                BEFORE INSERT ON offchain_balance
                BEGIN
                    SELECT RAISE(ABORT, 'Balance adjustment failed');
                END;
            `)

            assert.throws(() => {

                service.createTeamMintEvent(toTeamId, "100", source, "tx-mint")

            }, /Balance adjustment failed/)

            assert.deepEqual(service.listAll(), [])
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")

        })

        it("rolls back all balance adjustments when one adjustment fails", () => {

            service.createTeamMintEvent(fromTeamId, "1000", source, "tx-mint")

            const transfer = service.buildTeamMintEvent(toTeamId, "250", source, "tx-transfer")

            transfer.fromAddress = null
            transfer.fromTeamId = fromTeamId

            schemaService.getDatabase().exec(`
                CREATE TRIGGER fail_receiving_balance
                BEFORE INSERT ON offchain_balance
                WHEN NEW.teamId = 'team-2'
                BEGIN
                    SELECT RAISE(ABORT, 'Receiving balance adjustment failed');
                END;
            `)

            assert.throws(() => {

                service.createAll([transfer])

            }, /Receiving balance adjustment failed/)

            assert.equal(service.listAll().length, 1)
            assert.equal(service.get(transfer._id), undefined)
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, fromTeamId), "1000")
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "0")

        })

        it("preserves existing balances when an individual event is rolled back", () => {

            service.createTeamMintEvent(toTeamId, "500", source, "tx-initial")

            assert.throws(() => {

                schemaService.transaction(() => {

                    service.createTeamBurnEvent(toTeamId, "250", "tx-burn")

                    throw new Error("Rollback")

                })

            }, /Rollback/)

            assert.equal(service.listAll().length, 1)
            assert.equal(service.getBalanceForTeamId(ContractType.DIAMONDS, toTeamId), "500")

        })

    })

})