import "regenerator-runtime/runtime"
import "reflect-metadata"

import { v4 as uuidv4 } from 'uuid';

import { Eta } from "eta"

import { createHelia } from 'helia'
import { FsBlockstore } from 'blockstore-fs'
import { FsDatastore } from 'datastore-fs'

import passport from 'passport';
import { Scope, Strategy } from 'passport-discord-auth';
import refresh from 'passport-oauth2-refresh';

import type { Database } from "better-sqlite3"
import { Container } from "inversify";

import { GameService } from "../service/data/game-service.js";
import { PlayerService } from "../service/data/player-service.js";
import { PlayerRepository } from "../repository/player-repository.js";
import { SchemaService } from "../service/data/schema-service.js";

import { OwnerService } from "../service/data/owner-service.js";
import { OwnerRepository } from "../repository/owner-repository.js";
import { SeedService } from "../service/data/seed-service.js";

import { GameRepository } from "../repository/game-repository.js";

import { StatService } from "../service/stat-service.js";
import { AnimationRepository } from "../repository/animation-repository.js";
import { ImageRepository } from "../repository/image-repository.js";
import { ImageService } from "../service/data/image-service.js";

import { UniverseRepository } from "../repository/universe-repository.js"
import { UniverseService } from "../service/universe-service.js"

import { ConnectLinkRepository } from "../repository/connect-link-repository.js"
import { ConnectService } from "../service/connect-service.js"

import { DeployService } from "../service/deploy-service.js"

import fs from "fs"

import { dirname, join } from "path";
import { fileURLToPath } from "url";

const contractsPath = join(
    dirname(fileURLToPath(import.meta.url)),
    '../../contracts.json'
)
const c = JSON.parse(fs.readFileSync(contractsPath, 'utf8'))


import { DiamondService } from "../service/diamond-service.js"

import { IPFSService } from "../service/ipfs-service.js"
import { BlockService } from "../service/data/block-service.js"
import { ContractStateService } from "../service/data/contract-state-service.js"
import { ProcessedTransactionService } from "../service/data/processed-transaction-service.js"
import { TransactionService } from "../service/transaction-service.js"
import { BlockRepository } from "../repository/block-repository.js"
import { ContractStateRepository } from "../repository/contract-state-repository.js"
import { ProcessedTransactionRepository } from "../repository/processed-transaction-repository.js"
import { TransactionRepository } from "../repository/transaction-repository.js"

import dayjs from "dayjs"
import relativeTime from 'dayjs/plugin/relativeTime.js'
dayjs.extend(relativeTime)

import localizedFormat from 'dayjs/plugin/localizedFormat.js'
dayjs.extend(localizedFormat)

import utc from "dayjs/plugin/utc.js"
import timezone from "dayjs/plugin/timezone.js"

dayjs.extend(utc)
dayjs.extend(timezone)


import { NodeWalletServiceImpl } from "../service/node-wallet-service.js"
import { PlayerViewService } from "../service/player-view-service.js"
import { UserService } from "../service/data/user-service.js";
import { UserRepository } from "../repository/user-repository.js";
import { StadiumRepository } from "../repository/stadium-repository.js";
import { CityRepository } from "../repository/city-repository.js";
import { CityService } from "../service/data/city-service.js";
import { TeamService } from "../service/data/team-service.js";
import { TeamRepository } from "../repository/team-repository.js";
import { LadderChallengeRepository } from "../repository/ladder-challenge-repository.js";
import { GameTeamRepository } from "../repository/game-team-repository.js";
import { CacheService } from "../service/cache-service.js";
import { SignatureTokenRepository } from "../repository/signature-token-repository.js";
import { SignatureTokenService } from "../service/data/signature-token-service.js";
import { StadiumService } from "../service/data/stadium-service.js";
import { HuggingFaceService } from "../service/hugging-face-service.js";
import { LeagueService } from "../service/data/league-service.js";
import { LeagueRepository } from "../repository/league-repository.js";
import { LadderService } from "../service/ladder-service.js";
import { LineupService } from "../service/lineup-service.js";
import { Fees } from "../dto/fees.js";
import { SeasonRepository } from "../repository/season-repository.js";
import { SeasonService } from "../service/data/season-service.js";
import { FinanceService } from "../service/finance-service.js";
import { TeamLeagueSeasonService } from "../service/data/team-league-season-service.js";
import { TeamLeagueSeasonRepository } from "../repository/team-league-season-repository.js";
import { PlayerLeagueSeasonRepository } from "../repository/player-league-season-repository.js";
import { PlayerLeagueSeasonService } from "../service/data/player-league-season-service.js";
import { GamePlayerRepository } from "../repository/game-player-repository.js";
import { DiamondMintPassService } from "../service/data/diamond-mint-pass-service.js";
import { DiamondMintPassRepository } from "../repository/diamond-mint-pass-repository.js";
import { ChatGPTService } from "../service/chatgpt-service.js";
import { OffchainEventService } from "../service/data/offchain-event-service.js";
import { OffchainEventRepository } from "../repository/offchain-event-repository.js";
import { GameHitResultRepository } from "../repository/game-hit-result-repository.js";
import { GamePitchResultRepository } from "../repository/game-pitch-result-repository.js";
import { AirdropService } from "../service/airdrop-service.js";
import { TeamMintPassRepository } from "../repository/team-mint-pass-repository.js";
import { TeamMintPassService } from "../service/data/team-mint-pass-service.js";
import { SocketService } from "../service/socket-service.js";
import { TeamQueueRepository } from "../repository/team-queue-repository.js";
import { TeamQueueService } from "../service/data/team-queue-service.js";

import { GameSharedService } from "../service/shared/game-shared-service.js";
import { TeamSharedService } from "../service/shared/team-shared-service.js";
import { PlayerSharedService } from "../service/shared/player-shared-service.js";
import { SimSharedService } from "../service/shared/sim-shared-service.js";
import { NotificationChannel, NotificationEntityType, NotificationEventType, NotificationStatus, WIN_EXPECTANCY_CHART } from "../service/enums.js";

import { TeamMarketOfferRepository } from "../repository/team-market-offer-repository.js"
import { TeamTransactionService } from "../service/data/team-transaction-service.js";
import { TeamMarketOfferService } from "../service/data/team-market-offer-service.js";
import { NotificationRepository } from "../repository/notification-repository.js";

import { Universe, User, Team, League, Season } from "../repository/dtos.js";
import { ScheduleService } from "../service/schedule-service.js";


let _diamondsAddress:string
let _universe:Universe
let _config:any
let _scheduleHour:number
let _fees:Fees


let container:Container


const setDiamondsAddress = (diamonds) => {
    _diamondsAddress = diamonds
}

const setConfig = (config) => {
    _config = config
}

const setUniverse = (universe) => {
    _universe = universe
}

const setScheduleHour = (scheduleHour) => {
    _scheduleHour = scheduleHour
}

const setFees = (fees:Fees) => {
    _fees = fees
}

async function getContainer(command?:GetContainerCommand) {

    if (container) return container

    container = new Container()


    container.bind("alchemy").toConstantValue({})


    let eta

    if (!eta) {
        eta = new Eta({ autoEscape: false })
    }


    container.bind("eta").toConstantValue(eta)

    container.bind("chatGPTAPI").toConstantValue({})
    container.bind("openai").toConstantValue({})


    container.bind("databasePath").toConstantValue(process.env.DATABASE_PATH || "./data/ebl.sqlite")

    container.bind<Database>("database").toDynamicValue(() => {
        return container.get(SchemaService).getDatabase()
    })


    container.bind('discord').toConstantValue({})

    container.bind("helia").toConstantValue(async () => {

        const blockstore = new FsBlockstore('./data/ipfs/blockstore')
        const datastore = new FsDatastore('./data/ipfs/datastore')

        await datastore.open()
        await blockstore.open()

        const helia = await createHelia({
            blockstore: blockstore,
            datastore: datastore
        })

        await helia.libp2p.stop()

        console.log("IPFS initialized")

        return helia

    })


    function contracts() {
        // const c = require('../../contracts.json')
        return c
    }

    container.bind("contracts").toConstantValue(contracts())


    container.bind("getDiamondsAddress").toConstantValue(() => {
        return _diamondsAddress
    })


    container.bind("universe").toConstantValue(() => {
        return _universe
    })

    container.bind("getFees").toConstantValue(() => {
        return _fees
    })


    container.bind("dayjs").toConstantValue(dayjs)

    container.bind("config").toConstantValue(() => {
        return _config
    })

    container.bind("winExpectancyChart").toConstantValue(WIN_EXPECTANCY_CHART)


    container.bind(DiamondMintPassService).toSelf().inSingletonScope()
    container.bind(SocketService).toSelf().inSingletonScope()

    container.bind(PlayerService).toSelf().inSingletonScope()
    container.bind(SchemaService).toSelf().inSingletonScope()
    container.bind(OwnerService).toSelf().inSingletonScope()
    container.bind(SeedService).toSelf().inSingletonScope()
    container.bind(StatService).toSelf().inSingletonScope()
    container.bind(ImageService).toSelf().inSingletonScope()
    container.bind(UniverseService).toSelf().inSingletonScope()
    container.bind(ConnectService).toSelf().inSingletonScope()
    container.bind(DeployService).toSelf().inSingletonScope()
    container.bind(DiamondService).toSelf().inSingletonScope()
    container.bind(GameService).toSelf().inSingletonScope()
    container.bind(IPFSService).toSelf().inSingletonScope()
    container.bind(BlockService).toSelf().inSingletonScope()
    container.bind(ContractStateService).toSelf().inSingletonScope()
    container.bind(ProcessedTransactionService).toSelf().inSingletonScope()
    container.bind(TransactionService).toSelf().inSingletonScope()
    container.bind("WalletService").to(NodeWalletServiceImpl).inSingletonScope()
    container.bind(PlayerViewService).toSelf().inSingletonScope()
    container.bind(UserService).toSelf().inSingletonScope()
    container.bind(CityService).toSelf().inSingletonScope()
    container.bind(TeamService).toSelf().inSingletonScope()
    container.bind(CacheService).toSelf().inSingletonScope()
    container.bind(SignatureTokenService).toSelf().inSingletonScope()
    container.bind(StadiumService).toSelf().inSingletonScope()
    container.bind(HuggingFaceService).toSelf().inSingletonScope()
    container.bind(LeagueService).toSelf().inSingletonScope()
    container.bind(LadderService).toSelf().inSingletonScope()
    container.bind(LineupService).toSelf().inSingletonScope()
    container.bind(SeasonService).toSelf().inSingletonScope()
    container.bind(FinanceService).toSelf().inSingletonScope()
    container.bind(SimSharedService).toSelf().inSingletonScope()
    container.bind(TeamMarketOfferService).toSelf().inSingletonScope()

    container.bind(TeamLeagueSeasonService).toSelf().inSingletonScope()
    container.bind(PlayerLeagueSeasonService).toSelf().inSingletonScope()
    container.bind(ChatGPTService).toSelf().inSingletonScope()
    container.bind(OffchainEventService).toSelf().inSingletonScope()
    container.bind(AirdropService).toSelf().inSingletonScope()
    container.bind(TeamMintPassService).toSelf().inSingletonScope()
    container.bind(TeamQueueService).toSelf().inSingletonScope()
    container.bind(GameSharedService).toSelf().inSingletonScope()
    container.bind(TeamSharedService).toSelf().inSingletonScope()
    container.bind(PlayerSharedService).toSelf().inSingletonScope()
    container.bind(TeamTransactionService).toSelf().inSingletonScope()
    container.bind(ScheduleService).toSelf().inSingletonScope()


    container.bind<PlayerRepository>("PlayerRepository").to(PlayerRepository).inSingletonScope()
    container.bind<OwnerRepository>("OwnerRepository").to(OwnerRepository).inSingletonScope()
    container.bind<GameRepository>("GameRepository").to(GameRepository).inSingletonScope()
    container.bind<AnimationRepository>("AnimationRepository").to(AnimationRepository).inSingletonScope()
    container.bind<ImageRepository>("ImageRepository").to(ImageRepository).inSingletonScope()
    container.bind<UniverseRepository>("UniverseRepository").to(UniverseRepository).inSingletonScope()
    container.bind<ConnectLinkRepository>("ConnectLinkRepository").to(ConnectLinkRepository).inSingletonScope()
    container.bind<StadiumRepository>("StadiumRepository").to(StadiumRepository).inSingletonScope()
    container.bind<CityRepository>("CityRepository").to(CityRepository).inSingletonScope()
    container.bind<TeamRepository>("TeamRepository").to(TeamRepository).inSingletonScope()
    container.bind<UserRepository>("UserRepository").to(UserRepository).inSingletonScope()
    container.bind<LeagueRepository>("LeagueRepository").to(LeagueRepository).inSingletonScope()
    container.bind<NotificationRepository>("NotificationRepository").to(NotificationRepository).inSingletonScope()
    container.bind<TeamMarketOfferRepository>("TeamMarketOfferRepository").to(TeamMarketOfferRepository).inSingletonScope()

    container.bind<BlockRepository>("BlockRepository").to(BlockRepository).inSingletonScope()
    container.bind<ContractStateRepository>("ContractStateRepository").to(ContractStateRepository).inSingletonScope()
    container.bind<ProcessedTransactionRepository>("ProcessedTransactionRepository").to(ProcessedTransactionRepository).inSingletonScope()
    container.bind<TransactionRepository>("TransactionRepository").to(TransactionRepository).inSingletonScope()
    container.bind<GameTeamRepository>("GameTeamRepository").to(GameTeamRepository).inSingletonScope()
    container.bind<GamePlayerRepository>("GamePlayerRepository").to(GamePlayerRepository).inSingletonScope()

    container.bind<SignatureTokenRepository>("SignatureTokenRepository").to(SignatureTokenRepository).inSingletonScope()
    container.bind<SeasonRepository>("SeasonRepository").to(SeasonRepository).inSingletonScope()
    container.bind<TeamLeagueSeasonRepository>("TeamLeagueSeasonRepository").to(TeamLeagueSeasonRepository).inSingletonScope()
    container.bind<PlayerLeagueSeasonRepository>("PlayerLeagueSeasonRepository").to(PlayerLeagueSeasonRepository).inSingletonScope()
    container.bind<DiamondMintPassRepository>("DiamondMintPassRepository").to(DiamondMintPassRepository).inSingletonScope()
    container.bind<TeamMintPassRepository>("TeamMintPassRepository").to(TeamMintPassRepository).inSingletonScope()

    container.bind<OffchainEventRepository>("OffchainEventRepository").to(OffchainEventRepository).inSingletonScope()

    container.bind<GameHitResultRepository>("GameHitResultRepository").to(GameHitResultRepository).inSingletonScope()
    container.bind<GamePitchResultRepository>("GamePitchResultRepository").to(GamePitchResultRepository).inSingletonScope()
    container.bind<TeamQueueRepository>("TeamQueueRepository").to(TeamQueueRepository).inSingletonScope()
    container.bind<LadderChallengeRepository>("LadderChallengeRepository").to(LadderChallengeRepository).inSingletonScope()


    container.bind("provider").toConstantValue({})
    container.bind("wallet").toConstantValue({})


    let schemaService:SchemaService = container.get(SchemaService)

    try {
        await schemaService.load()
    } catch (ex) {
        container = undefined
        throw ex
    }


    let adminWalletAddress:string = process.env.ADMIN_ADDRESS

    if (!adminWalletAddress && process.env.ENV_NAME == "development") {
        adminWalletAddress = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
    }


    let discordStrategy = new Strategy({
        clientId: process.env.DISCORD_OAUTH_CLIENT_ID,
        clientSecret: process.env.DISCORD_OAUTH_CLIENT_SECRET,
        callbackUrl: `${process.env.WEB}/auth/discord/callback`,
        scope: ['identify'],
        },
        (accessToken, refreshToken, profile, done) => {

            try {

                let teamService:TeamService = container.get(TeamService)
                let userService:UserService = container.get(UserService)
                let leagueService:LeagueService = container.get(LeagueService)
                let seasonService:SeasonService = container.get(SeasonService)
                let teamTransactionService:TeamTransactionService = container.get(TeamTransactionService)
                let notificationRepository:NotificationRepository = container.get("NotificationRepository")

                let existingUser:User

                schemaService.transaction(() => {

                    existingUser = userService.getByDiscordId(profile.id)

                    if (!existingUser) {

                        existingUser = {
                            _id: uuidv4(),
                            address: null,
                            discordId: profile.id,
                            discordAccessToken: null,
                            discordRefreshToken: null,
                            discordProfile: null,
                            dateCreated: null,
                            lastUpdated: null
                        }

                    }

                    existingUser.discordAccessToken = accessToken
                    existingUser.discordRefreshToken = refreshToken
                    existingUser.discordProfile = profile

                    existingUser = userService.put(existingUser)


                    let teams:Team[] = teamService.getByUser(existingUser)


                    if (teams.length == 0) {

                        let season:Season = seasonService.getMostRecent()
                        let league:League = leagueService.getByRank(1)

                        if (!season) {
                            throw new Error("No season found.")
                        }

                        if (!league) {
                            throw new Error("No league found.")
                        }

                        let createdTeam = teamTransactionService.createForUser(existingUser, league, season)

                        notificationRepository.create({
                            entityType: NotificationEntityType.TEAM,
                            entityId: createdTeam.team._id,
                            eventType: NotificationEventType.FRANCHISE_CREATED,
                            channel: NotificationChannel.DISCORD,
                            status: NotificationStatus.PENDING,
                            attempts: 0,
                            lastError: null,
                            processedAt: null,
                            lastAttemptedAt: null
                        })

                    }

                })


                done(undefined, existingUser)

            } catch(ex) {
                console.log(ex)
                done(ex, undefined)
            }
        }
    )


    passport.serializeUser((user:User, cb) => {
        cb(null, user._id)
    })

    passport.deserializeUser((id:string, cb) => {

        try {

            let userService:UserService = container.get(UserService)

            let user = userService.get(id)

            cb(null, user || false)

        } catch(ex) {
            cb(ex, null)
        }

    })

    passport.use(discordStrategy)
    refresh.use('discord', discordStrategy)


    return container
}

interface GetContainerCommand {
    alchemy:string
}


export {
    getContainer, container, GetContainerCommand, setDiamondsAddress, setConfig, setUniverse, setScheduleHour, setFees
}