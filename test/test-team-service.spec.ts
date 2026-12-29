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
        originalPls.stats.hitting.hits = 5
        originalPls.seasonStats.hitting.hits = 12
        originalPls.stats.pitching.so = 3
        originalPls.seasonStats.pitching.so = 8
        player.overallRating += 1
        playerLeagueSeasonService.updateRatingHistory(originalPls, player, 2)
        playerService.put(player)
        playerLeagueSeasonService.put(originalPls)
        let originalContract = playerService.get(player._id).contract
        let transferDate = new Date(new Date(season.startDate).getTime() + 2 * 86400000)
        teamService.transferPlayerToTeam(player, fromTeam, toTeam, season, "tx-transfer-player-to-team-xyz", transferDate)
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
        assert.deepEqual(endedPls.ratingHistory, originalPls.ratingHistory)
        assert.deepEqual(currentPls.ratingHistory, playerLeagueSeasonService.createRatingHistory(player, 3))
        assert.equal(currentPls.overallRating, player.overallRating)
        assert.equal(playerLeagueSeasonService.getRatingsForSeasonDay(endedPls, 1).overallRating, player.overallRating - 1)
        assert.equal(playerLeagueSeasonService.getRatingsForSeasonDay(currentPls, 3).overallRating, player.overallRating)
        assert.deepEqual(endedPls.stats, originalPls.stats)
        assert.deepEqual(endedPls.seasonStats, originalPls.seasonStats)
        assert.deepEqual(currentPls.seasonStats, originalPls.seasonStats)
        assert.equal(currentPls.stats.hitting.hits, 0)
        assert.equal(currentPls.stats.pitching.so, 0)
        let vm = teamService.translatePLSToPlayerRowViewModel(player, currentPls, false)
        assert.deepEqual(vm.seasonStats, originalPls.seasonStats)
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
            seed: null,
            _id: uuidv4(),
            away: null,
            home: null,
            score: null,
            isStarted: false,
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

    it("should list all required roster spots for an empty roster", () => {

        let required = teamService.listRequiredRosterSpots([])

        assert.equal(required.length, 13 + DEFAULT_ROSTER_CONSTRAINTS.minPitchers)
        assert.equal(required.filter(p => p == Position.PITCHER).length, DEFAULT_ROSTER_CONSTRAINTS.minPitchers)
        assert.equal(required.filter(p => p == Position.CATCHER).length, 1)

        let infield = [Position.FIRST_BASE, Position.SECOND_BASE, Position.SHORTSTOP, Position.THIRD_BASE]
        let outfield = [Position.LEFT_FIELD, Position.RIGHT_FIELD, Position.CENTER_FIELD]

        assert.equal(required.filter(p => infield.includes(p)).length, 7)
        assert.equal(required.filter(p => outfield.includes(p)).length, 5)

        for (let position of [...infield, ...outfield]) {
            assert.ok(required.includes(position))
        }

    })

    it("should not require any additional positions on a complete roster", () => {

        let roster = createCompleteRoster()

        assert.deepEqual(teamService.listRequiredRosterSpots(roster), [])

    })

    it("should require a missing starting position even with enough infielders", () => {

        let roster = createCompleteRoster().filter(pls => pls.primaryPosition != Position.THIRD_BASE)
        roster.push(createRosterPlayer(Position.FIRST_BASE))

        assert.deepEqual(teamService.listRequiredRosterSpots(roster), [Position.THIRD_BASE])

    })

    it("should require missing pitchers without changing the roster", () => {

        let roster = createCompleteRoster()
        roster.pop()
        roster.pop()
        let original = [...roster]

        assert.deepEqual(teamService.listRequiredRosterSpots(roster), [Position.PITCHER, Position.PITCHER])
        assert.deepEqual(roster, original)

    })

    it("should identify missing bench players even when all starting positions are filled", () => {

        let roster = createCompleteRoster()
        roster.splice(roster.findIndex(pls => pls.primaryPosition == Position.FIRST_BASE), 1)
        roster.splice(roster.findIndex(pls => pls.primaryPosition == Position.LEFT_FIELD), 1)

        let required = teamService.listRequiredRosterSpots(roster)
        let infield = [Position.FIRST_BASE, Position.SECOND_BASE, Position.SHORTSTOP, Position.THIRD_BASE]
        let outfield = [Position.LEFT_FIELD, Position.RIGHT_FIELD, Position.CENTER_FIELD]

        assert.equal(required.length, 2)
        assert.equal(required.filter(p => infield.includes(p)).length, 1)
        assert.equal(required.filter(p => outfield.includes(p)).length, 1)

    })

    it("should return the weakest player at the requested position without sorting the roster", () => {

        let strongest = createRosterPlayer(Position.CATCHER, 80)
        let weakest = createRosterPlayer(Position.CATCHER, 50)
        let otherPosition = createRosterPlayer(Position.FIRST_BASE, 40)
        let roster = [strongest, otherPosition, weakest]

        assert.equal(teamService.getWeakestPlayer(roster, Position.CATCHER), weakest)
        assert.deepEqual(roster, [strongest, otherPosition, weakest])

    })

    it("should return undefined when no player occupies the requested position", () => {

        let roster = [createRosterPlayer(Position.CATCHER)]

        assert.equal(teamService.getWeakestPlayer(roster, Position.PITCHER), undefined)
        assert.equal(teamService.getWeakestPlayer([], Position.CATCHER), undefined)

    })

    it("should return the first player when positional ratings are tied", () => {

        let first = createRosterPlayer(Position.PITCHER, 60)
        let second = createRosterPlayer(Position.PITCHER, 60)

        assert.equal(teamService.getWeakestPlayer([first, second], Position.PITCHER), first)

    })

    it("should not remove a required starting player or minimum pitcher", () => {

        let roster = createCompleteRoster()
        let catcher = roster.find(pls => pls.primaryPosition == Position.CATCHER)!
        let pitcher = roster.find(pls => pls.primaryPosition == Position.PITCHER)!

        assert.equal(teamService.canRemovePlayer(roster, catcher), false)
        assert.equal(teamService.canRemovePlayer(roster, pitcher), false)

    })

    it("should not remove a bench player required to meet the roster minimum", () => {

        let roster = createCompleteRoster()
        let infielder = roster.find(pls => pls.primaryPosition == Position.FIRST_BASE)!
        let outfielder = roster.find(pls => pls.primaryPosition == Position.LEFT_FIELD)!

        assert.equal(teamService.canRemovePlayer(roster, infielder), false)
        assert.equal(teamService.canRemovePlayer(roster, outfielder), false)

    })

    it("should allow removal of a surplus player when the remaining roster meets all requirements", () => {

        let roster = createCompleteRoster()
        let outgoing = roster.find(pls => pls.primaryPosition == Position.CATCHER)!
        let replacement = createRosterPlayer(Position.CATCHER, 90)
        roster.push(replacement)

        assert.equal(teamService.canRemovePlayer(roster, outgoing), true)
        assert.equal(roster.includes(outgoing), true)
        assert.equal(roster.includes(replacement), true)

    })

    it("should not allow removal of a player who is not on the roster", () => {

        let roster = createCompleteRoster()
        let unrelatedPlayer = createRosterPlayer(Position.CATCHER)

        assert.equal(teamService.canRemovePlayer(roster, unrelatedPlayer), false)

    })

    it("should not allow removal if the remaining roster still has an unfilled required position", () => {

        let roster = createCompleteRoster().filter(pls => pls.primaryPosition != Position.CATCHER)
        let extra = createRosterPlayer(Position.PITCHER)
        roster.push(extra)

        assert.equal(teamService.canRemovePlayer(roster, extra), false)

    })

    it("should promote stronger hitters, assign every pitcher and avoid rewriting an unchanged lineup", () => {
        const league = createTestLeague()
        const season = createTestSeason()
        const team = createTestTeam("AI")
        const tls = createTestTeamLeagueSeason(team, league, season)
        const roster = createCompleteRoster().map(entry => {
            const player = createTestPlayer(entry.primaryPosition)
            const pls = createTestPlayerLeagueSeason(player, team, league, season)
            pls.player = player
            return pls
        })
        const firstBasemen = roster.filter(pls => pls.primaryPosition == Position.FIRST_BASE)
        firstBasemen[1].player.overallRating = 100
        const pitchers = roster.filter(pls => pls.primaryPosition == Position.PITCHER)
        pitchers[0].player.overallRating = 150
        assert.equal(teamService.optimizeLineup(team, tls, roster, new Date(season.startDate)), true)
        assert.equal(tls.hasValidLineup, true)
        const lineup = tls.lineups[0]
        assert.equal(lineup.order.find(slot => slot.position == Position.FIRST_BASE)?._id, firstBasemen[1].playerId)
        assert.ok(lineup.availableHitters.some(slot => slot._id == firstBasemen[0].playerId))
        assert.ok(lineup.rotation.some(slot => slot._id == pitchers[0].playerId))
        assert.equal(new Set([...lineup.rotation.map(slot => slot._id), ...lineup.availablePitchers.map(slot => slot.playerId)]).size, pitchers.length)
        assert.equal(teamService.optimizeLineup(team, tls, roster, new Date(season.startDate)), false)
    })

    function createRosterPlayer(position:Position, overallRating:number = 60): PlayerLeagueSeason {

        return {
            _id: uuidv4(),
            playerId: uuidv4(),
            primaryPosition: position,
            overallRating: overallRating
        } as PlayerLeagueSeason

    }

    function createCompleteRoster(): PlayerLeagueSeason[] {

        let positions = [
            Position.CATCHER,
            Position.FIRST_BASE,
            Position.FIRST_BASE,
            Position.SECOND_BASE,
            Position.SECOND_BASE,
            Position.SHORTSTOP,
            Position.SHORTSTOP,
            Position.THIRD_BASE,
            Position.LEFT_FIELD,
            Position.LEFT_FIELD,
            Position.RIGHT_FIELD,
            Position.RIGHT_FIELD,
            Position.CENTER_FIELD
        ]

        for (let i = 0; i < DEFAULT_ROSTER_CONSTRAINTS.minPitchers; i++) {
            positions.push(Position.PITCHER)
        }

        return positions.map(position => createRosterPlayer(position))

    }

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
            developmentStrategy: { budgetPercent: 25 },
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
            ratingHistory: playerLeagueSeasonService.createRatingHistory(player, 1),
            pitchRatings: player.pitchRatings,
            hittingRatings: player.hittingRatings,
            potentialOverallRating: player.potentialOverallRating,
            potentialPitchRatings: player.potentialPitchRatings,
            potentialHittingRatings: player.potentialHittingRatings,
            percentileRatings: null,
            age: player.age,
            startDate: new Date(season.startDate).toISOString(),
            endDate: null,
            seasonStats: {
                //@ts-ignore
                hitting: statService.mergeHitResultsToStatLine({}, {}),
                //@ts-ignore
                pitching: statService.mergePitchResultsToStatLine({}, {})
            },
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
