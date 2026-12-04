# freshorder developer tasks. `make help` lists them.
# Local database: a Homebrew Postgres cluster in .pgdata (git-ignored) on port 5442, trust auth on localhost only.
# docker-compose.yml offers the same database for machines with Docker; nothing here depends on it.
PGDATA ?= .pgdata
PGPORT ?= 5442
PGUSER ?= $(shell whoami)
DB ?= freshorder
PSQL = psql -h localhost -p $(PGPORT) -U $(PGUSER)
LOCAL_DATABASE_URL ?= postgresql+psycopg://$(PGUSER)@localhost:$(PGPORT)/$(DB)
LOCAL_READER_URL ?= postgresql+psycopg://fresh_reader@localhost:$(PGPORT)/$(DB)
API_PORT ?= 8320
COMPOSE ?= $(shell docker compose version >/dev/null 2>&1 && echo "docker compose" || echo docker-compose)

.DEFAULT_GOAL := help
.PHONY: help setup db-up db-down db-schema db-psql load-local load api viewer viewer-build report-pdf test lint fmt check compose-up compose-load

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  %-14s %s\n", $$1, $$2}'

setup: ## Install Python (all extras + dev) and viewer dependencies
	uv sync --all-extras
	cd webapp/viewer && npm ci

db-up: ## Start the local Homebrew Postgres (.pgdata, port 5442), create the database, apply the schema
	@[ -f $(PGDATA)/PG_VERSION ] || initdb -D $(PGDATA) -U $(PGUSER) --auth=trust -E UTF8 >/dev/null
	@pg_ctl -D $(PGDATA) status >/dev/null 2>&1 || pg_ctl -D $(PGDATA) -o "-p $(PGPORT)" -l $(PGDATA)/log -w start
	@$(PSQL) -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$(DB)'" | grep -q 1 || createdb -h localhost -p $(PGPORT) -U $(PGUSER) $(DB)
	@$(MAKE) --no-print-directory db-schema

db-schema: ## Apply pipeline/sql/schema.sql to the local database (idempotent)
	PGOPTIONS="-c client_min_messages=warning" $(PSQL) -d $(DB) -v ON_ERROR_STOP=1 -q -f pipeline/sql/schema.sql

db-down: ## Stop the local Postgres (keeps .pgdata)
	pg_ctl -D $(PGDATA) stop -m fast

db-psql: ## Open psql on the local database
	$(PSQL) -d $(DB)

load-local: db-up ## Load data/ and results/ into the local database
	DATABASE_URL=$(LOCAL_DATABASE_URL) uv run --extra pipeline freshops load

load: ## Load into DATABASE_URL from .env (production owner URL; run from a workstation)
	uv run --extra pipeline freshops load

api: ## Run the API on :8320 against the local database as fresh_reader (reload on change)
	READER_DATABASE_URL=$(LOCAL_READER_URL) uv run --extra app uvicorn api.main:app --app-dir webapp --host 127.0.0.1 --port $(API_PORT) --reload

viewer: ## Run the viewer dev server (proxies /api to :8320 per vite.config.ts)
	cd webapp/viewer && npm install --no-audit --no-fund && npm run dev

viewer-build: ## Type-check and build the deployable viewer into webapp/viewer/dist-site
	cd webapp/viewer && npm ci --no-audit --no-fund && npm run typecheck && npm run build:site

report-pdf: ## Export the site data, then print the Report tab to webapp/data/report/freshorder-report.pdf
	uv run --extra pipeline python -m freshops.site
	uv run --with playwright --with pymupdf python pipeline/scripts/report_pdf.py

test: ## Python test suite
	uv run pytest -q

lint: ## ruff format check + lint
	uv run ruff format --check .
	uv run ruff check .

fmt: ## Auto-format and fix lint
	uv run ruff format .
	uv run ruff check --fix .

check: lint test ## Lint, tests and the viewer type-check + build (what CI runs)
	@if [ -f webapp/viewer/package.json ]; then $(MAKE) --no-print-directory viewer-build; fi

compose-up: ## Docker alternative: start postgres:16 from docker-compose.yml
	$(COMPOSE) up -d --wait db

compose-load: ## Docker alternative: build the image and run the loader inside compose
	$(COMPOSE) run --rm --build loader
