import assert from "node:assert/strict"
import { getContainer } from "./inversify.config.js"
import { SchemaService } from "../src/service/data/schema-service.js"
import { FinanceService } from "../src/service/finance-service.js"
import { City, League, Stadium, TeamLeagueSeason, PlayerLeagueSeason } from "../src/repository/dtos.js"
import { ethers } from "ethers"

describe("FinanceService", () => {
    let service:FinanceService
    let schemaService:SchemaService

    const money = (amount:number) => ethers.parseUnits(amount.toString(), "ether")
    const league = { rank: 1 } as League
    const city = { population: 300000 } as City
    const stadium = { capacity: 15000 } as Stadium

    function createTeam():TeamLeagueSeason {
        return {
            financeSeason: service.getDefaultFinanceSeason(162),
            fanInterestShortTerm: 0.5,
            fanInterestLongTerm: 0.5
        } as TeamLeagueSeason
    }

    function createRoster():PlayerLeagueSeason[] {
        return [{ playerId: "player-1", contractYear: { salary: money(162000).toString() } } as PlayerLeagueSeason]
    }

    before(async () => {
        const container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()
        service = container.get(FinanceService)
    })

    after(() => schemaService.close())

    it("initializes finances from a balanced 162 game schedule", () => {
        const finance = service.getDefaultFinanceSeason(162)
        assert.equal(finance.homeGamesRemaining, 81)
        assert.equal(finance.awayGamesRemaining, 81)
        assert.equal(finance.totalGamesRemaining, 162)
        assert.equal(finance.totalGamesPlayed, 0)
        assert.equal(finance.profit.seasonToDate.total, "0")
        assert.throws(() => service.getDefaultFinanceSeason(0))
        assert.throws(() => service.getDefaultFinanceSeason(161))
    })

    it("increases ticket price with fan interest", () => {
        const low = service.calculateTicketPrice(1, 0.2, 0.2, city.population, stadium.capacity)
        const high = service.calculateTicketPrice(1, 0.8, 0.8, city.population, stadium.capacity)
        assert.ok(high > low)
        assert.ok(low >= money(1))
        assert.ok(high <= money(75))
    })

    it("does not sell more tickets than stadium capacity", () => {
        const seasonTickets = service.calculateSeasonTicketSales(1, 1, 1, 10000000, stadium.capacity)
        const gateTickets = service.calculateSingleGameTicketSales(1, 1, 1, 10000000, stadium.capacity, seasonTickets)
        assert.ok(seasonTickets <= stadium.capacity * 0.75)
        assert.ok(seasonTickets + gateTickets <= stadium.capacity)
    })

    it("halves national media revenue and stadium leases at each lower rank", () => {
        assert.equal(service.getNationalMediaRevenuePerGame(1), money(150000))
        assert.equal(service.getNationalMediaRevenuePerGame(2), money(75000))
        assert.equal(service.calculateStadiumLease(1, 15000), money(1500000))
        assert.equal(service.calculateStadiumLease(2, 15000), money(750000))
    })

    it("projects attendance only for home games and payroll for all games", () => {
        const tls = createTeam()
        service.setFinancialProjections(tls, league, city, stadium, money(162000), 50)
        const finance = tls.financeSeason
        assert.equal(finance.attendance.projectedRemaining.seasonTickets, finance.attendance.seasonTicketsSold * 81)
        assert.equal(finance.expenses.projectedRemaining.payroll, money(162000).toString())
        assert.equal(BigInt(finance.profit.projectedTotal.total), BigInt(finance.revenue.projectedTotal.total) - BigInt(finance.expenses.projectedTotal.total))
    })

    it("keeps season ticket sales unchanged after fan interest changes", () => {
        const tls = createTeam()
        service.setFinancialProjections(tls, league, city, stadium, 0n, 50)
        const sold = tls.financeSeason.attendance.seasonTicketsSold
        tls.fanInterestShortTerm = 1
        tls.fanInterestLongTerm = 1
        service.setFinancialProjections(tls, league, city, stadium, 0n, 50)
        assert.equal(tls.financeSeason.attendance.seasonTicketsSold, sold)
    })

    it("collects ticket revenue at home and media revenue for both games", () => {
        const home = service.calculateGameFinances(createTeam(), league, city, stadium, createRoster(), true, 50)
        const away = service.calculateGameFinances(createTeam(), league, city, stadium, createRoster(), false, 50)
        assert.ok(home.gateTickets! > 0)
        assert.ok(BigInt(home.seasonTicketRevenue!) > 0n)
        assert.equal(away.gateTickets, 0)
        assert.equal(away.seasonTickets, 0)
        assert.equal(away.gateTicketRevenue, "0")
        assert.equal(away.seasonTicketRevenue, "0")
        assert.equal(home.localTvRevenue, away.localTvRevenue)
        assert.equal(home.nationalTvRevenue, away.nationalTvRevenue)
        assert.equal(home.payroll, money(1000).toString())
        assert.equal(home.payroll, away.payroll)
        assert.equal(home.stadiumLease, away.stadiumLease)
    })

    it("records actual attendance, revenue, expenses, profit and game counts", () => {
        const tls = createTeam()
        const game = service.calculateGameFinances(tls, league, city, stadium, createRoster(), true, 50)
        service.recordCompletedGame(tls.financeSeason, game, true)
        const finance = tls.financeSeason
        assert.equal(finance.homeGamesPlayed, 1)
        assert.equal(finance.homeGamesRemaining, 80)
        assert.equal(finance.awayGamesRemaining, 81)
        assert.equal(finance.totalGamesPlayed, 1)
        assert.equal(finance.totalGamesRemaining, 161)
        assert.equal(finance.attendance.seasonToDate.totalAttendance, game.gateTickets! + game.seasonTickets!)
        assert.equal(finance.revenue.seasonToDate.total, game.totalRevenue)
        assert.equal(finance.profit.seasonToDate.total, service.calculateGameProfit(game).toString())
        service.setFinancialProjections(tls, league, city, stadium, money(162000), 50)
        assert.equal(finance.attendance.projectedRemaining.seasonTickets, finance.attendance.seasonTicketsSold * 80)
    })

    it("calculates a loss when expenses exceed revenue", () => {
        assert.equal(service.calculateGameProfit({ totalRevenue: "100", payroll: "150", stadiumLease: "20" }), -70n)
    })

    it("charges the same development expense regardless of payroll or profit", () => {
        const lowPayroll = service.calculateGameFinances(createTeam(), league, city, stadium, createRoster(), true, 50)
        const highPayrollRoster = [{ playerId: "player-1", contractYear: { salary: money(1000000000).toString() } } as PlayerLeagueSeason]
        const highPayroll = service.calculateGameFinances(createTeam(), league, city, stadium, highPayrollRoster, true, 50)
        assert.equal(lowPayroll.totalRevenue, highPayroll.totalRevenue)
        assert.equal(lowPayroll.playerDevelopment, highPayroll.playerDevelopment)
        assert.equal(BigInt(highPayroll.playerDevelopment!), BigInt(highPayroll.totalRevenue!) / 2n)
        assert.ok(service.calculateGameProfit(highPayroll) < 0n)
    })

    it("includes development in actual expenses and projected profit", () => {
        const tls = createTeam()
        const home = service.calculateGameFinances(tls, league, city, stadium, createRoster(), true, 50)
        const away = service.calculateGameFinances(tls, league, city, stadium, createRoster(), false, 50)
        const projectedDevelopment = (BigInt(home.playerDevelopment!) + BigInt(away.playerDevelopment!)) * 81n
        assert.equal(tls.financeSeason.expenses.projectedRemaining.playerDevelopment, projectedDevelopment.toString())
        service.recordCompletedGame(tls.financeSeason, home, true)
        service.setFinancialProjections(tls, league, city, stadium, money(162000), 50)
        const expenses = tls.financeSeason.expenses
        assert.equal(expenses.seasonToDate.playerDevelopment, home.playerDevelopment)
        assert.equal(expenses.seasonToDate.total, (BigInt(home.payroll!) + BigInt(home.stadiumLease!) + BigInt(home.playerDevelopment!)).toString())
        assert.equal(expenses.projectedTotal.playerDevelopment, projectedDevelopment.toString())
        assert.equal(tls.financeSeason.profit.seasonToDate.total, service.calculateGameProfit(home).toString())
        assert.equal(tls.financeSeason.profit.projectedTotal.total, (BigInt(tls.financeSeason.revenue.projectedTotal.total) - BigInt(expenses.projectedTotal.total)).toString())
    })

    it("deducts development even when operating expenses already exceed revenue", () => {
        assert.equal(service.calculateGameProfit({ totalRevenue: "100", payroll: "150", stadiumLease: "20", playerDevelopment: "50" }), -120n)
    })

    it("requires a contract salary for each active roster player", () => {
        assert.equal(service.calculateProjectedPayroll(createRoster()), money(162000))
        assert.throws(() => service.calculateProjectedPayroll([{ playerId: "missing", contractYear: null } as PlayerLeagueSeason]), /Missing contract salary/)
    })
})
