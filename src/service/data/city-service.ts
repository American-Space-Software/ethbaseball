import { inject, injectable } from "inversify"

import { CityRepository } from "../../repository/city-repository.js"
import { City } from "../../repository/dtos.js"


@injectable()
class CityService {

    public constructor(@inject("CityRepository") private readonly cityRepository: CityRepository) {}

    public get(_id: string): City | undefined {
        return this.cityRepository.get(_id)
    }

    public getByIds(ids: string[]): City[] {
        return this.cityRepository.getByIds(ids)
    }

    public put(city: City): City {
        return this.cityRepository.put(city)
    }

    public list(limit: number = -1, offset: number = 0): City[] {
        return this.cityRepository.list(limit, offset)
    }

}


export {
    CityService
}