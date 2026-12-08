import { Contract, ethers } from "ethers";
import { inject, injectable } from "inversify";

import { BlockService } from "./data/block-service.js";

import { ContractStateService } from "./data/contract-state-service.js";
import { TransactionService } from "./transaction-service.js";
import { ProcessedTransactionService } from "./data/processed-transaction-service.js";
import { OwnerService } from "./data/owner-service.js";
import { WalletService } from "./wallet-service.js";
import { TeamService } from "./data/team-service.js";
import { DiamondMintPassService } from "./data/diamond-mint-pass-service.js";
import { LogEventService } from "./log-event-service.js";
import { PlayerService } from "./data/player-service.js";
import { OffchainEventService } from "./data/offchain-event-service.js";
import { UserService } from "./data/user-service.js";
import { v4 as uuidv4 } from 'uuid';
import { TeamLeagueSeasonService } from "./data/team-league-season-service.js";
import { ContractType } from "./enums.js";
import { Block, ContractState, ProcessedEvent, ProcessedTransaction, Transaction, Owner, DiamondMintPass, Team, Player, User, TeamLeagueSeason } from "../repository/dtos.js";
import { SchemaService } from "./data/schema-service.js";
import { BlockRepository } from "../repository/block-repository.js";

const MAX_BLOCKS_TO_INDEX = 10000

@injectable()
class UniverseIndexerService {
    
    @inject(SchemaService)
    private schemaService: SchemaService

    @inject("BlockRepository")
    private blockRepository: BlockRepository

    blockNumber: number

    contractState: ContractState

    universeContract: Contract
    diamondContract:Contract

    // universeContractAddress:string
    diamondContractAddress:string

    private isIndexing:boolean = false
    private BLOCK_CONFIRMATIONS:number


    constructor(
        private playerService:PlayerService,
        private userService:UserService,
        private teamService:TeamService,
        @inject("WalletService") private walletService: WalletService,
        private blockService: BlockService,
        private processedTransactionService: ProcessedTransactionService,
        private transactionService: TransactionService,
        private contractStateService: ContractStateService,
        private ownerService: OwnerService,
        private diamondMintPassService:DiamondMintPassService,
        private offChainEventService:OffchainEventService,
        private logEventService:LogEventService,
        private teamLeagueSeasonService:TeamLeagueSeasonService
    ) { }

    


    async init(diamondContract: Contract, BLOCK_CONFIRMATIONS:number) {

        this.BLOCK_CONFIRMATIONS = BLOCK_CONFIRMATIONS


        // this.universeContractAddress = await universeContract.getAddress()
        this.diamondContractAddress = ethers.getAddress(await diamondContract.getAddress())


        console.log(`Starting transaction indexer for diamonds: ${this.diamondContractAddress}`)

        //Look up contract state
        this.contractState = this._getContractState(ethers.getAddress(this.diamondContractAddress))
        
        // this.universeContract = universeContract
        this.diamondContract = diamondContract

        this.logEventService.init(this.universeContract, this.diamondContract)
        

    }


    clearIndexResult() {
        return { processedTransactionViewModels: {}, ownersToUpdate: {}, tokensToUpdate: {}, gameTransactionsToUpdate: {}, diamondMintPassesToUpdate: {} }
    }
    


    async runUniverseIndexer() : Promise<ERCIndexResult> {
  
        //Don't allow this to run if if it's already running
        if (this.isIndexing) return 

        let indexResult:ERCIndexResult = this.clearIndexResult()


        this.isIndexing = true

        console.time(`Indexing universe...`)

        try {
  
            await this.indexUniverse(indexResult)

        } catch (ex) {
          console.log(ex)
          indexResult = this.clearIndexResult()
        }

        console.timeEnd(`Indexing universe...`)

        this.isIndexing = false

        return indexResult
  
    }

    async indexUniverse(result: ERCIndexResult): Promise<ERCIndexResult> {

        result.blockNumber = await this.walletService.provider.getBlockNumber()
        result.startBlock = this.getStartBlock(this.contractState)
        result.endBlock = this.getEndBlock(result.startBlock, result.blockNumber)

        console.log(`Indexing events in blocks ${result.startBlock}-${result.endBlock}`)

        const shouldIndex = result.endBlock > (this.contractState.lastIndexedBlock ?? 0)
        const allLogEvents = shouldIndex ? await this.logEventService.getRecentEvents(result.startBlock, result.endBlock) : []
        const downloaded = new Map<string, { block: Block, transaction: Transaction }>()

        //Download fresh chain data before beginning the SQLite transaction.
        for (let [key, events] of this.groupBy(allLogEvents, e => e.transactionHash)) {
            let data = await this.getTransactionAndBlock(key)
            if (events.some(event => event.blockHash && event.blockHash !== data.block.hash)) {
                throw new Error("Chain reorganized while indexing. Restarting on the next index run.")
            }
            downloaded.set(key, data)
        }

        let nextContractState = this.schemaService.transaction(() => {

            if (shouldIndex) {
                this.processedTransactionService.deleteERCBetweenBlocks(result)

                for (let { block, transaction } of downloaded.values()) {
                    this.blockRepository.put(block)
                    this.transactionService.put(transaction)
                }

                this.processUniverseEvents(allLogEvents, result, downloaded)
            }

            this.saveResult(result)
            this.processDeposits(result)

            if (shouldIndex) {
                return this.contractStateService.put({ ...this.contractState, lastIndexedBlock: result.endBlock })
            }

            return this.contractState
        })

        //Only advance the in-memory checkpoint after the transaction commits.
        this.contractState = nextContractState

        return result
    }

    private saveResult(result:ERCIndexResult) {

        //Save transactions
        this.saveProcessedTransactions(result)


        //Save tokens


        //Save token owners
        this.saveTokenOwners(result)

        //Save mint passes
        this.saveDiamondMintPasses(result)


    }


    private processDeposits(result:ERCIndexResult) {

        //Check for deposits that are more than BLOCK_CONFIRMATIONS blocks old and don't have an associated off-chain event 
        let unprocessedDeposits:ProcessedEvent[] = this.processedTransactionService.getUnprocessedDepositEvents(this.diamondContractAddress)

        let readyToProcess = unprocessedDeposits.filter( d => d.blockNumber < result.startBlock)

        console.log(`Deposits: ${unprocessedDeposits.length} pending ( ${readyToProcess?.length } ready to process )`)

        for (let unprocessedDeposit of readyToProcess) {
            this.processDeposit(unprocessedDeposit)
        }

    }

    private processDeposit(unprocessedDeposit:ProcessedEvent) {

        //Get the user at this address and get their team
        if (!unprocessedDeposit.fromAddress || unprocessedDeposit.amount == null) throw new Error("Incomplete deposit event.")
        let user = this.userService.getByAddress(unprocessedDeposit.fromAddress)
        if (!user) return
        let teams:Team[] = this.teamService.getByUser(user)

        if (teams?.length > 0) {

            let team:Team = teams[0]

            //Process the deposit
            let offChainEventTransactionId = uuidv4()
            let offChainEvent = this.offChainEventService.createTeamMintEvent(team._id, unprocessedDeposit.amount, { type: "deposit" }, offChainEventTransactionId)

            //Make note of the offchain event associated with this event.
            unprocessedDeposit.offChainEventId = offChainEvent._id

            //Resave
            this.processedTransactionService.putEvent(unprocessedDeposit)

            //make the offchain event aware of the processed event it was based on
            offChainEvent.processedEventId = unprocessedDeposit._id

            //Resave
            this.offChainEventService.put(offChainEvent)

                    
            //Update team's balance.
            let tls = this.teamLeagueSeasonService.getMostRecent(team)
            if (!tls) throw new Error("Team league season not found for deposit.")

            tls.financeSeason.diamondBalance = this.offChainEventService.getBalanceForTeamId(ContractType.DIAMONDS, team._id)


            this.teamLeagueSeasonService.put(tls)

        }

    }

    private processUniverseEvents(events:any[], result:ERCIndexResult, downloaded:Map<string, { block: Block, transaction: Transaction }>) {

        let processedCount =0

        const groupedEvents = this.groupBy(events, e => e.transactionHash)

        if (groupedEvents.size > 0) {

            console.log(`Universe: Found ${events.length} events up to block ${result.endBlock}`)

            for (let key of groupedEvents.keys()) {

                // let currentTransaction:TransactionViewModel = {}
                let transactionUser: Owner

                let transactionEvents = groupedEvents.get(key)

                console.time(`Processesing / ${key} / (${processedCount + 1} of ${groupedEvents.size})`)

                const { block, transaction } = downloaded.get(key)!


                let processedTransaction:ProcessedTransaction = {
                    _id: transaction.hash!,
                    _rev: null,
                    contractAddress: transaction.receipt?.contractAddress ?? null,
                    transactionFrom: transaction.from,
                    blockNumber: transaction.blockNumber,
                    transactionIndex: transaction.transactionIndex,
                    tokenTraderIds: [],
                    diamondTraderIds: [],
                    tokenIds: [],
                    timestamp: block.timestamp,
                    dateCreated: null,
                    lastUpdated: null,
                    tokenTraders: [],
                    diamondTraders: []
                }

                //Create processed events
                let processedEvents:ProcessedEvent[] = transactionEvents.map( te => {

                    let address = ethers.getAddress(te.address)

                    if (address == this.diamondContractAddress) return this.processedTransactionService.createProcessedEventDiamond(processedTransaction, te)
                    // if (address == this.universeContractAddress) return this.processedTransactionService.createProcessedEventUniverse(processedTransaction, te)
                    
                }).filter((event): event is ProcessedEvent => event != null)


                for (let ercEvent of processedEvents) {

                    let fromOwner: Owner
                    let toOwner: Owner

                    if (!block || !processedTransaction) throw new Error("Block and/or transaction not found.")

                    //Look up/create the from address
                    transactionUser = this._getTokenOwner(processedTransaction.transactionFrom, result)

                    transactionUser.lastActive = new Date(processedTransaction.timestamp! * 1000).toISOString()


                    //First handle withdraw events
                    //Diamonds
                    if( ercEvent.contractAddress == this.diamondContractAddress) {

                        if (ercEvent.event == "MintReward") {

                            let mintPass:DiamondMintPass = this._getDiamondMintPass(ercEvent.namedArgs.mintPassId, result)

                            if (mintPass) { //in theory this could actually not be in the database if we're syncing an existing league
                                mintPass.processedTransactionId = processedTransaction._id
                            }
                            
                        }

                        if (ercEvent.isTransfer) {

                            //Look up/create the from address
                            fromOwner = this._getTokenOwner(ercEvent.namedArgs.fromAddress, result)
                            toOwner = this._getTokenOwner(ercEvent.namedArgs.toAddress, result)

                            if (fromOwner._id != "0x0000000000000000000000000000000000000000") {
                                fromOwner.diamondBalance = (BigInt(fromOwner.diamondBalance ?? "0") - BigInt(ercEvent.namedArgs.amount)).toString()
                            }

                            if (toOwner._id != "0x0000000000000000000000000000000000000000") {
                                toOwner.diamondBalance = (BigInt(toOwner.diamondBalance ?? "0") + BigInt(ercEvent.namedArgs.amount)).toString()
                            }

                        }

                    }

                    // if( ercEvent.contractAddress == this.universeContractAddress) {

                    //     //Tokens
                    //     if (ercEvent.namedArgs?.tokenId) {

                    //         let tokenId = parseInt(ercEvent.namedArgs.tokenId)

                    //         //Look up/create the from address



                    //         //Grab token info


                    //         if (ercEvent.isTransfer) {
                    //             // token.ownerId = toOwner._id
                    //         }

                    //     }

                    // }


                }




                this.setProcessedTransactionTokens(result, processedTransaction, processedEvents)
                this.setProcessedTransactionTokenTraders(result, processedTransaction, processedEvents)
                this.setProcessedTransactionDiamondTraders(result, processedTransaction, processedEvents)


                result.processedTransactionViewModels[processedTransaction._id] = {
                    events: processedEvents,
                    transaction: processedTransaction
                }


                // result.mostRecentTransaction = result.processedTransactionViewModels[processedTransaction._id]

                console.timeEnd(`Processesing / ${key} / (${processedCount + 1} of ${groupedEvents.size})`)

                processedCount++

            }

        }


    }
    
    private async getTransactionAndBlock(transactionKey:string): Promise<{ block: Block, transaction: Transaction }> {

        let transaction = await this.transactionService.download(transactionKey)
        let data = await this.walletService.provider.getBlock(transaction.blockNumber!)

        if (!data || data.hash !== transaction.blockHash) {
            throw new Error("Transaction block changed during indexing.")
        }

        let block:Block = {
            _id: data.number.toString(),
            hash: data.hash,
            parentHash: data.parentHash,
            number: data.number,
            ethUSDPrice: null,
            timestamp: data.timestamp,
            nonce: data.nonce,
            difficulty: data.difficulty.toString(),
            gasLimit: data.gasLimit.toString(),
            gasUsed: data.gasUsed.toString(),
            miner: data.miner,
            extraData: data.extraData,
            baseFeePerGas: data.baseFeePerGas?.toString() ?? null,
            dateCreated: null,
            lastUpdated: null
        }

        return { block: block, transaction: transaction }
    }

    private saveProcessedTransactions(result: ERCIndexResult) {

        console.log(`Saving ${Object.keys(result.processedTransactionViewModels).length} processed transactions`)

        let transactionsToSave = []
        let eventsToSave = []

        for (let _id of Object.keys(result.processedTransactionViewModels)) {
            transactionsToSave.push(result.processedTransactionViewModels[_id].transaction)
            eventsToSave.push(...result.processedTransactionViewModels[_id].events)
        }


        //Save transactions
        this.processedTransactionService.putAll(transactionsToSave)

        //Save events
        this.processedTransactionService.putEvents(eventsToSave)


    }

    private saveTokenOwners(result: ERCIndexResult) {

        console.time(`Saving ${Object.keys(result.ownersToUpdate).length} updated token owners`);

        for (let owner of Object.keys(result.ownersToUpdate)) {

            let tokenOwner = result.ownersToUpdate[owner]

            // //Set tokenIds


            // //Figure out which tokens they own 
            // this.ownerService.setTokenIds(tokenOwner, tokenEvents)


            //Set diamond balance
            let diamondEvents = this.processedTransactionService.getEventsByOwner(this.diamondContractAddress, tokenOwner._id)

            tokenOwner.diamondBalance = "0"
            this.ownerService.setDiamondBalance(tokenOwner, diamondEvents)


            // //Update count before saving.
            tokenOwner.count = tokenOwner.tokenIds?.length ?? 0


            this.ownerService.put(tokenOwner)

        }


        console.timeEnd(`Saving ${Object.keys(result.ownersToUpdate).length} updated token owners`);

    }

    private saveDiamondMintPasses(result: ERCIndexResult) {
        
        console.log(`Saving ${Object.keys(result.diamondMintPassesToUpdate).length} mint passes `)

        for (let mintPassId of Object.keys(result.diamondMintPassesToUpdate)) {
            this.diamondMintPassService.put(result.diamondMintPassesToUpdate[mintPassId])
        }

    }

    // translateEventToERCEvent(event: any) : ERCEvent {

    //     let ercEvent = new ERCEvent()
    
    //     ercEvent.removed = event.removed
    //     ercEvent.address = event.address
    //     ercEvent.data = event.data
    //     ercEvent.topics = event.topics
    //     ercEvent.logIndex =  Number(event.logIndex) 
        
    //     ercEvent.event = event.fragment?.name
    //     ercEvent.eventSignature = event.eventSignature     
        
    //     ercEvent.dateCreated = new Date(new Date().toUTCString()).toJSON()
    //     ercEvent.transactionHash = event.transactionHash
    
    //     //Convert BigInt args to strings    
    //     ercEvent.args = event.args?.map(a => a.toString())

    //     ercEvent.namedArgs = {}

    //     //Check wether it's a transfer and if it's newer than the most recently recorded transfer
    //     if (ercEvent.address == this.universeContractAddress) {
            
    //         switch(ercEvent.event) {

    //             case "Transfer":
    //                 ercEvent.isTransfer = true
    //                 ercEvent.namedArgs.fromAddress = ercEvent.args[0]
    //                 ercEvent.namedArgs.toAddress = ercEvent.args[1]
    //                 ercEvent.namedArgs.tokenId = ercEvent.args[2]
    //                 break
    //             case "Approval":
    //                 ercEvent.namedArgs.owner = ercEvent.args[0]
    //                 ercEvent.namedArgs.approved = ercEvent.args[1]
    //                 ercEvent.namedArgs.tokenId = ercEvent.args[2]
    //                 break
    //             case "ApprovalForAll":
    //                 ercEvent.namedArgs.owner = ercEvent.args[0]
    //                 ercEvent.namedArgs.operator = ercEvent.args[1]
    //                 ercEvent.namedArgs.approved = ercEvent.args[2]
    //                 break


    //         }

    //     } else if (ercEvent.address == this.diamondContractAddress) {

    //         switch(ercEvent.event) {

    //             case "Transfer":
    //                 ercEvent.isTransfer = true
    //                 ercEvent.namedArgs.fromAddress = ercEvent.args[0]
    //                 ercEvent.namedArgs.toAddress = ercEvent.args[1]
    //                 ercEvent.namedArgs.amount = ercEvent.args[2]
    //                 break

    //             case "MintReward":
    //                 ercEvent.namedArgs.mintPassId = ercEvent.args[0]
    //                 ercEvent.namedArgs.amount = ercEvent.args[1]
    //                 break

    //             case "WithdrawFromTeam":
    //                 ercEvent.namedArgs.mintPassId = ercEvent.args[0]
    //                 ercEvent.namedArgs.tokenId = ercEvent.args[1]
    //                 ercEvent.namedArgs.amount = ercEvent.args[2]
    //                 break

    //             case "DepositToTeam":
    //                 ercEvent.namedArgs.mintPassId = ercEvent.args[0]
    //                 ercEvent.namedArgs.tokenId = ercEvent.args[1]
    //                 ercEvent.namedArgs.amount = ercEvent.args[2]
    //                 break
    //         }

    //     }

    //     if (ercEvent.isTransfer && ercEvent.namedArgs?.fromAddress == "0x0000000000000000000000000000000000000000") {
    //         ercEvent.isMint = true
    //     }

    //     if (ercEvent.isTransfer && ercEvent.namedArgs?.toAddress == "0x0000000000000000000000000000000000000000") {
    //         ercEvent.isBurn = true
    //     }

    
    //     // ercEvent._id = `${ercEvent.blockHash}-${ercEvent.transactionHash}-${ercEvent.logIndex}`

    //     return ercEvent
    // }

    /**
     * Gets contract state by address and creates a new record if it doesn't exist.
     * @param contractAddress 
     * @returns 
     */
    private _getContractState(contractAddress: string) {

        let contractState = this.contractStateService.get(contractAddress)

        if (!contractState) {
            contractState = this.contractStateService.put({
                _id: contractAddress,
                indexRate: null,
                startBlock: null,
                lastIndexedBlock: 0,
                dateCreated: null,
                lastUpdated: null
            })
        }

        return contractState
    }

    private async _updateBlockNumber() {
        try {
            this.blockNumber = await this.walletService.provider.getBlockNumber()
        } catch (ex) { 
            console.log(ex) 
        }

    }

    private getStartBlock(contractState: ContractState) {
        if (!contractState.lastIndexedBlock) return 0

        let block = contractState.lastIndexedBlock - this.BLOCK_CONFIRMATIONS

        return block >= 0 ? block : 0

    }

    private getEndBlock(startBlock:number, blockNumber:number) {
        return blockNumber - startBlock > MAX_BLOCKS_TO_INDEX ? startBlock + MAX_BLOCKS_TO_INDEX : blockNumber
    }



    private _getTokenOwner(ownerAddress:string | null, result:ERCIndexResult): Owner {

        if (!ownerAddress) throw new Error("Missing owner address.")

        if (!result.ownersToUpdate[ownerAddress]) {
            let tokenOwner: Owner = this.ownerService.getOrCreate(ownerAddress)
            result.ownersToUpdate[ownerAddress] = tokenOwner
        } 

        return result.ownersToUpdate[ownerAddress]
    }

    private _getToken(tokenId, result:ERCIndexResult) {

        if (!result.tokensToUpdate[tokenId]) {

            let player:Player = this.playerService.getByTokenId(tokenId)

            if (player) {
                result.tokensToUpdate[tokenId] = player
            }

        } 

        return result.tokensToUpdate[tokenId]

    }

    private _getDiamondMintPass(mintPassId:string, result:ERCIndexResult) {

        if (!result.diamondMintPassesToUpdate[mintPassId]) {

            let diamondMintPass:DiamondMintPass = this.diamondMintPassService.get(mintPassId)

            if (diamondMintPass) {
                result.diamondMintPassesToUpdate[mintPassId] = diamondMintPass
            }

        } 

        return result.diamondMintPassesToUpdate[mintPassId]

    }

    private setProcessedTransactionTokens (result:ERCIndexResult, processedTransaction:ProcessedTransaction, processedEvents:ProcessedEvent[]) {

        //Grab token ids from transactions and save on transaction
        let tokenIds = processedEvents.map(pe => pe.tokenId).filter((id): id is number => id != null)

        if (tokenIds?.length > 0) {
            processedTransaction.tokenIds = Array.from(new Set(tokenIds))
            // Token associations are teams in the persisted DTO; player tokens are not stored here.
        }
        
    }

    private setProcessedTransactionTokenTraders(result:ERCIndexResult, processedTransaction:ProcessedTransaction, processedEvents:ProcessedEvent[]) {

        //Grab token senders
        let from = new Set(processedEvents?.map(pe => pe.fromAddress))
        let to = new Set(processedEvents?.map(pe => pe.toAddress))

        let tokenTraders = Array.from(new Set([...from, ...to])).filter((address): address is string => address != null)
        
        if (tokenTraders?.length > 0) {
            processedTransaction.tokenTraderIds!.push(...tokenTraders)
            processedTransaction.tokenTraders = processedTransaction.tokenTraderIds.map(t => this._getTokenOwner(t, result))
        }

    }

    private setProcessedTransactionDiamondTraders(result:ERCIndexResult, processedTransaction:ProcessedTransaction, processedEvents:ProcessedEvent[]) {

        //Grab token senders
        let from = new Set(processedEvents?.map(pe => pe.fromAddress))
        let to = new Set(processedEvents?.map(pe => pe.toAddress))

        let diamondTraders = Array.from(new Set([...from, ...to])).filter((address): address is string => address != null)
        
        if (diamondTraders?.length > 0) {
            processedTransaction.diamondTraderIds!.push(...diamondTraders)
            processedTransaction.diamondTraders = processedTransaction.diamondTraderIds.map(t => this._getTokenOwner(t, result))
        }

    }


    /**
     * @description
     * Takes an Array<V>, and a grouping function,
     * and returns a Map of the array grouped by the grouping function.
     *
     * @param list An array of type V.
     * @param keyGetter A Function that takes the the Array type V as an input, and returns a value of type K.
     *                  K is generally intended to be a property key of V.
     *
     * @returns Map of the array grouped by the grouping function.
     */
    groupBy(list, keyGetter) {

        const map = new Map()

        list.forEach((item) => {

            const key = keyGetter(item)
            const collection = map.get(key)
            if (!collection) {
                map.set(key, [item])
            } else {
                collection.push(item)
            }
        })
        return map
    }




}












interface ERCIndexResult {
    gameTransactionsToUpdate: {}
    ownersToUpdate: Record<string, Owner>
    processedTransactionViewModels: Record<string, { transaction: ProcessedTransaction, events: ProcessedEvent[] }>
    tokensToUpdate: Record<number, Player | undefined>
    diamondMintPassesToUpdate: Record<string, DiamondMintPass>
    // mostRecentTransaction?:TransactionViewModel
    startBlock?:number
    endBlock?:number
    blockNumber?:number
}




// interface EventsResult {
//     events:any[]
//     endBlock:number
// }

export {
    UniverseIndexerService, ERCIndexResult
}