import assert from "node:assert/strict"
import { v4 as uuidv4 } from "uuid"
import { Position, PitchingRoleType } from "baseball-sim-engine"

import { Season, PlayerLeagueSeason, TeamLeagueSeason } from "../src/repository/dtos.js"
import { ContractType, DEFAULT_ROSTER_CONSTRAINTS, FREE_AGENT_DAYS_TO_FLOOR, MINIMUM_PLAYER_POOL, PLAYER_RETIREMENT_AGE } from "../src/service/enums.js"
import { SchemaService } from "../src/service/data/schema-service.js"
import { FinanceService } from "../src/service/finance-service.js"
import { PlayerService } from "../src/service/data/player-service.js"
import { PlayerLeagueSeasonService } from "../src/service/data/player-league-season-service.js"
import { TeamLeagueSeasonService } from "../src/service/data/team-league-season-service.js"
import { OffchainEventService } from "../src/service/data/offchain-event-service.js"
import { SeasonService } from "../src/service/data/season-service.js"
import { UniverseService } from "../src/service/universe-service.js"
import { UniverseGeneratorService } from "../src/service/universe-generator-service.js"

import { getContainer } from "./inversify.config.js"

describe("UniverseGeneratorService", () => {

    const date = new Date("2030-01-01T12:00:00.000Z")
    const teamsPerLeague = 28
    const leagueCount = 3

    let schemaService:SchemaService
    let service:UniverseGeneratorService
    let playerService:PlayerService
    let playerLeagueSeasonService:PlayerLeagueSeasonService
    let teamLeagueSeasonService:TeamLeagueSeasonService
    let offchainEventService:OffchainEventService
    let financeService:FinanceService

    let season:Season
    let records:TeamLeagueSeason[]
    let population:PlayerLeagueSeason[]
    let initialPopulation:PlayerLeagueSeason[]
    let eligibleNegotiatedCatchers:number

    before(async () => {

        let container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()

        service = container.get(UniverseGeneratorService)
        playerService = container.get(PlayerService)
        playerLeagueSeasonService = container.get(PlayerLeagueSeasonService)
        teamLeagueSeasonService = container.get(TeamLeagueSeasonService)
        offchainEventService = container.get(OffchainEventService)
        financeService = container.get(FinanceService)

        let universeService = container.get(UniverseService)
        let seasonService = container.get(SeasonService)

        let universe = universeService.put({
            _id: uuidv4(),
            name: "Initial Draft Test",
            symbol: "EBL",
            currentDate: date.toISOString(),
            adminAddress: "test-admin",
            minterAddress: "test-minter",
            diamondAddress: "test-diamonds",
            ipfsCid: null,
            descriptionMarkdown: null,
            coverImageId: null,
            lastUpdated: null,
            dateCreated: null
        })

        let endDate = new Date(date)
        endDate.setUTCDate(endDate.getUTCDate() + 161)

        season = seasonService.put({
            _id: uuidv4(),
            startDate: date.toISOString(),
            endDate: endDate.toISOString(),
            isInitialized: false,
            isComplete: false,
            promotionRelegationLog: null,
            lastUpdated: null,
            dateCreated: null
        })

        universeService.setupCities()
        for (let rank = 1; rank <= leagueCount; rank++) {
            universeService.runLeagueGenerator(universe, season, rank, "Draft League " + rank, teamsPerLeague)
        }

        assert.equal(playerLeagueSeasonService.getMostRecentBySeason(season).length, 0)

        let generatePlayerPool = service.generatePlayerPool.bind(service)
        service.generatePlayerPool = (currentSeason, currentDate, required) => {
            initialPopulation = generatePlayerPool(currentSeason, currentDate, required)
            return initialPopulation
        }
        let runInitialDraft = service.runInitialDraft.bind(service)
        service.runInitialDraft = (currentSeason, currentDate, positions) => {
            let market = initialPopulation.filter(pls => pls.player && !pls.player.isRetired && !pls.player.contract?.startDate && !pls.teamId && !pls.userId)
            let getFreeAgentsBySeason = playerLeagueSeasonService.getFreeAgentsBySeason.bind(playerLeagueSeasonService)
            let catcherPosition = Position.CATCHER
            let catchers = market.filter(pls => pls.primaryPosition == catcherPosition)
            let controlledCatchers = catchers.filter(pls => pls.player.contract.isRookie).length
            let negotiatedCatchers = catchers.filter(pls => !pls.player.contract.isRookie)
            let requiredCatchers = [...positions.values()].reduce((sum, slots) => sum + slots.filter(position => position == catcherPosition).length, 0)
            eligibleNegotiatedCatchers = Math.min(negotiatedCatchers.length, Math.max(0, requiredCatchers - controlledCatchers))
            assert.ok(eligibleNegotiatedCatchers < requiredCatchers)
            assert.ok(controlledCatchers + eligibleNegotiatedCatchers >= requiredCatchers)
            let excluded = new Set(negotiatedCatchers.slice(eligibleNegotiatedCatchers).map(pls => pls.playerId))
            playerLeagueSeasonService.getFreeAgentsBySeason = (...args) => getFreeAgentsBySeason(...args).filter(pls => !excluded.has(pls.playerId))
            try {
                return runInitialDraft(currentSeason, currentDate, positions)
            } finally {
                playerLeagueSeasonService.getFreeAgentsBySeason = getFreeAgentsBySeason
            }
        }
        try {
            service.initializePlayerPopulation(season, date)
        } finally {
            service.generatePlayerPool = generatePlayerPool
            service.runInitialDraft = runInitialDraft
        }

        records = teamLeagueSeasonService.listBySeason(season)
        population = playerLeagueSeasonService.getMostRecentBySeason(season)

    })

    it("creates a single shared population with enough players to fill every team", () => {

        assert.equal(records.length, teamsPerLeague * leagueCount)
        assert.equal(initialPopulation.length, MINIMUM_PLAYER_POOL + teamsPerLeague * leagueCount * DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize)
        assert.equal(population.length, initialPopulation.length)
        assert.equal(new Set(population.map(pls => pls.playerId)).size, population.length)
        assert.ok(population.filter(pls => !pls.teamId).length >= MINIMUM_PLAYER_POOL)

    })

    it("generates established players with varied ages, experience and contract prices", () => {

        let veterans = population.filter(pls => !pls.player.contract.isRookie)
        assert.ok(veterans.length > 0)
        assert.ok(new Set(veterans.map(pls => pls.age)).size >= 5)
        assert.ok(veterans.some(pls => pls.age >= 30))
        assert.ok(veterans.every(pls => pls.age >= 18 && pls.age < PLAYER_RETIREMENT_AGE))
        assert.ok(veterans.some(pls => BigInt(pls.player.totalExperience) > 0n))

        for (let pls of veterans) {
            assert.equal(pls.player.potentialOverallRating, playerService.experienceToOverallRating(BigInt(pls.player.totalExperience)))
            if (!pls.teamId) {
                let days = playerService.getDaysFreeAgent(pls.player, pls.startDate, date)
                assert.ok(days >= 0 && days <= FREE_AGENT_DAYS_TO_FLOOR)
                assert.equal(pls.player.contract.years[0].salary, playerService.getAskingPrice(pls, date))
            }
        }

        let unsignedVeterans = veterans.filter(pls => !pls.teamId)
        assert.ok(new Set(unsignedVeterans.map(pls => playerService.getAskingPrice(pls, date))).size > 1)

    })

    it("creates realistic negotiated terms and preserves them during the draft", () => {

        let terms = new Set<number>()
        let currentByPlayerId = new Map(population.map(pls => [pls.playerId, pls]))

        for (let pls of initialPopulation.filter(pls => !pls.player.contract.isRookie)) {
            let player = pls.player
            let years = player.contract.years.length
            let minimum = playerService.getYearsContractAsk(player.age, player.overallRating, 0)
            let maximum = playerService.getYearsContractAsk(player.age, player.overallRating, .9999)

            assert.ok(years >= minimum && years <= maximum)
            assert.equal(currentByPlayerId.get(pls.playerId).player.contract.years.length, years)
            terms.add(years)
        }

        assert.ok(terms.size > 1)

    })

    it("generates a pool with 5 percent rookies, 10 percent experienced pre-arbitration players, 25 percent arbitration players and the remainder veterans", () => {
        const rookies = initialPopulation.filter(pls => pls.player.contract.isRookie && pls.player.contract.years.length == 7)
        const preArbitration = initialPopulation.filter(pls => pls.player.contract.isRookie && pls.player.contract.years.length < 7 && pls.player.contract.years[0].isPreArbitration)
        const arbitration = initialPopulation.filter(pls => pls.player.contract.isRookie && pls.player.contract.years[0].isArbitration)
        const veterans = initialPopulation.filter(pls => !pls.player.contract.isRookie)
        assert.equal(rookies.length, Math.floor(initialPopulation.length * .05))
        assert.equal(preArbitration.length, Math.floor(initialPopulation.length * .10))
        assert.equal(arbitration.length, Math.floor(initialPopulation.length * .25))
        assert.equal(veterans.length, initialPopulation.length - rookies.length - preArbitration.length - arbitration.length)
        assert.ok(rookies.every(pls => BigInt(pls.player.totalExperience) == 0n))
        assert.ok([...preArbitration, ...arbitration, ...veterans].every(pls => BigInt(pls.player.totalExperience) > 0n))

        let initialIds = new Set(initialPopulation.map(pls => pls.playerId))
        let generatedDuringDraft = population.filter(pls => !initialIds.has(pls.playerId))
        assert.equal(generatedDuringDraft.length, 0)

        for (let pls of population.filter(pls => pls.teamId && pls.player.contract.isRookie)) {
            const tls = records.find(record => record.teamId == pls.teamId)
            assert.equal(BigInt(pls.contractYear.salary), playerService.getControlledPlayerSalary(pls.player, tls.league.rank))
        }
    })

    it("drafts the required negotiated-contract players for every league rank", () => {
        for (let tls of records) {
            let roster = population.filter(pls => pls.teamId == tls.teamId)
            assert.ok(roster.filter(pls => !pls.player.contract.isRookie).length >= Math.max(0, 20 - tls.league.rank * 4))
        }
    })

    it("meets roster-wide negotiated minimums when negotiated catchers are scarce", () => {
        let catchers = population.filter(pls => pls.teamId && pls.primaryPosition == Position.CATCHER)
        assert.ok(catchers.filter(pls => !pls.player.contract.isRookie).length <= eligibleNegotiatedCatchers)
        assert.ok(catchers.some(pls => pls.player.contract.isRookie))
        for (let tls of records) {
            let roster = population.filter(pls => pls.teamId == tls.teamId)
            assert.ok(roster.some(pls => pls.primaryPosition == Position.CATCHER))
            assert.ok(roster.filter(pls => !pls.player.contract.isRookie).length >= Math.max(0, 20 - tls.league.rank * 4))
        }
    })

    it("allocates each signed player to only one team and supports next-season payroll", () => {
        let signed = population.filter(pls => pls.teamId)
        assert.equal(signed.length, teamsPerLeague * leagueCount * DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize)
        assert.equal(new Set(signed.map(pls => pls.playerId)).size, signed.length)
        for (let tls of records) {
            let roster = signed.filter(pls => pls.teamId == tls.teamId)
            let nextPayroll = roster.reduce((total, pls) => total + playerService.estimateNextSeasonSalary(pls.player, tls.league.rank), 0n)
            assert.ok(financeService.canSupportNextSeasonPayroll(tls.financeSeason, nextPayroll))
            assert.ok(financeService.calculateProjectedPayroll(roster) <= financeService.getMaximumPayroll(tls.financeSeason))
        }
    })

    it("drafts a full and valid roster with the required lineup and pitching roles", () => {

        for (let tls of records) {
            let roster = population.filter(pls => pls.teamId == tls.teamId)

            assert.equal(roster.length, DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize)
            assert.ok(roster.every(pls => pls.userId == null && pls.contractYear?.salary != null && pls.player.contract.startDate))
            assert.equal(roster.filter(pls => pls.primaryPosition == Position.PITCHER).length, DEFAULT_ROSTER_CONSTRAINTS.minPitchers)

            let lineup = tls.lineups[0]
            assert.equal(tls.hasValidLineup, true)
            assert.equal(lineup.valid, true)
            assert.equal(lineup.order.filter(slot => slot._id).length, 8)
            assert.equal(lineup.order[8].position, Position.PITCHER)
            assert.equal(lineup.rotation.filter(slot => slot._id).length, DEFAULT_ROSTER_CONSTRAINTS.minRotationPitchers)
            assert.equal(lineup.availablePitchers.length, DEFAULT_ROSTER_CONSTRAINTS.minBullpenPitchers)
            assert.equal(lineup.availablePitchers.filter(p => p.role == PitchingRoleType.CLOSER).length, DEFAULT_ROSTER_CONSTRAINTS.minClosers)
            assert.equal(lineup.availablePitchers.filter(p => p.role == PitchingRoleType.SETUP).length, DEFAULT_ROSTER_CONSTRAINTS.minSetupRelievers)
            assert.equal(lineup.availablePitchers.filter(p => p.role == PitchingRoleType.MIDDLE).length, DEFAULT_ROSTER_CONSTRAINTS.minMiddleRelievers)
            assert.equal(lineup.availablePitchers.filter(p => p.role == PitchingRoleType.LONG).length, DEFAULT_ROSTER_CONSTRAINTS.minLongRelievers)
            assert.equal(lineup.availablePitchers.filter(p => p.role == PitchingRoleType.MOP_UP).length, DEFAULT_ROSTER_CONSTRAINTS.minMopUpRelievers)
        }

    })

    it("funds each franchise once and keeps its draft within its available finances", () => {

        for (let tls of records) {
            let roster = population.filter(pls => pls.teamId == tls.teamId)
            let funds = BigInt(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, tls.teamId))
            let annualPayroll = financeService.calculateProjectedPayroll(roster)
            let games = BigInt(tls.financeSeason.totalGamesRemaining)
            assert.ok(funds >= 0n)
            assert.equal(BigInt(tls.financeSeason.expenses.projectedTotal.playerDevelopment), 0n)
            assert.ok(BigInt(tls.financeSeason.profit.projectedRemaining.total) >= financeService.getOperatingReserve(tls.financeSeason))
            assert.ok(roster.filter(pls => !pls.player.contract.isRookie).every(pls => BigInt(pls.contractYear.salary) == playerService.getArbitrationSalary(pls.player.overallRating, undefined, undefined, undefined, tls.league.rank)))
            assert.ok(!offchainEventService.getByTeamId(tls.teamId).some(event => event.contractType == ContractType.DIAMONDS && event.fromTeamId == tls.teamId))
            assert.equal(tls.financeSeason.diamondBalance, funds.toString())
            assert.ok(financeService.getProjectedEndOfSeasonBalance(tls.financeSeason, funds) >= 0n)
            assert.equal(BigInt(tls.financeSeason.expenses.projectedTotal.payroll), annualPayroll / games * games)
            let fundingEvents = offchainEventService.getByTeamId(tls.teamId).filter(event => String(event.source?.type) == "initial-universe-funding")
            assert.equal(fundingEvents.length, 1)
        }

    })

    it("does not generate another population or fund an already drafted season", () => {

        assert.throws(() => service.initializePlayerPopulation(season, date), /Initial player population already exists/)
        assert.equal(playerLeagueSeasonService.getMostRecentBySeason(season).length, population.length)

    })

    after(() => {
        if (schemaService) schemaService.close()
    })

})

