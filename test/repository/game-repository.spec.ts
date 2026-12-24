import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { GameRepository } from "../../src/repository/game-repository.js"
import type { Game, Team, League, Season } from "../../src/repository/dtos.js"
import type { TeamInfo } from "../../src/service/enums.js"
import dayjs from "dayjs"


describe("GameRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: GameRepository

    const team = { _id: "team-1" } as Team
    const opponent = { _id: "team-2" } as Team
    const league = { _id: "league-1" } as League
    const season = { _id: "season-1", startDate: "2025-01-01", endDate: "2025-12-31" } as Season
    const date = new Date(2025, 5, 1, 12)

    function createGame(_id: string, changes: Partial<Game> = {}): Game {
        return {
            _id: _id,
            seasonId: season._id,
            leagueId: league._id,
            stadiumId: "stadium-1",
            playIndex: 0,
            away: { _id: opponent._id, players: [] } as TeamInfo,
            home: { _id: team._id, players: [] } as TeamInfo,
            count: { balls: 0, strikes: 0, outs: 0 },
            score: { away: 0, home: 0 },
            halfInnings: [],
            substitutions: [],
            currentInning: 1,
            isStarted: false,
            isTopInning: true,
            isComplete: false,
            isFinished: false,
            gameDate: "2025-06-01",
            startDate: "2025-06-01T12:00:00.000Z",
            ...changes
        }
    }

    function associate(gameId: string, teamId: string, updatedAt: string = "2025-06-01T12:00:00.000Z"): void {
        schemaService.getDatabase().prepare(`
            INSERT INTO game_team (gameId, teamId, createdAt, updatedAt)
            VALUES (?, ?, ?, ?)
        `).run(gameId, teamId, updatedAt, updatedAt)
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()
        repository = container.get<GameRepository>("GameRepository")

        const database = schemaService.getDatabase()
        database.prepare("INSERT INTO season (_id, startDate, endDate) VALUES (?, ?, ?)").run(season._id, season.startDate, season.endDate)
        database.prepare("INSERT INTO season (_id, startDate, endDate) VALUES (?, ?, ?)").run("season-2", "2026-01-01", "2026-12-31")
        database.prepare("INSERT INTO league (_id) VALUES (?), (?)").run(league._id, "league-2")
        database.prepare("INSERT INTO stadium (_id, name, capacity) VALUES (?, ?, ?)").run("stadium-1", "Stadium", 22000)
        const insertTeam = database.prepare(`
            INSERT INTO team (_id, longTermRating, seasonRating, developmentStrategy, colors)
            VALUES (?, '{}', '{}', '{}', '{}')
        `)
        insertTeam.run(team._id)
        insertTeam.run(opponent._id)
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined for a missing game", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates and retrieves a game with JSON and boolean fields", () => {
        const game = createGame("game-1", { summary: { result: "test" }, useDH: true })
        const saved = repository.put(game)

        assert.equal(saved._id, game._id)
        assert.deepEqual(saved.home, game.home)
        assert.deepEqual(saved.away, game.away)
        assert.deepEqual(saved.count, game.count)
        assert.deepEqual(saved.score, game.score)
        assert.deepEqual(saved.halfInnings, [])
        assert.deepEqual(saved.substitutions, [])
        assert.deepEqual(saved.summary, game.summary)
        assert.equal(saved.isTopInning, true)
        assert.equal(saved.isStarted, false)
        assert.equal(saved.useDH, true)
        assert.ok(saved.dateCreated)
        assert.ok(saved.lastUpdated)
        assert.deepEqual(repository.get(game._id), saved)
    })

    it("supports nullable columns and defaults useDH to false", () => {
        const saved = repository.put({ _id: "game-1", seasonId: season._id, leagueId: league._id, playIndex: 0 })
        assert.equal(saved.home, null)
        assert.equal(saved.away, null)
        assert.equal(saved.summary, null)
        assert.equal(saved.isComplete, null)
        assert.equal(saved.startDate, null)
        assert.equal(saved.useDH, false)
        assert.equal(repository.put({ ...saved, useDH: null }).useDH, null)
    })

    it("updates game state without changing creation date", () => {
        const game = repository.put(createGame("game-1", { dateCreated: "2025-01-01T00:00:00.000Z" }))
        const updated = repository.put({ ...game, score: { away: 2, home: 1 }, isStarted: true, playIndex: 7, dateCreated: "2026-01-01T00:00:00.000Z" })
        assert.equal(updated.dateCreated, game.dateCreated)
        assert.equal(updated.playIndex, 7)
        assert.equal(updated.isStarted, true)
        assert.deepEqual(updated.score, { away: 2, home: 1 })
        assert.deepEqual(repository.get(game._id), updated)
    })

    it("refreshes lastUpdated when saving", () => {
        const game = repository.put(createGame("game-1"))
        schemaService.getDatabase().prepare("UPDATE game SET lastUpdated = ? WHERE _id = ?").run("2020-01-01T00:00:00.000Z", game._id)
        assert.ok(repository.put(game).lastUpdated! > "2020-01-01T00:00:00.000Z")
    })

    it("retrieves games by ids without duplicates", () => {
        repository.put(createGame("a"))
        repository.put(createGame("b"))
        assert.deepEqual(repository.getByIds(["a", "missing", "a"]).map(game => game._id), ["a"])
        assert.deepEqual(repository.getByIds([]), [])
    })

    it("filters and paginates games without summaries", () => {
        repository.put(createGame("a"))
        repository.put(createGame("b"))
        repository.put(createGame("c", { summary: {} }))
        schemaService.getDatabase().prepare("UPDATE game SET lastUpdated = ? WHERE _id = ?").run("2020-01-01T00:00:00.000Z", "a")
        assert.deepEqual(repository.getIdsNoSummary(), ["b", "a"])
        assert.deepEqual(repository.getIdsNoSummary({ limit: 1, offset: 1 }), ["a"])
    })

    it("filters creation and update timestamps strictly after the supplied time", () => {
        repository.put(createGame("a", { dateCreated: "2025-01-01T00:00:00.000Z" }))
        repository.put(createGame("b", { dateCreated: "2025-01-02T00:00:00.000Z" }))
        schemaService.getDatabase().prepare("UPDATE game SET lastUpdated = dateCreated").run()
        const cutoff = new Date("2025-01-01T00:00:00.000Z")
        assert.deepEqual(repository.getIdsCreatedSince(cutoff), ["b"])
        assert.deepEqual(repository.getIdsUpdatedSince(cutoff), ["b"])
    })

    it("returns the most recent simulation and scheduled timestamps", () => {
        assert.equal(repository.getLastUpdate(), undefined)
        assert.equal(repository.getRecentScheduledDate(), undefined)
        repository.put(createGame("a", { currentSimDate: "2025-06-03T12:00:00.000Z" }))
        repository.put(createGame("b", { startDate: "2025-06-04T12:00:00.000Z" }))
        assert.deepEqual(repository.getLastUpdate(), new Date("2025-06-03T12:00:00.000Z"))
        assert.deepEqual(repository.getRecentScheduledDate(), new Date("2025-06-04T12:00:00.000Z"))
    })

    it("distinguishes started, complete, and finished games", () => {
        repository.put(createGame("scheduled"))
        repository.put(createGame("live", { isStarted: true }))
        repository.put(createGame("complete", { isStarted: true, isComplete: true, startDate: "2025-06-01T13:00:00.000Z" }))
        repository.put(createGame("finished", { isStarted: true, isComplete: true, isFinished: true, startDate: "2025-06-01T14:00:00.000Z" }))
        associate("live", team._id)
        associate("complete", team._id)
        assert.deepEqual(repository.getInProgressIds(), ["live"])
        assert.deepEqual(repository.getInProgressIdsByTeam(team), ["live"])
        assert.deepEqual(repository.getInProgressIdsByDate(date), ["live", "complete", "finished"])
        assert.deepEqual(repository.getCompleteAndUnfinishedByDateIds(date), ["complete"])
        assert.deepEqual(repository.getUnfinishedByDateIds(date).sort(), ["complete", "live", "scheduled"])
    })

    it("finds incomplete games scheduled before now", () => {
        repository.put(createGame("past", { startDate: "2000-01-01T00:00:00.000Z" }))
        repository.put(createGame("future", { startDate: "2999-01-01T00:00:00.000Z" }))
        repository.put(createGame("complete", { isComplete: true }))
        assert.deepEqual(repository.getReadyForIncrementIds(), ["past"])
    })

    it("filters by game date and league independently of start date", () => {
        repository.put(createGame("a", { startDate: "2025-06-02T12:00:00.000Z" }))
        repository.put(createGame("b", { leagueId: "league-2", startDate: "2025-06-01T13:00:00.000Z" }))
        repository.put(createGame("c", { gameDate: "2025-06-02" }))
        assert.deepEqual(repository.getByDateIds(date), ["b", "a"])
        assert.deepEqual(repository.getByDateAndLeagueIds(date, league), ["a"])
        assert.deepEqual(repository.getUnfinishedByDateAndLeagueIds(date, league), ["a"])
        assert.deepEqual(repository.getUnfinishedByLeagueIds(league), ["c", "a"])
    })

    it("lists games by league with pagination", () => {
        repository.put(createGame("a", { dateCreated: "2025-01-01T00:00:00.000Z" }))
        repository.put(createGame("b", { dateCreated: "2025-01-02T00:00:00.000Z" }))
        repository.put(createGame("c", { leagueId: "league-2" }))
        assert.deepEqual(repository.getByLeagueIds(league), ["b", "a"])
        assert.deepEqual(repository.getByLeagueIds(league, { limit: 1, offset: 1 }), ["a"])
    })

    it("filters by dates and teams without duplicate game ids", () => {
        repository.put(createGame("a"))
        repository.put(createGame("b", { gameDate: "2025-06-02", startDate: "2025-06-02T12:00:00.000Z" }))
        associate("a", team._id)
        associate("a", opponent._id)
        associate("b", team._id)
        assert.deepEqual(repository.getByDateAndTeamIds(date, [team, opponent]), ["a"])
        assert.deepEqual(repository.getByDatesAndTeamIds([date, new Date(2025, 5, 2, 12)], [team, opponent]), ["a", "b"])
        assert.deepEqual(repository.getByDateAndTeamIds(date, []), [])
        assert.deepEqual(repository.getByDatesAndTeamIds([], [team]), [])
    })

    it("orders team games by association update timestamp and paginates", () => {
        repository.put(createGame("a"))
        repository.put(createGame("b"))
        associate("a", team._id, "2025-06-01T12:00:00.000Z")
        associate("b", team._id, "2025-06-02T12:00:00.000Z")
        assert.deepEqual(repository.getIdsByTeam(team), ["b", "a"])
        assert.deepEqual(repository.getIdsByTeam(team, 1, 1), ["a"])
    })

    it("finds recent and upcoming games by scheduled calendar date", () => {
        const today = dayjs().format("YYYY-MM-DD")
        repository.put(createGame("past", { startDate: "2000-01-01T12:00:00.000Z" }))
        repository.put(createGame("today", { startDate: today + "T12:00:00.000Z" }))
        repository.put(createGame("future", { startDate: "2999-01-01T12:00:00.000Z" }))
        for (const id of ["past", "today", "future"]) associate(id, team._id)
        assert.deepEqual(repository.getRecentIdsByTeam(team), ["today", "past"])
        assert.deepEqual(repository.getUpcomingIdsByTeam(team), ["today", "future"])
    })

    it("filters team games by period and season", () => {
        repository.put(createGame("a"))
        repository.put(createGame("b", { seasonId: "season-2", gameDate: "2026-06-01", startDate: "2026-06-01T12:00:00.000Z" }))
        associate("a", team._id)
        associate("b", team._id)
        assert.deepEqual(repository.getIdsByTeamAndPeriod(team, date, date), ["a"])
        assert.deepEqual(repository.getIdsByTeamAndSeason(team, season), ["a"])
    })

    it("returns results only for finished games", () => {
        repository.put(createGame("finished", { isFinished: true, winningTeamId: team._id, losingTeamId: opponent._id }))
        repository.put(createGame("complete", { isComplete: true }))
        assert.deepEqual(repository.getResultsByDate(date), [{ winningTeamId: team._id, losingTeamId: opponent._id }])
    })

    it("returns distinct previous scheduled dates with unfinished games", () => {
        repository.put(createGame("a", { startDate: "2025-05-30T12:00:00.000Z" }))
        repository.put(createGame("b", { startDate: "2025-05-30T13:00:00.000Z" }))
        repository.put(createGame("c", { startDate: "2025-05-31T12:00:00.000Z", isFinished: true }))
        repository.put(createGame("d"))
        assert.deepEqual(repository.getPreviousDatesWithUnfinishedGames(date), ["2025-05-30"])
    })

    it("updates only home and away when updating existing game ratings", () => {
        const saved = repository.put(createGame("a", { playIndex: 5 }))
        const home = { ...saved.home, name: "Updated" } as TeamInfo
        repository.updateGameRatings([{ ...saved, home: home, playIndex: 99 }])
        assert.deepEqual(repository.get("a"), { ...saved, home: home })
    })

    it("inserts a missing game when updating game ratings", () => {
        const game = createGame("a")
        repository.updateGameRatings([game])
        assert.deepEqual(repository.get("a")?.home, game.home)
        assert.deepEqual(repository.get("a")?.away, game.away)
    })

    it("counts scheduled home and total games played and remaining within the season", () => {
        repository.put(createGame("a", { isStarted: true, isComplete: true, isFinished: true }))
        repository.put(createGame("b", { gameDate: "2025-06-02", home: { _id: opponent._id } as TeamInfo }))
        repository.put(createGame("c", { seasonId: "season-2", gameDate: "2026-06-01" }))
        for (const id of ["a", "b", "c"]) associate(id, team._id)
        assert.deepEqual(repository.getGameCountsByTeamSeason(team, season, date), {
            homeGamesPlayed: 1,
            homeGamesRemaining: 0,
            totalGamesPlayed: 1,
            totalGamesRemaining: 1
        })
        assert.deepEqual(repository.getGameCountsByTeamSeason(opponent, season, date), {
            homeGamesPlayed: 0,
            homeGamesRemaining: 0,
            totalGamesPlayed: 0,
            totalGamesRemaining: 0
        })
    })

    it("counts unfinished games on or before the current date as remaining", () => {
        repository.put(createGame("scheduled"))
        repository.put(createGame("live", { isStarted: true }))
        repository.put(createGame("complete", { isStarted: true, isComplete: true }))
        for (const id of ["scheduled", "live", "complete"]) associate(id, team._id)

        assert.deepEqual(repository.getGameCountsByTeamSeason(team, season, date), {
            homeGamesPlayed: 0,
            homeGamesRemaining: 3,
            totalGamesPlayed: 0,
            totalGamesRemaining: 3
        })
    })

    it("includes games on the final day of the season", () => {
        repository.put(createGame("final", { gameDate: "2025-12-31", startDate: "2025-12-31T23:00:00.000Z" }))
        associate("final", team._id)
        assert.deepEqual(repository.getIdsByTeamAndSeason(team, season), ["final"])
    })

    it("retrieves a schedule by league and season", () => {
        repository.put(createGame("a"))
        repository.put(createGame("b", { leagueId: "league-2" }))
        repository.put(createGame("c", { seasonId: "season-2" }))
        assert.deepEqual(repository.getIdsByLeagueAndSeason(league, season), ["a"])
    })

    it("enforces foreign keys", () => {
        assert.throws(() => repository.put(createGame("a", { leagueId: "missing" })), /FOREIGN KEY/)
    })

    it("rolls back inserts and updates inside a failed transaction", () => {
        const original = repository.put(createGame("a"))
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put(createGame("b"))
                repository.put({ ...original, playIndex: 7 })
                throw new Error("Rollback")
            })
        }, /Rollback/)
        assert.equal(repository.get("b"), undefined)
        assert.deepEqual(repository.get("a"), original)
    })

})
