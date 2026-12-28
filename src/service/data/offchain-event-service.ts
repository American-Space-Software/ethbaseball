import { inject, injectable } from "inversify";

import { OffchainEventRepository } from "../../repository/offchain-event-repository.js";
import { v4 as uuidv4 } from 'uuid';
import { ContractType, OffChainEventSource, TeamSeasonId } from "../enums.js";
import { TeamLeagueSeasonService } from "./team-league-season-service.js";
import { TeamRepository } from "../../repository/team-repository.js";
import { PlayerService } from "./player-service.js";
import { Player, Team, Season, TeamLeagueSeason, OffchainEvent, Owner, PaginationOptions, CreateWithId } from "../../repository/dtos.js";


@injectable()
class OffchainEventService {

    @inject("OffchainEventRepository")
    private offchainEventRepository:OffchainEventRepository

    @inject("TeamRepository")
    private teamRepository:TeamRepository

    constructor(
        private teamLeagueSeasonService:TeamLeagueSeasonService,
        private playerService:PlayerService
    ) {}

    buildTeamMintEvent(toTeamId:string, amount:string, source:OffChainEventSource, transactionId:string): CreateWithId<OffchainEvent> {

        if (BigInt(amount) < 0) throw new Error("Mint amount can not be negative.")

        return {
            _id: uuidv4(),
            contractType: ContractType.DIAMONDS,
            event: "Transfer",
            fromAddress: "0x0000000000000000000000000000000000000000",
            toAddress: null,
            fromTeamId: null,
            toTeamId: toTeamId,
            amount: amount,
            transactionId: transactionId,
            source: JSON.parse(JSON.stringify(source)),
            playerId: null,
            processedEventId: null
        }

    }

    createTeamMintEvent(toTeamId:string, amount:string, source:OffChainEventSource, transactionId:string): OffchainEvent {

        const event = this.buildTeamMintEvent(toTeamId, amount, source, transactionId)

        return this.offchainEventRepository.create(event)

    }

    createTeamBurnEvent(fromTeamId:string, amount:string, transactionId:string): OffchainEvent {

        if (BigInt(amount) <= 0) throw new Error("Burn amount can not be negative.")

        return this.offchainEventRepository.create({
            _id: uuidv4(),
            contractType: ContractType.DIAMONDS,
            event: "Transfer",
            fromAddress: null,
            toAddress: "0x0000000000000000000000000000000000000000",
            fromTeamId: fromTeamId,
            toTeamId: null,
            amount: BigInt(amount).toString(),
            transactionId: transactionId,
            source: null,
            playerId: null,
            processedEventId: null
        })

    }

    buildTeamBurnEventWithSource(fromTeamId:string, amount:string, transactionId:string, source:OffChainEventSource): CreateWithId<OffchainEvent> {

        if (BigInt(amount) <= 0) throw new Error("Burn amount can not be negative.")

        return {
            _id: uuidv4(),
            contractType: ContractType.DIAMONDS,
            event: "Transfer",
            fromAddress: null,
            toAddress: "0x0000000000000000000000000000000000000000",
            fromTeamId: fromTeamId,
            toTeamId: null,
            amount: BigInt(amount).toString(),
            transactionId: transactionId,
            source: source,
            playerId: null,
            processedEventId: null
        }

    }

    createTeamBurnEventWithSource(fromTeamId:string, amount:string, transactionId:string, source:OffChainEventSource): OffchainEvent {

        const event = this.buildTeamBurnEventWithSource(fromTeamId, amount, transactionId, source)

        return this.offchainEventRepository.create(event)

    }

    createPlayerTransferEvent(fromTeamId:string, toTeamId:string, playerId:string, transactionId:string): OffchainEvent {

        return this.offchainEventRepository.create({
            _id: uuidv4(),
            contractType: ContractType.PLAYERS,
            event: "Transfer",
            fromAddress: null,
            toAddress: null,
            fromTeamId: fromTeamId,
            toTeamId: toTeamId,
            amount: null,
            transactionId: transactionId,
            source: null,
            playerId: playerId,
            processedEventId: null
        })

    }

    createFreeAgentTransferEvent(toTeamId:string, playerId:string, transactionId:string): OffchainEvent {

        return this.offchainEventRepository.create({
            _id: uuidv4(),
            contractType: ContractType.PLAYERS,
            event: "Transfer",
            fromAddress: null,
            toAddress: null,
            fromTeamId: null,
            toTeamId: toTeamId,
            amount: null,
            transactionId: transactionId,
            source: null,
            playerId: playerId,
            processedEventId: null
        })

    }

    createPlayerDropTransferEvent(fromTeamId:string, playerId:string, transactionId:string): OffchainEvent {

        return this.offchainEventRepository.create({
            _id: uuidv4(),
            contractType: ContractType.PLAYERS,
            event: "Transfer",
            fromAddress: null,
            toAddress: null,
            fromTeamId: fromTeamId,
            toTeamId: null,
            amount: null,
            transactionId: transactionId,
            source: null,
            playerId: playerId,
            processedEventId: null
        })

    }

    buildPlayerExperienceEvent(toTeamId:string, playerId:string, amount:string, source:OffChainEventSource, transactionId:string): CreateWithId<OffchainEvent> {

        return {
            _id: uuidv4(),
            contractType: ContractType.EXPERIENCE,
            event: "Transfer",
            fromAddress: null,
            toAddress: null,
            fromTeamId: null,
            toTeamId: toTeamId,
            amount: BigInt(amount).toString(),
            transactionId: transactionId,
            source: JSON.parse(JSON.stringify(source)),
            playerId: playerId,
            processedEventId: null
        }

    }

    createPlayerExperienceEvent(toTeamId:string, playerId:string, amount:string, source:OffChainEventSource, transactionId:string): OffchainEvent {

        const event = this.buildPlayerExperienceEvent(toTeamId, playerId, amount, source, transactionId)

        return this.offchainEventRepository.create(event)

    }

    get(_id:string): OffchainEvent | undefined {
        return this.offchainEventRepository.get(_id)
    }

    put(ofcs:OffchainEvent): OffchainEvent {
        return this.offchainEventRepository.put(ofcs)
    }

    createAll(records:CreateWithId<OffchainEvent>[]): void {
        this.offchainEventRepository.createAll(records)
    }

    getByOwner(contractType:string, owner:Owner, options?:PaginationOptions): OffchainEvent[] {
        return this.offchainEventRepository.getByOwner(contractType, owner, options)
    }

    getByTeamId(teamId:string, options?:PaginationOptions): OffchainEvent[] {
        return this.offchainEventRepository.getByTeamId(teamId, options)
    }

    getBalanceForTeamId(contractAddress:string, teamId:string): string {
        return this.offchainEventRepository.getBalanceByTeamIdAndContractType(contractAddress, teamId)
    }

    getBalancesForTeamIds(contractType:string, teamIds:string[]): Map<string, bigint> {
        return this.offchainEventRepository.getBalancesByTeamIdsAndContractType(contractType, teamIds)
    }

    getRewardsForTeamSeason(contractAddress:string, team:Team, season:Season): string {
        return this.offchainEventRepository.getRewardBalanceByTeamAndSeason(contractAddress, team, season)
    }

    list(contractType:string, options?:PaginationOptions): OffchainEvent[] {
        return this.offchainEventRepository.list(contractType, options)
    }

    listAll(options?:PaginationOptions): OffchainEvent[] {
        return this.offchainEventRepository.listAll(options)
    }

    listByPage(options?:PaginationOptions): OffchainEvent[] {
        return this.offchainEventRepository.listByPage(options)
    }

    getBalanceByPlayerIdAndContractType(contractType:string, playerId:string): string {
        return this.offchainEventRepository.getBalanceByPlayerIdAndContractType(contractType, playerId)
    }

    getOffChainEventViewModels(oce:OffchainEvent[], season:Season) {

        let teamIds = oce.flatMap(e => [e.fromTeamId, e.toTeamId])
        let uniqueTeamIds = Array.from(new Set(teamIds.filter((id): id is string => id != null)))

        let tlss:TeamLeagueSeason[] = []

        if (uniqueTeamIds.length > 0) {

            let teams:Team[] = this.teamRepository.getByIds(uniqueTeamIds)

            let teamSeasonIds:TeamSeasonId[] = teams.map(t => {
                return {
                    teamId: t._id,
                    seasonId: season._id
                }
            })

            tlss = this.teamLeagueSeasonService.getByTeamSeasonIds(teamSeasonIds)
        }

        let playerIds = oce.map(e => e.playerId).filter((id): id is string => id != null)
        let players:Player[] = this.playerService.getByIds(playerIds)

        const transactions:OffchainTransactionViewModel[] = []
        const txMap = new Map<string, OffchainTransactionViewModel>()

        for (const e of oce) {

            const transactionId = e.transactionId ?? e._id

            let tx = txMap.get(transactionId)

            if (!tx) {
                tx = {
                    transactionId: transactionId,
                    events: []
                }

                txMap.set(transactionId, tx)
                transactions.push(tx)
            }

            tx.events.push(e)
        }

        return {
            transactions: transactions,
            teams: tlss.map(tls => {
                return {
                    _id: tls.teamId,
                    name: tls.team?.name,
                    cityName: tls.city?.name,
                    owner: {
                        _id: tls.team?.userId
                    }
                }
            }),
            players: players.map(p => {
                return {
                    _id: p._id,
                    fullName: p.fullName
                }
            })
        }
    }

    getDailyDiamondRewardByTeamIdForDate(teamId:string, forDate:string): OffchainEvent | null {
        return this.offchainEventRepository.getDailyDiamondRewardByTeamIdForDate(teamId, forDate)
    }

    getMostRecentDailyDiamondRewardByTeamId(teamId:string): OffchainEvent | null {
        return this.offchainEventRepository.getMostRecentDailyDiamondRewardByTeamId(teamId)
    }

}

interface OffchainTransactionViewModel {
    transactionId: string
    events: OffchainEvent[]
}


export {
    OffchainEventService
}