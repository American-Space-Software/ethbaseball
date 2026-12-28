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
    const teamsPerLeague = 8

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
        endDate.setUTCDate(endDate.getUTCDate() + 41)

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
        universeService.runLeagueGenerator(universe, season, 1, "Draft League", teamsPerLeague)

        assert.equal(playerLeagueSeasonService.getMostRecentBySeason(season).length, 0)

        service.initializePlayerPopulation(season, date)

        records = teamLeagueSeasonService.listBySeason(season)
        population = playerLeagueSeasonService.getMostRecentBySeason(season)

    })

    it("creates a single shared population with enough players to fill every team", () => {

        assert.equal(records.length, teamsPerLeague)
        assert.equal(population.length, MINIMUM_PLAYER_POOL + teamsPerLeague * DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize)
        assert.equal(new Set(population.map(pls => pls.playerId)).size, population.length)
        assert.equal(population.filter(pls => !pls.teamId).length, MINIMUM_PLAYER_POOL)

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

    it("creates varied service time and arbitration prospects instead of starting all controlled players at year one", () => {
        const controlled = population.filter(pls => pls.player.contract.isRookie)
        const drafted = controlled.filter(pls => pls.teamId)
        assert.ok(new Set(drafted.map(pls => pls.age)).size >= 3)
        assert.ok(new Set(drafted.map(pls => pls.player.contract.years.length)).size >= 3)
        assert.ok(controlled.some(pls => pls.player.contract.years[0].isArbitration))
        assert.ok(controlled.some(pls => pls.player.contract.years[0].isPreArbitration))
        for (const pls of drafted) {
            const tls = records.find(record => record.teamId == pls.teamId)
            assert.equal(BigInt(pls.contractYear.salary), playerService.getControlledPlayerSalary(pls.player, tls.league.rank))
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
