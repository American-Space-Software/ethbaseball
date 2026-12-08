import { inject, injectable } from "inversify"

import { BlockRepository } from "../../repository/block-repository.js"
import { WalletService } from "../wallet-service.js"
import { Block } from "../../repository/dtos.js"


@injectable()
class BlockService {

    public constructor(
        @inject("BlockRepository") private readonly blockRepository: BlockRepository,
        @inject("WalletService") private readonly walletService: WalletService
    ) {}

    public async getOrDownload(blockNumber: number): Promise<Block | undefined> {
        let block: Block | undefined

        try {
            block = this.blockRepository.get(blockNumber.toString())
        } catch (ex) {
            console.log(ex)
        }

        if (!block) {
            try {
                console.log(`Downloading block #${blockNumber}`)

                const data = await this.walletService.provider.getBlock(blockNumber)

                if (!data) {
                    return undefined
                }

                block = {
                    _id: blockNumber.toString(),
                    hash: data.hash,
                    parentHash: data.parentHash,
                    number: data.number,
                    timestamp: data.timestamp,
                    nonce: data.nonce,
                    difficulty: data.difficulty?.toString(),
                    gasLimit: data.gasLimit?.toString(),
                    gasUsed: data.gasUsed?.toString(),
                    miner: data.miner,
                    extraData: data.extraData,
                    baseFeePerGas: data.baseFeePerGas?.toString() ?? null,
                    ethUSDPrice: null,
                    lastUpdated: null,
                    dateCreated: null
                }

                block = this.blockRepository.put(block)
            } catch (ex) {
                console.log(ex)
            }
        }

        return block
    }

    public put(block: Block): Block {
        return this.blockRepository.put(block)
    }

    public remove(block: Block): void {
        this.blockRepository.remove(block)
    }

    public putAll(blocks: Block[]): void {
        this.blockRepository.putAll(blocks)
    }

    public findBetweenBlocks(startBlock: number, endBlock: number): Block[] {
        return this.blockRepository.findBetweenBlocks(startBlock, endBlock)
    }

}


export {
    BlockService
}