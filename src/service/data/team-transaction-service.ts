import { inject, injectable } from "inversify";
import { TeamMarketOffer, Team, Season, PlayerLeagueSeason, Player, TeamLeagueSeason, User, League } from "../../repository/dtos.js";
import { SchemaService } from "./schema-service.js";



import { ContractType, FinanceSeason, GLICKO_SETTINGS, DEFAULT_ROSTER_CONSTRAINTS, TeamMarketOfferStatus, Lineup, DEFAULT_MAX_PITCH_COUNT, DEFAULT_DROP_PLAYER_DIAMONDS, NotificationEventType, NotificationChannel, NotificationStatus, NotificationEntityType } from "../enums.js";
import { PlayerLeagueSeasonService } from "./player-league-season-service.js";
import { TeamLeagueSeasonService } from "./team-league-season-service.js";
import { PitchingRoleType, Position } from "baseball-sim-engine";
import { LineupService } from "../lineup-service.js";
import { TeamService } from "./team-service.js";
import { OffchainEventService } from "./offchain-event-service.js";
import { SeasonService } from "./season-service.js";
import { TeamQueueService } from "./team-queue-service.js";
import { PlayerService } from "./player-service.js";
import { v4 as uuidv4 } from 'uuid';
import { StatService } from "../stat-service.js";
import { FinanceService } from "../finance-service.js";
import dayjs from "dayjs";
import { PitchingRole } from "baseball-sim-engine";
import { UserService } from "./user-service.js";
import { LadderService } from "../ladder-service.js";
import { LeagueService } from "./league-service.js";
import { TeamMarketOfferService } from "./team-market-offer-service.js";
import { NotificationRepository } from "../../repository/notification-repository.js";


@injectable()
class TeamTransactionService {

    @inject(SchemaService)
    private schemaService:SchemaService

    @inject("NotificationRepository")
    private notificationRepository: NotificationRepository

    constructor(
        private playerLeagueSeasonService:PlayerLeagueSeasonService,
        private teamLeagueSeasonService:TeamLeagueSeasonService,
        private lineupService:LineupService,
        private teamService:TeamService,
        private offchainEventService:OffchainEventService,
        private seasonService:SeasonService,
        private teamQueueService:TeamQueueService,
        private playerService:PlayerService,
        private statService:StatService,
        private userService:UserService,
        private ladderService:LadderService,
        private leagueService:LeagueService,
        private financeService:FinanceService,
        private teamMarketOfferService:TeamMarketOfferService,
        
    ) {}

    get(_id:string) : TeamMarketOffer | undefined {
        return this.teamMarketOfferService.get(_id)
    }

    put(tmo:TeamMarketOffer) : TeamMarketOffer {
        return this.teamMarketOfferService.put(tmo)
    }

    signFreeAgent(user: User, player: Player, team: Team, date: Date, offChainEventTransactionId: string) {

        let season: Season = this.seasonService.getMostRecent()

        let pls: PlayerLeagueSeason = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        if (pls.userId) {
            throw new Error("Player is not a free agent.")
        }

        if (user._id != team.userId) {
            throw new Error("Not authorized.")
        }

        let userRosterSize = this.playerLeagueSeasonService.getMostRecentCountByUserSeason(user._id, season)

        if (userRosterSize >= DEFAULT_ROSTER_CONSTRAINTS.maxTotalRosterSize) {
            throw new Error("User roster is full.")
        }

        let diamondBalance = this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)

        let askingPrice = this.playerService.getAskingPrice(pls)

        if (BigInt(diamondBalance) < BigInt(askingPrice)) {
            throw new Error(`Team does not have enough diamonds to sign this player.`)
        }

        let signedPLS: PlayerLeagueSeason = this.movePlayerToUser(player, pls, user, season, date)

        this.teamQueueService.dequeueTeam(team)

        let currentPLSS: PlayerLeagueSeason[] = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)

        if (currentPLSS.length < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize) {

            let tls: TeamLeagueSeason = this.teamLeagueSeasonService.getByTeamSeason(team, season)

            this.assignPlayerToTeamByPLS(player, signedPLS, team, tls, season, date)

            let currentTeamPLSS: PlayerLeagueSeason[] = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)

            try {
                this.teamService.setLineupValidityAllowTiredStarters(team, tls, currentTeamPLSS)
            } catch (e) {
                tls.hasValidLineup = false

                for (let lineup of tls.lineups) {
                    lineup.valid = false
                }
            }


            this.teamLeagueSeasonService.put(tls)

        }

        this.offchainEventService.createFreeAgentTransferEvent(team._id, player._id, offChainEventTransactionId)

        this.offchainEventService.createTeamBurnEvent(team._id, askingPrice, offChainEventTransactionId)

        this.cancelPendingPlayerBuyOffersIfUserRosterFull(user, season)

    }

    dropPlayer(user: User, player: Player, date: Date) {

        let season: Season = this.seasonService.getMostRecent()

        let pls: PlayerLeagueSeason = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        if (!pls.userId) {
            throw new Error("Player is not owned.")
        }

        if (pls.userId != user._id) {
            throw new Error("Not authorized.")
        }

        let teams: Team[] = this.teamService.getByUser(user)
        let paymentTeam: Team = teams[0]

        if (!paymentTeam) {
            throw new Error("User does not have a team to pay for this drop.")
        }

        let rosterTeam: Team | undefined = undefined
        let tls: TeamLeagueSeason | undefined = undefined

        if (pls.teamId) {
            rosterTeam = this.teamService.get(pls.teamId)

            if (user._id != rosterTeam.userId) {
                throw new Error("Not authorized.")
            }

            this.teamQueueService.dequeueTeam(rosterTeam)
        }

        let diamondBalance = this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, paymentTeam._id)

        if (BigInt(diamondBalance) < BigInt(DEFAULT_DROP_PLAYER_DIAMONDS)) {
            throw new Error(`Team does not have enough diamonds to drop this player.`)
        }

        let privateBuyOffers: TeamMarketOffer[] = this.teamMarketOfferService.listPendingByPlayerId(player._id)

        for (let privateBuyOffer of privateBuyOffers) {
            this.cancelTeamMarketOffer(privateBuyOffer)
        }

        let saleListing: TeamMarketOffer | undefined = this.teamMarketOfferService.getPendingSaleListingByPlayerId(player._id)

        if (saleListing && saleListing.sellerUserId == user._id) {
            this.cancelTeamMarketOffer(saleListing)
        }

        if (rosterTeam) {
            tls = this.teamLeagueSeasonService.getByTeamSeason(rosterTeam, season)

            this.lineupService.lineupRemove(tls.lineups[0], player._id)
            this.lineupService.rotationRemove(tls.lineups[0], player._id)

            if (tls.lineups[0].availablePitchers) {
                tls.lineups[0].availablePitchers = tls.lineups[0].availablePitchers.filter(p => p.playerId != player._id)
            }

            if (tls.lineups[0].availableHitters) {
                tls.lineups[0].availableHitters = tls.lineups[0].availableHitters.filter(p => p._id != player._id)
            }

            tls.lineups[0].valid = false
            tls.hasValidLineup = false

        }

        this.movePlayerToFreeAgency(player, pls, season, date)

        let offChainEventTransactionId = uuidv4()

        this.offchainEventService.createPlayerDropTransferEvent(paymentTeam._id, player._id, offChainEventTransactionId)
        this.offchainEventService.createTeamBurnEvent(paymentTeam._id, DEFAULT_DROP_PLAYER_DIAMONDS, offChainEventTransactionId)

        if (rosterTeam) {
            this.teamService.put(rosterTeam)
            this.teamLeagueSeasonService.put(tls)
        }

    }

    activatePlayer(user: User, team: Team, player: Player, date: Date): TeamLeagueSeason {
        return this.updateTeamRosterAssignment(user, team, date, player._id, undefined)
    }

    deactivatePlayer(user: User, team: Team, player: Player, date: Date): TeamLeagueSeason {
        return this.updateTeamRosterAssignment(user, team, date, undefined, player._id)
    }

    createPlayerSaleListing(user: User, player: Player, listPrice: string): TeamMarketOffer {

        if (BigInt(listPrice) <= BigInt(0)) {
            throw new Error("Diamond amount must be greater than zero.")
        }

        let season: Season = this.seasonService.getMostRecent()
        let pls: PlayerLeagueSeason = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        if (!pls.userId) {
            throw new Error("Player is not owned.")
        }

        if (pls.userId != user._id) {
            throw new Error("Not authorized.")
        }

        let existingListing: TeamMarketOffer | undefined = this.teamMarketOfferService.getPendingSaleListingByPlayerId(player._id)

        if (existingListing) {
            throw new Error("Player already has an active sale listing.")
        }

        let teams: Team[] = this.teamService.getByUser(user)
        let sellerPaymentTeam: Team = teams[0]

        if (!sellerPaymentTeam) {
            throw new Error("User does not have a team.")
        }

        let tmo: TeamMarketOffer = this.createTeamMarketOffer(undefined, sellerPaymentTeam, player, listPrice)

        this.notificationRepository.create({
            entityType: NotificationEntityType.TEAM_MARKET_OFFER,
            entityId: tmo._id,
            eventType: NotificationEventType.TEAM_MARKET_OFFER_LISTED,
            channel: NotificationChannel.DISCORD,
            status: NotificationStatus.PENDING,
            attempts: 0,
            lastError: null,
            processedAt: null,
            lastAttemptedAt: null
        })

        return tmo

    }

    buyPlayerSaleListing(user: User, tmo: TeamMarketOffer): TeamMarketOffer {

        if (tmo.status != TeamMarketOfferStatus.PENDING) {
            throw new Error("Team market offer is not pending.")
        }

        if (tmo.buyerUserId || tmo.buyerPaymentTeamId || tmo.escrowTransactionId) {
            throw new Error("Team market offer is not a sale listing.")
        }

        if (user._id == tmo.sellerUserId) {
            throw new Error("Seller cannot buy their own listing.")
        }

        let buyerTeams: Team[] = this.teamService.getByUser(user)
        let buyerPaymentTeam: Team = buyerTeams[0]

        if (!buyerPaymentTeam) {
            throw new Error("User does not have a team to buy this listing.")
        }

        throw new Error("Buying existing sale listings is not implemented yet.")

    }

    createPlayerBuyOffer(user: User, player: Player, diamondAmount: string): TeamMarketOffer {

        let season: Season = this.seasonService.getMostRecent()
        let pls: PlayerLeagueSeason = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        if (!pls?.userId) {
            throw new Error("Player is not owned.")
        }

        if (pls.userId == user._id) {
            throw new Error("Cannot create a buy offer for your own player.")
        }

        let buyerTeams: Team[] = this.teamService.getByUser(user)
        let buyerPaymentTeam: Team = buyerTeams[0]

        if (!buyerPaymentTeam) {
            throw new Error("User does not have a team.")
        }

        let sellerUser: User = this.userService.get(pls.userId)
        let sellerTeams: Team[] = this.teamService.getByUser(sellerUser)
        let sellerPaymentTeam: Team = sellerTeams[0]

        if (!sellerPaymentTeam) {
            throw new Error("Seller does not have a team.")
        }

        let tmo = this.createPrivatePlayerBuyOffer(buyerPaymentTeam, sellerPaymentTeam, player, diamondAmount)

        this.notificationRepository.create({
            entityType: NotificationEntityType.TEAM_MARKET_OFFER,
            entityId: tmo._id,
            eventType: NotificationEventType.TEAM_MARKET_OFFER_CREATED,
            channel: NotificationChannel.DISCORD,
            status: NotificationStatus.PENDING,
            attempts: 0,
            lastError: null,
            processedAt: null,
            lastAttemptedAt: null
        })

        return tmo

    }

    cancelPlayerBuyOffer(user: User, tmo: TeamMarketOffer): TeamMarketOffer {

        let currentOffer: TeamMarketOffer = this.teamMarketOfferService.get(tmo._id)

        if (!currentOffer) {
            throw new Error("Team market offer not found.")
        }

        if (currentOffer.status != TeamMarketOfferStatus.PENDING) {
            throw new Error("Team market offer is not pending.")
        }

        if (!currentOffer.buyerUserId) {
            throw new Error("Team market offer is not a private buy offer.")
        }

        if (currentOffer.buyerUserId != user._id) {
            throw new Error("Not authorized.")
        }

        let cancelledOffer = this.cancelTeamMarketOffer(currentOffer)

        this.notificationRepository.create({
            entityType: NotificationEntityType.TEAM_MARKET_OFFER,
            entityId: cancelledOffer._id,
            eventType: NotificationEventType.TEAM_MARKET_OFFER_CANCELLED,
            channel: NotificationChannel.DISCORD,
            status: NotificationStatus.PENDING,
            attempts: 0,
            lastError: null,
            processedAt: null,
            lastAttemptedAt: null
        })

        return cancelledOffer

    }

    createPrivatePlayerBuyOffer(buyerPaymentTeam: Team, sellerPaymentTeam: Team, player: Player, diamondAmount: string): TeamMarketOffer {

        let season: Season = this.seasonService.getMostRecent()
        let pls: PlayerLeagueSeason = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        if (!pls.userId || pls.userId != sellerPaymentTeam.userId) {
            throw new Error("Player is not owned by the seller.")
        }

        let existingOffers: TeamMarketOffer[] = this.teamMarketOfferService.listPendingByBuyerUserIdAndPlayerId(buyerPaymentTeam.userId, player._id)

        let existingPendingOffer: TeamMarketOffer | undefined = existingOffers.length > 0 ? existingOffers[0] : undefined

        if (existingPendingOffer) {
            throw new Error("Buyer already has a pending offer for this player.")
        }

        return this.createTeamMarketOffer(buyerPaymentTeam, sellerPaymentTeam, player, diamondAmount)

    }

    cancelPlayerSaleListings(user: User, player: Player): TeamMarketOffer[] {

        let season: Season = this.seasonService.getMostRecent()
        let pls: PlayerLeagueSeason = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        if (!pls.userId) {
            throw new Error("Player is not owned.")
        }

        if (pls.userId != user._id) {
            throw new Error("Not authorized.")
        }

        let saleListing: TeamMarketOffer | undefined = this.teamMarketOfferService.getPendingSaleListingByPlayerId(player._id)

        if (!saleListing) {
            return []
        }

        if (saleListing.sellerUserId != user._id) {
            return []
        }

        this.cancelTeamMarketOffer(saleListing)

        return [saleListing]

    }

    acceptHighestPlayerBuyOffer(user: User, player: Player, tmo: TeamMarketOffer, date: Date): TeamMarketOffer {

        let season: Season = this.seasonService.getMostRecent()
        let pls: PlayerLeagueSeason = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        if (!pls?.userId) {
            throw new Error("Player is not owned.")
        }

        if (pls.userId != user._id) {
            throw new Error("Not authorized.")
        }

        if (tmo.status != TeamMarketOfferStatus.PENDING) {
            throw new Error("Team market offer is not pending.")
        }

        if (!tmo.buyerUserId || !tmo.buyerPaymentTeamId || !tmo.escrowTransactionId) {
            throw new Error("Team market offer is not a private buy offer.")
        }

        if (tmo.salePlayerId != player._id) {
            throw new Error("Team market offer is not for this player.")
        }

        if (tmo.sellerUserId != user._id) {
            throw new Error("Not authorized.")
        }

        let pendingOffers: TeamMarketOffer[] = this.teamMarketOfferService.listPendingByPlayerId(player._id)

        let highestOffer: TeamMarketOffer = tmo

        for (const offer of pendingOffers) {

            if (
                offer.buyerUserId &&
                offer.buyerPaymentTeamId &&
                offer.escrowTransactionId &&
                offer.sellerUserId == user._id &&
                BigInt(offer.diamondAmount) > BigInt(highestOffer.diamondAmount)
            ) {
                highestOffer = offer
            }

        }

        let acceptedOffer = this.acceptAndProcessTeamMarketOffer(user, highestOffer, date)

        this.notificationRepository.create({
            entityType: NotificationEntityType.TEAM_MARKET_OFFER,
            entityId: acceptedOffer._id,
            eventType: NotificationEventType.TEAM_MARKET_OFFER_ACCEPTED,
            channel: NotificationChannel.DISCORD,
            status: NotificationStatus.PENDING,
            attempts: 0,
            lastError: null,
            processedAt: null,
            lastAttemptedAt: null
        })

        return acceptedOffer

    }

    updateTeamRosterAssignment(user: User, team: Team, date: Date, addPlayerId?: string, removePlayerId?: string): TeamLeagueSeason {

        let season: Season = this.seasonService.getMostRecent()
        let tls: TeamLeagueSeason = this.teamLeagueSeasonService.getByTeamSeason(team, season)

        if (user._id != team.userId) {
            throw new Error("Not authorized.")
        }

        if (!addPlayerId && !removePlayerId) {
            throw new Error("No roster assignment change requested.")
        }

        if (addPlayerId && removePlayerId) {
            throw new Error("Activate and deactivate players separately.")
        }

        this.teamQueueService.dequeueTeam(team)

        if (removePlayerId) {

            let removePlayer: Player = this.playerService.get(removePlayerId)
            let removePLS: PlayerLeagueSeason = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(removePlayer, season)

            if (removePLS.userId != user._id) {
                throw new Error("Player is not owned by this user.")
            }

            if (removePLS.teamId != team._id) {
                throw new Error("Player is not assigned to this team.")
            }

            this.removePlayerFromLineups(tls.lineups, removePlayer._id)

            this.movePlayerToUser(removePlayer, removePLS, user, season, date)

            this.updateRoster(tls.lineups, team)

            return this.teamLeagueSeasonService.getByTeamSeason(team, season)

        }

        if (addPlayerId) {

            let currentTeamPLS: PlayerLeagueSeason[] = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)

            if (currentTeamPLS.length >= DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize) {
                throw new Error("Team roster is full.")
            }

            let addPlayer: Player = this.playerService.get(addPlayerId)
            let addPLS: PlayerLeagueSeason = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(addPlayer, season)

            if (addPLS.userId != user._id) {
                throw new Error("Player is not owned by this user.")
            }

            if (addPLS.teamId) {
                throw new Error("Player is already assigned to a team.")
            }

            let lineup = tls.lineups[0]

            if (addPlayer.primaryPosition == Position.PITCHER) {

                let openRotationSpot = lineup.rotation.filter(p => p?._id != undefined).length < DEFAULT_ROSTER_CONSTRAINTS.minRotationPitchers
                let bullpenPitchers = lineup.availablePitchers?.filter(p => p?.playerId != undefined).length ?? 0

                if (!openRotationSpot && bullpenPitchers >= DEFAULT_ROSTER_CONSTRAINTS.minBullpenPitchers) {
                    throw new Error("Bullpen and rotation are full. There is no roster spot available for this pitcher.")
                }

            } else {

                let hitterBenchSize = DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize - DEFAULT_ROSTER_CONSTRAINTS.minPitchers - 8
                let hasOpenLineupSpot = lineup.order.some(p => p?._id == undefined && p.position == addPlayer.primaryPosition)
                let benchHitters = lineup.availableHitters?.filter(p => p?._id != undefined).length ?? 0

                if (!hasOpenLineupSpot && benchHitters >= hitterBenchSize) {
                    throw new Error("Bench is full and there is no lineup spot available for this player.")
                }

            }

            this.assignPlayerToTeamByPLS(addPlayer, addPLS, team, tls, season, date)

            this.assertPlayerExistsInLineups(tls.lineups, addPlayer._id)

            this.updateRoster(tls.lineups, team)

            return this.teamLeagueSeasonService.getByTeamSeason(team, season)

        }

    }

    createTeamMarketOffer(buyerPaymentTeam: Team | undefined, sellerPaymentTeam: Team, salePlayer: Player, diamondAmount: string): TeamMarketOffer {

        if (BigInt(diamondAmount) <= BigInt(0)) {
            throw new Error("Diamond amount must be greater than zero.")
        }

        if (buyerPaymentTeam && buyerPaymentTeam._id == sellerPaymentTeam._id) {
            throw new Error("Buyer and seller payment teams cannot be the same.")
        }

        let tmo: TeamMarketOffer = {
            _id: uuidv4(),
            buyerUserId: buyerPaymentTeam?.userId ?? null,
            sellerUserId: sellerPaymentTeam.userId!,
            buyerPaymentTeamId: buyerPaymentTeam?._id ?? null,
            sellerPaymentTeamId: sellerPaymentTeam._id,
            salePlayerId: salePlayer._id,
            diamondAmount: diamondAmount,
            status: TeamMarketOfferStatus.PENDING,
            escrowTransactionId: null,
            settlementTransactionId: null,
            expires: null,
            lastUpdated: null,
            dateCreated: null
        }

        if (buyerPaymentTeam) {

            let diamondBalance = this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, buyerPaymentTeam._id)

            if (BigInt(diamondBalance) < BigInt(diamondAmount)) {
                throw new Error("Buyer does not have enough diamonds.")
            }

            let escrowTransactionId = uuidv4()

            this.offchainEventService.createTeamBurnEvent(buyerPaymentTeam._id, diamondAmount, escrowTransactionId)

            tmo.escrowTransactionId = escrowTransactionId

        }

        return this.put(tmo)

    }

    cancelTeamMarketOffer(tmo: TeamMarketOffer): TeamMarketOffer {

        if (tmo.status != TeamMarketOfferStatus.PENDING) {
            throw new Error("Team market offer is not pending.")
        }

        let settlementTransactionId = uuidv4()

        if (tmo.buyerPaymentTeamId && tmo.escrowTransactionId && BigInt(tmo.diamondAmount) > BigInt(0)) {

            this.offchainEventService.createTeamMintEvent(
                tmo.buyerPaymentTeamId,
                tmo.diamondAmount,
                {
                    type: "team-market-offer-cancelled",
                    teamMarketOfferId: tmo._id,
                    escrowTransactionId: tmo.escrowTransactionId
                },
                settlementTransactionId
            )

        }

        tmo.status = TeamMarketOfferStatus.CANCELLED
        tmo.settlementTransactionId = settlementTransactionId

        return this.put(tmo)

    }

    acceptAndProcessTeamMarketOffer(user: User, tmo: TeamMarketOffer, date: Date): TeamMarketOffer {

        if (tmo.status != TeamMarketOfferStatus.PENDING) {
            throw new Error("Team market offer is not pending.")
        }

        if (!tmo.buyerUserId || !tmo.buyerPaymentTeamId || !tmo.escrowTransactionId) {
            throw new Error("Team market offer is not a private buy offer.")
        }

        if (user._id != tmo.sellerUserId) {
            throw new Error("Not authorized.")
        }

        let season: Season = this.seasonService.getMostRecent()

        let buyerPaymentTeam: Team = this.teamService.get(tmo.buyerPaymentTeamId)
        let sellerPaymentTeam: Team = this.teamService.get(tmo.sellerPaymentTeamId)

        if (buyerPaymentTeam.userId != tmo.buyerUserId) {
            throw new Error("Buyer payment team is not owned by the buyer.")
        }

        if (sellerPaymentTeam.userId != tmo.sellerUserId) {
            throw new Error("Seller payment team is not owned by the seller.")
        }

        let buyerRosterSize = this.playerLeagueSeasonService.getMostRecentCountByUserSeason(tmo.buyerUserId, season)

        if (buyerRosterSize + 1 > DEFAULT_ROSTER_CONSTRAINTS.maxTotalRosterSize) {
            throw new Error("Buyer roster is full.")
        }

        let settlementTransactionId = uuidv4()
        let changedTlsByTeamId: Map<string, TeamLeagueSeason> = new Map()

        let player: Player = this.playerService.get(tmo.salePlayerId)
        let pls: PlayerLeagueSeason = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        if (pls.userId != tmo.sellerUserId) {
            throw new Error("Player is not owned by the seller.")
        }

        if (pls.teamId) {

            let activeTeam: Team = this.teamService.get(pls.teamId)

            if (activeTeam.userId != tmo.sellerUserId) {
                throw new Error("Player is assigned to a team not owned by the seller.")
            }

            this.teamQueueService.dequeueTeam(activeTeam)

            let tls: TeamLeagueSeason = changedTlsByTeamId.get(activeTeam._id)

            if (!tls) {
                tls = this.teamLeagueSeasonService.getByTeamSeason(activeTeam, season)
                changedTlsByTeamId.set(activeTeam._id, tls)
            }

            this.lineupService.lineupRemove(tls.lineups[0], player._id)
            this.lineupService.rotationRemove(tls.lineups[0], player._id)

            if (tls.lineups[0].availablePitchers) {
                tls.lineups[0].availablePitchers = tls.lineups[0].availablePitchers.filter(p => p.playerId != player._id)
            }

            if (tls.lineups[0].availableHitters) {
                tls.lineups[0].availableHitters = tls.lineups[0].availableHitters.filter(p => p._id != player._id)
            }

            tls.lineups[0].valid = false
            tls.hasValidLineup = false


        }

        pls.endDate = date.toISOString()

        this.playerLeagueSeasonService.put(pls)

        let nextPLS: PlayerLeagueSeason = {
            _id: uuidv4(),
            playerId: pls.playerId,
            seasonId: season._id,
            seasonIndex: pls.seasonIndex + 1,
            primaryPosition: pls.primaryPosition,
            age: player.age,
            overallRating: pls.overallRating,
            hittingRatings: pls.hittingRatings,
            pitchRatings: pls.pitchRatings,
            potentialOverallRating: pls.potentialOverallRating,
            potentialHittingRatings: pls.potentialHittingRatings,
            potentialPitchRatings: pls.potentialPitchRatings,
            startDate: date.toISOString(),
            endDate: season.endDate,
            stats: {
                //@ts-ignore
                hitting: this.statService.mergeHitResultsToStatLine({}, {}),
                //@ts-ignore
                pitching: this.statService.mergePitchResultsToStatLine({}, {})
            },
            leagueId: null,
            teamId: null,
            userId: null,
            percentileRatings: null,
            lastUpdated: null,
            dateCreated: null
        }

        nextPLS.leagueId = pls.leagueId
        nextPLS.userId = tmo.buyerUserId
        nextPLS.teamId = null


        nextPLS = this.playerLeagueSeasonService.put(nextPLS)

        this.offchainEventService.createPlayerTransferEvent(sellerPaymentTeam._id, buyerPaymentTeam._id, player._id, settlementTransactionId)

        let privateBuyOffers: TeamMarketOffer[] = this.teamMarketOfferService.listPendingByPlayerId(player._id)

        for (let privateBuyOffer of privateBuyOffers) {

            if (privateBuyOffer._id == tmo._id) {
                continue
            }

            this.cancelTeamMarketOffer(privateBuyOffer)

        }

        let saleListing: TeamMarketOffer | undefined = this.teamMarketOfferService.getPendingSaleListingByPlayerId(player._id)

        if (saleListing && saleListing._id != tmo._id && saleListing.sellerUserId == user._id) {
            this.cancelTeamMarketOffer(saleListing)
        }

        this.offchainEventService.createTeamMintEvent(
            sellerPaymentTeam._id,
            tmo.diamondAmount,
            {
                type: "team-market-offer-accepted",
                teamMarketOfferId: tmo._id,
                escrowTransactionId: tmo.escrowTransactionId
            },
            settlementTransactionId
        )

        for (let tls of changedTlsByTeamId.values()) {
            this.teamLeagueSeasonService.put(tls)
        }

        tmo.status = TeamMarketOfferStatus.PROCESSED
        tmo.settlementTransactionId = settlementTransactionId

        tmo = this.put(tmo)

        let buyerUser: User = this.userService.get(tmo.buyerUserId)

        this.cancelPendingPlayerBuyOffersIfUserRosterFull(buyerUser, season)

        return tmo

    }

    createForUser(user: User, league: League, season: Season): {team: Team, tls: TeamLeagueSeason} {

        let createdTeam = this.teamService.createForUser(user, league, season)

        this.fillAndValidateRoster(user, createdTeam.team, createdTeam.tls, [], season, new Date(season.startDate), true)

        return { team: createdTeam.team, tls: this.teamLeagueSeasonService.getByTeamSeason(createdTeam.team, season)! }

    }

    fillAndValidateRoster(user: User, team: Team, tls: TeamLeagueSeason, roster: PlayerLeagueSeason[], season: Season, date: Date, minimumOnly: boolean) {

        let added = {
            players: [] as Player[],
            plss: [] as PlayerLeagueSeason[]
        }

        let required: Position[] = this.listRequiredRosterSpots(roster)

        let shuffled = required
            .map(value => ({ value, sort: Math.random() }))
            .sort((a, b) => a.sort - b.sort)
            .map(({ value }) => value)

        let offChainEventTransactionId = uuidv4()

        for (let position of shuffled) {

            let assignedPLS: PlayerLeagueSeason

            let inactivePlss = this.playerLeagueSeasonService.getMostRecentInactiveByUserSeason(user, season)

            let inactivePls = inactivePlss.find(pls => pls.primaryPosition == position)

            if (inactivePls) {

                let inactivePlayer = this.playerService.get(inactivePls.playerId)

                this.teamLeagueSeasonService.put(tls)
                let updatedTLS = this.activatePlayer(user, team, inactivePlayer, date)
                tls.lineups = updatedTLS.lineups
                tls.hasValidLineup = updatedTLS.hasValidLineup

                assignedPLS = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(inactivePlayer, season)

            } else {

                let freeAgentPlss: PlayerLeagueSeason[] = this.playerLeagueSeasonService.getFreeAgentsByPosition(position, season, 1, 0)

                let pls: PlayerLeagueSeason
                let player: Player

                if (minimumOnly || freeAgentPlss?.length < 1) {

                    player = this.playerService.scoutPlayer({
                        onDate: dayjs(date).format("YYYY-MM-DD"),
                        type: position
                    })

                    this.playerService.put(player)

                    pls = this.playerLeagueSeasonService.createPlayerLeagueSeason(player, season, 1)

                } else {

                    pls = this.playerLeagueSeasonService.getById(freeAgentPlss[0]._id)
                    player = this.playerService.get(freeAgentPlss[0].playerId)

                }

                assignedPLS = this.signAvailablePlayer(user, player, pls, team, tls, season, date, offChainEventTransactionId)

            }

            roster.push(assignedPLS)

            let addedPlayer = this.playerService.get(assignedPLS.playerId)

            added.players.push(addedPlayer)
            added.plss.push(assignedPLS)

        }

        if (shuffled?.length > 0) {

            let currentTeamPLSS: PlayerLeagueSeason[] = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)

            this.teamService.setLineupValidityAllowTiredStarters(
                team,
                tls,
                currentTeamPLSS
            )


            this.teamLeagueSeasonService.put(tls)

        }

        return added

    }

    updateRoster(lineups: Lineup[], team: Team) {

        let season: Season = this.seasonService.getMostRecent()
        let currentTLS: TeamLeagueSeason = this.teamLeagueSeasonService.getMostRecent(team)

        let playerIds = this.getPlayerIdsFromLineups(lineups)

        let currentTeamPLS: PlayerLeagueSeason[] = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)
        let currentTeamPlayerIds = new Set(currentTeamPLS.map(pls => pls.playerId))
        let submittedPlayerIds = new Set(playerIds)

        if (submittedPlayerIds.size != currentTeamPlayerIds.size) {
            throw new Error("Roster must include every player assigned to the team.")
        }

        for (let playerId of playerIds) {

            let player: Player = this.playerService.get(playerId)
            let pls: PlayerLeagueSeason = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

            if (pls.userId != team.userId) {
                throw new Error("Invalid player in roster.")
            }

            if (pls.teamId != team._id) {
                throw new Error("Invalid player in roster.")
            }

            if (!currentTeamPlayerIds.has(playerId)) {
                throw new Error("Invalid player in roster.")
            }

        }

        for (let playerId of currentTeamPlayerIds) {
            if (!submittedPlayerIds.has(playerId)) {
                throw new Error("Roster must include every player assigned to the team.")
            }
        }

        this.updatePitcherMaxPitchCountsForLineups(lineups)

        currentTLS.lineups = lineups

        let updatedTeamPLSPlain = currentTeamPLS

        try {

            for (let lineup of currentTLS.lineups) {
                this.validateLineupHasOnePlayerAtEachPosition(lineup)
            }

            this.teamService.setLineupValidityAllowTiredStarters(team, currentTLS, updatedTeamPLSPlain)

        } catch (e) {

            let error = e as Error

            if (
                !error.message.includes("not enough") &&
                !error.message.includes("Not enough") &&
                !error.message.includes("does not have enough") &&
                !error.message.includes("must have") &&
                !error.message.includes("Lineup must have exactly one")
            ) {
                throw e
            }

            currentTLS.hasValidLineup = false

            for (let lineup of currentTLS.lineups) {
                lineup.valid = false
            }

        }


        this.teamLeagueSeasonService.put(currentTLS)

    }

    cancelPendingPlayerBuyOffersIfUserRosterFull(user: User, season: Season): TeamMarketOffer[] {

        let rosterSize = this.playerLeagueSeasonService.getMostRecentCountByUserSeason( user._id, season )

        if (rosterSize < DEFAULT_ROSTER_CONSTRAINTS.maxTotalRosterSize) {
            return []
        }

        let offers: TeamMarketOffer[] = this.teamMarketOfferService.listPendingByBuyerUserId( user._id )

        let cancelled: TeamMarketOffer[] = []

        for (const offer of offers) {
            cancelled.push(this.cancelTeamMarketOffer(offer))
        }

        return cancelled

    }

    private assertPlayerExistsInLineups(lineups: Lineup[], playerId: string) {

        let playerExistsInLineups = lineups.some(lineup =>
            lineup.order?.some(p => p?._id == playerId) ||
            lineup.rotation?.some(p => p?._id == playerId) ||
            lineup.availableHitters?.some(p => p?._id == playerId) ||
            lineup.availablePitchers?.some(p => p?.playerId == playerId)
        )

        if (!playerExistsInLineups) {
            throw new Error("Activated player was not added to the team roster.")
        }

    }

    private validateLineupHasOnePlayerAtEachPosition(lineup: Lineup) {

        let requiredPositions = [
            Position.CATCHER,
            Position.FIRST_BASE,
            Position.SECOND_BASE,
            Position.SHORTSTOP,
            Position.THIRD_BASE,
            Position.LEFT_FIELD,
            Position.RIGHT_FIELD,
            Position.CENTER_FIELD
        ]

        for (let position of requiredPositions) {

            let playersAtPosition = lineup.order.filter(p =>
                p?._id != undefined &&
                p.position == position
            )

            if (playersAtPosition.length != 1) {
                throw new Error(`Lineup must have exactly one ${position}.`)
            }

        }

    }

    private getPlayerIdsFromLineups(lineups: Lineup[]): string[] {

        let playerIds: string[] = []

        for (let lineup of lineups) {

            if (lineup.order) {
                playerIds.push(...lineup.order.filter(p => p?._id != undefined).map(p => p._id))
            }

            if (lineup.rotation) {
                playerIds.push(...lineup.rotation.filter(p => p?._id != undefined).map(p => p._id))
            }

            if (lineup.availablePitchers) {
                playerIds.push(...lineup.availablePitchers.filter(p => p?.playerId != undefined).map(p => p.playerId))
            }

            if (lineup.availableHitters) {
                playerIds.push(...lineup.availableHitters.filter(p => p?._id != undefined).map(p => p._id))
            }

        }

        return Array.from(new Set(playerIds))

    }

    private movePlayerToUser(player: Player, pls: PlayerLeagueSeason, user: User, season: Season, date: Date): PlayerLeagueSeason {

        let currentPLS: PlayerLeagueSeason = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        if (currentPLS.userId == user._id && !currentPLS.teamId) {
            return currentPLS
        }

        if (currentPLS.userId && currentPLS.userId != user._id) {
            throw new Error("Player is already owned.")
        }

        if (!currentPLS.userId && !this.isZeroAddressUser(user)) {
            let userRosterSize = this.playerLeagueSeasonService.getMostRecentCountByUserSeason(user._id, season)

            if (userRosterSize >= DEFAULT_ROSTER_CONSTRAINTS.maxTotalRosterSize) {
                throw new Error("User roster is full.")
            }
        }

        pls = currentPLS

        pls.endDate = date.toISOString()

        this.playerLeagueSeasonService.put(pls)

        let nextPLS: PlayerLeagueSeason = {
            _id: uuidv4(),
            playerId: pls.playerId,
            seasonId: season._id,
            seasonIndex: pls.seasonIndex + 1,
            primaryPosition: pls.primaryPosition,
            age: player.age,
            overallRating: pls.overallRating,
            hittingRatings: pls.hittingRatings,
            pitchRatings: pls.pitchRatings,
            potentialOverallRating: pls.potentialOverallRating,
            potentialHittingRatings: pls.potentialHittingRatings,
            potentialPitchRatings: pls.potentialPitchRatings,
            startDate: date.toISOString(),
            endDate: season.endDate,
            stats: {
                //@ts-ignore
                hitting: this.statService.mergeHitResultsToStatLine({}, {}),
                //@ts-ignore
                pitching: this.statService.mergePitchResultsToStatLine({}, {})
            },
            leagueId: null,
            teamId: null,
            userId: null,
            percentileRatings: null,
            lastUpdated: null,
            dateCreated: null
        }

        nextPLS.leagueId = pls.leagueId
        nextPLS.userId = user._id
        nextPLS.teamId = null


        nextPLS = this.playerLeagueSeasonService.put(nextPLS)

        return nextPLS

    }

    private movePlayerToFreeAgency(player:Player, pls:PlayerLeagueSeason, season:Season, date:Date): PlayerLeagueSeason {

        pls.endDate = date.toISOString()

        this.playerLeagueSeasonService.put(pls)

        let nextPLS: PlayerLeagueSeason = {
            _id: uuidv4(),
            playerId: pls.playerId,
            seasonId: season._id,
            seasonIndex: pls.seasonIndex + 1,
            primaryPosition: pls.primaryPosition,
            age: player.age,
            overallRating: pls.overallRating,
            hittingRatings: pls.hittingRatings,
            pitchRatings: pls.pitchRatings,
            potentialOverallRating: pls.potentialOverallRating,
            potentialHittingRatings: pls.potentialHittingRatings,
            potentialPitchRatings: pls.potentialPitchRatings,
            startDate: date.toISOString(),
            endDate: season.endDate,
            stats: {
                //@ts-ignore
                hitting: this.statService.mergeHitResultsToStatLine({}, {}),
                //@ts-ignore
                pitching: this.statService.mergePitchResultsToStatLine({}, {})
            },
            leagueId: null,
            teamId: null,
            userId: null,
            percentileRatings: null,
            lastUpdated: null,
            dateCreated: null
        }

        nextPLS.teamId = null
        nextPLS.userId = null


        nextPLS = this.playerLeagueSeasonService.put(nextPLS)

        return nextPLS

    }

    private listRequiredRosterSpots(roster: PlayerLeagueSeason[]): Position[] {

        let required: Position[] = []
        let positions = roster.map(pls => pls.primaryPosition)

        let startingLineup = [
            Position.CATCHER,
            Position.FIRST_BASE,
            Position.SECOND_BASE,
            Position.SHORTSTOP,
            Position.THIRD_BASE,
            Position.LEFT_FIELD,
            Position.RIGHT_FIELD,
            Position.CENTER_FIELD
        ]

        let infieldBench = [
            Position.FIRST_BASE,
            Position.SECOND_BASE,
            Position.SHORTSTOP,
            Position.THIRD_BASE
        ]

        let outfieldBench = [
            Position.LEFT_FIELD,
            Position.RIGHT_FIELD,
            Position.CENTER_FIELD
        ]

        for (let position of startingLineup) {
            if (!positions.includes(position)) {
                required.push(position)
                positions.push(position)
            }
        }

        while (positions.filter(p => p == Position.PITCHER).length < DEFAULT_ROSTER_CONSTRAINTS.minPitchers) {
            required.push(Position.PITCHER)
            positions.push(Position.PITCHER)
        }

        while (positions.filter(p => infieldBench.includes(p)).length < 7) {
            let position = infieldBench[Math.floor(Math.random() * infieldBench.length)]

            required.push(position)
            positions.push(position)
        }

        while (positions.filter(p => outfieldBench.includes(p)).length < 5) {
            let position = outfieldBench[Math.floor(Math.random() * outfieldBench.length)]

            required.push(position)
            positions.push(position)
        }

        return required

    }

    signAvailablePlayer(user: User, player: Player, pls: PlayerLeagueSeason, team: Team, tls: TeamLeagueSeason, season: Season, date: Date, offChainEventTransactionId: string): PlayerLeagueSeason {

        let signedPLS: PlayerLeagueSeason = this.movePlayerToUser(player, pls, user, season, date)

        let assignedPLS: PlayerLeagueSeason = this.assignPlayerToTeamByPLS(player, signedPLS, team, tls, season, date)

        this.offchainEventService.createFreeAgentTransferEvent(team._id, player._id, offChainEventTransactionId)

        this.playerService.put(player)

        this.cancelPendingPlayerBuyOffersIfUserRosterFull(user, season)

        return assignedPLS

    }

    private assignPlayerToTeamByPLS(player: Player, pls: PlayerLeagueSeason, team: Team, tls: TeamLeagueSeason, season: Season, date: Date): PlayerLeagueSeason {

        if (!tls.lineups[0].availablePitchers) {
            tls.lineups[0].availablePitchers = []
        }

        if (!tls.lineups[0].availableHitters) {
            tls.lineups[0].availableHitters = []
        }

        if (player.primaryPosition == Position.PITCHER) {

            let rotationPitchers = tls.lineups[0].rotation.filter(p => p?._id != undefined).length

            if (rotationPitchers < DEFAULT_ROSTER_CONSTRAINTS.minRotationPitchers) {
                let spot = this.lineupService.getFirstAvailableRotationSpot(tls.lineups[0])
                this.lineupService.rotationAdd(tls.lineups[0], player, spot)
            } else {
                let pitchingRole = this.getNextBullpenRole(tls.lineups[0], player)

                tls.lineups[0].availablePitchers.push(pitchingRole)

                let maxPitches = this.playerService.getMaxPitchCountForBullpenRole(pitchingRole.role)

                if (maxPitches < player.maxPitchCount) {
                    player.maxPitchCount = maxPitches
                    this.playerService.put(player)
                }
            }

        } else {

            let alreadyHasPosition = tls.lineups[0].order.some(p =>
                p?._id != undefined &&
                p.position == player.primaryPosition
            )

            if (!alreadyHasPosition) {
                let spot = this.lineupService.getFirstAvailableOrderSpot(tls.lineups[0])
                this.lineupService.lineupAdd(tls.lineups[0], player, spot)
            } else {
                tls.lineups[0].availableHitters.push({
                    _id: player._id
                } as any)
            }

        }

        pls.endDate = date.toISOString()

        this.playerLeagueSeasonService.put(pls)

        let nextPLS: PlayerLeagueSeason = {
            _id: uuidv4(),
            playerId: pls.playerId,
            seasonId: season._id,
            seasonIndex: pls.seasonIndex + 1,
            primaryPosition: pls.primaryPosition,
            age: player.age,
            overallRating: pls.overallRating,
            hittingRatings: pls.hittingRatings,
            pitchRatings: pls.pitchRatings,
            potentialOverallRating: pls.potentialOverallRating,
            potentialHittingRatings: pls.potentialHittingRatings,
            potentialPitchRatings: pls.potentialPitchRatings,
            startDate: date.toISOString(),
            endDate: season.endDate,
            stats: {
                //@ts-ignore
                hitting: this.statService.mergeHitResultsToStatLine({}, {}),
                //@ts-ignore
                pitching: this.statService.mergePitchResultsToStatLine({}, {})
            },
            leagueId: null,
            teamId: null,
            userId: null,
            percentileRatings: null,
            lastUpdated: null,
            dateCreated: null
        }

        nextPLS.leagueId = tls.leagueId
        nextPLS.userId = pls.userId
        nextPLS.teamId = team._id


        nextPLS = this.playerLeagueSeasonService.put(nextPLS)

        return nextPLS

    }

    private getNextBullpenRole(lineup: Lineup, player: Player): PitchingRole {

        if (!lineup.availablePitchers) {
            lineup.availablePitchers = []
        }

        let closers = lineup.availablePitchers.filter(p => p.role == PitchingRoleType.CLOSER).length
        let setup = lineup.availablePitchers.filter(p => p.role == PitchingRoleType.SETUP).length
        let middle = lineup.availablePitchers.filter(p => p.role == PitchingRoleType.MIDDLE).length
        let long = lineup.availablePitchers.filter(p => p.role == PitchingRoleType.LONG).length
        let mopUp = lineup.availablePitchers.filter(p => p.role == PitchingRoleType.MOP_UP).length

        if (closers < DEFAULT_ROSTER_CONSTRAINTS.minClosers) {
            return {
                playerId: player._id,
                role: PitchingRoleType.CLOSER,
                priority: closers + 1
            }
        }

        if (setup < DEFAULT_ROSTER_CONSTRAINTS.minSetupRelievers) {
            return {
                playerId: player._id,
                role: PitchingRoleType.SETUP,
                priority: setup + 1
            }
        }

        if (middle < DEFAULT_ROSTER_CONSTRAINTS.minMiddleRelievers) {
            return {
                playerId: player._id,
                role: PitchingRoleType.MIDDLE,
                priority: middle + 1
            }
        }

        if (long < DEFAULT_ROSTER_CONSTRAINTS.minLongRelievers) {
            return {
                playerId: player._id,
                role: PitchingRoleType.LONG,
                priority: long + 1
            }
        }

        return {
            playerId: player._id,
            role: PitchingRoleType.MOP_UP,
            priority: mopUp + 1
        }

    }

    private updatePitcherMaxPitchCountsForLineups(lineups:Lineup[]): void {

        for (let lineup of lineups) {

            if (lineup.availablePitchers) {
                for (let pitchingRole of lineup.availablePitchers) {

                    if (!pitchingRole?.playerId) {
                        continue
                    }

                    let maxPitchCount = this.playerService.getMaxPitchCountForBullpenRole(pitchingRole.role)

                    let player:Player = this.playerService.get(pitchingRole.playerId)

                    if (maxPitchCount < player.maxPitchCount) {
                        player.maxPitchCount = maxPitchCount
                        this.playerService.put(player)
                    }

                }
            }

        }

    }

    private removePlayerFromLineups(lineups: Lineup[], playerId: string) {

        for (let lineup of lineups) {

            if (lineup.order) {
                for (let i = 0; i < lineup.order.length; i++) {
                    if (lineup.order[i]?._id == playerId) {
                        lineup.order[i] = {
                            position: lineup.order[i].position
                        } as any
                    }
                }
            }

            if (lineup.rotation) {
                for (let i = 0; i < lineup.rotation.length; i++) {
                    if (lineup.rotation[i]?._id == playerId) {
                        lineup.rotation[i] = {} as any
                    }
                }
            }

            if (lineup.availableHitters) {
                lineup.availableHitters = lineup.availableHitters.filter(p => p?._id != playerId)
            }

            if (lineup.availablePitchers) {
                lineup.availablePitchers = lineup.availablePitchers.filter(p => p?.playerId != playerId)
            }

        }

    }

    private isZeroAddressUser(user: User): boolean {
        return user.address?.toLowerCase() == "0x0000000000000000000000000000000000000000"
    }    
    
    public fillAllRosters() {

        let date = new Date(new Date().toUTCString())

        this.schemaService.transaction(() => {

            let league: League = this.leagueService.get(`c3feecd3-e8d9-4417-b30d-07db974c755e`)

            let lastSeason: Season = this.seasonService.get(`fb1f7fd2-10cd-4ef3-9725-e09c225dc642`)
            let currentSeason: Season = this.seasonService.get(`6a3a1c27-1753-43c6-9eed-1768a17ee01a`)

            let teams: Team[] = this.teamService.list(25000, 0)

            console.log(`[FILL ROSTERS] Starting ${teams.length} teams`)

            let index = 0

            for (let team of teams) {

                index++

                console.log(`[FILL ROSTERS] ${index}/${teams.length} team=${team._id}`)

                if (!team.userId) {
                    console.log(`[FILL ROSTERS] ${team._id} skipped (no userId)`)
                    continue
                }

                let user: User = this.userService.get(team.userId)

                let tls: TeamLeagueSeason = this.teamLeagueSeasonService.getByTeamSeason(team, currentSeason)

                if (!tls) {

                    console.log(`[FILL ROSTERS] ${team._id} missing TLS, rolling over`)

                    let previousPLSS: PlayerLeagueSeason[] = this.playerLeagueSeasonService.getMostRecentByTeamSeason(
                        team,
                        lastSeason
                    )

                    console.log(`[FILL ROSTERS] ${team._id} found ${previousPLSS.length} previous PLS`)

                    let rollover = this.ladderService.rolloverTeamToNextSeason(
                        team,
                        lastSeason,
                        currentSeason,
                        league,
                        previousPLSS
                    )

                    tls = rollover.tls

                    console.log(`[FILL ROSTERS] ${team._id} rollover complete. New PLS=${rollover.plss.length}`)
                }

                let plss: PlayerLeagueSeason[] = this.playerLeagueSeasonService.getMostRecentByTeamSeason(
                    team,
                    currentSeason
                )

                console.log(`[FILL ROSTERS] ${team._id} current PLS=${plss.length}`)

                this.fillAndValidateRoster(
                    user,
                    team,
                    tls,
                    plss,
                    currentSeason,
                    date,
                    true
                )

                console.log(`[FILL ROSTERS] ${team._id} roster validated`)
            }

            console.log(`[FILL ROSTERS] Complete`)
        })

    }


}


export {
    TeamTransactionService
}