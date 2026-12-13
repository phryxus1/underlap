// Page registry: the single list that drives the navigation and the router.
// To add a page: write js/pages/<name>.js, add an entry here, and switch its
// flag on in js/flags.js when it is ready.
import { FLAGS } from "../flags.js";
import { IconOverview, IconPlayers, IconPlanner, IconFixtures, IconChart, IconHistory, IconTrophy, IconWhistle, IconTag, IconStar, IconShirt } from "../components/icons.js";
import { OverviewPage } from "./overview.js";
import { PlayersPage } from "./players.js";
import { PlannerPage } from "./planner.js";
import { FixturesPage } from "./fixtures.js";
import { ProjectionsPage } from "./projections.js";
import { HistoryPage } from "./history.js";
import { LeaguePage } from "./league.js";
import { LivePage } from "./live.js";
import { PricesPage } from "./prices.js";
import { TemplatePage } from "./template.js";
import { TeamsPage } from "./teams.js";

const ALL_PAGES = [
  { id: "overview", path: "", label: "Overview", icon: IconOverview, component: OverviewPage },
  { id: "players", path: "players", label: "Players", icon: IconPlayers, component: PlayersPage },
  { id: "planner", path: "planner", label: "Planner", icon: IconPlanner, component: PlannerPage },
  { id: "fixtures", path: "fixtures", label: "Fixtures", icon: IconFixtures, component: FixturesPage },
  { id: "teams", path: "teams", label: "Teams", icon: IconShirt, component: TeamsPage },
  { id: "projections", path: "matches", label: "Matches", icon: IconChart, component: ProjectionsPage },
  { id: "live", path: "gameweek", label: "Gameweek", icon: IconWhistle, component: LivePage },
  { id: "prices", path: "prices", label: "Prices", icon: IconTag, component: PricesPage },
  { id: "history", path: "season", label: "My season", icon: IconHistory, component: HistoryPage },
  { id: "league", path: "league", label: "League", icon: IconTrophy, component: LeaguePage },
  { id: "template", path: "top", label: "Top 1K", icon: IconStar, component: TemplatePage },
];

/** Pages whose feature flag is on, in navigation order. */
export const PAGES = ALL_PAGES.filter((p) => FLAGS[p.id]);

/** Route string ("" or "players") -> page; unknown or disabled routes fall back to the first page. */
export function pageForRoute(route) {
  return PAGES.find((p) => p.path === route) || PAGES[0];
}
