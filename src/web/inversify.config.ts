import { Container } from "inversify";
import Framework7 from 'framework7';

import { TeamComponentService } from "baseball-sim-engine/presentation";

import dayjs from "dayjs"
import localizedFormat from 'dayjs/plugin/localizedFormat.js'

import relativeTime from 'dayjs/plugin/relativeTime.js'
dayjs.extend(relativeTime)
dayjs.extend(localizedFormat)

import utc from "dayjs/plugin/utc.js"
import timezone from "dayjs/plugin/timezone.js"

dayjs.extend(utc)
dayjs.extend(timezone)


import AppComponent from './components/app.f7.html'

import { BrowserProvider } from "ethers"


import { RoutingService } from './service/routing-service.js';
import { DiamondService } from '../service/diamond-service.js';

import { QueueService } from './service/queue-service.js';
import { WalletServiceImpl } from "../service/wallet-service.js";
import { UiService } from "../service/ui-service.js";

import { SeedService } from "../service/data/seed-service.js";
import { StatService } from "../service/stat-service.js";
import { PagingService } from "../service/paging-service.js";

import { HomeController } from "./controller/home-controller.js";
import { Fees } from "../dto/fees.js";

import c from '../../contracts.json' with { type: 'json' }



import Dialog from 'framework7/components/dialog'
import Popover from 'framework7/components/popover'
import Popup from 'framework7/components/popup'

import Stepper from 'framework7/components/stepper'
import Preloader from 'framework7/components/preloader'
import Toast from 'framework7/components/toast'
import Breadcrumbs from 'framework7/components/breadcrumbs'
import VirtualList from 'framework7/components/virtual-list'
import Checkbox from 'framework7/components/checkbox'
import Radio from 'framework7/components/radio'
import InfiniteScroll from 'framework7/components/infinite-scroll'
import SmartSelect from 'framework7/components/smart-select'
import Tabs from 'framework7/components/tabs'
import AutoComplete from 'framework7/components/autocomplete'
import SearchBar from 'framework7/components/searchbar'

import Input from 'framework7/components/input'
import Form from 'framework7/components/form'
import Accordion from 'framework7/components/accordion'
import Notification from 'framework7/components/notification'
import Picker from 'framework7/components/picker'
import Sheet from 'framework7/components/sheet'
import Swiper from 'framework7/components/swiper'
import Panel from 'framework7/components/panel'
import DataTable from 'framework7/components/data-table'

import Messages from 'framework7/components/messages'
import ProgressBar from 'framework7/components/progressbar'
import PullToRefresh from 'framework7/components/pull-to-refresh'
import Range from 'framework7/components/range'
import Toggle from 'framework7/components/toggle'


import { OwnerWebService } from "./service/owner-web-service.js";
import { PlayerWebService } from "./service/player-web-service.js";
import { TransactionWebService } from "./service/transaction-web-service.js";

Framework7.use([ Toggle, Range, PullToRefresh, ProgressBar, Messages, DataTable, Panel, Swiper, Sheet, Picker, Notification, Accordion, AutoComplete, Dialog, Popover, Stepper, Preloader, Toast, Breadcrumbs, VirtualList, Input, Checkbox, Radio, InfiniteScroll, SmartSelect, Popup, Tabs, SearchBar, Form])


import TransactionRow from './components/common/transaction-row.f7.html'
// import LeaderboardRows from './components/user/leaderboard-rows.f7.html'

import HitterStats from './components/player/hitter-stats.f7.html'
import HitterRatings from './components/player/hitter-ratings.f7.html'
import PitcherStats from './components/player/pitcher-stats.f7.html'
import PitcherRatings from './components/player/pitcher-ratings.f7.html'


import { PlayerController } from "./controller/player-controller.js";
import { OwnerPageWebService } from "./service/owner-page-web-service.js";
import { GameController } from "./controller/game-controller.js";
import { GameWebService } from "./service/game-web-service.js";
import { FieldService } from "./service/field-service.js";
import { LoginWebService } from "./service/login-web-service.js";
import { TeamController } from "./controller/team-controller.js";
import { TeamWebService } from "./service/team-web-service.js";
import { CityWebService } from "./service/city-web-service.js";

import { UniverseWebService } from "./service/universe-web-service.js";
import { LineupService } from "../service/lineup-service.js";
import { GameTransactionWebService } from "./service/game-transaction-web-service.js";
import { LeagueController } from "./controller/league-controller.js";
import { LeagueWebService } from "./service/league-web-service.js";
import { DiamondWebService } from "./service/diamond-web-service.js";
import { UserController } from "./controller/user-controller.js";
import { OffChainEventWebService } from "./service/off-chain-event-web-service.js";
import { ActivityController } from "./controller/activity-controller.js";
import { SocketWebService } from "./service/socket-web-service.js";
import { GameSharedService } from "../service/shared/game-shared-service.js";
import { TeamSharedService } from "../service/shared/team-shared-service.js";
import { QuillWebService } from "./service/quill-web-service.js";
import { PlayerSharedService } from "../service/shared/player-shared-service.js";
import { SimSharedService } from "../service/shared/sim-shared-service.js";
import { WIN_EXPECTANCY_CHART } from "../service/enums.js";
import { OfferWebService } from "./service/offer-web-service.js";
import { OfferController } from "./controller/offer-controller.js";
import { BoxscoreService } from "./service/boxscore-service.js";
import { TeamRosterComponentService } from "./service/team-roster-component-service.js";


Framework7.registerComponent("transaction-row", TransactionRow)
// Framework7.registerComponent("leaderboard-rows", LeaderboardRows)

Framework7.registerComponent("hitter-stats", HitterStats)
Framework7.registerComponent("hitter-ratings", HitterRatings)

Framework7.registerComponent("pitcher-stats", PitcherStats)
Framework7.registerComponent("pitcher-ratings", PitcherRatings)


let _diamondsAddress:string
let _universeAddress:string
let _fees:Fees
let _env

let container:Container

class GlobalEventTarget extends EventTarget {}

const eventTarget:GlobalEventTarget = new GlobalEventTarget()

async function getContainer(env, footerRoutes, leagues) {

    if (container) return container 

    // let result = await axios.get(`/env`)
    // let env = result.data

    setEnv(env)
    setDiamondsAddress(env.DIAMONDS_ADDRESS)

    container  = new Container()

    container.bind("footerRoutes").toConstantValue(footerRoutes)
    container.bind("leagues").toConstantValue(leagues)



    function framework7() {

        return new Framework7({
            el: '#app', // App root element
            name: 'Ethereum Baseball League', // App name
            theme: 'ios', 
            //@ts-ignore
            component: AppComponent,
            iosTranslucentBars: false,
            smartSelect: {
                openIn: 'popup',
            },
            darkMode: "auto",

            view: {
                iosSwipeBack: false,
                browserHistory: true,
                browserHistorySeparator: "",
                browserHistoryOnLoad: false,
                browserHistoryInitialMatch: false
            },

            colors: {
                primary: "#0A3161"
            },

            navbar: {
                hideOnPageScroll: true
            },

            toolbar: {
                hideOnPageScroll: true
            },

            popover: {
                closeByBackdropClick: true,
                closeByOutsideClick: true,
                closeOnEscape: true
            }

        })

    }

    function contracts() {
      return c
    }

    container.bind("eventTarget").toConstantValue(eventTarget)
    container.bind("framework7").toConstantValue(framework7())
    container.bind("contracts").toConstantValue(contracts())
    container.bind("dayjs").toConstantValue(dayjs)


    container.bind("provider").toConstantValue(async () => {

        if (typeof window !== "undefined" && window['ethereum']) {

          //@ts-ignore
          window.web3Provider = window.ethereum

          return new BrowserProvider(window['ethereum'])

        } 

    })


    container.bind("getDiamondsAddress").toConstantValue(() => {
        return _diamondsAddress
    })





    container.bind("setDiamondsAddress").toConstantValue(setDiamondsAddress)
    container.bind("setUniverseAddress").toConstantValue(setUniverseAddress)
    container.bind("setEnv").toConstantValue(setEnv)

    container.bind("getFees").toConstantValue(() => {
        return _fees
    })

    container.bind("env").toConstantValue(() => {
        return _env
    })

    container.bind("name").toConstantValue("")
    container.bind("discord").toConstantValue("https://discord.gg/wVxk6mNUDs")
    container.bind("winExpectancyChart").toConstantValue(WIN_EXPECTANCY_CHART)

    container.bind(HomeController).toSelf().inSingletonScope()
    container.bind(PlayerController).toSelf().inSingletonScope()
    container.bind(GameController).toSelf().inSingletonScope()
    container.bind(TeamController).toSelf().inSingletonScope()
    container.bind(LeagueController).toSelf().inSingletonScope()
    container.bind(UserController).toSelf().inSingletonScope()
    container.bind(ActivityController).toSelf().inSingletonScope()
    container.bind(OfferController).toSelf().inSingletonScope()


    container.bind("WalletService").to(WalletServiceImpl).inSingletonScope()
    container.bind(RoutingService).toSelf().inSingletonScope()
    container.bind(DiamondService).toSelf().inSingletonScope()
    container.bind(QueueService).toSelf().inSingletonScope()
    container.bind(UiService).toSelf().inSingletonScope()
    container.bind(SeedService).toSelf().inSingletonScope()
    container.bind(StatService).toSelf().inSingletonScope()
    container.bind(OwnerWebService).toSelf().inSingletonScope()
    container.bind(PlayerWebService).toSelf().inSingletonScope()
    container.bind(TransactionWebService).toSelf().inSingletonScope()
    container.bind(OwnerPageWebService).toSelf().inSingletonScope()
    container.bind(SocketWebService).toSelf().inSingletonScope()
    container.bind(OfferWebService).toSelf().inSingletonScope()

    container.bind(GameWebService).toSelf().inSingletonScope()
    container.bind(GameSharedService).toSelf().inSingletonScope()
    container.bind(FieldService).toSelf().inSingletonScope()
    container.bind(PagingService).toSelf().inSingletonScope()
    container.bind(LoginWebService).toSelf().inSingletonScope()
    container.bind(TeamWebService).toSelf().inSingletonScope()
    container.bind(CityWebService).toSelf().inSingletonScope()
    container.bind(UniverseWebService).toSelf().inSingletonScope()
    container.bind(DiamondWebService).toSelf().inSingletonScope()
    container.bind(TeamSharedService).toSelf().inSingletonScope()
    container.bind(PlayerSharedService).toSelf().inSingletonScope()
    container.bind(SimSharedService).toSelf().inSingletonScope()
    container.bind(BoxscoreService).toSelf().inSingletonScope()

    container.bind(GameTransactionWebService).toSelf().inSingletonScope()

    container.bind(TeamComponentService).toConstantValue(new TeamComponentService())
    container.bind(TeamRosterComponentService).toSelf().inSingletonScope()

    container.bind(LeagueWebService).toSelf().inSingletonScope()

    container.bind(LineupService).toSelf().inSingletonScope()
    container.bind(OffChainEventWebService).toSelf().inSingletonScope()
    container.bind(QuillWebService).toSelf().inSingletonScope()


    return container
}


const setEnv = (env) => {
    _env = env
}

const setDiamondsAddress = (diamonds) => {
    _diamondsAddress = diamonds
}

const setUniverseAddress = (universeAddress) => {
    _universeAddress = universeAddress
}

const setFees = (fees:Fees) => {
    _fees = fees
}


export {
    getContainer, container, setDiamondsAddress, setUniverseAddress, setFees, setEnv
}