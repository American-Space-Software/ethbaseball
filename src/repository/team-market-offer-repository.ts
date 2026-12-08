import type { Create, PaginationOptions, TeamMarketOffer } from "./dtos.js"
import { randomUUID } from "node:crypto"
import { inject, injectable } from "inversify"
import type { Database } from "better-sqlite3"
import { TeamMarketOfferStatus } from "../service/enums.js"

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

    public create(data: Create<TeamMarketOffer>): TeamMarketOffer {
        const _id = randomUUID()
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.get(_id)) throw new Error("TeamMarketOffer already exists.")
            return this.put({ ...data, _id: _id, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(tmo: TeamMarketOffer): TeamMarketOffer {
        const now = new Date().toISOString()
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
            _id: tmo._id,
            buyerUserId: tmo.buyerUserId ?? null,
            sellerUserId: tmo.sellerUserId,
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
            WHERE salePlayerId = ? AND status = ? AND buyerUserId IS NOT NULL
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
            WHERE sellerUserId = ? AND status = ? AND buyerUserId IS NOT NULL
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

    private compareAmounts(a: TeamMarketOffer, b: TeamMarketOffer): number {
        const first = BigInt(a.diamondAmount)
        const second = BigInt(b.diamondAmount)
        return first > second ? -1 : first < second ? 1 : 0
    }
}

export { TeamMarketOfferRepository }
