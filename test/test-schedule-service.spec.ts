import assert from "node:assert/strict"
import { ScheduleService } from "../src/service/schedule-service.js"
import type { GameService } from "../src/service/data/game-service.js"
import type { SchemaService } from "../src/service/data/schema-service.js"
import type { Game, League, Season, Team, TeamLeagueSeason } from "../src/repository/dtos.js"

describe("ScheduleService", () => {

    let service: ScheduleService
    let games: Game[]
    let existingIds: string[]
    let failAt: number | undefined

    const league = { _id: "league-1" } as League
    const season = { _id: "season-1", startDate: "2027-01-01", endDate: "2027-06-11" } as Season

    function createTeams(count: number): Team[] {
        return Array.from({ length: count }, (_, index) => ({
            _id: "team-" + (index + 1)
        } as Team))
    }

    function createTeamLeagueSeasons(count: number): TeamLeagueSeason[] {
        return createTeams(count).map(team => ({
            teamId: team._id,
            team: team,
            leagueId: league._id,
            seasonId: season._id
        } as TeamLeagueSeason))
    }

    beforeEach(() => {
        games = []
        existingIds = []
        failAt = undefined

        const gameService = {
            getIdsByLeagueAndSeason: () => existingIds.concat(games.map(game => game._id)),
            scheduleGame: (command: { awayTLS: TeamLeagueSeason, homeTLS: TeamLeagueSeason, startDate: Date, season: Season, league: League }) => {
                if (games.length == failAt) throw new Error("Game creation failed.")
                const game = {
                    _id: "game-" + (games.length + 1),
                    away: { _id: command.awayTLS.teamId },
                    home: { _id: command.homeTLS.teamId },
                    gameDate: command.startDate.toISOString().slice(0, 10),
                    seasonId: command.season._id,
                    leagueId: command.league._id
                } as Game
                games.push(game)
                return game
            }
        } as unknown as GameService

        const schemaService = {
            transaction: (callback: () => Game[]) => {
                const original = games.slice()
                try {
                    return callback()
                } catch (error) {
                    games = original
                    throw error
                }
            }
        } as unknown as SchemaService

        service = new ScheduleService(gameService, schemaService)
    })

    it("calculates schedule length for an even number of teams", () => {
        assert.equal(service.getScheduleLength(28), 162)
        assert.equal(service.getScheduleLength(4), 18)
        assert.equal(service.getScheduleLength(2), 6)
        assert.equal(service.getScheduleLength(4, 2), 12)
    })

    it("rejects invalid team counts and series lengths", () => {
        for (const count of [0, 1, 3, -2, 2.5]) {
            assert.throws(() => service.getScheduleLength(count), /Invalid number of teams/)
        }
        for (const length of [0, -1, 1.5]) {
            assert.throws(() => service.getScheduleLength(4, length), /Invalid series length/)
        }
    })

    it("creates 162 consecutive days and 2268 games for 28 teams", () => {
        const teams = createTeams(28)
        const details = service.generateSchedule(teams, new Date("2027-01-01T00:00:00Z"))
        const dates = Object.keys(details.schedule)
        const matchups = Object.values(details.schedule).flat()

        assert.equal(details.startDate, "2027-01-01")
        assert.equal(details.endDate, "2027-06-11")
        assert.equal(dates.length, 162)
        assert.equal(matchups.length, 2268)

        for (let index = 0; index < dates.length; index++) {
            const date = new Date("2027-01-01T00:00:00Z")
            date.setUTCDate(date.getUTCDate() + index)
            assert.equal(dates[index], date.toISOString().slice(0, 10))
            const dailyGames = details.schedule[dates[index]]
            assert.equal(dailyGames.length, 14)
            assert.equal(new Set(dailyGames.flatMap(game => [game.homeId, game.awayId])).size, 28)
        }

        for (const team of teams) {
            assert.equal(matchups.filter(game => game.homeId == team._id).length, 81)
            assert.equal(matchups.filter(game => game.awayId == team._id).length, 81)
            for (const opponent of teams.filter(other => other._id != team._id)) {
                assert.equal(matchups.filter(game => game.homeId == team._id && game.awayId == opponent._id).length, 3)
            }
        }
    })

    it("keeps three-game series together and reverses home and away", () => {
        const details = service.generateSchedule(createTeams(4), new Date("2027-01-01"))
        const days = Object.values(details.schedule)
        for (let index = 0; index < 9; index += 3) {
            assert.deepEqual(days[index], days[index + 1])
            assert.deepEqual(days[index], days[index + 2])
            assert.deepEqual(days[index + 9], days[index].map(game => ({
                homeId: game.awayId,
                awayId: game.homeId
            })))
        }
    })

    it("supports a two-team league", () => {
        const details = service.generateSchedule(createTeams(2), new Date("2027-01-01"))
        const matchups = Object.values(details.schedule).flat()
        assert.equal(matchups.length, 6)
        assert.equal(matchups.filter(game => game.homeId == "team-1").length, 3)
        assert.equal(matchups.filter(game => game.homeId == "team-2").length, 3)
        assert.equal(details.endDate, "2027-01-06")
    })

    it("does not mutate input teams or date and produces deterministic schedules", () => {
        const teams = createTeams(4)
        const original = teams.slice()
        const date = new Date("2027-03-10T00:00:00Z")
        const first = service.generateSchedule(teams, date)
        assert.deepEqual(teams, original)
        assert.equal(date.toISOString(), "2027-03-10T00:00:00.000Z")
        assert.deepEqual(service.generateSchedule(teams, date), first)
    })

    it("rejects duplicate teams and invalid dates", () => {
        const team = createTeams(1)[0]
        assert.throws(() => service.generateSchedule([team, team], new Date("2027-01-01")), /Duplicate teams/)
        assert.throws(() => service.generateSchedule(createTeams(2), new Date("invalid")), /Invalid schedule start date/)
    })

    it("creates every game through GameService", () => {
        const result = service.scheduleLeague(createTeamLeagueSeasons(4), league, season)
        assert.equal(result.length, 36)
        assert.deepEqual(result, games)
        assert.equal(result[0].gameDate, "2027-01-01")
        assert.equal(result[35].gameDate, "2027-01-18")
        assert.ok(result.every(game => game.seasonId == season._id && game.leagueId == league._id))
    })

    it("rejects a second schedule for the same league and season", () => {
        existingIds = ["existing"]
        assert.throws(() => service.scheduleLeague(createTeamLeagueSeasons(4), league, season), /Schedule already exists/)
        assert.equal(games.length, 0)
    })

    it("rejects schedules extending beyond the season", () => {
        assert.throws(() => service.scheduleLeague(createTeamLeagueSeasons(4), league, { ...season, endDate: "2027-01-17" }), /Schedule exceeds/)
        assert.equal(games.length, 0)
    })

    it("rejects teams belonging to a different league or season", () => {
        const tlss = createTeamLeagueSeasons(4)
        tlss[0].leagueId = "other-league"
        assert.throws(() => service.scheduleLeague(tlss, league, season), /does not match/)
        assert.equal(games.length, 0)
    })

    it("rolls back the schedule when game creation fails", () => {
        failAt = 3
        assert.throws(() => service.scheduleLeague(createTeamLeagueSeasons(4), league, season), /Game creation failed/)
        assert.equal(games.length, 0)
    })

})
