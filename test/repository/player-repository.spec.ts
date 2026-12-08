import assert from "node:assert/strict"
import { Container } from "inversify"
import { Handedness, Position, PitchType } from "baseball-sim-engine"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { PlayerRepository, createPlayer } from "../../src/repository/player-repository.js"
import type { Player } from "../../src/repository/dtos.js"
import { PersonalityType, DEFAULT_MAX_PITCH_COUNT } from "../../src/service/enums.js"


describe("PlayerRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: PlayerRepository

    function fixture(_id: string = "player-1"): Player {
        const contactProfile = { groundball: 400, flyBall: 350, lineDrive: 250 }
        const hittingRatings = {
            speed: 60, steals: 60, defense: 60, arm: 60,
            vsL: { contact: 60, gapPower: 60, homerunPower: 60, plateDiscipline: 60 },
            vsR: { contact: 60, gapPower: 60, homerunPower: 60, plateDiscipline: 60 },
            contactProfile: contactProfile
        }
        const pitchRatings = {
            power: 60, pitches: [PitchType.FF],
            vsL: { control: 60, movement: 60 },
            vsR: { control: 60, movement: 60 },
            contactProfile: contactProfile
        }
        return createPlayer({
            _id: _id, firstName: "Bob", lastName: "Smith",
            primaryPosition: Position.CATCHER, zodiacSign: "Taurus",
            personalityType: PersonalityType.ENFJ,
            throws: Handedness.R, hits: Handedness.L, isRetired: false,
            age: 18, stamina: 1, maxPitchCount: DEFAULT_MAX_PITCH_COUNT,
            overallRating: 60, potentialOverallRating: 75,
            pitchingProfile: {
                controlDelta: .02, movementDelta: .16, pitches: [PitchType.FF],
                powerDelta: -.02, vsSameHandDelta: -.02, contactProfile: contactProfile
            },
            hittingProfile: {
                contactDelta: -.02, gapPowerDelta: -.16, homerunPowerDelta: -.02,
                plateDisciplineDelta: -.02, defenseDelta: .05, speedDelta: -.16,
                vsSameHandDelta: -.03, stealsDelta: 0, armDelta: 0,
                contactProfile: contactProfile
            },
            hittingRatings: hittingRatings, pitchRatings: pitchRatings,
            potentialHittingRatings: hittingRatings, potentialPitchRatings: pitchRatings
        })
    }

    function assign(player: Player, teamId: string | null, startDate: string = "2000-01-01", endDate: string | null = null, index: number = 0): void {
        schemaService.getDatabase().prepare(`
            INSERT INTO player_league_season (
                _id, playerId, seasonId, leagueId, teamId, seasonIndex,
                primaryPosition, age, startDate, endDate, overallRating,
                pitchRatings, hittingRatings, potentialOverallRating,
                potentialPitchRatings, potentialHittingRatings, stats
            ) VALUES (?, ?, 'season-1', 'league-1', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}')
        `).run(`${player._id}-${index}`, player._id, teamId, index,
            player.primaryPosition, player.age, startDate, endDate, player.overallRating,
            JSON.stringify(player.pitchRatings), JSON.stringify(player.hittingRatings),
            player.potentialOverallRating, JSON.stringify(player.potentialPitchRatings), JSON.stringify(player.potentialHittingRatings))
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()
        repository = container.get<PlayerRepository>("PlayerRepository")
        schemaService.getDatabase().exec(`
            INSERT INTO owner (_id) VALUES ('owner-1');
            INSERT INTO season (_id, startDate) VALUES ('season-1', '2000-01-01');
            INSERT INTO league (_id) VALUES ('league-1');
            INSERT INTO city (_id, name, state, population) VALUES ('city-1', 'Chicago', 'IL', 1000);
            INSERT INTO team (_id, name, longTermRating, seasonRating, developmentStrategy, colors)
                VALUES ('team-1', 'Chipmunks', '{}', '{}', '{}', '{}');
            INSERT INTO team_league_season (_id, teamId, leagueId, seasonId, cityId, longTermRating, seasonRating, financeSeason, overallRecord)
                VALUES ('tls-1', 'team-1', 'league-1', 'season-1', 'city-1', '{}', '{}', '{}', '{}');
        `)
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined for a missing player", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates and retrieves a player with all rating JSON intact", () => {
        const input = fixture()
        const saved = repository.put(input)
        assert.equal(saved.fullName, "Bob Smith")
        assert.equal(saved.displayName, "B. Smith")
        assert.equal(saved.isRetired, false)
        assert.equal(saved.tokenId, null)
        assert.equal(saved.totalExperience, "0")
        assert.ok(saved.dateCreated)
        assert.deepEqual(saved.pitchingProfile, input.pitchingProfile)
        assert.deepEqual(saved.hittingProfile, input.hittingProfile)
        assert.deepEqual(saved.pitchRatings, input.pitchRatings)
        assert.deepEqual(saved.hittingRatings, input.hittingRatings)
        assert.deepEqual(saved.potentialPitchRatings, input.potentialPitchRatings)
        assert.deepEqual(saved.potentialHittingRatings, input.potentialHittingRatings)
        assert.deepEqual(repository.get(saved._id), saved)
    })

    it("keeps computed names current after editing a player", () => {
        const saved = repository.put(fixture())
        saved.firstName = "Alice"
        saved.lastName = "Jones"
        assert.equal(saved.fullName, "Alice Jones")
        assert.equal(saved.displayName, "A. Jones")
        assert.equal(repository.put(saved).fullName, "Alice Jones")
        assert.equal(repository.count(), 1)
    })

    it("preserves creation dates and updates modification dates", () => {
        const player = fixture()
        player.dateCreated = "2020-01-01T00:00:00.000Z"
        repository.put(player)
        schemaService.getDatabase().prepare(`UPDATE player SET lastUpdated = ? WHERE _id = ?`).run(player.dateCreated, player._id)
        player.dateCreated = "2021-01-01T00:00:00.000Z"
        const saved = repository.put(player)
        assert.equal(saved.dateCreated, "2020-01-01T00:00:00.000Z")
        assert.ok(saved.lastUpdated! > saved.dateCreated!)
    })

    it("preserves exact experience strings and nullable fields", () => {
        const player = fixture()
        player.totalExperience = "123456789012345678901234567890"
        player.ownerId = "owner-1"
        player.tokenId = 17
        player.lastGamePlayed = "2025-06-01T12:00:00.000Z"
        const saved = repository.put(player)
        assert.equal(saved.totalExperience, player.totalExperience)
        assert.equal(saved.lastGamePlayed, player.lastGamePlayed)
        saved.tokenId = null
        saved.ownerId = null
        saved.lastGamePlayed = null
        const updated = repository.put(saved)
        assert.equal(updated.tokenId, null)
        assert.equal(updated.ownerId, null)
        assert.equal(updated.lastGamePlayed, null)
    })

    it("retrieves players by owner and counts active players", () => {
        const first = fixture("p1")
        first.ownerId = "owner-1"
        const second = fixture("p2")
        second.ownerId = "owner-1"
        second.isRetired = true
        second.lastName = "Adams"
        repository.putAll([first, second, fixture("p3")])
        assert.equal(repository.count(), 3)
        assert.equal(repository.countActive(), 2)
        assert.equal(repository.countByOwner({ _id: "owner-1" }), 2)
        assert.deepEqual(repository.getByOwner({ _id: "owner-1" }).map(p => p._id), ["p2", "p1"])
    })

    it("rejects a nonexistent owner", () => {
        const player = fixture()
        player.ownerId = "missing"
        assert.throws(() => repository.put(player), /FOREIGN KEY constraint failed/)
    })

    it("looks up nullable token ids and calculates the numeric maximum", () => {
        assert.equal(repository.getMaxTokenId(), 0)
        const first = fixture("z")
        first.tokenId = 2
        const second = fixture("a")
        second.tokenId = 20
        second.overallRating = 80
        repository.putAll([first, second, fixture("p3")])
        assert.equal(repository.getMaxTokenId(), 20)
        assert.equal(repository.getByTokenId(2)?._id, "z")
        assert.equal(repository.getByTokenId(99), undefined)
        assert.deepEqual(repository.getByTokenIds([2, 20]).map(p => p._id), ["a", "z"])
        assert.deepEqual(repository.getByTokenIds([]), [])
    })

    it("lists and filters ids in descending rating order", () => {
        const first = fixture("p1")
        first.overallRating = 40
        const second = fixture("p2")
        second.overallRating = 80
        second.primaryPosition = Position.PITCHER
        const third = fixture("p3")
        third.overallRating = 60
        first.ownerId = second.ownerId = "owner-1"
        repository.putAll([first, second, third])
        assert.deepEqual(repository.getIds(), ["p2", "p3", "p1"])
        assert.deepEqual(repository.getPitcherIds(), ["p2"])
        assert.deepEqual(repository.getHitterIds(), ["p3", "p1"])
        assert.deepEqual(repository.getPitcherIdsByOwner({ _id: "owner-1" }), ["p2"])
        assert.deepEqual(repository.getHitterIdsByOwner({ _id: "owner-1" }), ["p1"])
        assert.deepEqual(repository.getByIds(["p1", "p2", "missing", "p2"]).map(p => p._id), ["p2", "p1"])
        assert.deepEqual(repository.getByIds([]), [])
        assert.deepEqual(repository.list({ limit: 1, offset: 1 }).map(p => p._id), ["p3"])
    })

    it("resolves current team and city through season assignments", () => {
        const player = fixture()
        player.tokenId = 10
        player.ownerId = "owner-1"
        repository.put(player)
        assign(player, "team-1")
        assert.equal(repository.getWithTeam(player._id)?.team?.name, "Chipmunks")
        assert.equal(repository.getWithTeam(player._id)?.team?.city?.name, "Chicago")
        assert.equal(repository.getByTokenIdWithTeam(10)?.team?._id, "team-1")
        assert.equal(repository.getWithTeamByIds([player._id])[0].cityName, "Chicago")
        assert.equal(repository.listWithTeams()[0].teamId, "team-1")
        assert.equal(repository.listByOwnerWithTeams({ _id: "owner-1" })[0].teamName, "Chipmunks")
        assert.deepEqual(repository.getWithTeamByIds([]), [])
    })

    it("returns null team for unassigned players and expired assignments", () => {
        const player = repository.put(fixture())
        assert.equal(repository.getWithTeam(player._id)?.team, null)
        assign(player, "team-1", "2000-01-01", "2000-12-31")
        assert.equal(repository.getWithTeam(player._id)?.team, null)
    })

    it("filters free agents by position and assignment dates", () => {
        const hitter = repository.put(fixture("hitter"))
        const pitcher = fixture("pitcher")
        pitcher.primaryPosition = Position.PITCHER
        repository.put(pitcher)
        const signed = repository.put(fixture("signed"))
        const expired = repository.put(fixture("expired"))
        assign(hitter, null, "2025-01-01", "2025-12-31")
        assign(pitcher, null, "2025-01-01")
        assign(signed, "team-1", "2025-01-01")
        assign(expired, null, "2024-01-01", "2024-12-31")
        const date = new Date(2025, 5, 1, 12)
        assert.deepEqual(repository.getFreeAgentHitterIds(date), ["hitter"])
        assert.deepEqual(repository.getFreeAgentPitcherIds(date), ["pitcher"])
        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, 0n, date, 10, 0), ["hitter"])
        assert.deepEqual(repository.getFreeAgentHitterIds(date, { limit: 0 }), [])
    })

    it("updates only game fields on existing players", () => {
        const player = fixture()
        player.ownerId = "owner-1"
        player.tokenId = 12
        repository.put(player)
        player.firstName = "Do not overwrite"
        player.ownerId = null
        player.tokenId = null
        player.overallRating = 90
        player.stamina = .5
        player.age = 19
        player.totalExperience = "1234"
        repository.updateGameFields([player])
        const saved = repository.get(player._id)!
        assert.equal(saved.firstName, "Bob")
        assert.equal(saved.ownerId, "owner-1")
        assert.equal(saved.tokenId, 12)
        assert.equal(saved.overallRating, 90)
        assert.equal(saved.stamina, .5)
        assert.equal(saved.age, 19)
        assert.equal(saved.totalExperience, "1234")
    })

    it("inserts missing players through game-field upserts", () => {
        repository.updateGameFields([fixture()])
        assert.equal(repository.count(), 1)
    })

    it("finds players who last played on or after the timestamp", () => {
        const first = fixture("p1")
        first.lastGamePlayed = "2025-06-01T00:00:00.000Z"
        const second = fixture("p2")
        second.lastGamePlayed = "2025-06-02T00:00:00.000Z"
        repository.putAll([first, second, fixture("p3")])
        assert.deepEqual(repository.getUpdatedLastGameSince(new Date(first.lastGamePlayed)).map(p => p._id), ["p2", "p1"])
    })

    it("retrieves unique players for a game date", () => {
        repository.putAll([fixture("p1"), fixture("p2")])
        schemaService.getDatabase().exec(`
            INSERT INTO game (_id, playIndex, seasonId, leagueId, gameDate) VALUES
                ('g1', 0, 'season-1', 'league-1', '2025-06-01'),
                ('g2', 0, 'season-1', 'league-1', '2025-06-01'),
                ('g3', 0, 'season-1', 'league-1', '2025-06-02');
            INSERT INTO game_player (gameId, playerId, createdAt, updatedAt) VALUES
                ('g1', 'p1', '2025-06-01', '2025-06-01'),
                ('g2', 'p1', '2025-06-01', '2025-06-01'),
                ('g3', 'p2', '2025-06-02', '2025-06-02');
        `)
        assert.deepEqual(repository.getPlayerIdsByGameDate(new Date(2025, 5, 1, 12)), ["p1"])
    })

    it("calculates cumulative distribution percentiles", () => {
        const first = fixture("p1")
        first.overallRating = 40
        const second = fixture("p2")
        second.overallRating = 80
        repository.putAll([first, second])
        assign(first, null)
        assign(second, null)
        const result = repository.getPlayerPercentileRatings()
        assert.equal(result.find(p => p._id === "p1")?.overallRating_pct, 50)
        assert.equal(result.find(p => p._id === "p2")?.overallRating_pct, 100)
    })

    it("deletes a player", () => {
        const player = repository.put(fixture())
        repository.delete(player)
        assert.equal(repository.get(player._id), undefined)
    })

    it("rolls back a batch when an invalid record fails", () => {
        const invalid = fixture("invalid")
        invalid.ownerId = "missing"
        assert.throws(() => repository.putAll([fixture(), invalid]), /FOREIGN KEY constraint failed/)
        assert.equal(repository.count(), 0)
    })

    it("rolls back an outer transaction", () => {
        assert.throws(() => schemaService.transaction(() => {
            repository.put(fixture())
            throw new Error("Rollback")
        }), /Rollback/)
        assert.equal(repository.count(), 0)
    })

})
