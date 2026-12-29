import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { TeamMarketOfferRepository, TeamMarketOffer } from "../../src/repository/team-market-offer-repository.js"
import { TeamMarketOfferStatus } from "../../src/service/enums.js"

describe("TeamMarketOfferRepository", () => {
    let schemaService: SchemaService
    let repository: TeamMarketOfferRepository
    let sellerUserId: string
    let sellerPaymentTeamId: string
    let salePlayerId: string

    function createUser(): string {
        const id = randomUUID()
        schemaService.getDatabase().prepare(`INSERT INTO user (_id, address) VALUES (?, ?)`).run(id, id)
        return id
    }

    function createTeam(): string {
        const id = randomUUID()
        schemaService.getDatabase().prepare(`INSERT INTO team (_id, longTermRating, seasonRating, developmentStrategy, colors) VALUES (?, '{}', '{}', '{}', '{}')`).run(id)
        return id
    }

    function createPlayer(): string {
        const id = randomUUID()
        schemaService.getDatabase().prepare(`
            INSERT INTO player (_id, firstName, lastName, primaryPosition, zodiacSign, personalityType,
                pitchingProfile, hittingProfile, throws, hits, isRetired, age, stamina, overallRating,
                pitchRatings, hittingRatings, potentialOverallRating, potentialPitchRatings, potentialHittingRatings)
            VALUES (?, 'Bob', 'Smith', 'C', 'ZOD', 'ENFJ', '{}', '{}', 'R', 'L', 0, 18, 1, 60, '{}', '{}', 75, '{}', '{}')
        `).run(id)
        return id
    }

    function listing(overrides: Partial<TeamMarketOffer> = {}): TeamMarketOffer {
        return repository.put({
            sellerUserId: sellerUserId,
            sellerPaymentTeamId: sellerPaymentTeamId,
            salePlayerIds: [salePlayerId],
            exchangePlayerIds: [],
            diamondAmount: "100",
            status: TeamMarketOfferStatus.PENDING,
            ...overrides
        })
    }

    function bid(amount: string, overrides: Partial<TeamMarketOffer> = {}): TeamMarketOffer {
        return listing({
            buyerUserId: createUser(),
            buyerPaymentTeamId: createTeam(),
            diamondAmount: amount,
            ...overrides
        })
    }

    beforeEach(async () => {
        const container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()
        repository = container.get<TeamMarketOfferRepository>("TeamMarketOfferRepository")
        sellerUserId = createUser()
        sellerPaymentTeamId = createTeam()
        salePlayerId = createPlayer()
    })

    afterEach(() => schemaService.close())

    it("creates and retrieves an offer with exact diamond amount and nullable fields", () => {
        const offer = bid("100000000000000000000000000000000000001")
        assert.ok(offer._id)
        assert.equal(offer.diamondAmount, "100000000000000000000000000000000000001")
        assert.equal(offer.settlementTransactionId, null)
        assert.equal(offer.expires, null)
        assert.ok(offer.dateCreated)
        assert.ok(offer.lastUpdated)
        assert.deepEqual(repository.get(offer._id), offer)
        assert.equal(repository.get("missing"), undefined)
    })

    it("updates status while preserving creation date", () => {
        const offer = listing({dateCreated: "2025-01-01T00:00:00.000Z"})
        const saved = repository.put({...offer, status: TeamMarketOfferStatus.CANCELLED, dateCreated: "2026-01-01T00:00:00.000Z"})
        assert.equal(saved.dateCreated, offer.dateCreated)
        assert.equal(saved.status, TeamMarketOfferStatus.CANCELLED)
        assert.deepEqual(repository.get(saved._id!), saved)
    })

    it("finds only pending public listings for a player", () => {
        const expected = listing()
        bid("200")
        listing({salePlayerIds: [createPlayer()]})
        listing({status: TeamMarketOfferStatus.CANCELLED})
        assert.deepEqual(repository.getPendingSaleListingByPlayerId(salePlayerId), expected)
        assert.equal(repository.getPendingSaleListingByPlayerId(createPlayer()), undefined)
    })

    it("filters pending public listings by seller", () => {
        const expected = listing()
        bid("200")
        listing({sellerUserId: createUser(), salePlayerIds: [createPlayer()]})
        listing({status: TeamMarketOfferStatus.CANCELLED})
        assert.deepEqual(repository.listSaleListingsBySellerUserId(sellerUserId), [expected])
    })

    it("sorts pending bids exactly, excluding public listings and other players", () => {
        const low = bid("100000000000000000000000000000000000000")
        const high = bid("100000000000000000000000000000000000001")
        bid("999999999999999999999999999999999999999", {status: TeamMarketOfferStatus.CANCELLED})
        bid("999999999999999999999999999999999999999", {salePlayerIds: [createPlayer()]})
        listing({diamondAmount: "999999999999999999999999999999999999999"})
        assert.deepEqual(repository.listPendingByPlayerId(salePlayerId), [high, low])
        assert.deepEqual(repository.getHighestPendingByPlayerId(salePlayerId), high)
        assert.equal(repository.getHighestPendingByPlayerId(createPlayer()), undefined)
    })

    it("filters bids by buyer and optionally player", () => {
        const first = bid("100", {dateCreated: "2025-01-01T00:00:00.000Z"})
        const second = bid("200", {buyerUserId: first.buyerUserId, salePlayerIds: [createPlayer()], dateCreated: "2025-01-02T00:00:00.000Z"})
        bid("300")
        bid("400", {buyerUserId: first.buyerUserId, status: TeamMarketOfferStatus.CANCELLED})
        listing({sellerUserId: first.buyerUserId!, salePlayerIds: [createPlayer()]})
        assert.deepEqual(repository.listPendingByBuyerUserId(first.buyerUserId!), [second, first])
        assert.deepEqual(repository.listPendingByBuyerUserIdAndPlayerId(first.buyerUserId!, salePlayerId), [first])
    })

    it("paginates pending public listings newest first", () => {
        const first = listing({dateCreated: "2025-01-01T00:00:00.000Z"})
        const second = listing({salePlayerIds: [createPlayer()], dateCreated: "2025-01-02T00:00:00.000Z"})
        const third = listing({salePlayerIds: [createPlayer()], dateCreated: "2025-01-03T00:00:00.000Z"})
        bid("500")
        listing({status: TeamMarketOfferStatus.CANCELLED})
        assert.deepEqual(repository.listPendingSaleListings(), [third, second, first])
        assert.deepEqual(repository.listPendingSaleListings({limit: 2}), [third, second])
        assert.deepEqual(repository.listPendingSaleListings({limit: 2, offset: 2}), [first])
        assert.deepEqual(repository.listPendingSaleListings({offset: 1}), [second, first])
    })

    it("returns one highest pending bid per player for the seller, with original tie breaking", () => {
        const first = bid("900000000000000000001", {dateCreated: "2025-01-01T00:00:00.000Z"})
        bid(first.diamondAmount, {dateCreated: "2025-01-02T00:00:00.000Z"})
        const second = bid("900000000000000000002", {salePlayerIds: [createPlayer()]})
        bid("999999999999999999999", {sellerUserId: createUser()})
        bid("999999999999999999999", {status: TeamMarketOfferStatus.CANCELLED})
        listing({diamondAmount: "999999999999999999999"})
        assert.deepEqual(repository.getHighestBidsForUserPlayers(sellerUserId), [second, first])
    })

    it("rejects duplicate pending public listings and permits a replacement after cancellation", () => {
        const first = listing()
        assert.throws(() => listing(), /UNIQUE constraint failed/)
        repository.put({...first, status: TeamMarketOfferStatus.CANCELLED})
        assert.ok(listing()._id)
    })

    it("rejects duplicate pending bids by the same buyer for the same player", () => {
        const first = bid("100")
        assert.throws(() => bid("200", {buyerUserId: first.buyerUserId, buyerPaymentTeamId: first.buyerPaymentTeamId}), /UNIQUE constraint failed/)
        repository.put({...first, status: TeamMarketOfferStatus.CANCELLED})
        assert.ok(bid("200", {buyerUserId: first.buyerUserId})._id)
    })

    it("persists pending bids from AI teams and finds them by player and team", () => {
        const buyerTeamId = createTeam()
        const first = bid("200", { buyerUserId: null, sellerUserId: null, buyerPaymentTeamId: buyerTeamId })
        const second = bid("100", { buyerUserId: null, sellerUserId: null })
        bid("500", { buyerUserId: null, sellerUserId: null, sellerPaymentTeamId: createTeam(), salePlayerIds: [createPlayer()] })
        assert.equal(repository.get(first._id)?.sellerUserId, null)
        assert.deepEqual(repository.listPendingByPlayerId(salePlayerId), [first, second])
        assert.deepEqual(repository.listPendingByBuyerTeamId(buyerTeamId, salePlayerId), [first])
        assert.deepEqual(repository.listPendingBySellerTeamId(sellerPaymentTeamId), [first, second])
    })

    it("rejects duplicate pending bids by an AI team for one player", () => {
        const buyerTeamId = createTeam()
        const first = bid("100", { buyerUserId: null, sellerUserId: null, buyerPaymentTeamId: buyerTeamId })
        assert.throws(() => bid("200", { buyerUserId: null, sellerUserId: null, buyerPaymentTeamId: buyerTeamId }), /UNIQUE constraint failed/)
        repository.put({...first, status: TeamMarketOfferStatus.CANCELLED})
        assert.ok(bid("200", { buyerUserId: null, sellerUserId: null, buyerPaymentTeamId: buyerTeamId })._id)
    })

    it("records the initiating team for listings and bids", () => {
        const sale = listing()
        const offer = bid("100")
        assert.equal(sale.initiatingTeamId, sellerPaymentTeamId)
        assert.equal(offer.initiatingTeamId, offer.buyerPaymentTeamId)
    })

    it("persists signed amounts and excludes seller initiated offers from highest bids", () => {
        const outgoing = bid("100", { initiatingTeamId: sellerPaymentTeamId })
        const zero = bid("0")
        const negative = bid("-100")
        assert.deepEqual(repository.get(outgoing._id), outgoing)
        assert.deepEqual(repository.listPendingByPlayerId(salePlayerId), [outgoing, zero, negative])
        assert.deepEqual(repository.getHighestPendingByPlayerId(salePlayerId), zero)
        assert.deepEqual(repository.getHighestBidsForUserPlayers(sellerUserId), [zero])
    })

    it("round trips multi-player packages and finds either side", () => {
        const second = createPlayer()
        const exchange = createPlayer()
        const offer = bid("-100", {salePlayerIds: [salePlayerId, second], exchangePlayerIds: [exchange]})
        assert.deepEqual(repository.get(offer._id), offer)
        assert.deepEqual(repository.listPendingByPlayerId(second), [offer])
        assert.deepEqual(repository.listPendingByPlayerId(exchange), [offer])
        assert.equal(repository.getHighestPendingByPlayerId(salePlayerId), undefined)
        assert.throws(() => repository.put({...offer, _id: randomUUID(), salePlayerIds: [second, salePlayerId]}), /UNIQUE constraint failed/)
        assert.throws(() => bid("0", {exchangePlayerIds: [salePlayerId]}), /Invalid trade player package/)
    })

    it("enforces foreign keys", () => {
        assert.throws(() => listing({salePlayerIds: ["missing"]}), /FOREIGN KEY constraint failed/)
    })

    it("rolls back a failed market transaction", () => {
        assert.throws(() => schemaService.transaction(() => {
            listing()
            bid("200")
            throw new Error("Rollback")
        }), /Rollback/)
        assert.deepEqual(repository.listPendingSaleListings(), [])
        assert.deepEqual(repository.listPendingByPlayerId(salePlayerId), [])
    })
})
