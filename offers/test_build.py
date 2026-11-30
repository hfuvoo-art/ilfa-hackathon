"""Проверки сборки таблицы offers на вымышленной базе. Запуск: python -m unittest offers.test_build"""
import sqlite3
import unittest

import pandas as pd

from offers.build import OFFER_COLUMNS, build, regenerate


def make_db():
    con = sqlite3.connect(":memory:")
    pd.DataFrame([
        {"patient_id": "a", "last_name": "Ф1", "first_name": "И1", "last_visit": "2026-03-01", "n_visits": 1,
         "n_paid_visits": 1, "revenue": 5000.0, "avg_check": 5000.0, "is_child": 0},
        {"patient_id": "b", "last_name": "Ф2", "first_name": "И2", "last_visit": "2026-09-20", "n_visits": 1,
         "n_paid_visits": 1, "revenue": 7000.0, "avg_check": 7000.0, "is_child": 0},
    ]).to_sql("patients", con, index=False)
    pd.DataFrame([
        {"visit_id": 1, "patient_id": "a", "visit_date": "2026-03-01", "comment": "тревожная, боится уколов"},
        {"visit_id": 2, "patient_id": "b", "visit_date": "2026-09-20", "comment": "гигиена"},
    ]).to_sql("visits", con, index=False)
    pd.DataFrame([
        {"visit_id": 1, "service_name": "Профессиональная гигиена", "category": "Гигиена", "sum": 5000.0},
        {"visit_id": 2, "service_name": "Профессиональная гигиена", "category": "Гигиена", "sum": 7000.0},
    ]).to_sql("visit_items", con, index=False)
    pd.DataFrame([{"service_name": "Профессиональная гигиена", "category": "Гигиена",
                   "follow_up_days": 180, "is_chain_start": 0}]).to_sql("services", con, index=False)
    return con


class BuildTests(unittest.TestCase):
    def test_build_writes_contract_tables(self):
        con = make_db()
        offers = build(con)
        stored = pd.read_sql("SELECT * FROM offers", con)
        self.assertEqual(list(stored.columns), OFFER_COLUMNS)
        self.assertTrue(stored["offer_id"].is_unique)
        self.assertEqual(set(stored["generated_by"]), {"template"})
        # пациент «a»: один визит давно, гигиена — поводы есть, тон спокойный из-за комментария
        a = offers[offers["patient_id"] == "a"]
        self.assertEqual(len(a), 1)  # в очереди один повод на пациента
        self.assertEqual(a["trigger"].iloc[0], "hygiene_due")  # подходили hygiene_due и lost_after_first
        self.assertEqual(a["reason"].iloc[0], "Последняя профессиональная гигиена 01.03.2026, прошло 203 дня")
        self.assertEqual(set(a["tone"]), {"calm"})
        self.assertTrue(all("{name}" in t for t in a["text"]))
        tags = pd.read_sql("SELECT * FROM comment_tags", con)
        self.assertEqual(tags.to_dict("records"), [{"visit_id": 1, "patient_id": "a", "tag": "anxious"}])

    def test_regenerate_touches_only_one_patient(self):
        con = make_db()
        build(con)
        pd.DataFrame([{c: None for c in OFFER_COLUMNS} | {"offer_id": "x", "patient_id": "other"}]) \
            .to_sql("offers", con, if_exists="append", index=False)
        before = pd.read_sql("SELECT * FROM offers WHERE patient_id = 'a'", con)
        result = regenerate("a", con)
        after = pd.read_sql("SELECT * FROM offers", con)
        self.assertEqual(len(result), len(before))
        self.assertIn("x", set(after["offer_id"]))  # чужие офферы на месте
        self.assertTrue(after["offer_id"].is_unique)  # повторный пересчёт не плодит дубли
        self.assertEqual((after["patient_id"] == "a").sum(), len(before))


    def test_regenerate_looks_only_at_one_patient_and_skips_model(self):
        from unittest import mock

        import offers.build as b
        con = make_db()
        build(con)
        calls = []
        real = b.find_triggers
        with mock.patch.object(b, "find_triggers", side_effect=lambda p, *a: calls.append(p["patient_id"]) or real(p, *a)), \
                mock.patch.object(b, "return_probabilities", side_effect=AssertionError("модель не должна обучаться")):
            regenerate("a", con)
        self.assertEqual(calls, ["a"])  # поводы искали только у одного пациента

    def test_regenerate_keeps_priority_from_table_if_reason_same(self):
        con = make_db()
        build(con)
        con.execute("UPDATE offers SET priority = 12345.0 WHERE patient_id = 'a'")
        con.commit()
        result = regenerate("a", con)
        self.assertEqual(result[0]["priority"], 12345.0)  # приоритет из полной сборки (с моделью)
        # повод изменился — приоритет пересчитан
        con.execute("UPDATE offers SET reason = 'старый повод' WHERE patient_id = 'a'")
        con.commit()
        self.assertNotEqual(regenerate("a", con)[0]["priority"], 12345.0)

    def test_regenerate_unknown_patient_changes_nothing(self):
        con = make_db()
        build(con)
        before = pd.read_sql("SELECT * FROM offers", con)
        self.assertEqual(regenerate("нет-такого", con), [])  # без исключения: app его не ловит
        pd.testing.assert_frame_equal(before, pd.read_sql("SELECT * FROM offers", con))  # таблица не тронута

    def test_regenerate_without_offers_table(self):
        con = make_db()
        result = regenerate("a", con)
        self.assertEqual(len(pd.read_sql("SELECT * FROM offers", con)), len(result))


if __name__ == "__main__":
    unittest.main()
