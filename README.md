# FreeFrame

**CleanFrame + Free My TV, in one ad-free Samsung home screen.**

FreeFrame uses [CleanFrame](https://github.com/nthnclrk/CleanFrame)'s home screen for Samsung TVs: a photo wallpaper,
a glass dock of your apps and Art Mode. It adds the data engine from
[Free My TV](https://github.com/simbasjungles/free-my-tv), which brings live weather and a row of
**"Trending on your apps"** picks. There are no ads, no sponsored rows and no tracking.

![FreeFrame home: clock, weather, shelf and the monochrome app dock](docs/freeframe-home.png)

## What came from where

| Part | From |
|---|---|
| Home screen look: photo wallpapers, glass dock or list, fonts, Art Mode, All apps, Settings, HDMI inputs, Samsung app launching, signing and install tools | CleanFrame |
| Weather (Open-Meteo, no key): current temperature, conditions, high/low, updated every 30 min | Free My TV `data.js` |
| Trending picks (TMDB): this week's trending titles and recent releases, **only from streaming apps installed on this TV**, opened in their app with one press | Free My TV `data.js` + `tv.js` |
| City from the TV's time zone, °F/°C, region-aware streaming catalogues | Free My TV `zones.js` + `strings.js` |
| The glue: picks row, weather line, remote focus zone | FreeFrame (`app/picks.js`, `app/picks.css`, ~40 lines in `app/main.js`) |

Free My TV's engine sits in `app/fmtv/`. One change was made to it: the crypto prices (Binance) were removed
completely, so copying in a newer `data.js` would bring them back.

## What's on the shelf (v1.1)

The row above the dock is a shelf with tabs. With the remote in the shelf, press ↑ to reach the tabs and ← → to switch.

| Tab | What it shows |
|---|---|
| Trending / Movies / Series | TMDB picks, only from streaming apps on this TV |
| New | Picks released in the last 120 days |
| One per service (up to 3) | For example Netflix, Prime Video, Disney+ |
| My List | Titles you saved from a detail card (kept on this TV) |
| Recent | The last 12 titles you opened from FreeFrame |
| Weather | Now, the next hours, sunrise and sunset, the next days |
| Settings | TMDB key, city, °F/°C, which services feed the picks, picks and weather on/off, animation, night dimming, screensaver |

- **Detail card:** OK on a pick shows its year, rating and description, with **Open in (app)** and **Add to My List**.
- **Settings on the TV:** type your TMDB key or search for your city with the TV's keyboard. No rebuild needed.
- **Night dimming:** Auto darkens the screen after sunset. Off and On are also available.
- **Screensaver:** after 10 idle minutes (Off, 5, 10 or 30), a clock and the weather on black, moving every minute. The first key only wakes it.
- **Translations:** labels that Free My TV already translates (27 languages) follow the TV's language. The rest stay in English.

![Weather tab](docs/freeframe-weather.png)
![Detail card](docs/freeframe-detail.png)

Samsung apps don't share what you were watching, so there is no true "Continue Watching". Recent and My List are the
replacement. Free My TV's web engine has no Trakt or Plex support either (that exists only in its Android app).

## Picture frame (v1.8)

The **Picture frame** button (top row of the home screen) opens it: a pure white border of 2 inches on all four sides, with
the picture filling everything inside it in landscape. It is also the screensaver (Settings tab > Screensaver shows).

![Picture frame](docs/freeframe-frame.png)

- **The 2 inches** are worked out from the TV's size (Settings tab > TV size, 85 in by default: 52 of the screen's 1920 points).
- **Forecast:** bottom-right, today's morning, afternoon and evening with an icon and temperature each, then the next three days with an icon, high and low. Settings tab > Forecast on frame.
- **Clock:** three bare analog hands in the top-left of the picture — no dial behind them — with the time in bold and the weather stacked beneath. Settings tab > Clock on frame switches between that, a small line in the white border, and off.
- **Order:** shuffled by default — every picture shows once before any repeats, in a fresh order each pass, and the same one never follows itself. Settings tab > Picture order switches to in-order.
- **How often:** every 45 seconds by default (Settings tab > Change picture: 45 sec, 2, 5, 15 min or 1 hour).
- **Screensaver speed:** the screensaver follows that same speed unless you give it its own (Settings tab > Screensaver speed: 10, 20, 30, 45 sec, 2 or 5 min).
- **In the frame:** ← → previous and next picture. ↑ ↓ switches between the white border and full screen. OK shows the title. Back closes it.
- **Photo fit:** pictures are a different shape from the screen, so one of the two has to give. **Smart** (the default) cuts a
  wide photo to the frame's edges, where little is lost, and shows a tall or square one whole, the white mat widening around it —
  nobody is cropped out of a portrait snapshot. Settings tab > Photo fit also offers **Fill the frame** (always cut to the edges)
  and **Never cut** (always show the whole picture). Where the mat shows beside a picture, the clock and forecast turn dark so
  they stay readable.
- **Pictures:** the home screen's own 15 wallpapers plus your photos, from the `photos\` folder and the iCloud album. Downloaded paintings are left out unless you turn them on. Each source has its own on/off in the Settings tab: **Wallpapers in frame**, **Paintings in frame**, **iPhone album**.
- **Older note:** with nothing added at all it falls back to the bundled wallpapers. Add paintings and your own photos on the laptop, then build and install again:

### Photos from your iPhone (no laptop)

Settings tab > **iPhone album**: paste the link to an iCloud Shared Album and the TV pulls photos from it by
itself, refreshing every 25 minutes. Add a photo on the phone and it reaches the frame without a rebuild.

To make one: iPhone **Photos > Albums > + > New Shared Album**, add photos, then open the album >
**people icon > Public Website > copy the link** (it looks like `https://www.icloud.com/sharedalbum/#B0...`).

To avoid typing it on the TV, put it in `config.properties` as `icloud_album=` and push. Whatever is typed on the
TV afterwards wins, and clearing it there keeps it cleared. Only the part after the `#` is needed either way.

Apple publishes no API for this; `app/album.js` uses the calls the iCloud web viewer makes, so **it may break
without warning**. Every failure is reported in that Settings row rather than hidden, and the frame keeps
working from local photos and paintings regardless. Clearing the link stops it.

### Your own photos: the `photos\` folder

Drop family photos into the **`photos\`** folder in the project, then run one command:

```powershell
py scripts\push.py 192.168.1.50
```

That reads your settings, picks up the photos, builds, signs and installs — about a minute. The TV's address is
remembered as soon as you give it, so later it's just `py scripts\push.py`, even if an earlier run failed at the TV.

If your router gives this computer a new address, the TV's **Host PC IP** points at the old one and the install is
refused. The push notices and says so before it tries: set Host PC IP to the address it names (Apps, `12345`,
Developer mode) and restart the TV. Reserving a fixed address for the computer in your router avoids it for good.

The folder is mirrored: add a photo and it appears on the TV, delete one and it goes. Subfolders are fine.
Paintings downloaded by `get_art.py` are left alone either way. `.jpg`, `.png` and `.webp` work; iPhone `.heic`
files are skipped with a note on converting them (`photos/README.md` explains).

### Paintings

```powershell
py scripts\get_art.py                                     # 15 paintings: scenic views, nature and portraits
py scripts\get_art.py --artist "Claude Monet" --count 12
py scripts\get_art.py --add C:\Users\you\Pictures\beach.jpg  # your own photos (JPEG, PNG or WebP)
py scripts\get_art.py --url <image address> --title "Mona Lisa" --artist "Leonardo da Vinci"
py scripts\get_art.py --sync                               # just re-read the photos\ folder
py scripts\get_art.py --list
py scripts\get_art.py --remove <file name>
```

The default 15 are landscapes and nature by Monet, Bierstadt, Inness, Homer, Pissarro, Cézanne, Sisley and Van Gogh,
and portraits by Renoir, Cassatt, Sargent and Morisot, as far as the museum has them; very tall paintings are left out.
Paintings come from the Art Institute of Chicago's open-access collection; only works it marks public domain are taken.
Run `--list` afterwards and `--remove` any you don't like.
That museum has no Leonardo paintings, so add those one by one with `--url` (for example from Wikimedia Commons).
Samsung's own Frame artwork is licensed through its Art Store and can't be copied into another app.
A TV that has Samsung's Art Mode can use it instead: Settings tab > Art Mode button > Samsung.

## iPhone photos and videos (AirPlay)

AirPlay 2 is built into 2018+ Samsung TVs and works while FreeFrame is open; FreeFrame doesn't need to do anything.
Settings tab > **iPhone / AirPlay** shows the steps on the TV. AirPlay takes over the whole screen, so FreeFrame can't
put its mat around what you cast. To see a phone photo in the frame, copy it to the laptop and use `--add`.

## App tiles

Every app tile is drawn monochrome in the theme's ink colour: a white brand logo where CleanFrame bundles one
(Netflix, YouTube, Disney+, Prime Video, Apple TV, Spotify, Max and a few more), and the app's initials in a ringed
tile otherwise. The TV's own full-colour app icons are deliberately not used, so the dock stays one consistent weight
against any wallpaper.

## Remote control

- **Dock:** ← → moves between apps. OK opens one. ↑ goes to the shelf.
- **Shelf cards:** ← → moves. OK opens the detail card or changes a setting. ↑ goes to the tabs. ↓ returns to the dock.
- **Shelf tabs:** ← → switches tab. ↑ goes to Art Mode, All apps and Settings. ↓ returns to the cards.
- **Back** in the shelf or the controls returns to the dock.
- **Back 5 times on the dock** opens Samsung's own home screen. A hint counts down, and any other key cancels it.

In the **List** layout the shelf is hidden; the weather still shows under the clock.

## Optional: Home button returns to FreeFrame (experimental)

Set `home_button=true` in `config.properties` and rebuild with `scripts/windows_build.py`. Pressing Home inside an app
you opened from FreeFrame then brings FreeFrame back instead of Samsung's home screen. It's Free My TV's method:
FreeFrame keeps running behind your apps and asks the TV which app is in front. It's off by default, can be switched
off on the TV (Settings tab), and upstream tried it on one 2023 TV on Tizen 9. Back ×5 still opens Samsung's home.

FreeFrame asks the TV about the app four ways, in order: Smart Hub's number for it, then the app's own id (both through
the TV's REST API on port 8001), then Tizen's own list of running apps, then the DIAL server that phones cast through on
port 8000. The row names the route it settled on — `watching YouTube`, `watching YouTube (list)`, `watching YouTube
(cast)`.

The REST API is the only one that distinguishes *in front* from *running*, so where it answers, Home works even for an
app the TV keeps alive behind Smart Hub. The other two only say whether the app is running, so they catch backing out of
an app but may not catch Home. Some TVs answer none of the four: on a 2023 Q60C (`23_NKL_UHD_T09`) `/api/v2/` replies
but `/api/v2/applications/<id>` times out from the network and refuses from localhost, and port 8000 is closed, which
leaves only Tizen's list.

`background-support="enable"` alone does not keep a web app running: since Tizen 2.4 a backgrounded app is suspended
regardless unless it also declares a `<tizen:background-category>`, so the home_button build declares `media` and
`background-network`. Only categories a TV itself declares are accepted, so an install refused with these is a TV that
declares neither, and the watch cannot stay running on it.

Whether the TV lets FreeFrame keep running behind the app at all cannot be read from outside: on a 2023 Q60C the sdb
shell has no `ps`, `app_launcher` prints nothing, and `0 vd_applist` lists installed apps rather than running ones. So
the watch times itself and the row reports the fate ahead of the route, because the fate is what decides the feature:
`TV froze it 40s` means the page was suspended and could notice nothing while it was, and `TV restarted this app` means
the TV stopped it outright, which no change to the app can work around.

While it's on, the Settings row's second line is the watch's own words — `watching YouTube`, `came back from
YouTube`, `YouTube never showed`, `TV doesn't know YouTube` — so a TV where it misbehaves says which step failed.
(That line is one row of about 28 characters, so the status replaces the description rather than following it.)

It only covers an app **opened from FreeFrame**. Home pressed in FreeFrame itself, in live TV, or in an app opened
from Samsung's own home screen still opens Smart Hub: Tizen lets no app claim the Home key.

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

- **Windows:** follow **[docs/WINDOWS.md](docs/WINDOWS.md)**. It uses `scripts\windows_build.py` to build and sign
  and `scripts\install_tv.py` to install (Free My TV's Python-only installer, no Samsung command-line tools needed).
- **Mac/Linux:** the same two scripts work (`python3 scripts/windows_build.py --sign <profile>`, then
  `python3 scripts/install_tv.py <TV IP>`), or use CleanFrame's own tools: `docs/agent-tv-setup-guide.md`.

FreeFrame installs as its own app (`FreeFrm001.FreeFrame`), next to Samsung's. To get back to Samsung's home screen,
press Back 5 times, or uninstall FreeFrame. It doesn't change any system settings. CleanFrame's optional "native
Home" helpers (`scripts/native-home/`) are a separate, riskier step. They haven't been tested on a Q60C. Skip them.

## Checks

```sh
npm run check              # lint, manifest and device tests
npm run check:browser      # CleanFrame's own 421 browser checks (FreeFrame's shelf switched off for them)
npm run check:freeframe    # FreeFrame's shelf against faked TMDB/weather: settings, tabs, detail card, Back x5, screensaver
```

## Privacy and keys

Your TMDB and Watchmode keys stay in `config.properties` and `app/fmtv/config.js`. Both are in `.gitignore`, so they
aren't committed. The keys go only into the TV package you build. Keys inside a TV app can be read by anyone who can
get the package, so use free keys only. The TV calls api.tmdb.org, image.tmdb.org and api.open-meteo.com. `config.xml` allows only
tmdb.org, themoviedb.org, open-meteo.com and watchmode.com.

## License

MIT. FreeFrame's own code (the shelf, picture frame, iCloud album, build and install scripts) is
© 2026 surajgarugu. It derives from two MIT projects whose notices are kept in full: `LICENSE-cleanframe`
(© Nathan Clark) and `LICENSE-free-my-tv` (© Free My TV contributors). All three notices are in `LICENSE`. Fonts, photos and logos keep their own terms in `THIRD_PARTY_NOTICES.md`.
CleanFrame's original README is in `docs/CLEANFRAME-README.md`.
