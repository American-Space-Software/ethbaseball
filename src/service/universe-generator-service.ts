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
import { TeamTransactionService } from "./data/team-transaction-service.js"

const HISTORICAL_GAMES_PER_YEAR = 162

@injectable()
class UniverseGeneratorService {

    constructor(private schemaService:SchemaService, private playerService:PlayerService, private playerLeagueSeasonService:PlayerLeagueSeasonService, private teamService:TeamService, private teamLeagueSeasonService:TeamLeagueSeasonService, private offchainEventService:OffchainEventService, private financeService:FinanceService, private teamTransactionService:TeamTransactionService) {}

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

            let extraPositions:Position[] = []
            while (extraPositions.length < MINIMUM_PLAYER_POOL) {
                extraPositions.push(...this.teamService.listRequiredRosterSpots([]))
            }
            let positions = faker.helpers.shuffle([...required, ...extraPositions.slice(0, MINIMUM_PLAYER_POOL)])
            let rookies = Math.floor(positions.length * .05)
            let preArbitration = Math.floor(positions.length * .10)
            let arbitration = Math.floor(positions.length * .25)

            for (let i = 0; i < positions.length; i++) {
                let serviceYears:number | null = null
                if (i < rookies) {
                    serviceYears = 0
                } else if (i < rookies + preArbitration) {
                    serviceYears = faker.number.int({ min: 1, max: 2 })
                } else if (i < rookies + preArbitration + arbitration) {
                    serviceYears = faker.number.int({ min: 3, max: 6 })
                }

                let player = this.generatePlayer(positions[i], date, serviceYears)
                this.playerService.put(player)
                result.push(this.playerLeagueSeasonService.createPlayerLeagueSeason(player, season, 1, date))
            }

            return result

        })

    }

    public generatePlayer(position:Position, date:Date, serviceYears:number | null): Player {

        if (serviceYears != null && (!Number.isInteger(serviceYears) || serviceYears < 0 || serviceYears > 6)) {
            throw new Error("Invalid controlled service time.")
        }

        let player = this.playerService.scoutPlayer({
            onDate: date.toISOString().slice(0, 10),
            type: position
        })

        player.age = serviceYears == null ? this.generateAge() : 18 + serviceYears + faker.number.int({ min: 0, max: 4 })
        let experience = this.generateExperience(serviceYears == null ? player.age : 18 + serviceYears, position)
        player.totalExperience = experience.toString()
        player.potentialOverallRating = this.playerService.experienceToOverallRating(experience)
        this.playerService.updateHittingPitchingRatings(player)

        if (serviceYears != null) {
            this.playerService.createRookieContract(player)
            player.contract.years = player.contract.years.slice(serviceYears)
            player.contract.years[0].salary = this.playerService.getControlledPlayerSalary(player, 1).toString()
            player.lastTeamChange = date.toISOString()
        } else {
            player.lastTeamChange = this.generateFreeAgentDate(date).toISOString()
            let daysFreeAgent = this.playerService.getDaysFreeAgent(player, null, date)
            this.playerService.createFreeAgentContract(player, PLAYER_LEAGUE_AVERAGE_RATING, daysFreeAgent, this.playerService.getYearsContractAsk(player.age, player.overallRating))
        }

        return player

    }

    public generateAge(): number {

        let range = faker.helpers.weightedArrayElement([
            { weight: 27, value: [25, 26] },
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

            team.developmentStrategy.budgetPercent = 0
            this.teamService.put(team)
            this.financeService.setFinancialProjections(tls, tls.league, tls.city, tls.stadium, 0n, 0)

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
        type Quote = { candidate:PlayerLeagueSeason, salary:bigint, futureSalary:bigint }
        type Slot = { position:Position, quote?:Quote }
        let teams = this.teamLeagueSeasonService.listBySeason(season)
        let available = new Set<string>()
        let candidates = this.playerLeagueSeasonService.getFreeAgentsBySeason(season, [...new Set([...positions.values()].flat())], "overallRating", "DESC").filter(candidate => candidate.player && !candidate.player.isRetired && !candidate.player.contract?.startDate && !candidate.teamId && !candidate.userId)
        for (let candidate of candidates) available.add(candidate.playerId)

        let plans = teams.map(tls => {
            let team = tls.team ?? this.teamService.get(tls.teamId)
            let required = positions.get(tls.teamId)
            if (!team || !tls.league || !required) throw new Error("Missing initial draft team or positions.")
            let negotiatedPicks = Math.max(0, 20 - tls.league.rank * 4)
            let slots:Slot[] = faker.helpers.shuffle([...required]).map(position => ({ position: position }))
            let funds = BigInt(this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id))
            let budget = BigInt(tls.financeSeason.revenue.projectedTotal.total) - BigInt(tls.financeSeason.expenses.projectedTotal.stadiumLease) - this.financeService.getCashReserve(tls.financeSeason)
            let maximumPayroll = this.financeService.getMaximumPayroll(tls.financeSeason)
            if (budget > maximumPayroll) budget = maximumPayroll
            return { tls: tls, team: team, slots: slots, negotiatedPicks: negotiatedPicks, funds: funds, budget: budget, payroll: 0n, futurePayroll: 0n }
        }).sort((a, b) => a.tls.league.rank - b.tls.league.rank || (a.budget < b.budget ? -1 : a.budget > b.budget ? 1 : 0))

        let quotesByRank = new Map<number, Map<Position, Quote[]>>()
        for (let rank of new Set(plans.map(plan => plan.tls.league.rank))) {
            let quotes = new Map<Position, Quote[]>()
            for (let candidate of candidates) {
                let salary = this.playerService.getFreeAgentQuote(candidate, date, rank, true).salary
                let futureSalary = this.playerService.estimateNextSeasonSalary(candidate.player, rank, salary)
                let list = quotes.get(candidate.primaryPosition) ?? []
                list.push({ candidate: candidate, salary: salary, futureSalary: futureSalary })
                quotes.set(candidate.primaryPosition, list)
            }
            for (let list of quotes.values()) list.sort((a, b) => {
                let costA = a.salary > a.futureSalary ? a.salary : a.futureSalary
                let costB = b.salary > b.futureSalary ? b.salary : b.futureSalary
                return costA < costB ? -1 : costA > costB ? 1 : a.salary < b.salary ? -1 : a.salary > b.salary ? 1 : 0
            })
            quotesByRank.set(rank, quotes)
        }

        // Reserve mandatory veterans first, then protect cheaper players for lower leagues.
        for (let negotiatedOnly of [true, false]) {
            let ranks = [...quotesByRank.keys()].sort((a, b) => negotiatedOnly ? a - b : b - a)
            for (let rank of ranks) {
                let leaguePlans = plans.filter(plan => plan.tls.league.rank == rank)
                for (let index = 0; index < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize; index++) {
                    for (let plan of leaguePlans) {
                        if (negotiatedOnly && index >= plan.negotiatedPicks) continue
                        let slot:Slot | undefined
                        let quote:Quote | undefined
                        for (let candidateSlot of plan.slots) {
                            if (candidateSlot.quote) continue
                            let candidateQuote = quotesByRank.get(rank)?.get(candidateSlot.position)?.find(quote => available.has(quote.candidate.playerId) && (!negotiatedOnly || !quote.candidate.player.contract.isRookie))
                            if (!candidateQuote) continue
                            let cost = candidateQuote.salary > candidateQuote.futureSalary ? candidateQuote.salary : candidateQuote.futureSalary
                            let previousCost = quote ? (quote.salary > quote.futureSalary ? quote.salary : quote.futureSalary) : undefined
                            if (previousCost != null && cost >= previousCost) continue
                            slot = candidateSlot
                            quote = candidateQuote
                        }
                        if (!slot || !quote) {
                            if (!negotiatedOnly && plan.slots.every(slot => slot.quote)) continue
                            throw new Error("Unable to allocate initial " + (negotiatedOnly ? "negotiated contract" : "roster position") + " for " + plan.team._id)
                        }
                        slot.quote = quote
                        available.delete(quote.candidate.playerId)
                        plan.payroll += quote.salary
                        plan.futurePayroll += quote.futureSalary
                    }
                }
            }
        }

        let preservesNegotiatedMinimum = (plan:typeof plans[number], previous:Quote, replacement:Quote): boolean => {
            let count = plan.slots.filter(slot => slot.quote && !slot.quote.candidate.player.contract.isRookie).length
            return count - Number(!previous.candidate.player.contract.isRookie) + Number(!replacement.candidate.player.contract.isRookie) >= plan.negotiatedPicks
        }

        // Repair an over-budget baseline with same-position swaps. A donor must
        // remain affordable, and both rosters must retain their negotiated-contract minimum.
        for (let plan of [...plans].reverse()) {
            let finance = plan.tls.financeSeason
            let rank = plan.tls.league.rank
            let currentBudget = BigInt(finance.profit.projectedRemaining.total) - this.financeService.getOperatingReserve(finance)
            let maximumPayroll = this.financeService.getMaximumPayroll(finance)
            if (currentBudget > maximumPayroll) currentBudget = maximumPayroll
            let deficit = (payroll:bigint, futurePayroll:bigint): bigint => (payroll > currentBudget ? payroll - currentBudget : 0n) + (futurePayroll > plan.budget ? futurePayroll - plan.budget : 0n)
            while (!this.financeService.canSupportNextSeasonPayroll(finance, plan.futurePayroll) || !this.financeService.canAffordSustainableTransaction(finance, plan.funds, 0n, plan.payroll)) {
                let best: { slot:Slot, donor:typeof plan, donorSlot:Slot, incoming:Quote, outgoing:Quote, improvement:bigint } | undefined
                let before = deficit(plan.payroll, plan.futurePayroll)
                for (let slot of plan.slots) {
                    let previous = slot.quote!
                    for (let donor of plans) {
                        if (donor == plan) continue
                        let donorRank = donor.tls.league.rank
                        for (let donorSlot of donor.slots) {
                            if (donorSlot.position != slot.position) continue
                            let other = donorSlot.quote!
                            if (!preservesNegotiatedMinimum(plan, previous, other)) continue
                            if (!preservesNegotiatedMinimum(donor, other, previous)) continue
                            let incoming = quotesByRank.get(rank)?.get(slot.position)?.find(quote => quote.candidate.playerId == other.candidate.playerId)
                            let outgoing = quotesByRank.get(donorRank)?.get(slot.position)?.find(quote => quote.candidate.playerId == previous.candidate.playerId)
                            if (!incoming || !outgoing) continue
                            let improvement = before - deficit(plan.payroll - previous.salary + incoming.salary, plan.futurePayroll - previous.futureSalary + incoming.futureSalary)
                            if (improvement <= 0n || (best && improvement <= best.improvement)) continue
                            if (!this.financeService.canSupportNextSeasonPayroll(donor.tls.financeSeason, donor.futurePayroll - other.futureSalary + outgoing.futureSalary)) continue
                            if (!this.financeService.canAffordSustainableTransaction(donor.tls.financeSeason, donor.funds, 0n, donor.payroll - other.salary + outgoing.salary)) continue
                            best = { slot: slot, donor: donor, donorSlot: donorSlot, incoming: incoming, outgoing: outgoing, improvement: improvement }
                        }
                    }
                }
                if (!best) break
                plan.payroll += best.incoming.salary - best.slot.quote!.salary
                plan.futurePayroll += best.incoming.futureSalary - best.slot.quote!.futureSalary
                best.donor.payroll += best.outgoing.salary - best.donorSlot.quote!.salary
                best.donor.futurePayroll += best.outgoing.futureSalary - best.donorSlot.quote!.futureSalary
                best.slot.quote = best.incoming
                best.donorSlot.quote = best.outgoing
            }
        }

        // Validate the complete baseline before upgrading or signing any player.
        for (let plan of plans) {
            if (!this.financeService.canSupportNextSeasonPayroll(plan.tls.financeSeason, plan.futurePayroll) || !this.financeService.canAffordSustainableTransaction(plan.tls.financeSeason, plan.funds, 0n, plan.payroll)) {
                for (let rank of quotesByRank.keys()) {
                    let leaguePlans = plans.filter(current => current.tls.league.rank == rank)
                    let quotes = [...quotesByRank.get(rank)!.values()].flat()
                    let negotiated = quotes.filter(quote => !quote.candidate.player.contract.isRookie).sort((a, b) => a.salary < b.salary ? -1 : a.salary > b.salary ? 1 : 0)
                    let required = leaguePlans.reduce((sum, current) => sum + current.negotiatedPicks, 0)
                    let minimumNegotiatedPayroll = negotiated.slice(0, required).reduce((sum, quote) => sum + quote.salary, 0n)
                    console.log("INITIAL DRAFT BUDGET", { rank: rank, teams: leaguePlans.length, negotiatedRequired: required, negotiatedAvailable: negotiated.length, minimumNegotiatedPayroll: minimumNegotiatedPayroll.toString(), totalBudget: leaguePlans.reduce((sum, current) => sum + current.budget, 0n).toString(), allocatedPayroll: leaguePlans.reduce((sum, current) => sum + current.payroll, 0n).toString(), allocatedFuturePayroll: leaguePlans.reduce((sum, current) => sum + current.futurePayroll, 0n).toString() })
                }
                throw new Error("Unaffordable initial roster allocation for " + plan.team._id + " (rank " + plan.tls.league.rank + ", payroll " + plan.payroll + ", next payroll " + plan.futurePayroll + ", budget " + plan.budget + ")")
            }
        }

        // Upgrade in round order, without taking players reserved by other teams.
        // Released baseline players become available for later upgrades.
        for (let rank of [...quotesByRank.keys()].sort((a, b) => a - b)) {
            let leaguePlans = plans.filter(plan => plan.tls.league.rank == rank)
            let quotes = quotesByRank.get(rank)!
            for (let list of quotes.values()) list.sort((a, b) => b.candidate.overallRating - a.candidate.overallRating)
            for (let index = 0; index < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize; index++) {
                for (let plan of leaguePlans) {
                    let slot = plan.slots[index]
                    let previous = slot?.quote
                    if (!previous) continue
                    let upgrade = quotes.get(slot.position)?.find(quote => {
                        if (!available.has(quote.candidate.playerId) || quote.candidate.overallRating <= previous.candidate.overallRating || !preservesNegotiatedMinimum(plan, previous, quote)) return false
                        let payroll = plan.payroll - previous.salary + quote.salary
                        let futurePayroll = plan.futurePayroll - previous.futureSalary + quote.futureSalary
                        return this.financeService.canSupportNextSeasonPayroll(plan.tls.financeSeason, futurePayroll) && this.financeService.canAffordSustainableTransaction(plan.tls.financeSeason, plan.funds, 0n, payroll)
                    })
                    if (!upgrade) continue
                    available.add(previous.candidate.playerId)
                    available.delete(upgrade.candidate.playerId)
                    slot.quote = upgrade
                    plan.payroll += upgrade.salary - previous.salary
                    plan.futurePayroll += upgrade.futureSalary - previous.futureSalary
                }
            }
        }

        for (let plan of plans) {
            for (let slot of plan.slots) {
                if (!slot.quote) throw new Error("Initial roster allocation is incomplete.")
                result.push(this.teamTransactionService.signFreeAgent(plan.team, slot.quote.candidate.player, season, date, undefined, true))
            }
        }

        for (let tls of this.teamLeagueSeasonService.listBySeason(season)) {

            let team = tls.team ?? this.teamService.get(tls.teamId)
            if (!team) throw new Error("Team not found.")
            let roster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)
            if (roster.length != DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize || !tls.hasValidLineup) {
                throw new Error("Initial draft produced an invalid roster for " + team._id)
            }

            let negotiatedPicks = Math.max(0, 20 - tls.league.rank * 4)
            if (roster.filter(pls => !pls.player.contract.isRookie).length < negotiatedPicks) throw new Error("Initial draft produced too few negotiated contracts for " + team._id)

            if (this.financeService.calculateProjectedPayroll(roster) > this.financeService.getMaximumPayroll(tls.financeSeason)) throw new Error("Initial draft exceeded payroll budget for " + team._id)

            let balance = BigInt(this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id))
            if (balance < 0n || this.financeService.getProjectedEndOfSeasonBalance(tls.financeSeason, balance) < 0n) {
                throw new Error("Initial draft produced an unaffordable roster for " + team._id)
            }

            tls.financeSeason.diamondBalance = balance.toString()
            this.teamLeagueSeasonService.put(tls)

        }

        return result

    }

}

export { UniverseGeneratorService }

