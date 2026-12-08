import { inject, injectable } from "inversify";

import { StadiumRepository } from "../../repository/stadium-repository.js";
import { Stadium } from "../../repository/dtos.js";


@injectable()
class StadiumService {


    @inject("StadiumRepository")
    private stadiumRepository:StadiumRepository

    constructor(
    ) {}

    get(_id:string) {
        return this.stadiumRepository.get(_id)
    }

    put(stadium:Stadium) {
        return this.stadiumRepository.put(stadium)
    }

}

export {
    StadiumService
}