"""Проверки правил триггеров на вымышленных пациентах. Запуск: python -m unittest offers.test_rules"""
import unittest
from datetime import date

import pandas as pd

from offers.rules import build_context, find_triggers, prepare_items

AS_OF = date(2026, 9, 30)

SERVICES = pd.DataFrame([
    ("Установка имплантата", "Имплантация", True),
    ("Цельноциркониевая коронка на имплантат", "Имплантация", False),
    ("Профессиональная гигиена полости рта", "Гигиена", False),
    ("Лечение кариеса", "Терапия", False),
    ("Ортодонтическая коррекция несъемным ортодонтическим аппаратом", "Ортодонтия", False),
    ("Ретенционная каппа", "Ортодонтия", False),
    ("Прием врача-стоматолога детского первичный", "Детская", False),
], columns=["service_name", "category", "is_chain_start"])


def run(visits_spec, patient_extra=None, as_of=AS_OF):
    """visits_spec: список (дата, [услуги]). Возвращает коды сработавших триггеров."""
    cat = dict(zip(SERVICES.service_name, SERVICES.category))
    visits, items = [], []
    for i, (d, names) in enumerate(visits_spec, start=1):
        visits.append({"visit_id": i, "patient_id": "p1", "visit_date": d})
        for n in names:
            items.append({"visit_id": i, "service_name": n, "category": cat[n], "sum": 1000.0})
    v = pd.DataFrame(visits)
    it = prepare_items(v, pd.DataFrame(items, columns=["visit_id", "service_name", "category", "sum"]), SERVICES)
    patient = {
        "patient_id": "p1", "last_visit": max(d for d, _ in visits_spec), "n_visits": len(visits_spec),
        "n_paid_visits": len(visits_spec), "revenue": 1000.0, "avg_check": 1000.0, "is_child": False,
    }
    patient.update(patient_extra or {})
    patients = pd.DataFrame([patient])
    ctx = build_context(patients, it, as_of=as_of)
    return [t.code for t in find_triggers(patient, it, ctx)]


class TriggerRulesTests(unittest.TestCase):
    def test_implant_control_after_a_year(self):
        codes = run([("2025-10-05", ["Установка имплантата"]),
                     ("2025-10-20", ["Цельноциркониевая коронка на имплантат"])])
        self.assertIn("implant_control", codes)
        self.assertNotIn("unfinished_implant", codes)

    def test_implant_without_crown_is_unfinished(self):
        codes = run([("2026-04-01", ["Установка имплантата"]), ("2026-09-01", ["Лечение кариеса"])])
        self.assertIn("unfinished_implant", codes)
        self.assertNotIn("implant_control", codes)

    def test_fresh_implant_is_not_unfinished_yet(self):
        codes = run([("2026-09-01", ["Установка имплантата"])])
        self.assertNotIn("unfinished_implant", codes)

    def test_hygiene_due_and_hygiene_only(self):
        codes = run([("2026-01-10", ["Профессиональная гигиена полости рта"]),
                     ("2026-03-10", ["Профессиональная гигиена полости рта"])])
        self.assertIn("hygiene_due", codes)
        self.assertIn("hygiene_only", codes)

    def test_hygiene_plus_treatment_is_not_hygiene_only(self):
        codes = run([("2026-09-10", ["Профессиональная гигиена полости рта", "Лечение кариеса"])])
        self.assertNotIn("hygiene_only", codes)
        self.assertNotIn("hygiene_due", codes)

    def test_lost_after_first_visit(self):
        self.assertIn("lost_after_first", run([("2026-05-01", ["Лечение кариеса"])]))
        self.assertNotIn("lost_after_first", run([("2026-08-01", ["Лечение кариеса"])]))

    def test_ortho_gap_triggers_unless_retention_started(self):
        corr = "Ортодонтическая коррекция несъемным ортодонтическим аппаратом"
        self.assertIn("unfinished_ortho", run([("2026-03-01", [corr]), ("2026-06-01", [corr])]))
        self.assertNotIn("unfinished_ortho",
                         run([("2026-03-01", [corr]), ("2026-06-01", ["Ретенционная каппа"])]))

    def test_child_checkup_and_school_season(self):
        child = [("2026-02-01", ["Прием врача-стоматолога детского первичный"])]
        self.assertIn("child_checkup", run(child, {"is_child": True}))
        self.assertIn("seasonal", run(child, {"is_child": True}, as_of=date(2026, 8, 15)))
        self.assertNotIn("seasonal", run(child, {"is_child": True}))  # сентябрь — не сезон


if __name__ == "__main__":
    unittest.main()
