import { inject, injectable } from "inversify";

import { TeamLeagueSeasonRepository } from "../../repository/team-league-season-repository.js";
import { TeamLeagueSeason, PaginationOptions, Team, League, Season, Stadium, City, User } from "../../repository/dtos.js";
import { FinanceSeason, SeasonInfo, TeamSeasonId } from "../enums.js";
import { v4 as uuidv4 } from 'uuid';
import { Position } from 'baseball-sim-engine';
import { SeasonService } from "./season-service.js";

const MINIMUM_GAMES_TO_QUALIFY = 130

@injectable()
class TeamLeagueSeasonService {

    @inject("TeamLeagueSeasonRepository")
    private teamLeagueSeasonRepository:TeamLeagueSeasonRepository

    constructor(
        private seasonService:SeasonService
    ) {}

    initNew(team:Team, league:League, season:Season, city:City | undefined, stadium:Stadium | undefined, financeSeason:FinanceSeason) : TeamLeagueSeason {

        let tls:TeamLeagueSeason = {
            _id: uuidv4(),
            logoId: null,
            dateCreated: null,
            lastUpdated: null,
            teamId: team._id,
            team: team,
            leagueId: league._id!,
            league: league,
            seasonId: season._id!,
            season: season,
            cityId: city?._id ?? null,
            city: city,
            stadiumId: stadium?._id ?? null,
            stadium: stadium,
            financeSeason: financeSeason,
            fanInterestShortTerm: .5,
            fanInterestLongTerm: .5,
            lineups: [{
                order: [{},{},{},{},{},{},{},{},{ position: Position.PITCHER }],
                rotation: [
                    {},{},{},{},{}
                ],
                availablePitchers: [],
                availableHitters: []
            }],
            hasValidLineup: false,
            seasonRating: team.seasonRating,
            longTermRating: team.longTermRating,
            overallRecord: {
                wins: 0,
                losses: 0,
                gamesBehind: 0,
                resultLast10: [],
                rank: 0,
                runsAgainst: 0,
                runsScored: 0,
                winPercent: 0
            }
        }

        return tls

    }

    init(previous:TeamLeagueSeason, team:Team, financeSeason:FinanceSeason) : TeamLeagueSeason {

        let tls:TeamLeagueSeason = {
            _id: uuidv4(),
            logoId: null,
            dateCreated: null,
            lastUpdated: null,
            teamId: team._id,
            team: team,
            leagueId: previous.leagueId,
            league: previous.league,
            seasonId: previous.seasonId,
            season: previous.season,
            cityId: previous.cityId,
            city: previous.city,
            stadiumId: previous.stadiumId,
            stadium: previous.stadium,
            fanInterestShortTerm: .5,
            fanInterestLongTerm: previous.fanInterestLongTerm,
            lineups: previous.lineups,
            hasValidLineup: previous.hasValidLineup,
            seasonRating: previous.seasonRating,
            longTermRating: previous.longTermRating,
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
            financeSeason: financeSeason
        }

        return tls

    }

    get(team:Team, league:League, season:Season): TeamLeagueSeason | undefined {
        return this.teamLeagueSeasonRepository.get(team, league, season)
    }

    put(tls:TeamLeagueSeason): TeamLeagueSeason {

        if (tls.lineups![0].order[8].position != Position.PITCHER) {
            throw new Error("Invalid lineup")
        } else if (tls.lineups![0].order[8]._id != undefined) {
            throw new Error("Invalid lineup (pitcher)")
        }

        return this.teamLeagueSeasonRepository.put(tls)
    }

    listByLeagueAndSeason(league:League, season:Season, options?:PaginationOptions): TeamLeagueSeason[] {
        return this.teamLeagueSeasonRepository.listByLeagueAndSeason(league, season, options)
    }

    listBySeason(season:Season, options?:PaginationOptions): TeamLeagueSeason[] {
        return this.teamLeagueSeasonRepository.listBySeason(season, options)
    }

    getMostRecent(team:Team): TeamLeagueSeason | undefined {
        return this.teamLeagueSeasonRepository.getMostRecent(team)
    }

    getByTeamSeason(team:Team, season:Season): TeamLeagueSeason | undefined {
        return this.teamLeagueSeasonRepository.getByTeamSeason(team, season)
    }

    getByTeam(team:Team, options?:PaginationOptions): TeamLeagueSeason[] {
        return this.teamLeagueSeasonRepository.getByTeam(team, options)
    }

    listByUserAndSeason(user:User, season:Season, options?:PaginationOptions): TeamLeagueSeason[] {
        return this.teamLeagueSeasonRepository.listByUserAndSeason(user, season, options)
    }

    getByTeamSeasonId(tokenSeasonId:TeamSeasonId): TeamLeagueSeason | undefined {
        return this.teamLeagueSeasonRepository.getByTeamSeasonId(tokenSeasonId)
    }

    getByTeamSeasonIds(tokenSeasonIds:TeamSeasonId[], options?:PaginationOptions): TeamLeagueSeason[] {
        return this.teamLeagueSeasonRepository.getByTeamSeasonIds(tokenSeasonIds, options)
    }

    listUserTeamsByLeagueAndSeason(league: League, season: Season, options?:PaginationOptions): TeamLeagueSeason[] {
        return this.teamLeagueSeasonRepository.listUserTeamsByLeagueAndSeason(league, season, options)
    }

    listQualifyingTeamsByLeagueAndSeason(league: League, season: Season, currentDate:Date, options?:PaginationOptions): TeamLeagueSeason[] {

        let seasonInfo:SeasonInfo = this.seasonService.getSeasonInfo(season, currentDate)

        let minimumGames:number = this.getMinimumCompletedGamesForStandings(seasonInfo.dayNumber, seasonInfo.totalDays)

        return this.teamLeagueSeasonRepository.listQualifyingTeamsByLeagueAndSeason(league, season, minimumGames, options)
    }

    public getMinimumCompletedGamesForStandings(dayNumber:number, totalDays:number): number {
        return Math.floor((dayNumber * MINIMUM_GAMES_TO_QUALIFY) / totalDays)
    }

    listNonQualifyingTeamsByLeagueAndSeason(league: League, season: Season, currentDate:Date, options?:PaginationOptions): TeamLeagueSeason[] {

        let seasonInfo:SeasonInfo = this.seasonService.getSeasonInfo(season, currentDate)

        let minimumGames:number = this.getMinimumCompletedGamesForStandings(seasonInfo.dayNumber, seasonInfo.totalDays)

        return this.teamLeagueSeasonRepository.listNonQualifyingTeamsByLeagueAndSeason(league, season, minimumGames, options)
    }

}

export {
    TeamLeagueSeasonService
}
