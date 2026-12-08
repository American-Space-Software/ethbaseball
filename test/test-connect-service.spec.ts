import { getContainer } from "./inversify.config.js"

import { SchemaService } from "../src/service/data/schema-service.js"

import assert from "node:assert/strict"

import { ConnectService } from "../src/service/connect-service.js"
import { SignatureTokenService } from "../src/service/data/signature-token-service.js"

import { Wallet } from "ethers"
import { UserService } from "../src/service/data/user-service.js"
import { v4 as uuidv4 } from 'uuid';
import { User } from "../src/repository/dtos.js"

describe('ConnectService', () => {

    let service: ConnectService
    let signatureTokenService:SignatureTokenService
    let userService:UserService

    let schemaService:SchemaService

    beforeEach(async () => {

        let container = getContainer()

        schemaService = container.get(SchemaService)
        await schemaService.load()

        service = container.get(ConnectService)
        signatureTokenService = container.get(SignatureTokenService)
        userService = container.get(UserService)

    })

    it("should fail to connect Discord with invalid signature", () => {

        let user = createTestUser()

        assert.throws(
            () => service.connectAddressToUser(user._id, "abc", "123"),
            /invalid BytesLike value/
        )

    })

    it("should connect discord to owner", async () => {

        let wallet = Wallet.createRandom()
        let user = createTestUser()

        let signatureToken = signatureTokenService.getOrCreate(wallet.address)

        let message = `@ ${signatureToken.token}`
        let signature = await wallet.signMessage(message)

        let address = service.connectAddressToUser(user._id, message, signature)

        assert.strictEqual(address, wallet.address)

        let fetchedUser = userService.get(user._id)

        assert.strictEqual(fetchedUser.address, wallet.address)

    })

    function createTestUser(): User {

        let user:User = {
            _id: uuidv4(),
            address: null,
            discordId: null,
            discordAccessToken: null,
            discordRefreshToken: null,
            discordProfile: null,
            dateCreated: null,
            lastUpdated: null
        }

        return userService.put(user)

    }

    afterEach(() => {

        schemaService.close()

    })

})