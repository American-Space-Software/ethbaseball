import "reflect-metadata"
import assert from "node:assert/strict"
import { ethers } from "ethers"
import { Position } from "baseball-sim-engine"

import { AITeamService } from "../src/service/ai-team-service.js"
import { FinanceService } from "../src/service/finance-service.js"
import { TeamService } from "../src/service/data/team-service.js"
import { PlayerService } from "../src/service/data/player-service.js"
import { TeamLeagueSeasonService } from "../src/service/data/team-league-season-service.js"
import { PlayerLeagueSeasonService } from "../src/service/data/player-league-season-service.js"
import { TeamTransactionService } from "../src/service/data/team-transaction-service.js"
import { TeamMarketOfferService } from "../src/service/data/team-market-offer-service.js"
import { OffchainEventService } from "../src/service/data/offchain-event-service.js"
import { SchemaService } from "../src/service/data/schema-service.js"
import { Team, Player, PlayerLeagueSeason, TeamLeagueSeason, TeamMarketOffer, Season } from "../src/repository/dtos.js"
import { AVG_AAV_CONTRACT, MIN_AAV_CONTRACT, PLAYER_LEAGUE_AVERAGE_RATING, PlayerTradeStatus, TeamMarketOfferStatus, DEFAULT_ROSTER_CONSTRAINTS } from "../src/service/enums.js"

describe("AITeamService", () => {

    let service:AITeamService
    let teamService:TeamService
    let playerService:PlayerService
    let teamLeagueSeasonService:TeamLeagueSeasonService
    let playerLeagueSeasonService:PlayerLeagueSeasonService
    let teamTransactionService:TeamTransactionService
    let teamMarketOfferService:TeamMarketOfferService
    let offchainEventService:OffchainEventService
    let financeService:FinanceService
    let schemaService:SchemaService

    let team:Team
    let buyer:Team
    let tls:TeamLeagueSeason
    let buyerTLS:TeamLeagueSeason
    let season:Season
    let date:Date
    let roster:PlayerLeagueSeason[]
    let buyerRoster:PlayerLeagueSeason[]
    let freeAgents:PlayerLeagueSeason[]
    let pending:TeamMarketOffer[]

    const money = (amount:number) => ethers.parseUnits(amount.toString(), "ether")

    beforeEach(() => {

        teamService = Object.create(TeamService.prototype)
        playerService = Object.create(PlayerService.prototype)
        teamLeagueSeasonService = Object.create(TeamLeagueSeasonService.prototype)
        playerLeagueSeasonService = Object.create(PlayerLeagueSeasonService.prototype)
        teamTransactionService = Object.create(TeamTransactionService.prototype)
        teamMarketOfferService = Object.create(TeamMarketOfferService.prototype)
        offchainEventService = Object.create(OffchainEventService.prototype)
        financeService = Object.create(FinanceService.prototype)
        schemaService = Object.create(SchemaService.prototype)

        service = new AITeamService(teamService, playerService, teamLeagueSeasonService, playerLeagueSeasonService, teamTransactionService, teamMarketOfferService, offchainEventService, financeService, schemaService)

        season = {
            _id: "season",
            isComplete: false,
            startDate: "2030-01-01T00:00:00.000Z",
            endDate: "2030-12-31T00:00:00.000Z"
        } as Season

        date = new Date(2030, 0, 25)
        team = createTeam("seller")
        buyer = createTeam("buyer")
        tls = createTeamLeagueSeason(team)
        buyerTLS = createTeamLeagueSeason(buyer)

        for (const record of [tls, buyerTLS]) {
            record.financeSeason.revenue.projectedRemaining.total = money(100000000).toString()
            record.financeSeason.revenue.projectedTotal.total = money(100000000).toString()
            record.financeSeason.profit.projectedRemaining.total = money(100000000).toString()
        }

        roster = []
        buyerRoster = []
        freeAgents = []
        pending = []

        teamService.listRequiredRosterSpots = () => []
        teamService.get = id => id == team._id ? team : id == buyer._id ? buyer : undefined
        teamLeagueSeasonService.getByTeamSeason = current => current._id == team._id ? tls : buyerTLS
        playerLeagueSeasonService.getMostRecentByTeamSeason = current => current._id == team._id ? roster : buyerRoster
        playerLeagueSeasonService.getMostRecentByTeamsSeason = teams => teams.flatMap(current => current._id == team._id ? roster : buyerRoster)
        offchainEventService.getBalancesForTeamIds = (contractType, ids) => new Map(ids.map(id => [id, BigInt(offchainEventService.getBalanceForTeamId(contractType, id))]))
        playerLeagueSeasonService.getFreeAgentsBySeason = (_season, positions) => freeAgents.filter(pls => positions.includes(pls.primaryPosition)).sort((a, b) => b.overallRating - a.overallRating)
        playerLeagueSeasonService.put = pls => pls
        teamMarketOfferService.listPendingByBuyerTeamId = id => pending.filter(offer => offer.buyerPaymentTeamId == id && offer.status == TeamMarketOfferStatus.PENDING)
        teamMarketOfferService.listPendingBySellerTeamId = id => pending.filter(offer => offer.sellerPaymentTeamId == id && offer.status == TeamMarketOfferStatus.PENDING)
        teamMarketOfferService.get = id => pending.find(offer => offer._id == id)
        offchainEventService.getBalanceForTeamId = () => money(1000000000).toString()

        Object.assign(schemaService, {
            transaction: (callback:Function) => callback()
        })

    })

    it("should spend no more than 25 percent of projected revenue on development", () => {
        setOperatingProjection(1000000, 500000)
        assert.equal(service["determineDevelopmentBudgetPercent"](team, tls, season), 25)
    })

    it("should not use cash reserves to fund player development", () => {
        setOperatingProjection(1000000, 150000, 50000)
        // 150,000 profit plus existing 50,000 expense, less 100,000 operating reserve.
        assert.equal(service["determineDevelopmentBudgetPercent"](team, tls, season), 10)
    })

    it("should reserve minimum payroll for required roster spots before development", () => {
        setOperatingProjection(1000000, 700000)
        teamService.listRequiredRosterSpots = () => [Position.CATCHER]
        assert.equal(service["determineDevelopmentBudgetPercent"](team, tls, season), 10)
    })

    it("should stop development spending when operating revenue cannot support it", () => {
        setOperatingProjection(1000000, -70000, 50000)
        assert.equal(service["determineDevelopmentBudgetPercent"](team, tls, season), 0)
    })

    it("should prefer a sustainable signing over a cheap player about to enter expensive arbitration", () => {
        setOperatingProjection(2000000, 1500000)
        let soonArbitration = createFreeAgent("soon-arbitration", PLAYER_LEAGUE_AVERAGE_RATING)
        let prospect = createFreeAgent("prospect", PLAYER_LEAGUE_AVERAGE_RATING - 20)
        playerService.createRookieContract(soonArbitration.player)
        soonArbitration.player.contract.years = soonArbitration.player.contract.years.slice(2)
        playerService.createRookieContract(prospect.player)
        freeAgents = [soonArbitration, prospect]
        assert.equal(service["findFreeAgent"](team, tls, Position.CATCHER, season, date)?.playerId, prospect.playerId)
    })

    it("should prevent discretionary upgrades even when the team has substantial cash", () => {
        setOperatingProjection(1000000, 0)
        let outgoing = createContractedPlayer("outgoing", team, money(MIN_AAV_CONTRACT))
        let incoming = createFreeAgent("incoming", PLAYER_LEAGUE_AVERAGE_RATING + 5)
        freeAgents = [incoming]
        assert.equal(service["findReplacement"](team, tls, outgoing, season, date), undefined)
    })

    it("should use the cheapest affordable option when a required roster vacancy needs cash reserves", () => {
        setOperatingProjection(1000000, 0)
        let expensive = createFreeAgent("expensive", PLAYER_LEAGUE_AVERAGE_RATING + 1)
        let cheap = createFreeAgent("cheap", PLAYER_LEAGUE_AVERAGE_RATING - 10)
        freeAgents = [expensive, cheap]
        playerService.getAskingPrice = pls => pls == expensive ? money(2000000).toString() : money(500000).toString()
        assert.equal(service["findFreeAgent"](team, tls, Position.CATCHER, season, date)?.playerId, cheap.playerId)
    })

    function setOperatingProjection(revenue:number, profit:number, development:number = 0): void {
        tls.financeSeason.revenue.projectedRemaining.total = money(revenue).toString()
        tls.financeSeason.revenue.projectedTotal.total = money(revenue).toString()
        tls.financeSeason.profit.projectedRemaining.total = money(profit).toString()
        tls.financeSeason.expenses.projectedRemaining.playerDevelopment = money(development).toString()
    }

    it("should select the highest rated affordable free agent for a vacancy", () => {

        let expensive = createFreeAgent("expensive", PLAYER_LEAGUE_AVERAGE_RATING + 1)
        let affordable = createFreeAgent("affordable", PLAYER_LEAGUE_AVERAGE_RATING)
        let weaker = createFreeAgent("weaker", PLAYER_LEAGUE_AVERAGE_RATING - 1)

        freeAgents = [weaker, expensive, affordable]
        setOperatingProjection(100000000, 25000000)
        offchainEventService.getBalanceForTeamId = () => money(10000000).toString()
        playerService.getAskingPrice = pls => pls == expensive ? money(20000000).toString() : money(10000000).toString()

        // The cash reserve remains untouched, and operating profit must cover the annual salary.
        assert.equal(service["findFreeAgent"](team, tls, Position.CATCHER, season, date)?.playerId, affordable.playerId)

    })

    it("should consider the premium across the entire guaranteed free agent term", () => {

        let longDeal = createFreeAgent("long-deal", 150)
        let shortDeal = createFreeAgent("short-deal", 145)
        playerService.createFreeAgentContract(longDeal.player, PLAYER_LEAGUE_AVERAGE_RATING, 30, 7)
        playerService.createFreeAgentContract(shortDeal.player, PLAYER_LEAGUE_AVERAGE_RATING, 30, 2)
        freeAgents = [longDeal, shortDeal]

        // Both contracts fit the current and next-year budgets. Only the long
        // deal has an excessive cumulative premium over its fair salary.
        playerService.getArbitrationSalary = () => money(10000000)
        playerService.getAskingPrice = () => money(12000000).toString()

        assert.equal(service["findFreeAgent"](team, tls, Position.CATCHER, season, date)?.playerId, shortDeal.playerId)

        // Once the long deal reaches fair annual value, it becomes viable.
        playerService.getAskingPrice = () => money(10000000).toString()
        assert.equal(service["findFreeAgent"](team, tls, Position.CATCHER, season, date)?.playerId, longDeal.playerId)

    })

    it("should quote the same free agent independently in each league", () => {

        let candidate = createFreeAgent("candidate", PLAYER_LEAGUE_AVERAGE_RATING)
        freeAgents = [candidate]
        let market = service.loadFreeAgentMarket(season)
        buyerTLS.league.rank = 3

        let first = service["getMarketQuote"](candidate, tls, date, market)
        let third = service["getMarketQuote"](candidate, buyerTLS, date, market)
        assert.equal(first.salary, money(AVG_AAV_CONTRACT))
        assert.equal(third.salary, first.salary / 4n)
        assert.equal(first.signingCost, 0n)
        assert.equal(third.signingCost, 0n)
        assert.equal(service["getMarketQuote"](candidate, tls, date, market).salary, first.salary)

    })

    it("should reserve payroll for remaining roster vacancies", () => {

        let veteran = createFreeAgent("veteran", PLAYER_LEAGUE_AVERAGE_RATING)
        let rookie = createFreeAgent("rookie", PLAYER_LEAGUE_AVERAGE_RATING - 20)
        playerService.createRookieContract(rookie.player)
        freeAgents = [veteran, rookie]
        setOperatingProjection(12000000, 11000000)

        assert.equal(service["findFreeAgent"](team, tls, Position.CATCHER, season, date)?.playerId, veteran.playerId)

        let selected = service["findFreeAgent"](team, tls, Position.CATCHER, season, date, undefined, 0n, undefined, money(2000000))
        assert.equal(selected?.playerId, rookie.playerId)

    })

    it("should use base salary and no signing fee during the initial draft", () => {
        let veteran = createFreeAgent("veteran", PLAYER_LEAGUE_AVERAGE_RATING)
        veteran.player.lastTeamChange = date.toISOString()
        let quote = playerService.getFreeAgentQuote(veteran, date, 1, true)
        assert.equal(quote.salary, playerService.getArbitrationSalary(veteran.player.overallRating))
        assert.equal(quote.signingCost, 0n)
        assert.equal(playerService.getFreeAgentQuote(veteran, date, 1).signingCost, 0n)
    })

    it("should find no existing candidate when none of the free agents can be afforded", () => {

        freeAgents = [createFreeAgent("free-agent", PLAYER_LEAGUE_AVERAGE_RATING)]
        offchainEventService.getBalanceForTeamId = () => money(1).toString()

        assert.equal(service["findFreeAgent"](team, tls, Position.CATCHER, season, date), undefined)

    })

    it("should choose a minimum-salary rookie even when the cash balance and projected profit are negative", () => {
        setOperatingProjection(1000000, -1000000)
        offchainEventService.getBalanceForTeamId = () => money(-1000000).toString()
        let veteran = createFreeAgent("veteran", PLAYER_LEAGUE_AVERAGE_RATING)
        let arbitration = createFreeAgent("arbitration", PLAYER_LEAGUE_AVERAGE_RATING - 5)
        let rookie = createFreeAgent("rookie", PLAYER_LEAGUE_AVERAGE_RATING - 20)
        playerService.createRookieContract(arbitration.player)
        arbitration.player.contract.years = arbitration.player.contract.years.slice(3)
        playerService.createRookieContract(rookie.player)
        freeAgents = [veteran, arbitration, rookie]
        let selected = service["findFreeAgent"](team, tls, Position.CATCHER, season, date)
        assert.equal(selected?.playerId, rookie.playerId)

        // The emergency rule must not leak into optional trade replacements.
        let outgoing = createContractedPlayer("outgoing", team, money(MIN_AAV_CONTRACT))
        outgoing.overallRating = rookie.overallRating
        assert.equal(service["findFreeAgent"](team, tls, Position.CATCHER, season, date, outgoing), undefined)
    })

    it("should create and sign a new rookie when a required position has no affordable free agents", () => {
        setOperatingProjection(1000000, -1000000)
        offchainEventService.getBalanceForTeamId = () => money(-1000000).toString()
        let veteran = createFreeAgent("veteran", PLAYER_LEAGUE_AVERAGE_RATING)
        freeAgents = [veteran]
        teamService.listRequiredRosterSpots = players => players.some(pls => pls.primaryPosition == Position.CATCHER) ? [] : [Position.CATCHER]
        let rookie = createFreeAgent("new-rookie", PLAYER_LEAGUE_AVERAGE_RATING - 20)
        let operations:string[] = []
        playerService.scoutPlayer = command => {
            assert.equal(command.type, Position.CATCHER)
            operations.push("scout")
            return rookie.player
        }
        playerService.put = player => {
            assert.equal(player.contract.years.length, 7)
            assert.equal(player.contract.years[0].isPreArbitration, true)
            assert.equal(player.contract.years[0].salary, playerService.getRookieSalary(1).toString())
            assert.equal(player.lastTeamChange, date.toISOString())
            operations.push("persist")
            return player
        }
        playerLeagueSeasonService.createPlayerLeagueSeason = (player, currentSeason, index, currentDate) => {
            assert.equal(player._id, rookie.playerId)
            assert.equal(currentSeason._id, season._id)
            assert.equal(index, 1)
            assert.equal(currentDate, date)
            operations.push("season")
            return rookie
        }
        teamTransactionService.signFreeAgent = (_team, player) => {
            assert.equal(player._id, rookie.playerId)
            operations.push("sign")
            roster.push(rookie)
            return rookie
        }
        let market = service.loadFreeAgentMarket(season)
        assert.equal(service.signRosterVacancy(team, tls, Position.CATCHER, season, date, market)?.playerId, rookie.playerId)
        assert.deepEqual(operations, ["scout", "persist", "season", "sign"])
        assert.equal(service.signRosterVacancy(team, tls, Position.CATCHER, season, date, market), undefined)
        assert.deepEqual(operations, ["scout", "persist", "season", "sign"])
    })

    it("should use the shared signing method to fill a required roster position", () => {

        let freeAgent = createFreeAgent("free-agent", PLAYER_LEAGUE_AVERAGE_RATING)
        freeAgents = [freeAgent]

        teamService.listRequiredRosterSpots = players => players.length ? [] : [Position.CATCHER]

        let signed:string[] = []

        teamTransactionService.signFreeAgent = (current, player, currentSeason, currentDate) => {
            assert.equal(current._id, team._id)
            assert.equal(currentSeason._id, season._id)
            assert.equal(currentDate, date)
            signed.push(player._id)
            roster.push(freeAgent)
            freeAgents = []
            return freeAgent
        }

        service["fillRosterVacancies"](team, tls, season, date)

        assert.deepEqual(signed, [freeAgent.playerId])

    })

    it("should make an overpaid player available without dropping them immediately", () => {

        let overpaid = createContractedPlayer("overpaid", team, money(AVG_AAV_CONTRACT * 2))
        roster = [overpaid]

        service["updateTradeStrategies"](team, tls, roster, season, date)

        assert.equal(overpaid.tradeStrategy?.status, PlayerTradeStatus.AVAILABLE)
        assert.equal(overpaid.tradeStrategy?.availableSince, date.toISOString())

        teamTransactionService.replacePlayer = () => {
            throw new Error("Player should not be replaced yet.")
        }

        service["processReleaseCandidates"](team, tls, season, date)

    })

    it("should preserve the original availability date as a player advances through trade statuses", () => {

        let overpaid = createContractedPlayer("overpaid", team, money(AVG_AAV_CONTRACT * 2))
        let availableSince = new Date(2030, 0, 1).toISOString()
        overpaid.tradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: availableSince
        }

        service["updateTradeStrategies"](team, tls, [overpaid], season, date)

        assert.equal(overpaid.tradeStrategy.availableSince, availableSince)
        assert.equal(playerLeagueSeasonService.getPlayerTradeStatus(overpaid.tradeStrategy, date), PlayerTradeStatus.RELEASE_CANDIDATE)

    })

    it("should restore retain status when the player is no longer a replacement candidate", () => {

        let player = createContractedPlayer("player", team, money(MIN_AAV_CONTRACT))
        player.tradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: new Date(2030, 0, 1).toISOString()
        }

        service["updateTradeStrategies"](team, tls, [player], season, date)

        assert.equal(player.tradeStrategy.status, PlayerTradeStatus.RETAIN)
        assert.equal(player.tradeStrategy.availableSince, null)

    })

    it("should retain a guaranteed contract when an equal-rated replacement adds cost", () => {

        let outgoing = createContractedPlayer("outgoing", team, money(AVG_AAV_CONTRACT * 2))
        outgoing.tradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: new Date(2030, 0, 1).toISOString()
        }

        let incoming = createFreeAgent("incoming", PLAYER_LEAGUE_AVERAGE_RATING)
        roster = [outgoing]
        freeAgents = [incoming]
        playerService.getAskingPrice = () => money(AVG_AAV_CONTRACT).toString()

        let replaced:string[] = []

        teamTransactionService.replacePlayer = (current, oldPlayer, newPlayer, currentSeason, currentDate) => {
            assert.equal(current._id, team._id)
            assert.equal(currentSeason._id, season._id)
            assert.equal(currentDate, date)
            replaced.push(oldPlayer._id, newPlayer._id)
            return incoming
        }

        service["processReleaseCandidates"](team, tls, season, date)

        assert.deepEqual(replaced, [])

    })

    it("should keep a release candidate if the guaranteed contract and replacement are unaffordable", () => {

        let outgoing = createContractedPlayer("outgoing", team, money(AVG_AAV_CONTRACT * 2))
        outgoing.tradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: new Date(2030, 0, 1).toISOString()
        }

        roster = [outgoing]
        freeAgents = [createFreeAgent("incoming", PLAYER_LEAGUE_AVERAGE_RATING)]
        playerService.getAskingPrice = () => money(AVG_AAV_CONTRACT).toString()
        offchainEventService.getBalanceForTeamId = () => money(AVG_AAV_CONTRACT).toString()

        teamTransactionService.replacePlayer = () => {
            throw new Error("Unaffordable replacement.")
        }

        service["processReleaseCandidates"](team, tls, season, date)

    })

    it("should consider a higher rated player at arbitration value even when the current player has surplus value", () => {

        let outgoing = createContractedPlayer("outgoing", team, money(MIN_AAV_CONTRACT))
        let incoming = createFreeAgent("incoming", PLAYER_LEAGUE_AVERAGE_RATING + 5)
        freeAgents = [incoming]

        let salary = playerService.getArbitrationSalary(incoming.overallRating, PLAYER_LEAGUE_AVERAGE_RATING, money(AVG_AAV_CONTRACT), money(MIN_AAV_CONTRACT))
        playerService.getAskingPrice = () => salary.toString()

        assert.equal(service["findReplacement"](team, tls, outgoing, season, date)?.playerId, incoming.playerId)

    })

    it("should reduce the trade offer value as a player moves from available to shopping to release candidate", () => {

        let player = createContractedPlayer("player", team, money(MIN_AAV_CONTRACT))
        player.tradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: new Date(2030, 0, 1).toISOString()
        }

        let surplus = money(AVG_AAV_CONTRACT - MIN_AAV_CONTRACT)

        assert.equal(service["getTradeOfferValue"](tls, player, new Date(2030, 0, 1)), surplus * 75n / 100n)
        assert.equal(service["getTradeOfferValue"](tls, player, new Date(2030, 0, 8)), surplus * 50n / 100n)
        assert.equal(service["getTradeOfferValue"](tls, player, new Date(2030, 0, 22)), surplus * 25n / 100n)

    })

    it("should preserve negative remaining contract value instead of treating it as zero", () => {
        let player = createContractedPlayer("overpaid", team, money(AVG_AAV_CONTRACT * 2))
        player.tradeStrategy = { status: PlayerTradeStatus.AVAILABLE, availableSince: date.toISOString() }
        assert.equal(service["getTradeOfferValue"](tls, player, date), -money(AVG_AAV_CONTRACT))
    })

    it("should generate a seller initiated offer with cash relief for an overpaid player", () => {
        let target = createContractedPlayer("overpaid", team, money(AVG_AAV_CONTRACT * 2))
        target.tradeStrategy = { status: PlayerTradeStatus.AVAILABLE, availableSince: date.toISOString() }
        roster = [target]
        teamService.listUnownedTeamsBySeason = () => [team, buyer]
        teamService.listRequiredRosterSpots = current => current.length ? [] : [Position.CATCHER]
        teamService.canRemovePlayer = () => true
        teamTransactionService.createPrivatePlayerBuyOffer = (currentBuyer, seller, player, amount, currentDate, sellerInitiated) => {
            assert.equal(currentBuyer._id, buyer._id)
            assert.equal(seller._id, team._id)
            assert.equal(Array.isArray(player) ? player[0]._id : player._id, target.playerId)
            assert.equal(sellerInitiated, true)
            assert.ok(BigInt(amount) < 0n)
            let offer = createOffer(target)
            offer.initiatingTeamId = team._id
            offer.diamondAmount = amount
            pending.push(offer)
            return offer
        }
        service["generateTradeOffers"](team, tls, season, date, [target])
        assert.equal(pending.length, 1)
    })

    it("should not bid for a player when their payroll and offer cannot be afforded", () => {

        let target = createContractedPlayer("target", team, money(MIN_AAV_CONTRACT))
        target.tradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: date.toISOString()
        }

        offchainEventService.getBalanceForTeamId = () => "0"

        assert.equal(service["determineTradeOfferAmount"](buyer, buyerTLS, target, date, buyerRoster), 0n)

    })

    it("should generate one pending offer for a required position and not duplicate it", () => {

        let target = createContractedPlayer("target", team, money(MIN_AAV_CONTRACT))
        target.tradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: date.toISOString()
        }

        let backup = createContractedPlayer("backup", team, money(MIN_AAV_CONTRACT))
        roster = [target, backup]
        teamService.listRequiredRosterSpots = players => players.some(pls => pls.primaryPosition == Position.CATCHER) ? [] : [Position.CATCHER]

        teamTransactionService.createPrivatePlayerBuyOffer = (currentBuyer, seller, player, amount) => {

            assert.equal(currentBuyer._id, buyer._id)
            assert.equal(seller._id, team._id)
            assert.equal(Array.isArray(player) ? player[0]._id : player._id, target.playerId)

            let offer = createOffer(target)
            offer.diamondAmount = amount
            pending.push(offer)

            return offer

        }

        service["generateTradeOffers"](buyer, buyerTLS, season, date, [target])
        service["generateTradeOffers"](buyer, buyerTLS, season, date, [target])

        assert.equal(pending.length, 1)

    })

    it("should not generate an offer for a required player the seller cannot replace", () => {

        let target = createContractedPlayer("only-catcher", team, money(MIN_AAV_CONTRACT))
        target.tradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: date.toISOString()
        }
        roster = [target]

        teamService.listRequiredRosterSpots = players => players.some(pls => pls.primaryPosition == Position.CATCHER) ? [] : [Position.CATCHER]

        teamTransactionService.createPrivatePlayerBuyOffer = () => {
            throw new Error("Should not generate an offer for the seller's only catcher.")
        }

        service["generateTradeOffers"](buyer, buyerTLS, season, date, [target])

        assert.equal(pending.length, 0)

    })

    it("should reject a trade replacement that exceeds the current payroll cap after selling the outgoing player", () => {

        let outgoing = createContractedPlayer("outgoing", team, money(AVG_AAV_CONTRACT))
        let retained = createContractedPlayer("retained", team, financeService.getMaximumPayroll(tls.financeSeason))
        let replacement = createFreeAgent("replacement", PLAYER_LEAGUE_AVERAGE_RATING)
        let quote = { salary: money(AVG_AAV_CONTRACT / 2), signingCost: 0n }
        roster = [outgoing, retained]
        freeAgents = [replacement]
        playerService.getFreeAgentQuote = () => quote
        playerService.estimateNextSeasonSalary = () => 0n

        // A cheaper replacement and an affordable next-season payroll do not
        // make a new signing legal if the post-sale payroll is already at the cap.
        assert.equal(financeService.canAffordSustainableTransaction(tls.financeSeason, money(1000000000), quote.signingCost, quote.salary - BigInt(outgoing.contractYear.salary)), true)
        assert.equal(service["findFreeAgent"](team, tls, Position.CATCHER, season, date, outgoing), undefined)

        retained.contractYear.salary = (financeService.getMaximumPayroll(tls.financeSeason) - quote.salary).toString()
        assert.equal(service["findFreeAgent"](team, tls, Position.CATCHER, season, date, outgoing)?.playerId, replacement.playerId)

    })

    it("should not settle either direction of a trade when the required replacement would exceed the actual payroll budget", () => {

        let outgoing = createContractedPlayer("outgoing", team, money(AVG_AAV_CONTRACT))
        outgoing.tradeStrategy = { status: PlayerTradeStatus.AVAILABLE, availableSince: date.toISOString() }
        let retained = createContractedPlayer("retained", team, financeService.getMaximumPayroll(tls.financeSeason))
        let replacement = createFreeAgent("replacement", PLAYER_LEAGUE_AVERAGE_RATING)
        roster = [outgoing, retained]
        freeAgents = [replacement]
        playerService.getFreeAgentQuote = () => ({ salary: money(AVG_AAV_CONTRACT / 2), signingCost: 0n })
        playerService.estimateNextSeasonSalary = () => 0n
        teamService.canRemovePlayer = () => false

        let offer = createOffer(outgoing)
        offer.diamondAmount = service["getTradeOfferValue"](tls, outgoing, date).toString()
        pending = [offer]

        teamTransactionService.acceptAndProcessTeamMarketOffer = () => {
            throw new Error("The trade should not be settled.")
        }
        teamTransactionService.signFreeAgent = () => {
            throw new Error("The unaffordable replacement should not be signed.")
        }

        service["processIncomingOffers"](team, season, date)
        assert.equal(offer.status, TeamMarketOfferStatus.PENDING)

        offer.initiatingTeamId = team._id
        service["processIncomingOffers"](buyer, season, date)
        assert.equal(offer.status, TeamMarketOfferStatus.PENDING)

    })

    it("should reject single-player and package trades that exceed actual current payroll despite cheaper next-season contracts", () => {

        let limit = financeService.getMaximumPayroll(buyerTLS.financeSeason)
        let outgoing = createContractedPlayer("outgoing", buyer, money(MIN_AAV_CONTRACT))
        let retained = createContractedPlayer("retained", buyer, limit - money(MIN_AAV_CONTRACT))
        let target = createContractedPlayer("target", team, money(MIN_AAV_CONTRACT * 2))
        buyerRoster = [outgoing, retained]
        playerService.estimateNextSeasonSalary = () => 0n

        assert.equal(service["canAcquireTradePlayer"](buyer, buyerTLS, target, 0n, buyerRoster), false)
        assert.equal(service["canMakePackageTrade"](buyer, buyerTLS, buyerRoster, [outgoing], [target], 0n), false)

    })

    it("should reserve the last roster spot for a mandatory position when accepting trades", () => {
        buyerRoster = Array.from({ length: DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize - 1 }, (_, i) => createContractedPlayer("buyer-" + i, buyer, money(MIN_AAV_CONTRACT)))
        let target = createContractedPlayer("target", team, money(MIN_AAV_CONTRACT))
        target.tradeStrategy = { status: PlayerTradeStatus.AVAILABLE, availableSince: date.toISOString() }
        roster = [target]
        teamService.listRequiredRosterSpots = players => players.some(pls => pls.primaryPosition == Position.SHORTSTOP) ? [] : [Position.SHORTSTOP]
        teamService.canRemovePlayer = () => true
        assert.equal(service["canAcquireTradePlayer"](buyer, buyerTLS, target, 0n, buyerRoster), false)
        assert.equal(service["evaluateTradeOffer"](team, tls, createOffer(target), season, date), false)
        target.primaryPosition = Position.SHORTSTOP
        assert.equal(service["canAcquireTradePlayer"](buyer, buyerTLS, target, 0n, buyerRoster), true)
        assert.equal(service["evaluateTradeOffer"](team, tls, createOffer(target), season, date), true)
    })

    it("should reject a low or expired trade offer", () => {

        let player = createContractedPlayer("player", team, money(MIN_AAV_CONTRACT))
        player.tradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: date.toISOString()
        }
        roster = [player]
        teamService.canRemovePlayer = () => true

        let offer = createOffer(player)
        offer.diamondAmount = "1"

        assert.equal(service["evaluateTradeOffer"](team, tls, offer, season, date), false)

        offer.diamondAmount = money(AVG_AAV_CONTRACT).toString()
        offer.expires = date.toISOString()

        assert.equal(service["evaluateTradeOffer"](team, tls, offer, season, date), false)

    })

    it("should reject a sale that leaves a required roster position empty without an affordable replacement", () => {

        let player = createContractedPlayer("player", team, money(MIN_AAV_CONTRACT))
        player.tradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: date.toISOString()
        }
        roster = [player]
        teamService.canRemovePlayer = () => false

        assert.equal(service["evaluateTradeOffer"](team, tls, createOffer(player), season, date), false)

    })

    it("should accept a sufficient trade offer through the shared transaction method", () => {

        let player = createContractedPlayer("player", team, money(MIN_AAV_CONTRACT))
        player.tradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: date.toISOString()
        }
        roster = [player]
        teamService.canRemovePlayer = () => true
        pending = [createOffer(player)]

        let accepted:string[] = []

        teamTransactionService.acceptAndProcessTeamMarketOffer = (seller, offer, currentDate) => {
            assert.equal(seller._id, team._id)
            assert.equal(currentDate, date)
            accepted.push(offer._id)
            offer.status = TeamMarketOfferStatus.PROCESSED
            return offer
        }

        service["processIncomingOffers"](team, season, date)

        assert.deepEqual(accepted, [pending[0]._id])

    })

    it("should sell and sign a required replacement within the same transaction", () => {

        let player = createContractedPlayer("player", team, money(MIN_AAV_CONTRACT))
        player.tradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: date.toISOString()
        }

        let replacement = createFreeAgent("replacement", PLAYER_LEAGUE_AVERAGE_RATING)
        roster = [player]
        freeAgents = [replacement]
        pending = [createOffer(player)]

        teamService.canRemovePlayer = () => false
        playerService.getAskingPrice = () => money(AVG_AAV_CONTRACT).toString()

        let operations:string[] = []

        Object.assign(schemaService, {
            transaction: (callback:Function) => {
                operations.push("begin")
                let result = callback()
                operations.push("end")
                return result
            }
        })

        teamTransactionService.acceptAndProcessTeamMarketOffer = (_seller, offer) => {
            operations.push("sell")
            return offer
        }

        teamTransactionService.signFreeAgent = (_team, incoming) => {
            assert.equal(incoming._id, replacement.playerId)
            operations.push("sign")
            return replacement
        }

        service["processIncomingOffers"](team, season, date)

        assert.deepEqual(operations, ["begin", "sell", "sign", "end"])

    })

    it("should skip full teams before querying their pending offers or financial records", () => {
        roster = Array.from({ length: DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize }, (_, i) => createContractedPlayer("full-" + i, team, money(MIN_AAV_CONTRACT)))
        teamService.listRequiredRosterSpots = () => [Position.CATCHER]
        teamLeagueSeasonService.getByTeamSeason = () => { throw new Error("Unexpected financial lookup") }
        teamMarketOfferService.listPendingByBuyerTeamId = () => { throw new Error("Unexpected offer lookup") }
        assert.equal(service["indexTradeBuyers"]([team], season).size, 0)
    })

    it("should process incoming offers again after every AI team has generated its offers", () => {

        let operations:string[] = []

        teamService.listUnownedTeamsBySeason = () => [team, buyer]
        teamTransactionService.cancelExpiredMarketOffers = () => {
            operations.push("expire")
            return []
        }
        teamTransactionService.cleanUpCancelledMarketOffers = () => {
            operations.push("cleanup")
        }
        playerLeagueSeasonService.getMostRecentBySeason = () => []

        service["processIncomingOffers"] = current => {
            operations.push("incoming:" + current._id)
        }
        service["manageTeam"] = current => {
            operations.push("manage:" + current._id)
        }
        service["generateTradeOffers"] = current => {
            operations.push("offer:" + current._id)
        }
        service["manageFinances"] = () => {}
        service["updateTradeStrategies"] = () => {}

        service.runDailyManagement(season, date)

        assert.equal(operations[0], "expire")
        assert.equal(operations[operations.length - 1], "cleanup")

        for (let current of [team, buyer]) {

            let first = operations.indexOf("incoming:" + current._id)
            let second = operations.lastIndexOf("incoming:" + current._id)

            assert.ok(first >= 0 && second > first)
            assert.ok(second < operations.indexOf("manage:" + current._id))
            assert.ok(second > operations.indexOf("offer:" + team._id))
            assert.ok(second > operations.indexOf("offer:" + buyer._id))

        }

    })

    it("should not accept a trade when the buyer roster is already full", () => {

        let player = createContractedPlayer("player", team, money(MIN_AAV_CONTRACT))
        player.tradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: date.toISOString()
        }
        roster = [player]
        buyerRoster = Array.from({ length: DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize }, (_, i) => createContractedPlayer("buyer-" + i, buyer, money(MIN_AAV_CONTRACT)))

        assert.equal(service["evaluateTradeOffer"](team, tls, createOffer(player), season, date), false)

    })

    it("should load rosters and balances once for a day without transactions", () => {
        let rosterQueries = 0
        let balanceQueries = 0
        teamService.listUnownedTeamsBySeason = () => [team, buyer]
        teamTransactionService.cancelExpiredMarketOffers = () => []
        teamTransactionService.cleanUpCancelledMarketOffers = () => {}
        teamTransactionService.updateDevelopmentBudget = () => {}
        teamService.listRequiredRosterSpots = () => []
        playerLeagueSeasonService.getMostRecentBySeason = () => []
        playerLeagueSeasonService.getMostRecentByTeamsSeason = () => {
            rosterQueries++
            return []
        }
        offchainEventService.getBalancesForTeamIds = (_type, ids) => {
            balanceQueries++
            return new Map(ids.map(id => [id, money(1000000000)]))
        }
        playerLeagueSeasonService.getMostRecentByTeamSeason = () => { throw new Error("Unexpected individual roster query") }
        offchainEventService.getBalanceForTeamId = () => { throw new Error("Unexpected individual balance query") }
        service.runDailyManagement(season, date)
        assert.equal(rosterQueries, 1)
        assert.equal(balanceQueries, 1)
    })

    it("should optimize the AI lineup using the existing roster after roster management", () => {
        let optimized = 0
        let saved = 0
        teamService.optimizeLineup = (current, currentTLS, players) => {
            assert.equal(current._id, team._id)
            assert.equal(currentTLS, tls)
            assert.equal(players, roster)
            optimized++
            return true
        }
        teamLeagueSeasonService.put = current => { saved++; return current }
        service["fillRosterVacancies"] = () => {}
        service["processReleaseCandidates"] = () => {}
        service["determineDevelopmentBudgetPercent"] = () => 0
        service["manageTeam"](team, season, date)
        assert.equal(optimized, 1)
        assert.equal(saved, 1)
    })

    function createTeam(id:string): Team {

        return {
            _id: id,
            userId: null,
            developmentStrategy: {
                budgetPercent: 0
            }
        } as Team

    }

    function createTeamLeagueSeason(current:Team): TeamLeagueSeason {

        return {
            _id: current._id + "-season",
            teamId: current._id,
            seasonId: season._id,
            league: { _id: "league", rank: 1 },
            financeSeason: financeService.getDefaultFinanceSeason(162)
        } as TeamLeagueSeason

    }

    function createFreeAgent(id:string, rating:number): PlayerLeagueSeason {

        let player = {
            _id: id,
            overallRating: rating,
            primaryPosition: Position.CATCHER,
            isRetired: false,
            contract: null,
            lastTeamChange: "2029-01-01T00:00:00.000Z"
        } as Player

        return {
            _id: id + "-season",
            playerId: id,
            player: player,
            seasonId: season._id,
            teamId: null,
            userId: null,
            overallRating: rating,
            primaryPosition: Position.CATCHER,
            startDate: season.startDate,
            contractYear: null
        } as PlayerLeagueSeason

    }

    function createContractedPlayer(id:string, current:Team, salary:bigint): PlayerLeagueSeason {

        let pls = createFreeAgent(id, PLAYER_LEAGUE_AVERAGE_RATING)

        let year = {
            salary: salary.toString(),
            startDate: season.startDate,
            endDate: season.endDate,
            complete: false,
            isPreArbitration: false,
            isArbitration: false
        } as NonNullable<PlayerLeagueSeason["contractYear"]>

        pls.teamId = current._id
        pls.userId = current.userId
        pls.contractYear = year
        pls.player!.contract = {
            startDate: season.startDate,
            isRookie: false,
            years: [year]
        } as NonNullable<Player["contract"]>

        return pls

    }

    it("values a package from the receiving team's perspective rather than treating cash as player value", () => {
        let outgoing = createContractedPlayer("outgoing", buyer, money(AVG_AAV_CONTRACT * 2))
        let incoming = createContractedPlayer("incoming", team, money(MIN_AAV_CONTRACT))
        teamService.getWeakestPlayer = () => undefined
        let gain = service["getPackageGain"](buyerTLS, [outgoing], [outgoing], [incoming])
        assert.ok(gain > 0n)
        assert.equal(service["getPackageGain"](buyerTLS, [outgoing], [outgoing], [outgoing]), 0n)
    })

    it("rejects a package that makes the roster impossible to complete", () => {
        let outgoing = createContractedPlayer("outgoing", buyer, money(MIN_AAV_CONTRACT))
        let incoming = createContractedPlayer("incoming", team, money(MIN_AAV_CONTRACT))
        incoming.primaryPosition = Position.SHORTSTOP
        teamService.listRequiredRosterSpots = players => players.some(pls => pls.primaryPosition == Position.CATCHER) ? [] : [Position.CATCHER]
        outgoing.primaryPosition = Position.CATCHER
        assert.equal(service["canMakePackageTrade"](buyer, buyerTLS, [outgoing], [outgoing], [incoming], 0n), false)
    })

    function createOffer(player:PlayerLeagueSeason): TeamMarketOffer {

        return {
            _id: "offer-" + player.playerId,
            salePlayerIds: [player.playerId],
            exchangePlayerIds: [],
            sellerPaymentTeamId: team._id,
            sellerUserId: team.userId,
            buyerPaymentTeamId: buyer._id,
            buyerUserId: buyer.userId,
            diamondAmount: money(AVG_AAV_CONTRACT).toString(),
            status: TeamMarketOfferStatus.PENDING,
            initiatingTeamId: buyer._id,
            expires: new Date(2030, 1, 1).toISOString()
        } as TeamMarketOffer

    }

})
