import { inject, injectable } from "inversify";

import { SignatureTokenRepository } from "../../repository/signature-token-repository.js";
import { v4 as uuidv4 } from 'uuid';
import { SignatureToken } from "../../repository/dtos.js";


@injectable()
class SignatureTokenService {

    @inject("SignatureTokenRepository")
    private signatureTokenRepository:SignatureTokenRepository

    constructor(
    ) {}

    get(_id:string) : SignatureToken | undefined {
        return this.signatureTokenRepository.get(_id)
    }

    getOrCreate(address:string) {

        let signatureToken = this.signatureTokenRepository.get(address)

        if (!signatureToken) {
            signatureToken = {
                _id: address,
                token: null,
                expires: null,
                dateCreated: null,
                lastUpdated: null
            }
        }

        signatureToken.token = uuidv4()

        let now = new Date(new Date().toUTCString())
        signatureToken.expires = new Date(now.getTime() + 30 * 60 * 1000).toISOString()

        signatureToken = this.signatureTokenRepository.put(signatureToken)

        return signatureToken



    }

    // put(token:SignatureToken) {
    //     return this.signatureTokenRepository.put(token)
    // }

}

export {
    SignatureTokenService
}