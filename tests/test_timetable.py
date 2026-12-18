"""Small synthetic examples. No NTES downloads or production tables."""

from datetime import date, timedelta
import json
from pathlib import Path
import tempfile
import unittest

import duckdb
from scripts.evaluate import score_calls
from scripts.replay import export_events
from scripts.timetable import calendar, midnight_calls


class EvaluationTests(unittest.TestCase):
    def test_replay_keeps_only_reported_clocks_on_the_origin_day_axis(self):
        with tempfile.TemporaryDirectory() as work, duckdb.connect() as db:
            raw = str(Path(work) / 'events.parquet')
            output = Path(work) / 'events.jsonl'
            db.execute(
                """
                copy (select '00001' train_number, date '2026-12-15' start_date,
                    'completed' status, 2 seq, 'B' station_code,
                    timestamp '2026-12-16 00:02' scheduled_arrival,
                    timestamp '2026-12-16 00:03' scheduled_departure,
                    timestamp '2026-12-16 00:12' actual_arrival,
                    timestamp '2026-12-16 00:13' actual_departure,
                    true arrival_reported, false departure_reported) to ? (format parquet)
            """,
                [raw],
            )
            export_events([raw], output)
            self.assertEqual(
                json.loads(output.read_text()),
                {'num': '00001', 'd': '2026-12-15', 'calls': [['B', 1442, 1443, 1452, None]]},
            )
            with self.assertRaisesRegex(ValueError, 'Duplicate'):
                export_events([raw, raw], output)

    def test_later_files_can_include_earlier_runs_and_revised_clocks(self):
        with duckdb.connect() as db:
            db.execute("""
                create table fit as select '01001' num, 'A' prev, 'B' code, 200 arrival,
                    150 departure, 6 aa, 2 dd, 60 km, 4 mask
            """)
            db.execute("""
                create table raw as select '01001' num, 'MEX' cat, d, 'completed' status,
                    seq, code, a, b, arr, dep from (values
                      (date '2026-12-08'), (date '2026-12-15'), (date '2026-12-16')
                    ) as dates(d) cross join (values
                      (1, 'A', 151, 151, null, 3), (2, 'B', 208, 210, 2, null)
                    ) as calls(seq,code,a,b,arr,dep)
            """)
            score_calls(db, '2026-12-08')
            # Only the second Tuesday qualifies. The observed 210 is ten
            # minutes after the frozen 200, two after the revised 208.
            self.assertEqual(
                db.execute('select * from scores').fetchall(), [('MEX', 10, 6, 56, 50, 54, 60)]
            )


# A 35-day window ending on Monday 14 December 2026. Bit 0 is Sunday.
LAST = date(2026, 12, 14)
FIRST = LAST - timedelta(days=34)
SUN, MON, TUE, WED, THU, FRI, SAT = (1 << i for i in range(7))
DAILY = 0b1111111


def runs(first=FIRST, last=LAST, every=1, status='completed'):
    return [(first + timedelta(days=i), status) for i in range(0, (last - first).days + 1, every)]


class CalendarTests(unittest.TestCase):
    def test_daily_and_weekly_services(self):
        self.assertEqual(calendar(runs(), LAST, 0, False), DAILY)
        wednesdays = runs(date(2026, 11, 11), every=7)
        self.assertEqual(len(wednesdays), 5)
        self.assertEqual(calendar(wednesdays, LAST, 0, False), WED)
        weekend = runs(date(2026, 11, 15), every=7) + runs(date(2026, 11, 16), every=7)
        self.assertEqual(calendar(weekend, LAST, 0, False), SUN | MON)

    def test_one_run_is_not_a_service(self):
        self.assertEqual(calendar([(LAST, 'completed')], LAST, 0, False), 0)
        self.assertEqual(calendar([], LAST, 0, False), 0)

    def test_special_services_need_three_runs_on_each_weekday(self):
        evidence = [
            (date(2026, 11, 25), 'completed'),
            (date(2026, 12, 2), 'completed'),
            (date(2026, 12, 10), 'completed'),
        ]
        # Two Wednesdays are enough for a regular service. A lone Thursday is not.
        self.assertEqual(calendar(evidence, LAST, 0, False), WED)
        self.assertEqual(calendar(evidence, LAST, 0, True), 0)
        evidence.append((date(2026, 12, 9), 'completed'))
        self.assertEqual(calendar(evidence, LAST, 0, True), WED)

    def test_recent_cancellations_and_withdrawn_weekdays(self):
        def daily_except(dropped, status='cancelled'):
            kept = [(d, s) for d, s in runs() if d not in dropped]
            return kept + [(d, status) for d in dropped]

        # One cancelled Friday keeps the day. Two in a row remove it.
        once = daily_except({date(2026, 12, 11)})
        self.assertEqual(calendar(once, LAST, 0, False), DAILY)
        twice = daily_except({date(2026, 12, 4), date(2026, 12, 11)})
        self.assertEqual(calendar(twice, LAST, 0, False), DAILY & ~FRI)
        # A weekday that stopped appearing in the archive two weeks ago is dropped.
        sundays = [(d, s) for d, s in runs() if d.weekday() != 6 or d <= date(2026, 11, 22)]
        self.assertEqual(calendar(sundays, LAST, 0, False), DAILY & ~SUN)

    def test_withdrawn_service(self):
        # A service needs a run in the last eight days, each weekday one in the last 13.
        self.assertEqual(calendar(runs(last=date(2026, 12, 5)), LAST, 0, False), 0)
        # Last seen on Sunday 6 December. Monday last ran on 30 November.
        self.assertEqual(calendar(runs(last=date(2026, 12, 6)), LAST, 0, False), DAILY & ~MON)

    def test_long_journeys_are_judged_on_days_that_could_have_finished(self):
        # Runs from 5 December onward have not completed in the archive yet.
        evidence = runs(last=date(2026, 12, 4))
        self.assertEqual(calendar(evidence, LAST, 0, False), 0)
        self.assertEqual(calendar(evidence, LAST, 3, False), DAILY)
        # Unfinished runs after the reliable date do not count as cancellations.
        unfinished = runs(date(2026, 12, 5), status='cancelled')
        self.assertEqual(calendar(evidence + unfinished, LAST, 3, False), DAILY)

    def test_new_daily_service_from_its_first_week(self):
        week = runs(date(2026, 12, 8))
        self.assertEqual(calendar(week, LAST, 0, False), DAILY)
        self.assertEqual(calendar(week, LAST, 0, True), 0)
        # Three starts are not yet enough to assume the other weekdays.
        self.assertEqual(calendar(runs(date(2026, 12, 12)), LAST, 0, False), 0)


class MidnightTests(unittest.TestCase):
    def test_repair_only_supported_arrivals(self):
        with duckdb.connect() as db:
            db.execute("""
                create table raw(
                    num varchar, d date, status varchar, seq integer,
                    a integer, b integer, arr integer)
            """)
            samples = [
                ('valid', 1420, 2878, 1443, 1472, -1420),
                ('stay', 1420, 1438, 1443, 1472, 20),
                ('reported', 1420, 2878, 1443, 1472, 17),
                ('unknown', 1420, 2878, 1443, 1472, None),
                ('before', 1440, 2878, 1443, 1472, -1420),
                ('after', 1420, 2878, 1443, 1441, -1420),
                ('long', 1200, 2820, 1499, 1630, -1420),
                ('midday', 2100, 3600, 2200, 2400, -1420),
            ]
            for code, prev, arrive, depart, following, delay in samples:
                db.executemany(
                    "insert into raw values (?, '2026-12-06', 'completed', ?, ?, ?, ?)",
                    [
                        (code, 1, prev, prev, 10),
                        (code, 2, arrive, depart, delay),
                        (code, 3, following, following, 20),
                    ],
                )
            self.assertEqual(midnight_calls(db), 3)
            self.assertEqual(midnight_calls(db), 0)
            for code, prev, a, b, following, delay in samples:
                record = db.execute(
                    'select a,b,arr from raw where num=? order by seq', [code]
                ).fetchall()
                self.assertEqual(record[0], (prev, prev, 10))
                self.assertEqual(record[2], (following, following, 20))
                repair = code in ('valid', 'reported', 'unknown')
                self.assertEqual(
                    record[1], (a - 1440 if repair else a, b, 20 if code == 'valid' else delay)
                )


if __name__ == '__main__':
    unittest.main()
