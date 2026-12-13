# Underlap: a private FPL planner

Underlap runs two ways, both free:

- **As a website** you can open on your laptop or phone, at
  https://phryxus1.github.io/underlap/. GitHub downloads the FPL data every hour
  and publishes the site with GitHub Pages. One-time setup (3 minutes): the top
  of **`SETUP_WEBSITE.md`**.
- **On your own laptop**, offline-capable: it downloads data from the public
  Fantasy Premier League API and opens the site at `http://localhost:8000`.
  The rest of this file explains that way.

Current version: **0.18.0**. Working now: the data download, an overview of your
team, a sortable player table, Underlap's own points projections to the end of
the season, the planner with an automatic transfer suggester, a fixture ticker,
match projections, bonus points and defensive contributions, price changes,
your season history (including a luck and captaincy review) and your mini-league (with rivals' squads, ownership and
differentials), plus
switchable colour themes. More stats pages are planned (see `FEATURES.md`).

---

## Run it for the first time

### Step 1. Check you have Python

**Windows**

1. Press the Windows key, type `cmd`, press Enter. A black window opens.
2. Type `py --version` and press Enter.
3. If it prints `Python 3.9` or any higher number, go to Step 2.
4. If it says the command isn't recognised:
   - Go to <https://www.python.org/downloads/> and click the yellow **Download Python** button.
   - Open the downloaded file. **Tick the box "Add python.exe to PATH"** at the bottom of the first screen, then click **Install Now**.
   - Close the black window when the installer finishes.

**Mac**

1. Press Cmd+Space, type `Terminal`, press Enter.
2. Type `python3 --version` and press Enter.
3. If it prints `Python 3.9` or higher, go to Step 2.
4. If a pop-up offers to install "command line developer tools", click **Cancel**. Go to <https://www.python.org/downloads/>, click **Download Python**, open the downloaded file and click through the installer.

### Step 2. Unzip the project

- **Windows:** right-click `fpl-planner.zip`, choose **Extract All…**, then **Extract**. (Opening the zip and double-clicking files inside it will not work. It must be extracted.)
- **Mac:** double-click `fpl-planner.zip`.

Move the `fpl-planner` folder somewhere you'll find it again, for example Documents.

### Step 3. Start it

**Windows:** open the `fpl-planner` folder and double-click **`start.bat`**.
If a blue "Windows protected your PC" box appears, click **More info**, then **Run anyway**.

**Mac:** open the `fpl-planner` folder, **right-click `start.command`**, choose **Open**, then **Open** again.
You only need the right-click the first time. If macOS still refuses, open
**System Settings → Privacy & Security**, scroll down and click **Open Anyway** next to start.command.

A text window opens. The first run takes about a minute because it sets up a
private Python environment and downloads every gameweek so far. You'll see:

```
  Downloading FPL data...
    - Players, teams and rules
    - Fixtures
    ...
  Site running at http://127.0.0.1:8000/
```

Your browser then opens the site. **Keep the text window open** while you use the site.

### Step 4. Check it worked

- The top right of the site says **Updated just now** (not "Sample data").
- There is no yellow banner about sample data.
- The Overview page shows your team name and the Players page shows current prices.

If instead a banner says it couldn't reach the FPL API, the site still works
but shows the sample data that ships with the project. See Troubleshooting.

### Stopping and starting again

- **Stop:** close the text window (or click in it and press Ctrl+C).
- **Start again:** double-click `start.bat` / `start.command`. Later starts take a few seconds.
- **Fresh data while it's running:** click **Refresh data** in the site.

---

## Updating to a new version

When you get a new `fpl-planner.zip`:

1. Close the planner's text window if it is open.
2. Unzip the new file somewhere else (for example the Desktop).
3. In your **old** `fpl-planner` folder, copy the `history` folder and `config.json`.
4. Paste them into the **new** `fpl-planner` folder, replacing what is there.
5. Delete the old folder and use the new one from now on.

`history` holds your downloaded gameweeks and daily price snapshots. Keeping it
means the next start is fast and your price history carries on.

## Changing the look

- Click the **palette button** at the top right of the site and pick a theme: Floodlight, Chalk, Midnight, Claret, Programme or Cyber (red and black, with extra animations). The choice is remembered.
- To change which theme a fresh browser starts with, open `config.json` and change `"theme": "floodlight"` to another theme name in lower case.
- To change colours or add your own theme, open `site/css/themes.css` in a text editor. The instructions are at the top of that file. Save and reload the page.

## Using the planner

1. Click **Planner** in the menu. Your squad is on the pitch for the next gameweek; the tabs across the top are every gameweek to GW38 with projected points for each (scroll sideways; faded tabs are more than 10 weeks away and rough, and a "Chips reset" flag marks GW20, where the second set of chips starts).
2. **Make a transfer:** click a player, then **Transfer out**, then **Bring in** next to the player you want. The bank, free transfers and any points hit update straight away.
3. **Captain and bench:** click a starter and choose **Make captain**. To substitute, press the **⇅** arrows on a player, then the green arrows on the player to swap with.
4. **Chips:** choose one from the **Chip** list for that gameweek. Only chips you still have, in their allowed weeks, are listed.
5. **Let Underlap suggest:** in **Suggest transfers**, set how many gameweeks to plan and how many hits you accept, then click **Suggest transfers**. It takes a few seconds. Click **Use this plan** to copy the answer into your plan.
   - Click a player and **Always keep** to stop the suggester selling him; in the replacement list, **Never buy** stops it buying someone.
6. **Save your plan:** click **Save plan** and give it a name. Plans are kept in this browser. **Export** downloads a copy as a file; **Import** opens one.
7. If you've already made transfers on the FPL site for the next gameweek, make the same transfers in the first tab, and correct **Bank** and **Free transfers** at the top if they're different.

**Fixtures page:** pick any range of gameweeks with **From** and **to**. Under the ticker, the **Rotation finder** lists pairs of clubs whose fixtures alternate well (choose a position and price), and shows which one to start each week.

**Chip timing** (in the planner) shows the best weeks for Bench Boost and Triple Captain with your planned squad.

**Rate my team** compares your squad, unchanged, with the best squad the same money could buy over the next 5 gameweeks.


### More planner tools (v0.12–0.18)

- **Wildcard and Free Hit timing:** press a chip button; Underlap solves your plan once per possible week and ranks them. "Use" puts that plan in.
- **My own numbers:** select a player, open "My own numbers", and type your own points for a week or the minutes you expect. Cards you've edited show a `*`.
- **What if a match moves?:** pick a match and a new gameweek (or "no date yet") to see the blank and double it would make.
- **Compare plans:** tick saved plans to see them side by side, week by week.
- **Watchlist:** press ☆ next to any player (Players page or the transfer list); tick "Watchlist only" to filter.
- **Import projections (CSV)** (Players page, top): blend a projections file you downloaded yourself with Underlap's numbers.

## About the projections (xPts)

The Players page shows **xPts**: the points Underlap expects each player to
score. Hover over an xPts number to see where the points come from. The model
uses expected goals, minutes played, fixtures and FPL's injury flags. It does
not know about team news that FPL hasn't flagged, so treat it as a guide.

To see how accurate it has been on gameweeks already played, run this from the
`fpl-planner` folder (use `py` instead of `python3` on Windows):

```
python3 -m pipeline.model.backtest
```

## If double-clicking doesn't work

This always works, on both systems:

1. Open **Terminal** (Mac) or **Command Prompt** (Windows; press the Windows key, type `cmd`, Enter).
2. Type `cd ` (with a space after it), drag the `fpl-planner` folder into the window, press Enter.
3. Type `python3 run.py` (Mac) or `py run.py` (Windows), press Enter.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| "Python was not found" | Do Step 1 again. On Windows, make sure you ticked "Add python.exe to PATH", then restart the computer. |
| Banner: "Couldn't reach the FPL API" | Check your internet connection and click **Refresh data**. The text window shows the exact reason. If it says `HTTP 503`, FPL is updating (usual around deadlines and overnight UK time). Wait a few minutes. |
| The reason says `HTTP 403` | FPL refused the request. Open `config.json`, find `"user_agent"` and replace the text in quotes with `Mozilla/5.0`, save, then start again. |
| The reason mentions `CERTIFICATE_VERIFY_FAILED` | On a Mac, open Applications → the Python folder → double-click **Install Certificates.command**, then start again. |
| "Port 8000 is busy" | Something else is using that address. Underlap picks the next free one and prints the address to use. |
| The page says it can't be opened as a file | You opened `index.html` directly. Use `start.bat` / `start.command` instead. |
| Mac says start.command "could not be executed because you do not have appropriate access privileges" | Use "If double-clicking doesn't work" above, and in step 3 first run `chmod +x start.command`. |

When asking for help, copy the text from the text window. It says exactly which download failed and why.

---

## Settings (`config.json`)

Open it with Notepad or TextEdit. The useful ones:

| Setting | Meaning |
| --- | --- |
| `team_id` | Your FPL team ID (1738). |
| `league_id` | Your mini-league ID (336218). |
| `server.port` | The number in the site's address. Change it if 8000 is taken. |
| `server.open_browser` | `false` stops the browser opening automatically. |
| `fetch.delay_seconds` | Pause between downloads. Keep it at 0.5 or more to be polite to FPL's servers. |
| `appearance.theme` | The colour theme a fresh browser starts with. |
| `planner.transfer_hit_cost` | Points lost per extra transfer (4). FPL's API doesn't publish this, so it lives here. |
| `model.defensive_contribution_threshold` | Actions needed for defensive contribution points. Also not published by the API. |
| `heavy_jobs.top1k_sample.enabled` | `true` samples the top 1,000 managers once a day after a refresh (about 8 minutes in the background) for the **Top 1K** page. You can also start it from that page. |

## Extra commands

Run these from the `fpl-planner` folder (see "If double-clicking doesn't work" for how to get there). Use `py` instead of `python3` on Windows.

```
python3 run.py --sample        show the bundled sample data, no download
python3 run.py --no-fetch      open the site with the data already on disk
python3 run.py --fetch-only    download and build, don't open the site
python3 run.py --port 8010     use a different address
python3 -m unittest discover -s pipeline/tests -t .     run the tests
python3 -m pipeline.model.backtest                      check the projection model's accuracy
node --test "site/js/tests/*.test.js"                  planner and solver tests (needs Node.js 22, developers only)
```

## What's in the folder

```
start.command, start.bat   double-click launchers (Mac, Windows)
run.py                     sets up Python packages, downloads data, serves the site
config.json                your IDs and settings
pipeline/                  Python: download (fetch.py), build site data (build.py), local server (server.py), tests
pipeline/model/            the projection model
site/                      the website: plain HTML, CSS and JavaScript, no build step
site/data/                 the JSON files the site reads (rebuilt on every refresh)
history/                   kept between runs: downloaded API replies and a daily price snapshot
tools/                     optional screenshot script used when developing
README.md                  this file
HANDOFF.md                 project state and next steps, for whoever continues the build
FEATURES.md                every planned feature and which milestone it belongs to
DATA_SCHEMA.md             the shape of every file in site/data/
DECISIONS.md               why things were built the way they were
```

## Privacy

- The local server only listens on `127.0.0.1`, so other devices on your network cannot open the site.
- The only outside connections are to `fantasy.premierleague.com` (data) and the Premier League image servers (shirt images, with a built-in fallback when offline).
- No accounts, API keys, analytics or tracking.

Underlap is a personal project and is not affiliated with the Premier League or Fantasy Premier League.
