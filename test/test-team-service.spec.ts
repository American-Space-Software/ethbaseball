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
import { GameRepository } from "../src/repository/game-repository.js"
import { UserRepository } from "../src/repository/user-repository.js"
import { Team, Player, League, Season, PlayerLeagueSeason, TeamLeagueSeason, User } from "../src/repository/dtos.js"
import { DEFAULT_MAX_PITCH_COUNT, DEFAULT_ROSTER_CONSTRAINTS, PersonalityType, GLICKO_SETTINGS } from "../src/service/enums.js"
import { Handedness, PitchType, Position } from "baseball-sim-engine"
import { v4 as uuidv4 } from "uuid"

const TEST_CONTRACT_SALARY = "1000000000000000000"
const TEST_GAMES = 6

describe("TeamService", () => {
    let seasonIndex = 0
    let teamService:TeamService
    let playerService:PlayerService
    let leagueService:LeagueService
    let playerLeagueSeasonService:PlayerLeagueSeasonService
    let schemaService:SchemaService
    let seasonService:SeasonService
    let teamLeagueSeasonService:TeamLeagueSeasonService
    let financeService:FinanceService
    let statService:StatService
    let gameRepository:GameRepository
    let userRepository:UserRepository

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
        gameRepository = container.get("GameRepository")
        userRepository = container.get("UserRepository")
    })

    it("should transfer a player from one team to another and preserve the signed contract", () => {
        let league = createTestLeague()
        let fromTeam = createTestTeam("From Team")
        let toTeam = createTestTeam("To Team")
        let player = createTestPlayer()
        let season = createTestSeason()
        let originalPls = createTestPlayerLeagueSeason(player, fromTeam, league, season)
        createTestTeamLeagueSeason(fromTeam, league, season)
        createTestTeamLeagueSeason(toTeam, league, season)
        let originalContract = playerService.get(player._id).contract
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
        assert.deepEqual(currentPls.contractYear, originalPls.contractYear)
        assert.equal(currentPls.askingPrice, null)
        assert.deepEqual(playerService.get(player._id).contract, originalContract)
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
        assert.throws(() => teamService.transferPlayerToTeam(player, wrongFromTeam, toTeam, season, "tx-wrong-team"), /Player is not currently on this team./)
        let currentPls = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        assert.ok(currentPls)
        assert.equal(currentPls._id, originalPls._id)
        assert.equal(currentPls.teamId, fromTeam._id)
        assert.equal(currentPls.endDate, originalPls.endDate)
    })

    it("should not transfer a player to a full roster", () => {
        let league = createTestLeague()
        let season = createTestSeason()
        let fromTeam = createTestTeam("From Team")
        let toTeam = createTestTeam("Full Team")
        createTestTeamLeagueSeason(fromTeam, league, season)
        createTestTeamLeagueSeason(toTeam, league, season)
        let player = createTestPlayer()
        let original = createTestPlayerLeagueSeason(player, fromTeam, league, season)
        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize; i++) {
            createTestPlayerLeagueSeason(createTestPlayer(), toTeam, league, season)
        }
        assert.throws(() => teamService.transferPlayerToTeam(player, fromTeam, toTeam, season, uuidv4()), /Team roster is full./)
        assert.equal(playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)._id, original._id)
    })

    it("should acquire an existing scheduled franchise and preserve its roster and finances", () => {
        let league = createTestLeague()
        let season = createTestSeason()
        let team = createTestTeam("Existing Franchise")
        let opponent = createTestTeam("Opponent")
        let tls = createTestTeamLeagueSeason(team, league, season)
        createTestTeamLeagueSeason(opponent, league, season)
        let player = createTestPlayer()
        let original = createTestPlayerLeagueSeason(player, team, league, season)
        let user:User = userRepository.put({
            _id: uuidv4(), address: null, discordId: null,
            discordAccessToken: null, discordRefreshToken: null,
            discordProfile: { global_name: "New Owner" }, lastUpdated: null, dateCreated: null
        })
        // This test isolates acquisition from the already-tested schedule generator.
        // Persist a scheduled game association so the franchise is eligible.
        let game = gameRepository.put({
            _id: uuidv4(),
            away: null,
            home: null,
            count: null,
            score: null,
            halfInnings: null,
            playIndex: 0,
            pitchEnvironmentTarget: null,
            summary: null,
            currentInning: null,
            isStarted: false,
            isTopInning: null,
            isComplete: false,
            isFinished: false,
            seasonId: season._id,
            leagueId: league._id,
            stadiumId: null,
            winningPitcherId: null,
            losingPitcherId: null,
            winningTeamId: null,
            losingTeamId: null,
            currentSimDate: null,
            startDate: season.startDate,
            gameDate: season.startDate.slice(0, 10),
            substitutions: null,
            useDH: false,
            lastUpdated: null,
            dateCreated: null
        })
        schemaService.getDatabase().prepare("INSERT INTO game_team (gameId, teamId, createdAt, updatedAt) VALUES (?, ?, ?, ?)").run(game._id, team._id, season.startDate, season.startDate)
        let count = teamService.count()
        let acquired = teamService.createForUser(user, league, season)
        assert.equal(acquired.team._id, team._id)
        assert.equal(acquired.team.userId, user._id)
        assert.equal(acquired.team.name, team.name)
        assert.equal(acquired.tls._id, tls._id)
        assert.deepEqual(acquired.tls.financeSeason, tls.financeSeason)
        assert.equal(teamService.count(), count)
        let current = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        assert.equal(current.teamId, team._id)
        assert.equal(current.userId, user._id)
        assert.deepEqual(current.contractYear, original.contractYear)
    })

    it("includes every league team in standings before any games are played", () => {
        let league = createTestLeague()
        let season = createTestSeason()
        let ai = createTestTeam("AI Team")
        let human = createTestTeam("Human Team")
        let user = userRepository.put({
            _id: uuidv4(),
            discordId: null,
            discordAccessToken: null,
            discordRefreshToken: null,
            discordProfile: null,
            address: null,
            dateCreated: null,
            lastUpdated: null
        })
        human.userId = user._id
        teamService.put(human)
        createTestTeamLeagueSeason(ai, league, season)
        createTestTeamLeagueSeason(human, league, season)
        let otherLeague = createTestLeague(2)
        let other = createTestTeam("Other League")
        createTestTeamLeagueSeason(other, otherLeague, season)

        let teams = teamLeagueSeasonService.listByLeagueAndSeason(league, season)
        assert.deepEqual(new Set(teams.map(tls => tls.teamId)), new Set([ai._id, human._id]))
        assert.deepEqual(teamLeagueSeasonService.listUserTeamsByLeagueAndSeason(league, season).map(tls => tls.teamId), [human._id])

        let standings = teamService.getStandingsViewModel(new Date(season.startDate), [season], [league, otherLeague], league, season)
        assert.deepEqual(new Set(standings.leagueVm.viewModels.map(vm => vm._id)), new Set([ai._id, human._id]))
        assert.ok(!("nonQualifyingViewModels" in standings.leagueVm))
        assert.ok(!("minimumCompletedGamesForStandings" in standings))
    })

    it("orders all teams by their standings rank without ownership or lineup eligibility requirements", () => {
        let league = createTestLeague()
        let season = createTestSeason()
        let first = createTestTeam("First Place AI")
        let second = createTestTeam("Second Place AI")
        let firstTLS = createTestTeamLeagueSeason(first, league, season)
        let secondTLS = createTestTeamLeagueSeason(second, league, season)
        firstTLS.overallRecord.rank = 1
        firstTLS.overallRecord.wins = 5
        firstTLS.overallRecord.losses = 0
        firstTLS.overallRecord.winPercent = 1
        secondTLS.overallRecord.rank = 2
        secondTLS.overallRecord.wins = 1
        secondTLS.overallRecord.losses = 4
        secondTLS.overallRecord.winPercent = .2
        secondTLS.longTermRating.rating = firstTLS.longTermRating.rating + 100
        teamLeagueSeasonService.put(firstTLS)
        teamLeagueSeasonService.put(secondTLS)

        let standings = teamService.getStandingsViewModel(new Date(season.endDate), [season], [league], league, season)
        assert.deepEqual(standings.leagueVm.viewModels.map(vm => vm._id), [first._id, second._id])
        assert.deepEqual(standings.leagueVm.viewModels.map(vm => vm.rank), [1, 2])
    })

    function createTestLeague(rank:number = 1): League {

        return leagueService.put({
            _id: uuidv4(),
            name: "Test League",
            rank: rank,
            baseDiamondReward: null,
            pitchEnvironmentTarget: null,
            lastUpdated: null,
            dateCreated: null
        })
    }

    function createTestSeason(): Season {

        return seasonService.put({
            _id: uuidv4(),
            startDate: new Date(2030, 0, ++seasonIndex).toISOString(),
            endDate: new Date(2030, 0, seasonIndex + TEST_GAMES - 1).toISOString(),
            isComplete: false,
            isInitialized: true,
            promotionRelegationLog: null,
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
            careerStats: null,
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

    function createTestPlayerLeagueSeason(player:Player, team:Team, league:League, season:Season): PlayerLeagueSeason {

        player.contract = {
            startDate: season.startDate.slice(0, 10),
            isRookie: false,
            years: [{
                startDate: season.startDate.slice(0, 10),
                endDate: season.endDate.slice(0, 10),
                complete: false,
                isArbitration: false,
                isPreArbitration: false,
                salary: TEST_CONTRACT_SALARY
            }]
        }
        playerService.put(player)

        return playerLeagueSeasonService.put({
            _id: uuidv4(),
            playerId: player._id,
            teamId: team?._id ?? null,
            leagueId: team ? league._id : null,
            seasonId: season._id,
            userId: team.userId,
            seasonIndex: 1,
            contractYear: player.contract.years[0],
            askingPrice: null,
            primaryPosition: player.primaryPosition,
            overallRating: player.overallRating,
            pitchRatings: player.pitchRatings,
            hittingRatings: player.hittingRatings,
            potentialOverallRating: player.potentialOverallRating,
            potentialPitchRatings: player.potentialPitchRatings,
            potentialHittingRatings: player.potentialHittingRatings,
            percentileRatings: null,
            age: player.age,
            startDate: new Date(season.startDate).toISOString(),
            endDate: null,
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

        let existing = teamLeagueSeasonService.getByTeamSeason(team, season)
        if (existing) return existing

        return teamLeagueSeasonService.put({
            _id: uuidv4(),
            teamId: team._id,
            leagueId: league._id,
            seasonId: season._id,
            cityId: null,
            stadiumId: null,
            logoId: null,
            financeSeason: financeService.getDefaultFinanceSeason(TEST_GAMES),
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

    afterEach(() => {
        schemaService.close()
    })

})
