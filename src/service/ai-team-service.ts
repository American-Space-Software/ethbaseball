import { injectable } from "inversify"
import { Position } from "baseball-sim-engine"
import { ethers } from "ethers"

import { Team, TeamLeagueSeason, PlayerLeagueSeason, Season, TeamMarketOffer } from "../repository/dtos.js"
import { AVG_AAV_CONTRACT, MIN_AAV_CONTRACT, PLAYER_LEAGUE_AVERAGE_RATING, DEFAULT_ROSTER_CONSTRAINTS, ContractType, PlayerTradeStatus, TeamMarketOfferStatus } from "./enums.js"
import { TeamService } from "./data/team-service.js"
import { PlayerService } from "./data/player-service.js"
import { TeamLeagueSeasonService } from "./data/team-league-season-service.js"
import { PlayerLeagueSeasonService } from "./data/player-league-season-service.js"
import { TeamTransactionService } from "./data/team-transaction-service.js"
import { TeamMarketOfferService } from "./data/team-market-offer-service.js"
import { OffchainEventService } from "./data/offchain-event-service.js"
import { SchemaService } from "./data/schema-service.js"
import { FinanceService } from "./finance-service.js"

const LEAGUE_AVERAGE_SALARY = ethers.parseUnits(AVG_AAV_CONTRACT.toString(), "ether")
const ROOKIE_SALARY = ethers.parseUnits(MIN_AAV_CONTRACT.toString(), "ether")

interface TradeBuyer {
    team: Team
    tls: TeamLeagueSeason
    roster: PlayerLeagueSeason[]
    pendingIds: Set<string>
}

interface FreeAgentMarket {
    players: Map<Position, PlayerLeagueSeason[]>
    prices: Map<string, Map<number, { salary:bigint, signingCost:bigint }>>
    salaries: Map<string, bigint>
    nextPayrolls: Map<string, bigint>
    nextSalaries: Map<string, bigint>
    rosters?: Map<string, PlayerLeagueSeason[]>
    balances?: Map<string, bigint>
}

@injectable()
class AITeamService {

    constructor(private teamService:TeamService, private playerService:PlayerService, private teamLeagueSeasonService:TeamLeagueSeasonService, private playerLeagueSeasonService:PlayerLeagueSeasonService, private teamTransactionService:TeamTransactionService, private teamMarketOfferService:TeamMarketOfferService, private offchainEventService:OffchainEventService, private financeService:FinanceService, private schemaService:SchemaService) {}

    public runDailyManagement(season:Season, date:Date): void {

        this.teamTransactionService.cancelExpiredMarketOffers(date)

        if (!season.isComplete) {

            let teams = this.teamService.listUnownedTeamsBySeason(season)
            let freeAgentMarket = this.loadFreeAgentMarket(season)
            freeAgentMarket.rosters = new Map(teams.map(team => [team._id, [] as PlayerLeagueSeason[]]))
            for (let pls of this.playerLeagueSeasonService.getMostRecentByTeamsSeason(teams, season)) {
                if (pls.teamId) freeAgentMarket.rosters.get(pls.teamId)?.push(pls)
            }
            freeAgentMarket.balances = this.offchainEventService.getBalancesForTeamIds(ContractType.DIAMONDS, teams.map(team => team._id))

            // Rotate priority randomly so the same teams do not always get the first choice of free agents.
            for (let i = teams.length - 1; i > 0; i--) {
                let j = Math.floor(Math.random() * (i + 1))
                let team = teams[i]
                teams[i] = teams[j]
                teams[j] = team
            }

            for (let team of teams) {
                this.processIncomingOffers(team, season, date, freeAgentMarket)
                let tls = this.teamLeagueSeasonService.getByTeamSeason(team, season)
                if (tls) this.updateTradeStrategies(team, tls, this.getRoster(team, season, freeAgentMarket), season, date, freeAgentMarket)
            }

            // All teams have had an opportunity to identify players they want to trade.
            let market = this.playerLeagueSeasonService.getMostRecentBySeason(season)
            let buyers = this.indexTradeBuyers(teams, season, freeAgentMarket)

            for (let team of teams) {
                let tls = this.teamLeagueSeasonService.getByTeamSeason(team, season)
                if (tls) this.generateTradeOffers(team, tls, season, date, market, freeAgentMarket, buyers)
            }

            if (Math.floor(date.getTime() / 86400000) % 7 == 0) this.generatePackageOffers(teams, season, date, freeAgentMarket)

            for (let team of teams) {
                this.processIncomingOffers(team, season, date, freeAgentMarket)
            }

            for (let team of teams) {
                let tls = this.teamLeagueSeasonService.getByTeamSeason(team, season)
                if (tls) {
                    this.manageTeam(team, season, date, freeAgentMarket)
                    this.manageFinances(team, tls, season, freeAgentMarket)
                }
            }

        }

        this.teamTransactionService.cleanUpCancelledMarketOffers()

    }

    private manageTeam(team:Team, season:Season, date:Date, freeAgentMarket?:FreeAgentMarket): void {

        let tls = this.teamLeagueSeasonService.getByTeamSeason(team, season)
        if (!tls) return

        let current = this.teamService.get(team._id)
        if (!current || current.userId) return

        let budget = this.determineDevelopmentBudgetPercent(current, tls, season, freeAgentMarket)

        if (budget < current.developmentStrategy.budgetPercent) {
            this.teamTransactionService.updateDevelopmentBudget(current, season, budget)
            tls = this.teamLeagueSeasonService.getByTeamSeason(current, season)!
        }

        this.fillRosterVacancies(current, tls, season, date, freeAgentMarket)

        tls = this.teamLeagueSeasonService.getByTeamSeason(current, season)!
        let roster = this.getRoster(current, season, freeAgentMarket)

        // Do not spend money replacing players while mandatory roster vacancies remain.
        if (this.teamService.listRequiredRosterSpots(roster).length) return

        this.processReleaseCandidates(current, tls, season, date, freeAgentMarket)

        tls = this.teamLeagueSeasonService.getByTeamSeason(current, season)!
        roster = this.getRoster(current, season, freeAgentMarket)
        if (this.teamService.optimizeLineup(current, tls, roster, date)) this.teamLeagueSeasonService.put(tls)

    }

    private manageFinances(team:Team, tls:TeamLeagueSeason, season:Season, freeAgentMarket?:FreeAgentMarket): void {

        let current = this.teamService.get(team._id)
        if (!current || current.userId) return

        let budget = this.determineDevelopmentBudgetPercent(current, tls, season, freeAgentMarket)

        if (budget != current.developmentStrategy.budgetPercent) {
            this.teamTransactionService.updateDevelopmentBudget(current, season, budget)
        }

    }

    private determineDevelopmentBudgetPercent(team:Team, tls:TeamLeagueSeason, season:Season, freeAgentMarket?:FreeAgentMarket): number {

        let finance = tls.financeSeason

        if (!finance.totalGamesRemaining) {
            return this.financeService.getEffectiveDevelopmentBudgetPercent(team.developmentStrategy.budgetPercent)
        }

        const required = this.teamService.listRequiredRosterSpots(this.getRoster(team, season, freeAgentMarket))
        let reservedPayroll = this.playerService.getRookieSalary(tls.league.rank) * BigInt(required.length)

        return this.financeService.getAffordableDevelopmentBudgetPercent(finance, this.getFunds(team, freeAgentMarket), reservedPayroll)

    }

    private fillRosterVacancies(team:Team, tls:TeamLeagueSeason, season:Season, date:Date, freeAgentMarket?:FreeAgentMarket): void {

        let roster = this.getRoster(team, season, freeAgentMarket)
        let required = this.teamService.listRequiredRosterSpots(roster)

        for (let index = 0; index < required.length; index++) {

            if (roster.length >= DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize) break

            const position = required[index]
            const reserve = this.playerService.getRookieSalary(tls.league.rank) * BigInt(Math.max(0, this.teamService.listRequiredRosterSpots(roster).length - 1))
            if (!this.signRosterVacancy(team, tls, position, season, date, freeAgentMarket, reserve)) continue

            tls = this.teamLeagueSeasonService.getByTeamSeason(team, season)!
            roster = this.getRoster(team, season, freeAgentMarket)

        }

    }

    public signRosterVacancy(team:Team, tls:TeamLeagueSeason, position:Position, season:Season, date:Date, market?:FreeAgentMarket, reservedPayroll?:bigint): PlayerLeagueSeason | undefined {
        let roster = this.getRoster(team, season, market)
        if (roster.length >= DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize) return undefined
        if (this.teamService.listRequiredRosterSpots([...roster, { primaryPosition: position } as PlayerLeagueSeason]).length >=
            this.teamService.listRequiredRosterSpots(roster).length) return undefined

        let candidate = this.findFreeAgent(team, tls, position, season, date, undefined, 0n, market, reservedPayroll)
        let assigned = this.schemaService.transaction(() => {
            if (!candidate) {
                let player = this.playerService.scoutPlayer({
                    onDate: date.toISOString().slice(0, 10),
                    type: position
                })
                this.playerService.createRookieContract(player)
                player.contract.years[0].salary = this.playerService.getRookieSalary(1).toString()
                player.lastTeamChange = date.toISOString()
                player = this.playerService.put(player)
                candidate = this.playerLeagueSeasonService.createPlayerLeagueSeason(player, season, 1, date)
            }
            if (!candidate.player) throw new Error("Free agent player not found.")
            return this.teamTransactionService.signFreeAgent(team, candidate.player, season, date)
        })
        if (!assigned) return undefined
        this.refreshAfterTransaction(season, market, [team])
        if (market && candidate) this.removeFreeAgent(market, candidate)
        return assigned
    }

    private getRoster(team:Team, season:Season, market?:FreeAgentMarket): PlayerLeagueSeason[] {
        return market?.rosters?.get(team._id) ?? this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)
    }

    private getFunds(team:Team, market?:FreeAgentMarket): bigint {
        return market?.balances?.get(team._id) ?? BigInt(this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id))
    }

    private refreshAfterTransaction(season:Season, market:FreeAgentMarket | undefined, teams:Team[]): void {
        if (market) {
            for (let team of teams) market.nextPayrolls.delete(team._id)
            market.nextSalaries.clear()
        }
        if (market?.rosters) {
            for (let team of teams) {
                if (market.rosters.has(team._id)) market.rosters.set(team._id, this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season))
            }
        }
        if (market?.balances) market.balances = this.offchainEventService.getBalancesForTeamIds(ContractType.DIAMONDS, [...market.balances.keys()])
    }

    public loadFreeAgentMarket(season:Season): FreeAgentMarket {
        let market:FreeAgentMarket = {
            players: new Map(),
            prices: new Map(),
            salaries: new Map(),
            nextPayrolls: new Map(),
            nextSalaries: new Map()
        }
        let positions = Object.values(Position).filter(value => typeof value == typeof Position.CATCHER) as Position[]
        for (let candidate of this.playerLeagueSeasonService.getFreeAgentsBySeason(season, positions, "overallRating", "DESC")) {
            if (!candidate.player || candidate.player.isRetired || candidate.player.contract?.startDate || candidate.teamId || candidate.userId) continue
            this.addFreeAgent(market, candidate)
        }
        return market
    }

    private addFreeAgent(market:FreeAgentMarket, candidate:PlayerLeagueSeason): void {
        let players = market.players.get(candidate.primaryPosition) ?? []
        players.push(candidate)
        market.players.set(candidate.primaryPosition, players)
        market.prices.delete(candidate.playerId)
    }

    private removeFreeAgent(market:FreeAgentMarket, candidate:PlayerLeagueSeason): void {
        market.players.set(candidate.primaryPosition, (market.players.get(candidate.primaryPosition) ?? []).filter(pls => pls.playerId != candidate.playerId))
        market.prices.delete(candidate.playerId)
    }

    private getFreeAgents(season:Season, position:Position, market?:FreeAgentMarket): PlayerLeagueSeason[] {
        return market ? market.players.get(position) ?? [] : this.playerLeagueSeasonService.getFreeAgentsBySeason(season, [position], "overallRating", "DESC")
    }

    private getMarketQuote(candidate:PlayerLeagueSeason, tls:TeamLeagueSeason, date:Date, market?:FreeAgentMarket): { salary:bigint, signingCost:bigint } {
        const rank = tls.league.rank
        if (!market) return this.playerService.getFreeAgentQuote(candidate, date, rank)
        let prices = market.prices.get(candidate.playerId)
        if (!prices) {
            prices = new Map()
            market.prices.set(candidate.playerId, prices)
        }
        if (!prices.has(rank)) prices.set(rank, this.playerService.getFreeAgentQuote(candidate, date, rank))
        return prices.get(rank)!
    }

    private getMarketSalary(candidate:PlayerLeagueSeason, tls:TeamLeagueSeason, market?:FreeAgentMarket): bigint {
        const rank = tls.league.rank
        const key = rank + ":" + candidate.overallRating
        const cached = market?.salaries.get(key)
        if (cached != null) return cached
        const salary = this.playerService.getArbitrationSalary(candidate.overallRating, PLAYER_LEAGUE_AVERAGE_RATING, LEAGUE_AVERAGE_SALARY, ROOKIE_SALARY, rank)
        market?.salaries.set(key, salary)
        return salary
    }

    private estimateNextSeasonSalary(player:PlayerLeagueSeason, tls:TeamLeagueSeason, market?:FreeAgentMarket, unsignedSalary?:bigint): bigint {
        const key = tls.league.rank + ":" + player.playerId + ":" + (unsignedSalary == null ? "signed" : unsignedSalary.toString())
        const cached = market?.nextSalaries.get(key)
        if (cached != null) return cached
        const salary = this.playerService.estimateNextSeasonSalary(player.player, tls.league.rank, unsignedSalary)
        market?.nextSalaries.set(key, salary)
        return salary
    }

    private estimateNextSeasonPayroll(roster:PlayerLeagueSeason[], tls:TeamLeagueSeason, outgoing?:PlayerLeagueSeason, market?:FreeAgentMarket): bigint {
        let total = market?.nextPayrolls.get(tls.teamId)
        if (total == null) {
            total = roster.reduce((payroll, pls) => payroll + this.estimateNextSeasonSalary(pls, tls, market), 0n)
            market?.nextPayrolls.set(tls.teamId, total)
        }
        return outgoing && roster.some(pls => pls.playerId == outgoing.playerId) ? total - this.estimateNextSeasonSalary(outgoing, tls, market) : total
    }

    private canSupportGuaranteedFreeAgentPrice(candidate:PlayerLeagueSeason, tls:TeamLeagueSeason, salary:bigint, market?:FreeAgentMarket): boolean {

        const contract = candidate.player?.contract
        if (!contract || contract.isRookie || contract.years.length <= 1) return true

        const fairSalary = this.getMarketSalary(candidate, tls, market)
        if (salary <= fairSalary) return true

        // Limit the premium locked into future guaranteed years to one season
        // of fair salary. Do not require all future salaries to be held in cash.
        const futurePremium = (salary - fairSalary) * BigInt(contract.years.length - 1)
        return futurePremium <= fairSalary

    }

    private findFreeAgent(team:Team, tls:TeamLeagueSeason, position:Position, season:Season, date:Date, outgoing?:PlayerLeagueSeason, proceeds:bigint = 0n, freeAgentMarket?:FreeAgentMarket, reservedPayroll?:bigint): PlayerLeagueSeason | undefined {

        let candidates = this.getFreeAgents(season, position, freeAgentMarket)
        let funds = this.getFunds(team, freeAgentMarket)
        let salary = BigInt(outgoing?.contractYear?.salary ?? "0")
        let roster = this.getRoster(team, season, freeAgentMarket)
        let currentPayroll = this.financeService.calculateProjectedPayroll(roster)
        let payrollAfterSale = currentPayroll - (outgoing && roster.some(pls => pls.playerId == outgoing.playerId) ? salary : 0n)
        const futurePayroll = this.estimateNextSeasonPayroll(roster, tls, outgoing, freeAgentMarket)

        let fallback:PlayerLeagueSeason | undefined
        let fallbackCost:bigint | undefined
        let fallbackFutureSalary:bigint | undefined

        for (let candidate of candidates) {

            if (!candidate.player || candidate.player.isRetired || candidate.player.contract?.startDate || candidate.teamId || candidate.userId) continue

            if (outgoing && candidate.overallRating < outgoing.overallRating) continue

            let quote = this.getMarketQuote(candidate, tls, date, freeAgentMarket)
            if (!this.canSupportGuaranteedFreeAgentPrice(candidate, tls, quote.salary, freeAgentMarket)) continue
            let reserve = reservedPayroll ?? 0n
            let payrollChange = quote.salary - salary + reserve

            const cost = -proceeds

            const futureSalary = this.estimateNextSeasonSalary(candidate, tls, freeAgentMarket, quote.salary)
            // A trade replacement is signed after the outgoing player has left.
            // Match the actual signing check against the remaining roster, even if
            // the net payroll change is negative or projected payroll is stale.
            if (this.financeService.canSupportPayrollChange(tls.financeSeason, payrollAfterSale, quote.salary + reserve) &&
                this.financeService.canSupportNextSeasonPayroll(tls.financeSeason, futurePayroll + futureSalary + reserve) &&
                this.financeService.canAffordSustainableTransaction(tls.financeSeason, funds, cost, payrollChange)) {
                return candidate
            }

            // Mandatory positions may be filled at the league minimum even if the
            // team is in deficit, but only with a pre-arbitration contract.
            // Other minimum-priced free agents still need to pass the affordability check.
            const minimumSalary = this.playerService.getRookieSalary(tls.league.rank)
            const emergencyRookie = quote.salary == minimumSalary &&
                this.playerService.isUnsignedPreArbitrationPlayer(candidate.player)
            if (!outgoing && quote.salary <= minimumSalary &&
                (emergencyRookie || (this.financeService.canSupportPayrollChange(tls.financeSeason, currentPayroll, payrollChange) && this.financeService.canAffordTransaction(tls.financeSeason, funds, cost, payrollChange)))) {
                const totalCost = cost + quote.salary
                if (fallbackCost == null || totalCost < fallbackCost || (totalCost == fallbackCost && futureSalary < fallbackFutureSalary!)) {
                    fallback = candidate
                    fallbackCost = totalCost
                    fallbackFutureSalary = futureSalary
                }
            }

        }

        return fallback

    }

    private getReplacementCandidates(team:Team, tls:TeamLeagueSeason, roster:PlayerLeagueSeason[], season:Season, date:Date, freeAgentMarket?:FreeAgentMarket): PlayerLeagueSeason[] {

        let candidates:PlayerLeagueSeason[] = []
        let freeAgents = new Map<Position, PlayerLeagueSeason[]>()

        for (let pls of roster) {

            if (!pls.player?.contract?.startDate || pls.player.isRetired || pls.contractYear?.salary == null) continue

            if (this.calculateContractSurplus(pls, tls) < 0n) {
                candidates.push(pls)
                continue
            }

            if (!freeAgents.has(pls.primaryPosition)) {
                freeAgents.set(pls.primaryPosition, this.getFreeAgents(season, pls.primaryPosition, freeAgentMarket))
            }

            if (this.findReplacement(team, tls, pls, season, date, freeAgents.get(pls.primaryPosition), freeAgentMarket)) {
                candidates.push(pls)
            }

        }

        return candidates

    }

    private calculateContractSurplus(pls:PlayerLeagueSeason, tls:TeamLeagueSeason): bigint {

        return this.playerService.calculateContractSurplus(pls, PLAYER_LEAGUE_AVERAGE_RATING, LEAGUE_AVERAGE_SALARY, ROOKIE_SALARY, tls.league.rank)

    }

    private findReplacement(team:Team, tls:TeamLeagueSeason, outgoing:PlayerLeagueSeason, season:Season, date:Date, freeAgents?:PlayerLeagueSeason[], freeAgentMarket?:FreeAgentMarket): PlayerLeagueSeason | undefined {

        let finance = tls.financeSeason
        let games = finance.totalGamesPlayed + finance.totalGamesRemaining

        if (!outgoing.player?.contract?.startDate || outgoing.contractYear?.salary == null || !games) return undefined

        let funds = this.getFunds(team, freeAgentMarket)
        let dropCost = BigInt(this.playerService.getCostToDrop(outgoing.player, games, finance.totalGamesRemaining))
        let outgoingSalary = BigInt(outgoing.contractYear.salary)
        let outgoingSurplus = this.calculateContractSurplus(outgoing, tls)
        let candidates = freeAgents ?? this.getFreeAgents(season, outgoing.primaryPosition, freeAgentMarket)
        let roster = this.getRoster(team, season, freeAgentMarket)
        let currentPayroll = this.financeService.calculateProjectedPayroll(roster)
        const futurePayroll = this.estimateNextSeasonPayroll(roster, tls, outgoing, freeAgentMarket)

        for (let candidate of candidates) {

            if (candidate.overallRating < outgoing.overallRating) continue
            if (!candidate.player || candidate.player.isRetired || candidate.player.contract?.startDate || candidate.teamId || candidate.userId) continue

            let quote = this.getMarketQuote(candidate, tls, date, freeAgentMarket)
            if (!this.canSupportGuaranteedFreeAgentPrice(candidate, tls, quote.salary, freeAgentMarket)) continue
            let fairSalary = this.getMarketSalary(candidate, tls, freeAgentMarket)

            let betterValue = fairSalary - quote.salary > outgoingSurplus
            let betterPlayerAtFairSalary = candidate.overallRating > outgoing.overallRating && quote.salary <= fairSalary

            if (!betterValue && !betterPlayerAtFairSalary) continue

            const futureSalary = this.estimateNextSeasonSalary(candidate, tls, freeAgentMarket, quote.salary)
            if (this.financeService.canSupportPayrollChange(finance, currentPayroll, quote.salary - outgoingSalary) &&
                this.financeService.canSupportNextSeasonPayroll(finance, futurePayroll + futureSalary) &&
                this.financeService.canAffordSustainableTransaction(finance, funds, dropCost, quote.salary - outgoingSalary)) {
                return candidate
            }

        }

        return undefined

    }

    private updateTradeStrategies(team:Team, tls:TeamLeagueSeason, roster:PlayerLeagueSeason[], season:Season, date:Date, freeAgentMarket?:FreeAgentMarket): void {

        let candidates = new Set(this.getReplacementCandidates(team, tls, roster, season, date, freeAgentMarket).map(pls => pls.playerId))

        for (let pls of roster) {

            let status = this.playerLeagueSeasonService.getPlayerTradeStatus(pls.tradeStrategy, date)

            if (candidates.has(pls.playerId)) {

                if (status == PlayerTradeStatus.RETAIN) {
                    pls.tradeStrategy = {
                        status: PlayerTradeStatus.AVAILABLE,
                        availableSince: date.toISOString()
                    }
                    this.playerLeagueSeasonService.put(pls)
                }

            } else if (status != PlayerTradeStatus.RETAIN) {

                pls.tradeStrategy = {
                    status: PlayerTradeStatus.RETAIN,
                    availableSince: null
                }
                this.playerLeagueSeasonService.put(pls)

            }

        }

    }

    private processReleaseCandidates(team:Team, tls:TeamLeagueSeason, season:Season, date:Date, freeAgentMarket?:FreeAgentMarket): void {

        let roster = this.getRoster(team, season, freeAgentMarket)

        for (let pls of roster) {

            if (!pls.player || pls.contractYear?.salary == null) continue
            if (this.playerLeagueSeasonService.getPlayerTradeStatus(pls.tradeStrategy, date) != PlayerTradeStatus.RELEASE_CANDIDATE) continue

            let replacement = this.findReplacement(team, tls, pls, season, date, undefined, freeAgentMarket)

            if (replacement?.player) {
                if (this.teamMarketOfferService.listPendingBySellerTeamId(team._id).some(offer => offer.salePlayerIds.includes(pls.playerId) || offer.exchangePlayerIds.includes(pls.playerId))) continue
                if (!pls.player.contract?.isRookie) {
                    let games = tls.financeSeason.totalGamesPlayed + tls.financeSeason.totalGamesRemaining
                    if (!games) continue
                    let quote = this.getMarketQuote(replacement, tls, date, freeAgentMarket)
                    let improvement = this.getMarketSalary(replacement, tls, freeAgentMarket) - this.getMarketSalary(pls, tls, freeAgentMarket)
                    if ((improvement - quote.salary) * BigInt(tls.financeSeason.totalGamesRemaining) / BigInt(games) <= 0n) continue
                }

                this.teamTransactionService.replacePlayer(team, pls.player, replacement.player, season, date)
                this.refreshAfterTransaction(season, freeAgentMarket, [team])
                if (freeAgentMarket) {
                    this.removeFreeAgent(freeAgentMarket, replacement)
                    let released = this.playerService.get(pls.playerId)
                    if (released) {
                        let latest = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(released, season)
                        if (latest && !latest.teamId && !latest.userId && !released.isRetired && !released.contract?.startDate) {
                            this.addFreeAgent(freeAgentMarket, latest)
                            freeAgentMarket.players.get(latest.primaryPosition)!.sort((a, b) => b.overallRating - a.overallRating || (a._id < b._id ? -1 : a._id > b._id ? 1 : 0))
                        }
                    }
                }

                tls = this.teamLeagueSeasonService.getByTeamSeason(team, season)!

            }

            // Guaranteed contracts remain an obligation. Do not cut a player merely to remove their salary.

        }

    }

    private indexTradeBuyers(teams:Team[], season:Season, freeAgentMarket?:FreeAgentMarket): Map<Position, TradeBuyer[]> {
        let buyers = new Map<Position, TradeBuyer[]>()
        for (let team of teams) {
            let roster = this.getRoster(team, season, freeAgentMarket)
            if (roster.length >= DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize) continue
            let required = [...new Set(this.teamService.listRequiredRosterSpots(roster))]
            if (!required.length) continue
            let tls = this.teamLeagueSeasonService.getByTeamSeason(team, season)
            if (!tls) continue
            let buyer:TradeBuyer = {
                team: team,
                tls: tls,
                roster: roster,
                pendingIds: new Set(this.teamMarketOfferService.listPendingByBuyerTeamId(team._id).flatMap(offer => [...offer.salePlayerIds, ...offer.exchangePlayerIds]))
            }
            for (let position of required) {
                let candidates = buyers.get(position) ?? []
                candidates.push(buyer)
                buyers.set(position, candidates)
            }
        }
        return buyers
    }

    private generateTradeOffers(team:Team, tls:TeamLeagueSeason, season:Season, date:Date, market:PlayerLeagueSeason[], freeAgentMarket?:FreeAgentMarket, buyers?:Map<Position, TradeBuyer[]>): void {

        let current = this.teamService.get(team._id)
        if (!current || current.userId) return

        let roster = this.getRoster(current, season, freeAgentMarket)
        let pending = this.teamMarketOfferService.listPendingByBuyerTeamId(current._id)
        let pendingIds = new Set(pending.flatMap(offer => [...offer.salePlayerIds, ...offer.exchangePlayerIds]))
        let required = this.teamService.listRequiredRosterSpots(roster)
        let availableSpots = DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize - roster.length

        // When all required spots are filled, use remaining space for upgrades only.
        let upgradePositions = required.length == 0
            ? [...new Set(roster.map(pls => pls.primaryPosition))]
            : []

        for (let position of [...required, ...upgradePositions]) {

            if (availableSpots <= 0) break

            for (let target of this.findTradeTargets(current, tls, position, season, date, market)) {

                if (pendingIds.has(target.playerId) || !target.player || !target.teamId) continue

                if (upgradePositions.includes(position)) {
                    let weakest = this.teamService.getWeakestPlayer(roster, position)
                    if (!weakest || target.overallRating <= weakest.overallRating) continue
                }

                let seller = this.teamService.get(target.teamId)
                if (!seller) continue

                let amount = this.determineTradeOfferAmount(current, tls, target, date, roster, 0n, freeAgentMarket)
                if (amount > this.getTradeOfferValue(tls, target, date)) continue
                if (!this.canAcquireTradePlayer(current, tls, target, amount, roster, freeAgentMarket)) continue
                let sellerTLS = this.teamLeagueSeasonService.getByTeamSeason(seller, season)
                if (!sellerTLS || amount < this.getTradeOfferValue(sellerTLS, target, date)) continue
                let sellerRoster = this.getRoster(seller, season, freeAgentMarket)
                if (!seller.userId && !this.teamService.canRemovePlayer(sellerRoster, target) && !this.findFreeAgent(seller, sellerTLS, target.primaryPosition, season, date, target, amount, freeAgentMarket)) continue
                if (!seller.userId && amount < 0n && this.getFunds(seller, freeAgentMarket) < -amount) continue

                this.teamTransactionService.createPrivatePlayerBuyOffer(current, seller, target.player, amount.toString(), date)

                pendingIds.add(target.playerId)
                for (let candidate of buyers?.get(position) ?? []) {
                    if (candidate.team._id == current._id) candidate.pendingIds.add(target.playerId)
                }

                break

            }

        }

        if (!roster.length) return
        let potentialBuyers = buyers ?? this.indexTradeBuyers(this.teamService.listUnownedTeamsBySeason(season), season, freeAgentMarket)
        if (!potentialBuyers.size) return
        for (let target of roster) {
            if (!target.player?.contract?.startDate || target.player.isRetired || target.contractYear?.salary == null) continue
            if (this.playerLeagueSeasonService.getPlayerTradeStatus(target.tradeStrategy, date) == PlayerTradeStatus.RETAIN) continue
            let candidates = potentialBuyers.get(target.primaryPosition)
            if (!candidates?.length) continue
            let minimum = this.getTradeOfferValue(tls, target, date)
            for (let candidate of candidates) {
                let buyer = candidate.team
                if (buyer._id == current._id || candidate.pendingIds.has(target.playerId)) continue
                let buyerTLS = candidate.tls
                let buyerRoster = candidate.roster
                let maximum = this.getTradeOfferValue(buyerTLS, target, date)
                if (maximum < minimum) continue
                let amount = (minimum + maximum) / 2n
                if (!this.canAcquireTradePlayer(buyer, buyerTLS, target, amount, buyerRoster, freeAgentMarket)) continue
                if (amount < 0n && this.getFunds(current, freeAgentMarket) < -amount) continue
                if (!this.teamService.canRemovePlayer(roster, target) && !this.findFreeAgent(current, tls, target.primaryPosition, season, date, target, amount, freeAgentMarket)) continue
                this.teamTransactionService.createPrivatePlayerBuyOffer(buyer, current, target.player, amount.toString(), date, true)
                candidate.pendingIds.add(target.playerId)
                return
            }
        }

    }

    private findTradeTargets(team:Team, tls:TeamLeagueSeason, position:Position, season:Season, date:Date, market:PlayerLeagueSeason[]): PlayerLeagueSeason[] {

        return market.filter(pls => {

            return pls.seasonId == season._id && pls.teamId && pls.teamId != team._id && pls.primaryPosition == position &&
                pls.player?.contract?.startDate && !pls.player.isRetired && pls.contractYear?.salary != null &&
                this.playerLeagueSeasonService.getPlayerTradeStatus(pls.tradeStrategy, date) != PlayerTradeStatus.RETAIN

        }).sort((a, b) => b.overallRating - a.overallRating)

    }

    private getTradeOfferValue(tls:TeamLeagueSeason, target:PlayerLeagueSeason, date:Date): bigint {

        let finance = tls.financeSeason
        let games = finance.totalGamesPlayed + finance.totalGamesRemaining

        if (!games || !target.player?.contract?.startDate || target.contractYear?.salary == null) return 0n

        let surplus = this.playerService.calculateRemainingContractSurplus(target.player, games, finance.totalGamesRemaining, PLAYER_LEAGUE_AVERAGE_RATING, LEAGUE_AVERAGE_SALARY, ROOKIE_SALARY, tls.league.rank)

        if (surplus <= 0n) return surplus

        switch (this.playerLeagueSeasonService.getPlayerTradeStatus(target.tradeStrategy, date)) {

            case PlayerTradeStatus.AVAILABLE: return surplus * 75n / 100n
            case PlayerTradeStatus.SHOPPING: return surplus * 50n / 100n
            case PlayerTradeStatus.RELEASE_CANDIDATE: return surplus * 25n / 100n
            default: return 0n

        }

    }

    private determineTradeOfferAmount(team:Team, tls:TeamLeagueSeason, target:PlayerLeagueSeason, date:Date, roster:PlayerLeagueSeason[], reservedPayroll:bigint = 0n, freeAgentMarket?:FreeAgentMarket): bigint {

        let amount = this.getTradeOfferValue(tls, target, date)
        let funds = this.getFunds(team, freeAgentMarket)

        if (target.contractYear?.salary == null) return 0n

        let annualPayrollChange = BigInt(target.contractYear.salary) + reservedPayroll
        if (!this.financeService.canSupportPayrollChange(tls.financeSeason, this.financeService.calculateProjectedPayroll(roster), annualPayrollChange)) return 0n

        const futurePayroll = this.estimateNextSeasonPayroll(roster, tls, undefined, freeAgentMarket) + reservedPayroll + this.estimateNextSeasonSalary(target, tls, freeAgentMarket)
        if (!this.financeService.canSupportNextSeasonPayroll(tls.financeSeason, futurePayroll)) return 0n
        return this.financeService.canAffordSustainableTransaction(tls.financeSeason, funds, amount, annualPayrollChange) ? amount : 0n

    }

    private canAcquireTradePlayer(team:Team, tls:TeamLeagueSeason, target:PlayerLeagueSeason, amount:bigint, roster:PlayerLeagueSeason[], freeAgentMarket?:FreeAgentMarket): boolean {
        if (roster.length >= DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize || target.contractYear?.salary == null) return false
        if (roster.length + 1 + this.teamService.listRequiredRosterSpots([...roster, target]).length > DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize) return false
        if (!this.financeService.canSupportPayrollChange(tls.financeSeason, this.financeService.calculateProjectedPayroll(roster), BigInt(target.contractYear.salary))) return false
        let funds = this.getFunds(team, freeAgentMarket)
        if (amount > 0n && funds < amount) return false
        let futurePayroll = this.estimateNextSeasonPayroll(roster, tls, undefined, freeAgentMarket) + this.estimateNextSeasonSalary(target, tls, freeAgentMarket)
        return this.financeService.canSupportNextSeasonPayroll(tls.financeSeason, futurePayroll) && this.financeService.canAffordSustainableTransaction(tls.financeSeason, funds, amount, BigInt(target.contractYear.salary))
    }

    private processIncomingOffers(team:Team, season:Season, date:Date, freeAgentMarket?:FreeAgentMarket): void {

        let current = this.teamService.get(team._id)
        if (!current || current.userId) return

        for (let offer of this.teamMarketOfferService.listPendingByBuyerTeamId(current._id)) {
            if (offer.initiatingTeamId != offer.sellerPaymentTeamId || offer.status != TeamMarketOfferStatus.PENDING || this.teamMarketOfferService.get(offer._id)?.status != TeamMarketOfferStatus.PENDING) continue
            if (offer.expires && new Date(offer.expires).getTime() <= date.getTime()) continue
            if (offer.salePlayerIds.length != 1 || offer.exchangePlayerIds.length) {
                this.processPackageOffer(current, offer, season, date, freeAgentMarket)
                continue
            }
            let seller = this.teamService.get(offer.sellerPaymentTeamId)
            let tls = this.teamLeagueSeasonService.getByTeamSeason(current, season)
            let sellerTLS = seller && this.teamLeagueSeasonService.getByTeamSeason(seller, season)
            if (!seller || !tls || !sellerTLS) continue
            let sellerRoster = this.getRoster(seller, season, freeAgentMarket)
            let target = sellerRoster.find(pls => pls.playerId == offer.salePlayerIds[0])
            if (!target?.player) continue
            let amount = BigInt(offer.diamondAmount)
            if (amount > this.getTradeOfferValue(tls, target, date)) continue
            if (!this.canAcquireTradePlayer(current, tls, target, amount, this.getRoster(current, season, freeAgentMarket), freeAgentMarket)) continue
            if (!this.evaluateTradeOffer(seller, sellerTLS, { ...offer, initiatingTeamId: current._id }, season, date, freeAgentMarket)) continue
            let replacementRequired = !this.teamService.canRemovePlayer(sellerRoster, target)
            let replacement = replacementRequired ? this.findFreeAgent(seller, sellerTLS, target.primaryPosition, season, date, target, amount, freeAgentMarket) : undefined
            if (replacementRequired && !replacement?.player) continue
            this.schemaService.transaction(() => {
                this.teamTransactionService.acceptAndProcessTeamMarketOffer(current, offer, date)
                if (replacement?.player) this.teamTransactionService.signFreeAgent(seller, replacement.player, season, date)
            })
            this.refreshAfterTransaction(season, freeAgentMarket, [current, seller])
            if (freeAgentMarket && replacement) this.removeFreeAgent(freeAgentMarket, replacement)
        }

        let pending = this.teamMarketOfferService.listPendingBySellerTeamId(current._id)

        for (let offer of pending) {

            let tls = this.teamLeagueSeasonService.getByTeamSeason(current, season)
            let latest = this.teamMarketOfferService.get(offer._id)

            if (latest && (latest.salePlayerIds.length != 1 || latest.exchangePlayerIds.length)) {
                if (latest.initiatingTeamId == latest.buyerPaymentTeamId) this.processPackageOffer(current, latest, season, date, freeAgentMarket)
                continue
            }
            if (!tls || !latest || !this.evaluateTradeOffer(current, tls, latest, season, date, freeAgentMarket)) continue

            let roster = this.getRoster(current, season, freeAgentMarket)
            let outgoing = roster.find(pls => pls.playerId == latest.salePlayerIds[0])!

            let replacement:PlayerLeagueSeason | undefined

            if (!this.teamService.canRemovePlayer(roster, outgoing)) {

                replacement = this.findFreeAgent(current, tls, outgoing.primaryPosition, season, date, outgoing, BigInt(latest.diamondAmount), freeAgentMarket)

                if (!replacement?.player) continue

            }

            // A sale and any required replacement must succeed together.
            this.schemaService.transaction(() => {

                this.teamTransactionService.acceptAndProcessTeamMarketOffer(current, latest, date)

                if (replacement?.player) {
                    this.teamTransactionService.signFreeAgent(current, replacement.player, season, date)
                }

            })

            let buyer = this.teamService.get(latest.buyerPaymentTeamId!)
            this.refreshAfterTransaction(season, freeAgentMarket, buyer ? [current, buyer] : [current])
            if (freeAgentMarket && replacement) this.removeFreeAgent(freeAgentMarket, replacement)

        }

    }

    private getPackageValue(tls:TeamLeagueSeason, players:PlayerLeagueSeason[], remaining:PlayerLeagueSeason[]): bigint {
        let finance = tls.financeSeason
        let games = finance.totalGamesPlayed + finance.totalGamesRemaining
        if (!games) return 0n
        let value = 0n
        let roster = [...remaining]
        for (let pls of [...players].sort((a, b) => b.overallRating - a.overallRating || a.playerId.localeCompare(b.playerId))) {
            let count = roster.filter(player => player.primaryPosition == pls.primaryPosition).length
            let needed = pls.primaryPosition == Position.PITCHER ? count < DEFAULT_ROSTER_CONSTRAINTS.minPitchers : count == 0
            let weakest = this.teamService.getWeakestPlayer(roster, pls.primaryPosition)
            let surplus = this.playerService.calculateRemainingContractSurplus(pls.player, games, finance.totalGamesRemaining, PLAYER_LEAGUE_AVERAGE_RATING, LEAGUE_AVERAGE_SALARY, ROOKIE_SALARY, tls.league.rank)
            let salary = this.getMarketSalary(pls, tls)
            let fit = needed ? salary / 3n : weakest && pls.overallRating > weakest.overallRating ? salary / 8n : 0n
            value += surplus + fit * BigInt(finance.totalGamesRemaining) / BigInt(games)
            roster.push(pls)
        }
        return value
    }

    private getPackageGain(tls:TeamLeagueSeason, roster:PlayerLeagueSeason[], outgoing:PlayerLeagueSeason[], incoming:PlayerLeagueSeason[]): bigint {
        let remaining = roster.filter(pls => !outgoing.some(player => player.playerId == pls.playerId))
        return this.getPackageValue(tls, incoming, remaining) - this.getPackageValue(tls, outgoing, remaining)
    }

    private canMakePackageTrade(team:Team, tls:TeamLeagueSeason, roster:PlayerLeagueSeason[], outgoing:PlayerLeagueSeason[], incoming:PlayerLeagueSeason[], payment:bigint, market?:FreeAgentMarket): boolean {
        if ([...outgoing, ...incoming].some(pls => !pls.player?.contract?.startDate || pls.player.isRetired || pls.contractYear?.salary == null)) return false
        let remaining = roster.filter(pls => !outgoing.some(player => player.playerId == pls.playerId))
        let finalRoster = [...remaining, ...incoming]
        let required = this.teamService.listRequiredRosterSpots(finalRoster).length
        if (finalRoster.length + required > DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize || required > this.teamService.listRequiredRosterSpots(roster).length) return false
        if (outgoing.some(pls => pls.primaryPosition != Position.PITCHER && !finalRoster.some(player => player.primaryPosition == pls.primaryPosition))) return false
        let funds = this.getFunds(team, market)
        if (payment > 0n && funds < payment) return false
        let salary = (players:PlayerLeagueSeason[]) => players.reduce((sum, pls) => sum + BigInt(pls.contractYear.salary), 0n)
        if (!this.financeService.canSupportPayrollChange(tls.financeSeason, this.financeService.calculateProjectedPayroll(roster), salary(incoming) - salary(outgoing))) return false
        if (team.userId) return true
        let projected = this.estimateNextSeasonPayroll(roster, tls, undefined, market)
        for (let pls of outgoing) projected -= this.estimateNextSeasonSalary(pls, tls, market)
        for (let pls of incoming) projected += this.estimateNextSeasonSalary(pls, tls, market)
        return this.financeService.canSupportNextSeasonPayroll(tls.financeSeason, projected) &&
            this.financeService.canAffordSustainableTransaction(tls.financeSeason, funds, payment, salary(incoming) - salary(outgoing))
    }

    private processPackageOffer(team:Team, offer:TeamMarketOffer, season:Season, date:Date, market?:FreeAgentMarket): void {
        let latest = this.teamMarketOfferService.get(offer._id)
        if (!latest || latest.status != TeamMarketOfferStatus.PENDING || (latest.expires && new Date(latest.expires).getTime() <= date.getTime())) return
        let buyer = this.teamService.get(latest.buyerPaymentTeamId)
        let seller = this.teamService.get(latest.sellerPaymentTeamId)
        if (!buyer || !seller || buyer.userId != latest.buyerUserId || seller.userId != latest.sellerUserId) return
        let buyerAccepts = latest.initiatingTeamId == seller._id && team._id == buyer._id
        let sellerAccepts = latest.initiatingTeamId == buyer._id && team._id == seller._id
        if (!buyerAccepts && !sellerAccepts) return
        let buyerTLS = this.teamLeagueSeasonService.getByTeamSeason(buyer, season)
        let sellerTLS = this.teamLeagueSeasonService.getByTeamSeason(seller, season)
        if (!buyerTLS || !sellerTLS) return
        let buyerRoster = this.getRoster(buyer, season, market)
        let sellerRoster = this.getRoster(seller, season, market)
        let sale = sellerRoster.filter(pls => latest.salePlayerIds.includes(pls.playerId))
        let exchange = buyerRoster.filter(pls => latest.exchangePlayerIds.includes(pls.playerId))
        if (sale.length != latest.salePlayerIds.length || exchange.length != latest.exchangePlayerIds.length || [...sale, ...exchange].some(pls => !pls.player?.contract?.startDate || pls.player.isRetired || pls.contractYear?.salary == null)) return
        let amount = BigInt(latest.diamondAmount)
        if (buyerAccepts && this.getPackageGain(buyerTLS, buyerRoster, exchange, sale) < amount) return
        if (sellerAccepts && this.getPackageGain(sellerTLS, sellerRoster, sale, exchange) < -amount) return
        if (!this.canMakePackageTrade(buyer, buyerTLS, buyerRoster, exchange, sale, amount, market) ||
            !this.canMakePackageTrade(seller, sellerTLS, sellerRoster, sale, exchange, -amount, market)) return
        this.teamTransactionService.acceptAndProcessTeamMarketOffer(team, latest, date)
        this.refreshAfterTransaction(season, market, [buyer, seller])
    }

    private generatePackageOffers(teams:Team[], season:Season, date:Date, market:FreeAgentMarket): void {
        // Bounded search: at most six other clubs and two candidate players per side.
        let candidates = teams.map(team => {
            let roster = this.getRoster(team, season, market)
            let tls = this.teamLeagueSeasonService.getByTeamSeason(team, season)
            let pending = [...this.teamMarketOfferService.listPendingByBuyerTeamId(team._id), ...this.teamMarketOfferService.listPendingBySellerTeamId(team._id)]
            let busy = new Set(pending.flatMap(offer => [...offer.salePlayerIds, ...offer.exchangePlayerIds]))
            let available = roster.filter(pls => !busy.has(pls.playerId) && pls.player?.contract?.startDate && !pls.player.isRetired && pls.contractYear?.salary != null &&
                this.playerLeagueSeasonService.getPlayerTradeStatus(pls.tradeStrategy, date) != PlayerTradeStatus.RETAIN).sort((a, b) => b.overallRating - a.overallRating).slice(0, 2)
            return { team: team, tls: tls, roster: roster, available: available }
        })
        let matched = new Set<string>()
        for (let i = 0; i < candidates.length; i++) {
            let buyer = candidates[i]
            if (!buyer.tls || !buyer.available.length || matched.has(buyer.team._id)) continue
            for (let offset = 1; offset <= Math.min(6, candidates.length - 1); offset++) {
                let seller = candidates[(i + offset) % candidates.length]
                if (!seller.tls || !seller.available.length || matched.has(seller.team._id)) continue
                let best:{ sale:PlayerLeagueSeason[], exchange:PlayerLeagueSeason[], amount:bigint, gain:bigint } | undefined
                let packages = (players:PlayerLeagueSeason[]) => [...players.map(pls => [pls]), ...(players.length > 1 ? [players] : [])]
                for (let sale of packages(seller.available)) {
                    for (let exchange of packages(buyer.available)) {
                        let maximum = this.getPackageGain(buyer.tls, buyer.roster, exchange, sale)
                        let minimum = -this.getPackageGain(seller.tls, seller.roster, sale, exchange)
                        if (maximum <= minimum) continue
                        let amount = (maximum + minimum) / 2n
                        if (!this.canMakePackageTrade(buyer.team, buyer.tls, buyer.roster, exchange, sale, amount, market) ||
                            !this.canMakePackageTrade(seller.team, seller.tls, seller.roster, sale, exchange, -amount, market)) continue
                        let gain = maximum - minimum
                        if (!best || gain > best.gain) best = { sale: sale, exchange: exchange, amount: amount, gain: gain }
                    }
                }
                if (!best) continue
                this.teamTransactionService.createPrivatePlayerBuyOffer(buyer.team, seller.team, best.sale.map(pls => pls.player), best.amount.toString(), date, false, best.exchange.map(pls => pls.player))
                matched.add(buyer.team._id)
                matched.add(seller.team._id)
                break
            }
        }
    }

    private evaluateTradeOffer(team:Team, tls:TeamLeagueSeason, offer:TeamMarketOffer, season:Season, date:Date, freeAgentMarket?:FreeAgentMarket): boolean {

        if (offer.salePlayerIds.length != 1 || offer.exchangePlayerIds.length) return false
        if (offer.status != TeamMarketOfferStatus.PENDING || offer.sellerPaymentTeamId != team._id || !offer.buyerPaymentTeamId || offer.initiatingTeamId != offer.buyerPaymentTeamId) return false
        if (offer.expires && new Date(offer.expires).getTime() <= date.getTime()) return false

        let buyer = this.teamService.get(offer.buyerPaymentTeamId)
        if (!buyer || buyer._id == team._id || buyer.userId != offer.buyerUserId) return false

        let buyerTLS = this.teamLeagueSeasonService.getByTeamSeason(buyer, season)
        if (!buyerTLS) return false

        let buyerRoster = this.getRoster(buyer, season, freeAgentMarket)
        if (buyerRoster.length >= DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize) return false

        let roster = this.getRoster(team, season, freeAgentMarket)
        let target = roster.find(pls => pls.playerId == offer.salePlayerIds[0])

        if (!target?.player || target.player.isRetired || target.contractYear?.salary == null) return false
        if (this.playerLeagueSeasonService.getPlayerTradeStatus(target.tradeStrategy, date) == PlayerTradeStatus.RETAIN) return false

        let amount = BigInt(offer.diamondAmount)
        if (amount < this.getTradeOfferValue(tls, target, date)) return false

        let salary = BigInt(target.contractYear.salary)
        if (!this.financeService.canSupportPayrollChange(buyerTLS.financeSeason, this.financeService.calculateProjectedPayroll(buyerRoster), salary)) return false
        let funds = this.getFunds(team, freeAgentMarket)

        if (amount > 0n && this.getFunds(buyer, freeAgentMarket) < amount) return false
        if (amount < 0n && funds < -amount) return false

        if (!buyer.userId) {

            if (buyerRoster.length + 1 + this.teamService.listRequiredRosterSpots([...buyerRoster, target]).length > DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize) return false

            let buyerFunds = this.getFunds(buyer, freeAgentMarket)

            const futurePayroll = this.estimateNextSeasonPayroll(buyerRoster, buyerTLS, undefined, freeAgentMarket) + this.estimateNextSeasonSalary(target, buyerTLS, freeAgentMarket)
            if (!this.financeService.canSupportNextSeasonPayroll(buyerTLS.financeSeason, futurePayroll)) return false
            if (!this.financeService.canAffordSustainableTransaction(buyerTLS.financeSeason, buyerFunds, amount, salary)) return false

        }

        if (this.teamService.canRemovePlayer(roster, target)) {
            return this.financeService.canAffordTransaction(tls.financeSeason, funds, -amount, -salary)
        }

        return !!this.findFreeAgent(team, tls, target.primaryPosition, season, date, target, amount, freeAgentMarket)

    }

}

export { AITeamService, FreeAgentMarket }
