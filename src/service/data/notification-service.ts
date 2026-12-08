import { inject, injectable } from "inversify"

import { NotificationRepository } from "../../repository/notification-repository.js"
import { NotificationChannel, NotificationEntityType, NotificationEventType, NotificationStatus } from "../enums.js"
import { DiscordService } from "../discord-service.js"
import { GameService } from "./game-service.js"
import { TeamService } from "./team-service.js"
import { UserService } from "./user-service.js"

import { TeamMarketOfferService } from "./team-market-offer-service.js"
import { PlayerService } from "./player-service.js"
import { Game, Player, Notification, TeamMarketOffer, Team, User } from "../../repository/dtos.js"

@injectable()
class NotificationService {

    @inject("NotificationRepository")
    private notificationRepository: NotificationRepository

    constructor(
        private discordService: DiscordService,
        private gameService: GameService,
        private teamService: TeamService,
        private userService: UserService,
        private teamMarketOfferService: TeamMarketOfferService,
        private playerService: PlayerService
    ) { }

    async processPending(options: { limit?: number; offset?: number } = {}): Promise<void> {

        const notifications: Notification[] = this.notificationRepository.getPending(options)

        if (!notifications?.length) {
            return
        }

        console.log(`Processing ${notifications.length} pending notifications.`)

        for (const notification of notifications) {
            await this.processNotification(notification)
        }

    }

    async processNotification(notification: Notification): Promise<void> {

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

    async processDiscordNotification(notification: Notification): Promise<void> {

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

    async processDiscordTeamNotification(notification: Notification): Promise<void> {

        let team: Team = await this.teamService.get(notification.entityId)
        let user: User = await this.userService.get(team.userId)

        if (notification.eventType == NotificationEventType.FRANCHISE_CREATED) {
            await this.discordService.notifyTeamCreated(team, user)
            return
        }

        throw new Error(`Unsupported discord team notification event type: ${notification.eventType}`)

    }


    async processDiscordGameNotification(notification: Notification): Promise<void> {

        let game: Game = await this.gameService.get(notification.entityId)

        const awayTeam: Team = await this.teamService.get(game.away._id)
        const homeTeam: Team = await this.teamService.get(game.home._id)

        const awayUser: User = await this.userService.get(awayTeam.userId)
        const homeUser: User = await this.userService.get(homeTeam.userId)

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

    async processDiscordTeamMarketOfferNotification(notification: Notification): Promise<void> {

        let tmo: TeamMarketOffer = await this.teamMarketOfferService.get(notification.entityId)

        let player: Player = await this.playerService.get(tmo.salePlayerId)

        let buyerTeam: Team = tmo.buyerPaymentTeamId
            ? await this.teamService.get(tmo.buyerPaymentTeamId)
            : undefined

        let sellerTeam: Team = await this.teamService.get(tmo.sellerPaymentTeamId)

        let buyerUser: User = tmo.buyerUserId
            ? await this.userService.get(tmo.buyerUserId)
            : undefined

        let sellerUser: User = await this.userService.get(tmo.sellerUserId)

        if (notification.eventType == NotificationEventType.TEAM_MARKET_OFFER_CREATED) {
            await this.discordService.notifyPlayerBuyOfferCreated(
                player,
                tmo.diamondAmount,
                { team: buyerTeam, user: buyerUser },
                { team: sellerTeam, user: sellerUser }
            )
            return
        }

        if (notification.eventType == NotificationEventType.TEAM_MARKET_OFFER_ACCEPTED) {
            await this.discordService.notifyPlayerBuyOfferAccepted(
                player,
                tmo.diamondAmount,
                { team: buyerTeam, user: buyerUser },
                { team: sellerTeam, user: sellerUser }
            )
            return
        }

        if (notification.eventType == NotificationEventType.TEAM_MARKET_OFFER_CANCELLED) {
            await this.discordService.notifyPlayerBuyOfferCancelled(
                player,
                tmo.diamondAmount,
                { team: buyerTeam, user: buyerUser }
            )
            return
        }

        if (notification.eventType == NotificationEventType.TEAM_MARKET_OFFER_LISTED) {
            await this.discordService.notifyPlayerSaleListed(
                player,
                tmo.diamondAmount,
                { team: sellerTeam, user: sellerUser }
            )
            return
        }

        throw new Error(`Unsupported discord team market offer notification event type: ${notification.eventType}`)

    }

    get(id: string): Notification | undefined {
        return this.notificationRepository.get(id)
    }

    put(notification: Notification): Notification {
        return this.notificationRepository.put(notification)
    }

    getPending(options: { limit?: number; offset?: number } = {}): Notification[] {
        return this.notificationRepository.getPending(options)
    }

    getPendingByChannel(channel: NotificationChannel, options: { limit?: number; offset?: number } = {}): Notification[] {
        return this.notificationRepository.getPendingByChannel(channel, options)
    }

    getByEntity(entityType: NotificationEntityType, entityId: string): Notification[] {
        return this.notificationRepository.getByEntity(entityType, entityId)
    }

    getByEntityEventChannel(entityType: NotificationEntityType, entityId: string, eventType: NotificationEventType, channel: NotificationChannel): Notification | undefined {
        return this.notificationRepository.getByEntityEventChannel(entityType, entityId, eventType, channel)
    }

    getByIds(ids: string[]): Notification[] {
        return this.notificationRepository.getByIds(ids)
    }

}

export {
    NotificationService
}