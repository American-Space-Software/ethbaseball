import { inject, injectable } from "inversify";
import { v4 as uuidv4 } from 'uuid';


import { TeamQueueRepository} from "../../repository/team-queue-repository.js";
import { League, Team, TeamQueue, TeamQueueMatchup } from "../../repository/dtos.js";



@injectable()
class TeamQueueService {

    @inject("TeamQueueRepository")
    private teamQueueRepository:TeamQueueRepository

    constructor(
    ) {}

    get(_id:string): TeamQueue | undefined {
        return this.teamQueueRepository.get(_id)
    }

    put(tq:TeamQueue) {
        return this.teamQueueRepository.put(tq)
    }

    list(limit:number, offset:number): TeamQueue[] {
        return this.teamQueueRepository.list(limit, offset)
    }

    listByLeague(league:League, limit:number, offset:number): TeamQueue[] {
        return this.teamQueueRepository.listByLeague(league, limit, offset)
    }

    clear() {
        return this.teamQueueRepository.clear()
    }

    queueTeam(team:Team, league:League, teamRating:number, maxRatingDiff:number, expandRange:boolean): TeamQueue {

        const tq:TeamQueue = {
            _id: uuidv4(),
            teamId: team._id,
            leagueId: league._id,
            maxRatingDiff: maxRatingDiff,
            teamRating: teamRating,
            expandRange: expandRange,
            dateCreated: null,
            lastUpdated: null
        }

        return this.teamQueueRepository.put(tq)
    }

    dequeueTeam(team:Team): void {

        let existing = this.teamQueueRepository.getByTeam(team)

        if (existing) {
            this.teamQueueRepository.delete(existing)
        }

    }


    isTeamQueued(team:Team): boolean {
        return this.teamQueueRepository.isTeamQueued(team)
    }

    count(): number {
        return this.teamQueueRepository.count()
    }

    processQueuePairs(league:League): TeamQueueMatchup[] {

        const pairs: TeamQueueMatchup[] = []
        const queue = this.teamQueueRepository.listByLeagueTeamRatingDesc(league, 10000, 0)

        const used = new Set<string>()
        const forceMatchAfterMs = 60 * 60 * 1000
        const now = new Date().getTime()

        const isUsed = (tq: TeamQueue) => used.has(tq._id)

        const ratingDiff = (a: TeamQueue, b: TeamQueue) =>
            Math.abs(a.teamRating - b.teamRating)

        const queuedMs = (tq: TeamQueue) =>
            now - new Date(tq.dateCreated).getTime()

        const isExpired = (tq: TeamQueue) =>
            queuedMs(tq) >= forceMatchAfterMs

        const isCompatible = (a: TeamQueue, b: TeamQueue) => {
            const diff = ratingDiff(a, b)
            const aMax = this.getEffectiveMaxRatingDiff(a)
            const bMax = this.getEffectiveMaxRatingDiff(b)

            return diff <= aMax && diff <= bMax
        }

        const canForceMatch = (a: TeamQueue, b: TeamQueue) =>
            isExpired(a) || isExpired(b)

        const canMatch = (a: TeamQueue, b: TeamQueue) =>
            isCompatible(a, b) || canForceMatch(a, b)

        for (let i = 0; i < queue.length; i++) {
            const team1 = queue[i]
            if (isUsed(team1)) continue

            let best: TeamQueue = null
            let bestDiff = Infinity
            let bestIsCloseMatchup = false

            for (let j = i + 1; j < queue.length; j++) {
                const team2 = queue[j]
                if (isUsed(team2)) continue

                const diff = ratingDiff(team1, team2)
                const compatible = isCompatible(team1, team2)
                const forceMatched = canForceMatch(team1, team2)

                if (!compatible && !forceMatched) {
                    if (!forceMatched && diff > bestDiff) break
                    continue
                }

                best = team2
                bestDiff = diff

                // Forced matches count as close for rewards.
                bestIsCloseMatchup = compatible || forceMatched

                break
            }

            if (!best) continue

            pairs.push({
                team1,
                team2: best,
                ratingDiff: bestDiff,
                rewardAsCloseMatchup: bestIsCloseMatchup
            })

            used.add(team1._id)
            used.add(best._id)
        }

        return pairs
    }

    private getEffectiveMaxRatingDiff(teamQueue: TeamQueue): number {

        if (!teamQueue.expandRange) {
            return teamQueue.maxRatingDiff 
        }

        const createdAt = new Date(teamQueue.dateCreated).getTime()
        const now = Date.now()

        if (Number.isNaN(createdAt) || now <= createdAt) {
            return Math.min(teamQueue.maxRatingDiff , 250)
        }

        const elapsedMs = now - createdAt
        const fiveMinuteBlocks = Math.floor(elapsedMs / (5 * 60 * 1000))
        const expanded = teamQueue.maxRatingDiff  + (fiveMinuteBlocks * 5)

        return Math.min(expanded, 250)
    }



}


export {
    TeamQueueService
}