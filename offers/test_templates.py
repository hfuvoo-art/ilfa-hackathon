"""Проверки шаблонов: все сочетания повод × тон. Запуск: python -m unittest offers.test_templates"""
import re
import unittest

import yaml

from offers.rules import CONFIG_PATH
from offers.templates import MAX_LEN, render_template, variant_count

TONES = ["care", "calm", "reliability", "light"]
CONFIG = yaml.safe_load(open(CONFIG_PATH, encoding="utf-8"))
LONG_NAME = "Константин Александрович"  # имя подставится вместо {name}
N_VARIANTS = 3


def all_texts(variant=0):
    for code, spec in CONFIG["triggers"].items():
        reasons = [spec[k] for k in ("reason", "reason_school", "reason_vacation") if k in spec]
        for reason in reasons:
            for tone in TONES:
                for child in (False, True):
                    yield code, tone, render_template(code, tone, reason, child, variant=variant)


def every_variant():
    """Все варианты всех текстов: ограничения стиля одинаковы для каждого варианта."""
    for v in range(N_VARIANTS):
        yield from all_texts(v)


class TemplatesTests(unittest.TestCase):
    def test_every_trigger_and_tone_has_text(self):
        self.assertEqual(len(list(all_texts())), 10 * len(TONES) * 2)  # seasonal — два варианта; взрослый/ребёнок

    def test_length_with_real_name_fits_sms(self):
        for code, tone, text in every_variant():
            self.assertLessEqual(len(text.replace("{name}", LONG_NAME)), MAX_LEN, (code, tone))

    def test_name_placeholder_and_no_pressure(self):
        for code, tone, text in every_variant():
            self.assertEqual(text.count("{name}"), 1, (code, tone))
            self.assertNotRegex(text, r"!!|акци|скидк|срочно", (code, tone))
            self.assertIsNone(re.search(r"\b[А-ЯЁ]{4,}\b", text), (code, tone))  # без капса

    def test_no_fixed_durations_in_text(self):
        # реально может пройти больше полугода/года — точная дата только в offers.reason
        for code, tone, text in every_variant():
            self.assertNotRegex(text, r"[Пп]рош(ло|ёл)\s+(почти\s+)?(полгода|год)", (code, tone))
        self.assertIn("Давно не были на профессиональной гигиене", render_template("hygiene_due", "care"))

    def test_child_texts_address_parent(self):
        for tone in TONES:
            for code in ("hygiene_due", "lost_after_first", "child_checkup"):
                text = render_template(code, tone, child=True)
                self.assertTrue(text.startswith("Здравствуйте"), (code, tone))  # не «Маша, здравствуйте»
                self.assertIn("Пациент: {name}", text)
        # детский осмотр всегда для родителя, даже если флаг не передали
        self.assertTrue(render_template("child_checkup", "care").startswith("Здравствуйте"))

    def test_event_date_in_text(self):
        from datetime import date
        a = render_template("hygiene_due", "care", event_date=date(2026, 2, 7))
        b = render_template("hygiene_due", "care", event_date=date(2026, 3, 1))
        self.assertIn("Предыдущая была 07.02.2026.", a)
        self.assertNotEqual(a, b)
        for code, spec in CONFIG["triggers"].items():
            for tone in TONES:
                text = render_template(code, tone, spec.get("reason") or spec.get("reason_vacation"), True, date(2026, 2, 7))
                self.assertLessEqual(len(text.replace("{name}", LONG_NAME)), MAX_LEN, (code, tone))

    def test_no_guarantee_anywhere(self):
        # условия гарантии клиника не подтвердила — ни в одном варианте ни одного текста
        for code, tone, text in every_variant():
            self.assertNotIn("гарант", text.casefold(), (code, tone))
        self.assertIn("Расскажем о плане и сроках и ответим на все вопросы. Подберём удобное время?",
                      render_template("unfinished_implant", "reliability"))

    def test_variants_differ_and_keep_date(self):
        from datetime import date
        for code, spec in CONFIG["triggers"].items():
            reasons = [spec[k] for k in ("reason", "reason_school", "reason_vacation") if k in spec]
            for reason in reasons:
                for tone in TONES:
                    self.assertEqual(variant_count(code, tone), N_VARIANTS, (code, tone))
                    for child in (False, True):
                        texts = [render_template(code, tone, reason, child, date(2026, 2, 7), v) for v in range(N_VARIANTS)]
                        self.assertEqual(len(set(texts)), N_VARIANTS, (code, tone, child))
                        for text in texts:
                            self.assertLessEqual(len(text.replace("{name}", LONG_NAME)), MAX_LEN, (code, tone))
                            self.assertIn("07.02.2026", text, (code, tone))
                            self.assertEqual(text.count("{name}"), 1, (code, tone))
                            self.assertEqual(text.startswith("Здравствуйте"), child or code == "child_checkup")
                    # номер варианта берётся по модулю, вариант 0 — основной текст
                    self.assertEqual(render_template(code, tone, reason, variant=N_VARIANTS),
                                     render_template(code, tone, reason))

    def test_no_promises_or_wrong_claims(self):
        for code, tone, text in every_variant():
            self.assertNotRegex(text, r"[Вв]сё пройдёт|без боли|сохранить результат|лучшая", (code, tone))

    def test_no_repeated_phrases(self):
        for code, tone, text in every_variant():
            self.assertLessEqual(text.count("удобное"), 1, (code, tone))
            self.assertLessEqual(text.count("результат"), 1, (code, tone))
            self.assertLessEqual(text.casefold().count("лечени"), 1, (code, tone))
            self.assertLessEqual(text.casefold().count("врач"), 1, (code, tone))
            self.assertLessEqual(text.casefold().count("гигиен"), 1, (code, tone))

    def test_official_style_no_colloquialisms(self):
        for code, tone, text in every_variant():
            self.assertNotRegex(text, r"недолг|не больно|небольно|Запишем\?|виделись|будет рад|«Ильфы»", (code, tone))
            self.assertIn("клиника «Ильфа»", text.replace("Клиника", "клиника"), (code, tone))

    def test_every_template_passes_the_same_check_as_the_model(self):
        # Постоянная проверка: шаблоны проходят ту же автопроверку, что и ответы нейросети.
        # Раньше это проверялось только скриптом, и добавленная в текст дата незаметно её сломала.
        from datetime import date

        from offers.llm import check_text
        event = date(2026, 2, 6)
        history = ["Гигиена", "Терапия", "Имплантация", "Ортодонтия", "Хирургия", "Детская"]
        for code, spec in CONFIG["triggers"].items():
            reasons = [spec[k] for k in ("reason", "reason_school", "reason_vacation") if k in spec]
            for raw in reasons:
                reason = raw.format(date="06.02.2026", days="235 дней", services="гигиена")
                for tone in TONES:
                    for child in (False, True):
                        text = render_template(code, tone, reason, child, event if "{date}" in raw else None)
                        self.assertTrue(check_text(text, history, code, child, tone, reason), (code, tone, child, text))

    def test_date_must_come_from_reason(self):
        from offers.llm import check_text
        text = "{name}, здравствуйте! Это клиника «Ильфа». Предыдущая была 06.02.2026. Подберём удобное время?"
        self.assertTrue(check_text(text, ["Гигиена"], "hygiene_due", reason="Последняя гигиена 06.02.2026"))
        self.assertFalse(check_text(text, ["Гигиена"], "hygiene_due", reason="Последняя гигиена 07.02.2026"))
        self.assertFalse(check_text(text, ["Гигиена"], "hygiene_due"))  # повода нет — дата выдумана

    def test_tones_differ(self):
        texts = {tone: render_template("hygiene_due", tone) for tone in TONES}
        self.assertEqual(len(set(texts.values())), len(TONES))


if __name__ == "__main__":
    unittest.main()
