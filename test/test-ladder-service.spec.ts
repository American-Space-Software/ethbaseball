import { GameService } from "../src/service/data/game-service.js"
import { Game as SimGame } from "baseball-sim-engine"
import seedrandom from "seedrandom"
import assert from "node:assert/strict"
import { Season, Universe, League, TeamLeagueSeason, PlayerLeagueSeason, Player, Team, Game, TeamMarketOffer, GameHitResult, GamePitchResult } from "../src/repository/dtos.js"

import { getContainer } from "./inversify.config.js"
import { SchemaService } from "../src/service/data/schema-service.js"
import { LadderService } from "../src/service/ladder-service.js"
import { UniverseService } from "../src/service/universe-service.js"
import { UniverseGeneratorService } from "../src/service/universe-generator-service.js"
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
import { FinanceService } from "../src/service/finance-service.js"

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
    let financeService:FinanceService
    let userRepository:UserRepository
    let releasedOffers:TeamMarketOffer[] = []
    let retainedOffers:TeamMarketOffer[] = []
    let offerBuyerTeamId:string
    let buyerBalanceBeforeOffers:bigint
    let expiringPlayerId:string
    let retiringPlayerId:string
    let repairTeamId:string
    let repairStarterId:string
    let repairOrderIndex:number
    let repairPosition:Position
    let repairBackupIds:string[]
    let arbitrationPlayerId:string
    let relegatedArbitrationPlayerId:string
    let preArbitrationPlayerId:string
    let negotiatedPlayerId:string
    const negotiatedNextSalary = "1234567123456789012345678"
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
        financeService = container.get(FinanceService)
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
            endDate: dayjs(universe.currentDate).add(161, "day").toISOString(),
            isComplete: false,
            isInitialized: false,
            promotionRelegationLog: null,
            dateCreated: null,
            lastUpdated: null
        }

        season = seasonService.put(season)

        universeService.runLeagueGenerator(universe, season, 1, "Apex League", 28)
        universeService.runLeagueGenerator(universe, season, 2, "The Second League", 28)
        universeService.runLeagueGenerator(universe, season, 3, "The Third League", 28)
        container.get(UniverseGeneratorService).initializePlayerPopulation(season, new Date(universe.currentDate))
        season.isInitialized = true
        season = seasonService.put(season)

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

        assert.equal(topLeagueInfo.teamInfo.length, 28)
        assert.equal(middleLeagueInfo.teamInfo.length, 28)
        assert.equal(bottomLeagueInfo.teamInfo.length, 28)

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

        const rostered = originalPls.filter(pls => pls.teamId)
        const moves = service.buildNextSeasonLeagueStructure(season, leagues, 3).promotionRelegationLog
        const promoted = moves.find(move => move.rank < move.previousRank)
        const relegated = moves.find(move => move.rank > move.previousRank)
        assert.ok(promoted && relegated)
        const promotedPlayers = rostered.filter(pls => pls.teamId == promoted._id)
        const relegatedPlayers = rostered.filter(pls => pls.teamId == relegated._id)
        const otherPlayers = rostered.filter(pls => pls.teamId != promoted._id && pls.teamId != relegated._id)
        assert.ok(promotedPlayers.length >= 2 && relegatedPlayers.length >= 2 && otherPlayers.length >= 2)
        const assigned = [otherPlayers[0], otherPlayers[1], promotedPlayers[0], relegatedPlayers[0], promotedPlayers[1], relegatedPlayers[1]]

        expiringPlayerId = assigned[0].playerId
        retiringPlayerId = assigned[1].playerId
        arbitrationPlayerId = assigned[2].playerId
        preArbitrationPlayerId = assigned[3].playerId
        negotiatedPlayerId = assigned[4].playerId
        relegatedArbitrationPlayerId = assigned[5].playerId

        for (const pls of [...assigned.slice(0, 4), assigned[5]]) {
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
                        isArbitration: player._id == arbitrationPlayerId || player._id == relegatedArbitrationPlayerId,
                        isPreArbitration: player._id == preArbitrationPlayerId
                    }
                ]
            }

            playerService.put(player)
            playerLeagueSeasonService.put(pls)
        }

        // Give a specific player a negotiated contract instead of selecting a random rookie.
        const negotiatedPls = assigned[4]
        const negotiatedPlayer = playerService.get(negotiatedPlayerId)
        assert.ok(negotiatedPlayer.contract?.startDate)
        assert.ok(negotiatedPls.contractYear?.salary)

        negotiatedPls.contractYear = {
            ...negotiatedPls.contractYear,
            isArbitration: false,
            isPreArbitration: false
        }

        negotiatedPlayer.contract.isRookie = false
        negotiatedPlayer.contract.years = [
            { ...negotiatedPls.contractYear },
            {
                complete: false,
                isArbitration: false,
                isPreArbitration: false,
                salary: negotiatedNextSalary
            }
        ]

        playerService.put(negotiatedPlayer)
        playerLeagueSeasonService.put(negotiatedPls)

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

        assert.equal(BigInt(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerTeam._id)), buyerBalanceBeforeOffers)

        // Create a separate AI-team rollover case with exactly one expiring starter.
        for (let tls of originalTls) {
            if (offerTeams.some(team => team._id == tls.teamId)) continue
            const roster = rostered.filter(pls => pls.teamId == tls.teamId)
            const lineup = tls.lineups[0]
            const index = lineup.order.findIndex(slot => slot._id && slot.position != Position.PITCHER &&
                roster.some(pls => pls.primaryPosition == slot.position && lineup.availableHitters.some(hitter => hitter._id == pls.playerId)))
            if (index < 0) continue

            repairTeamId = tls.teamId
            repairOrderIndex = index
            repairStarterId = lineup.order[index]._id
            repairPosition = lineup.order[index].position
            repairBackupIds = roster.filter(pls => pls.primaryPosition == repairPosition &&
                lineup.availableHitters.some(hitter => hitter._id == pls.playerId)).map(pls => pls.playerId)

            for (let pls of roster) {
                const player = playerService.get(pls.playerId)
                const currentYear = player.contract.years.find(year => !year.complete)
                if (pls.playerId == repairStarterId) {
                    player.contract.years = [{ ...currentYear }]
                } else if (player.contract.years.filter(year => !year.complete).length == 1) {
                    player.contract.years.push({
                        complete: false,
                        isArbitration: currentYear.isArbitration,
                        isPreArbitration: currentYear.isPreArbitration,
                        salary: currentYear.salary
                    })
                }
                playerService.put(player)
            }
            break
        }
        assert.ok(repairTeamId && repairBackupIds.length)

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
        assert.equal(scheduled.count, 6804)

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
        let expectedGamesPerTeam = (28 - 1) * 2 * 3
        let expectedGamesPerLeague = 28 * expectedGamesPerTeam / 2

        for (let league of leagues) {
            let games = database.prepare(`
                SELECT gameDate, home, away, isStarted, isFinished
                FROM game
                WHERE seasonId = ? AND leagueId = ?
                ORDER BY gameDate
            `).all(nextSeason._id, league._id) as { gameDate: string, home: string, away: string, isStarted: number, isFinished: number }[]

            assert.equal(games.length, expectedGamesPerLeague)
            assert.equal(games[0].gameDate, dayjs(nextSeason.startDate).add(30, "day").format("YYYY-MM-DD"))
            assert.equal(games[games.length - 1].gameDate, dayjs(nextSeason.endDate).format("YYYY-MM-DD"))

            let tlss = teamLeagueSeasonService.listByLeagueAndSeason(league, nextSeason)

            for (let tls of tlss) {
                assert.equal(games.filter(game => JSON.parse(game.home)._id == tls.teamId).length, expectedGamesPerTeam / 2)
                assert.equal(games.filter(game => JSON.parse(game.away)._id == tls.teamId).length, expectedGamesPerTeam / 2)
            }

            assert.ok(games.every(game => !game.isStarted && !game.isFinished))
        }

        assert.equal(dayjs(nextSeason.endDate).diff(dayjs(nextSeason.startDate), "day") + 1, expectedGamesPerTeam + 30)

    })

    it("should initialize financial projections after contracts roll over", () => {

        for (let tls of teamLeagueSeasonService.listBySeason(nextSeason)) {

            let team = teamService.get(tls.teamId)
            let roster = playerLeagueSeasonService.getMostRecentByTeamSeason(team, nextSeason)
            let finance = tls.financeSeason
            let games = finance.totalGamesRemaining
            let payroll = financeService.calculateProjectedPayroll(roster) / BigInt(games) * BigInt(games)

            assert.equal(finance.totalGamesPlayed, 0)
            assert.equal(games, 162)
            assert.equal(finance.revenue.seasonToDate.total, "0")
            assert.equal(finance.expenses.seasonToDate.total, "0")
            assert.ok(BigInt(finance.revenue.projectedTotal.total) > 0n)
            assert.equal(BigInt(finance.expenses.projectedTotal.payroll), payroll)

            assert.equal(
                BigInt(finance.profit.projectedTotal.total),
                BigInt(finance.revenue.projectedTotal.total) - BigInt(finance.expenses.projectedTotal.total)
            )

        }

    })

    it("should refresh financial projections when the development budget changes", () => {

        let tls = teamLeagueSeasonService.listBySeason(nextSeason)[0]
        let team = teamService.get(tls.teamId)
        let originalBudget = team.developmentStrategy.budgetPercent
        let originalFinance = tls.financeSeason

        try {

            teamTransactionService.updateDevelopmentBudget(team, nextSeason, 0)

            let updated = teamLeagueSeasonService.getByTeamSeason(team, nextSeason).financeSeason

            assert.equal(teamService.get(team._id).developmentStrategy.budgetPercent, 0)
            assert.equal(updated.expenses.projectedRemaining.playerDevelopment, "0")
            assert.equal(updated.revenue.projectedRemaining.total, originalFinance.revenue.projectedRemaining.total)
            assert.equal(updated.expenses.projectedRemaining.payroll, originalFinance.expenses.projectedRemaining.payroll)

            teamTransactionService.updateDevelopmentBudget(team, nextSeason, 25)

            updated = teamLeagueSeasonService.getByTeamSeason(team, nextSeason).financeSeason

            assert.equal(teamService.get(team._id).developmentStrategy.budgetPercent, 25)
            let maximumDevelopment = BigInt(updated.revenue.projectedRemaining.total) / 4n
            let projectedDevelopment = BigInt(updated.expenses.projectedRemaining.playerDevelopment)

            assert.ok(projectedDevelopment <= maximumDevelopment)
            // Each game is rounded down independently.
            assert.ok(maximumDevelopment - projectedDevelopment < BigInt(updated.totalGamesRemaining))
            assert.equal(updated.revenue.projectedRemaining.total, originalFinance.revenue.projectedRemaining.total)
            assert.equal(updated.expenses.projectedRemaining.payroll, originalFinance.expenses.projectedRemaining.payroll)
            assert.deepEqual(updated.revenue.seasonToDate, originalFinance.revenue.seasonToDate)
            assert.deepEqual(updated.expenses.seasonToDate, originalFinance.expenses.seasonToDate)

            assert.equal(
                BigInt(updated.profit.projectedTotal.total),
                BigInt(updated.revenue.projectedTotal.total) - BigInt(updated.expenses.projectedTotal.total)
            )

            assert.throws(() => teamTransactionService.updateDevelopmentBudget(team, nextSeason, 26), /Invalid player development budget percentage/)
            assert.equal(teamService.get(team._id).developmentStrategy.budgetPercent, 25)

        } finally {
            teamTransactionService.updateDevelopmentBudget(team, nextSeason, originalBudget)
        }

    })

    it("should create new TLS and PLS records with correct player ages when finishing a season", () => {

        let nextTls = teamLeagueSeasonService.listBySeason(nextSeason)
        let nextPls = playerLeagueSeasonService.getMostRecentBySeason(nextSeason)

        assert.equal(nextTls.length, originalTls.length)
        const originalIds = new Set(originalPls.map(pls => pls.playerId))
        const newcomers = nextPls.filter(pls => !originalIds.has(pls.playerId))
        assert.equal(nextPls.length, originalPls.length - 1)
        assert.equal(newcomers.length, 0)

        let originalTeamIds = originalTls.map(tls => tls.teamId).sort()
        let nextTeamIds = nextTls.map(tls => tls.teamId).sort()

        assert.deepEqual(nextTeamIds, originalTeamIds)

        let originalPlayerIds = originalPls.filter(pls => pls.playerId != retiringPlayerId).map(pls => pls.playerId).sort()
        let nextPlayerIds = nextPls.filter(pls => originalIds.has(pls.playerId)).map(pls => pls.playerId).sort()

        assert.deepEqual(nextPlayerIds, originalPlayerIds)

        for (let oldPls of originalPls) {
            if (oldPls.playerId == retiringPlayerId) continue
            let newPls = nextPls.find(pls => pls.playerId == oldPls.playerId)

            assert.ok(newPls)
            assert.equal(newPls.seasonId, nextSeason._id)
            assert.equal(newPls.playerId, oldPls.playerId)
            const contractContinues = !!oldPls.teamId && (oldPls.player?.contract?.years.filter(year => !year.complete).length ?? 0) > 1
            assert.equal(newPls.teamId, contractContinues ? oldPls.teamId : null)
            assert.equal(newPls.userId, contractContinues ? oldPls.userId : null)
            assert.equal(newPls.primaryPosition, oldPls.primaryPosition)
            assert.equal(newPls.age, oldPls.age + 1)
            assert.equal(newPls.seasonIndex, 1)
            const player = playerService.get(newPls.playerId)
            assert.deepEqual(newPls.ratingHistory, playerLeagueSeasonService.createRatingHistory(player, 1))
            assert.deepEqual(playerLeagueSeasonService.getRatingsForSeasonDay(newPls, 1), {
                overallRating: player.overallRating,
                hittingRatings: player.hittingRatings,
                pitchRatings: player.pitchRatings,
                stamina: player.stamina,
                maxPitchCount: player.maxPitchCount
            })
            assert.deepEqual(playerLeagueSeasonService.getById(oldPls._id).ratingHistory, oldPls.ratingHistory)
        }

    })

    it("should complete the current contract year and retain negotiated salaries", () => {
        const previous = originalPls.find(pls => pls.playerId == negotiatedPlayerId)!
        const current = playerLeagueSeasonService.getById(previous._id)
        const player = playerService.get(negotiatedPlayerId)
        const next = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, nextSeason)
        assert.equal(player.contract.isRookie, false)
        assert.equal(current.contractYear.complete, true)
        assert.equal(current.contractYear.salary, previous.contractYear.salary)
        assert.equal(next.contractYear.complete, false)
        assert.equal(next.contractYear.isPreArbitration, false)
        assert.equal(next.contractYear.isArbitration, false)
        assert.equal(next.contractYear.salary, negotiatedNextSalary)
        assert.equal(leagueService.get(next.leagueId).rank, leagueService.get(previous.leagueId).rank - 1)
        assert.equal(player.contract.years.find(year => !year.complete).salary, negotiatedNextSalary)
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

    it("should promote a remaining bench hitter when an AI starter's contract expires during rollover", () => {

        const team = teamService.get(repairTeamId)
        assert.equal(team.userId, null)
        const tls = teamLeagueSeasonService.getByTeamSeason(team, nextSeason)
        const roster = playerLeagueSeasonService.getMostRecentByTeamSeason(team, nextSeason)
        const lineup = tls.lineups[0]
        const backup = roster.filter(pls => repairBackupIds.includes(pls.playerId)).sort((a, b) => b.overallRating - a.overallRating)[0]

        assert.ok(backup)
        assert.equal(lineup.order[repairOrderIndex]._id, backup.playerId)
        assert.equal(lineup.order[repairOrderIndex].position, repairPosition)
        assert.ok(!lineup.availableHitters.some(hitter => hitter._id == backup.playerId))
        assert.ok(!roster.some(pls => pls.playerId == repairStarterId))
        assert.equal(roster.length, 25)
        assert.equal(lineup.valid, true)
        assert.equal(tls.hasValidLineup, true)

    })

    it("should cancel bids and listings for expired and retired players without changing the buyer balance", () => {
        assert.equal(releasedOffers.length, 4)
        for (let offer of releasedOffers) {
            const savedOffer = teamTransactionService.get(offer._id)
            assert.equal(savedOffer.status, TeamMarketOfferStatus.CANCELLED)
            assert.equal(savedOffer.settlementTransactionId, null)
        }

        assert.equal(retainedOffers.length, 2)
        for (let offer of retainedOffers) {
            const savedOffer = teamTransactionService.get(offer._id)
            assert.equal(savedOffer.status, TeamMarketOfferStatus.PENDING)
            assert.equal(savedOffer.settlementTransactionId, null)
        }

        assert.equal(BigInt(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, offerBuyerTeamId)), buyerBalanceBeforeOffers)

        const player = playerService.get(expiringPlayerId)
        assert.equal(teamTransactionService.cancelPendingMarketOffersForPlayer(player).length, 0)
        assert.equal(BigInt(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, offerBuyerTeamId)), buyerBalanceBeforeOffers)
    })

    it("should recalculate pre-arbitration salary using the next league", () => {
        const player = playerService.get(preArbitrationPlayerId)
        const next = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, nextSeason)
        const league = leagueService.get(next.leagueId)
        assert.equal(next.contractYear.isPreArbitration, true)
        assert.equal(next.contractYear.salary, playerService.getRookieSalary(league.rank).toString())
    })

    it("should scale arbitration salaries after promotion and relegation", () => {
        for (let playerId of [arbitrationPlayerId, relegatedArbitrationPlayerId]) {
            const previous = originalPls.find(pls => pls.playerId == playerId)!
            const player = playerService.get(playerId)
            const next = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, nextSeason)
            const previousLeague = leagueService.get(previous.leagueId)
            const league = leagueService.get(next.leagueId)
            const expected = playerService.getArbitrationSalary(player.overallRating, undefined, undefined, undefined, league.rank)
            assert.equal(next.contractYear.isArbitration, true)
            assert.equal(next.contractYear.salary, expected.toString())
            assert.equal(league.rank, previousLeague.rank + (playerId == arbitrationPlayerId ? -1 : 1))
        }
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
        assert.equal(player.contract.years.length, 3)
        assert.equal(next.teamId, null)
        assert.equal(next.contractYear, null)
        assert.equal(next.askingPrice, Number(ethers.formatUnits(playerService.getFreeAgentSalary(player.overallRating, PLAYER_LEAGUE_AVERAGE_RATING, 162), "ether")))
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
        let now = new Date(new Date().toUTCString()).toISOString()
        let gameDate = dayjs(season.startDate).format("YYYY-MM-DD")
        let startDate = gameDate + "T12:00:00.000Z"

        schemaService.transaction(() => {

            database.prepare(`
                INSERT INTO game (
                    _id,
                    seasonId,
                    leagueId,
                    isComplete,
                    isFinished,
                    startDate,
                    gameDate,
                    dateCreated,
                    lastUpdated
                )
                VALUES (?, ?, ?, 1, 1, ?, ?, ?, ?)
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

    it("merges daily game counts into existing career and season statistics", () => {
        const player = { careerStats: null } as Player
        const pls = { seasonStats: null, stats: null } as PlayerLeagueSeason
        const hit = { atBats: 4, hits: 2, singles: 2, pa: 4 } as GameHitResult
        const pitch = { outs: 9, er: 1, hits: 2, so: 3 } as GamePitchResult

        service["mergeGameStats"](player, pls, hit, pitch)
        service["mergeGameStats"](player, pls, hit, pitch)

        assert.equal(player.careerStats.hitting.hits, 4)
        assert.equal(player.careerStats.hitting.atBats, 8)
        assert.equal(pls.stats.hitting.hits, 4)
        assert.equal(pls.stats.pitching.outs, 18)
        assert.equal(player.careerStats.pitching.er, 2)

        assert.equal(pls.seasonStats.hitting.hits, 4)
        assert.equal(pls.seasonStats.pitching.outs, 18)

        const next = { seasonStats: structuredClone(pls.seasonStats), stats: null } as PlayerLeagueSeason
        service["mergeGameStats"](player, next, hit, pitch)
        assert.equal(player.careerStats.hitting.hits, 6)
        assert.equal(next.stats.hitting.hits, 2)
        assert.equal(next.stats.pitching.outs, 9)
        assert.equal(next.seasonStats.hitting.hits, 6)
        assert.equal(next.seasonStats.pitching.outs, 27)
        assert.equal(pls.seasonStats.hitting.hits, 4)
        assert.equal(pls.stats.hitting.hits, 4)
    })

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
            seed: null,
            away: null,
            home: null,
            score: null,
            isStarted: false,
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
                replayGame: () => ({}),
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

    it("does not load rosters or start games on offseason days", () => {
        const service = createService({
            gameService: {
                getUnfinishedByDateAndLeagueIds: () => []
            }
        })
        assert.deepEqual(service["simulateDay"](date, [league], season), { allGameIds: [], startedGameIds: [] })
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
            simulateDay: () => {
                calls.push("simulate")
                return { allGameIds: ["game-1"], startedGameIds: ["game-1"] }
            },
            gameService: { getUnfinishedByDateAndLeagueIds: () => [] },
            aiTeamService: {
                runDailyManagement: (nextSeason:Season, nextDate:Date) => {
                    assert.equal(nextSeason._id, season._id)
                    assert.equal(nextDate.toISOString(), "2000-01-02T12:00:00.000Z")
                    assert.equal(universe.currentDate, nextDate.toISOString())
                    calls.push("manage")
                }
            },
            shouldStartDay: () => true
        })

        service.runGameRunner("universe-1")
        assert.deepEqual(calls, ["simulate", "advance", "manage"])
        assert.equal(universe.currentDate, "2000-01-02T12:00:00.000Z")
    })

    it("runs AI management only once when the date advances even if the runner is repeatedly polled", () => {

        const universe = { currentDate: date.toISOString() }
        const managedDates:string[] = []

        const service = createService({
            schemaService: { transaction: (callback: () => void) => callback() },
            universeRepository: {
                get: () => universe,
                put: () => {}
            },
            leagueService: { listByRankAsc: () => [league] },
            seasonService: { getByDate: () => season },
            seedService: { getRNG: () => undefined },
            simulateDay: () => ({ allGameIds: [], startedGameIds: [] }),
            gameService: { getUnfinishedByDateAndLeagueIds: () => [] },
            aiTeamService: {
                runDailyManagement: (_season:Season, nextDate:Date) => {
                    managedDates.push(nextDate.toISOString())
                }
            },
            shouldStartDay: () => universe.currentDate == date.toISOString()
        })

        service.runGameRunner("universe-1")
        service.runGameRunner("universe-1")
        service.runGameRunner("universe-1")

        assert.deepEqual(managedDates, ["2000-01-02T12:00:00.000Z"])

    })

    it("runs AI management with the new season after rollover", () => {

        const universe = { currentDate: date.toISOString() }
        const endingSeason = {
            ...season,
            endDate: "2000-01-01"
        }
        const nextSeason = {
            ...season,
            _id: "season-2",
            startDate: "2000-01-02"
        }
        const calls:string[] = []
        let initialized = false

        const service = createService({
            schemaService: { transaction: (callback: () => void) => callback() },
            universeRepository: {
                get: () => universe,
                put: () => calls.push("advance")
            },
            leagueService: { listByRankAsc: () => [league] },
            seasonService: {
                getByDate: (requestedDate:Date) => {
                    if (requestedDate.toISOString() == date.toISOString()) return endingSeason
                    return initialized ? nextSeason : undefined
                }
            },
            seedService: { getRNG: () => undefined },
            simulateDay: () => ({ allGameIds: [], startedGameIds: [] }),
            gameService: { getUnfinishedByDateAndLeagueIds: () => [] },
            finishSeason: () => {
                initialized = true
                calls.push("rollover")
            },
            aiTeamService: {
                runDailyManagement: (managedSeason:Season, managedDate:Date) => {
                    assert.equal(managedSeason._id, nextSeason._id)
                    assert.equal(managedDate.toISOString(), "2000-01-02T12:00:00.000Z")
                    calls.push("manage")
                }
            },
            shouldStartDay: () => true
        })

        service.runGameRunner("universe-1")

        assert.deepEqual(calls, ["rollover", "advance", "manage"])

    })

    it("does not advance or run AI management if the next season is not initialized", () => {

        const universe = { currentDate: date.toISOString() }

        const service = createService({
            schemaService: { transaction: (callback: () => void) => callback() },
            universeRepository: {
                get: () => universe,
                put: () => assert.fail("Date advanced without an initialized season.")
            },
            leagueService: { listByRankAsc: () => [league] },
            seasonService: {
                getByDate: (requestedDate:Date) => requestedDate.toISOString() == date.toISOString()
                    ? season
                    : { ...season, isInitialized: false }
            },
            seedService: { getRNG: () => undefined },
            simulateDay: () => ({ allGameIds: [], startedGameIds: [] }),
            gameService: { getUnfinishedByDateAndLeagueIds: () => [] },
            aiTeamService: { runDailyManagement: () => assert.fail("AI ran without an initialized season.") },
            shouldStartDay: () => true
        })

        assert.throws(() => service.runGameRunner("universe-1"), /No initialized season/)
        assert.equal(universe.currentDate, date.toISOString())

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


describe("LadderService game lifecycle", function () {

    this.timeout(60000)

    let schemaService:SchemaService
    let gameService:GameService
    let original:SimGame
    let record:Game
    let stored:Game
    let lifecycleLadder:LadderService
    let lifecycleSeason:Season
    let lifecyclePLSService:PlayerLeagueSeasonService
    let changedPitcherPLSId:string
    let changedPitcherMaxPitchCount:number

    // Finances are attached by EBL after BSE initializes the game.
    // An absent optional stadium environment is equivalent to undefined.
    // JSON omits undefined object properties; preserve dates, arrays and numeric types.
    function normalize(value: unknown): unknown {
        if (value instanceof Date) return value
        if (Array.isArray(value)) return value.map(normalize)
        if (value != null && typeof value == "object") {
            return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined).map(([key, entry]) => [key, normalize(entry)]))
        }
        return value
    }
    function comparable(game:SimGame): unknown {
        const copy = { ...game, home: { ...game.home }, away: { ...game.away } }
        delete copy.home["finances"]
        delete copy.away["finances"]
        if (copy.stadiumEnvironment == undefined) delete copy.stadiumEnvironment
        delete copy.currentSimDate
        return normalize(copy)
    }

    before(async () => {
        const container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()
        const ladder = container.get(LadderService)
        const universeService = container.get(UniverseService)
        const seasonService = container.get(SeasonService)
        const leagueService = container.get(LeagueService)
        const teamService = container.get(TeamService)
        const tlsService = container.get(TeamLeagueSeasonService)
        const plsService = container.get(PlayerLeagueSeasonService)
        lifecycleLadder = ladder
        lifecyclePLSService = plsService
        // Use the actual instances held by LadderService, even if DI is transient.
        gameService = ladder["gameService"]
        const simSharedService = ladder["simSharedService"]
        const date = new Date("2000-01-01T12:00:00.000Z")
        const universe = universeService.put({
            _id: uuidv4(),
            name: "Game lifecycle test",
            symbol: "EBL",
            diamondAddress: "abc",
            adminAddress: "blah",
            minterAddress: "blah",
            currentDate: date.toISOString(),
            ipfsCid: null,
            descriptionMarkdown: null,
            coverImageId: null,
            dateCreated: null,
            lastUpdated: null
        })
        const season = seasonService.put({
            _id: uuidv4(),
            startDate: date.toISOString(),
            endDate: dayjs(date).add(161, "day").toISOString(),
            isComplete: false,
            isInitialized: false,
            promotionRelegationLog: null,
            dateCreated: null,
            lastUpdated: null
        })
        lifecycleSeason = season
        universeService.setupCities()
        universeService.runLeagueGenerator(universe, season, 1, "Lifecycle League", 28)
        container.get(UniverseGeneratorService).initializePlayerPopulation(season, date)
        season.isInitialized = true
        seasonService.put(season)
        const league = leagueService.getByRank(1)
        let ids = gameService.getUnfinishedByDateAndLeagueIds(date, league)
        if (!ids.length) {
            ladder.scheduleSeason(season, [league])
            ids = gameService.getUnfinishedByDateAndLeagueIds(date, league)
        }
        assert.ok(ids.length, "Expected a scheduled game")
        record = gameService.getByIds(ids)[0]
        const teams = teamService.getByIds([record.home._id, record.away._id])
        const tlss = tlsService.listBySeason(season)
        const plss = plsService.getMostRecentByTeamsSeason(teams, season)
        const changedPitcher = plss.find(pls => pls.primaryPosition == Position.PITCHER)
        assert.ok(changedPitcher)
        changedPitcherPLSId = changedPitcher._id
        changedPitcherMaxPitchCount = changedPitcher.player.maxPitchCount + 1
        changedPitcher.player.maxPitchCount = changedPitcherMaxPitchCount
        ladder["playerService"].put(changedPitcher.player)
        const context = {
            teams: new Map(teams.map(team => [team._id, team])),
            tlss: new Map(tlss.map(tls => [tls.teamId, tls])),
            rosters: new Map(teams.map(team => [team._id, plss.filter(pls => pls.teamId == team._id)])),
            players: new Map(plss.map(pls => [pls.playerId, pls.player])),
            events: [],
            notifications: [],
            completedPlayers: new Map(),
            balances: new Map(),
            changedTeams: new Set<string>()
        }
        const startGame = simSharedService.startGame
        simSharedService.startGame = function (command) {
            const result = startGame.call(this, command)
            original = command.game
            return result
        }
        try {
            ladder["startDailyGame"](record, league, season, context)
        } finally {
            simSharedService.startGame = startGame
        }
        assert.ok(original, "Expected the real BSE startGame call")
        assert.ok(record.seed != null)
        plsService.updateGameFields([...context.completedPlayers.values()])
        gameService.put(record)
        stored = gameService.get(record._id)
        assert.ok(stored)
    })

    after(() => {
        if (schemaService) schemaService.close()
    })

    it("records a changed maximum pitch count at game start", () => {
        const pls = lifecyclePLSService.getById(changedPitcherPLSId)
        const ratings = lifecyclePLSService.getRatingsForSeasonDay(pls, 1)
        assert.equal(ratings.maxPitchCount, changedPitcherMaxPitchCount)
        assert.deepEqual(pls.ratingHistory.maxPitchCount, [[1, changedPitcherMaxPitchCount]])
    })

    it("retrieves game-date player IDs without a game-player relationship", () => {
        const playerIds = lifecycleLadder["playerService"].getPlayerIdsByGameDate(new Date(stored.startDate))
        const expected = [...original.home.players, ...original.away.players].map(player => player._id).sort()
        assert.deepEqual(playerIds.sort(), expected)
    })

    it("stores only starting lineup and pitching assignments rather than full players", () => {
        for (const team of [stored.home, stored.away]) {
            assert.ok(team.startingLineup?.order?.length)
            assert.ok(team.currentPitcherId)
            assert.ok(Array.isArray(team.availablePitchers))
            assert.equal(team.startingLineup.order.find(slot => slot.position == Position.PITCHER)?._id, team.currentPitcherId)
            assert.equal(Object.prototype.hasOwnProperty.call(team, "players"), false)
            assert.equal(Object.prototype.hasOwnProperty.call(team, "lineupIds"), false)
        }

        const command = gameService.getStartGameCommand(stored)
        assert.deepEqual(command.homeLineup, stored.home.startingLineup)
        assert.deepEqual(command.awayLineup, stored.away.startingLineup)
        assert.deepEqual(command.homeAvailablePitchers, stored.home.availablePitchers)
        assert.deepEqual(command.awayAvailablePitchers, stored.away.availablePitchers)
        assert.equal(command.homeStartingPitcher._id, stored.home.currentPitcherId)
        assert.equal(command.awayStartingPitcher._id, stored.away.currentPitcherId)
        assert.deepEqual(command.homePlayers.map(player => player._id).sort(), original.home.players.map(player => player._id).sort())
        assert.deepEqual(command.awayPlayers.map(player => player._id).sort(), original.away.players.map(player => player._id).sort())
    })

    it("builds game summaries without loading historical rosters", () => {
        const service = gameService["playerLeagueSeasonService"]
        const getRoster = service.getByTeamsSeasonAtDate
        service.getByTeamsSeasonAtDate = () => { throw new Error("Unexpected historical roster lookup") }
        try {
            const summary = gameService.getGameSummaryViewModel(stored)
            assert.equal(summary.home.pitcher._id, stored.home.currentPitcherId)
            assert.equal(summary.away.pitcher._id, stored.away.currentPitcherId)
        } finally {
            service.getByTeamsSeasonAtDate = getRoster
        }
    })

    it("preserves the initialized game when reconstructing from the EBL record", () => {
        const reconstructed = gameService.createSimulation(record)
        assert.deepEqual(comparable(reconstructed), comparable(original))
    })

    it("preserves the initialized game through SQLite storage", () => {
        const reconstructed = gameService.createSimulation(stored)
        assert.deepEqual(comparable(reconstructed), comparable(original))
    })

    it("does not mutate the stored starting state when simulating a pitch", () => {
        const before = structuredClone(record)
        const reconstructed = gameService.createSimulation(record)
        gameService.incrementGame(reconstructed, false, seedrandom(record.seed.toString()))
        assert.deepEqual(record, before)
    })

    it("produces identical pitches from the original and reconstructed games", () => {
        const direct = structuredClone(original)
        const reconstructed = gameService.createSimulation(record)
        const directRng = seedrandom(record.seed.toString())
        const reconstructedRng = seedrandom(record.seed.toString())
        for (let pitch = 0; pitch < 5000; pitch++) {
            if (direct.isComplete || reconstructed.isComplete) break
            gameService.incrementGame(direct, false, directRng)
            gameService.incrementGame(reconstructed, false, reconstructedRng)
            assert.deepEqual(comparable(reconstructed), comparable(direct), `Game state diverged after pitch ${pitch + 1}`)
        }
        assert.ok(direct.isComplete, "Original game did not complete")
        assert.ok(reconstructed.isComplete, "Reconstructed game did not complete")
    })

    it("produces identical pitches after SQLite storage", () => {
        const direct = gameService.createSimulation(record)
        const reconstructed = gameService.createSimulation(stored)
        const directRng = seedrandom(record.seed.toString())
        const reconstructedRng = seedrandom(stored.seed.toString())
        for (let pitch = 0; pitch < 5000; pitch++) {
            if (direct.isComplete || reconstructed.isComplete) break
            gameService.incrementGame(direct, false, directRng)
            gameService.incrementGame(reconstructed, false, reconstructedRng)
            assert.deepEqual(comparable(reconstructed), comparable(direct), `Stored game diverged after pitch ${pitch + 1}`)
        }
        assert.ok(direct.isComplete, "Original game did not complete")
        assert.ok(reconstructed.isComplete, "Stored game did not complete")
    })

    it("preserves game-day ratings and records development for the next day", () => {
        const players = lifecyclePLSService.getMostRecentBySeason(lifecycleSeason).filter(pls => [record.home._id, record.away._id].includes(pls.teamId))
        assert.ok(players.length > 0)
        const playerService = lifecycleLadder["playerService"]
        const updateRatings = playerService.updateHittingPitchingRatings
        // Force a measurable change independently of the XP threshold.
        playerService.updateHittingPitchingRatings = function (player) {
            player.overallRating += 1
        }
        try {
            lifecycleLadder.processGame(gameService.get(record._id), seedrandom(record.seed.toString()), true)
        } finally {
            playerService.updateHittingPitchingRatings = updateRatings
        }
        let changed = 0
        let changedPitchingCondition = 0
        for (const before of players) {
            const after = lifecyclePLSService.getById(before._id)
            const startingRatings = lifecyclePLSService.getRatingsForSeasonDay(before, 1)
            const nextDayRatings = lifecyclePLSService.getRatingsForSeasonDay(after, 2)
            assert.deepEqual(lifecyclePLSService.getRatingsForSeasonDay(after, 1), startingRatings)
            assert.equal(nextDayRatings.overallRating, after.overallRating)
            assert.equal(nextDayRatings.stamina, after.player.stamina)
            assert.equal(nextDayRatings.maxPitchCount, after.player.maxPitchCount)
            if (nextDayRatings.stamina != startingRatings.stamina || nextDayRatings.maxPitchCount != startingRatings.maxPitchCount) {
                changedPitchingCondition++
            }
            if (after.overallRating != before.overallRating) {
                changed++
                assert.equal(after.overallRating, before.overallRating + 1)
            }
        }
        assert.ok(changed > 0)
        assert.ok(changedPitchingCondition > 0)
        const reconstructed = gameService.createSimulation(gameService.get(record._id))
        assert.deepEqual(comparable(reconstructed), comparable(original))
    })

})
