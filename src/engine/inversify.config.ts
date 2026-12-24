import "regenerator-runtime/runtime"
import "reflect-metadata"


import { Eta } from "eta"

import { createHelia } from 'helia'
import { FsBlockstore } from 'blockstore-fs'
import { FsDatastore } from 'datastore-fs'


import { JsonRpcProvider, Network, Wallet, ethers } from "ethers"

import type { Database } from "better-sqlite3"
import { Container } from "inversify";
import readline from 'readline-promise'

import { GameService } from "../service/data/game-service.js";
import { PlayerService } from "../service/data/player-service.js";
import { PlayerRepository } from "../repository/player-repository.js";
import { SchemaService } from "../service/data/schema-service.js";

import { OwnerService } from "../service/data/owner-service.js";
import { OwnerRepository } from "../repository/owner-repository.js";
import { SeedService } from "../service/data/seed-service.js";

import { GameTeamRepository } from "../repository/game-team-repository.js"
import { GamePlayerRepository } from "../repository/game-player-repository.js"

import { GameRepository } from "../repository/game-repository.js";
import { StatService } from "../service/stat-service.js";
import { AnimationRepository } from "../repository/animation-repository.js";
import { ImageRepository } from "../repository/image-repository.js";
import { ImageService } from "../service/data/image-service.js";

import { Client, IntentsBitField } from 'discord.js';
import { DiscordService } from "../service/discord-service.js"
import { UniverseRepository } from "../repository/universe-repository.js"
import { Universe } from "../repository/dtos.js"
import { UniverseService } from "../service/universe-service.js"

import { ConnectLinkRepository } from "../repository/connect-link-repository.js"
import { ConnectService } from "../service/connect-service.js"

import { ASCIIService } from "../service/ascii-service.js"
import { DeployService } from "../service/deploy-service.js"


import fs from "fs"

import { dirname, join } from "path"
import { fileURLToPath } from "url"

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
import localizedFormat from 'dayjs/plugin/localizedFormat.js'

import relativeTime from 'dayjs/plugin/relativeTime.js'
dayjs.extend(relativeTime)
dayjs.extend(localizedFormat)

import utc from "dayjs/plugin/utc.js"
import timezone from "dayjs/plugin/timezone.js"

dayjs.extend(utc)
dayjs.extend(timezone)


import { Fees } from "../dto/fees.js"
import { NodeWalletServiceImpl } from "../service/node-wallet-service.js"
import { LeagueRepository } from "../repository/league-repository.js";
import { LeagueService } from "../service/data/league-service.js";
import { UserService } from "../service/data/user-service.js";
import { UserRepository } from "../repository/user-repository.js";
import { StadiumRepository } from "../repository/stadium-repository.js";
import { CityRepository } from "../repository/city-repository.js";
import { LadderService } from "../service/ladder-service.js";
import { LadderChallengeRepository } from "../repository/ladder-challenge-repository.js";
import { TeamService } from "../service/data/team-service.js";
import { CityService } from "../service/data/city-service.js";
import { TeamRepository } from "../repository/team-repository.js";
import { SignatureTokenRepository } from "../repository/signature-token-repository.js"
import { UniverseIndexerService } from "../service/universe-indexer-service.js"
import { StadiumService } from "../service/data/stadium-service.js"
import { LogEventService } from "../service/log-event-service.js"

import { HuggingFaceService } from "../service/hugging-face-service.js"
import { LineupService } from "../service/lineup-service.js"
import { SeasonRepository } from "../repository/season-repository.js"
import { SeasonService } from "../service/data/season-service.js"
import { FinanceService } from "../service/finance-service.js"
import { TeamLeagueSeasonService } from "../service/data/team-league-season-service.js"
import { TeamLeagueSeasonRepository } from "../repository/team-league-season-repository.js"
import { PlayerLeagueSeasonRepository } from "../repository/player-league-season-repository.js"
import { PlayerLeagueSeasonService } from "../service/data/player-league-season-service.js"
import { DiamondMintPassService } from "../service/data/diamond-mint-pass-service.js"
import { DiamondMintPassRepository } from "../repository/diamond-mint-pass-repository.js"
import { ChatGPTService } from "../service/chatgpt-service.js"
import { ChatGPTAPI } from 'chatgpt'
import { OpenAI } from 'openai'
import { OffchainEventRepository } from "../repository/offchain-event-repository.js"
import { OffchainEventService } from "../service/data/offchain-event-service.js"
import { GameHitResultRepository } from "../repository/game-hit-result-repository.js"
import { GamePitchResultRepository } from "../repository/game-pitch-result-repository.js"
import { AirdropService } from "../service/airdrop-service.js"

import { Alchemy } from 'alchemy-sdk'
import { AbiPayloadService } from "../service/abi-payload-service.js"
import { MintPassIndexerService } from "../service/mint-pass-indexer-service.js"
import { TeamMintPassRepository } from "../repository/team-mint-pass-repository.js"
import { TeamMintPassService } from "../service/data/team-mint-pass-service.js"
import { TeamQueueRepository } from "../repository/team-queue-repository.js"
import { TeamQueueService } from "../service/data/team-queue-service.js"
import { GameSharedService } from "../service/shared/game-shared-service.js"
import { TeamSharedService } from "../service/shared/team-shared-service.js"
import { PlayerSharedService } from "../service/shared/player-shared-service.js"
import { SimSharedService } from "../service/shared/sim-shared-service.js"
import { WIN_EXPECTANCY_CHART } from "../service/enums.js"
import { NotificationService } from "../service/data/notification-service.js"
import { NotificationRepository } from "../repository/notification-repository.js"
import { TeamMarketOfferRepository } from "../repository/team-market-offer-repository.js"
import { TeamTransactionService } from "../service/data/team-transaction-service.js"
import { TeamMarketOfferService } from "../service/data/team-market-offer-service.js"
import { ScheduleService } from "../service/schedule-service.js"


const client = new Client({ intents: [
    IntentsBitField.Flags.Guilds,
    // IntentsBitField.Flags.GuildMembers,
    IntentsBitField.Flags.GuildMessages,
    // IntentsBitField.Flags.MessageContent
    ]
})


let rng

let container:Container
let rlp

let _config:any
let _diamondsAddress:string
let _fees:Fees
let _universe:Universe

async function getContainer() {

    if (container) return container

    container = new Container()

    const chatGPTAPI = new ChatGPTAPI({
        apiKey: process.env.OPENAI_API_KEY
    })

    const openai = new OpenAI({
        apiKey: process.env.OPENAI_API_KEY
    })

    const alchemy = new Alchemy({
          apiKey: process.env.ALCHEMY_API_KEY
    })


    rlp = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
        terminal: true
    })

    container.bind("alchemy").toConstantValue(alchemy)

    container.bind("databasePath").toConstantValue(
        process.env.DATABASE_PATH || "./data/ebl.sqlite"
    )

    container.bind<Database>("database").toDynamicValue(() => {
        return container.get(SchemaService).getDatabase()
    })

    container.bind('rlp').toConstantValue(rlp)
    container.bind('discord').toConstantValue(client)

    container.bind("chatGPTAPI").toConstantValue(chatGPTAPI)
    container.bind("openai").toConstantValue(openai)

    container.bind("helia").toConstantValue( async () => {

        const blockstore = new FsBlockstore('./data/ipfs/blockstore')
        const datastore = new FsDatastore('./data/ipfs/datastore')

        await datastore.open()
        await blockstore.open()

        const helia = await createHelia({
            blockstore: blockstore,
            datastore: datastore
        })

        // await helia.libp2p.stop()

        console.log("IPFS initialized")

        return helia

    })

    let eta

    if (!eta) {
        eta = new Eta({ autoEscape: false })
    }

    container.bind("eta").toConstantValue(eta)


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

    container.bind("config").toConstantValue(() => {
        return _config
    })

    container.bind("dayjs").toConstantValue(dayjs)
    container.bind("winExpectancyChart").toConstantValue(WIN_EXPECTANCY_CHART)


    container.bind(LogEventService).toSelf().inSingletonScope()

    container.bind(DiscordService).toSelf().inSingletonScope()

    // container.bind(GameQueueService).toSelf().inSingletonScope()
    container.bind(DiamondMintPassService).toSelf().inSingletonScope()
    container.bind(AbiPayloadService).toSelf().inSingletonScope()
    container.bind(MintPassIndexerService).toSelf().inSingletonScope()
    container.bind(TeamMintPassService).toSelf().inSingletonScope()

    container.bind(PlayerService).toSelf().inSingletonScope()
    container.bind(SchemaService).toSelf().inSingletonScope()
    container.bind(OwnerService).toSelf().inSingletonScope()
    container.bind(SeedService).toSelf().inSingletonScope()
    container.bind(StatService).toSelf().inSingletonScope()
    container.bind(ImageService).toSelf().inSingletonScope()
    container.bind(UniverseService).toSelf().inSingletonScope()
    container.bind(ConnectService).toSelf().inSingletonScope()
    container.bind(ASCIIService).toSelf().inSingletonScope()
    container.bind(DeployService).toSelf().inSingletonScope()
    container.bind(DiamondService).toSelf().inSingletonScope()
    container.bind(GameService).toSelf().inSingletonScope()
    container.bind(SimSharedService).toSelf().inSingletonScope()
    container.bind(TeamMarketOfferService).toSelf().inSingletonScope()

    container.bind("WalletService").to(NodeWalletServiceImpl).inSingletonScope()
    container.bind(IPFSService).toSelf().inSingletonScope()
    container.bind(BlockService).toSelf().inSingletonScope()
    container.bind(ContractStateService).toSelf().inSingletonScope()
    container.bind(ProcessedTransactionService).toSelf().inSingletonScope()
    container.bind(UniverseIndexerService).toSelf().inSingletonScope()
    container.bind(StadiumService).toSelf().inSingletonScope()
    container.bind(HuggingFaceService).toSelf().inSingletonScope()

    container.bind(TransactionService).toSelf().inSingletonScope()
    container.bind(LeagueService).toSelf().inSingletonScope()
    container.bind(UserService).toSelf().inSingletonScope()
    container.bind(LadderService).toSelf().inSingletonScope()
    container.bind(TeamService).toSelf().inSingletonScope()
    container.bind(CityService).toSelf().inSingletonScope()
    container.bind(LineupService).toSelf().inSingletonScope()
    container.bind(SeasonService).toSelf().inSingletonScope()
    container.bind(FinanceService).toSelf().inSingletonScope()
    container.bind(TeamLeagueSeasonService).toSelf().inSingletonScope()
    container.bind(PlayerLeagueSeasonService).toSelf().inSingletonScope()
    container.bind(NotificationService).toSelf().inSingletonScope()
    container.bind(ScheduleService).toSelf().inSingletonScope()

    container.bind(ChatGPTService).toSelf().inSingletonScope()
    container.bind(OffchainEventService).toSelf().inSingletonScope()
    container.bind(AirdropService).toSelf().inSingletonScope()
    container.bind(TeamQueueService).toSelf().inSingletonScope()
    container.bind(GameSharedService).toSelf().inSingletonScope()
    container.bind(TeamSharedService).toSelf().inSingletonScope()
    container.bind(PlayerSharedService).toSelf().inSingletonScope()
    container.bind(TeamTransactionService).toSelf().inSingletonScope()

    container.bind<TeamRepository>("TeamRepository").to(TeamRepository).inSingletonScope()
    container.bind<PlayerRepository>("PlayerRepository").to(PlayerRepository).inSingletonScope()
    container.bind<OwnerRepository>("OwnerRepository").to(OwnerRepository).inSingletonScope()
    container.bind<GameRepository>("GameRepository").to(GameRepository).inSingletonScope()
    container.bind<AnimationRepository>("AnimationRepository").to(AnimationRepository).inSingletonScope()
    container.bind<ImageRepository>("ImageRepository").to(ImageRepository).inSingletonScope()
    container.bind<UniverseRepository>("UniverseRepository").to(UniverseRepository).inSingletonScope()
    container.bind<ConnectLinkRepository>("ConnectLinkRepository").to(ConnectLinkRepository).inSingletonScope()
    container.bind<LeagueRepository>("LeagueRepository").to(LeagueRepository).inSingletonScope()
    container.bind<NotificationRepository>("NotificationRepository").to(NotificationRepository).inSingletonScope()

    container.bind<BlockRepository>("BlockRepository").to(BlockRepository).inSingletonScope()
    container.bind<ContractStateRepository>("ContractStateRepository").to(ContractStateRepository).inSingletonScope()
    container.bind<ProcessedTransactionRepository>("ProcessedTransactionRepository").to(ProcessedTransactionRepository).inSingletonScope()
    container.bind<TransactionRepository>("TransactionRepository").to(TransactionRepository).inSingletonScope()

    container.bind<UserRepository>("UserRepository").to(UserRepository).inSingletonScope()
    container.bind<StadiumRepository>("StadiumRepository").to(StadiumRepository).inSingletonScope()
    container.bind<CityRepository>("CityRepository").to(CityRepository).inSingletonScope()
    container.bind<LadderChallengeRepository>("LadderChallengeRepository").to(LadderChallengeRepository).inSingletonScope()
    container.bind<GameTeamRepository>("GameTeamRepository").to(GameTeamRepository).inSingletonScope()
    container.bind<GamePlayerRepository>("GamePlayerRepository").to(GamePlayerRepository).inSingletonScope()
    container.bind<TeamMarketOfferRepository>("TeamMarketOfferRepository").to(TeamMarketOfferRepository).inSingletonScope()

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


    let provider:JsonRpcProvider

    if (process.env.PROVIDER_LINK?.length > 0) {
      let chainId = parseInt(process.env.PROVIDER_CHAIN_ID) || 1
      provider = new ethers.JsonRpcProvider(process.env.PROVIDER_LINK, Network.from(chainId), { staticNetwork: Network.from(chainId) })
    } else {
      provider = new ethers.JsonRpcProvider("http://127.0.0.1:8545")
    }


    let adminWalletAddress:string = process.env.ADMIN_ADDRESS

    if (!adminWalletAddress && process.env.ENV_NAME == "development") {
        adminWalletAddress = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
    }


    let minterWallet:Wallet
    let minterWalletAddress:string

    //Load wallet
    if (process.env.MINTER_WALLET_KEY?.length > 0) {
        minterWallet = new Wallet(process.env.MINTER_WALLET_KEY, provider)
    } else {

        if (process.env.ENV_NAME == "development") {
            //Load wallet
            minterWallet = new Wallet("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", provider)
            //0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
            console.log(`Using default minter test wallet: ${minterWallet.address}`)
        }

    }

    minterWalletAddress = minterWallet?.address

    if (!minterWalletAddress) {
        throw new Error("Minter wallet not configured.")
    }


    container.bind("provider").toConstantValue(provider)
    container.bind("adminWalletAddress").toConstantValue(adminWalletAddress)

    container.bind("wallet").toConstantValue(minterWallet)
    container.bind("minterWalletAddress").toConstantValue(minterWalletAddress)

    const schemaService = container.get(SchemaService)

    try {
        await schemaService.load()
    } catch (ex) {
        container = undefined
        throw ex
    }

    return container
}

const setDiamondsAddress = (diamonds) => {
    _diamondsAddress = diamonds
}

const setUniverse = (universe) => {
    _universe = universe
}

const setFees = (fees:Fees) => {
    _fees = fees
}

const setConfig = (config:any) => {
    _config = config
}


export {
    getContainer, container, setDiamondsAddress, setFees, setUniverse, setConfig
}