# STATUS — offers

Обновляет владелец папки (или его нейросеть) после каждого шага.

## Сделано
- Шаг 1. Триггеры на правилах: `offers/triggers.yaml` (9 триггеров, коды из контракта; вероятности отклика подписаны как допущения) и `offers/rules.py` (`prepare_items`, `build_context`, `find_triggers`). Тесты: `python -m unittest offers.test_rules` (8 шт., проходят).
- Прогон на полной базе (дата отчёта 30.09.2026): поводы есть у 918 из 1 918 пациентов. По триггерам: `lost_after_first` 570, `hygiene_due` 277, `hygiene_only` 136, `child_checkup` 110, `unfinished_ortho` 50, `sleeping_valuable` 25, `unfinished_implant` 13, `implant_control` 1, `seasonal` 0 (в сентябре не сезон).
- `implant_control` всего 1: в архиве только год данных (10.2025–09.2026), коронок на имплантат старше 330 дней почти нет. Это ожидаемо, не ошибка.

## В работе
- Шаг 2. Теги из комментариев (`tags.py`, таблица `comment_tags`) и выбор тона.

## Блокеры / жду от других
- —

## Отдал другим
- —
