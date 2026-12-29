import { inject, injectable } from "inversify";
import { TeamMarketOffer, Team, Season, PlayerLeagueSeason, Player, TeamLeagueSeason, User, League } from "../../repository/dtos.js";
import { SchemaService } from "./schema-service.js";



import { FREE_AGENT_DAYS_TO_FLOOR, ContractType, FinanceSeason, GLICKO_SETTINGS, DEFAULT_ROSTER_CONSTRAINTS, TeamMarketOfferStatus, Lineup, DEFAULT_MAX_PITCH_COUNT, PLAYER_LEAGUE_AVERAGE_RATING, NotificationEventType, NotificationChannel, NotificationStatus, NotificationEntityType } from "../enums.js";
import { PlayerLeagueSeasonService } from "./player-league-season-service.js";
import { TeamLeagueSeasonService } from "./team-league-season-service.js";
import { HitResultCount, PitchResultCount, PitchingRoleType, Position } from "baseball-sim-engine";
import { LineupService } from "../lineup-service.js";
import { TeamService } from "./team-service.js";
import { OffchainEventService } from "./offchain-event-service.js";
import { SeasonService } from "./season-service.js";
import { PlayerService } from "./player-service.js";
import { v4 as uuidv4 } from 'uuid';
import { StatService } from "../stat-service.js";
import { FinanceService, MAX_DEVELOPMENT_BUDGET_PERCENT } from "../finance-service.js";
import dayjs from "dayjs";
import { ethers } from "ethers";
import { PitchingRole } from "baseball-sim-engine";
import { UserService } from "./user-service.js";
import { LeagueService } from "./league-service.js";
import { TeamMarketOfferService } from "./team-market-offer-service.js";
import { NotificationRepository } from "../../repository/notification-repository.js";


const TRADE_OFFER_EXPIRATION_DAYS = 7

@injectable()
class TeamTransactionService {

    @inject(SchemaService)
    private schemaService:SchemaService

    @inject("NotificationRepository")
    private notificationRepository: NotificationRepository

    constructor(private playerLeagueSeasonService:PlayerLeagueSeasonService, private teamLeagueSeasonService:TeamLeagueSeasonService, private lineupService:LineupService, private teamService:TeamService, private offchainEventService:OffchainEventService, private seasonService:SeasonService, private playerService:PlayerService, private statService:StatService, private userService:UserService, private leagueService:LeagueService, private financeService:FinanceService, private teamMarketOfferService:TeamMarketOfferService,) {}

    get(_id:string) : TeamMarketOffer | undefined {
        return this.teamMarketOfferService.get(_id)
    }

    put(tmo:TeamMarketOffer) : TeamMarketOffer {
        return this.teamMarketOfferService.put(tmo)
    }

    updateDevelopmentBudget(team:Team, season:Season, budgetPercent:number): void {

        this.schemaService.transaction(() => {

            if (!Number.isInteger(budgetPercent) || budgetPercent < 0 || budgetPercent > MAX_DEVELOPMENT_BUDGET_PERCENT) {
                throw new Error("Invalid player development budget percentage.")
            }

            let currentTeam = this.teamService.get(team._id)
            if (!currentTeam) throw new Error("Team not found.")

            let tls = this.teamLeagueSeasonService.getByTeamSeason(currentTeam, season)
            if (!tls || !tls.league) throw new Error("Team does not have a league season record.")

            let roster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(currentTeam, season)

            this.financeService.setFinancialProjections(tls, tls.league, tls.city, tls.stadium, this.financeService.calculateProjectedPayroll(roster), budgetPercent)

            currentTeam.developmentStrategy.budgetPercent = budgetPercent

            this.teamService.put(currentTeam)
            this.teamLeagueSeasonService.put(tls)

        })

    }

    public signFreeAgent(team:Team, player:Player, season:Season, date:Date, offChainEventTransactionId:string = uuidv4(), initialDraft:boolean = false): PlayerLeagueSeason {

        return this.schemaService.transaction(() => {

            let currentTeam = this.teamService.get(team._id)
            if (!currentTeam) throw new Error("Team not found.")

            let currentPlayer = this.playerService.get(player._id)
            if (!currentPlayer) throw new Error("Player not found.")

            let pls = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(currentPlayer, season)
            if (!pls || pls.teamId || pls.userId || currentPlayer.contract?.startDate || currentPlayer.isRetired) {
                throw new Error("Player is not a free agent.")
            }

            let tls = this.teamLeagueSeasonService.getByTeamSeason(currentTeam, season)
            if (!tls) throw new Error("Team does not have a season record.")

            let assignedPLS = this.signFreeAgentForTeam(currentPlayer, pls, currentTeam, tls, season, date, offChainEventTransactionId, initialDraft)

            this.saveRoster(currentTeam, tls, season)
            this.cancelPendingPlayerBuyOffersIfTeamRosterFull(currentTeam, season)

            return assignedPLS

        })

    }

    public dropPlayer(team:Team, player:Player, season:Season, date:Date): void {

        this.schemaService.transaction(() => {

            let currentTeam = this.teamService.get(team._id)
            if (!currentTeam) throw new Error("Team not found.")

            let currentPlayer = this.playerService.get(player._id)
            if (!currentPlayer) throw new Error("Player not found.")

            let pls = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(currentPlayer, season)
            if (!pls?.teamId) throw new Error("Player is not owned.")
            if (pls.teamId != currentTeam._id) throw new Error("Player is not on this team.")

            let tls = this.teamLeagueSeasonService.getByTeamSeason(currentTeam, season)
            if (!tls) throw new Error("Team does not have a season record.")

            this.dropPlayerFromTeam(currentPlayer, pls, currentTeam, tls, season, date)
            this.saveRoster(currentTeam, tls, season)

        })

    }

    public replacePlayer(team:Team, outgoing:Player, incoming:Player, season:Season, date:Date): PlayerLeagueSeason {

        return this.schemaService.transaction(() => {

            let currentTeam = this.teamService.get(team._id)
            if (!currentTeam) throw new Error("Team not found.")

            let currentOutgoing = this.playerService.get(outgoing._id)
            let currentIncoming = this.playerService.get(incoming._id)
            if (!currentOutgoing || !currentIncoming) throw new Error("Player not found.")

            let outgoingPLS = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(currentOutgoing, season)
            if (!outgoingPLS || outgoingPLS.teamId != currentTeam._id) throw new Error("Outgoing player is not on this team.")

            let incomingPLS = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(currentIncoming, season)
            if (!incomingPLS || incomingPLS.teamId || incomingPLS.userId || currentIncoming.contract?.startDate || currentIncoming.isRetired) {
                throw new Error("Incoming player is not an available free agent.")
            }

            let tls = this.teamLeagueSeasonService.getByTeamSeason(currentTeam, season)
            if (!tls) throw new Error("Team does not have a season record.")

            let roster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(currentTeam, season)
            let finalRoster = roster.filter(pls => pls.playerId != outgoingPLS.playerId)
            finalRoster.push(incomingPLS)

            if (outgoingPLS.primaryPosition != incomingPLS.primaryPosition && this.teamService.listRequiredRosterSpots(finalRoster).length > 0) {
                throw new Error("Replacement would leave required roster positions unfilled.")
            }

            let finance = tls.financeSeason
            let dropCost = BigInt(this.playerService.getCostToDrop(currentOutgoing, finance.totalGamesPlayed + finance.totalGamesRemaining, finance.totalGamesRemaining))
            let league = this.leagueService.get(tls.leagueId)
            if (!league) throw new Error("Team does not have a league.")
            incomingPLS.player = currentIncoming
            let quote = this.playerService.getFreeAgentQuote(incomingPLS, date, league.rank)
            let signingCost = quote.signingCost
            if (!this.financeService.canSupportPayrollChange(finance, this.financeService.calculateProjectedPayroll(roster), quote.salary - BigInt(outgoingPLS.contractYear?.salary ?? "0"))) throw new Error("Team payroll budget exceeded.")
            let balance = BigInt(this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, currentTeam._id))

            if (balance < dropCost + signingCost) {
                throw new Error("Team does not have enough diamonds to replace this player.")
            }

            this.dropPlayerFromTeam(currentOutgoing, outgoingPLS, currentTeam, tls, season, date)
            let assignedPLS = this.signFreeAgentForTeam(currentIncoming, incomingPLS, currentTeam, tls, season, date, uuidv4(), false, true)

            this.saveRoster(currentTeam, tls, season)

            this.cancelPendingPlayerBuyOffersIfTeamRosterFull(currentTeam, season)

            return assignedPLS

        })

    }

    private signFreeAgentForTeam(player:Player, pls:PlayerLeagueSeason, team:Team, tls:TeamLeagueSeason, season:Season, date:Date, offChainEventTransactionId:string, initialDraft:boolean = false, replacement:boolean = false): PlayerLeagueSeason {

        this.assertRosterSpace(team, season)

        let league = this.leagueService.get(tls.leagueId)
        if (!league) throw new Error("Team does not have a league.")
        pls.player = player
        let quote = this.playerService.getFreeAgentQuote(pls, date, league.rank, initialDraft)

        let roster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)
        let requiredBefore = this.teamService.listRequiredRosterSpots(roster).length
        let requiredAfter = this.teamService.listRequiredRosterSpots([...roster, pls]).length
        let emergencySigning = !initialDraft && !replacement && this.playerService.isUnsignedPreArbitrationPlayer(player) &&
            quote.signingCost == 0n && quote.salary == this.playerService.getRookieSalary(league.rank) && requiredAfter < requiredBefore
        if (BigInt(this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)) < quote.signingCost && !emergencySigning) throw new Error("Team does not have enough diamonds to sign this player.")
        if (!replacement && !emergencySigning && !this.financeService.canSupportPayrollChange(tls.financeSeason, this.financeService.calculateProjectedPayroll(roster), quote.salary)) throw new Error("Team payroll budget exceeded.")

        this.signPlayerContract(player, pls, tls, season, date, !!player.contract?.isRookie, initialDraft)
        let assignedPLS = this.assignPlayerToTeamByPLS(player, pls, team, tls, season, date)

        this.offchainEventService.createFreeAgentTransferEvent(team._id, player._id, offChainEventTransactionId)
        if (quote.signingCost > 0n) this.offchainEventService.createTeamBurnEvent(team._id, quote.signingCost.toString(), offChainEventTransactionId)

        return assignedPLS

    }

    private dropPlayerFromTeam(player:Player, pls:PlayerLeagueSeason, team:Team, tls:TeamLeagueSeason, season:Season, date:Date): void {

        let finance = tls.financeSeason
        let dropCost = this.playerService.getCostToDrop(player, finance.totalGamesPlayed + finance.totalGamesRemaining, finance.totalGamesRemaining)

        if (BigInt(this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)) < BigInt(dropCost)) {
            throw new Error("Team does not have enough diamonds to drop this player.")
        }

        this.cancelPendingMarketOffersForPlayer(player)
        let roster = team.userId ? [] : this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)
        this.removePlayerFromLineups(tls.lineups, player._id, roster)
        this.movePlayerToFreeAgency(player, pls, season, date)

        let transactionId = uuidv4()
        this.offchainEventService.createPlayerDropTransferEvent(team._id, player._id, transactionId)
        this.offchainEventService.createTeamBurnEvent(team._id, dropCost, transactionId)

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

        if (tmo.buyerUserId || tmo.buyerPaymentTeamId) {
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

        if (!pls?.teamId) {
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

        let sellerPaymentTeam: Team = this.teamService.get(pls.teamId)

        if (pls.userId) {
            let sellerUser: User = this.userService.get(pls.userId)
            let sellerTeams: Team[] = this.teamService.getByUser(sellerUser)
            sellerPaymentTeam = sellerTeams[0]
        }

        if (!sellerPaymentTeam) {
            throw new Error("Seller does not have a team.")
        }

        let tmo = this.createPrivatePlayerBuyOffer(buyerPaymentTeam, sellerPaymentTeam, player, diamondAmount)

        if (tmo.sellerUserId) {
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
        }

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

    public createPrivatePlayerBuyOffer(buyerPaymentTeam:Team, sellerPaymentTeam:Team, player:Player | Player[], diamondAmount:string, date?:Date, sellerInitiated:boolean = false, exchangePlayers:Player[] = []): TeamMarketOffer {

        return this.schemaService.transaction(() => {

            buyerPaymentTeam = this.teamService.get(buyerPaymentTeam._id)
            sellerPaymentTeam = this.teamService.get(sellerPaymentTeam._id)
            if (!buyerPaymentTeam || !sellerPaymentTeam) throw new Error("Team not found.")

            let season = this.seasonService.getMostRecent()
            if (Array.isArray(player) || exchangePlayers.length) {
                let salePlayers = Array.isArray(player) ? player : [player]
                let existing = this.teamMarketOfferService.listPendingByBuyerTeamId(buyerPaymentTeam._id)
                if (existing.some(offer => offer.sellerPaymentTeamId == sellerPaymentTeam._id &&
                    offer.salePlayerIds.length == salePlayers.length && offer.exchangePlayerIds.length == exchangePlayers.length &&
                    salePlayers.every(p => offer.salePlayerIds.includes(p._id)) && exchangePlayers.every(p => offer.exchangePlayerIds.includes(p._id)))) {
                    throw new Error("Buyer already has a pending offer for this package.")
                }
                return this.createTeamMarketOffer(buyerPaymentTeam, sellerPaymentTeam, salePlayers, diamondAmount, date, sellerInitiated, exchangePlayers)
            }
            let pls = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

            if (!pls?.teamId) throw new Error("Player is not owned by the seller.")

            let activeTeam = this.teamService.get(pls.teamId)
            if (!activeTeam || pls.userId != sellerPaymentTeam.userId || activeTeam.userId != sellerPaymentTeam.userId || (!sellerPaymentTeam.userId && activeTeam._id != sellerPaymentTeam._id)) {
                throw new Error("Player is not owned by the seller.")
            }

            if (buyerPaymentTeam._id == sellerPaymentTeam._id || buyerPaymentTeam._id == activeTeam._id) {
                throw new Error("Buyer and seller payment teams cannot be the same.")
            }

            if (buyerPaymentTeam.userId && buyerPaymentTeam.userId == sellerPaymentTeam.userId) {
                throw new Error("Cannot create a buy offer for your own player.")
            }

            let existingOffers = buyerPaymentTeam.userId
                ? this.teamMarketOfferService.listPendingByBuyerUserIdAndPlayerId(buyerPaymentTeam.userId, player._id)
                : this.teamMarketOfferService.listPendingByBuyerTeamId(buyerPaymentTeam._id, player._id)

            if (existingOffers.length) throw new Error("Buyer already has a pending offer for this player.")

            return this.createTeamMarketOffer(buyerPaymentTeam, sellerPaymentTeam, player, diamondAmount, date, sellerInitiated)

        })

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

        return [this.cancelTeamMarketOffer(saleListing)]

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

        tmo = this.teamMarketOfferService.get(tmo._id)
        if (!tmo) throw new Error("Team market offer not found.")

        if (tmo.status != TeamMarketOfferStatus.PENDING) {
            throw new Error("Team market offer is not pending.")
        }

        if (tmo.expires && new Date(tmo.expires).getTime() <= date.getTime()) {
            throw new Error("Team market offer has expired.")
        }

        if (!tmo.buyerPaymentTeamId || tmo.initiatingTeamId != tmo.buyerPaymentTeamId) {
            throw new Error("Team market offer is not a private buy offer.")
        }

        if (tmo.salePlayerIds.length != 1 || tmo.exchangePlayerIds.length || tmo.salePlayerIds[0] != player._id) {
            throw new Error("Team market offer is not for this player.")
        }

        if (tmo.sellerUserId != user._id) {
            throw new Error("Not authorized.")
        }

        let pendingOffers: TeamMarketOffer[] = this.teamMarketOfferService.listPendingByPlayerId(player._id)

        let highestOffer: TeamMarketOffer = tmo

        for (const offer of pendingOffers) {

            if (
                (!offer.expires || new Date(offer.expires).getTime() > date.getTime()) &&
                offer.buyerPaymentTeamId &&
                offer.initiatingTeamId == offer.buyerPaymentTeamId &&
                offer.sellerUserId == user._id &&
                offer.salePlayerIds.length == 1 && !offer.exchangePlayerIds.length && offer.salePlayerIds[0] == player._id &&
                BigInt(offer.diamondAmount) > BigInt(highestOffer.diamondAmount)
            ) {
                highestOffer = offer
            }

        }

        let sellerPaymentTeam = this.teamService.get(highestOffer.sellerPaymentTeamId)
        if (!sellerPaymentTeam || sellerPaymentTeam.userId != user._id) throw new Error("Not authorized.")

        let acceptedOffer = this.acceptAndProcessTeamMarketOffer(sellerPaymentTeam, highestOffer, date)

        if (acceptedOffer.buyerUserId) {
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
        }

        return acceptedOffer

    }



    createTeamMarketOffer(buyerPaymentTeam: Team | undefined, sellerPaymentTeam: Team, salePlayer: Player | Player[], diamondAmount: string, date?:Date, sellerInitiated:boolean = false, exchangePlayers:Player[] = []): TeamMarketOffer {

        return this.schemaService.transaction(() => {

            if (!buyerPaymentTeam && BigInt(diamondAmount) <= BigInt(0)) {
                throw new Error("Diamond amount must be greater than zero.")
            }

            if (buyerPaymentTeam && buyerPaymentTeam._id == sellerPaymentTeam._id) {
                throw new Error("Buyer and seller payment teams cannot be the same.")
            }

            if (buyerPaymentTeam && (Array.isArray(salePlayer) || exchangePlayers.length)) {
                let sale = Array.isArray(salePlayer) ? salePlayer : [salePlayer]
                this.validateTradePackage(buyerPaymentTeam, sellerPaymentTeam, sale.map(player => player._id), exchangePlayers.map(player => player._id), this.seasonService.getMostRecent())
            }
            let tmo: TeamMarketOffer = {
                _id: uuidv4(),
                initiatingTeamId: sellerInitiated ? sellerPaymentTeam._id : buyerPaymentTeam?._id ?? sellerPaymentTeam._id,
                buyerUserId: buyerPaymentTeam?.userId ?? null,
                sellerUserId: sellerPaymentTeam.userId ?? null,
                buyerPaymentTeamId: buyerPaymentTeam?._id ?? null,
                sellerPaymentTeamId: sellerPaymentTeam._id,
                salePlayerIds: (Array.isArray(salePlayer) ? salePlayer : [salePlayer]).map(player => player._id),
                exchangePlayerIds: exchangePlayers.map(player => player._id),
                diamondAmount: diamondAmount,
                status: TeamMarketOfferStatus.PENDING,
                settlementTransactionId: null,
                expires: buyerPaymentTeam ? dayjs(date ?? this.playerService.getSimulationDate()).add(TRADE_OFFER_EXPIRATION_DAYS, "day").toISOString() : null,
                lastUpdated: null,
                dateCreated: null
            }

            BigInt(diamondAmount)

            return this.put(tmo)

        })

    }

    public cancelExpiredMarketOffers(date:Date): TeamMarketOffer[] {

        return this.schemaService.transaction(() => {

            let offers = this.teamMarketOfferService.listExpiredPendingOffers(date)
            let cancelled:TeamMarketOffer[] = []

            for (let offer of offers) {
                cancelled.push(this.cancelTeamMarketOffer(offer))
            }

            return cancelled

        })

    }

    public cleanUpCancelledMarketOffers(): void {

        this.schemaService.transaction(() => {
            this.teamMarketOfferService.deleteSettledCancelledOffers()
        })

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

        return this.schemaService.transaction(() => {

            let currentOffer = this.teamMarketOfferService.get(tmo._id)
            if (!currentOffer) throw new Error("Team market offer not found.")
            tmo = currentOffer

            if (tmo.status != TeamMarketOfferStatus.PENDING) {
                throw new Error("Team market offer is not pending.")
            }

            tmo.status = TeamMarketOfferStatus.CANCELLED

            return this.put(tmo)

        })

    }

    public acceptAndProcessTeamMarketOffer(acceptingTeam:Team, tmo:TeamMarketOffer, date:Date): TeamMarketOffer {
        return this.schemaService.transaction(() => {
            tmo = this.teamMarketOfferService.get(tmo._id)
            if (!tmo) throw new Error("Team market offer not found.")
            if (tmo.status != TeamMarketOfferStatus.PENDING) {
                throw new Error("Team market offer is not pending.")
            }

            if (tmo.expires && new Date(tmo.expires).getTime() <= date.getTime()) {
                throw new Error("Team market offer has expired.")
            }

            if (!tmo.buyerPaymentTeamId) {
                throw new Error("Team market offer is not a private buy offer.")
            }

            if (acceptingTeam._id != (tmo.initiatingTeamId == tmo.buyerPaymentTeamId ? tmo.sellerPaymentTeamId : tmo.buyerPaymentTeamId)) {
                throw new Error("Not authorized.")
            }

            let season: Season = this.seasonService.getMostRecent()

            let buyerPaymentTeam: Team = this.teamService.get(tmo.buyerPaymentTeamId)
            let sellerPaymentTeam: Team = this.teamService.get(tmo.sellerPaymentTeamId)

            if (!buyerPaymentTeam || buyerPaymentTeam.userId != tmo.buyerUserId) {
                throw new Error("Buyer payment team is not owned by the buyer.")
            }

            if (!sellerPaymentTeam || sellerPaymentTeam.userId != tmo.sellerUserId) {
                throw new Error("Seller payment team is not owned by the seller.")
            }

            if (tmo.salePlayerIds.length != 1 || tmo.exchangePlayerIds.length) {
                return this.settleTradePackage(buyerPaymentTeam, sellerPaymentTeam, tmo, season, date)
            }

            this.assertRosterSpace(buyerPaymentTeam, season)
            let settlementTransactionId = uuidv4()
            let player = this.playerService.get(tmo.salePlayerIds[0])
            if (!player || player.isRetired) throw new Error("Player is not available.")
            let pls = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
            if (!pls?.teamId || pls.userId != tmo.sellerUserId) throw new Error("Player is not owned by the seller.")
            let activeTeam = this.teamService.get(pls.teamId)
            if (!activeTeam || activeTeam.userId != tmo.sellerUserId || (!tmo.sellerUserId && activeTeam._id != sellerPaymentTeam._id)) throw new Error("Player is assigned to a team not owned by the seller.")
            if (buyerPaymentTeam._id == activeTeam._id || buyerPaymentTeam._id == sellerPaymentTeam._id || (buyerPaymentTeam.userId && buyerPaymentTeam.userId == sellerPaymentTeam.userId)) {
                throw new Error("Buyer and seller cannot be the same.")
            }
            let sellerTLS = this.teamLeagueSeasonService.getByTeamSeason(activeTeam, season)
            let buyerTLS = this.teamLeagueSeasonService.getByTeamSeason(buyerPaymentTeam, season)
            if (!sellerTLS || !buyerTLS) throw new Error("Team does not have a season record.")
            let buyerRoster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(buyerPaymentTeam, season)
            if (!this.financeService.canSupportPayrollChange(buyerTLS.financeSeason, this.financeService.calculateProjectedPayroll(buyerRoster), BigInt(pls.contractYear?.salary ?? "0"))) throw new Error("Team payroll budget exceeded.")
            let roster = activeTeam.userId ? [] : this.playerLeagueSeasonService.getMostRecentByTeamSeason(activeTeam, season)
            this.removePlayerFromLineups(sellerTLS.lineups, player._id, roster)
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

            if (saleListing && saleListing._id != tmo._id && (saleListing.sellerPaymentTeamId == sellerPaymentTeam._id || (tmo.sellerUserId && saleListing.sellerUserId == tmo.sellerUserId))) {
                this.cancelTeamMarketOffer(saleListing)
            }

            let amount = BigInt(tmo.diamondAmount)
            if (amount != 0n) {
                let payer = amount > 0n ? buyerPaymentTeam : sellerPaymentTeam
                let recipient = amount > 0n ? sellerPaymentTeam : buyerPaymentTeam
                let payment = (amount < 0n ? -amount : amount).toString()
                let balance = this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, payer._id)
                if (BigInt(balance) < BigInt(payment)) throw new Error(amount > 0n ? "Buyer does not have enough diamonds." : "Seller does not have enough diamonds.")
                this.offchainEventService.createTeamBurnEvent(payer._id, payment, settlementTransactionId)
                this.offchainEventService.createTeamMintEvent(recipient._id, payment, {
                    type: "team-market-offer-accepted",
                    teamMarketOfferId: tmo._id
                }, settlementTransactionId)
            }

            tmo.status = TeamMarketOfferStatus.PROCESSED
            tmo.settlementTransactionId = settlementTransactionId

            tmo = this.put(tmo)

            this.cancelPendingPlayerBuyOffersIfTeamRosterFull(buyerPaymentTeam, season)

            return tmo
        })
    }

    private validateTradePackage(buyer:Team, seller:Team, saleIds:string[], exchangeIds:string[], season:Season): { sale:PlayerLeagueSeason[], exchange:PlayerLeagueSeason[], buyerRoster:PlayerLeagueSeason[], sellerRoster:PlayerLeagueSeason[] } {
        if (buyer._id == seller._id || (buyer.userId && buyer.userId == seller.userId)) throw new Error("Buyer and seller cannot be the same.")
        let ids = [...saleIds, ...exchangeIds]
        if (!ids.length || new Set(ids).size != ids.length) throw new Error("Invalid trade player package.")
        let buyerRoster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(buyer, season)
        let sellerRoster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(seller, season)
        let load = (playerIds:string[], roster:PlayerLeagueSeason[], team:Team): PlayerLeagueSeason[] => playerIds.map(id => {
            let player = this.playerService.get(id)
            let pls = roster.find(record => record.playerId == id)
            if (!player || player.isRetired || !pls || pls.teamId != team._id || pls.userId != team.userId || pls.contractYear?.salary == null) throw new Error("Trade player is not available or owned by the offering team.")
            return { ...pls, player: player }
        })
        return {
            sale: load(saleIds, sellerRoster, seller),
            exchange: load(exchangeIds, buyerRoster, buyer),
            buyerRoster: buyerRoster,
            sellerRoster: sellerRoster
        }
    }

    private settleTradePackage(buyer:Team, seller:Team, offer:TeamMarketOffer, season:Season, date:Date): TeamMarketOffer {
        let { sale, exchange, buyerRoster, sellerRoster } = this.validateTradePackage(buyer, seller, offer.salePlayerIds, offer.exchangePlayerIds, season)
        let buyerTLS = this.teamLeagueSeasonService.getByTeamSeason(buyer, season)
        let sellerTLS = this.teamLeagueSeasonService.getByTeamSeason(seller, season)
        if (!buyerTLS || !sellerTLS) throw new Error("Team does not have a season record.")
        let amount = BigInt(offer.diamondAmount)
        let salary = (players:PlayerLeagueSeason[]) => players.reduce((total, pls) => total + BigInt(pls.contractYear.salary), 0n)
        let check = (team:Team, tls:TeamLeagueSeason, roster:PlayerLeagueSeason[], outgoing:PlayerLeagueSeason[], incoming:PlayerLeagueSeason[], payment:bigint) => {
            let remaining = roster.filter(pls => !outgoing.some(player => player.playerId == pls.playerId))
            let finalRoster = [...remaining, ...incoming]
            let max = DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize
            if (finalRoster.length > max || finalRoster.length + this.teamService.listRequiredRosterSpots(finalRoster).length > max) throw new Error("Team roster capacity exceeded.")
            if (!team.userId && (this.teamService.listRequiredRosterSpots(finalRoster).length > this.teamService.listRequiredRosterSpots(roster).length ||
                outgoing.some(pls => pls.primaryPosition != Position.PITCHER && !finalRoster.some(player => player.primaryPosition == pls.primaryPosition)))) throw new Error("Trade creates a required roster vacancy.")
            if (!this.financeService.canSupportPayrollChange(tls.financeSeason, this.financeService.calculateProjectedPayroll(roster), salary(incoming) - salary(outgoing))) throw new Error("Team payroll budget exceeded.")
            if (payment > 0n && BigInt(this.offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)) < payment) throw new Error("Team does not have enough diamonds.")
            return remaining
        }
        let buyerRemaining = check(buyer, buyerTLS, buyerRoster, exchange, sale, amount)
        let sellerRemaining = check(seller, sellerTLS, sellerRoster, sale, exchange, -amount)
        let settlementId = uuidv4()

        // Remove both outgoing packages before filling the vacated lineup slots.
        for (let pls of sale) this.removePlayerFromLineups(sellerTLS.lineups, pls.playerId, seller.userId ? [] : sellerRemaining)
        for (let pls of exchange) this.removePlayerFromLineups(buyerTLS.lineups, pls.playerId, buyer.userId ? [] : buyerRemaining)
        for (let pls of sale) {
            this.assignPlayerToTeamByPLS(pls.player, pls, buyer, buyerTLS, season, date, true)
            this.offchainEventService.createPlayerTransferEvent(seller._id, buyer._id, pls.playerId, settlementId)
        }
        for (let pls of exchange) {
            this.assignPlayerToTeamByPLS(pls.player, pls, seller, sellerTLS, season, date, true)
            this.offchainEventService.createPlayerTransferEvent(buyer._id, seller._id, pls.playerId, settlementId)
        }
        if (!buyer.userId) this.teamService.optimizeLineup(buyer, buyerTLS, this.playerLeagueSeasonService.getMostRecentByTeamSeason(buyer, season), date)
        if (!seller.userId) this.teamService.optimizeLineup(seller, sellerTLS, this.playerLeagueSeasonService.getMostRecentByTeamSeason(seller, season), date)
        this.saveRoster(buyer, buyerTLS, season)
        this.saveRoster(seller, sellerTLS, season)
        if (amount != 0n) {
            let payer = amount > 0n ? buyer : seller
            let recipient = amount > 0n ? seller : buyer
            let payment = (amount > 0n ? amount : -amount).toString()
            this.offchainEventService.createTeamBurnEvent(payer._id, payment, settlementId)
            this.offchainEventService.createTeamMintEvent(recipient._id, payment, { type: "team-market-offer-accepted", teamMarketOfferId: offer._id }, settlementId)
        }
        offer.status = TeamMarketOfferStatus.PROCESSED
        offer.settlementTransactionId = settlementId
        offer = this.put(offer)
        for (let pls of [...sale, ...exchange]) this.cancelPendingMarketOffersForPlayer(pls.player)
        this.cancelPendingPlayerBuyOffersIfTeamRosterFull(buyer, season)
        this.cancelPendingPlayerBuyOffersIfTeamRosterFull(seller, season)
        return offer
    }

    createForUser(user: User, league: League, season: Season): {team: Team, tls: TeamLeagueSeason} {

        return this.schemaService.transaction(() => {
            return this.teamService.createForUser(user, league, season)
        })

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

    public cancelPendingPlayerBuyOffersIfTeamRosterFull(team:Team, season:Season): TeamMarketOffer[] {

        if (team.userId) {
            let user = this.userService.get(team.userId)
            return this.cancelPendingPlayerBuyOffersIfUserRosterFull(user, season)
        }

        return this.schemaService.transaction(() => {

            if (this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season).length < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize) {
                return []
            }

            let offers = this.teamMarketOfferService.listPendingByBuyerTeamId(team._id)
            let cancelled:TeamMarketOffer[] = []

            for (let offer of offers) {
                if (offer.salePlayerIds.length > offer.exchangePlayerIds.length) cancelled.push(this.cancelTeamMarketOffer(offer))
            }

            return cancelled

        })

    }

    cancelPendingPlayerBuyOffersIfUserRosterFull(user: User, season: Season): TeamMarketOffer[] {

        let teams = this.teamService.getByUser(user)
        if (!teams.length || teams.some(team => this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season).length < DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize)) {
            return []
        }

        let offers: TeamMarketOffer[] = this.teamMarketOfferService.listPendingByBuyerUserId( user._id )

        let cancelled: TeamMarketOffer[] = []

        for (const offer of offers) {
            if (offer.salePlayerIds.length > offer.exchangePlayerIds.length) cancelled.push(this.cancelTeamMarketOffer(offer))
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
            overallRating: player.overallRating,
            hittingRatings: player.hittingRatings,
            pitchRatings: player.pitchRatings,
            ratingHistory: this.playerLeagueSeasonService.createRatingHistory(player, this.playerLeagueSeasonService.getSeasonDay(date, season)),
            potentialOverallRating: pls.potentialOverallRating,
            potentialHittingRatings: pls.potentialHittingRatings,
            potentialPitchRatings: pls.potentialPitchRatings,
            startDate: date.toISOString(),
            endDate: season.endDate,
            seasonStats: structuredClone(pls.seasonStats),
            stats: {
                hitting: this.statService.mergeHitResultsToStatLine({} as HitResultCount, {} as HitResultCount),
                pitching: this.statService.mergePitchResultsToStatLine({} as PitchResultCount, {} as PitchResultCount)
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

    private signPlayerContract(player:Player, pls:PlayerLeagueSeason, tls:TeamLeagueSeason, season:Season, date:Date, allowRookie:boolean, initialDraft:boolean = false): void {

        if (pls.userId || pls.teamId || player.contract?.startDate) {
            throw new Error("Player is not a free agent.")
        }

        let league = this.leagueService.get(tls.leagueId)
        if (!league) throw new Error("Team does not have a league.")

        if (allowRookie && !player.contract && player.age == 18) {
            this.playerService.createRookieContract(player)
        } else if (!allowRookie || !player.contract?.isRookie) {
            let daysFreeAgent = initialDraft ? FREE_AGENT_DAYS_TO_FLOOR : this.playerService.getDaysFreeAgent(player, pls.startDate, date)
            let years = player.contract && !player.contract.isRookie ? player.contract.years.length : this.playerService.getYearsContractAsk(player.age)
            this.playerService.createFreeAgentContract(player, PLAYER_LEAGUE_AVERAGE_RATING, daysFreeAgent, years, league.rank)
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
        this.cancelPendingPlayerBuyOffersIfTeamRosterFull(team, season)
        return assignedPLS
    }

    private assertRosterSpace(team:Team, season:Season): void {
        if (this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season).length >= DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize) {
            throw new Error("Team roster is full.")
        }
    }

    public saveRoster(team:Team, tls:TeamLeagueSeason, season:Season): void {
        let roster = this.playerLeagueSeasonService.getMostRecentByTeamSeason(team, season)
        this.teamService.setLineupValidityAllowTiredStarters(team, tls, roster)
        if (tls.city && tls.stadium && tls.league) {
            this.financeService.setFinancialProjections(tls, tls.league, tls.city, tls.stadium, this.financeService.calculateProjectedPayroll(roster), team.developmentStrategy.budgetPercent)
        }
        this.teamLeagueSeasonService.put(tls)
    }

    private assignPlayerToTeamByPLS(player: Player, pls: PlayerLeagueSeason, team: Team, tls: TeamLeagueSeason, season: Season, date: Date, rosterValidated:boolean = false): PlayerLeagueSeason {

        let contractYear = pls.contractYear ?? player.contract?.years.find(year => !year.complete && year.startDate)
        if (!contractYear?.salary) throw new Error("Player does not have a signed contract year.")
        if (!rosterValidated) this.assertRosterSpace(team, season)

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
            overallRating: player.overallRating,
            hittingRatings: player.hittingRatings,
            pitchRatings: player.pitchRatings,
            ratingHistory: this.playerLeagueSeasonService.createRatingHistory(player, this.playerLeagueSeasonService.getSeasonDay(date, season)),
            potentialOverallRating: pls.potentialOverallRating,
            potentialHittingRatings: pls.potentialHittingRatings,
            potentialPitchRatings: pls.potentialPitchRatings,
            startDate: date.toISOString(),
            endDate: season.endDate,
            seasonStats: structuredClone(pls.seasonStats),
            stats: {
                hitting: this.statService.mergeHitResultsToStatLine({} as HitResultCount, {} as HitResultCount),
                pitching: this.statService.mergePitchResultsToStatLine({} as PitchResultCount, {} as PitchResultCount)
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

    public removePlayerFromLineups(lineups:Lineup[], playerId:string, roster:PlayerLeagueSeason[] = []): void {

        for (let lineup of lineups) {

            let orderIndex = lineup.order?.findIndex(p => p?._id == playerId) ?? -1

            if (orderIndex >= 0) {
                let position = lineup.order[orderIndex].position
                this.lineupService.lineupRemove(lineup, playerId)

                // Only promote a remaining player who is actually on this lineup's bench.
                let backup = roster.filter(pls =>
                    pls.playerId != playerId &&
                    pls.player && !pls.player.isRetired &&
                    pls.primaryPosition == position &&
                    position != Position.PITCHER &&
                    lineup.availableHitters?.some(hitter => hitter._id == pls.playerId) &&
                    !lineup.order.some(slot => slot?._id == pls.playerId)
                ).sort((a, b) => b.overallRating - a.overallRating)[0]

                if (backup) {
                    this.lineupService.moveAvailableHitterToLineup(lineup, backup.player, orderIndex)
                }
            }

            if (lineup.rotation?.some(p => p?._id == playerId)) {
                this.lineupService.rotationRemove(lineup, playerId)
            }

            if (lineup.availableHitters) {
                this.lineupService.availableHitterRemove(lineup, playerId)
            }

            if (lineup.availablePitchers) {
                this.lineupService.availablePitcherRemove(lineup, playerId)
            }

        }

    }

    private isZeroAddressUser(user: User): boolean {
        return user.address?.toLowerCase() == "0x0000000000000000000000000000000000000000"
    }    
    
    


}


export {
    TeamTransactionService
}