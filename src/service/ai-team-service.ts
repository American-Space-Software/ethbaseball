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
                this.manageTeam(team, season, date, freeAgentMarket)
            }

            // All teams have had an opportunity to identify players they want to trade.
            let market = this.playerLeagueSeasonService.getMostRecentBySeason(season)

            for (let team of teams) {
                let tls = this.teamLeagueSeasonService.getByTeamSeason(team, season)
                if (tls) this.generateTradeOffers(team, tls, season, date, market, freeAgentMarket)
            }

            for (let team of teams) {
                this.processIncomingOffers(team, season, date, freeAgentMarket)
            }

            for (let team of teams) {
                let tls = this.teamLeagueSeasonService.getByTeamSeason(team, season)
                if (tls) this.manageFinances(team, tls, season, freeAgentMarket)
            }

        }

        this.teamTransactionService.cleanUpCancelledMarketOffers()

    }

    private manageTeam(team:Team, season:Season, date:Date, freeAgentMarket?:FreeAgentMarket): void {

        let tls = this.teamLeagueSeasonService.getByTeamSeason(team, season)
        if (!tls) return

        let current = this.teamService.get(team._id)
        if (!current || current.userId) return

        let budget = this.determineDevelopmentBudgetPercent(current, tls, season, [], freeAgentMarket)

        if (budget < current.developmentStrategy.budgetPercent) {
            this.teamTransactionService.updateDevelopmentBudget(current, season, budget)
            tls = this.teamLeagueSeasonService.getByTeamSeason(current, season)!
        }

        this.fillRosterVacancies(current, tls, season, date, freeAgentMarket)

        tls = this.teamLeagueSeasonService.getByTeamSeason(current, season)!
        let roster = this.getRoster(current, season, freeAgentMarket)

        // Do not spend money replacing players while mandatory roster vacancies remain.
        if (this.teamService.listRequiredRosterSpots(roster).length) return

        this.updateTradeStrategies(current, tls, roster, season, date, freeAgentMarket)
        this.processReleaseCandidates(current, tls, season, date, freeAgentMarket)

    }

    private manageFinances(team:Team, tls:TeamLeagueSeason, season:Season, freeAgentMarket?:FreeAgentMarket): void {

        let current = this.teamService.get(team._id)
        if (!current || current.userId) return

        let pendingPlayers:PlayerLeagueSeason[] = []

        for (let offer of this.teamMarketOfferService.listPendingByBuyerTeamId(current._id)) {

            let player = this.playerService.get(offer.salePlayerId)
            if (!player) continue

            let pls = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
            if (pls?.contractYear?.salary != null && pls.teamId == offer.sellerPaymentTeamId) {
                pendingPlayers.push(pls)
            }

        }

        let budget = this.determineDevelopmentBudgetPercent(current, tls, season, pendingPlayers, freeAgentMarket)

        if (budget != current.developmentStrategy.budgetPercent) {
            this.teamTransactionService.updateDevelopmentBudget(current, season, budget)
        }

    }

    private determineDevelopmentBudgetPercent(team:Team, tls:TeamLeagueSeason, season:Season, pendingPlayers:PlayerLeagueSeason[] = [], freeAgentMarket?:FreeAgentMarket): number {

        let finance = tls.financeSeason

        if (!finance.totalGamesRemaining) {
            return this.financeService.getEffectiveDevelopmentBudgetPercent(team.developmentStrategy.budgetPercent)
        }

        let reservedPayroll = this.financeService.calculateProjectedPayroll(pendingPlayers)
        const required = this.teamService.listRequiredRosterSpots(this.getRoster(team, season, freeAgentMarket))
        for (let player of pendingPlayers) {
            const index = required.indexOf(player.primaryPosition)
            if (index >= 0) required.splice(index, 1)
        }
        reservedPayroll += this.playerService.getRookieSalary(tls.league.rank) * BigInt(required.length)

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
        // Transactions can refund escrow to other teams as well as the direct participants.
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

    private findFreeAgent(team:Team, tls:TeamLeagueSeason, position:Position, season:Season, date:Date, outgoing?:PlayerLeagueSeason, proceeds:bigint = 0n, freeAgentMarket?:FreeAgentMarket, reservedPayroll?:bigint): PlayerLeagueSeason | undefined {

        let candidates = this.getFreeAgents(season, position, freeAgentMarket)
        let funds = this.getFunds(team, freeAgentMarket)
        let salary = BigInt(outgoing?.contractYear?.salary ?? "0")
        const futurePayroll = this.estimateNextSeasonPayroll(this.getRoster(team, season, freeAgentMarket), tls, outgoing, freeAgentMarket)

        let fallback:PlayerLeagueSeason | undefined
        let fallbackCost:bigint | undefined
        let fallbackFutureSalary:bigint | undefined

        for (let candidate of candidates) {

            if (!candidate.player || candidate.player.isRetired || candidate.player.contract?.startDate || candidate.teamId || candidate.userId) continue

            if (outgoing && candidate.overallRating < outgoing.overallRating) continue

            let quote = this.getMarketQuote(candidate, tls, date, freeAgentMarket)
            let reserve = reservedPayroll ?? 0n
            let payrollChange = quote.salary - salary + reserve

            const cost = quote.signingCost - proceeds

            const futureSalary = this.estimateNextSeasonSalary(candidate, tls, freeAgentMarket, quote.salary)
            if (this.financeService.canSupportNextSeasonPayroll(tls.financeSeason, futurePayroll + futureSalary + reserve) &&
                this.financeService.canAffordSustainableTransaction(tls.financeSeason, funds, cost, payrollChange)) {
                return candidate
            }

            // Mandatory positions may be filled at the league minimum even if the
            // team is in deficit, but only with a pre-arbitration contract and no fee.
            // Other minimum-priced free agents still need to pass the affordability check.
            const minimumSalary = this.playerService.getRookieSalary(tls.league.rank)
            const emergencyRookie = quote.signingCost == 0n && quote.salary == minimumSalary &&
                this.playerService.isUnsignedPreArbitrationPlayer(candidate.player)
            if (!outgoing && quote.salary <= minimumSalary &&
                (emergencyRookie || (this.financeService.canSupportPayrollChange(tls.financeSeason, this.financeService.calculateProjectedPayroll(this.getRoster(team, season, freeAgentMarket)), payrollChange) && this.financeService.canAffordTransaction(tls.financeSeason, funds, cost, payrollChange)))) {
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
        const futurePayroll = this.estimateNextSeasonPayroll(this.getRoster(team, season, freeAgentMarket), tls, outgoing, freeAgentMarket)

        for (let candidate of candidates) {

            if (candidate.overallRating < outgoing.overallRating) continue
            if (!candidate.player || candidate.player.isRetired || candidate.player.contract?.startDate || candidate.teamId || candidate.userId) continue

            let quote = this.getMarketQuote(candidate, tls, date, freeAgentMarket)
            let fairSalary = this.getMarketSalary(candidate, tls, freeAgentMarket)

            let betterValue = fairSalary - quote.salary > outgoingSurplus
            let betterPlayerAtFairSalary = candidate.overallRating > outgoing.overallRating && quote.salary <= fairSalary

            if (!betterValue && !betterPlayerAtFairSalary) continue

            const futureSalary = this.estimateNextSeasonSalary(candidate, tls, freeAgentMarket, quote.salary)
            if (this.financeService.canSupportNextSeasonPayroll(finance, futurePayroll + futureSalary) &&
                this.financeService.canAffordSustainableTransaction(finance, funds, dropCost + quote.signingCost, quote.salary - outgoingSalary)) {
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

    private generateTradeOffers(team:Team, tls:TeamLeagueSeason, season:Season, date:Date, market:PlayerLeagueSeason[], freeAgentMarket?:FreeAgentMarket): void {

        let current = this.teamService.get(team._id)
        if (!current || current.userId) return

        let roster = this.getRoster(current, season, freeAgentMarket)
        let pending = this.teamMarketOfferService.listPendingByBuyerTeamId(current._id)
        let pendingIds = new Set(pending.map(offer => offer.salePlayerId))
        let required = this.teamService.listRequiredRosterSpots(roster)
        let reservedPayroll = 0n

        // Treat outstanding offers as reserved roster positions and payroll.
        for (let offer of pending) {

            let target = market.find(pls => pls.playerId == offer.salePlayerId)

            if (!target?.contractYear?.salary) continue

            reservedPayroll += BigInt(target.contractYear.salary)

            let index = required.indexOf(target.primaryPosition)
            if (index >= 0) required.splice(index, 1)

        }

        let availableSpots = DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize - roster.length - pending.length

        // When all required spots are filled, use remaining space for upgrades only.
        let upgradePositions = required.length == 0
            ? [...new Set(roster.map(pls => pls.primaryPosition))].filter(position => !market.some(pls => pendingIds.has(pls.playerId) && pls.primaryPosition == position))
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

                let amount = this.determineTradeOfferAmount(current, tls, target, date, roster, reservedPayroll, freeAgentMarket)
                if (amount <= 0n) continue

                this.teamTransactionService.createPrivatePlayerBuyOffer(current, seller, target.player, amount.toString(), date)
                if (freeAgentMarket?.balances) freeAgentMarket.balances.set(current._id, this.getFunds(current, freeAgentMarket) - amount)

                pendingIds.add(target.playerId)
                reservedPayroll += BigInt(target.contractYear!.salary)
                availableSpots--

                break

            }

        }

    }

    private findTradeTargets(team:Team, tls:TeamLeagueSeason, position:Position, season:Season, date:Date, market:PlayerLeagueSeason[]): PlayerLeagueSeason[] {

        return market.filter(pls => {

            return pls.seasonId == season._id && pls.teamId && pls.teamId != team._id && pls.primaryPosition == position &&
                pls.player?.contract?.startDate && !pls.player.isRetired && pls.contractYear?.salary != null &&
                this.playerLeagueSeasonService.getPlayerTradeStatus(pls.tradeStrategy, date) != PlayerTradeStatus.RETAIN &&
                this.getTradeOfferValue(tls, pls, date) > 0n

        }).sort((a, b) => b.overallRating - a.overallRating)

    }

    private getTradeOfferValue(tls:TeamLeagueSeason, target:PlayerLeagueSeason, date:Date): bigint {

        let finance = tls.financeSeason
        let games = finance.totalGamesPlayed + finance.totalGamesRemaining

        if (!games || !target.player?.contract?.startDate || target.contractYear?.salary == null) return 0n

        let surplus = this.playerService.calculateRemainingContractSurplus(target.player, games, finance.totalGamesRemaining, PLAYER_LEAGUE_AVERAGE_RATING, LEAGUE_AVERAGE_SALARY, ROOKIE_SALARY, tls.league.rank)

        if (surplus <= 0n) return 0n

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

        if (amount <= 0n || target.contractYear?.salary == null) return 0n

        let annualPayrollChange = BigInt(target.contractYear.salary) + reservedPayroll

        const futurePayroll = this.estimateNextSeasonPayroll(roster, tls, undefined, freeAgentMarket) + reservedPayroll + this.estimateNextSeasonSalary(target, tls, freeAgentMarket)
        if (!this.financeService.canSupportNextSeasonPayroll(tls.financeSeason, futurePayroll)) return 0n
        return this.financeService.canAffordSustainableTransaction(tls.financeSeason, funds, amount, annualPayrollChange) ? amount : 0n

    }

    private processIncomingOffers(team:Team, season:Season, date:Date, freeAgentMarket?:FreeAgentMarket): void {

        let current = this.teamService.get(team._id)
        if (!current || current.userId) return

        let pending = this.teamMarketOfferService.listPendingBySellerTeamId(current._id)

        for (let offer of pending) {

            let tls = this.teamLeagueSeasonService.getByTeamSeason(current, season)
            let latest = this.teamMarketOfferService.get(offer._id)

            if (!tls || !latest || !this.evaluateTradeOffer(current, tls, latest, season, date, freeAgentMarket)) continue

            let roster = this.getRoster(current, season, freeAgentMarket)
            let outgoing = roster.find(pls => pls.playerId == latest.salePlayerId)!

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

    private evaluateTradeOffer(team:Team, tls:TeamLeagueSeason, offer:TeamMarketOffer, season:Season, date:Date, freeAgentMarket?:FreeAgentMarket): boolean {

        if (offer.status != TeamMarketOfferStatus.PENDING || offer.sellerPaymentTeamId != team._id || !offer.buyerPaymentTeamId || !offer.escrowTransactionId) return false
        if (offer.expires && new Date(offer.expires).getTime() <= date.getTime()) return false

        let buyer = this.teamService.get(offer.buyerPaymentTeamId)
        if (!buyer || buyer._id == team._id || buyer.userId != offer.buyerUserId) return false

        let buyerTLS = this.teamLeagueSeasonService.getByTeamSeason(buyer, season)
        if (!buyerTLS) return false

        let buyerRoster = this.getRoster(buyer, season, freeAgentMarket)
        if (buyerRoster.length >= DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize) return false

        let roster = this.getRoster(team, season, freeAgentMarket)
        let target = roster.find(pls => pls.playerId == offer.salePlayerId)

        if (!target?.player || target.player.isRetired || target.contractYear?.salary == null) return false
        if (this.playerLeagueSeasonService.getPlayerTradeStatus(target.tradeStrategy, date) == PlayerTradeStatus.RETAIN) return false

        let amount = BigInt(offer.diamondAmount)
        if (amount <= 0n || amount < this.getTradeOfferValue(tls, target, date)) return false

        let salary = BigInt(target.contractYear.salary)
        let funds = this.getFunds(team, freeAgentMarket)

        if (!buyer.userId) {

            // The purchase price has already been escrowed.
            let buyerFunds = this.getFunds(buyer, freeAgentMarket)

            const futurePayroll = this.estimateNextSeasonPayroll(buyerRoster, buyerTLS, undefined, freeAgentMarket) + this.estimateNextSeasonSalary(target, buyerTLS, freeAgentMarket)
            if (!this.financeService.canSupportNextSeasonPayroll(buyerTLS.financeSeason, futurePayroll)) return false
            if (!this.financeService.canAffordSustainableTransaction(buyerTLS.financeSeason, buyerFunds, 0n, salary)) return false

        }

        if (this.teamService.canRemovePlayer(roster, target)) {
            return this.financeService.canAffordTransaction(tls.financeSeason, funds, -amount, -salary)
        }

        return !!this.findFreeAgent(team, tls, target.primaryPosition, season, date, target, amount, freeAgentMarket)

    }

}

export { AITeamService, FreeAgentMarket }
