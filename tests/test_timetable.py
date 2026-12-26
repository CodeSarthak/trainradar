"""Small synthetic examples. No NTES downloads or production tables."""

from datetime import date
import json
from pathlib import Path
import tempfile
import unittest

import duckdb
from scripts.evaluate import score_calls
from scripts.replay import export_events
from scripts.timetable import dadar_terminations, midnight_calls, source


class EvaluationTests(unittest.TestCase):
    def test_appended_sighting_is_not_a_terminal(self):
        with tempfile.TemporaryDirectory() as work, duckdb.connect() as db:
            raw = str(Path(work) / 'events.parquet')
            output = Path(work) / 'events.jsonl'
            db.execute(
                """
                copy (select '15073' train_number, 'Sample' train_name, 'MEX' category,
                    date '2026-12-19' start_date, 'completed' status,
                    false arrival_reported, false departure_reported,
                    null::integer arrival_delay_min, null::integer departure_delay_min,
                    null::timestamp actual_departure, * from (values
                        (1, 'SGRL', null, timestamp '2026-12-19 16:00', null),
                        (42, 'TPU', timestamp '2026-12-20 15:35', null, null),
                        (1029, 'UTR', null, null, timestamp '2026-12-20 06:58')
                    ) as calls(seq,station_code,scheduled_arrival,scheduled_departure,actual_arrival))
                to ? (format parquet)
                """,
                [raw],
            )
            with source([raw]) as data:
                self.assertEqual(
                    data.execute('select code,a,b from raw order by seq').fetchall(),
                    [('SGRL', 960, 960), ('TPU', 2375, 2375)],
                )
            export_events([raw], output)
            self.assertEqual(
                [c[0] for c in json.loads(output.read_text())['calls']], ['SGRL', 'TPU']
            )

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
                {
                    'num': '00001',
                    'd': '2026-12-15',
                    'status': 'completed',
                    'calls': [['B', 1442, 1443, 1452, None]],
                },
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


class DadarTests(unittest.TestCase):
    def test_only_the_reported_short_working_counts(self):
        with duckdb.connect() as db:
            db.execute("""
                create table raw as
                select '11020' num, date '2026-12-01'+i::int d, 'partially_cancelled' status,
                       seq, code, a, b, arr, dep
                from range(7) days(i) cross join (values
                    (1, 'BBSN', 880, 880, null, 0),
                    (2, 'BBS', 900, 920, 1, 2),
                    (3, 'DR', 3040, 3043, 10, null),
                    (4, 'CSMT', 3135, 3135, null, null)
                ) calls(seq,code,a,b,arr,dep);
                update raw set status='diverted' where day(d)=2;
                update raw set arr=null where day(d)=3 and code='DR';
                update raw set dep=5 where day(d)=4 and code='DR';
                update raw set arr=9 where day(d)=5 and code='CSMT';
                update raw set num='11019' where day(d)=6;
                update raw set dep=null where day(d)=7 and code='BBSN';
            """)
            dadar_terminations(db, date(2027, 1, 16))
            self.assertEqual(db.execute('select count(*) from raw').fetchone(), (28,))
            dadar_terminations(db, date(2026, 12, 20))
            self.assertEqual(
                db.execute("""select code,b,dep from raw where status='completed'
                              order by seq""").fetchall(),
                [('BBSN', 880, 0), ('BBS', 920, 2), ('DR', 3040, None)],
            )
            self.assertEqual(
                db.execute("select count(*) from raw where code='CSMT'").fetchone(), (6,)
            )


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
