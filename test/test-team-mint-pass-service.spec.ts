import assert from "node:assert/strict"

import { Container } from "inversify"
import dayjs from "dayjs"

import { getContainer } from "./inversify.config.js"
import { SchemaService } from "../src/service/data/schema-service.js"
import { TeamMintPassService } from "../src/service/data/team-mint-pass-service.js"


describe("TeamMintPassService", () => {

    let container: Container
    let schemaService: SchemaService
    let service: TeamMintPassService

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        service = container.get(TeamMintPassService)
    })

    afterEach(() => {
        schemaService.close()
    })

    it("generates and persists a team mint pass", () => {
        const pass = service.generateTeamMintPass(
            "address-1",
            100,
            "50000000000000000",
            "1000000000000000000000"
        )

        assert.ok(pass._id)

        assert.equal(pass.to, "address-1")
        assert.equal(pass.tokenId, 100)
        assert.equal(pass.ethCost, "50000000000000000")
        assert.equal(pass.totalDiamonds, "1000000000000000000000")

        assert.equal(pass.r, null)
        assert.equal(pass.s, null)
        assert.equal(pass.v, null)

        assert.deepEqual(service.get(pass._id), pass)
    })

    it("generates an id within the unsigned 256-bit range", () => {
        const pass = service.generateTeamMintPass(
            "address-1",
            100,
            "0",
            "0"
        )

        assert.match(pass._id, /^\d+$/)

        const id = BigInt(pass._id)

        assert.ok(id >= 0n)
        assert.ok(id < (1n << 256n))
    })

    it("generates distinct ids for multiple mint passes", () => {
        const first = service.generateTeamMintPass(
            "address-1",
            100,
            "0",
            "0"
        )

        const second = service.generateTeamMintPass(
            "address-1",
            100,
            "0",
            "0"
        )

        assert.notEqual(first._id, second._id)
        assert.equal(service.getByAddress("address-1").length, 2)
    })

    it("generates mint passes that expire one year later", () => {
        const before = dayjs(
            new Date(new Date().toUTCString())
        ).add(1, "year").unix()

        const pass = service.generateTeamMintPass(
            "address-1",
            100,
            "0",
            "0"
        )

        const after = dayjs(
            new Date(new Date().toUTCString())
        ).add(1, "year").unix()

        assert.ok(pass.expires)
        assert.ok(pass.expires >= before)
        assert.ok(pass.expires <= after)
        assert.ok(Number.isInteger(pass.expires))
    })

})