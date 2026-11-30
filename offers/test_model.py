"""Проверки модели вероятности возврата. Запуск: python -m unittest offers.test_model"""
import unittest
from datetime import date, timedelta

import numpy as np
import pandas as pd

from offers.model import FEATURES, fit_and_score, return_multiplier, snapshot


def synthetic(n=300, seed=1):
    """Пациенты двух типов: «постоянные» ходят каждые 30 дней, «разовые» были один раз."""
    rng = np.random.default_rng(seed)
    visits, items, vid = [], [], 0
    start = date(2025, 10, 1)
    for i in range(n):
        regular = i % 2 == 0
        days = range(int(rng.integers(0, 30)), 365, 30) if regular else [int(rng.integers(0, 365))]
        for d in days:
            vid += 1
            visits.append({"visit_id": vid, "patient_id": f"p{i}", "visit_date": start + timedelta(days=d),
                           "total_sum": 5000.0})
            items.append({"visit_id": vid, "category": "Гигиена" if regular else "Терапия", "sum": 5000.0})
    return pd.DataFrame(visits), pd.DataFrame(items)


class ModelTests(unittest.TestCase):
    def test_no_leakage_features_use_only_past(self):
        visits, items = synthetic()
        cut = date(2026, 4, 1)
        snap = snapshot(visits, items, cut)
        # признаки на срез не должны меняться, если удалить всё будущее
        snap_past_only = snapshot(visits[pd.to_datetime(visits["visit_date"]).dt.date < cut], items, cut, with_label=False)
        pd.testing.assert_frame_equal(snap[["patient_id"] + FEATURES].reset_index(drop=True),
                                      snap_past_only.reset_index(drop=True), check_dtype=False)

    def test_label_is_visit_in_next_90_days(self):
        visits = pd.DataFrame({"visit_id": [1, 2, 3, 4], "patient_id": ["a", "a", "b", "b"],
                               "visit_date": [date(2026, 1, 1), date(2026, 4, 20), date(2026, 1, 1), date(2026, 8, 1)],
                               "total_sum": [100.0] * 4})
        items = pd.DataFrame({"visit_id": [1, 2, 3, 4], "category": ["Гигиена"] * 4, "sum": [100.0] * 4})
        snap = snapshot(visits, items, date(2026, 4, 1)).set_index("patient_id")
        self.assertEqual(snap.loc["a", "label"], 1)  # пришёл через 19 дней
        self.assertEqual(snap.loc["b", "label"], 0)  # пришёл через 122 дня — за горизонтом
        self.assertEqual(snap.loc["a", "recency"], 90)

    def test_regulars_score_higher(self):
        visits, items = synthetic()
        p = fit_and_score(visits, items, as_of=date(2026, 9, 30))
        regular = p[[f"p{i}" for i in range(0, 300, 2) if f"p{i}" in p.index]].mean()
        oneoff = p[[f"p{i}" for i in range(1, 300, 2) if f"p{i}" in p.index]].mean()
        self.assertGreater(regular, oneoff)

    def test_too_little_data_returns_empty(self):
        visits, items = synthetic(n=6)
        self.assertTrue(fit_and_score(visits, items, as_of=date(2026, 9, 30)).empty)

    def test_multiplier_by_rank(self):
        k = return_multiplier(pd.Series([0.9, 0.1, 0.5, 0.2, 0.3], index=list("abcde")))
        self.assertAlmostEqual(k["a"], 1.5)
        self.assertAlmostEqual(k["b"], 0.5)
        self.assertAlmostEqual(k.mean(), 1.0)
        self.assertEqual(return_multiplier(pd.Series([0.4], index=["x"]))["x"], 1.0)


if __name__ == "__main__":
    unittest.main()
