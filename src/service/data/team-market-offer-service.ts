import { inject, injectable } from "inversify";

import { TeamMarketOfferRepository } from "../../repository/team-market-offer-repository.js";
import { TeamMarketOffer, PaginationOptions, User, Team, Player } from "../../repository/dtos.js";
import { TeamMarketOfferStatus } from "../enums.js";
import { UserService } from "./user-service.js";
import { TeamService } from "./team-service.js";
import { PlayerService } from "./player-service.js";
import { UserRepository } from "../../repository/user-repository.js";

@injectable()
class TeamMarketOfferService {

    @inject("TeamMarketOfferRepository")
    private teamMarketOfferRepository: TeamMarketOfferRepository

    @inject("UserRepository")
    private userRepository:UserRepository

    constructor(
        private teamService:TeamService,
        private playerService:PlayerService
    ) { }

    get(id:string): TeamMarketOffer | undefined {
        return this.teamMarketOfferRepository.get(id)
    }

    put(tmo:TeamMarketOffer): TeamMarketOffer {
        return this.teamMarketOfferRepository.put(tmo)
    }

    getPendingSaleListingByPlayerId(playerId:string): TeamMarketOffer | undefined {
        return this.teamMarketOfferRepository.getPendingSaleListingByPlayerId(playerId)
    }

    listPendingByPlayerId(playerId:string): TeamMarketOffer[] {
        return this.teamMarketOfferRepository.listPendingByPlayerId(playerId)
    }

    getHighestPendingByPlayerId(playerId:string): TeamMarketOffer | undefined {
        return this.teamMarketOfferRepository.getHighestPendingByPlayerId(playerId)
    }

    listPendingByBuyerUserId(buyerUserId:string): TeamMarketOffer[] {
        return this.teamMarketOfferRepository.listPendingByBuyerUserId(buyerUserId)
    }

    public listPendingByBuyerTeamId(buyerPaymentTeamId:string, playerId?:string): TeamMarketOffer[] {
        return this.teamMarketOfferRepository.listPendingByBuyerTeamId(buyerPaymentTeamId, playerId)
    }

    public listPendingBySellerTeamId(sellerPaymentTeamId:string): TeamMarketOffer[] {
        return this.teamMarketOfferRepository.listPendingBySellerTeamId(sellerPaymentTeamId)
    }

    listPendingByBuyerUserIdAndPlayerId(buyerUserId:string, playerId:string): TeamMarketOffer[] {
        return this.teamMarketOfferRepository.listPendingByBuyerUserIdAndPlayerId(buyerUserId, playerId)
    }

    listSaleListingsBySellerUserId(sellerUserId:string) {
        return this.teamMarketOfferRepository.listSaleListingsBySellerUserId(sellerUserId)
    }

    listPendingSaleListings(options?:PaginationOptions): TeamMarketOffer[] {
        return this.teamMarketOfferRepository.listPendingSaleListings(options)
    }

    public listExpiredPendingOffers(date:Date): TeamMarketOffer[] {
        return this.teamMarketOfferRepository.listExpiredPendingOffers(date)
    }

    public deleteSettledCancelledOffers(): void {
        this.teamMarketOfferRepository.deleteSettledCancelledOffers()
    }

    async getTeamMarketOfferViewModels(tmos:TeamMarketOffer[]): Promise<TeamMarketOfferViewModel[]> {

        let userIds:string[] = []
        let teamIds:string[] = []
        let playerIds:string[] = []

        for (let tmo of tmos) {

            if (tmo.buyerUserId) userIds.push(tmo.buyerUserId)
            if (tmo.sellerUserId) userIds.push(tmo.sellerUserId)

            if (tmo.buyerPaymentTeamId) teamIds.push(tmo.buyerPaymentTeamId)
            if (tmo.sellerPaymentTeamId) teamIds.push(tmo.sellerPaymentTeamId)

            if (tmo.salePlayerId) playerIds.push(tmo.salePlayerId)

        }

        userIds = [...new Set(userIds)]
        teamIds = [...new Set(teamIds)]
        playerIds = [...new Set(playerIds)]

        let users:User[] = userIds.length ? await this.userRepository.getByIds(userIds) : []
        let teams:Team[] = teamIds.length ? await this.teamService.getByIds(teamIds) : []
        let players:Player[] = playerIds.length ? this.playerService.getByIds(playerIds) : []

        let usersById:Map<string, User> = new Map(users.map((user) => [user._id, user]))
        let teamsById:Map<string, Team> = new Map(teams.map((team) => [team._id, team]))
        let playersById:Map<string, Player> = new Map(players.map((player) => [player._id, player]))

        return tmos.map((tmo) => this.translateTeamMarketOfferToViewModel(
            tmo,
            tmo.buyerUserId ? usersById.get(tmo.buyerUserId) : undefined,
            tmo.sellerUserId ? usersById.get(tmo.sellerUserId) : undefined,
            tmo.buyerPaymentTeamId ? teamsById.get(tmo.buyerPaymentTeamId) : undefined,
            teamsById.get(tmo.sellerPaymentTeamId),
            playersById.get(tmo.salePlayerId)
        ))

    }

    private translateTeamMarketOfferToViewModel(tmo:TeamMarketOffer, buyerUser?:User, sellerUser?:User, buyerPaymentTeam?:Team, sellerPaymentTeam?:Team, salePlayer?:Player): TeamMarketOfferViewModel {

        return {

            _id: tmo._id!,

            buyerUser: buyerUser ? {
                _id: buyerUser._id,
                name: buyerUser?.discordProfile?.global_name
            } : undefined,

            sellerUser: {
                _id: sellerUser?._id ?? tmo.sellerUserId ?? "",
                name: sellerUser?.discordProfile?.global_name ?? sellerPaymentTeam?.name ?? ""
            },

            buyerPaymentTeam: buyerPaymentTeam ? {
                _id: buyerPaymentTeam._id,
                name: buyerPaymentTeam?.name
            } : undefined,

            sellerPaymentTeam: {
                _id: sellerPaymentTeam?._id ?? tmo.sellerPaymentTeamId,
                name: sellerPaymentTeam?.name ?? ""
            },

            salePlayer: {
                _id: salePlayer?._id ?? tmo.salePlayerId,
                name: salePlayer ? salePlayer?.fullName : "",
                overallRating: salePlayer ? salePlayer.overallRating : undefined
            },

            diamondAmount: tmo.diamondAmount,
            status: tmo.status,
            expires: tmo.expires,
            escrowTransactionId: tmo.escrowTransactionId,
            settlementTransactionId: tmo.settlementTransactionId,
            lastUpdated: tmo.lastUpdated,
            dateCreated: tmo.dateCreated

        }

    }

    getHighestBidsForUserPlayers(userId:string): TeamMarketOffer[] {
        return this.teamMarketOfferRepository.getHighestBidsForUserPlayers(userId)
    }

}

interface TeamMarketOfferViewModel {

    _id:string

    buyerUser?:{
        _id:string
        name:string
    }
    sellerUser:{
        _id:string
        name:string
    }

    buyerPaymentTeam?:{
        _id:string
        name:string
    }
    sellerPaymentTeam:{
        _id:string
        name:string
    }

    salePlayer:{
        _id:string
        name:string
        overallRating:number
    }

    diamondAmount:string
    status:TeamMarketOfferStatus
    expires?:string | null
    escrowTransactionId?:string | null
    settlementTransactionId?:string | null
    lastUpdated?:string | null
    dateCreated?:string | null

}

export {
    TeamMarketOfferService, TeamMarketOfferViewModel
}
