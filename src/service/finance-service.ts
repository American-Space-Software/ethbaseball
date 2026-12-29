import { inject, injectable } from "inversify";
import { City, League, Stadium, TeamLeagueSeason, PlayerLeagueSeason } from "../repository/dtos.js";
import { Expenses, FinanceSeason, GameTeamFinance, Revenue, LEASE_PER_CAPACITY } from "./enums.js";
import { LineupService } from "./lineup-service.js";
import { PlayerChange } from "baseball-sim-engine";
import { ethers } from "ethers";

const MAX_DEVELOPMENT_BUDGET_PERCENT = 25
const MAX_PAYROLL_BUDGET_PERCENT = 60n
const AI_OPERATING_RESERVE_PERCENT = 10n

const MIN_TICKET_PRICE = 1
const AVG_TICKET_PRICE = 10
const MAX_TICKET_PRICE = 75

const AVG_VIEWER_WORTH = .15


const MIN_SEASON_TICKET_PERCENT = .1
const AVG_SEASON_TICKET_PERCENT = .35
const MAX_SEASON_TICKET_PERCENT = .75

const MIN_GATE_TICKET_PERCENT = .25
const AVG_GATE_TICKET_PERCENT = .45
const MAX_GATE_TICKET_PERCENT = .75


const MIN_LOCAL_VIEWERSHIP_PERCENT = .1
const AVG_LOCAL_VIEWERSHIP_PERCENT = .17
const MAX_LOCAL_VIEWERSHIP_PERCENT = .35

const TOTAL_NATIONAL_MEDIA_REVENUE_PER_GAME = 1600000 //1,600,000 per game
const AVG_LOCAL_MEDIA_REVENUE_PER_GAME = 400000 //400,000 per game
const MAX_LOCAL_MEDIA_REVENUE_PER_GAME = 1400000 //1,400,000 per game

@injectable()
class FinanceService {

    constructor(private lineupService:LineupService, @inject("getFees") private fees:Function) {}

    public calculateGameFinances(tls:TeamLeagueSeason, league:League, city:City | null | undefined, stadium:Stadium | null | undefined, roster:PlayerLeagueSeason[], isHome:boolean, developmentBudgetPercent:number): GameTeamFinance {
        if (!city || !stadium || stadium.capacity <= 0) {
            throw new Error("Team must have a city and a stadium with positive capacity.")
        }
        const annualPayroll = this.calculateProjectedPayroll(roster)
        this.setFinancialProjections(tls, league, city, stadium, annualPayroll, developmentBudgetPercent)

        const finance = tls.financeSeason
        const games = finance.totalGamesPlayed + finance.totalGamesRemaining
        if (games <= 0 || finance.totalGamesRemaining <= 0 || (isHome ? finance.homeGamesRemaining : finance.awayGamesRemaining) <= 0) {
            throw new Error("No remaining scheduled game for team.")
        }

        const seasonTickets = isHome ? finance.attendance.seasonTicketsSold : 0
        const gateTickets = isHome ? this.calculateSingleGameTicketSales(league.rank, tls.fanInterestShortTerm ?? 0, tls.fanInterestLongTerm ?? 0, city.population, stadium.capacity, seasonTickets) : 0
        const ticketPrice = BigInt(finance.currentTicketPrice)
        const gateTicketRevenue = this.calculateGateRevenuePerGame(ticketPrice, gateTickets)
        const seasonTicketRevenue = this.calculateSeasonTicketRevenuePerGame(ticketPrice, seasonTickets)
        const localTvRevenue = this.calculateLocalMediaRevenuePerGame(league.rank, tls.fanInterestShortTerm ?? 0, tls.fanInterestLongTerm ?? 0, city.population, stadium.capacity)
        const nationalTvRevenue = this.getNationalMediaRevenuePerGame(league.rank)
        const payroll = annualPayroll / BigInt(games)
        const stadiumLease = this.calculateStadiumLease(league.rank, stadium.capacity) / BigInt(games)

        const totalRevenue = gateTicketRevenue + seasonTicketRevenue + localTvRevenue + nationalTvRevenue

        return {
            gateTickets: gateTickets,
            seasonTickets: seasonTickets,
            gateTicketRevenue: gateTicketRevenue.toString(),
            seasonTicketRevenue: seasonTicketRevenue.toString(),
            localTvRevenue: localTvRevenue.toString(),
            nationalTvRevenue: nationalTvRevenue.toString(),
            payroll: payroll.toString(),
            stadiumLease: stadiumLease.toString(),
            playerDevelopment: this.calculateDevelopmentExpense(totalRevenue, developmentBudgetPercent).toString(),
            totalRevenue: totalRevenue.toString()
        }
    }

    public getEffectiveDevelopmentBudgetPercent(budgetPercent:number): number {
        if (!Number.isInteger(budgetPercent) || budgetPercent < 0 || budgetPercent > 100) {
            throw new Error("Invalid player development budget percentage.")
        }

        // Previously saved teams may still have a budget greater than the current maximum.
        return Math.min(budgetPercent, MAX_DEVELOPMENT_BUDGET_PERCENT)
    }

    public calculateDevelopmentExpense(revenue:bigint, budgetPercent:number): bigint {
        return revenue * BigInt(this.getEffectiveDevelopmentBudgetPercent(budgetPercent)) / 100n
    }

    public calculateGameProfit(finance:GameTeamFinance): bigint {
        return BigInt(finance.totalRevenue ?? "0") - BigInt(finance.payroll ?? "0") - BigInt(finance.stadiumLease ?? "0") - BigInt(finance.playerDevelopment ?? "0")
    }

    public recordCompletedGame(finance:FinanceSeason, gameFinance:GameTeamFinance, isHome:boolean): void {
        if (finance.totalGamesRemaining <= 0 || (isHome ? finance.homeGamesRemaining : finance.awayGamesRemaining) <= 0) {
            throw new Error("No remaining scheduled game for team.")
        }
        if (isHome) {
            finance.homeGamesPlayed++
            finance.homeGamesRemaining--
        } else {
            finance.awayGamesPlayed++
            finance.awayGamesRemaining--
        }
        finance.totalGamesPlayed++
        finance.totalGamesRemaining--
        this.updateFinanceSeason(finance, gameFinance)
    }

    updateFinanceSeason(financeSeason:FinanceSeason, gameTeamFinance:GameTeamFinance) {

        financeSeason.attendance.seasonToDate.gateTickets += (gameTeamFinance.gateTickets ?? 0)
        financeSeason.attendance.seasonToDate.seasonTickets += (gameTeamFinance.seasonTickets ?? 0)
        financeSeason.attendance.seasonToDate.totalAttendance = financeSeason.attendance.seasonToDate.gateTickets + financeSeason.attendance.seasonToDate.seasonTickets

        financeSeason.expenses.seasonToDate.payroll = (BigInt(financeSeason.expenses.seasonToDate.payroll) + BigInt(gameTeamFinance.payroll ?? "0")).toString()
        financeSeason.expenses.seasonToDate.stadiumLease = (BigInt(financeSeason.expenses.seasonToDate.stadiumLease) + BigInt(gameTeamFinance.stadiumLease ?? "0")).toString()
        financeSeason.expenses.seasonToDate.playerDevelopment = (BigInt(financeSeason.expenses.seasonToDate.playerDevelopment) + BigInt(gameTeamFinance.playerDevelopment ?? "0")).toString()
        financeSeason.expenses.seasonToDate.total = this.calculateTotalExpenses(financeSeason.expenses.seasonToDate).toString()

        financeSeason.revenue.seasonToDate.gate = (BigInt(financeSeason.revenue.seasonToDate.gate) + BigInt(gameTeamFinance.gateTicketRevenue ?? "0")).toString()
        financeSeason.revenue.seasonToDate.localMedia = (BigInt(financeSeason.revenue.seasonToDate.localMedia) + BigInt(gameTeamFinance.localTvRevenue ?? "0")).toString()
        financeSeason.revenue.seasonToDate.nationalMedia = (BigInt(financeSeason.revenue.seasonToDate.nationalMedia) + BigInt(gameTeamFinance.nationalTvRevenue ?? "0")).toString()
        financeSeason.revenue.seasonToDate.seasonTickets = (BigInt(financeSeason.revenue.seasonToDate.seasonTickets) + BigInt(gameTeamFinance.seasonTicketRevenue ?? "0")).toString()
        financeSeason.revenue.seasonToDate.total = (BigInt(financeSeason.revenue.seasonToDate.gate) + 
                                                   BigInt(financeSeason.revenue.seasonToDate.localMedia) + 
                                                   BigInt(financeSeason.revenue.seasonToDate.nationalMedia) + 
                                                   BigInt(financeSeason.revenue.seasonToDate.seasonTickets)).toString()
        this.setPerGameRevenue(financeSeason.revenue.seasonToDate, financeSeason.totalGamesPlayed)

        financeSeason.profit.seasonToDate.total = (BigInt(financeSeason.revenue.seasonToDate.total) - BigInt(financeSeason.expenses.seasonToDate.total)).toString()

    }

    setFinancialProjections(tls:TeamLeagueSeason, league:League, city:City | null | undefined, stadium:Stadium | null | undefined, projectedPayrollTotal:bigint, developmentBudgetPercent:number) {
        if (!city || !stadium || stadium.capacity <= 0) {
            throw new Error("Team must have a city and a stadium with positive capacity.")
        }

        let gamesPerSeason = tls.financeSeason.totalGamesPlayed + tls.financeSeason.totalGamesRemaining
        let gamesRemaining = tls.financeSeason.homeGamesRemaining + tls.financeSeason.awayGamesRemaining

        //If we haven't sold season tickets then we do it once and don't change it for the rest of the season.
        if (tls.financeSeason.currentTicketPrice == "0") {
            tls.financeSeason.attendance.seasonTicketsSold = this.calculateSeasonTicketSales(league.rank, tls.fanInterestShortTerm ?? 0, tls.fanInterestLongTerm ?? 0, city.population, stadium.capacity)
        }
        
        tls.financeSeason.currentTicketPrice = this.calculateTicketPrice(league.rank, tls.fanInterestShortTerm ?? 0, tls.fanInterestLongTerm ?? 0, city.population, stadium.capacity).toString()

        let projectedPayrollPerGame = gamesRemaining > 0 ? projectedPayrollTotal / BigInt(gamesPerSeason) : BigInt(0)                  

        let seasonTicketRevenuePerGame = this.calculateSeasonTicketRevenuePerGame(BigInt(tls.financeSeason.currentTicketPrice), tls.financeSeason.attendance.seasonTicketsSold)


        let gateTicketsPerGame = this.calculateSingleGameTicketSales(league.rank, tls.fanInterestShortTerm ?? 0, tls.fanInterestLongTerm ?? 0, city.population, stadium.capacity, tls.financeSeason.attendance.seasonTicketsSold)
        let gateRevenuePerGame = this.calculateGateRevenuePerGame(BigInt(tls.financeSeason.currentTicketPrice), gateTicketsPerGame)

        let localMediaRevenuePerGame = this.calculateLocalMediaRevenuePerGame(league.rank, tls.fanInterestShortTerm ?? 0, tls.fanInterestLongTerm ?? 0, city.population, stadium.capacity)
        let nationMediaRevenuePerGame = this.getNationalMediaRevenuePerGame(league.rank)

        let stadiumLeaseTotal =  this.calculateStadiumLease(league.rank, stadium.capacity)
        let stadiumLeasePerGame = gamesPerSeason > 0 ? stadiumLeaseTotal / BigInt(gamesPerSeason) : 0n





        //Set projected attendance remaining
        tls.financeSeason.attendance.projectedRemaining.seasonTickets = tls.financeSeason.attendance.seasonTicketsSold * tls.financeSeason.homeGamesRemaining
        tls.financeSeason.attendance.projectedRemaining.gateTickets = gateTicketsPerGame * tls.financeSeason.homeGamesRemaining
        tls.financeSeason.attendance.projectedRemaining.totalAttendance = tls.financeSeason.attendance.projectedRemaining.gateTickets + tls.financeSeason.attendance.projectedRemaining.seasonTickets

        tls.financeSeason.attendance.projectedTotal.seasonTickets = tls.financeSeason.attendance.seasonToDate.seasonTickets + tls.financeSeason.attendance.projectedRemaining.seasonTickets
        tls.financeSeason.attendance.projectedTotal.gateTickets = tls.financeSeason.attendance.seasonToDate.gateTickets + tls.financeSeason.attendance.projectedRemaining.gateTickets
        tls.financeSeason.attendance.projectedTotal.totalAttendance = tls.financeSeason.attendance.seasonToDate.totalAttendance + tls.financeSeason.attendance.projectedRemaining.totalAttendance

        //Set projected expenses remaining
        tls.financeSeason.expenses.projectedRemaining.payroll = (projectedPayrollPerGame * BigInt(gamesRemaining)).toString()
        tls.financeSeason.expenses.projectedRemaining.stadiumLease = (stadiumLeasePerGame * BigInt(gamesRemaining)).toString()
        const projectedAwayRevenuePerGame = localMediaRevenuePerGame + nationMediaRevenuePerGame
        const projectedHomeRevenuePerGame = projectedAwayRevenuePerGame + seasonTicketRevenuePerGame + gateRevenuePerGame
        const projectedDevelopment = this.calculateDevelopmentExpense(projectedHomeRevenuePerGame, developmentBudgetPercent) * BigInt(tls.financeSeason.homeGamesRemaining)
            + this.calculateDevelopmentExpense(projectedAwayRevenuePerGame, developmentBudgetPercent) * BigInt(tls.financeSeason.awayGamesRemaining)
        tls.financeSeason.expenses.projectedRemaining.playerDevelopment = projectedDevelopment.toString()
        tls.financeSeason.expenses.projectedRemaining.total = this.calculateTotalExpenses(tls.financeSeason.expenses.projectedRemaining).toString()

        //And totals
        tls.financeSeason.expenses.projectedTotal.payroll = (BigInt(tls.financeSeason.expenses.seasonToDate.payroll) + BigInt(tls.financeSeason.expenses.projectedRemaining.payroll)).toString()
        tls.financeSeason.expenses.projectedTotal.stadiumLease = (BigInt(tls.financeSeason.expenses.seasonToDate.stadiumLease) + BigInt(tls.financeSeason.expenses.projectedRemaining.stadiumLease)).toString()
        tls.financeSeason.expenses.projectedTotal.playerDevelopment = (BigInt(tls.financeSeason.expenses.seasonToDate.playerDevelopment) + BigInt(tls.financeSeason.expenses.projectedRemaining.playerDevelopment)).toString()
        tls.financeSeason.expenses.projectedTotal.total = this.calculateTotalExpenses(tls.financeSeason.expenses.projectedTotal).toString()


        //Set projected revenue remaining
        tls.financeSeason.revenue.projectedRemaining.seasonTickets = (seasonTicketRevenuePerGame * BigInt( tls.financeSeason.homeGamesRemaining )).toString()
        tls.financeSeason.revenue.projectedRemaining.gate = (gateRevenuePerGame * BigInt( tls.financeSeason.homeGamesRemaining )).toString()

        tls.financeSeason.revenue.projectedRemaining.localMedia = (localMediaRevenuePerGame * BigInt(gamesRemaining)).toString()
        tls.financeSeason.revenue.projectedRemaining.nationalMedia = (nationMediaRevenuePerGame * BigInt(gamesRemaining)).toString()

        tls.financeSeason.revenue.projectedRemaining.total = this.calculateTotalRevenue(tls.financeSeason.revenue.projectedRemaining).toString()


        //And totals
        tls.financeSeason.revenue.projectedTotal.seasonTickets = (BigInt(tls.financeSeason.revenue.seasonToDate.seasonTickets) + BigInt(tls.financeSeason.revenue.projectedRemaining.seasonTickets)).toString()
        tls.financeSeason.revenue.projectedTotal.gate = (BigInt(tls.financeSeason.revenue.seasonToDate.gate) + BigInt(tls.financeSeason.revenue.projectedRemaining.gate)).toString()

        tls.financeSeason.revenue.projectedTotal.localMedia = (BigInt(tls.financeSeason.revenue.seasonToDate.localMedia) + BigInt(tls.financeSeason.revenue.projectedRemaining.localMedia)).toString()
        tls.financeSeason.revenue.projectedTotal.nationalMedia = (BigInt(tls.financeSeason.revenue.seasonToDate.nationalMedia) + BigInt(tls.financeSeason.revenue.projectedRemaining.nationalMedia)).toString()

        tls.financeSeason.revenue.projectedTotal.total = this.calculateTotalRevenue(tls.financeSeason.revenue.projectedTotal).toString()

        //Profit/loss
        tls.financeSeason.profit.projectedRemaining.total = (BigInt(tls.financeSeason.revenue.projectedRemaining.total) - BigInt(tls.financeSeason.expenses.projectedRemaining.total)).toString()
        tls.financeSeason.profit.projectedTotal.total = (BigInt(tls.financeSeason.revenue.projectedTotal.total) - BigInt(tls.financeSeason.expenses.projectedTotal.total)).toString()

        this.setPerGameRevenue(tls.financeSeason.revenue.projectedTotal, gamesPerSeason)
        this.setPerGameRevenue(tls.financeSeason.revenue.projectedRemaining, tls.financeSeason.totalGamesRemaining)
                    


    }


    calculateTotalFanInterest(tls:TeamLeagueSeason) {
        return (tls.fanInterestShortTerm ?? 0) * .5 + (tls.fanInterestLongTerm ?? 0) * .5
    }

    calculateTicketPrice(leagueRank:number, fanInterestShortTerm:number, fanInterestLongTerm:number, cityPopulation:number, stadiumCapacity:number) : bigint {

        let demandChange = this.getDemandChange(leagueRank,fanInterestShortTerm, fanInterestLongTerm, cityPopulation, stadiumCapacity)

        let avgPrice = (AVG_TICKET_PRICE * (1 + demandChange))

        if (avgPrice < MIN_TICKET_PRICE) avgPrice = MIN_TICKET_PRICE
        if (avgPrice > MAX_TICKET_PRICE) avgPrice = MAX_TICKET_PRICE

        return ethers.parseUnits( avgPrice.toFixed(12)  , 'ether')

    }

    getDemandChange(leagueRank:number, fanInterestShortTerm:number, fanInterestLongTerm:number, cityPopulation:number, stadiumCapacity:number) {

        // Combine inputs to calculate ticket price
        let leagueRankFactor = 1

        Array.from({ length: leagueRank - 1 }, () => {
            leagueRankFactor *= .5
        })    
        
        const interestFactor = (fanInterestShortTerm + fanInterestLongTerm) / 2 
        const populationFactor = (cityPopulation / stadiumCapacity) * .1 

        
        //Is there more or less demand than average?
        return PlayerChange.getChange(1, (1 * leagueRankFactor * interestFactor * populationFactor))

    }

    calculateSeasonTicketSales(leagueRank:number, fanInterestShortTerm:number, fanInterestLongTerm:number, cityPopulation:number, stadiumCapacity:number) : number {

        //Is there more or less demand than average?
        let demandChange = this.getDemandChange(leagueRank, fanInterestShortTerm, fanInterestLongTerm, cityPopulation, stadiumCapacity)

        let seasonTicketPercent = (AVG_SEASON_TICKET_PERCENT * (1 + demandChange))

        if (seasonTicketPercent < MIN_SEASON_TICKET_PERCENT) seasonTicketPercent = MIN_SEASON_TICKET_PERCENT
        if (seasonTicketPercent > MAX_SEASON_TICKET_PERCENT) seasonTicketPercent = MAX_SEASON_TICKET_PERCENT

        let ticketsSold = Math.floor(seasonTicketPercent * stadiumCapacity)

        if (ticketsSold < 0) {
            throw new Error("Season ticket sales can not be negative.")
        }

        if (ticketsSold > stadiumCapacity) {
            throw new Error("Season ticket sales can not be more than stadium capacity.")
        }


        return ticketsSold

    }

    calculateGateRevenuePerGame(ticketPrice: bigint, tickets:number) : bigint {
        return ticketPrice * BigInt(tickets)
    }

    calculateSeasonTicketRevenuePerGame(ticketPrice:bigint,  tickets:number) : bigint {
        return ticketPrice * BigInt(tickets)
    }

    calculateSingleGameTicketSales(leagueRank:number, fanInterestShortTerm:number, fanInterestLongTerm:number, cityPopulation:number, stadiumCapacity:number, seasonTicketsSold:number) : number {

        let availableTickets = stadiumCapacity - seasonTicketsSold

        if (availableTickets < 0) {
            throw new Error("Available tickets can not be negative.")
        }

        let minTicketsSold = Math.floor(MIN_GATE_TICKET_PERCENT * stadiumCapacity)
        let maxTicketsSold = Math.min(availableTickets, Math.floor(MAX_GATE_TICKET_PERCENT * stadiumCapacity))

        let demandChange = this.getDemandChange(leagueRank, fanInterestShortTerm, fanInterestLongTerm, cityPopulation, stadiumCapacity)

        let gateTicketsPercent = (AVG_GATE_TICKET_PERCENT * (1 + demandChange))

        if (gateTicketsPercent < MIN_GATE_TICKET_PERCENT) gateTicketsPercent = MIN_GATE_TICKET_PERCENT
        if (gateTicketsPercent > MAX_GATE_TICKET_PERCENT) gateTicketsPercent = MAX_GATE_TICKET_PERCENT


        let ticketsSold = Math.floor(gateTicketsPercent * stadiumCapacity)

        if (ticketsSold < minTicketsSold) ticketsSold = minTicketsSold 
        if (ticketsSold > maxTicketsSold) ticketsSold = maxTicketsSold

        if (ticketsSold < 0) {
            throw new Error("Ticket sales can not be negative.")
        }

        return ticketsSold
        
    }

    getLeagueRankModifier(leagueRank:number) {

        let leagueRankModifier = 1

        Array.from({ length: leagueRank - 1 }, () => {
            leagueRankModifier *= .5
        })    

        return leagueRankModifier
    }

    getNationalMediaRevenuePerGame(leagueRank:number) : bigint {

        // Combine inputs to calculate ticket price
        let leagueRankFactor = 1

        Array.from({ length: leagueRank - 1 }, () => {
            leagueRankFactor *= .5
        }) 

        return ethers.parseUnits( (TOTAL_NATIONAL_MEDIA_REVENUE_PER_GAME * leagueRankFactor).toString()  , 'ether')
    }

    calculateLocalMediaRevenuePerGame(leagueRank:number, fanInterestShortTerm:number, fanInterestLongTerm:number, cityPopulation:number, stadiumCapacity:number) : bigint {

        let demandChange = this.getDemandChange(leagueRank, fanInterestShortTerm, fanInterestLongTerm, cityPopulation, stadiumCapacity)

        let localMediaRevenuePerGame = (AVG_LOCAL_MEDIA_REVENUE_PER_GAME * (1 + demandChange))

        if (localMediaRevenuePerGame > MAX_LOCAL_MEDIA_REVENUE_PER_GAME) localMediaRevenuePerGame = MAX_LOCAL_MEDIA_REVENUE_PER_GAME

        return ethers.parseUnits( Math.max(0, localMediaRevenuePerGame).toFixed(12)  , 'ether')

    }

    calculateStadiumLease(leagueRank:number, stadiumCapacity:number) : bigint {

        let perSeat = LEASE_PER_CAPACITY * this.getLeagueRankModifier(leagueRank)

        return ethers.parseUnits( (perSeat * stadiumCapacity).toString()  , 'ether')

    }

    calculateTotalRevenue(revenue:Revenue) {
        return BigInt(revenue.gate) + BigInt(revenue.localMedia) + BigInt(revenue.nationalMedia) + BigInt(revenue.seasonTickets)
    }

    calculateTotalExpenses(expenses:Expenses) {
        return BigInt(expenses.payroll) + BigInt(expenses.stadiumLease) + BigInt(expenses.playerDevelopment)
    }

    setPerGameRevenue(revenue:Revenue, games:number) {
        let totalRevenue = this.calculateTotalRevenue(revenue)
        revenue.perGame = games > 0 ? BigInt(totalRevenue / BigInt(games)).toString() : BigInt(0).toString()
    }

    calculateProjectedPayroll(plss:PlayerLeagueSeason[]) : bigint {

        let payroll:bigint = BigInt(0)

        for (let pls of plss) {

            //Get current season's contract
            if (pls.contractYear?.salary == null) {
                throw new Error(`Missing contract salary for player ${pls.playerId}.`)
            }
            payroll += BigInt(pls.contractYear.salary)

        }

        return payroll

    }

    getProjectedRemainingPayroll(roster:PlayerLeagueSeason[], gamesPerSeason:number, gamesRemaining:number) {
        let projectedPayrollTotal = this.calculateProjectedPayroll(roster)
        let projectedPayrollPerGame = gamesRemaining > 0 ? projectedPayrollTotal / BigInt(gamesPerSeason) : BigInt(0)     
        return (projectedPayrollPerGame * BigInt(gamesRemaining)).toString()
    }



    public getProjectedEndOfSeasonBalance(finance:FinanceSeason, availableFunds:bigint): bigint {

        return availableFunds + BigInt(finance.profit.projectedRemaining.total)

    }

    public canAffordTransaction(finance:FinanceSeason, availableFunds:bigint, immediateCost:bigint, annualPayrollChange:bigint): boolean {

        // Immediate costs must be covered by available funds.
        // A negative immediate cost represents money received by the team.
        if (availableFunds - immediateCost < 0n) {
            return false
        }

        const remainingPayrollChange = this.getRemainingPayrollChange(finance, annualPayrollChange)

        const projectedBalance = this.getProjectedEndOfSeasonBalance(finance, availableFunds)

        return projectedBalance - immediateCost - remainingPayrollChange >= 0n

    }

    public getRemainingPayrollChange(finance:FinanceSeason, annualPayrollChange:bigint): bigint {
        const gamesRemaining = finance.totalGamesRemaining
        const gamesPerSeason = finance.totalGamesPlayed + gamesRemaining
        return gamesRemaining > 0 ? annualPayrollChange / BigInt(gamesPerSeason) * BigInt(gamesRemaining) : 0n
    }

    public getOperatingReserve(finance:FinanceSeason): bigint {
        return BigInt(finance.revenue.projectedRemaining.total) * AI_OPERATING_RESERVE_PERCENT / 100n
    }

    public getCashReserve(finance:FinanceSeason): bigint {
        return BigInt(finance.revenue.projectedTotal.total) * AI_OPERATING_RESERVE_PERCENT / 100n
    }

    public getMaximumPayroll(finance:FinanceSeason): bigint {
        return BigInt(finance.revenue.projectedTotal.total) * MAX_PAYROLL_BUDGET_PERCENT / 100n
    }

    public canSupportPayrollChange(finance:FinanceSeason, currentPayroll:bigint, annualPayrollChange:bigint): boolean {
        return annualPayrollChange <= 0n || currentPayroll + annualPayrollChange <= this.getMaximumPayroll(finance)
    }

    public canAffordSustainableTransaction(finance:FinanceSeason, availableFunds:bigint, immediateCost:bigint, annualPayrollChange:bigint): boolean {

        if (!this.canAffordTransaction(finance, availableFunds, immediateCost, annualPayrollChange)) return false

        const games = finance.totalGamesPlayed + finance.totalGamesRemaining
        const currentPayroll = finance.totalGamesRemaining > 0 ? BigInt(finance.expenses.projectedRemaining.payroll) * BigInt(games) / BigInt(finance.totalGamesRemaining) : BigInt(finance.expenses.projectedTotal.payroll)
        if (!this.canSupportPayrollChange(finance, currentPayroll, annualPayrollChange)) return false

        const remainingChange = this.getRemainingPayrollChange(finance, annualPayrollChange)
        const operatingProfit = BigInt(finance.profit.projectedRemaining.total) - remainingChange

        // A transaction must not spend the cash reserve or depend on it to pay recurring salaries.
        if (operatingProfit < this.getOperatingReserve(finance)) return false

        const cashReserve = this.getCashReserve(finance)
        return availableFunds - immediateCost >= cashReserve &&
            this.getProjectedEndOfSeasonBalance(finance, availableFunds) - immediateCost - remainingChange >= cashReserve

    }

    public canSupportNextSeasonPayroll(finance:FinanceSeason, annualPayroll:bigint): boolean {
        const revenue = BigInt(finance.revenue.projectedTotal.total)
        const stadium = BigInt(finance.expenses.projectedTotal.stadiumLease)
        return annualPayroll <= this.getMaximumPayroll(finance) && annualPayroll + stadium + this.getCashReserve(finance) <= revenue
    }

    public getAffordableDevelopmentBudgetPercent(finance:FinanceSeason, availableFunds:bigint, reservedAnnualPayroll:bigint): number {

        const revenue = BigInt(finance.revenue.projectedRemaining.total)
        const development = BigInt(finance.expenses.projectedRemaining.playerDevelopment)
        const reserved = this.getRemainingPayrollChange(finance, reservedAnnualPayroll)
        const operatingAvailable = BigInt(finance.profit.projectedRemaining.total) + development - reserved - this.getOperatingReserve(finance)
        const cashAvailable = this.getProjectedEndOfSeasonBalance(finance, availableFunds) + development - reserved - this.getCashReserve(finance)
        const available = operatingAvailable < cashAvailable ? operatingAvailable : cashAvailable

        for (let percent = MAX_DEVELOPMENT_BUDGET_PERCENT; percent > 0; percent--) {
            if (this.calculateDevelopmentExpense(revenue, percent) <= available) return percent
        }
        return 0

    }

    getDefaultFinanceSeason(games:number): FinanceSeason {

        if (!Number.isInteger(games) || games < 2 || games % 2 != 0) {
            throw new Error("Invalid scheduled game count.")
        }

        return {

            diamondBalance: "0",

            currentTicketPrice: "0",

            homeGamesPlayed: 0,
            homeGamesRemaining: games / 2,

            awayGamesPlayed: 0,
            awayGamesRemaining: games / 2,

            totalGamesPlayed: 0,
            totalGamesRemaining: games,

            profit: {
                projectedRemaining: { total : "0"},
                projectedTotal: { total : "0"},
                seasonToDate: { total : "0"},
            },

            expenses: {
                seasonToDate: {
                    payroll: "0",
                    stadiumLease: "0",
                    playerDevelopment: "0",
                    total: "0"
                },

                projectedRemaining: {
                    payroll: "0",
                    stadiumLease: "0",
                    playerDevelopment: "0",
                    total: "0"
                },

                projectedTotal: {
                    payroll: "0",
                    stadiumLease: "0",
                    playerDevelopment: "0",
                    total: "0"
                }
            },

            revenue: {
                seasonToDate: {
                    seasonTickets: "0",
                    gate: "0",
                    localMedia: "0",
                    nationalMedia: "0",
                    total: "0",
                    perGame: "0"
                },

                projectedRemaining: {
                    seasonTickets: "0",
                    gate: "0",
                    perGame: "0",
                    localMedia: "0",
                    nationalMedia: "0",
                    total: "0"
                },

                projectedTotal: {
                    seasonTickets: "0",
                    gate: "0",
                    perGame: "0",
                    localMedia: "0",
                    nationalMedia: "0",
                    total: "0"
                }
            },

            attendance: {
                seasonTicketsSold: 0,

                projectedRemaining: {
                    gateTickets: 0,
                    seasonTickets: 0,
                    totalAttendance: 0
                },

                projectedTotal: {
                    gateTickets: 0,
                    seasonTickets: 0,
                    totalAttendance: 0
                },

                seasonToDate: {
                    gateTickets: 0,
                    seasonTickets: 0,
                    totalAttendance: 0
                }
            },

        }
    }

}

export { FinanceService, MAX_DEVELOPMENT_BUDGET_PERCENT }
