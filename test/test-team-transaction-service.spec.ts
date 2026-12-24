import assert from "node:assert/strict"
import { Team, League, Season, Player, PlayerLeagueSeason, TeamLeagueSeason, User, TeamMarketOffer } from "../src/repository/dtos.js"
import { UserRepository } from "../src/repository/user-repository.js"
import { FinanceService } from "../src/service/finance-service.js"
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


import { ContractType, DEFAULT_MAX_PITCH_COUNT, DEFAULT_ROSTER_CONSTRAINTS, PersonalityType, TeamMarketOfferStatus } from "../src/service/enums.js"
import { Handedness, PitchType, Position } from "baseball-sim-engine"
import { PitchingRoleType } from "baseball-sim-engine"

const TEST_CONTRACT_SALARY = "1000000000000000000"
const TEST_GAMES = 6

describe("TeamTransactionService", () => {
    let seasonIndex = 0
    let service:TeamTransactionService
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
        playerService = container.get(PlayerService)
        playerLeagueSeasonService = container.get(PlayerLeagueSeasonService)
        teamLeagueSeasonService = container.get(TeamLeagueSeasonService)
        offchainEventService = container.get(OffchainEventService)

        teamRepository = container.get("TeamRepository")
        leagueRepository = container.get("LeagueRepository")
        seasonRepository = container.get("SeasonRepository")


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
            () => service.signFreeAgent(user, player, team, new Date(season.startDate), uuidv4()),
            /Player is not a free agent./
        )

    })

    it("should not sign a player for the wrong user", () => {

        let owner:User = createTestUser()
        let wrongUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Signing Team", owner)
        createTestTeamLeagueSeason(team, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        createTestTeamLeagueSeason(team, league, season)
        giveTeamDiamonds(team, "1000000")

        assert.throws(
            () => service.signFreeAgent(wrongUser, player, team, new Date(season.startDate), uuidv4()),
            /Not authorized./
        )

    })

    it("should not sign a player when the team does not have enough diamonds", () => {

        let user:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Poor Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        createTestTeamLeagueSeason(team, league, season)

        assert.throws(
            () => service.signFreeAgent(user, player, team, new Date(season.startDate), uuidv4()),
            /Team does not have enough diamonds to sign this player./
        )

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
            () => service.signFreeAgent(user, player, team, new Date(season.startDate), uuidv4()),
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

        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)
        createTestTeamLeagueSeason(team, league, season)
        giveTeamDiamonds(team, "1000000000000000000000000000")

        service.signFreeAgent(user, player, team, new Date(season.startDate), uuidv4())

        let fetchedPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        let tls:TeamLeagueSeason = teamLeagueSeasonService.getByTeamSeason(team, season)
        let balance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)

        assert.equal(fetchedPls.userId, user._id)
        assert.equal(fetchedPls.teamId, team._id)
        assert.equal(tls.lineups[0].order.some(p => p._id == player._id), true)
        assert.equal(BigInt(balance) < BigInt("1000000000000000000000000000"), true)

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

        service.signFreeAgent(user, player, team, new Date(season.startDate), uuidv4())

        let fetchedPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        let fetchedTLS:TeamLeagueSeason = teamLeagueSeasonService.getByTeamSeason(team, season)
        let balance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)

        assert.equal(fetchedPls.userId, user._id)
        assert.equal(fetchedPls.teamId, team._id)
        assert.equal(fetchedTLS.lineups[0].order.some(p => p._id == player._id), false)
        assert.equal(fetchedTLS.lineups[0].availableHitters.some(p => p._id == player._id), true)
        assert.equal(BigInt(balance) < BigInt("1000000000000000000000000000"), true)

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

        service.dropPlayer(user, player, new Date(season.startDate))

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

        service.acceptAndProcessTeamMarketOffer(sellerUser, offer, new Date(season.startDate))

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

        assert.equal(fetchedSellerTLS.lineups[0].availableHitters.some(p => p._id == player._id), false)

    })


        
    it("should not drop a player that is not owned", () => {

        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let player:Player = createTestPlayer(Position.CATCHER)
        let user:User = createTestUser()

        createTestPlayerLeagueSeason(player, undefined, undefined, league, season)

        assert.throws(
            () => service.dropPlayer(user, player, new Date(season.startDate)),
            /Player is not owned./
        )

    })


    it("should not drop a player for the wrong user", () => {

        let owner:User = createTestUser()
        let wrongUser:User = createTestUser()
        let league:League = createTestLeague()
        let season:Season = createTestSeason()
        let team:Team = createTestTeam("Drop Team", owner)
        createTestTeamLeagueSeason(team, league, season)
        let player:Player = createTestPlayer(Position.CATCHER)

        createTestPlayerLeagueSeason(player, owner, team, league, season)
        createTestTeamLeagueSeason(team, league, season)
        giveTeamDiamonds(team, "1000000000000000000000000")

        assert.throws(
            () => service.dropPlayer(wrongUser, player, new Date(season.startDate)),
            /Not authorized./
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
            () => service.dropPlayer(user, player, new Date(season.startDate)),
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

        service.dropPlayer(user, player, new Date(season.startDate))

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

        service.dropPlayer(user, player, new Date(season.startDate))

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

        let escrowedBuyerBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(escrowedBuyerBalance, "900")

        service.dropPlayer(user, player, new Date(season.startDate))

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let refundedBuyerBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)
        let currentPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.ok(fetchedOffer.settlementTransactionId)
        assert.equal(refundedBuyerBalance, "1000")

        assert.notEqual(currentPls._id, originalPls._id)
        assert.equal(currentPls.userId, null)
        assert.equal(currentPls.teamId, null)

    })





    it("should fill and validate a team with a full lineup and rotation but no bullpen", () => {

        let user: User = createTestUser()
        let league: League = createTestLeague()
        let season: Season = createTestSeason()
        let team: Team = createTestTeam("Missing Bullpen Team", user)
        createTestTeamLeagueSeason(team, league, season)
        let tls: TeamLeagueSeason = createTestTeamLeagueSeason(team, league, season)

        let roster: PlayerLeagueSeason[] = []

        let positions = [
            Position.CATCHER,
            Position.FIRST_BASE,
            Position.SECOND_BASE,
            Position.SHORTSTOP,
            Position.THIRD_BASE,
            Position.LEFT_FIELD,
            Position.RIGHT_FIELD,
            Position.CENTER_FIELD,
        ]

        for (let i = 0; i < positions.length; i++) {
            let player: Player = createTestPlayer(positions[i])
            let pls: PlayerLeagueSeason = createTestPlayerLeagueSeason(player, user, team, league, season)

            pls.player = player
            roster.push(pls)

            tls.lineups[0].order[i] = {
                _id: player._id,
                position: positions[i]
            } as any
        }

        tls.lineups[0].order[8] = {
            position: Position.PITCHER
        } as any

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.minRotationPitchers; i++) {
            let player: Player = createTestPlayer(Position.PITCHER)
            let pls: PlayerLeagueSeason = createTestPlayerLeagueSeason(player, user, team, league, season)

            pls.player = player
            roster.push(pls)

            tls.lineups[0].rotation[i] = {
                _id: player._id
            } as any
        }

        tls.lineups[0].availablePitchers = []

        tls.lineups[0].valid = false
        tls.hasValidLineup = false


        teamLeagueSeasonService.put(tls)

        service.fillAndValidateRoster(user, team, tls, roster, season, new Date(season.startDate), true)

        let finalTLS: TeamLeagueSeason = teamLeagueSeasonService.getByTeamSeason(team, season)
        let finalPLSS: PlayerLeagueSeason[] = playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)

        assert.equal(finalPLSS.length, DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize)
        assert.equal(finalPLSS.filter(pls => pls.primaryPosition == Position.PITCHER).length, DEFAULT_ROSTER_CONSTRAINTS.minPitchers)
        assert.equal(finalPLSS.filter(pls => pls.primaryPosition != Position.PITCHER).length, 13)

        assert.equal(finalPLSS.filter(pls => [
            Position.FIRST_BASE,
            Position.SECOND_BASE,
            Position.SHORTSTOP,
            Position.THIRD_BASE
        ].includes(pls.primaryPosition)).length, 7)

        assert.equal(finalPLSS.filter(pls => [
            Position.LEFT_FIELD,
            Position.RIGHT_FIELD,
            Position.CENTER_FIELD
        ].includes(pls.primaryPosition)).length, 5)

        assert.equal(finalTLS.hasValidLineup, true)
        assert.equal(finalTLS.lineups[0].valid, true)

        assert.equal(finalTLS.lineups[0].order.filter(p => p._id != undefined).length, 8)
        assert.equal(finalTLS.lineups[0].order.filter(p => p._id == undefined && p.position == Position.PITCHER).length, 1)
        assert.equal(finalTLS.lineups[0].rotation.filter(p => p._id != undefined).length, DEFAULT_ROSTER_CONSTRAINTS.minRotationPitchers)

        assert.equal(finalTLS.lineups[0].availablePitchers.length, DEFAULT_ROSTER_CONSTRAINTS.minBullpenPitchers)
        assert.equal(finalTLS.lineups[0].availablePitchers.filter(p => p.role == PitchingRoleType.CLOSER).length, DEFAULT_ROSTER_CONSTRAINTS.minClosers)
        assert.equal(finalTLS.lineups[0].availablePitchers.filter(p => p.role == PitchingRoleType.SETUP).length, DEFAULT_ROSTER_CONSTRAINTS.minSetupRelievers)
        assert.equal(finalTLS.lineups[0].availablePitchers.filter(p => p.role == PitchingRoleType.MIDDLE).length, DEFAULT_ROSTER_CONSTRAINTS.minMiddleRelievers)
        assert.equal(finalTLS.lineups[0].availablePitchers.filter(p => p.role == PitchingRoleType.LONG).length, DEFAULT_ROSTER_CONSTRAINTS.minLongRelievers)
        assert.equal(finalTLS.lineups[0].availablePitchers.filter(p => p.role == PitchingRoleType.MOP_UP).length, DEFAULT_ROSTER_CONSTRAINTS.minMopUpRelievers)
        assert.equal(finalTLS.lineups[0].availablePitchers.every(p => p.priority != undefined && p.priority > 0), true)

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
            () => service.signFreeAgent(user, player, team, new Date(season.startDate), uuidv4()),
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

    it("should not create a private player buy offer with zero diamonds", () => {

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

        assert.throws(
            () => service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "0"),
            /Diamond amount must be greater than zero./
        )

    })

    it("should not create a private player buy offer with negative diamonds", () => {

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

        assert.throws(
            () => service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "-1"),
            /Diamond amount must be greater than zero./
        )

    })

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

    it("should not create a private player buy offer when the buyer does not have enough diamonds", () => {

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

        assert.throws(
            () => service.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "100"),
            /Buyer does not have enough diamonds./        )

    })

    it("should create a private player buy offer and escrow buyer diamonds", () => {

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
        assert.equal(fetched.salePlayerId, player._id)
        assert.equal(fetched.diamondAmount, "100")
        assert.equal(fetched.status, TeamMarketOfferStatus.PENDING)
        assert.ok(fetched.escrowTransactionId)
        assert.equal(BigInt(endingBalance), BigInt(startingBalance) - BigInt("100"))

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
            () => service.acceptAndProcessTeamMarketOffer(sellerUser, offer, new Date(season.startDate)),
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
            sellerPaymentTeamId: sellerTeam._id,
            salePlayerId: player._id,
            diamondAmount: "100",
            status: TeamMarketOfferStatus.CANCELLED,
            escrowTransactionId: uuidv4(),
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

    it("should cancel a private player buy offer and refund escrowed diamonds", () => {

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

        let escrowedBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(escrowedBalance, "900")

        service.cancelTeamMarketOffer(offer)

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let refundedBalance = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.ok(fetchedOffer.settlementTransactionId)
        assert.equal(refundedBalance, "1000")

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
            sellerPaymentTeamId: sellerTeam._id,
            salePlayerId: player._id,
            diamondAmount: "100",
            status: TeamMarketOfferStatus.CANCELLED,
            escrowTransactionId: uuidv4(),
            expires: null,
            settlementTransactionId: null,
            lastUpdated: null,
            dateCreated: null
        }

        service.put(offer)

        assert.throws(
            () => service.acceptAndProcessTeamMarketOffer(sellerUser, offer, new Date()),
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
            () => service.acceptAndProcessTeamMarketOffer(wrongUser, offer, new Date(season.startDate)),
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
            () => service.acceptAndProcessTeamMarketOffer(sellerUser, listing, new Date(season.startDate)),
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

        service.acceptAndProcessTeamMarketOffer(sellerUser, offer, new Date(season.startDate))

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

    it("should create a player sale listing without buyer escrow", () => {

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
        assert.equal(fetchedListing.escrowTransactionId, null)
        assert.equal(fetchedListing.sellerUserId, sellerUser._id)
        assert.equal(fetchedListing.sellerPaymentTeamId, sellerTeam._id)
        assert.equal(fetchedListing.salePlayerId, player._id)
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

    it("should cancel a player sale listing without refunding escrow", () => {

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
        assert.ok(fetchedListing.settlementTransactionId)
        assert.equal(fetchedListing.escrowTransactionId, null)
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
        assert.ok(fetchedListing.settlementTransactionId)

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
        assert.equal(buyerBalance, "900")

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
        assert.equal(buyerBalance, "800")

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

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let buyerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(fetchedOffer.buyerUserId, buyerUser._id)
        assert.equal(fetchedOffer.sellerUserId, sellerUser._id)
        assert.equal(fetchedOffer.buyerPaymentTeamId, buyerTeam._id)
        assert.equal(fetchedOffer.sellerPaymentTeamId, sellerTeam._id)
        assert.equal(fetchedOffer.salePlayerId, player._id)
        assert.equal(fetchedOffer.diamondAmount, "100")
        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.PENDING)
        assert.ok(fetchedOffer.escrowTransactionId)
        assert.equal(buyerBalance, "900")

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


    it("should cancel a player buy offer for the buyer and refund escrowed diamonds", () => {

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

        let escrowedBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(escrowedBalance, "900")

        service.cancelPlayerBuyOffer(buyerUser, offer)

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let refundedBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.ok(fetchedOffer.settlementTransactionId)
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
        assert.equal(buyerBalance, "900")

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
            sellerPaymentTeamId: sellerTeam._id,
            salePlayerId: player._id,
            diamondAmount: "100",
            status: TeamMarketOfferStatus.PENDING,
            escrowTransactionId: uuidv4(),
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

        offer.salePlayerId = player._id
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
        assert.equal(buyerBalance, "900")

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
        assert.ok(fetchedOffer.settlementTransactionId)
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
        assert.ok(fetchedFirstOffer.settlementTransactionId)
        assert.ok(fetchedSecondOffer.settlementTransactionId)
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

        let escrowedBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        service.signFreeAgent(buyerUser, freeAgent, buyerTeam, new Date(season.startDate), uuidv4())

        let fetchedOffer:TeamMarketOffer = service.get(offer._id)
        let currentFreeAgentPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(freeAgent, season)
        let refundedBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(currentFreeAgentPls.userId, buyerUser._id)
        assert.equal(fetchedOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.ok(fetchedOffer.settlementTransactionId)

        assert.equal(
            BigInt(refundedBalance),
            BigInt(escrowedBalance) -
            BigInt(currentFreeAgentPls.contractYear.salary) +
            BigInt("100")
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

        service.signFreeAgent(buyerUser, freeAgent, buyerTeam, new Date(season.startDate), uuidv4())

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

        service.acceptAndProcessTeamMarketOffer(sellerUser, acceptedOffer, new Date(season.startDate))

        let fetchedAcceptedOffer:TeamMarketOffer = service.get(acceptedOffer._id)
        let fetchedOtherOffer:TeamMarketOffer = service.get(otherOffer._id)
        let currentAcceptedPls:PlayerLeagueSeason = playerLeagueSeasonService.getMostRecentByPlayerSeason(acceptedPlayer, season)
        let buyerBalance:string = offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)

        assert.equal(fetchedAcceptedOffer.status, TeamMarketOfferStatus.PROCESSED)
        assert.ok(fetchedAcceptedOffer.settlementTransactionId)

        assert.equal(fetchedOtherOffer.status, TeamMarketOfferStatus.CANCELLED)
        assert.ok(fetchedOtherOffer.settlementTransactionId)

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

        service.acceptAndProcessTeamMarketOffer(sellerUser, acceptedOffer, new Date(season.startDate))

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
        assert.ok(fetchedOffer.settlementTransactionId)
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
        service.signFreeAgent(user, player, team, date, uuidv4())
        let current = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        assert.equal(current.teamId, team._id)
        assert.equal(current.userId, user._id)
        assert.equal(current.seasonIndex, original.seasonIndex + 1)
        assert.equal(current.askingPrice, null)
        assert.equal(current.contractYear.salary, quote)
        assert.equal(BigInt(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)), startingBalance - BigInt(quote))
        assert.equal(playerService.get(player._id).contract.years[0].salary, quote)
        assert.equal(playerLeagueSeasonService.getById(original._id).contractYear, null)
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
        service.acceptAndProcessTeamMarketOffer(seller, offer, new Date(season.startDate))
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
        service.dropPlayer(user, player, new Date(season.startDate))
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

        return seasonRepository.put({
            _id: uuidv4(),
            startDate: new Date(2030, 0, ++seasonIndex).toISOString(),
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
            developmentStrategy: { budgetPercent: 50 },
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
            pitchRatings: player.pitchRatings,
            hittingRatings: player.hittingRatings,
            potentialOverallRating: player.potentialOverallRating,
            potentialPitchRatings: player.potentialPitchRatings,
            potentialHittingRatings: player.potentialHittingRatings,
            percentileRatings: null,
            age: player.age,
            startDate: new Date(season.startDate).toISOString(),
            endDate: null,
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

        return teamLeagueSeasonService.put({
            _id: uuidv4(),
            teamId: team._id,
            leagueId: league._id,
            seasonId: season._id,
            cityId: null,
            stadiumId: null,
            logoId: null,
            financeSeason: financeService.getDefaultFinanceSeason(TEST_GAMES),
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