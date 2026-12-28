import { injectable } from "inversify"
import seedrandom from "seedrandom"

@injectable()
class SeedService {

    getRNG(seed?:number) {
        return seedrandom(seed?.toString())
    }

}

export {
    SeedService
}