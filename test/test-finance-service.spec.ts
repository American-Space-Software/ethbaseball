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
        assert.equal(service.getNationalMediaRevenuePerGame(1), money(1600000))
        assert.equal(service.getNationalMediaRevenuePerGame(2), money(800000))
        assert.equal(service.calculateStadiumLease(1, 15000), money(30000000))
        assert.equal(service.calculateStadiumLease(2, 15000), money(15000000))
    })

    it("projects attendance only for home games and payroll for all games", () => {
        const tls = createTeam()
        service.setFinancialProjections(tls, league, city, stadium, money(162000), 25)
        const finance = tls.financeSeason
        assert.equal(finance.attendance.projectedRemaining.seasonTickets, finance.attendance.seasonTicketsSold * 81)
        assert.equal(finance.expenses.projectedRemaining.payroll, money(162000).toString())
        assert.equal(BigInt(finance.profit.projectedTotal.total), BigInt(finance.revenue.projectedTotal.total) - BigInt(finance.expenses.projectedTotal.total))
    })

    it("keeps season ticket sales unchanged after fan interest changes", () => {
        const tls = createTeam()
        service.setFinancialProjections(tls, league, city, stadium, 0n, 25)
        const sold = tls.financeSeason.attendance.seasonTicketsSold
        tls.fanInterestShortTerm = 1
        tls.fanInterestLongTerm = 1
        service.setFinancialProjections(tls, league, city, stadium, 0n, 25)
        assert.equal(tls.financeSeason.attendance.seasonTicketsSold, sold)
    })

    it("collects ticket revenue at home and media revenue for both games", () => {
        const home = service.calculateGameFinances(createTeam(), league, city, stadium, createRoster(), true, 25)
        const away = service.calculateGameFinances(createTeam(), league, city, stadium, createRoster(), false, 25)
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
        const game = service.calculateGameFinances(tls, league, city, stadium, createRoster(), true, 25)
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
        service.setFinancialProjections(tls, league, city, stadium, money(162000), 25)
        assert.equal(finance.attendance.projectedRemaining.seasonTickets, finance.attendance.seasonTicketsSold * 80)
    })

    it("calculates a loss when expenses exceed revenue", () => {
        assert.equal(service.calculateGameProfit({ totalRevenue: "100", payroll: "150", stadiumLease: "20" }), -70n)
    })

    it("charges the same development expense regardless of payroll or profit", () => {
        const lowPayroll = service.calculateGameFinances(createTeam(), league, city, stadium, createRoster(), true, 25)
        const highPayrollRoster = [{ playerId: "player-1", contractYear: { salary: money(1000000000).toString() } } as PlayerLeagueSeason]
        const highPayroll = service.calculateGameFinances(createTeam(), league, city, stadium, highPayrollRoster, true, 25)
        assert.equal(lowPayroll.totalRevenue, highPayroll.totalRevenue)
        assert.equal(lowPayroll.playerDevelopment, highPayroll.playerDevelopment)
        assert.equal(BigInt(highPayroll.playerDevelopment!), BigInt(highPayroll.totalRevenue!) / 4n)
        assert.ok(service.calculateGameProfit(highPayroll) < 0n)
    })

    it("caps development expenses at 25 percent of gross revenue, including older saved budgets", () => {
        assert.equal(service.calculateDevelopmentExpense(100n, 0), 0n)
        assert.equal(service.calculateDevelopmentExpense(100n, 10), 10n)
        assert.equal(service.calculateDevelopmentExpense(100n, 25), 25n)
        assert.equal(service.calculateDevelopmentExpense(100n, 26), 25n)
        assert.equal(service.calculateDevelopmentExpense(100n, 100), 25n)

        let capped = service.calculateGameFinances(createTeam(), league, city, stadium, createRoster(), true, 25)
        let legacy = service.calculateGameFinances(createTeam(), league, city, stadium, createRoster(), true, 50)
        assert.equal(legacy.playerDevelopment, capped.playerDevelopment)
        assert.equal(BigInt(capped.playerDevelopment), BigInt(capped.totalRevenue) / 4n)
    })

    it("includes development in actual expenses and projected profit", () => {
        const tls = createTeam()
        const home = service.calculateGameFinances(tls, league, city, stadium, createRoster(), true, 25)
        const away = service.calculateGameFinances(tls, league, city, stadium, createRoster(), false, 25)
        const projectedDevelopment = (BigInt(home.playerDevelopment!) + BigInt(away.playerDevelopment!)) * 81n
        assert.equal(tls.financeSeason.expenses.projectedRemaining.playerDevelopment, projectedDevelopment.toString())
        service.recordCompletedGame(tls.financeSeason, home, true)
        service.setFinancialProjections(tls, league, city, stadium, money(162000), 25)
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

    it("projects end-of-season balance using available funds and remaining profit", () => {
        const finance = service.getDefaultFinanceSeason(162)
        finance.diamondBalance = money(999999).toString()
        finance.profit.seasonToDate.total = money(50000).toString()
        finance.profit.projectedRemaining.total = money(30000).toString()
        finance.profit.projectedTotal.total = money(80000).toString()

        assert.equal(service.getProjectedEndOfSeasonBalance(finance, money(100000)), money(130000))

        finance.profit.projectedRemaining.total = money(-120000).toString()

        assert.equal(service.getProjectedEndOfSeasonBalance(finance, money(100000)), money(-20000))
    })

    it("rejects transactions that exceed available cash even when future profits are sufficient", () => {
        const finance = service.getDefaultFinanceSeason(162)
        finance.profit.projectedRemaining.total = money(100000).toString()

        assert.equal(service.canAffordTransaction(finance, money(10000), money(10001), 0n), false)
        assert.equal(service.canAffordTransaction(finance, money(10000), money(10000), 0n), true)
    })

    it("checks the impact of additional annual payroll on projected season-end balance", () => {
        const finance = service.getDefaultFinanceSeason(162)
        finance.profit.projectedRemaining.total = money(20000).toString()

        assert.equal(service.canAffordTransaction(finance, money(100000), money(20000), money(97200)), true)
        assert.equal(service.canAffordTransaction(finance, money(100000), money(20000), money(100440)), false)
    })

    it("prorates payroll changes over remaining games", () => {
        const finance = service.getDefaultFinanceSeason(162)
        finance.totalGamesPlayed = 81
        finance.totalGamesRemaining = 81
        finance.homeGamesPlayed = 40
        finance.awayGamesPlayed = 41
        finance.homeGamesRemaining = 41
        finance.awayGamesRemaining = 40

        assert.equal(service.canAffordTransaction(finance, money(100000), money(19000), money(162000)), true)
        assert.equal(service.canAffordTransaction(finance, money(100000), money(19001), money(162000)), false)
    })

    it("accounts for release costs and payroll reductions", () => {
        const finance = service.getDefaultFinanceSeason(162)
        finance.profit.projectedRemaining.total = money(-70000).toString()

        assert.equal(service.canAffordTransaction(finance, money(50000), money(10000), money(-32400)), true)
        assert.equal(service.canAffordTransaction(finance, money(50000), money(10000), money(-29160)), false)
        assert.equal(service.canAffordTransaction(finance, money(5000), money(10000), money(-162000)), false)
    })

    it("accounts for funds received from selling a player", () => {
        const finance = service.getDefaultFinanceSeason(162)
        finance.profit.projectedRemaining.total = money(-50000).toString()

        assert.equal(service.canAffordTransaction(finance, money(10000), money(-40000), 0n), true)
        assert.equal(service.canAffordTransaction(finance, money(10000), money(-39000), 0n), false)
    })

    it("does not charge additional current-season payroll when no games remain", () => {
        const finance = service.getDefaultFinanceSeason(162)
        finance.totalGamesPlayed = 162
        finance.totalGamesRemaining = 0
        finance.homeGamesPlayed = 81
        finance.awayGamesPlayed = 81
        finance.homeGamesRemaining = 0
        finance.awayGamesRemaining = 0

        assert.equal(service.canAffordTransaction(finance, money(50000), money(50000), money(162000)), true)
        assert.equal(service.canAffordTransaction(finance, money(50000), money(50001), money(162000)), false)
    })

    it("requires a contract salary for each active roster player", () => {
        assert.equal(service.calculateProjectedPayroll(createRoster()), money(162000))
        assert.throws(() => service.calculateProjectedPayroll([{ playerId: "missing", contractYear: null } as PlayerLeagueSeason]), /Missing contract salary/)
    })
    it("limits annual payroll to 60 percent of projected revenue", () => {
        const finance = service.getDefaultFinanceSeason(162)
        finance.revenue.projectedTotal.total = money(1000000).toString()
        assert.equal(service.getMaximumPayroll(finance), money(600000))
        assert.equal(service.canSupportPayrollChange(finance, money(550000), money(50000)), true)
        assert.equal(service.canSupportPayrollChange(finance, money(550000), money(50001)), false)
        assert.equal(service.canSupportPayrollChange(finance, money(800000), money(-100000)), true)
        assert.equal(service.canSupportPayrollChange(finance, money(700000), money(50000)), false)
        assert.equal(service.canSupportNextSeasonPayroll(finance, money(600000)), true)
        assert.equal(service.canSupportNextSeasonPayroll(finance, money(600001)), false)
    })

    it("rejects excessive payroll even with ample cash", () => {
        const finance = service.getDefaultFinanceSeason(162)
        finance.revenue.projectedTotal.total = money(1000000).toString()
        finance.revenue.projectedRemaining.total = money(1000000).toString()
        finance.expenses.projectedRemaining.payroll = money(500000).toString()
        finance.profit.projectedRemaining.total = money(500000).toString()
        assert.equal(service.canAffordSustainableTransaction(finance, money(10000000), 0n, money(100000)), true)
        assert.equal(service.canAffordSustainableTransaction(finance, money(10000000), 0n, money(100001)), false)
    })

})
