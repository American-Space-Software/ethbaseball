import { injectable } from "inversify"

import { AtBatState } from "../enums.js"
import { TeamSharedService } from "./team-shared-service.js"
import { SimSharedService } from "./sim-shared-service.js"

import {
    BaseResult,
    Game,
    GamePlayer,
    Handedness,
    MatchupHandedness,
    Play,
    PlayResult,
    Position
} from "baseball-sim-engine"

import {
    playByPlayService,
    PlayByPlayEntry,
    PlayDescription
} from "baseball-sim-engine/presentation"


@injectable()
class GameSharedService {

    constructor(
        private teamSharedService: TeamSharedService,
        private simSharedService: SimSharedService
    ) {}

    getGameStartDescriptions(game: Game): PlayDescription[] {
        return playByPlayService.getGameStartDescriptions(game)
    }

    getInningStartDescriptions(play: Play): PlayDescription[] {
        return playByPlayService.getInningStartDescriptions(play)
    }

    getPlayDescriptions(game: Game, play: Play): PlayDescription[] {
        return playByPlayService.getPlayDescriptions(game, play)
    }

    getPlayByPlay(game: Game): PlayByPlayEntry[] {
        return playByPlayService.getPlayByPlay(game)
    }

    getCurrentDescriptions(vm): PlayDescription[] {
        const descriptions: PlayDescription[] = []
        const atBatState = this.getAtBatState(vm)
        const play = atBatState == AtBatState.ENDED ? this.getLastPlay(vm.game) : this.getCurrentPlay(vm.game)

        if (vm.game.halfInnings?.length == 0) {
            descriptions.push(...this.getGameStartDescriptions(vm.game))
        } else if (play && this.isFirstPlayOfHalfInning(vm.game, play)) {
            descriptions.push(...this.getInningStartDescriptions(play))
        }

        if (play) {
            descriptions.push(...this.getPlayDescriptions(vm.game, play))
        }

        return descriptions
    }

    getBase(base: BaseResult) {
        switch (base) {
            case BaseResult.FIRST:
                return "first base"
            case BaseResult.SECOND:
                return "second base"
            case BaseResult.THIRD:
                return "third base"
            case BaseResult.HOME:
                return "home"
        }
    }

    getBaseName(base: BaseResult) {
        return this.getBase(base)
    }

    isHit(playResult: PlayResult) {
        switch (playResult) {
            case PlayResult.SINGLE:
            case PlayResult.DOUBLE:
            case PlayResult.TRIPLE:
            case PlayResult.HR:
                return true
        }

        return false
    }

    getAtBatState(vm): AtBatState {
        const lastPlay = this.getLastPlay(vm.game)
        const currentPlay = this.getCurrentPlay(vm.game)
        const lastPlayEnded = lastPlay?.result != undefined
        const currentPlayEnded = currentPlay?.result != undefined
        const currentPlayHasPitches = currentPlay?.pitchLog?.pitches?.length > 0

        if (currentPlay && !currentPlayHasPitches && !currentPlayEnded) {
            return AtBatState.STARTED
        } else if (currentPlay && currentPlayHasPitches && !currentPlayEnded) {
            return AtBatState.ONGOING
        } else if (lastPlayEnded && !currentPlay) {
            return AtBatState.ENDED
        }
    }

    getLastPlay(game: Game) {
        const plays: Play[] = this.getPlays(game)
        return plays?.length > 0 ? plays.find(play => play.result != undefined) : undefined
    }

    getCurrentPlay(game: Game) {
        const plays: Play[] = this.getPlays(game)
        return plays?.length > 0 ? plays.find(play => !play.result) : undefined
    }

    getPlays(game: Game): Play[] {
        const plays: Play[] = []

        if (game.halfInnings?.length > 0) {
            plays.push(...game.halfInnings.map(inning => inning.plays).reduce((accumulator, playsArray) => accumulator.concat(playsArray), []).reverse())
        }

        return plays
    }

    isFirstPlayOfHalfInning(game: Game, play: Play): boolean {
        const half = game.halfInnings?.find(halfInning => halfInning.num === play.inningNum && halfInning.top === play.inningTop)
        if (!half || half.plays.length === 0) return false
        return half.plays[0].index === play.index
    }

    getLineScore(game: Game) {
        if (!game) return

        const away = [game.away.name, "", "", "", "", "", "", "", "", "", 0, 0, 0]
        const home = [game.home.name, "", "", "", "", "", "", "", "", "", 0, 0, 0]

        for (const halfInning of game.halfInnings) {
            if (halfInning.top) {
                if (halfInning.num > 9) {
                    away.splice(halfInning.num, 0, 0)
                    home.splice(halfInning.num, 0, 0)
                }

                away[halfInning.num] = halfInning?.linescore?.runs ? halfInning.linescore.runs : 0
            } else {
                home[halfInning.num] = halfInning?.linescore?.runs ? halfInning.linescore.runs : 0
            }
        }

        away[Math.max(game.currentInning + 1, 10)] = game.score.away
        home[Math.max(game.currentInning + 1, 10)] = game.score.home
        away[Math.max(game.currentInning + 2, 11)] = game.halfInnings.filter(inning => inning.top == true).map(inning => inning.plays.filter(play => this.isHit(play.result)).length || 0).reduce((acc, num) => acc + num, 0)
        home[Math.max(game.currentInning + 2, 11)] = game.halfInnings.filter(inning => inning.top == false).map(inning => inning.plays.filter(play => this.isHit(play.result)).length || 0).reduce((acc, num) => acc + num, 0)

        return {
            away,
            home
        }
    }

    gamePlayers(game: Game) {
        if (!game) return {}

        const players = [].concat(game.away.players).concat(game.home.players)
        const result = {}

        for (const player of players) {
            result[player._id] = player
        }

        return result
    }

    getMatchupHandedness(hitter: GamePlayer, pitcher: GamePlayer): MatchupHandedness {
        const pitchHand = pitcher.throws
        let batSide

        if (hitter.hits == Handedness.S) {
            batSide = pitcher.throws == Handedness.L ? Handedness.R : Handedness.L
        } else {
            batSide = hitter.hits
        }

        return {
            throws: pitchHand,
            hits: batSide,
            vsSameHand: hitter.hits == pitcher.throws
        }
    }

    getOffense(game: Game) {
        return game.isTopInning ? game.away : game.home
    }

    getDefense(game: Game) {
        return game.isTopInning ? game.home : game.away
    }

    getHitter(game: Game, currentPlay) {
        if (game.isComplete || !currentPlay) return

        if (game.isTopInning) {
            return game.away.players.find(player => player._id == game.away.lineupIds[game.away.currentHitterIndex])
        }

        return game.home.players.find(player => player._id == game.home.lineupIds[game.home.currentHitterIndex])
    }

    getPitcher(game: Game) {
        if (game.isComplete) return

        if (game.isTopInning) {
            return game.home.players.find(player => player._id == game.home.currentPitcherId)
        }

        return game.away.players.find(player => player._id == game.away.currentPitcherId)
    }

    getPlayMetadata(game: Game, play: Play) {
        const gamePlayers = this.gamePlayers(game)
        const hitter = Object.values(gamePlayers).find((player: GamePlayer) => player._id == play.hitterId) as GamePlayer
        const pitcher = Object.values(gamePlayers).find((player: GamePlayer) => player._id == play.pitcherId) as GamePlayer
        const wpa = this.simSharedService.getWPAFromPlay(play, hitter, pitcher, game.isComplete && play.index == game.playIndex)

        const playMeta = {
            result: play.result,
            runner: play.runner.result.end,
            score: play.score.end,
            inningNum: play.inningNum,
            inningTop: play.inningTop,
            outs: play.count.end.outs,
            wpa: {
                total: wpa.total
            }
        }

        if (play.index == 0) {
            Object.assign(playMeta, {
                home: {
                    _id: game.home._id,
                    fullName: this.teamSharedService.getTeamName(game.home),
                    overallRecord: {
                        wins: game.home.overallRecord.after.wins,
                        losses: game.home.overallRecord.after.losses
                    },
                    rating: game.home.longTermRating,
                    players: game.home.players.map(player => {
                        return {
                            _id: player._id,
                            fullName: player.fullName,
                            position: player.currentPosition,
                            hitResult: this.hitterGameStats(player),
                            pitchResult: player.currentPosition == Position.PITCHER ? this.pitcherGameStats(player) : {}
                        }
                    })
                },
                away: {
                    _id: game.away._id,
                    fullName: this.teamSharedService.getTeamName(game.away),
                    overallRecord: {
                        wins: game.away.overallRecord.after.wins,
                        losses: game.home.overallRecord.after.losses
                    },
                    rating: game.away.longTermRating,
                    players: game.away.players.map(player => {
                        return {
                            _id: player._id,
                            fullName: player.fullName,
                            position: player.currentPosition,
                            hitResult: this.hitterGameStats(player),
                            pitchResult: player.currentPosition == Position.PITCHER ? this.pitcherGameStats(player) : {}
                        }
                    })
                }
            })
        }

        return playMeta
    }

    pitcherGameStats(pitcher) {
        return `${pitcher.pitchResult.ip} IP, ${pitcher.pitchResult.er} ER, ${pitcher.pitchResult.so} K, ${pitcher.pitchResult.bb} BB, ${pitcher.pitchResult.pitches} PC`
    }

    pitcherGameStatsShort(pitcher) {
        return `${pitcher.pitchResult.ip} IP, ${pitcher.pitchResult.er} ER, ${pitcher.pitchResult.so} K`
    }

    hitterGameStats(hitter) {
        const values = []

        values.push(`${hitter.hitResult.hits}/${hitter.hitResult.atBats}`)

        if (hitter.hitResult.bb > 0) values.push(`${hitter.hitResult.bb > 1 ? hitter.hitResult.bb : ""} BB`.trim())
        if (hitter.hitResult.hbp > 0) values.push(`${hitter.hitResult.hbp > 1 ? hitter.hitResult.hbp : ""} HBP`.trim())
        if (hitter.hitResult.doubles > 0) values.push(`${hitter.hitResult.doubles > 1 ? hitter.hitResult.doubles : ""} 2B`.trim())
        if (hitter.hitResult.triples > 0) values.push(`${hitter.hitResult.triples > 1 ? hitter.hitResult.triples : ""} 3B`.trim())
        if (hitter.hitResult.homeRuns > 0) values.push(`${hitter.hitResult.homeRuns > 1 ? hitter.hitResult.homeRuns : ""} HR`.trim())
        if (hitter.hitResult.rbi > 0) values.push(`${hitter.hitResult.rbi > 1 ? hitter.hitResult.rbi : ""} RBI`.trim())

        return values.join(", ")
    }

    hitterGameStatsShort(hitter) {
        return `${hitter.hitResult.hits}/${hitter.hitResult.atBats}`
    }

}


export {
    GameSharedService
}