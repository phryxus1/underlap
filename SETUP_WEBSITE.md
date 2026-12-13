# Putting Underlap online (one-time setup)

Underlap's code is in your GitHub repository **github.com/phryxus1/underlap**.
Every hour, GitHub downloads the FPL data, rebuilds the site and publishes it
with **GitHub Pages** at:

**https://phryxus1.github.io/underlap/**

Anyone with that address can open it (search engines are told not to list it),
so just don't share it. It's free and needs no other accounts. The steps are the
same on Windows and Mac and take about 3 minutes.

## Turn on GitHub Pages (3 minutes)

GitHub only hosts Pages for free from a **public** repository, so the first step makes the code public.
Nothing secret is in it (checked: no tokens, passwords or email addresses in any version).

1. Go to <https://github.com/phryxus1/underlap/settings>.
2. Scroll to the bottom, to **Danger Zone**. Click **Change visibility** → **Change to public**.
   Click through the confirmations (GitHub asks you to type `phryxus1/underlap` and may ask for your password or a code).
3. Go to <https://github.com/phryxus1/underlap/settings/pages>.
4. Under **Build and deployment** → **Source**, choose **GitHub Actions**. (There's nothing else to set.)
5. Go to <https://github.com/phryxus1/underlap/actions/workflows/refresh.yml>, click **Run workflow** (on the right),
   then the green **Run workflow** button.
6. Wait about 3 minutes until the run has a green tick, then open **https://phryxus1.github.io/underlap/** on your
   laptop and your phone and bookmark it.

If the run shows a red cross, tell Claude "the run failed" and paste the red error line.

### Day to day on GitHub Pages

- **Data refreshes by itself every hour.** The top bar shows "Updated … ago · refreshes every hour".
  There is no Refresh button on GitHub Pages (a public page can't safely start a run). To force one now,
  use step 5 above.
- **Saved plans stay in each browser.** Use **Export** on one device and **Import** on the other to move a plan.
- **The laptop version still works**: on the repo page, green **Code** button → **Download ZIP**, then use
  `start.bat` / `start.command` as before.

---

# Optional, later: Cloudflare hosting (Refresh button and plan syncing)

Only if you want the **Refresh data** button and saved plans that follow you between devices. It can run
alongside GitHub Pages; nothing above changes. Allow about 15 minutes.

Keep a text file open (Notepad on Windows, TextEdit on Mac) to paste things into as you go; delete it at the end.

## Part 1. Make a Cloudflare account (5 minutes)

1. Go to <https://dash.cloudflare.com/sign-up>.
2. Enter your email and a password, then click **Sign up**. Confirm your email from the message Cloudflare sends.
3. If Cloudflare asks what you want to do, choose anything or click **Skip**. You don't need a domain.
4. In the left menu, click **Compute (Workers)** (it may be called **Workers & Pages**). If it asks you to pick a
   **workers.dev subdomain**, type a name you like (it becomes part of your site's address) and confirm.
5. Find your **Account ID**: on that same page it's shown on the right under **Account details**
   (or click the three dots next to your account name at the top left → **Copy account ID**).
   Paste it into your text file, labelled `CLOUDFLARE_ACCOUNT_ID`.

## Part 2. Make a Cloudflare API token (3 minutes)

This lets GitHub upload the site to your Cloudflare account, and nothing else.

1. Go to <https://dash.cloudflare.com/profile/api-tokens>.
2. Click **Create Token**.
3. Next to **Edit Cloudflare Workers**, click **Use template**.
4. Under **Account Resources**, choose **Include** → your account.
   Under **Zone Resources**, choose **Include** → **All zones** (you have none; that's fine).
5. Click **Continue to summary**, then **Create Token**.
6. Click **Copy** and paste it into your text file, labelled `CLOUDFLARE_API_TOKEN`. Cloudflare shows it only once.

## Part 3. Make a GitHub token for the Refresh button and plan syncing (3 minutes)

This lets the website start a refresh and save your plans in the repository, and nothing else.

1. Go to <https://github.com/settings/personal-access-tokens/new>.
2. **Token name:** `underlap-site`. **Expiration:** choose **Custom** and pick a date next August (after GW38).
3. **Repository access:** choose **Only select repositories**, then pick **phryxus1/underlap**.
4. Under **Permissions** → **Repository permissions**, set:
   - **Actions:** Read and write
   - **Contents:** Read and write
   (Metadata: Read-only is added automatically.)
5. Click **Generate token**, then **Generate token** again in the pop-up.
6. Copy it (starts with `github_pat_`) into your text file, labelled `DISPATCH_TOKEN`.

## Part 4. Choose an edit key (1 minute)

The site is open to view, but pressing **Refresh data** or saving a plan uses your GitHub account,
so those ask for a short key. Make one up, for example `orbit-kettle-42`, and put it in your text
file labelled `EDIT_KEY`. Each device (laptop, phone) asks for it once the first time you press
Refresh or save a plan, then remembers it.

## Part 5. Give the four values to GitHub (3 minutes)

1. Go to <https://github.com/phryxus1/underlap/settings/secrets/actions>.
2. Click **New repository secret**. **Name:** `CLOUDFLARE_ACCOUNT_ID`. **Secret:** paste the value. Click **Add secret**.
3. Do the same for the other three, using these exact names:
   - `CLOUDFLARE_API_TOKEN`
   - `DISPATCH_TOKEN`
   - `EDIT_KEY`
4. You should now see four secrets listed. Delete your text file.

## Part 6. Run it (2 minutes, then wait about 3)

1. Go to <https://github.com/phryxus1/underlap/actions/workflows/refresh.yml>.
2. Click **Run workflow** (on the right), then the green **Run workflow** button.
3. After a few seconds a run appears. Click it to watch. It takes about 2–3 minutes. A green tick means it worked.
4. Click the **refresh** box, then the **Deploy to Cloudflare** step. Near the end it prints your site's address,
   ending in `.workers.dev`. Open it on your laptop and your phone and bookmark it.

If the run shows a red cross, tell Claude "the first run failed" and paste the red error line.

## Day to day on Cloudflare

- **Data refreshes by itself** every hour, plus once a day with the top-1K sample.
- **Refresh data** on the site asks GitHub for a run right now. It takes 2–3 minutes; the button shows each step.
  The first time on each device it asks for your edit key. It won't start a new run within 5 minutes of the last one.
- **Saved plans** follow you between your laptop and phone (they're stored in the repo, in `plans/plans.json`, so anyone who can see the repo can see them).
  Export / Import still work as before.
- **The laptop version still works**: download the repo as a zip (on the repo page: green **Code** button →
  **Download ZIP**) and use `start.bat` / `start.command` as before.

## Optional, later: lock the whole site

You chose to leave the site open to view. If you change your mind, either:

- **Password (2 minutes):** add a GitHub secret `SITE_PASSWORD` (Part 5) and run the workflow again (Part 6).
  Each browser then asks for it once; any user name works.
- **Cloudflare Access** (sign in with a code sent to your email). Cloudflare's Zero Trust setup may ask for a
  payment card even on its free plan. Steps:

1. In Cloudflare, open **Compute (Workers)** → **underlap** → **Settings** → **Domains & Routes**, or the **Access** tab if
   there is one, and choose **Protect this Worker behind Access** (it walks you through creating a Zero Trust team).
   Pick a policy that allows **only your own email address**. Do **not** pick "Email domain" with gmail.com: that lets every Gmail user in.
2. Note your team domain (looks like `yourteam.cloudflareaccess.com`).
3. In GitHub: <https://github.com/phryxus1/underlap/settings/variables/actions> → **New repository variable**:
   `ACCESS_TEAM_DOMAIN` = your team domain, and `ALLOWED_EMAILS` = your email.
4. Run the workflow again (Part 6).

## Free limits (checked December 2026)

- GitHub Actions: unlimited minutes for a public repository. (If you ever make it private again, the free
  allowance is 2,000 minutes a month and the hourly schedule would use too many: change the first `cron`
  line in `.github/workflows/refresh.yml` to `"10 */3 * * *"`. GitHub Pages also stops working for private repos
  on the free plan, so use the Cloudflare hosting instead.)
- Cloudflare Workers free plan: 100,000 requests a day. Opening the site is roughly 60 requests.
- If you ever see "spending limit" or "minutes used up" from GitHub, the site just keeps the last data until the next month.
