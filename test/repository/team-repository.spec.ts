import assert from "node:assert/strict"
import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { TeamRepository } from "../../src/repository/team-repository.js"
import type { Team, League, Season, User } from "../../src/repository/dtos.js"


describe("TeamRepository", () => {
    let repository: TeamRepository
    let schemaService: SchemaService
    const season: Season = {
        _id: "season-1",
        startDate: "2025-01-01T00:00:00.000Z",
        endDate: "2025-12-31T00:00:00.000Z",
        isComplete: false,
        isInitialized: true,
        promotionRelegationLog: null,
        lastUpdated: null,
        dateCreated: null
    }

    const league: League = {
        _id: "league-1",
        rank: null,
        name: null,
        baseDiamondReward: null,
        pitchEnvironmentTarget: null,
        lastUpdated: null,
        dateCreated: null
    }

    function createTeam(id: string, rating = 1500, userId: string | null = null): Team {
        return {
            _id: id,
            name: id,
            abbrev: null,
            mintKey: null,
            userId: userId,
            longTermRating: { rating: rating, ratingDeviation: 350, volatility: 0.06 },
            seasonRating: { rating: rating, ratingDeviation: 350, volatility: 0.06 },
            developmentStrategy: { budgetPercent: 25 },
            colors: { color1: "#123456", color2: "#abcdef" },
            lastGamePlayed: null,
            lastUpdated: null,
            dateCreated: null
        }
    }

    function assign(team: Team, leagueId = "league-1", seasonId = "season-1", cityId: string | null = null, stadiumId: string | null = null): void {
        schemaService.getDatabase().prepare(`
            INSERT INTO team_league_season (_id, teamId, leagueId, seasonId, longTermRating, seasonRating, financeSeason, overallRecord, cityId, stadiumId)
            VALUES (?, ?, ?, ?, ?, ?, '{}', '{}', ?, ?)
        `).run(`${team._id}-${leagueId}-${seasonId}`, team._id, leagueId, seasonId, JSON.stringify(team.longTermRating), JSON.stringify(team.seasonRating), cityId, stadiumId)
    }

    function game(id: string, winner: Team, loser: Team, complete = true, gameDate = "2025-06-01"): void {
        const db = schemaService.getDatabase()
        db.prepare(`INSERT INTO game (_id, playIndex, seasonId, leagueId, winningTeamId, losingTeamId, isComplete, gameDate) VALUES (?, 0, ?, ?, ?, ?, ?, ?)`)
            .run(id, season._id, league._id, winner._id, loser._id, Number(complete), gameDate)
        const insert = db.prepare(`INSERT INTO game_team (gameId, teamId, createdAt, updatedAt) VALUES (?, ?, ?, ?)`)
        for (const team of [winner, loser]) {
            insert.run(id, team._id, season.startDate, season.startDate)
        }
    }

    beforeEach(async () => {
        const container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()
        repository = container.get<TeamRepository>("TeamRepository")
        const db = schemaService.getDatabase()
        db.prepare(`INSERT INTO league (_id) VALUES (?)`).run(league._id)
        db.prepare(`INSERT INTO league (_id) VALUES (?)`).run("league-2")
        db.prepare(`INSERT INTO season (_id, startDate, endDate) VALUES (?, ?, ?)`).run(season._id, season.startDate, season.endDate)
        db.prepare(`INSERT INTO season (_id, startDate) VALUES (?, ?)`).run("season-2", "2026-01-01T00:00:00.000Z")
    })

    afterEach(() => schemaService.close())

    it("returns undefined for a missing team", () => {
        assert.equal(repository.get("missing"), undefined)
        assert.equal(repository.getWithCityAndStadium("missing"), undefined)
    })

    it("persists and decodes all team fields", () => {
        const saved = repository.put({ ...createTeam("a"), abbrev: "AAA", mintKey: "mint", lastGamePlayed: "2025-06-01T00:00:00.000Z" })
        assert.deepEqual(repository.get("a"), saved)
        assert.deepEqual(saved.colors, createTeam("a").colors)
        assert.equal(saved.userId, null)
        assert.ok(saved.dateCreated)
        assert.ok(saved.lastUpdated)
    })

    it("updates without duplicating a team or changing its creation date", () => {
        const original = repository.put({ ...createTeam("a"), dateCreated: season.startDate })
        const updated = repository.put({ ...original, name: "New name", dateCreated: "2026-01-01T00:00:00.000Z" })
        assert.equal(updated.name, "New name")
        assert.equal(updated.dateCreated, original.dateCreated)
        assert.deepEqual(repository.get("a"), updated)
        assert.equal(repository.count(), 1)
    })

    it("retrieves unique matching ids and handles empty lists", () => {
        repository.put(createTeam("a"))
        repository.put(createTeam("b"))
        assert.deepEqual(repository.getByIds(["a", "a", "missing"]).map(t => t._id), ["a"])
        assert.deepEqual(repository.getByIds([]), [])
        assert.deepEqual(repository.getIds().sort(), ["a", "b"])
    })

    it("lists by numeric season rating with pagination", () => {
        repository.put(createTeam("a", 900))
        repository.put(createTeam("b", 1500))
        repository.put(createTeam("c", 1100))
        assert.deepEqual(repository.list(2, 0).map(t => t._id), ["b", "c"])
        assert.deepEqual(repository.list(2, 2).map(t => t._id), ["a"])
    })

    it("filters user teams and sorts by rating", () => {
        repository.put(createTeam("a", 900, "user-1"))
        repository.put(createTeam("b", 1500, "user-1"))
        repository.put(createTeam("c", 2000, "user-2"))
        assert.deepEqual(repository.getByUser({ _id: "user-1" } as User).map(t => t._id), ["b", "a"])
    })

    it("finds the closest bot to the supplied rating", () => {
        repository.put(createTeam("a", 900))
        repository.put(createTeam("b", 1550))
        repository.put(createTeam("c", 1500, "user-1"))
        assert.equal(repository.getClosetRatedBot(1500)?._id, "b")
        assert.equal(repository.getClosetRatedBot(950)?._id, "a")
    })

    it("returns no bot when every team belongs to a user", () => {
        repository.put(createTeam("a", 1500, "user-1"))
        assert.equal(repository.getClosetRatedBot(1500), undefined)
    })

    it("loads city and stadium from the latest season assignment", () => {
        const team = repository.put(createTeam("a"))
        const db = schemaService.getDatabase()
        db.prepare(`INSERT INTO city (_id, name, state, population) VALUES ('city', 'Test City', 'PA', 123)`).run()
        db.prepare(`INSERT INTO stadium (_id, name, capacity) VALUES ('stadium', 'Test Stadium', 40000)`).run()
        assign(team)
        assign(team, "league-2", "season-2", "city", "stadium")
        const fetched = repository.getWithCityAndStadium(team._id)!
        assert.equal(fetched.city?._id, "city")
        assert.equal(fetched.stadium?._id, "stadium")
    })

    it("returns null city and stadium for an unassigned team", () => {
        repository.put(createTeam("a"))
        const team = repository.getWithCityAndStadium("a")!
        assert.equal(team.city, null)
        assert.equal(team.stadium, null)
    })

    it("lists teams by league and season and counts their latest league assignments", () => {
        const a = repository.put(createTeam("a", 900))
        const b = repository.put(createTeam("b", 1500))
        assign(a)
        assign(b)
        assign(b, "league-2", "season-2")
        assert.deepEqual(repository.listByLeagueAndSeason(league, season).map(t => t._id), ["b", "a"])
        assert.deepEqual(repository.listBySeason(season).map(t => t._id).sort(), ["a", "b"])
        assert.equal(repository.countByLeague(league), 1)
        assert.equal(repository.countByLeague({ ...league, _id: "league-2" }), 1)
    })

    it("lists only unowned teams assigned to the requested season without duplicates", () => {
        schemaService.getDatabase().prepare('INSERT INTO "user" (_id) VALUES (?)').run("unowned-query-user")

        const a = repository.put(createTeam("a"))
        const b = repository.put(createTeam("b"))
        const human = repository.put(createTeam("human", 1500, "unowned-query-user"))
        const otherSeason = repository.put(createTeam("other-season"))
        repository.put(createTeam("unassigned"))

        assign(a)
        assign(a, "league-2")
        assign(b, "league-2")
        assign(human)
        assign(otherSeason, "league-1", "season-2")

        assert.deepEqual(repository.listUnownedTeamsBySeason(season).map(team => team._id).sort(), ["a", "b"])
        assert.deepEqual(repository.listUnownedTeamsBySeason({ ...season, _id: "season-2" }).map(team => team._id), ["other-season"])
    })

    it("excludes a team after a user takes ownership", () => {
        schemaService.getDatabase().prepare('INSERT INTO "user" (_id) VALUES (?)').run("unowned-query-user")

        const team = repository.put(createTeam("a"))
        assign(team)

        assert.equal(repository.listUnownedTeamsBySeason(season).length, 1)

        repository.put({ ...team, userId: "unowned-query-user" })

        assert.deepEqual(repository.listUnownedTeamsBySeason(season), [])
    })

    it("returns an empty list when the season has no unowned teams", () => {
        assert.deepEqual(repository.listUnownedTeamsBySeason(season), [])
    })

    it("returns decoded ratings for all or selected teams", () => {
        const a = repository.put(createTeam("a"))
        repository.put(createTeam("b"))
        assert.equal(repository.getRatings().length, 2)
        assert.deepEqual(repository.getRatingsForIds(["a"]), [{ _id: a._id, longTermRating: a.longTermRating, seasonRating: a.seasonRating }])
        assert.deepEqual(repository.getRatingsForIds([]), [])
    })

    it("filters updated teams inclusively", () => {
        repository.put(createTeam("a"))
        repository.put(createTeam("b"))
        const db = schemaService.getDatabase()
        db.prepare(`UPDATE team SET lastUpdated = ? WHERE _id = ?`).run("2025-01-01T00:00:00.000Z", "a")
        db.prepare(`UPDATE team SET lastUpdated = ? WHERE _id = ?`).run("2025-02-01T00:00:00.000Z", "b")
        assert.deepEqual(repository.getUpdatedSince(new Date("2025-02-01")).map(t => t._id), ["b"])
    })

    it("calculates records and ranks using completed games", () => {
        const a = repository.put(createTeam("a"))
        const b = repository.put(createTeam("b"))
        game("g1", a, b)
        game("g2", a, b)
        game("g3", b, a, false)
        const records = repository.getOverallRecordsBySeason(season)
        assert.equal(records.length, 2)
        assert.equal(records[0]._id, a._id)
        assert.equal(records[0].overallRecord.wins, 2)
        assert.equal(records[0].overallRecord.rank, 1)
        assert.equal(records[1].overallRecord.losses, 2)
        assert.equal(repository.getOverallRecordBySeason(b, season)?.overallRecord.gamesBehind, 2)
    })

    it("returns no record for a team without games", () => {
        const a = repository.put(createTeam("a"))
        assert.equal(repository.getOverallRecordBySeason(a, season), undefined)
    })

    it("retrieves distinct team ids by game date and season date range", () => {
        const a = repository.put(createTeam("a"))
        const b = repository.put(createTeam("b"))
        const c = repository.put(createTeam("c"))
        game("g1", a, b)
        game("g2", b, a)
        game("g3", a, c, true, "2026-01-01")
        assert.deepEqual(repository.getTeamIdsByGameDate(new Date(2025, 5, 1)).sort(), ["a", "b"])
        assert.deepEqual(repository.getTeamIdsBySeason(season).sort(), ["a", "b"])
    })

    it("rolls back changes inside a failed transaction", () => {
        const original = repository.put(createTeam("a"))
        assert.throws(() => schemaService.transaction(() => {
            repository.put({ ...original, name: "Changed" })
            repository.put(createTeam("b"))
            throw new Error("Rollback")
        }), /Rollback/)
        assert.deepEqual(repository.get("a"), original)
        assert.equal(repository.get("b"), undefined)
    })
    it("bulk saves new and existing teams", () => {
        const original = repository.put(createTeam("a"))
        const next = createTeam("b", 1700)
        repository.putAll([{ ...original, name: "Updated" }, next])
        assert.equal(repository.get("a")?.name, "Updated")
        assert.equal(repository.get("a")?.dateCreated, original.dateCreated)
        assert.deepEqual(repository.get("b")?.seasonRating, next.seasonRating)
        assert.deepEqual(repository.get("b")?.colors, next.colors)
        repository.putAll([])
        assert.equal(repository.count(), 2)
    })

    it("rolls back an entire team batch on failure", () => {
        const original = repository.put(createTeam("a"))
        assert.throws(() => repository.putAll([
            { ...original, name: "Updated" },
            createTeam("b"),
            { ...createTeam("c"), colors: null } as unknown as Team,
            { ...createTeam("d"), _id: null } as unknown as Team
        ]), /NOT NULL/)
        assert.deepEqual(repository.get("a"), original)
        assert.equal(repository.get("b"), undefined)
        assert.equal(repository.get("c"), undefined)
    })

})
