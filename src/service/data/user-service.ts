import { inject, injectable } from "inversify";
import { UserRepository } from "../../repository/user-repository.js";
import { User, Season, Team, TeamLeagueSeason } from "../../repository/dtos.js";
import { TeamService } from "./team-service.js";
import { TeamLeagueSeasonService } from "./team-league-season-service.js";
import { DiamondMintPassService } from "./diamond-mint-pass-service.js";
import { OffchainEventService } from "../data/offchain-event-service.js";
import { ContractType, SeasonInfo } from "../enums.js";
import dayjs from "dayjs";
import { SeasonService } from "./season-service.js";

import { v4 as uuidv4 } from 'uuid';
import { ethers } from "ethers";
import { PlayerLeagueSeasonService } from "./player-league-season-service.js";
import { Position } from "baseball-sim-engine";
import { TeamMarketOfferService } from "./team-market-offer-service.js";


@injectable()
class UserService {

    @inject("UserRepository")
    private userRepository:UserRepository


    constructor(
        private seasonService:SeasonService,
        private teamService:TeamService,
        private teamLeagueSeasonService:TeamLeagueSeasonService,
        private diamondMintPassService:DiamondMintPassService,
        private offchainEventService:OffchainEventService,
        private playerLeagueSeasonService:PlayerLeagueSeasonService,
        private teamMarketOfferService:TeamMarketOfferService
    ) {}

    get(_id:string): User | undefined {
        return this.userRepository.get(_id)
    }


    getByIds(ids: string[]): User[] {
        return this.userRepository.getByIds(ids)
    }

    put(user:User): User {
        return this.userRepository.put(user)
    }

    delete(user:User): void {
        return this.userRepository.delete(user)
    }

    getByAddress(address:string): User | undefined {
        return this.userRepository.getByAddress(address)
    }

    getByDiscordId(discordId:string): User | undefined {
        return this.userRepository.getByDiscordId(discordId)
    }

    getAuthInfo(user:User, season:Season) {

        let teams:Team[] = this.teamService.getByUser(user)
        let primaryTeam = teams[0]

        let tls:TeamLeagueSeason | undefined = primaryTeam
            ? this.teamLeagueSeasonService.getByTeamSeason(primaryTeam, season)
            : undefined


        let authInfo:any = {
          _id: user._id,
          discordUsername: user.discordProfile?.global_name,
          discordId: user.discordId,
          address: user.address,
          teams: teams.map(t => ({ _id: t._id, name: t.name })),
          leagueId: tls?.leagueId,
        }

        if (user.address) {
            authInfo.diamondMintPasses = this.diamondMintPassService.getUnmintedByUser(user)
        }

        if (primaryTeam) {
            authInfo.offChainDiamondBalance = this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, primaryTeam._id)
        }


        return authInfo
    }

    getViewModel(currentDate:Date, user:User, season:Season) {

        let vm:any = {}

        let teams:Team[] = this.teamService.getByUser(user)
        let team = teams[0]

        let seasonInfo:SeasonInfo = this.seasonService.getSeasonInfo(season, currentDate)

        vm.teamInfo = this.teamService.getTeamViewModel(team, season, seasonInfo, user)

        vm.teamInfo.team.diamondBalance = this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)
        vm.teamInfo.team.diamondMintPasses = this.diamondMintPassService.getUnmintedByUser(user)

        let inactivePlss = this.playerLeagueSeasonService.getMostRecentInactiveByUserSeason(user, season)
        let inactivePlainPlss = inactivePlss

        let inactivePlainPitcherPlss = inactivePlainPlss.filter(pls => pls.player.primaryPosition == Position.PITCHER)
        let inactivePlainHitterPlss = inactivePlainPlss.filter(pls => pls.player.primaryPosition != Position.PITCHER)

        vm.inactivePitchers = inactivePlainPitcherPlss.map(pls => this.teamService.translatePLSToPlayerRowViewModel(pls.player, pls, false))
        vm.inactiveHitters = inactivePlainHitterPlss.map(pls => this.teamService.translatePLSToPlayerRowViewModel(pls.player, pls, false))


        let gamesPlayed = vm.teamInfo.team.overallRecord.wins + vm.teamInfo.team.overallRecord.losses

        if (vm.teamInfo?.inProgressGame?._id != undefined) {
            gamesPlayed++
        }


        vm.season = {
            _id: season._id,
            startDate: season.startDate,
            endDate: season.endDate,
            dayNumber: seasonInfo.dayNumber,
            daysRemaining: seasonInfo.daysRemaining,
            totalDays: seasonInfo.totalDays,
            universeDate: dayjs(currentDate).format("YYYY-MM-DD"),

            team: {
                gamesPlayed: gamesPlayed
            }
        }




        return vm

    }

    getOrCreateBotUser(): User {

        let existingUser = this.getByAddress(ethers.ZeroAddress)

        if (existingUser) {
            return existingUser
        }

        let user:User = {
            _id: uuidv4(),
            address: ethers.ZeroAddress,
            discordId: null,
            discordAccessToken: null,
            discordRefreshToken: null,
            discordProfile: null,
            dateCreated: null,
            lastUpdated: null
        }

        return this.put(user)

    }

}




export {
    UserService
}