import assert from "node:assert/strict"
import { Season, Universe, League, TeamLeagueSeason, PlayerLeagueSeason, Player, Team } from "../src/repository/dtos.js"

import { getContainer } from "./inversify.config.js"
import { SchemaService } from "../src/service/data/schema-service.js"
import { LadderService } from "../src/service/ladder-service.js"
import { UniverseService } from "../src/service/universe-service.js"
import { SeasonService } from "../src/service/data/season-service.js"
import { LeagueService } from "../src/service/data/league-service.js"
import { TeamLeagueSeasonService } from "../src/service/data/team-league-season-service.js"
import { PlayerLeagueSeasonService } from "../src/service/data/player-league-season-service.js"
import { v4 as uuidv4 } from "uuid"
import dayjs from "dayjs"
import { ContractType, DEFAULT_MAX_PITCH_COUNT } from "../src/service/enums.js"
import { PitchingRoleType, Position } from "baseball-sim-engine"
import { TeamService } from "../src/service/data/team-service.js"
import { OffchainEventService } from "../src/service/data/offchain-event-service.js"
import { ethers } from "ethers"

describe("LadderService", () => {

    let service: LadderService
    let universeService: UniverseService
    let seasonService: SeasonService
    let leagueService: LeagueService
    let teamLeagueSeasonService: TeamLeagueSeasonService
    let playerLeagueSeasonService: PlayerLeagueSeasonService
    let schemaService: SchemaService

    let teamService:TeamService
    let offchainEventService:OffchainEventService
    let universe: Universe
    let season: Season
    let nextSeason: Season
    let leagues: League[]
    let seasonsBeforeFinish: Season[]

    let originalTls: TeamLeagueSeason[]
    let originalPls: PlayerLeagueSeason[]
    let topTls: TeamLeagueSeason[]
    let middleTls: TeamLeagueSeason[]
    let bottomTls: TeamLeagueSeason[]

    before("Before", async () => {

        let container = getContainer()

        schemaService = container.get(SchemaService)
        await schemaService.load()

        service = container.get(LadderService)
        universeService = container.get(UniverseService)
        seasonService = container.get(SeasonService)
        leagueService = container.get(LeagueService)
        teamLeagueSeasonService = container.get(TeamLeagueSeasonService)
        playerLeagueSeasonService = container.get(PlayerLeagueSeasonService)
        teamService = container.get(TeamService)
        offchainEventService = container.get(OffchainEventService)
        


        universe = {
            _id: uuidv4(),
            name: "Ethereum Baseball League",
            symbol: "EBL",
            diamondAddress: "abc",
            adminAddress: "blah",
            minterAddress: "blah",
            currentDate: dayjs("2021-01-01").toISOString(),
            ipfsCid: null,
            descriptionMarkdown: null,
            coverImageId: null,
            dateCreated: null,
            lastUpdated: null
        }

        universe = universeService.put(universe)
        universeService.setupCities()

        season = {
            _id: uuidv4(),
            startDate: universe.currentDate,
            endDate: dayjs(universe.currentDate).add(161, "day").toISOString(),
            isComplete: false,
            isInitialized: false,
            promotionRelegationLog: null,
            dateCreated: null,
            lastUpdated: null
        }

        season = seasonService.put(season)

        universeService.runLeagueGenerator(universe, season, 1, "Apex League", 8)
        universeService.runLeagueGenerator(universe, season, 2, "The Second League", 8)
        universeService.runLeagueGenerator(universe, season, 3, "The Third League", 8)

        leagues = [
            leagueService.getByRank(1),
            leagueService.getByRank(2),
            leagueService.getByRank(3)
        ]

        originalTls = teamLeagueSeasonService.listBySeason(season)

        topTls = setLeagueTeamRanks(leagues[0], season, originalTls)
        middleTls = setLeagueTeamRanks(leagues[1], season, originalTls)
        bottomTls = setLeagueTeamRanks(leagues[2], season, originalTls)

        originalTls = teamLeagueSeasonService.listBySeason(season)
        originalPls = playerLeagueSeasonService.getMostRecentBySeason(season)

    })

    // it("should generate a schedule", async () => {

    //     originalPls = playerLeagueSeasonService.getMostRecentBySeason(season)

    //     let originalPlsIds = playerLeagueSeasonService.getMostRecentIdsBySeason(season)

    //     assert.equal(leagues.length, 3)
    //     assert.equal(originalTls.length, 24)
    //     assert.equal(topTls.length, 8)
    //     assert.equal(middleTls.length, 8)
    //     assert.equal(bottomTls.length, 8)
    //     assert.equal(originalPls.length, 312)
    //     assert.equal(originalPlsIds.length, originalPls.length)

    // })

    it("should build promotion and relegation structure", () => {

        let result = service.buildNextSeasonLeagueStructure(season, leagues, 3)

        let topLeagueInfo = result.structure.find(leagueInfo => leagueInfo.league._id == leagues[0]._id)
        let middleLeagueInfo = result.structure.find(leagueInfo => leagueInfo.league._id == leagues[1]._id)
        let bottomLeagueInfo = result.structure.find(leagueInfo => leagueInfo.league._id == leagues[2]._id)

        assert.ok(topLeagueInfo)
        assert.ok(middleLeagueInfo)
        assert.ok(bottomLeagueInfo)

        assert.equal(topLeagueInfo.teamInfo.length, 8)
        assert.equal(middleLeagueInfo.teamInfo.length, 8)
        assert.equal(bottomLeagueInfo.teamInfo.length, 8)

        let promotedToTop = result.promotionRelegationLog.filter(log => log.rank == leagues[0].rank && log.previousRank == leagues[1].rank)
        let relegatedFromTop = result.promotionRelegationLog.filter(log => log.rank == leagues[1].rank && log.previousRank == leagues[0].rank)
        let promotedToMiddle = result.promotionRelegationLog.filter(log => log.rank == leagues[1].rank && log.previousRank == leagues[2].rank)
        let relegatedFromMiddle = result.promotionRelegationLog.filter(log => log.rank == leagues[2].rank && log.previousRank == leagues[1].rank)

        assert.equal(promotedToTop.length, 3)
        assert.equal(relegatedFromTop.length, 3)
        assert.equal(promotedToMiddle.length, 3)
        assert.equal(relegatedFromMiddle.length, 3)

        for (let log of promotedToTop) {
            assert.ok(topLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
        }

        for (let log of relegatedFromTop) {
            assert.ok(middleLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
            assert.ok(!topLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
        }

        for (let log of promotedToMiddle) {
            assert.ok(middleLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
            assert.ok(!bottomLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
        }

        for (let log of relegatedFromMiddle) {
            assert.ok(bottomLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
            assert.ok(!middleLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
        }

    })

    it("should return the same structure for a single league", () => {

        let result = service.buildNextSeasonLeagueStructure(season, [leagues[0]], 3)

        assert.equal(result.structure.length, 1)
        assert.equal(result.promotionRelegationLog.length, 0)

        let topLeagueInfo = result.structure[0]

        assert.equal(topLeagueInfo.league._id, leagues[0]._id)
        assert.equal(topLeagueInfo.teamInfo.length, topTls.length)

        for (let tls of topTls) {
            assert.ok(topLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == tls.teamId))
        }

    })

    it("should build promotion and relegation structure for two leagues", () => {

        let result = service.buildNextSeasonLeagueStructure(season, [leagues[0], leagues[1]], 3)

        let topLeagueInfo = result.structure.find(leagueInfo => leagueInfo.league._id == leagues[0]._id)
        let middleLeagueInfo = result.structure.find(leagueInfo => leagueInfo.league._id == leagues[1]._id)

        assert.ok(topLeagueInfo)
        assert.ok(middleLeagueInfo)

        assert.equal(topLeagueInfo.teamInfo.length, topTls.length)
        assert.equal(middleLeagueInfo.teamInfo.length, middleTls.length)

        let promotedToTop = result.promotionRelegationLog.filter(log => log.rank == leagues[0].rank && log.previousRank == leagues[1].rank)
        let relegatedFromTop = result.promotionRelegationLog.filter(log => log.rank == leagues[1].rank && log.previousRank == leagues[0].rank)

        assert.equal(promotedToTop.length, 3)
        assert.equal(relegatedFromTop.length, 3)

        for (let log of promotedToTop) {
            assert.ok(topLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
            assert.ok(!middleLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
        }

        for (let log of relegatedFromTop) {
            assert.ok(middleLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
            assert.ok(!topLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == log._id))
        }

    })

    it("should reject non-contiguous league ranks when building promotion and relegation structure", () => {

        let badLeagues = [
            leagues[0],
            {
                ...leagues[0],
                _id: uuidv4(),
                rank: leagues[0].rank + 2,
                name: "Bad League"
            }
        ]

        assert.throws(
            () => service.buildNextSeasonLeagueStructure(season, badLeagues, 3),
            /League ranks must be contiguous/
        )

    })

    it("should finish a season and only reward qualifying teams", () => {

        seasonsBeforeFinish = seasonService.list(1000, 0)

        let qualifyingTls = topTls[0]
        let notEnoughGamesTls = topTls[1]
        let invalidLineupTls = topTls[2]

        let league = leagues.find(l => l._id == qualifyingTls.leagueId)

        qualifyingTls.hasValidLineup = true
        notEnoughGamesTls.hasValidLineup = true
        invalidLineupTls.hasValidLineup = false

        qualifyingTls.overallRecord.wins = 100
        notEnoughGamesTls.overallRecord.wins = 100
        invalidLineupTls.overallRecord.wins = 100







        teamLeagueSeasonService.put(qualifyingTls)
        teamLeagueSeasonService.put(notEnoughGamesTls)
        teamLeagueSeasonService.put(invalidLineupTls)

        let qualifyingTeam = makeTeamUserOwned(qualifyingTls.teamId)
        let notEnoughGamesTeam = makeTeamUserOwned(notEnoughGamesTls.teamId)
        let invalidLineupTeam = makeTeamUserOwned(invalidLineupTls.teamId)

        createCompletedGamesForTeam(qualifyingTls.teamId, league._id, season._id, 130)
        createCompletedGamesForTeam(notEnoughGamesTls.teamId, league._id, season._id, 129)
        createCompletedGamesForTeam(invalidLineupTls.teamId, league._id, season._id, 130)

        let qualifyingTeamsBeforeFinish = teamLeagueSeasonService.listQualifyingTeamsByLeagueAndSeason(
            league,
            season,
            new Date(season.endDate)
        )

        let qualifyingTeamIdsBeforeFinish = qualifyingTeamsBeforeFinish.map(tls => tls.teamId)

        assert.ok(qualifyingTeamIdsBeforeFinish.includes(qualifyingTls.teamId))
        assert.ok(!qualifyingTeamIdsBeforeFinish.includes(notEnoughGamesTls.teamId))
        assert.ok(!qualifyingTeamIdsBeforeFinish.includes(invalidLineupTls.teamId))

        service.finishSeason(season, leagues)

        let updatedSeason = seasonService.get(season._id)

        assert.equal(updatedSeason.isComplete, true)

        let qualifyingEvents = offchainEventService.getByTeamId(qualifyingTeam._id)
        let notEnoughGamesEvents = offchainEventService.getByTeamId(notEnoughGamesTeam._id)
        let invalidLineupEvents = offchainEventService.getByTeamId(invalidLineupTeam._id)

        let qualifyingSeasonRewards = qualifyingEvents.filter(e =>
            e.contractType == ContractType.DIAMONDS &&
            e.toTeamId == qualifyingTeam._id &&
            e.source?.type == "reward" &&
            e.source?.rewardType == "season"
        )

        let notEnoughGamesSeasonRewards = notEnoughGamesEvents.filter(e =>
            e.contractType == ContractType.DIAMONDS &&
            e.toTeamId == notEnoughGamesTeam._id &&
            e.source?.type == "reward" &&
            e.source?.rewardType == "season"
        )

        let invalidLineupSeasonRewards = invalidLineupEvents.filter(e =>
            e.contractType == ContractType.DIAMONDS &&
            e.toTeamId == invalidLineupTeam._id &&
            e.source?.type == "reward" &&
            e.source?.rewardType == "season"
        )

        let expectedReward = (BigInt(league.baseDiamondReward) * BigInt(qualifyingTls.overallRecord.wins)) / 2n

        assert.equal(qualifyingSeasonRewards.length, 1)
        assert.equal(qualifyingSeasonRewards[0].amount, expectedReward.toString())

        assert.equal(notEnoughGamesSeasonRewards.length, 0)
        assert.equal(invalidLineupSeasonRewards.length, 0)

    })

    it("should create the next season when finishing a season", () => {

        let seasonsAfter = seasonService.list(1000, 0)
        let newSeasons = seasonsAfter.filter(afterSeason => !seasonsBeforeFinish.some(beforeSeason => beforeSeason._id == afterSeason._id))

        assert.equal(newSeasons.length, 1)

        nextSeason = newSeasons[0]

        assert.ok(nextSeason)
        assert.equal(nextSeason.isComplete, false)
        assert.equal(nextSeason.isInitialized, true)
        assert.equal(dayjs(nextSeason.startDate).format("YYYY-MM-DD"), dayjs(season.endDate).add(1, "day").format("YYYY-MM-DD"))

    })

    it("should create new TLS and PLS records with correct player ages when finishing a season", () => {

        let nextTls = teamLeagueSeasonService.listBySeason(nextSeason)
        let nextPls = playerLeagueSeasonService.getMostRecentBySeason(nextSeason)

        assert.equal(nextTls.length, originalTls.length)
        assert.equal(nextPls.length, originalPls.length)

        let originalTeamIds = originalTls.map(tls => tls.teamId).sort()
        let nextTeamIds = nextTls.map(tls => tls.teamId).sort()

        assert.deepEqual(nextTeamIds, originalTeamIds)

        let originalPlayerIds = originalPls.map(pls => pls.playerId).sort()
        let nextPlayerIds = nextPls.map(pls => pls.playerId).sort()

        assert.deepEqual(nextPlayerIds, originalPlayerIds)

        for (let oldPls of originalPls) {
            let newPls = nextPls.find(pls => pls.playerId == oldPls.playerId)

            assert.ok(newPls)
            assert.equal(newPls.seasonId, nextSeason._id)
            assert.equal(newPls.playerId, oldPls.playerId)
            assert.equal(newPls.teamId, oldPls.teamId)
            assert.equal(newPls.userId, oldPls.userId)
            assert.equal(newPls.primaryPosition, oldPls.primaryPosition)
            assert.equal(newPls.age, oldPls.age + 1)
            assert.equal(newPls.seasonIndex, 1)
        }

    })

    it("should include every team exactly once in the next season structure", () => {

        let result = service.buildNextSeasonLeagueStructure(season, leagues, 3)

        let originalTeamIds = originalTls.map(tls => tls.teamId).sort()
        let resultTeamIds = result.structure
            .flatMap(leagueInfo => leagueInfo.teamInfo.map(teamInfo => teamInfo.teamId))
            .sort()

        assert.equal(resultTeamIds.length, originalTeamIds.length)
        assert.deepEqual(resultTeamIds, originalTeamIds)

    })

    it("should not move any team more than one league during promotion and relegation", () => {

        let result = service.buildNextSeasonLeagueStructure(season, leagues, 3)

        for (let leagueInfo of result.structure) {
            for (let teamInfo of leagueInfo.teamInfo) {
                assert.ok(Math.abs(leagueInfo.league.rank - teamInfo.previousRank) <= 1)
            }
        }

    })

    it("should relegate bottom teams only one league", () => {

        let result = service.buildNextSeasonLeagueStructure(season, leagues, 3)

        let middleLeagueInfo = result.structure.find(leagueInfo => leagueInfo.league._id == leagues[1]._id)
        let bottomLeagueInfo = result.structure.find(leagueInfo => leagueInfo.league._id == leagues[2]._id)

        assert.ok(middleLeagueInfo)
        assert.ok(bottomLeagueInfo)

        let bottomTopLeagueTeams = [...topTls]
            .sort((a, b) => a.overallRecord.rank - b.overallRecord.rank)
            .slice(-3)

        let bottomMiddleLeagueTeams = [...middleTls]
            .sort((a, b) => a.overallRecord.rank - b.overallRecord.rank)
            .slice(-3)

        for (let tls of bottomTopLeagueTeams) {
            assert.ok(middleLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == tls.teamId))
            assert.ok(!bottomLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == tls.teamId))
        }

        for (let tls of bottomMiddleLeagueTeams) {
            assert.ok(bottomLeagueInfo.teamInfo.some(teamInfo => teamInfo.teamId == tls.teamId))
        }

    })



    it("should reduce starter stamina based on pitches thrown", () => {

        let player = {} as Player

        player._id = uuidv4()
        player.primaryPosition = Position.PITCHER
        player.stamina = 1
        player.maxPitchCount = DEFAULT_MAX_PITCH_COUNT

        let game:any = {
            home: {
                _id: "home-team",
                availablePitchers: []
            },
            away: {
                _id: "away-team",
                availablePitchers: []
            }
        }

        let gamePlayer:any = {
            _id: player._id,
            teamId: "home-team",
            pitchResult: {
                pitches: 30
            }
        }

        service.adjustPitcherStamina(game, gamePlayer, player)

        assert.equal(player.stamina, 0.7)
        assert.equal(player.maxPitchCount, DEFAULT_MAX_PITCH_COUNT)

    })
    
    it("should recover starter stamina by twenty percent when they do not pitch", () => {

        let player = {} as Player

        player._id = uuidv4()
        player.primaryPosition = Position.PITCHER
        player.stamina = 0.5
        player.maxPitchCount = DEFAULT_MAX_PITCH_COUNT

        let game:any = {
            home: {
                _id: "home-team",
                availablePitchers: []
            },
            away: {
                _id: "away-team",
                availablePitchers: []
            }
        }

        let gamePlayer:any = {
            _id: player._id,
            teamId: "home-team",
            pitchResult: {
                pitches: 0
            }
        }

        service.adjustPitcherStamina(game, gamePlayer, player)

        assert.equal(player.stamina, 0.7)
        assert.equal(player.maxPitchCount, DEFAULT_MAX_PITCH_COUNT)

    })

    it("should recover reliever stamina by thirty-three percent when they do not pitch", () => {

        let player = {} as Player

        player._id = uuidv4()
        player.primaryPosition = Position.PITCHER
        player.stamina = 0.5
        player.maxPitchCount = 30

        let game:any = {
            home: {
                _id: "home-team",
                availablePitchers: [
                    {
                        playerId: player._id,
                        role: PitchingRoleType.CLOSER,
                        priority: 1
                    }
                ]
            },
            away: {
                _id: "away-team",
                availablePitchers: []
            }
        }

        let gamePlayer:any = {
            _id: player._id,
            teamId: "home-team",
            pitchResult: {
                pitches: 0
            }
        }

        service.adjustPitcherStamina(game, gamePlayer, player)

        assert.equal(player.stamina, 0.83)
        assert.equal(player.maxPitchCount, 30)

    })

    it("should stretch out a starter by ten pitches when they throw their current max", () => {

        let player = {} as Player

        player._id = uuidv4()
        player.primaryPosition = Position.PITCHER
        player.stamina = 1
        player.maxPitchCount = 30

        let game:any = {
            home: {
                _id: "home-team",
                availablePitchers: []
            },
            away: {
                _id: "away-team",
                availablePitchers: []
            }
        }

        let gamePlayer:any = {
            _id: player._id,
            teamId: "home-team",
            pitchResult: {
                pitches: 30
            }
        }

        service.adjustPitcherStamina(game, gamePlayer, player)

        assert.equal(player.stamina, 0)
        assert.equal(player.maxPitchCount, 40)

    })

    it("should stretch out a mop-up reliever by ten pitches when they throw their current max", () => {

        let player = {} as Player

        player._id = uuidv4()
        player.primaryPosition = Position.PITCHER
        player.stamina = 1
        player.maxPitchCount = 30

        let game:any = {
            home: {
                _id: "home-team",
                availablePitchers: [
                    {
                        playerId: player._id,
                        role: PitchingRoleType.MOP_UP,
                        priority: 1
                    }
                ]
            },
            away: {
                _id: "away-team",
                availablePitchers: []
            }
        }

        let gamePlayer:any = {
            _id: player._id,
            teamId: "home-team",
            pitchResult: {
                pitches: 30
            }
        }

        service.adjustPitcherStamina(game, gamePlayer, player)

        assert.equal(player.stamina, 0)
        assert.equal(player.maxPitchCount, 40)

    })

    it("should not stretch a closer beyond their bullpen max pitch count", () => {

        let player = {} as Player

        player._id = uuidv4()
        player.primaryPosition = Position.PITCHER
        player.stamina = 1
        player.maxPitchCount = 30

        let game:any = {
            home: {
                _id: "home-team",
                availablePitchers: [
                    {
                        playerId: player._id,
                        role: PitchingRoleType.CLOSER,
                        priority: 1
                    }
                ]
            },
            away: {
                _id: "away-team",
                availablePitchers: []
            }
        }

        let gamePlayer:any = {
            _id: player._id,
            teamId: "home-team",
            pitchResult: {
                pitches: 30
            }
        }

        service.adjustPitcherStamina(game, gamePlayer, player)

        assert.equal(player.stamina, 0)
        assert.equal(player.maxPitchCount, 30)

    })

    it("should give full hitter XP percent when hitter appears", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.CATCHER,
            maxPitchCount: DEFAULT_MAX_PITCH_COUNT
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 4 },
            pitchResult: { pitches: 0 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer)

        assert.equal(result, 100n)

    })

    it("should give half hitter XP percent when hitter does not appear", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.CATCHER,
            maxPitchCount: DEFAULT_MAX_PITCH_COUNT
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 0 },
            pitchResult: { pitches: 0 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer)

        assert.equal(result, 50n)

    })

    it("should give starter XP percent based on pitch usage", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.PITCHER,
            maxPitchCount: 100
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 0 },
            pitchResult: { pitches: 60 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer, PitchingRoleType.STARTER)

        assert.equal(result, 60n)

    })

    it("should cap starter XP percent at one hundred", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.PITCHER,
            maxPitchCount: 100
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 0 },
            pitchResult: { pitches: 115 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer, PitchingRoleType.STARTER)

        assert.equal(result, 100n)

    })

    it("should give no XP percent to idle starters", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.PITCHER,
            maxPitchCount: 100
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 0 },
            pitchResult: { pitches: 0 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer, PitchingRoleType.STARTER)

        assert.equal(result, 0n)

    })

    it("should give full reliever XP percent as twenty percent of starter XP", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.PITCHER,
            maxPitchCount: 30
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 0 },
            pitchResult: { pitches: 30 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer, PitchingRoleType.CLOSER)

        assert.equal(result, 20n)

    })

    it("should give partial reliever XP percent based on pitch usage", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.PITCHER,
            maxPitchCount: 30
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 0 },
            pitchResult: { pitches: 15 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer, PitchingRoleType.SETUP)

        assert.equal(result, 10n)

    })

    it("should give unused bullpen pitchers five percent XP", () => {

        let player = ({
            _id: uuidv4(),
            primaryPosition: Position.PITCHER,
            maxPitchCount: 30
        }) as Player

        let gamePlayer = {
            hitResult: { pa: 0 },
            pitchResult: { pitches: 0 }
        } as any

        let result = service.getGameExperiencePercent(player, gamePlayer, PitchingRoleType.MIDDLE)

        assert.equal(result, 5n)

    })


    
    function setLeagueTeamRanks(league: League, season: Season, tlssForSeason: TeamLeagueSeason[]): TeamLeagueSeason[] {

        let tlss = tlssForSeason.filter(tls => tls.leagueId == league._id)

        tlss = tlss.sort((a, b) => a.teamId.localeCompare(b.teamId))

        for (let i = 0; i < tlss.length; i++) {
            tlss[i].overallRecord.rank = i + 1


            teamLeagueSeasonService.put(tlss[i])
        }

        let refreshedTlss = teamLeagueSeasonService.listBySeason(season)

        return refreshedTlss
            .filter(tls => tls.leagueId == league._id)
            .sort((a, b) => a.overallRecord.rank - b.overallRecord.rank)

    }

    function makeTeamUserOwned(teamId: string): Team {

        let team = teamService.get(teamId)

        team.userId = uuidv4()

        teamService.put(team)

        return teamService.get(teamId)

    }

    function createCompletedGamesForTeam(teamId: string, leagueId: string, seasonId: string, count: number) {

        for (let i = 0; i < count; i++) {
            createCompletedGameForTeam(teamId, leagueId, seasonId)
        }

    }

    function createCompletedGameForTeam(teamId: string, leagueId: string, seasonId: string) {

        let database = schemaService.getDatabase()
        let gameId = uuidv4()
        let now = new Date().toISOString()

        schemaService.transaction(() => {

            database.prepare(`
                INSERT INTO game (
                    _id,
                    seasonId,
                    leagueId,
                    playIndex,
                    isComplete,
                    isFinished,
                    startDate,
                    dateCreated,
                    lastUpdated
                )
                VALUES (?, ?, ?, 0, 1, 1, ?, ?, ?)
            `).run(gameId, seasonId, leagueId, now, now, now)

            database.prepare(`
                INSERT INTO game_team (
                    gameId,
                    teamId,
                    createdAt,
                    updatedAt
                )
                VALUES (?, ?, ?, ?)
            `).run(gameId, teamId, now, now)

        })

    }

    after(() => {
        schemaService.close()
    })

})
