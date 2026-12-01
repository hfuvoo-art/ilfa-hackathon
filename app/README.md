# app/ — API и интерфейс

Владелец: Fullstack. План: [AGENTS.md](AGENTS.md). Статус: [STATUS.md](STATUS.md).

## Скриншоты

Реальная обезличенная база (срез 30.09.2026), врачи показаны как «Врач № N».

| Кому позвонить сегодня | Карточка пациента |
|---|---|
| ![Очередь звонков](docs/screenshots/calls.jpg) | ![Карточка пациента](docs/screenshots/patient.jpg) |
| **Графики и выводы** | **План обзвона** |
| ![Графики и выводы](docs/screenshots/analytics.jpg) | ![План обзвона](docs/screenshots/plan.jpg) |
| **Сегменты** | **Телефон: очередь и карточка** |
| ![Сегменты](docs/screenshots/segments.jpg) | ![Очередь на телефоне](docs/screenshots/mobile-calls.jpg) ![Карточка на телефоне](docs/screenshots/mobile-patient.jpg) |

## Запуск

Без Docker (два терминала):
```bash
make install
make api   # http://localhost:8000/docs
make ui    # http://localhost:8501
```

## Запуск демо с нуля (Docker, порядок важен)

Нужны Docker и архив, распакованный в `data/raw/anonymized/` (8 652 файла `.xls`). Из корня проекта:

```bash
cp .env.example .env                                         # 1. задать APP_PASSWORD в .env
docker compose build                                         # 2. собрать образ (только код, без данных)
docker compose run --rm etl                                  # 3. база data/ilfa.db из xls
docker compose run --rm api python -m analytics.segments     # 4. сегменты, RFM, LTV
docker compose run --rm api python -m offers.build           # 5. поводы и тексты (таблица offers)
docker compose up                                            # 6. приложение: http://localhost:8501
```

Контроль после шагов 3–5: 8 652 визита, 1 918 пациентов, 129 217 716,86 ₽; 918 пациентов с поводом, из них 277 «пора на гигиену» и 494 «пропал после 1 визита» (срез 30.09.2026).

Шаги 3–5 повторять не нужно: база лежит в `data/` и переживает перезапуск. Новые визиты добавляются через экран «Загрузка визитов»: он сам загружает файлы, пересчитывает сегменты и поводы. Если новый визит закрыл повод (например, пациент пришёл на гигиену), пациент пропадает из очереди.

## Сценарий демо «почему связаться именно сейчас»

1. «Кому позвонить сегодня» → фильтр «Повод: Пора на гигиену» (или «Пропал после 1 визита»). У пациента виден повод с событием и датой, например «Последняя профессиональная гигиена 06.10.2025, прошло 359 дней».
2. «Карточка» → в истории визитов открыть визит с этой датой: видно услугу, врача и сумму, из которых возник повод.
3. Текст для пациента уже с именем; «Перегенерировать текст» работает на шаблонах, без внешней нейросети.
4. Назад в очередь → «Результат», комментарий → «Сохранить». Отметка видна в очереди и в карточке в разделе «Контакты с пациентом» и сохраняется после перезапуска.

Сообщения из архива не отправляются: администратор готовит контакт и вручную фиксирует результат. Скриншоты сценария лежат у команды в файлах проекта (в git не кладём: на них обезличенные, но реальные визиты).

## Стенд для жюри (Yandex Cloud)

Адрес: https://153.51.181.142.sslip.io, вход по общему паролю (выдаёт администратор стенда). ВМ `ilfa-demo`, логин `ilfa`, ключ `~/.ssh/ilfa_yc` у Роберта. На сервере в `~/ilfa-hackathon/.env` только `APP_PASSWORD` и `SITE_ADDRESS`, ключа LLM нет. Caddy выдаёт HTTPS (Let's Encrypt) на 80/443; интерфейс открыт и на 8501, API — только внутри сервера.

Обновить до свежего `main` (код скачивается архивом с GitHub, `.env` и `data/` не трогаются), с Mac:
```bash
ssh -i ~/.ssh/ilfa_yc ilfa@153.51.181.142 'cd ~/ilfa-hackathon && curl -sL https://codeload.github.com/hfuvoo-art/ilfa-hackathon/tar.gz/main | tar -xz --strip-components=1 && sudo docker compose build && sudo docker compose --profile stand up -d'
```
Если ssh не подключается с первого раза — повторить; через VPN сервер может не отвечать.

Удалить учебные отметки звонков перед показом (таблица `contacts`, действие необратимо — делать только по согласию команды):
```bash
ssh -i ~/.ssh/ilfa_yc ilfa@153.51.181.142 'cd ~/ilfa-hackathon && sudo docker compose exec api python -c "import sqlite3; c=sqlite3.connect(\"/app/data/ilfa.db\"); print(\"удалено:\", c.execute(\"DELETE FROM contacts\").rowcount); c.commit()"'
```

После защиты ВМ и её публичный IP удалить в консоли Yandex Cloud, иначе списываются деньги.

## Пароль

Вход в интерфейс защищён паролем из переменной `APP_PASSWORD` (в `.env`). Если она пустая, интерфейс открывается без пароля — так удобно при разработке, но для демо и стенда пароль задать обязательно. В Docker API доступен только с того же компьютера (`127.0.0.1:8000`), снаружи открыт только интерфейс.

Схема архитектуры: [ARCHITECTURE.md](ARCHITECTURE.md).

## Откуда берутся данные

`app/repository.py` выбирает источник сам:
- в базе есть таблицы `visits`, `visit_items`, `patients` → читаем базу;
- иначе → фейковые данные из `app/fixtures.py` (30 пациентов, строго по `shared/DATA_CONTRACT.md`).

Пока показаны фейковые данные, в интерфейсе висит предупреждение. Как только data-инженер построит базу, всё переключится без изменений кода.

## Что app ждёт от других ролей

| От кого | Что | Как используется |
|---|---|---|
| etl | таблицы `visits`, `visit_items`, `services`, `patients` в `DATABASE_URL` | все экраны |
| etl | функция `etl.load.load(folder: Path)` | экран «Загрузка визитов», `POST /upload` |
| analytics | поля `patients.segment`, `rfm`, `ltv_hist`, `ltv_pred`; `analytics.segments.compute_segments`, `analytics.charts.build_charts` | «Сегменты», «Графики и выводы», фильтры, карточка |
| offers | таблица `offers`, `comment_tags` | «Кому позвонить», карточка |
| offers | функция `offers.build.regenerate(patient_id)` | кнопка «Перегенерировать текст» |

Тексты офферов хранятся с плейсхолдером `{name}`; имя подставляет API при выдаче (персональные данные не уходят в LLM).

## API

| Метод | Путь | Что делает |
|---|---|---|
| GET | `/health` | статус и источник данных (`db` / `fixtures`) |
| GET | `/stats` | общие метрики |
| GET | `/meta` | значения для фильтров |
| GET | `/segments` | сводка по сегментам |
| GET | `/charts` | 8 графиков аналитики (Plotly JSON), только на реальной базе |
| GET | `/patients?segment=&trigger=&q=&limit=` | список пациентов |
| GET | `/patients/{id}` | карточка: визиты, услуги, теги, контакты |
| GET | `/patients/{id}/offers` | офферы пациента |
| POST | `/patients/{id}/offers/regenerate` | перегенерация текста шаблонами offers/, без внешней LLM |
| GET | `/calls?segment=&trigger=&doctor=&limit=` | «Кому позвонить сегодня» |
| POST | `/contacts` | результат контакта (`no_answer`, `booked`, `refused`, `call_back`, `sent`) |
| GET | `/contacts?patient_id=` | история контактов |
| POST | `/upload` | загрузка `.xls` в `data/inbox/` + запуск `etl.load`, пересчёт сегментов и поводов |

## Структура

```
app/
  config.py        настройки из окружения
  fixtures.py      фейковые данные по контракту
  repository.py    доступ к данным (база или фейк), таблица contacts
  api/main.py      FastAPI
  ui/Home.py       Streamlit, навигация
  ui/api_client.py клиент к API, русские подписи
  ui/views/        calls, patient, segments, analytics, upload
```
