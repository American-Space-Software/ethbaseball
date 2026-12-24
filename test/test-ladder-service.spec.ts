import assert from "node:assert/strict"
import { Season, Universe, League, TeamLeagueSeason, PlayerLeagueSeason, Player, Team, Game, TeamMarketOffer } from "../src/repository/dtos.js"

import { getContainer } from "./inversify.config.js"
import { SchemaService } from "../src/service/data/schema-service.js"
import { LadderService } from "../src/service/ladder-service.js"
import { UniverseService } from "../src/service/universe-service.js"
import { SeasonService } from "../src/service/data/season-service.js"
import { LeagueService } from "../src/service/data/league-service.js"
import { TeamLeagueSeasonService } from "../src/service/data/team-league-season-service.js"
import { PlayerLeagueSeasonService } from "../src/service/data/player-league-season-service.js"
import { v4 as uuidv4 } from "uuid"
import dayjs from "dayjs"
import { ContractType, DEFAULT_MAX_PITCH_COUNT, PLAYER_RETIREMENT_AGE, PLAYER_LEAGUE_AVERAGE_RATING, TeamMarketOfferStatus } from "../src/service/enums.js"
import { PitchingRoleType, Position } from "baseball-sim-engine"
import { TeamService } from "../src/service/data/team-service.js"
import { PlayerService } from "../src/service/data/player-service.js"
import { OffchainEventService } from "../src/service/data/offchain-event-service.js"
import { ethers } from "ethers"
import { TeamTransactionService } from "../src/service/data/team-transaction-service.js"
import { UserRepository } from "../src/repository/user-repository.js"

describe("LadderService", () => {

    let service: LadderService
    let universeService: UniverseService
    let seasonService: SeasonService
    let leagueService: LeagueService
    let teamLeagueSeasonService: TeamLeagueSeasonService
    let playerLeagueSeasonService: PlayerLeagueSeasonService
    let schemaService: SchemaService

    let teamService:TeamService
    let playerService:PlayerService
    let teamTransactionService:TeamTransactionService
    let userRepository:UserRepository
    let releasedOffers:TeamMarketOffer[] = []
    let retainedOffers:TeamMarketOffer[] = []
    let offerBuyerTeamId:string
    let buyerBalanceBeforeOffers:bigint
    let expiringPlayerId:string
    let retiringPlayerId:string
    let arbitrationPlayerId:string
    let preArbitrationPlayerId:string
    let freeAgentId:string
    let offchainEventService:OffchainEventService
    let universe: Universe
    let season: Season
    let nextSeason: Season
    let leagues: League[]
    let seasonsBeforeFinish: Season[]

    let originalTls: TeamLeagueSeason[]
    let originalPls: PlayerLeagueSeason[]
    let topTls: TeamLeagueSeason[]
    let middleTls: TeamLeagueSeason[]
    let bottomTls: TeamLeagueSeason[]

    before("Before", async () => {

        let container = getContainer()

        schemaService = container.get(SchemaService)
        await schemaService.load()

        service = container.get(LadderService)
        universeService = container.get(UniverseService)
        seasonService = container.get(SeasonService)
        leagueService = container.get(LeagueService)
        teamLeagueSeasonService = container.get(TeamLeagueSeasonService)
        playerLeagueSeasonService = container.get(PlayerLeagueSeasonService)
        teamService = container.get(TeamService)
        playerService = container.get(PlayerService)
        offchainEventService = container.get(OffchainEventService)
        teamTransactionService = container.get(TeamTransactionService)
        userRepository = container.get("UserRepository")
        


        universe = {
            _id: uuidv4(),
            name: "Ethereum Baseball League",
            symbol: "EBL",
            diamondAddress: "abc",
            adminAddress: "blah",
            minterAddress: "blah",
            currentDate: dayjs("2021-01-01").toISOString(),
            ipfsCid: null,
            descriptionMarkdown: null,
            coverImageId: null,
            dateCreated: null,
            lastUpdated: null
        }

        universe = universeService.put(universe)
        universeService.setupCities()

        season = {
            _id: uuidv4(),
            startDate: universe.currentDate,
            endDate: dayjs(universe.currentDate).add(41, "day").toISOString(),
            isComplete: false,
            isInitialized: false,
            promotionRelegationLog: null,
            dateCreated: null,
            lastUpdated: null
        }

        season = seasonService.put(season)

        universeService.runLeagueGenerator(universe, season, 1, "Apex League", 8)
        universeService.runLeagueGenerator(universe, season, 2, "The Second League", 8)
        universeService.runLeagueGenerator(universe, season, 3, "The Third League", 8)

        leagues = [
            leagueService.getByRank(1),
            leagueService.getByRank(2),
            leagueService.getByRank(3)
        ]

        originalTls = teamLeagueSeasonService.listBySeason(season)

        topTls = setLeagueTeamRanks(leagues[0], season, originalTls)
        middleTls = setLeagueTeamRanks(leagues[1], season, originalTls)
        bottomTls = setLeagueTeamRanks(leagues[2], season, originalTls)

        originalTls = teamLeagueSeasonService.listBySeason(season)
        originalPls = playerLeagueSeasonService.getMostRecentBySeason(season)

    })

    // it("should generate a schedule", async () => {

    //     originalPls = playerLeagueSeasonService.getMostRecentBySeason(season)

    //     let originalPlsIds = playerLeagueSeasonService.getMostRecentIdsBySeason(season)

    //     assert.equal(leagues.length, 3)
    //     assert.equal(originalTls.length, 24)
    //     assert.equal(topTls.length, 8)
    //     assert.equal(middleTls.length, 8)
    //     assert.equal(bottomTls.length, 8)
    //     assert.equal(originalPls.length, 312)
    //     assert.equal(originalPlsIds.length, originalPls.length)

    // })

    it("should build promotion and relegation structure", () => {

        let result = service.buildNextSeasonLeagueStructure(season, leagues, 3)

        let topLeagueInfo = result.structure.find(leagueInfo => leagueInfo.league._id == leagues[0]._id)
        let middleLeagueInfo = result.structure.find(leagueInfo => leagueInfo.league._id == leagues[1]._id)
        let bottomLeagueInfo = result.structure.find(leagueInfo => leagueInfo.league._id == leagues[2]._id)

        assert.ok(topLeagueInfo)
        assert.ok(middleLeagueInfo)
        assert.ok(bottomLeagueInfo)

        assert.equal(topLeagueInfo.teamInfo.length, 8)
        assert.equal(middleLeagueInfo.teamInfo.length, 8)
        assert.equal(bottomLeagueInfo.teamInfo.length, 8)

        let promotedToTop = result.promotionRelegationLog.filter(log => log.rank == leagues[0].rank && log.previousRank == leagues[1].rank)
        let relegatedFromTop = result.promotionRelegationLog.filter(log => log.rank == leagues[1].rank && log.previousRank == leagues[0].rank)
        let promotedToMiddle = result.promotionRelegationLog.filter(log => log.rank == leagues[1].rank && log.previousRank == leagues[2].rank)
        let relegatedFromMiddle = result.promotionRelegationLog.filter(log => log.rank == leagues[2].rank && log.previousRank == leagues[1].rank)

        assert.equal(promotedToTop.length, 3)
        assert.equal(relegatedFromTop.length, 3)
        assert.equal(promotedToMiddle.length, 3)
        assert.equal(relegatedFromMiddle.length, 3)

        for (let log of promotedToTop) {
            assert.ok(topLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
        }

        for (let log of relegatedFromTop) {
            assert.ok(middleLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
            assert.ok(!topLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
        }

        for (let log of promotedToMiddle) {
            assert.ok(middleLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
            assert.ok(!bottomLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
        }

        for (let log of relegatedFromMiddle) {
            assert.ok(bottomLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
            assert.ok(!middleLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
        }

    })

    it("should return the same structure for a single league", () => {

        let result = service.buildNextSeasonLeagueStructure(season, [leagues[0]], 3)

        assert.equal(result.structure.length, 1)
        assert.equal(result.promotionRelegationLog.length, 0)

        let topLeagueInfo = result.structure[0]

        assert.equal(topLeagueInfo.league._id, leagues[0]._id)
        assert.equal(topLeagueInfo.teamInfo.length, topTls.length)

        for (let tls of topTls) {
            assert.ok(topLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == tls.teamId))
        }

    })

    it("should build promotion and relegation structure for two leagues", () => {

        let result = service.buildNextSeasonLeagueStructure(season, [leagues[0], leagues[1]], 3)

        let topLeagueInfo = result.structure.find(leagueInfo => leagueInfo.league._id == leagues[0]._id)
        let middleLeagueInfo = result.structure.find(leagueInfo => leagueInfo.league._id == leagues[1]._id)

        assert.ok(topLeagueInfo)
        assert.ok(middleLeagueInfo)

        assert.equal(topLeagueInfo.teamInfo.length, topTls.length)
        assert.equal(middleLeagueInfo.teamInfo.length, middleTls.length)

        let promotedToTop = result.promotionRelegationLog.filter(log => log.rank == leagues[0].rank && log.previousRank == leagues[1].rank)
        let relegatedFromTop = result.promotionRelegationLog.filter(log => log.rank == leagues[1].rank && log.previousRank == leagues[0].rank)

        assert.equal(promotedToTop.length, 3)
        assert.equal(relegatedFromTop.length, 3)

        for (let log of promotedToTop) {
            assert.ok(topLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
            assert.ok(!middleLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
        }

        for (let log of relegatedFromTop) {
            assert.ok(middleLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
            assert.ok(!topLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
        }

    })

    it("should reject non-contiguous league ranks when building promotion and relegation structure", () => {

        let badLeagues = [
            leagues[0],
            {
                ...leagues[0],
                _id: uuidv4(),
                rank: leagues[0].rank + 2,
                name: "Bad League"
            }
        ]

        assert.throws(
            () => service.buildNextSeasonLeagueStructure(season, badLeagues, 3),
            /League ranks must be contiguous/
        )

    })

    it("should finish a completed season without awarding season bonuses", () => {
        seasonsBeforeFinish = seasonService.list(1000, 0)

        const assigned = originalPls.filter(pls => pls.teamId)
        assert.ok(assigned.length >= 4)

        expiringPlayerId = assigned[0].playerId
        retiringPlayerId = assigned[1].playerId
        arbitrationPlayerId = assigned[2].playerId
        preArbitrationPlayerId = assigned[3].playerId

        for (const pls of assigned.slice(0, 4)) {
            const player = playerService.get(pls.playerId)
            assert.ok(player.contract?.startDate)
            assert.ok(pls.contractYear?.salary)

            if (player._id == expiringPlayerId) {
                player.contract.years = [{ ...pls.contractYear }]
            } else if (player._id == retiringPlayerId) {
                player.age = PLAYER_RETIREMENT_AGE
                pls.age = PLAYER_RETIREMENT_AGE
            } else {
                player.contract.isRookie = true
                player.contract.years = [
                    { ...pls.contractYear },
                    {
                        complete: false,
                        isArbitration: player._id == arbitrationPlayerId,
                        isPreArbitration: player._id == preArbitrationPlayerId
                    }
                ]
            }

            playerService.put(player)
            playerLeagueSeasonService.put(pls)
        }

        // Create valid market offers for two departing players and one whose contract continues.
        const offerPlayers = assigned.slice(0, 3)
        const sellerTeamIds = new Set(offerPlayers.map(pls => pls.teamId))
        const buyerTeam = teamService.get(originalTls.find(tls => !sellerTeamIds.has(tls.teamId)).teamId)
        const offerTeams = [...sellerTeamIds].map(teamId => teamService.get(teamId))
        offerTeams.push(buyerTeam)

        for (let team of offerTeams) {
            const user = userRepository.put({
                _id: uuidv4(),
                address: null,
                discordId: null,
                discordAccessToken: null,
                discordRefreshToken: null,
                discordProfile: { global_name: "Market Test User" },
                lastUpdated: null,
                dateCreated: null
            })
            team.userId = user._id
            teamService.put(team)

            for (let pls of playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)) {
                pls.userId = user._id
                playerLeagueSeasonService.put(pls)
            }
        }

        offerBuyerTeamId = buyerTeam._id
        offchainEventService.createTeamMintEvent(buyerTeam._id, "1000", { type: "test" } as any, uuidv4())
        buyerBalanceBeforeOffers = BigInt(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id))

        for (let pls of offerPlayers) {
            const sellerTeam = teamService.get(pls.teamId)
            const player = playerService.get(pls.playerId)
            const listing = teamTransactionService.createTeamMarketOffer(undefined, sellerTeam, player, "200")
            const bid = teamTransactionService.createPrivatePlayerBuyOffer(buyerTeam, sellerTeam, player, "100")
            const offers = pls.playerId == arbitrationPlayerId ? retainedOffers : releasedOffers
            offers.push(listing, bid)
        }

        assert.equal(BigInt(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)), buyerBalanceBeforeOffers - 300n)

        const freeAgent = playerService.scoutPlayer({ onDate: dayjs(season.startDate).format("YYYY-MM-DD"), type: Position.CATCHER })
        freeAgent.age = 25
        freeAgent.lastTeamChange = season.startDate
        playerService.createFreeAgentContract(freeAgent, PLAYER_LEAGUE_AVERAGE_RATING, 0, 3)
        playerService.put(freeAgent)
        playerLeagueSeasonService.createPlayerLeagueSeason(freeAgent, season, 1)
        freeAgentId = freeAgent._id
        originalPls = playerLeagueSeasonService.getMostRecentBySeason(season)

        const database = schemaService.getDatabase()
        const scheduled = database.prepare("SELECT COUNT(*) AS count FROM game WHERE seasonId = ?").get(season._id) as { count: number }
        assert.equal(scheduled.count, 504)

        database.prepare("UPDATE game SET isStarted = 1, isComplete = 1, isFinished = 1 WHERE seasonId = ?").run(season._id)

        service.finishSeason(season, leagues)

        assert.equal(seasonService.get(season._id).isComplete, true)

        for (const tls of originalTls) {
            const seasonRewards = offchainEventService.getByTeamId(tls.teamId).filter(e =>
                e.contractType == ContractType.DIAMONDS &&
                e.source?.type == "reward" &&
                e.source?.rewardType == "season"
            )
            assert.equal(seasonRewards.length, 0)
        }
    })

    it("should create the next season when finishing a season", () => {

        let seasonsAfter = seasonService.list(1000, 0)
        let newSeasons = seasonsAfter.filter(afterSeason => !seasonsBeforeFinish.some(beforeSeason => beforeSeason._id == afterSeason._id))

        assert.equal(newSeasons.length, 1)

        nextSeason = newSeasons[0]

        assert.ok(nextSeason)
        assert.equal(nextSeason.isComplete, false)
        assert.equal(nextSeason.isInitialized, true)
        assert.equal(dayjs(nextSeason.startDate).format("YYYY-MM-DD"), dayjs(season.endDate).add(1, "day").format("YYYY-MM-DD"))

    })

    it("should schedule every league for the next season", () => {

        let database = schemaService.getDatabase()
        let expectedGamesPerTeam = (8 - 1) * 2 * 3
        let expectedGamesPerLeague = 8 * expectedGamesPerTeam / 2

        for (let league of leagues) {
            let games = database.prepare(`
                SELECT gameDate, home, away, isStarted, isFinished
                FROM game
                WHERE seasonId = ? AND leagueId = ?
                ORDER BY gameDate
            `).all(nextSeason._id, league._id) as { gameDate: string, home: string, away: string, isStarted: number, isFinished: number }[]

            assert.equal(games.length, expectedGamesPerLeague)
            assert.equal(games[0].gameDate, dayjs(nextSeason.startDate).format("YYYY-MM-DD"))
            assert.equal(games[games.length - 1].gameDate, dayjs(nextSeason.endDate).format("YYYY-MM-DD"))

            let tlss = teamLeagueSeasonService.listByLeagueAndSeason(league, nextSeason)

            for (let tls of tlss) {
                assert.equal(games.filter(game => JSON.parse(game.home)._id == tls.teamId).length, expectedGamesPerTeam / 2)
                assert.equal(games.filter(game => JSON.parse(game.away)._id == tls.teamId).length, expectedGamesPerTeam / 2)
            }

            assert.ok(games.every(game => !game.isStarted && !game.isFinished))
        }

        assert.equal(dayjs(nextSeason.endDate).diff(dayjs(nextSeason.startDate), "day") + 1, expectedGamesPerTeam)

    })

    it("should create new TLS and PLS records with correct player ages when finishing a season", () => {

        let nextTls = teamLeagueSeasonService.listBySeason(nextSeason)
        let nextPls = playerLeagueSeasonService.getMostRecentBySeason(nextSeason)

        assert.equal(nextTls.length, originalTls.length)
        assert.equal(nextPls.length, originalPls.length - 1)

        let originalTeamIds = originalTls.map(tls => tls.teamId).sort()
        let nextTeamIds = nextTls.map(tls => tls.teamId).sort()

        assert.deepEqual(nextTeamIds, originalTeamIds)

        let originalPlayerIds = originalPls.filter(pls => pls.playerId != retiringPlayerId).map(pls => pls.playerId).sort()
        let nextPlayerIds = nextPls.map(pls => pls.playerId).sort()

        assert.deepEqual(nextPlayerIds, originalPlayerIds)

        for (let oldPls of originalPls) {
            if (oldPls.playerId == retiringPlayerId) continue
            let newPls = nextPls.find(pls => pls.playerId == oldPls.playerId)

            assert.ok(newPls)
            assert.equal(newPls.seasonId, nextSeason._id)
            assert.equal(newPls.playerId, oldPls.playerId)
            assert.equal(newPls.teamId, oldPls.playerId == expiringPlayerId ? null : oldPls.teamId)
            assert.equal(newPls.userId, oldPls.playerId == expiringPlayerId ? null : oldPls.userId)
            assert.equal(newPls.primaryPosition, oldPls.primaryPosition)
            assert.equal(newPls.age, oldPls.age + 1)
            assert.equal(newPls.seasonIndex, 1)
        }

    })

    it("should complete the current contract year and retain negotiated salaries", () => {
        const previous = originalPls.find(pls => pls.teamId && ![expiringPlayerId, retiringPlayerId, arbitrationPlayerId, preArbitrationPlayerId].includes(pls.playerId))!
        const current = playerLeagueSeasonService.getById(previous._id)
        const player = playerService.get(previous.playerId)
        const next = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, nextSeason)
        assert.equal(current.contractYear.complete, true)
        assert.equal(next.contractYear.complete, false)
        assert.equal(next.contractYear.salary, previous.contractYear.salary)
        assert.equal(next.contractYear.startDate, nextSeason.startDate.slice(0, 10))
        assert.equal(next.contractYear.endDate, nextSeason.endDate.slice(0, 10))
        assert.equal(next.askingPrice, null)
    })

    it("should release expired contracts without carrying a player onto the next roster", () => {
        const previous = originalPls.find(pls => pls.playerId == expiringPlayerId)!
        const player = playerService.get(expiringPlayerId)
        const next = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, nextSeason)
        const tls = teamLeagueSeasonService.getByTeamSeason(teamService.get(previous.teamId), nextSeason)
        assert.equal(next.teamId, null)
        assert.equal(next.userId, null)
        assert.equal(next.leagueId, null)
        assert.equal(next.contractYear, null)
        assert.equal(player.contract.startDate, undefined)
        assert.ok(next.askingPrice > 0)
        assert.equal(player.completeContracts[player.completeContracts.length - 1].years[0].complete, true)
        assert.equal(tls.hasValidLineup, false)
        for (const lineup of tls.lineups) {
            assert.ok(!lineup.order.some(p => p?._id == player._id))
            assert.ok(!lineup.rotation.some(p => p?._id == player._id))
            assert.ok(!lineup.availableHitters.some(p => p?._id == player._id))
            assert.ok(!lineup.availablePitchers.some(p => p?.playerId == player._id))
        }
    })

    it("should cancel bids and listings for expired and retired players and refund escrow", () => {
        assert.equal(releasedOffers.length, 4)
        for (let offer of releasedOffers) {
            const savedOffer = teamTransactionService.get(offer._id)
            assert.equal(savedOffer.status, TeamMarketOfferStatus.CANCELLED)
            assert.ok(savedOffer.settlementTransactionId)
        }

        assert.equal(retainedOffers.length, 2)
        for (let offer of retainedOffers) {
            const savedOffer = teamTransactionService.get(offer._id)
            assert.equal(savedOffer.status, TeamMarketOfferStatus.PENDING)
            assert.equal(savedOffer.settlementTransactionId, null)
        }

        assert.equal(BigInt(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, offerBuyerTeamId)), buyerBalanceBeforeOffers - 100n)

        const player = playerService.get(expiringPlayerId)
        assert.equal(teamTransactionService.cancelPendingMarketOffersForPlayer(player).length, 0)
        assert.equal(BigInt(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, offerBuyerTeamId)), buyerBalanceBeforeOffers - 100n)
    })

    it("should recalculate pre-arbitration salary using the next league", () => {
        const player = playerService.get(preArbitrationPlayerId)
        const next = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, nextSeason)
        const league = leagueService.get(next.leagueId)
        assert.equal(next.contractYear.isPreArbitration, true)
        assert.equal(next.contractYear.salary, ethers.parseUnits(playerService.getRookieSalary(league.rank).toFixed(10), "ether").toString())
    })

    it("should calculate arbitration salary using the previous season averages for the next league", () => {
        const player = playerService.get(arbitrationPlayerId)
        const next = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, nextSeason)
        const league = leagueService.get(next.leagueId)
        const prior = originalPls.filter(pls => pls.teamId && pls.leagueId == league._id && pls.contractYear?.salary != null)
        const averageRating = prior.reduce((sum, pls) => sum + pls.overallRating, 0) / prior.length
        const averageSalary = Number(ethers.formatUnits(prior.reduce((sum, pls) => sum + BigInt(pls.contractYear.salary), 0n) / BigInt(prior.length), "ether"))
        const expected = playerService.getArbitrationSalary(player.overallRating, averageRating, averageSalary, playerService.getRookieSalary(league.rank))
        assert.equal(next.contractYear.isArbitration, true)
        assert.equal(next.contractYear.salary, ethers.parseUnits(expected.toFixed(10), "ether").toString())
    })

    it("should retire a player and remove them from the next season roster", () => {
        const previous = originalPls.find(pls => pls.playerId == retiringPlayerId)!
        const player = playerService.get(retiringPlayerId)
        const tls = teamLeagueSeasonService.getByTeamSeason(teamService.get(previous.teamId), nextSeason)
        assert.equal(player.isRetired, true)
        assert.equal(player.contract, null)
        assert.equal(playerLeagueSeasonService.getByPlayersSeason([player], nextSeason).length, 0)
        for (const lineup of tls.lineups) {
            assert.ok(!lineup.order.some(p => p?._id == player._id))
            assert.ok(!lineup.rotation.some(p => p?._id == player._id))
            assert.ok(!lineup.availableHitters.some(p => p?._id == player._id))
            assert.ok(!lineup.availablePitchers.some(p => p?.playerId == player._id))
        }
    })

    it("should retain the original free agency date when starting a new season", () => {
        const player = playerService.get(freeAgentId)
        const next = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, nextSeason)
        assert.equal(player.lastTeamChange, season.startDate)
        assert.equal(next.teamId, null)
        assert.equal(next.contractYear, null)
        assert.equal(next.askingPrice, Number(ethers.formatUnits(playerService.getFreeAgentSalary(player.overallRating, PLAYER_LEAGUE_AVERAGE_RATING, 42), "ether")))
        const floor = playerService.getFreeAgentSalary(player.overallRating, PLAYER_LEAGUE_AVERAGE_RATING, 30)
        assert.equal(playerService.getAskingPrice(next, new Date(nextSeason.startDate)), floor)
        assert.equal(playerService.getAskingPrice(next, dayjs(nextSeason.startDate).add(60, "day").toDate()), floor)
    })

    it("should include every team exactly once in the next season structure", () => {

        let result = service.buildNextSeasonLeagueStructure(season, leagues, 3)

        let originalTeamIds = originalTls.map(tls => tls.teamId).sort()
        let resultTeamIds = result.structure
            .flatMap(leagueInfo => leagueInfo.teamInfo.map(teamInfo => teamInfo.teamId))
            .sort()

        assert.equal(resultTeamIds.length, originalTeamIds.length)
        assert.deepEqual(resultTeamIds, originalTeamIds)

    })

    it("should not move any team more than one league during promotion and relegation", () => {

        let result = service.buildNextSeasonLeagueStructure(season, leagues, 3)

        for (let leagueInfo of result.structure) {
            for (let teamInfo of leagueInfo.teamInfo) {
                assert.ok(Math.abs(leagueInfo.league.rank - teamInfo.previousRank) <= 1)
            }
        }

    })

    it("should relegate bottom teams only one league", () => {

        let result = service.buildNextSeasonLeagueStructure(season, leagues, 3)

        let middleLeagueInfo = result.structure.find(leagueInfo => leagueInfo.league._id == leagues[1]._id)
        let bottomLeagueInfo = result.structure.find(leagueInfo => leagueInfo.league._id == leagues[2]._id)

        assert.ok(middleLeagueInfo)
        assert.ok(bottomLeagueInfo)

        let bottomTopLeagueTeams = [...topTls]
            .sort((a, b) => a.overallRecord.rank - b.overallRecord.rank)
            .slice(-3)

        let bottomMiddleLeagueTeams = [...middleTls]
            .sort((a, b) => a.overallRecord.rank - b.overallRecord.rank)
            .slice(-3)

        for (let tls of bottomTopLeagueTeams) {
            assert.ok(middleLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == tls.teamId))
            assert.ok(!bottomLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == tls.teamId))
        }

        for (let tls of bottomMiddleLeagueTeams) {
            assert.ok(bottomLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == tls.teamId))
        }

    })



    it("should reduce starter stamina based on pitches thrown", () => {

        let player = {} as Player

        player._id = uuidv4()
        player.primaryPosition = Position.PITCHER
        player.stamina = 1
        player.maxPitchCount = DEFAULT_MAX_PITCH_COUNT

        let game:any = {
            home: {
                _id: "home-team",
                availablePitchers: []
            },
            away: {
                _id: "away-team",
                availablePitchers: []
            }
        }

        let gamePlayer:any = {
            _id: player._id,
            teamId: "home-team",
            pitchResult: {
                pitches: 30
            }
        }

        service.adjustPitcherStamina(game, gamePlayer, player)

        assert.equal(player.stamina, 0.7)
        assert.equal(player.maxPitchCount, DEFAULT_MAX_PITCH_COUNT)

    })
    
    it("should recover starter stamina by twenty percent when they do not pitch", () => {

        let player = {} as Player

        player._id = uuidv4()
        player.primaryPosition = Position.PITCHER
        player.stamina = 0.5
        player.maxPitchCount = DEFAULT_MAX_PITCH_COUNT

        let game:any = {
            home: {
                _id: "home-team",
                availablePitchers: []
            },
            away: {
                _id: "away-team",
                availablePitchers: []
            }
        }

        let gamePlayer:any = {
            _id: player._id,
            teamId: "home-team",
            pitchResult: {
                pitches: 0
            }
        }

        service.adjustPitcherStamina(game, gamePlayer, player)

        assert.equal(player.stamina, 0.7)
        assert.equal(player.maxPitchCount, DEFAULT_MAX_PITCH_COUNT)

    })

    it("should recover reliever stamina by thirty-three percent when they do not pitch", () => {

        let player = {} as Player

        player._id = uuidv4()
        player.primaryPosition = Position.PITCHER
        player.stamina = 0.5
        player.maxPitchCount = 30

        let game:any = {
            home: {
                _id: "home-team",
                availablePitchers: [
                    {
                        playerId: player._id,
                        role: PitchingRoleType.CLOSER,
                        priority: 1
                    }
                ]
            },
            away: {
                _id: "away-team",
                availablePitchers: []
            }
        }

        let gamePlayer:any = {
            _id: player._id,
            teamId: "home-team",
            pitchResult: {
                pitches: 0
            }
        }

        service.adjustPitcherStamina(game, gamePlayer, player)

        assert.equal(player.stamina, 0.83)
        assert.equal(player.maxPitchCount, 30)

    })

    it("should stretch out a starter by ten pitches when they throw their current max", () => {

        let player = {} as Player

        player._id = uuidv4()
        player.primaryPosition = Position.PITCHER
        player.stamina = 1
        player.maxPitchCount = 30

        let game:any = {
            home: {
                _id: "home-team",
                availablePitchers: []
            },
            away: {
                _id: "away-team",
                availablePitchers: []
            }
        }

        let gamePlayer:any = {
            _id: player._id,
            teamId: "home-team",
            pitchResult: {
                pitches: 30
            }
        }

        service.adjustPitcherStamina(game, gamePlayer, player)

        assert.equal(player.stamina, 0)
        assert.equal(player.maxPitchCount, 40)

    })

    it("should stretch out a mop-up reliever by ten pitches when they throw their current max", () => {

        let player = {} as Player

        player._id = uuidv4()
        player.primaryPosition = Position.PITCHER
        player.stamina = 1
        player.maxPitchCount = 30

        let game:any = {
            home: {
                _id: "home-team",
                availablePitchers: [
                    {
                        playerId: player._id,
                        role: PitchingRoleType.MOP_UP,
                        priority: 1
                    }
                ]
            },
            away: {
                _id: "away-team",
                availablePitchers: []
            }
        }

        let gamePlayer:any = {
            _id: player._id,
            teamId: "home-team",
            pitchResult: {
                pitches: 30
            }
        }

        service.adjustPitcherStamina(game, gamePlayer, player)

        assert.equal(player.stamina, 0)
        assert.equal(player.maxPitchCount, 40)

    })

    it("should not stretch a closer beyond their bullpen max pitch count", () => {

        let player = {} as Player

        player._id = uuidv4()
        player.primaryPosition = Position.PITCHER
        player.stamina = 1
        player.maxPitchCount = 30

        let game:any = {
            home: {
                _id: "home-team",
                availablePitchers: [
                    {
                        playerId: player._id,
                        role: PitchingRoleType.CLOSER,
                        priority: 1
                    }
                ]
            },
            away: {
                _id: "away-team",
                availablePitchers: []
            }
        }

        let gamePlayer:any = {
            _id: player._id,
            teamId: "home-team",
            pitchResult: {
                pitches: 30
            }
        }

        service.adjustPitcherStamina(game, gamePlayer, player)

        assert.equal(player.stamina, 0)
        assert.equal(player.maxPitchCount, 30)

    })

    it("should give full hitter XP percent when hitter appears", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.CATCHER,
            maxPitchCount: DEFAULT_MAX_PITCH_COUNT
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 4 },
            pitchResult: { pitches: 0 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer)

        assert.equal(result, 100n)

    })

    it("should give half hitter XP percent when hitter does not appear", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.CATCHER,
            maxPitchCount: DEFAULT_MAX_PITCH_COUNT
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 0 },
            pitchResult: { pitches: 0 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer)

        assert.equal(result, 50n)

    })

    it("should give starter XP percent based on pitch usage", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.PITCHER,
            maxPitchCount: 100
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 0 },
            pitchResult: { pitches: 60 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer, PitchingRoleType.STARTER)

        assert.equal(result, 60n)

    })

    it("should cap starter XP percent at one hundred", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.PITCHER,
            maxPitchCount: 100
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 0 },
            pitchResult: { pitches: 115 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer, PitchingRoleType.STARTER)

        assert.equal(result, 100n)

    })

    it("should give no XP percent to idle starters", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.PITCHER,
            maxPitchCount: 100
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 0 },
            pitchResult: { pitches: 0 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer, PitchingRoleType.STARTER)

        assert.equal(result, 0n)

    })

    it("should give full reliever XP percent as twenty percent of starter XP", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.PITCHER,
            maxPitchCount: 30
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 0 },
            pitchResult: { pitches: 30 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer, PitchingRoleType.CLOSER)

        assert.equal(result, 20n)

    })

    it("should give partial reliever XP percent based on pitch usage", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.PITCHER,
            maxPitchCount: 30
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 0 },
            pitchResult: { pitches: 15 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer, PitchingRoleType.SETUP)

        assert.equal(result, 10n)

    })

    it("should give unused bullpen pitchers five percent XP", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.PITCHER,
            maxPitchCount: 30
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 0 },
            pitchResult: { pitches: 0 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer, PitchingRoleType.MIDDLE)

        assert.equal(result, 5n)

    })


    
    function setLeagueTeamRanks(league: League, season: Season, tlssForSeason: TeamLeagueSeason[]): TeamLeagueSeason[] {

        let tlss = tlssForSeason.filter(tls => tls.leagueId == league._id)

        tlss = tlss.sort((a, b) => a.teamId.localeCompare(b.teamId))

        for (let i = 0; i < tlss.length; i++) {
            tlss[i].overallRecord.rank = i + 1


            teamLeagueSeasonService.put(tlss[i])
        }

        let refreshedTlss = teamLeagueSeasonService.listBySeason(season)

        return refreshedTlss
            .filter(tls => tls.leagueId == league._id)
            .sort((a, b) => a.overallRecord.rank - b.overallRecord.rank)

    }

    function makeTeamUserOwned(teamId: string): Team {

        let team = teamService.get(teamId)

        team.userId = uuidv4()

        teamService.put(team)

        return teamService.get(teamId)

    }

    function createCompletedGamesForTeam(teamId: string, leagueId: string, seasonId: string, count: number) {

        for (let i = 0; i < count; i++) {
            createCompletedGameForTeam(teamId, leagueId, seasonId)
        }

    }

    function createCompletedGameForTeam(teamId: string, leagueId: string, seasonId: string) {

        let database = schemaService.getDatabase()
        let gameId = uuidv4()
        let now = new Date().toISOString()
        let gameDate = dayjs(season.startDate).format("YYYY-MM-DD")
        let startDate = gameDate + "T12:00:00.000Z"

        schemaService.transaction(() => {

            database.prepare(`
                INSERT INTO game (
                    _id,
                    seasonId,
                    leagueId,
                    playIndex,
                    isComplete,
                    isFinished,
                    startDate,
                    gameDate,
                    dateCreated,
                    lastUpdated
                )
                VALUES (?, ?, ?, 0, 1, 1, ?, ?, ?, ?)
            `).run(gameId, seasonId, leagueId, startDate, gameDate, now, now)

            database.prepare(`
                INSERT INTO game_team (
                    gameId,
                    teamId,
                    createdAt,
                    updatedAt
                )
                VALUES (?, ?, ?, ?)
            `).run(gameId, teamId, now, now)

        })

    }

    after(() => {
        schemaService.close()
    })

})

describe("LadderService scheduling", () => {

    const date = new Date("2000-01-01T12:00:00.000Z")
    const league = { _id: "league-1", rank: 1 } as League
    const season = {
        _id: "season-1",
        startDate: "2000-01-01",
        endDate: "2000-06-10",
        isInitialized: true,
        isComplete: false
    } as Season

    function createGame(_id: string, changes: Partial<Game> = {}): Game {
        return {
            _id: _id,
            away: null,
            home: null,
            count: null,
            score: null,
            halfInnings: null,
            playIndex: 0,
            pitchEnvironmentTarget: null,
            summary: null,
            currentInning: null,
            isStarted: false,
            isTopInning: null,
            isComplete: false,
            isFinished: false,
            seasonId: season._id,
            leagueId: league._id,
            stadiumId: null,
            winningPitcherId: null,
            losingPitcherId: null,
            winningTeamId: null,
            losingTeamId: null,
            currentSimDate: null,
            startDate: date.toISOString(),
            gameDate: "2000-01-01",
            substitutions: null,
            useDH: false,
            lastUpdated: null,
            dateCreated: null,
            ...changes
        }
    }

    function createService(dependencies: object): LadderService {
        return Object.assign(Object.create(LadderService.prototype), dependencies)
    }

    it("processes only started games scheduled for the supplied date", () => {
        const started = createGame("started", { isStarted: true })
        const scheduled = createGame("scheduled")
        const processed: string[] = []

        const service = createService({
            gameService: {
                getUnfinishedByDateAndLeagueIds: (requestedDate: Date, requestedLeague: League) => {
                    assert.equal(requestedDate.toISOString(), date.toISOString())
                    assert.equal(requestedLeague._id, league._id)
                    return [started._id, scheduled._id]
                },
                getByIds: () => [started, scheduled]
            },
            processGame: (game: Game) => processed.push(game._id)
        })

        assert.deepEqual(service.processGames([league], date, false, undefined), [started._id])
        assert.deepEqual(processed, [started._id])
    })

    it("does not increment a scheduled game that has not started", () => {
        const service = createService({
            gameService: {
                incrementGame: () => assert.fail("Unstarted game was incremented."),
                put: () => assert.fail("Unstarted game was saved.")
            }
        })

        service.processGame(createGame("scheduled"), undefined, false)
    })

    it("does not increment or finalize an already finished game", () => {
        const service = createService({
            gameService: {
                incrementGame: () => assert.fail("Finished game was incremented."),
                put: () => assert.fail("Finished game was saved.")
            },
            finishGame: () => assert.fail("Finished game was finalized again.")
        })

        service.processGame(createGame("finished", {
            isStarted: true,
            isComplete: true,
            isFinished: true
        }), undefined, false)
    })

    it("finalizes a completed game without incrementing another pitch", () => {
        const game = createGame("complete", {
            isStarted: true,
            isComplete: true
        })
        const calls: string[] = []

        const service = createService({
            gameService: {
                incrementGame: () => assert.fail("Completed game was incremented."),
                put: () => calls.push("put")
            },
            finishGame: (finished: Game) => {
                finished.isFinished = true
                calls.push("finish")
            }
        })

        service.processGame(game, undefined, false)
        assert.deepEqual(calls, ["finish", "put"])
    })

    it("does not advance the simulation date while games are unfinished", () => {
        const universe = { currentDate: date.toISOString() }

        const service = createService({
            schemaService: { transaction: (callback: () => void) => callback() },
            universeRepository: {
                get: () => universe,
                put: () => assert.fail("Date advanced while games were unfinished.")
            },
            leagueService: { listByRankAsc: () => [league] },
            seasonService: { getByDate: () => season },
            seedService: { getRNG: () => undefined },
            startGames: () => ["started"],
            processGames: () => ["started"],
            gameService: { getUnfinishedByDateAndLeagueIds: () => ["started"] },
            shouldStartDay: () => true
        })

        assert.deepEqual(service.runGameRunner("universe-1"), {
            allGameIds: ["started"],
            startedGameIds: ["started"]
        })
        assert.equal(universe.currentDate, date.toISOString())
    })

    it("advances the date only after processing the current day's games", () => {
        const universe = { currentDate: date.toISOString() }
        const calls: string[] = []

        const service = createService({
            schemaService: { transaction: (callback: () => void) => callback() },
            universeRepository: {
                get: () => universe,
                put: () => calls.push("advance")
            },
            leagueService: { listByRankAsc: () => [league] },
            seasonService: { getByDate: () => season },
            seedService: { getRNG: () => undefined },
            startGames: () => {
                calls.push("start")
                return ["game-1"]
            },
            processGames: () => {
                calls.push("process")
                return ["game-1"]
            },
            gameService: { getUnfinishedByDateAndLeagueIds: () => [] },
            shouldStartDay: () => true
        })

        service.runGameRunner("universe-1")
        assert.deepEqual(calls, ["start", "process", "advance"])
        assert.equal(universe.currentDate, "2000-01-02T12:00:00.000Z")
    })

    it("rejects season rollover when scheduled games remain unfinished", () => {
        const service = createService({
            gameService: {
                getIdsByLeagueAndSeason: () => ["unfinished"],
                getByIds: () => [createGame("unfinished")]
            }
        })

        assert.throws(() => service.finishSeason(season, [league]), /unfinished games/)
    })

    it("rejects season rollover if a league has no schedule", () => {
        const service = createService({
            gameService: { getIdsByLeagueAndSeason: () => [] }
        })

        assert.throws(() => service.finishSeason(season, [league]), /No schedule exists/)
    })

    it("schedules all leagues within one transaction", () => {
        const otherLeague = { _id: "league-2", rank: 2 } as League
        const calls: string[] = []
        const service = createService({
            schemaService: {
                transaction: (callback: () => void) => {
                    calls.push("begin")
                    callback()
                    calls.push("commit")
                }
            },
            teamLeagueSeasonService: {
                listByLeagueAndSeason: (requestedLeague: League, requestedSeason: Season) => {
                    assert.equal(requestedSeason._id, season._id)
                    return [{ leagueId: requestedLeague._id, seasonId: requestedSeason._id }]
                }
            },
            scheduleService: {
                scheduleLeague: (tlss: TeamLeagueSeason[], requestedLeague: League, requestedSeason: Season) => {
                    assert.equal(tlss[0].leagueId, requestedLeague._id)
                    assert.equal(requestedSeason._id, season._id)
                    calls.push(requestedLeague._id)
                    return [createGame(requestedLeague._id)]
                }
            }
        })

        assert.deepEqual(service.scheduleSeason(season, [league, otherLeague]).map(game => game._id), [league._id, otherLeague._id])
        assert.deepEqual(calls, ["begin", league._id, otherLeague._id, "commit"])
    })

    describe("promotion and relegation", () => {

        const lower = { _id: "league-2", rank: 2 } as League

        function build(higherCities: string[], lowerCities: string[], count: number) {
            const tlss = [league, lower].flatMap((entry, index) => {
                const cities = index == 0 ? higherCities : lowerCities
                return cities.map((cityId, rank) => ({
                    leagueId: entry._id,
                    teamId: `${index}-${rank}`,
                    cityId: cityId,
                    overallRecord: { rank: rank + 1 }
                }))
            })
            const service = createService({
                teamLeagueSeasonService: { listBySeason: () => tlss }
            })
            return service.buildNextSeasonLeagueStructure(season, [league, lower], count)
        }

        it("skips an ineligible promotion candidate and promotes the next eligible team", () => {
            const result = build(["A", "A", "B", "C", "D", "E"], ["A", "F", "G", "H", "I", "J"], 3)
            assert.deepEqual(result.promotionRelegationLog.filter(move => move.rank == 1).map(move => move._id), ["1-1", "1-2", "1-3"])
            assert.equal(result.structure[0].teamInfo.length, 6)
            assert.equal(result.structure[1].teamInfo.length, 6)
            assert.equal(result.structure[0].teamInfo.filter(team => team.cityId == "A").length, 2)
        })

        it("counts a city slot vacated by a relegated team", () => {
            const result = build(["A", "B", "C", "D", "E", "A"], ["A", "F", "G", "H", "I", "J"], 3)
            assert.deepEqual(result.promotionRelegationLog.filter(move => move.rank == 1).map(move => move._id), ["1-0", "1-1", "1-2"])
            assert.equal(result.structure[0].teamInfo.filter(team => team.cityId == "A").length, 2)
        })

        it("counts previously selected promotions against the city limit", () => {
            const result = build(["A", "B", "C", "D", "E", "F"], ["A", "A", "G", "H", "I", "J"], 3)
            assert.deepEqual(result.promotionRelegationLog.filter(move => move.rank == 1).map(move => move._id), ["1-0", "1-2", "1-3"])
        })

        it("reduces both moves only when insufficient eligible candidates exist", () => {
            const result = build(["A", "A", "B", "B", "C", "C", "D", "E", "G"], ["A", "A", "B", "B", "F", "F", "C", "C"], 3)
            assert.deepEqual(result.promotionRelegationLog.filter(move => move.rank == 1).map(move => move._id), ["1-4", "1-5"])
            assert.equal(result.promotionRelegationLog.filter(move => move.rank == 2).length, 2)
            assert.equal(result.structure[0].teamInfo.length, 9)
            assert.equal(result.structure[1].teamInfo.length, 8)
        })
    })

})
