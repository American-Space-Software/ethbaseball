import type { Create, League, PaginationOptions, Season, Team, TeamLeagueSeason, TeamLeagueSeasonRow, User } from "./dtos.js"
import { inject, injectable } from "inversify"
import { randomUUID } from "crypto"
import type { Database } from "better-sqlite3"
import type { TeamSeasonId } from "../service/enums.js"

const SELECT_WITH_ASSOCIATIONS = `
    SELECT tls.*,
        CASE WHEN t._id IS NULL THEN NULL ELSE json_object('_id', t."_id", 'name', t."name", 'abbrev', t."abbrev", 'mintKey', t."mintKey", 'longTermRating', t."longTermRating", 'seasonRating', t."seasonRating", 'developmentStrategy', t."developmentStrategy", 'userId', t."userId", 'colors', t."colors", 'lastGamePlayed', t."lastGamePlayed", 'lastUpdated', t."lastUpdated", 'dateCreated', t."dateCreated") END AS teamJson,
        CASE WHEN l._id IS NULL THEN NULL ELSE json_object('_id', l."_id", 'rank', l."rank", 'name', l."name", 'baseDiamondReward', l."baseDiamondReward", 'pitchEnvironmentTarget', l."pitchEnvironmentTarget", 'lastUpdated', l."lastUpdated", 'dateCreated', l."dateCreated") END AS leagueJson,
        CASE WHEN s._id IS NULL THEN NULL ELSE json_object('_id', s."_id", 'startDate', s."startDate", 'endDate', s."endDate", 'isInitialized', s."isInitialized", 'isComplete', s."isComplete", 'promotionRelegationLog', s."promotionRelegationLog", 'lastUpdated', s."lastUpdated", 'dateCreated', s."dateCreated") END AS seasonJson,
        CASE WHEN c._id IS NULL THEN NULL ELSE json_object('_id', c."_id", 'name', c."name", 'state', c."state", 'population', c."population", 'lastUpdated', c."lastUpdated", 'dateCreated', c."dateCreated") END AS cityJson,
        CASE WHEN st._id IS NULL THEN NULL ELSE json_object('_id', st."_id", 'ownerId', st."ownerId", 'capacity', st."capacity", 'name', st."name", 'transactionHash', st."transactionHash", 'lastUpdated', st."lastUpdated", 'dateCreated', st."dateCreated") END AS stadiumJson
    FROM team_league_season tls
    LEFT JOIN team t ON t._id = tls.teamId
    LEFT JOIN league l ON l._id = tls.leagueId
    LEFT JOIN season s ON s._id = tls.seasonId
    LEFT JOIN city c ON c._id = tls.cityId
    LEFT JOIN stadium st ON st._id = tls.stadiumId
`

const RATING_ORDER = `CAST(json_extract(tls.longTermRating, '$.rating') AS REAL) DESC, CAST(json_extract(tls.seasonRating, '$.rating') AS REAL) DESC`
const COMPLETED_GAMES = `SELECT COUNT(*) FROM game_team gt JOIN game g ON g._id = gt.gameId WHERE gt.teamId = tls.teamId AND g.seasonId = tls.seasonId AND g.isComplete = 1`

@injectable()
class TeamLeagueSeasonRepository {

    public constructor(@inject("database") private readonly database: Database) {}

    public getById(_id: string): TeamLeagueSeason | undefined {
        const row = this.database.prepare(`SELECT * FROM team_league_season WHERE _id = ?`).get(_id) as TeamLeagueSeasonRow | undefined
        return row ? this.map(row) : undefined
    }

    public create(data: Create<TeamLeagueSeason>): TeamLeagueSeason {
        const _id = randomUUID()
        const now = new Date().toISOString()
        return this.database.transaction(() => {
            if (this.getById(_id)) throw new Error("TeamLeagueSeason already exists.")
            return this.put({ ...data, _id: _id, dateCreated: now, lastUpdated: now })
        }).immediate()
    }

    public put(tls: TeamLeagueSeason): TeamLeagueSeason {
        const now = new Date().toISOString()
        const row = this.database.prepare(`
            INSERT INTO team_league_season (
                _id, teamId, leagueId, seasonId, stadiumId, cityId, logoId, longTermRating, seasonRating, financeSeason, overallRecord, hasValidLineup, lineups, fanInterestShortTerm, fanInterestLongTerm, lastUpdated, dateCreated
            ) VALUES (
                @_id, @teamId, @leagueId, @seasonId, @stadiumId, @cityId, @logoId, @longTermRating, @seasonRating, @financeSeason, @overallRecord, @hasValidLineup, @lineups, @fanInterestShortTerm, @fanInterestLongTerm, @lastUpdated, @dateCreated
            )
            ON CONFLICT(_id) DO UPDATE SET
                teamId = excluded.teamId,
                leagueId = excluded.leagueId,
                seasonId = excluded.seasonId,
                stadiumId = excluded.stadiumId,
                cityId = excluded.cityId,
                logoId = excluded.logoId,
                longTermRating = excluded.longTermRating,
                seasonRating = excluded.seasonRating,
                financeSeason = excluded.financeSeason,
                overallRecord = excluded.overallRecord,
                hasValidLineup = excluded.hasValidLineup,
                lineups = excluded.lineups,
                fanInterestShortTerm = excluded.fanInterestShortTerm,
                fanInterestLongTerm = excluded.fanInterestLongTerm,
                lastUpdated = excluded.lastUpdated
            RETURNING *
        `).get({
            _id: tls._id,
            teamId: tls.teamId,
            leagueId: tls.leagueId,
            seasonId: tls.seasonId,
            stadiumId: tls.stadiumId ?? null,
            cityId: tls.cityId ?? null,
            logoId: tls.logoId ?? null,
            longTermRating: tls.longTermRating == null ? null : JSON.stringify(tls.longTermRating),
            seasonRating: tls.seasonRating == null ? null : JSON.stringify(tls.seasonRating),
            financeSeason: tls.financeSeason == null ? null : JSON.stringify(tls.financeSeason),
            overallRecord: tls.overallRecord == null ? null : JSON.stringify(tls.overallRecord),
            hasValidLineup: tls.hasValidLineup == null ? null : Number(tls.hasValidLineup),
            lineups: tls.lineups == null ? null : JSON.stringify(tls.lineups),
            fanInterestShortTerm: tls.fanInterestShortTerm ?? null,
            fanInterestLongTerm: tls.fanInterestLongTerm ?? null,
            lastUpdated: now,
            dateCreated: tls.dateCreated ?? now,
        }) as TeamLeagueSeasonRow
        return {
            ...tls,
            ...this.map(row)
        }
    }

    public getByIds(ids: string[], options: PaginationOptions = {}): TeamLeagueSeason[] {
        return this.select(`tls._id IN (SELECT value FROM json_each(?))`, [JSON.stringify(ids)], `s.startDate DESC`, options)
    }

    public get(team: Team, league: League, season: Season): TeamLeagueSeason | undefined {
        return this.select(`tls.teamId = ? AND tls.leagueId = ? AND tls.seasonId = ?`, [team._id, league._id, season._id], `s.startDate DESC`, { limit: 1 })[0]
    }

    public getByTeam(team: Team, options: PaginationOptions = {}): TeamLeagueSeason[] {
        return this.select(`tls.teamId = ?`, [team._id], `s.startDate DESC`, options)
    }

    public getByTeamSeason(team: Team, season: Season): TeamLeagueSeason | undefined {
        return this.select(`tls.teamId = ? AND tls.seasonId = ?`, [team._id, season._id], `s.startDate DESC`, { limit: 1 })[0]
    }

    public getMostRecent(team: Team): TeamLeagueSeason | undefined {
        return this.select(`tls.teamId = ?`, [team._id], `s.startDate DESC`, { limit: 1 })[0]
    }

    public listByUserAndSeason(user: User, season: Season, options: PaginationOptions = {}): TeamLeagueSeason[] {
        return this.select(`tls.seasonId = ? AND t.userId = ?`, [season._id, user._id], `${RATING_ORDER}`, options)
    }

    public listByLeagueAndSeason(league: League, season: Season, options: PaginationOptions = {}): TeamLeagueSeason[] {
        return this.select(`tls.leagueId = ? AND tls.seasonId = ? AND (${COMPLETED_GAMES}) > 0`, [league._id, season._id], `${RATING_ORDER}`, options)
    }

    public listUserTeamsByLeagueAndSeason(league: League, season: Season, options: PaginationOptions = {}): TeamLeagueSeason[] {
        return this.select(`tls.leagueId = ? AND tls.seasonId = ? AND t.userId IS NOT NULL AND (${COMPLETED_GAMES}) > 0`, [league._id, season._id], `${RATING_ORDER}`, options)
    }

    public listBySeason(season: Season, options: PaginationOptions = {}): TeamLeagueSeason[] {
        return this.select(`tls.seasonId = ?`, [season._id], `${RATING_ORDER}`, options)
    }

    public listQualifyingTeamsByLeagueAndSeason(league: League, season: Season, minimumCompletedGames: number, options: PaginationOptions = {}): TeamLeagueSeason[] {
        return this.select(`tls.leagueId = ? AND tls.seasonId = ? AND tls.hasValidLineup = 1 AND t.userId IS NOT NULL AND (${COMPLETED_GAMES}) >= ?`, [league._id, season._id, minimumCompletedGames], `${RATING_ORDER}`, options)
    }

    public listNonQualifyingTeamsByLeagueAndSeason(league: League, season: Season, minimumCompletedGames: number, options: PaginationOptions = {}): TeamLeagueSeason[] {
        return this.select(`tls.leagueId = ? AND tls.seasonId = ? AND (tls.hasValidLineup = 0 OR t.userId IS NULL OR (${COMPLETED_GAMES}) < ?)`, [league._id, season._id, minimumCompletedGames], `CAST(json_extract(tls.overallRecord, '$.wins') AS INTEGER) DESC, ${RATING_ORDER}`, options)
    }

    public getByTeamSeasonId(teamSeasonId: TeamSeasonId): TeamLeagueSeason | undefined {
        return this.getByTeamSeasonIds([teamSeasonId], { limit: 1 })[0]
    }

    public getByTeamSeasonIds(teamSeasonIds: TeamSeasonId[], options: PaginationOptions = {}): TeamLeagueSeason[] {
        return this.select(`EXISTS (
            SELECT 1 FROM json_each(?) pair
            WHERE json_extract(pair.value, '$.teamId') = tls.teamId
            AND json_extract(pair.value, '$.seasonId') = tls.seasonId
        )`, [JSON.stringify(teamSeasonIds)], `s.startDate DESC`, options)
    }

    private select(where: string, parameters: unknown[], order: string, options: PaginationOptions): TeamLeagueSeason[] {
        const rows = this.database.prepare(`
            ${SELECT_WITH_ASSOCIATIONS}
            WHERE ${where}
            ORDER BY ${order}
            LIMIT ? OFFSET ?
        `).all(...parameters, options.limit ?? -1, options.offset ?? 0) as TeamLeagueSeasonRow[]
        return rows.map(row => this.map(row))
    }

    private map(row: TeamLeagueSeasonRow): TeamLeagueSeason {
        const { teamJson, leagueJson, seasonJson, cityJson, stadiumJson, ...fields } = row
        const tls: TeamLeagueSeason = {
            ...fields,
            longTermRating: JSON.parse(row.longTermRating),
            seasonRating: JSON.parse(row.seasonRating),
            financeSeason: JSON.parse(row.financeSeason),
            overallRecord: JSON.parse(row.overallRecord),
            lineups: row.lineups === null ? null : JSON.parse(row.lineups),
            hasValidLineup: row.hasValidLineup === null ? null : Boolean(row.hasValidLineup)
        }
        if (teamJson !== undefined) {
            const team = teamJson === null ? null : JSON.parse(teamJson)
            if (team) {
                team.longTermRating = JSON.parse(team.longTermRating)
                team.seasonRating = JSON.parse(team.seasonRating)
                team.developmentStrategy = JSON.parse(team.developmentStrategy)
                team.colors = JSON.parse(team.colors)
            }
            tls.team = team
        }
        if (leagueJson !== undefined) {
            const league = leagueJson === null ? null : JSON.parse(leagueJson)
            if (league) league.pitchEnvironmentTarget = league.pitchEnvironmentTarget === null ? null : JSON.parse(league.pitchEnvironmentTarget)
            tls.league = league
        }
        if (seasonJson !== undefined) {
            const season = seasonJson === null ? null : JSON.parse(seasonJson)
            if (season) {
                season.isComplete = season.isComplete === null ? null : Boolean(season.isComplete)
                season.isInitialized = season.isInitialized === null ? null : Boolean(season.isInitialized)
                season.promotionRelegationLog = season.promotionRelegationLog === null ? null : JSON.parse(season.promotionRelegationLog)
            }
            tls.season = season
        }
        if (cityJson !== undefined) tls.city = cityJson === null ? null : JSON.parse(cityJson)
        if (stadiumJson !== undefined) tls.stadium = stadiumJson === null ? null : JSON.parse(stadiumJson)
        return tls
    }
}

export { TeamLeagueSeasonRepository }
