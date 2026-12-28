import { strict as assert } from "assert"
import { SeedService } from "../src/service/data/seed-service.js"

describe("SeedService", () => {

    it("should produce identical random number sequences for the same seed", () => {

        const seedService = new SeedService()
        const seed = 3501906569911843

        const first = seedService.getRNG(seed)
        const second = seedService.getRNG(seed)

        for (let i = 0; i < 10000; i++) {
            assert.equal(first(), second())
        }

    })

})