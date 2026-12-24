
import { getContainer } from "./inversify.config.js"

import {  PlayerService } from "../src/service/data/player-service.js"
import { SchemaService } from "../src/service/data/schema-service.js"
import { ethers } from "ethers"
import { Player, League, Season } from "../src/repository/dtos.js"
import assert from "assert"
import { HittingProfile, PitchingProfile, PersonalityType, DEFAULT_MAX_PITCH_COUNT, MIN_AAV_CONTRACT, MAX_AAV_CONTRACT } from "../src/service/enums.js"
import dayjs from "dayjs"
import { Position, Handedness, PitchType } from 'baseball-sim-engine';

let simDate = new Date(new Date().toUTCString())

describe('PlayerService', () => {

    let service:PlayerService
    let schemaService:SchemaService


    before("", async () => {
       
        let container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()

        service = container.get(PlayerService)
       
    })



    it("should calculate ratings 80 overall player", () => {

      let player:Player = createTestPlayer()
      player.primaryPosition = Position.CATCHER
      player.age = 27
      // player.dateOfBirth = dayjs().subtract(27, 'years').toDate()
      // player.rating = {
      //   rating: 3000,
      //   volatility: 0,
      //   ratingDeviation: 0
      // }
      player.hittingProfile = {
        plateDisciplineDelta: 0.0,
        contactDelta: 0.0,
        gapPowerDelta: 0.0,
        homerunPowerDelta: 0,
        speedDelta: 0,
        stealsDelta: 0,
        defenseDelta: 0,
        armDelta: 0,
        vsSameHandDelta: 0,
        contactProfile: {
            groundball: 20,
            flyBall: 60,
            lineDrive: 20
        }
      }

      player.overallRating = 80

      let ratings = service.calculateHittingRatings(player, player.overallRating)

      assert.deepStrictEqual(ratings, {
        speed: 80,
        steals: 80,
        defense: 80,
        arm: 80,
        contactProfile: { groundball: 20, flyBall: 60, lineDrive: 20 },
        vsL: {
          contact: 80,
          gapPower: 80,
          homerunPower: 80,
          plateDiscipline: 80
        },
        vsR: {
          contact: 80,
          gapPower: 80,
          homerunPower: 80,
          plateDiscipline: 80
        }
      })




    })

    it("should calculate ratings for players at each level", () => {

      let player:Player = createTestPlayer()
      player.overallRating = 60
      player.primaryPosition = Position.CATCHER
      // player.dateOfBirth = dayjs().subtract(27, 'years').toDate()
      player.age = 27

      // player.rating = {
      //   rating: 1400,
      //   volatility: 0,
      //   ratingDeviation: 0
      // }
      player.hittingProfile = {
        plateDisciplineDelta: 0.5399999999999997,
        contactDelta: 0.31999999999999973,
        gapPowerDelta: 0.5399999999999997,
        homerunPowerDelta: -0.34000000000000014,
        speedDelta: -0.45000000000000007,
        stealsDelta: -0.67,
        defenseDelta: 0.21,
        armDelta: -0.23000000000000015,
        vsSameHandDelta: 0.21,
        contactProfile: {
            groundball: 20,
            flyBall: 60,
            lineDrive: 20
        }
      }


      let ratings = service.calculateHittingRatings(player, player.overallRating)




      assert.deepStrictEqual(ratings, {
        contactProfile: { groundball: 20, flyBall: 60, lineDrive: 20 },
        speed: 15,
        steals: -7,
        defense: 81,
        arm: 37,
        vsL: { contact: 73, gapPower: 90, homerunPower: 21, plateDiscipline: 90 },
        vsR: {
          contact: 92,
          gapPower: 114,
          homerunPower: 26,
          plateDiscipline: 114
        }
      })




      player.overallRating = 65
      // player.dateOfBirth = dayjs().subtract(18, 'years').toDate()
      player.age = 18


      ratings = service.calculateHittingRatings(player, player.overallRating)

      
      assert.deepStrictEqual(ratings, {
        contactProfile: { groundball: 20, flyBall: 60, lineDrive: 20 },
        speed: 5,
        steals: -17,
        defense: 71,
        arm: 27,
        vsL: { contact: 65, gapPower: 82, homerunPower: 13, plateDiscipline: 82 },
        vsR: {
          contact: 82,
          gapPower: 104,
          homerunPower: 16,
          plateDiscipline: 104
        }
      })




      player.overallRating = 70
      // player.dateOfBirth = dayjs().subtract(19, 'years').toDate()
      player.age = 19

      ratings = service.calculateHittingRatings(player, player.overallRating)


      assert.deepStrictEqual(ratings, {
        contactProfile: { groundball: 20, flyBall: 60, lineDrive: 20 },
        speed: 10,
        steals: -12,
        defense: 76,
        arm: 32,
        vsL: { contact: 69, gapPower: 86, homerunPower: 17, plateDiscipline: 86 },
        vsR: {
          contact: 87,
          gapPower: 109,
          homerunPower: 21,
          plateDiscipline: 109
        }
      })

      // player.rating = {
      //   rating: 1700,
      //   volatility: 0,
      //   ratingDeviation: 0
      // }
      



      // player.dateOfBirth = dayjs().subtract(20, 'years').toDate()
      player.age = 20


      player.overallRating = 75

      ratings = service.calculateHittingRatings(player, player.overallRating)


      assert.deepStrictEqual(ratings, {
        contactProfile: { groundball: 20, flyBall: 60, lineDrive: 20 },
        speed: 19,
        steals: -3,
        defense: 85,
        arm: 41,
        vsL: { contact: 76, gapPower: 93, homerunPower: 24, plateDiscipline: 93 },
        vsR: {
          contact: 96,
          gapPower: 118,
          homerunPower: 30,
          plateDiscipline: 118
        }
      })



      // player.rating = {
      //   rating: 1800,
      //   volatility: 0,
      //   ratingDeviation: 0
      // }
      
      // player.dateOfBirth = dayjs().subtract(21, 'years').toDate()
      player.age = 21


      player.overallRating = 78

      ratings = service.calculateHittingRatings(player, player.overallRating)



      assert.deepStrictEqual(ratings, {
        contactProfile: { groundball: 20, flyBall: 60, lineDrive: 20 },
        speed: 23,
        steals: 1,
        defense: 89,
        arm: 45,
        vsL: { contact: 79, gapPower: 96, homerunPower: 27, plateDiscipline: 96 },
        vsR: {
          contact: 100,
          gapPower: 122,
          homerunPower: 34,
          plateDiscipline: 122
        }
      })

      // player.rating = {
      //   rating: 1900,
      //   volatility: 0,
      //   ratingDeviation: 0
      // }
      
      // player.dateOfBirth = dayjs().subtract(22, 'years').toDate()
      player.age = 22


      
      player.overallRating = 83


      ratings = service.calculateHittingRatings(player, player.overallRating)


      assert.deepStrictEqual(ratings, {
        contactProfile: { groundball: 20, flyBall: 60, lineDrive: 20 },
        speed: 29,
        steals: 7,
        defense: 95,
        arm: 51,
        vsL: {
          contact: 84,
          gapPower: 101,
          homerunPower: 31,
          plateDiscipline: 101
        },
        vsR: {
          contact: 106,
          gapPower: 128,
          homerunPower: 40,
          plateDiscipline: 128
        }
      })

      // player.rating = {
      //   rating: 2000,
      //   volatility: 0,
      //   ratingDeviation: 0
      // }
      
      // player.dateOfBirth = dayjs().subtract(24, 'years').toDate()
      player.age = 24


      player.overallRating = 86

      ratings = service.calculateHittingRatings(player, player.overallRating)


      assert.deepStrictEqual(ratings, {
        contactProfile: { groundball: 20, flyBall: 60, lineDrive: 20 },
        speed: 34,
        steals: 12,
        defense: 100,
        arm: 56,
        vsL: {
          contact: 88,
          gapPower: 105,
          homerunPower: 36,
          plateDiscipline: 105
        },
        vsR: {
          contact: 111,
          gapPower: 133,
          homerunPower: 45,
          plateDiscipline: 133
        }
      })

      // player.dateOfBirth = dayjs().subtract(27, 'years').toDate()
      player.age = 27

      player.overallRating = 89

      ratings = service.calculateHittingRatings(player, player.overallRating)


      assert.deepStrictEqual(ratings, {
        contactProfile: { groundball: 20, flyBall: 60, lineDrive: 20 },
        speed: 44,
        steals: 22,
        defense: 110,
        arm: 66,
        vsL: {
          contact: 96,
          gapPower: 113,
          homerunPower: 43,
          plateDiscipline: 113
        },
        vsR: {
          contact: 121,
          gapPower: 143,
          homerunPower: 55,
          plateDiscipline: 143
        }
      })


    })

    it("should scout a hitter", () => {

        let player:Player = service.scoutPlayer({ type: Position.SECOND_BASE, onDate: dayjs(simDate).format("YYYY-MM-DD") })


        assert.equal(player.primaryPosition, Position.SECOND_BASE)
        assert.equal(player.fullName, "Anna Von")
        assert.equal(player.contract, null)
        assert.deepEqual(player.completeContracts, [])
        assert.equal(service.get(player._id), undefined)
        assert.equal(player.throws, "R")
        assert.equal(player.hits, "R")

        assert.deepStrictEqual(player.hittingRatings, {
          contactProfile: { groundball: 365, flyBall: 364, lineDrive: 271 },
          speed: 25,
          steals: 61,
          defense: 7,
          arm: 79,
          vsR: { contact: 69, gapPower: 7, homerunPower: 51, plateDiscipline: 51 },
          vsL: { contact: 70, gapPower: 7, homerunPower: 52, plateDiscipline: 52 }
        })

        assert.deepStrictEqual(player.pitchRatings, {
          pitches: [ 'FF' ],
          contactProfile: { groundball: 272, flyBall: 454, lineDrive: 274 },
          power: 51,
          vsR: { control: -36, movement: 22 },
          vsL: { control: -37, movement: 23 }
        })




    })

    it("should scout a pitcher", () => {

        let player:Player = service.scoutPlayer({ type: Position.PITCHER, onDate: dayjs(simDate).format("YYYY-MM-DD") })
        
        assert.equal(player.primaryPosition, Position.PITCHER)
        assert.equal(player.fullName, "Barry Mayert")
        assert.equal(player.throws, "R")
        assert.equal(player.hits, "R")


        assert.deepStrictEqual(player.hittingRatings, {
          contactProfile: { groundball: 516, flyBall: 219, lineDrive: 265 },
          speed: -35,
          steals: 28,
          defense: 82,
          arm: -44,
          vsR: {
            contact: 25,
            gapPower: 82,
            homerunPower: -23,
            plateDiscipline: -23
          },
          vsL: {
            contact: 28,
            gapPower: 91,
            homerunPower: -26,
            plateDiscipline: -26
          }
        })


        assert.deepStrictEqual(player.pitchRatings, {
          pitches: [ 'FF', 'SV', 'CU', 'SL' ],
          contactProfile: { groundball: 426, flyBall: 264, lineDrive: 310 },
          power: 24,
          vsR: { control: 77, movement: 29 },
          vsL: { control: 84, movement: 32 }
        })

    })


    it("should generate a hitting profile", () => {

        let profile:HittingProfile = service.generateHittingProfile()

        assert.deepStrictEqual(profile, {
          plateDisciplineDelta: 0.35,
          contactDelta: 0.53,
          gapPowerDelta: -0.19,
          homerunPowerDelta: -0.28,
          speedDelta: -0.28,
          stealsDelta: -0.64,
          defenseDelta: -0.1,
          armDelta: 0.53,
          vsSameHandDelta: -0.08,
          contactProfile: { groundball: 389, flyBall: 396, lineDrive: 215 }
        })
                  
    })

    it("should generate a pitching profile", () => {

        let profile:PitchingProfile = service.generatePitchingProfile()

        assert.deepStrictEqual(profile, {
          controlDelta: 0.36,
          movementDelta: -0.56,
          powerDelta: 0.28,
          vsSameHandDelta: -0.08,
          contactProfile: { groundball: 326, flyBall: 400, lineDrive: 274 },
          pitches: [ 'FF', 'CH' ]
        })

    })






    it("creates a seven-year rookie contract with three pre-arbitration and four arbitration years", () => {
        const player = createTestPlayer()

        service.createRookieContract(player)

        assert.equal(player.contract?.isRookie, true)
        assert.equal(player.contract?.years.length, 7)
        assert.deepEqual(player.contract?.years.map(year => year.isPreArbitration), [true, true, true, false, false, false, false])
        assert.deepEqual(player.contract?.years.map(year => year.isArbitration), [false, false, false, true, true, true, true])
        assert.ok(player.contract?.years.every(year => !year.complete && year.salary == undefined))
    })

    it("starts at five times arbitration and reaches arbitration after thirty days", () => {
        const base = ethers.parseUnits("10000000", "ether")
        assert.equal(service.getFreeAgentSalary(70, 70, 0), (base * 5n).toString())
        assert.equal(service.getFreeAgentSalary(70, 70, 15), (base * 3n / 2n).toString())
        assert.equal(service.getFreeAgentSalary(70, 70, 30), base.toString())
        assert.equal(service.getFreeAgentSalary(70, 70, 300), base.toString())
        assert.equal(service.getFreeAgentSalary(70, 70, -1), (base * 5n).toString())
    })

    it("decreases the free agent salary every day until the arbitration floor", () => {
        let previous = BigInt(service.getFreeAgentSalary(70, 70, 0))
        for (let day = 1; day <= 30; day++) {
            const current = BigInt(service.getFreeAgentSalary(70, 70, day))
            assert.ok(current < previous)
            previous = current
        }
        assert.equal(previous.toString(), service.getFreeAgentSalary(70, 70, 31))
    })

    it("uses arbitration rating adjustments, minimum and maximum as the salary reference", () => {
        assert.equal(service.getFreeAgentSalary(1, 70, 0), ethers.parseUnits("2500000", "ether").toString())
        assert.equal(service.getFreeAgentSalary(1, 70, 30), ethers.parseUnits("500000", "ether").toString())
        assert.equal(service.getFreeAgentSalary(100, 50, 0), ethers.parseUnits((MAX_AAV_CONTRACT * 5).toString(), "ether").toString())
        assert.equal(service.getFreeAgentSalary(100, 50, 30), ethers.parseUnits(MAX_AAV_CONTRACT.toString(), "ether").toString())
        assert.equal(service.getFreeAgentSalary(70, 70, 15, 2000000, 500000), ethers.parseUnits("3000000", "ether").toString())
    })

    it("uses the simulation date and the original release date across season boundaries", () => {
        const player = createTestPlayer()
        player.lastTeamChange = "2029-12-20T12:00:00"
        assert.equal(service.getDaysFreeAgent(player, "2030-01-01T12:00:00", new Date(2030, 0, 4, 12)), 15)
        assert.equal(service.getDaysFreeAgent(player, "2030-01-01T12:00:00", new Date(2029, 11, 19, 12)), 0)
        player.lastTeamChange = null
        assert.equal(service.getDaysFreeAgent(player, "2030-01-01T12:00:00", new Date(2030, 0, 4, 12)), 3)
    })

    it("calculates rookie salaries by league rank", () => {
        assert.equal(service.getSalaryModifier(1), 1)
        assert.equal(service.getSalaryModifier(2), .5)
        assert.equal(service.getSalaryModifier(3), .25)
        assert.equal(service.getRookieSalary(1), MIN_AAV_CONTRACT)
        assert.equal(service.getRookieSalary(2), MIN_AAV_CONTRACT / 2)
        assert.equal(service.getRookieSalary(10), MIN_AAV_CONTRACT / 512)
    })

    it("calculates arbitration salaries with rookie salary floor and maximum salary ceiling", () => {
        assert.equal(service.getArbitrationSalary(70, 70, 10000000, 250000), 10000000)
        assert.equal(service.getArbitrationSalary(1, 70, 10000000, 250000), 250000)
        assert.equal(service.getArbitrationSalary(100, 50, 10000000, 250000), MAX_AAV_CONTRACT)
    })

    it("creates a guaranteed multi-year free agent contract using the market countdown", () => {
        const player = createTestPlayer()
        player.overallRating = 70

        service.createFreeAgentContract(player, 70, 15, 3)

        assert.equal(player.contract?.isRookie, false)
        assert.equal(player.contract?.years.length, 3)
        for (const year of player.contract!.years) {
            assert.deepEqual(year, {
                complete: false,
                isArbitration: false,
                isPreArbitration: false,
                salary: ethers.parseUnits("15000000", "ether").toString()
            })
        }
    })

    it("signs a rookie contract using the league minimum salary and season end date", () => {
        const player = createTestPlayer()
        const league = { rank: 2 } as League
        const season = { endDate: "2027-12-31" } as Season
        const date = new Date(2027, 0, 15, 12)

        service.createRookieContract(player)
        service.signContract(league, player, season, date)

        assert.equal(player.contract?.startDate, "2027-01-15")
        assert.equal(player.contract?.years[0].startDate, "2027-01-15")
        assert.equal(player.contract?.years[0].endDate, "2027-12-31")
        assert.equal(player.contract?.years[0].salary, ethers.parseUnits("250000", "ether").toString())
        assert.equal(player.contract?.years[1].salary, undefined)
        assert.equal(player.lastTeamChange, date.toISOString())
    })

    it("signs a free agent without changing the agreed annual salary", () => {
        const player = createTestPlayer()
        player.overallRating = 70
        const league = { rank: 2 } as League
        const season = { endDate: "2027-12-31" } as Season
        const date = new Date(2027, 0, 15, 12)

        service.createFreeAgentContract(player, 70, 0, 2)
        service.signContract(league, player, season, date)

        assert.equal(player.contract?.years[0].salary, ethers.parseUnits("50000000", "ether").toString())
        assert.equal(player.contract?.years[0].startDate, "2027-01-15")
        assert.equal(player.contract?.years[0].endDate, "2027-12-31")
        assert.equal(player.contract?.years[1].startDate, undefined)
    })

    it("calculates the remaining current-year salary when releasing a rookie", () => {
        const player = createTestPlayer()
        service.createRookieContract(player)
        player.contract!.years[0].salary = ethers.parseUnits("500000", "ether").toString()

        assert.equal(service.getCostToDrop(player, 100, 50), ethers.parseUnits("250000", "ether").toString())
    })

    it("calculates the unpaid guaranteed salary when releasing a veteran", () => {
        const player = createTestPlayer()
        player.overallRating = 70
        service.createFreeAgentContract(player, 70, 0, 3)
        player.contract!.years[0].complete = true

        assert.equal(service.getCostToDrop(player, 100, 50), ethers.parseUnits("75000000", "ether").toString())
    })

    it("calculates contract length by age", () => {
        const cases = [[18, 7], [30, 7], [31, 6], [32, 6], [33, 5], [34, 5], [35, 4], [36, 3], [37, 2], [38, 2], [39, 1], [44, 1]]
        for (const [age, years] of cases) {
            assert.equal(service.getYearsContractAsk(age), years)
        }
    })

    it("returns current and completed contract years with decimal salaries", () => {
        const player = createTestPlayer()
        assert.deepEqual(service.getAllContractYears(player), [])
        player.overallRating = 70
        service.createFreeAgentContract(player, 70, 0, 1)
        player.contract!.years[0].complete = true
        player.completeContracts = [player.contract!]
        service.createFreeAgentContract(player, 70, 15, 2)

        const years = service.getAllContractYears(player)
        assert.deepEqual(years.map(year => year.salaryDecimal), [50000000, 15000000, 15000000])
        assert.deepEqual(years.map(year => year.complete), [true, false, false])
    })

    after("After", () => {
        schemaService.close()
    })

    function createTestPlayer(): Player {
        return {
            _id: "test-player",
            transactionHash: null,
            firstName: "Bob",
            lastName: "Smith",
            primaryPosition: Position.CATCHER,
            tokenId: null,
            zodiacSign: "ZOD",
            personalityType: PersonalityType.ENFJ,
            ownerId: null,
            pitchingProfile: {
                controlDelta: 0,
                movementDelta: 0,
                powerDelta: 0,
                vsSameHandDelta: 0,
                pitches: [PitchType.FF],
                contactProfile: { groundball: 20, flyBall: 60, lineDrive: 20 }
            },
            hittingProfile: {
                plateDisciplineDelta: 0,
                contactDelta: 0,
                gapPowerDelta: 0,
                homerunPowerDelta: 0,
                speedDelta: 0,
                stealsDelta: 0,
                defenseDelta: 0,
                armDelta: 0,
                vsSameHandDelta: 0,
                contactProfile: { groundball: 20, flyBall: 60, lineDrive: 20 }
            },
            throws: Handedness.R,
            hits: Handedness.L,
            isRetired: false,
            careerStats: null,
            contract: null,
            completeContracts: [],
            coverImageCid: null,
            age: 27,
            stamina: 1,
            maxPitchCount: DEFAULT_MAX_PITCH_COUNT,
            overallRating: 80,
            pitchRatings: { pitches: [PitchType.FF] },
            hittingRatings: {},
            potentialOverallRating: 80,
            potentialPitchRatings: { pitches: [PitchType.FF] },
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
    }

})
