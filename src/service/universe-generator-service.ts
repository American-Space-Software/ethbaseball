import { injectable } from "inversify"
import { faker } from "@faker-js/faker"
import { v4 as uuidv4 } from "uuid"
import { Position } from "baseball-sim-engine"

import { Player, PlayerLeagueSeason, Season, TeamLeagueSeason } from "../repository/dtos.js"
import { ContractType, DEFAULT_ROSTER_CONSTRAINTS, FREE_AGENT_DAYS_TO_FLOOR, MINIMUM_PLAYER_POOL, PLAYER_LEAGUE_AVERAGE_RATING, PLAYER_RETIREMENT_AGE } from "./enums.js"
import { SchemaService } from "./data/schema-service.js"
import { PlayerService } from "./data/player-service.js"
import { PlayerLeagueSeasonService } from "./data/player-league-season-service.js"
import { TeamService } from "./data/team-service.js"
import { TeamLeagueSeasonService } from "./data/team-league-season-service.js"
import { OffchainEventService } from "./data/offchain-event-service.js"
import { FinanceService } from "./finance-service.js"
import { AITeamService, FreeAgentMarket } from "./ai-team-service.js"

const HISTORICAL_GAMES_PER_YEAR = 162

@injectable()
class UniverseGeneratorService {

    constructor(
        private schemaService:SchemaService,
        private playerService:PlayerService,
        private playerLeagueSeasonService:PlayerLeagueSeasonService,
        private teamService:TeamService,
        private teamLeagueSeasonService:TeamLeagueSeasonService,
        private offchainEventService:OffchainEventService,
        private financeService:FinanceService,
        private aiTeamService:AITeamService
    ) {}

    public initializePlayerPopulation(season:Season, date:Date): void {

        this.schemaService.transaction(() => {

            if (season.isInitialized || season.isComplete) throw new Error("Season is already initialized.")
            if (this.playerLeagueSeasonService.getMostRecentBySeason(season).length) throw new Error("Initial player population already exists.")

            let positions = this.getInitialPlayerPositions(season)
            if (!positions.size) throw new Error("There are no teams to draft players.")

            this.generatePlayerPool(season, date, [...positions.values()].flat())
            this.fundInitialTeams(season)
            this.runInitialDraft(season, date, positions)

        })

    }

    public getInitialPlayerPositions(season:Season): Map<string, Position[]> {

        let result = new Map<string, Position[]>()

        for (let tls of this.teamLeagueSeasonService.listBySeason(season)) {

            let team = tls.team ?? this.teamService.get(tls.teamId)
            if (!team) throw new Error("Team not found.")

            let roster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)
            if (roster.length) throw new Error("Initial draft requires empty rosters.")

            result.set(team._id, this.teamService.listRequiredRosterSpots(roster))

        }

        return result

    }

    public generatePlayerPool(season:Season, date:Date, required:Position[]): PlayerLeagueSeason[] {

        return this.schemaService.transaction(() => {

            let result:PlayerLeagueSeason[] = []

            // Every required position has an affordable pre-arbitration option.
            // Spread service time over all three pre-arbitration years, rather than starting everyone at age 18.
            for (let position of required) {
                let serviceYears = faker.number.int({ min: 0, max: 2 })
                result.push(this.generateControlledProspect(position, season, date, serviceYears))
            }

            // Generate a separate, established free-agent population with realistic career experience.
            let positions:Position[] = []
            while (positions.length < MINIMUM_PLAYER_POOL) {
                positions.push(...this.teamService.listRequiredRosterSpots([]))
            }

            for (let position of positions.slice(0, MINIMUM_PLAYER_POOL)) {
                let player = this.generatePlayer(position, date)
                this.playerService.put(player)
                result.push(this.playerLeagueSeasonService.createPlayerLeagueSeason(player, season, 1))
            }

            return result

        })

    }

    public generatePlayer(position:Position, date:Date): Player {

        let player = this.playerService.scoutPlayer({
            onDate: date.toISOString().slice(0, 10),
            type: position
        })

        player.age = this.generateAge()
        let experience = this.generateExperience(player.age, position)
        player.totalExperience = experience.toString()
        player.potentialOverallRating = this.playerService.experienceToOverallRating(experience)
        this.playerService.updateHittingPitchingRatings(player)

        let releaseDate = this.generateFreeAgentDate(date)
        player.lastTeamChange = releaseDate.toISOString()
        let daysFreeAgent = this.playerService.getDaysFreeAgent(player, null, date)

        // Established young players can still be in their arbitration years.
        if (player.age < 25) {
            this.playerService.createRookieContract(player)
            player.contract.years = player.contract.years.slice(player.age - 18)
            player.contract.years[0].salary = this.playerService.getControlledPlayerSalary(player, 1).toString()
        } else {
            this.playerService.createFreeAgentContract(player, PLAYER_LEAGUE_AVERAGE_RATING, daysFreeAgent, this.playerService.getYearsContractAsk(player.age))
        }

        return player

    }

    public generateControlledProspect(position:Position, season:Season, date:Date, serviceYears:number = 0): PlayerLeagueSeason {

        if (!Number.isInteger(serviceYears) || serviceYears < 0 || serviceYears > 2) throw new Error("Invalid pre-arbitration service time.")

        let player = this.playerService.scoutPlayer({
            onDate: date.toISOString().slice(0, 10),
            type: position
        })

        player.age = 18 + serviceYears + faker.number.int({ min: 0, max: 4 })
        let experience = this.generateExperience(18 + serviceYears, position)
        player.totalExperience = experience.toString()
        player.potentialOverallRating = this.playerService.experienceToOverallRating(experience)
        this.playerService.updateHittingPitchingRatings(player)
        this.playerService.createRookieContract(player)
        player.contract.years = player.contract.years.slice(serviceYears)
        player.contract.years[0].salary = this.playerService.getControlledPlayerSalary(player, 1).toString()
        player.lastTeamChange = date.toISOString()
        this.playerService.put(player)

        return this.playerLeagueSeasonService.createPlayerLeagueSeason(player, season, 1)

    }

    public replenishRookieProspects(season:Season, date:Date): PlayerLeagueSeason[] {
        let prospects:PlayerLeagueSeason[] = []

        // Supply a new prospect for each open roster spot following contract expiration and retirement.
        for (let tls of this.teamLeagueSeasonService.listBySeason(season)) {
            let team = tls.team ?? this.teamService.get(tls.teamId)
            if (!team) throw new Error("Team not found.")
            const roster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)
            for (let position of this.teamService.listRequiredRosterSpots(roster)) {
                prospects.push(this.generateControlledProspect(position, season, date))
            }
        }

        return prospects
    }

    public generateAge(): number {

        let range = faker.helpers.weightedArrayElement([
            { weight: 15, value: [18, 22] },
            { weight: 27, value: [23, 26] },
            { weight: 31, value: [27, 30] },
            { weight: 19, value: [31, 34] },
            { weight: 8, value: [35, 39] }
        ])

        return Math.min(PLAYER_RETIREMENT_AGE - 1, faker.number.int({ min: range[0], max: range[1] }))

    }

    public generateExperience(age:number, position:Position): bigint {

        let isPitcher = position == Position.PITCHER
        let gamesPerYear = isPitcher ? Math.floor(HISTORICAL_GAMES_PER_YEAR / 5) : HISTORICAL_GAMES_PER_YEAR
        let averageXP = (this.playerService.getExperiencePerGame(true, isPitcher) + this.playerService.getExperiencePerGame(false, isPitcher)) / 2n
        let participation = faker.number.int({ min: 35, max: 100 })
        let experience = 0n

        for (let year = 18; year < age; year++) {
            let learning = BigInt(Math.round(this.playerService.getAgeLearningModifier(year) * 100))
            experience += averageXP * BigInt(gamesPerYear) * BigInt(participation) * learning / 10000n
        }

        return experience

    }

    public generateFreeAgentDate(date:Date): Date {

        let result = new Date(date)
        result.setUTCDate(result.getUTCDate() - faker.number.int({ min: 0, max: FREE_AGENT_DAYS_TO_FLOOR }))
        return result

    }

    public fundInitialTeams(season:Season): void {

        for (let tls of this.teamLeagueSeasonService.listBySeason(season)) {

            let team = tls.team ?? this.teamService.get(tls.teamId)
            if (!team || !tls.league) throw new Error("Team or league not found.")
            let balance = BigInt(this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id))
            if (balance != 0n) throw new Error("Initial team already has funds.")

            this.financeService.setFinancialProjections(tls, tls.league, tls.city, tls.stadium, 0n, team.developmentStrategy.budgetPercent)

            // First-year operating reserve: one projected season of gross revenue.
            let revenue = BigInt(tls.financeSeason.revenue.projectedTotal.total)
            if (revenue <= 0n) throw new Error("Initial team has no projected revenue.")

            // A short season or a small market may require a larger minimum operating reserve.
            let minimumPayroll = this.playerService.getRookieSalary(tls.league.rank) * BigInt(DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize)
            let minimumExpenses = BigInt(tls.financeSeason.expenses.projectedTotal.total) + minimumPayroll
            let funding = revenue > minimumExpenses ? revenue : minimumExpenses
            this.offchainEventService.createTeamMintEvent(team._id, funding.toString(), { type: "initial-universe-funding" } as any, uuidv4())

            tls.financeSeason.diamondBalance = this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id).toString()
            this.teamLeagueSeasonService.put(tls)

        }

    }

    public runInitialDraft(season:Season, date:Date, positions:Map<string, Position[]>): PlayerLeagueSeason[] {

        let result:PlayerLeagueSeason[] = []
        let market = this.aiTeamService.loadFreeAgentMarket(season)

        while ([...positions.values()].some(required => required.length > 0)) {
            let round = this.runDraftRound(season, date, positions, market)
            if (!round.length) throw new Error("Initial draft cannot advance.")
            result.push(...round)
        }

        for (let tls of this.teamLeagueSeasonService.listBySeason(season)) {

            let team = tls.team ?? this.teamService.get(tls.teamId)
            if (!team) throw new Error("Team not found.")
            let roster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)
            if (roster.length != DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize || !tls.hasValidLineup) {
                throw new Error("Initial draft produced an invalid roster for " + team._id)
            }

            let balance = BigInt(this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id))
            if (balance < 0n || this.financeService.getProjectedEndOfSeasonBalance(tls.financeSeason, balance) < 0n) {
                throw new Error("Initial draft produced an unaffordable roster for " + team._id)
            }

            tls.financeSeason.diamondBalance = balance.toString()
            this.teamLeagueSeasonService.put(tls)

        }

        return result

    }

    public runDraftRound(season:Season, date:Date, positions:Map<string, Position[]>, market:FreeAgentMarket): PlayerLeagueSeason[] {

        let teams:TeamLeagueSeason[] = faker.helpers.shuffle(this.teamLeagueSeasonService.listBySeason(season))
        let signed:PlayerLeagueSeason[] = []

        for (let tls of teams) {

            let required = positions.get(tls.teamId)
            if (!required?.length) continue

            let team = tls.team ?? this.teamService.get(tls.teamId)
            if (!team || !tls.league) throw new Error("Team or league not found.")
            let reserve = this.playerService.getRookieSalary(tls.league.rank) * BigInt(required.length - 1)
            let position = required[0]

            let assigned = this.aiTeamService.signRosterVacancy(team, tls, position, season, date, market, reserve)
            if (!assigned) throw new Error("Unable to draft " + position + " for " + team._id)

            required.shift()
            signed.push(assigned)

        }

        return signed

    }

}

export { UniverseGeneratorService }
