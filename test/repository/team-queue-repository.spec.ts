import assert from "node:assert/strict"
import { v4 as uuidv4 } from "uuid"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"

import { TeamQueueRepository } from "../../src/repository/team-queue-repository.js"
import type { TeamQueue, Team, League } from "../../src/repository/dtos.js"


describe("TeamQueueRepository", () => {

    let repository: TeamQueueRepository
    let schemaService: SchemaService

    let league1: League
    let league2: League
    let team1: Team
    let team2: Team
    let team3: Team

    function createLeague(name: string): League {
        const league = {
            _id: uuidv4(),
            name: name
        }

        schemaService.getDatabase().prepare(`
            INSERT INTO league (_id, name)
            VALUES (?, ?)
        `).run(league._id, league.name)

        return league as League
    }

    function createTeam(name: string): Team {
        const team = {
            _id: uuidv4(),
            name: name,
            longTermRating: {
                rating: 1500,
                ratingDeviation: 350,
                volatility: 0.06
            },
            seasonRating: {
                rating: 1500,
                ratingDeviation: 350,
                volatility: 0.06
            },
            developmentStrategy: {
                budgetPercent: 50
            },
            colors: {}
        }

        schemaService.getDatabase().prepare(`
            INSERT INTO team (
                _id,
                name,
                longTermRating,
                seasonRating,
                developmentStrategy,
                colors
            )
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(
            team._id,
            team.name,
            JSON.stringify(team.longTermRating),
            JSON.stringify(team.seasonRating),
            JSON.stringify(team.developmentStrategy),
            JSON.stringify(team.colors)
        )

        return team as Team
    }

    function createQueueRow(team: Team, league: League, teamRating: number = 1500): TeamQueue {
        return {
            _id: uuidv4(),
            teamId: team._id,
            leagueId: league._id,
            teamRating: teamRating,
            maxRatingDiff: 100,
            expandRange: false
        }
    }

    beforeEach(async () => {
        const container = getContainer()

        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<TeamQueueRepository>("TeamQueueRepository")

        league1 = createLeague("League 1")
        league2 = createLeague("League 2")

        team1 = createTeam("Team 1")
        team2 = createTeam("Team 2")
        team3 = createTeam("Team 3")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when a queue record does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates and retrieves a team queue record", () => {
        const tq = repository.put(createQueueRow(team1, league1))

        assert.ok(tq._id)
        assert.equal(tq.teamId, team1._id)
        assert.equal(tq.leagueId, league1._id)
        assert.equal(tq.teamRating, 1500)
        assert.equal(tq.maxRatingDiff, 100)
        assert.equal(tq.expandRange, false)
        assert.ok(tq.dateCreated)
        assert.ok(tq.lastUpdated)

        assert.deepEqual(repository.get(tq._id), tq)
    })

    it("updates an existing queue record", () => {
        const tq = repository.put(createQueueRow(team1, league1))

        tq.teamId = team2._id
        tq.leagueId = league2._id
        tq.teamRating = 1600.25
        tq.maxRatingDiff = 150
        tq.expandRange = true

        const updated = repository.put(tq)

        assert.equal(updated._id, tq._id)
        assert.equal(updated.teamId, team2._id)
        assert.equal(updated.leagueId, league2._id)
        assert.equal(updated.teamRating, 1600.25)
        assert.equal(updated.maxRatingDiff, 150)
        assert.equal(updated.expandRange, true)

        assert.deepEqual(repository.get(tq._id), updated)
        assert.equal(repository.count(), 1)
    })

    it("preserves nullable expandRange values", () => {
        const tq = repository.put({
            ...createQueueRow(team1, league1),
            expandRange: null
        })

        assert.equal(tq.expandRange, null)
        assert.equal(repository.get(tq._id)?.expandRange, null)
    })

    it("supports zero ratings and rating differences", () => {
        const tq = repository.put({
            ...createQueueRow(team1, league1),
            teamRating: 0,
            maxRatingDiff: 0
        })

        assert.equal(tq.teamRating, 0)
        assert.equal(tq.maxRatingDiff, 0)
    })

    it("assigns timestamps when they are null", () => {
        const tq = repository.put({
            ...createQueueRow(team1, league1),
            dateCreated: null,
            lastUpdated: null
        })

        assert.ok(tq.dateCreated)
        assert.ok(tq.lastUpdated)
    })

    it("preserves the original creation date when updating", () => {
        const tq = repository.put({
            ...createQueueRow(team1, league1),
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        tq.dateCreated = "2026-01-01T00:00:00.000Z"
        tq.teamRating = 1600

        const updated = repository.put(tq)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp", () => {
        const tq = repository.put(createQueueRow(team1, league1))

        schemaService.getDatabase().prepare(`
            UPDATE team_queue
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", tq._id)

        tq.teamRating = 1600

        const updated = repository.put(tq)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("prevents a team from being queued more than once", () => {
        const tq = repository.put(createQueueRow(team1, league1))

        assert.throws(() => {
            repository.put(createQueueRow(team1, league1))
        }, /UNIQUE constraint failed/)

        assert.equal(repository.count(), 1)
        assert.deepEqual(repository.getByTeam(team1), tq)
    })

    it("prevents a team from being queued in multiple leagues", () => {
        repository.put(createQueueRow(team1, league1))

        assert.throws(() => {
            repository.put(createQueueRow(team1, league2))
        }, /UNIQUE constraint failed/)
    })

    it("retrieves a queue record by team", () => {
        const tq = repository.put(createQueueRow(team1, league1))

        repository.put(createQueueRow(team2, league1))

        assert.deepEqual(repository.getByTeam(team1), tq)
        assert.equal(repository.getByTeam(team3), undefined)
    })

    it("determines whether a team is queued", () => {
        assert.equal(repository.isTeamQueued(team1), false)

        const tq = repository.put(createQueueRow(team1, league1))

        assert.equal(repository.isTeamQueued(team1), true)
        assert.equal(repository.isTeamQueued(team2), false)

        repository.delete(tq)

        assert.equal(repository.isTeamQueued(team1), false)
    })

    it("retrieves multiple queue records by ids", () => {
        const first = repository.put(createQueueRow(team1, league1))
        const second = repository.put(createQueueRow(team2, league1))

        repository.put(createQueueRow(team3, league1))

        const results = repository.getByIds([
            first._id,
            second._id,
            first._id,
            "missing"
        ])

        assert.equal(results.length, 2)

        assert.deepEqual(
            results.map(row => row._id).sort(),
            [first._id, second._id].sort()
        )

        assert.deepEqual(repository.getByIds([]), [])
        assert.deepEqual(repository.getByIds(["missing"]), [])
    })

    it("lists queue records by creation date descending", () => {
        const first = repository.put({
            ...createQueueRow(team1, league1),
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        const second = repository.put({
            ...createQueueRow(team2, league1),
            dateCreated: "2025-01-02T00:00:00.000Z"
        })

        const third = repository.put({
            ...createQueueRow(team3, league2),
            dateCreated: "2025-01-03T00:00:00.000Z"
        })

        assert.deepEqual(repository.list(100, 0), [
            third,
            second,
            first
        ])

        assert.deepEqual(repository.list(1, 1), [second])
        assert.deepEqual(repository.list(0, 0), [])
    })

    it("lists queue records by league with pagination", () => {
        const first = repository.put({
            ...createQueueRow(team1, league1),
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        const second = repository.put({
            ...createQueueRow(team2, league1),
            dateCreated: "2025-01-02T00:00:00.000Z"
        })

        repository.put(createQueueRow(team3, league2))

        assert.deepEqual(repository.listByLeague(league1, 100, 0), [
            second,
            first
        ])

        assert.deepEqual(
            repository.listByLeague(league1, 1, 1),
            [first]
        )
    })

    it("lists queue records by league and rating descending", () => {
        const lower = repository.put(createQueueRow(team1, league1, 1400))
        const higher = repository.put(createQueueRow(team2, league1, 1600))

        repository.put(createQueueRow(team3, league2, 2000))

        assert.deepEqual(
            repository.listByLeagueTeamRatingDesc(league1, 100, 0),
            [higher, lower]
        )

        assert.deepEqual(
            repository.listByLeagueTeamRatingDesc(league1, 1, 1),
            [lower]
        )
    })

    it("deletes a queue record without deleting unrelated records", () => {
        const first = repository.put(createQueueRow(team1, league1))
        const second = repository.put(createQueueRow(team2, league1))

        repository.delete(first)

        assert.equal(repository.get(first._id), undefined)
        assert.deepEqual(repository.get(second._id), second)
        assert.equal(repository.count(), 1)
    })

    it("counts and clears queue records", () => {
        assert.equal(repository.count(), 0)

        repository.put(createQueueRow(team1, league1))
        repository.put(createQueueRow(team2, league1))
        repository.put(createQueueRow(team3, league2))

        assert.equal(repository.count(), 3)

        repository.clear()

        assert.equal(repository.count(), 0)
        assert.deepEqual(repository.list(100, 0), [])
        assert.equal(repository.isTeamQueued(team1), false)

        const row = schemaService.getDatabase().prepare(`
            SELECT COUNT(*) AS count
            FROM team
        `).get() as { count: number }

        assert.equal(row.count, 3)
    })

    it("rejects queue records referencing nonexistent teams", () => {
        assert.throws(() => {
            repository.put({
                ...createQueueRow(team1, league1),
                teamId: "missing"
            })
        }, /FOREIGN KEY constraint failed/)
    })

    it("rejects queue records referencing nonexistent leagues", () => {
        assert.throws(() => {
            repository.put({
                ...createQueueRow(team1, league1),
                leagueId: "missing"
            })
        }, /FOREIGN KEY constraint failed/)
    })

    it("deletes queue records when their team is deleted", () => {
        const tq = repository.put(createQueueRow(team1, league1))

        schemaService.getDatabase().prepare(`
            DELETE FROM team
            WHERE _id = ?
        `).run(team1._id)

        assert.equal(repository.get(tq._id), undefined)
    })

    it("deletes queue records when their league is deleted", () => {
        const tq = repository.put(createQueueRow(team1, league1))

        schemaService.getDatabase().prepare(`
            DELETE FROM league
            WHERE _id = ?
        `).run(league1._id)

        assert.equal(repository.get(tq._id), undefined)
    })

    it("rolls back queue changes inside a failed transaction", () => {
        const first = repository.put(createQueueRow(team1, league1))
        const second = repository.put(createQueueRow(team2, league1))

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...first,
                    teamRating: 1800
                })

                repository.delete(second)
                repository.put(createQueueRow(team3, league2))

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(first._id), first)
        assert.deepEqual(repository.get(second._id), second)
        assert.equal(repository.isTeamQueued(team3), false)
        assert.equal(repository.count(), 2)
    })

})