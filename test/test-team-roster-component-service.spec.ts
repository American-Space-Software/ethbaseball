import assert from "assert"

import { getContainer } from "./inversify.config.js"

import { TeamRosterComponentService } from "../src/web/service/team-roster-component-service.js"
import { TeamWebService } from "../src/web/service/team-web-service.js"
import { LoginWebService } from "../src/web/service/login-web-service.js"
import { GameWebService } from "../src/web/service/game-web-service.js"

import { PitchingRoleType, Position } from "baseball-sim-engine"
import { DEFAULT_DROP_PLAYER_DIAMONDS } from "../src/service/enums.js"


describe("TeamRosterComponentService", () => {

    let service:TeamRosterComponentService
    let loginWebService:LoginWebService
    let teamWebService:TeamWebService
    let gameWebService:GameWebService

    let teamViewModel
    let lineup
    let authInfo

    let loadCount:number
    let saveCount:number

    let savedTeamId:string
    let savedLineups

    let saveError:Error
    let loadError:Error


    beforeEach(() => {

        let container = getContainer()

        service = container.get(TeamRosterComponentService)
        loginWebService = container.get(LoginWebService)
        teamWebService = container.get(TeamWebService)
        gameWebService = container.get(GameWebService)

        teamViewModel = createTeamViewModel()
        lineup = teamViewModel.team.lineups[0]

        authInfo = {
            _id: "owner-1",
            offChainDiamondBalance: DEFAULT_DROP_PLAYER_DIAMONDS.toString()
        }

        loadCount = 0
        saveCount = 0

        savedTeamId = undefined
        savedLineups = undefined

        saveError = undefined
        loadError = undefined

        loginWebService.getAuthInfo = async () => {
            return authInfo
        }

        teamWebService.getByDate = async (teamId, startDate) => {

            loadCount++

            if (loadError) {
                throw loadError
            }

            return teamViewModel

        }

        teamWebService.setRoster = async (teamId, lineups) => {

            saveCount++

            if (saveError) {
                throw saveError
            }

            savedTeamId = teamId
            savedLineups = JSON.parse(JSON.stringify(lineups))

            return "success"

        }

        Object.assign(gameWebService, {

            getGameViewModel: game => ({
                game: game
            })

        })

        service.setLoadedTeam(
            teamViewModel,
            authInfo,
            "2026-06-01"
        )

    })


    describe("Team state", () => {

        it("should load the team view model", () => {

            assert.strictEqual(service.teamViewModel, teamViewModel)
            assert.strictEqual(service.team, teamViewModel.team)

            assert.equal(service.startDate, "2026-06-01")
            assert.equal(service.hasChanges, false)
            assert.equal(service.getRosterSize(), 26)

        })

        it("should expose completed games and team activity", () => {

            assert.strictEqual(
                service.completedGames,
                teamViewModel.completedGames
            )

            assert.strictEqual(
                service.eventsViewModel,
                teamViewModel.eventsViewModel
            )

        })

        it("should load the requested team through TeamWebService", async () => {

            let team = await service.loadTeam(
                "team-1",
                "2026-06-01",
                { forceRefresh: true }
            )

            assert.equal(loadCount, 1)
            assert.strictEqual(team, teamViewModel.team)

        })

        it("should not reload an already loaded team", async () => {

            await service.loadTeam("team-1", "2026-06-01")

            assert.equal(loadCount, 0)

        })

        it("should reload the team when the season changes", async () => {

            await service.loadTeam("team-1", "2026-07-01")

            assert.equal(loadCount, 1)
            assert.equal(service.startDate, "2026-07-01")

        })

        it("should reload when a different team is requested", async () => {

            await service.loadTeam("team-2", "2026-06-01")

            assert.equal(loadCount, 1)

        })

        it("should allow loading a team again after an error", async () => {

            loadError = new Error("Unable to load team.")

            await assert.rejects(
                service.loadTeam(
                    "team-1",
                    "2026-06-01",
                    { forceRefresh: true }
                ),
                /Unable to load team/
            )

            loadError = undefined

            await service.loadTeam(
                "team-1",
                "2026-06-01",
                { forceRefresh: true }
            )

            assert.equal(loadCount, 2)

        })

        it("should reset unsaved changes when loading a team", () => {

            service.hasChanges = true

            service.setLoadedTeam(
                teamViewModel,
                authInfo,
                "2026-06-01"
            )

            assert.equal(service.hasChanges, false)

        })

        it("should preserve the selected stats or ratings display", () => {

            service.selected = "ratings"

            service.setLoadedTeam(
                teamViewModel,
                authInfo,
                "2026-06-01"
            )

            assert.equal(service.selected, "ratings")

        })

    })


    describe("Ownership and diamond balances", () => {

        it("should identify the team owner", () => {

            assert.equal(service.isTeamOwner(), true)

        })

        it("should not identify another user as the team owner", () => {

            service.setLoadedTeam(
                teamViewModel,
                { _id: "owner-2" },
                "2026-06-01"
            )

            assert.equal(service.isTeamOwner(), false)

        })

        it("should not identify an unauthenticated user as the team owner", () => {

            service.setLoadedTeam(
                teamViewModel,
                undefined,
                "2026-06-01"
            )

            assert.equal(service.isTeamOwner(), false)

        })

        it("should not identify an unauthenticated user as the owner of an unowned team", () => {

            teamViewModel.team.owner = undefined

            service.setLoadedTeam(
                teamViewModel,
                undefined,
                "2026-06-01"
            )

            assert.equal(service.isTeamOwner(), false)

        })

        it("should expose the off-chain diamond balance", () => {

            assert.equal(
                service.offChainDiamondBalance,
                authInfo.offChainDiamondBalance
            )

        })

        it("should allow dropping a player when the balance equals the drop cost", () => {

            assert.equal(service.canAffordDrop(), true)

        })

        it("should allow dropping a player when the balance exceeds the drop cost", () => {

            authInfo.offChainDiamondBalance = (
                BigInt(DEFAULT_DROP_PLAYER_DIAMONDS) + 1n
            ).toString()

            assert.equal(service.canAffordDrop(), true)

        })

        it("should not allow dropping a player when the balance is below the drop cost", () => {

            authInfo.offChainDiamondBalance = (
                BigInt(DEFAULT_DROP_PLAYER_DIAMONDS) - 1n
            ).toString()

            assert.equal(service.canAffordDrop(), false)

        })

        it("should not allow dropping a player when no balance is available", () => {

            delete authInfo.offChainDiamondBalance

            assert.equal(service.canAffordDrop(), false)

        })

    })


    describe("In-progress games", () => {

        it("should create a game view model when loading a team with a game in progress", () => {

            teamViewModel.inProgressGame = {
                _id: "game-1"
            }

            service.setLoadedTeam(
                teamViewModel,
                authInfo,
                "2026-06-01"
            )

            assert.equal(service.inProgressGame.game._id, "game-1")

        })

        it("should update the existing in-progress game view model", () => {

            service.updateInProgressGame({
                _id: "game-1",
                currentInning: 1
            })

            let originalViewModel = service.inProgressGame

            service.updateInProgressGame({
                _id: "game-1",
                currentInning: 2
            })

            assert.strictEqual(
                service.inProgressGame,
                originalViewModel
            )

            assert.equal(
                service.inProgressGame.game.currentInning,
                2
            )

        })

        it("should create an in-progress game view model when a game starts", () => {

            service.updateInProgressGame({
                _id: "game-1"
            })

            assert.equal(service.inProgressGame.game._id, "game-1")

        })

        it("should clear the in-progress game", () => {

            service.updateInProgressGame({
                _id: "game-1"
            })

            service.updateInProgressGame(undefined)

            assert.equal(service.inProgressGame, undefined)

        })

        it("should clear the previous in-progress game when loading a team without one", () => {

            service.updateInProgressGame({
                _id: "game-1"
            })

            service.setLoadedTeam(
                teamViewModel,
                authInfo,
                "2026-06-01"
            )

            assert.equal(service.inProgressGame, undefined)

        })

    })


    describe("Roster presentation", () => {

        it("should display eight hitters without displaying the unassigned pitcher slot", () => {

            let hitters = service.getDisplayHitters()

            assert.equal(hitters.length, 8)
            assert.equal(hitters[0]._id, "hitter-1")
            assert.equal(hitters[7]._id, "hitter-8")

        })

        it("should preserve the hitter display order when the pitcher bats somewhere other than ninth", () => {

            let pitcherSpot = lineup.order.pop()

            lineup.order.splice(3, 0, pitcherSpot)

            let hitters = service.getDisplayHitters()

            assert.equal(hitters.length, 8)
            assert.equal(hitters[3]._id, "hitter-4")
            assert.equal(hitters[7]._id, "hitter-8")

        })

        it("should display an empty defensive position", () => {

            lineup.order[0] = {
                position: Position.CATCHER
            }

            let hitters = service.getDisplayHitters()

            assert.equal(hitters.length, 8)
            assert.equal(hitters[0]._id, undefined)
            assert.equal(hitters[0].primaryPosition, Position.CATCHER)
            assert.equal(hitters[0].fullName, "Sign a free agent.")

        })

        it("should not display free-agent instructions to another user", () => {

            lineup.order[0] = {
                position: Position.CATCHER
            }

            service.setLoadedTeam(
                teamViewModel,
                { _id: "owner-2" },
                "2026-06-01"
            )

            assert.equal(service.getDisplayHitters()[0].fullName, "")

        })

        it("should restore a missing defensive position when loading a team", () => {

            lineup.order[0] = {}

            service.setLoadedTeam(
                teamViewModel,
                authInfo,
                "2026-06-01"
            )

            assert.equal(lineup.order[0].position, Position.CATCHER)
            assert.equal(lineup.order[0]._id, undefined)

        })

        it("should restore the unassigned pitcher position when it is missing", () => {

            lineup.order.pop()

            service.setLoadedTeam(
                teamViewModel,
                authInfo,
                "2026-06-01"
            )

            assert.equal(lineup.order.length, 9)
            assert.equal(lineup.order[8].position, Position.PITCHER)
            assert.equal(lineup.order[8]._id, undefined)

        })

        it("should derive the bench from players not assigned to the lineup", () => {

            lineup.availableHitters = []

            let hitters = service.getDisplayAvailableHitters()

            assert.deepEqual(
                hitters.map(p => p._id),
                [
                    "bench-1",
                    "bench-2",
                    "bench-3",
                    "bench-4",
                    "bench-5"
                ]
            )

        })

        it("should display empty bench spots", () => {

            teamViewModel.players = teamViewModel.players.filter(
                p => p._id != "bench-1"
            )

            let hitters = service.getDisplayAvailableHitters()

            assert.equal(hitters.length, 5)
            assert.equal(hitters[4]._id, undefined)
            assert.equal(hitters[4].fullName, "Sign a free agent.")

        })

        it("should display all five rotation spots", () => {

            let pitchers = service.getDisplayPitchers()

            assert.equal(pitchers.length, 5)
            assert.equal(pitchers[0]._id, "pitcher-1")
            assert.equal(pitchers[4]._id, "pitcher-5")

        })

        it("should display an empty rotation spot", () => {

            lineup.rotation[2] = {}

            let pitchers = service.getDisplayPitchers()

            assert.equal(pitchers.length, 5)
            assert.equal(pitchers[2]._id, undefined)
            assert.equal(pitchers[2].primaryPosition, Position.PITCHER)

        })

        it("should display bullpen pitchers according to role and priority", () => {

            lineup.availablePitchers.reverse()

            let pitchers = service.getDisplayAvailablePitchers()

            assert.equal(pitchers.length, 8)

            assert.equal(pitchers[0]._id, "pitcher-6")
            assert.equal(pitchers[0].role, PitchingRoleType.CLOSER)

            assert.equal(pitchers[2]._id, "pitcher-8")
            assert.equal(pitchers[2].role, PitchingRoleType.SETUP)
            assert.equal(pitchers[2].priority, 2)

        })

        it("should display an empty bullpen spot with its role and priority", () => {

            lineup.availablePitchers = lineup.availablePitchers.filter(
                p => p.playerId != "pitcher-8"
            )

            let pitchers = service.getDisplayAvailablePitchers()

            assert.equal(pitchers.length, 8)
            assert.equal(pitchers[2]._id, undefined)
            assert.equal(pitchers[2].role, PitchingRoleType.SETUP)
            assert.equal(pitchers[2].priority, 2)

        })

        it("should display a team with no assigned starting pitcher", () => {

            lineup.rotation = [{}, {}, {}, {}, {}]

            let pitchers = service.getDisplayPitchers()
            let bullpen = service.getDisplayAvailablePitchers()

            assert.equal(pitchers.length, 5)
            assert.equal(pitchers.every(p => !p._id), true)
            assert.equal(bullpen.length, 8)

        })

        it("should identify an empty lineup position", () => {

            lineup.order[0] = {
                position: Position.CATCHER
            }

            assert.equal(service.hasEmptySpots, true)

        })

        it("should identify an empty rotation position", () => {

            lineup.rotation[0] = {}

            assert.equal(service.hasEmptySpots, true)

        })

        it("should not count the unassigned batting pitcher as an empty roster spot", () => {

            assert.equal(service.hasEmptySpots, false)

        })

        it("should look up players using EBL display spot numbers", () => {

            assert.equal(
                service.getPlayerBySpot(0, false)._id,
                "hitter-1"
            )

            assert.equal(
                service.getPlayerBySpot(8, false)._id,
                "bench-1"
            )

            assert.equal(
                service.getPlayerBySpot(0, true)._id,
                "pitcher-1"
            )

            assert.equal(
                service.getPlayerBySpot(5, true)._id,
                "pitcher-6"
            )

        })

        it("should identify whether a defensive position is occupied", () => {

            assert.equal(
                service.hasLineupPosition(Position.CATCHER),
                true
            )

            lineup.order[0] = {
                position: Position.CATCHER
            }

            assert.equal(
                service.hasLineupPosition(Position.CATCHER),
                false
            )

        })

        it("should use BSE bullpen role descriptions", () => {

            assert.equal(
                service.getBullpenRoleDisplyForSpot(5),
                "Closer"
            )

            assert.equal(
                service.getBullpenRoleDisplyForSpot(7),
                "Setup"
            )

            assert.equal(
                service.getBullpenRoleDisplyForSpot(10),
                "Middle Relief"
            )

        })

    })


    describe("Hitter movements", () => {

        it("should swap occupied batting order positions", () => {

            service.moveToRoster(
                "hitter-1",
                "hitter-2",
                1,
                0,
                false
            )

            assert.deepEqual(lineup.order[0], {
                _id: "hitter-2",
                position: Position.FIRST_BASE
            })

            assert.deepEqual(lineup.order[1], {
                _id: "hitter-1",
                position: Position.CATCHER
            })

            assert.equal(service.hasChanges, true)

        })

        it("should move a bench hitter into an occupied lineup position", () => {

            service.moveToRoster(
                "bench-1",
                "hitter-1",
                0,
                0,
                false
            )

            assert.deepEqual(lineup.order[0], {
                _id: "bench-1",
                position: Position.CATCHER
            })

            assert.equal(
                lineup.availableHitters.some(p => p._id == "hitter-1"),
                true
            )

            assert.equal(
                lineup.availableHitters.some(p => p._id == "bench-1"),
                false
            )

        })

        it("should move a lineup hitter to an occupied bench spot", () => {

            service.moveToRoster(
                "hitter-1",
                "bench-1",
                8,
                0,
                false
            )

            assert.equal(lineup.order[0]._id, "bench-1")

            assert.equal(
                lineup.availableHitters.some(p => p._id == "hitter-1"),
                true
            )

        })

        it("should move a bench hitter into an empty defensive position", () => {

            lineup.order[0] = {
                position: Position.CATCHER
            }

            teamViewModel.players = teamViewModel.players.filter(
                p => p._id != "hitter-1"
            )

            service.moveToRoster(
                "bench-1",
                undefined,
                0,
                0,
                false
            )

            assert.deepEqual(lineup.order[0], {
                _id: "bench-1",
                position: Position.CATCHER
            })

            assert.equal(service.hasEmptySpots, false)

        })

        it("should reject a bench hitter who cannot play an empty defensive position", () => {

            lineup.order[0] = {
                position: Position.CATCHER
            }

            assert.throws(() => {

                service.moveToRoster(
                    "bench-2",
                    undefined,
                    0,
                    0,
                    false
                )

            }, /Cannot move/)

            assert.equal(lineup.order[0]._id, undefined)
            assert.equal(service.hasChanges, false)

        })

        it("should preserve the defensive position when moving a hitter to an empty bench spot", () => {

            teamViewModel.players = teamViewModel.players.filter(
                p => p._id != "bench-5"
            )

            service.moveToRoster(
                "hitter-1",
                undefined,
                12,
                0,
                false
            )

            assert.deepEqual(lineup.order[0], {
                position: Position.CATCHER
            })

            assert.equal(
                lineup.availableHitters.some(p => p._id == "hitter-1"),
                true
            )

            assert.equal(service.hasEmptySpots, true)

        })

        it("should preserve the actual batting order index when the pitcher bats in the middle of the lineup", () => {

            let pitcherSpot = lineup.order.pop()

            lineup.order.splice(3, 0, pitcherSpot)

            lineup.order[4] = {
                position: Position.SHORTSTOP
            }

            service.moveToRoster(
                "hitter-4",
                undefined,
                3,
                0,
                false
            )

            assert.deepEqual(lineup.order[3], {
                position: Position.PITCHER
            })

            assert.deepEqual(lineup.order[4], {
                _id: "hitter-4",
                position: Position.SHORTSTOP
            })

        })

        it("should not modify the unassigned pitcher slot when moving hitters", () => {

            service.moveToRoster(
                "bench-1",
                "hitter-1",
                0,
                0,
                false
            )

            assert.deepEqual(lineup.order[8], {
                position: Position.PITCHER
            })

        })

        it("should not mark the roster as changed when selecting the same hitter", () => {

            service.moveToRoster(
                "hitter-1",
                "hitter-1",
                0,
                0,
                false
            )

            assert.equal(service.hasChanges, false)

        })

    })


    describe("Pitching rotation", () => {

        it("should swap two pitchers within the rotation", () => {

            service.moveToRoster(
                "pitcher-1",
                "pitcher-2",
                1,
                0,
                true
            )

            assert.equal(lineup.rotation[0]._id, "pitcher-2")
            assert.equal(lineup.rotation[1]._id, "pitcher-1")

            assert.equal(service.hasChanges, true)

        })

        it("should move a rotation pitcher into an empty rotation spot", () => {

            lineup.rotation[0] = {}

            service.moveToRoster(
                "pitcher-2",
                undefined,
                0,
                0,
                true
            )

            assert.equal(lineup.rotation[0]._id, "pitcher-2")
            assert.equal(lineup.rotation[1]._id, undefined)

        })

        it("should swap a bullpen pitcher with a rotation pitcher", () => {

            service.moveToRoster(
                "pitcher-6",
                "pitcher-1",
                0,
                0,
                true
            )

            assert.equal(lineup.rotation[0]._id, "pitcher-6")

            assert.deepEqual(lineup.availablePitchers[0], {
                playerId: "pitcher-1",
                role: PitchingRoleType.CLOSER,
                priority: 1
            })

        })

        it("should move a bullpen pitcher into an empty rotation spot", () => {

            lineup.rotation[0] = {}

            service.moveToRoster(
                "pitcher-6",
                undefined,
                0,
                0,
                true
            )

            assert.equal(lineup.rotation[0]._id, "pitcher-6")

            assert.equal(
                lineup.availablePitchers.some(
                    p => p.playerId == "pitcher-6"
                ),
                false
            )

        })

        it("should not assign a specific batting pitcher when changing the rotation", () => {

            service.moveToRoster(
                "pitcher-1",
                "pitcher-2",
                1,
                0,
                true
            )

            assert.deepEqual(lineup.order[8], {
                position: Position.PITCHER
            })

        })

    })


    describe("Bullpen assignments", () => {

        it("should move a rotation pitcher into an occupied bullpen spot", () => {

            service.moveToRoster(
                "pitcher-1",
                "pitcher-6",
                5,
                0,
                true
            )

            assert.equal(lineup.rotation[0]._id, "pitcher-6")

            assert.deepEqual(lineup.availablePitchers[0], {
                playerId: "pitcher-1",
                role: PitchingRoleType.CLOSER,
                priority: 1
            })

        })

        it("should move a rotation pitcher into an empty bullpen spot", () => {

            lineup.availablePitchers = lineup.availablePitchers.filter(
                p => p.playerId != "pitcher-6"
            )

            service.moveToRoster(
                "pitcher-1",
                undefined,
                5,
                0,
                true
            )

            assert.equal(lineup.rotation[0]._id, undefined)

            let closer = lineup.availablePitchers.find(
                p => p.role == PitchingRoleType.CLOSER
            )

            assert.deepEqual(closer, {
                playerId: "pitcher-1",
                role: PitchingRoleType.CLOSER,
                priority: 1
            })

        })

        it("should swap two occupied bullpen assignments", () => {

            service.moveToRoster(
                "pitcher-6",
                "pitcher-8",
                7,
                0,
                true
            )

            assert.deepEqual(lineup.availablePitchers[0], {
                playerId: "pitcher-8",
                role: PitchingRoleType.CLOSER,
                priority: 1
            })

            assert.deepEqual(lineup.availablePitchers[2], {
                playerId: "pitcher-6",
                role: PitchingRoleType.SETUP,
                priority: 2
            })

        })

        it("should move a bullpen pitcher into an empty bullpen assignment", () => {

            lineup.availablePitchers = lineup.availablePitchers.filter(
                p => p.playerId != "pitcher-8"
            )

            service.moveToRoster(
                "pitcher-6",
                undefined,
                7,
                0,
                true
            )

            let assignment = lineup.availablePitchers.find(
                p => p.playerId == "pitcher-6"
            )

            assert.deepEqual(assignment, {
                playerId: "pitcher-6",
                role: PitchingRoleType.SETUP,
                priority: 2
            })

            assert.equal(
                service.getDisplayAvailablePitchers()[0]._id,
                undefined
            )

        })

        it("should use the correct bullpen assignment regardless of the stored array order", () => {

            lineup.availablePitchers.reverse()

            service.moveToRoster(
                "pitcher-1",
                "pitcher-8",
                7,
                0,
                true
            )

            let assignment = lineup.availablePitchers.find(
                p => p.role == PitchingRoleType.SETUP && p.priority == 2
            )

            assert.equal(assignment.playerId, "pitcher-1")
            assert.equal(lineup.rotation[0]._id, "pitcher-8")

        })

    })


    describe("Saving the roster", () => {

        it("should not save an unchanged roster", async () => {

            await service.save()

            assert.equal(saveCount, 0)

        })

        it("should save the existing EBL lineup format", async () => {

            service.moveToRoster(
                "bench-1",
                "hitter-1",
                0,
                0,
                false
            )

            await service.save()

            assert.equal(saveCount, 1)
            assert.equal(savedTeamId, "team-1")

            assert.deepEqual(
                savedLineups,
                teamViewModel.team.lineups
            )

            assert.equal(savedLineups[0].rotation.length, 5)
            assert.equal(savedLineups[0].availableHitters.length, 5)
            assert.equal(savedLineups[0].availablePitchers.length, 8)

            assert.deepEqual(savedLineups[0].order[8], {
                position: Position.PITCHER
            })

            assert.equal(service.hasChanges, false)

        })

        it("should reconstruct the available hitter assignments before saving", async () => {

            lineup.availableHitters = []

            service.hasChanges = true

            await service.save()

            assert.deepEqual(
                savedLineups[0].availableHitters,
                [
                    { _id: "bench-1" },
                    { _id: "bench-2" },
                    { _id: "bench-3" },
                    { _id: "bench-4" },
                    { _id: "bench-5" }
                ]
            )

        })

        it("should preserve unsaved changes when saving fails", async () => {

            service.moveToRoster(
                "bench-1",
                "hitter-1",
                0,
                0,
                false
            )

            saveError = new Error("Unable to save roster.")

            await assert.rejects(
                service.save(),
                /Unable to save roster/
            )

            assert.equal(service.hasChanges, true)

        })

    })


    function createTeamViewModel() {

        let positions = [
            Position.CATCHER,
            Position.FIRST_BASE,
            Position.SECOND_BASE,
            Position.SHORTSTOP,
            Position.THIRD_BASE,
            Position.LEFT_FIELD,
            Position.RIGHT_FIELD,
            Position.CENTER_FIELD
        ]

        let benchPositions = [
            Position.CATCHER,
            Position.FIRST_BASE,
            Position.SECOND_BASE,
            Position.LEFT_FIELD,
            Position.CENTER_FIELD
        ]

        let hitters = positions.map((position, index) => ({

            _id: `hitter-${index + 1}`,
            fullName: `Hitter ${index + 1}`,
            primaryPosition: position

        }))

        let benchHitters = benchPositions.map((position, index) => ({

            _id: `bench-${index + 1}`,
            fullName: `Bench ${index + 1}`,
            primaryPosition: position

        }))

        let pitchers = Array.from({ length: 13 }, (_, index) => ({

            _id: `pitcher-${index + 1}`,
            fullName: `Pitcher ${index + 1}`,
            primaryPosition: Position.PITCHER,
            stamina: 1,
            isNextStarter: index == 0

        }))

        return {

            team: {

                _id: "team-1",

                owner: {
                    _id: "owner-1"
                },

                minimumPlayerSalary: "50",
                isQueued: false,

                lineups: [

                    {

                        order: [

                            ...hitters.map(player => ({
                                _id: player._id,
                                position: player.primaryPosition
                            })),

                            {
                                position: Position.PITCHER
                            }

                        ],

                        rotation: pitchers.slice(0, 5).map(player => ({
                            _id: player._id
                        })),

                        availableHitters: benchHitters.map(player => ({
                            _id: player._id
                        })),

                        availablePitchers: [

                            {
                                playerId: "pitcher-6",
                                role: PitchingRoleType.CLOSER,
                                priority: 1
                            },

                            {
                                playerId: "pitcher-7",
                                role: PitchingRoleType.SETUP,
                                priority: 1
                            },

                            {
                                playerId: "pitcher-8",
                                role: PitchingRoleType.SETUP,
                                priority: 2
                            },

                            {
                                playerId: "pitcher-9",
                                role: PitchingRoleType.MIDDLE,
                                priority: 1
                            },

                            {
                                playerId: "pitcher-10",
                                role: PitchingRoleType.MIDDLE,
                                priority: 2
                            },

                            {
                                playerId: "pitcher-11",
                                role: PitchingRoleType.MIDDLE,
                                priority: 3
                            },

                            {
                                playerId: "pitcher-12",
                                role: PitchingRoleType.LONG,
                                priority: 1
                            },

                            {
                                playerId: "pitcher-13",
                                role: PitchingRoleType.MOP_UP,
                                priority: 1
                            }

                        ],

                        valid: true

                    }

                ]

            },

            players: [
                ...hitters,
                ...benchHitters,
                ...pitchers
            ],

            completedGames: [
                {
                    _id: "completed-game-1"
                }
            ],

            inProgressGame: undefined,

            eventsViewModel: {
                events: []
            }

        }

    }

})