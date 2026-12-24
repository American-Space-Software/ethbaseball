// import "core-js/stable"
import "regenerator-runtime/runtime"
import "reflect-metadata"

import fs from "fs"
import seedrandom from "seedrandom"
import glicko2 from "glicko2"

import { Container } from "inversify";

import { Network, ethers } from "ethers"
import readline from 'readline-promise'
import type { Database } from "better-sqlite3"

import { DiamondService } from '../src/service/diamond-service.js';
import { OwnerService } from "../src/service/data/owner-service.js";
import { CityService } from "../src/service/data/city-service.js";

import { SchemaService } from "../src/service/data/schema-service.js";
import { GameService } from "../src/service/data/game-service.js";

import { SeedService } from "../src/service/data/seed-service.js";
import { LineupService } from "../src/service/lineup-service.js";
import { AirdropService } from "../src/service/airdrop-service.js";
import { GameSharedService } from "../src/service/shared/game-shared-service.js";

import { PlayerRepository } from "../src/repository/player-repository.js";
import { TeamRepository } from "../src/repository/team-repository.js";
import { LeagueRepository } from "../src/repository/league-repository.js";
import { GameRepository } from "../src/repository/game-repository.js";

import { PlayerService } from "../src/service/data/player-service.js";
import { OwnerRepository } from "../src/repository/owner-repository.js";
import { ScheduleService } from "../src/service/schedule-service.js";

import { UniverseService } from "../src/service/universe-service.js";
import { ConnectService } from "../src/service/connect-service.js";
import { IPFSService } from "../src/service/ipfs-service.js";
import { ProcessedTransactionService } from "../src/service/data/processed-transaction-service.js";
import { UniverseIndexerService } from "../src/service/universe-indexer-service.js"

import { ConnectLinkRepository } from "../src/repository/connect-link-repository.js";

import { NotificationService } from "../src/service/data/notification-service.js";

import { UserIOService } from "../src/service/userio-service.js";

import { UserRepository } from "../src/repository/user-repository.js";

import { TeamMintPassRepository } from "../src/repository/team-mint-pass-repository.js";
import { TeamMintPassService } from "../src/service/data/team-mint-pass-service.js";

import { DiamondMintPassRepository } from "../src/repository/diamond-mint-pass-repository.js";
import { DiamondMintPassService } from "../src/service/data/diamond-mint-pass-service.js";

import { StatService } from "../src/service/stat-service.js";
import { ASCIIService } from "../src/service/ascii-service.js";
import { PlayerSharedService } from "../src/service/shared/player-shared-service.js";

import { BlockService } from "../src/service/data/block-service.js";
import { ContractStateService } from "../src/service/data/contract-state-service.js";

import { UniverseRepository } from "../src/repository/universe-repository.js";
import { Universe } from "../src/repository/dtos.js";

import { TransactionService } from "../src/service/transaction-service.js"


const contractsPath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../contracts.json'
);
const c = JSON.parse(fs.readFileSync(contractsPath, 'utf8'))


import { BlockRepository } from "../src/repository/block-repository.js";
import { ContractStateRepository } from "../src/repository/contract-state-repository.js";
import { NotificationRepository } from "../src/repository/notification-repository.js";

import { ProcessedTransactionRepository } from "../src/repository/processed-transaction-repository.js";
import { TransactionRepository } from "../src/repository/transaction-repository.js";
import { NodeWalletServiceImpl } from "../src/service/node-wallet-service.js";

import { LadderChallengeRepository } from "../src/repository/ladder-challenge-repository.js";

import { ImageRepository } from "../src/repository/image-repository.js";

import { GameTeamRepository } from "../src/repository/game-team-repository.js";

import { GamePlayerRepository } from "../src/repository/game-player-repository.js";

import { StadiumRepository } from "../src/repository/stadium-repository.js";

import { TeamQueueRepository } from "../src/repository/team-queue-repository.js";

import { CityRepository } from "../src/repository/city-repository.js";

import { SeasonRepository } from "../src/repository/season-repository.js";

import { AnimationRepository } from "../src/repository/animation-repository.js";
import { ImageService } from "../src/service/data/image-service.js";
import { LeagueService } from "../src/service/data/league-service.js";
import { UserService } from "../src/service/data/user-service.js";
import { TeamService } from "../src/service/data/team-service.js";
import { StadiumService } from "../src/service/data/stadium-service.js";

import { createHelia } from 'helia'

import { FsBlockstore } from 'blockstore-fs'
import { FsDatastore } from 'datastore-fs'

import { Eta } from "eta"

import dayjs from "dayjs"
import localizedFormat from 'dayjs/plugin/localizedFormat.js'

import relativeTime from 'dayjs/plugin/relativeTime.js'

import { GameHitResultRepository } from "../src/repository/game-hit-result-repository.js"

import { GamePitchResultRepository } from "../src/repository/game-pitch-result-repository.js"

import { ChatGPTService } from "../src/service/chatgpt-service.js"
import { OffchainEventService } from "../src/service/data/offchain-event-service.js"

import { OffchainEventRepository } from "../src/repository/offchain-event-repository.js"

import { SignatureTokenRepository } from "../src/repository/signature-token-repository.js"

import { TeamLeagueSeasonRepository } from "../src/repository/team-league-season-repository.js"

import { PlayerLeagueSeasonRepository } from "../src/repository/player-league-season-repository.js"

import { TeamMarketOfferRepository } from "../src/repository/team-market-offer-repository.js"


import { SignatureTokenService } from "../src/service/data/signature-token-service.js"
import { HuggingFaceService } from "../src/service/hugging-face-service.js"
import { fileURLToPath } from "url"
import { dirname, join } from "path"
import { FinanceService } from "../src/service/finance-service.js"
import { SeasonService } from "../src/service/data/season-service.js"
import { TeamQueueService } from "../src/service/data/team-queue-service.js"

import { TeamLeagueSeasonService } from "../src/service/data/team-league-season-service.js"
import { PlayerLeagueSeasonService } from "../src/service/data/player-league-season-service.js"
import { LadderService } from "../src/service/ladder-service.js"
import { ChatGPTAPI } from 'chatgpt'
import { OpenAI } from 'openai'
import { Alchemy } from "alchemy-sdk";
import { AbiPayloadService } from "../src/service/abi-payload-service.js"
import { TeamSharedService } from "../src/service/shared/team-shared-service.js"
import { TeamTransactionService } from "../src/service/data/team-transaction-service.js"
import { TeamMarketOfferService } from "../src/service/data/team-market-offer-service.js"

dayjs.extend(relativeTime)
dayjs.extend(localizedFormat)


import utc from "dayjs/plugin/utc.js"
import timezone from "dayjs/plugin/timezone.js"
import { SimSharedService } from "../src/service/shared/sim-shared-service.js"
import { WIN_EXPECTANCY_CHART } from "../src/service/enums.js"
import { TeamComponentService } from "baseball-sim-engine/presentation";

import { LoginWebService } from "../src/web/service/login-web-service.js"
import { TeamWebService } from "../src/web/service/team-web-service.js"
import { GameWebService } from "../src/web/service/game-web-service.js"
import { SocketWebService } from "../src/web/service/socket-web-service.js"
import { DiscordService } from "../src/service/discord-service.js"
import { TeamRosterComponentService } from "../src/web/service/team-roster-component-service.js"

dayjs.extend(utc)
dayjs.extend(timezone)


let container: Container

function getContainer(command?: GetContainerCommand) {

  container = new Container()
  const testContainer = container

  const chatGPTAPI = new ChatGPTAPI({
    apiKey: process.env.OPENAI_API_KEY || ""
  })

  const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY
  })

  const alchemy = new Alchemy({
      apiKey: process.env.ALCHEMY_API_KEY
  })

  container.bind("alchemy").toConstantValue(alchemy)

  container.bind("provider").toConstantValue(() => {

    if (command?.alchemy) {
      return new ethers.JsonRpcProvider(`https://eth-mainnet.g.alchemy.com/v2/${command.alchemy}`, Network.from(1), { staticNetwork: Network.from(1) })
    }

  })

  container.bind("databasePath").toConstantValue(":memory:")

  container.bind<Database>("database").toDynamicValue(() => {
    return testContainer.get(SchemaService).getDatabase()
  })

  container.bind('rlp').toConstantValue(async () => {
    return readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true
    })
  })

  function contracts() {
    return c
  }

  container.bind("chatGPTAPI").toConstantValue(chatGPTAPI)
  container.bind("openai").toConstantValue(openai)

  container.bind("contracts").toConstantValue(contracts())
  container.bind("framework7").toConstantValue({})
  container.bind("wallet").toConstantValue({})

  container.bind("getDiamondsAddress").toConstantValue(() => {
  })

  container.bind("getFees").toConstantValue(() => {
  })

  container.bind("config").toConstantValue(() => {
    return {
      publicPath: `${process.env.INIT_CWD}/test/public`
    }
  })

  container.bind("helia").toConstantValue(async () => {

    const blockstore = new FsBlockstore('./data/ipfs/blockstore')
    const datastore = new FsDatastore('./data/ipfs/datastore')

    await datastore.open()
    await blockstore.open()

    const helia = await createHelia({
      blockstore: blockstore,
      datastore: datastore
    })

    //Don't do networking in browser
    await helia.libp2p.stop()

    console.log("IPFS initialized")

    return helia

  })

  container.bind("dayjs").toConstantValue(dayjs)


  let universe: Universe

  container.bind("universe").toConstantValue(() => {

    if (universe) return universe

    universe = {
      _id: "test",
      adminAddress: "",
      minterAddress: "",
      diamondAddress: null,
      name: "test",
      symbol: "TEST",
      ipfsCid: null,
      descriptionMarkdown: null,
      coverImageId: null,
      currentDate: null,
      dateCreated: null,
      lastUpdated: null
    }

    return universe

  })


  let eta

  if (!eta) {
      eta = new Eta()
  }

  container.bind("eta").toConstantValue(eta)
  container.bind('discord').toConstantValue({})
  container.bind("winExpectancyChart").toConstantValue(WIN_EXPECTANCY_CHART)


  container.bind<PlayerRepository>("PlayerRepository").to(PlayerRepository).inSingletonScope()
  container.bind<TeamRepository>("TeamRepository").to(TeamRepository).inSingletonScope()
  container.bind<LeagueRepository>("LeagueRepository").to(LeagueRepository).inSingletonScope()

  container.bind<GameRepository>("GameRepository").to(GameRepository).inSingletonScope()
  container.bind<OwnerRepository>("OwnerRepository").to(OwnerRepository).inSingletonScope()
  container.bind<GameTeamRepository>("GameTeamRepository").to(GameTeamRepository).inSingletonScope()
  container.bind<GamePlayerRepository>("GamePlayerRepository").to(GamePlayerRepository).inSingletonScope()
  container.bind<TeamMarketOfferRepository>("TeamMarketOfferRepository").to(TeamMarketOfferRepository).inSingletonScope()

  container.bind<AnimationRepository>("AnimationRepository").to(AnimationRepository).inSingletonScope()
  container.bind<ImageRepository>("ImageRepository").to(ImageRepository).inSingletonScope()
  container.bind<StadiumRepository>("StadiumRepository").to(StadiumRepository).inSingletonScope()
  container.bind<TeamQueueRepository>("TeamQueueRepository").to(TeamQueueRepository).inSingletonScope()

  container.bind<UniverseRepository>("UniverseRepository").to(UniverseRepository).inSingletonScope()
  container.bind<ConnectLinkRepository>("ConnectLinkRepository").to(ConnectLinkRepository).inSingletonScope()

  container.bind<BlockRepository>("BlockRepository").to(BlockRepository).inSingletonScope()
  container.bind<ContractStateRepository>("ContractStateRepository").to(ContractStateRepository).inSingletonScope()
  container.bind<ProcessedTransactionRepository>("ProcessedTransactionRepository").to(ProcessedTransactionRepository).inSingletonScope()
  container.bind<TransactionRepository>("TransactionRepository").to(TransactionRepository).inSingletonScope()
  container.bind<UserRepository>("UserRepository").to(UserRepository).inSingletonScope()
  container.bind<CityRepository>("CityRepository").to(CityRepository).inSingletonScope()
  container.bind<LadderChallengeRepository>("LadderChallengeRepository").to(LadderChallengeRepository).inSingletonScope()
  container.bind<SignatureTokenRepository>("SignatureTokenRepository").to(SignatureTokenRepository).inSingletonScope()
  container.bind<SeasonRepository>("SeasonRepository").to(SeasonRepository).inSingletonScope()

  container.bind<TeamLeagueSeasonRepository>("TeamLeagueSeasonRepository").to(TeamLeagueSeasonRepository).inSingletonScope()
  container.bind<PlayerLeagueSeasonRepository>("PlayerLeagueSeasonRepository").to(PlayerLeagueSeasonRepository).inSingletonScope()
  container.bind<DiamondMintPassRepository>("DiamondMintPassRepository").to(DiamondMintPassRepository).inSingletonScope()
  container.bind<TeamMintPassRepository>("TeamMintPassRepository").to(TeamMintPassRepository).inSingletonScope()

  container.bind<OffchainEventRepository>("OffchainEventRepository").to(OffchainEventRepository).inSingletonScope()

  container.bind<GameHitResultRepository>("GameHitResultRepository").to(GameHitResultRepository).inSingletonScope()
  container.bind<GamePitchResultRepository>("GamePitchResultRepository").to(GamePitchResultRepository).inSingletonScope()
  container.bind<NotificationRepository>("NotificationRepository").to(NotificationRepository).inSingletonScope()

  container.bind(AbiPayloadService).toSelf().inSingletonScope()

  container.bind(UserService).toSelf().inSingletonScope()
  container.bind(TeamTransactionService).toSelf().inSingletonScope()
  container.bind(TeamComponentService).toConstantValue(new TeamComponentService())
  container.bind(LoginWebService).toSelf().inSingletonScope()
  container.bind(TeamWebService).toSelf().inSingletonScope()
  container.bind(GameWebService).toSelf().inSingletonScope()
  container.bind(SocketWebService).toSelf().inSingletonScope()
  container.bind(TeamMarketOfferService).toSelf().inSingletonScope()
  container.bind(TeamRosterComponentService).toSelf().inSingletonScope()
  container.bind("eventTarget").toConstantValue({})
  container.bind("env").toConstantValue({})


  container.bind("WalletService").to(NodeWalletServiceImpl).inSingletonScope()
  container.bind(LeagueService).toSelf().inSingletonScope()
  container.bind(SignatureTokenService).toSelf().inSingletonScope()
  container.bind(ChatGPTService).toSelf().inSingletonScope()
  container.bind(TeamMintPassService).toSelf().inSingletonScope()
  container.bind(DiscordService).toSelf().inSingletonScope()
  container.bind(ScheduleService).toSelf().inSingletonScope()

  container.bind(DiamondService).toSelf().inSingletonScope()
  container.bind(GameService).toSelf().inSingletonScope()
  container.bind(PlayerService).toSelf().inSingletonScope()
  container.bind(OwnerService).toSelf().inSingletonScope()
  container.bind(SeedService).toSelf().inSingletonScope()
  container.bind(UserIOService).toSelf().inSingletonScope()
  container.bind(StatService).toSelf().inSingletonScope()
  container.bind(UniverseService).toSelf().inSingletonScope()
  container.bind(ConnectService).toSelf().inSingletonScope()
  container.bind(ASCIIService).toSelf().inSingletonScope()
  container.bind(IPFSService).toSelf().inSingletonScope()
  container.bind(SchemaService).toSelf().inSingletonScope()
  container.bind(BlockService).toSelf().inSingletonScope()
  container.bind(ContractStateService).toSelf().inSingletonScope()
  container.bind(ProcessedTransactionService).toSelf().inSingletonScope()
  container.bind(UniverseIndexerService).toSelf().inSingletonScope()
  container.bind(TransactionService).toSelf().inSingletonScope()
  container.bind(ImageService).toSelf().inSingletonScope()
  container.bind(CityService).toSelf().inSingletonScope()
  container.bind(TeamService).toSelf().inSingletonScope()
  container.bind(StadiumService).toSelf().inSingletonScope()
  container.bind(HuggingFaceService).toSelf().inSingletonScope()
  container.bind(LineupService).toSelf().inSingletonScope()
  container.bind(FinanceService).toSelf().inSingletonScope()
  container.bind(SeasonService).toSelf().inSingletonScope()
  container.bind(TeamLeagueSeasonService).toSelf().inSingletonScope()
  container.bind(PlayerLeagueSeasonService).toSelf().inSingletonScope()
  container.bind(LadderService).toSelf().inSingletonScope()
  container.bind(OffchainEventService).toSelf().inSingletonScope()
  container.bind(DiamondMintPassService).toSelf().inSingletonScope()
  container.bind(AirdropService).toSelf().inSingletonScope()
  container.bind(TeamQueueService).toSelf().inSingletonScope()
  container.bind(GameSharedService).toSelf().inSingletonScope()
  container.bind(TeamSharedService).toSelf().inSingletonScope()
  container.bind(PlayerSharedService).toSelf().inSingletonScope()
  container.bind(SimSharedService).toSelf().inSingletonScope()
  container.bind(NotificationService).toSelf().inSingletonScope()

  //Override the RNG
  let seedService: SeedService = container.get(SeedService)

  //@ts-ignore
  let rng = new seedrandom(4)

  seedService.getRNG = () => {
    return rng
  }

  if (!fs.existsSync(`${process.env.INIT_CWD}/test/public/animations`)) {
    fs.mkdirSync(`${process.env.INIT_CWD}/test/public/animations`, { recursive: true })
  }

  if (!fs.existsSync(`${process.env.INIT_CWD}/test/public/images`)) {
    fs.mkdirSync(`${process.env.INIT_CWD}/test/public/images`, { recursive: true })
  }

  if (!fs.existsSync(`${process.env.INIT_CWD}/test/public/metadata`)) {
    fs.mkdirSync(`${process.env.INIT_CWD}/test/public/metadata`, { recursive: true })
  }

  return container

}


interface GetContainerCommand {
  customContainer: Container
  alchemy: string
}

export {
  getContainer, container
}