import assert from "node:assert/strict"
import { Container } from "inversify"
import { Handedness, Position, PitchType } from "baseball-sim-engine"
import { ethers } from "ethers"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { PlayerRepository } from "../../src/repository/player-repository.js"
import type { Player } from "../../src/repository/dtos.js"
import { PersonalityType, DEFAULT_MAX_PITCH_COUNT, PlayerContract } from "../../src/service/enums.js"


describe("PlayerRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: PlayerRepository

    function fixture(_id: string = "player-1"): Player {

        const contactProfile = {
            groundball: 400,
            flyBall: 350,
            lineDrive: 250
        }

        const hittingRatings = {
            speed: 60,
            steals: 60,
            defense: 60,
            arm: 60,
            vsL: {
                contact: 60,
                gapPower: 60,
                homerunPower: 60,
                plateDiscipline: 60
            },
            vsR: {
                contact: 60,
                gapPower: 60,
                homerunPower: 60,
                plateDiscipline: 60
            },
            contactProfile: contactProfile
        }

        const pitchRatings = {
            power: 60,
            pitches: [PitchType.FF],
            vsL: {
                control: 60,
                movement: 60
            },
            vsR: {
                control: 60,
                movement: 60
            },
            contactProfile: contactProfile
        }

        return {
            _id: _id,
            transactionHash: null,
            firstName: "Bob",
            lastName: "Smith",
            primaryPosition: Position.CATCHER,
            tokenId: null,
            zodiacSign: "Taurus",
            personalityType: PersonalityType.ENFJ,
            ownerId: null,
            throws: Handedness.R,
            hits: Handedness.L,
            isRetired: false,
            careerStats: null,
            contract: null,
            completeContracts: null,
            coverImageCid: null,
            age: 18,
            stamina: 1,
            maxPitchCount: DEFAULT_MAX_PITCH_COUNT,
            overallRating: 60,
            potentialOverallRating: 75,
            pitchingProfile: {
                controlDelta: .02,
                movementDelta: .16,
                pitches: [PitchType.FF],
                powerDelta: -.02,
                vsSameHandDelta: -.02,
                contactProfile: contactProfile
            },
            hittingProfile: {
                contactDelta: -.02,
                gapPowerDelta: -.16,
                homerunPowerDelta: -.02,
                plateDisciplineDelta: -.02,
                defenseDelta: .05,
                speedDelta: -.16,
                vsSameHandDelta: -.03,
                stealsDelta: 0,
                armDelta: 0,
                contactProfile: contactProfile
            },
            hittingRatings: hittingRatings,
            pitchRatings: pitchRatings,
            potentialHittingRatings: hittingRatings,
            potentialPitchRatings: pitchRatings,
            percentileRatings: null,
            totalExperience: "0",
            lastGamePitched: null,
            lastGamePlayed: null,
            lastTeamChange: null,
            dateCreated: null,
            lastUpdated: null,
            get fullName() {
                return `${this.firstName} ${this.lastName}`
            },
            get displayName() {
                return `${this.firstName.substring(0, 1).toUpperCase()}. ${this.lastName}`
            }
        }

    }

    function assign(player: Player, teamId: string | null, startDate: string = "2000-01-01", endDate: string | null = null, index: number = 0, askingPrice: number | null = null, userId: string | null = null): void {

        schemaService.getDatabase().prepare(`
            INSERT INTO player_league_season (
                _id, playerId, seasonId, leagueId, teamId, userId, seasonIndex,
                primaryPosition, age, startDate, endDate, askingPrice,
                overallRating, pitchRatings, hittingRatings, potentialOverallRating,
                potentialPitchRatings, potentialHittingRatings, ratingHistory, seasonStats, stats
            ) VALUES (?, ?, 'season-1', 'league-1', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', '{}', '{}')
        `).run(
            `${player._id}-${index}`,
            player._id,
            teamId,
            userId,
            index,
            player.primaryPosition,
            player.age,
            startDate,
            endDate,
            askingPrice,
            player.overallRating,
            JSON.stringify(player.pitchRatings),
            JSON.stringify(player.hittingRatings),
            player.potentialOverallRating,
            JSON.stringify(player.potentialPitchRatings),
            JSON.stringify(player.potentialHittingRatings)
        )

    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)
        await schemaService.load()
        repository = container.get<PlayerRepository>("PlayerRepository")

        schemaService.getDatabase().exec(`
            INSERT INTO owner (_id) VALUES ('owner-1');
            INSERT INTO "user" (_id) VALUES ('user-1');
            INSERT INTO season (_id, startDate) VALUES ('season-1', '2000-01-01');
            INSERT INTO league (_id) VALUES ('league-1');
            INSERT INTO city (_id, name, state, population) VALUES ('city-1', 'Chicago', 'IL', 1000);
            INSERT INTO team (_id, name, longTermRating, seasonRating, developmentStrategy, colors)
                VALUES ('team-1', 'Chipmunks', '{}', '{}', '{}', '{}');
            INSERT INTO team_league_season (_id, teamId, leagueId, seasonId, cityId, longTermRating, seasonRating, financeSeason, overallRecord)
                VALUES ('tls-1', 'team-1', 'league-1', 'season-1', 'city-1', '{}', '{}', '{}', '{}');
        `)
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined for a missing player", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates a new player through the create method", () => {

        const input = fixture()
        const saved = repository.create(input)

        assert.equal(saved._id, input._id)
        assert.equal(saved.fullName, "Bob Smith")
        assert.equal(saved.displayName, "B. Smith")
        assert.equal(saved.contract, null)
        assert.equal(saved.completeContracts, null)
        assert.ok(saved.dateCreated)
        assert.ok(saved.lastUpdated)
        assert.equal(repository.count(), 1)
        assert.deepEqual(repository.get(saved._id), saved)

    })

    it("rejects creating a player that already exists", () => {

        const player = fixture()

        repository.create(player)

        assert.throws(() => repository.create(player), /Player already exists/)
        assert.equal(repository.count(), 1)

    })

    it("creates and retrieves a player with all rating JSON intact", () => {
        const input = fixture()
        const saved = repository.put(input)

        assert.equal(saved.fullName, "Bob Smith")
        assert.equal(saved.displayName, "B. Smith")
        assert.equal(saved.isRetired, false)
        assert.equal(saved.tokenId, null)
        assert.equal(saved.totalExperience, "0")
        assert.equal(saved.contract, null)
        assert.equal(saved.completeContracts, null)
        assert.ok(saved.dateCreated)
        assert.deepEqual(saved.pitchingProfile, input.pitchingProfile)
        assert.deepEqual(saved.hittingProfile, input.hittingProfile)
        assert.deepEqual(saved.pitchRatings, input.pitchRatings)
        assert.deepEqual(saved.hittingRatings, input.hittingRatings)
        assert.deepEqual(saved.potentialPitchRatings, input.potentialPitchRatings)
        assert.deepEqual(saved.potentialHittingRatings, input.potentialHittingRatings)
        assert.deepEqual(repository.get(saved._id), saved)
    })

    it("keeps computed names current after editing a player", () => {
        const saved = repository.put(fixture())

        saved.firstName = "Alice"
        saved.lastName = "Jones"

        assert.equal(saved.fullName, "Alice Jones")
        assert.equal(saved.displayName, "A. Jones")
        assert.equal(repository.put(saved).fullName, "Alice Jones")
        assert.equal(repository.count(), 1)
    })

    it("preserves creation dates and updates modification dates", () => {
        const player = fixture()

        player.dateCreated = "2020-01-01T00:00:00.000Z"

        repository.put(player)

        schemaService.getDatabase().prepare(`UPDATE player SET lastUpdated = ? WHERE _id = ?`).run(player.dateCreated, player._id)

        player.dateCreated = "2021-01-01T00:00:00.000Z"

        const saved = repository.put(player)

        assert.equal(saved.dateCreated, "2020-01-01T00:00:00.000Z")
        assert.ok(saved.lastUpdated! > saved.dateCreated!)
    })

    it("preserves exact experience strings and nullable fields", () => {
        const player = fixture()

        player.totalExperience = "123456789012345678901234567890"
        player.ownerId = "owner-1"
        player.tokenId = 17
        player.lastGamePlayed = "2025-06-01T12:00:00.000Z"

        const saved = repository.put(player)

        assert.equal(saved.totalExperience, player.totalExperience)
        assert.equal(saved.lastGamePlayed, player.lastGamePlayed)

        saved.tokenId = null
        saved.ownerId = null
        saved.lastGamePlayed = null

        const updated = repository.put(saved)

        assert.equal(updated.tokenId, null)
        assert.equal(updated.ownerId, null)
        assert.equal(updated.lastGamePlayed, null)
    })

    it("persists and retrieves a multi-year player contract", () => {

        const player = fixture()

        const contract: PlayerContract = {
            startDate: "2025-01-01",
            endDate: "2027-12-31",
            isRookie: false,
            years: [
                {
                    startDate: "2025-01-01",
                    endDate: "2025-12-31",
                    complete: false,
                    isArbitration: false,
                    isPreArbitration: false,
                    salary: ethers.parseUnits("5000000", "ether").toString()
                },
                {
                    startDate: "2026-01-01",
                    endDate: "2026-12-31",
                    complete: false,
                    isArbitration: false,
                    isPreArbitration: false,
                    salary: ethers.parseUnits("6000000", "ether").toString()
                },
                {
                    startDate: "2027-01-01",
                    endDate: "2027-12-31",
                    complete: false,
                    isArbitration: false,
                    isPreArbitration: false,
                    salary: ethers.parseUnits("7000000", "ether").toString()
                }
            ]
        }

        player.contract = contract

        const saved = repository.put(player)
        const retrieved = repository.get(player._id)!

        assert.deepEqual(saved.contract, contract)
        assert.deepEqual(retrieved.contract, contract)

    })

    it("persists rookie contracts with pre-arbitration and arbitration years", () => {

        const player = fixture()

        player.contract = {
            isRookie: true,
            years: [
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
                }
            ]
        }

        const saved = repository.create(player)
        const retrieved = repository.get(player._id)!

        assert.deepEqual(saved.contract, player.contract)
        assert.deepEqual(retrieved.contract, player.contract)
        assert.equal(retrieved.contract?.isRookie, true)
        assert.equal(retrieved.contract?.years[0].isPreArbitration, true)
        assert.equal(retrieved.contract?.years[2].isArbitration, true)

    })

    it("persists completed contract history", () => {

        const player = fixture()

        player.completeContracts = [
            {
                startDate: "2023-01-01",
                endDate: "2023-12-31",
                isRookie: false,
                years: [
                    {
                        startDate: "2023-01-01",
                        endDate: "2023-12-31",
                        complete: true,
                        isArbitration: false,
                        isPreArbitration: false,
                        salary: ethers.parseUnits("1000000", "ether").toString()
                    }
                ]
            },
            {
                startDate: "2024-01-01",
                endDate: "2024-12-31",
                isRookie: false,
                years: [
                    {
                        startDate: "2024-01-01",
                        endDate: "2024-12-31",
                        complete: true,
                        isArbitration: false,
                        isPreArbitration: false,
                        salary: ethers.parseUnits("2000000", "ether").toString()
                    }
                ]
            }
        ]

        const saved = repository.put(player)
        const retrieved = repository.get(player._id)!

        assert.deepEqual(saved.completeContracts, player.completeContracts)
        assert.deepEqual(retrieved.completeContracts, player.completeContracts)
        assert.equal(retrieved.completeContracts?.length, 2)

    })

    it("updates contract years and completed contract history", () => {

        const player = fixture()

        player.contract = {
            startDate: "2025-01-01",
            endDate: "2025-12-31",
            isRookie: false,
            years: [
                {
                    startDate: "2025-01-01",
                    endDate: "2025-12-31",
                    complete: false,
                    isArbitration: false,
                    isPreArbitration: false,
                    salary: ethers.parseUnits("500000", "ether").toString()
                }
            ]
        }

        player.completeContracts = []

        repository.put(player)

        const saved = repository.get(player._id)!

        saved.contract!.years[0].complete = true
        saved.completeContracts!.push(saved.contract!)

        repository.put(saved)

        const updated = repository.get(player._id)!

        assert.equal(updated.contract?.years[0].complete, true)
        assert.equal(updated.completeContracts?.length, 1)
        assert.deepEqual(updated.completeContracts![0], updated.contract)

    })

    it("allows contract information to be cleared", () => {

        const player = fixture()

        player.contract = {
            isRookie: true,
            years: [
                {
                    complete: false,
                    isArbitration: false,
                    isPreArbitration: true
                }
            ]
        }

        player.completeContracts = []

        repository.put(player)

        const saved = repository.get(player._id)!

        assert.ok(saved.contract)
        assert.deepEqual(saved.completeContracts, [])

        saved.contract = null
        saved.completeContracts = null

        repository.put(saved)

        const updated = repository.get(player._id)!

        assert.equal(updated.contract, null)
        assert.equal(updated.completeContracts, null)

    })

    it("persists contracts when inserting multiple players", () => {

        const first = fixture("p1")
        const second = fixture("p2")

        first.contract = {
            isRookie: true,
            years: [
                {
                    complete: false,
                    isArbitration: false,
                    isPreArbitration: true
                }
            ]
        }

        second.contract = {
            isRookie: false,
            years: [
                {
                    complete: false,
                    isArbitration: false,
                    isPreArbitration: false,
                    salary: ethers.parseUnits("3000000", "ether").toString()
                }
            ]
        }

        first.completeContracts = []
        second.completeContracts = []

        repository.putAll([first, second])

        assert.deepEqual(repository.get("p1")?.contract, first.contract)
        assert.deepEqual(repository.get("p2")?.contract, second.contract)
        assert.deepEqual(repository.get("p1")?.completeContracts, [])
        assert.deepEqual(repository.get("p2")?.completeContracts, [])

    })

    it("retrieves players by owner and counts active players", () => {
        const first = fixture("p1")
        first.ownerId = "owner-1"

        const second = fixture("p2")
        second.ownerId = "owner-1"
        second.isRetired = true
        second.lastName = "Adams"

        repository.putAll([first, second, fixture("p3")])

        assert.equal(repository.count(), 3)
        assert.equal(repository.countActive(), 2)
        assert.equal(repository.countByOwner({ _id: "owner-1" }), 2)
        assert.deepEqual(repository.getByOwner({ _id: "owner-1" }).map(p => p._id), ["p2", "p1"])
    })

    it("rejects a nonexistent owner", () => {
        const player = fixture()
        player.ownerId = "missing"

        assert.throws(() => repository.put(player), /FOREIGN KEY constraint failed/)
    })

    it("looks up nullable token ids and calculates the numeric maximum", () => {
        assert.equal(repository.getMaxTokenId(), 0)

        const first = fixture("z")
        first.tokenId = 2

        const second = fixture("a")
        second.tokenId = 20
        second.overallRating = 80

        repository.putAll([first, second, fixture("p3")])

        assert.equal(repository.getMaxTokenId(), 20)
        assert.equal(repository.getByTokenId(2)?._id, "z")
        assert.equal(repository.getByTokenId(99), undefined)
        assert.deepEqual(repository.getByTokenIds([2, 20]).map(p => p._id), ["a", "z"])
        assert.deepEqual(repository.getByTokenIds([]), [])
    })

    it("lists and filters ids in descending rating order", () => {
        const first = fixture("p1")
        first.overallRating = 40

        const second = fixture("p2")
        second.overallRating = 80
        second.primaryPosition = Position.PITCHER

        const third = fixture("p3")
        third.overallRating = 60

        first.ownerId = second.ownerId = "owner-1"

        repository.putAll([first, second, third])

        assert.deepEqual(repository.getIds(), ["p2", "p3", "p1"])
        assert.deepEqual(repository.getPitcherIds(), ["p2"])
        assert.deepEqual(repository.getHitterIds(), ["p3", "p1"])
        assert.deepEqual(repository.getPitcherIdsByOwner({ _id: "owner-1" }), ["p2"])
        assert.deepEqual(repository.getHitterIdsByOwner({ _id: "owner-1" }), ["p1"])
        assert.deepEqual(repository.getByIds(["p1", "p2", "missing", "p2"]).map(p => p._id), ["p2", "p1"])
        assert.deepEqual(repository.getByIds([]), [])
        assert.deepEqual(repository.list({ limit: 1, offset: 1 }).map(p => p._id), ["p3"])
    })

    it("resolves current team and city through season assignments", () => {
        const player = fixture()

        player.tokenId = 10
        player.ownerId = "owner-1"

        repository.put(player)

        assign(player, "team-1")

        assert.equal(repository.getWithTeam(player._id)?.team?.name, "Chipmunks")
        assert.equal(repository.getWithTeam(player._id)?.team?.city?.name, "Chicago")
        assert.equal(repository.getByTokenIdWithTeam(10)?.team?._id, "team-1")
        assert.equal(repository.getWithTeamByIds([player._id])[0].cityName, "Chicago")
        assert.equal(repository.listWithTeams()[0].teamId, "team-1")
        assert.equal(repository.listByOwnerWithTeams({ _id: "owner-1" })[0].teamName, "Chipmunks")
        assert.deepEqual(repository.getWithTeamByIds([]), [])
    })

    it("retrieves contract information alongside team information", () => {

        const player = fixture()

        player.contract = {
            isRookie: false,
            years: [
                {
                    complete: false,
                    isArbitration: false,
                    isPreArbitration: false,
                    salary: ethers.parseUnits("2500000", "ether").toString()
                }
            ]
        }

        player.completeContracts = []

        repository.put(player)

        assign(player, "team-1")

        const saved = repository.getWithTeam(player._id)!

        assert.equal(saved.team?._id, "team-1")
        assert.deepEqual(saved.contract, player.contract)
        assert.deepEqual(saved.completeContracts, [])

    })

    it("returns null team for unassigned players and expired assignments", () => {
        const player = repository.put(fixture())

        assert.equal(repository.getWithTeam(player._id)?.team, null)

        assign(player, "team-1", "2000-01-01", "2000-12-31")

        assert.equal(repository.getWithTeam(player._id)?.team, null)
    })

    it("filters free agents by position and assignment dates", () => {
        const hitter = repository.put(fixture("hitter"))

        const pitcher = fixture("pitcher")
        pitcher.primaryPosition = Position.PITCHER

        repository.put(pitcher)

        const signed = repository.put(fixture("signed"))
        const expired = repository.put(fixture("expired"))
        const future = repository.put(fixture("future"))

        assign(hitter, null, "2025-01-01", "2025-12-31", 0, 500000)
        assign(pitcher, null, "2025-01-01", null, 0, 500000)
        assign(signed, "team-1", "2025-01-01")
        assign(expired, null, "2024-01-01", "2024-12-31")
        assign(future, null, "2026-01-01")

        const date = new Date("2025-06-01T12:00:00.000Z")
        const salary = ethers.parseUnits("500000", "ether")

        assert.deepEqual(repository.getFreeAgentHitterIds(date), ["hitter"])
        assert.deepEqual(repository.getFreeAgentPitcherIds(date), ["pitcher"])
        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, salary, date, 10, 0), ["hitter"])
        assert.deepEqual(repository.getFreeAgentHitterIds(date, { limit: 0 }), [])
    })

    it("filters free agents by maximum annual salary", () => {

        const affordable = fixture("affordable")
        affordable.overallRating = 60

        const expensive = fixture("expensive")
        expensive.overallRating = 90

        const exact = fixture("exact")
        exact.overallRating = 75

        repository.putAll([affordable, expensive, exact])

        assign(affordable, null, "2025-01-01", null, 0, 500000)
        assign(expensive, null, "2025-01-01", null, 0, 3000000)
        assign(exact, null, "2025-01-01", null, 0, 1000000)

        const date = new Date("2025-06-01T12:00:00.000Z")
        const salary = ethers.parseUnits("1000000", "ether")

        const result = repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, salary, date, 10, 0)

        assert.deepEqual(result, ["exact", "affordable"])

    })

    it("returns no free agents when none are affordable", () => {

        const player = repository.put(fixture())

        assign(player, null, "2025-01-01", null, 0, 500000)

        const date = new Date("2025-06-01T12:00:00.000Z")
        const salary = ethers.parseUnits("100000", "ether")

        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, salary, date, 10, 0), [])

    })

    it("excludes players without an asking price from salary-filtered results", () => {

        const player = repository.put(fixture())

        assign(player, null, "2025-01-01")

        const date = new Date("2025-06-01T12:00:00.000Z")
        const salary = ethers.parseUnits("1000000", "ether")

        assert.deepEqual(repository.getFreeAgentHitterIds(date), [player._id])
        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, salary, date, 10, 0), [])

    })

    it("includes zero salary players when the maximum salary is zero", () => {

        const free = repository.put(fixture("free"))
        const paid = repository.put(fixture("paid"))

        assign(free, null, "2025-01-01", null, 0, 0)
        assign(paid, null, "2025-01-01", null, 0, 500000)

        const date = new Date("2025-06-01T12:00:00.000Z")

        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, 0n, date, 10, 0), ["free"])

    })

    it("applies pagination after filtering free agents by salary", () => {

        const first = fixture("p1")
        first.overallRating = 60

        const second = fixture("p2")
        second.overallRating = 80

        const third = fixture("p3")
        third.overallRating = 90

        const fourth = fixture("p4")
        fourth.overallRating = 70

        repository.putAll([first, second, third, fourth])

        assign(first, null, "2025-01-01", null, 0, 500000)
        assign(second, null, "2025-01-01", null, 0, 1000000)
        assign(third, null, "2025-01-01", null, 0, 5000000)
        assign(fourth, null, "2025-01-01", null, 0, 750000)

        const date = new Date("2025-06-01T12:00:00.000Z")
        const salary = ethers.parseUnits("1000000", "ether")

        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, salary, date, 1, 0), ["p2"])
        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, salary, date, 1, 1), ["p4"])
        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, salary, date, 1, 2), ["p1"])
        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, salary, date, 1, 3), [])

    })

    it("excludes retired players from free agent results", () => {

        const active = fixture("active")

        const retired = fixture("retired")
        retired.isRetired = true
        retired.overallRating = 90

        repository.putAll([active, retired])

        assign(active, null, "2025-01-01", null, 0, 500000)
        assign(retired, null, "2025-01-01", null, 0, 500000)

        const date = new Date("2025-06-01T12:00:00.000Z")
        const salary = ethers.parseUnits("1000000", "ether")

        assert.deepEqual(repository.getFreeAgentHitterIds(date), ["active"])
        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, salary, date, 10, 0), ["active"])

    })

    it("excludes inactive players owned by a user from free agent results", () => {

        const free = repository.put(fixture("free"))
        const inactive = repository.put(fixture("inactive"))

        assign(free, null, "2025-01-01", null, 0, 500000)
        assign(inactive, null, "2025-01-01", null, 0, 500000, "user-1")

        const date = new Date("2025-06-01T12:00:00.000Z")
        const salary = ethers.parseUnits("1000000", "ether")

        assert.deepEqual(repository.getFreeAgentHitterIds(date), ["free"])
        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, salary, date, 10, 0), ["free"])

    })

    it("excludes free agent assignments superseded by signed assignments", () => {

        const player = repository.put(fixture())

        assign(player, null, "2025-01-01", null, 0, 500000)
        assign(player, "team-1", "2025-03-01", null, 1, null, "user-1")

        const beforeSigning = new Date("2025-02-01T12:00:00.000Z")
        const afterSigning = new Date("2025-06-01T12:00:00.000Z")
        const salary = ethers.parseUnits("1000000", "ether")

        assert.deepEqual(repository.getFreeAgentHitterIds(beforeSigning), [player._id])
        assert.deepEqual(repository.getFreeAgentHitterIds(afterSigning), [])
        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, salary, afterSigning, 10, 0), [])

    })

    it("uses the latest applicable free agent asking price", () => {

        const player = repository.put(fixture())

        assign(player, null, "2025-01-01", null, 0, 500000)
        assign(player, null, "2025-03-01", null, 1, 2000000)

        const beforeUpdate = new Date("2025-02-01T12:00:00.000Z")
        const afterUpdate = new Date("2025-06-01T12:00:00.000Z")
        const salary = ethers.parseUnits("1000000", "ether")

        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, salary, beforeUpdate, 10, 0), [player._id])
        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, salary, afterUpdate, 10, 0), [])
        assert.deepEqual(repository.getFreeAgentHitterIds(afterUpdate), [player._id])

    })

    it("returns a player only once when multiple free agent assignments overlap", () => {

        const player = repository.put(fixture())

        assign(player, null, "2025-01-01", null, 0, 500000)
        assign(player, null, "2025-03-01", null, 1, 500000)

        const date = new Date("2025-06-01T12:00:00.000Z")
        const salary = ethers.parseUnits("1000000", "ether")

        assert.deepEqual(repository.getFreeAgentHitterIds(date), [player._id])
        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, salary, date, 10, 0), [player._id])

    })

    it("returns a player to free agent results after being released", () => {

        const player = repository.put(fixture())

        assign(player, "team-1", "2025-01-01", "2025-03-01", 0, null, "user-1")
        assign(player, null, "2025-03-01", null, 1, 500000)

        const beforeRelease = new Date("2025-02-01T12:00:00.000Z")
        const afterRelease = new Date("2025-06-01T12:00:00.000Z")
        const salary = ethers.parseUnits("1000000", "ether")

        assert.deepEqual(repository.getFreeAgentHitterIds(beforeRelease), [])
        assert.deepEqual(repository.getFreeAgentHitterIds(afterRelease), [player._id])
        assert.deepEqual(repository.getFreeAgentIdsByPositionAndSalary(Position.CATCHER, salary, afterRelease, 10, 0), [player._id])

    })

    it("updates only game fields on existing players", () => {
        const player = fixture()

        player.ownerId = "owner-1"
        player.tokenId = 12

        repository.put(player)

        player.firstName = "Do not overwrite"
        player.ownerId = null
        player.tokenId = null
        player.overallRating = 90
        player.stamina = .5
        player.age = 19
        player.totalExperience = "1234"

        repository.updateGameFields([player])

        const saved = repository.get(player._id)!

        assert.equal(saved.firstName, "Bob")
        assert.equal(saved.ownerId, "owner-1")
        assert.equal(saved.tokenId, 12)
        assert.equal(saved.overallRating, 90)
        assert.equal(saved.stamina, .5)
        assert.equal(saved.age, 19)
        assert.equal(saved.totalExperience, "1234")
    })

    it("preserves contracts when updating game fields", () => {

        const player = fixture()

        player.contract = {
            isRookie: false,
            years: [
                {
                    complete: false,
                    isArbitration: false,
                    isPreArbitration: false,
                    salary: ethers.parseUnits("5000000", "ether").toString()
                }
            ]
        }

        player.completeContracts = [
            {
                isRookie: true,
                years: [
                    {
                        complete: true,
                        isArbitration: false,
                        isPreArbitration: true,
                        salary: ethers.parseUnits("500000", "ether").toString()
                    }
                ]
            }
        ]

        const original = repository.put(player)

        player.contract = null
        player.completeContracts = null
        player.overallRating = 90

        repository.updateGameFields([player])

        const saved = repository.get(player._id)!

        assert.equal(saved.overallRating, 90)
        assert.deepEqual(saved.contract, original.contract)
        assert.deepEqual(saved.completeContracts, original.completeContracts)

    })

    it("inserts missing players through game-field upserts", () => {
        repository.updateGameFields([fixture()])

        assert.equal(repository.count(), 1)
    })

    it("persists contracts when inserting missing players through game-field upserts", () => {

        const player = fixture()

        player.contract = {
            isRookie: true,
            years: [
                {
                    complete: false,
                    isArbitration: false,
                    isPreArbitration: true
                }
            ]
        }

        player.completeContracts = []

        repository.updateGameFields([player])

        const saved = repository.get(player._id)!

        assert.deepEqual(saved.contract, player.contract)
        assert.deepEqual(saved.completeContracts, player.completeContracts)

    })

    it("finds players who last played on or after the timestamp", () => {
        const first = fixture("p1")
        first.lastGamePlayed = "2025-06-01T00:00:00.000Z"

        const second = fixture("p2")
        second.lastGamePlayed = "2025-06-02T00:00:00.000Z"

        repository.putAll([first, second, fixture("p3")])

        assert.deepEqual(repository.getUpdatedLastGameSince(new Date(first.lastGamePlayed)).map(p => p._id), ["p2", "p1"])
    })

    it("retrieves unique historical roster members for a game date", () => {

        const first = fixture("p1")
        const second = fixture("p2")
        const third = fixture("p3")
        const fourth = fixture("p4")

        repository.putAll([first, second, third, fourth])

        schemaService.getDatabase().exec(`
            INSERT INTO team (_id, name, longTermRating, seasonRating, developmentStrategy, colors)
                VALUES ('team-2', 'Robins', '{}', '{}', '{}', '{}');
        `)

        assign(first, "team-1", "2025-06-01T00:00:00.000Z", "2025-06-01T15:00:00.000Z", 0)
        assign(first, null, "2025-06-01T15:00:00.000Z", null, 1)
        assign(second, "team-1", "2025-06-01T15:00:00.000Z", null, 0)
        assign(third, "team-1", "2025-06-02T00:00:00.000Z", null, 0)
        assign(fourth, "team-2", "2025-06-01T00:00:00.000Z", null, 0)

        schemaService.getDatabase().exec(`
            INSERT INTO game (_id, seasonId, leagueId, gameDate, startDate, isStarted) VALUES
                ('g1', 'season-1', 'league-1', '2025-06-01', '2025-06-01T12:00:00.000Z', 1),
                ('g2', 'season-1', 'league-1', '2025-06-01', '2025-06-01T13:00:00.000Z', 1),
                ('g3', 'season-1', 'league-1', '2025-06-01', '2025-06-01T15:00:00.000Z', 0),
                ('g4', 'season-1', 'league-1', '2025-06-02', '2025-06-02T12:00:00.000Z', 1);
            INSERT INTO game_team (gameId, teamId, createdAt, updatedAt) VALUES
                ('g1', 'team-1', '2025-06-01', '2025-06-01'),
                ('g2', 'team-1', '2025-06-01', '2025-06-01'),
                ('g3', 'team-1', '2025-06-01', '2025-06-01'),
                ('g4', 'team-1', '2025-06-02', '2025-06-02');
        `)

        assert.deepEqual(repository.getPlayerIdsByGameDate(new Date(2025, 5, 1, 12)), ["p1"])
        assert.deepEqual(repository.getPlayerIdsByGameDate(new Date(2025, 5, 2, 12)), ["p2", "p3"])
        assert.deepEqual(repository.getPlayerIdsByGameDate(new Date(2025, 5, 3, 12)), [])

        schemaService.getDatabase().exec("UPDATE game SET isStarted = 1 WHERE _id = 'g3'")

        assert.deepEqual(repository.getPlayerIdsByGameDate(new Date(2025, 5, 1, 12)), ["p1", "p2"])

    })

    it("calculates cumulative distribution percentiles", () => {
        const first = fixture("p1")
        first.overallRating = 40

        const second = fixture("p2")
        second.overallRating = 80

        repository.putAll([first, second])

        assign(first, null)
        assign(second, null)

        const result = repository.getPlayerPercentileRatings()

        assert.equal(result.find(p => p._id == "p1")?.overallRating_pct, 50)
        assert.equal(result.find(p => p._id == "p2")?.overallRating_pct, 100)
    })

    it("deletes a player", () => {
        const player = repository.put(fixture())

        repository.delete(player)

        assert.equal(repository.get(player._id), undefined)
    })

    it("rolls back a batch when an invalid record fails", () => {
        const invalid = fixture("invalid")
        invalid.ownerId = "missing"

        assert.throws(() => repository.putAll([fixture(), invalid]), /FOREIGN KEY constraint failed/)
        assert.equal(repository.count(), 0)
    })

    it("rolls back an outer transaction", () => {
        assert.throws(() => schemaService.transaction(() => {
            repository.put(fixture())
            throw new Error("Rollback")
        }), /Rollback/)

        assert.equal(repository.count(), 0)
    })

})