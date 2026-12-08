import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { GameHitResultRepository } from "../../src/repository/game-hit-result-repository.js"
import type { GameHitResult, Game, Player, Season } from "../../src/repository/dtos.js"

import type { HitterStatLine } from "baseball-sim-engine"


describe("GameHitResultRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: GameHitResultRepository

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

    function createHitResult(gameId: string = "game-1", playerId: string = "player-1"): GameHitResult {
        return {
            gameId: gameId,
            teamId: "team-1",
            playerId: playerId,
            age: 25,
            teamWins: 1,
            teamLosses: 0,
            pa: 5,
            atBats: 4,
            hits: 2,
            singles: 1,
            doubles: 0,
            triples: 0,
            homeRuns: 1,
            runs: 2,
            rbi: 3,
            bb: 1,
            sbAttempts: 1,
            sb: 1,
            cs: 0,
            hbp: 0,
            so: 1,
            lob: 2,
            sacBunts: 0,
            sacFlys: 0,
            groundOuts: 1,
            flyOuts: 0,
            lineOuts: 0,
            outs: 2,
            groundBalls: 2,
            lineDrives: 0,
            flyBalls: 1,
            gidp: 0,
            po: 3,
            assists: 2,
            outfieldAssists: 0,
            csDefense: 0,
            doublePlays: 1,
            e: 0,
            passedBalls: 0,
            wpa: 0.125,
            pitches: 20,
            balls: 8,
            strikes: 12,
            fouls: 3,
            inZone: 10,
            swings: 11,
            swingAtBalls: 3,
            swingAtStrikes: 8,
            ballsInPlay: 3,
            inZoneContact: 6,
            outZoneContact: 1,
            totalPitchQuality: 1000,
            totalPitchPowerQuality: 300,
            totalPitchLocationQuality: 400,
            totalPitchMovementQuality: 300,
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

        repository = container.get<GameHitResultRepository>("GameHitResultRepository")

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

    it("returns undefined when a hit result does not exist", () => {
        assert.equal(repository.get({ _id: "game-1" } as Game, player), undefined)
    })

    it("creates a hit result", () => {
        const hitResult = createHitResult()

        const saved = repository.put(hitResult)

        assert.deepEqual(saved, {
            ...hitResult,
            dateCreated: saved.dateCreated,
            lastUpdated: saved.lastUpdated
        })

        assert.ok(saved.dateCreated)
        assert.ok(saved.lastUpdated)
    })

    it("retrieves a saved hit result", () => {
        const saved = repository.put(createHitResult())

        assert.deepEqual(
            repository.get({ _id: "game-1" } as Game, player),
            saved
        )
    })

    it("supports multiple players in the same game", () => {
        const first = repository.put(createHitResult("game-1", "player-1"))
        const second = repository.put(createHitResult("game-1", "player-2"))

        const game = { _id: "game-1" } as Game

        assert.deepEqual(repository.get(game, player), first)
        assert.deepEqual(repository.get(game, otherPlayer), second)
    })

    it("supports multiple games for the same player", () => {
        const secondGame = createGame("game-2")

        const first = repository.put(createHitResult("game-1"))
        const second = repository.put(createHitResult("game-2"))

        assert.deepEqual(
            repository.get({ _id: "game-1" } as Game, player),
            first
        )

        assert.deepEqual(repository.get(secondGame, player), second)
    })

    it("updates an existing hit result", () => {
        const hitResult = repository.put(createHitResult())

        hitResult.hits = 3
        hitResult.homeRuns = 2
        hitResult.rbi = 5
        hitResult.wpa = 0.25

        repository.put(hitResult)

        const saved = repository.get({ _id: "game-1" } as Game, player)

        assert.equal(saved?.hits, 3)
        assert.equal(saved?.homeRuns, 2)
        assert.equal(saved?.rbi, 5)
        assert.equal(saved?.wpa, 0.25)
    })

    it("updates the team id when putting an existing hit result", () => {
        const hitResult = repository.put(createHitResult())

        hitResult.teamId = "team-2"

        const saved = repository.put(hitResult)

        assert.equal(saved.teamId, "team-2")
    })

    it("does not create duplicate hit results", () => {
        repository.put(createHitResult())
        repository.put(createHitResult())

        const result = repository.getByPlayer(player)

        assert.equal(result.length, 1)
    })

    it("supports nullable fields", () => {
        const hitResult = createHitResult()

        hitResult.wpa = null
        hitResult.overallRatingBefore = null
        hitResult.overallRatingAfter = null
        hitResult.careerStats = null
        hitResult.startDate = null

        const saved = repository.put(hitResult)

        assert.equal(saved.wpa, null)
        assert.equal(saved.overallRatingBefore, null)
        assert.equal(saved.overallRatingAfter, null)
        assert.equal(saved.careerStats, null)
        assert.equal(saved.startDate, null)
    })

    it("serializes and deserializes career stats", () => {
        const hitResult = createHitResult()

        hitResult.careerStats = {
            before: {
                hits: 100,
                homeRuns: 10
            } as HitterStatLine,
            after: {
                hits: 102,
                homeRuns: 11
            } as HitterStatLine
        }

        repository.put(hitResult)

        const saved = repository.get({ _id: "game-1" } as Game, player)

        assert.deepEqual(saved?.careerStats, hitResult.careerStats)
    })

    it("supports clearing career stats", () => {
        const hitResult = createHitResult()

        hitResult.careerStats = {
            before: { hits: 100 } as HitterStatLine,
            after: { hits: 102 } as HitterStatLine
        }

        repository.put(hitResult)

        hitResult.careerStats = null

        const saved = repository.put(hitResult)

        assert.equal(saved.careerStats, null)
    })

    it("preserves the original creation date when updating", () => {
        const hitResult = createHitResult()

        hitResult.dateCreated = "2025-01-01T00:00:00.000Z"

        repository.put(hitResult)

        hitResult.dateCreated = "2026-01-01T00:00:00.000Z"
        hitResult.hits = 3

        const updated = repository.put(hitResult)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const hitResult = repository.put(createHitResult())

        schemaService.getDatabase().prepare(`
            UPDATE game_hit_result
            SET lastUpdated = ?
            WHERE gameId = ?
            AND playerId = ?
        `).run(
            "2025-01-01T00:00:00.000Z",
            hitResult.gameId,
            hitResult.playerId
        )

        hitResult.hits = 3

        const updated = repository.put(hitResult)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("retrieves hit results belonging to a player", () => {
        createGame("game-2")

        const first = createHitResult("game-1")
        const second = createHitResult("game-2")

        second.startDate = "2025-06-02T12:00:00.000Z"

        const savedFirst = repository.put(first)
        const savedSecond = repository.put(second)

        repository.put(createHitResult("game-1", "player-2"))

        assert.deepEqual(repository.getByPlayer(player), [
            savedSecond,
            savedFirst
        ])
    })

    it("sorts player hit results by start date descending", () => {
        createGame("game-2")
        createGame("game-3")

        const first = createHitResult("game-1")
        first.startDate = "2025-06-01T12:00:00.000Z"

        const second = createHitResult("game-2")
        second.startDate = "2025-06-03T12:00:00.000Z"

        const third = createHitResult("game-3")
        third.startDate = "2025-06-02T12:00:00.000Z"

        repository.put(first)
        repository.put(second)
        repository.put(third)

        assert.deepEqual(
            repository.getByPlayer(player).map(result => result.gameId),
            ["game-2", "game-3", "game-1"]
        )
    })

    it("limits the number of hit results returned", () => {
        createGame("game-2")

        const first = createHitResult("game-1")
        first.startDate = "2025-06-01T12:00:00.000Z"

        const second = createHitResult("game-2")
        second.startDate = "2025-06-02T12:00:00.000Z"

        repository.put(first)

        const saved = repository.put(second)

        assert.deepEqual(repository.getByPlayer(player, { limit: 1 }), [saved])
    })

    it("returns an empty collection when a player has no hit results", () => {
        repository.put(createHitResult())

        assert.deepEqual(repository.getByPlayer(otherPlayer), [])
    })

    it("returns an empty collection when the limit is zero", () => {
        repository.put(createHitResult())

        assert.deepEqual(repository.getByPlayer(player, { limit: 0 }), [])
    })

    it("aggregates a player's career hit results", () => {
        createGame("game-2")

        repository.put(createHitResult("game-1"))
        repository.put(createHitResult("game-2"))

        repository.put(createHitResult("game-1", "player-2"))

        const result = repository.getPlayerCareerHitResult(player)

        assert.equal(result?.games, 2)
        assert.equal(result?.pa, 10)
        assert.equal(result?.atBats, 8)
        assert.equal(result?.hits, 4)
        assert.equal(result?.homeRuns, 2)
        assert.equal(result?.runs, 4)
        assert.equal(result?.rbi, 6)
        assert.equal(result?.bb, 2)
        assert.equal(result?.so, 2)
        assert.equal(result?.sb, 2)
        assert.equal(result?.wpa, 0.25)
        assert.equal(result?.totalPitchQuality, 2000)
    })

    it("returns undefined for career results when a player has no results", () => {
        assert.equal(repository.getPlayerCareerHitResult(player), undefined)
    })

    it("aggregates career hit results for multiple players", () => {
        createGame("game-2")

        repository.put(createHitResult("game-1", "player-1"))
        repository.put(createHitResult("game-2", "player-1"))
        repository.put(createHitResult("game-1", "player-2"))

        const result = repository.getPlayersCareerHitResults([
            "player-1",
            "player-2"
        ])

        assert.equal(result.length, 2)

        const first = result.find(row => row.playerId === "player-1")
        const second = result.find(row => row.playerId === "player-2")

        assert.equal(first?.games, 2)
        assert.equal(first?.hits, 4)
        assert.equal(second?.games, 1)
        assert.equal(second?.hits, 2)
    })

    it("excludes unrequested players from career aggregations", () => {
        repository.put(createHitResult("game-1", "player-1"))
        repository.put(createHitResult("game-1", "player-2"))

        const result = repository.getPlayersCareerHitResults(["player-1"])

        assert.equal(result.length, 1)
        assert.equal(result[0].playerId, "player-1")
    })

    it("returns an empty collection when no career player ids are supplied", () => {
        repository.put(createHitResult())

        assert.deepEqual(repository.getPlayersCareerHitResults([]), [])
    })

    it("returns an empty collection when no career player ids match", () => {
        repository.put(createHitResult())

        assert.deepEqual(
            repository.getPlayersCareerHitResults(["missing"]),
            []
        )
    })

    it("aggregates hit results for a player in a specific season", () => {
        createGame("game-2", "2025-06-02", "season-1")
        createGame("game-3", "2026-06-01", "season-2")

        repository.put(createHitResult("game-1"))
        repository.put(createHitResult("game-2"))
        repository.put(createHitResult("game-3"))

        const first = repository.getPlayerSeasonHitResult(player, season)
        const second = repository.getPlayerSeasonHitResult(player, otherSeason)

        assert.equal(first?.games, 2)
        assert.equal(first?.hits, 4)
        assert.equal(second?.games, 1)
        assert.equal(second?.hits, 2)
    })

    it("returns undefined when a player has no results in the requested season", () => {
        repository.put(createHitResult())

        assert.equal(
            repository.getPlayerSeasonHitResult(player, otherSeason),
            undefined
        )
    })

    it("aggregates season hit results for multiple players", () => {
        createGame("game-2", "2025-06-02", "season-1")
        createGame("game-3", "2026-06-01", "season-2")

        repository.put(createHitResult("game-1", "player-1"))
        repository.put(createHitResult("game-2", "player-1"))
        repository.put(createHitResult("game-1", "player-2"))
        repository.put(createHitResult("game-3", "player-1"))

        const result = repository.getPlayersSeasonHitResults(
            ["player-1", "player-2"],
            "season-1"
        )

        assert.equal(result.length, 2)

        const first = result.find(row => row.playerId === "player-1")
        const second = result.find(row => row.playerId === "player-2")

        assert.equal(first?.games, 2)
        assert.equal(first?.hits, 4)
        assert.equal(second?.games, 1)
        assert.equal(second?.hits, 2)
    })

    it("excludes unrequested players from season aggregations", () => {
        repository.put(createHitResult("game-1", "player-1"))
        repository.put(createHitResult("game-1", "player-2"))

        const result = repository.getPlayersSeasonHitResults(
            ["player-1"],
            "season-1"
        )

        assert.equal(result.length, 1)
        assert.equal(result[0].playerId, "player-1")
    })

    it("returns an empty collection when no season player ids are supplied", () => {
        assert.deepEqual(
            repository.getPlayersSeasonHitResults([], "season-1"),
            []
        )
    })

    it("returns an empty collection when no results match the requested season", () => {
        repository.put(createHitResult())

        assert.deepEqual(
            repository.getPlayersSeasonHitResults(["player-1"], "season-2"),
            []
        )
    })

    it("aggregates global hit results", () => {
        createGame("game-2")

        repository.put(createHitResult("game-1", "player-1"))
        repository.put(createHitResult("game-1", "player-2"))
        repository.put(createHitResult("game-2", "player-1"))

        const result = repository.getGlobalHitResult()

        assert.equal(result.games, 3)
        assert.equal(result.uniqueGames, 2)
        assert.equal(result.hits, 6)
        assert.equal(result.homeRuns, 3)
        assert.equal(result.pa, 15)
        assert.equal(result.teamWins, 3)
        assert.equal(result.totalPitchQuality, 3000)
    })

    it("returns zero game counts and null sums when no global results exist", () => {
        const result = repository.getGlobalHitResult()

        assert.equal(result.games, 0)
        assert.equal(result.uniqueGames, 0)
        assert.equal(result.hits, null)
        assert.equal(result.wpa, null)
    })

    it("ignores null values when aggregating WPA", () => {
        createGame("game-2")

        const first = createHitResult("game-1")
        first.wpa = null

        const second = createHitResult("game-2")
        second.wpa = 0.25

        repository.put(first)
        repository.put(second)

        const result = repository.getPlayerCareerHitResult(player)

        assert.equal(result?.games, 2)
        assert.equal(result?.wpa, 0.25)
    })

    it("returns null WPA when all WPA values are null", () => {
        const hitResult = createHitResult()
        hitResult.wpa = null

        repository.put(hitResult)

        const result = repository.getPlayerCareerHitResult(player)

        assert.equal(result?.wpa, null)
    })

    it("aggregates hit results for a specific player and date", () => {
        createGame("game-2", "2025-06-01")
        createGame("game-3", "2025-06-02")

        repository.put(createHitResult("game-1", "player-1"))
        repository.put(createHitResult("game-2", "player-1"))
        repository.put(createHitResult("game-3", "player-1"))
        repository.put(createHitResult("game-1", "player-2"))

        const result = repository.getSumsByPlayerAndDate(
            player,
            new Date(2025, 5, 1, 12)
        )

        assert.equal(result.games, 2)
        assert.equal(result.hits, 4)
        assert.equal(result.homeRuns, 2)
        assert.equal(result.rbi, 6)
    })

    it("returns zero games and null sums when no results match the date", () => {
        repository.put(createHitResult())

        const result = repository.getSumsByPlayerAndDate(
            player,
            new Date(2025, 5, 2, 12)
        )

        assert.equal(result.games, 0)
        assert.equal(result.hits, null)
    })

    it("returns zero games when another player has results on the requested date", () => {
        repository.put(createHitResult("game-1", "player-2"))

        const result = repository.getSumsByPlayerAndDate(
            player,
            new Date(2025, 5, 1, 12)
        )

        assert.equal(result.games, 0)
        assert.equal(result.hits, null)
    })

    it("inserts multiple hit results in a batch", () => {
        createGame("game-2")

        repository.updateGameHitResults([
            createHitResult("game-1", "player-1"),
            createHitResult("game-1", "player-2"),
            createHitResult("game-2", "player-1")
        ])

        assert.equal(repository.getByPlayer(player).length, 2)
        assert.equal(repository.getByPlayer(otherPlayer).length, 1)
    })

    it("updates existing hit results in a batch", () => {
        const first = repository.put(createHitResult("game-1", "player-1"))
        const second = repository.put(createHitResult("game-1", "player-2"))

        first.hits = 3
        second.hits = 4

        repository.updateGameHitResults([first, second])

        const game = { _id: "game-1" } as Game

        assert.equal(repository.get(game, player)?.hits, 3)
        assert.equal(repository.get(game, otherPlayer)?.hits, 4)
    })

    it("supports inserting and updating hit results in the same batch", () => {
        createGame("game-2")

        const first = repository.put(createHitResult("game-1"))

        first.hits = 3

        const second = createHitResult("game-2")

        repository.updateGameHitResults([first, second])

        assert.equal(repository.getByPlayer(player).length, 2)

        assert.equal(
            repository.get({ _id: "game-1" } as Game, player)?.hits,
            3
        )

        assert.equal(
            repository.get({ _id: "game-2" } as Game, player)?.hits,
            2
        )
    })

    it("preserves the original team id when updating in a batch", () => {
        const hitResult = repository.put(createHitResult())

        hitResult.teamId = "team-2"
        hitResult.hits = 3

        repository.updateGameHitResults([hitResult])

        const saved = repository.get({ _id: "game-1" } as Game, player)

        assert.equal(saved?.teamId, "team-1")
        assert.equal(saved?.hits, 3)
    })

    it("preserves the original creation date when updating in a batch", () => {
        const hitResult = createHitResult()

        hitResult.dateCreated = "2025-01-01T00:00:00.000Z"

        repository.put(hitResult)

        hitResult.dateCreated = "2026-01-01T00:00:00.000Z"
        hitResult.hits = 3

        repository.updateGameHitResults([hitResult])

        const saved = repository.get({ _id: "game-1" } as Game, player)

        assert.equal(saved?.dateCreated, "2025-01-01T00:00:00.000Z")
        assert.equal(saved?.hits, 3)
    })

    it("serializes career stats when updating in a batch", () => {
        const hitResult = createHitResult()

        hitResult.careerStats = {
            before: { hits: 100 } as HitterStatLine,
            after: { hits: 102 } as HitterStatLine
        }

        repository.updateGameHitResults([hitResult])

        const saved = repository.get({ _id: "game-1" } as Game, player)

        assert.deepEqual(saved?.careerStats, hitResult.careerStats)
    })

    it("does not create duplicates when the same result appears twice in a batch", () => {
        const first = createHitResult()
        const second = createHitResult()

        second.hits = 3

        repository.updateGameHitResults([first, second])

        const results = repository.getByPlayer(player)

        assert.equal(results.length, 1)
        assert.equal(results[0].hits, 3)
    })

    it("accepts an empty batch", () => {
        assert.doesNotThrow(() => {
            repository.updateGameHitResults([])
        })

        assert.equal(repository.getGlobalHitResult().games, 0)
    })

    it("rolls back an entire batch when a required field is null", () => {
        const first = createHitResult("game-1", "player-1")
        const second = createHitResult("game-1", "player-2")

        second.hits = null as unknown as number

        assert.throws(() => {
            repository.updateGameHitResults([first, second])
        }, /NOT NULL constraint failed/)

        assert.equal(repository.getGlobalHitResult().games, 0)
    })

    it("rolls back existing result updates when another record in the batch fails", () => {
        const original = repository.put(createHitResult())

        const invalid = createHitResult("game-1", "player-2")
        invalid.hits = null as unknown as number

        assert.throws(() => {
            repository.updateGameHitResults([
                {
                    ...original,
                    hits: 4
                },
                invalid
            ])
        }, /NOT NULL constraint failed/)

        assert.deepEqual(
            repository.get({ _id: "game-1" } as Game, player),
            original
        )
    })

    it("commits a hit result created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put(createHitResult())
        })

        assert.ok(repository.get({ _id: "game-1" } as Game, player))
    })

    it("rolls back a hit result created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put(createHitResult())

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(
            repository.get({ _id: "game-1" } as Game, player),
            undefined
        )
    })

    it("rolls back changes to an existing hit result", () => {
        const original = repository.put(createHitResult())

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...original,
                    hits: 4,
                    homeRuns: 3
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
            repository.updateGameHitResults([
                createHitResult("game-1", "player-1"),
                createHitResult("game-1", "player-2")
            ])
        })

        assert.equal(repository.getGlobalHitResult().games, 2)
    })

    it("rolls back a batch inside a failed outer transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.updateGameHitResults([
                    createHitResult("game-1", "player-1"),
                    createHitResult("game-1", "player-2")
                ])

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.getGlobalHitResult().games, 0)
    })

})