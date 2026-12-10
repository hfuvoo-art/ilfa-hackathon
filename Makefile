# Локальный запуск без Docker. Нужны Python 3.11+ и Node.js 22.12+.
.PHONY: install api ui load offers segments up down

install:
	python -m pip install -r app/requirements.txt -r etl/requirements.txt -r analytics/requirements.txt -r offers/requirements.txt
	npm --prefix app/ui ci

api:
	python -m uvicorn app.api.main:app --reload --port 8000 $(if $(wildcard .env),--env-file .env)

ui:
	npm --prefix app/ui run dev

load:        # строит data/ilfa.db (скрипт data-инженера)
	python -m etl.load data/raw/anonymized

segments:    # заполняет сегменты и LTV (скрипт аналитика)
	python -m analytics.segments

offers:      # заполняет таблицу offers (скрипт ML/LLM)
	python -m offers.build

up:
	docker compose up --build

down:
	docker compose down
