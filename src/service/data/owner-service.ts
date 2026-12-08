import { inject, injectable } from "inversify";

import { OwnerRepository } from "../../repository/owner-repository.js";

import { ProcessedEvent, Owner, PaginationOptions } from "../../repository/dtos.js";
import { ethers } from "ethers";
import { OffchainEventService } from "./offchain-event-service.js";
import { ContractType } from "../enums.js";



@injectable()
class OwnerService {

    @inject("OwnerRepository")
    private ownerRepository:OwnerRepository

    constructor(
        private offchainEventService:OffchainEventService
    ) {}

    get(_id:string) {
        return this.ownerRepository.get(_id)
    }

    getOrCreate(walletAddress:string) {

        let existing = this.ownerRepository.get(walletAddress)
        if (existing) return existing

        return this.ownerRepository.put({
            _id: walletAddress,
            diamondBalance: "0",
            diamondBalanceDecimal: 0,
            offChainDiamondBalance: "0",
            offChainDiamondBalanceDecimal: 0,
            count: 0,
            transactionCount: 0,
            tokenIds: [],
            lastActive: null,
            lastUpdated: null,
            dateCreated: null
        })

    }

    getUpdatedSince(lastUpdated:Date, options?:PaginationOptions) : Owner[] {
        return this.ownerRepository.getUpdatedSince(lastUpdated, options)
    }

    listByCount(options?:PaginationOptions): Owner[] {
        return this.ownerRepository.listByCount(options)
    }

    listByDiamonds(options?:PaginationOptions): Owner[] {
        return this.ownerRepository.listByDiamonds(options)
    }

    listByOffChainDiamonds(options?:PaginationOptions): Owner[] {
        return this.ownerRepository.listByOffChainDiamonds(options)
    }

    put(owner:Owner) {
        return this.ownerRepository.put(owner)
    }

    // async syncOffChainBalances(options?:any) {

    //     let owners = await this.listByOffChainDiamonds(options)

    //     console.time(`Syncing offchain balance of ${owners.length} owners`)

    //     let events = await this.offchainEventService.list(ContractType.DIAMONDS, options)

    //     let ownerEvents = {}

    //     for (let e of events) {

    //         let ownerAddresses = [e.fromAddress, e.toAddress].filter( a => a != undefined && a != null)

    //         for (let a of ownerAddresses) {
    //             let existing = ownerEvents[a]
    //             if (!existing) ownerEvents[a] = []
    //             ownerEvents[a].push(e)
    //         }

    //     }


    //     let i=1
    //     for (let owner of owners) {

    //         let offchainBalance = this.offchainEventService.getBalanceForOwnerFromEvents(owner, ownerEvents[owner._id] || [])

    //         if (offchainBalance != owner.offChainDiamondBalance) {
    //             this.setOfflineDiamondBalance(owner, offchainBalance)
    //             await this.put(owner, options)
    //         }

    //         i++
    //     }

    //     console.timeEnd(`Syncing offchain balance of ${owners.length} owners`)


    // }

    setTokenIds(owner:Owner, processedEvents:ProcessedEvent[]) {

        owner.tokenIds = []

        //Look through events
        for (let event of processedEvents) {

            if (event.toAddress && event.tokenId) {

                if (event.toAddress == owner._id) {

                    //Add
                    owner.tokenIds.push(event.tokenId)

                } else {

                    //Remove
                    if (owner.tokenIds.includes(event.tokenId)) {
                        owner.tokenIds.splice( owner.tokenIds.indexOf(event.tokenId), 1 )
                    }
                }

            }

        }

    }


    setDiamondBalance(owner:Owner, processedEvents:ProcessedEvent[]) {

        owner.diamondBalance = "0"

        //Look through events
        for (let event of processedEvents) {

            if (event.isTransfer && event.toAddress && event.namedArgs.amount) {
                if (event.toAddress == owner._id) {
                    owner.diamondBalance = (  BigInt(owner.diamondBalance || 0) + BigInt(event.namedArgs.amount) ).toString() 
                } else {
                    owner.diamondBalance = (  BigInt(owner.diamondBalance || 0) - BigInt(event.namedArgs.amount) ).toString() 
                }

            }

        }

        owner.diamondBalanceDecimal = parseFloat(ethers.formatUnits(owner.diamondBalance, "ether"))

    }


    setOfflineDiamondBalance(owner:Owner, offChainDiamondBalance:string) {
        owner.offChainDiamondBalance = offChainDiamondBalance
        owner.offChainDiamondBalanceDecimal = parseFloat(ethers.formatUnits(owner.offChainDiamondBalance, "ether"))
    }


    count(): number {
        return this.ownerRepository.count()
    }



    putAll(owners:Owner[]) {
        return this.ownerRepository.putAll(owners)
    }

    getByIds(_ids:string[], options?:PaginationOptions) : Owner[] {
        return this.ownerRepository.getByIds(_ids, options)
    }




}



interface OwnerPage {
    tokenOwners?:LeaderboardRowViewModel[]
}


interface LeaderboardRowViewModel {
    _id?:string
    ensName?:string
    count?:number
    lastActive?:string
    rank?:number
}

export {
    OwnerService, OwnerPage, LeaderboardRowViewModel
}