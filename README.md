# Kur Bažnyčia?

**Play: <https://wdmxw.github.io/lithuanian-church-game/>**

A GeoGuessr-style game with Lithuanian churches. You look around a church in 360° and drop a pin on the map of Lithuania. Four levels, five rounds, up to 25,000 points. In English and Lithuanian. Works on computers and phones.

## Play on your computer

You need [Node.js](https://nodejs.org) 20 or newer. Nothing else to install.

```
npm start
```

Open <http://localhost:8080>. Uploaded results are written to `data/leaderboard.json`, which you can commit.

To try it on a phone on the same Wi-Fi, run `npm run phone` and open the address it prints. Windows may ask to allow the connection.

Opening `index.html` by double-clicking does not work, because browsers block local files from loading data.

## Put it online with GitHub Pages (free)

1. Create a **public** repository on GitHub and push this folder to it.
2. **Settings > Pages**: choose *Deploy from a branch*, `main`, `/ (root)`.
3. In a fork, turn on the **Actions** tab. For uploads, also set up the script [below](#how-the-online-leaderboard-works).
4. After a minute or two the game is at `https://YOUR-NAME.github.io/YOUR-REPO/`.

On a custom domain, also put `your-name/your-repo` in `js/config.js`.

If the *Leaderboard* action fails with a permission error, go to **Settings > Actions > General > Workflow permissions** and choose *Read and write permissions*.

## How the online leaderboard works

The player enters a name and presses **Upload**. That is all: no account and no other page.

There is no database. A web page cannot write to a repository by itself, and a password hidden in the page could be stolen, so this happens behind the button:

1. The game sends the result to a small Google Apps Script (`scripts/upload-inbox.gs`), which keeps it for three days. If the score server is set up, the result goes [through that first](#banning-cheaters).
2. Everyone who opens the leaderboard sees it straight away, because the game reads the newest results from there too.
3. A few times a day (it is set to hourly, but GitHub skips many runs) an action checks the new results, works out the points again from the guesses, adds them to `data/leaderboard.json` and commits. That file is the permanent leaderboard.

To set up the script for your own copy of the game:

1. Open <https://script.google.com>, make a new project and paste in `scripts/upload-inbox.gs`.
2. **Deploy > New deployment > Web app**. Execute as: *Me*. Who has access: *Anyone*.
3. Copy the address that ends in `/exec` into `uploadUrl` in `js/config.js` and commit.

After changing the script, use **Deploy > Manage deployments > Edit > New version**, so that the address stays the same.

Changing the total does nothing, because points are always recalculated. Someone who looks up the answers in the code can still play a perfect game: see [Fake scores](#fake-scores). To remove a score, wait until it is in `data/leaderboard.json`, delete it there and commit. Names and results are public.

Each level has its own leaderboard. The file keeps the best 500 results of each.

## Games run by the score server

The score server picks each church, times each round itself (from the moment the church can be seen until the guess), and gives the next church only after a guess. At the end only the name is taken from what the browser sends. The game talks to it through `js/server-game.js`; the other side is `scripts/score-server/game.js`. If the server can't be reached, the game goes on by itself, but its score can't be uploaded. Challenges from a friend never use it, as they are not uploaded.

## Fake scores

Fake scores are refused by the score server, and nobody has to approve anything. Before an upload the browser has to pass a robot check (Cloudflare Turnstile, `js/robot.js`), and VPNs are not accepted. The other rules and their limits are **not published**, and must not be written in this repository: not in the code, the tests, this file or a commit message. The player only sees that the score could not be confirmed. The owner sees the reason on `/admin`.

The rules are in a private folder next to this one, `Church game - private`. Its `main.js` is what goes to Cloudflare: `export default scoreServer(createRules())`. `createRules()` gives an object with `blocksNetwork(request)` and `check(upload)`, called in `scripts/score-server/worker.js`. Without that folder the server can't be published. Run `node test.mjs` there after changing the rules or the scoring: every real game must pass.

## Banning cheaters

The score server (`scripts/score-server`) is a small Cloudflare Worker between the game and the Google script. It keeps the IP address and device behind each uploaded result in a private database, and refuses uploads from banned addresses. The Google script and the public leaderboard never get the IP address.

Open `/admin` on the server's address to see who sent what. Press a player to see how long each guess took, and each time they left the game during a round (another tab or app, or a locked phone, for 3 seconds or more). That is a clue and not proof. **Flag** marks a score for yourself. **Ban** blocks uploads from that connection for 1 month; everyone on the same Wi-Fi is blocked too, and someone who changes their IP address is not. Neither removes a score from the leaderboard. A banned player who tries to upload is told so and can send one message. It shows next to the ban, with **Unban** and **Keep ban**. Results and games are kept for 30 days. If you change what is kept or for how long, change the Privacy page too.

To set it up:

1. In `scripts/score-server`, run `npx wrangler login`, then `npx wrangler d1 create kur-baznycia-scores`, and put the id it shows into `wrangler.toml`.
2. `npx wrangler d1 execute kur-baznycia-scores --remote --file schema.sql`
3. `npx wrangler deploy`, then `npx wrangler secret put INBOX_KEY` and `npx wrangler secret put ADMIN_KEY`, each with a long random text. `ADMIN_KEY` opens the admin page. Make a Turnstile widget for the game's address, put its site key into `robotKey` in `js/config.js` and its secret into `npx wrangler secret put ROBOT_KEY`.
4. Put the server's address into `scoreUrl` in `js/config.js` and commit.
5. Put the SHA-256 of `INBOX_KEY` into `KEY_HASH` in `scripts/upload-inbox.gs` and publish that script. From then on it takes results only from the score server. Without a score server, `KEY_HASH` must be `''`.

Run `npx wrangler deploy` again after changing the server, the church list or the scoring. After changing `schema.sql`, run step 2 first.

## Game stats

Open `stats.html` on the game's address. It shows games started and finished, by level and day, and how many different players there are and how much they play. The page is not linked anywhere, but anyone with the address can open it. It only shows totals.

The same Google script does the counting:

- **Games** are counted for everyone and without anything that says who played.
- **Players** are counted only if they say yes on the Privacy page. Their browser then keeps a random number, stored with the number of games and the first and last day played. They can stop and delete it on the Privacy page. Unused numbers are deleted after about a year.
- **IP addresses are not used** for counting, only for [banning cheaters](#banning-cheaters).

Anyone can send made-up counts, so treat the numbers as a good estimate. For your own copy, change the links and contact on the Privacy page in `index.html`.

## Daily challenge

- Everyone gets the same five churches in the same order, new at midnight in Lithuania. The hint circle is the same too.
- 1 minute for each church, one hint, one try.
- One of the first two churches is super easy: those marked `"famous": true` in `data/churches.json`. Of the other four at least two are medium, and on a third of the days one is hard. The rest are easy or medium.
- Each day has its own leaderboard. The file keeps the last 14 days.

The try is remembered in the player's browser from the moment they press Play, and each name can be on a day's leaderboard once. Someone who uses another device, a private window or clears the site's data can still play again. Only accounts could prevent that.

The churches are worked out from the date and the church list, so nothing has to be set each day. Adding, removing or changing the level of a church changes the coming challenges, and also the one of that day: results from players who had already started can then not be added.

## Streaks, stats and the collection

All of this is kept only in the player's browser and never sent anywhere. **Delete my stats** on the page *Your stats* removes it.

- **Daily streak**: days in a row with a finished daily challenge. Days change at midnight in Lithuania. A streak is lost only when a whole day is missed.
- **Your stats**: counted once for each finished game. A round without a pin counts as 0 points but is left out of the distances. A county is shown after 3 guesses in it.
- **Collection**: a guess within 10 km finds the church for good. The others are shown only as "?" with their number on each level. The page is closed while a round is being played, because it could help.

## Sharing and challenging a friend

**Share** makes a short text without any church names: 🟩 4,000 points or more, 🟨 2,000, 🟧 500, 🟥 less.

**Challenge a friend** makes a link to the free play game that was just finished: the same churches in the same order, level, round time and hint circle. The friend sees the score to beat only after the last round, and can send a link with both results back. With equal points the faster player wins.

There is no server for this. The link itself holds the churches (as numbers), the settings, the guesses, the times and the name, if one was typed. It is not readable at a glance, but it is not secret either. Everything in a link is checked before it is used (`js/challenge.js`). Challenge games cannot be uploaded to the leaderboard. If a church is removed from the game, old links with it stop working.

## Languages

All texts are in `js/texts.js`, English and Lithuanian side by side, with the plural forms. If a translation is missing, the English is shown. The English of the fixed parts is also in `index.html` and `stats.html`; `npm test` checks that both are the same. The names and facts of the churches are in `data/church-info.json`.

## Rules

| | |
|---|---|
| Easy | famous churches, big cities and resorts |
| Medium | everything in Easy, plus less famous churches in the cities, and mid-size towns |
| Hard | all churches, down to small towns and villages; 1 to 4 of the 5 in a game are hard ones |
| Specialist | 150 churches found nowhere else in the game (`data/specialist.json`) and the hard ones |
| Points | `5000 × e^(-10 × distance / 466 km)`, where 466 km is the diagonal of Lithuania |
| Full points | within 100 m |
| View | turn 360° and zoom; some places also have arrows to walk along |
| Hint | once per game: a circle on the map, 40 km in radius, with the church somewhere inside; costs no points |
| Time runs out | your pin is submitted; no pin means 0 points |
| Equal scores | the faster player is higher |

If the 360° view does not work, the **Photo** button shows ordinary photos instead.

The curve is the one players have worked out for GeoGuessr, which does not publish its formula. It is in `js/scoring.js`. A 10 km miss gives about 4,030 points, 50 km about 1,710, 100 km about 585.

Keys: space to guess and continue, left and right arrows to change photo (when photos are shown).

## Specialist level

360° views only, no hint and no challenge links. Each church has a tier from 1 (the hard churches) to 5 (tiny villages that look alike). A game starts on tier 2 with 25 seconds, and the points of each round decide the next one:

- 3,000 or more: one tier harder, 4 seconds less (at least 10)
- 1,000 to 2,999: the same again
- less than 1,000: one tier easier, 4 seconds more (at most 25)

The points are 5,000 up to 50 m, 4,877 at 100 m, 3,894 at 1 km and 1,433 at 5 km. If a 360° view does not load, another church of the same tier takes its place. The score server checks the tiers and times too, so deploy it again after changing `data/specialist.json` or these rules (`SPECIALIST` in `js/scoring.js`).

## The 360° views

They come from Google's free "Share > Embed a map" frame, so there is no key and nothing to pay, and the pictures stay on Google's servers. Good to know:

- Google's card with the address would give the answer away, so the game places it just above the edge of the screen. Google's logo and copyright line stay visible. The [Google Maps terms](https://www.google.com/help/terms_maps/) do not clearly allow covering part of the frame.
- Google can change or remove a view at any time. The photos are the spare.
- Google's frame has its own walking arrows, which cannot be switched off.

## Add a church

1. Put its photos in `photos/` (about 1600 px wide, `.webp` or `.jpg`). Don't put the church's name in the file name.
2. Add an entry to `data/churches.json`:

```json
{
 "id": "any-unique-id",
 "name": "Church name",
 "town": "Town",
 "level": "medium",
 "lat": 54.68318,
 "lng": 25.29313,
 "year": 1495,
 "style": "Gothic",
 "wiki": "https://lt.wikipedia.org/wiki/...",
 "pano": { "id": "gLHyqwdTIuEXhD4Oj2C6nw", "lat": 54.683, "lng": 25.293, "h": 120, "t": 9 },
 "photos": [
  { "file": "any-unique-id-1.webp", "author": "Photographer", "licence": "CC BY-SA 4.0", "licenceUrl": "https://creativecommons.org/licenses/by-sa/4.0/", "page": "https://commons.wikimedia.org/wiki/File:..." }
 ]
}
```

`level` is `easy`, `medium` or `hard`: the easiest level the church appears on. `"famous": true` marks the super easy ones for the daily challenge. `year` and `style` are optional. `pano` is the 360° view: `h` is the compass direction to look in and `t` how far up. If the church is far away, add `z`, the zoom, up to about 2. To get the values, open Street View in Google Maps and look at the address of the page: `@LAT,LNG,3a,75y,120h,99t/data=...!1sID!2e0`. The numbers before `h` and `t` are the direction and the tilt (take 90 off the tilt), and the ID follows `!1s`. Then run `npm test`, which checks that the data is complete.

3. Add the church to `data/church-info.json` with the same id: its name, municipality and 2 to 4 facts in both languages, and its sources. `built`, `styles` and `architect` are optional: leave out what you cannot confirm. The first fact is shown after a guess, so keep it short.
4. Put a small copy of its first photo (480 × 360, `.webp`, the same name) in `photos-small/` for the collection.

Don't delete or rename an `id`, or change a `level`, while results that use it are waiting to be added.

## Files

- `index.html`, `css/`, `js/`: the game
- `data/churches.json`, `photos/`: the churches
- `data/church-info.json`, `photos-small/`: names, places, facts and small photos for the collection
- `js/texts.js`: all texts in both languages
- `data/leaderboard.json`: the results
- `stats.html`: the game counts
- `share.jpg`: the picture shown when the link is shared; its address is in `index.html`, so change it there in your own copy
- `server.mjs`: local server
- `.github/workflows/leaderboard.yml`, `scripts/process-scores.mjs`, `scripts/upload-inbox.gs`: online uploads and counts
- `test/`: run with `npm test`

## Credits

Photos are from Wikimedia Commons, each under its own licence, listed in `data/churches.json` and on the Credits page. They were resized. Map data © OpenStreetMap contributors, tiles by OpenFreeMap, drawn with MapLibre GL JS. Church data from Wikidata. Font: Nunito Sans (OFL).

Fan-made, not connected to GeoGuessr AB.
