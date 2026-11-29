"""Проверки LLM-части на подставной нейросети (без интернета). Запуск: python -m unittest offers.test_llm"""
import unittest

import pandas as pd

from offers.build import build, llm_order, regenerate
from offers.llm import LLMUnavailable, check_text, generate_text
from offers.test_build import make_db

GOOD = "{name}, здравствуйте! Это клиника «Ильфа». Давно не были на гигиене — самое время прийти снова. Подберём время?"

# Настоящие ответы GigaChat-2 от 29.11, которые НЕ должны проходить проверку.
REAL_BAD = [
    "{name}, ваш имплантат успешно интегрировался почти восемь месяцев назад. Следующий этап позволит завершить "
    "лечение и получить гарантированный результат. Запишетесь на приём?",
    "{name}, ваш имплантат уже готов к установке коронки. Следующий этап запланирован давно, не откладывайте "
    "красоту вашей улыбки! Гарантия сохранит результат надолго. Запишетесь?",
    "{name}, ваш этап имплантации приближается! Не откладывайте восстановление улыбки надолго. Следующий шаг уже скоро.",
    "{name}, ваш имплантат успешно прижился. Следующий этап поможет восстановить улыбку полностью. "
    "Запись по прежним условиям и гарантия качества. Удобно подойти?",
    "{name}, ваш имплантат успешно интегрировался. Следующий шаг — установка коронки. "
    "Запишетесь на приём для завершения этапа имплантации?",  # нет клиники и выдуманный факт
    # второй прогон: факт замаскирован («достаточно времени») и обещания про гарантию
    "{name}, здравствуйте! Это клиника «Ильфа». Прошло достаточно времени после этапа имплантации. "
    "Следующий шаг уже близко, приходите обсудить вместе с врачом. Расскажем о гарантии. Удобное время?",
    "{name}, здравствуйте! Это клиника «Ильфа». Прошло достаточно времени после этапа имплантации — пора двигаться "
    "дальше. Следующий шаг уже скоро, а наша гарантия обеспечит надёжность результата. Удобное время?",
    "{name}, здравствуйте! Это клиника «Ильфа». Следующий этап поможет восстановить функциональность зуба "
    "и сохранить результат. Расскажем о гарантии. Удобное время?",
    # третий прогон: безопасно, но выдумки и канцелярит
    "{name}, здравствуйте! Это клиника «Ильфа». Уже почти год прошёл с вашей последней гигиены. "
    "Планируемую процедуру рекомендуем повторить. Удобное время?",
    "{name}, здравствуйте! Это клиника «Ильфа». Уже давно не были у своего врача. "
    "Напоминаем о персональном приглашении. Удобное время?",
    "Здравствуйте! Это клиника «Ильфа», пациент — {name}. Ваш малыш давно не проходил профилактику. "
    "Врач расскажет обо всём спокойно и понятно. Подберём удобное время?",
    "{name}, здравствуйте! Это клиника «Ильфа». Прошло много времени с вашего визита 10.10.2025. "
    "Хотите записаться на осмотр? Удобное время?",
    # GigaChat-2-Pro: живее, но всё ещё выдумывает и обещает
    "{name}, здравствуйте! Уже давно не видели нас в клинике «Ильфа» на профессиональной гигиене. "
    "С удовольствием проведём процедуру в любое удобное вам время. Записать вас?",
    "{name}, здравствуйте! Уже давно не заглядывали в нашу клинику «Ильфа». Ваш врач помнит о вас и ждёт на приём. "
    "Подберём удобное время?",
    "Здравствуйте! Это клиника «Ильфа», пациент — {name}. Наш детский врач проведёт осмотр и расскажет о профилактике. "
    "Всё пройдёт спокойно и комфортно. Удобно записаться?",
]

# GigaChat-2-Pro, второй прогон: (текст, повод) — неверный срок и неверный статус лечения.
REAL_BAD_BY_TRIGGER = [
    ("{name}, здравствуйте! Это клиника «Ильфа». Прошла почти неделя с вашей последней гигиены — пора записаться "
     "на диагностику, проверим зубы на скрытый кариес.", "hygiene_only"),
    ("{name}, здравствуйте! Клиника «Ильфа» напоминает о важности регулярных визитов после ортодонтического лечения. "
     "Расскажем о гарантии и подберём удобное время для коррекции.", "unfinished_ortho"),
    ("{name}, здравствуйте! Клиника «Ильфа» беспокоится о вашем комфорте и приглашает вернуться к нам. "
     "С удовольствием обсудим продолжение вашего лечения. Подберём удобное время?", "sleeping_valuable"),
]


class FakeLLM:
    """Записывает, что ушло в «нейросеть», и отвечает заготовками по очереди."""

    def __init__(self, *answers):
        self.answers = list(answers)
        self.sent = []

    def __call__(self, messages):
        self.sent.append(messages)
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(answer, Exception):
            raise answer
        return answer


class CheckTextTests(unittest.TestCase):
    def test_good_text_passes(self):
        self.assertTrue(check_text(GOOD, ["Гигиена"], "hygiene_due"))

    def test_bad_texts_rejected(self):
        self.assertFalse(check_text(GOOD.replace("{name}", "Анна"), ["Гигиена"], "hygiene_due"))
        self.assertFalse(check_text(GOOD + " Скидка 20%!", ["Гигиена"], "hygiene_due"))
        self.assertFalse(check_text(GOOD + " СРОЧНО", ["Гигиена"], "hygiene_due"))
        self.assertFalse(check_text(GOOD + " x" * 150, ["Гигиена"], "hygiene_due"))
        # имплантации в истории не было — упоминать нельзя
        self.assertFalse(check_text(GOOD + " Проверим и имплант.", ["Гигиена"], "hygiene_due"))
        self.assertTrue(check_text(GOOD + " Проверим и имплант.", ["Гигиена", "Имплантация"], "hygiene_due"))


    def test_real_bad_answers_rejected(self):
        history = ["Диагностика", "Имплантация", "Ортопедия", "Хирургия"]
        for text in REAL_BAD:
            self.assertFalse(check_text(text, history, "unfinished_implant"), text)

    def test_model_does_not_invent_durations(self):
        text = "{name}, здравствуйте! Это клиника «Ильфа». Прошло полгода с последней гигиены. Подберём время?"
        self.assertFalse(check_text(text, ["Гигиена"], "hygiene_due"))
        self.assertFalse(check_text(text.replace("Прошло полгода", "Прошёл почти год"), ["Гигиена"], "hygiene_due"))

    def test_wrong_duration_or_treatment_status_rejected(self):
        history = ["Гигиена", "Ортодонтия", "Ортопедия", "Терапия"]
        for text, trigger in REAL_BAD_BY_TRIGGER:
            self.assertFalse(check_text(text, history, trigger, tone="reliability"), text)

    def test_guarantee_only_in_reliability_tone(self):
        text = "{name}, здравствуйте! Это клиника «Ильфа». Давно вас не видели. Расскажем о гарантии. Подберём время?"
        self.assertFalse(check_text(text, ["Терапия"], "sleeping_valuable", tone="care"))
        self.assertTrue(check_text(text, ["Терапия"], "sleeping_valuable", tone="reliability"))

    def test_good_pro_text_passes(self):
        text = ("{name}, здравствуйте! Прошло много времени после хирургического приёма в клинике «Ильфа». "
                "Осмотр у врача поможет убедиться, что всё в порядке. Подберём удобное время?")
        self.assertTrue(check_text(text, ["Хирургия"], "lost_after_first", tone="care"))

    def test_good_third_run_text_passes(self):
        text = "{name}, здравствуйте! Это клиника «Ильфа». Давно вас не видели — приглашаем на осмотр. Запишемся?"
        self.assertTrue(check_text(text, ["Хирургия"], "lost_after_first"))

    def test_good_implant_text_passes(self):
        text = ("{name}, здравствуйте! Это клиника «Ильфа». Напоминаем о следующем этапе лечения по имплантации, "
                "чтобы довести его до конца. Расскажем о гарантии. Подберём удобное время?")
        self.assertTrue(check_text(text, ["Имплантация"], "unfinished_implant"))


class GenerateTests(unittest.TestCase):
    def test_retry_once_then_template(self):
        fake = FakeLLM("слишком плохой ответ без плейсхолдера", GOOD)
        self.assertEqual(generate_text("hygiene_due", "повод", "гигиена", "care", "sms", ["Гигиена"], call=fake), GOOD)
        bad = FakeLLM("плохо", "опять плохо")
        self.assertIsNone(generate_text("hygiene_due", "повод", "гигиена", "care", "sms", ["Гигиена"], call=bad))

    def test_network_error_is_reported(self):
        with self.assertRaises(LLMUnavailable):
            generate_text("hygiene_due", "п", "г", "care", "sms", [], call=FakeLLM(ConnectionError()))


class BuildWithLLMTests(unittest.TestCase):
    def test_no_personal_data_sent_and_llm_text_saved(self):
        con = make_db()
        fake = FakeLLM(GOOD)
        offers = build(con, llm_limit=10, call=fake)
        self.assertEqual(set(offers["generated_by"]), {"llm"})
        sent = str(fake.sent)
        for name in pd.read_sql("SELECT last_name, first_name FROM patients", con).values.ravel():
            self.assertNotIn(name, sent)  # 152-ФЗ: ни имени, ни фамилии

    def test_llm_down_falls_back_to_templates(self):
        con = make_db()
        offers = build(con, llm_limit=10, call=FakeLLM(ConnectionError()))
        self.assertEqual(set(offers["generated_by"]), {"template"})
        self.assertTrue(all("{name}" in t for t in offers["text"]))

    def test_cache_reused_without_calling_llm(self):
        con = make_db()
        build(con, llm_limit=10, call=FakeLLM(GOOD))
        offline = FakeLLM(ConnectionError())
        offers = build(con, llm_limit=10, call=offline)
        self.assertEqual(set(offers["generated_by"]), {"llm"})
        self.assertEqual(offline.sent, [])

    def test_stale_cache_failing_new_checks_is_regenerated(self):
        con = make_db()
        build(con, llm_limit=10, call=FakeLLM(GOOD))
        # «старый» текст из кэша, который не проходит текущую проверку (как до ужесточения правил)
        con.execute("UPDATE offers SET text = ?", (REAL_BAD[0],))
        fresh = FakeLLM(GOOD)
        offers = build(con, llm_limit=10, call=fresh)
        self.assertTrue(fresh.sent)  # в нейросеть сходили заново
        self.assertNotIn(REAL_BAD[0], set(offers["text"]))

    def test_limit_takes_top_priority_only(self):
        con = make_db()
        offers = build(con, llm_limit=1, call=FakeLLM(GOOD))
        self.assertEqual((offers["generated_by"] == "llm").sum(), 1)
        top = offers.sort_values("priority", ascending=False).iloc[0]
        self.assertEqual(top["generated_by"], "llm")

    def test_llm_order_round_robin_by_trigger(self):
        offers = pd.DataFrame({
            "trigger": ["unfinished_implant"] * 3 + ["hygiene_due"] * 2 + ["lost_after_first"],
            "priority": [900, 800, 700, 50, 40, 10],
        })
        order = llm_order(offers, first=["hygiene_due", "lost_after_first"])
        # в каждом круге: сначала демо-поводы в заданном порядке, потом остальные; потом вторые офферы и т. д.
        self.assertEqual(list(offers.loc[order[:3], "trigger"]), ["hygiene_due", "lost_after_first", "unfinished_implant"])
        self.assertEqual(list(offers.loc[order[3:5], "trigger"]), ["hygiene_due", "unfinished_implant"])
        self.assertEqual(offers.loc[order[0], "priority"], 50)  # внутри повода — по приоритету

    def test_regenerate_uses_llm(self):
        con = make_db()
        build(con)
        result = regenerate("a", con, call=FakeLLM(GOOD))
        self.assertEqual(result[0]["generated_by"], "llm")


if __name__ == "__main__":
    unittest.main()
