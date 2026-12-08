import { injectable } from "inversify";
import { LoginWebService } from "./login-web-service.js";
import { TeamWebService } from "./team-web-service.js";
import { GameWebService } from "./game-web-service.js";
import { PitchingRoleType, Position } from "baseball-sim-engine";
import { TeamComponentService } from "baseball-sim-engine/presentation";
import { Lineup, TeamViewModel, DEFAULT_DROP_PLAYER_DIAMONDS } from "../../service/enums.js";


@injectable()
class TeamRosterComponentService {

    private loading = false

    public hasChanges = false
    public authInfo: any
    public selected = "stats"
    public teamViewModel: TeamViewModel
    public startDate: string

    private _inProgressGame

    private readonly bullpenSlots = [
        { role: PitchingRoleType.CLOSER, priority: 1 },
        { role: PitchingRoleType.SETUP, priority: 1 },
        { role: PitchingRoleType.SETUP, priority: 2 },
        { role: PitchingRoleType.MIDDLE, priority: 1 },
        { role: PitchingRoleType.MIDDLE, priority: 2 },
        { role: PitchingRoleType.MIDDLE, priority: 3 },
        { role: PitchingRoleType.LONG, priority: 1 },
        { role: PitchingRoleType.MOP_UP, priority: 1 }
    ]

    public constructor(
        private loginWebService: LoginWebService,
        private teamWebService: TeamWebService,
        private gameWebService: GameWebService,
        private teamComponentService: TeamComponentService
    ) {}

    public get team() {
        return this.teamViewModel?.team
    }

    public get completedGames() {
        return this.teamViewModel?.completedGames
    }

    public get eventsViewModel() {
        return this.teamViewModel?.eventsViewModel
    }

    public get inProgressGame() {
        return this._inProgressGame
    }

    public get offChainDiamondBalance() {
        return this.authInfo?.offChainDiamondBalance
    }

    public get hasEmptySpots(): boolean {

        let lineup = this.team?.lineups[0]

        if (!lineup) return true

        let emptyLineupSpots = lineup.order.filter(p =>
            p?._id && p.position != Position.PITCHER
        ).length < 8

        let emptyRotationSpots = lineup.rotation.filter(p =>
            p?._id
        ).length < 5

        return emptyLineupSpots || emptyRotationSpots

    }

    public async loadTeam(teamId: string, startDate: string, options?: any) {

        if (
            !this.loading &&
            (
                options?.forceRefresh ||
                teamId != this.team?._id ||
                startDate != this.startDate
            )
        ) {

            this.loading = true

            try {

                let authInfo = await this.loginWebService.getAuthInfo()
                let teamViewModel = await this.teamWebService.getByDate(teamId, startDate)

                this.setLoadedTeam(teamViewModel, authInfo, startDate)

            } finally {

                this.loading = false

            }

        }

        return this.team

    }

    public setLoadedTeam(teamViewModel: TeamViewModel, authInfo, startDate: string): void {

        this.teamViewModel = teamViewModel
        this.authInfo = authInfo
        this.startDate = startDate

        this._inProgressGame = teamViewModel.inProgressGame
            ? this.gameWebService.getGameViewModel(teamViewModel.inProgressGame)
            : undefined

        for (let lineup of this.team.lineups) {
            this.addMissingLineupPlaceholders(lineup)
        }

        this.hasChanges = false

    }

    public isTeamOwner(): boolean {

        return this.authInfo?._id != undefined &&
            this.authInfo._id == this.team?.owner?._id

    }

    public canAffordDrop(): boolean {

        if (this.offChainDiamondBalance == undefined) return false

        return BigInt(this.offChainDiamondBalance) >=
            BigInt(DEFAULT_DROP_PLAYER_DIAMONDS)

    }

    public async save(): Promise<void> {

        if (!this.hasChanges) return

        for (let lineup of this.team.lineups) {
            this.synchronizeAvailableHitters(lineup)
        }

        await this.teamWebService.setRoster(this.team._id, this.team.lineups)

        this.hasChanges = false

    }

    public updateInProgressGame(game): void {

        if (!game) {
            this._inProgressGame = undefined
            return
        }

        let gameViewModel = this.gameWebService.getGameViewModel(game)

        if (this._inProgressGame) {
            Object.assign(this._inProgressGame, gameViewModel)
        } else {
            this._inProgressGame = gameViewModel
        }

    }

    public getRosterSize(): number {
        return this.teamViewModel?.players.length ?? 0
    }

    public getPlayer(id: string) {
        return this.teamViewModel?.players.find(p => p._id == id)
    }

    public getDisplayHitters(lineupIndex = 0) {

        let lineup = this.team?.lineups[lineupIndex]

        if (!lineup) return []

        return this.getHitterSpots(lineup).map(spot => {

            let player = this.getPlayer(spot._id)

            return player ?? {
                _id: undefined,
                fullName: this.getEmptySpotName(),
                primaryPosition: spot.position
            }

        })

    }

    public getDisplayAvailableHitters(lineupIndex = 0) {

        let lineup = this.team?.lineups[lineupIndex]

        if (!lineup) return []

        let teamBundle = this.getTeamBundle(lineup)

        let hitters: any[] = [
            ...this.teamComponentService.getDisplayAvailableHitters(teamBundle)
        ]

        while (hitters.length < 5) {

            hitters.push({
                _id: undefined,
                fullName: this.getEmptySpotName(),
                primaryPosition: "H"
            })

        }

        return hitters

    }

    public getDisplayPitchers(lineupIndex = 0) {

        let lineup = this.team?.lineups[lineupIndex]

        if (!lineup) return []

        let pitchers = []

        for (let i = 0; i < 5; i++) {

            let player = this.getPlayer(lineup.rotation[i]?._id)

            pitchers.push(player ?? {
                _id: undefined,
                fullName: this.getEmptySpotName(),
                primaryPosition: Position.PITCHER
            })

        }

        return pitchers

    }

    public getDisplayAvailablePitchers(lineupIndex = 0) {

        let lineup = this.team?.lineups[lineupIndex]

        if (!lineup) return []

        let teamBundle = this.getTeamBundle(lineup)

        let pitchers = this.teamComponentService.getDisplayAvailablePitchers(teamBundle)

        return this.bullpenSlots.map(slot => {

            let player = pitchers.find(p =>
                p.role == slot.role &&
                p.priority == slot.priority
            )

            return player ?? {
                _id: undefined,
                fullName: this.getEmptySpotName(),
                primaryPosition: Position.PITCHER,
                role: slot.role,
                priority: slot.priority
            }

        })

    }

    public getPlayerBySpot(spot: number, isPitcher: boolean, lineupIndex = 0) {

        if (isPitcher) {

            if (spot >= 0 && spot < 5) {

                let pitcher = this.getDisplayPitchers(lineupIndex)[spot]

                return pitcher?._id ? pitcher : undefined

            }

            if (spot >= 5 && spot <= 12) {

                let pitcher = this.getDisplayAvailablePitchers(lineupIndex)[spot - 5]

                return pitcher?._id ? pitcher : undefined

            }

        } else {

            if (spot >= 0 && spot < 8) {

                let hitter = this.getDisplayHitters(lineupIndex)[spot]

                return hitter?._id ? hitter : undefined

            }

            if (this.isBenchSpot(spot)) {

                let hitter = this.getDisplayAvailableHitters(lineupIndex)[spot - 8]

                return hitter?._id ? hitter : undefined

            }

        }

        return undefined

    }

    public isBenchSpot(spot: number): boolean {
        return spot >= 8 && spot <= 12
    }

    public getBullpenRoleDisplyForSpot(spot: number): string {

        let assignment = this.bullpenSlots[spot - 5]

        if (!assignment) return ""

        return this.teamComponentService.getBullpenRoleDisplay(assignment.role)

    }

    public hasLineupPosition(position: Position, lineupIndex = 0): boolean {

        let lineup = this.team?.lineups[lineupIndex]

        return lineup?.order.some(p =>
            p?._id &&
            p.position == position
        ) ?? false

    }

    public listMissingPositionsInLineup(order): Position[] {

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

        return positions.filter(position =>
            !order.some(p => p?.position == position)
        )

    }

    public moveToRoster(selectedId: string, currentPlayerId: string | undefined, spot: number, lineupIndex: number, isPitcher: boolean): void {

        let lineup = this.team?.lineups[lineupIndex]

        if (!lineup) {
            throw new Error("Lineup not found.")
        }

        let selectedPlayer = this.getPlayer(selectedId)

        if (!selectedPlayer) {
            throw new Error("Player not found.")
        }

        if (selectedId == currentPlayerId) return

        if (isPitcher != (selectedPlayer.primaryPosition == Position.PITCHER)) {
            throw new Error("Invalid player for roster spot.")
        }

        if (isPitcher) {
            this.movePitcherToRoster(lineup, selectedId, spot)
        } else {
            this.moveHitterToRoster(lineup, selectedId, currentPlayerId, spot)
            this.synchronizeAvailableHitters(lineup)
        }

        this.hasChanges = true

    }

    private getTeamBundle(lineup: Lineup) {

        let startingPitcher = lineup.rotation.find(p =>
            p?._id && this.getPlayer(p._id)?.isNextStarter
        )

        if (!startingPitcher) {

            let rotation = lineup.rotation.filter(p =>
                p?._id && this.getPlayer(p._id)
            )

            startingPitcher = rotation.reduce((best, current) => {

                if (!best) return current

                let bestPlayer = this.getPlayer(best._id)
                let currentPlayer = this.getPlayer(current._id)

                return (currentPlayer.stamina ?? 0) > (bestPlayer.stamina ?? 0)
                    ? current
                    : best

            }, undefined)

        }

        return {
            team: this.team,
            players: this.teamViewModel.players,
            lineup: lineup,
            startingPitcher: startingPitcher ?? {},
            availablePitchers: lineup.availablePitchers.filter(p => p?.playerId),
            lineupSource: "fallback"
        }

    }

    private getHitterSpots(lineup: Lineup) {

        return lineup.order.filter(spot =>
            spot.position != Position.PITCHER
        )

    }

    private getEmptySpotName(): string {
        return this.isTeamOwner() ? "Sign a free agent." : ""
    }

    private addMissingLineupPlaceholders(lineup: Lineup): void {

        let missingPositions = this.listMissingPositionsInLineup(lineup.order)

        for (let position of missingPositions) {

            let blankIndex = lineup.order.findIndex(spot =>
                !spot?.position && !spot?._id
            )

            if (blankIndex >= 0) {
                lineup.order[blankIndex] = {
                    position: position
                }
            } else {
                lineup.order.push({
                    position: position
                })
            }

        }

        if (!lineup.order.some(spot => spot.position == Position.PITCHER)) {

            lineup.order.push({
                position: Position.PITCHER
            })

        }

        while (lineup.rotation.length < 5) {
            lineup.rotation.push({})
        }

        if (!lineup.availablePitchers) {
            lineup.availablePitchers = []
        }

        if (!lineup.availableHitters) {
            lineup.availableHitters = []
        }

    }

    private synchronizeAvailableHitters(lineup: Lineup): void {

        let teamBundle = this.getTeamBundle(lineup)

        lineup.availableHitters = this.teamComponentService.getDisplayAvailableHitters(teamBundle).map(player => ({
            _id: player._id
        }))

    }

    private moveHitterToRoster(lineup: Lineup, selectedId: string, currentPlayerId: string | undefined, spot: number): void {

        let teamBundle = this.getTeamBundle(lineup)

        let selectedPlayer = this.getPlayer(selectedId)

        let selectedLineupIndex = lineup.order.findIndex(p =>
            p._id == selectedId
        )

        let selectedInLineup = selectedLineupIndex >= 0

        if (this.isBenchSpot(spot)) {

            if (!selectedInLineup) {
                // The bench is derived from the roster, not an ordered lineup.
                return
            }

            if (currentPlayerId) {

                this.teamComponentService.moveHitter(
                    teamBundle,
                    selectedId,
                    currentPlayerId
                )

            } else {

                lineup.order[selectedLineupIndex] = {
                    position: lineup.order[selectedLineupIndex].position
                }

            }

            return

        }

        let targetSpot = this.getHitterSpots(lineup)[spot]

        if (!targetSpot) {
            throw new Error("Invalid lineup spot.")
        }

        let targetIndex = lineup.order.indexOf(targetSpot)

        if (targetSpot._id) {

            this.teamComponentService.moveHitter(
                teamBundle,
                selectedId,
                targetSpot._id
            )

        } else if (selectedInLineup) {

            this.teamComponentService.moveHitterToLineup(
                teamBundle,
                selectedId,
                targetIndex
            )

        } else {

            if (!this.teamComponentService.playerCanPlay(selectedPlayer, targetSpot.position)) {
                throw new Error(`Cannot move ${selectedPlayer.primaryPosition} into ${targetSpot.position}.`)
            }

            this.teamComponentService.moveHitterToLineup(
                teamBundle,
                selectedId,
                targetIndex
            )

        }

    }

    private movePitcherToRoster(lineup: Lineup, selectedId: string, spot: number): void {

        let selectedRotationIndex = lineup.rotation.findIndex(p =>
            p?._id == selectedId
        )

        let selectedBullpenIndex = lineup.availablePitchers.findIndex(p =>
            p?.playerId == selectedId
        )

        let selectedInRotation = selectedRotationIndex >= 0
        let selectedInBullpen = selectedBullpenIndex >= 0

        if (!selectedInRotation && !selectedInBullpen) {
            throw new Error("Pitcher has no roster assignment.")
        }

        if (spot >= 0 && spot < 5) {

            let target = lineup.rotation[spot]

            if (selectedInRotation) {

                lineup.rotation[spot] = lineup.rotation[selectedRotationIndex]
                lineup.rotation[selectedRotationIndex] = target ?? {}

            } else {

                if (target?._id) {
                    lineup.availablePitchers[selectedBullpenIndex].playerId = target._id
                } else {
                    lineup.availablePitchers.splice(selectedBullpenIndex, 1)
                }

                lineup.rotation[spot] = {
                    _id: selectedId
                }

            }

            return

        }

        let targetSlot = this.bullpenSlots[spot - 5]

        if (!targetSlot) {
            throw new Error("Invalid bullpen spot.")
        }

        let targetAssignment = lineup.availablePitchers.find(p =>
            p.role == targetSlot.role &&
            p.priority == targetSlot.priority
        )

        if (selectedInBullpen) {

            if (targetAssignment?.playerId) {

                let teamBundle = this.getTeamBundle(lineup)

                this.teamComponentService.moveBullpenPitcher(
                    teamBundle,
                    selectedId,
                    targetAssignment.playerId
                )

            } else {

                this.teamComponentService.setBullpenRole(
                    this.getTeamBundle(lineup),
                    selectedId,
                    targetSlot.role,
                    targetSlot.priority
                )

            }

            return

        }

        if (targetAssignment?.playerId) {

            lineup.rotation[selectedRotationIndex] = {
                _id: targetAssignment.playerId
            }

            targetAssignment.playerId = selectedId

        } else {

            lineup.rotation[selectedRotationIndex] = {}

            if (targetAssignment) {

                targetAssignment.playerId = selectedId

            } else {

                lineup.availablePitchers.push({
                    playerId: selectedId,
                    role: targetSlot.role,
                    priority: targetSlot.priority
                })

            }

        }

    }

}


export {
    TeamRosterComponentService
}