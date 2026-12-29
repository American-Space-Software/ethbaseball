import { inject, injectable } from "inversify"

import { NotificationRepository } from "../../repository/notification-repository.js"
import { NotificationChannel, NotificationEntityType, NotificationEventType, NotificationStatus } from "../enums.js"
import { DiscordService } from "../discord-service.js"
import { GameService } from "./game-service.js"
import { TeamService } from "./team-service.js"
import { UserService } from "./user-service.js"
import { TeamMarketOfferService } from "./team-market-offer-service.js"
import { PlayerService } from "./player-service.js"
import { Game, Notification, TeamMarketOffer, Team, User } from "../../repository/dtos.js"

@injectable()
class NotificationService {

    @inject("NotificationRepository")
    private notificationRepository:NotificationRepository

    constructor(private discordService:DiscordService, private gameService:GameService, private teamService:TeamService, private userService:UserService, private teamMarketOfferService:TeamMarketOfferService, private playerService:PlayerService) {}

    async processPending(options:{ limit?:number, offset?:number } = {}): Promise<void> {
        let notifications = this.notificationRepository.getPending(options)
        if (!notifications?.length) return
        console.log(`Processing ${notifications.length} pending notifications.`)
        for (let notification of notifications) await this.processNotification(notification)
    }

    async processNotification(notification:Notification): Promise<void> {
        notification.attempts = (notification.attempts ?? 0) + 1
        notification.lastAttemptedAt = new Date().toISOString()
        try {
            if (notification.channel == NotificationChannel.DISCORD) {
                await this.processDiscordNotification(notification)
            } else {
                throw new Error(`Unsupported notification channel: ${notification.channel}`)
            }
            notification.status = NotificationStatus.SENT
            notification.processedAt = new Date().toISOString()
            notification.lastError = null
            this.notificationRepository.put(notification)
        } catch (e) {
            notification.lastError = e?.message ?? String(e)
            this.notificationRepository.put(notification)
            console.error(`Failed to process notification ${notification._id}`, e)
        }
    }

    async processDiscordNotification(notification:Notification): Promise<void> {
        if (notification.entityType == NotificationEntityType.GAME) {
            await this.processDiscordGameNotification(notification)
            return
        }
        if (notification.entityType == NotificationEntityType.TEAM_MARKET_OFFER) {
            await this.processDiscordTeamMarketOfferNotification(notification)
            return
        }
        if (notification.entityType == NotificationEntityType.TEAM) {
            await this.processDiscordTeamNotification(notification)
            return
        }
        throw new Error(`Unsupported discord notification entity type: ${notification.entityType}`)
    }

    async processDiscordTeamNotification(notification:Notification): Promise<void> {
        let team:Team = await this.teamService.get(notification.entityId)
        let user:User = await this.userService.get(team.userId)
        if (notification.eventType == NotificationEventType.FRANCHISE_CREATED) {
            await this.discordService.notifyTeamCreated(team, user)
            return
        }
        throw new Error(`Unsupported discord team notification event type: ${notification.eventType}`)
    }

    async processDiscordGameNotification(notification:Notification): Promise<void> {
        let game:Game = await this.gameService.get(notification.entityId)
        let awayTeam:Team = await this.teamService.get(game.away._id)
        let homeTeam:Team = await this.teamService.get(game.home._id)
        let awayUser:User = await this.userService.get(awayTeam.userId)
        let homeUser:User = await this.userService.get(homeTeam.userId)
        if (notification.eventType == NotificationEventType.GAME_STARTED) {
            await this.discordService.notifyGameStarted(game, { team: awayTeam, user: awayUser }, { team: homeTeam, user: homeUser })
            return
        }
        if (notification.eventType == NotificationEventType.GAME_FINISHED) {
            await this.discordService.notifyGameFinished(game, { team: awayTeam, user: awayUser }, { team: homeTeam, user: homeUser })
            return
        }
        throw new Error(`Unsupported discord game notification event type: ${notification.eventType}`)
    }

    async processDiscordTeamMarketOfferNotification(notification:Notification): Promise<void> {
        let tmo:TeamMarketOffer = this.teamMarketOfferService.get(notification.entityId)
        if (!tmo) throw new Error("Team market offer not found.")
        let sale = this.playerService.getByIds(tmo.salePlayerIds)
        let exchange = this.playerService.getByIds(tmo.exchangePlayerIds)
        let buyerTeam = tmo.buyerPaymentTeamId ? await this.teamService.get(tmo.buyerPaymentTeamId) : undefined
        let sellerTeam = await this.teamService.get(tmo.sellerPaymentTeamId)
        let buyerUser = tmo.buyerUserId ? await this.userService.get(tmo.buyerUserId) : undefined
        let sellerUser = tmo.sellerUserId ? await this.userService.get(tmo.sellerUserId) : undefined
        let buyer = { team: buyerTeam, user: buyerUser }
        let seller = { team: sellerTeam, user: sellerUser }

        if (notification.eventType == NotificationEventType.TEAM_MARKET_OFFER_LISTED) {
            await this.discordService.notifyPlayerSaleListed(sale[0], tmo.diamondAmount, seller)
            return
        }
        let simplePurchase = sale.length == 1 && !exchange.length && tmo.initiatingTeamId == tmo.buyerPaymentTeamId && BigInt(tmo.diamondAmount) >= 0n
        if (simplePurchase) {
            if (notification.eventType == NotificationEventType.TEAM_MARKET_OFFER_CREATED) {
                await this.discordService.notifyPlayerBuyOfferCreated(sale[0], tmo.diamondAmount, buyer, seller)
                return
            }
            if (notification.eventType == NotificationEventType.TEAM_MARKET_OFFER_ACCEPTED) {
                await this.discordService.notifyPlayerBuyOfferAccepted(sale[0], tmo.diamondAmount, buyer, seller)
                return
            }
            if (notification.eventType == NotificationEventType.TEAM_MARKET_OFFER_CANCELLED) {
                await this.discordService.notifyPlayerBuyOfferCancelled(sale[0], tmo.diamondAmount, buyer)
                return
            }
        } else {
            let action = notification.eventType == NotificationEventType.TEAM_MARKET_OFFER_CREATED ? "proposed" :
                notification.eventType == NotificationEventType.TEAM_MARKET_OFFER_ACCEPTED ? "accepted" :
                notification.eventType == NotificationEventType.TEAM_MARKET_OFFER_CANCELLED ? "cancelled" : undefined
            if (action) {
                await this.discordService.notifyTradePackage(action, sale, exchange, tmo.diamondAmount, tmo.initiatingTeamId, buyer, seller)
                return
            }
        }
        throw new Error(`Unsupported discord team market offer notification event type: ${notification.eventType}`)
    }

    get(id:string): Notification | undefined { return this.notificationRepository.get(id) }
    put(notification:Notification): Notification { return this.notificationRepository.put(notification) }
    getPending(options:{ limit?:number, offset?:number } = {}): Notification[] { return this.notificationRepository.getPending(options) }
    getPendingByChannel(channel:NotificationChannel, options:{ limit?:number, offset?:number } = {}): Notification[] { return this.notificationRepository.getPendingByChannel(channel, options) }
    getByEntity(entityType:NotificationEntityType, entityId:string): Notification[] { return this.notificationRepository.getByEntity(entityType, entityId) }
    getByEntityEventChannel(entityType:NotificationEntityType, entityId:string, eventType:NotificationEventType, channel:NotificationChannel): Notification | undefined { return this.notificationRepository.getByEntityEventChannel(entityType, entityId, eventType, channel) }
    getByIds(ids:string[]): Notification[] { return this.notificationRepository.getByIds(ids) }
}

export { NotificationService }
