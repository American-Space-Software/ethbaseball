import { inject, injectable } from "inversify"
import { TeamMarketOfferRepository } from "../../repository/team-market-offer-repository.js"
import { TeamMarketOffer, PaginationOptions, User, Team, Player } from "../../repository/dtos.js"
import { TeamMarketOfferStatus } from "../enums.js"
import { TeamService } from "./team-service.js"
import { PlayerService } from "./player-service.js"
import { UserRepository } from "../../repository/user-repository.js"

@injectable()
class TeamMarketOfferService {

    @inject("TeamMarketOfferRepository")
    private teamMarketOfferRepository:TeamMarketOfferRepository

    @inject("UserRepository")
    private userRepository:UserRepository

    constructor(private teamService:TeamService, private playerService:PlayerService) {}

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

    listSaleListingsBySellerUserId(sellerUserId:string): TeamMarketOffer[] {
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
        let userIds = new Set<string>()
        let teamIds = new Set<string>()
        let playerIds = new Set<string>()

        for (let tmo of tmos) {
            if (tmo.buyerUserId) userIds.add(tmo.buyerUserId)
            if (tmo.sellerUserId) userIds.add(tmo.sellerUserId)
            if (tmo.buyerPaymentTeamId) teamIds.add(tmo.buyerPaymentTeamId)
            teamIds.add(tmo.sellerPaymentTeamId)
            for (let id of [...tmo.salePlayerIds, ...tmo.exchangePlayerIds]) playerIds.add(id)
        }

        let users:User[] = userIds.size ? await this.userRepository.getByIds([...userIds]) : []
        let teams:Team[] = teamIds.size ? await this.teamService.getByIds([...teamIds]) : []
        let players:Player[] = playerIds.size ? this.playerService.getByIds([...playerIds]) : []
        let usersById = new Map(users.map(user => [user._id, user]))
        let teamsById = new Map(teams.map(team => [team._id, team]))
        let playersById = new Map(players.map(player => [player._id, player]))

        return tmos.map(tmo => {
            let buyerUser = usersById.get(tmo.buyerUserId)
            let sellerUser = usersById.get(tmo.sellerUserId)
            let buyerTeam = teamsById.get(tmo.buyerPaymentTeamId)
            let sellerTeam = teamsById.get(tmo.sellerPaymentTeamId)
            let translatePlayer = (id:string): TradePlayerViewModel => {
                let player = playersById.get(id)
                return { _id: id, name: player?.fullName ?? "", overallRating: player?.overallRating }
            }
            let salePlayers = tmo.salePlayerIds.map(translatePlayer)
            let exchangePlayers = tmo.exchangePlayerIds.map(translatePlayer)
            return {
                _id: tmo._id,
                initiatingTeamId: tmo.initiatingTeamId,
                buyerUser: buyerUser ? { _id: buyerUser._id, name: buyerUser.discordProfile?.global_name } : undefined,
                sellerUser: { _id: sellerUser?._id ?? tmo.sellerUserId ?? "", name: sellerUser?.discordProfile?.global_name ?? sellerTeam?.name ?? "" },
                buyerPaymentTeam: buyerTeam ? { _id: buyerTeam._id, name: buyerTeam.name } : undefined,
                sellerPaymentTeam: { _id: sellerTeam?._id ?? tmo.sellerPaymentTeamId, name: sellerTeam?.name ?? "" },
                salePlayers: salePlayers,
                exchangePlayers: exchangePlayers,
                // Compatibility for existing single-player screens until their separate refactor.
                salePlayer: salePlayers[0],
                diamondAmount: tmo.diamondAmount,
                status: tmo.status,
                expires: tmo.expires,
                settlementTransactionId: tmo.settlementTransactionId,
                lastUpdated: tmo.lastUpdated,
                dateCreated: tmo.dateCreated
            }
        })
    }

    getHighestBidsForUserPlayers(userId:string): TeamMarketOffer[] {
        return this.teamMarketOfferRepository.getHighestBidsForUserPlayers(userId)
    }
}

interface TradePlayerViewModel {
    _id:string
    name:string
    overallRating:number
}

interface TeamMarketOfferViewModel {
    _id:string
    initiatingTeamId:string
    buyerUser?:{ _id:string, name:string }
    sellerUser:{ _id:string, name:string }
    buyerPaymentTeam?:{ _id:string, name:string }
    sellerPaymentTeam:{ _id:string, name:string }
    salePlayers:TradePlayerViewModel[]
    exchangePlayers:TradePlayerViewModel[]
    salePlayer?:TradePlayerViewModel
    diamondAmount:string
    status:TeamMarketOfferStatus
    expires?:string | null
    settlementTransactionId?:string | null
    lastUpdated?:string | null
    dateCreated?:string | null
}

export { TeamMarketOfferService, TeamMarketOfferViewModel }
