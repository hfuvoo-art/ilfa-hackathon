# STATUS — offers

Обновляет владелец папки (или его нейросеть) после каждого шага.

## Сделано
- Шаг 1. Триггеры на правилах: `offers/triggers.yaml` (9 триггеров, коды из контракта; вероятности отклика подписаны как допущения) и `offers/rules.py` (`prepare_items`, `build_context`, `find_triggers`). Тесты: `python -m unittest offers.test_rules` (8 шт., проходят).
- Прогон на полной базе (дата отчёта 30.09.2026): поводы есть у 918 из 1 918 пациентов. По триггерам: `lost_after_first` 570, `hygiene_due` 277, `hygiene_only` 136, `child_checkup` 110, `unfinished_ortho` 50, `sleeping_valuable` 25, `unfinished_implant` 13, `implant_control` 1, `seasonal` 0 (в сентябре не сезон).
- `implant_control` всего 1: в архиве только год данных (10.2025–09.2026), коронок на имплантат старше 330 дней почти нет. Это ожидаемо, не ошибка.

- Шаг 2. Теги из комментариев: `offers/tags.py` (`extract_tags`, `build_comment_tags` -> таблица `comment_tags` по контракту, `choose_tone`). Регулярки подобраны по реальным комментариям и проверены выборкой глазами. Тесты: `python -m unittest offers.test_tags` (4 шт.).
- Теги на полной базе (пациентов): `complex_case` 240, `parent` 74, `anxious` 36, `price_sensitive` 27, `thinking` 12, `pregnant_or_nursing` 7. «скидка» специально не считается `price_sensitive`: в данных это скидки клиники на ДР.
- Тон у пациентов с поводом (по топ-1 триггеру): `care` 553, `calm` 210, `light` 83, `reliability` 72.

- Шаг 3. Шаблоны текстов: `offers/templates.py` (`render_template(trigger, tone, reason)`): приветствие по тону + суть повода + акцент по тону. Все 40 сочетаний (9 триггеров, у `seasonal` два варианта, × 4 тона) укладываются в 300 символов даже с длинным именем, ровно один `{name}`, без капса, «акций» и давления. Тесты: `python -m unittest offers.test_templates` (4 шт.).
- В `child_checkup` текст обращён к родителю, имя ребёнка в скобках: пациент — ребёнок, а читает взрослый.

- Шаг 4. `offers/build.py`: `python -m offers.build [--as-of ГГГГ-ММ-ДД]` заполняет `offers` и `comment_tags` по контракту; `regenerate(patient_id)` для кнопки в app. Тесты: `python -m unittest offers.test_build` (2 шт.).
- На полной базе: 1 182 оффера у 918 пациентов, ~3 с; перегенерация одного пациента ~0,1 с. Канал: `call` 88 (незавершённая имплантация/ортодонтия, ценные спящие), `sms` 1 094.
- `offer_id` = `<patient_id>-<trigger>`: стабильный, поэтому отметки звонков в `contacts` не теряют ссылку после пересчёта.

- Доработка по заданию Насти от 29.11: в `offers.reason` — конкретное событие и дата (дд.мм.гггг, дни на 30.09.2026); в очереди один повод на пациента (`select_for_queue`, порядок в `offers/README.md` и `settings.queue_order`); `hygiene_due` и `lost_after_first` не вытесняются другими поводами. Тесты на границы 89/90/91 и 179/180/181, на пациента с двумя поводами и на однозначный выбор при равном приоритете. Всего тестов 25, все проходят.
- На полной базе после доработки: 918 офферов у 918 пациентов. `lost_after_first` 494, `hygiene_due` 277, `hygiene_only` 55, `unfinished_ortho` 41, `child_checkup` 29, `sleeping_valuable` 11, `unfinished_implant` 10, `implant_control` 1.
- Команда сборки в Docker для app: `docker compose build api` → `docker compose run --rm api python -m offers.build` (см. `offers/README.md`).

- Порядок очереди подтверждён аналитиком (Вика): `hygiene_due` → `lost_after_first`. Пересечение аудиторий — 76 пациентов, они идут в `hygiene_due`.

- Шаг 5. `offers/llm.py`: тексты через GigaChat (`python -m offers.build --llm [N]`, топ-N по приоритету, по умолчанию 50). В нейросеть уходят только повод, предложение, категории лечения, тон и канал — без ФИО (проверено тестом). Автопроверка ответа (длина, `{name}`, без давления и чужого лечения), одна повторная попытка, иначе шаблон. Нет ключа/сети — все шаблоны. Кэш LLM-текстов в `offers`. Тесты: `python -m unittest offers.test_llm` (9 шт., на подставной нейросети). Всего тестов 34.
- Ключ: `LLM_API_KEY` в `.env` (в Docker уже пробрасывается в сервис api).

## В работе
- Шаг 5: прогнать на настоящем GigaChat у себя (ключ локально), посмотреть тексты глазами.

## Блокеры / жду от других
- —

## Отдал другим
- app: таблицы `offers`, `comment_tags` и функция `offers.build.regenerate(patient_id)` (после merge PR).
