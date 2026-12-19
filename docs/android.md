# Android app

The Android app wraps the TrainRadar web build in a native shell. It uses [Capacitor](https://capacitorjs.com/). The app ID is `in.co.trainradar` and the name is TrainRadar.

The app works as a debug build only. There is no store release yet. Only the owner decides on a release.

## Requirements

1. Node.js 24 and npm, as in the [contributor guide](../CONTRIBUTING.md#local-development).
2. JDK 21, the level that Capacitor 9 compiles against.
3. Android SDK. The platform versions are set in [variables.gradle](../android/variables.gradle).
4. A phone with USB debugging on, or an emulator.

## Build and install a debug APK

Run these commands from the project root.

1. Run `npm ci` and `npm run setup:map` to install the local map layer.
2. Run `npm run app:android` to build the APK.
3. Find the APK at `android/app/build/outputs/apk/debug/app-debug.apk`.
4. Run `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`.

To update only the web content, run `npm run app:sync`. It builds `dist/`, copies it into `dist-app/` and runs `cap sync android`.

Do not commit `dist-app/`, `android/app/build/` or any keystore. The website build in `dist/` does not change.

## What is bundled

| Content | Source |
| --- | --- |
| App code, styles, fonts, timetable and railway data, 3D models, Survey of India outline | Bundled in the APK |
| Photos (`/photos/`) and satellite or terrain images (`/earth/`) | Loaded from the website, then cached on the phone |
| `/data/links/` and `/preview.png` | Not bundled and not needed. The national data is bundled. |
| Check reports, background map tiles and uncached 3D imagery | Need internet, as on the website |

The timetable and station data work offline. A 3D ride needs internet for imagery and terrain unless the phone cached them earlier.

## Photos and imagery

1. The app answers requests for `/photos/*` and `/earth/*` in the WebView.
2. The app fetches the file from `https://trainradar.co.in` over HTTPS.
3. The app stores the response in a 100 MB HTTP cache.
   The cache follows the site's cache headers.
4. If the network or the site fails, the app reads the cached copy, even when it is stale.

Android can clear the cache when storage runs low. An uncached photo does not load while the phone is offline. The page needs no CORS headers for this.

Photo credits open inside the app and need internet. Going back reloads the app.

## Share, save and back

- On Android 10 and newer, saving an image writes a PNG to `Pictures/TrainRadar`.
- On older versions, saving opens the Android share sheet. Choose an app to save the image.
- Sharing uses the Android share sheet.
- The Back button closes an open panel first.
- A second Back press sends the app to the background.

## Links and origin

`capacitor.config.json` sets `server.hostname` to `trainradar.co.in` with the `https` scheme. So the app runs at `https://trainradar.co.in`, the public site.

Browser storage, share links, the Rail Passport QR and puzzle links use that origin. Do not change the hostname. Saved trains and the Rail Passport are stored per origin, so a new origin starts empty.

## Privacy and permissions

- The app has no accounts, analytics, ads, alarms or push notifications.
- Saved trains, the Rail Passport and preferences stay on the phone, as on the website.
- The manifest requests internet access and coarse and fine location.
- Nearby asks for location only when you use it.
- Nearby matching runs on the device.
- Photos and imagery come from `trainradar.co.in`. Check reports and map tiles come from the third-party providers the website uses.

## Manual test list

1. Install the APK, turn on airplane mode and open the app.
2. Check that the map and a train's route load offline.
3. Open a station photo with internet on, then turn internet off.
4. Reopen that photo and check that it still loads.
5. Share a train from the app and open the link in a browser.
6. Check that the same train opens.
7. Press Back with a panel open and check that the panel closes before the app exits.
8. Save an image. On Android 10 and newer, check `Pictures/TrainRadar`. On older versions, check that the share sheet opens.
9. Open Photo credits. Check the search box and filters. Go back and check that the app reloads.
10. Rotate the phone and check the layout at phone width.

## Known limits

- The timetable snapshot updates only with a new app build.
- There is no store release. Install the debug APK by hand.
- There is no alarm, push notification or iOS build.
- 3D rides and map background tiles do not work offline unless cached.

## Licence and sharing

- A built APK contains the Survey of India outline.
- Survey of India terms allow only permitted non-commercial uses. Read [the map terms](map-data.md) before you share a build.
- The [MIT Licence](../LICENSE) covers the code and excludes the TrainRadar name, logo, artwork and 3D models.
- See [NOTICE.md](../NOTICE.md) for the full list.
- Only the owner decides on a store release or a public APK.
