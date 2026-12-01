# FreeFrame

**CleanFrame + Free My TV, in one ad-free Samsung home screen.**

FreeFrame uses [CleanFrame](https://github.com/nthnclrk/CleanFrame)'s home screen for Samsung TVs: a photo wallpaper,
a glass dock of your apps and Art Mode. It adds the data engine from
[Free My TV](https://github.com/simbasjungles/free-my-tv), which brings live weather and a row of
**"Trending on your apps"** picks. There are no ads, no sponsored rows and no tracking.

![FreeFrame home: clock and weather, trending picks row, glass dock](docs/freeframe-home.png)

## What came from where

| Part | From |
|---|---|
| Home screen look: photo wallpapers, glass dock or list, fonts, Art Mode, All apps, Settings, HDMI inputs, Samsung app launching, signing and install tools | CleanFrame |
| Weather (Open-Meteo, no key): current temperature, conditions, high/low, updated every 30 min | Free My TV `data.js` |
| Trending picks (TMDB): this week's trending titles and recent releases, **only from streaming apps installed on this TV**, opened in their app with one press | Free My TV `data.js` + `tv.js` |
| City from the TV's time zone, °F/°C, region-aware streaming catalogues | Free My TV `zones.js` + `strings.js` |
| The glue: picks row, weather line, remote focus zone | FreeFrame (`app/picks.js`, `app/picks.css`, ~40 lines in `app/main.js`) |

Free My TV's engine sits in `app/fmtv/` **unchanged**, so you can copy in its updates later.

## Remote control

- **Dock:** ← → moves between apps. OK opens one. ↑ goes to the picks row.
- **Picks row:** ← → scrolls the row. OK opens the title in its app. ↑ goes to Art Mode, All apps and Settings. ↓ or Back returns to the dock.
- **Controls:** ↓ returns to the picks row.

Without a TMDB key, the picks row doesn't appear and the remote works exactly like CleanFrame.
In the **List** layout, the weather still shows under the clock, but the picks row is hidden (the list takes up the screen).

## Which TVs

Samsung Tizen TVs, built and installed like CleanFrame: Tizen 5.0+ (about 2019 and newer). It was designed on
The Frame but works on any Samsung Tizen TV that installs CleanFrame. See `docs/compatibility.md`.
For LG or Google TV, use [Free My TV](https://github.com/simbasjungles/free-my-tv) itself.

## Set up

You need Node.js 22.13+ and Python 3.10+.

```sh
npm ci
npm run configure      # creates config.properties the first time
```

Edit `config.properties`:

- `tmdb_key`: a free key from <https://www.themoviedb.org/settings/api>. This turns on the picks.
- `tmdb_region`: your country (`US`), so the picks match your local streaming catalogues.
- `latitude` / `longitude` / `city`: optional. Leave them empty to use the TV's time zone.
- `hide_services`: services you don't subscribe to (for example `prime,max`).

Then:

```sh
npm run dev:public     # preview at http://localhost:4795/home/
```

Open <http://localhost:4795/home/?demo> to see the picks row with sample titles. You don't need a key or internet for this.

## Install on the TV

Follow CleanFrame's guide: `docs/agent-tv-setup-guide.md` and the signing section of `docs/development.md`.
In short: create your own Samsung certificate in Tizen Studio, put it in `.local/signing.json` (copy from
`signing.example.json`), then run `npm run package` and `npm run tv:install`. `npm run package` runs `configure` first,
so your key and city are built into the package.

To undo, press the remote's Home button for Samsung's own home screen, or uninstall FreeFrame. FreeFrame doesn't
change system settings. CleanFrame's optional "native Home" helpers make FreeFrame open at startup. Those helpers are
a separate, riskier step: read CleanFrame's guide and keep its recovery values before using them.

## Checks

```sh
npm run check              # CleanFrame's lint, manifest and device tests (+ writes config.js)
npm run check:freeframe    # with dev:public running: Free My TV's engine against faked TMDB/weather answers
```

![Live engine with faked APIs: weather in °F and nine picks from Netflix and Disney+](docs/freeframe-live-engine.png)

## Privacy and keys

Your TMDB and Watchmode keys stay in `config.properties` and `app/fmtv/config.js`. Both are in `.gitignore`, so they
aren't committed. The keys go only into the TV package you build. Keys inside a TV app can be read by anyone who can
get the package, so use free keys only. The TV calls api.tmdb.org, image.tmdb.org and api.open-meteo.com. To make
those calls, `config.xml` adds the `internet` privilege and network access to CleanFrame's manifest.

## Licence

MIT, from both projects. See `LICENSE-cleanframe` (© Nathan Clark) and `LICENSE-free-my-tv`
(© Free My TV contributors). Fonts, photos and logos keep their own terms in `THIRD_PARTY_NOTICES.md`.
CleanFrame's original README is in `docs/CLEANFRAME-README.md`.
