import { inject, injectable } from "inversify";

import { PlayerLeagueSeasonRepository } from "../../repository/player-league-season-repository.js";
import { PlayerLeagueSeason, PaginationOptions, League, Season, Player, Team, User, Create } from "../../repository/dtos.js";
import { Position } from 'baseball-sim-engine';
import { ethers } from "ethers";

@injectable()
class PlayerLeagueSeasonService {

    @inject("PlayerLeagueSeasonRepository")
    private playerLeagueSeasonRepository:PlayerLeagueSeasonRepository

    constructor(
    ) {}

    get(player: Player, league: League, season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.get(player, league, season, options)
    }

    getIdsByPlayersSeason(players: Player[], season: Season): string[] {
        return this.playerLeagueSeasonRepository.getIdsByPlayersSeason(players, season)
    }

    getByPlayersSeason(players: Player[], season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        let ids = this.playerLeagueSeasonRepository.getIdsByPlayersSeason(players, season)
        return this.playerLeagueSeasonRepository.getByIds(ids, options)
    }

    updateGameFields(plss: PlayerLeagueSeason[]): void {
        return this.playerLeagueSeasonRepository.updateGameFields(plss)
    }

    getBySeason(season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        let ids = this.playerLeagueSeasonRepository.getIdsBySeason(season)
        return this.playerLeagueSeasonRepository.getByIds(ids, options)
    }

    getCurrentByTeam(team: Team, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getCurrentByTeam(team, options)
    }

    put(pls: PlayerLeagueSeason): PlayerLeagueSeason {
        return this.playerLeagueSeasonRepository.put(pls)
    }

    getMostRecentByPlayerSeason(player: Player, season: Season): PlayerLeagueSeason | undefined {
        return this.playerLeagueSeasonRepository.getMostRecentByPlayerSeason(player, season)
    }

    getMostRecentByTeam(team: Team, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getMostRecentByTeam(team, options)
    }

    getMostRecentInactiveByUserSeason(user: User, season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getMostRecentInactiveByUserSeason(user, season, options)
    }

    getFreeAgentsByPosition(position: Position, season: Season, limit: number, offset: number): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getFreeAgentsByPosition(position, season, limit, offset)
    }

    getById(_id: string): PlayerLeagueSeason | undefined {
        return this.playerLeagueSeasonRepository.getById(_id)
    }

    getByIds(ids: string[], options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getByIds(ids, options)
    }

    getByLeagueSeason(league: League, season: Season, positions: Position[], sortColumn: string, sortDirection: string, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getByLeagueSeason(league, season, positions, sortColumn, sortDirection, options)
    }

    getMostRecentByTeamSeason(team: Team, season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getMostRecentByTeamSeason(team, season, options)
    }

    getMostRecentByLeagueSeason(league: League, season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getMostRecentByLeagueSeason(league, season, options)
    }

    getMostRecentByPlayersSeason(players: Player[], season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getMostRecentByPlayersSeason(players, season, options)
    }

    getMostRecentIdsBySeason(season: Season): string[] {
        return this.playerLeagueSeasonRepository.getMostRecentIdsBySeason(season)
    }

    getMostRecentByPlayersTeamSeason(players: Player[], team: Team, season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getMostRecentByPlayersTeamSeason(players, team, season, options)
    }

    getMostRecentBySeason(season: Season, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getMostRecentBySeason(season, options)
    }

    getMostRecentCountByUserSeason(userId: string, season: Season): number {
        return this.playerLeagueSeasonRepository.getMostRecentCountByUserSeason(userId, season)
    }

    getFreeAgentsBySeason(season: Season, positions: Position[], sortColumn: string, sortDirection: string, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getFreeAgentsBySeason(season, positions, sortColumn, sortDirection, options)
    }

    getByPlayer(player: Player, options?: PaginationOptions): PlayerLeagueSeason[] {
        return this.playerLeagueSeasonRepository.getByPlayer(player, options)
    }

    getUniqueSeasonCountByPlayer(player: Player): number {
        return this.playerLeagueSeasonRepository.getUniqueSeasonCountByPlayer(player)
    }

    delete(pls: PlayerLeagueSeason): void {
        return this.playerLeagueSeasonRepository.delete(pls)
    }

    createPlayerLeagueSeason(player: Player, season: Season, seasonIndex: number): PlayerLeagueSeason {

        let askingPrice: number | null = null

        if (player.contract && !player.contract.startDate) {

            let salary = player.contract.years[0]?.salary

            if (salary != null) {
                askingPrice = Number(ethers.formatUnits(salary, "ether"))
            }

        }

        //Create player season
        let pls: Create<PlayerLeagueSeason> = {
            leagueId: null,
            teamId: null,
            userId: null,
            percentileRatings: null,
            playerId: player._id,
            seasonId: season._id!,
            seasonIndex: seasonIndex,
            primaryPosition: player.primaryPosition,
            startDate: season.startDate,
            endDate: season.endDate,
            contractYear: null,
            askingPrice: askingPrice,
            overallRating: player.overallRating,
            pitchRatings: player.pitchRatings,
            hittingRatings: player.hittingRatings,
            potentialOverallRating: player.potentialOverallRating,
            potentialHittingRatings: player.potentialHittingRatings,
            potentialPitchRatings: player.potentialPitchRatings,
            stats: player.careerStats!,
            age: player.age
        }

        let saved = this.playerLeagueSeasonRepository.create(pls)

        return this.playerLeagueSeasonRepository.getById(saved._id)!
    }

}

export {
    PlayerLeagueSeasonService
}