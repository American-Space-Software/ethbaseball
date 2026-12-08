import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { SeasonRepository } from "../../src/repository/season-repository.js"
import type { Season } from "../../src/repository/dtos.js"

import type { PromotionRelegationLog } from "../../src/service/enums.js"


describe("SeasonRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: SeasonRepository

    function createSeason(): Season {
        return {
            startDate: "2025-01-01T00:00:00.000Z",
            endDate: "2025-12-31T00:00:00.000Z",
            isComplete: false,
            isInitialized: true,
            promotionRelegationLog: []
        }
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<SeasonRepository>("SeasonRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when a season does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates and retrieves a season", () => {
        const season = repository.put(createSeason())

        assert.ok(season._id)
        assert.ok(season.dateCreated)
        assert.ok(season.lastUpdated)
        assert.equal(season.startDate, "2025-01-01T00:00:00.000Z")
        assert.equal(season.endDate, "2025-12-31T00:00:00.000Z")
        assert.equal(season.isComplete, false)
        assert.equal(season.isInitialized, true)
        assert.deepEqual(season.promotionRelegationLog, [])

        assert.deepEqual(repository.get(season._id), season)
    })

    it("preserves an explicitly assigned id", () => {
        const season = repository.put({
            ...createSeason(),
            _id: "season-1"
        })

        assert.equal(season._id, "season-1")
        assert.deepEqual(repository.get("season-1"), season)
    })

    it("generates unique ids for new seasons", () => {
        const first = repository.put(createSeason())
        const second = repository.put(createSeason())

        assert.ok(first._id)
        assert.ok(second._id)
        assert.notEqual(first._id, second._id)
    })

    it("supports nullable fields", () => {
        const season = repository.put({
            startDate: "2025-01-01T00:00:00.000Z"
        })

        assert.equal(season.endDate, null)
        assert.equal(season.isComplete, null)
        assert.equal(season.isInitialized, null)
        assert.equal(season.promotionRelegationLog, null)
    })

    it("requires a start date", () => {
        assert.throws(() => {
            repository.put({
                startDate: null as unknown as string
            })
        }, /NOT NULL constraint failed/)
    })

    it("updates an existing season", () => {
        const season = repository.put(createSeason())

        season.isComplete = true
        season.isInitialized = false
        season.endDate = "2025-10-31T00:00:00.000Z"

        const updated = repository.put(season)

        assert.equal(updated._id, season._id)
        assert.equal(updated.isComplete, true)
        assert.equal(updated.isInitialized, false)
        assert.equal(updated.endDate, "2025-10-31T00:00:00.000Z")

        assert.deepEqual(repository.get(season._id!), updated)
        assert.equal(repository.list(100, 0).length, 1)
    })

    it("serializes and deserializes promotion and relegation logs", () => {
        const log = [
            {
                teamId: "team-1",
                fromLeagueId: "league-2",
                toLeagueId: "league-1"
            },
            {
                teamId: "team-2",
                fromLeagueId: "league-1",
                toLeagueId: "league-2"
            }
        ] as unknown as PromotionRelegationLog[]

        const season = repository.put({
            ...createSeason(),
            promotionRelegationLog: log
        })

        assert.deepEqual(season.promotionRelegationLog, log)
        assert.deepEqual(
            repository.get(season._id!)?.promotionRelegationLog,
            log
        )
    })

    it("clears nullable fields when updating", () => {
        const season = repository.put(createSeason())

        season.endDate = null
        season.isComplete = null
        season.isInitialized = null
        season.promotionRelegationLog = null

        const updated = repository.put(season)

        assert.equal(updated.endDate, null)
        assert.equal(updated.isComplete, null)
        assert.equal(updated.isInitialized, null)
        assert.equal(updated.promotionRelegationLog, null)
    })

    it("preserves the original creation date when updating", () => {
        const season = repository.put({
            ...createSeason(),
            dateCreated: "2025-01-01T00:00:00.000Z"
        })

        season.dateCreated = "2026-01-01T00:00:00.000Z"
        season.isComplete = true

        const updated = repository.put(season)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const season = repository.put(createSeason())

        schemaService.getDatabase().prepare(`
            UPDATE season
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", season._id)

        season.isComplete = true

        const updated = repository.put(season)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("retrieves the most recent season", () => {
        repository.put({
            startDate: "2024-01-01T00:00:00.000Z"
        })

        const latest = repository.put({
            startDate: "2026-01-01T00:00:00.000Z"
        })

        repository.put(createSeason())

        assert.deepEqual(repository.getMostRecent(), latest)
    })

    it("retrieves the most recent completed season", () => {
        repository.put({
            startDate: "2024-01-01T00:00:00.000Z",
            isComplete: true
        })

        const completed = repository.put({
            ...createSeason(),
            isComplete: true
        })

        repository.put({
            startDate: "2026-01-01T00:00:00.000Z",
            isComplete: false
        })

        repository.put({
            startDate: "2027-01-01T00:00:00.000Z",
            isComplete: null
        })

        assert.deepEqual(repository.getMostRecentCompleted(), completed)
    })

    it("returns undefined when no completed season exists", () => {
        repository.put(createSeason())

        assert.equal(repository.getMostRecentCompleted(), undefined)
    })

    it("retrieves the latest future season without an end date", () => {
        const past = new Date(Date.now() - 86400000).toISOString()
        const future = new Date(Date.now() + 86400000).toISOString()
        const later = new Date(Date.now() + 172800000).toISOString()

        repository.put({
            startDate: past,
            endDate: null
        })

        repository.put({
            startDate: future,
            endDate: null
        })

        const latest = repository.put({
            startDate: later,
            endDate: null
        })

        repository.put({
            startDate: later,
            endDate: later
        })

        assert.deepEqual(repository.getCurrent(), latest)
    })

    it("returns undefined when no season matches the current season conditions", () => {
        repository.put({
            startDate: new Date(Date.now() - 86400000).toISOString(),
            endDate: null
        })

        assert.equal(repository.getCurrent(), undefined)
    })

    it("retrieves a season containing the requested date", () => {
        const season = repository.put(createSeason())

        assert.deepEqual(
            repository.getByDate(new Date("2025-06-01T12:00:00.000Z")),
            season
        )
    })

    it("includes the start and end calendar dates", () => {
        const season = repository.put(createSeason())

        assert.deepEqual(
            repository.getByDate(new Date("2025-01-01T00:00:00.000Z")),
            season
        )

        assert.deepEqual(
            repository.getByDate(new Date("2025-12-31T23:59:59.999Z")),
            season
        )
    })

    it("excludes dates outside the season", () => {
        repository.put(createSeason())

        assert.equal(
            repository.getByDate(new Date("2024-12-31T23:59:59.999Z")),
            undefined
        )

        assert.equal(
            repository.getByDate(new Date("2026-01-01T00:00:00.000Z")),
            undefined
        )
    })

    it("excludes seasons without an end date when retrieving by date", () => {
        repository.put({
            startDate: "2025-01-01T00:00:00.000Z",
            endDate: null
        })

        assert.equal(
            repository.getByDate(new Date("2025-06-01T00:00:00.000Z")),
            undefined
        )
    })

    it("selects the most recent start date when seasons overlap", () => {
        repository.put(createSeason())

        const latest = repository.put({
            startDate: "2025-06-01T00:00:00.000Z",
            endDate: "2025-12-31T00:00:00.000Z"
        })

        assert.deepEqual(
            repository.getByDate(new Date("2025-07-01T00:00:00.000Z")),
            latest
        )
    })

    it("lists seasons by start date descending with pagination", () => {
        const first = repository.put({
            startDate: "2024-01-01T00:00:00.000Z"
        })

        const third = repository.put({
            startDate: "2026-01-01T00:00:00.000Z"
        })

        const second = repository.put(createSeason())

        assert.deepEqual(repository.list(3, 0), [
            third,
            second,
            first
        ])

        assert.deepEqual(repository.list(1, 1), [second])
        assert.deepEqual(repository.list(0, 0), [])
        assert.deepEqual(repository.list(10, 3), [])
    })

    it("retrieves seasons by ids in descending start date order", () => {
        const first = repository.put({
            ...createSeason(),
            _id: "season-1"
        })

        const second = repository.put({
            _id: "season-2",
            startDate: "2026-01-01T00:00:00.000Z"
        })

        repository.put({
            _id: "season-3",
            startDate: "2027-01-01T00:00:00.000Z"
        })

        assert.deepEqual(
            repository.getByIds([
                "season-1",
                "season-2",
                "season-1",
                "missing"
            ]),
            [second, first]
        )
    })

    it("returns empty collections and undefined results when appropriate", () => {
        assert.deepEqual(repository.list(100, 0), [])
        assert.deepEqual(repository.getByIds([]), [])
        assert.deepEqual(repository.getByIds(["missing"]), [])

        assert.equal(repository.getMostRecent(), undefined)
        assert.equal(repository.getMostRecentCompleted(), undefined)
        assert.equal(repository.getCurrent(), undefined)
        assert.equal(repository.getByDate(new Date()), undefined)
    })

    it("commits a season created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put({
                ...createSeason(),
                _id: "season-1"
            })
        })

        assert.ok(repository.get("season-1"))
    })

    it("rolls back inserts and updates inside a failed transaction", () => {
        const original = repository.put(createSeason())

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...original,
                    isComplete: true
                })

                repository.put({
                    ...createSeason(),
                    _id: "season-2"
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get(original._id!), original)
        assert.equal(repository.get("season-2"), undefined)
    })

})