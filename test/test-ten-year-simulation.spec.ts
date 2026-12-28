import assert from "node:assert/strict"
import { Console } from "node:console"
import { closeSync, mkdirSync, openSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { Writable } from "node:stream"
import { finished } from "node:stream/promises"
import { performance } from "node:perf_hooks"
import { ethers } from "ethers"
import type { Game as SimGame } from "baseball-sim-engine"
import { v4 as uuidv4 } from "uuid"

import { getContainer } from "./inversify.config.js"

import { Game, Universe, Season, League, Team, TeamLeagueSeason, Player, PlayerLeagueSeason } from "../src/repository/dtos.js"
import { ContractType, DEFAULT_ROSTER_CONSTRAINTS, PlayerTradeStatus, TeamMarketOfferStatus } from "../src/service/enums.js"
import { LadderService } from "../src/service/ladder-service.js"
import { ScheduleService } from "../src/service/schedule-service.js"
import { UniverseService } from "../src/service/universe-service.js"
import { SchemaService } from "../src/service/data/schema-service.js"
import { GameService } from "../src/service/data/game-service.js"
import { SeasonService } from "../src/service/data/season-service.js"
import { LeagueService } from "../src/service/data/league-service.js"
import { TeamService } from "../src/service/data/team-service.js"
import { TeamLeagueSeasonService } from "../src/service/data/team-league-season-service.js"
import { PlayerLeagueSeasonService } from "../src/service/data/player-league-season-service.js"
import { PlayerService } from "../src/service/data/player-service.js"
import { TeamTransactionService } from "../src/service/data/team-transaction-service.js"
import { TeamMarketOfferService } from "../src/service/data/team-market-offer-service.js"
import { OffchainEventService } from "../src/service/data/offchain-event-service.js"

interface TeamActivity {
    signings:number
    releases:number
    replacements:number
    offersMade:number
    offersReceived:number
    offersCancelled:number
    offersExpired:number
    playersBought:number
    playersSold:number
    signingFees:bigint
    releaseFees:bigint
    escrowPaid:bigint
    escrowRefunded:bigint
    tradePurchases:bigint
    tradeSales:bigint
}

interface OpeningBalance {
    cash:bigint
    escrow:bigint
}

interface SeasonSummary {
    year:number
    games:number
    revenue:bigint
    payroll:bigint
    stadium:bigint
    development:bigint
    profit:bigint
    cash:bigint
    escrow:bigint
    signingFees:bigint
    releaseFees:bigint
    tradeVolume:bigint
    offers:number
    trades:number
    cancelled:number
    expired:number
    signings:number
    releases:number
    replacements:number
    freeAgents:number
    retired:number
    missingPlayers:number
    expiredContracts:number
    missingRosterSpots:number
    negativeCashTeams:number
    pendingOffers:number
    cashMismatchTeams:number
    escrowMismatchTeams:number
    averageRating:number
    unexplainedCash:bigint
}

const PRESET_LEAGUE = {
    league: {"name": "The Genesis League", "rank": 1},
    teams: [
        {"tokenId": 15, "name": "Deep Dishes", "city": {"name": "Chicago", "state": "IL"}, "colors": {"color1": "#ffd54f", "color2": "#c62828"}, "rank": 1, "reserved": false},
        {"tokenId": 7, "name": "Wire Fraud", "city": {"name": "Charlotte", "state": "NC"}, "colors": {"color1": "#f6c344", "color2": "#1b1b1b"}, "rank": 2, "reserved": false},
        {"tokenId": 1, "name": "Chipmunks", "city": {"name": "Chicago", "state": "IL"}, "colors": {"color1": "#c85803", "color2": "#11113b"}, "rank": 3, "reserved": true},
        {"tokenId": 21, "name": "Jazz Hands", "city": {"name": "New York", "state": "NY"}, "colors": {"color1": "#e4640d", "color2": "#ef0854"}, "rank": 4, "reserved": false},
        {"tokenId": 20, "name": "Air Freshies", "city": {"name": "Los Angeles", "state": "CA"}, "colors": {"color1": "#314bd0", "color2": "#ce29d1"}, "rank": 5, "reserved": false},
        {"tokenId": 9, "name": "Bung Hogs", "city": {"name": "Louisville", "state": "KY"}, "colors": {"color1": "#6e4b2a", "color2": "#842323"}, "rank": 6, "reserved": false},
        {"tokenId": 17, "name": "Swamp Things", "city": {"name": "Washington", "state": "DC"}, "colors": {"color1": "#984ccb", "color2": "#a38260"}, "rank": 7, "reserved": false},
        {"tokenId": 27, "name": "Greasy Posts", "city": {"name": "Philadelphia", "state": "PA"}, "colors": {"color1": "#74c543", "color2": "#3f90de"}, "rank": 8, "reserved": false},
        {"tokenId": 25, "name": "Sizzle Lizards", "city": {"name": "El Paso", "state": "TX"}, "colors": {"color1": "#526859", "color2": "#369fd7"}, "rank": 9, "reserved": false},
        {"tokenId": 18, "name": "Magpie Guys", "city": {"name": "Aurora", "state": "CO"}, "colors": {"color1": "#b6ea5c", "color2": "#644b30"}, "rank": 10, "reserved": false},
        {"tokenId": 22, "name": "Dry Heat", "city": {"name": "Laredo", "state": "TX"}, "colors": {"color1": "#E87000", "color2": "#F9A826"}, "rank": 11, "reserved": false},
        {"tokenId": 5, "name": "Pangolins", "city": {"name": "Pittsburgh", "state": "PA"}, "colors": {"color1": "#000000", "color2": "#ffc826"}, "rank": 12, "reserved": true},
        {"tokenId": 10, "name": "Surge", "city": {"name": "Corpus Christi", "state": "TX"}, "colors": {"color1": "#89be16", "color2": "#f3bd17"}, "rank": 13, "reserved": true},
        {"tokenId": 16, "name": "Shockwave", "city": {"name": "Plano", "state": "TX"}, "colors": {"color1": "#6f1c52", "color2": "#30ba86"}, "rank": 14, "reserved": false},
        {"tokenId": 19, "name": "Twisters", "city": {"name": "Oklahoma City", "state": "OK"}, "colors": {"color1": "#5bd02c", "color2": "#7a7f3b"}, "rank": 15, "reserved": false},
        {"tokenId": 3, "name": "Stingrays", "city": {"name": "Corpus Christi", "state": "TX"}, "colors": {"color1": "#ffc826", "color2": "#000000"}, "rank": 16, "reserved": false},
        {"tokenId": 13, "name": "Pulse", "city": {"name": "Louisville", "state": "KY"}, "colors": {"color1": "#512da8", "color2": "#ffca28"}, "rank": 17, "reserved": false},
        {"tokenId": 23, "name": "Outlaws", "city": {"name": "Oakland", "state": "CA"}, "colors": {"color1": "#2b2b2b", "color2": "#c0ff3b"}, "rank": 18, "reserved": false},
        {"tokenId": 14, "name": "Waves", "city": {"name": "Chula Vista", "state": "CA"}, "colors": {"color1": "#4eaa1a", "color2": "#d384e1"}, "rank": 19, "reserved": false},
        {"tokenId": 4, "name": "Mustangs", "city": {"name": "Cleveland", "state": "OH"}, "colors": {"color1": "#c64c24", "color2": "#f2b233"}, "rank": 20, "reserved": true},
        {"tokenId": 26, "name": "Storms", "city": {"name": "Honolulu", "state": "HI"}, "colors": {"color1": "#16c9a6", "color2": "#d684e8"}, "rank": 21, "reserved": false},
        {"tokenId": 8, "name": "Vortex", "city": {"name": "Orlando", "state": "FL"}, "colors": {"color1": "#16b00f", "color2": "#392a44"}, "rank": 22, "reserved": false},
        {"tokenId": 24, "name": "Tumbleweeds", "city": {"name": "Lubbock", "state": "TX"}, "colors": {"color1": "#ad1bd5", "color2": "#5ce704"}, "rank": 23, "reserved": false},
        {"tokenId": 6, "name": "Torches", "city": {"name": "Minneapolis", "state": "MN"}, "colors": {"color1": "#819647", "color2": "#6c3cc2"}, "rank": 24, "reserved": false},
        {"tokenId": 12, "name": "Hornets", "city": {"name": "Glendale", "state": "AZ"}, "colors": {"color1": "#7ea8a1", "color2": "#e9f191"}, "rank": 25, "reserved": false},
        {"tokenId": 11, "name": "Crows", "city": {"name": "Irving", "state": "TX"}, "colors": {"color1": "#5b679e", "color2": "#b335da"}, "rank": 26, "reserved": false},
        {"tokenId": 28, "name": "Falcons", "city": {"name": "Arlington", "state": "TX"}, "colors": {"color1": "#24db5a", "color2": "#8b1663"}, "rank": 27, "reserved": false},
        {"tokenId": 2, "name": "Owls", "city": {"name": "Dayton", "state": "OH"}, "colors": {"color1": "#FFD700", "color2": "#000000"}, "rank": 28, "reserved": true},
        {"tokenId": 43, "name": "Loggers", "city": {"name": "Phoenix", "state": "AZ"}, "colors": {"color1": "#f5a9b7", "color2": "#c3a1ee"}, "rank": 29, "reserved": false},
        {"tokenId": 54, "name": "Shocks", "city": {"name": "Houston", "state": "TX"}, "colors": {"color1": "#16c9a6", "color2": "#d684e8"}, "rank": 30, "reserved": false},
        {"tokenId": 37, "name": "Tremors", "city": {"name": "Indianapolis", "state": "IN"}, "colors": {"color1": "#dabbf3", "color2": "#f1b94c"}, "rank": 31, "reserved": false},
        {"tokenId": 47, "name": "Roamers", "city": {"name": "Fort Worth", "state": "TX"}, "colors": {"color1": "#5bd02c", "color2": "#7a7f3b"}, "rank": 32, "reserved": false},
        {"tokenId": 35, "name": "Wolves", "city": {"name": "Las Vegas", "state": "NV"}, "colors": {"color1": "#680940", "color2": "#32ba43"}, "rank": 33, "reserved": false},
        {"tokenId": 31, "name": "Echoes", "city": {"name": "Chicago", "state": "IL"}, "colors": {"color1": "#70b711", "color2": "#711e12"}, "rank": 34, "reserved": false},
        {"tokenId": 51, "name": "Bisons", "city": {"name": "Charlotte", "state": "NC"}, "colors": {"color1": "#62a4fc", "color2": "#ca1759"}, "rank": 35, "reserved": false},
        {"tokenId": 29, "name": "Rattlers", "city": {"name": "Long Beach", "state": "CA"}, "colors": {"color1": "#fa098a", "color2": "#eb2d5c"}, "rank": 36, "reserved": false},
        {"tokenId": 40, "name": "Thrashers", "city": {"name": "Gilbert", "state": "AZ"}, "colors": {"color1": "#7ea8a1", "color2": "#e9f191"}, "rank": 37, "reserved": false},
        {"tokenId": 39, "name": "Coyotes", "city": {"name": "Tucson", "state": "AZ"}, "colors": {"color1": "#5b679e", "color2": "#b335da"}, "rank": 38, "reserved": false},
        {"tokenId": 41, "name": "Forges", "city": {"name": "Newark", "state": "NJ"}, "colors": {"color1": "#f75fc9", "color2": "#0f4457"}, "rank": 39, "reserved": false},
        {"tokenId": 44, "name": "Mountaineers", "city": {"name": "Mesa", "state": "AZ"}, "colors": {"color1": "#6f1c52", "color2": "#30ba86"}, "rank": 40, "reserved": false},
        {"tokenId": 33, "name": "Badgers", "city": {"name": "Honolulu", "state": "HI"}, "colors": {"color1": "#1d04f4", "color2": "#6e65e7"}, "rank": 41, "reserved": false},
        {"tokenId": 38, "name": "Colts", "city": {"name": "Milwaukee", "state": "WI"}, "colors": {"color1": "#89be16", "color2": "#f3bd17"}, "rank": 42, "reserved": false},
        {"tokenId": 50, "name": "Bolts", "city": {"name": "St Petersburg", "state": "FL"}, "colors": {"color1": "#ca377c", "color2": "#b900a8"}, "rank": 43, "reserved": false},
        {"tokenId": 36, "name": "Cyclones", "city": {"name": "Laredo", "state": "TX"}, "colors": {"color1": "#16b00f", "color2": "#392a44"}, "rank": 44, "reserved": false},
        {"tokenId": 30, "name": "Panthers", "city": {"name": "Orlando", "state": "FL"}, "colors": {"color1": "#9fe5bf", "color2": "#e634a4"}, "rank": 45, "reserved": false},
        {"tokenId": 42, "name": "Cores", "city": {"name": "Norfolk", "state": "VA"}, "colors": {"color1": "#4eaa1a", "color2": "#d384e1"}, "rank": 46, "reserved": false},
        {"tokenId": 55, "name": "Torches", "city": {"name": "Reno", "state": "NV"}, "colors": {"color1": "#74c543", "color2": "#3f90de"}, "rank": 47, "reserved": false},
        {"tokenId": 56, "name": "Trailblazers", "city": {"name": "Milwaukee", "state": "WI"}, "colors": {"color1": "#24db5a", "color2": "#8b1663"}, "rank": 48, "reserved": false},
        {"tokenId": 34, "name": "Sparks", "city": {"name": "Norfolk", "state": "VA"}, "colors": {"color1": "#819647", "color2": "#6c3cc2"}, "rank": 49, "reserved": false},
        {"tokenId": 49, "name": "Auroras", "city": {"name": "Santa Clarita", "state": "CA"}, "colors": {"color1": "#e4640d", "color2": "#ef0854"}, "rank": 50, "reserved": false},
        {"tokenId": 46, "name": "Mechanics", "city": {"name": "Scottsdale", "state": "AZ"}, "colors": {"color1": "#b6ea5c", "color2": "#644b30"}, "rank": 51, "reserved": false},
        {"tokenId": 45, "name": "Rivals", "city": {"name": "Henderson", "state": "NV"}, "colors": {"color1": "#984ccb", "color2": "#a38260"}, "rank": 52, "reserved": false},
        {"tokenId": 48, "name": "Eclipses", "city": {"name": "Norfolk", "state": "VA"}, "colors": {"color1": "#314bd0", "color2": "#ce29d1"}, "rank": 53, "reserved": false},
        {"tokenId": 32, "name": "Hails", "city": {"name": "Buffalo", "state": "NY"}, "colors": {"color1": "#3ff706", "color2": "#f02167"}, "rank": 54, "reserved": false},
        {"tokenId": 53, "name": "Surges", "city": {"name": "Irving", "state": "TX"}, "colors": {"color1": "#526859", "color2": "#369fd7"}, "rank": 55, "reserved": false},
        {"tokenId": 52, "name": "Steels", "city": {"name": "Chula Vista", "state": "CA"}, "colors": {"color1": "#ad1bd5", "color2": "#5ce704"}, "rank": 56, "reserved": false},
        {"tokenId": 62, "name": "Pulses", "city": {"name": "Phoenix", "state": "AZ"}, "colors": {"color1": "#819647", "color2": "#6c3cc2"}, "rank": 57, "reserved": false},
        {"tokenId": 61, "name": "Dockers", "city": {"name": "San Antonio", "state": "TX"}, "colors": {"color1": "#1d04f4", "color2": "#6e65e7"}, "rank": 58, "reserved": false},
        {"tokenId": 69, "name": "Runners", "city": {"name": "Philadelphia", "state": "PA"}, "colors": {"color1": "#f75fc9", "color2": "#0f4457"}, "rank": 59, "reserved": false},
        {"tokenId": 65, "name": "Thunders", "city": {"name": "Columbus", "state": "OH"}, "colors": {"color1": "#dabbf3", "color2": "#f1b94c"}, "rank": 60, "reserved": false},
        {"tokenId": 67, "name": "Ironworks", "city": {"name": "Arlington", "state": "TX"}, "colors": {"color1": "#5b679e", "color2": "#b335da"}, "rank": 61, "reserved": false},
        {"tokenId": 82, "name": "Quakes", "city": {"name": "Jacksonville", "state": "FL"}, "colors": {"color1": "#16c9a6", "color2": "#d684e8"}, "rank": 62, "reserved": false},
        {"tokenId": 78, "name": "Barons", "city": {"name": "Oakland", "state": "CA"}, "colors": {"color1": "#ca377c", "color2": "#b900a8"}, "rank": 63, "reserved": false},
        {"tokenId": 68, "name": "Sunstreaks", "city": {"name": "Atlanta", "state": "GA"}, "colors": {"color1": "#7ea8a1", "color2": "#e9f191"}, "rank": 64, "reserved": false},
        {"tokenId": 81, "name": "Brimstones", "city": {"name": "Scottsdale", "state": "AZ"}, "colors": {"color1": "#526859", "color2": "#369fd7"}, "rank": 65, "reserved": false},
        {"tokenId": 66, "name": "Homesteaders", "city": {"name": "Chesapeake", "state": "VA"}, "colors": {"color1": "#89be16", "color2": "#f3bd17"}, "rank": 66, "reserved": false},
        {"tokenId": 76, "name": "Owls", "city": {"name": "Cincinnati", "state": "OH"}, "colors": {"color1": "#314bd0", "color2": "#ce29d1"}, "rank": 67, "reserved": false},
        {"tokenId": 73, "name": "Strikes", "city": {"name": "North Las Vegas", "state": "NV"}, "colors": {"color1": "#984ccb", "color2": "#a38260"}, "rank": 68, "reserved": false},
        {"tokenId": 60, "name": "Bolts", "city": {"name": "Plano", "state": "TX"}, "colors": {"color1": "#3ff706", "color2": "#f02167"}, "rank": 69, "reserved": false},
        {"tokenId": 59, "name": "Mustangs", "city": {"name": "Garland", "state": "TX"}, "colors": {"color1": "#70b711", "color2": "#711e12"}, "rank": 70, "reserved": false},
        {"tokenId": 83, "name": "Storms", "city": {"name": "Winston Salem", "state": "NC"}, "colors": {"color1": "#74c543", "color2": "#3f90de"}, "rank": 71, "reserved": false},
        {"tokenId": 63, "name": "Rattlers", "city": {"name": "San Jose", "state": "CA"}, "colors": {"color1": "#680940", "color2": "#32ba43"}, "rank": 72, "reserved": false},
        {"tokenId": 57, "name": "Hails", "city": {"name": "Raleigh", "state": "NC"}, "colors": {"color1": "#fa098a", "color2": "#eb2d5c"}, "rank": 73, "reserved": false},
        {"tokenId": 77, "name": "Vortexes", "city": {"name": "Tucson", "state": "AZ"}, "colors": {"color1": "#e4640d", "color2": "#ef0854"}, "rank": 74, "reserved": false},
        {"tokenId": 74, "name": "Crests", "city": {"name": "Irving", "state": "TX"}, "colors": {"color1": "#b6ea5c", "color2": "#644b30"}, "rank": 75, "reserved": false},
        {"tokenId": 80, "name": "Smiths", "city": {"name": "Minneapolis", "state": "MN"}, "colors": {"color1": "#ad1bd5", "color2": "#5ce704"}, "rank": 76, "reserved": false},
        {"tokenId": 64, "name": "Explorers", "city": {"name": "Oklahoma City", "state": "OK"}, "colors": {"color1": "#16b00f", "color2": "#392a44"}, "rank": 77, "reserved": false},
        {"tokenId": 75, "name": "Herons", "city": {"name": "Washington", "state": "DC"}, "colors": {"color1": "#5bd02c", "color2": "#7a7f3b"}, "rank": 78, "reserved": false},
        {"tokenId": 79, "name": "Rattlers", "city": {"name": "Greensboro", "state": "NC"}, "colors": {"color1": "#62a4fc", "color2": "#ca1759"}, "rank": 79, "reserved": false},
        {"tokenId": 84, "name": "Jets", "city": {"name": "Greensboro", "state": "NC"}, "colors": {"color1": "#24db5a", "color2": "#8b1663"}, "rank": 80, "reserved": false},
        {"tokenId": 72, "name": "Ripples", "city": {"name": "Pittsburgh", "state": "PA"}, "colors": {"color1": "#6f1c52", "color2": "#30ba86"}, "rank": 81, "reserved": false},
        {"tokenId": 58, "name": "Stags", "city": {"name": "Long Beach", "state": "CA"}, "colors": {"color1": "#9fe5bf", "color2": "#e634a4"}, "rank": 82, "reserved": false},
        {"tokenId": 70, "name": "Zephyrs", "city": {"name": "Anaheim", "state": "CA"}, "colors": {"color1": "#4eaa1a", "color2": "#d384e1"}, "rank": 83, "reserved": false},
        {"tokenId": 71, "name": "Steels", "city": {"name": "Plano", "state": "TX"}, "colors": {"color1": "#f5a9b7", "color2": "#c3a1ee"}, "rank": 84, "reserved": false},
        {"tokenId": 110, "name": "Smelters", "city": {"name": "Indianapolis", "state": "IN"}, "colors": {"color1": "#16c9a6", "color2": "#d684e8"}, "rank": 85, "reserved": false},
        {"tokenId": 85, "name": "Stackers", "city": {"name": "St Paul", "state": "MN"}, "colors": {"color1": "#fa098a", "color2": "#eb2d5c"}, "rank": 86, "reserved": false},
        {"tokenId": 103, "name": "Momentums", "city": {"name": "Memphis", "state": "TN"}, "colors": {"color1": "#5bd02c", "color2": "#7a7f3b"}, "rank": 87, "reserved": false},
        {"tokenId": 92, "name": "Wrights", "city": {"name": "Laredo", "state": "TX"}, "colors": {"color1": "#16b00f", "color2": "#392a44"}, "rank": 88, "reserved": false},
        {"tokenId": 86, "name": "Strikes", "city": {"name": "St Louis", "state": "MO"}, "colors": {"color1": "#9fe5bf", "color2": "#e634a4"}, "rank": 89, "reserved": false},
        {"tokenId": 111, "name": "Comets", "city": {"name": "Irvine", "state": "CA"}, "colors": {"color1": "#74c543", "color2": "#3f90de"}, "rank": 90, "reserved": false},
        {"tokenId": 90, "name": "Moose", "city": {"name": "Riverside", "state": "CA"}, "colors": {"color1": "#819647", "color2": "#6c3cc2"}, "rank": 91, "reserved": false},
        {"tokenId": 100, "name": "Sliders", "city": {"name": "Irvine", "state": "CA"}, "colors": {"color1": "#6f1c52", "color2": "#30ba86"}, "rank": 92, "reserved": false},
        {"tokenId": 101, "name": "Streaks", "city": {"name": "Jersey City", "state": "NJ"}, "colors": {"color1": "#984ccb", "color2": "#a38260"}, "rank": 93, "reserved": false},
        {"tokenId": 93, "name": "Grinders", "city": {"name": "San Antonio", "state": "TX"}, "colors": {"color1": "#dabbf3", "color2": "#f1b94c"}, "rank": 94, "reserved": false},
        {"tokenId": 105, "name": "Waypoints", "city": {"name": "Oklahoma City", "state": "OK"}, "colors": {"color1": "#e4640d", "color2": "#ef0854"}, "rank": 95, "reserved": false},
        {"tokenId": 112, "name": "Herons", "city": {"name": "Spokane", "state": "WA"}, "colors": {"color1": "#24db5a", "color2": "#8b1663"}, "rank": 96, "reserved": false},
        {"tokenId": 87, "name": "Borealis", "city": {"name": "Lincoln", "state": "NE"}, "colors": {"color1": "#70b711", "color2": "#711e12"}, "rank": 97, "reserved": false},
        {"tokenId": 95, "name": "Cinders", "city": {"name": "Houston", "state": "TX"}, "colors": {"color1": "#5b679e", "color2": "#b335da"}, "rank": 98, "reserved": false},
        {"tokenId": 99, "name": "Rumbles", "city": {"name": "Orlando", "state": "FL"}, "colors": {"color1": "#f5a9b7", "color2": "#c3a1ee"}, "rank": 99, "reserved": false},
        {"tokenId": 107, "name": "Wayfarers", "city": {"name": "St Petersburg", "state": "FL"}, "colors": {"color1": "#62a4fc", "color2": "#ca1759"}, "rank": 100, "reserved": false},
        {"tokenId": 98, "name": "Mariners", "city": {"name": "Newark", "state": "NJ"}, "colors": {"color1": "#4eaa1a", "color2": "#d384e1"}, "rank": 101, "reserved": false},
        {"tokenId": 106, "name": "Coopers", "city": {"name": "Oklahoma City", "state": "OK"}, "colors": {"color1": "#ca377c", "color2": "#b900a8"}, "rank": 102, "reserved": false},
        {"tokenId": 91, "name": "Bricks", "city": {"name": "Portland", "state": "OR"}, "colors": {"color1": "#680940", "color2": "#32ba43"}, "rank": 103, "reserved": false},
        {"tokenId": 104, "name": "Hammers", "city": {"name": "Newark", "state": "NJ"}, "colors": {"color1": "#314bd0", "color2": "#ce29d1"}, "rank": 104, "reserved": false},
        {"tokenId": 94, "name": "Vanguards", "city": {"name": "Irvine", "state": "CA"}, "colors": {"color1": "#89be16", "color2": "#f3bd17"}, "rank": 105, "reserved": false},
        {"tokenId": 97, "name": "Tundras", "city": {"name": "Gilbert", "state": "AZ"}, "colors": {"color1": "#f75fc9", "color2": "#0f4457"}, "rank": 106, "reserved": false},
        {"tokenId": 109, "name": "Bolts", "city": {"name": "Winston Salem", "state": "NC"}, "colors": {"color1": "#526859", "color2": "#369fd7"}, "rank": 107, "reserved": false},
        {"tokenId": 96, "name": "Pavers", "city": {"name": "Pittsburgh", "state": "PA"}, "colors": {"color1": "#7ea8a1", "color2": "#e9f191"}, "rank": 108, "reserved": false},
        {"tokenId": 89, "name": "Runners", "city": {"name": "Oklahoma City", "state": "OK"}, "colors": {"color1": "#1d04f4", "color2": "#6e65e7"}, "rank": 109, "reserved": false},
        {"tokenId": 108, "name": "Tempests", "city": {"name": "Gilbert", "state": "AZ"}, "colors": {"color1": "#ad1bd5", "color2": "#5ce704"}, "rank": 110, "reserved": false},
        {"tokenId": 88, "name": "Spurs", "city": {"name": "Riverside", "state": "CA"}, "colors": {"color1": "#3ff706", "color2": "#f02167"}, "rank": 111, "reserved": false},
        {"tokenId": 102, "name": "Rivets", "city": {"name": "Tampa", "state": "FL"}, "colors": {"color1": "#b6ea5c", "color2": "#644b30"}, "rank": 112, "reserved": false},
        {"tokenId": 132, "name": "Churns", "city": {"name": "Denver", "state": "CO"}, "colors": {"color1": "#314bd0", "color2": "#ce29d1"}, "rank": 113, "reserved": false},
        {"tokenId": 122, "name": "Eagles", "city": {"name": "Philadelphia", "state": "PA"}, "colors": {"color1": "#89be16", "color2": "#f3bd17"}, "rank": 114, "reserved": false},
        {"tokenId": 136, "name": "Sparks", "city": {"name": "Arlington", "state": "TX"}, "colors": {"color1": "#ad1bd5", "color2": "#5ce704"}, "rank": 115, "reserved": false},
        {"tokenId": 128, "name": "Jaguars", "city": {"name": "Plano", "state": "TX"}, "colors": {"color1": "#6f1c52", "color2": "#30ba86"}, "rank": 116, "reserved": false},
        {"tokenId": 140, "name": "Churns", "city": {"name": "Austin", "state": "TX"}, "colors": {"color1": "#24db5a", "color2": "#8b1663"}, "rank": 117, "reserved": false},
        {"tokenId": 120, "name": "Hounds", "city": {"name": "Portland", "state": "OR"}, "colors": {"color1": "#16b00f", "color2": "#392a44"}, "rank": 118, "reserved": false},
        {"tokenId": 115, "name": "Panthers", "city": {"name": "Louisville", "state": "KY"}, "colors": {"color1": "#70b711", "color2": "#711e12"}, "rank": 119, "reserved": false},
        {"tokenId": 131, "name": "Dews", "city": {"name": "Colorado Springs", "state": "CO"}, "colors": {"color1": "#5bd02c", "color2": "#7a7f3b"}, "rank": 120, "reserved": false},
        {"tokenId": 130, "name": "Waves", "city": {"name": "Long Beach", "state": "CA"}, "colors": {"color1": "#b6ea5c", "color2": "#644b30"}, "rank": 121, "reserved": false},
        {"tokenId": 116, "name": "Clashes", "city": {"name": "Raleigh", "state": "NC"}, "colors": {"color1": "#3ff706", "color2": "#f02167"}, "rank": 122, "reserved": false},
        {"tokenId": 121, "name": "Eagles", "city": {"name": "Spokane", "state": "WA"}, "colors": {"color1": "#dabbf3", "color2": "#f1b94c"}, "rank": 123, "reserved": false},
        {"tokenId": 118, "name": "Gulls", "city": {"name": "Louisville", "state": "KY"}, "colors": {"color1": "#819647", "color2": "#6c3cc2"}, "rank": 124, "reserved": false},
        {"tokenId": 138, "name": "Ripples", "city": {"name": "Miami", "state": "FL"}, "colors": {"color1": "#16c9a6", "color2": "#d684e8"}, "rank": 125, "reserved": false},
        {"tokenId": 126, "name": "Infernos", "city": {"name": "Jersey City", "state": "NJ"}, "colors": {"color1": "#4eaa1a", "color2": "#d384e1"}, "rank": 126, "reserved": false},
        {"tokenId": 113, "name": "Badgers", "city": {"name": "Buffalo", "state": "NY"}, "colors": {"color1": "#fa098a", "color2": "#eb2d5c"}, "rank": 127, "reserved": false},
        {"tokenId": 119, "name": "Roamers", "city": {"name": "Madison", "state": "WI"}, "colors": {"color1": "#680940", "color2": "#32ba43"}, "rank": 128, "reserved": false},
        {"tokenId": 125, "name": "Stampedes", "city": {"name": "Colorado Springs", "state": "CO"}, "colors": {"color1": "#f75fc9", "color2": "#0f4457"}, "rank": 129, "reserved": false},
        {"tokenId": 129, "name": "Bullets", "city": {"name": "San Antonio", "state": "TX"}, "colors": {"color1": "#984ccb", "color2": "#a38260"}, "rank": 130, "reserved": false},
        {"tokenId": 123, "name": "Frontiers", "city": {"name": "Greensboro", "state": "NC"}, "colors": {"color1": "#5b679e", "color2": "#b335da"}, "rank": 131, "reserved": false},
        {"tokenId": 134, "name": "Tinkers", "city": {"name": "Albuquerque", "state": "NM"}, "colors": {"color1": "#ca377c", "color2": "#b900a8"}, "rank": 132, "reserved": false},
        {"tokenId": 127, "name": "Blazes", "city": {"name": "Plano", "state": "TX"}, "colors": {"color1": "#f5a9b7", "color2": "#c3a1ee"}, "rank": 133, "reserved": false},
        {"tokenId": 117, "name": "Beacons", "city": {"name": "Indianapolis", "state": "IN"}, "colors": {"color1": "#1d04f4", "color2": "#6e65e7"}, "rank": 134, "reserved": false},
        {"tokenId": 124, "name": "Mirages", "city": {"name": "Baltimore", "state": "MD"}, "colors": {"color1": "#7ea8a1", "color2": "#e9f191"}, "rank": 135, "reserved": false},
        {"tokenId": 137, "name": "Gilders", "city": {"name": "Buffalo", "state": "NY"}, "colors": {"color1": "#526859", "color2": "#369fd7"}, "rank": 136, "reserved": false},
        {"tokenId": 135, "name": "Foxes", "city": {"name": "Cincinnati", "state": "OH"}, "colors": {"color1": "#62a4fc", "color2": "#ca1759"}, "rank": 137, "reserved": false},
        {"tokenId": 133, "name": "Driftwoods", "city": {"name": "El Paso", "state": "TX"}, "colors": {"color1": "#e4640d", "color2": "#ef0854"}, "rank": 138, "reserved": false},
        {"tokenId": 139, "name": "Furnaces", "city": {"name": "Charlotte", "state": "NC"}, "colors": {"color1": "#74c543", "color2": "#3f90de"}, "rank": 139, "reserved": false},
        {"tokenId": 114, "name": "Dockers", "city": {"name": "Greensboro", "state": "NC"}, "colors": {"color1": "#9fe5bf", "color2": "#e634a4"}, "rank": 140, "reserved": false},
        {"tokenId": 157, "name": "Trackers", "city": {"name": "Chula Vista", "state": "CA"}, "colors": {"color1": "#984ccb", "color2": "#a38260"}, "rank": 141, "reserved": false},
        {"tokenId": 147, "name": "Drifters", "city": {"name": "San Jose", "state": "CA"}, "colors": {"color1": "#680940", "color2": "#32ba43"}, "rank": 142, "reserved": false},
        {"tokenId": 141, "name": "Hornets", "city": {"name": "Charlotte", "state": "NC"}, "colors": {"color1": "#fa098a", "color2": "#eb2d5c"}, "rank": 143, "reserved": false},
        {"tokenId": 163, "name": "Clashes", "city": {"name": "Oakland", "state": "CA"}, "colors": {"color1": "#62a4fc", "color2": "#ca1759"}, "rank": 144, "reserved": false},
        {"tokenId": 160, "name": "Sparks", "city": {"name": "Austin", "state": "TX"}, "colors": {"color1": "#314bd0", "color2": "#ce29d1"}, "rank": 145, "reserved": false},
        {"tokenId": 143, "name": "Dredgers", "city": {"name": "Oklahoma City", "state": "OK"}, "colors": {"color1": "#70b711", "color2": "#711e12"}, "rank": 146, "reserved": false},
        {"tokenId": 159, "name": "Quakes", "city": {"name": "New Orleans", "state": "LA"}, "colors": {"color1": "#5bd02c", "color2": "#7a7f3b"}, "rank": 147, "reserved": false},
        {"tokenId": 146, "name": "Hypers", "city": {"name": "Atlanta", "state": "GA"}, "colors": {"color1": "#819647", "color2": "#6c3cc2"}, "rank": 148, "reserved": false},
        {"tokenId": 153, "name": "Jacks", "city": {"name": "Tampa", "state": "FL"}, "colors": {"color1": "#f75fc9", "color2": "#0f4457"}, "rank": 149, "reserved": false},
        {"tokenId": 150, "name": "Rivets", "city": {"name": "Washington", "state": "DC"}, "colors": {"color1": "#89be16", "color2": "#f3bd17"}, "rank": 150, "reserved": false},
        {"tokenId": 149, "name": "Arrows", "city": {"name": "San Antonio", "state": "TX"}, "colors": {"color1": "#dabbf3", "color2": "#f1b94c"}, "rank": 151, "reserved": false},
        {"tokenId": 152, "name": "Rushers", "city": {"name": "Chula Vista", "state": "CA"}, "colors": {"color1": "#7ea8a1", "color2": "#e9f191"}, "rank": 152, "reserved": false},
        {"tokenId": 158, "name": "Jacks", "city": {"name": "New Orleans", "state": "LA"}, "colors": {"color1": "#b6ea5c", "color2": "#644b30"}, "rank": 153, "reserved": false},
        {"tokenId": 148, "name": "Squalls", "city": {"name": "Irving", "state": "TX"}, "colors": {"color1": "#16b00f", "color2": "#392a44"}, "rank": 154, "reserved": false},
        {"tokenId": 168, "name": "Lancers", "city": {"name": "Wichita", "state": "KS"}, "colors": {"color1": "#24db5a", "color2": "#8b1663"}, "rank": 155, "reserved": false},
        {"tokenId": 144, "name": "Wrights", "city": {"name": "Toledo", "state": "OH"}, "colors": {"color1": "#3ff706", "color2": "#f02167"}, "rank": 156, "reserved": false},
        {"tokenId": 162, "name": "Pioneers", "city": {"name": "Dallas", "state": "TX"}, "colors": {"color1": "#ca377c", "color2": "#b900a8"}, "rank": 157, "reserved": false},
        {"tokenId": 167, "name": "Shocks", "city": {"name": "Anaheim", "state": "CA"}, "colors": {"color1": "#74c543", "color2": "#3f90de"}, "rank": 158, "reserved": false},
        {"tokenId": 165, "name": "Blacksmiths", "city": {"name": "Lincoln", "state": "NE"}, "colors": {"color1": "#526859", "color2": "#369fd7"}, "rank": 159, "reserved": false},
        {"tokenId": 145, "name": "Striders", "city": {"name": "Virginia Beach", "state": "VA"}, "colors": {"color1": "#1d04f4", "color2": "#6e65e7"}, "rank": 160, "reserved": false},
        {"tokenId": 164, "name": "Lancers", "city": {"name": "North Las Vegas", "state": "NV"}, "colors": {"color1": "#ad1bd5", "color2": "#5ce704"}, "rank": 161, "reserved": false},
        {"tokenId": 142, "name": "Pavers", "city": {"name": "Riverside", "state": "CA"}, "colors": {"color1": "#9fe5bf", "color2": "#e634a4"}, "rank": 162, "reserved": false},
        {"tokenId": 154, "name": "Torches", "city": {"name": "Winston Salem", "state": "NC"}, "colors": {"color1": "#4eaa1a", "color2": "#d384e1"}, "rank": 163, "reserved": false},
        {"tokenId": 166, "name": "Jaguars", "city": {"name": "San Diego", "state": "CA"}, "colors": {"color1": "#16c9a6", "color2": "#d684e8"}, "rank": 164, "reserved": false},
        {"tokenId": 156, "name": "Rivals", "city": {"name": "Long Beach", "state": "CA"}, "colors": {"color1": "#6f1c52", "color2": "#30ba86"}, "rank": 165, "reserved": false},
        {"tokenId": 151, "name": "Cranes", "city": {"name": "Memphis", "state": "TN"}, "colors": {"color1": "#5b679e", "color2": "#b335da"}, "rank": 166, "reserved": false},
        {"tokenId": 155, "name": "Vipers", "city": {"name": "Mesa", "state": "AZ"}, "colors": {"color1": "#f5a9b7", "color2": "#c3a1ee"}, "rank": 167, "reserved": false},
        {"tokenId": 161, "name": "Runners", "city": {"name": "Mesa", "state": "AZ"}, "colors": {"color1": "#e4640d", "color2": "#ef0854"}, "rank": 168, "reserved": false},
        {"tokenId": 183, "name": "Beacons", "city": {"name": "Winston Salem", "state": "NC"}, "colors": {"color1": "#f5a9b7", "color2": "#c3a1ee"}, "rank": 169, "reserved": false},
        {"tokenId": 190, "name": "Charges", "city": {"name": "Milwaukee", "state": "WI"}, "colors": {"color1": "#ca377c", "color2": "#b900a8"}, "rank": 170, "reserved": false},
        {"tokenId": 177, "name": "Cascades", "city": {"name": "Mesa", "state": "AZ"}, "colors": {"color1": "#dabbf3", "color2": "#f1b94c"}, "rank": 171, "reserved": false},
        {"tokenId": 193, "name": "Zests", "city": {"name": "San Antonio", "state": "TX"}, "colors": {"color1": "#526859", "color2": "#369fd7"}, "rank": 172, "reserved": false},
        {"tokenId": 195, "name": "Beacons", "city": {"name": "Tucson", "state": "AZ"}, "colors": {"color1": "#74c543", "color2": "#3f90de"}, "rank": 173, "reserved": false},
        {"tokenId": 194, "name": "Crafters", "city": {"name": "Wichita", "state": "KS"}, "colors": {"color1": "#16c9a6", "color2": "#d684e8"}, "rank": 174, "reserved": false},
        {"tokenId": 176, "name": "Mariners", "city": {"name": "Chandler", "state": "AZ"}, "colors": {"color1": "#16b00f", "color2": "#392a44"}, "rank": 175, "reserved": false},
        {"tokenId": 170, "name": "Mirages", "city": {"name": "Norfolk", "state": "VA"}, "colors": {"color1": "#9fe5bf", "color2": "#e634a4"}, "rank": 176, "reserved": false},
        {"tokenId": 179, "name": "Settlers", "city": {"name": "Gilbert", "state": "AZ"}, "colors": {"color1": "#5b679e", "color2": "#b335da"}, "rank": 177, "reserved": false},
        {"tokenId": 186, "name": "Caps", "city": {"name": "Boston", "state": "MA"}, "colors": {"color1": "#b6ea5c", "color2": "#644b30"}, "rank": 178, "reserved": false},
        {"tokenId": 185, "name": "Stingers", "city": {"name": "Baton Rouge", "state": "LA"}, "colors": {"color1": "#984ccb", "color2": "#a38260"}, "rank": 179, "reserved": false},
        {"tokenId": 191, "name": "Orbits", "city": {"name": "Chicago", "state": "IL"}, "colors": {"color1": "#62a4fc", "color2": "#ca1759"}, "rank": 180, "reserved": false},
        {"tokenId": 180, "name": "Crafters", "city": {"name": "San Francisco", "state": "CA"}, "colors": {"color1": "#7ea8a1", "color2": "#e9f191"}, "rank": 181, "reserved": false},
        {"tokenId": 181, "name": "Maelstroms", "city": {"name": "Oklahoma City", "state": "OK"}, "colors": {"color1": "#f75fc9", "color2": "#0f4457"}, "rank": 182, "reserved": false},
        {"tokenId": 171, "name": "Infernos", "city": {"name": "Gilbert", "state": "AZ"}, "colors": {"color1": "#70b711", "color2": "#711e12"}, "rank": 183, "reserved": false},
        {"tokenId": 187, "name": "Churns", "city": {"name": "Portland", "state": "OR"}, "colors": {"color1": "#5bd02c", "color2": "#7a7f3b"}, "rank": 184, "reserved": false},
        {"tokenId": 174, "name": "Waypoints", "city": {"name": "Louisville", "state": "KY"}, "colors": {"color1": "#819647", "color2": "#6c3cc2"}, "rank": 185, "reserved": false},
        {"tokenId": 189, "name": "Darts", "city": {"name": "Chicago", "state": "IL"}, "colors": {"color1": "#e4640d", "color2": "#ef0854"}, "rank": 186, "reserved": false},
        {"tokenId": 175, "name": "Crows", "city": {"name": "San Jose", "state": "CA"}, "colors": {"color1": "#680940", "color2": "#32ba43"}, "rank": 187, "reserved": false},
        {"tokenId": 188, "name": "Crests", "city": {"name": "Oklahoma City", "state": "OK"}, "colors": {"color1": "#314bd0", "color2": "#ce29d1"}, "rank": 188, "reserved": false},
        {"tokenId": 192, "name": "Frosts", "city": {"name": "Irving", "state": "TX"}, "colors": {"color1": "#ad1bd5", "color2": "#5ce704"}, "rank": 189, "reserved": false},
        {"tokenId": 173, "name": "Blazes", "city": {"name": "Cleveland", "state": "OH"}, "colors": {"color1": "#1d04f4", "color2": "#6e65e7"}, "rank": 190, "reserved": false},
        {"tokenId": 172, "name": "Launchers", "city": {"name": "Omaha", "state": "NE"}, "colors": {"color1": "#3ff706", "color2": "#f02167"}, "rank": 191, "reserved": false},
        {"tokenId": 184, "name": "Chargers", "city": {"name": "Boston", "state": "MA"}, "colors": {"color1": "#6f1c52", "color2": "#30ba86"}, "rank": 192, "reserved": false},
        {"tokenId": 169, "name": "Radiances", "city": {"name": "Anchorage", "state": "AK"}, "colors": {"color1": "#fa098a", "color2": "#eb2d5c"}, "rank": 193, "reserved": false},
        {"tokenId": 182, "name": "Brambles", "city": {"name": "St Louis", "state": "MO"}, "colors": {"color1": "#4eaa1a", "color2": "#d384e1"}, "rank": 194, "reserved": false},
        {"tokenId": 196, "name": "Bolts", "city": {"name": "Anchorage", "state": "AK"}, "colors": {"color1": "#24db5a", "color2": "#8b1663"}, "rank": 195, "reserved": false},
        {"tokenId": 178, "name": "Tanners", "city": {"name": "Oklahoma City", "state": "OK"}, "colors": {"color1": "#89be16", "color2": "#f3bd17"}, "rank": 196, "reserved": false},
        {"tokenId": 201, "name": "Torches", "city": {"name": "Austin", "state": "TX"}, "colors": {"color1": "#1d04f4", "color2": "#6e65e7"}, "rank": 197, "reserved": false},
        {"tokenId": 197, "name": "Tanners", "city": {"name": "Jacksonville", "state": "FL"}, "colors": {"color1": "#fa098a", "color2": "#eb2d5c"}, "rank": 198, "reserved": false},
        {"tokenId": 209, "name": "Jets", "city": {"name": "Seattle", "state": "WA"}, "colors": {"color1": "#f75fc9", "color2": "#0f4457"}, "rank": 199, "reserved": false},
        {"tokenId": 204, "name": "Crows", "city": {"name": "Durham", "state": "NC"}, "colors": {"color1": "#16b00f", "color2": "#392a44"}, "rank": 200, "reserved": false},
        {"tokenId": 203, "name": "Sundogs", "city": {"name": "Irving", "state": "TX"}, "colors": {"color1": "#680940", "color2": "#32ba43"}, "rank": 201, "reserved": false},
        {"tokenId": 221, "name": "Grinders", "city": {"name": "Raleigh", "state": "NC"}, "colors": {"color1": "#526859", "color2": "#369fd7"}, "rank": 202, "reserved": false},
        {"tokenId": 223, "name": "Maelstroms", "city": {"name": "Irving", "state": "TX"}, "colors": {"color1": "#74c543", "color2": "#3f90de"}, "rank": 203, "reserved": false},
        {"tokenId": 198, "name": "Streaks", "city": {"name": "Chula Vista", "state": "CA"}, "colors": {"color1": "#9fe5bf", "color2": "#e634a4"}, "rank": 204, "reserved": false},
        {"tokenId": 217, "name": "Rivals", "city": {"name": "Omaha", "state": "NE"}, "colors": {"color1": "#e4640d", "color2": "#ef0854"}, "rank": 205, "reserved": false},
        {"tokenId": 210, "name": "Fellers", "city": {"name": "Las Vegas", "state": "NV"}, "colors": {"color1": "#4eaa1a", "color2": "#d384e1"}, "rank": 206, "reserved": false},
        {"tokenId": 205, "name": "Bears", "city": {"name": "Miami", "state": "FL"}, "colors": {"color1": "#dabbf3", "color2": "#f1b94c"}, "rank": 207, "reserved": false},
        {"tokenId": 206, "name": "Rustlers", "city": {"name": "San Diego", "state": "CA"}, "colors": {"color1": "#89be16", "color2": "#f3bd17"}, "rank": 208, "reserved": false},
        {"tokenId": 215, "name": "Stingers", "city": {"name": "Laredo", "state": "TX"}, "colors": {"color1": "#5bd02c", "color2": "#7a7f3b"}, "rank": 209, "reserved": false},
        {"tokenId": 218, "name": "Blitzs", "city": {"name": "Miami", "state": "FL"}, "colors": {"color1": "#ca377c", "color2": "#b900a8"}, "rank": 210, "reserved": false},
        {"tokenId": 219, "name": "Eclipses", "city": {"name": "Jersey City", "state": "NJ"}, "colors": {"color1": "#62a4fc", "color2": "#ca1759"}, "rank": 211, "reserved": false},
        {"tokenId": 202, "name": "Auroras", "city": {"name": "Louisville", "state": "KY"}, "colors": {"color1": "#819647", "color2": "#6c3cc2"}, "rank": 212, "reserved": false},
        {"tokenId": 213, "name": "Owls", "city": {"name": "Jacksonville", "state": "FL"}, "colors": {"color1": "#984ccb", "color2": "#a38260"}, "rank": 213, "reserved": false},
        {"tokenId": 220, "name": "Sonics", "city": {"name": "St Louis", "state": "MO"}, "colors": {"color1": "#ad1bd5", "color2": "#5ce704"}, "rank": 214, "reserved": false},
        {"tokenId": 212, "name": "Jacks", "city": {"name": "Dallas", "state": "TX"}, "colors": {"color1": "#6f1c52", "color2": "#30ba86"}, "rank": 215, "reserved": false},
        {"tokenId": 216, "name": "Cranes", "city": {"name": "Scottsdale", "state": "AZ"}, "colors": {"color1": "#314bd0", "color2": "#ce29d1"}, "rank": 216, "reserved": false},
        {"tokenId": 222, "name": "Stockmen", "city": {"name": "Detroit", "state": "MI"}, "colors": {"color1": "#16c9a6", "color2": "#d684e8"}, "rank": 217, "reserved": false},
        {"tokenId": 207, "name": "Rumbles", "city": {"name": "Gilbert", "state": "AZ"}, "colors": {"color1": "#5b679e", "color2": "#b335da"}, "rank": 218, "reserved": false},
        {"tokenId": 200, "name": "Quakes", "city": {"name": "Omaha", "state": "NE"}, "colors": {"color1": "#3ff706", "color2": "#f02167"}, "rank": 219, "reserved": false},
        {"tokenId": 214, "name": "Eclipses", "city": {"name": "Irvine", "state": "CA"}, "colors": {"color1": "#b6ea5c", "color2": "#644b30"}, "rank": 220, "reserved": false},
        {"tokenId": 208, "name": "Bucks", "city": {"name": "St Louis", "state": "MO"}, "colors": {"color1": "#7ea8a1", "color2": "#e9f191"}, "rank": 221, "reserved": false},
        {"tokenId": 199, "name": "Stockmen", "city": {"name": "Portland", "state": "OR"}, "colors": {"color1": "#70b711", "color2": "#711e12"}, "rank": 222, "reserved": false},
        {"tokenId": 211, "name": "Monsoons", "city": {"name": "Nashville", "state": "TN"}, "colors": {"color1": "#f5a9b7", "color2": "#c3a1ee"}, "rank": 223, "reserved": false},
        {"tokenId": 224, "name": "Moose", "city": {"name": "Jacksonville", "state": "FL"}, "colors": {"color1": "#24db5a", "color2": "#8b1663"}, "rank": 224, "reserved": false},
        {"tokenId": 249, "name": "Rushes", "city": {"name": "Boise", "state": "ID"}, "colors": {"color1": "#526859", "color2": "#369fd7"}, "rank": 225, "reserved": false},
        {"tokenId": 226, "name": "Weavers", "city": {"name": "Boise", "state": "ID"}, "colors": {"color1": "#9fe5bf", "color2": "#e634a4"}, "rank": 226, "reserved": false},
        {"tokenId": 238, "name": "Rams", "city": {"name": "Chesapeake", "state": "VA"}, "colors": {"color1": "#4eaa1a", "color2": "#d384e1"}, "rank": 227, "reserved": false},
        {"tokenId": 250, "name": "Eagles", "city": {"name": "Seattle", "state": "WA"}, "colors": {"color1": "#16c9a6", "color2": "#d684e8"}, "rank": 228, "reserved": false},
        {"tokenId": 228, "name": "Rushers", "city": {"name": "Orlando", "state": "FL"}, "colors": {"color1": "#3ff706", "color2": "#f02167"}, "rank": 229, "reserved": false},
        {"tokenId": 243, "name": "Shocks", "city": {"name": "Lincoln", "state": "NE"}, "colors": {"color1": "#5bd02c", "color2": "#7a7f3b"}, "rank": 230, "reserved": false},
        {"tokenId": 227, "name": "Echoes", "city": {"name": "Orlando", "state": "FL"}, "colors": {"color1": "#70b711", "color2": "#711e12"}, "rank": 231, "reserved": false},
        {"tokenId": 244, "name": "Mirages", "city": {"name": "Philadelphia", "state": "PA"}, "colors": {"color1": "#314bd0", "color2": "#ce29d1"}, "rank": 232, "reserved": false},
        {"tokenId": 239, "name": "Herons", "city": {"name": "Raleigh", "state": "NC"}, "colors": {"color1": "#f5a9b7", "color2": "#c3a1ee"}, "rank": 233, "reserved": false},
        {"tokenId": 231, "name": "Volts", "city": {"name": "Austin", "state": "TX"}, "colors": {"color1": "#680940", "color2": "#32ba43"}, "rank": 234, "reserved": false},
        {"tokenId": 237, "name": "Pulses", "city": {"name": "Cincinnati", "state": "OH"}, "colors": {"color1": "#f75fc9", "color2": "#0f4457"}, "rank": 235, "reserved": false},
        {"tokenId": 252, "name": "Roamers", "city": {"name": "Lexington", "state": "KY"}, "colors": {"color1": "#24db5a", "color2": "#8b1663"}, "rank": 236, "reserved": false},
        {"tokenId": 236, "name": "Cascades", "city": {"name": "Greensboro", "state": "NC"}, "colors": {"color1": "#7ea8a1", "color2": "#e9f191"}, "rank": 237, "reserved": false},
        {"tokenId": 234, "name": "Ripples", "city": {"name": "Durham", "state": "NC"}, "colors": {"color1": "#89be16", "color2": "#f3bd17"}, "rank": 238, "reserved": false},
        {"tokenId": 241, "name": "Stormers", "city": {"name": "Irvine", "state": "CA"}, "colors": {"color1": "#984ccb", "color2": "#a38260"}, "rank": 239, "reserved": false},
        {"tokenId": 233, "name": "Infernos", "city": {"name": "Columbus", "state": "OH"}, "colors": {"color1": "#dabbf3", "color2": "#f1b94c"}, "rank": 240, "reserved": false},
        {"tokenId": 245, "name": "Sonics", "city": {"name": "Dallas", "state": "TX"}, "colors": {"color1": "#e4640d", "color2": "#ef0854"}, "rank": 241, "reserved": false},
        {"tokenId": 240, "name": "Cinders", "city": {"name": "Toledo", "state": "OH"}, "colors": {"color1": "#6f1c52", "color2": "#30ba86"}, "rank": 242, "reserved": false},
        {"tokenId": 229, "name": "Nova", "city": {"name": "Glendale", "state": "AZ"}, "colors": {"color1": "#1d04f4", "color2": "#6e65e7"}, "rank": 243, "reserved": false},
        {"tokenId": 251, "name": "Wayfarers", "city": {"name": "Spokane", "state": "WA"}, "colors": {"color1": "#74c543", "color2": "#3f90de"}, "rank": 244, "reserved": false},
        {"tokenId": 247, "name": "Frosts", "city": {"name": "Cleveland", "state": "OH"}, "colors": {"color1": "#62a4fc", "color2": "#ca1759"}, "rank": 245, "reserved": false},
        {"tokenId": 232, "name": "Grinds", "city": {"name": "Glendale", "state": "AZ"}, "colors": {"color1": "#16b00f", "color2": "#392a44"}, "rank": 246, "reserved": false},
        {"tokenId": 246, "name": "Loggers", "city": {"name": "Irving", "state": "TX"}, "colors": {"color1": "#ca377c", "color2": "#b900a8"}, "rank": 247, "reserved": false},
        {"tokenId": 242, "name": "Ridgebacks", "city": {"name": "Irving", "state": "TX"}, "colors": {"color1": "#b6ea5c", "color2": "#644b30"}, "rank": 248, "reserved": false},
        {"tokenId": 235, "name": "Hawks", "city": {"name": "Pittsburgh", "state": "PA"}, "colors": {"color1": "#5b679e", "color2": "#b335da"}, "rank": 249, "reserved": false},
        {"tokenId": 225, "name": "Hornets", "city": {"name": "Boston", "state": "MA"}, "colors": {"color1": "#fa098a", "color2": "#eb2d5c"}, "rank": 250, "reserved": false},
        {"tokenId": 248, "name": "Spurs", "city": {"name": "Phoenix", "state": "AZ"}, "colors": {"color1": "#ad1bd5", "color2": "#5ce704"}, "rank": 251, "reserved": false},
        {"tokenId": 230, "name": "Thunders", "city": {"name": "Lubbock", "state": "TX"}, "colors": {"color1": "#819647", "color2": "#6c3cc2"}, "rank": 252, "reserved": false},
        {"tokenId": 277, "name": "Ripples", "city": {"name": "Raleigh", "state": "NC"}, "colors": {"color1": "#526859", "color2": "#369fd7"}, "rank": 253, "reserved": false},
        {"tokenId": 261, "name": "Drifts", "city": {"name": "Winston Salem", "state": "NC"}, "colors": {"color1": "#dabbf3", "color2": "#f1b94c"}, "rank": 254, "reserved": false},
        {"tokenId": 280, "name": "Mavericks", "city": {"name": "Cincinnati", "state": "OH"}, "colors": {"color1": "#24db5a", "color2": "#8b1663"}, "rank": 255, "reserved": false},
        {"tokenId": 274, "name": "Bullets", "city": {"name": "New Orleans", "state": "LA"}, "colors": {"color1": "#ca377c", "color2": "#b900a8"}, "rank": 256, "reserved": false},
        {"tokenId": 267, "name": "Cinders", "city": {"name": "Las Vegas", "state": "NV"}, "colors": {"color1": "#f5a9b7", "color2": "#c3a1ee"}, "rank": 257, "reserved": false},
        {"tokenId": 257, "name": "Forges", "city": {"name": "Mesa", "state": "AZ"}, "colors": {"color1": "#1d04f4", "color2": "#6e65e7"}, "rank": 258, "reserved": false},
        {"tokenId": 265, "name": "Mirages", "city": {"name": "Durham", "state": "NC"}, "colors": {"color1": "#f75fc9", "color2": "#0f4457"}, "rank": 259, "reserved": false},
        {"tokenId": 276, "name": "Borealis", "city": {"name": "Charlotte", "state": "NC"}, "colors": {"color1": "#ad1bd5", "color2": "#5ce704"}, "rank": 260, "reserved": false},
        {"tokenId": 270, "name": "Hounds", "city": {"name": "Jersey City", "state": "NJ"}, "colors": {"color1": "#b6ea5c", "color2": "#644b30"}, "rank": 261, "reserved": false},
        {"tokenId": 272, "name": "Thrusts", "city": {"name": "Denver", "state": "CO"}, "colors": {"color1": "#314bd0", "color2": "#ce29d1"}, "rank": 262, "reserved": false},
        {"tokenId": 275, "name": "Ferns", "city": {"name": "Long Beach", "state": "CA"}, "colors": {"color1": "#62a4fc", "color2": "#ca1759"}, "rank": 263, "reserved": false},
        {"tokenId": 256, "name": "Waves", "city": {"name": "Lincoln", "state": "NE"}, "colors": {"color1": "#3ff706", "color2": "#f02167"}, "rank": 264, "reserved": false},
        {"tokenId": 271, "name": "Wildfires", "city": {"name": "Denver", "state": "CO"}, "colors": {"color1": "#5bd02c", "color2": "#7a7f3b"}, "rank": 265, "reserved": false},
        {"tokenId": 266, "name": "Thrashers", "city": {"name": "Chesapeake", "state": "VA"}, "colors": {"color1": "#4eaa1a", "color2": "#d384e1"}, "rank": 266, "reserved": false},
        {"tokenId": 279, "name": "Welders", "city": {"name": "Washington", "state": "DC"}, "colors": {"color1": "#74c543", "color2": "#3f90de"}, "rank": 267, "reserved": false},
        {"tokenId": 254, "name": "Dunes", "city": {"name": "Boise", "state": "ID"}, "colors": {"color1": "#9fe5bf", "color2": "#e634a4"}, "rank": 268, "reserved": false},
        {"tokenId": 258, "name": "Flares", "city": {"name": "Detroit", "state": "MI"}, "colors": {"color1": "#819647", "color2": "#6c3cc2"}, "rank": 269, "reserved": false},
        {"tokenId": 273, "name": "Pavers", "city": {"name": "Gilbert", "state": "AZ"}, "colors": {"color1": "#e4640d", "color2": "#ef0854"}, "rank": 270, "reserved": false},
        {"tokenId": 264, "name": "Tinkers", "city": {"name": "Denver", "state": "CO"}, "colors": {"color1": "#7ea8a1", "color2": "#e9f191"}, "rank": 271, "reserved": false},
        {"tokenId": 263, "name": "Bolts", "city": {"name": "Arlington", "state": "TX"}, "colors": {"color1": "#5b679e", "color2": "#b335da"}, "rank": 272, "reserved": false},
        {"tokenId": 253, "name": "Hammers", "city": {"name": "Memphis", "state": "TN"}, "colors": {"color1": "#fa098a", "color2": "#eb2d5c"}, "rank": 273, "reserved": false},
        {"tokenId": 278, "name": "Flames", "city": {"name": "Pittsburgh", "state": "PA"}, "colors": {"color1": "#16c9a6", "color2": "#d684e8"}, "rank": 274, "reserved": false},
        {"tokenId": 259, "name": "Ridges", "city": {"name": "Anaheim", "state": "CA"}, "colors": {"color1": "#680940", "color2": "#32ba43"}, "rank": 275, "reserved": false},
        {"tokenId": 262, "name": "Rivals", "city": {"name": "El Paso", "state": "TX"}, "colors": {"color1": "#89be16", "color2": "#f3bd17"}, "rank": 276, "reserved": false},
        {"tokenId": 255, "name": "Hustles", "city": {"name": "Lexington", "state": "KY"}, "colors": {"color1": "#70b711", "color2": "#711e12"}, "rank": 277, "reserved": false},
        {"tokenId": 268, "name": "Loggers", "city": {"name": "Austin", "state": "TX"}, "colors": {"color1": "#6f1c52", "color2": "#30ba86"}, "rank": 278, "reserved": false},
        {"tokenId": 260, "name": "Bolts", "city": {"name": "Houston", "state": "TX"}, "colors": {"color1": "#16b00f", "color2": "#392a44"}, "rank": 279, "reserved": false},
        {"tokenId": 269, "name": "Ironworks", "city": {"name": "St Louis", "state": "MO"}, "colors": {"color1": "#984ccb", "color2": "#a38260"}, "rank": 280, "reserved": false}
    ]
}

// Do not register the long-running suite during normal unit test runs.
if (process.env.RUN_LONG_SIMULATION == "1") describe("Ten-year simulation", function () {

    this.timeout(0)

    const years = getPositiveInteger("EBL_SIM_YEARS", 10)
    const leagueCount = getPositiveInteger("EBL_SIM_LEAGUES", 10)
    const teamsPerLeague = getPositiveInteger("EBL_SIM_TEAMS_PER_LEAGUE", 28)
    const progressEvery = getPositiveInteger("EBL_SIM_PROGRESS_EVERY", 7)
    const logTransactions = process.env.EBL_SIM_LOG_TRANSACTIONS == "1"
    const profileEnabled = process.env.EBL_SIM_PROFILE == "1"
    const terminal = console
    const logPath = resolve(process.env.EBL_SIM_LOG_FILE || `test/results/ten-year-simulation-${new Date(new Date().toUTCString()).toISOString().replace(/[:.]/g, "-")}.log`)

    const databasePath = `${logPath}.sqlite`

    let logFd:number | undefined
    let logOutput:Writable | undefined
    let logError:Error | undefined

    let schemaService:SchemaService
    let ladderService:LadderService
    let scheduleService:ScheduleService
    let universeService:UniverseService
    let gameService:GameService
    let seasonService:SeasonService
    let leagueService:LeagueService
    let teamService:TeamService
    let teamLeagueSeasonService:TeamLeagueSeasonService
    let playerLeagueSeasonService:PlayerLeagueSeasonService
    let playerService:PlayerService
    let teamMarketOfferService:TeamMarketOfferService
    let offchainEventService:OffchainEventService

    let universe:Universe
    let leagues:League[]
    let teamIds:string[]
    let completedYears = 0
    let simulationDays = 0
    let expectedGamesPerTeam:number
    let currentDate:Date
    let activity = new Map<string, TeamActivity>()
    let openingBalances = new Map<string, OpeningBalance>()
    let summaries:SeasonSummary[] = []
    let recentTransactions:string[] = []
    let profileStats = new Map<string, {calls:number, totalMs:number, selfMs:number}>()
    let profileFrames:number[] = []
    let historicalGameSamples = new Map<string, string[]>()
    let seasonGamePayload = { count: 0, bytes: 0 }
    let totalGamePayload = { count: 0, bytes: 0 }
    let productionRunnerMs = 0
    let historicalReplayMs = 0
    let historicalReplayCount = 0

    before(() => {

        rmSync("test/results", { recursive: true, force: true })
        mkdirSync("test/results", { recursive: true })

        mkdirSync(dirname(logPath), { recursive: true })
        const fd = openSync(logPath, "wx")
        logFd = fd

        // The simulation is synchronous. Write immediately instead of buffering
        // an entire season of output until the event loop can run.
        logOutput = new Writable({
            write(chunk, _encoding, callback) {
                if (!logError) {
                    try {
                        writeFileSync(fd, chunk)
                    } catch (error) {
                        logError = error as Error
                        terminal.error("Unable to write simulation log:", error)
                    }
                }
                callback()
            }
        })

        globalThis.console = new Console({
            stdout: logOutput,
            stderr: logOutput,
            colorMode: false
        })

        terminal.log(`Simulation log: ${logPath}`)

    })

    before(async () => {

        // Reserve a new database file so an earlier simulation cannot be overwritten.
        closeSync(openSync(databasePath, "wx"))
        terminal.log(`Simulation database: ${databasePath}`)

        let container = getContainer({ databasePath: databasePath })

        schemaService = container.get(SchemaService)
        await schemaService.load()

        ladderService = container.get(LadderService)
        scheduleService = container.get(ScheduleService)
        universeService = container.get(UniverseService)
        gameService = ladderService["gameService"]
        seasonService = container.get(SeasonService)
        leagueService = container.get(LeagueService)
        teamService = container.get(TeamService)
        teamLeagueSeasonService = container.get(TeamLeagueSeasonService)
        playerLeagueSeasonService = container.get(PlayerLeagueSeasonService)
        playerService = container.get(PlayerService)
        teamMarketOfferService = container.get(TeamMarketOfferService)
        offchainEventService = container.get(OffchainEventService)

        assert.ok(teamsPerLeague >= 6 && teamsPerLeague % 2 == 0, "Use at least six teams per league, with an even number of teams.")
        assert.ok(leagueCount * teamsPerLeague <= PRESET_LEAGUE.teams.length, "The requested league structure exceeds the 280 preset teams.")

        expectedGamesPerTeam = scheduleService.getScheduleLength(teamsPerLeague)

        // A historical starting date lets the production runner advance without waiting for the real-world clock.
        const startDate = new Date("2000-01-01T12:00:00.000Z")
        const endDate = new Date(startDate)
        endDate.setUTCDate(endDate.getUTCDate() + expectedGamesPerTeam - 1)

        universe = universeService.put({
            _id: uuidv4(),
            name: "Long Simulation Test",
            symbol: "EBLD",
            currentDate: startDate.toISOString(),
            adminAddress: "test-admin",
            minterAddress: "test-minter",
            diamondAddress: "test-diamonds",
            ipfsCid: null,
            descriptionMarkdown: null,
            coverImageId: null,
            dateCreated: null,
            lastUpdated: null
        })

        currentDate = startDate

        console.log("==================================================")
        console.log("TEN-YEAR BASEBALL SIMULATION")
        console.log(`Seasons: ${years}`)
        console.log(`Leagues: ${leagueCount}, teams per league: ${teamsPerLeague}`)
        console.log(`Games per team per season: ${expectedGamesPerTeam}`)
        console.log(`Total scheduled games: ${years * leagueCount * teamsPerLeague * expectedGamesPerTeam / 2}`)
        console.log("==================================================")

        let season = seasonService.put({
            _id: uuidv4(),
            startDate: startDate.toISOString(),
            endDate: endDate.toISOString(),
            isInitialized: false,
            isComplete: false,
            promotionRelegationLog: null,
            lastUpdated: null,
            dateCreated: null
        })

        // Use the supplied franchises and the production preset-league loader.
        // Teams are grouped by their original rank to form the promotion/relegation ladder.
        universeService.setupCities()

        let rankedTeams = [...PRESET_LEAGUE.teams].sort((a, b) => a.rank - b.rank)
        let leagueNames = [
            PRESET_LEAGUE.league.name,
            "The Second League",
            "The Third League",
            "The Fourth League",
            "The Fifth League",
            "The Sixth League",
            "The Seventh League",
            "The Eighth League",
            "The Ninth League",
            "The Tenth League"
        ]

        let presetLeagues = Array.from({ length: leagueCount }, (_, index) => ({
            league: {
                name: leagueNames[index] ?? `League ${index + 1}`,
                rank: index + 1
            },
            teams: rankedTeams.slice(index * teamsPerLeague, (index + 1) * teamsPerLeague)
        }))

        console.log("Loading preset leagues:")
        console.table(presetLeagues.map(info => ({
            rank: info.league.rank,
            name: info.league.name,
            teams: info.teams.length
        })))

        universeService.loadPresetLeagues(universe, season, presetLeagues, {})

        console.log("Generating initial free-agent pool...")
        ladderService.generatePlayerPool(season)

        season.isInitialized = true
        season = seasonService.put(season)

        leagues = leagueService.listByRankAsc()
        teamIds = teamLeagueSeasonService.listBySeason(season).map(tls => tls.teamId)

        assert.equal(leagues.length, leagueCount)
        assert.equal(teamIds.length, leagueCount * teamsPerLeague)
        assert.equal(new Set(teamIds).size, teamIds.length)

        for (let teamId of teamIds) {
            assert.equal(teamService.get(teamId)!.userId, null, "Every team in this simulation must be AI-managed.")
        }

        // Observe both the AI and rollover transaction-service instances, even if the container uses transient bindings.
        let aiTransactions = ladderService["aiTeamService"]["teamTransactionService"]
        let rolloverTransactions = ladderService["teamTransactionService"]

        for (let transactions of new Set([aiTransactions, rolloverTransactions])) {
            observeTransactions(transactions)
        }

        let shouldStartDay = ladderService["shouldStartDay"].bind(ladderService)

        ladderService["shouldStartDay"] = currentUniverse => {

            // Do not run management for season 11 after the tenth rollover.
            return completedYears < years && shouldStartDay(currentUniverse)

        }

        let finishSeason = ladderService.finishSeason.bind(ladderService)

        ladderService.finishSeason = (endingSeason, currentLeagues) => {

            let previousPlayers = playerLeagueSeasonService.getMostRecentBySeason(endingSeason)
            let previousTeams = teamLeagueSeasonService.listBySeason(endingSeason)
            let previousMarket = sumActivity()

            finishSeason(endingSeason, currentLeagues)

            let nextSeason = seasonService.getMostRecent()
            assert.ok(nextSeason && nextSeason._id != endingSeason._id && nextSeason.isInitialized, "Season rollover did not create an initialized season.")

            let nextPlayers = playerLeagueSeasonService.getMostRecentBySeason(nextSeason)

            completedYears++

            reportSeason(endingSeason, previousTeams, previousPlayers, nextPlayers)
            reportRollover(endingSeason, previousPlayers, nextSeason, nextPlayers, previousMarket)

            activity.clear()
            recordOpeningBalances()

        }

        // Keep the game reconstruction inputs for failure diagnostics.
        const simulationRecords = new WeakMap<SimGame, { game:Game, plss?:PlayerLeagueSeason[], season?:Season }>()
        const originalCreateSimulation = gameService.createSimulation.bind(gameService)
        gameService.createSimulation = (game, plss, season) => {
            const simulation = originalCreateSimulation(game, plss, season)
            simulationRecords.set(simulation, { game: game, plss: plss, season: season })
            return simulation
        }

        const originalIncrementGame = gameService.incrementGame.bind(gameService)
        gameService.incrementGame = (simulation, completeGame, rng) => {
            const input = simulationRecords.get(simulation)
            const record = input?.game
            try {
                return originalIncrementGame(simulation, completeGame, rng)
            } catch (error) {
                const failurePath = `${logPath}.failed-game.json`
                const failedState = structuredClone(simulation)
                const describeError = (value:unknown) => value instanceof Error ? { message: value.message, stack: value.stack } : { message: String(value) }
                const report = {
                    day: simulationDays,
                    date: currentDate.toISOString(),
                    seed: record?.seed,
                    record: record,
                    startingState: undefined as SimGame | undefined,
                    failedState: failedState,
                    error: describeError(error),
                    replay: undefined as unknown
                }
                // Save first, even if the diagnostic replay itself fails.
                const save = () => writeFileSync(failurePath, JSON.stringify(report, (_key, value) => typeof value == "bigint" ? value.toString() : value, 2))
                try {
                    save()
                    if (record?.seed != null) {
                        let replay:SimGame | undefined
                        try {
                            // Reconstruct only on failure rather than cloning every simulated game.
                            replay = originalCreateSimulation(record, input.plss, input.season)
                            report.startingState = structuredClone(replay)
                            originalIncrementGame(replay, completeGame, gameService["seedService"].getRNG(record.seed))
                            report.replay = { completed: true, score: replay.score, playIndex: replay.playIndex }
                        } catch (replayError) {
                            report.replay = { completed: false, error: describeError(replayError), playIndex: replay?.playIndex, state: replay }
                        }
                        save()
                    }
                    terminal.log(`Failing game captured: ${failurePath}`)
                } catch (diagnosticError) {
                    terminal.error("Unable to capture failing game:", diagnosticError)
                }
                throw error
            }
        }

        if (profileEnabled) installProfiler()

        recordOpeningBalances()

        console.log("Starting conditions:")
        printProgress(season, true)

    })

    it("should complete ten seasons using the actual ladder and AI management logic", () => {

        const startTime = Date.now()
        let maxDays = years * expectedGamesPerTeam + years

        try {

            while (completedYears < years) {

                if (logError) throw logError

                let current = universeService.get(universe._id)
                assert.ok(current?.currentDate, "The universe has no simulation date.")

                currentDate = new Date(current.currentDate)

                let season = seasonService.getByDate(currentDate)
                assert.ok(season?.isInitialized, `No initialized season for ${currentDate.toISOString()}.`)

                simulationDays++
                assert.ok(simulationDays <= maxDays, "The simulation exceeded its expected number of days.")

                if (simulationDays % progressEvery == 0) {
                    printProgress(season)
                }

                if (profileEnabled) profileStats.clear()

                let runnerProfilePrinted = false

                try {
                    const yearsBeforeRunner = completedYears
                    const runnerStart = performance.now()
                    let result = ladderService.runGameRunner(universe._id)
                    productionRunnerMs += performance.now() - runnerStart

                    if (profileEnabled) {
                        printProfile("DAILY TOTAL")
                        runnerProfilePrinted = true
                    }

                    assert.equal(result.allGameIds.length, leagueCount * teamsPerLeague / 2, "The production runner must complete every scheduled game for the day.")
                    assert.equal(new Set(result.allGameIds).size, result.allGameIds.length, "A game was processed more than once.")
                    recordGameStorage(result.allGameIds)

                    if (simulationDays == 1 && result.allGameIds.length > 0) {
                        verifyHistoricalGame(result.allGameIds[0])
                    }

                    if (completedYears > yearsBeforeRunner) {
                        assert.equal(completedYears, yearsBeforeRunner + 1)

                        // Run historical verification after the production transaction commits.
                        sampleCompletedSeason(season)
                        reportGameStorage(season)
                    }
                } finally {
                    if (profileEnabled && !runnerProfilePrinted) printProfile("DAILY TOTAL")
                    printMemoryUsage()
                }

                let updated = universeService.get(universe._id)

                if (completedYears < years) {
                    assert.ok(updated?.currentDate && updated.currentDate.slice(0, 10) != current.currentDate.slice(0, 10), `Simulation did not advance on ${currentDate.toISOString()}.`)
                }

            }

            if (logError) throw logError

            assert.equal(completedYears, years)
            assert.equal(summaries.length, years)
            assert.equal(historicalGameSamples.size, years)

            // Check the older seasons again with the final player ratings, ages,
            // rosters and league assignments rather than only at their rollover.
            for (const [seasonId, ids] of historicalGameSamples) {
                console.log(`FINAL HISTORICAL REPLAY | season ${seasonId} | ${ids.length} games`)
                for (const id of ids) verifyHistoricalGame(id)
            }

        } catch (error) {

            let failure = `SIMULATION FAILED: year ${completedYears + 1}, day ${simulationDays}, date ${currentDate.toISOString()}`
            console.error(failure)
            console.error(error)
            terminal.error(`${failure} | Log: ${logPath}`)
            console.error("Recent market activity:")
            console.error(recentTransactions.join("\n"))

            // Diagnostics must not conceal the original failure.
            try {
                let season = seasonService.getByDate(currentDate)
                if (season) printProgress(season, true)
            } catch (diagnosticError) {
                console.error("Unable to print failure diagnostics:", diagnosticError)
            }

            throw error

        } finally {

            let elapsed = `Elapsed real time: ${((Date.now() - startTime) / 1000).toFixed(1)} seconds`
            console.log(elapsed)
            terminal.log(elapsed)
            printHistory()
            printGameStorageTotals()

        }

    })

    function profileMethods(target:object, prefix:string, methods:string[]): void {

        let instance = target as Record<string, any>

        for (let method of methods) {

            let original = instance[method]
            if (typeof original != "function") {
                console.warn(`Profiling method unavailable: ${prefix}.${method}`)
                continue
            }
            let label = `${prefix}.${method}`

            instance[method] = function (this:any, ...args:any[]) {

                let start = performance.now()
                profileFrames.push(0)

                try {
                    return original.apply(this, args)
                } finally {
                    let elapsed = performance.now() - start
                    let nested = profileFrames.pop() ?? 0
                    let parent = profileFrames.length - 1
                    if (parent >= 0) profileFrames[parent] += elapsed

                    let stat = profileStats.get(label) ?? { calls: 0, totalMs: 0, selfMs: 0 }
                    stat.calls++
                    stat.totalMs += elapsed
                    stat.selfMs += Math.max(0, elapsed - nested)
                    profileStats.set(label, stat)

                    // Show the game-processing breakdown before the next day's AI work starts.
                    if (label == "LadderService.simulateDay") printProfile("AFTER GAMES")
                }

            }

        }

    }

    function installProfiler(): void {

        // Profile the actual instances used by the ladder, not separate container instances.
        profileMethods(ladderService, "LadderService", ["runGameRunner", "simulateDay", "startDailyGame", "startScheduledGame", "getTeamBundle", "finishGame", "finishSeasonGame", "mergeGameStats", "updateDailyRecords", "queueEvent", "finishSeason", "startDay"])
        profileMethods(ladderService["gameService"], "GameService", ["simulateGame", "createSimulation", "getStartGameCommand", "buildHistoricalPlayer", "incrementGame", "put", "putAll", "getByIds", "getUnfinishedByDateAndLeagueIds"])
        profileMethods(ladderService["simSharedService"], "SimSharedService", ["startGame", "finishGame", "generateWPA"])
        profileMethods(ladderService["teamService"], "TeamService", ["get", "getByIds", "put", "putAll", "updateSeasonRecord"])
        profileMethods(ladderService["playerService"], "PlayerService", ["getByIds", "get", "updateGameFields", "updateHittingPitchingRatings"])
        profileMethods(ladderService["playerLeagueSeasonService"], "PlayerLeagueSeasonService", ["getByTeamsSeasonAtDate", "getRatingsForSeasonDay", "getMostRecentByTeamsSeason", "getMostRecentByTeamSeason", "getMostRecentByPlayersTeamSeason", "getMostRecentBySeason", "getMostRecentByPlayerSeason", "getFreeAgentsBySeason", "updateGameFields", "put"])
        const gamePlayerSeasons = gameService["playerLeagueSeasonService"]
        if (gamePlayerSeasons != ladderService["playerLeagueSeasonService"]) profileMethods(gamePlayerSeasons, "Game.PlayerLeagueSeasonService", ["getByTeamsSeasonAtDate", "getRatingsForSeasonDay"])
        profileMethods(ladderService["teamLeagueSeasonService"], "TeamLeagueSeasonService", ["listBySeason", "getByTeamSeason", "put", "putAll"])
        profileMethods(ladderService["offchainEventService"], "OffchainEventService", ["createAll", "buildTeamMintEvent", "buildTeamBurnEventWithSource", "getBalanceForTeamId", "createTeamMintEvent", "createTeamBurnEventWithSource"])
        profileMethods(ladderService["financeService"], "FinanceService", ["calculateGameFinances", "calculateProjectedPayroll", "setFinancialProjections"])
        profileMethods(ladderService["notificationsRepository"], "NotificationRepository", ["create", "createAll"])

        let ai = ladderService["aiTeamService"]
        profileMethods(ai, "AITeamService", ["runDailyManagement", "processIncomingOffers", "manageTeam", "generateTradeOffers", "manageFinances", "fillRosterVacancies", "updateTradeStrategies", "processReleaseCandidates"])

        // These may be different instances if Inversify uses transient bindings.
        let aiPlayers = ai["playerService"]
        let aiPlayerSeasons = ai["playerLeagueSeasonService"]
        let aiTeamSeasons = ai["teamLeagueSeasonService"]
        if (aiPlayers != ladderService["playerService"]) profileMethods(aiPlayers, "AI.PlayerService", ["get", "getByIds"])
        if (aiPlayerSeasons != ladderService["playerLeagueSeasonService"]) profileMethods(aiPlayerSeasons, "AI.PlayerLeagueSeasonService", ["getMostRecentByTeamSeason", "getMostRecentBySeason", "getMostRecentByPlayerSeason", "getFreeAgentsBySeason", "put"])
        if (aiTeamSeasons != ladderService["teamLeagueSeasonService"]) profileMethods(aiTeamSeasons, "AI.TeamLeagueSeasonService", ["getByTeamSeason", "put"])
        if (ai["offchainEventService"] != ladderService["offchainEventService"]) profileMethods(ai["offchainEventService"], "AI.OffchainEventService", ["getBalanceForTeamId"])

    }

    function printProfile(phase:string): void {

        let rows = Array.from(profileStats.entries()).sort((a, b) => b[1].selfMs - a[1].selfMs)
        console.log(`\nPERFORMANCE: ${phase} | ${currentDate.toISOString().slice(0, 10)} | day ${simulationDays}`)
        console.table(rows.map(([method, stat]) => ({
            method: method,
            calls: stat.calls,
            totalMs: Math.round(stat.totalMs),
            selfMs: Math.round(stat.selfMs),
            avgMs: Number((stat.totalMs / stat.calls).toFixed(3))
        })))

        let major = profileStats.get(phase == "AFTER GAMES" ? "LadderService.simulateDay" : "LadderService.runGameRunner")
        if (major) terminal.log(`${phase} | day ${simulationDays} | ${(major.totalMs / 1000).toFixed(2)}s | See performance table in log`)

    }

    function printMemoryUsage(): void {

        const memory = process.memoryUsage()
        const mb = (bytes:number) => (bytes / 1048576).toFixed(2)
        const fileSize = (filePath:string) => statSync(filePath, { throwIfNoEntry: false })?.size ?? 0
        const database = schemaService.getDatabase()
        const pageCount = Number(database.pragma("page_count", { simple: true }))
        const pageSize = Number(database.pragma("page_size", { simple: true }))

        const report = `MEMORY | day ${simulationDays} | RSS ${mb(memory.rss)} MiB | heap used ${mb(memory.heapUsed)} MiB | heap total ${mb(memory.heapTotal)} MiB | external ${mb(memory.external)} MiB | database pages ${mb(pageCount * pageSize)} MiB | database file ${mb(fileSize(databasePath))} MiB | WAL ${mb(fileSize(`${databasePath}-wal`))} MiB`
        console.log(report)
        terminal.log(report)

    }

    function recordGameStorage(gameIds:string[]): void {

        // Measure the actual serialized team payloads and validate every saved game.
        const saved = schemaService.getDatabase().prepare(`
            SELECT
                COUNT(*) AS count,
                COALESCE(SUM(length(CAST(home AS BLOB)) + length(CAST(away AS BLOB))), 0) AS bytes,
                COALESCE(SUM(CASE WHEN
                    seed IS NOT NULL
                    AND isFinished = 1
                    AND json_type(home, '$.startingLineup.order') = 'array'
                    AND json_type(away, '$.startingLineup.order') = 'array'
                    AND json_array_length(home, '$.startingLineup.order') > 0
                    AND json_array_length(away, '$.startingLineup.order') > 0
                    AND json_type(home, '$.currentPitcherId') = 'text'
                    AND json_type(away, '$.currentPitcherId') = 'text'
                    AND json_type(home, '$.availablePitchers') = 'array'
                    AND json_type(away, '$.availablePitchers') = 'array'
                    AND json_type(home, '$.players') IS NULL
                    AND json_type(away, '$.players') IS NULL
                    AND json_type(home, '$.lineupIds') IS NULL
                    AND json_type(away, '$.lineupIds') IS NULL
                THEN 1 ELSE 0 END), 0) AS compactCount
            FROM game
            WHERE _id IN (SELECT value FROM json_each(?))
        `).get(JSON.stringify(gameIds)) as { count:number, bytes:number, compactCount:number }

        assert.equal(saved.count, gameIds.length, "Every processed game must be persisted.")
        assert.equal(saved.compactCount, gameIds.length, "Every completed game must have a seed, starting lineup and pitching assignments, with no full player objects.")

        seasonGamePayload.count += saved.count
        seasonGamePayload.bytes += saved.bytes
        totalGamePayload.count += saved.count
        totalGamePayload.bytes += saved.bytes

    }

    function sampleCompletedSeason(season:Season): void {

        const ids:string[] = []

        for (const league of leagues) {

            const leagueGameIds = gameService.getIdsByLeagueAndSeason(league, season)

            assert.ok(leagueGameIds.length > 0, `No completed games in league ${league._id}.`)

            // The repository returns games in chronological order.
            for (const id of new Set([
                leagueGameIds[0],
                leagueGameIds[Math.floor(leagueGameIds.length / 2)],
                leagueGameIds[leagueGameIds.length - 1]
            ])) {
                ids.push(id)
                verifyHistoricalGame(id)
            }

        }

        historicalGameSamples.set(season._id, ids)
        console.log(`HISTORICAL REPLAY | season ${season._id} | ${ids.length} games verified after rollover`)

    }

    function verifyHistoricalGame(id:string): void {

        const start = performance.now()
        const game = gameService.get(id)

        assert.ok(game?.isComplete && game.isFinished, `Game ${id} is not finished.`)

        const stored = structuredClone(game)
        const replay = gameService.replayGame(game)

        assert.deepEqual(replay.score, stored.score, `Score changed in replay of game ${id}.`)
        assert.equal(replay.winningTeamId, stored.winningTeamId, `Winning team changed in game ${id}.`)
        assert.equal(replay.losingTeamId ?? null, stored.losingTeamId ?? null, `Losing team changed in game ${id}.`)
        assert.equal(replay.winningPitcherId ?? null, stored.winningPitcherId ?? null, `Winning pitcher changed in game ${id}.`)
        assert.equal(replay.losingPitcherId ?? null, stored.losingPitcherId ?? null, `Losing pitcher changed in game ${id}.`)
        assert.deepEqual(game, stored, `Replay mutated the stored game ${id}.`)
        assert.deepEqual(gameService.get(id), stored, `Replay modified persisted game ${id}.`)

        historicalReplayCount++
        historicalReplayMs += performance.now() - start

    }

    function reportGameStorage(season:Season): void {

        assert.equal(seasonGamePayload.count, leagueCount * teamsPerLeague * expectedGamesPerTeam / 2)

        const average = seasonGamePayload.bytes / seasonGamePayload.count
        const message = `GAME STORAGE | season ${season._id} | games ${seasonGamePayload.count} | home/away JSON ${(seasonGamePayload.bytes / 1048576).toFixed(2)} MiB | average ${Math.round(average)} bytes/game`

        console.log(message)
        terminal.log(message)

        seasonGamePayload = { count: 0, bytes: 0 }

    }

    function printGameStorageTotals(): void {

        const average = totalGamePayload.count ? totalGamePayload.bytes / totalGamePayload.count : 0
        const gamesPerSecond = productionRunnerMs ? totalGamePayload.count / (productionRunnerMs / 1000) : 0

        const messages = [
            `GAME STORAGE TOTAL | games ${totalGamePayload.count} | home/away JSON ${(totalGamePayload.bytes / 1048576).toFixed(2)} MiB | average ${Math.round(average)} bytes/game`,
            `PRODUCTION RUNNER | ${(productionRunnerMs / 1000).toFixed(2)} seconds | ${gamesPerSecond.toFixed(2)} games/second (including team management and rollover)`,
            `HISTORICAL REPLAY TOTAL | ${historicalReplayCount} games | ${(historicalReplayMs / 1000).toFixed(2)} seconds`
        ]

        for (const message of messages) {
            console.log(message)
            terminal.log(message)
        }

    }

    function getPositiveInteger(name:string, defaultValue:number): number {

        if (!process.env[name]) return defaultValue

        let value = Number(process.env[name])
        assert.ok(Number.isSafeInteger(value) && value > 0, `Invalid ${name}: ${process.env[name]}`)
        return value

    }

    function createActivity(): TeamActivity {

        return {
            signings: 0,
            releases: 0,
            replacements: 0,
            offersMade: 0,
            offersReceived: 0,
            offersCancelled: 0,
            offersExpired: 0,
            playersBought: 0,
            playersSold: 0,
            signingFees: 0n,
            releaseFees: 0n,
            escrowPaid: 0n,
            escrowRefunded: 0n,
            tradePurchases: 0n,
            tradeSales: 0n
        }

    }

    function getActivity(teamId:string): TeamActivity {

        let existing = activity.get(teamId)

        if (!existing) {
            existing = createActivity()
            activity.set(teamId, existing)
        }

        return existing

    }

    function sumActivity(teamIdsToInclude:string[] = teamIds): TeamActivity {

        let totals = createActivity()

        for (let teamId of teamIdsToInclude) {

            let a = getActivity(teamId)

            totals.signings += a.signings
            totals.releases += a.releases
            totals.replacements += a.replacements
            totals.offersMade += a.offersMade
            totals.offersReceived += a.offersReceived
            totals.offersCancelled += a.offersCancelled
            totals.offersExpired += a.offersExpired
            totals.playersBought += a.playersBought
            totals.playersSold += a.playersSold

            totals.signingFees += a.signingFees
            totals.releaseFees += a.releaseFees
            totals.escrowPaid += a.escrowPaid
            totals.escrowRefunded += a.escrowRefunded
            totals.tradePurchases += a.tradePurchases
            totals.tradeSales += a.tradeSales

        }

        return totals

    }

    function cashForTeam(teamId:string): bigint {
        return BigInt(offchainEventService.getBalanceForTeamId(ContractType.DIAMONDS, teamId))
    }

    function escrowForTeam(teamId:string): bigint {

        return teamMarketOfferService.listPendingByBuyerTeamId(teamId).reduce((sum, offer) => {
            return sum + BigInt(offer.diamondAmount)
        }, 0n)

    }

    function recordOpeningBalances(): void {

        openingBalances.clear()

        for (let teamId of teamIds) {

            openingBalances.set(teamId, {
                cash: cashForTeam(teamId),
                escrow: escrowForTeam(teamId)
            })

        }

    }

    function getSigningFee(player:Player, season:Season, date:Date): bigint {

        let pls = playerLeagueSeasonService.getMostRecentByPlayerSeason(player, season)
        assert.ok(pls, `Missing free-agent season record: ${player._id}`)
        return BigInt(playerService.getAskingPrice(pls, date))

    }

    function getReleaseFee(team:Team, player:Player, season:Season): bigint {

        let tls = teamLeagueSeasonService.getByTeamSeason(team, season)
        let current = playerService.get(player._id)

        assert.ok(tls && current)

        let finance = tls.financeSeason
        return BigInt(playerService.getCostToDrop(current, finance.totalGamesPlayed + finance.totalGamesRemaining, finance.totalGamesRemaining))

    }

    function logTransaction(message:string): void {

        let date = universeService.get(universe._id)?.currentDate ?? currentDate.toISOString()
        let text = `[year ${completedYears + 1} / ${date.slice(0, 10)}] ${message}`

        recentTransactions.push(text)

        if (recentTransactions.length > 30) recentTransactions.shift()
        if (logTransactions) console.log(text)

    }

    function observeTransactions(transactions:TeamTransactionService): void {

        let sign = transactions.signFreeAgent.bind(transactions)

        transactions.signFreeAgent = (team, player, season, date, transactionId?) => {

            let fee = getSigningFee(player, season, date)
            let result = sign(team, player, season, date, transactionId)

            let a = getActivity(team._id)
            a.signings++
            a.signingFees += fee

            logTransaction(`SIGN ${team.name}: ${player.firstName} ${player.lastName}, rating ${player.overallRating}, fee ${money(fee)}`)

            return result

        }

        let drop = transactions.dropPlayer.bind(transactions)

        transactions.dropPlayer = (team, player, season, date) => {

            let fee = getReleaseFee(team, player, season)
            drop(team, player, season, date)

            let a = getActivity(team._id)
            a.releases++
            a.releaseFees += fee

            logTransaction(`RELEASE ${team.name}: ${player.firstName} ${player.lastName}, fee ${money(fee)}`)

        }

        let replace = transactions.replacePlayer.bind(transactions)

        transactions.replacePlayer = (team, outgoing, incoming, season, date) => {

            let releaseFee = getReleaseFee(team, outgoing, season)
            let signingFee = getSigningFee(incoming, season, date)

            let result = replace(team, outgoing, incoming, season, date)

            let a = getActivity(team._id)
            a.replacements++
            a.releases++
            a.signings++
            a.releaseFees += releaseFee
            a.signingFees += signingFee

            logTransaction(`REPLACE ${team.name}: ${outgoing.firstName} ${outgoing.lastName} -> ${incoming.firstName} ${incoming.lastName}, charges ${money(releaseFee + signingFee)}`)

            return result

        }

        let bid = transactions.createPrivatePlayerBuyOffer.bind(transactions)

        transactions.createPrivatePlayerBuyOffer = (buyer, seller, player, amount, date?) => {

            let offer = bid(buyer, seller, player, amount, date)

            let a = getActivity(buyer._id)
            a.offersMade++
            a.escrowPaid += BigInt(offer.diamondAmount)

            getActivity(seller._id).offersReceived++

            logTransaction(`OFFER ${buyer.name} -> ${seller.name}: ${player.firstName} ${player.lastName}, ${money(BigInt(offer.diamondAmount))}`)

            return offer

        }

        let accept = transactions.acceptAndProcessTeamMarketOffer.bind(transactions)

        transactions.acceptAndProcessTeamMarketOffer = (seller, offer, date) => {

            let result = accept(seller, offer, date)

            assert.equal(result.status, TeamMarketOfferStatus.PROCESSED)
            assert.ok(result.buyerPaymentTeamId)

            let buyerActivity = getActivity(result.buyerPaymentTeamId)
            let sellerActivity = getActivity(result.sellerPaymentTeamId)

            buyerActivity.playersBought++
            buyerActivity.tradePurchases += BigInt(result.diamondAmount)

            sellerActivity.playersSold++
            sellerActivity.tradeSales += BigInt(result.diamondAmount)

            logTransaction(`TRADE ${seller.name} -> ${teamService.get(result.buyerPaymentTeamId)?.name}, player ${result.salePlayerId}, price ${money(BigInt(result.diamondAmount))}`)

            return result

        }

        let cancel = transactions.cancelTeamMarketOffer.bind(transactions)

        transactions.cancelTeamMarketOffer = offer => {

            let result = cancel(offer)

            if (result.buyerPaymentTeamId) {

                let a = getActivity(result.buyerPaymentTeamId)
                a.offersCancelled++

                if (result.escrowTransactionId) a.escrowRefunded += BigInt(result.diamondAmount)

                logTransaction(`CANCEL ${result._id}, refund ${money(BigInt(result.diamondAmount))}`)

            }

            return result

        }

        let expire = transactions.cancelExpiredMarketOffers.bind(transactions)

        transactions.cancelExpiredMarketOffers = date => {

            let cancelled = expire(date)

            for (let offer of cancelled) {

                if (offer.buyerPaymentTeamId) getActivity(offer.buyerPaymentTeamId).offersExpired++

            }

            return cancelled

        }

    }

    function printProgress(season:Season, detailed:boolean = false): void {

        let records = teamLeagueSeasonService.listBySeason(season)
        let players = playerLeagueSeasonService.getMostRecentBySeason(season)
        let totals = sumActivity()

        let progress = `Year ${completedYears + 1}/${years} | ${currentDate.toISOString().slice(0, 10)} | day ${simulationDays} | FA signings ${totals.signings} | trades ${totals.playersBought} | offers ${totals.offersMade} | expired ${totals.offersExpired}`
        console.log(`\n${progress}`)
        terminal.log(progress)

        console.table(leagues.map(league => {

            let teams = records.filter(tls => tls.leagueId == league._id)
            let cash = teams.map(tls => cashForTeam(tls.teamId))
            let assigned = players.filter(pls => pls.leagueId == league._id && pls.teamId)

            return {
                league: league.rank,
                teams: teams.length,
                games: teams.reduce((sum, tls) => sum + tls.financeSeason.totalGamesPlayed, 0) / 2,
                cash: money(cash.reduce((sum, value) => sum + value, 0n)),
                lowestCash: money(cash.reduce((min, value) => value < min ? value : min, cash[0] ?? 0n)),
                negativeCash: cash.filter(value => value < 0n).length,
                rosterPlayers: assigned.length,
                invalidLineups: teams.filter(tls => !tls.hasValidLineup).length
            }

        }))

        if (detailed) printTeamTables(records, players, false)

    }

    function printTeamTables(records:TeamLeagueSeason[], players:PlayerLeagueSeason[], seasonEnded:boolean): void {

        let standings = []
        let finances = []
        let markets = []

        for (let tls of records) {

            let team = teamService.get(tls.teamId)!
            let roster = players.filter(pls => pls.teamId == tls.teamId)
            let f = tls.financeSeason
            let a = getActivity(tls.teamId)
            let cash = cashForTeam(tls.teamId)
            let escrow = escrowForTeam(tls.teamId)
            let opening = openingBalances.get(tls.teamId) ?? { cash: cash, escrow: escrow }
            let profit = BigInt(f.revenue.seasonToDate.total) - BigInt(f.expenses.seasonToDate.total)
            let projectedCash = cash + BigInt(f.profit.projectedRemaining.total)
            let expectedCash = opening.cash + profit - a.signingFees - a.releaseFees - a.escrowPaid + a.escrowRefunded + a.tradeSales
            let league = leagues.find(l => l._id == tls.leagueId)!

            standings.push({
                league: league.rank,
                team: team.name,
                wins: tls.overallRecord.wins,
                losses: tls.overallRecord.losses,
                rating: averageRating(roster),
                seasonRating: tls.seasonRating.rating.toFixed(1),
                longTermRating: tls.longTermRating.rating.toFixed(1),
                age: roster.length ? (roster.reduce((sum, pls) => sum + pls.age, 0) / roster.length).toFixed(1) : "0",
                roster: roster.length,
                missing: teamService.listRequiredRosterSpots(roster).length,
                valid: tls.hasValidLineup,
                available: roster.filter(pls => getTradeStatus(pls) == PlayerTradeStatus.AVAILABLE).length,
                shopping: roster.filter(pls => getTradeStatus(pls) == PlayerTradeStatus.SHOPPING).length,
                releaseCandidates: roster.filter(pls => getTradeStatus(pls) == PlayerTradeStatus.RELEASE_CANDIDATE).length
            })

            finances.push({
                league: league.rank,
                team: team.name,
                city: tls.city?.name ?? "-",
                population: tls.city?.population ?? "-",
                stadiumCapacity: tls.stadium?.capacity ?? "-",
                shortTermInterest: tls.fanInterestShortTerm?.toFixed(3) ?? "-",
                longTermInterest: tls.fanInterestLongTerm?.toFixed(3) ?? "-",
                currentTicketPrice: Number(ethers.formatUnits(f.currentTicketPrice, "ether")).toFixed(2),
                averageTicketRevenue: f.attendance.seasonToDate.totalAttendance > 0
                    ? Number(ethers.formatUnits((BigInt(f.revenue.seasonToDate.gate) + BigInt(f.revenue.seasonToDate.seasonTickets)) / BigInt(f.attendance.seasonToDate.totalAttendance), "ether")).toFixed(2)
                    : "-",
                openingCash: money(opening.cash),
                cash: money(cash),
                escrow: money(escrow),
                gate: money(BigInt(f.revenue.seasonToDate.gate)),
                seasonTickets: money(BigInt(f.revenue.seasonToDate.seasonTickets)),
                localTV: money(BigInt(f.revenue.seasonToDate.localMedia)),
                nationalTV: money(BigInt(f.revenue.seasonToDate.nationalMedia)),
                revenue: money(BigInt(f.revenue.seasonToDate.total)),
                payroll: money(BigInt(f.expenses.seasonToDate.payroll)),
                lease: money(BigInt(f.expenses.seasonToDate.stadiumLease)),
                dev: money(BigInt(f.expenses.seasonToDate.playerDevelopment)),
                expenses: money(BigInt(f.expenses.seasonToDate.total)),
                profit: money(profit),
                budgetPct: team.developmentStrategy.budgetPercent,
                attendance: f.attendance.seasonToDate.totalAttendance,
                projectedRevenue: seasonEnded ? "-" : money(BigInt(f.revenue.projectedTotal.total)),
                projectedPayroll: seasonEnded ? "-" : money(BigInt(f.expenses.projectedTotal.payroll)),
                projectedDevelopment: seasonEnded ? "-" : money(BigInt(f.expenses.projectedTotal.playerDevelopment)),
                projectedCash: seasonEnded ? "-" : money(projectedCash),
                cashDifference: ethers.formatUnits(cash - expectedCash, "ether")
            })

            markets.push({
                league: league.rank,
                team: team.name,
                signings: a.signings,
                cuts: a.releases,
                replacements: a.replacements,
                offers: a.offersMade,
                received: a.offersReceived,
                cancelled: a.offersCancelled,
                expired: a.offersExpired,
                bought: a.playersBought,
                sold: a.playersSold,
                signingFees: money(a.signingFees),
                releaseFees: money(a.releaseFees),
                escrowPaid: money(a.escrowPaid),
                escrowRefunded: money(a.escrowRefunded),
                tradePurchases: money(a.tradePurchases),
                tradeSales: money(a.tradeSales)
            })

        }

        console.log("STANDINGS AND ROSTERS")
        console.table(standings)
        console.log("FINANCES (diamonds, rounded for display; cash difference is exact)")
        console.table(finances)
        console.log("MARKET ACTIVITY (expired offers are included in cancelled offers)")
        console.table(markets)

        console.log("LEAGUE TOTALS")
        console.table(leagues.map(league => {

            let teams = records.filter(tls => tls.leagueId == league._id)
            let a = sumActivity(teams.map(tls => tls.teamId))
            let revenue = teams.reduce((sum, tls) => sum + BigInt(tls.financeSeason.revenue.seasonToDate.total), 0n)
            let expenses = teams.reduce((sum, tls) => sum + BigInt(tls.financeSeason.expenses.seasonToDate.total), 0n)

            return {
                league: league.rank,
                revenue: money(revenue),
                expenses: money(expenses),
                profit: money(revenue - expenses),
                payroll: money(teams.reduce((sum, tls) => sum + BigInt(tls.financeSeason.expenses.seasonToDate.payroll), 0n)),
                development: money(teams.reduce((sum, tls) => sum + BigInt(tls.financeSeason.expenses.seasonToDate.playerDevelopment), 0n)),
                cash: money(teams.reduce((sum, tls) => sum + cashForTeam(tls.teamId), 0n)),
                escrow: money(teams.reduce((sum, tls) => sum + escrowForTeam(tls.teamId), 0n)),
                signings: a.signings,
                cuts: a.releases,
                tradesBought: a.playersBought,
                tradesSold: a.playersSold,
                offers: a.offersMade
            }

        }))

    }

    function reportSeason(season:Season, records:TeamLeagueSeason[], players:PlayerLeagueSeason[], nextPlayers:PlayerLeagueSeason[]): void {

        let totals = sumActivity()
        let assigned = players.filter(pls => pls.teamId)
        let nextByPlayer = new Map(nextPlayers.map(pls => [pls.playerId, pls]))
        let missingPlayers = players.filter(pls => !nextByPlayer.has(pls.playerId))
        let retiredCount = missingPlayers.filter(pls => playerService.get(pls.playerId)?.isRetired).length

        let summary:SeasonSummary = {
            year: completedYears,
            games: 0,
            revenue: 0n,
            payroll: 0n,
            stadium: 0n,
            development: 0n,
            profit: 0n,
            cash: 0n,
            escrow: 0n,
            signingFees: totals.signingFees,
            releaseFees: totals.releaseFees,
            tradeVolume: totals.tradePurchases,
            offers: totals.offersMade,
            trades: totals.playersBought,
            cancelled: totals.offersCancelled,
            expired: totals.offersExpired,
            signings: totals.signings,
            releases: totals.releases,
            replacements: totals.replacements,
            freeAgents: players.filter(pls => !pls.teamId && !pls.userId).length,
            retired: retiredCount,
            missingPlayers: missingPlayers.length - retiredCount,
            expiredContracts: assigned.filter(pls => nextByPlayer.has(pls.playerId) && !nextByPlayer.get(pls.playerId)!.teamId).length,
            missingRosterSpots: 0,
            negativeCashTeams: 0,
            pendingOffers: 0,
            cashMismatchTeams: 0,
            escrowMismatchTeams: 0,
            averageRating: averageRating(assigned),
            unexplainedCash: 0n
        }

        console.log(`\n========== SEASON ${completedYears} COMPLETE: ${season.startDate} to ${season.endDate} ==========`)

        printTeamTables(records, players, true)

        // Print diagnostics before assertions so a failure leaves useful output.
        for (let tls of records) {

            let f = tls.financeSeason
            let roster = assigned.filter(pls => pls.teamId == tls.teamId)
            let revenue = BigInt(f.revenue.seasonToDate.total)
            let expenses = BigInt(f.expenses.seasonToDate.total)
            let profit = revenue - expenses
            let cash = cashForTeam(tls.teamId)
            let escrow = escrowForTeam(tls.teamId)
            let opening = openingBalances.get(tls.teamId)!
            let a = getActivity(tls.teamId)

            summary.games += f.totalGamesPlayed
            summary.revenue += revenue
            summary.payroll += BigInt(f.expenses.seasonToDate.payroll)
            summary.stadium += BigInt(f.expenses.seasonToDate.stadiumLease)
            summary.development += BigInt(f.expenses.seasonToDate.playerDevelopment)
            summary.profit += profit
            summary.cash += cash
            summary.escrow += escrow
            summary.missingRosterSpots += teamService.listRequiredRosterSpots(roster).length
            summary.negativeCashTeams += cash < 0n ? 1 : 0
            summary.pendingOffers += teamMarketOfferService.listPendingByBuyerTeamId(tls.teamId).length

            let expectedCash = opening.cash + profit - a.signingFees - a.releaseFees - a.escrowPaid + a.escrowRefunded + a.tradeSales

            summary.unexplainedCash += cash - expectedCash

            assert.equal(f.totalGamesRemaining, 0, `Unplayed games for team ${tls.teamId}`)
            assert.equal(f.totalGamesPlayed, expectedGamesPerTeam, `Incorrect season length for team ${tls.teamId}`)
            assert.equal(tls.overallRecord.wins + tls.overallRecord.losses, expectedGamesPerTeam, `Incorrect win/loss record for team ${tls.teamId}`)
            assert.equal(BigInt(f.profit.seasonToDate.total), profit, `Incorrect operating profit for team ${tls.teamId}`)
            assert.equal(revenue, BigInt(f.revenue.seasonToDate.gate) + BigInt(f.revenue.seasonToDate.seasonTickets) + BigInt(f.revenue.seasonToDate.localMedia) + BigInt(f.revenue.seasonToDate.nationalMedia))
            assert.equal(expenses, BigInt(f.expenses.seasonToDate.payroll) + BigInt(f.expenses.seasonToDate.stadiumLease) + BigInt(f.expenses.seasonToDate.playerDevelopment))
            assert.ok(BigInt(f.expenses.seasonToDate.playerDevelopment) * 100n <= revenue * 25n, `Development exceeded 25% of revenue for team ${tls.teamId}`)
            assert.ok(roster.length <= DEFAULT_ROSTER_CONSTRAINTS.maxTeamRosterSize, `Roster exceeded maximum size for team ${tls.teamId}`)
            assert.ok(roster.every(pls => pls.contractYear?.salary != null), `Missing contract salary for team ${tls.teamId}`)

            if (cash != expectedCash) {
                summary.cashMismatchTeams++
                console.warn(`Unexplained cash for ${tls.teamId}: ${ethers.formatUnits(cash - expectedCash, "ether")}`)
            }

            let expectedEscrow = opening.escrow + a.escrowPaid - a.escrowRefunded - a.tradePurchases

            if (escrow != expectedEscrow) {
                summary.escrowMismatchTeams++
                console.warn(`Unexplained escrow for ${tls.teamId}: ${ethers.formatUnits(escrow - expectedEscrow, "ether")}`)
            }

        }

        summary.games /= 2
        summaries.push(summary)

        console.table([formatSummary(summary)])
        terminal.log(`Season ${completedYears}/${years} complete | Games ${summary.games} | FA signings ${summary.signings} | Trades ${summary.trades} | Profit ${money(summary.profit)}`)

        assert.equal(records.length, teamIds.length)
        assert.equal(new Set(players.map(pls => pls.playerId)).size, players.length, "Duplicate latest player-season records.")
        assert.equal(totals.playersBought, totals.playersSold, "Trade purchase and sale counts differ.")
        assert.equal(totals.tradePurchases, totals.tradeSales, "Trade purchase and sale values differ.")

        for (let league of leagues) {

            let ids = gameService.getIdsByLeagueAndSeason(league, season)
            assert.equal(ids.length, teamsPerLeague * expectedGamesPerTeam / 2)
            assert.equal(records.filter(tls => tls.leagueId == league._id).length, teamsPerLeague)

        }

    }

    function reportRollover(previous:Season, previousPlayers:PlayerLeagueSeason[], next:Season, nextPlayers:PlayerLeagueSeason[], previousMarket:TeamActivity): void {

        let totals = sumActivity()
        let before = new Map(previousPlayers.map(pls => [pls.playerId, pls]))
        let nextTeams = teamLeagueSeasonService.listBySeason(next)

        console.log(`ROLLOVER -> ${next.startDate}`)
        console.log(`Offers cancelled by rollover: ${totals.offersCancelled - previousMarket.offersCancelled}`)
        console.log(`Escrow returned by rollover: ${money(totals.escrowRefunded - previousMarket.escrowRefunded)}`)
        console.log(`Player pool: ${previousPlayers.length} -> ${nextPlayers.length}`)
        console.log(`New free agents from expired contracts: ${nextPlayers.filter(pls => !pls.teamId && before.get(pls.playerId)?.teamId).length}`)
        console.log(`New players: ${nextPlayers.filter(pls => !before.has(pls.playerId)).length}`)

        let persisted = seasonService.get(previous._id)!

        console.table((persisted.promotionRelegationLog ?? []).map(move => ({
            team: teamService.get(move._id)?.name,
            previousRank: move.previousRank,
            nextRank: move.rank
        })))

        assert.equal(nextTeams.length, teamIds.length)

        for (let league of leagues) {
            assert.equal(nextTeams.filter(tls => tls.leagueId == league._id).length, teamsPerLeague, `League ${league.rank} changed size after rollover.`)
        }

    }

    function getTradeStatus(pls:PlayerLeagueSeason): PlayerTradeStatus {

        return playerLeagueSeasonService.getPlayerTradeStatus(pls.tradeStrategy, currentDate)

    }

    function averageRating(players:PlayerLeagueSeason[]): number {

        if (!players.length) return 0

        return Math.round(players.reduce((sum, pls) => sum + pls.overallRating, 0) / players.length * 10) / 10

    }

    function money(value:bigint): string {

        // Store and reconcile using bigint; round only the display.
        let negative = value < 0n
        let whole = (negative ? -value : value) / 10n ** 18n

        return (negative ? "-" : "") + whole.toLocaleString("en-US")

    }

    function formatSummary(summary:SeasonSummary) {

        return {
            ...summary,
            revenue: money(summary.revenue),
            payroll: money(summary.payroll),
            stadium: money(summary.stadium),
            development: money(summary.development),
            profit: money(summary.profit),
            cash: money(summary.cash),
            escrow: money(summary.escrow),
            signingFees: money(summary.signingFees),
            releaseFees: money(summary.releaseFees),
            tradeVolume: money(summary.tradeVolume),
            unexplainedCash: ethers.formatUnits(summary.unexplainedCash, "ether")
        }

    }

    function printHistory(): void {

        console.log("\n========== SIMULATION HISTORY ==========")
        console.table(summaries.map(formatSummary))

    }

    after(async () => {

        try {
            if (schemaService) schemaService.close()
        } finally {
            globalThis.console = terminal

            try {
                if (logOutput) {
                    logOutput.end()
                    await finished(logOutput)
                }
            } finally {
                if (logFd != undefined) {
                    closeSync(logFd)
                    terminal.log(`Full simulation log: ${logPath}`)
                }
            }
        }

        if (logError) throw logError

    })

})
