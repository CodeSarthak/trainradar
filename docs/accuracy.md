# How to read a train estimate

If you heard a train go by, start with **Nearby** and compare the first few candidates. A recent report on a train can help rule it in or out. A late train can be much farther back than the map suggests, especially if no recent update is available. Confirm travel plans with [NTES](https://enquiry.indianrail.gov.in/mntes/).

## Reading the card

| Estimated stop on desktop | Reported departure on a phone |
| --- | --- |
| <img src="screenshots/estimate-panel.png" width="300" alt="An estimated stop at Anekal Road with no fresh report"> | <img src="screenshots/report-panel.png" width="300" alt="Hosur departure at 17:55 is checked, Anekal Road is skipped and Heelalige is next"> |

These [test examples](../tests/features.mjs) use a simulated report. The skipped stop is fictional. The photograph illustrates the type of train. [Image credits](../NOTICE.md#screenshots).

- **Schedule** shows the booked clock. **Expected** shows a projection. A **✓** marks a reported event. A confirmed arrival at a station does not establish a departure time.
- **Last report** describes the delay at the last reported event. A train can gain or lose time before its next stop. Refresh checks for another update.
- **≈** marks a modelled speed. The dial is unavailable if the track, elapsed time or departure evidence cannot support a credible value. A dotted route indicates uncertain track geometry.

## What drives the map

1. The [timetable builder](../scripts/timetable.py) infers operating days and stop sequences from [pjay-in’s NTES archive](https://huggingface.co/datasets/pjay-in/indian-railways-delays). Separate [regional timetables](../NOTICE.md#included-material) supplement that coverage. The [snapshot](../public/data/snapshot.json) is refreshed manually. Changes, diversions and cancellations can be missing.
2. The [timing model](../scripts/pack.py) combines scheduled times, typical delays and [measured section durations](../scripts/run_times.py). It fits these clocks together subject to minimum travel and dwell times. The [motion code](../src/core/motion.ts) moves each dated run along a mapped railway, allowing time for acceleration and braking. The national count can include two different departures of the same service.
3. When a visitor opens the live map, [Network updates](../src/ui/useServiceChanges.ts) requests service changes, a position snapshot and completed runs through [Loko](https://loko.devh.in/docs). Open the train count to check coverage or refresh. The map never polls. The fraction with recent reports measures coverage. It cannot tell you how many trains are in the correct place.
4. [Map reports](../src/core/networkReports.ts) must match the journey date, schedule and mapped railway. Both the batch time and the individual train’s timestamp matter. A row older than 30 minutes can guide a projection up to 90 minutes old only at a booked departure whose clock, delay and next station agree. It stays out of the recent count. Some passing stations measure distance from a different point. If their kilometres conflict, the map requires a recent position and two identifiable stations in the right order on one matching track section. For a departed train on a long section with reversed markers, a position up to 2.5 km before a passing station can qualify when the next code is the next booked stop and the delay-adjusted clock fits the section. Lateral error must stay within 650 metres. If the current distance misses by both 30 km and 25%, only a departed train from the main timetable with reversed markers can qualify. The position must be within 650 metres of the named station, the next booked stop must match by code and distance (within 12 km or 6%), and the reported delay must fit the section clock within 12 minutes. Offsets exceeding both 200 km and one third of the route distance travelled are rejected. Imported suburban trains are excluded from this allowance and need the same station evidence and a close timetable match. A refreshed coordinate at a booked departure can use its reported delay to estimate time since departure. The implied departure must be within 30 minutes and cannot place the train past the following stop’s predicted departure by more than one minute. Otherwise the map uses the position’s own clock. If a train is still marked as stopped, the map keeps the departure unconfirmed. A map update never grants a check mark or establishes speed.
5. [Notices](../src/core/serviceChanges.ts) apply to a train number and its **origin date in India**. Notices for imported suburban services also require both matching endpoints. A confirmed full cancellation removes the moving pin and leaves a cancelled row on the station board. A new departure shifts future estimates. Shortened journeys use the portion we can identify. When a diversion or partial cancellation lacks a verified route, the pin stays hidden. The published schedule remains available. An incomplete list, a delayed report or an outage can still leave missing or incorrect pins.
6. Selecting an eligible train requests Where Is My Train status through Loko for that number and date. The map rejects [moving train reports](../src/core/reports.ts) older than 30 minutes on receipt. A [dated completion](../src/core/arrivals.ts) at the correct terminal can retire a pin for up to a day. The network check also matches the scheduled departure and route length. If the kilometre reading disagrees by more than 5 km and 12%, the map requires both booked endpoints, a positive station flag, a point within 350 m of the final station, a matching scheduled arrival and an update no earlier than 30 minutes before that arrival. This exception allows up to 20% difference, capped at 50 km. A closed record at an intermediate station cannot retire a train. The time the feed closed its record cannot establish an arrival time. The source may have updated since the last station event. Only an observed time gets a tick. Earlier evidence can anchor a later projection as it ages. Imported regional timetables, parcel trains and external lookups have no automatic individual check.
7. **Check reports** on a station board separately requests that station through Loko. [Board checks](../src/core/boardReports.ts) require a matching visit, origin date and schedule before a report can change a time. An event needs a dated observation before it gets a tick. The browser keeps a checked board for 15 minutes and rechecks the 45-minute limit on individual updates. A matching, [recent station event](../src/core/stationFixes.ts) can also correct the map. A cancellation at one station cannot cancel the whole journey. The [station comparison](roadmap.md#4-station-disruption-index) has stricter rules.

### Winter timetable changes

The [service calendar](../src/core/serviceCalendar.ts) covers a limited set of published winter cancellations in 2026–27. The affected directions are 15033/34 and 15079/80 from the [Patliputra changes](https://www.jagran.com/bihar/samastipur-bihar-train-cancellations-winter-fog-impacts-dec-feb-services-40450479.html) and 15073–76 from the [Triveni changes](https://ndtv.in/utility-news/dhanbad-division-12-trains-cancelled-from-december-to-february-the-list-includes-trains-running-from-up-and-punjab-to-rajasthan-12372536). The dates and weekdays also appear in the [winter schedule summary](https://www.etnownews.com/infrastructure/indian-railways-cancels-26-trains-due-to-winter-fog-from-december-1-to-march-2-2027-trains-including-garib-rath-triveni-and-north-east-express-cancelled-due-to-fog-check-dates-and-full-list-article-156590215). Verify any change against [NTES](https://enquiry.indianrail.gov.in/mntes/) for the train’s start date.

Each entry has a number, two endpoints, an inclusive date range and specific weekdays in India. A cancellation in the calendar applies only to a normally scheduled departure. It expires at the end of the stated range. Dated service notices, including reinstatements, and matching run evidence take priority. A forecast alone cannot restore a cancelled service. The live map and station board identify planned cancellations separately from new reports. The calendar is maintained by hand and covers only these routes.

### Renumbered trains and limited runs

The [service windows](../src/core/serviceWindows.ts) apply to the **20 December 2026 snapshot**. Dates refer to the day the train starts in India. A train can finish its last trip after midnight.

- [Fatuha–Buxar changed numbers](https://deshajtimes.com/news/bihar/buxar/buxar-fatuha-passenger-train-memu-rake-resumes-new-number/359140/) from 53261 to 63261 on 19 December. Buxar–Fatuha changed from 53262 to 63262 on 20 December. We checked the first dated runs against [NTES](https://enquiry.indianrail.gov.in/mntes/). The MEMUs use the previous booked stops and the same timing profile until they have their own history. The old numbers remain available for past dates. Live reports and performance records stay with the number they describe.
- The listed last departures for [09151 from Udhna](https://etrain.info/train/Udn-Mbi-Spl-09151/live) and [09152 from Madhubani](https://etrain.info/train/Mbi-Udn-Spl-09152/live) were 11 and 13 December respectively. Later dates have no scheduled pin. The card distinguishes this from a reported cancellation.

Recheck these routes on a timetable refresh. The adjustments do not carry over to a different snapshot, which may already include new numbers or extensions. Station totals and the network summary count only numbers in service at the snapshot date.

### Konark Express at Dadar

[Central Railway's CSMT block](https://theprint.in/india/cr-extends-traffic-power-blocks-for-csmt-redevelopment/3122270/) runs through 15 January 2027. Train 11020 reaches Dadar two days after leaving Bhubaneswar New, so the last origin date covered here is 13 January.

The [pjay-in archive](https://huggingface.co/datasets/pjay-in/indian-railways-delays/tree/a8e13ce93badaf85ddb73539516669c95edb87d8/data/2026) for 16 November–20 December 2026 has 34 partial runs and one diversion for 11020. The first origin date in these files is 14 November. The timetable builder counts the section to Dadar only on partial runs with a reported start, a Dadar arrival and no report onward. It excludes the diversion. The normal weekday checks still apply.

### Temporary endpoints at Siliguri

The [calendar](../src/core/serviceCalendar.ts) preserves the operating part of four services when the report feed misses a partial cancellation. The [archived runs](https://huggingface.co/datasets/pjay-in/indian-railways-delays) confirm these changes through 20 December. We checked each direction separately for 21 and 22 December in [NTES](https://enquiry.indianrail.gov.in/mntes/).

- 15463 from Balurghat and 15468 from Bamanhat terminated at Siliguri Junction instead of Haldibari for starts on 17–22 December 2026.
- 15464 to Balurghat and 15467 to Bamanhat started at Siliguri Junction for starts on 18–22 December 2026.

These are verified dates only. A partial trip can be missing from the regular weekday pattern, so its operating section is tied to the dated change. Live notices take priority and evidence on the excluded section overrides the fallback. The calendar does not mark a time as observed.

### When the timetable is missing a departure

A shared train link keeps the origin date within seven days either side of today. Invalid or older links open search so you can choose a departure. If the weekly timetable has no departure for that date, the card shows the usual route and hides movement. An explicit cancellation can still appear, including in a search for a number missing from the timetable. A manually fetched schedule alone gives no position.

On a missing weekday, a checked station board can restore a run when it supplies a recent reported departure, the matching scheduled call, both route endpoints and the origin date. A matching full cancellation still takes precedence. The original weekly calendar stays unchanged.

## How much do earlier reports help?

This is an **offline simulation**. We froze the 14 December 2026 timetable and historical model (`562f932751c5`). We tested departures starting 15–17 December, with completed records available through 20 December. We compared the same 241,999 intermediate arrivals on matching schedules and mapped sections. Missing pins counted as misses. We hid the target arrival and later events until after each prediction.

| Information available to the simulation | Visible and within both 10 route km and 15 min | Visible over 50 route km away | Missing |
| --- | ---: | ---: | ---: |
| Timetable and historical model | 157,131 (64.9%) | 12,567 | 7,602 |
| Origin departure only, when available | 163,331 (67.5%) | 9,783 | 4,084 |
| One map snapshot using the last eligible departure | 221,517 (91.5%) | 1,985 | 1,101 |
| Prior departures retained during the journey | 222,689 (92.0%) | 596 | 727 |

For the last two rows we allowed a 15-minute reporting lag. We supplied earlier recorded departures at their station coordinates. The snapshot admitted a point on 222,458 checks. The last row kept earlier evidence even across long gaps. Production coverage, signal quality and delays in delivery vary. **These percentages cannot establish live accuracy.** The archive cannot locate a moving train between stations.

Of 734 archived full cancellations, 224 would have appeared as moving services on the frozen timetable. Supplying a matching simulated notice removed all 224 dated pins. Another 48 involved a missing weekday and 462 involved numbers absent from the timetable. The app retained all 510 additional notices without creating a moving train. This measures how the app handles a notice. It gives no information about whether a real notice arrived before departure.

A separate check found 185 completed journeys with matching endpoints on weekdays missing from that timetable. Of these, 183 had a recorded origin departure. Simulating a station check one minute after departure restored all 183. Replacing the observations with forecasts restored none. These additional journeys are outside the position comparison above.

[Reproduce the comparison](../scripts/README.md#check-the-installed-map-against-later-runs). With each refresh, compare coverage, missing trains and large errors alongside the headline percentage. For field checks, record the train number, origin date, location, event type and both timestamps. Check the same dated train on [NTES](https://enquiry.indianrail.gov.in/mntes/). A recent map point alone cannot confirm the actual location.

## Earlier timing and Nearby checks

We tested snapshot `562f932751c5` from 14 December 2026 against the 15 and 16 December archive files. Only later starts, completed runs, enabled days and matching endpoints qualified. For each arrival we matched the station in order, allowed a schedule difference of up to ten minutes and excluded reversed clocks and extreme timestamps. Errors below are absolute. P90 means nine in ten errors were at or below that value.

| Prediction | Arrivals | Median error | P90 error | Within 5 min |
| --- | ---: | ---: | ---: | ---: |
| Timetable alone | 137,307 | 14 min | 69 min | 24.7% |
| Map without a report | 137,307 | 5.9 min | 33.3 min | 47.5% |
| Next stop on the replay subset, without a report | 93,253 | 6.7 min | 35.7 min | 42.7% |
| Same subset with an immediate departure report | 93,253 | 1.3 min | 6.6 min | 86.2% |

The replay requires an unchanged stop sequence, a matched section and a confirmed departure. At each departure the model receives observations up to that moment and no future ETA. Nine of 93,262 attempted updates lacked an accepted departure. Real updates can arrive late, supply their own ETA or be unavailable. The last row describes this controlled case only.

At **124,736 intermediate arrivals**, the median distance along the route from the station to the projected train was **3.44 km**. The 90th percentile was **20.17 km**. These are station checks. The archive cannot measure positioning error halfway between stops.

For **2,000** reproducibly sampled intermediate arrivals, we placed a pin at the station at the reported time with a 5 km radius and no fresh reports. The correct dated run ranked first **1,194 times** and in the top three **1,724 times**. Rural trackside sightings, cancelled services and trains absent from the snapshot are outside this test. Some long journeys were still incomplete at the end of the archive window.

These earlier results describe the 14 December release and its original replay code. For a separate seven-day timing test, use the [snapshot evaluation](../scripts/README.md#update-the-railway-snapshot).
