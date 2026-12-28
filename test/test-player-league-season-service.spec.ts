import assert from "node:assert/strict"
import { ethers } from "ethers"
import { v4 as uuidv4 } from "uuid"
import { Handedness, PitchType, Position } from "baseball-sim-engine"

import { getContainer } from "./inversify.config.js"

import { PlayerLeagueSeasonService } from "../src/service/data/player-league-season-service.js"
import { PlayerService } from "../src/service/data/player-service.js"
import { SeasonService } from "../src/service/data/season-service.js"
import { SchemaService } from "../src/service/data/schema-service.js"
import { StatService } from "../src/service/stat-service.js"
import { Player, Season } from "../src/repository/dtos.js"
import { DEFAULT_MAX_PITCH_COUNT, PersonalityType, PlayerTradeStrategy, PlayerTradeStatus } from "../src/service/enums.js"

describe("PlayerLeagueSeasonService", () => {

    let service:PlayerLeagueSeasonService
    let playerService:PlayerService
    let seasonService:SeasonService
    let schemaService:SchemaService
    let statService:StatService

    beforeEach(async () => {

        let container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()

        service = container.get(PlayerLeagueSeasonService)
        playerService = container.get(PlayerService)
        seasonService = container.get(SeasonService)
        statService = container.get(StatService)

    })

    it("should retain players without a trade strategy", () => {

        let date = new Date(2030, 0, 22)

        assert.equal(service.getPlayerTradeStatus(null, date), PlayerTradeStatus.RETAIN)
        assert.equal(service.getPlayerTradeStatus(undefined, date), PlayerTradeStatus.RETAIN)

    })

    it("should retain players who are not available for trade", () => {

        let strategy:PlayerTradeStrategy = {
            status: PlayerTradeStatus.RETAIN,
            availableSince: "2030-01-01"
        }

        assert.equal(service.getPlayerTradeStatus(strategy, new Date(2030, 1, 1)), PlayerTradeStatus.RETAIN)

        strategy.availableSince = null

        assert.equal(service.getPlayerTradeStatus(strategy, new Date(2030, 1, 1)), PlayerTradeStatus.RETAIN)

    })

    it("should retain a player if no availability date has been set", () => {

        let strategy:PlayerTradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: null
        }

        assert.equal(service.getPlayerTradeStatus(strategy, new Date(2030, 0, 22)), PlayerTradeStatus.RETAIN)

    })

    it("should make a player available for the first seven days", () => {

        let strategy:PlayerTradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: "2030-01-01"
        }

        assert.equal(service.getPlayerTradeStatus(strategy, new Date(2030, 0, 1)), PlayerTradeStatus.AVAILABLE)
        assert.equal(service.getPlayerTradeStatus(strategy, new Date(2030, 0, 7)), PlayerTradeStatus.AVAILABLE)

    })

    it("should actively shop a player from day seven through day twenty", () => {

        let strategy:PlayerTradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: "2030-01-01"
        }

        assert.equal(service.getPlayerTradeStatus(strategy, new Date(2030, 0, 8)), PlayerTradeStatus.SHOPPING)
        assert.equal(service.getPlayerTradeStatus(strategy, new Date(2030, 0, 21)), PlayerTradeStatus.SHOPPING)

    })

    it("should mark a player as a release candidate after twenty-one days", () => {

        let strategy:PlayerTradeStrategy = {
            status: PlayerTradeStatus.SHOPPING,
            availableSince: "2030-01-01"
        }

        assert.equal(service.getPlayerTradeStatus(strategy, new Date(2030, 0, 22)), PlayerTradeStatus.RELEASE_CANDIDATE)
        assert.equal(service.getPlayerTradeStatus(strategy, new Date(2030, 1, 1)), PlayerTradeStatus.RELEASE_CANDIDATE)

    })

    it("should calculate trade status without modifying the strategy", () => {

        let strategy:PlayerTradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: "2029-12-25"
        }

        assert.equal(service.getPlayerTradeStatus(strategy, new Date(2030, 0, 15)), PlayerTradeStatus.RELEASE_CANDIDATE)
        assert.equal(strategy.status, PlayerTradeStatus.AVAILABLE)
        assert.equal(strategy.availableSince, "2029-12-25")

    })

    it("should count calendar days rather than elapsed hours", () => {

        let strategy:PlayerTradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: "2030-01-01T23:59:00"
        }

        assert.equal(service.getPlayerTradeStatus(strategy, new Date(2030, 0, 8, 0, 1)), PlayerTradeStatus.SHOPPING)

    })

    it("should treat a future availability date as day zero", () => {

        let strategy:PlayerTradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: "2030-01-02"
        }

        assert.equal(service.getPlayerTradeStatus(strategy, new Date(2030, 0, 1)), PlayerTradeStatus.AVAILABLE)

    })

    it("should reject invalid trade strategy dates", () => {

        let strategy:PlayerTradeStrategy = {
            status: PlayerTradeStatus.AVAILABLE,
            availableSince: "invalid"
        }

        assert.throws(() => service.getPlayerTradeStatus(strategy, new Date(2030, 0, 1)), /Invalid player trade strategy date/)

        strategy.availableSince = "2030-01-01"

        assert.throws(() => service.getPlayerTradeStatus(strategy, new Date(NaN)), /Invalid player trade strategy date/)

    })

    it("should create and persist an unassigned player league season using the player's current data", () => {

        let season = createTestSeason()
        let player = createTestPlayer(Position.CATCHER)

        player.careerStats.hitting.hits = 100
        player.careerStats.pitching.outs = 30
        playerService.put(player)

        let pls = service.createPlayerLeagueSeason(player, season, 3)

        assert.ok(pls._id)
        assert.equal(pls.playerId, player._id)
        assert.equal(pls.seasonId, season._id)
        assert.equal(pls.seasonIndex, 3)
        assert.equal(pls.leagueId, null)
        assert.equal(pls.teamId, null)
        assert.equal(pls.userId, null)
        assert.equal(pls.contractYear, null)
        assert.equal(pls.askingPrice, null)
        assert.equal(pls.percentileRatings, null)
        assert.equal(pls.startDate, season.startDate)
        assert.equal(pls.endDate, season.endDate)
        assert.equal(pls.primaryPosition, player.primaryPosition)
        assert.equal(pls.age, player.age)
        assert.equal(pls.overallRating, player.overallRating)
        assert.deepEqual(pls.pitchRatings, player.pitchRatings)
        assert.deepEqual(pls.hittingRatings, player.hittingRatings)
        assert.equal(pls.potentialOverallRating, player.potentialOverallRating)
        assert.deepEqual(pls.potentialPitchRatings, player.potentialPitchRatings)
        assert.deepEqual(pls.potentialHittingRatings, player.potentialHittingRatings)
        assert.equal(pls.stats.hitting.hits, 0)
        assert.equal(pls.stats.pitching.outs, 0)
        assert.deepEqual(pls.seasonStats, pls.stats)
        assert.equal(playerService.get(player._id).careerStats.hitting.hits, 100)

        let saved = service.getById(pls._id)
        assert.ok(saved)
        assert.equal(saved._id, pls._id)
        assert.equal(saved.playerId, player._id)
        assert.equal(saved.seasonIndex, 3)
        assert.deepEqual(saved.stats, pls.stats)
        assert.deepEqual(saved.seasonStats, pls.seasonStats)

    })

    it("should use the first unsigned contract year's salary as the asking price", () => {

        let season = createTestSeason()
        let player = createTestPlayer()

        player.contract = {
            isRookie: false,
            years: [{
                complete: false,
                isArbitration: false,
                isPreArbitration: false,
                salary: ethers.parseUnits("2500000.125", "ether").toString()
            }, {
                complete: false,
                isArbitration: false,
                isPreArbitration: false,
                salary: ethers.parseUnits("3000000", "ether").toString()
            }]
        }
        playerService.put(player)

        let pls = service.createPlayerLeagueSeason(player, season, 1)

        assert.equal(pls.askingPrice, 2500000.125)
        assert.equal(pls.contractYear, null)
        assert.equal(pls.teamId, null)
        assert.equal(pls.userId, null)

    })

    it("should leave the asking price null when the unsigned contract has no salary", () => {

        let season = createTestSeason()
        let player = createTestPlayer()

        playerService.createRookieContract(player)
        playerService.put(player)

        let pls = service.createPlayerLeagueSeason(player, season, 1)

        assert.equal(pls.askingPrice, null)
        assert.equal(pls.contractYear, null)

    })

    it("should leave the asking price null when the unsigned contract has no years", () => {

        let season = createTestSeason()
        let player = createTestPlayer()

        player.contract = {
            isRookie: false,
            years: []
        }
        playerService.put(player)

        let pls = service.createPlayerLeagueSeason(player, season, 1)

        assert.equal(pls.askingPrice, null)
        assert.equal(pls.contractYear, null)

    })

    it("should not use a signed contract's salary as an asking price", () => {

        let season = createTestSeason()
        let player = createTestPlayer()

        player.contract = {
            isRookie: false,
            startDate: season.startDate.slice(0, 10),
            years: [{
                startDate: season.startDate.slice(0, 10),
                endDate: season.endDate.slice(0, 10),
                complete: false,
                isArbitration: false,
                isPreArbitration: false,
                salary: ethers.parseUnits("1000000", "ether").toString()
            }]
        }
        playerService.put(player)

        let pls = service.createPlayerLeagueSeason(player, season, 1)

        assert.equal(pls.askingPrice, null)
        assert.equal(pls.contractYear, null)
        assert.deepEqual(playerService.get(player._id).contract, player.contract)

    })

    it("calculates UTC season days across calendar boundaries", () => {
        const season = { _id: "season", startDate: "2029-12-31T12:00:00Z" } as Season
        assert.equal(service.getSeasonDay("2029-12-31T23:59:00Z", season), 1)
        assert.equal(service.getSeasonDay("2030-01-01T00:00:00Z", season), 2)
        assert.equal(service.getSeasonDay("2030-02-01", season), 33)
        assert.throws(() => service.getSeasonDay("2029-12-30", season), /Invalid season day/)
        assert.throws(() => service.getSeasonDay("invalid", season), /Invalid season date/)
    })

    it("records only changed ratings and reconstructs independent historical ratings", () => {
        const season = createTestSeason()
        const player = createTestPlayer()
        const pls = service.createPlayerLeagueSeason(player, season, 0)
        const original = service.getRatingsForSeasonDay(pls, 1)
        const history = structuredClone(pls.ratingHistory)
        service.updateRatingHistory(pls, player, 2)
        assert.deepEqual(pls.ratingHistory, history)
        player.overallRating += 1
        player.hittingRatings.speed = 90
        player.pitchRatings.pitches = [PitchType.FF, PitchType.FF]
        service.updateRatingHistory(pls, player, 5)
        assert.deepEqual(service.getRatingsForSeasonDay(pls, 4), original)
        assert.deepEqual(pls.ratingHistory.overallRating, [[1, original.overallRating], [5, player.overallRating]])
        assert.deepEqual(service.getRatingsForDate(pls, season, "2030-01-05"), {
            overallRating: player.overallRating,
            hittingRatings: player.hittingRatings,
            pitchRatings: player.pitchRatings,
            stamina: player.stamina,
            maxPitchCount: player.maxPitchCount
        })
        player.hittingRatings.speed = 91
        service.updateRatingHistory(pls, player, 5)
        assert.equal(service.getRatingsForSeasonDay(pls, 5).hittingRatings.speed, 91)
        assert.equal(pls.ratingHistory.hittingRatings?.speed?.length, 2)
        const reconstructed = service.getRatingsForSeasonDay(pls, 5)
        reconstructed.hittingRatings.speed = 1
        assert.equal(service.getRatingsForSeasonDay(pls, 5).hittingRatings.speed, 91)
        service.updateGameFields([pls])
        assert.deepEqual(service.getById(pls._id)?.ratingHistory, pls.ratingHistory)
    })

    it("stores only changes in pitcher stamina and maximum pitch count by season day", () => {
        const season = createTestSeason()
        const player = createTestPlayer(Position.PITCHER)
        player.stamina = 1
        player.maxPitchCount = 80

        const pls = service.createPlayerLeagueSeason(player, season, 0)
        const initialRatings = service.getRatingsForSeasonDay(pls, 1)

        player.stamina = 0
        service.updateRatingHistory(pls, player, 2)

        player.stamina = 0.2
        service.updateRatingHistory(pls, player, 3)
        service.updateRatingHistory(pls, player, 4)

        player.maxPitchCount = 90
        service.updateRatingHistory(pls, player, 5)

        assert.deepEqual(pls.ratingHistory.stamina, [[1, 1], [2, 0], [3, 0.2]])
        assert.deepEqual(pls.ratingHistory.maxPitchCount, [[1, 80], [5, 90]])
        assert.deepEqual(pls.ratingHistory.overallRating, [[1, initialRatings.overallRating]])
        assert.deepEqual(service.getRatingsForSeasonDay(pls, 1), initialRatings)
        assert.equal(service.getRatingsForSeasonDay(pls, 2).stamina, 0)
        assert.equal(service.getRatingsForSeasonDay(pls, 4).stamina, 0.2)
        assert.equal(service.getRatingsForSeasonDay(pls, 4).maxPitchCount, 80)
        assert.equal(service.getRatingsForDate(pls, season, "2030-01-05").maxPitchCount, 90)

        service.updateGameFields([pls])
        const saved = service.getById(pls._id)
        assert.deepEqual(saved.ratingHistory, pls.ratingHistory)
        assert.equal(service.getRatingsForSeasonDay(saved, 1).stamina, 1)
        assert.equal(service.getRatingsForSeasonDay(saved, 5).maxPitchCount, 90)
    })

    it("updates the same day's pitching condition without adding another entry", () => {
        const season = createTestSeason()
        const player = createTestPlayer(Position.PITCHER)
        player.maxPitchCount = 80
        const pls = service.createPlayerLeagueSeason(player, season, 0)

        player.maxPitchCount = 90
        service.updateRatingHistory(pls, player, 2)
        player.maxPitchCount = 30
        service.updateRatingHistory(pls, player, 2)

        assert.deepEqual(pls.ratingHistory.maxPitchCount, [[1, 80], [2, 30]])
        assert.equal(service.getRatingsForSeasonDay(pls, 1).maxPitchCount, 80)
        assert.equal(service.getRatingsForSeasonDay(pls, 2).maxPitchCount, 30)
    })

    it("initializes a midseason history and rejects earlier requests", () => {
        const season = createTestSeason()
        const player = createTestPlayer()
        const pls = service.createPlayerLeagueSeason(player, season, 0)
        pls.ratingHistory = service.createRatingHistory(player, 45)
        assert.throws(() => service.getRatingsForSeasonDay(pls, 44), /No rating history/)
        assert.deepEqual(service.getRatingsForSeasonDay(pls, 45).pitchRatings, player.pitchRatings)
    })

    it("preserves optional nested ratings and empty objects", () => {
        const season = createTestSeason()
        const player = createTestPlayer()
        player.hittingRatings = { vsR: { contact: 75 } }
        const pls = service.createPlayerLeagueSeason(player, season, 0)
        player.hittingRatings = {}
        service.updateRatingHistory(pls, player, 2)
        player.hittingRatings = { vsR: {} }
        service.updateRatingHistory(pls, player, 3)
        assert.deepEqual(service.getRatingsForSeasonDay(pls, 1).hittingRatings, { vsR: { contact: 75 } })
        assert.deepEqual(service.getRatingsForSeasonDay(pls, 2).hittingRatings, {})
        assert.deepEqual(service.getRatingsForSeasonDay(pls, 3).hittingRatings, { vsR: {} })
    })

    function createTestSeason(): Season {

        return seasonService.put({
            _id: uuidv4(),
            startDate: "2030-01-01T00:00:00.000Z",
            endDate: "2030-12-31T00:00:00.000Z",
            isComplete: false,
            isInitialized: true,
            promotionRelegationLog: null,
            lastUpdated: null,
            dateCreated: null
        })

    }

    function createTestPlayer(primaryPosition:Position = Position.CATCHER): Player {

        let player:Player = {
            _id: uuidv4(),
            transactionHash: null,
            firstName: "Bob",
            lastName: "Smith",
            zodiacSign: "ZOD",
            age: 18,
            stamina: 1,
            maxPitchCount: DEFAULT_MAX_PITCH_COUNT,
            primaryPosition: primaryPosition,
            overallRating: 60,
            isRetired: false,
            personalityType: PersonalityType.ENFJ,
            pitchingProfile: {
                controlDelta: .02,
                movementDelta: .16,
                pitches: [PitchType.FF],
                powerDelta: -.02,
                vsSameHandDelta: -.02,
                contactProfile: { groundball: 20, flyBall: 60, lineDrive: 20 }
            },
            hittingProfile: {
                contactDelta: -.02,
                gapPowerDelta: -.16,
                homerunPowerDelta: -.02,
                plateDisciplineDelta: -.02,
                defenseDelta: .05,
                speedDelta: -.16,
                vsSameHandDelta: .32999999999999974,
                stealsDelta: 0,
                armDelta: 0,
                contactProfile: { groundball: 20, flyBall: 60, lineDrive: 20 }
            },
            throws: Handedness.R,
            hits: Handedness.L,
            tokenId: null,
            ownerId: null,
            careerStats: {
                //@ts-ignore
                hitting: statService.mergeHitResultsToStatLine({}, {}),
                //@ts-ignore
                pitching: statService.mergePitchResultsToStatLine({}, {})
            },
            contract: null,
            completeContracts: [],
            coverImageCid: null,
            hittingRatings: {},
            pitchRatings: { pitches: [PitchType.FF] },
            potentialOverallRating: 75,
            potentialHittingRatings: {},
            potentialPitchRatings: { pitches: [PitchType.FF] },
            percentileRatings: null,
            totalExperience: "0",
            lastGamePitched: null,
            lastGamePlayed: null,
            lastTeamChange: null,
            lastUpdated: null,
            dateCreated: null,
            get fullName() { return `${this.firstName} ${this.lastName}` },
            get displayName() { return `${this.firstName.substring(0, 1).toUpperCase()}. ${this.lastName}` }
        }

        player.hittingRatings = playerService.calculateHittingRatings(player, player.overallRating)
        player.pitchRatings = playerService.calculatePitchRatings(player, player.overallRating)
        player.potentialHittingRatings = playerService.calculateHittingRatings(player, player.potentialOverallRating)
        player.potentialPitchRatings = playerService.calculatePitchRatings(player, player.potentialOverallRating)

        return playerService.put(player)

    }

    afterEach(() => {

        schemaService.close()

    })

})
