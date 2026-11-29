"""Проверки тегов из комментариев и выбора тона. Запуск: python -m unittest offers.test_tags"""
import unittest

import pandas as pd

from offers.tags import build_comment_tags, choose_tone, extract_tags


class TagsTests(unittest.TestCase):
    def test_real_comment_examples(self):
        self.assertEqual(extract_tags("кормящая мама, а 7рке откололась пломба"), ["parent", "pregnant_or_nursing"])
        self.assertIn("pregnant_or_nursing", extract_tags("думает под удаление, кормит грудью"))
        self.assertIn("anxious", extract_tags("конс 7000 (очень боится стоматологов)"))
        self.assertIn("price_sensitive", extract_tags("Оформление рассрочки"))
        self.assertIn("thinking", extract_tags("рекомендовала гигиену, но пац. сказала подумаю"))
        self.assertIn("complex_case", extract_tags("презентация плана лечения"))
        self.assertIn("parent", extract_tags("У ребенка на губе образовался шарик"))

    def test_no_false_tags(self):
        self.assertEqual(extract_tags("гигиена скидка 20% на ДР"), [])  # скидка клиники — не возражение
        self.assertEqual(extract_tags("сильные боли, решить проблему"), [])
        self.assertEqual(extract_tags(None), [])
        self.assertEqual(extract_tags(""), [])

    def test_build_table_by_contract(self):
        visits = pd.DataFrame({"visit_id": [1, 2], "patient_id": ["a", "b"],
                               "comment": ["тревожная, боится уколов", None]})
        table = build_comment_tags(visits)
        self.assertEqual(list(table.columns), ["visit_id", "patient_id", "tag"])
        self.assertEqual(table.to_dict("records"), [{"visit_id": 1, "patient_id": "a", "tag": "anxious"}])

    def test_choose_tone(self):
        self.assertEqual(choose_tone("light", {"anxious"}), "calm")
        self.assertEqual(choose_tone("care", set(), is_child=True), "calm")
        self.assertEqual(choose_tone("care", {"complex_case"}), "reliability")
        self.assertEqual(choose_tone("light", {"thinking"}), "light")


if __name__ == "__main__":
    unittest.main()
