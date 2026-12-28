import { injectable } from "inversify"
import { SERIES_LENGTH } from "./enums.js"
import type { ScheduleDetails, Schedule, ScheduledGame } from "./enums.js"
import type { Game, League, Season, Team, TeamLeagueSeason } from "../repository/dtos.js"
import { GameService } from "./data/game-service.js"
import { SchemaService } from "./data/schema-service.js"

@injectable()
class ScheduleService {

    constructor(private gameService: GameService, private schemaService: SchemaService) {}

    getScheduleLength(teamCount: number, seriesLength: number = SERIES_LENGTH): number {

        if (!Number.isInteger(teamCount) || teamCount < 2 || teamCount % 2 != 0) {
            throw new Error("Invalid number of teams.")
        }

        if (!Number.isInteger(seriesLength) || seriesLength < 1) {
            throw new Error("Invalid series length.")
        }

        return (teamCount - 1) * 2 * seriesLength
    }

    generateSchedule(teams: Team[], date: Date): ScheduleDetails {

        const length = this.getScheduleLength(teams.length)

        if (new Set(teams.map(team => team._id)).size != teams.length) {
            throw new Error("Duplicate teams in schedule.")
        }

        if (Number.isNaN(date.getTime())) {
            throw new Error("Invalid schedule start date.")
        }

        const currentDate = new Date(date.getTime())
        const startDate = currentDate.toISOString().slice(0, 10)
        const matchupCount = teams.length / 2
        const homeTeams = teams.slice(0, matchupCount)
        const awayTeams = teams.slice(matchupCount)
        const seriesSchedule: ScheduledGame[][] = []

        for (let series = 0; series < teams.length - 1; series++) {

            const matchups: ScheduledGame[] = []

            for (let index = 0; index < matchupCount; index++) {
                matchups.push({
                    homeId: homeTeams[index]._id,
                    awayId: awayTeams[index]._id
                })
            }

            seriesSchedule.push(matchups)

            // Keep the first home team fixed and rotate the other teams.
            if (teams.length > 2) {
                awayTeams.unshift(homeTeams.splice(1, 1)[0])
                homeTeams.push(awayTeams.pop()!)
            }
        }

        const returnSeries = seriesSchedule.map(series => series.map(game => {
            return {
                homeId: game.awayId,
                awayId: game.homeId
            }
        }))

        const schedule: Schedule = {}
        let endDate = startDate

        for (const series of seriesSchedule.concat(returnSeries)) {
            for (let game = 0; game < SERIES_LENGTH; game++) {
                endDate = currentDate.toISOString().slice(0, 10)
                schedule[endDate] = series.map(matchup => {
                    return {
                        homeId: matchup.homeId,
                        awayId: matchup.awayId
                    }
                })
                currentDate.setUTCDate(currentDate.getUTCDate() + 1)
            }
        }

        if (Object.keys(schedule).length != length) {
            throw new Error("Invalid schedule length.")
        }

        return {
            startDate: startDate,
            endDate: endDate,
            schedule: schedule
        }
    }

    scheduleLeague(tlss: TeamLeagueSeason[], league: League, season: Season, scheduleStartDate:Date = new Date(season.startDate)): Game[] {

        const teams: Team[] = []
        const byTeamId = new Map<string, TeamLeagueSeason>()

        for (const tls of tlss) {
            if (tls.leagueId != league._id || tls.seasonId != season._id) {
                throw new Error("Team league season does not match the schedule.")
            }
            if (!tls.team || tls.team._id != tls.teamId) {
                throw new Error("Missing team association.")
            }
            teams.push(tls.team)
            byTeamId.set(tls.teamId, tls)
        }

        const details = this.generateSchedule(teams, scheduleStartDate)

        if (!season.endDate || details.endDate > season.endDate.slice(0, 10)) {
            throw new Error("Schedule exceeds season end date.")
        }

        return this.schemaService.transaction(() => {

            if (this.gameService.getIdsByLeagueAndSeason(league, season).length > 0) {
                throw new Error("Schedule already exists for this league and season.")
            }

            const games: Game[] = []

            for (const date of Object.keys(details.schedule)) {
                for (const matchup of details.schedule[date]) {
                    games.push(this.gameService.scheduleGame({
                        awayTLS: byTeamId.get(matchup.awayId)!,
                        homeTLS: byTeamId.get(matchup.homeId)!,
                        startDate: new Date(date + "T12:00:00.000Z"),
                        season: season,
                        league: league
                    }))
                }
            }

            return games
        })
    }

}

export {
    ScheduleService
}
