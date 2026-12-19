# Copyright and credits

TrainRadar was created by **[Sarthak Aggarwal](https://x.com/_sarthak4)**.

Copyright © 2026 Sarthak Aggarwal for the original TrainRadar work. Contributors and third-party creators retain their respective rights.

## Software licence

TrainRadar’s original software, including its build scripts, tests and accompanying software documentation, is available under the [MIT License](LICENSE). When you redistribute the software or a substantial part of it, include the copyright and permission notices.

The MIT grant excludes the TrainRadar name and logos, artwork, photographs, rendered assets, 3D models, railway databases, maps, imagery and fonts. The original artwork, models and brand remain with their respective owners. The code that generates a model and the exported model are separate works. For a public fork, use your own branding and assets or obtain permission to reuse them.

Each external work keeps its own terms. The table is a guide to the accompanying credits. It does not change the terms of any source or give permission to use names or logos as endorsements.

## Included material

| Material | Source and terms |
| --- | --- |
| Railway network, track geometry and station layouts | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), via Geofabrik. The railway and wayside databases carry [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See the [rail data notes](public/data/README.txt) and [wayside credits](public/data/wayside.txt). |
| Timetable, performance summaries and station delay comparisons | Derived from the [pjay-in archive](https://huggingface.co/datasets/pjay-in/indian-railways-delays) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and regional timetables. See the [data notes](public/data/README.txt) for transformations and the [input list](scripts/sources.json) for source files. |
| Railway stories | The [story records](src/core/stories.json) link individual facts to their sources. Additional observations are calculated from the TrainRadar timetable. |
| Regional rail | [India GTFS](https://github.com/reclaimchennai/India_GTFS) by reclaim.city and the upstream providers. The [Mumbai feed notice](public/mumbai-licence.txt) credits Amogh Lele under MIT. Chennai suburban and MRTS data are under ODbL. Western Railway publishes the additional Mumbai timetables. |
| Station references | [DataMeet Railways](https://github.com/datameet/railways#license) and the Indian Railways entry of [India Geodata](https://yashveeeeeeer.github.io/india-geodata/) list CC0. The latter’s catalogue lists sources including Indian Railways GeoPortal and PM GatiShakti. Check source-specific terms before reusing an extract. |
| Photographs and thumbnails | Each work has its own photographer and licence. See the [credit manifest](src/core/photographs.json), [generated gallery](public/photos/credits.html) and [browsable credits](https://trainradar.co.in/photos/credits). The interface resizes photos and crops some views, including [daily clues](src/core/mystery.json). Preserve individual credit and applicable share-alike terms. |
| 2025 imagery, terrain and land | Contains modified Copernicus Sentinel data (2025). See [imagery sources and transformations](docs/rides/sources.md), [terrain credits](public/terrain-credits.txt) and [Natural Earth](https://www.naturalearthdata.com/). |
| Fonts | [Inter](public/brand/inter-licence.txt) and [Manrope](public/brand/manrope-licence.txt), both under the SIL Open Font License. |
| Bundled software | See [package-lock.json](package-lock.json) for versions. Vite writes dependency notices to `dist/third-party-licences.txt` during a production build. |
| Android app shell | [Capacitor](https://capacitorjs.com/) core and plugins, under the MIT License. See [package-lock.json](package-lock.json) for versions and the [Android guide](docs/android.md). |

## Sources used separately

The Survey of India outline is copyright Survey of India and restricted to permitted non-commercial uses. It is [installed separately](docs/map-data.md). External tiles, the EOX imagery fallback and on-demand [Loko reports](https://loko.devh.in/docs) rely on the respective providers. Confirm their attribution, access and reuse conditions for your deployment. Do not treat availability of a public endpoint as permission for bulk collection. A built Android APK also contains the outline. See the [Android guide](docs/android.md).

## Screenshots

The [train report examples](docs/accuracy.md) include a cropped thumbnail of the [Palakkad–Erode MEMU by Kathiravan51197](https://commons.wikimedia.org/wiki/File:Palakkad_Erode_MEMU.jpg) ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)). The licence applies to the photograph. The report is a test fixture.

The [Rail Passport examples](docs/rail-passport.md) show fictional journeys using the bundled rail data, the TrainRadar [India by rail illustration](docs/artwork.md) and the map sources credited here. The images contain no personal travel history.

The README includes a cropped thumbnail of the [Bengaluru Rajdhani by Sid Sharma5911](https://commons.wikimedia.org/wiki/File:Bangalore_rajdhani_express.jpg) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) and a cropped thumbnail of the [Chenab valley by Ojhayogesh](https://commons.wikimedia.org/wiki/File:Aerial_view_of_Chenab_Bridge_in_2017_2.jpg) ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)). These terms continue to apply to the respective images. Map credits include © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [OpenFreeMap](https://openfreemap.org/) and [terrain providers](public/terrain-credits.txt). The [3D guide](docs/rides/sources.md) lists imagery and building sources.
