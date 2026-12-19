# iOS app

TrainRadar uses Capacitor 9 and Swift Package Manager. The app ID is `in.co.trainradar`.
Only the owner decides on a store release.

## Build for the simulator

Use a Mac with Xcode, an iOS simulator runtime, Node.js 24 and npm.
Read the [map terms](map-data.md) before installing the map layer.

1. Run `npm ci` from the project root.
2. Run `npm run setup:map`.
3. Run `npm run ios:build` for an unsigned Debug build.
4. Open `ios/App/App.xcodeproj` in Xcode.
5. Select the App scheme and an iPhone or iPad simulator.
6. Press Run.

After web changes, run `npm run ios:sync` before running from Xcode.
This rebuilds the website, stages `dist-app` and updates the native project.
Keep generated web files, package symlinks and signing settings out of Git.

## What runs on the phone

The timetable and map load from the app. The page uses `capacitor://trainradar.co.in`.
Shared links and QR codes use `https://trainradar.co.in`.

Photos and Earth textures need a connection on first use. The native handler
requests them over HTTPS and shares a 100 MiB disk cache between them.
If a request fails offline, or the website answers with a server error, the
handler can use a cached copy. Photo credits needs internet on first use.
Terrain and software credits open in the browser, so they need internet too.
Nearby asks for location access when you use it. To save an image, choose
Save Image in the share sheet.

The app does not follow the iOS text-size setting.

## Check a change

Run the [web checks](../CONTRIBUTING.md#test-the-change).
Run the path tests from the project root.

```sh
mkdir -p .cache/ios
swiftc ios/App/App/AssetPath.swift ios/Tests/main.swift -o .cache/ios/path
.cache/ios/path
```

Search for 22691. Open NDLS and check its photograph. Try Above the Chenab.
Check the share sheet and cancel it. Restart the app and check Saved.

## Licence

The Survey of India outline is for non-commercial use.
The TrainRadar name, logo and artwork are outside the MIT licence.
See the [copyright and third-party notices](../NOTICE.md).
