# Contributing to TrainRadar

Start with a small change someone can try on the map. A clear example from a station you know is as useful as a code change.

TrainRadar welcomes [issues](https://github.com/CodeSarthak/trainradar/issues/new/choose) and pull requests. Please open an issue to discuss big changes before starting. Small corrections and focused fixes can go straight to a pull request.

Contribute original code and software documentation under the [MIT License](LICENSE). For data, photos or other assets, include the source, reuse terms and attribution. See the [copyright and third-party notices](NOTICE.md).

## Pick a starting point

| If you know… | A useful contribution |
| --- | --- |
| A station or service | Suggest a [railway story](docs/roadmap.md#1-railway-stories) with a train number or station code, a primary source and one place on the map to open. |
| Local languages | Check a nameboard and search aliases. Include the local spelling, transliteration and a public source. See [station name corrections](scripts/README.md#correct-a-station-name). |
| Timetables | Give the number, **origin date**, station, observed event and IST time. Include the source and distinguish scheduled, expected and reported times. |
| Maps or 3D | Name the route, direction, camera and nearest station. Check whether detailed scenery loaded in **About this view**. |
| Accessibility or design | Try a phone-sized window, keyboard navigation and reduced motion. Record the shortest steps that reproduce the issue. |

You can suggest a change without setting up the app. Under **Issues → New issue**, choose **Railway correction or story**. For example, include the station code `HWH`, the spelling `হাওড়া` and a dated public reference to the station name.

Use a public station as the test location. Remove coordinates of homes, private routes, ticket details, account names and browser chrome from screenshots. Never submit a PNR. For sensitive reports, see [security](SECURITY.md).

## Local development

Use [Node.js 24](https://nodejs.org/) and npm. To submit a pull request, fork [TrainRadar](https://github.com/CodeSarthak/trainradar), clone your fork and create a branch. Run the following commands from the project root after reading the [map terms](docs/map-data.md).

```sh
npm ci
npm run setup:map
npm run dev
```

The [architecture guide](docs/architecture.md) maps each visible feature to its files. To build the Android app, follow the [Android guide](docs/android.md). No credentials are needed. Use the sample timetable and local photos. Keep raw imports, generated scenes, browser profiles and any personal settings out of Git.

- Keep changes focused. For a new behaviour, include a test that demonstrates it. Preserve the project’s two-space TypeScript style, single quotes and explicit types at module boundaries.
- Keep time calculations in [time.ts](src/core/time.ts). A train number alone does not identify an overnight run. Use the origin day as well.
- Keep animation independent of network requests. Use fixtures in tests. A stale or missing report must leave the timetable usable.
- Update the source of generated assets. For photos, record the photographer, original link and licence in [photographs.json](src/core/photographs.json), include the correctly sized local files and run `npm run credits`. For railway data and Blender exports see the [rebuild guide](scripts/README.md).
- For a [railway story](src/core/stories.json), link a reliable source, use the exact station code or service numbers and check the route in both directions. Write the story in your own words. For a [photo clue](src/core/mystery.json), include a sourced story for the reveal and a description that works without the image. Check that the crop hides the station name at every size.

## Test the change

Run `npm run format:check` to check TypeScript, CSS and JavaScript style. Use `npm run format` to apply the project’s Prettier settings and inspect the diff. Run `npm run check` for unit tests, type checking and a production build. Run `npm run check:public` from a Git checkout before sharing your branch. Review your diff and commit identity too. The check detects common mistakes and cannot guarantee that a file is safe to publish.

For UI work, run all three browser suites after the build.

```sh
npm run test:browser
npm run test:interactions
npm run test:features
```

The suites start local preview servers, use installed Chrome by default and run phone and desktop cases. Use `CHROME_CHANNEL=chromium` after `npx playwright install chromium` if Chrome is unavailable. Set `WEBKIT_PATH` to a Playwright WebKit executable to also test that engine. `WEBKIT_TOUCH=1` enables touch on scaled WebKit hosts. `TEST_SHOTS` can point to a local folder under `.cache/`. Remote reports are mocked. `ALLOW_TILES=1` enables external terrain and map tiles in the browser suite. Run `TEST_CANVAS=1 npm run test:features` to try the fallback map without WebGL.

For Python changes, use Python 3.11 or 3.12 in a virtual environment. On Windows use the interpreter under `.venv/Scripts`.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r scripts/requirements-dev.txt
.venv/bin/ruff check scripts tests
.venv/bin/ruff format --check scripts tests
.venv/bin/python -m unittest discover -s tests -p 'test_*.py'
```

The tests use small fixtures. They do not need a national railway download.

## Before sharing

1. Explain the user-visible change, how to try it and any known limitations. Link the issue or data source.
2. For UI changes include phone and desktop evidence. For a correction include the previous and proposed values. Preserve third-party credits.
3. Check `git status --short` and `git diff --cached --stat`. If you want to keep your email private, set your [GitHub-provided no-reply address](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/setting-your-commit-email-address) before committing.
4. Use a branch and a pull request. Keep deployment credentials and production changes separate. No deployment is needed for review.

Please follow the [community guidelines](CODE_OF_CONDUCT.md) in all project discussions.
