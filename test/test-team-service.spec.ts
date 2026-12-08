import assert from "node:assert/strict"

import { getContainer } from "./inversify.config.js"

import { TeamService } from "../src/service/data/team-service.js"
import { PlayerService } from "../src/service/data/player-service.js"
import { LeagueService } from "../src/service/data/league-service.js"
import { SchemaService } from "../src/service/data/schema-service.js"
import { PlayerLeagueSeasonService } from "../src/service/data/player-league-season-service.js"
import { SeasonService } from "../src/service/data/season-service.js"
import { TeamLeagueSeasonService } from "../src/service/data/team-league-season-service.js"
import { FinanceService } from "../src/service/finance-service.js"
import { StatService } from "../src/service/stat-service.js"

import { Team, Player, League, Season, PlayerLeagueSeason, TeamLeagueSeason } from "../src/repository/dtos.js"
import { createPlayer } from "../src/repository/player-repository.js"

import { DEFAULT_MAX_PITCH_COUNT, PersonalityType, GLICKO_SETTINGS } from "../src/service/enums.js"
import { Handedness, PitchType, Position } from "baseball-sim-engine"

import { v4 as uuidv4 } from "uuid"

describe("TeamService", () => {

    let teamService:TeamService
    let playerService:PlayerService
    let leagueService:LeagueService
    let playerLeagueSeasonService:PlayerLeagueSeasonService
    let schemaService:SchemaService
    let seasonService:SeasonService
    let teamLeagueSeasonService:TeamLeagueSeasonService
    let financeService:FinanceService
    let statService:StatService

    beforeEach(async () => {

        let container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()

        teamService = container.get(TeamService)
        playerService = container.get(PlayerService)
        leagueService = container.get(LeagueService)
        playerLeagueSeasonService = container.get(PlayerLeagueSeasonService)
        seasonService = container.get(SeasonService)
        teamLeagueSeasonService = container.get(TeamLeagueSeasonService)
        financeService = container.get(FinanceService)
        statService = container.get(StatService)

    })

    it("should transfer a player from one team to another", () => {

        let league = createTestLeague()
        let fromTeam = createTestTeam("From Team")
        let toTeam = createTestTeam("To Team")
        let player = createTestPlayer()
        let season = createTestSeason()

        let originalPls = createTestPlayerLeagueSeason(player, fromTeam, league, season)

        createTestTeamLeagueSeason(fromTeam, league, season)
        createTestTeamLeagueSeason(toTeam, league, season)

        teamService.transferPlayerToTeam(player, fromTeam, toTeam, season, "tx-transfer-player-to-team-xyz")

        let endedPls = playerLeagueSeasonService.getById(originalPls._id)
        let currentPls = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        assert.ok(endedPls)
        assert.ok(currentPls)
        assert.equal(endedPls.teamId, fromTeam._id)
        assert.ok(endedPls.endDate)

        assert.notEqual(currentPls._id, originalPls._id)
        assert.equal(currentPls.teamId, toTeam._id)
        assert.equal(currentPls.leagueId, league._id)
        assert.equal(currentPls.playerId, player._id)
        assert.equal(currentPls.seasonIndex, originalPls.seasonIndex + 1)

    })

    it("should not transfer a player from the wrong team", () => {

        let league = createTestLeague()
        let fromTeam = createTestTeam("From Team")
        let wrongFromTeam = createTestTeam("Wrong From Team")
        let toTeam = createTestTeam("To Team")
        let player = createTestPlayer()
        let season = createTestSeason()

        let originalPls = createTestPlayerLeagueSeason(player, fromTeam, league, season)
        createTestTeamLeagueSeason(fromTeam, league, season)
        createTestTeamLeagueSeason(wrongFromTeam, league, season)
        createTestTeamLeagueSeason(toTeam, league, season)

        assert.throws(
            () => teamService.transferPlayerToTeam(player, wrongFromTeam, toTeam, season, "tx-transfer-player-to-team-wrong-from-xyz"),
            /Player is not currently on this team./
        )

        let currentPls = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        assert.ok(currentPls)
        assert.equal(currentPls._id, originalPls._id)
        assert.equal(currentPls.teamId, fromTeam._id)
        assert.equal(currentPls.endDate, originalPls.endDate)

    })

    function createTestLeague(): League {

        return leagueService.put({
            _id: uuidv4(),
            name: "Test League",
            rank: 1,
            baseDiamondReward: null,
            pitchEnvironmentTarget: null,
            lastUpdated: null,
            dateCreated: null
        })

    }

    function createTestSeason(): Season {

        return seasonService.put({
            _id: uuidv4(),
            startDate: "2026-01-01T00:00:00.000Z",
            endDate: null,
            isComplete: false,
            isInitialized: true,
            promotionRelegationLog: null,
            lastUpdated: null,
            dateCreated: null
        })

    }

    function createTestPlayerLeagueSeason(player:Player, team:Team, league:League, season:Season): PlayerLeagueSeason {

        return playerLeagueSeasonService.put({
            _id: uuidv4(),
            playerId: player._id,
            teamId: team._id,
            leagueId: league._id,
            seasonId: season._id,
            userId: null,
            seasonIndex: 1,
            primaryPosition: player.primaryPosition,
            overallRating: player.overallRating,
            pitchRatings: player.pitchRatings,
            hittingRatings: player.hittingRatings,
            potentialOverallRating: player.potentialOverallRating,
            potentialPitchRatings: player.potentialPitchRatings,
            potentialHittingRatings: player.potentialHittingRatings,
            percentileRatings: null,
            age: player.age,
            startDate: season.startDate,
            endDate: season.endDate,
            stats: {
                //@ts-ignore
                hitting: statService.mergeHitResultsToStatLine({}, {}),
                //@ts-ignore
                pitching: statService.mergePitchResultsToStatLine({}, {})
            },
            lastUpdated: null,
            dateCreated: null
        })

    }

    function createTestTeamLeagueSeason(team:Team, league:League, season:Season): TeamLeagueSeason {

        return teamLeagueSeasonService.put({
            _id: uuidv4(),
            teamId: team._id,
            leagueId: league._id,
            seasonId: season._id,
            cityId: null,
            stadiumId: null,
            logoId: null,
            financeSeason: financeService.getDefaultFinanceSeason(),
            longTermRating: team.longTermRating,
            seasonRating: team.seasonRating,
            overallRecord: {
                wins: 0,
                losses: 0,
                gamesBehind: 0,
                resultLast10: [],
                rank: 0,
                runsAgainst: 0,
                runsScored: 0,
                winPercent: 0
            },
            lineups: [{
                order: [{},{},{},{},{},{},{},{},{ position: Position.PITCHER }],
                rotation: [{},{},{},{},{}],
                availablePitchers: [],
                availableHitters: [],
                valid: false
            }],
            hasValidLineup: false,
            fanInterestShortTerm: .5,
            fanInterestLongTerm: .5,
            lastUpdated: null,
            dateCreated: null
        })

    }

    function createTestTeam(name:string): Team {

        return teamService.put({
            _id: uuidv4(),
            name: name,
            abbrev: null,
            mintKey: null,
            userId: null,
            longTermRating: { rating: 1500, ratingDeviation: GLICKO_SETTINGS.rd, volatility: GLICKO_SETTINGS.vol },
            seasonRating: { rating: 1500, ratingDeviation: GLICKO_SETTINGS.rd, volatility: GLICKO_SETTINGS.vol },
            developmentStrategy: { budgetPercent: 50 },
            colors: { color1: "#000000", color2: "#ffffff" },
            lastGamePlayed: null,
            lastUpdated: null,
            dateCreated: null
        })

    }

    function createTestPlayer(): Player {

        let player = createPlayer({
            _id: uuidv4(),
            transactionHash: null,
            firstName: "Bob",
            lastName: "Smith",
            zodiacSign: "ZOD",
            age: 18,
            stamina: 1,
            maxPitchCount: DEFAULT_MAX_PITCH_COUNT,
            primaryPosition: Position.CATCHER,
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
            careerStats: null,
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
            dateCreated: null
        })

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
