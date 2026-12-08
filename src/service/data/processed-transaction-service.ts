import { inject, injectable } from "inversify"


import { ERCIndexResult } from "../universe-indexer-service.js"
import { Block, Transaction, PaginationOptions, ProcessedEvent, ProcessedTransaction, Player } from "../../repository/dtos.js"
import { BlockService } from "./block-service.js"
import { TransactionService } from "../transaction-service.js"
import { ProcessedTransactionRepository } from "../../repository/processed-transaction-repository.js"
import { OwnerService } from "./owner-service.js"
import { TeamService } from "../data/team-service.js"
import { ethers } from "ethers"
import { TeamLeagueSeasonService } from "./team-league-season-service.js"
import { SeasonService } from "./season-service.js"
import { PlayerService } from "./player-service.js"

@injectable()
class ProcessedTransactionService {

    @inject("ProcessedTransactionRepository")
    private processedTransactionRepository:ProcessedTransactionRepository

    constructor(
        private teamService:TeamService,
        private playerService:PlayerService,
        private seasonService:SeasonService,
        private teamLeagueSeasonService:TeamLeagueSeasonService,
        private ownerService:OwnerService,
        private blockService:BlockService,
        private transactionService:TransactionService,
        @inject("config") private config:Function
    ) {}

    get(_id:string) {
        return this.processedTransactionRepository.get(_id)
    }

    getByIds(_ids:string[], options?:PaginationOptions) : ProcessedTransaction[] {
        return this.processedTransactionRepository.getByIds(_ids, options)
    }

    getViewModel(_id:string) : TransactionViewModel | undefined {

        let transaction = this.processedTransactionRepository.get(_id)
        if (!transaction) return


        let events = this.processedTransactionRepository.getEventsByTransaction(transaction)

        return {
            transaction: this._translateProcessedTransactionToViewModel(transaction),
            events: events.map( e => this._translateProcessedEventToViewModel(e))
        }


    }

    put(processedTransaction:ProcessedTransaction) {
        return this.processedTransactionRepository.put(processedTransaction)
    }

    /**
     * No validation for speeeeeeeeed
     * @param ercEvents 
     * @returns 
    */
    putAll(transactions:ProcessedTransaction[]) {
        return this.processedTransactionRepository.putAll(transactions)
    }

    putEvent(event: ProcessedEvent): ProcessedEvent {
        return this.processedTransactionRepository.putEvent(event)
    }

    putEvents(events:ProcessedEvent[]) {
        return this.processedTransactionRepository.putEvents(events)
    }

    list(limit: number, skip: number) : ProcessedTransaction[] {
        return this.processedTransactionRepository.list(limit, skip)
    }

    listByTokens(tokenIds:number[], limit:number, options?:PaginationOptions) : ProcessedTransaction[] {
        return this.processedTransactionRepository.listByTokens(tokenIds, { ...options, limit: limit })
    }

    listIdByToken(tokenId:number, limit:number, options?:PaginationOptions) : string[] {
        return this.processedTransactionRepository.listIdByToken(tokenId, { ...options, limit: limit })
    }

    listByTrader(owner:string, options?:PaginationOptions) : ProcessedTransaction[] {
        return this.processedTransactionRepository.listByTrader(owner, options)
    }

    listIdsByTrader(owner:string, offset:number, limit:number) : string[] {
        return this.processedTransactionRepository.listIdsByTrader(owner, limit, offset)
    }

    listIds(limit:number, offset:number) : string[] {
        return this.processedTransactionRepository.listIds(limit, offset)
    }

    getLatest(contractAddress:string, beforeBlock?:number) : ProcessedTransaction | undefined {

        return this.processedTransactionRepository.getLatest(contractAddress, beforeBlock)

    }

    getLatestViewModel(contractAddress:string, beforeBlock?:number) : TransactionViewModel | undefined {

        let transaction = this.processedTransactionRepository.getLatest(contractAddress, beforeBlock)
        if (!transaction) return

        let events = this.processedTransactionRepository.getEventsByTransaction(transaction)

        return {
            transaction: this._translateProcessedTransactionToViewModel(transaction),
            events: events.map( e => this._translateProcessedEventToViewModel(e))
        }

    }

    public getEventsByOwner(contractAddress:string, ownerId:string, options?:PaginationOptions) : ProcessedEvent[] {
        return this.processedTransactionRepository.getEventsByOwner(contractAddress, ownerId, options)
    }

    public getAllEvents(options?:PaginationOptions) : ProcessedEvent[] {
        return this.processedTransactionRepository.getAllEvents(options)
    }

    public getAllEventsByToken(tokenId:number, options?:PaginationOptions) : ProcessedEvent[] {
        return this.processedTransactionRepository.getAllEventsByToken(tokenId, options)
    }

    public getAllEventsByAddress(address:string, options?:PaginationOptions) : ProcessedEvent[] {
        return this.processedTransactionRepository.getAllEventsByAddress(address, options)
    }

    public getAllEventsByTransactionIds(transactionIds:string[], options?:PaginationOptions) : ProcessedEvent[] {
        return this.processedTransactionRepository.getAllEventsByTransactionIds(transactionIds, options)
    }

    public getLastTransferByToken(contractAddress:string, tokenId:number) : ProcessedEvent | undefined {
        return this.processedTransactionRepository.getLastTransferByToken(contractAddress, tokenId)
    }

    public getUnprocessedDepositEvents(contractAddress:string, options?:PaginationOptions) : ProcessedEvent[] {
        return this.processedTransactionRepository.getUnprocessedDepositEvents(contractAddress, options)
    }

    public listWithEvents(options?:PaginationOptions) {
        let events = this.getAllEvents( options)
        return this.buildListWithEvents(events, options)
    }

    public listWithEventsByToken(tokenId:number, options?:PaginationOptions) {

        let events = this.getAllEventsByToken(tokenId, options)
        return this.buildListWithEvents(events, options)
    }

    public listWithEventsByAddress(address:string, options?:PaginationOptions) {

        let events = this.getAllEventsByAddress(address, options)
        return this.buildListWithEvents(events, options)

    }

    buildListWithEvents(events:ProcessedEvent[], options?:PaginationOptions) {

        if (events.length <= 0) {
            return {
                transactions: [],
                teams: []
            }
        } 

        let transactions = this.getByIds( events.map( e => e.processedTransactionId), options)

        // let season:Season = await this.seasonService.getMostRecent()
        let players:Player[] = this.playerService.getByTokenIds(events.map( e => e.tokenId).filter((id): id is number => id != null), options)

        return {
            transactions: transactions.map( t => {
                return {
                    transaction: t,
                    events: events.filter( e => e.processedTransactionId == t._id ),
                }
            }),
            players: players.map( p => { return { _id: p._id, name: p.fullName } })
        }

    }


    public groupEventsByTransaction(events:ProcessedEvent[]) {
    
      let transactions = []

      for (let e of events) {
        
        let existing = transactions.find( oct => oct.processedTransactionId == e.processedTransactionId)

        if (existing) {
          existing.events.push(e)
        } else {
          transactions.push({
            processedTransactionId: e.processedTransactionId,
            blockNumber: e.blockNumber,
            events: [e]
          })
        }

      }

      return transactions
    }

    public getEnsFromEvents(processedEvents, options) {

        let ens = {}

        let addresses = []
        
        for (let processedEvent of processedEvents) {

            if (processedEvent.fromAddress?.length > 0 && !addresses.includes(processedEvent.fromAddress) ) {
                addresses.push(processedEvent.fromAddress)
            }

            if (processedEvent.toAddress?.length > 0  && !addresses.includes(processedEvent.toAddress)) {
                addresses.push(processedEvent.toAddress)
            }

            if (processedEvent.namedArgs?.owner?.length > 0  && !addresses.includes(processedEvent.namedArgs.owner) ) {
                addresses.push(processedEvent.namedArgs.owner)
            }


            if (processedEvent.namedArgs?.operator?.length > 0  && !addresses.includes(processedEvent.namedArgs.operator) ) {
                addresses.push(processedEvent.namedArgs.operator)
            }

            if (processedEvent.namedArgs?.approved?.length > 0  && !addresses.includes(processedEvent.namedArgs.approved)) {
                addresses.push(processedEvent.namedArgs.approved)
            }            

        }

        let tokenOwners = this.ownerService.getByIds(addresses, options)


        // for (let tokenOwner of tokenOwners) {
        //     ens[tokenOwner._id] = tokenOwner.ensName ? tokenOwner.ensName : this.walletService.truncateEthAddress(tokenOwner._id)
        // }

        return ens
        

    }

    translateTransactionViewModel(transaction:ProcessedTransaction, events:ProcessedEvent[]) : TransactionViewModel {

        return {
            transaction: this._translateProcessedTransactionToViewModel(transaction),
            events: events.map(event => this._translateProcessedEventToViewModel(event))
        }


    }

    private _translateProcessedTransactionToViewModel(transaction:ProcessedTransaction) : ProcessedTransactionViewModel {
        return {
            _id: transaction._id,
            blockNumber: transaction.blockNumber,
            transactionFrom: transaction.transactionFrom,
            tokenTraders: transaction.tokenTraderIds,
            timestamp: transaction.timestamp,
            tokenIds: transaction.tokenIds,
            // transactionValue: transaction.transactionValue
        }
    }

    private _translateProcessedEventToViewModel(event:ProcessedEvent) : ProcessedEventViewModel {
        return {
            isMint: event.isMint,
            isBurn: event.isBurn,
            namedArgs: event.namedArgs,
            tokenId: event.tokenId,
            fromAddress: event.fromAddress,
            toAddress: event.toAddress,
            event: event.event
        }
    }

    // async deleteERC721BetweenBlocks(contractAddress:string, result:ERCIndexResult, blockConfirmations:number, options?:any)  {

    //     // console.log(`Deleting between block #${result.startBlock} - ${result.endBlock}`)

    //     let processedTransactions:ProcessedTransaction[] = await this.processedTransactionRepository.findByContractBetweenBlocks(contractAddress, result.startBlock, result.endBlock, options)
 
    //     //Get affected tokens. Reset lastTransactionId and owner
    //     const tokenIds = Array.from(new Set(processedTransactions.flatMap(({ tokenIds }) => tokenIds)))

    //     for (let tokenId of tokenIds) {

    //         if (!result.tokensToUpdate[tokenId]) {
    //             result.tokensToUpdate[tokenId] = await this.teamService.getByTokenId(tokenId, options)
    //         }

    //         let token = result.tokensToUpdate[tokenId]

    //         //Remove ownership history after start block
    //         // token.ownershipHistory = token.ownershipHistory?.filter(oh => oh.blockNumber < result.startBlock)
    //         let events = await this.processedTransactionRepository.getEventsByToken(contractAddress, tokenId, options)

    //         //Remove transactions after start block
    //         events = events.filter( tvm => tvm.blockNumber < result.startBlock)


    //         //Set current owner to the last one before the start block
    //         for (let event of events) {
    //             if (event.toAddress) {
    //                 token.currentOwnerId = event.toAddress
    //                 break
    //             }
    //         }

    //     }

    //     //Get affected traders. Reset latestTransactionId
    //     const tokenTraders = Array.from(new Set(processedTransactions.flatMap(({ tokenTraderIds }) => tokenTraderIds)))
        
    //     for (let user of tokenTraders) {

    //         if (!result.ownersToUpdate[user]) {
    //             result.ownersToUpdate[user] = await this.ownerService.getOrCreate(user, options)
    //         }

    //         let processEvents = await this.processedTransactionRepository.getEventsByOwner(contractAddress, user, options)

    //         //Remove processEvents after start block
    //         processEvents = processEvents.filter( tvm => tvm.blockNumber < result.startBlock)

    //         //Figure out which tokens they own 
    //         await this.ownerService.setTokenIds(result.ownersToUpdate[user], processEvents)

    //     }

    //     //Delete transactions
    //     for (let transaction of processedTransactions) {
    //         await this.processedTransactionRepository.remove(transaction, options)

    //         //Remove from results so we don't retain it.
    //         delete result.processedTransactionViewModels[transaction._id]
    //     }

    //     //Delete any actual blocks or underlying transactions that are more than blockConfirmations old
    //     let blocks:Block[] = await this.blockService.findBetweenBlocks(result.endBlock - blockConfirmations, result.endBlock, options)
    //     let transactions:Transaction[] = await this.transactionService.findBetweenBlocks(result.endBlock - blockConfirmations, result.endBlock, options)
        
    //     for (let block of blocks) {
    //         // console.log(`Clearing block #${block._id}`)
    //         await this.blockService.remove(block, options)
    //     }

    //     for (let transaction of transactions) {
    //         // console.log(`Clearing transaction #${transaction._id}`)
    //         this.transactionService.remove(transaction)
    //     }


    // }

    deleteERCBetweenBlocks(result:ERCIndexResult)  {

        // console.log(`Deleting between block #${result.startBlock} - ${result.endBlock}`)
        let processedTransactions:ProcessedTransaction[] = this.processedTransactionRepository.findBetweenBlocks(result.startBlock, result.endBlock)
        let processedEvents:ProcessedEvent[] = this.processedTransactionRepository.findEventsBetweenBlocks(result.startBlock, result.endBlock)

        //Make sure we're not trying to delete anything that is already processed.
        for (let e of processedEvents) {
            if (e.offChainEventId) throw new Error(`Can not delete event that's already processed offline: ${e.offChainEventId}`)
        }


        //Get affected tokens. Reset lastTransactionId and owner
        const tokenIds = Array.from(new Set(processedTransactions.flatMap(({ tokenIds }) => tokenIds ?? [])))

        for (let tokenId of tokenIds) {

            if (!result.tokensToUpdate[tokenId]) {
                result.tokensToUpdate[tokenId] = this.playerService.getByTokenId(tokenId)
            }

        }

        //Get affected traders. Reset latestTransactionId
        const tokenTraders = Array.from(new Set(processedTransactions.flatMap(({ tokenTraderIds }) => tokenTraderIds ?? [])))
        
        for (let user of tokenTraders) {

            if (!result.ownersToUpdate[user]) {
                result.ownersToUpdate[user] = this.ownerService.getOrCreate(user)
            }

        }




        //Get affected traders.
        const diamondTraders = Array.from(new Set(processedTransactions.flatMap(({ diamondTraderIds }) => diamondTraderIds ?? [])))
        
        for (let user of diamondTraders) {

            if (!result.ownersToUpdate[user]) {
                result.ownersToUpdate[user] = this.ownerService.getOrCreate(user)
            }

        }

        //Delete transactions
        for (let transaction of processedTransactions) {

            this.processedTransactionRepository.removeForReindex(transaction)

            //Remove from results so we don't retain it.
            delete result.processedTransactionViewModels[transaction._id]
        }


        //Delete any actual blocks or underlying transactions that are more than blockConfirmations old
        let blocks:Block[] = this.blockService.findBetweenBlocks(result.startBlock, result.endBlock)
        let transactions:Transaction[] = this.transactionService.findBetweenBlocks(result.startBlock, result.endBlock)
        
        for (let block of blocks) {
            // console.log(`Clearing block #${block._id}`)
            this.blockService.remove(block)
        }

        for (let transaction of transactions) {
            // console.log(`Clearing transaction #${transaction._id}`)
            this.transactionService.remove(transaction)
        }

    }

    remove(processedTransaction:ProcessedTransaction) : void {
        return this.processedTransactionRepository.remove(processedTransaction)
    }

    getPreviousByInitiator(address:string, blockNumber:number, transactionIndex:number) : ProcessedTransaction | undefined {
        return this.processedTransactionRepository.getPreviousByInitiator(address, blockNumber, transactionIndex)
    }

    createProcessedEventUniverse(currentTransaction:ProcessedTransaction, e:any): ProcessedEvent {

        let processedEvent:ProcessedEvent = {
            _id: "",
            transactionIndex: null,
            blockNumber: null,
            processedTransactionId: currentTransaction._id,
            offChainEventId: null,
            logIndex: null,
            isMint: null,
            isBurn: null,
            isTransfer: null,
            namedArgs: null,
            amount: null,
            data: null,
            topics: null,
            args: null,
            tokenId: null,
            contractAddress: null,
            fromAddress: null,
            toAddress: null,
            event: null,
            lastUpdated: null,
            dateCreated: null
        }
        processedEvent.contractAddress = ethers.getAddress(e.address)
        processedEvent.processedTransactionId = currentTransaction._id
        processedEvent.blockNumber = currentTransaction.blockNumber
        processedEvent.transactionIndex = currentTransaction.transactionIndex
        processedEvent.logIndex =  Number(e.logIndex)
        processedEvent._id = `${processedEvent.processedTransactionId}-${processedEvent.logIndex}`
        // processedEvent.isMint = e.isMint
        // processedEvent.isBurn = e.isBurn
        processedEvent.event = e.event ?? null
        processedEvent.namedArgs = {}

        processedEvent.data = e.data ?? null
        processedEvent.topics = e.topics ?? null
         
            //Convert BigInt args to strings    
        processedEvent.args = e.args?.map(a => a.toString()) ?? null

        processedEvent.event = this.getEventName(e.topics[0]) ?? null
        
        if (processedEvent.event) {

            switch(processedEvent.event) {

                case "Transfer":
                    processedEvent.isTransfer = true
                    processedEvent.namedArgs.fromAddress = processedEvent.args![0]
                    processedEvent.namedArgs.toAddress = processedEvent.args![1]
                    processedEvent.namedArgs.tokenId = processedEvent.args![2]
                    break
                case "Approval":
                    processedEvent.namedArgs.owner = processedEvent.args![0]
                    processedEvent.namedArgs.approved = processedEvent.args![1]
                    processedEvent.namedArgs.tokenId = processedEvent.args![2]
                    break
                case "ApprovalForAll":
                    processedEvent.namedArgs.owner = processedEvent.args![0]
                    processedEvent.namedArgs.operator = processedEvent.args![1]
                    processedEvent.namedArgs.approved = processedEvent.args![2]
                    break
            }


            if (processedEvent.isTransfer && processedEvent.namedArgs?.fromAddress == "0x0000000000000000000000000000000000000000") {
                processedEvent.isMint = true
            }

            if (processedEvent.isTransfer && processedEvent.namedArgs?.toAddress == "0x0000000000000000000000000000000000000000") {
                processedEvent.isBurn = true
            }


            if (processedEvent.namedArgs?.fromAddress) {
                processedEvent.fromAddress = processedEvent.namedArgs.fromAddress
            }

            if (processedEvent.namedArgs?.toAddress) {
                processedEvent.toAddress = processedEvent.namedArgs.toAddress
            }

            if (processedEvent.namedArgs?.tokenId) {
                processedEvent.tokenId = parseInt(processedEvent.namedArgs.tokenId)
            }

            if (processedEvent.namedArgs?.amount) {
                processedEvent.amount = processedEvent.namedArgs.amount.toString()
            }

        }

        
        return processedEvent

    }

    createProcessedEventDiamond(currentTransaction:ProcessedTransaction, e:any) : ProcessedEvent {

        let processedEvent:ProcessedEvent = {
            _id: "",
            transactionIndex: null,
            blockNumber: null,
            processedTransactionId: currentTransaction._id,
            offChainEventId: null,
            logIndex: null,
            isMint: null,
            isBurn: null,
            isTransfer: null,
            namedArgs: null,
            amount: null,
            data: null,
            topics: null,
            args: null,
            tokenId: null,
            contractAddress: null,
            fromAddress: null,
            toAddress: null,
            event: null,
            lastUpdated: null,
            dateCreated: null
        }
        processedEvent.contractAddress = ethers.getAddress(e.address)
        processedEvent.processedTransactionId = currentTransaction._id
        processedEvent.blockNumber = currentTransaction.blockNumber
        processedEvent.transactionIndex = currentTransaction.transactionIndex
        processedEvent.logIndex =  Number(e.logIndex) 
        processedEvent._id = `${processedEvent.processedTransactionId}-${processedEvent.logIndex}`
        // processedEvent.isMint = e.isMint
        // processedEvent.isBurn = e.isBurn
        processedEvent.event = e.event ?? null
        processedEvent.namedArgs = {}

        processedEvent.data = e.data ?? null
        processedEvent.topics = e.topics ?? null
        
    
        processedEvent.event = this.getEventName(e.topics[0]) ?? null
        

        //Convert BigInt args to strings    
        processedEvent.args = e.args?.map(a => a.toString()) ?? null


        switch(processedEvent.event) {

            case "Transfer":
                processedEvent.isTransfer = true
                processedEvent.namedArgs.fromAddress = processedEvent.args![0]
                processedEvent.namedArgs.toAddress = processedEvent.args![1]
                processedEvent.namedArgs.amount = processedEvent.args![2]
                break

            case "MintReward":
                processedEvent.namedArgs.toAddress = processedEvent.args![0]
                processedEvent.namedArgs.mintPassId = processedEvent.args![1]
                processedEvent.namedArgs.amount = processedEvent.args![2]
                break

            case "DepositToTeam":
                processedEvent.namedArgs.fromAddress = processedEvent.args![0]
                processedEvent.namedArgs.amount = processedEvent.args![1]
                break
        }

        if (processedEvent.isTransfer && processedEvent.namedArgs?.fromAddress == "0x0000000000000000000000000000000000000000") {
            processedEvent.isMint = true
        }

        if (processedEvent.isTransfer && processedEvent.namedArgs?.toAddress == "0x0000000000000000000000000000000000000000") {
            processedEvent.isBurn = true
        }


        if (processedEvent.namedArgs?.fromAddress) {
            processedEvent.fromAddress = processedEvent.namedArgs.fromAddress
        }

        if (processedEvent.namedArgs?.toAddress) {
            processedEvent.toAddress = processedEvent.namedArgs.toAddress
        }

        if (processedEvent.namedArgs?.tokenId) {
            processedEvent.tokenId = parseInt(processedEvent.namedArgs.tokenId)
        }

        if (processedEvent.namedArgs?.amount) {
            processedEvent.amount = processedEvent.namedArgs.amount.toString()
        }


        return processedEvent

    }



    attributeKeyToInteger(key:string) {
        let hash = 0, i, chr;

      if (key.length === 0) return hash

      for (i = 0; i < key.length; i++) {

        chr = key.charCodeAt(i)
        hash = ((hash << 5) - hash) + chr
        hash |= 0 // Convert to 32bit integer
      }
      
      return hash
    }

    getEventName(hash) {

        hash = hash.toLowerCase()


        let transfer = ethers.id("Transfer(address,address,uint256)")
        let approval = ethers.id("Approval(address,address,uint256)")
        let approvalForAll = ethers.id("ApprovalForAll(address,address,bool)")

        let depositToTeam = ethers.id("DepositToTeam(address,uint256)")
        let mintReward = ethers.id("MintReward(address,uint256,uint256)")

        let roleGranted = ethers.id("RoleGranted(bytes32,address,address)")
        let roleRevoked = ethers.id("RoleRevoked(bytes32,address,address)")
        let roleAdminChanged = ethers.id("RoleAdminChanged(bytes32,bytes32,bytes32)")

        if (hash === roleGranted) return "RoleGranted"
        if (hash === roleRevoked) return "RoleRevoked"
        if (hash === roleAdminChanged) return "RoleAdminChanged"

        // ERC-721
        if (hash === transfer) return "Transfer";
        if (hash === approval) return "Approval";
        if (hash === approvalForAll) return "ApprovalForAll";

        // Custom Diamonds contract events
        if (hash === depositToTeam) return "DepositToTeam";
        if (hash === mintReward) return "MintReward";
    }


}



interface ProcessedTransactionsPage {
    lastUpdated?:string
    transactions?:TransactionViewModel[]
    rowItemViewModels?:{}
    // ens:{}
}

interface TransactionsViewModel {
    lastUpdated?:string
    transactions?:TransactionViewModel[],
    rowItemViewModels?:{}
    ens?:{}
}

interface ProcessedTransactionViewModel {
    _id?:string | null
    _rev?:string | null 
    blockNumber?:number | null
    transactionIndex?:number | null
    transactionFrom?:string | null
    tokenTraders?:string[] | null
    timestamp?:number | null
    tokenIds?:number[] | null
    // transactionValue?:TransactionValue
    previousId?:string | null
}

interface ProcessedEventViewModel {
    isMint: boolean | null | undefined
    isBurn: boolean | null | undefined
    namedArgs: any
    tokenId: number | null | undefined
    fromAddress: string | null | undefined
    toAddress: string | null | undefined
    event: string | null | undefined
}

interface TransactionViewModel {
    transaction?:ProcessedTransactionViewModel
    events?:ProcessedEventViewModel[]
}



export {
    ProcessedTransactionService, TransactionsViewModel, TransactionViewModel, ProcessedTransactionsPage
}

