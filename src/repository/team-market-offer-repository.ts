import { inject, injectable } from "inversify"
import { v4 as uuidv4 } from "uuid"
import type { Database } from "better-sqlite3"
import { TeamMarketOfferStatus } from "../service/enums.js"
import type { TeamMarketOffer, PaginationOptions } from "./dtos.js"

const FIELDS = `_id, initiatingTeamId, buyerUserId, sellerUserId, buyerPaymentTeamId, sellerPaymentTeamId,
    salePlayerIds, exchangePlayerIds, diamondAmount, status, expires,
    settlementTransactionId, lastUpdated, dateCreated`
const SALE_LISTING = `buyerUserId IS NULL AND buyerPaymentTeamId IS NULL`

@injectable()
class TeamMarketOfferRepository {
    public constructor(@inject("database") private readonly database: Database) {}

    public get(id: string): TeamMarketOffer | undefined {
        return this.decode(this.database.prepare(`SELECT ${FIELDS} FROM team_market_offer WHERE _id = ?`).get(id))
    }

    public put(tmo:Partial<TeamMarketOffer> & { sellerUserId:string | null, sellerPaymentTeamId:string, salePlayerIds:string[], exchangePlayerIds:string[], diamondAmount:string, status:TeamMarketOfferStatus }): TeamMarketOffer {
        const salePlayerIds = [...tmo.salePlayerIds].sort()
        const exchangePlayerIds = [...tmo.exchangePlayerIds].sort()
        const players = [...salePlayerIds, ...exchangePlayerIds]
        if (!players.length || new Set(players).size != players.length) throw new Error("Invalid trade player package")
        if (!tmo.buyerPaymentTeamId && (salePlayerIds.length != 1 || exchangePlayerIds.length)) throw new Error("Public listings require one sale player")
        const count = this.database.prepare(`SELECT count(*) AS count FROM player WHERE _id IN (SELECT value FROM json_each(?))`).get(JSON.stringify(players)) as { count: number }
        if (count.count != players.length) throw new Error("FOREIGN KEY constraint failed: trade player missing")
        const now = new Date(new Date().toUTCString()).toISOString()
        return this.decode(this.database.prepare(`
            INSERT INTO team_market_offer (${FIELDS})
            VALUES (@_id, @initiatingTeamId, @buyerUserId, @sellerUserId, @buyerPaymentTeamId, @sellerPaymentTeamId,
                @salePlayerIds, @exchangePlayerIds, @diamondAmount, @status, @expires,
                @settlementTransactionId, @lastUpdated, @dateCreated)
            ON CONFLICT(_id) DO UPDATE SET
                initiatingTeamId = excluded.initiatingTeamId,
                buyerUserId = excluded.buyerUserId,
                sellerUserId = excluded.sellerUserId,
                buyerPaymentTeamId = excluded.buyerPaymentTeamId,
                sellerPaymentTeamId = excluded.sellerPaymentTeamId,
                salePlayerIds = excluded.salePlayerIds,
                exchangePlayerIds = excluded.exchangePlayerIds,
                diamondAmount = excluded.diamondAmount,
                status = excluded.status,
                expires = excluded.expires,
                settlementTransactionId = excluded.settlementTransactionId,
                lastUpdated = excluded.lastUpdated
            RETURNING ${FIELDS}
        `).get({
            _id: tmo._id ?? uuidv4(),
            initiatingTeamId: tmo.initiatingTeamId ?? tmo.buyerPaymentTeamId ?? tmo.sellerPaymentTeamId,
            buyerUserId: tmo.buyerUserId ?? null,
            sellerUserId: tmo.sellerUserId ?? null,
            buyerPaymentTeamId: tmo.buyerPaymentTeamId ?? null,
            sellerPaymentTeamId: tmo.sellerPaymentTeamId,
            salePlayerIds: JSON.stringify(salePlayerIds),
            exchangePlayerIds: JSON.stringify(exchangePlayerIds),
            diamondAmount: tmo.diamondAmount,
            status: tmo.status,
            expires: tmo.expires ?? null,
            settlementTransactionId: tmo.settlementTransactionId ?? null,
            lastUpdated: now,
            dateCreated: tmo.dateCreated ?? now
        }))!
    }

    public getPendingSaleListingByPlayerId(playerId: string): TeamMarketOffer | undefined {
        return this.decode(this.database.prepare(`SELECT ${FIELDS} FROM team_market_offer WHERE (EXISTS (SELECT 1 FROM json_each(salePlayerIds) WHERE value = ?) OR EXISTS (SELECT 1 FROM json_each(exchangePlayerIds) WHERE value = ?)) AND status = ? AND ${SALE_LISTING} LIMIT 1`).get(playerId, playerId, TeamMarketOfferStatus.PENDING))
    }

    public listSaleListingsBySellerUserId(sellerUserId: string): TeamMarketOffer[] {
        return this.decodeAll(this.database.prepare(`SELECT ${FIELDS} FROM team_market_offer WHERE sellerUserId = ? AND status = ? AND ${SALE_LISTING} ORDER BY dateCreated DESC`).all(sellerUserId, TeamMarketOfferStatus.PENDING))
    }

    public listPendingByPlayerId(playerId: string): TeamMarketOffer[] {
        const offers = this.decodeAll(this.database.prepare(`SELECT ${FIELDS} FROM team_market_offer WHERE (EXISTS (SELECT 1 FROM json_each(salePlayerIds) WHERE value = ?) OR EXISTS (SELECT 1 FROM json_each(exchangePlayerIds) WHERE value = ?)) AND status = ? AND buyerPaymentTeamId IS NOT NULL`).all(playerId, playerId, TeamMarketOfferStatus.PENDING))
        return offers.sort((a, b) => this.compareAmounts(a, b))
    }

    public getHighestPendingByPlayerId(playerId: string): TeamMarketOffer | undefined {
        return this.listPendingByPlayerId(playerId).find(offer => offer.initiatingTeamId == offer.buyerPaymentTeamId && offer.salePlayerIds.length == 1 && offer.salePlayerIds[0] == playerId && !offer.exchangePlayerIds.length)
    }

    public listPendingByBuyerUserId(buyerUserId: string): TeamMarketOffer[] {
        return this.decodeAll(this.database.prepare(`SELECT ${FIELDS} FROM team_market_offer WHERE buyerUserId = ? AND status = ? ORDER BY dateCreated DESC`).all(buyerUserId, TeamMarketOfferStatus.PENDING))
    }

    public listPendingByBuyerTeamId(buyerPaymentTeamId: string, playerId?: string): TeamMarketOffer[] {
        return this.decodeAll(this.database.prepare(`SELECT ${FIELDS} FROM team_market_offer WHERE buyerPaymentTeamId = ? AND status = ? AND (? IS NULL OR (EXISTS (SELECT 1 FROM json_each(salePlayerIds) WHERE value = ?) OR EXISTS (SELECT 1 FROM json_each(exchangePlayerIds) WHERE value = ?))) ORDER BY dateCreated DESC`).all(buyerPaymentTeamId, TeamMarketOfferStatus.PENDING, playerId ?? null, playerId ?? null, playerId ?? null))
    }

    public listPendingBySellerTeamId(sellerPaymentTeamId: string): TeamMarketOffer[] {
        const offers = this.decodeAll(this.database.prepare(`SELECT ${FIELDS} FROM team_market_offer WHERE sellerPaymentTeamId = ? AND status = ? AND buyerPaymentTeamId IS NOT NULL`).all(sellerPaymentTeamId, TeamMarketOfferStatus.PENDING))
        return offers.sort((a, b) => this.compareAmounts(a, b))
    }

    public listPendingByBuyerUserIdAndPlayerId(buyerUserId: string, playerId: string): TeamMarketOffer[] {
        return this.decodeAll(this.database.prepare(`SELECT ${FIELDS} FROM team_market_offer WHERE buyerUserId = ? AND (EXISTS (SELECT 1 FROM json_each(salePlayerIds) WHERE value = ?) OR EXISTS (SELECT 1 FROM json_each(exchangePlayerIds) WHERE value = ?)) AND status = ? ORDER BY dateCreated DESC`).all(buyerUserId, playerId, playerId, TeamMarketOfferStatus.PENDING))
    }

    public listPendingSaleListings(options?: PaginationOptions): TeamMarketOffer[] {
        return this.decodeAll(this.database.prepare(`SELECT ${FIELDS} FROM team_market_offer WHERE status = ? AND ${SALE_LISTING} ORDER BY dateCreated DESC LIMIT ? OFFSET ?`).all(TeamMarketOfferStatus.PENDING, options?.limit ?? -1, options?.offset ?? 0))
    }

    public getHighestBidsForUserPlayers(userId: string): TeamMarketOffer[] {
        const offers = this.decodeAll(this.database.prepare(`SELECT ${FIELDS} FROM team_market_offer WHERE sellerUserId = ? AND status = ? AND buyerPaymentTeamId IS NOT NULL AND initiatingTeamId = buyerPaymentTeamId AND json_array_length(salePlayerIds) = 1 AND json_array_length(exchangePlayerIds) = 0 ORDER BY dateCreated ASC, _id DESC`).all(userId, TeamMarketOfferStatus.PENDING))
        offers.sort((a, b) => this.compareAmounts(a, b))
        const highestByPlayer = new Map<string, TeamMarketOffer>()
        for (const offer of offers) {
            if (!highestByPlayer.has(offer.salePlayerIds[0])) {
                highestByPlayer.set(offer.salePlayerIds[0], offer)
            }
        }
        return Array.from(highestByPlayer.values())
    }

    public listExpiredPendingOffers(date:Date): TeamMarketOffer[] {
        return this.decodeAll(this.database.prepare(`SELECT ${FIELDS} FROM team_market_offer WHERE status = ? AND buyerPaymentTeamId IS NOT NULL AND expires IS NOT NULL AND expires <= ? ORDER BY expires ASC, _id ASC`).all(TeamMarketOfferStatus.PENDING, date.toISOString()))
    }

    public deleteSettledCancelledOffers(): void {
        this.database.prepare(`DELETE FROM team_market_offer WHERE status = ?`).run(TeamMarketOfferStatus.CANCELLED)
    }

    private decode(row: unknown): TeamMarketOffer | undefined {
        if (!row) return undefined
        const stored = row as Omit<TeamMarketOffer, "salePlayerIds" | "exchangePlayerIds"> & { salePlayerIds: string, exchangePlayerIds: string }
        return { ...stored, salePlayerIds: JSON.parse(stored.salePlayerIds), exchangePlayerIds: JSON.parse(stored.exchangePlayerIds) }
    }

    private decodeAll(rows: unknown[]): TeamMarketOffer[] {
        return rows.map(row => this.decode(row)!)
    }

    private compareAmounts(a: TeamMarketOffer, b: TeamMarketOffer): number {
        const first = BigInt(a.diamondAmount)
        const second = BigInt(b.diamondAmount)
        return first > second ? -1 : first < second ? 1 : 0
    }
}

export { TeamMarketOfferRepository }
export type { TeamMarketOffer, PaginationOptions }
