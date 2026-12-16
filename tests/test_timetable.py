"""Small synthetic examples. No NTES downloads or production tables."""

import unittest

import duckdb
from scripts.timetable import midnight_calls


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
