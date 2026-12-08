import assert from "node:assert/strict"
import { Container } from "inversify"
import { Position } from "baseball-sim-engine"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { PlayerLeagueSeasonRepository } from "../../src/repository/player-league-season-repository.js"
import type { PlayerLeagueSeason, Player, Season, Team, League, User } from "../../src/repository/dtos.js"
import type { PlayerStatLines } from "../../src/service/enums.js"


describe("PlayerLeagueSeasonRepository", () => {
    let container: Container
    let schemaService: SchemaService
    let repository: PlayerLeagueSeasonRepository

    const player = { _id: "player-1" } as Player
    const otherPlayer = { _id: "player-2" } as Player
    const season = { _id: "season-1" } as Season
    const otherSeason = { _id: "season-2" } as Season
    const team = { _id: "team-1" } as Team
    const otherTeam = { _id: "team-2" } as Team
    const league = { _id: "league-1" } as League
    const user = { _id: "user-1" } as User

    function fixture(_id: string = "pls-1", seasonIndex: number = 0): PlayerLeagueSeason {
        return {
            _id: _id,
            playerId: "player-1",
            seasonId: "season-1",
            seasonIndex: seasonIndex,
            primaryPosition: Position.CATCHER,
            age: 25,
            overallRating: 60,
            pitchRatings: { power: 50 },
            hittingRatings: { speed: 60 },
            potentialOverallRating: 75,
            potentialPitchRatings: { power: 65 },
            potentialHittingRatings: { speed: 75 },
            stats: { hitting: { hits: 5 } } as PlayerStatLines,
            startDate: "2000-01-01T00:00:00.000Z"
        }
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()
        repository = container.get<PlayerLeagueSeasonRepository>("PlayerLeagueSeasonRepository")
        const db = schemaService.getDatabase()
        db.exec(`
            INSERT INTO season (_id, startDate) VALUES ('season-1', '2000-01-01'), ('season-2', '2001-01-01');
            INSERT INTO league (_id, name) VALUES ('league-1', 'First'), ('league-2', 'Second');
            INSERT INTO "user" (_id) VALUES ('user-1'), ('user-2');
            INSERT INTO team (_id, name, longTermRating, seasonRating, developmentStrategy, colors)
                VALUES ('team-1', 'Chipmunks', '{}', '{}', '{}', '{}'), ('team-2', 'Other', '{}', '{}', '{}', '{}');
        `)
        const statement = db.prepare(`
            INSERT INTO player (_id, firstName, lastName, primaryPosition, zodiacSign, personalityType,
                pitchingProfile, hittingProfile, throws, hits, isRetired, age, stamina, overallRating,
                pitchRatings, hittingRatings, potentialOverallRating, potentialPitchRatings, potentialHittingRatings)
            VALUES (?, 'Bob', 'Smith', ?, 'Taurus', 'ENFJ', '{}', '{}', 'R', 'L', 0, 25, 1, ?, '{}', '{}', 75, '{}', '{}')
        `)
        statement.run("player-1", Position.CATCHER, 60)
        statement.run("player-2", Position.CATCHER, 80)
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined for missing records", () => {
        assert.equal(repository.getById("missing"), undefined)
        assert.equal(repository.getIdByPlayerSeason(player, season), undefined)
        assert.equal(repository.getMostRecentByPlayerSeason(player, season), undefined)
    })

    it("persists all rating and stat JSON and nullable associations", () => {
        const input = fixture()
        const saved = repository.put(input)
        assert.deepEqual(saved.stats, input.stats)
        assert.deepEqual(saved.pitchRatings, input.pitchRatings)
        assert.deepEqual(saved.hittingRatings, input.hittingRatings)
        assert.deepEqual(saved.potentialPitchRatings, input.potentialPitchRatings)
        assert.deepEqual(saved.potentialHittingRatings, input.potentialHittingRatings)
        assert.equal(saved.teamId, null)
        assert.equal(saved.leagueId, null)
        assert.equal(saved.userId, null)
        assert.equal(saved.percentileRatings, null)
        assert.ok(saved.dateCreated)
        assert.ok(saved.lastUpdated)
        const fetched = repository.getById(saved._id!)!
        assert.deepEqual(fetched.stats, input.stats)
        assert.equal(fetched.player?.fullName, "Bob Smith")
        assert.equal(fetched.player?.isRetired, false)
        assert.equal(fetched.season?._id, season._id)
        assert.equal(fetched.team, null)
        assert.equal(fetched.league, null)
    })

    it("generates an id for a new record", () => {
        const input = fixture()
        delete input._id
        const saved = repository.put(input)
        assert.ok(saved._id)
        assert.ok(repository.getById(saved._id!))
        assert.equal(input._id, undefined)
    })

    it("loads team and league associations", () => {
        repository.put({ ...fixture(), teamId: team._id, leagueId: league._id, userId: user._id })
        const saved = repository.getById("pls-1")!
        assert.equal(saved.team?.name, "Chipmunks")
        assert.deepEqual(saved.team?.colors, {})
        assert.equal(saved.league?.name, "First")
        assert.equal(saved.userId, user._id)
    })

    it("updates a record and preserves its creation date", () => {
        const saved = repository.put({ ...fixture(), dateCreated: "2000-01-01T00:00:00.000Z" })
        schemaService.getDatabase().prepare("UPDATE player_league_season SET lastUpdated = ? WHERE _id = ?").run("2000-01-01T00:00:00.000Z", saved._id)
        const updated = repository.put({ ...saved, overallRating: 80, dateCreated: "2001-01-01T00:00:00.000Z" })
        assert.equal(updated.overallRating, 80)
        assert.equal(updated.dateCreated, saved.dateCreated)
        assert.ok(updated.lastUpdated! > "2000-01-01T00:00:00.000Z")
        assert.equal(repository.getById(saved._id!)?.overallRating, 80)
    })

    it("enforces unique season player and index combinations", () => {
        repository.put(fixture())
        assert.throws(() => repository.put(fixture("duplicate")), /UNIQUE constraint failed/)
        assert.equal(repository.getByPlayer(player).length, 1)
    })

    it("requires a valid player and season", () => {
        assert.throws(() => repository.put({ ...fixture(), playerId: "missing" }), /FOREIGN KEY constraint failed/)
        assert.throws(() => repository.put({ ...fixture(), seasonId: "missing" }), /FOREIGN KEY constraint failed/)
    })

    it("requires stats", () => {
        assert.throws(() => repository.put({ ...fixture(), stats: null as unknown as PlayerStatLines }), /NOT NULL constraint failed/)
    })

    it("deletes a record", () => {
        const saved = repository.put(fixture())
        repository.delete(saved)
        assert.equal(repository.getById(saved._id!), undefined)
    })

    it("gets records by ids without duplicates", () => {
        repository.put(fixture())
        repository.put(fixture("pls-2", 1))
        assert.deepEqual(repository.getByIds(["pls-1", "pls-1", "missing"]).map(p => p._id), ["pls-1"])
        assert.deepEqual(repository.getByIds([]), [])
    })

    it("gets player league season records and chronological player history", () => {
        repository.put({ ...fixture("pls-2", 1), leagueId: league._id, startDate: "2000-02-01" })
        repository.put({ ...fixture(), leagueId: league._id })
        repository.put({ ...fixture("pls-3", 2), leagueId: "league-2", startDate: "2000-03-01" })
        assert.deepEqual(repository.getByPlayer(player).map(p => p._id), ["pls-1", "pls-2", "pls-3"])
        assert.equal(repository.get(player, league, season).length, 2)
    })

    it("gets ids by player and season", () => {
        repository.put(fixture())
        repository.put({ ...fixture("pls-2", 1), startDate: "2000-02-01" })
        repository.put({ ...fixture("pls-3"), playerId: otherPlayer._id })
        assert.equal(repository.getIdByPlayerSeason(player, season), "pls-2")
        assert.deepEqual(repository.getIdsByPlayersSeason([player], season), ["pls-2", "pls-1"])
        assert.equal(repository.getIdsBySeason(season).length, 3)
        assert.deepEqual(repository.getIdsByPlayersSeason([], season), [])
    })

    it("distinguishes latest assignments globally from latest within a team", () => {
        repository.put({ ...fixture(), teamId: team._id, leagueId: league._id, endDate: "2000-01-31" })
        repository.put({ ...fixture("pls-2", 1), teamId: otherTeam._id, leagueId: "league-2", startDate: "2000-02-01" })
        assert.equal(repository.getMostRecentByPlayerSeason(player, season)?._id, "pls-2")
        assert.deepEqual(repository.getMostRecentByTeamSeason(team, season), [])
        assert.deepEqual(repository.getMostRecentByTeam(team).map(p => p._id), ["pls-1"])
        assert.deepEqual(repository.getMostRecentByLeagueSeason(league, season).map(p => p._id), ["pls-1"])
        assert.deepEqual(repository.getMostRecentByPlayersTeamSeason([player], team, season).map(p => p._id), ["pls-1"])
        assert.deepEqual(repository.getMostRecentByPlayersSeason([player], season).map(p => p._id), ["pls-2"])
        assert.deepEqual(repository.getMostRecentIdsBySeason(season), ["pls-2"])
        assert.deepEqual(repository.getMostRecentBySeason(season).map(p => p._id), ["pls-2"])
    })

    it("gets only current date-valid team assignments", () => {
        repository.put({ ...fixture(), teamId: team._id, endDate: "2000-01-31" })
        repository.put({ ...fixture("pls-2", 1), teamId: team._id, startDate: "2000-02-01" })
        repository.put({ ...fixture("pls-3"), playerId: otherPlayer._id, teamId: team._id, startDate: "9999-01-01" })
        assert.deepEqual(repository.getCurrentByTeam(team).map(p => p._id), ["pls-2"])
    })

    it("gets inactive players and counts only latest user assignments", () => {
        repository.put({ ...fixture(), userId: user._id, teamId: team._id })
        repository.put({ ...fixture("pls-2", 1), userId: user._id })
        repository.put({ ...fixture("pls-3"), playerId: otherPlayer._id, userId: user._id })
        repository.put({ ...fixture("pls-4", 1), playerId: otherPlayer._id, userId: "user-2" })
        assert.equal(repository.getMostRecentCountByUserSeason(user._id!, season), 1)
        assert.deepEqual(repository.getMostRecentInactiveByUserSeason(user, season).map(p => p._id), ["pls-2"])
    })

    it("counts distinct seasons rather than assignments", () => {
        repository.put(fixture())
        repository.put(fixture("pls-2", 1))
        repository.put({ ...fixture("pls-3"), seasonId: otherSeason._id! })
        assert.equal(repository.getUniqueSeasonCountByPlayer(player), 2)
        assert.equal(repository.getUniqueSeasonCountByPlayer(otherPlayer), 0)
    })

    it("filters free agents by position and user ownership", () => {
        repository.put(fixture())
        repository.put({ ...fixture("pls-2"), playerId: otherPlayer._id, userId: user._id })
        assert.deepEqual(repository.getFreeAgentsByPosition(Position.CATCHER, season, 25, 0).map(p => p._id), ["pls-1"])
        assert.deepEqual(repository.getFreeAgentsByPosition(Position.PITCHER, season, 25, 0), [])
    })

    it("sorts and paginates latest league assignments", () => {
        repository.put({ ...fixture(), teamId: team._id, leagueId: league._id })
        repository.put({ ...fixture("pls-2"), playerId: otherPlayer._id, overallRating: 80, teamId: team._id, leagueId: league._id })
        assert.deepEqual(repository.getByLeagueSeason(league, season, [Position.CATCHER], "overallRating", "DESC", { limit: 1 }).map(p => p._id), ["pls-2"])
        assert.deepEqual(repository.getByLeagueSeason(league, season, [Position.CATCHER], "overallRating", "ASC", { limit: 1 }).map(p => p._id), ["pls-1"])
        assert.deepEqual(repository.getByLeagueSeason(league, season, [], "overallRating", "ASC"), [])
    })

    it("gets only latest unowned free agent assignments", () => {
        repository.put(fixture())
        repository.put({ ...fixture("pls-2", 1), userId: user._id, teamId: team._id })
        repository.put({ ...fixture("pls-3"), playerId: otherPlayer._id })
        assert.deepEqual(repository.getFreeAgentsBySeason(season, [Position.CATCHER], "overallRating", "DESC").map(p => p._id), ["pls-3"])
    })

    it("updates game fields in a batch", () => {
        const first = repository.put(fixture())
        repository.updateGameFields([{ ...first, overallRating: 90 }, fixture("pls-2", 1)])
        assert.equal(repository.getById("pls-1")?.overallRating, 90)
        assert.ok(repository.getById("pls-2"))
        repository.updateGameFields([])
    })

    it("rolls back a batch if any record fails", () => {
        const first = repository.put(fixture())
        assert.throws(() => repository.updateGameFields([{ ...first, overallRating: 90 }, { ...fixture("pls-2", 1), playerId: "missing" }]), /FOREIGN KEY constraint failed/)
        assert.equal(repository.getById("pls-1")?.overallRating, 60)
        assert.equal(repository.getById("pls-2"), undefined)
    })

    it("participates in an outer transaction", () => {
        assert.throws(() => schemaService.transaction(() => {
            repository.updateGameFields([fixture()])
            assert.ok(repository.getById("pls-1"))
            throw new Error("Rollback")
        }), /Rollback/)
        assert.equal(repository.getById("pls-1"), undefined)
    })
})
