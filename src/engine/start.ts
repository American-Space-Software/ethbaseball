import { Universe } from "../repository/dtos.js"
import { getContainer, setConfig, setDiamondsAddress, setFees, setUniverse } from "./inversify.config.js"

import { ProcessConfig } from "../process-config.js"

import { DeployService } from "../service/deploy-service.js"
import { DiamondService } from "../service/diamond-service.js"
import { UniverseService } from "../service/universe-service.js"
import { IPFSService } from "../service/ipfs-service.js"
import dayjs from "dayjs"
import { ERCIndexResult, UniverseIndexerService } from "../service/universe-indexer-service.js"
import { MintPassIndexerService } from "../service/mint-pass-indexer-service.js"
import { SchemaService } from "../service/data/schema-service.js"


import { v4 as uuidv4 } from 'uuid';
import { DiscordService } from "../service/discord-service.js"
import { NotificationService } from "../service/data/notification-service.js"
import { TeamTransactionService } from "../service/data/team-transaction-service.js"



let startEngine = async () => {

  const SIM_DATE = process.env.SIM_DATE ? dayjs(process.env.SIM_DATE).toDate() : new Date(new Date().toUTCString())
  const SECONDS_BETWEEN_INDEXES = process.env.SECONDS_BETWEEN_INDEXES ?  parseInt(process.env.SECONDS_BETWEEN_INDEXES) : 30
  const SECONDS_BETWEEN_MINT_PASS_SIGNINGS = process.env.SECONDS_BETWEEN_MINT_PASS_SIGNINGS  ? parseInt(process.env.SECONDS_BETWEEN_MINT_PASS_SIGNINGS) : 5
  const SECONDS_BETWEEN_DISCORD_NOTIFICATIONS = process.env.SECONDS_BETWEEN_DISCORD_NOTIFICATIONS ? parseInt(process.env.SECONDS_BETWEEN_DISCORD_NOTIFICATIONS) : 5
  const BLOCK_CONFIRMATIONS = process.env.BLOCK_CONFIRMATIONS  ? parseInt(process.env.BLOCK_CONFIRMATIONS) : 35
  const DISCORD_TOKEN = process.env.DISCORD
  const DISCORD_PLAY_CHANNEL_ID = process.env.DISCORD_PLAY_CHANNEL_ID
  const DISCORD_MARKETPLACE_CHANNEL_ID = process.env.DISCORD_MARKETPLACE_CHANNEL_ID  
  const WEB = process.env.WEB

  //@ts-ignore
  const version = VERSION

  console.log(`
*******************************************
* EBL engine starting ${version}              *
* *****************************************
`)

  let config = await ProcessConfig.getConfig()

  let container = await getContainer()
 
  let schemaService: SchemaService = container.get(SchemaService)
  await schemaService.load()
  let deployService: DeployService = container.get(DeployService)
  let diamondService: DiamondService = container.get(DiamondService)
  let universeService: UniverseService = container.get(UniverseService)
  let mintPassIndexerService: MintPassIndexerService = container.get(MintPassIndexerService)
  let universeIndexerService: UniverseIndexerService = container.get(UniverseIndexerService)
  let notificationService:NotificationService = container.get(NotificationService)
  let minterWalletAddress: string = container.get("minterWalletAddress")
  let adminWalletAddress:string = container.get("adminWalletAddress")
  let teamTransactionService:TeamTransactionService = container.get(TeamTransactionService)

  let discordService:DiscordService = container.get(DiscordService)

  console.log(`Loaded admin wallet ${adminWalletAddress} with minter wallet ${minterWalletAddress}`)
  
  if (config.clear) {

    console.time('Clearing processed transaction data...')

    schemaService.transaction(() => {
      const database = schemaService.getDatabase()
      database.exec(`
        UPDATE diamond_mint_pass SET processedTransactionId = NULL;
        UPDATE processed_event SET offChainEventId = NULL;
        DELETE FROM offchain_event WHERE processedEventId IS NOT NULL;
        DELETE FROM processed_event;
        DELETE FROM processed_transaction_token;
        DELETE FROM processed_transaction_trader;
        DELETE FROM processed_transaction;
        DELETE FROM contract_state;
        DELETE FROM owner;
      `)
    })

    console.timeEnd('Clearing processed transaction data...')

  }


  //First load the universe.
  let universe: Universe

  schemaService.transaction(() => {
  

        universe = universeService.getActive()

        if (!universe) {

          universe = {
            _id: uuidv4(),
            name: "Ethereum Baseball League",
            symbol: "EBLD",
            currentDate: SIM_DATE.toISOString(),
            adminAddress: adminWalletAddress,
            minterAddress: minterWalletAddress,
            diamondAddress: null,
            ipfsCid: null,
            descriptionMarkdown: null,
            coverImageId: null,
            dateCreated: null,
            lastUpdated: null
          }

          //Make sure we have leagues/teams, etc.
          universeService.setup(universe, config)

          universe = universeService.put(universe)

        }


  })

  if (!universe) throw new Error("Unable to load or create universe.")

  console.log(`Universe loaded: ${universe._id}`)


  //If config.diamonds is passed in always use that. Also for now we assume it exists.
  if (config.diamonds) {
    universe.diamondAddress = config.diamonds
  }

  //If we still don't have an address then deploy a new contract.
  if (!universe.diamondAddress) {
    universe.diamondAddress = await deployService.deployDiamonds(adminWalletAddress, minterWalletAddress)
    console.log(`Diamonds deployed at ${universe.diamondAddress}`)

  }

  console.log(`Connecting to Diamonds: ${universe.diamondAddress}`)
  setDiamondsAddress(universe.diamondAddress)

  //Make sure the universe row has the latest for all these
  universe.adminAddress = adminWalletAddress
  universe.minterAddress = minterWalletAddress

  await universeService.put(universe)


  setConfig(config)

  setUniverse(universe)

  try {
    console.log(`Bot Diamond balance: ${await diamondService.getBalance(adminWalletAddress)}`)
  } catch(ex) {
    console.log(ex)
  }





  //Start a sync process. 
  await universeIndexerService.init(diamondService.diamondsContract, BLOCK_CONFIRMATIONS)
  

  const notificationLoop = async () => {
  
      await notificationService.processPending()

      console.log(`Notification loop complete...waiting...`)


      setTimeout(async () => { await notificationLoop() }, SECONDS_BETWEEN_DISCORD_NOTIFICATIONS*1000)

  }

  const mintPassLoop = async () => {

    //Sign mint passes
    await mintPassIndexerService.processUnsignedMintPasses()

    console.log(`Mint pass loop complete...waiting...`)

    setTimeout(async () => { await mintPassLoop() }, SECONDS_BETWEEN_MINT_PASS_SIGNINGS*1000)

  }
  
  const indexerLoop = async () => {

    let indexResult:ERCIndexResult

    do {
      indexResult = await universeIndexerService.runUniverseIndexer()
    } while(indexResult.blockNumber && indexResult.blockNumber != indexResult.endBlock);


    console.log(`Indexer loop complete...waiting...`)

    setTimeout(async () => { await indexerLoop() }, SECONDS_BETWEEN_INDEXES*1000)
  }

  const startupTasks = async () => {

    // await teamTransactionService.fillAllRosters()
    


    //Make sure that players have percentile ratings. 
    // await playerService.updateAllPercentileRatings()

    // console.log(`Updated player percentile ratings`)

    //Make sure owner off-chain balances are up to date
    // await ownerService.syncOffChainBalances()

    // console.log(`Sync offchain diamond balances`)

  }

  const discordStartLoop = async () => {

    if (!DISCORD_TOKEN || !DISCORD_PLAY_CHANNEL_ID) {
      console.log(`Discord not configured. Skipping.`)
      return
    }

    let waitMs = 60*1000

    try {

      console.log(`Starting discord service.`)

      await discordService.start(DISCORD_TOKEN, DISCORD_PLAY_CHANNEL_ID, DISCORD_MARKETPLACE_CHANNEL_ID, WEB, async () => { })

      await notificationLoop()

    } catch(ex:any) {

      const resetMs = discordService.getDiscordSessionResetMs(ex)

      if (resetMs) {
        waitMs = Math.max(0, resetMs - Date.now()) + 5000
        console.log( `Discord session limit hit. Waiting until ${new Date(resetMs).toISOString()}` )
      } else {
        console.log(`Discord failed to start: ${ex?.message ?? ex}`)
      }

    }


    if (!discordService.isStarted) {
      setTimeout(async () => { await discordStartLoop() }, waitMs)
    }


    

  }


  await startupTasks()
  // await gameSummaryLoop() 
  await indexerLoop()
  await mintPassLoop()
  await discordStartLoop()


  console.log(`
    *******************************************
    * EBL engine started ${version}             *
    * *****************************************`)

}


let createCar = async () => {

  let config = await ProcessConfig.getConfig()

  let container = await getContainer()

  
  let universeService: UniverseService = container.get(UniverseService)
  let schemaService: SchemaService = container.get(SchemaService)
  let ipfsService:IPFSService = container.get(IPFSService)

  await schemaService.load()
  await ipfsService.init()


  let universe:Universe = await universeService.get(config.universe)

  let cid = await universeService.syncMetadata(universe, config)

  console.log(cid)

}


export {
    startEngine, createCar
}











  // const gameSummaryLoop = async () => {

  //   //Generate game summaries 
  //   let games:Game[]

  //   do {

  //     games = await gameService.getNoSummary({ limit: 25, offset: 0 })

  //     for (let game of games) {

  //         if (!game.isComplete) continue

  //         let playByPlay = gameService.getPlayByPlay(game).filter( p => p.play?.result != undefined)
        
  //         //Add metadata
  //         for (let play of playByPlay) {
  //           let metadata = gameService.getPlayMetadata(game, play.play )
  //           play.meta = metadata
  //         }

  //         let descriptions = JSON.parse(JSON.stringify(playByPlay)).reverse().map ( p => { return { description: p.descriptions.find( d => d.type == "RESULT")?.text, meta: p.meta}})

  //         let linescore = gameService.getLineScore(game)

  //         let linescoreVM = {
  //           away: {
  //             name: linescore.away.shift(),
  //             errors: linescore.away.pop(),
  //             hits: linescore.away.pop(),
  //             runs: linescore.away.pop(),
  //             innings: linescore.away
  //           },

  //           home: {
  //             name: linescore.home.shift(),
  //             errors: linescore.home.pop(),
  //             hits: linescore.home.pop(),
  //             runs: linescore.home.pop(),
  //             innings: linescore.home
  //           }
  //         }


  //         console.log(`Generating game summary for game ${game._id}`)
  //         game.summary = await chatGPTService.generateGameRecapDelta(descriptions, linescoreVM, dayjs(game.gameDate).format("YYYY-MM-DD"))
        
  //         game.changed("summary", true)

  //         await gameService.put(game)


  //     }

  //   } while(games.length < 1);


  //   console.log(`Game summary loop complete...waiting...`)

  //   setTimeout(async () => { await gameSummaryLoop() }, SECONDS_BETWEEN_INDEXES*1000)

  // }