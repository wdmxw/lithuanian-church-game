# Kur Bažnyčia?

**Play: <https://wdmxw.github.io/lithuanian-church-game/>**

A GeoGuessr-style game with Lithuanian churches. You see photos of a church and drop a pin on the map of Lithuania. Five rounds, up to 25,000 points. Works on computers and phones.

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
3. **Settings > General > Features**: check that *Issues* is on. In a fork, also turn on the **Actions** tab.
4. After a minute or two the game is at `https://YOUR-NAME.github.io/YOUR-REPO/`.

On a custom domain, also put `your-name/your-repo` in `js/config.js`.

If the *Leaderboard* action fails with a permission error, go to **Settings > Actions > General > Workflow permissions** and choose *Read and write permissions*.

## How the online leaderboard works

There is no database. A web page cannot write to a repository by itself, and a password hidden in the page could be stolen, so uploads go through GitHub:

1. The player enters a name and presses **Upload**. GitHub opens with a filled-in issue.
2. They press **Create** (a free GitHub account is needed).
3. An action checks the result, works out the points again from the guesses, adds it to `data/leaderboard.json`, commits, and closes the issue.
4. Other players see it when they next open the leaderboard, usually within about 5 minutes.

Changing the total does nothing, because points are always recalculated. Someone who looks up the answers in the code can still submit a perfect game. To remove a score, delete it from `data/leaderboard.json` and commit. Names and results are public.

The file keeps the best 1,000 results.

## Rules

| | |
|---|---|
| Points | `5000 × e^(-10 × distance / 466 km)`, where 466 km is the diagonal of Lithuania |
| Full points | within 100 m |
| Moving | all photos of the church, look around and zoom |
| No move | first photo only, look around and zoom |
| NMPZ | first photo only, fixed |
| Time runs out | your pin is submitted; no pin means 0 points |
| Equal scores | the faster player is higher |

The curve is the one players have worked out for GeoGuessr, which does not publish its formula. It is in `js/scoring.js`. A 10 km miss gives about 4,030 points, 50 km about 1,710, 100 km about 585.

Keys: space to guess and continue, left and right arrows to change photo.

## Add a church

1. Put its photos in `photos/` (about 1600 px wide, `.webp` or `.jpg`). Don't put the church's name in the file name.
2. Add an entry to `data/churches.json`:

```json
{
 "id": "any-unique-id",
 "name": "Church name",
 "town": "Town",
 "lat": 54.68318,
 "lng": 25.29313,
 "year": 1495,
 "style": "Gothic",
 "wiki": "https://lt.wikipedia.org/wiki/...",
 "photos": [
  { "file": "any-unique-id-1.webp", "author": "Photographer", "licence": "CC BY-SA 4.0", "licenceUrl": "https://creativecommons.org/licenses/by-sa/4.0/", "page": "https://commons.wikimedia.org/wiki/File:..." }
 ]
}
```

`year` and `style` are optional. The first photo is the one used in No move and NMPZ. Then run `npm test`, which checks that the data is complete. Don't delete or rename an `id` while results that use it are waiting to be added.

## Files

- `index.html`, `css/`, `js/`: the game
- `data/churches.json`, `photos/`: the churches
- `data/leaderboard.json`: the results
- `server.mjs`: local server
- `.github/workflows/leaderboard.yml`, `scripts/process-scores.mjs`: online uploads
- `test/`: run with `npm test`

## Credits

Photos are from Wikimedia Commons, each under its own licence, listed in `data/churches.json` and on the Credits page. They were resized. Map data © OpenStreetMap contributors, tiles by OpenFreeMap, drawn with MapLibre GL JS. Church data from Wikidata. Font: Nunito Sans (OFL).

Fan-made, not connected to GeoGuessr AB.
