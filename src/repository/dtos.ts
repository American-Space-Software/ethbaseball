import type { Colors, Count, GameSubstitution, HalfInning, Handedness, HittingRatings, PitchEnvironmentTarget, PitchRatings, Position, Score } from "baseball-sim-engine"
import type { ContractYear, DevelopmentStrategy, FinanceSeason, HittingProfile, Lineup, NotificationChannel, NotificationEntityType, NotificationEventType, NotificationStatus, OffChainEventSource, OverallRecord, PersonalityType, PitchingProfile, PlayerContract, PlayerPercentileRatings, PlayerStatLines, Rating, TeamInfo, TeamMarketOfferStatus } from "../service/enums.js"


type HitterStatLine = PlayerStatLines["hitting"]
type PitcherStatLine = PlayerStatLines["pitching"]

type CreateWithId<T> = Omit<T, "dateCreated" | "lastUpdated" | "createdAt" | "updatedAt">
type Create<T> = Omit<CreateWithId<T>, "_id">


interface PaginationOptions {
    limit?: number
    offset?: number
}


interface PromotionRelegationLog {
    _id: string
    rank: number
    previousRank: number
}


interface Animation {
    _id: string
    content: string
    cid: string
    lastUpdated: string | null
    dateCreated: string | null
}


interface Block {
    _id: string
    hash: string | null
    parentHash: string | null
    number: number | null
    ethUSDPrice: number | null
    timestamp: number | null
    nonce: string | null
    difficulty: string | null
    gasLimit: string | null
    gasUsed: string | null
    miner: string | null
    extraData: string | null
    baseFeePerGas: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface City {
    _id: string
    name: string
    state: string
    population: number
    lastUpdated: string | null
    dateCreated: string | null
}


interface ConnectLink {
    _id: string
    discordId: string
    discordUsername: string
    discordMessageId: string | null
    discordChannelId: string | null
    discordGuildId: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface ContractState {
    _id: string
    indexRate: number | null
    startBlock: number | null
    lastIndexedBlock: number | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface DiamondMintPass {
    _id: string
    toUserId: string
    toAddress: string
    amount: string
    expires: number | null
    r: string | null
    s: string | null
    v: number | null
    processedTransactionId: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface GameHitResult {
    gameId: string
    teamId: string
    playerId: string
    age: number
    teamWins: number
    teamLosses: number
    pa: number
    atBats: number
    hits: number
    singles: number
    doubles: number
    triples: number
    homeRuns: number
    runs: number
    rbi: number
    bb: number
    sbAttempts: number
    sb: number
    cs: number
    hbp: number
    so: number
    lob: number
    sacBunts: number
    sacFlys: number
    groundOuts: number
    flyOuts: number
    lineOuts: number
    outs: number
    groundBalls: number
    lineDrives: number
    flyBalls: number
    gidp: number
    po: number
    assists: number
    outfieldAssists: number
    csDefense: number
    doublePlays: number
    e: number
    passedBalls: number
    wpa: number | null
    pitches: number
    balls: number
    strikes: number
    fouls: number
    inZone: number
    swings: number
    swingAtBalls: number
    swingAtStrikes: number
    ballsInPlay: number
    inZoneContact: number
    outZoneContact: number
    totalPitchQuality: number
    totalPitchPowerQuality: number
    totalPitchLocationQuality: number
    totalPitchMovementQuality: number
    overallRatingBefore: number | null
    overallRatingAfter: number | null
    careerStats: {
        before: HitterStatLine
        after: HitterStatLine
    } | null
    startDate: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface GameHitResultRow extends Omit<GameHitResult, "careerStats"> {
    wpa: number | null
    overallRatingBefore: number | null
    overallRatingAfter: number | null
    careerStats: string | null
    startDate: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface GamePitchResult {
    gameId: string
    teamId: string
    playerId: string
    age: number
    teamWins: number
    teamLosses: number
    starts: number
    wins: number
    losses: number
    saves: number
    bs: number
    outs: number
    er: number
    so: number
    hits: number
    bb: number
    sho: number
    cg: number
    hbp: number
    singles: number
    doubles: number
    triples: number
    battersFaced: number
    atBats: number
    runs: number
    homeRuns: number
    groundOuts: number
    flyOuts: number
    lineOuts: number
    groundBalls: number
    lineDrives: number
    flyBalls: number
    sacFlys: number
    wpa: number | null
    wildPitches: number
    pitches: number
    strikes: number
    balls: number
    fouls: number
    inZone: number
    swings: number
    swingAtBalls: number
    swingAtStrikes: number
    ballsInPlay: number
    inZoneContact: number
    outZoneContact: number
    totalPitchQuality: number
    totalPitchPowerQuality: number
    totalPitchLocationQuality: number
    totalPitchMovementQuality: number
    overallRatingBefore: number | null
    overallRatingAfter: number | null
    careerStats: {
        before: PitcherStatLine
        after: PitcherStatLine
    } | null
    startDate: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface GamePitchResultRow extends Omit<GamePitchResult, "careerStats"> {
    wpa: number | null
    overallRatingBefore: number | null
    overallRatingAfter: number | null
    careerStats: string | null
    startDate: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface GamePlayer {
    gameId: string
    playerId: string
    createdAt: string
    updatedAt: string
}


interface Game {
    _id: string
    away: TeamInfo | null
    home: TeamInfo | null
    count: Count | null
    score: Score | null
    halfInnings: HalfInning[] | null
    playIndex: number
    pitchEnvironmentTarget: PitchEnvironmentTarget | null
    summary: any | null
    currentInning: number | null
    isStarted: boolean | null
    isTopInning: boolean | null
    isComplete: boolean | null
    isFinished: boolean | null
    seasonId: string
    leagueId: string
    stadiumId: string | null
    winningPitcherId: string | null
    losingPitcherId: string | null
    winningTeamId: string | null
    losingTeamId: string | null
    currentSimDate: string | null
    startDate: string | null
    gameDate: string | null
    substitutions: GameSubstitution[] | null
    useDH: boolean | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface GameRow {
    _id: string
    away: string | null
    home: string | null
    count: string | null
    score: string | null
    halfInnings: string | null
    playIndex: number
    pitchEnvironmentTarget: string | null
    summary: string | number | null
    currentInning: number | null
    isStarted: number | null
    isTopInning: number | null
    isComplete: number | null
    isFinished: number | null
    seasonId: string
    leagueId: string
    stadiumId: string | null
    winningPitcherId: string | null
    losingPitcherId: string | null
    winningTeamId: string | null
    losingTeamId: string | null
    currentSimDate: string | null
    startDate: string | null
    gameDate: string | null
    substitutions: string | null
    useDH: number | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface GameCounts {
    homeGamesPlayed: number
    homeGamesRemaining: number
    totalGamesPlayed: number
    totalGamesRemaining: number
}


interface GameAverages {
    averageTotalRuns: number
    averageInnings: number
}


interface GameTeam {
    gameId: string
    teamId: string
    createdAt: string
    updatedAt: string
}


interface Image {
    _id: string
    svg: string | null
    dataFull: Uint8Array | null
    data100x100: Uint8Array | null
    data1024x1024: Uint8Array | null
    data60x60: Uint8Array | null
    cid: string
    lastUpdated: string | null
    dateCreated: string | null
}


interface LadderChallenge {
    _id: string
    fromId: string
    toId: string | null
    gameId: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface League {
    _id: string
    rank: number | null
    name: string | null
    baseDiamondReward: string | null
    pitchEnvironmentTarget: PitchEnvironmentTarget | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface LeagueRow extends Omit<League, "pitchEnvironmentTarget"> {
    _id: string
    rank: number | null
    name: string | null
    baseDiamondReward: string | null
    pitchEnvironmentTarget: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface Notification {
    _id: string
    entityType: NotificationEntityType
    entityId: string
    eventType: NotificationEventType
    channel: NotificationChannel
    status: NotificationStatus
    attempts: number
    lastError: string | null
    processedAt: string | null
    lastAttemptedAt: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface OffchainEvent {
    _id: string
    transactionId: string | null
    contractType: string | null
    amount: string | null
    fromAddress: string | null
    toAddress: string | null
    fromTeamId: string | null
    toTeamId: string | null
    event: string | null
    source: OffChainEventSource | null
    playerId: string | null
    processedEventId: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface OffchainEventRow extends Omit<OffchainEvent, "source"> {
    transactionId: string | null
    contractType: string | null
    amount: string | null
    fromAddress: string | null
    toAddress: string | null
    fromTeamId: string | null
    toTeamId: string | null
    event: string | null
    source: string | null
    playerId: string | null
    processedEventId: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface Owner {
    _id: string
    diamondBalance: string | null
    diamondBalanceDecimal: number | null
    offChainDiamondBalance: string | null
    offChainDiamondBalanceDecimal: number | null
    count: number | null
    transactionCount: number | null
    tokenIds: number[] | null
    lastActive: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface OwnerRow extends Omit<Owner, "diamondBalanceDecimal" | "offChainDiamondBalanceDecimal" | "tokenIds"> {
    diamondBalance: string | null
    diamondBalanceDecimal: string | null
    offChainDiamondBalance: string | null
    offChainDiamondBalanceDecimal: string | null
    count: number | null
    transactionCount: number | null
    tokenIds: string | null
    lastActive: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface PlayerData {
    _id: string
    transactionHash: string | null
    firstName: string
    lastName: string
    primaryPosition: Position
    tokenId: number | null
    zodiacSign: string
    personalityType: PersonalityType
    ownerId: string | null
    pitchingProfile: PitchingProfile
    hittingProfile: HittingProfile
    throws: Handedness
    hits: Handedness
    isRetired: boolean
    careerStats: PlayerStatLines | null
    contract: PlayerContract | null
    completeContracts: PlayerContract[] | null
    coverImageCid: string | null
    age: number
    stamina: number
    maxPitchCount: number
    overallRating: number
    pitchRatings: PitchRatings
    hittingRatings: HittingRatings
    potentialOverallRating: number
    potentialPitchRatings: PitchRatings
    potentialHittingRatings: HittingRatings
    percentileRatings: PlayerPercentileRatings | null
    totalExperience: string
    lastGamePitched: string | null
    lastGamePlayed: string | null
    lastTeamChange: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface Player extends PlayerData {
    readonly fullName: string
    readonly displayName: string
    team?: (Team & { city?: City | null }) | null
}


interface PlayerWithTeam extends Player {
    teamId: string | null
    teamName: string | null
    cityName: string | null
}


interface PlayerRow {
    _id: string
    transactionHash: string | null
    firstName: string
    lastName: string
    primaryPosition: Position
    tokenId: number | null
    zodiacSign: string
    personalityType: PersonalityType
    ownerId: string | null
    pitchingProfile: string
    hittingProfile: string
    throws: Handedness
    hits: Handedness
    isRetired: number
    careerStats: string | null
    contract: string | null
    completeContracts: string | null
    coverImageCid: string | null
    age: number
    stamina: number
    maxPitchCount: number
    overallRating: number
    pitchRatings: string
    hittingRatings: string
    potentialOverallRating: number
    potentialPitchRatings: string
    potentialHittingRatings: string
    percentileRatings: string | null
    totalExperience: string
    lastGamePitched: string | null
    lastGamePlayed: string | null
    lastTeamChange: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface PlayerTeamRow extends PlayerRow {
    joinedTeamId: string | null
    joinedTeamName: string | null
    joinedCityName: string | null
    teamJson: string | null
    cityJson: string | null
}


interface PlayerLeagueSeason {
    _id: string
    playerId: string
    leagueId: string | null
    seasonId: string
    teamId: string | null
    userId: string | null
    seasonIndex: number
    primaryPosition: Position
    age: number
    startDate: string | null
    endDate: string | null
    contractYear: ContractYear | null
    askingPrice: number | null
    overallRating: number    
    pitchRatings: PitchRatings
    hittingRatings: HittingRatings
    potentialOverallRating: number
    potentialPitchRatings: PitchRatings
    potentialHittingRatings: HittingRatings
    percentileRatings: PlayerPercentileRatings | null
    stats: PlayerStatLines
    lastUpdated: string | null
    dateCreated: string | null
    player?: Player | null
    league?: League | null
    season?: Season | null
    team?: Team | null
    user?: User | null
}


interface PlayerLeagueSeasonRow {
    _id: string
    playerId: string
    leagueId: string | null
    seasonId: string
    teamId: string | null
    userId: string | null
    seasonIndex: number
    primaryPosition: Position
    age: number
    startDate: string | null
    endDate: string | null
    contractYear: string | null
    askingPrice: number | null
    overallRating: number    
    pitchRatings: string
    hittingRatings: string
    potentialOverallRating: number
    potentialPitchRatings: string
    potentialHittingRatings: string
    percentileRatings: string | null
    stats: string
    lastUpdated: string | null
    dateCreated: string | null
    playerJson?: string | null
    leagueJson?: string | null
    seasonJson?: string | null
    teamJson?: string | null
}


interface ProcessedTransaction {
    _id: string
    _rev: string | null
    contractAddress: string | null
    blockNumber: number | null
    transactionIndex: number | null
    transactionFrom: string | null
    tokenTraderIds: string[] | null
    diamondTraderIds: string[] | null
    timestamp: number | null
    tokenIds: number[] | null
    lastUpdated: string | null
    dateCreated: string | null
    tokens?: Team[]
    tokenTraders?: Owner[]
    diamondTraders?: Owner[]
}


interface ProcessedTransactionRow {
    _id: string
    _rev: string | null
    contractAddress: string | null
    blockNumber: number | null
    transactionIndex: number | null
    transactionFrom: string | null
    tokenTraderIds: string | null
    diamondTraderIds: string | null
    timestamp: number | null
    tokenIds: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface ProcessedEvent {
    _id: string
    transactionIndex: number | null
    blockNumber: number | null
    processedTransactionId: string
    offChainEventId: string | null
    logIndex: number | null
    isMint: boolean | null
    isBurn: boolean | null
    isTransfer: boolean | null
    namedArgs: any | null
    amount: string | null
    data: string | null
    topics: string[] | null
    args: string[] | null
    tokenId: number | null
    contractAddress: string | null
    fromAddress: string | null
    toAddress: string | null
    event: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface ProcessedEventRow {
    _id: string
    transactionIndex: number | null
    blockNumber: number | null
    processedTransactionId: string
    offChainEventId: string | null
    logIndex: number | null
    isMint: number | null
    isBurn: number | null
    isTransfer: number | null
    namedArgs: string | null
    amount: string | null
    data: string | null
    topics: string | null
    args: string | null
    tokenId: number | null
    contractAddress: string | null
    fromAddress: string | null
    toAddress: string | null
    event: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface ProcessedTransactionToken {
    processedTransactionId: string
    teamId: string
    createdAt: string
    updatedAt: string
}


interface ProcessedTransactionTrader {
    processedTransactionId: string
    ownerId: string
    createdAt: string
    updatedAt: string
}


interface TransactionValue {
    totalPrice?: number
    usdValue?: number
    currency?: string
    tokenPrice?: TokenPrices
    markets?: Markets
    aggregator?: string
    tokenIds?: number[]
}


interface Markets {
    [market: string]: { currencies: { [currency: string]: { price?: number; usdValue?: number } } }
}


interface TokenPrices {
    [tokenId: string]: { price?: number; currency?: string; usdValue?: number }
}


interface Season {
    _id: string
    isComplete: boolean | null
    isInitialized: boolean | null
    promotionRelegationLog: PromotionRelegationLog[] | null
    startDate: string
    endDate: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface SeasonRow {
    _id: string
    isComplete: number | null
    isInitialized: number | null
    promotionRelegationLog: string | null
    startDate: string
    endDate: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface SignatureToken {
    _id: string
    token: string | null
    expires: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface Stadium {
    _id: string
    name: string
    capacity: number
    ownerId: string | null
    transactionHash: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface TeamLeagueSeason {
    _id: string
    teamId: string
    leagueId: string
    seasonId: string
    stadiumId: string | null
    cityId: string | null
    logoId: string | null
    longTermRating: Rating
    seasonRating: Rating
    financeSeason: FinanceSeason
    overallRecord: OverallRecord
    hasValidLineup: boolean | null
    lineups: Lineup[] | null
    fanInterestShortTerm: number | null
    fanInterestLongTerm: number | null
    lastUpdated: string | null
    dateCreated: string | null
    team?: Team | null
    league?: League | null
    season?: Season | null
    city?: City | null
    stadium?: Stadium | null
    logo?: Image | null
}


interface TeamLeagueSeasonRow {
    _id: string
    teamId: string
    leagueId: string
    seasonId: string
    stadiumId: string | null
    cityId: string | null
    logoId: string | null
    longTermRating: string
    seasonRating: string
    financeSeason: string
    overallRecord: string
    hasValidLineup: number | null
    lineups: string | null
    fanInterestShortTerm: number | null
    fanInterestLongTerm: number | null
    lastUpdated: string | null
    dateCreated: string | null
    teamJson?: string | null
    leagueJson?: string | null
    seasonJson?: string | null
    cityJson?: string | null
    stadiumJson?: string | null
}


interface TeamMarketOffer {
    _id: string
    buyerUserId: string | null
    sellerUserId: string
    buyerPaymentTeamId: string | null
    sellerPaymentTeamId: string
    salePlayerId: string
    diamondAmount: string
    status: TeamMarketOfferStatus
    expires: string | null
    escrowTransactionId: string | null
    settlementTransactionId: string | null
    lastUpdated: string | null
    dateCreated: string | null
    buyerUser?: User
    sellerUser?: User
    buyerPaymentTeam?: Team
    sellerPaymentTeam?: Team
    salePlayer?: Player
}


interface TeamMintPass {
    _id: string
    to: string
    tokenId: number | null
    totalDiamonds: string | null
    ethCost: string | null
    expires: number | null
    r: string | null
    s: string | null
    v: number | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface TeamQueue {
    _id: string
    teamId: string
    leagueId: string
    teamRating: number
    maxRatingDiff: number
    expandRange: boolean | null
    lastUpdated: string | null
    dateCreated: string | null

    team?: Team
    league?: League
}


interface TeamQueueMatchup {
    team1: TeamQueue
    team2: TeamQueue
    ratingDiff: number
    rewardAsCloseMatchup: boolean
}


interface TeamQueueRow {
    _id: string
    teamId: string
    leagueId: string
    teamRating: number
    maxRatingDiff: number
    expandRange: number | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface Team {
    _id: string
    name: string | null
    abbrev: string | null
    mintKey: string | null
    userId: string | null
    longTermRating: Rating
    seasonRating: Rating
    developmentStrategy: DevelopmentStrategy
    colors: Colors
    lastGamePlayed: string | null
    lastUpdated: string | null
    dateCreated: string | null
    city?: City | null
    stadium?: Stadium | null
}


interface TeamRow {
    _id: string
    name: string | null
    abbrev: string | null
    mintKey: string | null
    longTermRating: string
    seasonRating: string
    developmentStrategy: string
    userId: string | null
    colors: string
    lastGamePlayed: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface TeamRating {
    _id: string
    rating: Rating
}


interface TeamRatings {
    _id: string
    longTermRating: Rating
    seasonRating: Rating
}


interface TeamRecord {
    _id: string
    leagueId?: string
    overallRecord: OverallRecord
}


interface TeamRecordRow {
    _id: string
    leagueId: string
    wins: number
    losses: number
    winPercent: number
    rank: number
    gamesBack: number
}


interface Transaction {
    _id: string
    _rev: string | null
    hash: string | null
    blockHash: string | null
    blockNumber: number | null
    transactionIndex: number | null
    data: string | null
    from: string | null
    gasLimit: string | null
    gasPrice: string | null
    nonce: number | null
    value: string | null
    networkId: number | null
    r: string | null
    s: string | null
    v: number | null
    raw: string | null
    receipt: TransactionReceipt | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface TransactionReceipt {
    to?: string | null
    contractAddress?: string | null
    cumulativeGasUsed?: string | null
    effectiveGasPrice?: string | null
    gasUsed?: string | null
    logs: any[]
}


interface TransactionRow extends Omit<Transaction, "receipt"> {
    receipt: string | null
}


interface Universe {
    _id: string
    diamondAddress: string | null
    adminAddress: string
    minterAddress: string
    name: string
    symbol: string
    ipfsCid: string | null
    descriptionMarkdown: string | null
    coverImageId: string | null
    currentDate: string | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface User {
    _id: string
    address: string | null
    discordId: string | null
    discordRefreshToken: string | null
    discordAccessToken: string | null
    discordProfile: any | null
    lastUpdated: string | null
    dateCreated: string | null
}


interface UserRow {
    _id: string
    address: string | null
    discordId: string | null
    discordRefreshToken: string | null
    discordAccessToken: string | null
    discordProfile: string | null
    lastUpdated: string | null
    dateCreated: string | null
}






export {

    Animation,
    Block,
    City,
    ConnectLink,
    ContractState,
    Create,
    CreateWithId,
    DiamondMintPass,
    Game,
    GameAverages,
    GameCounts,
    GameHitResult,
    GameHitResultRow,
    GamePitchResult,
    GamePitchResultRow,
    GamePlayer,
    GameRow,
    GameTeam,
    HitterStatLine,
    Image,
    LadderChallenge,
    League,
    LeagueRow,
    Markets,
    Notification,
    OffchainEvent,
    OffchainEventRow,
    Owner,
    OwnerRow,
    PaginationOptions,
    PitcherStatLine,
    Player,
    PlayerData,
    PlayerLeagueSeason,
    PlayerLeagueSeasonRow,
    PlayerRow,
    PlayerTeamRow,
    PlayerWithTeam,
    ProcessedEvent,
    ProcessedEventRow,
    ProcessedTransaction,
    ProcessedTransactionRow,
    ProcessedTransactionToken,
    ProcessedTransactionTrader,
    PromotionRelegationLog,
    Season,
    SeasonRow,
    SignatureToken,
    Stadium,
    Team,
    TeamLeagueSeason,
    TeamLeagueSeasonRow,
    TeamMarketOffer,
    TeamMintPass,
    TeamQueue,
    TeamQueueMatchup,
    TeamQueueRow,
    TeamRating,
    TeamRatings,
    TeamRecord,
    TeamRecordRow,
    TeamRow,
    TokenPrices,
    Transaction,
    TransactionReceipt,
    TransactionRow,
    TransactionValue,
    Universe,
    User,
    UserRow
}
