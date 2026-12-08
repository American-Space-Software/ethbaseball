import { inject, injectable } from "inversify";

import { LeagueRepository } from "../../repository/league-repository.js";

import { PlayerService } from "./player-service.js";
import { League } from "../../repository/dtos.js";


@injectable()
class LeagueService {

    @inject("LeagueRepository")
    private leagueRepository:LeagueRepository

    constructor(
        private playerService:PlayerService
    ) {}

    get(_id:string) : League | undefined {
        return this.leagueRepository.get(_id)
    }

    getByRank(rank:number) : League | undefined {
        return this.leagueRepository.getByRank(rank)
    }

    put(league:League) {
        return this.leagueRepository.put(league)
    }

    list() {
        return this.leagueRepository.list()
    }

    listByRankAsc() : League[] {
        return this.leagueRepository.listByRankAsc()
    }




}



export {
    LeagueService
}