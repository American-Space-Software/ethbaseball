import { inject, injectable } from "inversify";
import { Universe, Image, City, Team, Stadium, League, Season, TeamLeagueSeason, User } from "../repository/dtos.js";
import { SchemaService } from "./data/schema-service.js";

import { UniverseRepository } from "../repository/universe-repository.js";
import { ImageService } from "./data/image-service.js";

import { v4 as uuidv4 } from 'uuid';

import fs from "fs"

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

import { FinanceService, MAX_DEVELOPMENT_BUDGET_PERCENT } from "./finance-service.js";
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


    generateTeam(name:string, city:City, color1:string, color2:string, tokenId:number) {

        let team:Team = {
            _id: uuidv4(),
            name: null,
            abbrev: null,
            mintKey: null,
            userId: null,
            longTermRating: { rating: 1500, ratingDeviation: GLICKO_SETTINGS.rd, volatility: GLICKO_SETTINGS.vol },
            seasonRating: { rating: 1500, ratingDeviation: GLICKO_SETTINGS.rd, volatility: GLICKO_SETTINGS.vol },
            developmentStrategy: { budgetPercent: MAX_DEVELOPMENT_BUDGET_PERCENT },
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
                    developmentStrategy: { budgetPercent: MAX_DEVELOPMENT_BUDGET_PERCENT },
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




