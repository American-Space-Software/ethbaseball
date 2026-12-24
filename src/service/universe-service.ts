import { inject, injectable } from "inversify";
import { Universe, Image, City, Team, Stadium, League, Season, TeamLeagueSeason, User } from "../repository/dtos.js";
import { SchemaService } from "./data/schema-service.js";

import { UniverseRepository } from "../repository/universe-repository.js";
import { IPFSService } from "./ipfs-service.js";
import { ImageService } from "./data/image-service.js";

import { v4 as uuidv4 } from 'uuid';

import fs from "fs"

import { CID } from "@ipld/car/writer";
import { faker } from '@faker-js/faker'
import pluralize from "pluralize"



import { SEED_DATA } from "../repository/city-seed-data.js";
import { CityRepository } from "../repository/city-repository.js";
import { TeamService } from "./data/team-service.js";
import { TEAM_COLORS, TEAM_NAMES } from "../repository/team-repository.js";
import { CityService } from "./data/city-service.js";
import { SeedService } from "./data/seed-service.js";
import { StadiumService } from "./data/stadium-service.js";
import { LeagueService } from "./data/league-service.js";
import { SeasonService } from "./data/season-service.js";

import { LadderService } from "./ladder-service.js";
import { ScheduleService } from "./schedule-service.js";
import { TeamLeagueSeasonService } from "./data/team-league-season-service.js";
import dayjs from "dayjs";

import { FinanceService } from "./finance-service.js";
import { FinanceSeason, GLICKO_SETTINGS, TEAMS_PER_TIER } from "./enums.js";
import { Rolls }  from 'baseball-sim-engine';
import { TeamTransactionService } from "./data/team-transaction-service.js";
import { UserService } from "./data/user-service.js";

const BASE_DIAMOND_REWARD = "100000000000000000000" //100 EBLD

@injectable()
class UniverseService {

    @inject(SchemaService)
    private schemaService:SchemaService

    @inject("UniverseRepository")
    private universeRepository:UniverseRepository

    @inject("CityRepository")
    private cityRepository:CityRepository


    constructor(
        private ipfsService:IPFSService,
        private imageService:ImageService,
        private teamService:TeamService,
        private cityService:CityService,
        private seedService:SeedService,
        private stadiumService:StadiumService,
        private leagueService:LeagueService,
        private seasonService:SeasonService,
        private teamLeagueSeasonService:TeamLeagueSeasonService,
        private teamTransactionService:TeamTransactionService,
        private ladderService:LadderService,
        private scheduleService:ScheduleService,
        private financeService:FinanceService,
        private userService:UserService,
        @inject("universe") private _universe:Function,
        @inject("config") private _config:Function
    ) {}



    public get universe()  {
        return this._universe()
    }

    public get config() : any  {
        return this._config()
    }

    getIPFSDirectory(universe:Universe) {
        return `/export/universe`
    }
    

    get(id:string) : Universe | undefined {
        return this.universeRepository.get(id)
    }

    getByDiamondAddress(diamondAddress:string) : Universe | undefined {
        return this.universeRepository.getByDiamondAddress(diamondAddress)
    }

    getActive() : Universe | undefined {
        return this.universeRepository.getActive()
    }

    list(limit:number, offset:number) : Universe[] {
        return this.universeRepository.list(limit, offset)
    }

    put(universe:Universe) : Universe {
        return this.universeRepository.put(universe)
    }


    async exportSVGIfChanged(path:string, cid:string, content:string) {

        //Write to IPFS
        let stat

        try {
            stat = await this.ipfsService.heliaStat(path)
        } catch(ex) {}

        if (!stat?.cid || stat.cid?.toString() != cid) {
            await this.ipfsService.heliaMFSWrite(new TextEncoder().encode(content), path)
        }

    }

    async exportBufferIfChanged(path:string, cid:string, content:Uint8Array) {

        //Write to IPFS
        let stat

        try {
            stat = await this.ipfsService.heliaStat(path)
        } catch(ex) {}

        if (!stat?.cid || stat.cid?.toString() != cid) {
            await this.ipfsService.heliaMFSWrite(content, path)
        }

    }

    // async exportTeamIPFS(ipfsDirectory:string, team:Team, metadata:NFTMetadata) {

    //     //Write to IPFS
    //     let metadataContent = JSON.stringify(metadata)
    //     let metadataCid = await Hash.of(metadataContent)

    //     await this.exportSVGIfChanged(`${ipfsDirectory}/metadata/${team.tokenId}.json`, metadataCid, metadataContent)

    //     // if (image.svg) {
    //     //     await this.exportSVGIfChanged(`${ipfsDirectory}/images/${image.cid}.svg`, image.cid, image.svg)
    //     // } else {
    //     //     await this.exportBufferIfChanged(`${ipfsDirectory}/images/${image.cid}.png`, image.cid, image.data1024x1024)
    //     // }

    // }


    async exportImageIPFS(ipfsDirectory:string, image:Image) : Promise<string> {

        let imagePath

        if (image.svg) {
            imagePath = `${image.cid}.svg`
            await this.exportSVGIfChanged(`${ipfsDirectory}/images/${imagePath}`, image.cid, image.svg)
        } else {
            imagePath = `${image.cid}.png`
            await this.exportBufferIfChanged(`${ipfsDirectory}/images/${imagePath}`, image.cid, image.data1024x1024)
        }

        return imagePath

    }


    // async exportGeneratingPlayerIPFS(ipfsDirectory:string, animation:Animation, image:Image, metadata:NFTMetadata) {

    //     //Write to IPFS
    //     let metadataContent = JSON.stringify(metadata)
    //     let metadataCid = await Hash.of(metadataContent)

    //     await this.exportIfChanged(`${ipfsDirectory}/metadata/generating.json`, metadataCid, metadataContent)
    //     await this.exportIfChanged(`${ipfsDirectory}/animations/${animation.cid}.html`, animation.cid, animation.content)
    //     await this.exportIfChanged(`${ipfsDirectory}/images/${image.cid}.html`, image.cid, image.svg)
    // }
    
    async exportToIPFS(ipfsDirectory:string, logoPath:string, bannerPath:string) : Promise<string> {


        //Save act metadata
        let contractMetadataPath = `${ipfsDirectory}/contractMetadata.json`
        let contractMetadata:ContractMetadata = await this.exportContractMetadata(logoPath, bannerPath)

        await this.ipfsService.heliaAdd(  new TextEncoder().encode(JSON.stringify(contractMetadata)), contractMetadataPath  )

        let stat = await this.ipfsService.heliaStat(ipfsDirectory)

        //@ts-ignore
        return stat.cid.toString()

    }

    async getUniverseCid(universe:Universe) : Promise<CID> {

        let ipfsDirectory = this.getIPFSDirectory(universe)

        let stat = await this.ipfsService.heliaStat(ipfsDirectory)

        //@ts-ignore
        return stat.cid

    }

    async exportContractMetadata(logoPath:string, bannerPath:string) : Promise<ContractMetadata> {

        let result:ContractMetadata = {
          name: "Ethereum Baseball League",
          description: `Ethereum Baseball League (EBL) is an online baseball game where you run a franchise, compete against other teams, watch games live, and play through a 162-day season on top of an open baseball simulation engine.

 - Own a franchise as an NFT (ERC-721) on Ethereum. 
 - 280 teams · 10 leagues · 162-day seasons with a 30-day offseason. 
 - Daily simulated games with live box scores and play-by-play. 
 - Diamonds (ERC-20) fund contracts, payroll, and operations. 
 - Promotion & relegation — climb to the Apex League or fall behind. 
 - 100% open source (MIT) — fork and run your own custom universe.

Join us at [https://playebl.com](https://playebl.com)`,
          external_link: "https://playebl.com",
          image: `ipfs://${logoPath}`,
          banner_image: `ipfs://${bannerPath}`,
          seller_fee_basis_points: 0, //TODO: Setting this to anything other than zero ruins OpenSea. Investigate.
        }
    

        return result
    
    }

    clearDirectory(directory) {

        if (fs.existsSync(directory)) {
            fs.rmdirSync(directory, { recursive: true })
        } else {
            fs.mkdirSync(directory, { recursive: true })
        }
    }

    async clearIPFSDirectory(directory) {

        //Clear IPFS animations folder
        try {
            let stat = await this.ipfsService.heliaStat(directory)
            await this.ipfsService.heliaRm(directory, { force: true })
        } catch(ex) {}

    }

    async syncMetadata(universe:Universe, config) : Promise<CID> {

        let season:Season = this.seasonService.getMostRecent()

        let tlss:TeamLeagueSeason[] = this.teamLeagueSeasonService.listBySeason(season)
        
        let ipfsDirectory = this.getIPFSDirectory(universe)

        //Clear IPFS images folder
        await this.clearIPFSDirectory(`${ipfsDirectory}/images`)
        await this.clearIPFSDirectory(`${ipfsDirectory}/metadata`)
        await this.clearIPFSDirectory(`${ipfsDirectory}/animation`)



        try {
            let stat = await this.ipfsService.heliaStat(ipfsDirectory)
            await this.ipfsService.heliaRm(ipfsDirectory)
        } catch(ex) {}

        await this.ipfsService.heliaMkDir(`${ipfsDirectory}`, { force: true })
        await this.ipfsService.heliaMkDir(`${ipfsDirectory}/animations`, { force: true })
        await this.ipfsService.heliaMkDir(`${ipfsDirectory}/images`, { force: true })
        await this.ipfsService.heliaMkDir(`${ipfsDirectory}/metadata`, { force: true })



        let pathMap = {}

        //Write the logo to IPFS
        let logoBuffer = fs.readFileSync(`src/web/html/images/logo.png`)
        let logo:Image = await this.imageService.createImageFromContent(logoBuffer, undefined, undefined, undefined)

        await this.exportBufferIfChanged(`${ipfsDirectory}/images/${logo.cid}.png`, logo.cid, logo.dataFull)

        pathMap["logo"] = `${logo.cid}.png`


        //Write the OpenSea banner to IPFS
        let openSeaBuffer = fs.readFileSync(`src/web/html/images/opensea_banner.png`)
        let openSeaBanner:Image = await this.imageService.createImageFromContent(openSeaBuffer, undefined, undefined, undefined)

        await this.exportBufferIfChanged(`${ipfsDirectory}/images/${openSeaBanner.cid}.png`, openSeaBanner.cid, openSeaBanner.dataFull)

        pathMap["banner"] = `${openSeaBanner.cid}.png`


        // //First go through all of the NFTs and write the image to the image folder
        // for (let tls of tlss) {

        //     let tlsPlain:TeamLeagueSeason = tls.get({ plain: true })

        //     console.time(`Exporting image for ${tlsPlain.city.name} ${tlsPlain.team.name}`)

        //     let image = await this.imageService.get(tls.logoId)

        //     //Export to IPFS
        //     pathMap[tls.teamId] = await this.exportImageIPFS(ipfsDirectory, image)

        //     console.timeEnd(`Exporting image for ${tlsPlain.city.name} ${tlsPlain.team.name}`)

        // }

        //Get the cid of the image directory
        let ipfsImagesStat = await this.ipfsService.heliaStat(`${ipfsDirectory}/images`)
        let imagesCid = ipfsImagesStat.cid.toString()

        //Now go through the teams and generate metadata
        // for (let tls of tlss) {

        //     let tlsPlain:TeamLeagueSeason = tls.get({ plain: true })

        //     console.time(`Generating metadata for ${tlsPlain.city.name} ${tlsPlain.team.name}`)

        //     // let metadata = await this.teamService.createNFTMetadata(tlsPlain.city, tlsPlain.team, `${imagesCid}/${pathMap[tls.teamId]}` )

        //     //Export to IPFS
        //     // await this.exportTeamIPFS(ipfsDirectory, tlsPlain.team, metadata)

        //     console.timeEnd(`Generating metadata for ${tlsPlain.city.name} ${tlsPlain.team.name}`)

        // }


        await this.exportToIPFS(ipfsDirectory, `${imagesCid}/${pathMap["logo"]}`, `${imagesCid}/${pathMap["banner"]}`)

        let cid = await this.getUniverseCid(universe)

        await this.generateCAR(cid, config)

        return cid


    }

    async generateCAR(cid, config) {

        //Generate CAR
        const { writer, out } = await this.ipfsService.createCAR(cid)
        
        const carBlobPromise = this.ipfsService.carWriterOutToBlob(out)

        await this.ipfsService.exportCAR(cid, writer)

        fs.writeFileSync(`${config.publicPath}/export.car`, new Uint8Array(await (await carBlobPromise).arrayBuffer()))


        //Clear/create directories
        this.clearDirectory(`${config.publicPath}/animations`)
        this.clearDirectory(`${config.publicPath}/images`)
        this.clearDirectory(`${config.publicPath}/metadata`)

        //Now unpack it.
        await this.ipfsService.writeCAR(`${config.publicPath}/export.car`, config.publicPath)
    }

    generateTeam(name:string, city:City, color1:string, color2:string, tokenId:number) {

        let team:Team = {
            _id: uuidv4(),
            name: null,
            abbrev: null,
            mintKey: null,
            userId: null,
            longTermRating: { rating: 1500, ratingDeviation: GLICKO_SETTINGS.rd, volatility: GLICKO_SETTINGS.vol },
            seasonRating: { rating: 1500, ratingDeviation: GLICKO_SETTINGS.rd, volatility: GLICKO_SETTINGS.vol },
            developmentStrategy: { budgetPercent: 50 },
            colors: { color1: "", color2: "" },
            lastGamePlayed: null,
            dateCreated: null,
            lastUpdated: null
        }
        team.name = name
        team.abbrev = city.name[0] + team.name.split(' ').map(word => word[0].toUpperCase()).join("")

        //Create a stadium for them to play at.
        let stadium:Stadium = {
            _id: uuidv4(),
            capacity: 15000,
            name: `${faker.company.name()} Field`,
            ownerId: null,
            transactionHash: null,
            dateCreated: null,
            lastUpdated: null
        }

        team.colors = {
            color1: color1,
            color2: color2
        }


        return {
            team: team,
            stadium: stadium
        }

    }

    generateTeams(rng, allCities:City[], numberOfTeams:number) : TeamWithLocation[] {

        return this.schemaService.transaction(() => {

            let teams:TeamWithLocation[] = []

            let chosenCities:City[] = []
            let maxxedCities:City[] = []

            for (let i=0; i<numberOfTeams; i++) {

                let team:Team = {
                    _id: uuidv4(),
                    name: null,
                    abbrev: null,
                    mintKey: null,
                    userId: null,
                    longTermRating: { rating: 1500, ratingDeviation: GLICKO_SETTINGS.rd, volatility: GLICKO_SETTINGS.vol },
                    seasonRating: { rating: 1500, ratingDeviation: GLICKO_SETTINGS.rd, volatility: GLICKO_SETTINGS.vol },
                    developmentStrategy: { budgetPercent: 50 },
                    colors: { color1: "", color2: "" },
                    lastGamePlayed: null,
                    dateCreated: null,
                    lastUpdated: null
                }

                let city:City

                do {
                    //Random top 100 city
                    city = allCities[Rolls.getRoll(rng, 0, 99)]
                } while(maxxedCities.filter( c => c._id == city._id).length > 0)

                chosenCities.push(city)
                if (chosenCities.filter ( c => c._id == city._id ).length > 1) maxxedCities.push(city)

                //Create a stadium for them to play at.
                let stadium:Stadium = {
                    _id: uuidv4(),
                    capacity: 15000,
                    name: `${faker.company.name()} Field`,
                    ownerId: null,
                    transactionHash: null,
                    dateCreated: null,
                    lastUpdated: null
                }

                stadium = this.stadiumService.put(stadium)

                let color1 = TEAM_COLORS[i].color1
                let color2 = TEAM_COLORS[i].color2

                team.colors = {
                    color1: color1,
                    color2: color2
                }

                //Name the team
                let name =  Array.from(TEAM_NAMES)[Rolls.getRoll(rng, 0, TEAM_NAMES.size - 1)]

                team.name = `${pluralize(name)}`
                team.abbrev = city.name[0] + team.name.split(' ').map(word => word[0].toUpperCase()).join("")


                team = this.teamService.put(team)

                teams.push({
                    team: team,
                    city: city,
                    stadium: stadium
                })


            }

            return teams

        })

    }





    runLeagueGenerator(universe:Universe, season:Season, rank:number, name:string, numberOfTeams:number) {

        this.schemaService.transaction(() => {

            let rng = this.seedService.getRNG()

            let league:League = {
                _id: uuidv4(),
                rank: rank,
                name: name,
                baseDiamondReward: BASE_DIAMOND_REWARD,
                pitchEnvironmentTarget: null,
                dateCreated: null,
                lastUpdated: null
            }

            league = this.leagueService.put(league)


            let cities = this.cityService.list(1000, 0)

            let games = this.scheduleService.getScheduleLength(numberOfTeams)
            let teams = this.generateTeams( rng, cities, numberOfTeams)

            for (let t of teams) {

                let botUser:User = this.userService.getOrCreateBotUser()

                let financeSeason:FinanceSeason = this.financeService.getDefaultFinanceSeason(games)
                let tls:TeamLeagueSeason = this.teamLeagueSeasonService.initNew(t.team, league, season, t.city, t.stadium, financeSeason)

                let logo = this.imageService.createCityTeamLogo(t.city, t.team)
                tls.logoId = logo._id

                tls = this.teamLeagueSeasonService.put(tls)

                this.teamTransactionService.fillAndValidateRoster(botUser, t.team, tls, [], season, new Date(universe.currentDate!), true)

            }

            let tlss = this.teamLeagueSeasonService.listByLeagueAndSeason(league, season)
            this.scheduleService.scheduleLeague(tlss, league, season)
        })

    }

    loadPresetLeagues(universe:Universe, season:Season, leagues:LeagueInfo[], config) {

        this.schemaService.transaction(() => {

            let cities = this.cityService.list(1000, 0)

            for (let leagueInfo of leagues) {

                let games = this.scheduleService.getScheduleLength(leagueInfo.teams.length)

                let league:League = {
                    _id: uuidv4(),
                    rank: leagueInfo.league.rank,
                    name: leagueInfo.league.name,
                    baseDiamondReward: BASE_DIAMOND_REWARD,
                    pitchEnvironmentTarget: null,
                    dateCreated: null,
                    lastUpdated: null
                }

                league = this.leagueService.put(league)

                for (let t of leagueInfo.teams) {

                    let botUser:User = this.userService.getOrCreateBotUser()
                
                    let city = cities.find( c => c.name == t.city.name && c.state == t.city.state)

                    if (!city) {
                        throw new Error("City not found.")
                    }

                    let teamStadium = this.generateTeam(t.name, city, t.colors.color1, t.colors.color2, t.tokenId)

                    if (t.reserved == true) {
                        teamStadium.team.mintKey = uuidv4()   
                    }

                    this.teamService.put(teamStadium.team)

                    let team:Team = this.teamService.get(teamStadium.team._id)!


                    let stadium = this.stadiumService.put(teamStadium.stadium)

                    let financeSeason = this.financeService.getDefaultFinanceSeason(games)
                    let tls:TeamLeagueSeason = this.teamLeagueSeasonService.initNew(team, league, season, city, stadium, financeSeason)


                    //Try to load custom logo
                
                    // let logo:Image

                    // try {

                    //     let logoData = fs.readFileSync(`${config.runDir}/logos/${team.tokenId}.png`) 

                    //     const image = await Jimp.read(logoData)

                    //     image.resize({ w: 1024, h: 1024 })

                    //     let thumbnail1024Data = await image.getBuffer("image/png")

                    //     image.resize({ w: 100, h: 100 })

                    //     let thumbnail100Data = await image.getBuffer("image/png")

                    //     image.resize({ w: 60, h: 60 })

                    //     let thumbnail60Data = await image.getBuffer("image/png")

                    
                    //     logo = await this.imageService.createImageFromContent(logoData,thumbnail60Data, thumbnail100Data, thumbnail1024Data)
                    // } catch(ex) {}


                    // if (!logo) {
                    let logo = this.imageService.createCityTeamLogo(city, team)
                    // }
                
                
                    tls.logoId = logo._id

                    tls = this.teamLeagueSeasonService.put(tls)


                    this.teamTransactionService.fillAndValidateRoster(botUser, team, tls, [], season, new Date(universe.currentDate!), true)

                }

                let tlss = this.teamLeagueSeasonService.listByLeagueAndSeason(league, season)
                this.scheduleService.scheduleLeague(tlss, league, season)

            }

        })

    }

    setupCities() {

        this.schemaService.transaction(() => {

            //Only do this once ever 
            let list = this.cityRepository.list(100000, 0)
            if (list?.length > 0) return

            for (let cityRow of SEED_DATA) {
            
                let city:City = {
                    _id: cityRow.rank.toString(),
                    name: cityRow.name,
                    state: cityRow.state,
                    population: cityRow.population,
                    dateCreated: null,
                    lastUpdated: null
                }
                this.cityRepository.put(city)
            }

        })

    }

    setup(universe:Universe, config) {

        this.schemaService.transaction(() => {

            this.setupCities()

            let existingLeague = this.leagueService.getByRank(1)

            if (!existingLeague) {
      
              let leagueList:LeagueInfo[] | undefined = process.env.LEAGUE_LIST ? JSON.parse(process.env.LEAGUE_LIST) : undefined

              if (leagueList && leagueList.length == 0) {
                  throw new Error("At least one league is required.")
              }

              let seasonLength = leagueList
                  ? Math.max(...leagueList.map(info => this.scheduleService.getScheduleLength(info.teams.length)))
                  : this.scheduleService.getScheduleLength(TEAMS_PER_TIER)

              let startDate = dayjs.utc(universe.currentDate).startOf("day")
              let season:Season = {
                  _id: uuidv4(),
                  startDate: startDate.toISOString(),
                  endDate: startDate.add(seasonLength - 1, "day").endOf("day").toISOString(),
                  isComplete: false,
                  isInitialized: false,
                  promotionRelegationLog: null,
                  dateCreated: null,
                  lastUpdated: null
              }

              season = this.seasonService.put(season)

              if (leagueList) {
                  this.loadPresetLeagues(universe, season, leagueList, config)
              } else {
                  this.runLeagueGenerator(universe, season, 1, "The Apex League", TEAMS_PER_TIER)
                  this.runLeagueGenerator(universe, season, 2, "The Second League", TEAMS_PER_TIER)
                  this.runLeagueGenerator(universe, season, 3, "The Third League", TEAMS_PER_TIER)
                  this.runLeagueGenerator(universe, season, 4, "The Fourth League", TEAMS_PER_TIER)
                  this.runLeagueGenerator(universe, season, 5, "The Fifth League", TEAMS_PER_TIER)
                  this.runLeagueGenerator(universe, season, 6, "The Sixth League", TEAMS_PER_TIER)
                  this.runLeagueGenerator(universe, season, 7, "The Seventh League", TEAMS_PER_TIER)
                  this.runLeagueGenerator(universe, season, 8, "The Eighth League", TEAMS_PER_TIER)
                  this.runLeagueGenerator(universe, season, 9, "The Ninth League", TEAMS_PER_TIER)
                  this.runLeagueGenerator(universe, season, 10, "The Tenth League", TEAMS_PER_TIER)
              }

              this.ladderService.generatePlayerPool(season)

              season.isInitialized = true
              this.seasonService.put(season)


            }

        })

    }

    
}

interface TeamWithLocation {
    team:Team
    city:City
    stadium:Stadium
}


interface ContractMetadata {

    name?:string
    description?:string

    image?:string
    banner_image?:string

    external_link?:string 
    
    seller_fee_basis_points?:number
    fee_recipient?:string

    license?:string
} 


interface LeagueInfo {
    league: {
      name: string
      rank: number
    }
    teams: {
      tokenId: number
      name: string
      city: {
        name: string
        state: string
      }
      colors: {
        color1: string
        color2: string
      }
      rank: number,
      reserved: boolean
    }[]
  }


export {
    UniverseService, TeamWithLocation
}






    // private async _publishAnimations(ipfsDirectory:string, animationCids:string[]) {

    //     await this.ipfsService.heliaMkDir(`${ipfsDirectory}/animations`)

    //     for (let animationCid of animationCids) {

    //         let animation = await this.animationService.get(animationCid)

    //         let ipfsFilename = `${ipfsDirectory}/animations/${animation.cid}.html`

    //         const result = await this.ipfsService.heliaAdd(new TextEncoder().encode(animation.content), ipfsFilename)

    //         if (result.toString() !== animation.cid.toString()) {
    //             throw new Error(`Incorrect cid when saving animation. Expected: ${animation.cid}, Result: ${result.toString()}`)
    //         }

    //     }

    // }

    // private async _publishImages(ipfsDirectory:string, imageCids:string[]){

    //     await this.ipfsService.heliaMkDir(`${ipfsDirectory}/images`)

    //     for (let imageCid of imageCids) {
            
    //         let image = await this.imageService.get(imageCid)

    //         let ipfsFilename = `${ipfsDirectory}/images/${image.cid}.jpg` 

    //         //Add to IPFS
    //         const result = await this.ipfsService.heliaAdd(await this.imageService.getImageContent(image), ipfsFilename)

    //         //Validate cid
    //         if (result.toString() != image.cid) {    
    //             throw new Error(`Incorrect cid when saving image. Expected: ${image.cid}, Result: ${result.toString()}`)
    //         }

    //     }

    // }

    // private async _publishNFTMetadata(ipfsDirectory:string, universe:Universe, players:Player[])  {

    //     await this.ipfsService.heliaMkDir(`${ipfsDirectory}/metadata`)

    //     let metadataNFTMap = {}

    //     for (let thePlayer of players) {

    //         // let item = this.exportService.prepareItem(theItem)

    //         // let ipfsFilename = `${ipfsDirectory}/metadata/${item.tokenId}.json`


    //         // let coverImage:Image = await this.imageService.get(item.coverImageId)
    //         // let nftMetadata = await this.itemService.exportNFTMetadata(channel, item, coverImage)
            
    //         // let content = new TextEncoder().encode(JSON.stringify(nftMetadata))
    //         // let contentCid = await Hash.of(content)

    //         // metadataNFTMap[contentCid] = nftMetadata

    //         // const result = await this.ipfsService.heliaAdd(content, ipfsFilename)



    //     }

    // }



    // const getSeasonHomeGameCount = (team:Team) => {
    //     return Object.values(schedule).flat().filter(g => g.homeId == team._id).length
    // }

    // const getSeasonHomeAwayCount = (team1:Team, team2:Team) => {

    //     return {
    //         team1HomeCount: Object.values(schedule).flat().filter(g => g.homeId == team1._id && g.awayId == team2._id).length,
    //         team2HomeCount: Object.values(schedule).flat().filter(g => g.homeId == team2._id && g.awayId == team1._id).length,

    //     }

    // }

    // countGamesBetweenTeams(schedule:Schedule) {

    //     return Object.values(schedule).flat().reduce((acc, game) => {
    //         // Initialize objects for the home and away teams if not already present
    //         if (!acc[game.homeId]) acc[game.homeId] = {}
    //         if (!acc[game.awayId]) acc[game.awayId] = {}
        
    //         // Increment game count for the home team's opponent
    //         acc[game.homeId][game.awayId] = (acc[game.homeId][game.awayId] || 0) + 1
        
    //         // Increment game count for the away team's opponent
    //         acc[game.awayId][game.homeId] = (acc[game.awayId][game.homeId] || 0) + 1
        
    //         return acc
    //     }, {} as Record<string, Record<string, number>>)

    // }

