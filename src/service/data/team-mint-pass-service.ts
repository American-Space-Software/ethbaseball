import { inject, injectable } from "inversify";

import { TeamMintPassRepository } from "../../repository/team-mint-pass-repository.js";
import dayjs from "dayjs";
import random from 'crypto-random-bigint';
import { TeamMintPass } from "../../repository/dtos.js";



@injectable()
class TeamMintPassService {

    @inject("TeamMintPassRepository")
    private teamMintPassRepository:TeamMintPassRepository

    constructor(
    ) {}

    delete(dmp:TeamMintPass): void {
        return this.teamMintPassRepository.delete(dmp)
    }

    getByAddressAndTokenId(address:string, tokenId:number): TeamMintPass[] {
        return this.teamMintPassRepository.getByAddressAndTokenId(address, tokenId)
    }

    generateTeamMintPass(to:string, tokenId:number, ethCost:string, totalDiamonds:string): TeamMintPass {

        let expires = dayjs(new Date(new Date().toUTCString())).add(1, 'year').toDate().getTime() / 1000

        let teamMintPass:TeamMintPass = {
            _id: random(256).toString(),
            to: to,
            tokenId: tokenId,
            ethCost: ethCost,
            totalDiamonds: totalDiamonds,
            expires: expires,
            r: null,
            s: null,
            v: null,
            lastUpdated: null,
            dateCreated: null
        }

        return this.teamMintPassRepository.put(teamMintPass)
    }


    get(id:string): TeamMintPass | undefined {
        return this.teamMintPassRepository.get(id)
    }

    put(dmp:TeamMintPass): TeamMintPass {
        return this.teamMintPassRepository.put(dmp)
    }

    getByTokenId(tokenId:number): TeamMintPass[] {
        return this.teamMintPassRepository.getByTokenId(tokenId)
    }

    getByAddress(address:string): TeamMintPass[] {
        return this.teamMintPassRepository.getByAddress(address)
    }


}

export {
    TeamMintPassService
}