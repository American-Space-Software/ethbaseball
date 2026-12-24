import { inject, injectable } from "inversify";
import { TeamMarketOffer, Team, Season, PlayerLeagueSeason, Player, TeamLeagueSeason, User, League } from "../../repository/dtos.js";
import { SchemaService } from "./schema-service.js";



import { ContractType, FinanceSeason, GLICKO_SETTINGS, DEFAULT_ROSTER_CONSTRAINTS, TeamMarketOfferStatus, Lineup, DEFAULT_MAX_PITCH_COUNT, PLAYER_LEAGUE_AVERAGE_RATING, NotificationEventType, NotificationChannel, NotificationStatus, NotificationEntityType } from "../enums.js";
import { PlayerLeagueSeasonService } from "./player-league-season-service.js";
import { TeamLeagueSeasonService } from "./team-league-season-service.js";
import { PitchingRoleType, Position } from "baseball-sim-engine";
import { LineupService } from "../lineup-service.js";
import { TeamService } from "./team-service.js";
import { OffchainEventService } from "./offchain-event-service.js";
import { SeasonService } from "./season-service.js";
import { PlayerService } from "./player-service.js";
import { v4 as uuidv4 } from 'uuid';
import { StatService } from "../stat-service.js";
import { FinanceService } from "../finance-service.js";
import dayjs from "dayjs";
import { ethers } from "ethers";
import { PitchingRole } from "baseball-sim-engine";
import { UserService } from "./user-service.js";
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
        private playerService:PlayerService,
        private statService:StatService,
        private userService:UserService,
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
        return this.schemaService.transaction(() => {
            let season = this.seasonService.getMostRecent()
            let pls = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
            if (!pls || pls.teamId || pls.userId) throw new Error("Player is not a free agent.")
            if (user._id != team.userId) throw new Error("Not authorized.")
            let tls = this.teamLeagueSeasonService.getByTeamSeason(team, season)
            if (!tls) throw new Error("Team does not have a season record.")
            this.assertRosterSpace(team, season)
            let daysFreeAgent = this.playerService.getDaysFreeAgent(player, pls.startDate, date)
            let askingPrice = this.playerService.getFreeAgentSalary(player.overallRating, PLAYER_LEAGUE_AVERAGE_RATING, daysFreeAgent)
            if (BigInt(this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)) < BigInt(askingPrice)) {
                throw new Error("Team does not have enough diamonds to sign this player.")
            }
            this.signPlayerContract(player, pls, tls, season, date, false)
            this.assignPlayerToTeamByPLS(player, pls, team, tls, season, date)
            this.offchainEventService.createFreeAgentTransferEvent(team._id, player._id, offChainEventTransactionId)
            this.offchainEventService.createTeamBurnEvent(team._id, askingPrice, offChainEventTransactionId)
            this.saveRoster(team, tls, season)
            this.cancelPendingPlayerBuyOffersIfUserRosterFull(user, season)
        })
    }

    dropPlayer(user: User, player: Player, date: Date) {
        return this.schemaService.transaction(() => {
            let season = this.seasonService.getMostRecent()
            let pls = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
            if (!pls?.teamId) throw new Error("Player is not owned.")
            let team = this.teamService.get(pls.teamId)
            if (!team || team.userId != user._id) throw new Error("Not authorized.")
            let tls = this.teamLeagueSeasonService.getByTeamSeason(team, season)
            let finance = tls.financeSeason
            let dropCost = this.playerService.getCostToDrop(player, finance.totalGamesPlayed + finance.totalGamesRemaining, finance.totalGamesRemaining)
            if (BigInt(this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)) < BigInt(dropCost)) {
                throw new Error("Team does not have enough diamonds to drop this player.")
            }
            this.cancelPendingMarketOffersForPlayer(player)
            this.removePlayerFromLineups(tls.lineups, player._id)
            this.movePlayerToFreeAgency(player, pls, season, date)
            let transactionId = uuidv4()
            this.offchainEventService.createPlayerDropTransferEvent(team._id, player._id, transactionId)
            this.offchainEventService.createTeamBurnEvent(team._id, dropCost, transactionId)
            this.saveRoster(team, tls, season)
        })
    }





    createPlayerSaleListing(user: User, player: Player, listPrice: string): TeamMarketOffer {

        if (BigInt(listPrice) <= BigInt(0)) {
            throw new Error("Diamond amount must be greater than zero.")
        }

        let season: Season = this.seasonService.getMostRecent()
        let pls: PlayerLeagueSeason = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

        if (!pls.teamId || !pls.userId) {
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

        if (!pls?.teamId || !pls.userId) {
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

        if (!pls.teamId || !pls.userId || pls.userId != sellerPaymentTeam.userId) {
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

        if (!pls.teamId || !pls.userId) {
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

        if (!pls?.teamId || !pls.userId) {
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

    cancelPendingMarketOffersForPlayer(player: Player): TeamMarketOffer[] {
        return this.schemaService.transaction(() => {
            let offers = this.teamMarketOfferService.listPendingByPlayerId(player._id)
            let listing = this.teamMarketOfferService.getPendingSaleListingByPlayerId(player._id)
            let pendingOffers = new Map<string, TeamMarketOffer>()

            for (let offer of offers) {
                pendingOffers.set(offer._id, offer)
            }

            if (listing) {
                pendingOffers.set(listing._id, listing)
            }

            let cancelledOffers: TeamMarketOffer[] = []

            for (let offer of pendingOffers.values()) {
                cancelledOffers.push(this.cancelTeamMarketOffer(offer))
            }

            return cancelledOffers
        })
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
        return this.schemaService.transaction(() => {
            tmo = this.teamMarketOfferService.get(tmo._id)
            if (!tmo) throw new Error("Team market offer not found.")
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

            this.assertRosterSpace(buyerPaymentTeam, season)
            let settlementTransactionId = uuidv4()
            let player = this.playerService.get(tmo.salePlayerId)
            let pls = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
            if (!pls?.teamId || pls.userId != tmo.sellerUserId) throw new Error("Player is not owned by the seller.")
            let activeTeam = this.teamService.get(pls.teamId)
            if (!activeTeam || activeTeam.userId != tmo.sellerUserId) throw new Error("Player is assigned to a team not owned by the seller.")
            let sellerTLS = this.teamLeagueSeasonService.getByTeamSeason(activeTeam, season)
            let buyerTLS = this.teamLeagueSeasonService.getByTeamSeason(buyerPaymentTeam, season)
            if (!sellerTLS || !buyerTLS) throw new Error("Team does not have a season record.")
            this.removePlayerFromLineups(sellerTLS.lineups, player._id)
            this.assignPlayerToTeamByPLS(player, pls, buyerPaymentTeam, buyerTLS, season, date)
            this.saveRoster(activeTeam, sellerTLS, season)
            this.saveRoster(buyerPaymentTeam, buyerTLS, season)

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


            tmo.status = TeamMarketOfferStatus.PROCESSED
            tmo.settlementTransactionId = settlementTransactionId

            tmo = this.put(tmo)

            let buyerUser: User = this.userService.get(tmo.buyerUserId)

            this.cancelPendingPlayerBuyOffersIfUserRosterFull(buyerUser, season)

            return tmo
        })
    }

    createForUser(user: User, league: League, season: Season): {team: Team, tls: TeamLeagueSeason} {

        return this.schemaService.transaction(() => {
            let createdTeam = this.teamService.createForUser(user, league, season)
            let roster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(createdTeam.team, season)
            this.fillAndValidateRoster(user, createdTeam.team, createdTeam.tls, roster, season, new Date(season.startDate), true)
            return { team: createdTeam.team, tls: this.teamLeagueSeasonService.getByTeamSeason(createdTeam.team, season)! }
        })

    }

    fillAndValidateRoster(user: User, team: Team, tls: TeamLeagueSeason, roster: PlayerLeagueSeason[], season: Season, date: Date, minimumOnly: boolean) {

        let added = {
            players: [] as Player[],
            plss: [] as PlayerLeagueSeason[]
        }

        let required: Position[] = this.listRequiredRosterSpots(roster)
        if (roster.length + required.length > DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize) {
            throw new Error("Roster requires a player release before missing positions can be filled.")
        }

        let shuffled = required
            .map(value => ({ value, sort: Math.random() }))
            .sort((a, b) => a.sort - b.sort)
            .map(({ value }) => value)

        let offChainEventTransactionId = uuidv4()

        for (let position of shuffled) {

            let assignedPLS: PlayerLeagueSeason

            let freeAgentPlss = this.playerLeagueSeasonService.getFreeAgentsByPosition(position, season, 1, 0)
            let pls:PlayerLeagueSeason
            let player:Player
            if (minimumOnly || freeAgentPlss.length < 1) {
                player = this.playerService.scoutPlayer({
                    onDate: dayjs(date).format("YYYY-MM-DD"),
                    type: position
                })
                this.playerService.createRookieContract(player)
                this.playerService.put(player)
                pls = this.playerLeagueSeasonService.createPlayerLeagueSeason(player, season, 1)
            } else {
                pls = this.playerLeagueSeasonService.getById(freeAgentPlss[0]._id)
                player = this.playerService.get(pls.playerId)
            }
            assignedPLS = this.signAvailablePlayer(user, player, pls, team, tls, season, date, offChainEventTransactionId)

            roster.push(assignedPLS)

            let addedPlayer = this.playerService.get(assignedPLS.playerId)

            added.players.push(addedPlayer)
            added.plss.push(assignedPLS)

        }

        if (shuffled.length > 0) {
            this.saveRoster(team, tls, season)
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

        let teams = this.teamService.getByUser(user)
        if (!teams.length || teams.some(team => this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season).length < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize)) {
            return []
        }

        let offers: TeamMarketOffer[] = this.teamMarketOfferService.listPendingByBuyerUserId( user._id )

        let cancelled: TeamMarketOffer[] = []

        for (const offer of offers) {
            cancelled.push(this.cancelTeamMarketOffer(offer))
        }

        return cancelled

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



    private movePlayerToFreeAgency(player:Player, pls:PlayerLeagueSeason, season:Season, date:Date): PlayerLeagueSeason {

        if (player.contract?.startDate) {
            player.contract.endDate = dayjs(date).format("YYYY-MM-DD")
            let currentYear = player.contract.years.find(year => !year.complete)
            if (currentYear) {
                currentYear.complete = true
                currentYear.endDate = player.contract.endDate
            }
            player.completeContracts = [...(player.completeContracts ?? []), player.contract]
        }
        this.playerService.createFreeAgentContract(player, PLAYER_LEAGUE_AVERAGE_RATING, 0, this.playerService.getYearsContractAsk(player.age))
        player.lastTeamChange = date.toISOString()
        this.playerService.put(player)

        pls.endDate = date.toISOString()

        this.playerLeagueSeasonService.put(pls)

        let nextPLS: PlayerLeagueSeason = {
            _id: uuidv4(),
            playerId: pls.playerId,
            seasonId: season._id,
            seasonIndex: pls.seasonIndex + 1,
            contractYear: null,
            askingPrice: Number(ethers.formatUnits(player.contract.years[0].salary, "ether")),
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

    private signPlayerContract(player:Player, pls:PlayerLeagueSeason, tls:TeamLeagueSeason, season:Season, date:Date, allowRookie:boolean): void {

        if (pls.userId || pls.teamId || player.contract?.startDate) {
            throw new Error("Player is not a free agent.")
        }

        let league = this.leagueService.get(tls.leagueId)
        if (!league) throw new Error("Team does not have a league.")

        if (allowRookie && !player.contract && player.age == 18) {
            this.playerService.createRookieContract(player)
        } else if (!allowRookie || !player.contract?.isRookie) {
            let daysFreeAgent = this.playerService.getDaysFreeAgent(player, pls.startDate, date)
            let years = player.contract && !player.contract.isRookie ? player.contract.years.length : this.playerService.getYearsContractAsk(player.age)
            this.playerService.createFreeAgentContract(player, PLAYER_LEAGUE_AVERAGE_RATING, daysFreeAgent, years)
        }

        this.playerService.signContract(league, player, season, date)
        this.playerService.put(player)
    }

    signAvailablePlayer(user: User, player: Player, pls: PlayerLeagueSeason, team: Team, tls: TeamLeagueSeason, season: Season, date: Date, offChainEventTransactionId: string): PlayerLeagueSeason {
        if (team.userId != user._id && !(team.userId == null && this.isZeroAddressUser(user))) throw new Error("Not authorized.")
        this.assertRosterSpace(team, season)
        this.signPlayerContract(player, pls, tls, season, date, true)
        let assignedPLS = this.assignPlayerToTeamByPLS(player, pls, team, tls, season, date)
        this.offchainEventService.createFreeAgentTransferEvent(team._id, player._id, offChainEventTransactionId)
        if (team.userId) this.cancelPendingPlayerBuyOffersIfUserRosterFull(user, season)
        return assignedPLS
    }

    private assertRosterSpace(team:Team, season:Season): void {
        if (this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season).length >= DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize) {
            throw new Error("Team roster is full.")
        }
    }

    private saveRoster(team:Team, tls:TeamLeagueSeason, season:Season): void {
        let roster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)
        this.teamService.setLineupValidityAllowTiredStarters(team, tls, roster)
        if (tls.city && tls.stadium && tls.league) {
            this.financeService.setFinancialProjections(tls, tls.league, tls.city, tls.stadium, this.financeService.calculateProjectedPayroll(roster), team.developmentStrategy.budgetPercent)
        }
        this.teamLeagueSeasonService.put(tls)
    }

    private assignPlayerToTeamByPLS(player: Player, pls: PlayerLeagueSeason, team: Team, tls: TeamLeagueSeason, season: Season, date: Date): PlayerLeagueSeason {

        let contractYear = pls.contractYear ?? player.contract?.years.find(year => !year.complete && year.startDate)
        if (!contractYear?.salary) throw new Error("Player does not have a signed contract year.")
        this.assertRosterSpace(team, season)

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
            contractYear: contractYear,
            askingPrice: null,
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
        nextPLS.userId = team.userId
        nextPLS.teamId = team._id


        nextPLS = this.playerLeagueSeasonService.put(nextPLS)

        player.lastTeamChange = date.toISOString()
        this.playerService.put(player)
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

        let season = this.seasonService.getMostRecent()
        if (!season || season.isComplete) throw new Error("No active season.")

        this.schemaService.transaction(() => {
            let tlss = this.teamLeagueSeasonService.listBySeason(season)
            for (let tls of tlss) {
                let team = this.teamService.get(tls.teamId)
                let user = team.userId ? this.userService.get(team.userId) : this.userService.getOrCreateBotUser()
                let roster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)
                this.fillAndValidateRoster(user, team, tls, roster, season, new Date(season.startDate), true)
            }
        })
    }



}


export {
    TeamTransactionService
}