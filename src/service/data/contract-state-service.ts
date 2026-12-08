import { inject, injectable } from "inversify"

import { ContractStateRepository } from "../../repository/contract-state-repository.js"
import { ContractState } from "../../repository/dtos.js"


@injectable()
class ContractStateService {

    public constructor(@inject("ContractStateRepository") private readonly contractStateRepository: ContractStateRepository) {}

    public get(_id: string): ContractState | undefined {
        return this.contractStateRepository.get(_id)
    }

    public put(contractState: ContractState): ContractState {
        return this.contractStateRepository.put(contractState)
    }

}


export {
    ContractStateService
}