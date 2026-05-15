# Workforce — система управления работниками

Production-ready веб-приложение для учёта рабочего времени работников
строительной / сервисной компании с авторизацией через Telegram.

Стек: **Next.js 15 (App Router) · TypeScript strict · PostgreSQL · Prisma ·
TailwindCSS · Zod · JWT · Telegram Bot API · PWA · Docker**.

---

## Быстрый запуск (одна команда)

```bash
cp .env.example .env       # при желании задайте свои значения
docker compose up --build
```

Откройте <http://localhost:3000>. База поднимается, схема применяется
(`prisma db push`), демо-данные загружаются автоматически (`seed`).

Работает на **Windows / Linux / macOS** (требуется только Docker Desktop
или Docker Engine + Compose v2).

### Тестовые аккаунты (демо-вход)

При `ALLOW_DEV_LOGIN=true` на странице входа доступны кнопки демо-входа
без Telegram:

| Аккаунт         | Роль       | Что видит                          |
|-----------------|------------|------------------------------------|
| `demo_admin`    | ADMIN      | всё: дашборд, работники, объекты    |
| `demo_manager`  | MANAGER    | объекты, отчёты, карточки работников|
| `demo_worker`   | WORKER     | свой кабинет, смены, задачи          |

В демо-данных также есть `worker_petrov`, `worker_sidorov`, 3 объекта,
история смен за 8 дней, выплаты, задачи с чек-листами и комментарии.

---

## Локальная разработка (без Docker)

```bash
npm install
# поднимите PostgreSQL и пропишите DATABASE_URL в .env
npx prisma generate
npx prisma db push
npm run seed
npm run dev          # http://localhost:3000
npm run bot          # отдельный процесс Telegram-бота (нужен токен)
```

Полезные команды: `npm run typecheck`, `npm run build`,
`npm run prisma:studio`.

---

## Архитектура

```
src/
  app/                    # Next.js App Router
    page.tsx              # экран входа (Telegram Login Widget / демо-вход)
    dashboard/            # кабинет работника (mobile-first, PWA)
    admin/                # админ-панель (дашборд, работники, объекты)
    api/                  # REST API (route handlers)
  lib/                    # бизнес-логика и инфраструктура
    auth.ts               # JWT-сессии (jose), httpOnly cookie
    rbac.ts               # роли ADMIN > MANAGER > WORKER
    telegram.ts           # проверка подписи Login Widget / WebApp initData
    geo.ts                # haversine, anti-spoof, reverse geocoding
    payroll.ts            # расчёт часов, переработки, зарплаты
    insights.ts           # эвристический AI-анализ продуктивности
    validation.ts         # Zod-схемы всех входных данных
    audit.ts, ratelimit.ts, notify.ts, http.ts
  bot/index.ts            # Telegram-бот (long polling)
  middleware.ts           # защита маршрутов + проверка роли
prisma/
  schema.prisma           # модель данных
  seed.ts                 # демо-данные
```

**Слои:** route handlers (HTTP + RBAC + валидация) → `lib` (бизнес-логика) →
Prisma (данные). Бот и веб разделены на отдельные процессы и общаются через
БД и Telegram Bot API.

### ER-диаграмма

```
User 1───* Shift *───1 Site
 │  │         │
 │  │         *──* LocationPing
 │  │         *──* PhotoReport
 │  ├──* Payment        (выплаты: SALARY/ADVANCE/DEBT/BONUS)
 │  ├──* AdminComment   (комментарии администратора)
 │  ├──* Document       (документы / PDF)
 │  ├──* Notification
 │  └──* AuditLog
User *──* Site          (через SiteAssignment — прикреплённые работники)
Site 1──* Task 1──* TaskChecklistItem
User 1──* Task          (исполнитель)
```

### REST API

OpenAPI-описание доступно по `GET /api/openapi`. Основные эндпоинты:

| Метод/путь                  | Доступ      | Назначение                     |
|-----------------------------|-------------|--------------------------------|
| `POST /api/auth/telegram`   | публичный   | вход через Login Widget        |
| `POST /api/shifts/start`    | WORKER+     | начать смену (GPS обязателен)   |
| `POST /api/shifts/stop`     | WORKER+     | завершить смену + расчёт ЗП     |
| `GET  /api/shifts/active`   | WORKER+     | текущая открытая смена          |
| `GET  /api/admin/stats`     | MANAGER+    | метрики дашборда                |
| `GET  /api/workers/{id}`    | MANAGER+    | карточка работника + AI-анализ  |
| `POST /api/payments`        | MANAGER+    | начисление выплаты              |
| `GET  /api/export/hours`    | MANAGER+    | экспорт часов в Excel (.xlsx)   |

---

## Учёт времени и геолокация

При старте смены фиксируются время, GPS (`lat/lng/accuracy`), адрес через
reverse geocoding (Google или OpenStreetMap Nominatim), устройство и IP.
Выполняются проверки:

- **anti-spoof** — отсев mock-локаций и невозможной точности;
- **геозона** — расстояние до объекта (haversine) сверяется с радиусом;
- ближайший активный объект определяется автоматически, если не выбран.

Подозрительные смены помечаются и о них уведомляются администраторы.
При завершении считаются итог часов, перерыв, переработка (>8 ч ×1.5) и
заработок.

---

## Безопасность (security guide)

- **Авторизация Telegram** — HMAC-SHA256 проверка подписи Login Widget и
  WebApp `initData`; payload старше 24 ч отклоняется (anti-replay).
- **Сессии** — подписанный JWT (jose, HS256) в `httpOnly`, `SameSite=Lax`,
  `Secure` в production cookie.
- **RBAC** — иерархия ролей, проверка на каждом защищённом эндпоинте и в
  `middleware.ts`.
- **Валидация** — все входные данные проходят через Zod-схемы.
- **Rate limiting** — ограничение на вход и старт смены.
- **Audit log** — неизменяемый журнал действий (`AuditLog`).
- **Anti fake GPS** — эвристики в `lib/geo.ts` + геозоны.
- Привязка Telegram ID не даёт завести второй аккаунт на тот же ID
  (`@unique`).

**Перед production обязательно:**

1. Сгенерируйте `AUTH_SECRET`: `openssl rand -hex 32`.
2. Установите `ALLOW_DEV_LOGIN=false` (отключает демо-вход без пароля).
3. Задайте `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `APP_URL` (https).
4. Поставьте приложение за HTTPS-reverse-proxy (nginx / Traefik) — пример
   nginx ниже.
5. Настройте регулярные бэкапы PostgreSQL (`pg_dump`).

### Пример nginx (production)

```nginx
server {
  listen 443 ssl;
  server_name workforce.example.com;
  ssl_certificate     /etc/letsencrypt/live/workforce.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/workforce.example.com/privkey.pem;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Real-IP $remote_addr;
  }
}
```

### Бэкап и восстановление

```bash
docker compose exec db pg_dump -U workforce workforce > backup.sql
cat backup.sql | docker compose exec -T db psql -U workforce workforce
```

---

## Настройка Telegram-бота

1. Создайте бота у [@BotFather](https://t.me/BotFather), получите токен.
2. Заполните в `.env`: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`.
3. В BotFather → *Bot Settings → Domain* укажите домен `APP_URL` (нужно
   для Login Widget).
4. Для Mini App: BotFather → *Configure Mini App* → URL = `APP_URL`.
5. Перезапустите: `docker compose up -d --build`.

Без токена приложение работает в демо-режиме (только демо-вход).

---

## Объём реализации

Полностью реализовано и работает: авторизация Telegram + JWT/RBAC, карточки
работников, учёт смен с GPS / геозонами / anti-spoof / reverse geocoding,
live-таймер, расчёт зарплаты и переработок, объекты, админ-дашборд с
realtime-обновлением, экспорт в Excel, задачи с чек-листами, выплаты,
комментарии, эвристический AI-анализ, Telegram-бот, уведомления, audit log,
rate limit, PWA (manifest + service worker, offline-кэш), REST API + OpenAPI,
Docker Compose, seed-данные.

Упрощено осознанно (требует отдельной интеграции под конкретного провайдера):
face verification и OCR чеков (нужен ML-сервис / внешний API), web-push
(нужны VAPID-ключи), realtime реализован через polling вместо выделенного
WebSocket-сервера, CI/CD-пайплайн не входит в репозиторий. Эти места имеют
чёткие точки расширения и не являются заглушками в работающем ядре.
