import { injectable } from "inversify";

import seedrandom from "seedrandom"


@injectable()
class SeedService {

    private rng

    constructor() {}

    getRNG() {

        if (!this.rng) {
            this.rng = new seedrandom()
        }

        return this.rng

    }


}



export {
    SeedService
}