import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { GamePitchResultRepository } from "../../src/repository/game-pitch-result-repository.js"
import type { GamePitchResult, Game, Player, Season } from "../../src/repository/dtos.js"

import type { PitcherStatLine } from "baseball-sim-engine"


describe("GamePitchResultRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: GamePitchResultRepository

    const player = { _id: "player-1" } as Player
    const otherPlayer = { _id: "player-2" } as Player
    const season = { _id: "season-1" } as Season
    const otherSeason = { _id: "season-2" } as Season

    function createGame(_id: string, gameDate: string = "2025-06-01", seasonId: string = "season-1"): Game {
        schemaService.getDatabase().prepare(`
            INSERT INTO game (
                _id, playIndex, seasonId, leagueId, gameDate, startDate
            )
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(
            _id,
            0,
            seasonId,
            "league-1",
            gameDate,
            `${gameDate}T12:00:00.000Z`
        )

        return { _id: _id } as Game
    }

    function createPitchResult(gameId: string = "game-1", playerId: string = "player-1"): GamePitchResult {
        return {
            gameId: gameId,
            teamId: "team-1",
            playerId: playerId,
            age: 25,
            teamWins: 1,
            teamLosses: 0,
            starts: 1,
            wins: 1,
            losses: 0,
            saves: 0,
            bs: 0,
            outs: 18,
            er: 2,
            so: 7,
            hits: 5,
            bb: 2,
            sho: 0,
            cg: 0,
            hbp: 0,
            singles: 3,
            doubles: 1,
            triples: 0,
            battersFaced: 25,
            atBats: 23,
            runs: 2,
            homeRuns: 1,
            groundOuts: 6,
            flyOuts: 4,
            lineOuts: 1,
            groundBalls: 9,
            lineDrives: 2,
            flyBalls: 5,
            sacFlys: 0,
            wpa: 0.125,
            wildPitches: 1,
            pitches: 90,
            strikes: 60,
            balls: 30,
            fouls: 15,
            inZone: 50,
            swings: 45,
            swingAtBalls: 10,
            swingAtStrikes: 35,
            ballsInPlay: 16,
            inZoneContact: 25,
            outZoneContact: 6,
            totalPitchQuality: 4500,
            totalPitchPowerQuality: 1500,
            totalPitchLocationQuality: 1500,
            totalPitchMovementQuality: 1500,
            overallRatingBefore: 50.25,
            overallRatingAfter: 50.75,
            careerStats: null,
            startDate: "2025-06-01T12:00:00.000Z"
        }
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<GamePitchResultRepository>("GamePitchResultRepository")

        const database = schemaService.getDatabase()

        database.prepare(`
            INSERT INTO season (_id, startDate, endDate)
            VALUES (?, ?, ?)
        `).run("season-1", "2025-01-01", "2025-12-31")

        database.prepare(`
            INSERT INTO season (_id, startDate, endDate)
            VALUES (?, ?, ?)
        `).run("season-2", "2026-01-01", "2026-12-31")

        database.prepare(`
            INSERT INTO league (_id)
            VALUES (?)
        `).run("league-1")

        createGame("game-1")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when a pitch result does not exist", () => {
        assert.equal(repository.get({ _id: "game-1" } as Game, player), undefined)
    })

    it("creates a pitch result", () => {
        const pitchResult = createPitchResult()

        const saved = repository.put(pitchResult)

        assert.deepEqual(saved, {
            ...pitchResult,
            dateCreated: saved.dateCreated,
            lastUpdated: saved.lastUpdated
        })

        assert.ok(saved.dateCreated)
        assert.ok(saved.lastUpdated)
    })

    it("retrieves a saved pitch result", () => {
        const saved = repository.put(createPitchResult())

        assert.deepEqual(
            repository.get({ _id: "game-1" } as Game, player),
            saved
        )
    })

    it("supports multiple players in the same game", () => {
        const first = repository.put(createPitchResult("game-1", "player-1"))
        const second = repository.put(createPitchResult("game-1", "player-2"))

        const game = { _id: "game-1" } as Game

        assert.deepEqual(repository.get(game, player), first)
        assert.deepEqual(repository.get(game, otherPlayer), second)
    })

    it("supports multiple games for the same player", () => {
        const secondGame = createGame("game-2")

        const first = repository.put(createPitchResult("game-1"))
        const second = repository.put(createPitchResult("game-2"))

        assert.deepEqual(
            repository.get({ _id: "game-1" } as Game, player),
            first
        )

        assert.deepEqual(repository.get(secondGame, player), second)
    })

    it("updates an existing pitch result", () => {
        const pitchResult = repository.put(createPitchResult())

        pitchResult.outs = 21
        pitchResult.so = 9
        pitchResult.er = 3
        pitchResult.pitches = 105
        pitchResult.wpa = 0.25

        repository.put(pitchResult)

        const saved = repository.get({ _id: "game-1" } as Game, player)

        assert.equal(saved?.outs, 21)
        assert.equal(saved?.so, 9)
        assert.equal(saved?.er, 3)
        assert.equal(saved?.pitches, 105)
        assert.equal(saved?.wpa, 0.25)
    })

    it("updates the team id when putting an existing pitch result", () => {
        const pitchResult = repository.put(createPitchResult())

        pitchResult.teamId = "team-2"

        const saved = repository.put(pitchResult)

        assert.equal(saved.teamId, "team-2")
    })

    it("does not create duplicate pitch results", () => {
        repository.put(createPitchResult())
        repository.put(createPitchResult())

        assert.equal(repository.getByPlayer(player).length, 1)
    })

    it("supports nullable fields", () => {
        const pitchResult = createPitchResult()

        pitchResult.wpa = null
        pitchResult.overallRatingBefore = null
        pitchResult.overallRatingAfter = null
        pitchResult.careerStats = null
        pitchResult.startDate = null

        const saved = repository.put(pitchResult)

        assert.equal(saved.wpa, null)
        assert.equal(saved.overallRatingBefore, null)
        assert.equal(saved.overallRatingAfter, null)
        assert.equal(saved.careerStats, null)
        assert.equal(saved.startDate, null)
    })

    it("serializes and deserializes career stats", () => {
        const pitchResult = createPitchResult()

        pitchResult.careerStats = {
            before: {
                outs: 300,
                so: 100
            } as PitcherStatLine,
            after: {
                outs: 318,
                so: 107
            } as PitcherStatLine
        }

        repository.put(pitchResult)

        const saved = repository.get({ _id: "game-1" } as Game, player)

        assert.deepEqual(saved?.careerStats, pitchResult.careerStats)
    })

    it("supports clearing career stats", () => {
        const pitchResult = createPitchResult()

        pitchResult.careerStats = {
            before: { outs: 300 } as PitcherStatLine,
            after: { outs: 318 } as PitcherStatLine
        }

        repository.put(pitchResult)

        pitchResult.careerStats = null

        const saved = repository.put(pitchResult)

        assert.equal(saved.careerStats, null)
    })

    it("preserves the original creation date when updating", () => {
        const pitchResult = createPitchResult()

        pitchResult.dateCreated = "2025-01-01T00:00:00.000Z"

        repository.put(pitchResult)

        pitchResult.dateCreated = "2026-01-01T00:00:00.000Z"
        pitchResult.so = 9

        const updated = repository.put(pitchResult)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const pitchResult = repository.put(createPitchResult())

        schemaService.getDatabase().prepare(`
            UPDATE game_pitch_result
            SET lastUpdated = ?
            WHERE gameId = ?
            AND playerId = ?
        `).run(
            "2025-01-01T00:00:00.000Z",
            pitchResult.gameId,
            pitchResult.playerId
        )

        pitchResult.so = 9

        const updated = repository.put(pitchResult)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("retrieves pitch results belonging to a player", () => {
        createGame("game-2")

        const first = createPitchResult("game-1")
        const second = createPitchResult("game-2")

        second.startDate = "2025-06-02T12:00:00.000Z"

        const savedFirst = repository.put(first)
        const savedSecond = repository.put(second)

        repository.put(createPitchResult("game-1", "player-2"))

        assert.deepEqual(repository.getByPlayer(player), [
            savedSecond,
            savedFirst
        ])
    })

    it("sorts player pitch results by start date descending", () => {
        createGame("game-2")
        createGame("game-3")

        const first = createPitchResult("game-1")
        first.startDate = "2025-06-01T12:00:00.000Z"

        const second = createPitchResult("game-2")
        second.startDate = "2025-06-03T12:00:00.000Z"

        const third = createPitchResult("game-3")
        third.startDate = "2025-06-02T12:00:00.000Z"

        repository.put(first)
        repository.put(second)
        repository.put(third)

        assert.deepEqual(
            repository.getByPlayer(player).map(result => result.gameId),
            ["game-2", "game-3", "game-1"]
        )
    })

    it("limits the number of pitch results returned", () => {
        createGame("game-2")

        const first = createPitchResult("game-1")
        first.startDate = "2025-06-01T12:00:00.000Z"

        const second = createPitchResult("game-2")
        second.startDate = "2025-06-02T12:00:00.000Z"

        repository.put(first)

        const saved = repository.put(second)

        assert.deepEqual(repository.getByPlayer(player, { limit: 1 }), [saved])
    })

    it("returns an empty collection when a player has no pitch results", () => {
        repository.put(createPitchResult())

        assert.deepEqual(repository.getByPlayer(otherPlayer), [])
    })

    it("returns an empty collection when the limit is zero", () => {
        repository.put(createPitchResult())

        assert.deepEqual(repository.getByPlayer(player, { limit: 0 }), [])
    })

    it("retrieves only starts belonging to a player", () => {
        createGame("game-2")

        const starter = repository.put(createPitchResult("game-1"))

        const reliever = createPitchResult("game-2")
        reliever.starts = 0

        repository.put(reliever)
        repository.put(createPitchResult("game-1", "player-2"))

        assert.deepEqual(repository.getStartsByPlayer("player-1"), [starter])
    })

    it("sorts starts by start date descending", () => {
        createGame("game-2")
        createGame("game-3")

        const first = createPitchResult("game-1")
        first.startDate = "2025-06-01T12:00:00.000Z"

        const second = createPitchResult("game-2")
        second.startDate = "2025-06-03T12:00:00.000Z"

        const third = createPitchResult("game-3")
        third.startDate = "2025-06-02T12:00:00.000Z"

        repository.put(first)
        repository.put(second)
        repository.put(third)

        assert.deepEqual(
            repository.getStartsByPlayer("player-1").map(result => result.gameId),
            ["game-2", "game-3", "game-1"]
        )
    })

    it("limits the number of starts returned", () => {
        createGame("game-2")

        const first = createPitchResult("game-1")
        first.startDate = "2025-06-01T12:00:00.000Z"

        const second = createPitchResult("game-2")
        second.startDate = "2025-06-02T12:00:00.000Z"

        repository.put(first)

        const saved = repository.put(second)

        assert.deepEqual(
            repository.getStartsByPlayer("player-1", { limit: 1 }),
            [saved]
        )
    })

    it("returns an empty collection when a player has no starts", () => {
        const pitchResult = createPitchResult()
        pitchResult.starts = 0

        repository.put(pitchResult)

        assert.deepEqual(repository.getStartsByPlayer("player-1"), [])
    })

    it("returns an empty collection when a player has no pitching appearances", () => {
        repository.put(createPitchResult())

        assert.deepEqual(repository.getStartsByPlayer("player-2"), [])
    })

    it("returns an empty collection when the starts limit is zero", () => {
        repository.put(createPitchResult())

        assert.deepEqual(
            repository.getStartsByPlayer("player-1", { limit: 0 }),
            []
        )
    })

    it("aggregates a player's career pitch results", () => {
        createGame("game-2")

        repository.put(createPitchResult("game-1"))
        repository.put(createPitchResult("game-2"))

        repository.put(createPitchResult("game-1", "player-2"))

        const result = repository.getPlayerCareerPitchResult(player)

        assert.equal(result?.games, 2)
        assert.equal(result?.starts, 2)
        assert.equal(result?.wins, 2)
        assert.equal(result?.outs, 36)
        assert.equal(result?.er, 4)
        assert.equal(result?.so, 14)
        assert.equal(result?.hits, 10)
        assert.equal(result?.bb, 4)
        assert.equal(result?.battersFaced, 50)
        assert.equal(result?.pitches, 180)
        assert.equal(result?.wildPitches, 2)
        assert.equal(result?.wpa, 0.25)
        assert.equal(result?.totalPitchQuality, 9000)
    })

    it("includes relief appearances in career pitch results", () => {
        createGame("game-2")

        repository.put(createPitchResult("game-1"))

        const reliever = createPitchResult("game-2")
        reliever.starts = 0
        reliever.wins = 0
        reliever.outs = 3
        reliever.so = 2
        reliever.saves = 1

        repository.put(reliever)

        const result = repository.getPlayerCareerPitchResult(player)

        assert.equal(result?.games, 2)
        assert.equal(result?.starts, 1)
        assert.equal(result?.wins, 1)
        assert.equal(result?.saves, 1)
        assert.equal(result?.outs, 21)
        assert.equal(result?.so, 9)
    })

    it("returns undefined for career results when a player has no results", () => {
        assert.equal(repository.getPlayerCareerPitchResult(player), undefined)
    })

    it("aggregates career pitch results for multiple players", () => {
        createGame("game-2")

        repository.put(createPitchResult("game-1", "player-1"))
        repository.put(createPitchResult("game-2", "player-1"))
        repository.put(createPitchResult("game-1", "player-2"))

        const result = repository.getPlayersCareerPitchResults([
            "player-1",
            "player-2"
        ])

        assert.equal(result.length, 2)

        const first = result.find(row => row.playerId === "player-1")
        const second = result.find(row => row.playerId === "player-2")

        assert.equal(first?.games, 2)
        assert.equal(first?.outs, 36)
        assert.equal(second?.games, 1)
        assert.equal(second?.outs, 18)
    })

    it("excludes unrequested players from career aggregations", () => {
        repository.put(createPitchResult("game-1", "player-1"))
        repository.put(createPitchResult("game-1", "player-2"))

        const result = repository.getPlayersCareerPitchResults(["player-1"])

        assert.equal(result.length, 1)
        assert.equal(result[0].playerId, "player-1")
    })

    it("returns an empty collection when no career player ids are supplied", () => {
        repository.put(createPitchResult())

        assert.deepEqual(repository.getPlayersCareerPitchResults([]), [])
    })

    it("returns an empty collection when no career player ids match", () => {
        repository.put(createPitchResult())

        assert.deepEqual(
            repository.getPlayersCareerPitchResults(["missing"]),
            []
        )
    })

    it("aggregates pitch results for a player in a specific season", () => {
        createGame("game-2", "2025-06-02", "season-1")
        createGame("game-3", "2026-06-01", "season-2")

        repository.put(createPitchResult("game-1"))
        repository.put(createPitchResult("game-2"))
        repository.put(createPitchResult("game-3"))

        const first = repository.getPlayerSeasonPitchResult(player, season)
        const second = repository.getPlayerSeasonPitchResult(player, otherSeason)

        assert.equal(first?.games, 2)
        assert.equal(first?.outs, 36)
        assert.equal(second?.games, 1)
        assert.equal(second?.outs, 18)
    })

    it("returns undefined when a player has no results in the requested season", () => {
        repository.put(createPitchResult())

        assert.equal(
            repository.getPlayerSeasonPitchResult(player, otherSeason),
            undefined
        )
    })

    it("aggregates season pitch results for multiple players", () => {
        createGame("game-2", "2025-06-02", "season-1")
        createGame("game-3", "2026-06-01", "season-2")

        repository.put(createPitchResult("game-1", "player-1"))
        repository.put(createPitchResult("game-2", "player-1"))
        repository.put(createPitchResult("game-1", "player-2"))
        repository.put(createPitchResult("game-3", "player-1"))

        const result = repository.getPlayersSeasonPitchResults(
            ["player-1", "player-2"],
            "season-1"
        )

        assert.equal(result.length, 2)

        const first = result.find(row => row.playerId === "player-1")
        const second = result.find(row => row.playerId === "player-2")

        assert.equal(first?.games, 2)
        assert.equal(first?.outs, 36)
        assert.equal(second?.games, 1)
        assert.equal(second?.outs, 18)
    })

    it("excludes unrequested players from season aggregations", () => {
        repository.put(createPitchResult("game-1", "player-1"))
        repository.put(createPitchResult("game-1", "player-2"))

        const result = repository.getPlayersSeasonPitchResults(
            ["player-1"],
            "season-1"
        )

        assert.equal(result.length, 1)
        assert.equal(result[0].playerId, "player-1")
    })

    it("returns an empty collection when no season player ids are supplied", () => {
        assert.deepEqual(
            repository.getPlayersSeasonPitchResults([], "season-1"),
            []
        )
    })

    it("returns an empty collection when no results match the requested season", () => {
        repository.put(createPitchResult())

        assert.deepEqual(
            repository.getPlayersSeasonPitchResults(["player-1"], "season-2"),
            []
        )
    })

    it("aggregates global pitch results", () => {
        createGame("game-2")

        repository.put(createPitchResult("game-1", "player-1"))
        repository.put(createPitchResult("game-1", "player-2"))
        repository.put(createPitchResult("game-2", "player-1"))

        const result = repository.getGlobalPitchResult()

        assert.equal(result.games, 3)
        assert.equal(result.uniqueGames, 2)
        assert.equal(result.outs, 54)
        assert.equal(result.starts, 3)
        assert.equal(result.so, 21)
        assert.equal(result.er, 6)
        assert.equal(result.pitches, 270)
        assert.equal(result.totalPitchQuality, 13500)
    })

    it("returns zero game counts and null sums when no global results exist", () => {
        const result = repository.getGlobalPitchResult()

        assert.equal(result.games, 0)
        assert.equal(result.uniqueGames, 0)
        assert.equal(result.outs, null)
        assert.equal(result.wpa, null)
    })

    it("ignores null values when aggregating WPA", () => {
        createGame("game-2")

        const first = createPitchResult("game-1")
        first.wpa = null

        const second = createPitchResult("game-2")
        second.wpa = 0.25

        repository.put(first)
        repository.put(second)

        const result = repository.getPlayerCareerPitchResult(player)

        assert.equal(result?.games, 2)
        assert.equal(result?.wpa, 0.25)
    })

    it("returns null WPA when all WPA values are null", () => {
        const pitchResult = createPitchResult()
        pitchResult.wpa = null

        repository.put(pitchResult)

        const result = repository.getPlayerCareerPitchResult(player)

        assert.equal(result?.wpa, null)
    })

    it("aggregates pitch results for a specific player and date", () => {
        createGame("game-2", "2025-06-01")
        createGame("game-3", "2025-06-02")

        repository.put(createPitchResult("game-1", "player-1"))
        repository.put(createPitchResult("game-2", "player-1"))
        repository.put(createPitchResult("game-3", "player-1"))
        repository.put(createPitchResult("game-1", "player-2"))

        const result = repository.getSumsByPlayerAndDate(
            player,
            new Date(2025, 5, 1, 12)
        )

        assert.equal(result.games, 2)
        assert.equal(result.outs, 36)
        assert.equal(result.so, 14)
        assert.equal(result.er, 4)
    })

    it("returns zero games and null sums when no results match the date", () => {
        repository.put(createPitchResult())

        const result = repository.getSumsByPlayerAndDate(
            player,
            new Date(2025, 5, 2, 12)
        )

        assert.equal(result.games, 0)
        assert.equal(result.outs, null)
    })

    it("returns zero games when another player has results on the requested date", () => {
        repository.put(createPitchResult("game-1", "player-2"))

        const result = repository.getSumsByPlayerAndDate(
            player,
            new Date(2025, 5, 1, 12)
        )

        assert.equal(result.games, 0)
        assert.equal(result.outs, null)
    })

    it("inserts multiple pitch results in a batch", () => {
        createGame("game-2")

        repository.updateGamePitchResults([
            createPitchResult("game-1", "player-1"),
            createPitchResult("game-1", "player-2"),
            createPitchResult("game-2", "player-1")
        ])

        assert.equal(repository.getByPlayer(player).length, 2)
        assert.equal(repository.getByPlayer(otherPlayer).length, 1)
    })

    it("updates existing pitch results in a batch", () => {
        const first = repository.put(createPitchResult("game-1", "player-1"))
        const second = repository.put(createPitchResult("game-1", "player-2"))

        first.so = 9
        second.so = 10

        repository.updateGamePitchResults([first, second])

        const game = { _id: "game-1" } as Game

        assert.equal(repository.get(game, player)?.so, 9)
        assert.equal(repository.get(game, otherPlayer)?.so, 10)
    })

    it("supports inserting and updating pitch results in the same batch", () => {
        createGame("game-2")

        const first = repository.put(createPitchResult("game-1"))

        first.so = 9

        const second = createPitchResult("game-2")

        repository.updateGamePitchResults([first, second])

        assert.equal(repository.getByPlayer(player).length, 2)

        assert.equal(
            repository.get({ _id: "game-1" } as Game, player)?.so,
            9
        )

        assert.equal(
            repository.get({ _id: "game-2" } as Game, player)?.so,
            7
        )
    })

    it("updates the team id when updating in a batch", () => {
        const pitchResult = repository.put(createPitchResult())

        pitchResult.teamId = "team-2"
        pitchResult.so = 9

        repository.updateGamePitchResults([pitchResult])

        const saved = repository.get({ _id: "game-1" } as Game, player)

        assert.equal(saved?.teamId, "team-2")
        assert.equal(saved?.so, 9)
    })

    it("updates the creation date when updating in a batch", () => {
        const pitchResult = createPitchResult()

        pitchResult.dateCreated = "2025-01-01T00:00:00.000Z"

        repository.put(pitchResult)

        pitchResult.dateCreated = "2026-01-01T00:00:00.000Z"
        pitchResult.so = 9

        repository.updateGamePitchResults([pitchResult])

        const saved = repository.get({ _id: "game-1" } as Game, player)

        assert.equal(saved?.dateCreated, "2026-01-01T00:00:00.000Z")
        assert.equal(saved?.so, 9)
    })

    it("serializes career stats when updating in a batch", () => {
        const pitchResult = createPitchResult()

        pitchResult.careerStats = {
            before: { outs: 300 } as PitcherStatLine,
            after: { outs: 318 } as PitcherStatLine
        }

        repository.updateGamePitchResults([pitchResult])

        const saved = repository.get({ _id: "game-1" } as Game, player)

        assert.deepEqual(saved?.careerStats, pitchResult.careerStats)
    })

    it("does not create duplicates when the same result appears twice in a batch", () => {
        const first = createPitchResult()
        const second = createPitchResult()

        second.so = 9

        repository.updateGamePitchResults([first, second])

        const results = repository.getByPlayer(player)

        assert.equal(results.length, 1)
        assert.equal(results[0].so, 9)
    })

    it("accepts an empty batch", () => {
        assert.doesNotThrow(() => {
            repository.updateGamePitchResults([])
        })

        assert.equal(repository.getGlobalPitchResult().games, 0)
    })

    it("rolls back an entire batch when a required field is null", () => {
        const first = createPitchResult("game-1", "player-1")
        const second = createPitchResult("game-1", "player-2")

        second.outs = null as unknown as number

        assert.throws(() => {
            repository.updateGamePitchResults([first, second])
        }, /NOT NULL constraint failed/)

        assert.equal(repository.getGlobalPitchResult().games, 0)
    })

    it("rolls back existing result updates when another record in the batch fails", () => {
        const original = repository.put(createPitchResult())

        const invalid = createPitchResult("game-1", "player-2")
        invalid.outs = null as unknown as number

        assert.throws(() => {
            repository.updateGamePitchResults([
                {
                    ...original,
                    so: 9
                },
                invalid
            ])
        }, /NOT NULL constraint failed/)

        assert.deepEqual(
            repository.get({ _id: "game-1" } as Game, player),
            original
        )
    })

    it("commits a pitch result created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put(createPitchResult())
        })

        assert.ok(repository.get({ _id: "game-1" } as Game, player))
    })

    it("rolls back a pitch result created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put(createPitchResult())

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(
            repository.get({ _id: "game-1" } as Game, player),
            undefined
        )
    })

    it("rolls back changes to an existing pitch result", () => {
        const original = repository.put(createPitchResult())

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...original,
                    so: 9,
                    outs: 21
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(
            repository.get({ _id: "game-1" } as Game, player),
            original
        )
    })

    it("commits a batch inside a successful outer transaction", () => {
        schemaService.transaction(() => {
            repository.updateGamePitchResults([
                createPitchResult("game-1", "player-1"),
                createPitchResult("game-1", "player-2")
            ])
        })

        assert.equal(repository.getGlobalPitchResult().games, 2)
    })

    it("rolls back a batch inside a failed outer transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.updateGamePitchResults([
                    createPitchResult("game-1", "player-1"),
                    createPitchResult("game-1", "player-2")
                ])

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.getGlobalPitchResult().games, 0)
    })

})