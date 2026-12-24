const { randomUUID } = require("node:crypto")

const INITIAL_DATABASE = `
CREATE TABLE IF NOT EXISTS "animation" (
    "_id" TEXT NOT NULL,
    "content" text NOT NULL,
    "cid" TEXT NOT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "block" (
    "_id" TEXT NOT NULL,
    "hash" TEXT DEFAULT NULL,
    "parentHash" TEXT DEFAULT NULL,
    "number" INTEGER DEFAULT NULL,
    "ethUSDPrice" REAL DEFAULT NULL,
    "timestamp" INTEGER DEFAULT NULL,
    "nonce" TEXT DEFAULT NULL,
    "difficulty" TEXT DEFAULT NULL,
    "gasLimit" json DEFAULT NULL,
    "gasUsed" json DEFAULT NULL,
    "miner" TEXT DEFAULT NULL,
    "extraData" TEXT DEFAULT NULL,
    "baseFeePerGas" json DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "city" (
    "_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "population" INTEGER NOT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "season" (
    "_id" TEXT NOT NULL,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT DEFAULT NULL,
    "isInitialized" INTEGER DEFAULT NULL,
    "isComplete" INTEGER DEFAULT NULL,
    "promotionRelegationLog" json DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "connect_link" (
    "_id" TEXT NOT NULL,
    "discordId" TEXT NOT NULL,
    "discordUsername" TEXT NOT NULL,
    "discordMessageId" TEXT DEFAULT NULL,
    "discordChannelId" TEXT DEFAULT NULL,
    "discordGuildId" TEXT DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "contract_state" (
    "_id" TEXT NOT NULL,
    "indexRate" INTEGER DEFAULT NULL,
    "startBlock" INTEGER DEFAULT NULL,
    "lastIndexedBlock" INTEGER DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "user" (
    "_id" TEXT NOT NULL,
    "address" TEXT DEFAULT NULL,
    "discordId" TEXT DEFAULT NULL,
    "discordRefreshToken" TEXT DEFAULT NULL,
    "discordAccessToken" TEXT DEFAULT NULL,
    "discordProfile" json DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id"),
    UNIQUE ("discordId"),
    UNIQUE ("address")
);

CREATE TABLE IF NOT EXISTS "web_session" (
    "sid" TEXT PRIMARY KEY NOT NULL,
    "data" TEXT NOT NULL,
    "expires" INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS "game" (
    "_id" TEXT NOT NULL,
    "away" json DEFAULT NULL,
    "home" json DEFAULT NULL,
    "count" json DEFAULT NULL,
    "score" json DEFAULT NULL,
    "halfInnings" json DEFAULT NULL,
    "playIndex" INTEGER NOT NULL,
    "pitchEnvironmentTarget" json DEFAULT NULL,
    "summary" json DEFAULT NULL,
    "currentInning" INTEGER DEFAULT NULL,
    "isStarted" INTEGER DEFAULT NULL,
    "isTopInning" INTEGER DEFAULT NULL,
    "isComplete" INTEGER DEFAULT NULL,
    "isFinished" INTEGER DEFAULT NULL,
    "seasonId" TEXT NOT NULL,
    "leagueId" TEXT NOT NULL,
    "stadiumId" TEXT DEFAULT NULL,
    "winningPitcherId" TEXT DEFAULT NULL,
    "losingPitcherId" TEXT DEFAULT NULL,
    "winningTeamId" TEXT DEFAULT NULL,
    "losingTeamId" TEXT DEFAULT NULL,
    "currentSimDate" TEXT DEFAULT NULL,
    "startDate" TEXT DEFAULT NULL,
    "gameDate" TEXT DEFAULT NULL,
    "substitutions" JSON DEFAULT NULL,
    "useDH" INTEGER DEFAULT 0,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id"),
    CONSTRAINT "game_ibfk_2" FOREIGN KEY ("winningTeamId") REFERENCES "team" ("_id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "game_ibfk_3" FOREIGN KEY ("losingTeamId") REFERENCES "team" ("_id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "game_ibfk_4" FOREIGN KEY ("stadiumId") REFERENCES "stadium" ("_id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "game_ibfk_5" FOREIGN KEY ("leagueId") REFERENCES "league" ("_id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "game_ibfk_6" FOREIGN KEY ("seasonId") REFERENCES "season" ("_id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "game_team" (
    "gameId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "createdAt" TEXT NOT NULL,
    "updatedAt" TEXT NOT NULL,
    PRIMARY KEY ("gameId","teamId"),
    CONSTRAINT "game_team_ibfk_1" FOREIGN KEY ("gameId") REFERENCES "game" ("_id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "game_team__ibfk_2" FOREIGN KEY ("teamId") REFERENCES "team" ("_id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "game_player" (
    "gameId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "createdAt" TEXT NOT NULL,
    "updatedAt" TEXT NOT NULL,
    PRIMARY KEY ("gameId","playerId"),
    CONSTRAINT "game_player_ibfk_1" FOREIGN KEY ("gameId") REFERENCES "game" ("_id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "game_player__ibfk_2" FOREIGN KEY ("playerId") REFERENCES "player" ("_id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "image" (
    "_id" TEXT NOT NULL,
    "svg" text DEFAULT NULL,
    "dataFull" BLOB DEFAULT NULL,
    "data1024x1024" BLOB DEFAULT NULL,
    "data100x100" BLOB DEFAULT NULL,
    "data60x60" BLOB DEFAULT NULL,
    "cid" TEXT NOT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "league" (
    "_id" TEXT NOT NULL,
    "rank" INTEGER DEFAULT NULL,
    "name" TEXT DEFAULT NULL,
    "baseDiamondReward" TEXT DEFAULT NULL,
    "pitchEnvironmentTarget" JSON DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id"),
    UNIQUE ("rank")
);

CREATE TABLE IF NOT EXISTS "owner" (
    "_id" TEXT NOT NULL,
    "count" INTEGER DEFAULT NULL,
    "diamondBalance" TEXT DEFAULT NULL,
    "diamondBalanceDecimal" TEXT DEFAULT NULL,
    "offChainDiamondBalance" TEXT DEFAULT NULL,
    "offChainDiamondBalanceDecimal" TEXT DEFAULT NULL,
    "transactionCount" INTEGER DEFAULT NULL,
    "tokenIds" json DEFAULT NULL,
    "lastActive" TEXT DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "signature_token" (
    "_id" TEXT NOT NULL,
    "token" TEXT DEFAULT NULL,
    "expires" TEXT DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "player" (
    "_id" TEXT NOT NULL,
    "transactionHash" TEXT DEFAULT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "primaryPosition" TEXT NOT NULL,
    "tokenId" INTEGER DEFAULT NULL,
    "zodiacSign" TEXT NOT NULL,
    "personalityType" TEXT NOT NULL,
    "ownerId" TEXT DEFAULT NULL,
    "pitchingProfile" json NOT NULL,
    "hittingProfile" json NOT NULL,
    "throws" TEXT NOT NULL,
    "hits" TEXT NOT NULL,
    "isRetired" INTEGER NOT NULL,
    "careerStats" json DEFAULT NULL,
    "contract" json DEFAULT NULL,
    "completeContracts" json DEFAULT NULL,
    "coverImageCid" TEXT DEFAULT NULL,
    "age" INTEGER NOT NULL,
    "stamina" REAL NOT NULL,
    "maxPitchCount" INTEGER NOT NULL DEFAULT 0,
    "overallRating" REAL NOT NULL,
    "pitchRatings" json NOT NULL,
    "hittingRatings" json NOT NULL,
    "potentialOverallRating" REAL NOT NULL,
    "potentialPitchRatings" json NOT NULL,
    "potentialHittingRatings" json NOT NULL,
    "percentileRatings" JSON NULL DEFAULT NULL,
    "totalExperience" TEXT NOT NULL DEFAULT '0',
    "lastGamePitched" TEXT DEFAULT NULL,
    "lastGamePlayed" TEXT DEFAULT NULL,
    "lastTeamChange" TEXT DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id"),
    CONSTRAINT "player_ibfk_1" FOREIGN KEY ("ownerId") REFERENCES "owner" ("_id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "player_league_season" (
    "_id" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "leagueId" TEXT DEFAULT NULL,
    "seasonId" TEXT NOT NULL,
    "teamId" TEXT DEFAULT NULL,
    "userId" TEXT DEFAULT NULL,
    "seasonIndex" INTEGER NOT NULL,
    "primaryPosition" TEXT NOT NULL,
    "age" INTEGER NOT NULL,
    "startDate" TEXT DEFAULT NULL,
    "endDate" TEXT DEFAULT NULL,
    "contractYear" json DEFAULT NULL,
    "askingPrice" REAL DEFAULT NULL,    
    "overallRating" REAL NOT NULL,
    "pitchRatings" json NOT NULL,
    "hittingRatings" json NOT NULL,
    "potentialOverallRating" REAL NOT NULL,
    "potentialPitchRatings" json NOT NULL,
    "potentialHittingRatings" json NOT NULL,
    "percentileRatings" JSON NULL DEFAULT NULL,
    "stats" json NOT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id"),
    UNIQUE ("seasonId", "playerId", "seasonIndex"),
    CONSTRAINT "pls_ibfk_1" FOREIGN KEY ("playerId") REFERENCES "player" ("_id") ON UPDATE CASCADE,
    CONSTRAINT "pls_ibfk_2" FOREIGN KEY ("leagueId") REFERENCES "league" ("_id") ON UPDATE CASCADE,
    CONSTRAINT "pls_ibfk_3" FOREIGN KEY ("seasonId") REFERENCES "season" ("_id") ON UPDATE CASCADE,
    CONSTRAINT "pls_ibfk_4" FOREIGN KEY ("teamId") REFERENCES "team" ("_id") ON UPDATE CASCADE,
    FOREIGN KEY ("userId") REFERENCES "user" ("_id") ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "processed_event" (
    "_id" TEXT NOT NULL,
    "transactionIndex" INTEGER DEFAULT NULL,
    "blockNumber" INTEGER DEFAULT NULL,
    "processedTransactionId" TEXT NOT NULL,
    "offChainEventId" TEXT DEFAULT NULL,
    "logIndex" INTEGER DEFAULT NULL,
    "isMint" INTEGER DEFAULT NULL,
    "isBurn" INTEGER DEFAULT NULL,
    "isTransfer" INTEGER DEFAULT NULL,
    "namedArgs" json DEFAULT NULL,
    "amount" TEXT DEFAULT NULL,
    "data" text DEFAULT NULL,
    "topics" json DEFAULT NULL,
    "args" json DEFAULT NULL,
    "tokenId" INTEGER DEFAULT NULL,
    "contractAddress" TEXT DEFAULT NULL,
    "fromAddress" TEXT DEFAULT NULL,
    "toAddress" TEXT DEFAULT NULL,
    "event" TEXT DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id"),
    CONSTRAINT "processed_event_ibfk_1" FOREIGN KEY ("processedTransactionId") REFERENCES "processed_transaction" ("_id") ON UPDATE CASCADE,
    CONSTRAINT "processed_event_ibfk_2" FOREIGN KEY ("offChainEventId") REFERENCES "offchain_event" ("_id") ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "offchain_event" (
    "_id" TEXT NOT NULL,
    "transactionId" TEXT DEFAULT NULL,
    "playerId" TEXT DEFAULT NULL,
    "amount" TEXT DEFAULT NULL,
    "contractType" TEXT DEFAULT NULL,
    "fromAddress" TEXT DEFAULT NULL,
    "toAddress" TEXT DEFAULT NULL,
    "fromTeamId" TEXT DEFAULT NULL,
    "toTeamId" TEXT DEFAULT NULL,
    "event" TEXT DEFAULT NULL,
    "source" json DEFAULT NULL,
    "processedEventId" TEXT DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id"),
    UNIQUE ("processedEventId"),
    CONSTRAINT "offchain_event_ibfk_1" FOREIGN KEY ("processedEventId") REFERENCES "processed_event" ("_id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "offchain_event_ibfk_2" FOREIGN KEY ("playerId") REFERENCES "player" ("_id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "processed_transaction" (
    "_id" TEXT NOT NULL,
    "_rev" TEXT DEFAULT NULL,
    "contractAddress" TEXT DEFAULT NULL,
    "blockNumber" INTEGER DEFAULT NULL,
    "transactionIndex" INTEGER DEFAULT NULL,
    "transactionFrom" TEXT DEFAULT NULL,
    "tokenTraderIds" json DEFAULT NULL,
    "diamondTraderIds" json DEFAULT NULL,
    "timestamp" INTEGER DEFAULT NULL,
    "tokenIds" json DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "processed_transaction_token" (
    "processedTransactionId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "createdAt" TEXT NOT NULL,
    "updatedAt" TEXT NOT NULL,
    PRIMARY KEY ("processedTransactionId","teamId"),
    CONSTRAINT "processed_transaction_token_ibfk_1" FOREIGN KEY ("processedTransactionId") REFERENCES "processed_transaction" ("_id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "processed_transaction_token_ibfk_2" FOREIGN KEY ("teamId") REFERENCES "team" ("_id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "processed_transaction_trader" (
    "processedTransactionId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "createdAt" TEXT NOT NULL,
    "updatedAt" TEXT NOT NULL,
    PRIMARY KEY ("processedTransactionId","ownerId"),
    CONSTRAINT "processed_transaction_trader_ibfk_1" FOREIGN KEY ("processedTransactionId") REFERENCES "processed_transaction" ("_id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "processed_transaction_trader_ibfk_2" FOREIGN KEY ("ownerId") REFERENCES "owner" ("_id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "seed" (
    "_id" TEXT NOT NULL,
    "seed" INTEGER NOT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "stadium" (
    "_id" TEXT NOT NULL,
    "ownerId" TEXT DEFAULT NULL,
    "capacity" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "transactionHash" TEXT DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "team" (
    "_id" TEXT NOT NULL,
    "name" TEXT DEFAULT NULL,
    "abbrev" TEXT DEFAULT NULL,
    "mintKey" TEXT DEFAULT NULL,
    "longTermRating" json NOT NULL,
    "seasonRating" json NOT NULL,
    "developmentStrategy" json NOT NULL,
    "userId" TEXT DEFAULT NULL,
    "colors" json NOT NULL,
    "lastGamePlayed" TEXT DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "team_league_season" (
    "_id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "leagueId" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "stadiumId" TEXT DEFAULT NULL,
    "cityId" TEXT DEFAULT NULL,
    "logoId" TEXT DEFAULT NULL,
    "longTermRating" json NOT NULL,
    "seasonRating" json NOT NULL,
    "financeSeason" json NOT NULL,
    "overallRecord" json NOT NULL,
    "hasValidLineup" INTEGER DEFAULT NULL,
    "lineups" json DEFAULT NULL,
    "fanInterestShortTerm" REAL DEFAULT NULL,
    "fanInterestLongTerm" REAL DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id"),
    UNIQUE ("teamId","leagueId","seasonId"),
    CONSTRAINT "tls_ibfk_1" FOREIGN KEY ("cityId") REFERENCES "city" ("_id") ON UPDATE CASCADE,
    CONSTRAINT "tls_ibfk_2" FOREIGN KEY ("stadiumId") REFERENCES "stadium" ("_id") ON UPDATE CASCADE,
    CONSTRAINT "tls_ibfk_3" FOREIGN KEY ("teamId") REFERENCES "team" ("_id")  ON UPDATE CASCADE,
    CONSTRAINT "tls_ibfk_4" FOREIGN KEY ("leagueId") REFERENCES "league" ("_id") ON UPDATE CASCADE,
    CONSTRAINT "tls_ibfk_5" FOREIGN KEY ("seasonId") REFERENCES "season" ("_id") ON UPDATE CASCADE,
    CONSTRAINT "tls_ibfk_6" FOREIGN KEY ("logoId") REFERENCES "image" ("_id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "transaction" (
    "_id" TEXT NOT NULL,
    "_rev" TEXT DEFAULT NULL,
    "hash" TEXT DEFAULT NULL,
    "blockHash" TEXT DEFAULT NULL,
    "blockNumber" INTEGER DEFAULT NULL,
    "transactionIndex" INTEGER DEFAULT NULL,
    "data" text,
    "from" TEXT DEFAULT NULL,
    "gasLimit" json DEFAULT NULL,
    "gasPrice" json DEFAULT NULL,
    "nonce" INTEGER DEFAULT NULL,
    "value" json DEFAULT NULL,
    "networkId" INTEGER DEFAULT NULL,
    "r" text,
    "s" text,
    "v" INTEGER DEFAULT NULL,
    "raw" text,
    "receipt" json DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "universe" (
    "_id" TEXT NOT NULL,
    "diamondAddress" TEXT DEFAULT NULL,
    "adminAddress" TEXT NOT NULL,
    "minterAddress" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "ipfsCid" TEXT DEFAULT NULL,
    "descriptionMarkdown" TEXT DEFAULT NULL,
    "coverImageId" TEXT DEFAULT NULL,
    "currentDate" TEXT DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "diamond_mint_pass" (
    "_id" TEXT NOT NULL,
    "toUserId" TEXT NOT NULL,
    "toAddress" TEXT NOT NULL,
    "amount" TEXT NOT NULL,
    "expires" INTEGER DEFAULT NULL,
    "r" TEXT DEFAULT NULL,
    "s" TEXT DEFAULT NULL,
    "v" INTEGER DEFAULT NULL,
    "processedTransactionId" TEXT DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id"),
    CONSTRAINT "diamond_mint_pass_ibfk_1" FOREIGN KEY ("processedTransactionId") REFERENCES "processed_transaction" ("_id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "team_mint_pass" (
    "_id" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "tokenId" INTEGER DEFAULT NULL,
    "totalDiamonds" TEXT DEFAULT NULL,
    "ethCost" TEXT DEFAULT NULL,
    "expires" INTEGER DEFAULT NULL,
    "r" TEXT DEFAULT NULL,
    "s" TEXT DEFAULT NULL,
    "v" INTEGER DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id")
);

CREATE TABLE IF NOT EXISTS "game_hit_result" (
    "gameId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "age" INTEGER NOT NULL,
    "teamWins" INTEGER NOT NULL,
    "teamLosses" INTEGER NOT NULL,
    "pa" INTEGER NOT NULL,
    "atBats" INTEGER NOT NULL,
    "hits" INTEGER NOT NULL,
    "singles" INTEGER NOT NULL,
    "doubles" INTEGER NOT NULL,
    "triples" INTEGER NOT NULL,
    "homeRuns" INTEGER NOT NULL,
    "runs" INTEGER NOT NULL,
    "rbi" INTEGER NOT NULL,
    "bb" INTEGER NOT NULL,
    "sbAttempts" INTEGER NOT NULL,
    "sb" INTEGER NOT NULL,
    "cs" INTEGER NOT NULL,
    "hbp" INTEGER NOT NULL,
    "so" INTEGER NOT NULL,
    "lob" INTEGER NOT NULL,
    "sacBunts" INTEGER NOT NULL,
    "sacFlys" INTEGER NOT NULL,
    "groundOuts" INTEGER NOT NULL,
    "flyOuts" INTEGER NOT NULL,
    "lineOuts" INTEGER NOT NULL,
    "outs" INTEGER NOT NULL,
    "groundBalls" INTEGER NOT NULL,
    "lineDrives" INTEGER NOT NULL,
    "flyBalls" INTEGER NOT NULL,
    "gidp" INTEGER NOT NULL,
    "po" INTEGER NOT NULL,
    "assists" INTEGER NOT NULL,
    "outfieldAssists" INTEGER NOT NULL,
    "csDefense" INTEGER NOT NULL,
    "doublePlays" INTEGER NOT NULL,
    "e" INTEGER NOT NULL,
    "passedBalls" INTEGER NOT NULL,
    "wpa" REAL DEFAULT NULL,
    "pitches" INTEGER NOT NULL,
    "balls" INTEGER NOT NULL,
    "strikes" INTEGER NOT NULL,
    "fouls" INTEGER NOT NULL,
    "inZone" INTEGER NOT NULL,
    "swings" INTEGER NOT NULL,
    "swingAtBalls" INTEGER NOT NULL,
    "swingAtStrikes" INTEGER NOT NULL,
    "ballsInPlay" INTEGER NOT NULL,
    "inZoneContact" INTEGER NOT NULL,
    "outZoneContact" INTEGER NOT NULL,
    "totalPitchQuality" INTEGER NOT NULL,
    "totalPitchPowerQuality" INTEGER NOT NULL,
    "totalPitchLocationQuality" INTEGER NOT NULL,
    "totalPitchMovementQuality" INTEGER NOT NULL,
    "overallRatingBefore" REAL DEFAULT NULL,
    "overallRatingAfter" REAL DEFAULT NULL,
    "careerStats" json DEFAULT NULL,
    "startDate" TEXT DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("gameId","playerId")
);

CREATE TABLE IF NOT EXISTS "game_pitch_result" (
    "gameId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "age" INTEGER NOT NULL,
    "teamWins" INTEGER NOT NULL,
    "teamLosses" INTEGER NOT NULL,
    "starts" INTEGER NOT NULL,
    "wins" INTEGER NOT NULL,
    "losses" INTEGER NOT NULL,
    "saves" INTEGER NOT NULL,
    "bs" INTEGER NOT NULL,
    "outs" INTEGER NOT NULL,
    "er" INTEGER NOT NULL,
    "so" INTEGER NOT NULL,
    "hits" INTEGER NOT NULL,
    "bb" INTEGER NOT NULL,
    "sho" INTEGER NOT NULL,
    "cg" INTEGER NOT NULL,
    "hbp" INTEGER NOT NULL,
    "singles" INTEGER NOT NULL,
    "doubles" INTEGER NOT NULL,
    "triples" INTEGER NOT NULL,
    "battersFaced" INTEGER NOT NULL,
    "atBats" INTEGER NOT NULL,
    "runs" INTEGER NOT NULL,
    "homeRuns" INTEGER NOT NULL,
    "groundOuts" INTEGER NOT NULL,
    "flyOuts" INTEGER NOT NULL,
    "lineOuts" INTEGER NOT NULL,
    "groundBalls" INTEGER NOT NULL,
    "lineDrives" INTEGER NOT NULL,
    "flyBalls" INTEGER NOT NULL,
    "sacFlys" INTEGER NOT NULL,
    "wpa" REAL DEFAULT NULL,
    "wildPitches" INTEGER NOT NULL,
    "pitches" INTEGER NOT NULL,
    "strikes" INTEGER NOT NULL,
    "balls" INTEGER NOT NULL,
    "fouls" INTEGER NOT NULL,
    "inZone" INTEGER NOT NULL,
    "swings" INTEGER NOT NULL,
    "swingAtBalls" INTEGER NOT NULL,
    "swingAtStrikes" INTEGER NOT NULL,
    "ballsInPlay" INTEGER NOT NULL,
    "inZoneContact" INTEGER NOT NULL,
    "outZoneContact" INTEGER NOT NULL,
    "totalPitchQuality" INTEGER NOT NULL,
    "totalPitchPowerQuality" INTEGER NOT NULL,
    "totalPitchLocationQuality" INTEGER NOT NULL,
    "totalPitchMovementQuality" INTEGER NOT NULL,
    "overallRatingBefore" REAL DEFAULT NULL,
    "overallRatingAfter" REAL DEFAULT NULL,
    "careerStats" json DEFAULT NULL,
    "startDate" TEXT DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("gameId","playerId")
);

CREATE TABLE IF NOT EXISTS "team_queue" (
    "_id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "leagueId" TEXT NOT NULL,
    "teamRating" REAL NOT NULL,
    "maxRatingDiff" INTEGER NOT NULL,
    "expandRange" INTEGER DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    PRIMARY KEY ("_id"),
    UNIQUE ("teamId"),
    CONSTRAINT "team_queue_ibfk_1"
    FOREIGN KEY ("teamId")
    REFERENCES "team" ("_id")
    ON DELETE CASCADE,
    CONSTRAINT "team_queue_ibfk_2"
    FOREIGN KEY ("leagueId")
    REFERENCES "league" ("_id")
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "notification" (
    "_id" TEXT NOT NULL PRIMARY KEY,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT DEFAULT NULL,
    "processedAt" TEXT DEFAULT NULL,
    "lastAttemptedAt" TEXT DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    UNIQUE ("entityType", "entityId", "eventType", "channel")
);

CREATE TABLE IF NOT EXISTS "team_market_offer" (
    "_id" TEXT NOT NULL PRIMARY KEY,
    "buyerUserId" TEXT DEFAULT NULL,
    "sellerUserId" TEXT NOT NULL,
    "buyerPaymentTeamId" TEXT DEFAULT NULL,
    "sellerPaymentTeamId" TEXT NOT NULL,
    "salePlayerId" TEXT NOT NULL,
    "diamondAmount" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "expires" TEXT DEFAULT NULL,
    "escrowTransactionId" TEXT DEFAULT NULL,
    "settlementTransactionId" TEXT DEFAULT NULL,
    "lastUpdated" TEXT DEFAULT NULL,
    "dateCreated" TEXT DEFAULT NULL,
    "pendingSaleListingPlayerId" TEXT GENERATED ALWAYS AS (CASE WHEN buyerUserId IS NULL AND buyerPaymentTeamId IS NULL AND escrowTransactionId IS NULL AND status = 'PENDING' THEN salePlayerId ELSE NULL END) VIRTUAL,
    "pendingBuyOfferBuyerUserId" TEXT GENERATED ALWAYS AS (CASE WHEN buyerUserId IS NOT NULL AND status = 'PENDING' THEN buyerUserId ELSE NULL END) VIRTUAL,
    "pendingBuyOfferPlayerId" TEXT GENERATED ALWAYS AS (CASE WHEN buyerUserId IS NOT NULL AND status = 'PENDING' THEN salePlayerId ELSE NULL END) VIRTUAL,
    FOREIGN KEY ("buyerUserId") REFERENCES "user" ("_id") ON UPDATE CASCADE ON DELETE SET NULL,
    FOREIGN KEY ("sellerUserId") REFERENCES "user" ("_id") ON UPDATE CASCADE ON DELETE CASCADE,
    FOREIGN KEY ("buyerPaymentTeamId") REFERENCES "team" ("_id") ON UPDATE CASCADE ON DELETE SET NULL,
    FOREIGN KEY ("sellerPaymentTeamId") REFERENCES "team" ("_id") ON UPDATE CASCADE ON DELETE CASCADE,
    FOREIGN KEY ("salePlayerId") REFERENCES "player" ("_id") ON UPDATE CASCADE ON DELETE CASCADE,
    UNIQUE (pendingSaleListingPlayerId),
    UNIQUE (pendingBuyOfferBuyerUserId, pendingBuyOfferPlayerId)
);

CREATE TABLE IF NOT EXISTS "ladder_challenge" (
    "_id" TEXT NOT NULL PRIMARY KEY,
    "fromId" TEXT NOT NULL REFERENCES "team"("_id") ON DELETE CASCADE ON UPDATE CASCADE,
    "toId" TEXT REFERENCES "team"("_id") ON DELETE SET NULL ON UPDATE CASCADE,
    "gameId" TEXT REFERENCES "game"("_id") ON DELETE SET NULL ON UPDATE CASCADE,
    "lastUpdated" TEXT,
    "dateCreated" TEXT
);

CREATE INDEX IF NOT EXISTS "idx_game_winningTeamId"
    ON "game" ("winningTeamId");

CREATE INDEX IF NOT EXISTS "idx_game_losingTeamId"
    ON "game" ("losingTeamId");

CREATE INDEX IF NOT EXISTS "idx_game_seasonId"
    ON "game" ("seasonId");

CREATE INDEX IF NOT EXISTS "idx_game_leagueId"
    ON "game" ("leagueId");

CREATE INDEX IF NOT EXISTS "idx_game_stadiumId"
    ON "game" ("stadiumId");

CREATE INDEX IF NOT EXISTS "idx_game_game_date_created"
    ON "game" ("dateCreated");

CREATE INDEX IF NOT EXISTS "idx_game_startDate"
    ON "game" ("startDate");

CREATE INDEX IF NOT EXISTS "idx_game_gameDate"
    ON "game" ("gameDate");

CREATE INDEX IF NOT EXISTS "idx_game_team_game_team_gameId"
    ON "game_team" ("gameId");

CREATE INDEX IF NOT EXISTS "idx_game_team_game_team_teamId"
    ON "game_team" ("teamId");

CREATE INDEX IF NOT EXISTS "idx_game_player_game_player_gameId"
    ON "game_player" ("gameId");

CREATE INDEX IF NOT EXISTS "idx_game_player_game_player_teamId"
    ON "game_player" ("playerId");

CREATE INDEX IF NOT EXISTS "idx_owner_diamondBalanceDecimal"
    ON "owner" (CAST(diamondBalanceDecimal AS REAL));

CREATE INDEX IF NOT EXISTS "idx_owner_offChainDiamondBalanceDecimal"
    ON "owner" (CAST(offChainDiamondBalanceDecimal AS REAL));

CREATE INDEX IF NOT EXISTS "idx_player_ownerId"
    ON "player" ("ownerId");

CREATE INDEX IF NOT EXISTS "idx_player_tokenId"
    ON "player" ("tokenId");

CREATE INDEX IF NOT EXISTS "idx_player_league_season_userId"
    ON "player_league_season" ("userId");

CREATE INDEX IF NOT EXISTS "idx_player_league_season_playerSeasonUser"
    ON "player_league_season" ("seasonId", "userId", "playerId", "seasonIndex");

CREATE INDEX IF NOT EXISTS "idx_player_league_season_playerId"
    ON "player_league_season" ("playerId");

CREATE INDEX IF NOT EXISTS "idx_player_league_season_leagueId"
    ON "player_league_season" ("leagueId");

CREATE INDEX IF NOT EXISTS "idx_player_league_season_seasonId"
    ON "player_league_season" ("seasonId");

CREATE INDEX IF NOT EXISTS "idx_player_league_season_teamId"
    ON "player_league_season" ("teamId");

CREATE INDEX IF NOT EXISTS "idx_player_league_season_playerSeasonTeam"
    ON "player_league_season" ("seasonId", "teamId", "playerId", "seasonIndex");

CREATE INDEX IF NOT EXISTS "idx_processed_event_processedTransactionId"
    ON "processed_event" ("processedTransactionId");

CREATE INDEX IF NOT EXISTS "idx_processed_event_block-number-transaction-index-pe"
    ON "processed_event" ("transactionIndex","blockNumber");

CREATE INDEX IF NOT EXISTS "idx_processed_transaction_block-number-transaction-index-pt"
    ON "processed_transaction" ("blockNumber","transactionIndex");

CREATE INDEX IF NOT EXISTS "idx_processed_transaction_transactionFrom-pt"
    ON "processed_transaction" ("transactionFrom");

CREATE INDEX IF NOT EXISTS "idx_processed_transaction_processed_transaction_timestamp"
    ON "processed_transaction" ("timestamp");

CREATE INDEX IF NOT EXISTS "idx_processed_transaction_token_processed_transaction_token_processed_transaction_id"
    ON "processed_transaction_token" ("processedTransactionId");

CREATE INDEX IF NOT EXISTS "idx_processed_transaction_token_processed_transaction_token_teamId_id"
    ON "processed_transaction_token" ("teamId");

CREATE INDEX IF NOT EXISTS "idx_processed_transaction_trader_processed_transaction_trader_processed_transaction_id"
    ON "processed_transaction_trader" ("processedTransactionId");

CREATE INDEX IF NOT EXISTS "idx_processed_transaction_trader_processed_transaction_trader_owner_id"
    ON "processed_transaction_trader" ("ownerId");

CREATE INDEX IF NOT EXISTS "idx_team_league_season_teamId"
    ON "team_league_season" ("teamId");

CREATE INDEX IF NOT EXISTS "idx_team_league_season_leagueId"
    ON "team_league_season" ("leagueId");

CREATE INDEX IF NOT EXISTS "idx_team_league_season_seasonId"
    ON "team_league_season" ("seasonId");

CREATE INDEX IF NOT EXISTS "idx_team_league_season_cityId"
    ON "team_league_season" ("cityId");

CREATE INDEX IF NOT EXISTS "idx_transaction_block-number-transaction-index"
    ON "transaction" ("blockNumber","transactionIndex");

CREATE INDEX IF NOT EXISTS "idx_game_hit_result_playerId"
    ON "game_hit_result" ("playerId");

CREATE INDEX IF NOT EXISTS "idx_game_hit_result_startDate"
    ON "game_hit_result" ("startDate");

CREATE INDEX IF NOT EXISTS "idx_game_hit_result_playerId_startDate"
    ON "game_hit_result" ("playerId", "startDate");

CREATE INDEX IF NOT EXISTS "idx_game_pitch_result_playerId"
    ON "game_pitch_result" ("playerId");

CREATE INDEX IF NOT EXISTS "idx_game_pitch_result_startDate"
    ON "game_pitch_result" ("startDate");

CREATE INDEX IF NOT EXISTS "idx_game_pitch_result_playerId_startDate"
    ON "game_pitch_result" ("playerId", "startDate");

CREATE INDEX IF NOT EXISTS "idx_notification_pending"
    ON "notification" (status, channel, dateCreated);

CREATE INDEX IF NOT EXISTS "idx_notification_entity"
    ON "notification" (entityType, entityId);

CREATE INDEX IF NOT EXISTS "idx_team_market_offer_buyerUserId"
    ON "team_market_offer" (buyerUserId);

CREATE INDEX IF NOT EXISTS "idx_team_market_offer_sellerUserId"
    ON "team_market_offer" (sellerUserId);

CREATE INDEX IF NOT EXISTS "idx_team_market_offer_buyerPaymentTeamId"
    ON "team_market_offer" (buyerPaymentTeamId);

CREATE INDEX IF NOT EXISTS "idx_team_market_offer_sellerPaymentTeamId"
    ON "team_market_offer" (sellerPaymentTeamId);

CREATE INDEX IF NOT EXISTS "idx_team_market_offer_salePlayerId"
    ON "team_market_offer" (salePlayerId);

CREATE INDEX IF NOT EXISTS "idx_team_market_offer_status"
    ON "team_market_offer" (status);

CREATE INDEX IF NOT EXISTS "idx_cov_league_season_pos_team__overallRating"
    ON "player_league_season" (leagueId, seasonId, primaryPosition, teamId, overallRating);

CREATE INDEX IF NOT EXISTS "idx_cov_league_season_pos_team__age"
    ON "player_league_season" (leagueId, seasonId, primaryPosition, teamId, age);

CREATE INDEX IF NOT EXISTS "idx_sort_hit_ops"
    ON "player_league_season" (seasonId, primaryPosition, teamId, (CAST(json_extract(stats, '$.hitting.ops') AS REAL)));

CREATE INDEX IF NOT EXISTS "idx_sort_hit_avg"
    ON "player_league_season" (seasonId, primaryPosition, teamId, (CAST(json_extract(stats, '$.hitting.avg') AS REAL)));

CREATE INDEX IF NOT EXISTS "idx_sort_hit_obp"
    ON "player_league_season" (seasonId, primaryPosition, teamId, (CAST(json_extract(stats, '$.hitting.obp') AS REAL)));

CREATE INDEX IF NOT EXISTS "idx_sort_hit_slg"
    ON "player_league_season" (seasonId, primaryPosition, teamId, (CAST(json_extract(stats, '$.hitting.slg') AS REAL)));

CREATE INDEX IF NOT EXISTS "idx_sort_hit_homeRuns"
    ON "player_league_season" (seasonId, primaryPosition, teamId, (CAST(json_extract(stats, '$.hitting.homeRuns') AS INTEGER)));

CREATE INDEX IF NOT EXISTS "idx_sort_hit_runs"
    ON "player_league_season" (seasonId, primaryPosition, teamId, (CAST(json_extract(stats, '$.hitting.runs') AS INTEGER)));

CREATE INDEX IF NOT EXISTS "idx_sort_hit_hits"
    ON "player_league_season" (seasonId, primaryPosition, teamId, (CAST(json_extract(stats, '$.hitting.hits') AS INTEGER)));

CREATE INDEX IF NOT EXISTS "idx_sort_hit_rbi"
    ON "player_league_season" (seasonId, primaryPosition, teamId, (CAST(json_extract(stats, '$.hitting.rbi') AS INTEGER)));

CREATE INDEX IF NOT EXISTS "idx_sort_pit_era"
    ON "player_league_season" (seasonId, primaryPosition, teamId, (CASE WHEN json_extract(stats, '$.pitching.era') IS NULL OR json_extract(stats, '$.pitching.era') IN ('Infinity', 'NaN', 'null') THEN 999.999 ELSE CAST(json_extract(stats, '$.pitching.era') AS REAL) END));

CREATE INDEX IF NOT EXISTS "idx_sort_pit_wpa"
    ON "player_league_season" (seasonId, primaryPosition, teamId, (CAST(json_extract(stats, '$.pitching.wpa') AS REAL)));

CREATE INDEX IF NOT EXISTS "idx_sort_pit_so"
    ON "player_league_season" (seasonId, primaryPosition, teamId, (CAST(json_extract(stats, '$.pitching.so') AS INTEGER)));

CREATE INDEX IF NOT EXISTS "idx_sort_pit_bb"
    ON "player_league_season" (seasonId, primaryPosition, teamId, (CAST(json_extract(stats, '$.pitching.bb') AS INTEGER)));

CREATE INDEX IF NOT EXISTS "idx_sort_pit_wins"
    ON "player_league_season" (seasonId, primaryPosition, teamId, (CAST(json_extract(stats, '$.pitching.wins') AS INTEGER)));

CREATE INDEX IF NOT EXISTS "idx_sort_pit_outs"
    ON "player_league_season" (seasonId, primaryPosition, teamId, (CAST(json_extract(stats, '$.pitching.outs') AS INTEGER)));

CREATE INDEX IF NOT EXISTS "idx_block_number"
    ON "block" (number);

CREATE INDEX IF NOT EXISTS "idx_city_population"
    ON "city" (population);

CREATE INDEX IF NOT EXISTS "idx_connect_link_discordId"
    ON "connect_link" (discordId);

CREATE INDEX IF NOT EXISTS "idx_diamond_mint_pass_toUserId_processedTransactionId"
    ON "diamond_mint_pass" (toUserId, processedTransactionId);

CREATE INDEX IF NOT EXISTS "idx_game_lastUpdated"
    ON "game" (lastUpdated);

CREATE INDEX IF NOT EXISTS "idx_game_currentSimDate"
    ON "game" (currentSimDate);

CREATE INDEX IF NOT EXISTS "idx_ladder_challenge_fromId"
    ON "ladder_challenge" (fromId);

CREATE INDEX IF NOT EXISTS "idx_ladder_challenge_toId"
    ON "ladder_challenge" (toId);

CREATE INDEX IF NOT EXISTS "idx_ladder_challenge_gameId"
    ON "ladder_challenge" (gameId);

CREATE INDEX IF NOT EXISTS "idx_offchain_event_fromTeamId_contractType"
    ON "offchain_event" (fromTeamId, contractType);

CREATE INDEX IF NOT EXISTS "idx_offchain_event_toTeamId_contractType"
    ON "offchain_event" (toTeamId, contractType);

CREATE INDEX IF NOT EXISTS "idx_offchain_event_playerId_contractType"
    ON "offchain_event" (playerId, contractType);

CREATE INDEX IF NOT EXISTS "idx_offchain_event_fromAddress_contractType"
    ON "offchain_event" (fromAddress, contractType);

CREATE INDEX IF NOT EXISTS "idx_offchain_event_toAddress_contractType"
    ON "offchain_event" (toAddress, contractType);

CREATE INDEX IF NOT EXISTS "idx_offchain_event_dateCreated"
    ON "offchain_event" (dateCreated);

CREATE INDEX IF NOT EXISTS "idx_offchain_event_transactionId"
    ON "offchain_event" (transactionId);

CREATE INDEX IF NOT EXISTS "idx_owner_count"
    ON "owner" (count);

CREATE INDEX IF NOT EXISTS "idx_owner_lastUpdated"
    ON "owner" (lastUpdated);

CREATE INDEX IF NOT EXISTS "idx_player_overallRating"
    ON "player" (overallRating);

CREATE INDEX IF NOT EXISTS "idx_player_primaryPosition_overallRating"
    ON "player" (primaryPosition, overallRating);

CREATE INDEX IF NOT EXISTS "idx_player_lastGamePlayed"
    ON "player" (lastGamePlayed);

CREATE INDEX IF NOT EXISTS "idx_processed_transaction_contractAddress_blockNumber_transactionIndex"
    ON "processed_transaction" (contractAddress, blockNumber, transactionIndex);

CREATE INDEX IF NOT EXISTS "idx_processed_transaction_transactionFrom_blockNumber_transactionIndex"
    ON "processed_transaction" (transactionFrom, blockNumber, transactionIndex);

CREATE INDEX IF NOT EXISTS "idx_processed_event_blockNumber"
    ON "processed_event" (blockNumber);

CREATE INDEX IF NOT EXISTS "idx_processed_event_tokenId"
    ON "processed_event" (tokenId);

CREATE INDEX IF NOT EXISTS "idx_processed_event_fromAddress"
    ON "processed_event" (fromAddress);

CREATE INDEX IF NOT EXISTS "idx_processed_event_toAddress"
    ON "processed_event" (toAddress);

CREATE INDEX IF NOT EXISTS "idx_processed_event_offChainEventId"
    ON "processed_event" (offChainEventId);

CREATE INDEX IF NOT EXISTS "idx_team_mint_pass_to_tokenId"
    ON "team_mint_pass" ("to", tokenId);

CREATE INDEX IF NOT EXISTS "idx_team_mint_pass_tokenId"
    ON "team_mint_pass" (tokenId);

CREATE INDEX IF NOT EXISTS "idx_team_queue_leagueId_teamRating"
    ON "team_queue" (leagueId, teamRating);

CREATE INDEX IF NOT EXISTS "idx_team_queue_leagueId_dateCreated"
    ON "team_queue" (leagueId, dateCreated);

CREATE INDEX IF NOT EXISTS "idx_team_userId"
    ON "team" (userId);

CREATE INDEX IF NOT EXISTS "idx_team_lastUpdated"
    ON "team" (lastUpdated);

CREATE INDEX IF NOT EXISTS "idx_web_session_expires"
    ON "web_session" (expires);

CREATE UNIQUE INDEX IF NOT EXISTS "idx_signature_token_token"
    ON "signature_token" (token);

CREATE INDEX IF NOT EXISTS "idx_team_seasonRating_rating"
    ON "team" (CAST(json_extract(seasonRating, '$.rating') AS REAL));
`

module.exports = {

    async up({ context: database }) {

        database.transaction(() => {

            database.exec(INITIAL_DATABASE)

            const now = new Date().toISOString()

            database.prepare(`
                INSERT INTO "user" (_id, address, dateCreated, lastUpdated)
                SELECT ?, ?, ?, ?
                WHERE NOT EXISTS (
                    SELECT 1 FROM "user" WHERE address = ?
                )
            `).run(
                randomUUID(),
                "0x0000000000000000000000000000000000000000",
                now,
                now,
                "0x0000000000000000000000000000000000000000"
            )

        })()

    },

    async down() {
        throw new Error("The initial database migration cannot be reverted automatically")
    }

}
