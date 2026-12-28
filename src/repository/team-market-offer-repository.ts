import { inject, injectable } from "inversify"
import { v4 as uuidv4 } from "uuid"
import type { Database } from "better-sqlite3"
import { TeamMarketOfferStatus } from "../service/enums.js"
import type { TeamMarketOffer, PaginationOptions } from "./dtos.js"

const FIELDS = `_id, buyerUserId, sellerUserId, buyerPaymentTeamId, sellerPaymentTeamId,
    salePlayerId, diamondAmount, status, expires, escrowTransactionId,
    settlementTransactionId, lastUpdated, dateCreated`

const SALE_LISTING = `buyerUserId IS NULL AND buyerPaymentTeamId IS NULL AND escrowTransactionId IS NULL`

@injectable()
class TeamMarketOfferRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public get(id: string): TeamMarketOffer | undefined {
        return this.database.prepare(`SELECT ${FIELDS} FROM team_market_offer WHERE _id = ?`).get(id) as TeamMarketOffer | undefined
    }

    public put(tmo:Partial<TeamMarketOffer> & { sellerUserId:string | null, sellerPaymentTeamId:string, salePlayerId:string, diamondAmount:string, status:TeamMarketOfferStatus }): TeamMarketOffer {
        const now = new Date(new Date().toUTCString()).toISOString()
        return this.database.prepare(`
            INSERT INTO team_market_offer (${FIELDS})
            VALUES (@_id, @buyerUserId, @sellerUserId, @buyerPaymentTeamId, @sellerPaymentTeamId,
                @salePlayerId, @diamondAmount, @status, @expires, @escrowTransactionId,
                @settlementTransactionId, @lastUpdated, @dateCreated)
            ON CONFLICT(_id) DO UPDATE SET
                buyerUserId = excluded.buyerUserId,
                sellerUserId = excluded.sellerUserId,
                buyerPaymentTeamId = excluded.buyerPaymentTeamId,
                sellerPaymentTeamId = excluded.sellerPaymentTeamId,
                salePlayerId = excluded.salePlayerId,
                diamondAmount = excluded.diamondAmount,
                status = excluded.status,
                expires = excluded.expires,
                escrowTransactionId = excluded.escrowTransactionId,
                settlementTransactionId = excluded.settlementTransactionId,
                lastUpdated = excluded.lastUpdated
            RETURNING ${FIELDS}
        `).get({
            _id: tmo._id ?? uuidv4(),
            buyerUserId: tmo.buyerUserId ?? null,
            sellerUserId: tmo.sellerUserId ?? null,
            buyerPaymentTeamId: tmo.buyerPaymentTeamId ?? null,
            sellerPaymentTeamId: tmo.sellerPaymentTeamId,
            salePlayerId: tmo.salePlayerId,
            diamondAmount: tmo.diamondAmount,
            status: tmo.status,
            expires: tmo.expires ?? null,
            escrowTransactionId: tmo.escrowTransactionId ?? null,
            settlementTransactionId: tmo.settlementTransactionId ?? null,
            lastUpdated: now,
            dateCreated: tmo.dateCreated ?? now
        }) as TeamMarketOffer
    }

    public getPendingSaleListingByPlayerId(playerId: string): TeamMarketOffer | undefined {
        return this.database.prepare(`
            SELECT ${FIELDS} FROM team_market_offer
            WHERE salePlayerId = ? AND status = ? AND ${SALE_LISTING}
            LIMIT 1
        `).get(playerId, TeamMarketOfferStatus.PENDING) as TeamMarketOffer | undefined
    }

    public listSaleListingsBySellerUserId(sellerUserId: string): TeamMarketOffer[] {
        return this.database.prepare(`
            SELECT ${FIELDS} FROM team_market_offer
            WHERE sellerUserId = ? AND status = ? AND ${SALE_LISTING}
            ORDER BY dateCreated DESC
        `).all(sellerUserId, TeamMarketOfferStatus.PENDING) as TeamMarketOffer[]
    }

    public listPendingByPlayerId(playerId: string): TeamMarketOffer[] {
        const offers = this.database.prepare(`
            SELECT ${FIELDS} FROM team_market_offer
            WHERE salePlayerId = ? AND status = ? AND buyerPaymentTeamId IS NOT NULL
        `).all(playerId, TeamMarketOfferStatus.PENDING) as TeamMarketOffer[]
        return offers.sort((a, b) => this.compareAmounts(a, b))
    }

    public getHighestPendingByPlayerId(playerId: string): TeamMarketOffer | undefined {
        return this.listPendingByPlayerId(playerId)[0]
    }

    public listPendingByBuyerUserId(buyerUserId: string): TeamMarketOffer[] {
        return this.database.prepare(`
            SELECT ${FIELDS} FROM team_market_offer
            WHERE buyerUserId = ? AND status = ?
            ORDER BY dateCreated DESC
        `).all(buyerUserId, TeamMarketOfferStatus.PENDING) as TeamMarketOffer[]
    }

    public listPendingByBuyerTeamId(buyerPaymentTeamId: string, playerId?: string): TeamMarketOffer[] {
        return this.database.prepare(`
            SELECT ${FIELDS} FROM team_market_offer
            WHERE buyerPaymentTeamId = ? AND status = ? AND (? IS NULL OR salePlayerId = ?)
            ORDER BY dateCreated DESC
        `).all(buyerPaymentTeamId, TeamMarketOfferStatus.PENDING, playerId ?? null, playerId ?? null) as TeamMarketOffer[]
    }

    public listPendingBySellerTeamId(sellerPaymentTeamId: string): TeamMarketOffer[] {
        const offers = this.database.prepare(`
            SELECT ${FIELDS} FROM team_market_offer
            WHERE sellerPaymentTeamId = ? AND status = ? AND buyerPaymentTeamId IS NOT NULL
        `).all(sellerPaymentTeamId, TeamMarketOfferStatus.PENDING) as TeamMarketOffer[]
        return offers.sort((a, b) => this.compareAmounts(a, b))
    }

    public listPendingByBuyerUserIdAndPlayerId(buyerUserId: string, playerId: string): TeamMarketOffer[] {
        return this.database.prepare(`
            SELECT ${FIELDS} FROM team_market_offer
            WHERE buyerUserId = ? AND salePlayerId = ? AND status = ?
            ORDER BY dateCreated DESC
        `).all(buyerUserId, playerId, TeamMarketOfferStatus.PENDING) as TeamMarketOffer[]
    }

    public listPendingSaleListings(options?: PaginationOptions): TeamMarketOffer[] {
        return this.database.prepare(`
            SELECT ${FIELDS} FROM team_market_offer
            WHERE status = ? AND ${SALE_LISTING}
            ORDER BY dateCreated DESC
            LIMIT ? OFFSET ?
        `).all(TeamMarketOfferStatus.PENDING, options?.limit ?? -1, options?.offset ?? 0) as TeamMarketOffer[]
    }

    public getHighestBidsForUserPlayers(userId: string): TeamMarketOffer[] {
        const offers = this.database.prepare(`
            SELECT ${FIELDS} FROM team_market_offer
            WHERE sellerUserId = ? AND status = ? AND buyerPaymentTeamId IS NOT NULL
            ORDER BY dateCreated ASC, _id DESC
        `).all(userId, TeamMarketOfferStatus.PENDING) as TeamMarketOffer[]

        // Stable sorting preserves dateCreated ASC and _id DESC for equal bids.
        offers.sort((a, b) => this.compareAmounts(a, b))
        const highestByPlayer = new Map<string, TeamMarketOffer>()
        for (const offer of offers) {
            if (!highestByPlayer.has(offer.salePlayerId)) {
                highestByPlayer.set(offer.salePlayerId, offer)
            }
        }
        return Array.from(highestByPlayer.values())
    }

    public listExpiredPendingOffers(date:Date): TeamMarketOffer[] {
        return this.database.prepare(`
            SELECT ${FIELDS} FROM team_market_offer
            WHERE status = ? AND buyerPaymentTeamId IS NOT NULL AND expires IS NOT NULL AND expires <= ?
            ORDER BY expires ASC, _id ASC
        `).all(TeamMarketOfferStatus.PENDING, date.toISOString()) as TeamMarketOffer[]
    }

    public deleteSettledCancelledOffers(): void {
        this.database.prepare(`
            DELETE FROM team_market_offer
            WHERE status = ? AND settlementTransactionId IS NOT NULL
        `).run(TeamMarketOfferStatus.CANCELLED)
    }

    private compareAmounts(a: TeamMarketOffer, b: TeamMarketOffer): number {
        const first = BigInt(a.diamondAmount)
        const second = BigInt(b.diamondAmount)
        return first > second ? -1 : first < second ? 1 : 0
    }
}

export { TeamMarketOfferRepository }
export type { TeamMarketOffer, PaginationOptions }
