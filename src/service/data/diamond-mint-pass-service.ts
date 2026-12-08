import { inject, injectable } from "inversify"

import { DiamondMintPassRepository } from "../../repository/diamond-mint-pass-repository.js"

import random from "crypto-random-bigint"
import dayjs from "dayjs"
import { DiamondMintPass, User } from "../../repository/dtos.js"


@injectable()
class DiamondMintPassService {

    public constructor(@inject("DiamondMintPassRepository") private readonly diamondMintPassRepository: DiamondMintPassRepository) {}

    public getUnmintedByUser(user: User): DiamondMintPass[] {
        return this.diamondMintPassRepository.getUnmintedByUser(user)
    }

    public generateMintPass(toUserId: string, toAddress: string, amount: string): DiamondMintPass {
        const expires = dayjs(new Date(new Date().toUTCString())).add(1, "year").toDate().getTime() / 1000

        const mintPass: DiamondMintPass = {
            _id: random(256).toString(),
            toUserId: toUserId,
            toAddress: toAddress,
            amount: amount,
            expires: expires,
            r: null,
            s: null,
            v: null,
            processedTransactionId: null,
            lastUpdated: null,
            dateCreated: null
        }

        return this.diamondMintPassRepository.put(mintPass)
    }

    public get(_id: string): DiamondMintPass | undefined {
        return this.diamondMintPassRepository.get(_id)
    }

    public put(dmp: DiamondMintPass): DiamondMintPass {
        return this.diamondMintPassRepository.put(dmp)
    }

    public getByUser(user: User): DiamondMintPass[] {
        return this.diamondMintPassRepository.getByUser(user)
    }

}


export {
    DiamondMintPassService
}