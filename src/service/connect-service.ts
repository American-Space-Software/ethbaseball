import { inject, injectable } from "inversify";
import { ConnectLinkRepository } from "../repository/connect-link-repository.js";
import dayjs from "dayjs";
import { ethers } from "ethers";
import { SignatureTokenRepository } from "../repository/signature-token-repository.js";
import { UserService } from "./data/user-service.js";
import { SchemaService } from "./data/schema-service.js";
import { ConnectLink, User } from "../repository/dtos.js";

@injectable()
class ConnectService {

    @inject("ConnectLinkRepository")
    private connectLinkRepository:ConnectLinkRepository

    @inject("SignatureTokenRepository")
    private signatureTokenRepository:SignatureTokenRepository

    constructor(
        private userService:UserService,
        private schemaService:SchemaService
    ) {}

    createConnectLink(discordId:string, discordUsername:string): ConnectLink {

        return this.schemaService.transaction(() => {

            //Expire/remove any existing.
            let existing:ConnectLink[] = this.connectLinkRepository.getByDiscordId(discordId)

            for (let c of existing) {
                this.connectLinkRepository.delete(c)
            }

            //Now create a new one.
            return this.connectLinkRepository.create({
                discordId: discordId,
                discordUsername: discordUsername,
                discordMessageId: null,
                discordChannelId: null,
                discordGuildId: null
            })

        })

    }

    validateConnectLink(connectLink:ConnectLink) {

        if (!connectLink) {
            throw new Error(`Connect link not found. Please /connect again in Discord.`)
        }

        let diff = dayjs().diff(dayjs(connectLink.dateCreated), 'minute')

        if (diff > 15) {
            throw new Error(`Connect link has expired. Please /connect again in Discord.`)
        }

    }

    get(id:string): ConnectLink | undefined {
        return this.connectLinkRepository.get(id)
    }

    put(connectLink:ConnectLink): ConnectLink {
        return this.connectLinkRepository.put(connectLink)
    }

    connectAddressToUser(userId:string, message:string, signature:string): string {

        return this.schemaService.transaction(() => {

            let user:User = this.userService.get(userId)

            if (!user) {
                throw new Error("User not found.")
            }

            let recoveredAddress = this.validateSignature(message, signature)

            //Find any existing users using this address and remove it.
            let existing:User = this.userService.getByAddress(recoveredAddress)

            if (existing && existing._id != user._id) {

                existing.address = null

                if (existing.discordId) {
                    this.userService.put(existing)
                } else {
                    this.userService.delete(existing)
                }

            }

            user.address = recoveredAddress

            this.userService.put(user)

            return recoveredAddress

        })

    }

    validateSignature(message:string, signature:string): string {

        //Check if it has a valid signature.
        const recoveredAddress = ethers.verifyMessage(message, signature)

        if (!ethers.isAddress(recoveredAddress)) {
            throw new Error("Invalid signature.")
        }

        const token = message.slice(message.indexOf("@") + 1).trim()

        let signatureToken = this.signatureTokenRepository.get(recoveredAddress)

        if (!signatureToken || !signatureToken.expires || token != signatureToken.token || dayjs(signatureToken.expires).isBefore(dayjs())) {
            throw new Error("Invalid signature token.")
        }

        return recoveredAddress
    }

}


export {
    ConnectService
}