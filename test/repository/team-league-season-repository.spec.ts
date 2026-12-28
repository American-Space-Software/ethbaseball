import assert from "node:assert/strict"
import { randomUUID } from "crypto"
import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { TeamLeagueSeasonRepository } from "../../src/repository/team-league-season-repository.js"
import type { TeamLeagueSeason, Team, League, Season, User } from "../../src/repository/dtos.js"

describe("TeamLeagueSeasonRepository", () => {
    let repository: TeamLeagueSeasonRepository
    let schemaService: SchemaService
    let leagueRank: number

    beforeEach(async () => {
        const container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()
        repository = container.get<TeamLeagueSeasonRepository>("TeamLeagueSeasonRepository")
        leagueRank = 1000
    })

    afterEach(() => {
        schemaService.close()
    })

    function createUser(): User {
        const _id = randomUUID()
        schemaService.getDatabase().prepare(`INSERT INTO "user" (_id, address) VALUES (?, ?)`).run(_id, `0x${_id.replace(/-/g, "").padEnd(40, "0")}`)
        return { _id: _id } as User
    }

    function createSeason(startDate: Date): Season {
        const season = { _id: randomUUID(), startDate: startDate.toISOString() }
        schemaService.getDatabase().prepare(`INSERT INTO season (_id, startDate) VALUES (?, ?)`).run(season._id, season.startDate)
        return season
    }

    function createLeague(): League {
        const league = { _id: randomUUID(), rank: leagueRank++ }
        schemaService.getDatabase().prepare(`INSERT INTO league (_id, rank) VALUES (?, ?)`).run(league._id, league.rank)
        return league
    }

    function createTeam(league: League, userId: string | null): Team {
        const _id = randomUUID()
        schemaService.getDatabase().prepare(`INSERT INTO team (_id, userId, longTermRating, seasonRating, developmentStrategy, colors) VALUES (?, ?, '{}', '{}', '{}', '{}')`).run(_id, userId)
        return { _id: _id, userId: userId } as Team
    }

    function createTLS(team: Team, league: League, season: Season, rating = 1500, hasValidLineup = true, wins = 0): TeamLeagueSeason {
        return repository.put({
            _id: randomUUID(),
            teamId: team._id,
            leagueId: league._id!,
            seasonId: season._id!,
            hasValidLineup: hasValidLineup,
            longTermRating: { rating: rating },
            seasonRating: { rating: rating },
            overallRecord: { wins: wins, losses: 0 },
            financeSeason: { diamondBalance: "0", revenue: { seasonToDate: { total: "0" }, projectedTotal: { total: "0" } } }
        } as TeamLeagueSeason)
    }

    function createCompletedGameForTeam(team: Team, league: League, season: Season): void {
        const database = schemaService.getDatabase()
        const gameId = randomUUID()
        const now = new Date().toISOString()
        database.prepare(`INSERT INTO game (_id, seasonId, leagueId, playIndex, isComplete, isFinished, startDate, dateCreated, lastUpdated) VALUES (?, ?, ?, 0, 1, 1, ?, ?, ?)`).run(gameId, season._id, league._id, now, now, now)
        database.prepare(`INSERT INTO game_team (gameId, teamId, createdAt, updatedAt) VALUES (?, ?, ?, ?)`).run(gameId, team._id, now, now)
    }

    function createCompletedGamesForTeam(team: Team, league: League, season: Season, count: number): void {
        for (let i = 0; i < count; i++) {
            createCompletedGameForTeam(team, league, season)
        }
    }

    it("should create and get a team league season by id", () => {

        let user = createUser()
        let league = createLeague()
        let season = createSeason(new Date("2026-01-01"))
        let team = createTeam(league, user._id)
        let tls = createTLS(team, league, season)

        let fetched = repository.getById(tls._id!)

        assert.equal(fetched!._id, tls._id)
        assert.equal(fetched!.teamId, team._id)
        assert.equal(fetched!.leagueId, league._id)
        assert.equal(fetched!.seasonId, season._id)

    })

    it("should get by team, league, and season", () => {

        let user = createUser()
        let league = createLeague()
        let season = createSeason(new Date("2026-01-01"))
        let team = createTeam(league, user._id)
        let tls = createTLS(team, league, season)

        let fetched = repository.get(team, league, season)

        assert.equal(fetched!._id, tls._id)

    })

    it("should get by team and season", () => {

        let user = createUser()
        let league = createLeague()
        let season = createSeason(new Date("2026-01-01"))
        let team = createTeam(league, user._id)
        let tls = createTLS(team, league, season)

        let fetched = repository.getByTeamSeason(team, season)

        assert.equal(fetched!._id, tls._id)

    })

    it("should get the most recent team league season for a team", () => {

        let user = createUser()
        let league = createLeague()
        let oldSeason = createSeason(new Date("2025-01-01"))
        let newSeason = createSeason(new Date("2026-01-01"))
        let team = createTeam(league, user._id)

        createTLS(team, league, oldSeason)
        let newTls = createTLS(team, league, newSeason)

        let fetched = repository.getMostRecent(team)

        assert.equal(fetched!._id, newTls._id)

    })

    it("should list by user and season", () => {

        let user = createUser()
        let otherUser = createUser()
        let league = createLeague()
        let season = createSeason(new Date("2026-01-01"))

        let userTeam = createTeam(league, user._id)
        let otherTeam = createTeam(league, otherUser._id)

        let userTls = createTLS(userTeam, league, season)
        createTLS(otherTeam, league, season)

        let results = repository.listByUserAndSeason(user, season)

        assert.equal(results.length, 1)
        assert.equal(results[0]._id, userTls._id)

    })

    it("should list only teams with completed games by league and season", () => {

        let user = createUser()
        let league = createLeague()
        let season = createSeason(new Date("2026-01-01"))

        let qualifiedTeam = createTeam(league, user._id)
        let unqualifiedTeam = createTeam(league, user._id)

        let qualifiedTls = createTLS(qualifiedTeam, league, season, 1600)
        createTLS(unqualifiedTeam, league, season, 1700)

        createCompletedGameForTeam(qualifiedTeam, league, season)

        let results = repository.listByLeagueAndSeason(league, season)

        assert.equal(results.length, 1)
        assert.equal(results[0]._id, qualifiedTls._id)

    })

    it("should list only user-owned teams with completed games by league and season", () => {

        let user = createUser()
        let league = createLeague()
        let season = createSeason(new Date("2026-01-01"))

        let userTeam = createTeam(league, user._id)
        let cpuTeam = createTeam(league, null)

        let userTls = createTLS(userTeam, league, season, 1600)
        createTLS(cpuTeam, league, season, 1700)

        createCompletedGameForTeam(userTeam, league, season)
        createCompletedGameForTeam(cpuTeam, league, season)

        let results = repository.listUserTeamsByLeagueAndSeason(league, season)

        assert.equal(results.length, 1)
        assert.equal(results[0]._id, userTls._id)

    })

    it("should get by multiple team and season ids", () => {

        let user = createUser()
        let league = createLeague()
        let season = createSeason(new Date("2026-01-01"))

        let team1 = createTeam(league, user._id)
        let team2 = createTeam(league, user._id)

        let tls1 = createTLS(team1, league, season)
        let tls2 = createTLS(team2, league, season)

        let results = repository.getByTeamSeasonIds([
            { teamId: team1._id, seasonId: season._id },
            { teamId: team2._id, seasonId: season._id }
        ])

        let ids = results.map(r => r._id)

        assert.equal(results.length, 2)
        assert.ok(ids.includes(tls1._id))
        assert.ok(ids.includes(tls2._id))

    })

    it("should list qualifying teams by league and season", () => {

        let user = createUser()
        let otherUser = createUser()
        let league = createLeague()
        let otherLeague = createLeague()
        let season = createSeason(new Date("2026-01-01"))

        let qualifiedTeam = createTeam(league, user._id)
        let notEnoughGamesTeam = createTeam(league, user._id)
        let invalidLineupTeam = createTeam(league, user._id)
        let cpuTeam = createTeam(league, null)
        let otherLeagueTeam = createTeam(otherLeague, otherUser._id)

        let qualifiedTls = createTLS(qualifiedTeam, league, season, 1800)
        createTLS(notEnoughGamesTeam, league, season, 1700)
        createTLS(invalidLineupTeam, league, season, 1600, false)
        createTLS(cpuTeam, league, season, 1900)
        createTLS(otherLeagueTeam, otherLeague, season, 2000)

        createCompletedGamesForTeam(qualifiedTeam, league, season, 3)
        createCompletedGamesForTeam(notEnoughGamesTeam, league, season, 2)
        createCompletedGamesForTeam(invalidLineupTeam, league, season, 3)
        createCompletedGamesForTeam(cpuTeam, league, season, 3)
        createCompletedGamesForTeam(otherLeagueTeam, otherLeague, season, 3)

        let results = repository.listQualifyingTeamsByLeagueAndSeason(league, season, 3)

        assert.equal(results.length, 1)
        assert.equal(results[0]._id, qualifiedTls._id)

    })


it("should list non-qualifying teams by league and season ordered by wins", () => {

    let user = createUser()
    let league = createLeague()
    let otherLeague = createLeague()
    let season = createSeason(new Date("2026-01-01"))

    let qualifiedTeam = createTeam(league, user._id)
    let lowWinsTeam = createTeam(league, user._id)
    let highWinsTeam = createTeam(league, user._id)
    let invalidLineupTeam = createTeam(league, user._id)
    let cpuTeam = createTeam(league, null)
    let otherLeagueTeam = createTeam(otherLeague, user._id)

    createTLS(qualifiedTeam, league, season, 1800, true, 20)
    let lowWinsTls = createTLS(lowWinsTeam, league, season, 1700, true, 5)
    let highWinsTls = createTLS(highWinsTeam, league, season, 1600, true, 12)
    let invalidLineupTls = createTLS(invalidLineupTeam, league, season, 1500, false, 30)
    let cpuTls = createTLS(cpuTeam, league, season, 1400, true, 40)
    createTLS(otherLeagueTeam, otherLeague, season, 1300, true, 50)

    createCompletedGamesForTeam(qualifiedTeam, league, season, 3)
    createCompletedGamesForTeam(lowWinsTeam, league, season, 2)
    createCompletedGamesForTeam(highWinsTeam, league, season, 2)
    createCompletedGamesForTeam(invalidLineupTeam, league, season, 3)
    createCompletedGamesForTeam(cpuTeam, league, season, 3)
    createCompletedGamesForTeam(otherLeagueTeam, otherLeague, season, 2)

    let results = repository.listNonQualifyingTeamsByLeagueAndSeason(league, season, 3)

    assert.equal(results.length, 4)

    assert.equal(results[0]._id, cpuTls._id)
    assert.equal(results[1]._id, invalidLineupTls._id)
    assert.equal(results[2]._id, highWinsTls._id)
    assert.equal(results[3]._id, lowWinsTls._id)

})

    it("returns empty results for missing ids", () => {
        assert.equal(repository.getById("missing"), undefined)
        assert.deepEqual(repository.getByIds([]), [])
        assert.deepEqual(repository.getByTeamSeasonIds([]), [])
    })

    it("updates JSON fields and preserves creation timestamps", () => {
        const league = createLeague()
        const season = createSeason(new Date("2026-01-01"))
        const team = createTeam(league, null)
        const tls = createTLS(team, league, season)
        const updated = repository.put({ ...tls, overallRecord: { ...tls.overallRecord, wins: 12 }, hasValidLineup: false })
        assert.equal(updated.dateCreated, tls.dateCreated)
        assert.equal(repository.getById(tls._id!)?.overallRecord.wins, 12)
        assert.equal(repository.getById(tls._id!)?.hasValidLineup, false)
    })

    it("loads associations and lists seasons in chronological order", () => {
        const league = createLeague()
        const oldSeason = createSeason(new Date("2025-01-01"))
        const season = createSeason(new Date("2026-01-01"))
        const team = createTeam(league, null)
        const old = createTLS(team, league, oldSeason)
        const latest = createTLS(team, league, season)
        const rows = repository.getByTeam(team)
        assert.deepEqual(rows.map(row => row._id), [latest._id, old._id])
        assert.equal(rows[0].team?._id, team._id)
        assert.equal(rows[0].league?._id, league._id)
        assert.equal(rows[0].season?._id, season._id)
        assert.equal(repository.getByTeamSeasonId({ teamId: team._id, seasonId: season._id! })?._id, latest._id)
        assert.deepEqual(repository.getByIds([old._id!, latest._id!]).map(row => row._id), [latest._id, old._id])
        assert.equal(repository.listBySeason(season).length, 1)
    })

    it("enforces the unique team league season combination", () => {
        const league = createLeague()
        const season = createSeason(new Date("2026-01-01"))
        const team = createTeam(league, null)
        const tls = createTLS(team, league, season)
        assert.throws(() => repository.put({ ...tls, _id: randomUUID() }), /UNIQUE constraint failed/)
    })

    it("rolls back an update inside a failed transaction", () => {
        const league = createLeague()
        const season = createSeason(new Date("2026-01-01"))
        const team = createTeam(league, null)
        const tls = createTLS(team, league, season)
        assert.throws(() => schemaService.transaction(() => {
            repository.put({ ...tls, hasValidLineup: false })
            throw new Error("Rollback")
        }), /Rollback/)
        assert.equal(repository.getById(tls._id!)?.hasValidLineup, true)
    })

    it("bulk saves new and existing team seasons", () => {
        const league = createLeague()
        const season = createSeason(new Date("2026-01-01"))
        const first = createTLS(createTeam(league, null), league, season)
        const second = createTLS(createTeam(league, null), league, season)
        schemaService.getDatabase().prepare("DELETE FROM team_league_season WHERE _id = ?").run(second._id)
        repository.putAll([{ ...first, fanInterestShortTerm: 0.75 }, second])
        assert.equal(repository.getById(first._id!)?.fanInterestShortTerm, 0.75)
        assert.equal(repository.getById(first._id!)?.dateCreated, first.dateCreated)
        assert.deepEqual(repository.getById(second._id!)?.financeSeason, second.financeSeason)
        assert.deepEqual(repository.getById(second._id!)?.lineups, second.lineups)
        repository.putAll([])
        assert.ok(repository.getById(second._id!))
    })

    it("rolls back an entire team season batch on failure", () => {
        const league = createLeague()
        const season = createSeason(new Date("2026-01-01"))
        const first = createTLS(createTeam(league, null), league, season)
        assert.throws(() => repository.putAll([
            { ...first, fanInterestShortTerm: 0.75 },
            { ...first, _id: randomUUID(), teamId: "missing" }
        ]), /FOREIGN KEY/)
        assert.deepEqual(repository.getById(first._id!), first)
    })

})
