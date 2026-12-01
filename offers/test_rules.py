"""Проверки правил триггеров на вымышленных пациентах. Запуск: python -m unittest offers.test_rules"""
import unittest
from datetime import date, timedelta

import pandas as pd

from offers.rules import (Trigger, build_context, days_word, find_triggers, is_child_patient, load_config,
                          prepare_items, select_for_queue)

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


def ago(days):
    """Дата за days дней до среза 30.09.2026 в формате ГГГГ-ММ-ДД."""
    return (AS_OF - timedelta(days=days)).isoformat()


def run(visits_spec, patient_extra=None, as_of=AS_OF, full=False):
    """visits_spec: список (дата, [услуги]). Возвращает коды сработавших триггеров
    (или сами триггеры, если full=True)."""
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
    found = find_triggers(patient, it, ctx)
    return found if full else [t.code for t in found]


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

    def test_hygiene_only_waits_after_recent_visit(self):
        # была на гигиене сегодня или неделю назад — не пишем сразу; через 30 дней — можно
        hyg = "Профессиональная гигиена полости рта"
        self.assertNotIn("hygiene_only", run([(ago(0), [hyg])]))
        self.assertNotIn("hygiene_only", run([(ago(29), [hyg])]))
        self.assertIn("hygiene_only", run([(ago(30), [hyg])]))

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


    # --- Доработка по заданию от 29.11: границы, повод с датой, один повод в очереди ---

    def test_lost_after_first_boundary_89_90_91(self):
        # условие «прошло больше 90 дней»: 90 — ещё рано, 91 — пора
        self.assertNotIn("lost_after_first", run([(ago(89), ["Лечение кариеса"])]))
        self.assertNotIn("lost_after_first", run([(ago(90), ["Лечение кариеса"])]))
        self.assertIn("lost_after_first", run([(ago(91), ["Лечение кариеса"])]))

    def test_hygiene_due_boundary_179_180_181(self):
        # условие «прошло 180 дней и больше»: 179 — ещё рано, 180 и 181 — пора
        hyg = "Профессиональная гигиена полости рта"
        self.assertNotIn("hygiene_due", run([(ago(179), [hyg])]))
        self.assertIn("hygiene_due", run([(ago(180), [hyg])]))
        self.assertIn("hygiene_due", run([(ago(181), [hyg])]))

    def test_reason_has_event_and_date(self):
        lost = [t for t in run([("2026-05-05", ["Лечение кариеса"])], full=True) if t.code == "lost_after_first"][0]
        self.assertEqual(lost.reason, "Единственный визит 05.05.2026 (терапия), прошло 148 дней")
        hyg = [t for t in run([("2026-03-12", ["Профессиональная гигиена полости рта"]),
                               ("2026-09-01", ["Лечение кариеса"])], full=True) if t.code == "hygiene_due"][0]
        self.assertEqual(hyg.reason, "Последняя профессиональная гигиена 12.03.2026, прошло 202 дня")

    def test_patient_with_two_reasons_gets_one_by_queue_order(self):
        # один визит на гигиену 200 дней назад: подходят и hygiene_due, и lost_after_first
        found = run([(ago(200), ["Профессиональная гигиена полости рта"])], full=True)
        codes = {t.code for t in found}
        self.assertTrue({"hygiene_due", "lost_after_first"} <= codes)
        order = load_config()["settings"]["queue_order"]
        self.assertEqual(select_for_queue(found, load_config()).code, order[0])

    def test_other_triggers_do_not_displace_demo_ones(self):
        # незавершённая имплантация дороже, но в очереди остаётся демо-повод
        found = run([(ago(200), ["Установка имплантата"]),
                     (ago(190), ["Профессиональная гигиена полости рта"])], full=True)
        self.assertEqual(found[0].code, "unfinished_implant")  # по приоритету она первая
        self.assertEqual(select_for_queue(found, load_config()).code, "hygiene_due")

    def test_equal_priority_tie_broken_by_code(self):
        def tr(code):
            return Trigger(code, "", "", "care", None, AS_OF, 100.0, 100.0)
        config = load_config()
        self.assertEqual(select_for_queue([tr("unfinished_ortho"), tr("child_checkup")], config).code,
                         "child_checkup")
        self.assertEqual(select_for_queue([tr("child_checkup"), tr("unfinished_ortho")], config).code,
                         "child_checkup")
        self.assertIsNone(select_for_queue([], config))

    def test_implant_reason_names_the_service(self):
        found = run([(ago(200), ["Установка имплантата"]), (ago(10), ["Лечение кариеса"])], full=True)
        implant = [t for t in found if t.code == "unfinished_implant"][0]
        self.assertIn("Последний визит по имплантации", implant.reason)  # не «последний этап» — звучит как «финальный»
        self.assertIn("(Установка имплантата), коронки на имплантат пока нет, прошло 200 дней", implant.reason)
        self.assertNotIn("гарантия на результат", implant.offer)

    def test_doctor_name_removed_from_service(self):
        from offers.rules import _DOCTOR_NAME
        self.assertEqual(_DOCTOR_NAME.sub("", "Плановое посещение врача ортодонта(Османова Ф.И. кмн)").strip(),
                         "Плановое посещение врача ортодонта")
        self.assertEqual(_DOCTOR_NAME.sub("", "Установка имплантата \"Dentium\" (Корея)"), "Установка имплантата \"Dentium\" (Корея)")

    def test_child_detection(self):
        def items(*rows):
            return pd.DataFrame(rows, columns=["service_name", "category"])
        # детская гигиена лежит в «Гигиена», но это ребёнок
        self.assertTrue(is_child_patient(items(
            ("Профессиональная гигиена полости рта \"сменный\" прикус с 6 до 12 лет", "Гигиена"))))
        self.assertTrue(is_child_patient(items(
            ("Профессиональная гигиена полости рта \"временный\" прикус до 6 лет", "Гигиена"))))
        self.assertTrue(is_child_patient(items(("Лечение кариеса молочного зуба", "Детская"))))
        # купил детскую щётку — ещё не ребёнок; подростковая гигиена «с 12 лет» — не ребёнок
        self.assertFalse(is_child_patient(items(("Детская зубная щетка Revyline Baby S3900", "Детская"))))
        self.assertFalse(is_child_patient(items(
            ("Профессиональная гигиена полости рта \"постоянный\" прикус с 12 лет", "Гигиена"))))
        self.assertFalse(is_child_patient(items()))

    def test_reason_hides_other_category(self):
        from offers.rules import _visit_services
        items = pd.DataFrame({"category": ["Терапия", "Прочее", "Диагностика"], "sum": [100.0, 500.0, 50.0]})
        self.assertEqual(_visit_services(items), "терапия, диагностика")
        self.assertEqual(_visit_services(items[items.category == "Прочее"]), "прочее")

    def test_single_visit_without_services_reason(self):
        found = run([(ago(120), [])], full=True)
        lost = [t for t in found if t.code == "lost_after_first"][0]
        self.assertIn("(в карточке нет услуг)", lost.reason)

    def test_days_word(self):
        self.assertEqual([days_word(n) for n in (1, 2, 5, 11, 12, 21, 22, 111, 148, 202)],
                         ["1 день", "2 дня", "5 дней", "11 дней", "12 дней", "21 день", "22 дня",
                          "111 дней", "148 дней", "202 дня"])


if __name__ == "__main__":
    unittest.main()


class ExpectedValueTests(unittest.TestCase):
    """Ожидаемая выручка считается по чекам самого пациента, а не одна на весь повод."""

    def setUp(self):
        # три пациента с гигиеной год назад: чеки 2 000, 8 000 и пациент без оплаты гигиены
        visits = pd.DataFrame([
            {"visit_id": 1, "patient_id": "cheap", "visit_date": ago(365)},
            {"visit_id": 2, "patient_id": "rich", "visit_date": ago(365)},
            {"visit_id": 3, "patient_id": "free", "visit_date": ago(365)},
        ])
        items = pd.DataFrame([
            (1, "Профессиональная гигиена полости рта", "Гигиена", 2000.0),
            (2, "Профессиональная гигиена полости рта", "Гигиена", 8000.0),
            (3, "Профессиональная гигиена полости рта", "Гигиена", 0.0),
        ], columns=["visit_id", "service_name", "category", "sum"])
        self.items = prepare_items(visits, items, SERVICES)
        self.patients = {pid: {"patient_id": pid, "last_visit": ago(365), "n_visits": 1, "n_paid_visits": 1,
                               "revenue": 0.0, "avg_check": 0.0, "is_child": False}
                         for pid in ("cheap", "rich", "free")}
        self.ctx = build_context(pd.DataFrame(self.patients.values()), self.items, as_of=AS_OF)

    def hygiene(self, pid):
        found = find_triggers(self.patients[pid], self.items[self.items.patient_id == pid], self.ctx)
        return next(t for t in found if t.code == "hygiene_due")

    def test_own_check_makes_values_differ(self):
        p = self.ctx.config["triggers"]["hygiene_due"]["p_response"]
        self.assertAlmostEqual(self.hygiene("cheap").expected_value, 2000.0 * p)
        self.assertAlmostEqual(self.hygiene("rich").expected_value, 8000.0 * p)

    def test_no_paid_visit_in_category_uses_clinic_average(self):
        p = self.ctx.config["triggers"]["hygiene_due"]["p_response"]
        self.assertAlmostEqual(self.hygiene("free").expected_value, self.ctx.avg_check["Гигиена"] * p)

    def test_own_check_is_capped(self):
        self.ctx.avg_check["Гигиена"] = 1000.0  # потолок — три средних по клинике
        p = self.ctx.config["triggers"]["hygiene_due"]["p_response"]
        self.assertAlmostEqual(self.hygiene("rich").expected_value, 3000.0 * p)

    def test_event_date_kept_for_text(self):
        self.assertEqual(self.hygiene("cheap").event_date, AS_OF - timedelta(days=365))
