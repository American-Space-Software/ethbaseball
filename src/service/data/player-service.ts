import { inject, injectable } from "inversify"

import { PlayerRepository } from "../../repository/player-repository.js"
import { UniverseRepository } from "../../repository/universe-repository.js"
import { v4 as uuidv4 } from "uuid"

import { faker } from '@faker-js/faker'
import { SeedService } from "./seed-service.js"


import glicko2 from "glicko2"

import { ImageService } from "./image-service.js"
import { StatService } from "../stat-service.js"
import {   Rating, BallSwingByCount, InZoneByCount, PlayerStatLines, PersonalityType, PlayerPercentileRatings, TeamSeasonId,  FREE_AGENT_DAYS_TO_FLOOR, AVG_AAV_CONTRACT, PLAYER_LEAGUE_AVERAGE_RATING, PlayerGrade, GLICKO_SETTINGS, HittingProfile, PitchingProfile, DEFAULT_PLAYER_STARTING_AGE, DEFAULT_MAX_PITCH_COUNT, MIN_AAV_CONTRACT, MAX_AAV_CONTRACT, ContractYear } from "../enums.js"


import zodiacFn from 'zodiac-signs'
import { ethers } from "ethers"
import { PlayerLeagueSeasonService } from "./player-league-season-service.js"
import { SeasonService } from "./season-service.js"
import { TeamLeagueSeasonService } from "./team-league-season-service.js"
import dayjs from "dayjs"
import { PlayerSharedService } from "../shared/player-shared-service.js"
import { ContactProfile, ContactTypeRollInput, FielderChance, Handedness, HittingHandednessRatings, HittingRatings, PitchingHandednessRatings, PitchRatings, PitchType, Position, PowerRollInput, Rolls, ShallowDeepChance, PlayerChange, PitchingRoleType } from 'baseball-sim-engine';
import { Team, TeamLeagueSeason, PlayerLeagueSeason, Season, League, Image, Owner, Player, PaginationOptions } from "../../repository/dtos.js"


const zodiac = zodiacFn("en")

// const parser = new DOMParser()



@injectable()
class PlayerService {

    @inject("PlayerRepository")
    private playerRepository: PlayerRepository

    @inject("UniverseRepository")
    private universeRepository: UniverseRepository

    constructor(private seedService: SeedService, private imageService: ImageService, private statService: StatService, private seasonService:SeasonService, private playerLeagueSeasonService:PlayerLeagueSeasonService, private teamLeagueSeasonService:TeamLeagueSeasonService, private playerSharedService:PlayerSharedService) { }



    get(_id: string)  {
        return this.playerRepository.get(_id)
    }

    getWithTeam(_id: string)  {
        return this.playerRepository.getWithTeam(_id)
    }

    getWithTeamByIds(_ids: string[])  {
        return this.playerRepository.getWithTeamByIds(_ids)
    }


    put(player: Player)  {
        return this.playerRepository.put(player)
    }

    delete(player: Player)  {
        return this.playerRepository.delete(player)
    }

    /**
     * @param ercEvents 
     * @returns 
     */
    putAll(players: Player[])  {
        return this.playerRepository.putAll(players)
    }

    getByTokenId(tokenId: number, options?: PaginationOptions)  {
        return this.playerRepository.getByTokenId(tokenId, options)
    }

    getByTokenIdWithTeam(tokenId: number, options?: PaginationOptions)  {
        return this.playerRepository.getByTokenIdWithTeam(tokenId, options)
    }

    getByIds(ids: string[], options?: PaginationOptions)  {
        return this.playerRepository.getByIds(ids, options)
    }

    getByTokenIds(tokenIds: number[], options?: PaginationOptions)  {
        return this.playerRepository.getByTokenIds(tokenIds, options)
    }

    getUpdatedLastGameSince(lastUpdated: Date, options?: PaginationOptions): Player[]  {
        return this.playerRepository.getUpdatedLastGameSince(lastUpdated, options)
    }

    getIds(): string[]  {
        return this.playerRepository.getIds()
    }

    getPlayerPercentileRatings() : PlayerPercentileRatings[]  {
        return this.playerRepository.getPlayerPercentileRatings()
    }

    getByOwner(owner: Owner, options?: PaginationOptions): Player[]  {
        return this.playerRepository.getByOwner(owner, options)
    }

    countByOwner(owner: Owner): number  {
        return this.playerRepository.countByOwner(owner)
    }

    count(): number  {
        return this.playerRepository.count()
    }

    countActive(): number  {
        return this.playerRepository.countActive()
    }    
    
    scoutPlayer(command: ScoutPlayerCommand): Player {

        let rng = this.seedService.getRNG()

        let fakerSeed = rng()

        //Set faker seed.
        faker.seed(fakerSeed * 1000000000)

        let _id = uuidv4()

        //Generate a name.
        let firstName = faker.person.firstName()
        let lastName = faker.person.lastName()

        let sign = zodiac.getSignByDate()
        let personalityType = this.randomPersonalityType(rng)

        let throws = faker.helpers.weightedArrayElement([{ weight: 80, value: Handedness.R }, { weight: 20, value: Handedness.L }])
        let hits = faker.helpers.weightedArrayElement([{ weight: 70, value: Handedness.R }, { weight: 20, value: Handedness.L }, { weight: 10, value: Handedness.S }])

        let hittingProfile = this.generateHittingProfile()
        let pitchingProfile = this.generatePitchingProfile(command.type == Position.PITCHER)

        let player: Player = {
            _id: _id,
            transactionHash: null,
            firstName: firstName,
            lastName: lastName,
            primaryPosition: command.type,
            tokenId: null,
            zodiacSign: sign.name,
            personalityType: personalityType,
            ownerId: null,
            pitchingProfile: pitchingProfile,
            hittingProfile: hittingProfile,
            throws: throws,
            hits: hits,
            isRetired: false,
            careerStats: null,
            contract: null,
            completeContracts: [],
            coverImageCid: null,
            age: DEFAULT_PLAYER_STARTING_AGE,
            stamina: 1,
            maxPitchCount: DEFAULT_MAX_PITCH_COUNT,
            overallRating: 70,
            pitchRatings: { pitches: pitchingProfile.pitches },
            hittingRatings: {},
            potentialOverallRating: 70,
            potentialPitchRatings: { pitches: pitchingProfile.pitches },
            potentialHittingRatings: {},
            percentileRatings: null,
            totalExperience: "0",
            lastGamePitched: null,
            lastGamePlayed: null,
            lastTeamChange: null,
            lastUpdated: null,
            dateCreated: null,
            get fullName() {
                return `${this.firstName} ${this.lastName}`
            },
            get displayName() {
                return `${this.firstName.substring(0, 1).toUpperCase()}. ${this.lastName}`
            }
        }

        //Calculate ratings
        this.updateHittingPitchingRatings(player)

        let image: Image = this.imageService.generateImage(player)
        player.coverImageCid = image.cid

        player.careerStats = {
            //@ts-ignore
            hitting: this.statService.mergeHitResultsToStatLine({}, {}),
            //@ts-ignore
            pitching: this.statService.mergePitchResultsToStatLine({}, {})
        }

        return player
    }

    generateHittingProfile(): HittingProfile {

        let rng = this.seedService.getRNG()

        //Generate 9 distributed ratings
        let nums = this.getRatingDistribution(rng, 9)

        let lowestIndex = 0;
        let lowestAbs = Math.abs(nums[0])

        // 1. Find the index of the number with the lowest absolute value
        for (let i = 1; i < nums.length; i++) {

            const currentAbs = Math.abs(nums[i])
            
            if (currentAbs < lowestAbs) {
                lowestAbs = currentAbs
                lowestIndex = i
            }

        }

        // 2. Remove the element from its current position
        const [element] = nums.splice(lowestIndex, 1)

        // 3. Add the element to the end of the array
        nums.push(element)



        //Generate contact profile
        let contactProfile = this.generateContactProfile(rng)


        let profile:HittingProfile = {
            plateDisciplineDelta: nums[0],
            contactDelta: nums[1],
        
            gapPowerDelta: nums[2],
            homerunPowerDelta: nums[3],
        
            speedDelta: nums[4],
            stealsDelta: nums[5],
        
            defenseDelta: nums[6],
            armDelta: nums[7],
        
            vsSameHandDelta: -Math.abs(nums[8]), //Make sure it's negative

            contactProfile: contactProfile
            
        }

        return profile

    }

    generatePitchingProfile(isPitcher: boolean = true): PitchingProfile {

        let rng = this.seedService.getRNG()

        let pitches:PitchType[]
        let nums
        let vsSameHandDelta

        do {

            pitches = []

            //Roll for # of pitches 3-5
            let numPitches

            if (isPitcher) {
                numPitches = Rolls.weightedRandom(rng, [2, 3, 4, 5], [20, 20, 40, 20])
            } else {
                numPitches = 1
            }

            //Generate distributed ratings
            nums = this.getRatingDistribution(rng, 4)


            let lowestIndex = 0;
            let lowestAbs = Math.abs(nums[0])

            // 1. Find the index of the number with the lowest absolute value
            for (let i = 1; i < nums.length; i++) {

                const currentAbs = Math.abs(nums[i])
                
                if (currentAbs < lowestAbs) {
                    lowestAbs = currentAbs
                    lowestIndex = i
                }

            }

            // 2. Remove the element from its current position
            [vsSameHandDelta] = nums.splice(lowestIndex, 1)

            vsSameHandDelta = -Math.abs(vsSameHandDelta) //make sure it's negative

            for (let i = 0; i < numPitches; i++) {
                pitches.push(this.generatePitchType(rng, i + 1, pitches))
            }
        
            //Remove any pitches that are 15% worse than league average. Pitchers wouldn't throw them. Except fastball.
            //This probably messes with the actual league average. There's probably a better way to do this.
            //Hitters can have a trash fastball though
            // if (pitches.length > 1) {
            //     pitches = pitches.filter( p => p.ratingDelta > -.15 || p.type == PitchType.FF)
            // }

        } while (pitches.length == 0) //if we don't have any pitches re-roll

        let contactProfile = this.generateContactProfile(rng)

        let profile:PitchingProfile = {
            controlDelta: nums[0],
            movementDelta: nums[1],
            powerDelta: nums[2],
            vsSameHandDelta: vsSameHandDelta,
            contactProfile: contactProfile,
            pitches: pitches
        }

        return profile

    }

    generateContactProfile(playerRNG): ContactProfile {

        let nums: number[] = []

        //Generate until we get an array that adds up to 1000
        while (nums.length == 0) {

            //Generate numRatings number of ratings
            for (let i = 0; i < 3; i++) {
                nums.push(Rolls.getRoll(playerRNG, 0, 1000))
            }

            //Get the total
            let total = nums.reduce((acc, num) => acc + num, 0)

            //Divide each one by the total and round.
            for (let i = 0; i < nums.length; i++) {
                nums[i] = Math.round((nums[i] / total) * 1000)
            }

            let newTotal = nums.reduce((acc, num) => acc + num, 0)

            //If we don't equal 1000 start over.
            if (newTotal != 1000) {
                nums.length = 0//try again
                continue
            }

            //GB percent between 250 and 650
            if (nums[0] > 650 || nums[0] < 250) {
                nums.length = 0 //try again
            }

            //FB percent between 150 and 550
            if (nums[1] > 550 || nums[1] < 150) {
                nums.length = 0 //try again
            } 

            //LD percent between 150 and 350
            if (nums[2] > 350 || nums[2] < 150) {
                nums.length = 0 //try again
            }

        }

        return {
            groundball: nums[0],
            flyBall: nums[1],
            lineDrive: nums[2]
        }
        
    }


    generatePitchType(playerRNG, pitchNum: number, exclude: PitchType[]): PitchType {

        let available: PitchType[] = [PitchType.SI, PitchType.SL, PitchType.SV, PitchType.CU, PitchType.CH, PitchType.SC, PitchType.FS, PitchType.FO]

        for (let e of exclude) {
            available.splice(available.indexOf(e), 1)
        }

        let type

        if (pitchNum == 1) {
            type = PitchType.FF
        } else {
            type = Rolls.weightedRandom(playerRNG, available, available.map(p => 1))
        }



        return type

    }

    scoutTeam(date:string): Player[] {

        let positions = [
            Position.CATCHER,
            Position.FIRST_BASE,
            Position.SECOND_BASE,
            Position.SHORTSTOP,
            Position.THIRD_BASE,
            Position.LEFT_FIELD,
            Position.RIGHT_FIELD,
            Position.CENTER_FIELD,
            Position.PITCHER,
            Position.PITCHER,
            Position.PITCHER,
            Position.PITCHER,
            Position.PITCHER
        ]

        let scoutedPlayers: Player[] = []

        for (let position of positions) {
            scoutedPlayers.push(this.scoutPlayer({ type: position, onDate: date }))
        }

        return scoutedPlayers

    }

    draftPlayer(tokenId: number, position: Position, transactionHash: string, date:string): Player {

        let scoutedPlayer: Player = this.scoutPlayer({ type: position, onDate: date })

        scoutedPlayer.transactionHash = transactionHash
        scoutedPlayer.tokenId = tokenId

        return scoutedPlayer

    }

    draftTeam(startTokenId: number, transactionHash: string, date:string) : Player[] {

        let scoutedPlayers: Player[] = this.scoutTeam(date)

        let nextTokenId = startTokenId

        for (let player of scoutedPlayers) {

            player.transactionHash = transactionHash
            player.tokenId = nextTokenId

            nextTokenId++
        }


        return scoutedPlayers

    }

    calculateHittingRatings(player: Player, overallRating:number): HittingRatings {

        let hittingRatings: HittingRatings = {}


        //Contact profile gets copied over
        hittingRatings.contactProfile = player.hittingProfile.contactProfile


        //Adjust for age
        overallRating *= this.playerSharedService.getAgeModifier(player.age)

        //Slash ratings if this is a pitcher
        if (player.primaryPosition == Position.PITCHER) {
            overallRating *= .25
        }

        //Adjust based on player's profile
        const ratings = [
            overallRating + (100 * player.hittingProfile.speedDelta),
            overallRating + (100 * player.hittingProfile.stealsDelta),
            overallRating + (100 * player.hittingProfile.defenseDelta),
            overallRating + (100 * player.hittingProfile.armDelta),
            overallRating + (100 * player.hittingProfile.contactDelta),
            overallRating + (100 * player.hittingProfile.gapPowerDelta),
            overallRating + (100 * player.hittingProfile.homerunPowerDelta),
            overallRating + (100 * player.hittingProfile.plateDisciplineDelta)
        ]


        hittingRatings.speed = ratings[0]
        hittingRatings.steals = ratings[1]
        hittingRatings.defense = ratings[2]
        hittingRatings.arm = ratings[3]

        let vsOppositeHand: HittingHandednessRatings = {
            contact: ratings[4],
            gapPower: ratings[5],
            homerunPower: ratings[6],
            plateDiscipline: ratings[7]
        }

        let vsSameHand = JSON.parse(JSON.stringify(vsOppositeHand))
        this.modifyHandednessRatings(vsSameHand, -Math.abs(player.hittingProfile.vsSameHandDelta))

        if (player.hits == Handedness.R) {
            hittingRatings.vsR = vsSameHand
            hittingRatings.vsL = vsOppositeHand
        } else if (player.hits == Handedness.L) {
            hittingRatings.vsL = vsSameHand
            hittingRatings.vsR = vsOppositeHand
        } else {
            hittingRatings.vsL = vsSameHand
            hittingRatings.vsR = JSON.parse(JSON.stringify(vsOppositeHand))
        }


        //Round the ratings
        this.roundRatings(hittingRatings)

        return hittingRatings
    }

    calculatePitchRatings(player: Player, overallRating:number): PitchRatings {

        let pitchRatings: PitchRatings = {
            pitches: player.pitchingProfile.pitches
        }

        //Contact profile gets copied over
        pitchRatings.contactProfile = player.pitchingProfile.contactProfile

        //Adjust for age
        overallRating *= this.playerSharedService.getAgeModifier(player.age)

        //Slash ratings if this is a pitcher
        if (player.primaryPosition != Position.PITCHER) {
            overallRating *= .25
        }

        //Adjust based on player's profile
        let ratings = [
            overallRating + (100 * player.pitchingProfile.powerDelta),
            overallRating + (100 * player.pitchingProfile.controlDelta),
            overallRating + (100 * player.pitchingProfile.movementDelta)
        ]

        pitchRatings.power = ratings[0]

        let vsOppositeHand: PitchingHandednessRatings = {
            control: ratings[1],
            movement: ratings[2],
        }

        // let i = 3
        // for (let pitch of player.pitchingProfile.pitches) {

        //     pitchRatings.pitches.push({
        //         rating: normalizedRatings[i],
        //         type: pitch.type
        //     })

        //     i++
        // }

        let vsSameHand = JSON.parse(JSON.stringify(vsOppositeHand))
        this.modifyHandednessRatings(vsSameHand, -Math.abs(player.pitchingProfile.vsSameHandDelta))


        if (player.throws == Handedness.R) {
            pitchRatings.vsR = vsSameHand
            pitchRatings.vsL = vsOppositeHand
        } else {
            pitchRatings.vsL = vsSameHand
            pitchRatings.vsR = vsOppositeHand
        }

        this.roundRatings(pitchRatings)

        return pitchRatings
    }

    getAverageHittingRating(hittingRatings:HittingRatings) {
        return (hittingRatings.arm + hittingRatings.defense + hittingRatings.speed + 
        hittingRatings.steals + hittingRatings.vsL.contact + hittingRatings.vsL.gapPower + hittingRatings.vsL.homerunPower + hittingRatings.vsL.plateDiscipline +
        hittingRatings.vsR.contact + hittingRatings.vsR.gapPower + hittingRatings.vsR.homerunPower + hittingRatings.vsR.plateDiscipline) / 12 
    }

    getAveragePitchingRating(pitchRatings:PitchRatings) {

        return (pitchRatings.power + pitchRatings.vsL.control + pitchRatings.vsL.movement + pitchRatings.vsR.control + pitchRatings.vsR.movement ) / 5
    
    }

    getAgeLearningModifier(yearsOld: number): number {
        return this.playerSharedService.getAgeLearningModifier(yearsOld)
    }

    calculateRating(players: RatingPlayer[]): Rating {

        if (players.length == 0) return

        return {
            rating: players.reduce((total, next) => total + next.rating.rating, 0) / players.length,
            ratingDeviation: players.reduce((total, next) => total + next.rating.ratingDeviation, 0) / players.length,
            volatility: players.reduce((total, next) => total + next.rating.volatility, 0) / players.length
        }

    }



    modifyRatings(ratings: HittingRatings | PitchRatings, modifier: number) {

        return this.playerSharedService.modifyRatings(ratings, modifier)

    }

    modifyHandednessRatings(ratings: HittingHandednessRatings | PitchingHandednessRatings, delta: number) {

        for (let key of Object.keys(ratings)) {
            ratings[key] += ratings[key] * delta
        }
    }

    roundRatings(ratings: HittingRatings | PitchRatings) {

        for (let key of Object.keys(ratings)) {

            if (!Array.isArray(ratings[key])) {

                if (Object.keys(ratings[key]).length > 0) {

                    for (let k of Object.keys(ratings[key])) {
                        ratings[key][k] = Math.round(ratings[key][k])
                        if (ratings[key][k] == 0) ratings[key][k] = 1
                    }

                } else {
                    // ratings[key] *=  modifier
                    ratings[key] = Math.round(ratings[key])
                    if (ratings[key] == 0) ratings[key] = 1
                }

            } else {

                // //If it's an array (pitches) loop through updating rating
                // for (let pitchRating of ratings[key]) {
                //     pitchRating.rating = Math.round(pitchRating.rating)

                //     if (pitchRating.rating == 0) pitchRating.rating = 1


                // }

            }

        }

    }

    modifyRatingsPercent(ratings: HittingRatings | PitchRatings, percentModifier: number) {

        for (let key of Object.keys(ratings)) {

            if (!Array.isArray(ratings[key])) {
                ratings[key] += (ratings[key] * percentModifier)

            } else {

                //If it's an array (pitches) loop through updating rating
                for (let pitchRating of ratings[key]) {
                    pitchRating.rating += (pitchRating.rating * percentModifier)
                }

            }

        }

    }

    updateRatings(winningPlayers: RatingPlayer[], losingPlayers: RatingPlayer[]): RatingPlayer[] {

        let ranking = new glicko2.Glicko2(GLICKO_SETTINGS)

        let loserRating = this.calculateRating(losingPlayers)
        let winnerRating = this.calculateRating(winningPlayers)

        const idMap = {}
        const matches = []

        //Each winner plays a game against a player that has the average ratings of all the opponents.
        for (let player of winningPlayers) {

            const p = ranking.makePlayer(player.rating.rating, player.rating.ratingDeviation, player.rating.volatility)

            idMap[p.id] = player._id

            matches.push([
                p,
                ranking.makePlayer(loserRating.rating, loserRating.ratingDeviation, loserRating.volatility),
                1
            ])

        }

        //Each loser does the same.
        for (let player of losingPlayers) {

            const p = ranking.makePlayer(player.rating.rating, player.rating.ratingDeviation, player.rating.volatility)

            idMap[p.id] = player._id

            matches.push([
                p,
                ranking.makePlayer(winnerRating.rating, winnerRating.ratingDeviation, winnerRating.volatility),
                0]
            )

        }

        ranking.updateRatings(matches)

        let allPlayers: RatingPlayer[] = [].concat(winningPlayers).concat(losingPlayers)

        let ratingPlayers: RatingPlayer[] = []

        for (let rankPlayer of ranking.getPlayers()) {

            if (idMap[rankPlayer.id]) {

                let player = allPlayers.find(p => p._id == idMap[rankPlayer.id])

                ratingPlayers.push({
                    _id: player._id,
                    rating: { rating: rankPlayer.getRating(), ratingDeviation: rankPlayer.getRd(), volatility: rankPlayer.getVol() }
                })

            }

        }

        return ratingPlayers

    }

    updateHittingPitchingRatings(player: Player) {

        //Calculate actual ratings
        player.overallRating = player.potentialOverallRating * this.playerSharedService.getAgeModifier(player.age)
        player.hittingRatings = this.calculateHittingRatings( player, player.overallRating)
        player.pitchRatings = this.calculatePitchRatings( player, player.overallRating)

        //Calculate potential ratings
        player.potentialHittingRatings = this.calculateHittingRatings(player, Math.max(player.potentialOverallRating, 125) ) 
        player.potentialPitchRatings = this.calculatePitchRatings(player, Math.max(player.potentialOverallRating, 125) )

    }


    updateGameFields(players: Player[])  {
        return this.playerRepository.updateGameFields(players)
    }

    getMaxTokenId(): number  {
        return this.playerRepository.getMaxTokenId()
    }

    list(options?: PaginationOptions): Player[]  {
        return this.playerRepository.list(options)
    }

    getPlayerIdsByGameDate(date:Date)  {
        return this.playerRepository.getPlayerIdsByGameDate(date)
    }

    getHandednessFull(handedness: Handedness) {
        return PlayerService.getHandednessFull(handedness)
    }

    static getHandednessFull(handedness: Handedness) {

        switch (handedness) {

            case Handedness.L:
                return "Left"
            case Handedness.R:
                return "Right"
            case Handedness.S:
                return "Switch"
        }
    }

    static getPositionFull(position: Position) {

        switch (position) {
            case Position.PITCHER:
                return "Pitcher"
            case Position.CATCHER:
                return "Catcher"
            case Position.FIRST_BASE:
                return "First Base"
            case Position.SECOND_BASE:
                return "Second Base"
            case Position.THIRD_BASE:
                return "Third Base"
            case Position.SHORTSTOP:
                return "Shortstop"
            case Position.LEFT_FIELD:
                return "Left Field"
            case Position.CENTER_FIELD:
                return "Center Field"
            case Position.RIGHT_FIELD:
                return "Right Field"
        }
    }

    getPositionFull(position: Position) {
        return PlayerService.getPositionFull(position)
    }


    getPlayerViewModels(startDate:Date, league:League, positions:Position[], sortColumn:string, sortDirection:string, options?:PaginationOptions, currentDate?:Date) : any[] {

        let season:Season = this.seasonService.getByDate(startDate)

        let tlss:TeamLeagueSeason[] = []

        let plss:PlayerLeagueSeason[]

        if (league) {

            plss = this.playerLeagueSeasonService.getByLeagueSeason(league, season, positions, sortColumn, sortDirection, options)

            let teamIds = Array.from(new Set(plss.map( p => p.teamId ).filter((id): id is string => id != null)))
            let teamSeasonIds:TeamSeasonId[] = teamIds.map( t => { return { teamId: t, seasonId: season._id } })

            tlss = this.teamLeagueSeasonService.getByTeamSeasonIds( teamSeasonIds)

        } else {

            plss = this.playerLeagueSeasonService.getFreeAgentsBySeason(season, positions, sortColumn, sortDirection, options)
        }

    
        let quoteDate = currentDate

        return plss.map(pls => {

            let p:PlayerLeagueSeason = pls

            let tls = tlss.find( tl => tl.teamId == p.teamId)
            let t = tls

            let vm:any = {
                _id: p.player._id,
                coverImageCid: p.player.coverImageCid,
                fullName: `${p.player.firstName} ${p.player.lastName}`,
                firstName: p.player.firstName,
                lastName: p.player.lastName,
                primaryPosition: p.primaryPosition,
                age: p.age,
                zodiacSign: p.player.zodiacSign,
                ownerId: p.player.ownerId,
                throws: p.player.throws,
                hits: p.player.hits,
                lastGamePlayed: p.player.lastGamePlayed,

                overallRating: p.player.overallRating,
                pitchRatings: p.pitchRatings,
                hittingRatings: p.hittingRatings,

                potentialOverallRating: p.player.potentialOverallRating,
                potentialPitchRatings: p.potentialPitchRatings,
                potentialHittingRatings: p.potentialHittingRatings,

                careerStats: p.player.careerStats,
                seasonStats: p.stats,
                stamina: p.player.stamina,
                contractYear: p.contractYear,
                annualAskingPrice: null,
                contract: p.player.contract,
                completeContracts: p.player.completeContracts
            }

            if (t) {
                
                vm.team = {
                    name: t.team.name,
                    cityName: t.city?.name,
                    _id: t.teamId,
                    abbrev: t.team.abbrev,
                    owner: {
                        _id: t.team.userId
                    }
                    
                }

            } else if (!p.teamId && !p.userId) {

                quoteDate = quoteDate ?? this.getSimulationDate()
                const askingPrice = this.getAskingPrice(p, quoteDate)
                vm.askingPrice = askingPrice
                vm.annualAskingPrice = Number(ethers.formatUnits(askingPrice, "ether"))

                // Unsigned contract terms are a quote, not a signed obligation.
                if (vm.contract && !vm.contract.startDate && !vm.contract.isRookie) {
                    vm.contract = {
                        ...vm.contract,
                        years: vm.contract.years.map(year => ({
                            ...year,
                            salary: askingPrice
                        }))
                    }
                }

            }


            return vm

        })


    }

    public getSimulationDate(): Date {

        const currentDate = this.universeRepository.getActive()?.currentDate
        if (!currentDate) throw new Error("Universe does not have a simulation date.")
        return new Date(currentDate)

    }

    getDaysFreeAgent(player:Player, startDate:string | null, currentDate:Date): number {

        const releaseDate = player.lastTeamChange ?? startDate
        if (!releaseDate) throw new Error("Missing free agent release date.")
        const released = new Date(releaseDate).getTime()
        const current = currentDate.getTime()
        if (!Number.isFinite(released) || !Number.isFinite(current)) throw new Error("Invalid free agent date.")
        return Math.max(0, Math.floor(current / 86400000) - Math.floor(released / 86400000))

    }

    getAskingPrice(pls:PlayerLeagueSeason, currentDate?:Date, leagueRank:number = 1): string {

        if (pls.teamId || pls.userId) throw new Error("Player is not a free agent.")
        const player = pls.player ?? this.get(pls.playerId)
        if (!player) throw new Error("Player not found.")
        if (player.contract?.isRookie && !player.contract.startDate) return this.getControlledPlayerSalary(player, leagueRank).toString()
        const daysFreeAgent = this.getDaysFreeAgent(player, pls.startDate, currentDate ?? this.getSimulationDate())
        return this.getFreeAgentSalary(player.overallRating, PLAYER_LEAGUE_AVERAGE_RATING, daysFreeAgent, undefined, undefined, leagueRank)

    }

    public getFreeAgentQuote(pls:PlayerLeagueSeason, date:Date, leagueRank:number, initialDraft:boolean = false): { salary:bigint, signingCost:bigint } {
        const player = pls.player ?? this.get(pls.playerId)
        if (!player) throw new Error("Player not found.")
        const salary = initialDraft && !player.contract?.isRookie ? this.getArbitrationSalary(player.overallRating, undefined, undefined, undefined, leagueRank) : BigInt(this.getAskingPrice(pls, date, leagueRank))
        return {
            salary: salary,
            signingCost: 0n
        }
    }

    getFreeAgentSalary(playerRating:number, leagueAvgRating:number, daysFreeAgent:number, leagueAvgSalary:bigint = ethers.parseUnits(AVG_AAV_CONTRACT.toString(), "ether"), rookieSalary:bigint = ethers.parseUnits(MIN_AAV_CONTRACT.toString(), "ether"), leagueRank:number = 1): string {

        if (!Number.isFinite(daysFreeAgent)) throw new Error("Invalid number of days as a free agent.")

        const baseSalary = this.getArbitrationSalary(playerRating, leagueAvgRating, leagueAvgSalary, rookieSalary, leagueRank)
        const daysOnMarket = Math.max(0, Math.min(Math.trunc(daysFreeAgent), FREE_AGENT_DAYS_TO_FLOOR))
        const duration = BigInt(FREE_AGENT_DAYS_TO_FLOOR)
        const remaining = duration - BigInt(daysOnMarket)
        const denominator = duration ** 3n

        // 5x arbitration at release, falling to 1x with the existing cubic decay.
        return (baseSalary * (denominator + 4n * remaining ** 3n) / denominator).toString()

    }

    getArbitrationSalary(playerRating:number, laOverallRating:number = PLAYER_LEAGUE_AVERAGE_RATING, laSalary:bigint = ethers.parseUnits(AVG_AAV_CONTRACT.toString(), "ether"), rookieSalary:bigint = ethers.parseUnits(MIN_AAV_CONTRACT.toString(), "ether"), leagueRank:number = 1): bigint {

        const maximumSalary = ethers.parseUnits(MAX_AAV_CONTRACT.toString(), "ether")

        if (laSalary < 0n || rookieSalary < 0n || rookieSalary > maximumSalary) {
            throw new Error("Invalid arbitration salary inputs.")
        }

        const overallRatingChange = PlayerChange.getChange(laOverallRating, playerRating)

        if (!Number.isFinite(overallRatingChange)) {
            throw new Error("Invalid arbitration rating adjustment.")
        }

        // Ratings are numbers; convert the adjustment once to 18-decimal fixed point.
        const scale = 10n ** 18n
        const adjustment = ethers.parseUnits(overallRatingChange.toFixed(18), "ether")
        const salary = laSalary * (scale + adjustment * 5n) / scale

        const divisor = this.getSalaryDivisor(leagueRank)
        if (salary < rookieSalary) return rookieSalary / divisor
        if (salary > maximumSalary) return maximumSalary / divisor

        return salary / divisor

    }

    public calculateContractSurplus(pls:PlayerLeagueSeason, leagueAverageRating:number, leagueAverageSalary:bigint, rookieSalary:bigint, leagueRank:number = 1): bigint {

        if (pls.contractYear?.salary == null) {
            throw new Error("Player does not have a current contract salary.")
        }

        const fairSalary = this.getArbitrationSalary(pls.overallRating, leagueAverageRating, leagueAverageSalary, rookieSalary, leagueRank)

        return fairSalary - BigInt(pls.contractYear.salary)

    }

    public calculateRemainingContractSurplus(player:Player, gamesPerSeason:number, gamesRemaining:number, leagueAverageRating:number, leagueAverageSalary:bigint, rookieSalary:bigint, leagueRank:number = 1): bigint {

        if (!Number.isInteger(gamesPerSeason) || gamesPerSeason <= 0 || !Number.isInteger(gamesRemaining) || gamesRemaining < 0 || gamesRemaining > gamesPerSeason) {
            throw new Error("Invalid scheduled game counts.")
        }

        const contract = player.contract

        if (!contract?.startDate) {
            throw new Error("Player does not have a signed contract.")
        }

        const remainingYears = contract.years.filter(year => !year.complete)

        if (remainingYears.length == 0) {
            return 0n
        }

        if (remainingYears[0].salary == null) {
            throw new Error("Player does not have a current contract salary.")
        }

        const fairSalary = this.getArbitrationSalary(player.overallRating, leagueAverageRating, leagueAverageSalary, rookieSalary, leagueRank)

        const currentSalary = BigInt(remainingYears[0].salary)
        const games = BigInt(gamesPerSeason)

        let surplus = (fairSalary - currentSalary) * BigInt(gamesRemaining) / games

        // Estimate future years using the current rating and league salary scale.
        for (let year of remainingYears.slice(1)) {

            let salary:bigint

            if (year.isPreArbitration) {
                salary = rookieSalary / this.getSalaryDivisor(leagueRank)
            } else if (year.isArbitration) {
                salary = fairSalary
            } else {
                if (year.salary == null) {
                    throw new Error("Contract year does not have a salary.")
                }
                salary = BigInt(year.salary)
            }

            surplus += fairSalary - salary

        }

        return surplus

    }

    createRookieContract(player:Player) {
        player.contract = {

            isRookie: true,

            years:[ { 
                complete: false, 
                isArbitration: false,
                isPreArbitration: true
            },
            { 
                complete: false, 
                isArbitration: false,
                isPreArbitration: true
            },
            { 
                complete: false, 
                isArbitration: false,
                isPreArbitration: true
            },
            { 
                complete: false, 
                isArbitration: true,
                isPreArbitration: false
            },
            { 
                complete: false, 
                isArbitration: true,
                isPreArbitration: false
            },
            { 
                complete: false, 
                isArbitration: true,
                isPreArbitration: false
            },
            { 
                complete: false, 
                isArbitration: true,
                isPreArbitration: false
            }      
        
            ]
        }
    }

    createFreeAgentContract(player:Player, laOverallRating:number, daysFreeAgent:number, years:number, leagueRank:number = 1) {

        player.contract = {
            isRookie: false,
            years:[ ]
        }

        for (let i=0; i < years; i++) {
            player.contract.years.push({ 
                complete: false, 
                isArbitration: false,
                isPreArbitration: false
            })
        }

        for (let year of player.contract.years) {
            year.salary = this.getFreeAgentSalary(player.overallRating, laOverallRating, daysFreeAgent, undefined, undefined, leagueRank)
        }

    }

    getCostToDrop(player:Player, gamesPerSeason:number, gamesRemaining:number) {

        const contract = player.contract
        if (!contract) throw new Error("Player does not have a contract.")

        let currentSalary = contract.years.find(y => !y.complete)?.salary
        if (currentSalary == null) throw new Error("Player does not have a current contract salary.")
        let salaryPerGame = BigInt(currentSalary) / BigInt(gamesPerSeason)

        if (contract.isRookie) {
            return (salaryPerGame * BigInt(gamesRemaining)).toString()
        }
            
        //Get total cost of remaining contract
        let cost = BigInt(0)

        for (let year of contract.years.filter( y => y.complete == false)) {
            if (year.salary == null) throw new Error("Contract year does not have a salary.")
            cost += BigInt(year.salary)
        }

        //Subtract what's been paid this season.
        cost -= BigInt(gamesPerSeason - gamesRemaining) * salaryPerGame

        return cost.toString()        

    }

    getSalaryModifier(leagueRank:number) {

        return 1 / Number(this.getSalaryDivisor(leagueRank))
    }

    private getSalaryDivisor(leagueRank:number): bigint {
        if (!Number.isSafeInteger(leagueRank) || leagueRank < 1) {
            throw new Error("Invalid league rank.")
        }
        return 2n ** BigInt(leagueRank - 1)
    }

    getRookieSalary(leagueRank:number): bigint {
        return ethers.parseUnits(MIN_AAV_CONTRACT.toString(), "ether") / this.getSalaryDivisor(leagueRank)
    }

    public isUnsignedPreArbitrationPlayer(player:Player): boolean {
        return !!(player.contract?.isRookie && !player.contract.startDate && player.contract.years.find(year => !year.complete)?.isPreArbitration)
    }

    public getControlledPlayerSalary(player:Player, leagueRank:number): bigint {
        const year = player.contract?.years.find(year => !year.complete)
        if (!player.contract?.isRookie || !year) throw new Error("Player has no controlled contract year.")
        return this.getContractYearSalary(player, year, leagueRank)
    }

    public getContractYearSalary(player:Player, year:ContractYear, leagueRank:number): bigint {

        if (year.isPreArbitration) return this.getRookieSalary(leagueRank)
        if (year.isArbitration) return this.getArbitrationSalary(player.overallRating, undefined, undefined, undefined, leagueRank)
        if (year.salary == null) throw new Error("Negotiated contract year has no salary.")
        return BigInt(year.salary)

    }

    public estimateNextSeasonSalary(player:Player, leagueRank:number, unsignedSalary?:bigint): bigint {

        // If the contract expires, reserve the minimum salary for a replacement.
        const remaining = player.contract?.years.filter(year => !year.complete) ?? []
        if (remaining.length == 1 || player.isRetired) return this.getRookieSalary(leagueRank)

        if (unsignedSalary != null && !player.contract?.isRookie) {
            // A negotiated signing carries its quoted annual salary into future contract years.
            return unsignedSalary
        }

        const next = remaining[1]
        return next ? this.getContractYearSalary(player, next, leagueRank) : this.getRookieSalary(leagueRank)
    }

    signContract(league:League, player:Player, season:Season, date:Date) {

        if (!player.contract?.years.length) throw new Error("Player does not have a contract to sign.")
        if (!season.endDate) throw new Error("Season does not have an end date.")

        player.contract.startDate = date.toISOString().slice(0, 10)
        player.contract.years[0].startDate = player.contract.startDate
        player.contract.years[0].endDate = new Date(season.endDate).toISOString().slice(0, 10)

        if (player.contract.isRookie) {

            player.contract.years[0].salary = this.getControlledPlayerSalary(player, league.rank).toString()
        }

        player.lastTeamChange = date.toISOString()
    }

    getAllContractYears(player:Player) {

        let allYears = (player.completeContracts ?? []).flatMap(c => c.years).concat(player.contract?.years ?? [])

        return allYears.map( y => Object.assign({
            salaryDecimal: y.salary ? parseInt(ethers.formatUnits(y.salary, 'ether')) : undefined
        }, y))
        
    }

    getYearsContractAsk(yearsOld:number, overallRating:number, roll:number = Math.random()): number {

        if (!Number.isInteger(yearsOld) || yearsOld < 0) throw new Error("Invalid player age.")
        if (!Number.isFinite(overallRating)) throw new Error("Invalid player rating.")
        if (!Number.isFinite(roll) || roll < 0 || roll >= 1) throw new Error("Invalid contract length roll.")

        // Age sets the maximum term, not the term every player receives.
        let ageMaximum = 7
        if (yearsOld >= 39) ageMaximum = 1
        else if (yearsOld >= 37) ageMaximum = 2
        else if (yearsOld >= 36) ageMaximum = 3
        else if (yearsOld >= 35) ageMaximum = 4
        else if (yearsOld >= 33) ageMaximum = 5
        else if (yearsOld >= 31) ageMaximum = 6

        // Use rating bands rather than recalculating population percentiles
        // for every free agent. Only elite players can request six or seven years.
        let minimum = 1
        let maximum = 1

        if (overallRating >= 145) {
            minimum = 4
            maximum = 7
        } else if (overallRating >= 130) {
            minimum = 3
            maximum = 5
        } else if (overallRating >= 120) {
            minimum = 2
            maximum = 4
        } else if (overallRating >= 105) {
            maximum = 3
        } else if (overallRating >= 95) {
            maximum = 2
        }

        maximum = Math.min(maximum, ageMaximum)
        minimum = Math.min(minimum, maximum)

        return minimum + Math.floor(roll * (maximum - minimum + 1))

    }

    getFreeAgentPitcherIds(date:Date, options?: PaginationOptions): string[]  {
        return this.playerRepository.getFreeAgentPitcherIds(date, options)
    }

    getFreeAgentHitterIds(date:Date, options?: PaginationOptions): string[]  {
        return this.playerRepository.getFreeAgentHitterIds(date, options)
    }

    getFreeAgentIdsByPositionAndSalary(position:Position, salary:bigint, date:Date, limit:number, offset:number): string[]  {
        return this.playerRepository.getFreeAgentIdsByPositionAndSalary(position, salary, date, limit, offset)
    }

    randomPersonalityType(rng) : PersonalityType {

        const mbtiOrder = Object.keys(PersonalityType) as (keyof typeof PersonalityType)[]

        const weights = [13.8, 12.3, 11.6, 8.8, 8.7, 8.5, 8.1, 5.4, 4.4, 4.3, 3.3, 3.2, 2.5, 2.1, 1.8, 1.5]

        return Rolls.weightedRandom(rng, mbtiOrder, weights) as PersonalityType

    }

    ratingToGrade(rating: number): PlayerGrade {
        return this.playerSharedService.ratingToGrade(rating)
    }

    getExperiencePerGame(hadGoodGame:boolean, isPitcher:boolean) : bigint {
        return this.playerSharedService.getExperiencePerGame(hadGoodGame, isPitcher)
    }

    experienceToOverallRating(totalExperience: bigint): number {
        return this.playerSharedService.experienceToOverallRating(totalExperience)
    }

    updateAllRatings() {

        let players = this.playerRepository.list()
        let season = this.seasonService.getMostRecent()

        for (const player of players) {

            let pls = this.playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)

            player.potentialOverallRating = this.experienceToOverallRating(BigInt(player.totalExperience))

            this.updateHittingPitchingRatings(player)







            pls.overallRating = player.overallRating
            pls.hittingRatings = player.hittingRatings
            pls.pitchRatings = player.pitchRatings

            pls.potentialOverallRating = player.potentialOverallRating
            pls.potentialHittingRatings = player.potentialHittingRatings
            pls.potentialPitchRatings = player.potentialPitchRatings






            this.playerRepository.put(player)
            this.playerLeagueSeasonService.put(pls)


        }



    }
    
    getRatingDistribution(playerRNG, numRatings): number[] {

        let nums: number[] = []

        //Generate until we get an array that adds up to 100
        while (nums.length == 0) {

            //Generate numRatings number of ratings
            for (let i = 0; i < numRatings; i++) {
                nums.push(Rolls.getRoll(playerRNG, 20, 100))
            }

            //Get the total
            let total = nums.reduce((acc, num) => acc + num, 0)

            //Divide each one by the total and round.
            for (let i = 0; i < nums.length; i++) {
                nums[i] = Math.round((nums[i] / total) * 100)
            }

            let newTotal = nums.reduce((acc, num) => acc + num, 0)

            //If we don't equal 100 start over.
            if (newTotal != 100) {
                nums.length = 0//try again
                continue
            }

            //Now turn them into the % better than average. Average being equally distributed.
            let overallAverage = 100 / numRatings
            for (let i = 0; i < nums.length; i++) {

                nums[i] = PlayerChange.getChange(overallAverage, nums[i])

                //Make sure we're between -1 and 1
                if (nums[i] > 1 || nums[i] < -1) {
                    nums.length = 0 //try again
                } 
            }

        }
        return nums

    }

    getMaxPitchCountForBullpenRole(role: PitchingRoleType): number {

        if (role == PitchingRoleType.MOP_UP) {
            return 60
        }

        if (role == PitchingRoleType.LONG) {
            return 50
        }

        return 30

    }


    // async updateAllPercentileRatings() {

    //     //Make sure that players have percentile ratings. 
    //     let s = await this.sequelize()

    //     await s.transaction(async (t1) => {

    //         let options = { transaction: t1 }

    //         let playerPercentileRatings = await this.getPlayerPercentileRatings(options)

    //         let season:Season = await this.seasonService.getMostRecent(options)

    //         for (let pRating of playerPercentileRatings) {
            
    //             //Update player
    //             let player:Player = await this.get(pRating._id, options)

    //             player.percentileRatings = pRating
    //             player.changed("percentileRatings", true)

    //             await this.put(player, options)


    //             //Update pls
    //             let pls:PlayerLeagueSeason = await this.playerLeagueSeasonService.getByPlayerSeason(player, season, options)

    //             pls.percentileRatings = pRating
    //             pls.changed("percentileRatings", true)

    //             await this.playerLeagueSeasonService.put(pls, options)

    //         }

    //     })

    // }



}



interface RowItemViewModel {
    _id: string
    title: string
    tokenId: number
}





interface RatingPlayer {
    _id: number,
    rating: Rating
}


interface ScoutPlayerCommand {
    type: Position
    onDate:string
}


export {
    PlayerService, RatingPlayer,  RowItemViewModel
}

