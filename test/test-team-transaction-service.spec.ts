import assert from "node:assert/strict"
import { Team, League, Season, Player, PlayerLeagueSeason, TeamLeagueSeason, User, TeamMarketOffer } from "../src/repository/dtos.js"
import { UserRepository } from "../src/repository/user-repository.js"
import { FinanceService } from "../src/service/finance-service.js"
import { AITeamService } from "../src/service/ai-team-service.js"
import { StatService } from "../src/service/stat-service.js"

import { getContainer } from "./inversify.config.js"

import { SchemaService } from "../src/service/data/schema-service.js"
import { TeamTransactionService } from "../src/service/data/team-transaction-service.js"
import { PlayerService } from "../src/service/data/player-service.js"
import { PlayerLeagueSeasonService } from "../src/service/data/player-league-season-service.js"
import { TeamLeagueSeasonService } from "../src/service/data/team-league-season-service.js"
import { OffchainEventService } from "../src/service/data/offchain-event-service.js"

import { TeamRepository } from "../src/repository/team-repository.js"
import { LeagueRepository } from "../src/repository/league-repository.js"
import { SeasonRepository } from "../src/repository/season-repository.js"

import { v4 as uuidv4 } from "uuid"
import dayjs from "dayjs"
import { ethers } from "ethers"


import { ContractType, DEFAULT_MAX_PITCH_COUNT, DEFAULT_ROSTER_CONSTRAINTS, PersonalityType, TeamMarketOfferStatus, PLAYER_LEAGUE_AVERAGE_RATING } from "../src/service/enums.js"
import { Handedness, PitchType, Position } from "baseball-sim-engine"
import { PitchingRoleType } from "baseball-sim-engine"

const TEST_CONTRACT_SALARY = "1000000000000000000"
const TEST_GAMES = 6

describe("TeamTransactionService", () => {
    let seasonIndex = 0
    let simulationDate:Date
    let service:TeamTransactionService
    let aiTeamService:AITeamService
    let playerService:PlayerService
    let playerLeagueSeasonService:PlayerLeagueSeasonService
    let teamLeagueSeasonService:TeamLeagueSeasonService
    let offchainEventService:OffchainEventService

    let teamRepository:TeamRepository
    let leagueRepository:LeagueRepository
    let seasonRepository:SeasonRepository
    let schemaService:SchemaService
    let userRepository:UserRepository
    let financeService:FinanceService
    let statService:StatService

    beforeEach(async () => {

        let container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()
        userRepository = container.get("UserRepository")
        financeService = container.get(FinanceService)
        statService = container.get(StatService)

        service = container.get(TeamTransactionService)
        aiTeamService = container.get(AITeamService)
        playerService = container.get(PlayerService)
        service["playerService"].getSimulationDate = () => simulationDate
        playerLeagueSeasonService = container.get(PlayerLeagueSeasonService)
        teamLeagueSeasonService = container.get(TeamLeagueSeasonService)
        offchainEventService = container.get(OffchainEventService)

        teamRepository = container.get("TeamRepository")
        leagueRepository = container.get("LeagueRepository")
        seasonRepository = container.get("SeasonRepository")


    })

    it("should settle a two-for-two trade with seller-paid cash and cancel overlapping offers", () => {
        let league = createTestLeague()
        let season = createTestSeason()
        let buyerUser = createTestUser()
        let sellerUser = createTestUser()
        let buyer = createTestTeam("Package Buyer", buyerUser)
        let seller = createTestTeam("Package Seller", sellerUser)
        let buyerTLS = createTestTeamLeagueSeason(buyer, league, season)
        let sellerTLS = createTestTeamLeagueSeason(seller, league, season)
        let sale = [createTestPlayer(Position.CATCHER), createTestPlayer(Position.SHORTSTOP)]
        let exchange = [createTestPlayer(Position.CATCHER), createTestPlayer(Position.SHORTSTOP)]
        for (let player of sale) createTestPlayerLeagueSeason(player, sellerUser, seller, league, season)
        for (let player of exchange) createTestPlayerLeagueSeason(player, buyerUser, buyer, league, season)
        for (let i = 0; i < sale.length; i++) {
            sellerTLS.lineups[0].order[i] = { _id: sale[i]._id, position: sale[i].primaryPosition }
            buyerTLS.lineups[0].order[i] = { _id: exchange[i]._id, position: exchange[i].primaryPosition }
        }
        teamLeagueSeasonService.put(buyerTLS)
        teamLeagueSeasonService.put(sellerTLS)
        giveTeamDiamonds(seller, "1000")
        let date = new Date(season.startDate)
        let conflict = service.createPrivatePlayerBuyOffer(buyer, seller, sale[0], "10", date)
        let offer = service.createPrivatePlayerBuyOffer(buyer, seller, sale, "-100", date, true, exchange)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, seller._id), "1000")
        assert.throws(() => service.acceptAndProcessTeamMarketOffer(seller, offer, date), /Not authorized/)
        let result = service.acceptAndProcessTeamMarketOffer(buyer, offer, date)
        assert.equal(result.status, TeamMarketOfferStatus.PROCESSED)
        assert.ok(result.settlementTransactionId)
        for (let player of sale) assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season).teamId, buyer._id)
        for (let player of exchange) assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season).teamId, seller._id)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, seller._id), "900")
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyer._id), "100")
        assert.equal(service.get(conflict._id).status, TeamMarketOfferStatus.CANCELLED)
    })

    it("should leave every player and the offer unchanged when a package cannot be funded", () => {
        let league = createTestLeague()
        let season = createTestSeason()
        let buyerUser = createTestUser()
        let sellerUser = createTestUser()
        let buyer = createTestTeam("Poor Buyer", buyerUser)
        let seller = createTestTeam("Package Seller", sellerUser)
        let sale = [createTestPlayer(Position.CATCHER), createTestPlayer(Position.SHORTSTOP)]
        let exchange = [createTestPlayer(Position.CATCHER)]
        for (let player of sale) createTestPlayerLeagueSeason(player, sellerUser, seller, league, season)
        for (let player of exchange) createTestPlayerLeagueSeason(player, buyerUser, buyer, league, season)
        let date = new Date(season.startDate)
        let offer = service.createPrivatePlayerBuyOffer(buyer, seller, sale, "100", date, false, exchange)
        assert.throws(() => service.acceptAndProcessTeamMarketOffer(seller, offer, date), /not have enough diamonds/)
        for (let player of sale) assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season).teamId, seller._id)
        for (let player of exchange) assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season).teamId, buyer._id)
        assert.equal(service.get(offer._id).status, TeamMarketOfferStatus.PENDING)
    })

    it("should not sign a player that is already owned", () => {

        let user:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Signing Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, user, undefined, league, season)
        createTestTeamLeagueSeason(team, league, season)

        assert.throws(
            () => service.signFreeAgent(team, player, season, new Date(season.startDate), uuidv4()),
            /Player is not a free agent./
        )

    })

    it("should not sign a retired player", () => {

        let user:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Signing Team", user)
        createTestTeamLeagueSeason(team, league, season)

        let player:Player = createTestPlayer(Position.CATCHER)
        let freeAgent = createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        player.isRetired = true
        playerService.put(player)
        giveTeamDiamonds(team, "1000000000000000000000000000")

        assert.throws(
            () => service.signFreeAgent(team, player, season, new Date(season.startDate)),
            /Player is not a free agent./
        )

        assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)._id, freeAgent._id)

    })

    it("should not sign a negotiated player when the team has a negative balance", () => {

        let user:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Poor Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        createTestTeamLeagueSeason(team, league, season)

        offchainEventService.createTeamBurnEvent(team._id, "1", uuidv4())

        assert.throws(
            () => service.signFreeAgent(team, player, season, new Date(season.startDate), uuidv4()),
            /Team has a negative diamond balance./
        )

    })

    it("rejects a fee-free signing that exceeds the annual payroll budget", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let team = createTestTeam("Payroll Limited Team", createTestUser())
        let tls = createTestTeamLeagueSeason(team, league, season)
        tls.financeSeason.revenue.projectedTotal.total = "0"
        teamLeagueSeasonService.put(tls)

        let player = createTestPlayer(Position.CATCHER)
        let freeAgent = createTestPlayerLeagueSeason(player, undefined, undefined, league, season)

        assert.throws(() => service.signFreeAgent(team, player, season, new Date(season.startDate)), /Team payroll budget exceeded/)
        assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)._id, freeAgent._id)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id), "0")

    })

    it("should not sign a player when the team roster is full", () => {

        let user:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Full Team Roster Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize; i++) {
            let ownedPlayer:Player = createTestPlayer(Position.CATCHER)
            createTestPlayerLeagueSeason(ownedPlayer, user, undefined, league, season)
        }

        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        createTestTeamLeagueSeason(team, league, season)
        giveTeamDiamonds(team, "1000000000000000000000000")

        assert.throws(
            () => service.signFreeAgent(team, player, season, new Date(season.startDate), uuidv4()),
            /Team roster is full./
        )

    })

    

    it("should sign a player to the user and assign to the team when the active roster has space", () => {

        let user:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Signing Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        let originalPls = createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        createTestTeamLeagueSeason(team, league, season)
        giveTeamDiamonds(team, "1000000000000000000000000000")

        service.signFreeAgent(team, player, season, new Date(season.startDate), uuidv4())

        let fetchedPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        let tls:TeamLeagueSeason = teamLeagueSeasonService.getByTeamSeason(team, season)
        let balance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)

        assert.equal(fetchedPls.userId, user._id)
        assert.equal(fetchedPls.teamId, team._id)
        assert.deepEqual(fetchedPls.ratingHistory, playerLeagueSeasonService.createRatingHistory(player, 1))
        assert.deepEqual(playerLeagueSeasonService.getById(originalPls._id).ratingHistory, originalPls.ratingHistory)
        assert.equal(tls.lineups[0].order.some(p => p._id == player._id), true)
        assert.equal(balance, "1000000000000000000000000000")

    })

    it("should sign a player to the user and assign them to the bench when there is no active lineup need for that position", () => {

        let user:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Signing Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let activeCatcher:Player = createTestPlayer(Position.CATCHER)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(activeCatcher, user, team, league, season)
        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)

        let tls:TeamLeagueSeason = createTestTeamLeagueSeason(team, league, season)

        tls.lineups[0].order[0] = {
            _id: activeCatcher._id,
            position: Position.CATCHER
        } as any

        teamLeagueSeasonService.put(tls)

        giveTeamDiamonds(team, "1000000000000000000000000000")

        service.signFreeAgent(team, player, season, new Date(season.startDate), uuidv4())

        let fetchedPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        let fetchedTLS:TeamLeagueSeason = teamLeagueSeasonService.getByTeamSeason(team, season)
        let balance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)

        assert.equal(fetchedPls.userId, user._id)
        assert.equal(fetchedPls.teamId, team._id)
        assert.equal(fetchedTLS.lineups[0].order.some(p => p._id == player._id), false)
        assert.equal(fetchedTLS.lineups[0].availableHitters.some(p => p._id == player._id), true)
        assert.equal(balance, "1000000000000000000000000000")

    })



    it("should drop a bench hitter and remove them from available hitters", () => {

        let user:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Drop Bench Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, user, team, league, season)

        let tls:TeamLeagueSeason = createTestTeamLeagueSeason(team, league, season)

        tls.lineups[0].availableHitters = [
            {
                _id: player._id,
                position: Position.CATCHER
            } as any
        ]

        teamLeagueSeasonService.put(tls)

        giveTeamDiamonds(team, "1000000000000000000000000")

        service.dropPlayer(team, player, season, new Date(season.startDate))

        let fetchedTLS:TeamLeagueSeason = teamLeagueSeasonService.getByTeamSeason(team, season)
        let currentPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        assert.equal(currentPls.userId, null)
        assert.equal(currentPls.teamId, null)
        assert.equal(fetchedTLS.lineups[0].availableHitters.some(p => p._id == player._id), false)

    })


    it("should accept and process a team market offer for a bench hitter and remove them from seller available hitters", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        let originalPls:PlayerLeagueSeason = createTestPlayerLeagueSeason(player, sellerUser, sellerTeam, league, season)
        originalPls.stats.hitting.hits = 3
        originalPls.seasonStats.hitting.hits = 7
        originalPls.stats.pitching.outs = 6
        originalPls.seasonStats.pitching.outs = 12
        player.overallRating += 1
        playerService.put(player)
        playerLeagueSeasonService.updateRatingHistory(originalPls, player, 2)
        playerLeagueSeasonService.put(originalPls)

        createTestTeamLeagueSeason(buyerTeam, league, season)

        let sellerTLS:TeamLeagueSeason = createTestTeamLeagueSeason(sellerTeam, league, season)

        sellerTLS.lineups[0].availableHitters = [
            {
                _id: player._id,
                position: Position.CATCHER
            } as any
        ]

        teamLeagueSeasonService.put(sellerTLS)

        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            player,
            "100"
        )

        let tradeDate = new Date(new Date(season.startDate).getTime() + 2 * 86400000)
        service.acceptAndProcessTeamMarketOffer(sellerTeam, offer, tradeDate)

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let fetchedSellerTLS:TeamLeagueSeason = teamLeagueSeasonService.getByTeamSeason(sellerTeam, season)
        let currentPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        let allPls:PlayerLeagueSeason[] = playerLeagueSeasonService.getByPlayersSeason([player], season)
        let endedPls:PlayerLeagueSeason | undefined = allPls.find((pls) => pls._id == originalPls._id)

        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.PROCESSED)

        assert.notEqual(endedPls, undefined)
        assert.ok(endedPls.endDate)

        assert.notEqual(currentPls._id, originalPls._id)
        assert.equal(currentPls.userId, buyerUser._id)
        assert.equal(currentPls.teamId, buyerTeam._id)
        assert.deepEqual(currentPls.seasonStats, originalPls.seasonStats)
        assert.equal(currentPls.stats.hitting.hits, 0)
        assert.equal(currentPls.stats.pitching.outs, 0)
        assert.deepEqual(endedPls.stats, originalPls.stats)
        assert.deepEqual(endedPls.seasonStats, originalPls.seasonStats)
        assert.deepEqual(endedPls.ratingHistory, originalPls.ratingHistory)
        assert.deepEqual(currentPls.ratingHistory, playerLeagueSeasonService.createRatingHistory(player, 3))
        assert.equal(playerLeagueSeasonService.getRatingsForSeasonDay(currentPls, 3).overallRating, player.overallRating)

        assert.equal(fetchedSellerTLS.lineups[0].availableHitters.some(p => p._id == player._id), false)

    })


        
    it("should not drop a player that is not owned", () => {

        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let player:Player = createTestPlayer(Position.CATCHER)
        let team:Team = createTestTeam("Drop Team")
        createTestTeamLeagueSeason(team, league, season)

        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)

        assert.throws(
            () => service.dropPlayer(team, player, season, new Date(season.startDate)),
            /Player is not owned./
        )

    })


    it("should not drop a player from the wrong team", () => {

        let owner:User = createTestUser()
        let wrongUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Drop Team", owner)
        createTestTeamLeagueSeason(team, league, season)
        let wrongTeam = createTestTeam("Wrong Drop Team", wrongUser)
        createTestTeamLeagueSeason(wrongTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, owner, team, league, season)
        createTestTeamLeagueSeason(team, league, season)
        giveTeamDiamonds(team, "1000000000000000000000000")

        assert.throws(
            () => service.dropPlayer(wrongTeam, player, season, new Date(season.startDate)),
            /Player is not on this team./
        )

    })



    it("should not drop a player when the team does not have enough diamonds", () => {

        let user:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Poor Drop Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, user, team, league, season)
        createTestTeamLeagueSeason(team, league, season)

        assert.throws(
            () => service.dropPlayer(team, player, season, new Date(season.startDate)),
            /Team does not have enough diamonds to drop this player./
        )

    })

    it("should drop a player and release ownership", () => {

        let user:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Drop Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        let originalPls:PlayerLeagueSeason = createTestPlayerLeagueSeason(player, user, team, league, season)

        createTestTeamLeagueSeason(team, league, season)
        giveTeamDiamonds(team, "1000000000000000000000000")

        let startingBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)

        service.dropPlayer(team, player, season, new Date(season.startDate))

        let endingBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)
        let allPls:PlayerLeagueSeason[] = playerLeagueSeasonService.getByPlayersSeason([player], season)
        let endedPls:PlayerLeagueSeason | undefined = allPls.find((pls) => pls._id == originalPls._id)
        let currentPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        assert.notEqual(endedPls, undefined)
        assert.equal(endedPls.teamId, team._id)
        assert.equal(endedPls.userId, user._id)
        assert.ok(endedPls.endDate)

        assert.notEqual(currentPls._id, originalPls._id)
        assert.equal(currentPls.userId, null)
        assert.equal(currentPls.teamId, null)
        assert.deepEqual(endedPls.ratingHistory, originalPls.ratingHistory)
        assert.deepEqual(currentPls.ratingHistory, playerLeagueSeasonService.createRatingHistory(player, 1))

        assert.equal(BigInt(endingBalance), BigInt(startingBalance) - BigInt(TEST_CONTRACT_SALARY))

    })

    it("should drop a player when the team has enough diamonds for the drop cost", () => {

        let user:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Exact Drop Cost Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, user, team, league, season)
        createTestTeamLeagueSeason(team, league, season)
        giveTeamDiamonds(team, TEST_CONTRACT_SALARY)

        service.dropPlayer(team, player, season, new Date(season.startDate))

        let endingBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)
        let currentPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        assert.equal(endingBalance, "0")
        assert.equal(currentPls.userId, null)
        assert.equal(currentPls.teamId, null)

    })

    it("should drop a player and cancel pending team market offers for that player", () => {

        let user:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", user)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        let originalPls:PlayerLeagueSeason = createTestPlayerLeagueSeason(player, user, sellerTeam, league, season)

        createTestTeamLeagueSeason(sellerTeam, league, season)
        giveTeamDiamonds(sellerTeam, "1000000000000000000000000")
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            player,
            "100"
        )

        let pendingBuyerBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(pendingBuyerBalance, "1000")

        service.dropPlayer(sellerTeam, player, season, new Date(season.startDate))

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let refundedBuyerBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)
        let currentPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(fetchedOffer.settlementTransactionId, null)
        assert.equal(refundedBuyerBalance, "1000")

        assert.notEqual(currentPls._id, originalPls._id)
        assert.equal(currentPls.userId, null)
        assert.equal(currentPls.teamId, null)

    })





    it("should reject update roster when the player is owned by another user", () => {

        let owner: User = createTestUser()
        let otherUser: User = createTestUser()
        let league: League = createTestLeague()
        let season: Season = createTestSeason()
        let team: Team = createTestTeam("Update Roster Team", owner)
        createTestTeamLeagueSeason(team, league, season)
        let tls: TeamLeagueSeason = createTestTeamLeagueSeason(team, league, season)

        let assignedPlayer: Player = createTestPlayer(Position.FIRST_BASE)
        let omittedAssignedPlayer: Player = createTestPlayer(Position.SECOND_BASE)
        let invalidPlayer: Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(assignedPlayer, owner, team, league, season)
        createTestPlayerLeagueSeason(omittedAssignedPlayer, owner, team, league, season)
        createTestPlayerLeagueSeason(invalidPlayer, otherUser, undefined, league, season)

        tls.lineups[0].order[0] = {
            _id: assignedPlayer._id,
            position: Position.FIRST_BASE
        } as any

        tls.lineups[0].order[1] = {
            _id: invalidPlayer._id,
            position: Position.CATCHER
        } as any

        assert.throws(
            () => service.updateRoster(tls.lineups, team),
            /Invalid player in roster./
        )

    })

    it("should reject update roster when the player is assigned to another team", () => {

        let owner: User = createTestUser()
        let league: League = createTestLeague()
        let season: Season = createTestSeason()
        let team: Team = createTestTeam("Update Roster Team", owner)
        createTestTeamLeagueSeason(team, league, season)
        let otherTeam: Team = createTestTeam("Other Update Roster Team", owner)
        createTestTeamLeagueSeason(otherTeam, league, season)
        let tls: TeamLeagueSeason = createTestTeamLeagueSeason(team, league, season)

        let assignedPlayer: Player = createTestPlayer(Position.FIRST_BASE)
        let omittedAssignedPlayer: Player = createTestPlayer(Position.SECOND_BASE)
        let invalidPlayer: Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(assignedPlayer, owner, team, league, season)
        createTestPlayerLeagueSeason(omittedAssignedPlayer, owner, team, league, season)
        createTestPlayerLeagueSeason(invalidPlayer, owner, otherTeam, league, season)

        tls.lineups[0].order[0] = {
            _id: assignedPlayer._id,
            position: Position.FIRST_BASE
        } as any

        tls.lineups[0].order[1] = {
            _id: invalidPlayer._id,
            position: Position.CATCHER
        } as any

        assert.throws(
            () => service.updateRoster(tls.lineups, team),
            /Invalid player in roster./
        )

    })

    it("should reject update roster when an assigned team player is omitted from the roster payload", () => {

        let user: User = createTestUser()
        let league: League = createTestLeague()
        let season: Season = createTestSeason()
        let team: Team = createTestTeam("Omitted Player Roster Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let tls: TeamLeagueSeason = createTestTeamLeagueSeason(team, league, season)
        let player: Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, user, team, league, season)

        tls.lineups[0].order[0] = {
            position: Position.CATCHER
        } as any

        assert.throws(
            () => service.updateRoster(tls.lineups, team),
            /Roster must include every player assigned to the team./
        )

    })

    it("should lower max pitch count when update roster moves pitchers to bullpen roles", () => {

        let user: User = createTestUser()
        let league: League = createTestLeague()
        let season: Season = createTestSeason()
        let team: Team = createTestTeam("Bullpen Max Pitch Count Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let tls: TeamLeagueSeason = createTestTeamLeagueSeason(team, league, season)

        let closer: Player = createTestPlayer(Position.PITCHER)
        let longReliever: Player = createTestPlayer(Position.PITCHER)
        let mopUpReliever: Player = createTestPlayer(Position.PITCHER)

        createTestPlayerLeagueSeason(closer, user, team, league, season)
        createTestPlayerLeagueSeason(longReliever, user, team, league, season)
        createTestPlayerLeagueSeason(mopUpReliever, user, team, league, season)

        tls.lineups[0].availablePitchers = [
            {
                playerId: closer._id,
                role: PitchingRoleType.CLOSER,
                priority: 1
            },
            {
                playerId: longReliever._id,
                role: PitchingRoleType.LONG,
                priority: 2
            },
            {
                playerId: mopUpReliever._id,
                role: PitchingRoleType.MOP_UP,
                priority: 3
            }
        ]

        service.updateRoster(tls.lineups, team)

        let fetchedCloser: Player = playerService.get(closer._id)
        let fetchedLongReliever: Player = playerService.get(longReliever._id)
        let fetchedMopUpReliever: Player = playerService.get(mopUpReliever._id)

        assert.equal(fetchedCloser.maxPitchCount, 30)
        assert.equal(fetchedLongReliever.maxPitchCount, 50)
        assert.equal(fetchedMopUpReliever.maxPitchCount, 60)

    })

    it("should not raise max pitch count when update roster moves a pitcher to the rotation", () => {

        let user: User = createTestUser()
        let league: League = createTestLeague()
        let season: Season = createTestSeason()
        let team: Team = createTestTeam("Rotation Max Pitch Count Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let tls: TeamLeagueSeason = createTestTeamLeagueSeason(team, league, season)

        let pitcher: Player = createTestPlayer(Position.PITCHER)

        pitcher.maxPitchCount = 30
        playerService.put(pitcher)

        createTestPlayerLeagueSeason(pitcher, user, team, league, season)

        tls.lineups[0].rotation[0] = {
            _id: pitcher._id
        } as any

        tls.lineups[0].availablePitchers = []

        service.updateRoster(tls.lineups, team)

        let fetchedPitcher: Player = playerService.get(pitcher._id)

        assert.equal(fetchedPitcher.maxPitchCount, 30)

    })    

    it("should not raise max pitch count when update roster changes a bullpen pitcher to a higher pitch-count bullpen role", () => {

        let user: User = createTestUser()
        let league: League = createTestLeague()
        let season: Season = createTestSeason()
        let team: Team = createTestTeam("Bullpen No Raise Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let tls: TeamLeagueSeason = createTestTeamLeagueSeason(team, league, season)

        let pitcher: Player = createTestPlayer(Position.PITCHER)

        pitcher.maxPitchCount = 30
        playerService.put(pitcher)

        createTestPlayerLeagueSeason(pitcher, user, team, league, season)

        tls.lineups[0].availablePitchers = [
            {
                playerId: pitcher._id,
                role: PitchingRoleType.MOP_UP,
                priority: 1
            }
        ]

        service.updateRoster(tls.lineups, team)

        let fetchedPitcher: Player = playerService.get(pitcher._id)

        assert.equal(fetchedPitcher.maxPitchCount, 30)

    })

    it("should update roster and save invalid lineup when active roster does not have enough players", () => {

        let user: User = createTestUser()
        let league: League = createTestLeague()
        let season: Season = createTestSeason()
        let team: Team = createTestTeam("Invalid Saved Roster Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let tls: TeamLeagueSeason = createTestTeamLeagueSeason(team, league, season)
        let player: Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, user, team, league, season)

        tls.lineups[0].order[0] = {
            _id: player._id,
            position: Position.CATCHER
        } as any

        tls.lineups[0].rotation = []
        tls.lineups[0].availablePitchers = []
        tls.lineups[0].availableHitters = []

        service.updateRoster(tls.lineups, team)

        let fetchedTLS: TeamLeagueSeason = teamLeagueSeasonService.getByTeamSeason(team, season)

        assert.equal(fetchedTLS.hasValidLineup, false)
        assert.equal(fetchedTLS.lineups[0].valid, false)
        assert.equal(fetchedTLS.lineups[0].order[0]._id, player._id)

    })

    it("should update roster without treating existing full-team roster players as new assignments", () => {

        let user: User = createTestUser()
        let league: League = createTestLeague()
        let season: Season = createTestSeason()
        let team: Team = createTestTeam("Resave Full Roster Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let tls: TeamLeagueSeason = createTestTeamLeagueSeason(team, league, season)

        let starterPositions = [
            Position.CATCHER,
            Position.FIRST_BASE,
            Position.SECOND_BASE,
            Position.SHORTSTOP,
            Position.THIRD_BASE,
            Position.LEFT_FIELD,
            Position.RIGHT_FIELD,
            Position.CENTER_FIELD
        ]

        for (let i = 0; i < starterPositions.length; i++) {
            let player: Player = createTestPlayer(starterPositions[i])
            createTestPlayerLeagueSeason(player, user, team, league, season)

            tls.lineups[0].order[i] = {
                _id: player._id,
                position: starterPositions[i]
            } as any
        }

        tls.lineups[0].order[8] = {
            position: Position.PITCHER
        } as any

        let benchPositions = [
            Position.CATCHER,
            Position.FIRST_BASE,
            Position.SECOND_BASE,
            Position.LEFT_FIELD,
            Position.CENTER_FIELD
        ]

        tls.lineups[0].availableHitters = []

        for (let position of benchPositions) {
            let player: Player = createTestPlayer(position)
            createTestPlayerLeagueSeason(player, user, team, league, season)

            tls.lineups[0].availableHitters.push({
                _id: player._id
            } as any)
        }

        tls.lineups[0].rotation = []

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.minRotationPitchers; i++) {
            let player: Player = createTestPlayer(Position.PITCHER)
            createTestPlayerLeagueSeason(player, user, team, league, season)

            tls.lineups[0].rotation.push({
                _id: player._id
            } as any)
        }

        tls.lineups[0].availablePitchers = []

        let bullpenRoles = [
            ...Array(DEFAULT_ROSTER_CONSTRAINTS.minClosers).fill(PitchingRoleType.CLOSER),
            ...Array(DEFAULT_ROSTER_CONSTRAINTS.minSetupRelievers).fill(PitchingRoleType.SETUP),
            ...Array(DEFAULT_ROSTER_CONSTRAINTS.minMiddleRelievers).fill(PitchingRoleType.MIDDLE),
            ...Array(DEFAULT_ROSTER_CONSTRAINTS.minLongRelievers).fill(PitchingRoleType.LONG),
            ...Array(DEFAULT_ROSTER_CONSTRAINTS.minMopUpRelievers).fill(PitchingRoleType.MOP_UP)
        ]

        for (let i = 0; i < bullpenRoles.length; i++) {
            let player: Player = createTestPlayer(Position.PITCHER)
            createTestPlayerLeagueSeason(player, user, team, league, season)

            tls.lineups[0].availablePitchers.push({
                playerId: player._id,
                role: bullpenRoles[i],
                priority: i + 1
            })
        }

        teamLeagueSeasonService.put(tls)

        service.updateRoster(tls.lineups, team)

        let fetchedPLSS: PlayerLeagueSeason[] = playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)
        let fetchedTLS: TeamLeagueSeason = teamLeagueSeasonService.getByTeamSeason(team, season)

        assert.equal(fetchedPLSS.length, DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize)
        assert.equal(fetchedTLS.lineups[0].order.filter(p => p._id != undefined).length, 8)
        assert.equal(fetchedTLS.lineups[0].availableHitters.length, 5)
        assert.equal(fetchedTLS.lineups[0].rotation.filter(p => p._id != undefined).length, DEFAULT_ROSTER_CONSTRAINTS.minRotationPitchers)
        assert.equal(fetchedTLS.lineups[0].availablePitchers.length, DEFAULT_ROSTER_CONSTRAINTS.minBullpenPitchers)

    })













    it("should not sign a free agent when the team roster is full even if a lineup slot is empty", () => {

        let user: User = createTestUser()
        let league: League = createTestLeague()
        let season: Season = createTestSeason()
        let team: Team = createTestTeam("Full Team Roster Open Lineup Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let tls: TeamLeagueSeason = createTestTeamLeagueSeason(team, league, season)
        let player: Player = createTestPlayer(Position.CATCHER)

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize; i++) {
            let ownedPlayer: Player = createTestPlayer(Position.FIRST_BASE)
            createTestPlayerLeagueSeason(ownedPlayer, user, undefined, league, season)
        }

        tls.lineups[0].order[0] = {
            position: Position.CATCHER
        } as any

        teamLeagueSeasonService.put(tls)

        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        giveTeamDiamonds(team, "1000000000000000000000000")

        assert.throws(
            () => service.signFreeAgent(team, player, season, new Date(season.startDate), uuidv4()),
            /Team roster is full./
        )

        let fetchedPLS: PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        let fetchedTLS: TeamLeagueSeason = teamLeagueSeasonService.getByTeamSeason(team, season)

        assert.equal(fetchedPLS.userId, null)
        assert.equal(fetchedPLS.teamId, null)
        assert.equal(fetchedTLS.lineups[0].order.some(p => p?._id == player._id), false)

    })
    

    it("should not create a private player buy offer to the same payment team", () => {

        let user:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Same Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, user, undefined, league, season)

        assert.throws(
            () => service.createPrivatePlayerBuyOffer(team, team, player, "100"),
            /Buyer and seller payment teams cannot be the same./
        )

    })

    for (let sellerInitiated of [false, true]) {
        for (let amount of ["100", "0", "-100"]) {
            it(`should settle ${sellerInitiated ? "seller" : "buyer"}-initiated offer for ${amount} diamonds`, () => {
                let league = createTestLeague()
                let season = createTestSeason()
                let buyerUser = createTestUser()
                let sellerUser = createTestUser()
                let buyerTeam = createTestTeam("Buyer Team", buyerUser)
                let sellerTeam = createTestTeam("Seller Team", sellerUser)
                createTestTeamLeagueSeason(buyerTeam, league, season)
                createTestTeamLeagueSeason(sellerTeam, league, season)
                let player = createTestPlayer(Position.CATCHER)
                createTestPlayerLeagueSeason(player, sellerUser, sellerTeam, league, season)
                giveTeamDiamonds(buyerTeam, "1000")
                giveTeamDiamonds(sellerTeam, "1000")
                let date = new Date(season.startDate)
                let offer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, amount, date, sellerInitiated)
                let initiator = sellerInitiated ? sellerTeam : buyerTeam
                let recipient = sellerInitiated ? buyerTeam : sellerTeam
                assert.equal(offer.initiatingTeamId, initiator._id)
                assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id), "1000")
                assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, sellerTeam._id), "1000")
                assert.throws(() => service.acceptAndProcessTeamMarketOffer(initiator, offer, date), /Not authorized./)
                service.acceptAndProcessTeamMarketOffer(recipient, offer, date)
                assert.equal(service.get(offer._id).status, TeamMarketOfferStatus.PROCESSED)
                assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id), (1000n - BigInt(amount)).toString())
                assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, sellerTeam._id), (1000n + BigInt(amount)).toString())
                assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season).teamId, buyerTeam._id)
            })
        }
    }

    it("should not create a private player buy offer for a player not owned by the seller", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        assert.throws(
            () => service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "100"),
            /Player is not owned by the seller./
        )

    })

    it("should allow an unfunded offer but reject settlement", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, sellerTeam, league, season)

        let offer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "100")
        assert.throws(() => service.acceptAndProcessTeamMarketOffer(sellerTeam, offer, new Date(season.startDate)), /Buyer does not have enough diamonds./)
        assert.equal(service.get(offer._id).status, TeamMarketOfferStatus.PENDING)

    })

    it("should allow competing commitments without reserving cash and reject an unaffordable second settlement", () => {
        let league = createTestLeague()
        let season = createTestSeason()
        let buyerUser = createTestUser()
        let sellerUser = createTestUser()
        let buyer = createTestTeam("Buyer", buyerUser)
        let seller = createTestTeam("Seller", sellerUser)
        createTestTeamLeagueSeason(buyer, league, season)
        createTestTeamLeagueSeason(seller, league, season)
        let first = createTestPlayer(Position.CATCHER)
        let second = createTestPlayer(Position.FIRST_BASE)
        createTestPlayerLeagueSeason(first, sellerUser, seller, league, season)
        createTestPlayerLeagueSeason(second, sellerUser, seller, league, season)
        giveTeamDiamonds(buyer, "1000")
        let date = new Date(season.startDate)
        let firstOffer = service.createPrivatePlayerBuyOffer(buyer, seller, first, "800", date)
        let secondOffer = service.createPrivatePlayerBuyOffer(buyer, seller, second, "800", date)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyer._id), "1000")
        service.acceptAndProcessTeamMarketOffer(seller, firstOffer, date)
        assert.throws(() => service.acceptAndProcessTeamMarketOffer(seller, secondOffer, date), /Buyer does not have enough diamonds./)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyer._id), "200")
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, seller._id), "800")
        assert.equal(service.get(secondOffer._id).status, TeamMarketOfferStatus.PENDING)
        assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(second, season).teamId, seller._id)
    })

    it("should create a private player buy offer without moving diamonds", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let startingBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            player,
            "100"
        )

        let fetched:TeamMarketOffer = service.get(offer._id)
        let endingBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(fetched.buyerUserId, buyerUser._id)
        assert.equal(fetched.sellerUserId, sellerUser._id)
        assert.equal(fetched.buyerPaymentTeamId, buyerTeam._id)
        assert.equal(fetched.sellerPaymentTeamId, sellerTeam._id)
        assert.equal(fetched.salePlayerIds[0], player._id)
        assert.equal(fetched.diamondAmount, "100")
        assert.equal(fetched.status, TeamMarketOfferStatus.PENDING)
        assert.equal(endingBalance, startingBalance)

    })

    it("should not accept and process a private player buy offer when the buyer roster is full", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize; i++) {
            let ownedPlayer:Player = createTestPlayer(Position.CATCHER)
            createTestPlayerLeagueSeason(ownedPlayer, buyerUser, undefined, league, season)
        }

        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            player,
            "100"
        )

        assert.throws(
            () => service.acceptAndProcessTeamMarketOffer(sellerTeam, offer, new Date(season.startDate)),
            /Team roster is full./
        )

    })

    it("should not cancel a completed or cancelled market offer", () => {

        let buyerTeam:Team = createTestTeam("Buyer Team")
        let sellerTeam:Team = createTestTeam("Seller Team")

        let player:Player = createTestPlayer(Position.CATCHER)


        let offer:TeamMarketOffer = {
            _id: uuidv4(),
            buyerUserId: buyerTeam.userId,
            sellerUserId: sellerTeam.userId!,
            buyerPaymentTeamId: buyerTeam._id,
            initiatingTeamId: buyerTeam._id,
            sellerPaymentTeamId: sellerTeam._id,
            salePlayerIds: [player._id],
            exchangePlayerIds: [],
            diamondAmount: "100",
            status: TeamMarketOfferStatus.CANCELLED,
            expires: null,
            settlementTransactionId: null,
            lastUpdated: null,
            dateCreated: null
        }

        service.put(offer)

        assert.throws(
            () => service.cancelTeamMarketOffer(offer),
            /Team market offer is not pending./
        )

    })

    it("should cancel a private player buy offer without moving diamonds", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            player,
            "100"
        )

        let pendingBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(pendingBalance, "1000")

        service.cancelTeamMarketOffer(offer)

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let refundedBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(fetchedOffer.settlementTransactionId, null)
        assert.equal(refundedBalance, "1000")
        assert.throws(() => service.cancelTeamMarketOffer(offer), /Team market offer is not pending./)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id), "1000")

    })

    it("should not process a completed or cancelled private buy offer", () => {

        let sellerUser:User = createTestUser()
        let buyerTeam:Team = createTestTeam("Buyer Team")
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)

        let player:Player = createTestPlayer(Position.CATCHER)

        let offer:TeamMarketOffer = {
            _id: uuidv4(),
            buyerUserId: buyerTeam.userId,
            sellerUserId: sellerUser._id,
            buyerPaymentTeamId: buyerTeam._id,
            initiatingTeamId: buyerTeam._id,
            sellerPaymentTeamId: sellerTeam._id,
            salePlayerIds: [player._id],
            exchangePlayerIds: [],
            diamondAmount: "100",
            status: TeamMarketOfferStatus.CANCELLED,
            expires: null,
            settlementTransactionId: null,
            lastUpdated: null,
            dateCreated: null
        }

        service.put(offer)

        assert.throws(
            () => service.acceptAndProcessTeamMarketOffer(sellerTeam, offer, new Date(new Date().toUTCString())),
            /Team market offer is not pending./
        )

    })

    it("should not let a non-seller accept a private buy offer", () => {

        let sellerUser:User = createTestUser()
        let wrongUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let wrongTeam = createTestTeam("Wrong Team", wrongUser)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            player,
            "100"
        )

        assert.throws(
            () => service.acceptAndProcessTeamMarketOffer(wrongTeam, offer, new Date(season.startDate)),
            /Not authorized./
        )

    })

    it("should not process a sale listing through the private buy offer acceptance path", () => {

        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)

        let listing:TeamMarketOffer = service.createPlayerSaleListing(
            sellerUser,
            player,
            "100"
        )

        assert.throws(
            () => service.acceptAndProcessTeamMarketOffer(sellerTeam, listing, new Date(season.startDate)),
            /Team market offer is not a private buy offer./
        )

    })


    it("should accept and process a private player buy offer for an assigned owned player and remove from the seller team", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        let originalPls:PlayerLeagueSeason = createTestPlayerLeagueSeason(player, sellerUser, sellerTeam, league, season)

        let sellerTLS:TeamLeagueSeason = createTestTeamLeagueSeason(sellerTeam, league, season)

        sellerTLS.lineups[0].availableHitters = [
            {
                _id: player._id,
                position: Position.CATCHER
            } as any
        ]

        teamLeagueSeasonService.put(sellerTLS)

        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            player,
            "100"
        )

        service.acceptAndProcessTeamMarketOffer(sellerTeam, offer, new Date(season.startDate))

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let sellerFinalBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, sellerTeam._id)
        let fetchedSellerTLS:TeamLeagueSeason = teamLeagueSeasonService.getByTeamSeason(sellerTeam, season)
        let currentPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        let allPls:PlayerLeagueSeason[] = playerLeagueSeasonService.getByPlayersSeason([player], season)
        let endedPls:PlayerLeagueSeason | undefined = allPls.find((pls) => pls._id == originalPls._id)

        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.PROCESSED)
        assert.equal(sellerFinalBalance, "100")
        assert.equal(fetchedSellerTLS.lineups[0].availableHitters.some(p => p._id == player._id), false)

        assert.notEqual(endedPls, undefined)
        assert.ok(endedPls.endDate)

        assert.notEqual(currentPls._id, originalPls._id)
        assert.equal(currentPls.userId, buyerUser._id)
        assert.equal(currentPls.teamId, buyerTeam._id)

    })

    it("should not create a player sale listing with zero diamonds", () => {

        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)

        assert.throws(
            () => service.createPlayerSaleListing(sellerUser, player, "0"),
            /Diamond amount must be greater than zero./
        )

    })

    it("should not create a player sale listing with negative diamonds", () => {

        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)

        assert.throws(
            () => service.createPlayerSaleListing(sellerUser, player, "-1"),
            /Diamond amount must be greater than zero./
        )

    })

    it("should create a player sale listing without moving diamonds", () => {

        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)

        let startingBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, sellerTeam._id)

        let listing:TeamMarketOffer = service.createPlayerSaleListing(
            sellerUser,
            player,
            "100"
        )

        let fetchedListing:TeamMarketOffer = service.get(listing._id)
        let endingBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, sellerTeam._id)

        assert.equal(fetchedListing.buyerUserId, null)
        assert.equal(fetchedListing.buyerPaymentTeamId, null)
        assert.equal(fetchedListing.sellerUserId, sellerUser._id)
        assert.equal(fetchedListing.sellerPaymentTeamId, sellerTeam._id)
        assert.equal(fetchedListing.salePlayerIds[0], player._id)
        assert.equal(fetchedListing.diamondAmount, "100")
        assert.equal(fetchedListing.status, TeamMarketOfferStatus.PENDING)
        assert.equal(endingBalance, startingBalance)

    })

    it("should not create a player sale listing when the player is not owned by the seller", () => {

        let sellerUser:User = createTestUser()
        let otherUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, otherUser, undefined, league, season)

        assert.throws(
            () => service.createPlayerSaleListing(sellerUser, player, "100"),
            /Not authorized./
        )

    })

    it("should cancel a player sale listing without moving diamonds", () => {

        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)

        let listing:TeamMarketOffer = service.createPlayerSaleListing(
            sellerUser,
            player,
            "100"
        )

        service.cancelTeamMarketOffer(listing)

        let fetchedListing:TeamMarketOffer = service.get(listing._id)
        let sellerBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, sellerTeam._id)

        assert.equal(fetchedListing.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(fetchedListing.settlementTransactionId, null)
        assert.equal(sellerBalance, "0")

    })

    it("should reject buying an existing listing when the offer is not a sale listing", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            player,
            "100"
        )

        assert.throws(
            () => service.buyPlayerSaleListing(buyerUser, offer),
            /Team market offer is not a sale listing./
        )

    })

    it("should reject buying an existing listing that is not pending", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)

        let listing:TeamMarketOffer = service.createPlayerSaleListing(
            sellerUser,
            player,
            "100"
        )

        listing.status = TeamMarketOfferStatus.CANCELLED
        service.put(listing)

        assert.throws(
            () => service.buyPlayerSaleListing(buyerUser, listing),
            /Team market offer is not pending./
        )

    })

    it("should reject buying an existing listing by the seller", () => {

        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestTeam("Seller Team", sellerUser)
        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)

        let listing:TeamMarketOffer = service.createPlayerSaleListing(
            sellerUser,
            player,
            "100"
        )

        assert.throws(
            () => service.buyPlayerSaleListing(sellerUser, listing),
            /Seller cannot buy their own listing./
        )

    })



    it("should cancel the pending player sale listing for an owned player", () => {

        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestTeam("Seller Team", sellerUser)

        createTestPlayerLeagueSeason(
            player,
            sellerUser,
            undefined,
            league,
            season
        )

        let listing:TeamMarketOffer = service.createPlayerSaleListing(
            sellerUser,
            player,
            "100"
        )

        let cancelledListings:TeamMarketOffer[] =
            service.cancelPlayerSaleListings(sellerUser, player)

        let fetchedListing:TeamMarketOffer =
            service.get(listing._id)

        assert.equal(cancelledListings.length, 1)
        assert.equal(cancelledListings[0]._id, listing._id)
        assert.equal(fetchedListing.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(fetchedListing.settlementTransactionId, null)

    })

    it("should not cancel private player buy offers when cancelling player sale listings", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let listing:TeamMarketOffer = service.createPlayerSaleListing(sellerUser, player, "100")
        let privateOffer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "200")

        let cancelledListings:TeamMarketOffer[] = service.cancelPlayerSaleListings(sellerUser, player)

        let fetchedListing:TeamMarketOffer = service.get(listing._id)
        let fetchedPrivateOffer:TeamMarketOffer = service.get(privateOffer._id)

        assert.equal(cancelledListings.length, 1)
        assert.equal(fetchedListing.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(fetchedPrivateOffer.status, TeamMarketOfferStatus.PENDING)

    })

    it("should reject cancelling player sale listings when the player is not owned", () => {

        let user:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)

        assert.throws(
            () => service.cancelPlayerSaleListings(user, player),
            /Player is not owned./
        )

    })

    it("should reject cancelling player sale listings for another user's player", () => {

        let owner:User = createTestUser()
        let wrongUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, owner, undefined, league, season)

        assert.throws(
            () => service.cancelPlayerSaleListings(wrongUser, player),
            /Not authorized./
        )

    })

    it("should only cancel sale listings created by the seller and not private buy offers for the player", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let listing:TeamMarketOffer = service.createPlayerSaleListing(
            sellerUser,
            player,
            "100"
        )

        let privateOffer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            player,
            "200"
        )

        let cancelledListings:TeamMarketOffer[] = service.cancelPlayerSaleListings(
            sellerUser,
            player
        )

        let fetchedListing:TeamMarketOffer = service.get(listing._id)
        let fetchedPrivateOffer:TeamMarketOffer = service.get(privateOffer._id)

        assert.equal(cancelledListings.length, 1)
        assert.equal(cancelledListings[0]._id, listing._id)
        assert.equal(fetchedListing.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(fetchedPrivateOffer.status, TeamMarketOfferStatus.PENDING)

    })

    it("should not create multiple pending private player buy offers from the same buyer for the same player", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let firstOffer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            player,
            "100"
        )

        assert.throws(
            () => service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "200"),
            /Buyer already has a pending offer for this player./
        )

        let fetchedFirstOffer:TeamMarketOffer = service.get(firstOffer._id)
        let buyerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(fetchedFirstOffer.status, TeamMarketOfferStatus.PENDING)
        assert.equal(fetchedFirstOffer.diamondAmount, "100")
        assert.equal(buyerBalance, "1000")

    })

    it("should create a new private player buy offer after the buyer cancels their pending offer", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let firstOffer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            player,
            "100"
        )

        service.cancelPlayerBuyOffer(buyerUser, firstOffer)

        let secondOffer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            player,
            "200"
        )

        let fetchedFirstOffer:TeamMarketOffer = service.get(firstOffer._id)
        let fetchedSecondOffer:TeamMarketOffer = service.get(secondOffer._id)
        let buyerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(fetchedFirstOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(fetchedSecondOffer.status, TeamMarketOfferStatus.PENDING)
        assert.equal(fetchedSecondOffer.diamondAmount, "200")
        assert.equal(buyerBalance, "1000")

    })



    it("should create a player buy offer and automatically resolve buyer and seller teams", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPlayerBuyOffer(buyerUser, player, "100")

        assert.equal(offer.expires, dayjs(simulationDate).add(7, "day").toISOString())

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let buyerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(fetchedOffer.buyerUserId, buyerUser._id)
        assert.equal(fetchedOffer.sellerUserId, sellerUser._id)
        assert.equal(fetchedOffer.buyerPaymentTeamId, buyerTeam._id)
        assert.equal(fetchedOffer.sellerPaymentTeamId, sellerTeam._id)
        assert.equal(fetchedOffer.salePlayerIds[0], player._id)
        assert.equal(fetchedOffer.diamondAmount, "100")
        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.PENDING)
        assert.equal(buyerBalance, "1000")

    })

    it("should not create a player buy offer for the buyer's own player", () => {

        let user:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Buyer Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, user, undefined, league, season)
        giveTeamDiamonds(team, "1000")

        assert.throws(
            () => service.createPlayerBuyOffer(user, player, "100"),
            /Cannot create a buy offer for your own player./
        )

    })

    it("should not create a player buy offer for an unowned player", () => {

        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        assert.throws(
            () => service.createPlayerBuyOffer(buyerUser, player, "100"),
            /Player is not owned./
        )

    })

    it("should not create a player buy offer when the buyer has no team", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)

        assert.throws(
            () => service.createPlayerBuyOffer(buyerUser, player, "100"),
            /User does not have a team./
        )

    })


    it("should cancel a player buy offer for the buyer without moving diamonds", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "100")

        let pendingBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(pendingBalance, "1000")

        service.cancelPlayerBuyOffer(buyerUser, offer)

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let refundedBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(fetchedOffer.settlementTransactionId, null)
        assert.equal(refundedBalance, "1000")

    })

    it("should not let another user cancel a player buy offer", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let wrongUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "100")

        assert.throws(
            () => service.cancelPlayerBuyOffer(wrongUser, offer),
            /Not authorized./
        )

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let buyerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.PENDING)
        assert.equal(buyerBalance, "1000")

    })

    it("should not cancel a sale listing through the player buy offer cancellation path", () => {

        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)

        let listing:TeamMarketOffer = service.createPlayerSaleListing(sellerUser, player, "100")

        assert.throws(
            () => service.cancelPlayerBuyOffer(sellerUser, listing),
            /Team market offer is not a private buy offer./
        )

        let fetchedListing:TeamMarketOffer = service.get(listing._id)

        assert.equal(fetchedListing.status, TeamMarketOfferStatus.PENDING)

    })

    it("should not cancel a player buy offer that is not pending", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "100")

        offer.status = TeamMarketOfferStatus.CANCELLED
        service.put(offer)

        assert.throws(
            () => service.cancelPlayerBuyOffer(buyerUser, offer),
            /Team market offer is not pending./
        )

    })    



    it("should accept the highest pending player buy offer for an owned player", () => {

        let sellerUser:User = createTestUser()
        let lowBuyerUser:User = createTestUser()
        let highBuyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let lowBuyerTeam:Team = createTestTeam("Low Buyer Team", lowBuyerUser)
        createTestTeamLeagueSeason(lowBuyerTeam, league, season)
        let highBuyerTeam:Team = createTestTeam("High Buyer Team", highBuyerUser)
        createTestTeamLeagueSeason(highBuyerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(lowBuyerTeam, "1000")
        giveTeamDiamonds(highBuyerTeam, "1000")

        let lowOffer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(lowBuyerTeam, sellerTeam, player, "100")
        let highOffer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(highBuyerTeam, sellerTeam, player, "250")

        service.acceptHighestPlayerBuyOffer(sellerUser, player, lowOffer, new Date(season.startDate))

        let fetchedLowOffer:TeamMarketOffer = service.get(lowOffer._id)
        let fetchedHighOffer:TeamMarketOffer = service.get(highOffer._id)
        let currentPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        let sellerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, sellerTeam._id)
        let lowBuyerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, lowBuyerTeam._id)
        let highBuyerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, highBuyerTeam._id)

        assert.equal(fetchedHighOffer.status, TeamMarketOfferStatus.PROCESSED)
        assert.equal(fetchedLowOffer.status, TeamMarketOfferStatus.CANCELLED)

        assert.equal(currentPls.userId, highBuyerUser._id)
        assert.equal(currentPls.teamId, highBuyerTeam._id)

        assert.equal(sellerBalance, "250")
        assert.equal(lowBuyerBalance, "1000")
        assert.equal(highBuyerBalance, "750")

    })

    it("should accept the selected player buy offer when it is the highest pending offer", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "100")

        service.acceptHighestPlayerBuyOffer(sellerUser, player, offer, new Date(season.startDate))

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let currentPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        let sellerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, sellerTeam._id)
        let buyerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.PROCESSED)
        assert.equal(currentPls.userId, buyerUser._id)
        assert.equal(currentPls.teamId, buyerTeam._id)
        assert.equal(sellerBalance, "100")
        assert.equal(buyerBalance, "900")

    })

    it("should not accept the highest player buy offer when the player is not owned", () => {

        let user:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", user)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = {
            _id: uuidv4(),
            buyerUserId: buyerUser._id,
            sellerUserId: user._id,
            buyerPaymentTeamId: buyerTeam._id,
            initiatingTeamId: buyerTeam._id,
            sellerPaymentTeamId: sellerTeam._id,
            salePlayerIds: [player._id],
            exchangePlayerIds: [],
            diamondAmount: "100",
            status: TeamMarketOfferStatus.PENDING,
            expires: null,
            settlementTransactionId: null,
            lastUpdated: null,
            dateCreated: null
        }

        service.put(offer)

        assert.throws(
            () => service.acceptHighestPlayerBuyOffer(user, player, offer, new Date(season.startDate)),
            /Player is not owned./
        )

    })

    it("should not accept the highest player buy offer for another user's player", () => {

        let owner:User = createTestUser()
        let wrongUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", owner)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, owner, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "100")

        assert.throws(
            () => service.acceptHighestPlayerBuyOffer(wrongUser, player, offer, new Date(season.startDate)),
            /Not authorized./
        )

    })

    it("should not accept the highest player buy offer when the selected offer is not pending", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "100")

        offer.status = TeamMarketOfferStatus.CANCELLED
        service.put(offer)

        assert.throws(
            () => service.acceptHighestPlayerBuyOffer(sellerUser, player, offer, new Date(season.startDate)),
            /Team market offer is not pending./
        )

    })

    it("should not accept the highest player buy offer when the selected offer is not a private buy offer", () => {

        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)

        let listing:TeamMarketOffer = service.createPlayerSaleListing(sellerUser, player, "100")

        assert.throws(
            () => service.acceptHighestPlayerBuyOffer(sellerUser, player, listing, new Date(season.startDate)),
            /Team market offer is not a private buy offer./
        )

    })

    it("should not accept the highest player buy offer when the selected offer is for another player", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)
        let otherPlayer:Player = createTestPlayer(Position.FIRST_BASE)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        createTestPlayerLeagueSeason(otherPlayer, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, otherPlayer, "100")

        assert.throws(
            () => service.acceptHighestPlayerBuyOffer(sellerUser, player, offer, new Date(season.startDate)),
            /Team market offer is not for this player./
        )

    })

    it("should not accept the highest player buy offer when the selected offer belongs to another seller", () => {

        let sellerUser:User = createTestUser()
        let otherSellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let otherSellerTeam:Team = createTestTeam("Other Seller Team", otherSellerUser)
        createTestTeamLeagueSeason(otherSellerTeam, league, season)
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)
        let otherPlayer:Player = createTestPlayer(Position.FIRST_BASE)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        createTestPlayerLeagueSeason(otherPlayer, otherSellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(buyerTeam, otherSellerTeam, otherPlayer, "100")

        offer.salePlayerIds = [player._id]
        service.put(offer)

        assert.throws(
            () => service.acceptHighestPlayerBuyOffer(sellerUser, player, offer, new Date(season.startDate)),
            /Not authorized./
        )

    }) 


    it("should not cancel pending player buy offers when the team roster is not full", () => {

        let buyerUser:User = createTestUser()
        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "100")

        let cancelledOffers:TeamMarketOffer[] = service.cancelPendingPlayerBuyOffersIfUserRosterFull(buyerUser, season)

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let buyerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(cancelledOffers.length, 0)
        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.PENDING)
        assert.equal(buyerBalance, "1000")

    })

    it("should cancel pending player buy offers when the team roster is full", () => {

        let buyerUser:User = createTestUser()
        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "100")

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize; i++) {
            let ownedPlayer:Player = createTestPlayer(Position.CATCHER)
            createTestPlayerLeagueSeason(ownedPlayer, buyerUser, undefined, league, season)
        }

        let cancelledOffers:TeamMarketOffer[] = service.cancelPendingPlayerBuyOffersIfUserRosterFull(buyerUser, season)

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let buyerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(cancelledOffers.length, 1)
        assert.equal(cancelledOffers[0]._id, offer._id)
        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(fetchedOffer.settlementTransactionId, null)
        assert.equal(buyerBalance, "1000")

    })

    it("should cancel all pending player buy offers when the team roster is full", () => {

        let buyerUser:User = createTestUser()
        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let firstPlayer:Player = createTestPlayer(Position.CATCHER)
        let secondPlayer:Player = createTestPlayer(Position.FIRST_BASE)

        createTestPlayerLeagueSeason(firstPlayer, sellerUser, undefined, league, season)
        createTestPlayerLeagueSeason(secondPlayer, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let firstOffer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, firstPlayer, "100")
        let secondOffer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, secondPlayer, "200")

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize; i++) {
            let ownedPlayer:Player = createTestPlayer(Position.CATCHER)
            createTestPlayerLeagueSeason(ownedPlayer, buyerUser, undefined, league, season)
        }

        let cancelledOffers:TeamMarketOffer[] = service.cancelPendingPlayerBuyOffersIfUserRosterFull(buyerUser, season)

        let fetchedFirstOffer:TeamMarketOffer = service.get(firstOffer._id)
        let fetchedSecondOffer:TeamMarketOffer = service.get(secondOffer._id)
        let buyerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(cancelledOffers.length, 2)
        assert.equal(cancelledOffers.some(offer => offer._id == firstOffer._id), true)
        assert.equal(cancelledOffers.some(offer => offer._id == secondOffer._id), true)

        assert.equal(fetchedFirstOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(fetchedSecondOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(fetchedFirstOffer.settlementTransactionId, null)
        assert.equal(fetchedSecondOffer.settlementTransactionId, null)
        assert.equal(buyerBalance, "1000")

    })

    it("should not cancel processed or already cancelled player buy offers when the team roster is full", () => {

        let buyerUser:User = createTestUser()
        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let pendingPlayer:Player = createTestPlayer(Position.CATCHER)
        let cancelledPlayer:Player = createTestPlayer(Position.FIRST_BASE)

        createTestPlayerLeagueSeason(pendingPlayer, sellerUser, undefined, league, season)
        createTestPlayerLeagueSeason(cancelledPlayer, sellerUser, undefined, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let pendingOffer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, pendingPlayer, "100")
        let cancelledOffer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, cancelledPlayer, "200")

        service.cancelPlayerBuyOffer(buyerUser, cancelledOffer)

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize; i++) {
            let ownedPlayer:Player = createTestPlayer(Position.CATCHER)
            createTestPlayerLeagueSeason(ownedPlayer, buyerUser, undefined, league, season)
        }

        let cancelledOffers:TeamMarketOffer[] = service.cancelPendingPlayerBuyOffersIfUserRosterFull(buyerUser, season)

        let fetchedPendingOffer:TeamMarketOffer = service.get(pendingOffer._id)
        let fetchedCancelledOffer:TeamMarketOffer = service.get(cancelledOffer._id)
        let buyerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(cancelledOffers.length, 1)
        assert.equal(cancelledOffers[0]._id, pendingOffer._id)

        assert.equal(fetchedPendingOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(fetchedCancelledOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(buyerBalance, "1000")

    })    


    it("should cancel pending player buy offers when signing a free agent fills the team roster", () => {

        let buyerUser:User = createTestUser()
        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let bidPlayer:Player = createTestPlayer(Position.CATCHER)
        let freeAgent:Player = createTestPlayer(Position.FIRST_BASE)

        createTestPlayerLeagueSeason(bidPlayer, sellerUser, undefined, league, season)
        let freeAgentPLS:PlayerLeagueSeason = createTestPlayerLeagueSeason(freeAgent, undefined, undefined, league, season)
        createTestTeamLeagueSeason(buyerTeam, league, season)

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize - 1; i++) {
            let ownedPlayer:Player = createTestPlayer(Position.CATCHER)
            createTestPlayerLeagueSeason(ownedPlayer, buyerUser, undefined, league, season)
        }

        let askingPrice = BigInt(playerService.getAskingPrice(freeAgentPLS, new Date(season.startDate)))
        giveTeamDiamonds(buyerTeam, (askingPrice + 1000n).toString())

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            bidPlayer,
            "100"
        )

        let pendingBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        service.signFreeAgent(buyerTeam, freeAgent, season, new Date(season.startDate), uuidv4())

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let currentFreeAgentPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(freeAgent, season)
        let refundedBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(currentFreeAgentPls.userId, buyerUser._id)
        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(fetchedOffer.settlementTransactionId, null)

        assert.equal(
            BigInt(refundedBalance),
            BigInt(pendingBalance)
        )

    })

    it("should not cancel pending player buy offers when signing a free agent does not fill the team roster", () => {

        let buyerUser:User = createTestUser()
        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let bidPlayer:Player = createTestPlayer(Position.CATCHER)
        let freeAgent:Player = createTestPlayer(Position.FIRST_BASE)

        createTestPlayerLeagueSeason(bidPlayer, sellerUser, undefined, league, season)
        let freeAgentPLS:PlayerLeagueSeason = createTestPlayerLeagueSeason(freeAgent, undefined, undefined, league, season)
        createTestTeamLeagueSeason(buyerTeam, league, season)

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize - 2; i++) {
            let ownedPlayer:Player = createTestPlayer(Position.CATCHER)
            createTestPlayerLeagueSeason(ownedPlayer, buyerUser, undefined, league, season)
        }

        let askingPrice = BigInt(playerService.getAskingPrice(freeAgentPLS, new Date(season.startDate)))
        giveTeamDiamonds(buyerTeam, (askingPrice + 1000n).toString())

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            bidPlayer,
            "100"
        )

        service.signFreeAgent(buyerTeam, freeAgent, season, new Date(season.startDate), uuidv4())

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let currentFreeAgentPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(freeAgent, season)

        assert.equal(currentFreeAgentPls.userId, buyerUser._id)
        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.PENDING)

    })

    it("should cancel buyer pending player buy offers when accepting a private buy offer fills the buyer roster", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let otherSellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let otherSellerTeam:Team = createTestTeam("Other Seller Team", otherSellerUser)
        createTestTeamLeagueSeason(otherSellerTeam, league, season)
        let acceptedPlayer:Player = createTestPlayer(Position.CATCHER)
        let otherBidPlayer:Player = createTestPlayer(Position.FIRST_BASE)

        createTestPlayerLeagueSeason(acceptedPlayer, sellerUser, undefined, league, season)
        createTestPlayerLeagueSeason(otherBidPlayer, otherSellerUser, undefined, league, season)

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize - 1; i++) {
            let ownedPlayer:Player = createTestPlayer(Position.CATCHER)
            createTestPlayerLeagueSeason(ownedPlayer, buyerUser, undefined, league, season)
        }

        giveTeamDiamonds(buyerTeam, "1000")

        let acceptedOffer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            acceptedPlayer,
            "100"
        )

        let otherOffer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            otherSellerTeam,
            otherBidPlayer,
            "200"
        )

        service.acceptAndProcessTeamMarketOffer(sellerTeam, acceptedOffer, new Date(season.startDate))

        let fetchedAcceptedOffer:TeamMarketOffer = service.get(acceptedOffer._id)
        let fetchedOtherOffer:TeamMarketOffer = service.get(otherOffer._id)
        let currentAcceptedPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(acceptedPlayer, season)
        let buyerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(fetchedAcceptedOffer.status, TeamMarketOfferStatus.PROCESSED)
        assert.ok(fetchedAcceptedOffer.settlementTransactionId)

        assert.equal(fetchedOtherOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(fetchedOtherOffer.settlementTransactionId, null)

        assert.equal(currentAcceptedPls.userId, buyerUser._id)
        assert.equal(currentAcceptedPls.teamId, buyerTeam._id)

        assert.equal(buyerBalance, "900")

    })

    it("should not cancel buyer pending player buy offers when accepting a private buy offer does not fill the buyer roster", () => {

        let sellerUser:User = createTestUser()
        let buyerUser:User = createTestUser()
        let otherSellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let otherSellerTeam:Team = createTestTeam("Other Seller Team", otherSellerUser)
        createTestTeamLeagueSeason(otherSellerTeam, league, season)
        let acceptedPlayer:Player = createTestPlayer(Position.CATCHER)
        let otherBidPlayer:Player = createTestPlayer(Position.FIRST_BASE)

        createTestPlayerLeagueSeason(acceptedPlayer, sellerUser, undefined, league, season)
        createTestPlayerLeagueSeason(otherBidPlayer, otherSellerUser, undefined, league, season)

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize - 2; i++) {
            let ownedPlayer:Player = createTestPlayer(Position.CATCHER)
            createTestPlayerLeagueSeason(ownedPlayer, buyerUser, undefined, league, season)
        }

        giveTeamDiamonds(buyerTeam, "1000")

        let acceptedOffer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            acceptedPlayer,
            "100"
        )

        let otherOffer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            otherSellerTeam,
            otherBidPlayer,
            "200"
        )

        service.acceptAndProcessTeamMarketOffer(sellerTeam, acceptedOffer, new Date(season.startDate))

        let fetchedAcceptedOffer:TeamMarketOffer = service.get(acceptedOffer._id)
        let fetchedOtherOffer:TeamMarketOffer = service.get(otherOffer._id)
        let currentAcceptedPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(acceptedPlayer, season)

        assert.equal(fetchedAcceptedOffer.status, TeamMarketOfferStatus.PROCESSED)
        assert.equal(fetchedOtherOffer.status, TeamMarketOfferStatus.PENDING)
        assert.equal(currentAcceptedPls.userId, buyerUser._id)

    })
    
    it("should cancel pending player buy offers when sign available player fills the team roster", () => {

        let buyerUser:User = createTestUser()
        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let tls:TeamLeagueSeason = createTestTeamLeagueSeason(buyerTeam, league, season)
        let bidPlayer:Player = createTestPlayer(Position.CATCHER)
        let availablePlayer:Player = createTestPlayer(Position.FIRST_BASE)

        createTestPlayerLeagueSeason(bidPlayer, sellerUser, undefined, league, season)
        let availablePLS:PlayerLeagueSeason = createTestPlayerLeagueSeason(availablePlayer, undefined, undefined, league, season)

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize - 1; i++) {
            let ownedPlayer:Player = createTestPlayer(Position.CATCHER)
            createTestPlayerLeagueSeason(ownedPlayer, buyerUser, undefined, league, season)
        }

        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            bidPlayer,
            "100"
        )

        service.signAvailablePlayer(
            buyerUser,
            availablePlayer,
            availablePLS,
            buyerTeam,
            tls,
            season,
            new Date(season.startDate),
            uuidv4()
        )

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let currentAvailablePLS:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(availablePlayer, season)
        let finalUserRosterSize = playerLeagueSeasonService.getMostRecentCountByUserSeason(buyerUser._id, season)
        let buyerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(finalUserRosterSize, DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize)
        assert.equal(currentAvailablePLS.userId, buyerUser._id)
        assert.equal(currentAvailablePLS.teamId, buyerTeam._id)
        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(fetchedOffer.settlementTransactionId, null)
        assert.equal(buyerBalance, "1000")

    })

    it("should not cancel pending player buy offers when sign available player does not fill the team roster", () => {

        let buyerUser:User = createTestUser()
        let sellerUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let buyerTeam:Team = createTestTeam("Buyer Team", buyerUser)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let sellerTeam:Team = createTestTeam("Seller Team", sellerUser)
        createTestTeamLeagueSeason(sellerTeam, league, season)
        let tls:TeamLeagueSeason = createTestTeamLeagueSeason(buyerTeam, league, season)
        let bidPlayer:Player = createTestPlayer(Position.CATCHER)
        let availablePlayer:Player = createTestPlayer(Position.FIRST_BASE)

        createTestPlayerLeagueSeason(bidPlayer, sellerUser, undefined, league, season)
        let availablePLS:PlayerLeagueSeason = createTestPlayerLeagueSeason(availablePlayer, undefined, undefined, league, season)

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize - 2; i++) {
            let ownedPlayer:Player = createTestPlayer(Position.CATCHER)
            createTestPlayerLeagueSeason(ownedPlayer, buyerUser, undefined, league, season)
        }

        giveTeamDiamonds(buyerTeam, "1000")

        let offer:TeamMarketOffer = service.createPrivatePlayerBuyOffer(
            buyerTeam,
            sellerTeam,
            bidPlayer,
            "100"
        )

        service.signAvailablePlayer(
            buyerUser,
            availablePlayer,
            availablePLS,
            buyerTeam,
            tls,
            season,
            new Date(season.startDate),
            uuidv4()
        )

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let currentAvailablePLS:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(availablePlayer, season)
        let finalUserRosterSize = playerLeagueSeasonService.getMostRecentCountByUserSeason(buyerUser._id, season)

        assert.equal(finalUserRosterSize, DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize - 1)
        assert.equal(currentAvailablePLS.userId, buyerUser._id)
        assert.equal(currentAvailablePLS.teamId, buyerTeam._id)
        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.PENDING)

    })


    it("signs a free agent directly to the team with the quoted contract salary", () => {
        let user = createTestUser()
        let league = createTestLeague()
        let season = createTestSeason()
        let team = createTestTeam("Signing Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let player = createTestPlayer(Position.CATCHER)
        let original = createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        giveTeamDiamonds(team, "1000000000000000000000000000")
        // Use a release date before the current season, so signing does not reset the countdown.
        let date = new Date(season.startDate)
        player.lastTeamChange = dayjs(date).subtract(15, "day").toISOString()
        playerService.put(player)
        let quote = playerService.getFreeAgentSalary(player.overallRating, 100, 15)
        let freeAgent = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        assert.equal(playerService.getAskingPrice(freeAgent, date), quote)
        assert.equal(playerService.getAskingPrice(freeAgent, dayjs(date).add(15, "day").toDate()), playerService.getFreeAgentSalary(player.overallRating, 100, 30))
        let viewModel = playerService.getPlayerViewModels(new Date(season.startDate), undefined, [Position.CATCHER], "overallRating", "DESC", undefined, date).find(vm => vm._id == player._id)
        assert.ok(viewModel)
        assert.equal(viewModel.askingPrice, quote)
        assert.equal(viewModel.annualAskingPrice, Number(ethers.formatUnits(quote, "ether")))
        assert.ok(viewModel.contract.years.every(year => year.salary == quote))
        assert.equal(playerLeagueSeasonService.getById(original._id).askingPrice, original.askingPrice)
        let startingBalance = BigInt(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id))
        service.signFreeAgent(team, player, season, date, uuidv4())
        let current = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        assert.equal(current.teamId, team._id)
        assert.equal(current.userId, user._id)
        assert.equal(current.seasonIndex, original.seasonIndex + 1)
        assert.equal(current.askingPrice, null)
        assert.equal(current.contractYear.salary, quote)
        assert.equal(BigInt(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)), startingBalance)
        assert.equal(playerService.get(player._id).contract.years[0].salary, quote)
        assert.equal(playerService.get(player._id).contract.years.length, viewModel.contract.years.length)
        assert.equal(playerLeagueSeasonService.getById(original._id).contractYear, null)
    })

    it("signs a negotiated contract using the destination league salary scale", () => {

        let league = createTestLeague()
        league.rank = 3
        league = leagueRepository.put(league)
        let season = createTestSeason()
        let team = createTestTeam("League Three Team", createTestUser())
        createTestTeamLeagueSeason(team, league, season)
        let player = createTestPlayer(Position.CATCHER)
        let freeAgent = createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        let date = new Date(season.startDate)
        let quote = playerService.getFreeAgentQuote(freeAgent, date, league.rank)
        assert.equal(quote.salary, BigInt(playerService.getAskingPrice(freeAgent, date)) / 4n)
        assert.equal(quote.signingCost, 0n)

        let assigned = service.signFreeAgent(team, player, season, date)

        assert.equal(assigned.contractYear.salary, quote.salary.toString())
        assert.ok(playerService.get(player._id).contract.years.every(year => year.salary == quote.salary.toString()))
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id), "0")

    })

    it("signs an unsigned rookie to the league minimum without a negotiated signing fee", () => {

        let league = createTestLeague()
        league.rank = 3
        league = leagueRepository.put(league)
        let season = createTestSeason()
        let team = createTestTeam("Rookie Team", createTestUser())
        createTestTeamLeagueSeason(team, league, season)
        let player = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        playerService.createRookieContract(player)
        playerService.put(player)

        let assigned = service.signFreeAgent(team, player, season, new Date(season.startDate))

        assert.equal(assigned.contractYear.salary, playerService.getRookieSalary(league.rank).toString())
        assert.equal(assigned.contractYear.isPreArbitration, true)
        assert.equal(playerService.get(player._id).contract.isRookie, true)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id), "0")

    })

    it("allows a required minimum-salary rookie signing into a negative team balance without granting extra diamonds", () => {
        let league = createTestLeague()
        league.rank = 3
        league = leagueRepository.put(league)
        let season = createTestSeason()
        let team = createTestTeam("Distressed Team")
        team.userId = null
        team = teamRepository.put(team)
        createTestTeamLeagueSeason(team, league, season)
        let player = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        playerService.createRookieContract(player)
        playerService.put(player)

        offchainEventService.createTeamBurnEvent(team._id, "100", uuidv4())
        let balance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)
        assert.equal(balance, "-100")

        let assigned = service.signFreeAgent(team, player, season, new Date(season.startDate))
        assert.equal(assigned.teamId, team._id)
        assert.equal(assigned.contractYear.isPreArbitration, true)
        assert.equal(assigned.contractYear.salary, playerService.getRookieSalary(league.rank).toString())
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id), balance)

        let unnecessaryCatcher = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(unnecessaryCatcher, undefined, undefined, league, season)
        playerService.createRookieContract(unnecessaryCatcher)
        playerService.put(unnecessaryCatcher)
        assert.throws(() => service.signFreeAgent(team, unnecessaryCatcher, season, new Date(season.startDate)), /negative diamond balance/)
    })

    it("generates and signs a rookie through the normal transaction when a required position has no free agents", () => {
        let league = createTestLeague()
        league.rank = 3
        league = leagueRepository.put(league)
        let season = createTestSeason()
        let team = createTestTeam("Distressed Team")
        team.userId = null
        team = teamRepository.put(team)
        createTestTeamLeagueSeason(team, league, season)
        let tls = teamLeagueSeasonService.getByTeamSeason(team, season)
        let date = new Date(season.startDate)
        date.setUTCDate(date.getUTCDate() + 2)
        offchainEventService.createTeamBurnEvent(team._id, "100", uuidv4())

        let assigned = aiTeamService.signRosterVacancy(team, tls, Position.CATCHER, season, date)
        assert.ok(assigned)
        assert.equal(assigned.teamId, team._id)
        assert.equal(assigned.startDate, date.toISOString())
        assert.equal(assigned.contractYear.salary, playerService.getRookieSalary(league.rank).toString())
        assert.equal(assigned.contractYear.isPreArbitration, true)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id), "-100")

        let player = playerService.get(assigned.playerId)
        let history = playerLeagueSeasonService.getByPlayer(player)
        assert.equal(history.length, 2)
        assert.equal(history[0].startDate, date.toISOString())
        assert.equal(history[0].endDate, date.toISOString())
        assert.equal(history[0].teamId, null)
        assert.equal(player.contract.years.length, 7)
        assert.equal(player.totalExperience, "0")
        assert.equal(playerLeagueSeasonService.getSeasonDay(date, season), 3)
        assert.equal(playerLeagueSeasonService.getRatingsForDate(history[0], season, date).overallRating, player.overallRating)
        assert.equal(aiTeamService.signRosterVacancy(team, teamLeagueSeasonService.getByTeamSeason(team, season), Position.CATCHER, season, date), undefined)
    })

    it("does not extend the negative-balance exception to negotiated or arbitration contracts", () => {
        let league = createTestLeague()
        let season = createTestSeason()
        let team = createTestTeam("Distressed Team")
        team.userId = null
        team = teamRepository.put(team)
        createTestTeamLeagueSeason(team, league, season)
        offchainEventService.createTeamBurnEvent(team._id, "100", uuidv4())

        let veteran = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(veteran, undefined, undefined, league, season)
        assert.throws(() => service.signFreeAgent(team, veteran, season, new Date(season.startDate)), /negative diamond balance/)

        let arbitration = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(arbitration, undefined, undefined, league, season)
        playerService.createRookieContract(arbitration)
        arbitration.contract.years = arbitration.contract.years.slice(3)
        playerService.put(arbitration)
        assert.throws(() => service.signFreeAgent(team, arbitration, season, new Date(season.startDate)), /negative diamond balance/)

        assert.equal(playerLeagueSeasonService.getMostRecentByTeamSeason(team, season).length, 0)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id), "-100")
    })

    it("transfers a signed contract directly to the purchasing team", () => {
        let seller = createTestUser()
        let buyer = createTestUser()
        let league = createTestLeague()
        let season = createTestSeason()
        let sellerTeam = createTestTeam("Seller", seller)
        let buyerTeam = createTestTeam("Buyer", buyer)
        let sellerTLS = createTestTeamLeagueSeason(sellerTeam, league, season)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let player = createTestPlayer(Position.CATCHER)
        let original = createTestPlayerLeagueSeason(player, seller, sellerTeam, league, season)
        sellerTLS.lineups[0].order[0] = { _id: player._id, position: Position.CATCHER }
        teamLeagueSeasonService.put(sellerTLS)
        giveTeamDiamonds(buyerTeam, "1000")
        let contract = playerService.get(player._id).contract
        let offer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "100")
        service.acceptAndProcessTeamMarketOffer(sellerTeam, offer, new Date(season.startDate))
        let current = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        assert.equal(current.teamId, buyerTeam._id)
        assert.equal(current.userId, buyer._id)
        assert.deepEqual(current.contractYear, original.contractYear)
        assert.deepEqual(playerService.get(player._id).contract, contract)
        assert.equal(playerLeagueSeasonService.getMostRecentByTeamSeason(sellerTeam, season).length, 0)
        assert.ok(teamLeagueSeasonService.getByTeamSeason(buyerTeam, season).lineups[0].order.some(p => p._id == player._id))
    })

    it("releases a player and charges the remaining contract obligation", () => {
        let user = createTestUser()
        let league = createTestLeague()
        let season = createTestSeason()
        let team = createTestTeam("Release Team", user)
        let tls = createTestTeamLeagueSeason(team, league, season)
        let player = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(player, user, team, league, season)
        tls.financeSeason.totalGamesPlayed = 2
        tls.financeSeason.totalGamesRemaining = 4
        tls.financeSeason.homeGamesPlayed = 1
        tls.financeSeason.awayGamesPlayed = 1
        tls.financeSeason.homeGamesRemaining = 2
        tls.financeSeason.awayGamesRemaining = 2
        teamLeagueSeasonService.put(tls)
        let cost = playerService.getCostToDrop(player, TEST_GAMES, 4)
        giveTeamDiamonds(team, cost)
        service.dropPlayer(team, player, season, new Date(season.startDate))
        let current = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        let savedPlayer = playerService.get(player._id)
        assert.equal(current.teamId, null)
        assert.equal(current.userId, null)
        assert.equal(current.contractYear, null)
        assert.ok(current.askingPrice > 0)
        assert.equal(savedPlayer.completeContracts.length, 1)
        assert.equal(savedPlayer.contract.startDate, undefined)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id), "0")
    })

    it("rejects franchise acquisition when no scheduled franchise is available", () => {
        let user = createTestUser()
        let league = createTestLeague()
        let season = createTestSeason()
        assert.throws(() => service.createForUser(user, league, season), /No available scheduled franchise/)
        assert.equal(teamRepository.getByUser(user).length, 0)
    })

    it("should sign a free agent for an AI team", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let team = createTestTeam("AI Team")
        team.userId = null
        team = teamRepository.put(team)
        createTestTeamLeagueSeason(team, league, season)

        let player = createTestPlayer(Position.CATCHER)
        let freeAgent = createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        let date = new Date(season.startDate)
        let salary = playerService.getFreeAgentSalary(player.overallRating, PLAYER_LEAGUE_AVERAGE_RATING, 0)
        giveTeamDiamonds(team, salary.toString())

        let assigned = service.signFreeAgent(team, player, season, date)

        assert.equal(assigned.teamId, team._id)
        assert.equal(assigned.userId, null)
        assert.equal(assigned.playerId, player._id)
        assert.equal(assigned.seasonIndex, freeAgent.seasonIndex + 1)
        assert.equal(assigned.contractYear.salary, salary.toString())
        assert.equal(assigned.askingPrice, null)
        assert.ok(playerLeagueSeasonService.getById(freeAgent._id).endDate)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id), salary.toString())

        let tls = teamLeagueSeasonService.getByTeamSeason(team, season)
        assert.ok(tls.lineups[0].order.some(p => p._id == player._id))

    })

    it("should not sign a negotiated free agent for an AI team with a negative balance", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let team = createTestTeam("AI Team")
        team.userId = null
        team = teamRepository.put(team)
        createTestTeamLeagueSeason(team, league, season)

        let player = createTestPlayer(Position.CATCHER)
        let freeAgent = createTestPlayerLeagueSeason(player, undefined, undefined, league, season)

        offchainEventService.createTeamBurnEvent(team._id, "1", uuidv4())

        assert.throws(
            () => service.signFreeAgent(team, player, season, new Date(season.startDate)),
            /Team has a negative diamond balance./
        )

        let current = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        assert.equal(current._id, freeAgent._id)
        assert.equal(current.teamId, null)
        assert.equal(playerService.get(player._id).contract.startDate, player.contract.startDate)

    })

    it("should drop a player for an AI team", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let team = createTestTeam("AI Team")
        team.userId = null
        team = teamRepository.put(team)
        let tls = createTestTeamLeagueSeason(team, league, season)

        let player = createTestPlayer(Position.CATCHER)
        let oldPLS = createTestPlayerLeagueSeason(player, undefined, team, league, season)
        tls.lineups[0].order[0] = { _id: player._id, position: Position.CATCHER }
        teamLeagueSeasonService.put(tls)

        let dropCost = playerService.getCostToDrop(player, TEST_GAMES, TEST_GAMES)
        giveTeamDiamonds(team, dropCost.toString())

        service.dropPlayer(team, player, season, new Date(season.startDate))

        let released = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        assert.equal(released.teamId, null)
        assert.equal(released.userId, null)
        assert.equal(released.contractYear, null)
        assert.equal(released.seasonIndex, oldPLS.seasonIndex + 1)
        assert.ok(playerLeagueSeasonService.getById(oldPLS._id).endDate)
        assert.ok(playerService.get(player._id).completeContracts[0].years[0].complete)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id), "0")

        let currentTLS = teamLeagueSeasonService.getByTeamSeason(team, season)
        assert.ok(!currentTLS.lineups[0].order.some(p => p._id == player._id))

    })

    it("should promote the highest rated eligible bench hitter into the departing starter's batting order slot for an AI team", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let team = createTestTeam("AI Team")
        team.userId = null
        team = teamRepository.put(team)
        let tls = createTestTeamLeagueSeason(team, league, season)

        let starter = createTestPlayer(Position.LEFT_FIELD)
        let weaker = createTestPlayer(Position.LEFT_FIELD)
        let stronger = createTestPlayer(Position.LEFT_FIELD)
        let otherPosition = createTestPlayer(Position.RIGHT_FIELD)
        weaker.overallRating = 60
        stronger.overallRating = 90
        otherPosition.overallRating = 100

        for (let player of [starter, weaker, stronger, otherPosition]) {
            createTestPlayerLeagueSeason(player, undefined, team, league, season)
        }

        tls.lineups[0].order[3] = { _id: starter._id, position: Position.LEFT_FIELD }
        tls.lineups[0].availableHitters = [
            { _id: weaker._id },
            { _id: otherPosition._id },
            { _id: stronger._id }
        ]
        teamLeagueSeasonService.put(tls)
        giveTeamDiamonds(team, playerService.getCostToDrop(starter, TEST_GAMES, TEST_GAMES).toString())

        service.dropPlayer(team, starter, season, new Date(season.startDate))

        let saved = teamLeagueSeasonService.getByTeamSeason(team, season)
        let lineup = saved.lineups[0]
        assert.deepEqual(lineup.order[3], { _id: stronger._id, position: Position.LEFT_FIELD })
        assert.deepEqual(lineup.availableHitters.map(hitter => hitter._id), [weaker._id, otherPosition._id])
        assert.ok(!lineup.order.some(slot => slot._id == starter._id))
        assert.equal(playerLeagueSeasonService.getMostRecentByTeamSeason(team, season).length, 3)

    })

    it("should not drop an AI team's player when the release cost is unaffordable", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let team = createTestTeam("AI Team")
        team.userId = null
        team = teamRepository.put(team)

        let player = createTestPlayer(Position.CATCHER)
        let oldPLS = createTestPlayerLeagueSeason(player, undefined, team, league, season)

        assert.throws(
            () => service.dropPlayer(team, player, season, new Date(season.startDate)),
            /Team does not have enough diamonds to drop this player./
        )

        assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)._id, oldPLS._id)
        assert.equal(playerService.get(player._id).contract.startDate, player.contract.startDate)

    })

    it("should not allow an AI team to drop another team's player", () => {

        let league = createTestLeague()
        let season = createTestSeason()

        let team = createTestTeam("AI Team")
        team.userId = null
        team = teamRepository.put(team)
        createTestTeamLeagueSeason(team, league, season)

        let otherTeam = createTestTeam("Other AI Team")
        otherTeam.userId = null
        otherTeam = teamRepository.put(otherTeam)

        let player = createTestPlayer(Position.CATCHER)
        let oldPLS = createTestPlayerLeagueSeason(player, undefined, otherTeam, league, season)

        assert.throws(
            () => service.dropPlayer(team, player, season, new Date(season.startDate)),
            /Player is not on this team./
        )
        assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)._id, oldPLS._id)

    })

    it("should use persisted team ownership when signing a player", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let user = createTestUser()
        let team = createTestTeam("Human Team", user)
        createTestTeamLeagueSeason(team, league, season)

        let player = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        let date = new Date(season.startDate)
        let salary = playerService.getFreeAgentSalary(player.overallRating, PLAYER_LEAGUE_AVERAGE_RATING, 0)
        giveTeamDiamonds(team, salary.toString())

        // A stale team object must not override ownership.
        team.userId = null
        let assigned = service.signFreeAgent(team, player, season, date)

        assert.equal(assigned.teamId, team._id)
        assert.equal(assigned.userId, user._id)

        giveTeamDiamonds(team, playerService.getCostToDrop(playerService.get(player._id), TEST_GAMES, TEST_GAMES))
        service.dropPlayer(team, player, season, date)

        assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season).teamId, null)

    })

    it("should cancel pending buy offers when signing fills an AI team's roster", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let team = createTestTeam("AI Team")
        team.userId = null
        team = teamRepository.put(team)
        createTestTeamLeagueSeason(team, league, season)

        let sellerUser = createTestUser()
        let sellerTeam = createTestTeam("Seller", sellerUser)
        let bidPlayer = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(bidPlayer, sellerUser, sellerTeam, league, season)

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize - 1; i++) {
            createTestPlayerLeagueSeason(createTestPlayer(Position.CATCHER), undefined, team, league, season)
        }

        let freeAgent = createTestPlayer(Position.FIRST_BASE)
        createTestPlayerLeagueSeason(freeAgent, undefined, undefined, league, season)
        let date = new Date(season.startDate)
        giveTeamDiamonds(team, "100")

        let offer = service.createPrivatePlayerBuyOffer(team, sellerTeam, bidPlayer, "100", date)
        assert.equal(offer.buyerUserId, null)
        assert.equal(offer.buyerPaymentTeamId, team._id)

        service.signFreeAgent(team, freeAgent, season, date)

        let cancelled = service.get(offer._id)
        assert.equal(cancelled.status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(cancelled.settlementTransactionId, null)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id), "100")
        assert.equal(playerLeagueSeasonService.getMostRecentByTeamSeason(team, season).length, DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize)

    })

    it("should retain pending buy offers when an AI team still has roster space after signing", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let team = createTestTeam("AI Team")
        team.userId = null
        team = teamRepository.put(team)
        createTestTeamLeagueSeason(team, league, season)

        let sellerUser = createTestUser()
        let sellerTeam = createTestTeam("Seller", sellerUser)
        let bidPlayer = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(bidPlayer, sellerUser, sellerTeam, league, season)

        let freeAgent = createTestPlayer(Position.FIRST_BASE)
        createTestPlayerLeagueSeason(freeAgent, undefined, undefined, league, season)
        let date = new Date(season.startDate)
        giveTeamDiamonds(team, "100")

        let offer = service.createPrivatePlayerBuyOffer(team, sellerTeam, bidPlayer, "100", date)

        service.signFreeAgent(team, freeAgent, season, date)

        assert.equal(service.get(offer._id).status, TeamMarketOfferStatus.PENDING)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id), "100")

    })

    it("should replace a player on an AI team and charge only the release cost", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let team = createTestTeam("AI Team")
        team.userId = null
        team = teamRepository.put(team)
        let tls = createTestTeamLeagueSeason(team, league, season)
        let outgoing = createTestPlayer(Position.CATCHER)
        let incoming = createTestPlayer(Position.CATCHER)
        let oldPLS = createTestPlayerLeagueSeason(outgoing, undefined, team, league, season)
        let freeAgent = createTestPlayerLeagueSeason(incoming, undefined, undefined, league, season)
        tls.lineups[0].order[0] = { _id: outgoing._id, position: Position.CATCHER }
        teamLeagueSeasonService.put(tls)

        let date = new Date(season.startDate)
        let dropCost = BigInt(playerService.getCostToDrop(outgoing, TEST_GAMES, TEST_GAMES))
        let annualSalary = BigInt(playerService.getFreeAgentSalary(incoming.overallRating, PLAYER_LEAGUE_AVERAGE_RATING, 0))
        giveTeamDiamonds(team, dropCost.toString())

        let assigned = service.replacePlayer(team, outgoing, incoming, season, date)

        assert.equal(assigned.playerId, incoming._id)
        assert.equal(assigned.teamId, team._id)
        assert.equal(assigned.userId, null)
        assert.equal(assigned.seasonIndex, freeAgent.seasonIndex + 1)
        assert.equal(assigned.contractYear.salary, annualSalary.toString())
        assert.equal(assigned.askingPrice, null)
        assert.ok(playerLeagueSeasonService.getById(oldPLS._id).endDate)
        let released = playerLeagueSeasonService.getMostRecentByPlayerSeason(outgoing, season)
        assert.equal(released.teamId, null)
        assert.equal(released.contractYear, null)
        assert.ok(playerService.get(outgoing._id).completeContracts[0].years[0].complete)
        assert.deepEqual(playerLeagueSeasonService.getMostRecentByTeamSeason(team, season).map(pls => pls.playerId), [incoming._id])
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id), "0")
        let currentTLS = teamLeagueSeasonService.getByTeamSeason(team, season)
        assert.ok(currentTLS.lineups[0].order.some(p => p._id == incoming._id))
        assert.ok(!currentTLS.lineups[0].order.some(p => p._id == outgoing._id))

    })

    it("should replace a player on a full roster without exceeding roster capacity", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let user = createTestUser()
        let team = createTestTeam("Full Team", user)
        let tls = createTestTeamLeagueSeason(team, league, season)
        let outgoing = createTestPlayer(Position.CATCHER)
        let incoming = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(outgoing, user, team, league, season)
        createTestPlayerLeagueSeason(incoming, undefined, undefined, league, season)

        let positions = [
            Position.FIRST_BASE, Position.SECOND_BASE, Position.SHORTSTOP, Position.THIRD_BASE,
            Position.LEFT_FIELD, Position.RIGHT_FIELD, Position.CENTER_FIELD,
            Position.FIRST_BASE, Position.SECOND_BASE, Position.SHORTSTOP, Position.LEFT_FIELD, Position.RIGHT_FIELD
        ]

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.minPitchers; i++) {
            positions.push(Position.PITCHER)
        }

        for (let position of positions) {
            createTestPlayerLeagueSeason(createTestPlayer(position), user, team, league, season)
        }

        tls.lineups[0].order[0] = { _id: outgoing._id, position: Position.CATCHER }
        teamLeagueSeasonService.put(tls)
        giveTeamDiamonds(team, ethers.parseUnits("1000000000", "ether").toString())

        assert.equal(playerLeagueSeasonService.getMostRecentByTeamSeason(team, season).length, DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize)

        let assigned = service.replacePlayer(team, outgoing, incoming, season, new Date(season.startDate))
        let roster = playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)

        assert.equal(assigned.teamId, team._id)
        assert.equal(assigned.userId, user._id)
        assert.equal(roster.length, DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize)
        assert.ok(roster.some(pls => pls.playerId == incoming._id))
        assert.ok(!roster.some(pls => pls.playerId == outgoing._id))

    })

    it("should not release the outgoing player if the release cost is unaffordable", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let user = createTestUser()
        let team = createTestTeam("Replacement Team", user)
        let outgoing = createTestPlayer(Position.CATCHER)
        let incoming = createTestPlayer(Position.CATCHER)
        let original = createTestPlayerLeagueSeason(outgoing, user, team, league, season)
        let freeAgent = createTestPlayerLeagueSeason(incoming, undefined, undefined, league, season)
        let cost = BigInt(playerService.getCostToDrop(outgoing, TEST_GAMES, TEST_GAMES))
        let balance = (cost - 1n).toString()
        giveTeamDiamonds(team, balance)

        assert.throws(() => service.replacePlayer(team, outgoing, incoming, season, new Date(season.startDate)), /not have enough diamonds to replace/)

        assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(outgoing, season)._id, original._id)
        assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(incoming, season)._id, freeAgent._id)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id), balance)

    })

    it("should roll back the release and signing if replacement fails after the roster changes", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let user = createTestUser()
        let team = createTestTeam("Replacement Team", user)
        let outgoing = createTestPlayer(Position.CATCHER)
        let incoming = createTestPlayer(Position.CATCHER)
        let original = createTestPlayerLeagueSeason(outgoing, user, team, league, season)
        let freeAgent = createTestPlayerLeagueSeason(incoming, undefined, undefined, league, season)
        let balance = ethers.parseUnits("1000000000", "ether").toString()
        giveTeamDiamonds(team, balance)

        let injectedService = service["teamLeagueSeasonService"]
        let originalPut = injectedService.put

        try {
            injectedService.put = () => { throw new Error("Roster save failed.") }

            assert.throws(() => service.replacePlayer(team, outgoing, incoming, season, new Date(season.startDate)), /Roster save failed/)
        } finally {
            injectedService.put = originalPut
        }

        assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(outgoing, season)._id, original._id)
        assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(incoming, season)._id, freeAgent._id)
        assert.equal(playerService.get(outgoing._id).contract.years[0].complete, false)
        assert.equal(playerService.get(incoming._id).contract.startDate, undefined)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id), balance)

    })

    it("should reject replacing a player with a player already under contract", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let user = createTestUser()
        let team = createTestTeam("Replacement Team", user)
        let otherUser = createTestUser()
        let otherTeam = createTestTeam("Other Team", otherUser)
        let outgoing = createTestPlayer(Position.CATCHER)
        let incoming = createTestPlayer(Position.CATCHER)
        let original = createTestPlayerLeagueSeason(outgoing, user, team, league, season)
        createTestPlayerLeagueSeason(incoming, otherUser, otherTeam, league, season)

        assert.throws(() => service.replacePlayer(team, outgoing, incoming, season, new Date(season.startDate)), /not an available free agent/)
        assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(outgoing, season)._id, original._id)
        assert.throws(() => service.replacePlayer(otherTeam, outgoing, incoming, season, new Date(season.startDate)), /not on this team/)

    })

    it("should reject a replacement that leaves a required roster position unfilled", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let user = createTestUser()
        let team = createTestTeam("Replacement Team", user)
        let outgoing = createTestPlayer(Position.CATCHER)
        let incoming = createTestPlayer(Position.PITCHER)
        let original = createTestPlayerLeagueSeason(outgoing, user, team, league, season)
        let freeAgent = createTestPlayerLeagueSeason(incoming, undefined, undefined, league, season)

        assert.throws(() => service.replacePlayer(team, outgoing, incoming, season, new Date(season.startDate)), /required roster positions unfilled/)
        assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(outgoing, season)._id, original._id)
        assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(incoming, season)._id, freeAgent._id)

    })

    it("should create and settle an offer between AI teams using the shared methods", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let seller = createTestTeam("AI Seller")
        seller.userId = null
        seller = teamRepository.put(seller)
        let buyer = createTestTeam("AI Buyer")
        buyer.userId = null
        buyer = teamRepository.put(buyer)
        let otherBuyer = createTestTeam("Other AI Buyer")
        otherBuyer.userId = null
        otherBuyer = teamRepository.put(otherBuyer)

        createTestTeamLeagueSeason(buyer, league, season)
        createTestTeamLeagueSeason(otherBuyer, league, season)
        let player = createTestPlayer(Position.CATCHER)
        let original = createTestPlayerLeagueSeason(player, undefined, seller, league, season)
        let contract = playerService.get(player._id).contract
        let date = new Date(season.startDate)
        giveTeamDiamonds(buyer, "1000")
        giveTeamDiamonds(otherBuyer, "1000")

        let offer = service.createPrivatePlayerBuyOffer(buyer, seller, player, "200", date)
        let competingOffer = service.createPrivatePlayerBuyOffer(otherBuyer, seller, player, "100", date)

        assert.equal(offer.buyerUserId, null)
        assert.equal(offer.sellerUserId, null)
        assert.equal(offer.buyerPaymentTeamId, buyer._id)
        assert.equal(offer.sellerPaymentTeamId, seller._id)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyer._id), "1000")

        assert.throws(() => service.createPrivatePlayerBuyOffer(buyer, seller, player, "300", date), /Buyer already has a pending offer/)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyer._id), "1000")

        assert.throws(() => service.acceptAndProcessTeamMarketOffer(otherBuyer, offer, date), /Not authorized./)

        let accepted = service.acceptAndProcessTeamMarketOffer(seller, offer, date)
        let current = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        assert.equal(accepted.status, TeamMarketOfferStatus.PROCESSED)
        assert.equal(current.teamId, buyer._id)
        assert.equal(current.userId, null)
        assert.deepEqual(current.contractYear, original.contractYear)
        assert.deepEqual(playerService.get(player._id).contract, contract)
        assert.equal(service.get(competingOffer._id).status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, seller._id), "200")
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyer._id), "800")
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, otherBuyer._id), "1000")
        assert.equal(playerLeagueSeasonService.getMostRecentByTeamSeason(seller, season).length, 0)

    })

    it("should not permit one AI team to sell another AI team's player", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let seller = createTestTeam("AI Seller")
        seller.userId = null
        seller = teamRepository.put(seller)
        let wrongSeller = createTestTeam("Other AI Seller")
        wrongSeller.userId = null
        wrongSeller = teamRepository.put(wrongSeller)
        let buyer = createTestTeam("Buyer")

        let player = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(player, undefined, seller, league, season)
        createTestTeamLeagueSeason(buyer, league, season)
        giveTeamDiamonds(buyer, "1000")

        assert.throws(
            () => service.createPrivatePlayerBuyOffer(buyer, wrongSeller, player, "100", new Date(season.startDate)),
            /Player is not owned by the seller./
        )
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyer._id), "1000")

    })

    it("should allow a human player to buy a player from an AI team", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let seller = createTestTeam("AI Seller")
        seller.userId = null
        seller = teamRepository.put(seller)
        let buyerUser = createTestUser()
        let buyer = createTestTeam("Human Buyer", buyerUser)
        createTestTeamLeagueSeason(buyer, league, season)
        let player = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(player, undefined, seller, league, season)
        giveTeamDiamonds(buyer, "1000")

        let offer = service.createPlayerBuyOffer(buyerUser, player, "100")
        assert.equal(offer.sellerUserId, null)
        assert.equal(offer.buyerUserId, buyerUser._id)

        service.acceptAndProcessTeamMarketOffer(seller, offer, new Date(season.startDate))

        let current = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        assert.equal(current.teamId, buyer._id)
        assert.equal(current.userId, buyerUser._id)

    })

    it("should allow a human seller to accept an AI team's highest bid", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let sellerUser = createTestUser()
        let seller = createTestTeam("Human Seller", sellerUser)
        let buyer = createTestTeam("AI Buyer")
        buyer.userId = null
        buyer = teamRepository.put(buyer)
        let otherBuyer = createTestTeam("Human Buyer")

        createTestTeamLeagueSeason(buyer, league, season)
        createTestTeamLeagueSeason(otherBuyer, league, season)
        let player = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(player, sellerUser, seller, league, season)
        giveTeamDiamonds(buyer, "1000")
        giveTeamDiamonds(otherBuyer, "1000")
        let date = new Date(season.startDate)

        let lowerBid = service.createPrivatePlayerBuyOffer(otherBuyer, seller, player, "100", date)
        let higherBid = service.createPrivatePlayerBuyOffer(buyer, seller, player, "200", date)

        let accepted = service.acceptHighestPlayerBuyOffer(sellerUser, player, lowerBid, date)
        assert.equal(accepted._id, higherBid._id)
        assert.equal(service.get(lowerBid._id).status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season).teamId, buyer._id)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, otherBuyer._id), "1000")

    })

    it("should cancel an AI team's offer when the player is released", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let seller = createTestTeam("AI Seller")
        seller.userId = null
        seller = teamRepository.put(seller)
        let buyer = createTestTeam("AI Buyer")
        buyer.userId = null
        buyer = teamRepository.put(buyer)
        let player = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(player, undefined, seller, league, season)
        createTestTeamLeagueSeason(buyer, league, season)
        giveTeamDiamonds(buyer, "1000")
        giveTeamDiamonds(seller, playerService.getCostToDrop(player, TEST_GAMES, TEST_GAMES))
        let date = new Date(season.startDate)

        let offer = service.createPrivatePlayerBuyOffer(buyer, seller, player, "100", date)
        service.dropPlayer(seller, player, season, date)

        assert.equal(service.get(offer._id).status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyer._id), "1000")

    })

    it("should expire private buy offers after seven simulation days without moving diamonds", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let seller = createTestUser()
        let buyer = createTestUser()
        let sellerTeam = createTestTeam("Seller", seller)
        let buyerTeam = createTestTeam("Buyer", buyer)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let player = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(player, seller, sellerTeam, league, season)
        let laterPlayer = createTestPlayer(Position.FIRST_BASE)
        createTestPlayerLeagueSeason(laterPlayer, seller, sellerTeam, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let date = new Date(season.startDate)
        let expires = dayjs(date).add(7, "day").toDate()
        let first = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "100", date)
        let later = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, laterPlayer, "200", dayjs(date).add(1, "day").toDate())
        let listing = service.createPlayerSaleListing(seller, player, "300")

        assert.equal(first.expires, expires.toISOString())
        assert.equal(listing.expires, null)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id), "1000")
        assert.equal(service.cancelExpiredMarketOffers(new Date(expires.getTime() - 1)).length, 0)
        assert.throws(() => service.acceptAndProcessTeamMarketOffer(sellerTeam, first, expires), /offer has expired/)

        let cancelled = service.cancelExpiredMarketOffers(expires)

        assert.deepEqual(cancelled.map(offer => offer._id), [first._id])
        assert.equal(service.get(first._id).status, TeamMarketOfferStatus.CANCELLED)
        assert.equal(service.get(first._id).settlementTransactionId, null)
        assert.equal(service.get(later._id).status, TeamMarketOfferStatus.PENDING)
        assert.equal(service.get(listing._id).status, TeamMarketOfferStatus.PENDING)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id), "1000")
        assert.equal(service.cancelExpiredMarketOffers(expires).length, 0)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id), "1000")

        service.cleanUpCancelledMarketOffers()

        assert.equal(service.get(first._id), undefined)
        assert.equal(service.get(later._id).status, TeamMarketOfferStatus.PENDING)
        assert.equal(service.get(listing._id).status, TeamMarketOfferStatus.PENDING)
        assert.equal(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id), "1000")

    })

    it("should preserve completed offers and delete cancelled offers", () => {

        let league = createTestLeague()
        let season = createTestSeason()
        let seller = createTestUser()
        let buyer = createTestUser()
        let sellerTeam = createTestTeam("Seller", seller)
        let buyerTeam = createTestTeam("Buyer", buyer)
        createTestTeamLeagueSeason(buyerTeam, league, season)
        let player = createTestPlayer(Position.CATCHER)
        createTestPlayerLeagueSeason(player, seller, sellerTeam, league, season)
        giveTeamDiamonds(buyerTeam, "1000")

        let date = new Date(season.startDate)
        let offer = service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "100", date)
        let completed = service.acceptAndProcessTeamMarketOffer(sellerTeam, offer, date)
        let unsettled = service.put({
            ...completed,
            _id: uuidv4(),
            status: TeamMarketOfferStatus.CANCELLED,
            settlementTransactionId: null
        })

        service.cancelExpiredMarketOffers(dayjs(date).add(8, "day").toDate())
        service.cleanUpCancelledMarketOffers()

        assert.equal(service.get(completed._id).status, TeamMarketOfferStatus.PROCESSED)
        assert.equal(service.get(unsettled._id), undefined)

    })

    function createTestUser(): User {

        return userRepository.put({
            _id: uuidv4(),
            address: null,
            discordId: null,
            discordAccessToken: null,
            discordRefreshToken: null,
            discordProfile: { global_name: "Test User" },
            lastUpdated: null,
            dateCreated: null
        })
    }

    function createTestLeague(): League {

        return leagueRepository.put({
            _id: uuidv4(),
            name: "Test League",
            rank: 1,
            baseDiamondReward: null,
            pitchEnvironmentTarget: null,
            lastUpdated: null,
            dateCreated: null
        })
    }

    function createTestSeason(): Season {

        simulationDate = new Date(2030, 0, ++seasonIndex)

        return seasonRepository.put({
            _id: uuidv4(),
            startDate: simulationDate.toISOString(),
            endDate: new Date(2030, 0, seasonIndex + TEST_GAMES - 1).toISOString(),
            isComplete: false,
            isInitialized: true,
            promotionRelegationLog: null,
            lastUpdated: null,
            dateCreated: null
        })
    }

    function createTestTeam(name:string, user?:User): Team {

        let teamUser = user ?? createTestUser()

        return teamRepository.put({
            _id: uuidv4(),
            name: name,
            userId: teamUser._id,
            abbrev: null,
            mintKey: null,
            longTermRating: { rating: 1500, ratingDeviation: 350, volatility: 0.06 },
            seasonRating: { rating: 1500, ratingDeviation: 350, volatility: 0.06 },
            developmentStrategy: { budgetPercent: 25 },
            colors: { color1: "#000000", color2: "#ffffff" },
            lastGamePlayed: null,
            lastUpdated: null,
            dateCreated: null
        })
    }

    function createTestPlayer(primaryPosition:Position): Player {

        let player:Player = {
            _id: uuidv4(),
            transactionHash: null,
            firstName: "Bob",
            lastName: "Smith",
            zodiacSign: "ZOD",
            age: 18,
            stamina: 1,
            maxPitchCount: DEFAULT_MAX_PITCH_COUNT,
            primaryPosition: primaryPosition,
            overallRating: 60,
            isRetired: false,
            personalityType: PersonalityType.ENFJ,
            pitchingProfile: {
                controlDelta: .02,
                movementDelta: .16,
                pitches: [PitchType.FF],
                powerDelta: -.02,
                vsSameHandDelta: -.02,
                contactProfile: { groundball: 20, flyBall: 60, lineDrive: 20 }
            },
            hittingProfile: {
                contactDelta: -.02,
                gapPowerDelta: -.16,
                homerunPowerDelta: -.02,
                plateDisciplineDelta: -.02,
                defenseDelta: .05,
                speedDelta: -.16,
                vsSameHandDelta: .32999999999999974,
                stealsDelta: 0,
                armDelta: 0,
                contactProfile: { groundball: 20, flyBall: 60, lineDrive: 20 }
            },
            throws: Handedness.R,
            hits: Handedness.L,
            tokenId: null,
            ownerId: null,
            careerStats: null,
            contract: null,
            completeContracts: [],
            coverImageCid: null,
            hittingRatings: {},
            pitchRatings: { pitches: [PitchType.FF] },
            potentialOverallRating: 75,
            potentialHittingRatings: {},
            potentialPitchRatings: { pitches: [PitchType.FF] },
            percentileRatings: null,
            totalExperience: "0",
            lastGamePitched: null,
            lastGamePlayed: null,
            lastTeamChange: null,
            lastUpdated: null,
            dateCreated: null,
            get fullName() { return `${this.firstName} ${this.lastName}` },
            get displayName() { return `${this.firstName.substring(0, 1).toUpperCase()}. ${this.lastName}` }
        }

        player.hittingRatings = playerService.calculateHittingRatings(player, player.overallRating)
        player.pitchRatings = playerService.calculatePitchRatings(player, player.overallRating)
        player.potentialHittingRatings = playerService.calculateHittingRatings(player, player.potentialOverallRating)
        player.potentialPitchRatings = playerService.calculatePitchRatings(player, player.potentialOverallRating)

        return playerService.put(player)

    }

    function createTestPlayerLeagueSeason(player:Player, user:User | undefined, team:Team | undefined, league:League, season:Season): PlayerLeagueSeason {

        if (user && !team) {
            team = teamRepository.getByUser(user)[0] ?? createTestTeam("Contract Team", user)
        }
        if (team) {
            createTestTeamLeagueSeason(team, league, season)
            player.contract = {
                startDate: season.startDate.slice(0, 10),
                isRookie: false,
                years: [{
                    startDate: season.startDate.slice(0, 10),
                    endDate: season.endDate.slice(0, 10),
                    complete: false,
                    isArbitration: false,
                    isPreArbitration: false,
                    salary: TEST_CONTRACT_SALARY
                }]
            }
        } else {
            playerService.createFreeAgentContract(player, 100, 0, 1)
        }
        playerService.put(player)

        return playerLeagueSeasonService.put({
            _id: uuidv4(),
            playerId: player._id,
            teamId: team?._id ?? null,
            leagueId: team ? league._id : null,
            seasonId: season._id,
            userId: user?._id ?? null,
            seasonIndex: 1,
            contractYear: team ? player.contract.years[0] : null,
            askingPrice: team ? null : Number(BigInt(player.contract.years[0].salary)) / 1e18,
            primaryPosition: player.primaryPosition,
            overallRating: player.overallRating,
            ratingHistory: playerLeagueSeasonService.createRatingHistory(player, 1),
            pitchRatings: player.pitchRatings,
            hittingRatings: player.hittingRatings,
            potentialOverallRating: player.potentialOverallRating,
            potentialPitchRatings: player.potentialPitchRatings,
            potentialHittingRatings: player.potentialHittingRatings,
            percentileRatings: null,
            age: player.age,
            startDate: new Date(season.startDate).toISOString(),
            endDate: null,
            seasonStats: {
                //@ts-ignore
                hitting: statService.mergeHitResultsToStatLine({}, {}),
                //@ts-ignore
                pitching: statService.mergePitchResultsToStatLine({}, {})
            },
            stats: {
                //@ts-ignore
                hitting: statService.mergeHitResultsToStatLine({}, {}),
                //@ts-ignore
                pitching: statService.mergePitchResultsToStatLine({}, {})
            },
            lastUpdated: null,
            dateCreated: null
        })

    }

    function createTestTeamLeagueSeason(team:Team, league:League, season:Season): TeamLeagueSeason {

        let existing = teamLeagueSeasonService.getByTeamSeason(team, season)
        if (existing) return existing

        let finance = financeService.getDefaultFinanceSeason(TEST_GAMES)
        // These transaction fixtures have no city or stadium. Supply a revenue projection independently of cash.
        let revenue = ethers.parseUnits("1000000000", "ether").toString()
        finance.revenue.projectedTotal.total = revenue
        finance.revenue.projectedRemaining.total = revenue
        finance.profit.projectedTotal.total = revenue
        finance.profit.projectedRemaining.total = revenue

        return teamLeagueSeasonService.put({
            _id: uuidv4(),
            teamId: team._id,
            leagueId: league._id,
            seasonId: season._id,
            cityId: null,
            stadiumId: null,
            logoId: null,
            financeSeason: finance,
            longTermRating: team.longTermRating,
            seasonRating: team.seasonRating,
            overallRecord: {
                wins: 0,
                losses: 0,
                gamesBehind: 0,
                resultLast10: [],
                rank: 0,
                runsAgainst: 0,
                runsScored: 0,
                winPercent: 0
            },
            lineups: [{
                order: [{},{},{},{},{},{},{},{},{ position: Position.PITCHER }],
                rotation: [{},{},{},{},{}],
                availablePitchers: [],
                availableHitters: [],
                valid: false
            }],
            hasValidLineup: false,
            fanInterestShortTerm: .5,
            fanInterestLongTerm: .5,
            lastUpdated: null,
            dateCreated: null
        })

    }


    function giveTeamDiamonds(team:Team, amount:string): void {

        offchainEventService.createTeamMintEvent(
            team._id,
            amount,
            {
                type: "test"
            } as any,
            uuidv4()
        )

    }

    afterEach(() => {
        schemaService.close()
    })

})