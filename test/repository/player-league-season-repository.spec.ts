import assert from "node:assert/strict"
import { Container } from "inversify"
import { Position } from "baseball-sim-engine"
import { ethers } from "ethers"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { PlayerLeagueSeasonRepository } from "../../src/repository/player-league-season-repository.js"
import type { PlayerLeagueSeason, Player, Season, Team, League, User } from "../../src/repository/dtos.js"
import { PlayerTradeStatus } from "../../src/service/enums.js"
import type { ContractYear, PlayerContract, PlayerStatLines, PlayerTradeStrategy } from "../../src/service/enums.js"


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
            leagueId: null,
            teamId: null,
            userId: null,
            seasonIndex: seasonIndex,
            primaryPosition: Position.CATCHER,
            age: 25,
            startDate: "2000-01-01T00:00:00.000Z",
            endDate: null,
            contractYear: null,
            askingPrice: null,
            ratingHistory: { overallRating: [[1, 60]], pitchRatings: { $present: [[1, true]], power: [[1, 50]] }, hittingRatings: { $present: [[1, true]], speed: [[1, 60]] } },
            overallRating: 60,
            pitchRatings: {
                power: 50
            },
            hittingRatings: {
                speed: 60
            },
            potentialOverallRating: 75,
            potentialPitchRatings: {
                power: 65
            },
            potentialHittingRatings: {
                speed: 75
            },
            percentileRatings: null,
            seasonStats: {
                hitting: {
                    hits: 15
                }
            } as PlayerStatLines,
            stats: {
                hitting: {
                    hits: 5
                }
            } as PlayerStatLines,
            dateCreated: null,
            lastUpdated: null
        }
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<PlayerLeagueSeasonRepository>("PlayerLeagueSeasonRepository")

        const db = schemaService.getDatabase()

        db.exec(`
            INSERT INTO season (_id, startDate)
                VALUES ('season-1', '2000-01-01'), ('season-2', '2001-01-01');

            INSERT INTO league (_id, name)
                VALUES ('league-1', 'First'), ('league-2', 'Second');

            INSERT INTO "user" (_id)
                VALUES ('user-1'), ('user-2');

            INSERT INTO team (_id, name, longTermRating, seasonRating, developmentStrategy, colors)
                VALUES ('team-1', 'Chipmunks', '{}', '{}', '{}', '{}'),
                       ('team-2', 'Other', '{}', '{}', '{}', '{}');
        `)

        const statement = db.prepare(`
            INSERT INTO player (
                _id, firstName, lastName, primaryPosition, zodiacSign, personalityType,
                pitchingProfile, hittingProfile, throws, hits, isRetired, age, stamina,
                overallRating, pitchRatings, hittingRatings, potentialOverallRating,
                potentialPitchRatings, potentialHittingRatings
            )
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

        assert.deepEqual(saved.ratingHistory, input.ratingHistory)
        assert.deepEqual(saved.seasonStats, input.seasonStats)
        assert.deepEqual(saved.stats, input.stats)
        assert.deepEqual(saved.pitchRatings, input.pitchRatings)
        assert.deepEqual(saved.hittingRatings, input.hittingRatings)
        assert.deepEqual(saved.potentialPitchRatings, input.potentialPitchRatings)
        assert.deepEqual(saved.potentialHittingRatings, input.potentialHittingRatings)
        assert.equal(saved.teamId, null)
        assert.equal(saved.leagueId, null)
        assert.equal(saved.userId, null)
        assert.equal(saved.percentileRatings, null)
        assert.equal(saved.contractYear, null)
        assert.equal(saved.askingPrice, null)
        assert.equal(saved.tradeStrategy, null)
        assert.ok(saved.dateCreated)
        assert.ok(saved.lastUpdated)

        const fetched = repository.getById(saved._id!)!

        assert.deepEqual(fetched.ratingHistory, input.ratingHistory)
        assert.deepEqual(fetched.seasonStats, input.seasonStats)
        assert.deepEqual(fetched.stats, input.stats)
        assert.equal(fetched.player?.fullName, "Bob Smith")
        assert.equal(fetched.player?.displayName, "B. Smith")
        assert.equal(fetched.player?.isRetired, false)
        assert.equal(fetched.player?.contract, null)
        assert.equal(fetched.player?.completeContracts, null)
        assert.equal(fetched.contractYear, null)
        assert.equal(fetched.askingPrice, null)
        assert.equal(fetched.tradeStrategy, null)
        assert.equal(fetched.season?._id, season._id)
        assert.equal(fetched.team, null)
        assert.equal(fetched.league, null)
    })

    it("generates an id for a new record", () => {

        const { _id, ...input } = fixture()

        const saved = repository.create(input)

        assert.ok(saved._id)
        assert.notEqual(saved._id, _id)
        assert.ok(repository.getById(saved._id))
        assert.ok(saved.dateCreated)
        assert.ok(saved.lastUpdated)
    })

    it("persists a contract year", () => {

        const input = fixture()

        input.teamId = team._id
        input.leagueId = league._id

        input.contractYear = {
            startDate: "2000-01-01",
            endDate: "2000-12-31",
            complete: false,
            isArbitration: false,
            isPreArbitration: false,
            salary: ethers.parseUnits("5000000", "ether").toString()
        }

        const saved = repository.put(input)
        const fetched = repository.getById(saved._id)!

        assert.deepEqual(saved.contractYear, input.contractYear)
        assert.deepEqual(fetched.contractYear, input.contractYear)
        assert.equal(fetched.askingPrice, null)
    })

    it("persists a pre-arbitration contract year", () => {

        const input = fixture()

        input.contractYear = {
            startDate: "2000-01-01",
            endDate: "2000-12-31",
            complete: false,
            isArbitration: false,
            isPreArbitration: true,
            salary: ethers.parseUnits("500000", "ether").toString()
        }

        repository.put(input)

        const fetched = repository.getById(input._id)!

        assert.deepEqual(fetched.contractYear, input.contractYear)
        assert.equal(fetched.contractYear?.isPreArbitration, true)
        assert.equal(fetched.contractYear?.isArbitration, false)
    })

    it("persists an arbitration contract year", () => {

        const input = fixture()

        input.contractYear = {
            startDate: "2000-01-01",
            endDate: "2000-12-31",
            complete: false,
            isArbitration: true,
            isPreArbitration: false,
            salary: ethers.parseUnits("2500000", "ether").toString()
        }

        repository.put(input)

        const fetched = repository.getById(input._id)!

        assert.deepEqual(fetched.contractYear, input.contractYear)
        assert.equal(fetched.contractYear?.isArbitration, true)
        assert.equal(fetched.contractYear?.isPreArbitration, false)
    })

    it("persists a free agent asking price", () => {

        const input = fixture()

        input.askingPrice = 1500000

        const saved = repository.put(input)
        const fetched = repository.getById(saved._id)!

        assert.equal(saved.askingPrice, 1500000)
        assert.equal(fetched.askingPrice, 1500000)
        assert.equal(fetched.contractYear, null)
    })

    it("preserves zero and fractional asking prices", () => {

        const first = fixture()
        first.askingPrice = 0

        const second = fixture("pls-2")
        second.playerId = otherPlayer._id
        second.askingPrice = 500000.25

        repository.put(first)
        repository.put(second)

        assert.equal(repository.getById(first._id)?.askingPrice, 0)
        assert.equal(repository.getById(second._id)?.askingPrice, 500000.25)
    })

    it("updates an existing asking price", () => {

        const input = fixture()

        input.askingPrice = 2000000

        const saved = repository.put(input)

        saved.askingPrice = 1500000

        const updated = repository.put(saved)

        assert.equal(updated.askingPrice, 1500000)
        assert.equal(repository.getById(saved._id)?.askingPrice, 1500000)
    })

    it("updates a contract year when the player signs", () => {

        const input = fixture()

        input.askingPrice = 5000000

        const saved = repository.put(input)

        saved.teamId = team._id
        saved.leagueId = league._id
        saved.userId = user._id
        saved.askingPrice = null

        saved.contractYear = {
            startDate: "2000-01-01",
            endDate: "2000-12-31",
            complete: false,
            isArbitration: false,
            isPreArbitration: false,
            salary: ethers.parseUnits("5000000", "ether").toString()
        }

        repository.put(saved)

        const fetched = repository.getById(saved._id)!

        assert.equal(fetched.teamId, team._id)
        assert.equal(fetched.leagueId, league._id)
        assert.equal(fetched.userId, user._id)
        assert.equal(fetched.askingPrice, null)
        assert.deepEqual(fetched.contractYear, saved.contractYear)
    })

    it("updates a completed contract year", () => {

        const input = fixture()

        input.contractYear = {
            startDate: "2000-01-01",
            endDate: "2000-12-31",
            complete: false,
            isArbitration: false,
            isPreArbitration: false,
            salary: ethers.parseUnits("1000000", "ether").toString()
        }

        const saved = repository.put(input)

        saved.contractYear!.complete = true

        repository.put(saved)

        const fetched = repository.getById(saved._id)!

        assert.equal(fetched.contractYear?.complete, true)
        assert.equal(fetched.contractYear?.salary, input.contractYear.salary)
    })

    it("allows contract year and asking price information to be cleared", () => {

        const input = fixture()

        input.contractYear = {
            complete: false,
            isArbitration: false,
            isPreArbitration: true
        }

        const saved = repository.put(input)

        saved.contractYear = null
        saved.askingPrice = 500000

        repository.put(saved)

        const freeAgent = repository.getById(saved._id)!

        assert.equal(freeAgent.contractYear, null)
        assert.equal(freeAgent.askingPrice, 500000)

        freeAgent.askingPrice = null

        repository.put(freeAgent)

        const updated = repository.getById(saved._id)!

        assert.equal(updated.contractYear, null)
        assert.equal(updated.askingPrice, null)
    })

    it("preserves contract years independently across seasons", () => {

        const first = fixture()

        first.teamId = team._id

        first.contractYear = {
            startDate: "2000-01-01",
            endDate: "2000-12-31",
            complete: true,
            isArbitration: false,
            isPreArbitration: true,
            salary: ethers.parseUnits("500000", "ether").toString()
        }

        const second = fixture("pls-2")

        second.seasonId = otherSeason._id
        second.teamId = team._id
        second.startDate = "2001-01-01"

        second.contractYear = {
            startDate: "2001-01-01",
            endDate: "2001-12-31",
            complete: false,
            isArbitration: true,
            isPreArbitration: false,
            salary: ethers.parseUnits("2000000", "ether").toString()
        }

        repository.put(first)
        repository.put(second)

        const history = repository.getByPlayer(player)

        assert.equal(history.length, 2)
        assert.deepEqual(history[0].contractYear, first.contractYear)
        assert.deepEqual(history[1].contractYear, second.contractYear)
        assert.equal(history[0].contractYear?.complete, true)
        assert.equal(history[1].contractYear?.complete, false)
    })

    it("loads current and completed contracts from the associated player", () => {

        const contract: PlayerContract = {
            startDate: "2000-01-01",
            endDate: "2001-12-31",
            isRookie: false,
            years: [
                {
                    startDate: "2000-01-01",
                    endDate: "2000-12-31",
                    complete: false,
                    isArbitration: false,
                    isPreArbitration: false,
                    salary: ethers.parseUnits("3000000", "ether").toString()
                },
                {
                    startDate: "2001-01-01",
                    endDate: "2001-12-31",
                    complete: false,
                    isArbitration: false,
                    isPreArbitration: false,
                    salary: ethers.parseUnits("4000000", "ether").toString()
                }
            ]
        }

        const completeContracts: PlayerContract[] = [
            {
                startDate: "1999-01-01",
                endDate: "1999-12-31",
                isRookie: true,
                years: [
                    {
                        startDate: "1999-01-01",
                        endDate: "1999-12-31",
                        complete: true,
                        isArbitration: true,
                        isPreArbitration: false,
                        salary: ethers.parseUnits("1000000", "ether").toString()
                    }
                ]
            }
        ]

        schemaService.getDatabase().prepare(`
            UPDATE player
            SET contract = ?, completeContracts = ?
            WHERE _id = ?
        `).run(
            JSON.stringify(contract),
            JSON.stringify(completeContracts),
            player._id
        )

        const input = fixture()

        input.teamId = team._id
        input.contractYear = contract.years[0]

        repository.put(input)

        const fetched = repository.getById(input._id)!

        assert.deepEqual(fetched.player?.contract, contract)
        assert.deepEqual(fetched.player?.completeContracts, completeContracts)
        assert.deepEqual(fetched.contractYear, contract.years[0])
        assert.equal(fetched.player?.fullName, "Bob Smith")
        assert.equal(fetched.player?.displayName, "B. Smith")
    })

    it("keeps associated player names current after editing the player object", () => {

        repository.put(fixture())

        const fetched = repository.getById("pls-1")!

        fetched.player!.firstName = "Alice"
        fetched.player!.lastName = "Jones"

        assert.equal(fetched.player?.fullName, "Alice Jones")
        assert.equal(fetched.player?.displayName, "A. Jones")
    })

    it("loads team and league associations", () => {

        repository.put({
            ...fixture(),
            teamId: team._id,
            leagueId: league._id,
            userId: user._id
        })

        const saved = repository.getById("pls-1")!

        assert.equal(saved.team?.name, "Chipmunks")
        assert.deepEqual(saved.team?.colors, {})
        assert.equal(saved.league?.name, "First")
        assert.equal(saved.userId, user._id)
    })

    it("updates a record and preserves its creation date", () => {

        const saved = repository.put({
            ...fixture(),
            dateCreated: "2000-01-01T00:00:00.000Z"
        })

        schemaService.getDatabase().prepare(`
            UPDATE player_league_season
            SET lastUpdated = ?
            WHERE _id = ?
        `).run(
            "2000-01-01T00:00:00.000Z",
            saved._id
        )

        const updated = repository.put({
            ...saved,
            overallRating: 80,
            dateCreated: "2001-01-01T00:00:00.000Z"
        })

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

        assert.throws(() => repository.put({
            ...fixture(),
            playerId: "missing"
        }), /FOREIGN KEY constraint failed/)

        assert.throws(() => repository.put({
            ...fixture(),
            seasonId: "missing"
        }), /FOREIGN KEY constraint failed/)
    })

    it("requires seasonStats", () => {
        assert.throws(() => repository.put({
            ...fixture(),
            seasonStats: null as unknown as PlayerStatLines
        }), /NOT NULL constraint failed/)
    })

    it("requires stats", () => {

        assert.throws(() => repository.put({
            ...fixture(),
            stats: null as unknown as PlayerStatLines
        }), /NOT NULL constraint failed/)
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

        repository.put({
            ...fixture("pls-2", 1),
            leagueId: league._id,
            startDate: "2000-02-01"
        })

        repository.put({
            ...fixture(),
            leagueId: league._id
        })

        repository.put({
            ...fixture("pls-3", 2),
            leagueId: "league-2",
            startDate: "2000-03-01"
        })

        assert.deepEqual(repository.getByPlayer(player).map(p => p._id), ["pls-1", "pls-2", "pls-3"])
        assert.equal(repository.get(player, league, season).length, 2)
    })

    it("gets ids by player and season", () => {

        repository.put(fixture())

        repository.put({
            ...fixture("pls-2", 1),
            startDate: "2000-02-01"
        })

        repository.put({
            ...fixture("pls-3"),
            playerId: otherPlayer._id
        })

        assert.equal(repository.getIdByPlayerSeason(player, season), "pls-2")
        assert.deepEqual(repository.getIdsByPlayersSeason([player], season), ["pls-2", "pls-1"])
        assert.equal(repository.getIdsBySeason(season).length, 3)
        assert.deepEqual(repository.getIdsByPlayersSeason([], season), [])
    })

    it("distinguishes latest assignments globally from latest within a team", () => {

        repository.put({
            ...fixture(),
            teamId: team._id,
            leagueId: league._id,
            endDate: "2000-01-31"
        })

        repository.put({
            ...fixture("pls-2", 1),
            teamId: otherTeam._id,
            leagueId: "league-2",
            startDate: "2000-02-01"
        })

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

        repository.put({
            ...fixture(),
            teamId: team._id,
            endDate: "2000-01-31"
        })

        repository.put({
            ...fixture("pls-2", 1),
            teamId: team._id,
            startDate: "2000-02-01"
        })

        repository.put({
            ...fixture("pls-3"),
            playerId: otherPlayer._id,
            teamId: team._id,
            startDate: "9999-01-01"
        })

        assert.deepEqual(repository.getCurrentByTeam(team).map(p => p._id), ["pls-2"])
    })

    it("gets inactive players and counts only latest user assignments", () => {

        repository.put({
            ...fixture(),
            userId: user._id,
            teamId: team._id
        })

        repository.put({
            ...fixture("pls-2", 1),
            userId: user._id
        })

        repository.put({
            ...fixture("pls-3"),
            playerId: otherPlayer._id,
            userId: user._id
        })

        repository.put({
            ...fixture("pls-4", 1),
            playerId: otherPlayer._id,
            userId: "user-2"
        })

        assert.equal(repository.getMostRecentCountByUserSeason(user._id!, season), 1)
        assert.deepEqual(repository.getMostRecentInactiveByUserSeason(user, season).map(p => p._id), ["pls-2"])
    })

    it("counts distinct seasons rather than assignments", () => {

        repository.put(fixture())
        repository.put(fixture("pls-2", 1))

        repository.put({
            ...fixture("pls-3"),
            seasonId: otherSeason._id!
        })

        assert.equal(repository.getUniqueSeasonCountByPlayer(player), 2)
        assert.equal(repository.getUniqueSeasonCountByPlayer(otherPlayer), 0)
    })

    it("filters free agents by position and user ownership", () => {

        repository.put({
            ...fixture(),
            askingPrice: 500000
        })

        repository.put({
            ...fixture("pls-2"),
            playerId: otherPlayer._id,
            userId: user._id
        })

        const result = repository.getFreeAgentsByPosition(Position.CATCHER, season, 25, 0)

        assert.deepEqual(result.map(p => p._id), ["pls-1"])
        assert.equal(result[0].askingPrice, 500000)
        assert.deepEqual(repository.getFreeAgentsByPosition(Position.PITCHER, season, 25, 0), [])
    })

    it("sorts and paginates latest league assignments", () => {

        repository.put({
            ...fixture(),
            teamId: team._id,
            leagueId: league._id
        })

        repository.put({
            ...fixture("pls-2"),
            playerId: otherPlayer._id,
            overallRating: 80,
            teamId: team._id,
            leagueId: league._id
        })

        assert.deepEqual(repository.getByLeagueSeason(league, season, [Position.CATCHER], "overallRating", "DESC", { limit: 1 }).map(p => p._id), ["pls-2"])
        assert.deepEqual(repository.getByLeagueSeason(league, season, [Position.CATCHER], "overallRating", "ASC", { limit: 1 }).map(p => p._id), ["pls-1"])
        assert.deepEqual(repository.getByLeagueSeason(league, season, [], "overallRating", "ASC"), [])
    })

    it("gets only latest unowned free agent assignments", () => {

        repository.put(fixture())

        repository.put({
            ...fixture("pls-2", 1),
            userId: user._id,
            teamId: team._id
        })

        repository.put({
            ...fixture("pls-3"),
            playerId: otherPlayer._id
        })

        assert.deepEqual(repository.getFreeAgentsBySeason(season, [Position.CATCHER], "overallRating", "DESC").map(p => p._id), ["pls-3"])
        assert.deepEqual(repository.getFreeAgentsByPosition(Position.CATCHER, season, 25, 0).map(p => p._id), ["pls-3"])
    })

    it("excludes team-assigned players without a user from free agent results", () => {

        repository.put({
            ...fixture(),
            teamId: team._id,
            userId: null
        })

        repository.put({
            ...fixture("pls-2"),
            playerId: otherPlayer._id,
            askingPrice: 500000
        })

        assert.deepEqual(repository.getFreeAgentsByPosition(Position.CATCHER, season, 25, 0).map(p => p._id), ["pls-2"])
        assert.deepEqual(repository.getFreeAgentsBySeason(season, [Position.CATCHER], "overallRating", "DESC").map(p => p._id), ["pls-2"])
    })

    it("excludes inactive owned players from free agent results", () => {

        repository.put({
            ...fixture(),
            teamId: null,
            userId: user._id
        })

        repository.put({
            ...fixture("pls-2"),
            playerId: otherPlayer._id,
            askingPrice: 500000
        })

        assert.deepEqual(repository.getFreeAgentsByPosition(Position.CATCHER, season, 25, 0).map(p => p._id), ["pls-2"])
        assert.deepEqual(repository.getFreeAgentsBySeason(season, [Position.CATCHER], "overallRating", "DESC").map(p => p._id), ["pls-2"])
    })

    it("excludes retired players from free agent results", () => {

        repository.put({
            ...fixture(),
            askingPrice: 500000
        })

        repository.put({
            ...fixture("pls-2"),
            playerId: otherPlayer._id,
            askingPrice: 1000000
        })

        schemaService.getDatabase().prepare(`
            UPDATE player
            SET isRetired = 1
            WHERE _id = ?
        `).run(otherPlayer._id)

        assert.deepEqual(repository.getFreeAgentsByPosition(Position.CATCHER, season, 25, 0).map(p => p._id), ["pls-1"])
        assert.deepEqual(repository.getFreeAgentsBySeason(season, [Position.CATCHER], "overallRating", "DESC").map(p => p._id), ["pls-1"])
    })

    it("returns the latest free agent assignment and asking price", () => {

        repository.put({
            ...fixture(),
            askingPrice: 1000000
        })

        repository.put({
            ...fixture("pls-2", 1),
            askingPrice: 750000,
            startDate: "2000-02-01"
        })

        const byPosition = repository.getFreeAgentsByPosition(Position.CATCHER, season, 25, 0)
        const bySeason = repository.getFreeAgentsBySeason(season, [Position.CATCHER], "overallRating", "DESC")

        assert.deepEqual(byPosition.map(p => p._id), ["pls-2"])
        assert.deepEqual(bySeason.map(p => p._id), ["pls-2"])
        assert.equal(byPosition[0].askingPrice, 750000)
        assert.equal(bySeason[0].askingPrice, 750000)
    })

    it("returns released players to free agency", () => {

        repository.put({
            ...fixture(),
            teamId: team._id,
            userId: user._id,
            contractYear: {
                startDate: "2000-01-01",
                endDate: "2000-12-31",
                complete: false,
                isArbitration: false,
                isPreArbitration: false,
                salary: ethers.parseUnits("1000000", "ether").toString()
            },
            endDate: "2000-02-01"
        })

        repository.put({
            ...fixture("pls-2", 1),
            startDate: "2000-02-01",
            contractYear: null,
            askingPrice: 750000
        })

        const byPosition = repository.getFreeAgentsByPosition(Position.CATCHER, season, 25, 0)
        const bySeason = repository.getFreeAgentsBySeason(season, [Position.CATCHER], "overallRating", "DESC")

        assert.deepEqual(byPosition.map(p => p._id), ["pls-2"])
        assert.deepEqual(bySeason.map(p => p._id), ["pls-2"])
        assert.equal(byPosition[0].askingPrice, 750000)
        assert.equal(bySeason[0].contractYear, null)
        assert.ok(repository.getById("pls-1")?.contractYear)
    })

    it("does not return assignments from other seasons in free agent results", () => {

        repository.put({
            ...fixture(),
            askingPrice: 500000
        })

        repository.put({
            ...fixture("pls-2"),
            playerId: otherPlayer._id,
            seasonId: otherSeason._id,
            askingPrice: 1000000
        })

        assert.deepEqual(repository.getFreeAgentsByPosition(Position.CATCHER, season, 25, 0).map(p => p._id), ["pls-1"])
        assert.deepEqual(repository.getFreeAgentsBySeason(season, [Position.CATCHER], "overallRating", "DESC").map(p => p._id), ["pls-1"])

        assert.deepEqual(repository.getFreeAgentsByPosition(Position.CATCHER, otherSeason, 25, 0).map(p => p._id), ["pls-2"])
        assert.deepEqual(repository.getFreeAgentsBySeason(otherSeason, [Position.CATCHER], "overallRating", "DESC").map(p => p._id), ["pls-2"])
    })

    it("sorts free agents by asking price", () => {

        repository.put({
            ...fixture(),
            askingPrice: 2000000
        })

        repository.put({
            ...fixture("pls-2"),
            playerId: otherPlayer._id,
            askingPrice: 500000
        })

        const ascending = repository.getFreeAgentsBySeason(season, [Position.CATCHER], "askingPrice", "ASC")
        const descending = repository.getFreeAgentsBySeason(season, [Position.CATCHER], "askingPrice", "DESC")

        assert.deepEqual(ascending.map(p => p._id), ["pls-2", "pls-1"])
        assert.deepEqual(descending.map(p => p._id), ["pls-1", "pls-2"])
        assert.deepEqual(ascending.map(p => p.askingPrice), [500000, 2000000])
    })

    it("places free agents without an asking price last when sorting by asking price", () => {

        repository.put({
            ...fixture(),
            askingPrice: null
        })

        repository.put({
            ...fixture("pls-2"),
            playerId: otherPlayer._id,
            askingPrice: 500000
        })

        const ascending = repository.getFreeAgentsBySeason(season, [Position.CATCHER], "askingPrice", "ASC")
        const descending = repository.getFreeAgentsBySeason(season, [Position.CATCHER], "askingPrice", "DESC")

        assert.deepEqual(ascending.map(p => p._id), ["pls-2", "pls-1"])
        assert.deepEqual(descending.map(p => p._id), ["pls-2", "pls-1"])
    })

    it("paginates free agents sorted by asking price", () => {

        repository.put({
            ...fixture(),
            askingPrice: 2000000
        })

        repository.put({
            ...fixture("pls-2"),
            playerId: otherPlayer._id,
            askingPrice: 500000
        })

        const first = repository.getFreeAgentsBySeason(season, [Position.CATCHER], "askingPrice", "ASC", {
            limit: 1,
            offset: 0
        })

        const second = repository.getFreeAgentsBySeason(season, [Position.CATCHER], "askingPrice", "ASC", {
            limit: 1,
            offset: 1
        })

        const third = repository.getFreeAgentsBySeason(season, [Position.CATCHER], "askingPrice", "ASC", {
            limit: 1,
            offset: 2
        })

        assert.deepEqual(first.map(p => p._id), ["pls-2"])
        assert.deepEqual(second.map(p => p._id), ["pls-1"])
        assert.deepEqual(third, [])
    })

    it("paginates latest free agent assignments by position", () => {

        repository.put(fixture())

        repository.put({
            ...fixture("pls-2"),
            playerId: otherPlayer._id
        })

        const first = repository.getFreeAgentsByPosition(Position.CATCHER, season, 1, 0)
        const second = repository.getFreeAgentsByPosition(Position.CATCHER, season, 1, 1)
        const third = repository.getFreeAgentsByPosition(Position.CATCHER, season, 1, 2)

        assert.deepEqual(first.map(p => p._id), ["pls-2"])
        assert.deepEqual(second.map(p => p._id), ["pls-1"])
        assert.deepEqual(third, [])
    })

    it("persists trade strategies for players on AI teams", () => {

        const input = fixture()
        input.teamId = team._id
        input.leagueId = league._id

        const strategy: PlayerTradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: "2000-02-01"
        }

        input.tradeStrategy = strategy

        const saved = repository.put(input)
        const fetched = repository.getById(saved._id)!

        assert.deepEqual(saved.tradeStrategy, strategy)
        assert.deepEqual(fetched.tradeStrategy, strategy)
        assert.equal(fetched.userId, null)
        assert.equal(fetched.teamId, team._id)
    })

    it("updates and clears a player's trade strategy", () => {

        const input = fixture()
        input.teamId = team._id
        input.tradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: "2000-02-01"
        }

        const saved = repository.put(input)

        saved.tradeStrategy = {
            status: PlayerTradeStatus.RETAIN,
            availableSince: null
        }

        repository.put(saved)

        assert.deepEqual(repository.getById(saved._id)?.tradeStrategy, saved.tradeStrategy)

        saved.tradeStrategy = null

        repository.put(saved)

        assert.equal(repository.getById(saved._id)?.tradeStrategy, null)
    })

    it("does not carry a former team's trade strategy into a new assignment", () => {

        const first = fixture()
        first.teamId = team._id
        first.leagueId = league._id
        first.endDate = "2000-02-10"
        first.tradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: "2000-02-01"
        }

        repository.put(first)

        const next = fixture("pls-2", 1)
        next.teamId = otherTeam._id
        next.leagueId = league._id
        next.startDate = "2000-02-10"

        repository.put(next)

        const current = repository.getMostRecentByPlayerSeason(player, season)!

        assert.equal(current._id, next._id)
        assert.equal(current.tradeStrategy, null)
        assert.deepEqual(repository.getById(first._id)?.tradeStrategy, first.tradeStrategy)
    })

    it("preserves the latest trade strategy during stale game field updates", () => {

        const input = fixture()
        input.teamId = team._id

        const stale = repository.put(input)

        const strategy: PlayerTradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: "2000-02-01"
        }

        repository.put({
            ...stale,
            tradeStrategy: strategy
        })

        stale.overallRating = 90

        repository.updateGameFields([stale])

        const fetched = repository.getById(stale._id)!

        assert.equal(fetched.overallRating, 90)
        assert.deepEqual(fetched.tradeStrategy, strategy)
    })

    it("updates game fields in a batch", () => {

        const first = repository.put(fixture())

        repository.updateGameFields([
            {
                ...first,
                overallRating: 90,
                seasonStats: { hitting: { hits: 20 } } as PlayerStatLines,
                stats: { hitting: { hits: 10 } } as PlayerStatLines
            },
            fixture("pls-2", 1)
        ])

        assert.equal(repository.getById("pls-1")?.overallRating, 90)
        assert.equal(repository.getById("pls-1")?.seasonStats.hitting.hits, 20)
        assert.equal(repository.getById("pls-1")?.stats.hitting.hits, 10)
        assert.ok(repository.getById("pls-2"))

        repository.updateGameFields([])
    })

    it("preserves contract years during game field updates", () => {

        const input = fixture()

        const contractYear: ContractYear = {
            startDate: "2000-01-01",
            endDate: "2000-12-31",
            complete: false,
            isArbitration: true,
            isPreArbitration: false,
            salary: ethers.parseUnits("2000000", "ether").toString()
        }

        input.contractYear = contractYear
        input.teamId = team._id
        input.leagueId = league._id
        input.userId = user._id

        const saved = repository.put(input)

        saved.contractYear = null
        saved.askingPrice = 500000
        saved.overallRating = 90

        repository.updateGameFields([saved])

        const fetched = repository.getById(saved._id)!

        assert.equal(fetched.overallRating, 90)
        assert.deepEqual(fetched.contractYear, contractYear)
        assert.equal(fetched.askingPrice, null)
    })

    it("preserves asking prices during game field updates", () => {

        const input = fixture()

        input.askingPrice = 1500000

        const saved = repository.put(input)

        saved.askingPrice = null
        saved.overallRating = 85

        repository.updateGameFields([saved])

        const fetched = repository.getById(saved._id)!

        assert.equal(fetched.overallRating, 85)
        assert.equal(fetched.askingPrice, 1500000)
    })

    it("preserves player assignments during game field updates", () => {

        const input = fixture()

        input.teamId = team._id
        input.leagueId = league._id
        input.userId = user._id
        input.endDate = "2000-12-31"

        const saved = repository.put(input)

        saved.teamId = null
        saved.leagueId = null
        saved.userId = null
        saved.endDate = null
        saved.overallRating = 90

        repository.updateGameFields([saved])

        const fetched = repository.getById(saved._id)!

        assert.equal(fetched.teamId, team._id)
        assert.equal(fetched.leagueId, league._id)
        assert.equal(fetched.userId, user._id)
        assert.equal(fetched.endDate, "2000-12-31")
        assert.equal(fetched.overallRating, 90)
    })

    it("persists contract information when inserting missing records through game field updates", () => {

        const input = fixture()

        input.teamId = team._id

        input.contractYear = {
            complete: false,
            isArbitration: false,
            isPreArbitration: true,
            salary: ethers.parseUnits("500000", "ether").toString()
        }

        const freeAgent = fixture("pls-2")

        freeAgent.playerId = otherPlayer._id
        freeAgent.askingPrice = 1000000

        repository.updateGameFields([input, freeAgent])

        const saved = repository.getById(input._id)!
        const savedFreeAgent = repository.getById(freeAgent._id)!

        assert.deepEqual(saved.contractYear, input.contractYear)
        assert.equal(saved.teamId, team._id)
        assert.equal(savedFreeAgent.askingPrice, 1000000)
        assert.equal(savedFreeAgent.contractYear, null)
    })

    it("rolls back a batch if any record fails", () => {

        const first = repository.put(fixture())

        assert.throws(() => repository.updateGameFields([
            {
                ...first,
                overallRating: 90
            },
            {
                ...fixture("pls-2", 1),
                playerId: "missing"
            }
        ]), /FOREIGN KEY constraint failed/)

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