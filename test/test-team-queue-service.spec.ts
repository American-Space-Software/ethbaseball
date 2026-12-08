import assert from "node:assert/strict"
import { v4 as uuidv4 } from "uuid"

import { getContainer } from "./inversify.config.js"
import { SchemaService } from "../src/service/data/schema-service.js"
import { TeamQueueService } from "../src/service/data/team-queue-service.js"

import type { TeamQueue, Team, League } from "../src/repository/dtos.js"


describe("TeamQueueService", () => {

    let service: TeamQueueService
    let schemaService: SchemaService
    let league: League

    function createLeague(): League {
        const _id = uuidv4()

        schemaService.getDatabase().prepare(`
            INSERT INTO league (_id, name)
            VALUES (?, ?)
        `).run(_id, "Test League")

        return {
            _id: _id
        } as League
    }

    function createTeam(): Team {
        const _id = uuidv4()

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
            _id,
            "Test Team",
            JSON.stringify({ rating: 1500 }),
            JSON.stringify({ rating: 1500 }),
            JSON.stringify({ budgetPercent: 50 }),
            "{}"
        )

        return {
            _id: _id
        } as Team
    }

    function queueTeam(teamRating: number, maxRatingDiff: number, expandRange: boolean = false, minutesQueued: number = 0): TeamQueue {
        const team = createTeam()

        const tq = service.queueTeam(
            team,
            league,
            teamRating,
            maxRatingDiff,
            expandRange
        )

        schemaService.getDatabase().prepare(`
            UPDATE team_queue
            SET dateCreated = ?
            WHERE _id = ?
        `).run(
            new Date(Date.now() - minutesQueued * 60 * 1000).toISOString(),
            tq._id
        )

        return service.get(tq._id)!
    }

    beforeEach(async () => {
        const container = getContainer()

        schemaService = container.get(SchemaService)

        await schemaService.load()

        service = container.get(TeamQueueService)

        league = createLeague()
    })

    afterEach(() => {
        schemaService.close()
    })

    it("queues a team with the requested matchmaking settings", () => {
        const team = createTeam()

        const tq = service.queueTeam(team, league, 1500, 100, true)

        assert.equal(tq.teamId, team._id)
        assert.equal(tq.leagueId, league._id)
        assert.equal(tq.teamRating, 1500)
        assert.equal(tq.maxRatingDiff, 100)
        assert.equal(tq.expandRange, true)
        assert.ok(tq.dateCreated)

        assert.equal(service.isTeamQueued(team), true)
    })

    it("dequeues a team", () => {
        const team = createTeam()

        service.queueTeam(team, league, 1500, 100, false)

        service.dequeueTeam(team)

        assert.equal(service.isTeamQueued(team), false)
        assert.equal(service.count(), 0)
    })

    it("allows dequeuing a team that is not queued", () => {
        const team = createTeam()

        assert.doesNotThrow(() => {
            service.dequeueTeam(team)
        })
    })

    it("returns no matchups for an empty queue", () => {
        assert.deepEqual(service.processQueuePairs(league), [])
    })

    it("returns no matchups when only one team is queued", () => {
        queueTeam(1500, 100)

        assert.deepEqual(service.processQueuePairs(league), [])
    })

    it("matches teams with compatible rating differences", () => {
        const first = queueTeam(1550, 100)
        const second = queueTeam(1500, 100)

        const pairs = service.processQueuePairs(league)

        assert.equal(pairs.length, 1)
        assert.equal(pairs[0].team1._id, first._id)
        assert.equal(pairs[0].team2._id, second._id)
        assert.equal(pairs[0].ratingDiff, 50)
        assert.equal(pairs[0].rewardAsCloseMatchup, true)
    })

    it("includes matches exactly at the permitted rating difference", () => {
        queueTeam(1600, 100)
        queueTeam(1500, 100)

        const pairs = service.processQueuePairs(league)

        assert.equal(pairs.length, 1)
        assert.equal(pairs[0].ratingDiff, 100)
    })

    it("requires both teams to accept the rating difference", () => {
        queueTeam(1600, 100)
        queueTeam(1500, 50)

        assert.deepEqual(service.processQueuePairs(league), [])
    })

    it("does not match incompatible teams before the forced-match threshold", () => {
        queueTeam(1800, 50)
        queueTeam(1500, 50)

        assert.deepEqual(service.processQueuePairs(league), [])
    })

    it("matches teams after their rating ranges expand", () => {
        queueTeam(1520, 10, true, 11)
        queueTeam(1500, 10, true, 11)

        const pairs = service.processQueuePairs(league)

        assert.equal(pairs.length, 1)
        assert.equal(pairs[0].ratingDiff, 20)
    })

    it("does not expand the rating range when expansion is disabled", () => {
        queueTeam(1520, 10, false, 11)
        queueTeam(1500, 10, false, 11)

        assert.deepEqual(service.processQueuePairs(league), [])
    })

    it("does not expand the rating difference beyond 250", () => {
        queueTeam(1800, 240, true, 30)
        queueTeam(1549, 240, true, 30)

        assert.deepEqual(service.processQueuePairs(league), [])
    })

    it("forces a matchup when the higher-rated team has waited over an hour", () => {
        queueTeam(2000, 10, false, 61)
        queueTeam(1500, 10)

        const pairs = service.processQueuePairs(league)

        assert.equal(pairs.length, 1)
        assert.equal(pairs[0].ratingDiff, 500)
        assert.equal(pairs[0].rewardAsCloseMatchup, true)
    })

    it("forces a matchup when the lower-rated team has waited over an hour", () => {
        queueTeam(2000, 10)
        queueTeam(1500, 10, false, 61)

        const pairs = service.processQueuePairs(league)

        assert.equal(pairs.length, 1)
        assert.equal(pairs[0].ratingDiff, 500)
        assert.equal(pairs[0].rewardAsCloseMatchup, true)
    })

    it("matches each team at most once", () => {
        queueTeam(1600, 100)
        queueTeam(1550, 100)
        queueTeam(1500, 100)
        queueTeam(1450, 100)

        const pairs = service.processQueuePairs(league)

        assert.equal(pairs.length, 2)

        const ids = pairs.flatMap(pair => [
            pair.team1._id,
            pair.team2._id
        ])

        assert.equal(new Set(ids).size, 4)
    })

    it("leaves an unmatched team when the queue contains an odd number of teams", () => {
        queueTeam(1600, 100)
        queueTeam(1550, 100)
        queueTeam(1500, 100)

        const pairs = service.processQueuePairs(league)

        assert.equal(pairs.length, 1)
    })

    it("does not match teams from different leagues", () => {
        queueTeam(1500, 100)

        service.queueTeam(
            createTeam(),
            createLeague(),
            1500,
            100,
            false
        )

        assert.deepEqual(service.processQueuePairs(league), [])
    })

    it("does not remove teams from the queue when calculating matchups", () => {
        queueTeam(1500, 100)
        queueTeam(1550, 100)

        const pairs = service.processQueuePairs(league)

        assert.equal(pairs.length, 1)
        assert.equal(service.count(), 2)
    })

})