import { inject, injectable } from 'inversify';

import HomeComponent from '../components/home/home.f7.html'
import HomeLoggedInComponent from '../components/home/home-logged-in.f7.html'

import ConnectComponent from '../components/connect.f7.html'
import AboutComponent from '../components/about.f7.html'

import { ModelView } from '../../util/model-view.js';
import { routeMap } from '../../util/route-map.js';
import { UniverseWebService } from '../service/universe-web-service.js';
import { LoginWebService } from '../service/login-web-service.js';
import { TeamRosterComponentService } from '../service/team-roster-component-service.js';

import { RouteParameters } from '../service/routing-service.js';


@injectable()
class HomeController {

    constructor(
        @inject("discord") private discord:string,
        private universeWebService:UniverseWebService,
        private loginWebService:LoginWebService,
        private teamRosterComponentService:TeamRosterComponentService
    ) {}

    @routeMap("/")
    async showIndex(): Promise<ModelView> {

        let authInfo = await this.loginWebService.getAuthInfo(true)

        if (authInfo?._id) {

            return new ModelView(async (routeParams:RouteParameters) => {

                this.universeWebService.setStartDate(routeParams.routeTo?.query?.startDate, routeParams.routeTo)

                let startDate = this.universeWebService.getStartDate()

                let vm = await this.universeWebService.getHome(startDate)

                this.teamRosterComponentService.setLoadedTeam(vm.teamInfo, authInfo, startDate)

                return {
                    authInfo: authInfo,
                    vm: vm,
                    discord: this.discord
                }

            }, HomeLoggedInComponent)

        }

        return new ModelView(async (routeTo) => {
            return {}
        }, HomeComponent)

    }


    @routeMap("/connect")
    async showConnectStarted(): Promise<ModelView> {

        return new ModelView(async () => {
            return {
                discord: this.discord
            }
        }, ConnectComponent)

    }



    @routeMap("/about")
    async showAbout(): Promise<ModelView> {

        return new ModelView(async () => {
            return {
                discord: this.discord,
            }
        }, AboutComponent)

    }

}

export { HomeController }