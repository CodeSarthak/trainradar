<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/trainradar-dark.svg">
    <img src="docs/brand/trainradar-light.svg" alt="TrainRadar" width="310">
  </picture>
</h1>

<p align="center"><strong>Which train just went past?</strong><br>
Find it on a map of India, follow its route, or take a window seat in 3D.</p>

<p align="center">
  <a href="https://trainradar.co.in/">Open TrainRadar</a> ·
  <a href="https://trainradar.co.in/?ride=chenab&amp;light=night">Ride across the Chenab</a> ·
  <a href="https://trainradar.co.in/?mystery=today">Play today’s mystery</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

| Follow the Bengaluru Rajdhani | Cross the Chenab in 3D |
| --- | --- |
| [![Train 22691 on the map with its stops, reported delay and speed profile](docs/screenshots/rajdhani.png)](https://trainradar.co.in/?train=22691) | [![Side view of a Vande Bharat crossing the Chenab Rail Bridge at night](docs/screenshots/chenab.png)](https://trainradar.co.in/?ride=chenab&light=night) |

Created by **[Sarthak Aggarwal](https://x.com/_sarthak4)**. TrainRadar is an independent project. [Screenshot credits and reuse terms](NOTICE.md).

## Try it

- **Spot a passing train.** Open Nearby, use your location or long-press a point on the map. Compare likely matches, recent passes and upcoming trains.
- **Ask the map.** Press `/` and try “Fastest train in Goa right now” or “Where is train 12301?” Try the [Rajdhani filter](https://trainradar.co.in/?type=rajdhani).
- **Explore a service.** Tap a train for its route, coaches and past performance. Tap it again to clear the selection. Pick a station for its board and use **Check reports** for updates.
- **Read a railway story.** Open the [Kerala Express](https://trainradar.co.in/?train=12625) and see where it spends its two midnights. Try the [Churchgate board](https://trainradar.co.in/?station=CCG) to find out where Mumbai locals once ended their journeys.
- **[Compare station delays](https://trainradar.co.in/?delays=1).** Choose one of seven recorded days and compare late arrivals with the same services on earlier days. Use **Check reports** on a station board for the last two hours when enough fresh reports are available.
- **[Play Mystery Station](https://trainradar.co.in/?mystery=today).** Identify a station from one photograph. Pick it on the map or search by name, then share a ticket that keeps the answer secret. A new puzzle arrives at midnight IST.
- **[Start a Rail Passport](https://trainradar.co.in/?passport=1).** Tap **Log ride** on a train, choose your stops and boarding date, and watch your personal map fill in. [Share a year by rail](docs/rail-passport.md) with kilometres travelled, stations visited and your longest ride. The log stays in this browser.
- **Take a window seat.** Look [left towards Delhi](https://trainradar.co.in/?train=22440&view=3d&camera=window&light=day&sight=ghanta-ghar) or [right towards Katra](https://trainradar.co.in/?train=22439&view=3d&camera=window&light=day&sight=ghanta-ghar) to see Ludhiana’s clock tower. Compare it with the [photo archive](https://trainradar.co.in/photos/credits).

On desktop, use `R` for the route, `F` to follow, `3` for a ride, `T` for the map clock and `D` for dark mode.

## Run locally

Use **Node.js 24** and npm. Run these commands from the repository root. The one-time [map setup](docs/map-data.md) downloads two checksum-verified files for non-commercial use. Review the [Survey of India terms](https://www.surveyofindia.gov.in/documents/ibd-vectorformat.pdf) first.

```sh
git clone https://github.com/CodeSarthak/trainradar.git
cd trainradar
npm ci
npm run setup:map
npm run dev
```

Open the URL Vite prints, usually [localhost:5173](http://localhost:5173). Location and clipboard features need localhost or HTTPS. The timetable, 3D models and archive photos are included. No account, API key, database, Blender or Python installation is needed to run the app.

## Contribute

Know a great story about your station? [Suggest a railway story or correction](https://github.com/CodeSarthak/trainradar/issues/new?template=railway.yml) with the station code or train number and a public source. You can also [report a bug or propose a feature](https://github.com/CodeSarthak/trainradar/issues/new/choose).

For a first pull request, try a [story](src/core/stories.json), [station name correction](scripts/README.md#correct-a-station-name) or [photo clue](src/core/mystery.json). The [contributor guide](CONTRIBUTING.md) explains how to make and test a change. The [roadmap](docs/roadmap.md) covers larger ideas.

## Check a change

| Command | What it checks |
| --- | --- |
| `npm test` | Data, routes, time calculations, geography and rendering logic |
| `npm run check` | Tests, strict TypeScript checks and a production build |
| `npm run preview` | Serve the built site locally |
| `npm run test:browser` | Phone and desktop flows, including search, boards, sharing and 3D rides |
| `npm run test:interactions` | Map selection, touch interactions and recovery when a 3D download fails |
| `npm run test:features` | Cancellations, reschedules, report freshness, Rail Passport, railway stories, delay comparisons, daily puzzles and exports |
| `npm run check:public` | Files Git would include, local paths, sensitive settings and documentation links |

Build before running browser tests. They use installed Chrome by default. See the [contributor guide](CONTRIBUTING.md) for browser options, Python tests and ways to help.

## How accurate is the map?

The [20 December 2026 snapshot](public/data/snapshot.json) contains **12,352 service records and 8,411 stations**. The [dated timetable adjustments](docs/accuracy.md#renumbered-trains-and-limited-runs) leave 12,350 current services after two specials ended. A service can run on several days. The map counts runs at the selected time with the current filters. Two departures on different dates can share a train number and be moving at the same time.

Open **Network updates** from the train count to see how many estimates use recent reports, review changes to today’s departures or refresh the map. The browser checks [Loko](https://loko.devh.in/docs) when you open the live map and uses the train number and origin date to match each report. A verified full cancellation or a matching arrival at the destination removes that departure’s moving pin. Selecting an eligible train requests its running status. A check mark identifies a reported time.

TrainRadar estimates movement and speed along mapped tracks using timetables, historical section times and available reports. Dotted sections indicate uncertain track geometry. The timetable is [refreshed manually](scripts/README.md). Delays, new services and cancellations can be missing. Check [NTES](https://enquiry.indianrail.gov.in/mntes/) before travelling.

See [how we check estimates](docs/accuracy.md) for measured timing errors, Nearby results and instructions to repeat the tests offline.

The [3D view](docs/rides/README.md) combines real route geometry, terrain and selected satellite imagery with illustrated structures and rolling stock. A scenic ride is a replay. **Find train now** switches back to the service on the map.

## Explore the project

| Start here | What you can change |
| --- | --- |
| [Architecture](docs/architecture.md) | How the map, reports, interface and 3D renderer fit together |
| [Roadmap](docs/roadmap.md) | Three features to try and two ideas to explore next |
| [Data and model builds](scripts/README.md) | Timetable refreshes, map matching, Blender models and photo credits |
| [Geographic sources](docs/rides/sources.md) | Station layouts, bridges, terrain and imagery |
| [Brand](docs/brand/README.md) and [artwork](docs/artwork.md) | Logo, colours and illustrations |
| [Contributing](CONTRIBUTING.md) and [security](SECURITY.md) | Report an issue, suggest a correction or discuss a change |

## Licence

TrainRadar’s original software is available under the [MIT License](LICENSE). The [copyright and third-party notices](NOTICE.md) explain the separate terms for railway data, maps, imagery, photos, artwork, 3D models, fonts and branding. The [Survey of India map layer](docs/map-data.md) is installed separately and has non-commercial use restrictions.
