"""Developer tool: screenshot the key pages and report JavaScript errors.

Not needed to run the planner. Requires:  pip install playwright  and Chrome/Chromium.

  1. In one terminal:   python3 run.py --sample --no-browser --port 8123
  2. In another:        python3 tools/screenshot.py http://127.0.0.1:8123/
     Optional: name the shots to take, e.g.  ... overview-dark players-phone

PNG files are written to tools/shots/. Add a row to SHOTS for each new page.
"""
import asyncio
import os
import shutil
import sys
from pathlib import Path

from playwright.async_api import async_playwright

OUT = Path(__file__).resolve().parent / "shots"
CHROME = os.environ.get("CHROME_PATH") or shutil.which("google-chrome") or shutil.which("chromium")

# (name, route, width, height, theme)
SHOTS = [
    ("overview-floodlight", "#/", 1440, 900, "floodlight"),
    ("players-floodlight", "#/players", 1440, 900, "floodlight"),
    ("overview-chalk", "#/", 1440, 900, "chalk"),
    ("players-midnight", "#/players", 1440, 900, "midnight"),
    ("overview-claret", "#/", 1440, 900, "claret"),
    ("players-programme", "#/players", 1440, 900, "programme"),
    ("planner-floodlight", "#/planner", 1440, 900, "floodlight"),
    ("planner-chalk", "#/planner", 1440, 900, "chalk"),
    ("planner-phone", "#/planner", 390, 844, "floodlight"),
    ("teams-floodlight", "#/teams", 1440, 900, "floodlight"),
    ("teams-phone", "#/teams", 390, 844, "chalk"),
    ("fixtures-floodlight", "#/fixtures", 1440, 900, "floodlight"),
    ("matches-chalk", "#/matches", 1440, 900, "chalk"),
    ("season-midnight", "#/season", 1440, 900, "midnight"),
    ("league-floodlight", "#/league", 1440, 900, "floodlight"),
    ("gameweek-programme", "#/gameweek", 1440, 900, "programme"),
    ("prices-floodlight", "#/prices", 1440, 900, "floodlight"),
    ("league-claret", "#/league", 1440, 1400, "claret"),
    ("top-floodlight", "#/top", 1440, 900, "floodlight"),
    ("overview-phone", "#/", 390, 844, "floodlight"),
    ("players-phone", "#/players", 390, 844, "floodlight"),
]


async def main(base, only):
    OUT.mkdir(exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        for name, route, width, height, theme in SHOTS:
            if only and name not in only:
                continue
            ctx = await browser.new_context(viewport={"width": width, "height": height})
            page = await ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            await page.add_init_script(f"try{{localStorage.setItem('underlap.theme','{theme}')}}catch(e){{}}")
            await page.goto(base + route)
            await page.wait_for_selector(".page", timeout=8000)
            await page.wait_for_timeout(900)
            await page.screenshot(path=str(OUT / f"{name}.png"), full_page=width < 500)
            overflow = await page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
            print(f"{name}: errors={errors or 'none'} horizontal_overflow={overflow}")
            await ctx.close()
        await browser.close()


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    asyncio.run(main(sys.argv[1], sys.argv[2:]))
