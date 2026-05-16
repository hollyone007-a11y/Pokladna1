# Pokladna1 — система управления работниками

Production-ready приложение для учёта рабочего времени, зарплат и смен строительных / сервисных компаний с авторизацией через Telegram.

---

## Содержание

1. [Требования](#1-требования)
2. [Установка Docker](#2-установка-docker)
3. [Создание Telegram бота через BotFather](#3-создание-telegram-бота-через-botfather)
4. [Настройка .env](#4-настройка-env)
5. [Первый запуск](#5-первый-запуск)
6. [Prisma migrate и seed](#6-prisma-migrate-и-seed)
7. [Настройка webhook](#7-настройка-webhook)
8. [Production deploy](#8-production-deploy)
9. [Backup и restore PostgreSQL](#9-backup-и-restore-postgresql)
10. [Troubleshooting](#10-troubleshooting)

---

## 1. Требования

| Компонент | Версия |
|-----------|--------|
| Docker    | 24+    |
| Docker Compose | 2.20+ |
| Домен с HTTPS | обязательно для webhook |
| Telegram аккаунт | для BotFather |

> Все остальные зависимости (Node.js, PostgreSQL, Redis) запускаются внутри Docker — устанавливать отдельно не нужно.

---

## 2. Установка Docker

### Ubuntu / Debian

```bash
# Удалить старые версии (если есть)
sudo apt remove docker docker-engine docker.io containerd runc

# Установить зависимости
sudo apt update
sudo apt install -y ca-certificates curl gnupg

# Добавить официальный GPG-ключ Docker
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | \
  sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

# Добавить репозиторий
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
  https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

# Установить Docker Engine и Compose
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Запустить и добавить в автозапуск
sudo systemctl enable --now docker

# Разрешить запуск без sudo (перелогиниться после этой команды)
sudo usermod -aG docker $USER
```

**Проверить установку:**
```bash
docker --version
# Ожидаемый результат: Docker version 24.x.x, build ...

docker compose version
# Ожидаемый результат: Docker Compose version v2.x.x
```

### macOS

Установить [Docker Desktop](https://www.docker.com/products/docker-desktop/) — включает Docker Compose автоматически.

---

## 3. Создание Telegram бота через BotFather

1. Открыть Telegram и найти бота **@BotFather**
2. Отправить команду:
   ```
   /newbot
   ```
3. BotFather спросит имя бота (публичное, например `Workforce Manager`)
4. Затем спросит username бота (заканчивается на `bot`, например `workforce_mgr_bot`)
5. BotFather выдаст **токен** вида:
   ```
   1234567890:ABCdefGhIjKlMnOpQrStUvWxYz-1234567
   ```
   Это и есть `TELEGRAM_BOT_TOKEN`. **Никому не передавать.**

6. Отключить inline mode (если не нужен):
   ```
   /setinline @ваш_бот_username
   # Нажать Disable
   ```

7. Сохранить username бота — он понадобится для `TELEGRAM_BOT_USERNAME`.

---

## 4. Настройка .env

Скопировать шаблон:
```bash
cp .env.example .env
```

Открыть `.env` в редакторе и заполнить обязательные поля:

```bash
nano .env
```

**Обязательные поля:**

```dotenv
# URL вашего сервера (без слэша в конце)
APP_URL=https://bot.yourcompany.com

# Строка подключения к PostgreSQL
DATABASE_URL=postgresql://wf_user:STRONG_DB_PASSWORD@pgbouncer:5432/workforce

# Секрет для JWT-сессий — минимум 32 символа, случайный
AUTH_SECRET=

# Ключ шифрования PII (телефон, ИНН) — ровно 64 hex-символа (32 байта)
ENCRYPTION_KEY=

# Токен Telegram бота от BotFather
TELEGRAM_BOT_TOKEN=1234567890:ABCdefGhIjKlMnOpQrStUvWxYz-1234567

# Username бота (без @)
TELEGRAM_BOT_USERNAME=workforce_mgr_bot

# Пароль к PostgreSQL (тот же, что в DATABASE_URL)
POSTGRES_PASSWORD=STRONG_DB_PASSWORD
```

**Генерация секретов (выполнить в терминале):**

```bash
# AUTH_SECRET (минимум 32 символа)
openssl rand -base64 32
# Пример результата: K7fP3mN2qR8sT5vX1yZ0wA4bC6dE9gH=

# ENCRYPTION_KEY (ровно 64 hex-символа)
openssl rand -hex 32
# Пример результата: a3f7e2b1c4d5e6f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4

# TELEGRAM_WEBHOOK_SECRET (для защиты webhook)
openssl rand -base64 32
```

Вставить сгенерированные значения в `.env`.

> `.env` никогда не добавлять в git. Он уже в `.gitignore`.

---

## 5. Первый запуск

### Режим разработки (dev)

Запустить базу данных и Redis:
```bash
docker compose -f docker-compose.dev.yml up -d postgres redis pgbouncer
```

**Ожидаемый результат:**
```
[+] Running 3/3
 ✔ Container pokladna1-postgres-1    Started
 ✔ Container pokladna1-pgbouncer-1   Started
 ✔ Container pokladna1-redis-1       Started
```

Установить зависимости и запустить приложение локально:
```bash
npm install
npm run dev
```

**Ожидаемый результат:**
```
▲ Next.js 15.x.x
- Local:        http://localhost:3000
- Ready in 2.3s
```

### Полный запуск через Docker Compose (prod-like)

```bash
docker compose up --build -d
```

**Ожидаемый результат:**
```
[+] Running 6/6
 ✔ Container pokladna1-postgres-1    Healthy
 ✔ Container pokladna1-pgbouncer-1   Started
 ✔ Container pokladna1-redis-1       Healthy
 ✔ Container pokladna1-app-1         Started
 ✔ Container pokladna1-bot-1         Started
 ✔ Container pokladna1-nginx-1       Started
```

Проверить, что приложение работает:
```bash
curl http://localhost/api/auth/me
# Ожидаемый результат: {"error":"Authentication required"} или {"userId":"..."}
```

---

## 6. Prisma migrate и seed

### Применить миграции к базе данных

```bash
# Внутри контейнера app:
docker compose exec app npx prisma migrate deploy

# Или локально (если .env настроен):
npx prisma migrate deploy
```

**Ожидаемый результат:**
```
Applying migration `20240101000000_init`
All migrations have been applied.
```

### Генерировать Prisma Client (после изменений схемы)

```bash
npx prisma generate
```

### Посмотреть базу данных в браузере (Prisma Studio)

```bash
npx prisma studio
# Открыть http://localhost:5555
```

### Seed — заполнить базу начальными данными

```bash
# Локально:
npm run seed

# Внутри Docker:
docker compose exec app npm run seed
```

**Ожидаемый результат:**
```
Seeding database...
✔ Created organization: Demo Company
✔ Created admin user: admin
✔ Created 3 workers
✔ Created 2 locations
Seeding complete.
```

---

## 7. Настройка webhook

Telegram должен знать адрес вашего сервера, чтобы присылать обновления.

**Требования:**
- Домен с действующим SSL-сертификатом (HTTPS)
- Порт 443 открыт и доступен из интернета

### Автоматическая установка webhook

После запуска приложения выполнить:

```bash
# Заменить значения на ваши
BOT_TOKEN="1234567890:ABCdefGhIjKlMnOpQrStUvWxYz-1234567"
APP_URL="https://bot.yourcompany.com"
WEBHOOK_SECRET="ваш_TELEGRAM_WEBHOOK_SECRET_из_.env"

curl -X POST "https://api.telegram.org/bot${BOT_TOKEN}/setWebhook" \
  -H "Content-Type: application/json" \
  -d "{
    \"url\": \"${APP_URL}/api/telegram/webhook\",
    \"secret_token\": \"${WEBHOOK_SECRET}\",
    \"allowed_updates\": [\"message\",\"callback_query\",\"my_chat_member\"]
  }"
```

**Ожидаемый результат:**
```json
{"ok":true,"result":true,"description":"Webhook was set"}
```

### Проверить статус webhook

```bash
curl "https://api.telegram.org/bot${BOT_TOKEN}/getWebhookInfo"
```

**Ожидаемый результат:**
```json
{
  "ok": true,
  "result": {
    "url": "https://bot.yourcompany.com/api/telegram/webhook",
    "has_custom_certificate": false,
    "pending_update_count": 0,
    "last_error_date": null,
    "last_error_message": null
  }
}
```

Поле `last_error_message` должно быть пустым.

### Удалить webhook (для перехода на polling в dev)

```bash
curl "https://api.telegram.org/bot${BOT_TOKEN}/deleteWebhook"
```

---

## 8. Production deploy

### Подготовка сервера

```bash
# Минимальные требования сервера: 2 vCPU, 2 GB RAM, 20 GB SSD

# Клонировать репозиторий
git clone https://github.com/hollyone007-a11y/Pokladna1.git /opt/pokladna1
cd /opt/pokladna1

# Скопировать и заполнить .env
cp .env.example .env
nano .env
```

### Запуск с production overrides

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

### SSL-сертификат через Let's Encrypt (Certbot)

```bash
# Установить Certbot
sudo apt install -y certbot

# Получить сертификат (домен должен указывать на сервер)
sudo certbot certonly --standalone -d bot.yourcompany.com

# Сертификаты появятся в:
# /etc/letsencrypt/live/bot.yourcompany.com/fullchain.pem
# /etc/letsencrypt/live/bot.yourcompany.com/privkey.pem
```

Добавить пути к сертификатам в `.env`:
```dotenv
SSL_CERT=/etc/letsencrypt/live/bot.yourcompany.com/fullchain.pem
SSL_KEY=/etc/letsencrypt/live/bot.yourcompany.com/privkey.pem
```

Автообновление сертификата:
```bash
# Certbot устанавливает таймер автоматически. Проверить:
sudo systemctl status certbot.timer
```

### Обновление приложения

```bash
cd /opt/pokladna1
git pull origin main

# Пересобрать и перезапустить (без простоя)
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build --no-deps app bot

# Применить новые миграции
docker compose exec app npx prisma migrate deploy
```

### Мониторинг логов

```bash
# Все контейнеры
docker compose logs -f

# Только приложение
docker compose logs -f app

# Только бот
docker compose logs -f bot

# Последние 100 строк nginx
docker compose logs --tail=100 nginx
```

---

## 9. Backup и restore PostgreSQL

### Ручной backup

```bash
# Создать директорию для бэкапов (если не существует)
mkdir -p /opt/backups/postgres

# Сделать дамп базы
docker compose exec postgres pg_dump \
  -U wf_user \
  -d workforce \
  --format=custom \
  --compress=9 \
  > /opt/backups/postgres/workforce_$(date +%Y%m%d_%H%M%S).dump

# Ожидаемый результат: файл workforce_20240101_120000.dump в /opt/backups/postgres/
```

### Автоматический backup (через backup-контейнер)

Контейнер `backup` (из `docker-compose.yml`) запускается по расписанию автоматически. Настройки в `.env`:

```dotenv
BACKUP_KEEP_DAYS=7      # хранить дневные бэкапы 7 дней
BACKUP_KEEP_WEEKS=4     # хранить недельные бэкапы 4 недели
BACKUP_KEEP_MONTHS=6    # хранить месячные бэкапы 6 месяцев
```

Бэкапы сохраняются в volume `postgres_backups`. Проверить:

```bash
docker compose exec backup ls /backups
# Ожидаемый результат: workforce-2024-01-01T12:00:00.dump.gz (и другие)
```

### Restore из backup

```bash
# Остановить приложение (чтобы не было активных подключений)
docker compose stop app bot

# Восстановить из дампа
docker compose exec -T postgres pg_restore \
  -U wf_user \
  -d workforce \
  --clean \
  --if-exists \
  < /opt/backups/postgres/workforce_20240101_120000.dump

# Запустить приложение обратно
docker compose start app bot
```

**Ожидаемый результат при restore:**
```
pg_restore: connecting to database for restore
pg_restore: processing data for table "User"
...
pg_restore: finished restoring database
```

---

## 10. Troubleshooting

### Контейнер не запускается

```bash
# Посмотреть статус всех контейнеров
docker compose ps

# Посмотреть логи конкретного контейнера
docker compose logs app
docker compose logs postgres
```

### Ошибка "Environment validation failed"

Приложение проверяет все переменные окружения при старте. Если что-то не заполнено:

```bash
docker compose logs app | grep "validation failed"
# Пример: AUTH_SECRET: String must contain at least 32 character(s)
```

Исправить значение в `.env` и перезапустить:
```bash
docker compose restart app
```

### Ошибка подключения к базе данных

```bash
# Проверить, что postgres запущен и здоров
docker compose ps postgres
# Status должен быть: running (healthy)

# Проверить подключение вручную
docker compose exec postgres psql -U wf_user -d workforce -c "SELECT 1;"
# Ожидаемый результат: ?column? = 1
```

Если `POSTGRES_PASSWORD` в `.env` не совпадает с тем, что использовалось при первом запуске — сбросить данные (осторожно, это удалит базу!):
```bash
docker compose down -v   # -v удаляет volumes
docker compose up -d
```

### Telegram webhook не работает

1. Проверить, что `APP_URL` в `.env` — это ваш реальный домен с HTTPS
2. Проверить статус webhook:
   ```bash
   curl "https://api.telegram.org/bot${BOT_TOKEN}/getWebhookInfo"
   ```
3. Проверить, что `/api/telegram/webhook` отвечает 200:
   ```bash
   curl -X POST https://bot.yourcompany.com/api/telegram/webhook \
     -H "Content-Type: application/json" \
     -d '{"update_id":1}'
   # Ожидаемый результат: {"ok":true} или {"error":"Forbidden"} (если webhook secret настроен)
   ```
4. Проверить логи бота:
   ```bash
   docker compose logs bot | tail -50
   ```

### Prisma: "P1001: Can't reach database server"

```bash
# Проверить, что DATABASE_URL в .env указывает на pgbouncer, а не напрямую на postgres
# Правильно: postgresql://wf_user:pass@pgbouncer:5432/workforce
# Неправильно: postgresql://wf_user:pass@localhost:5432/workforce (только если локально)

# Перегенерировать Prisma Client
docker compose exec app npx prisma generate
```

### Порт уже занят

```bash
# Узнать, какой процесс занимает порт 3000
sudo lsof -i :3000
# или
sudo ss -tlnp | grep 3000

# Остановить конфликтующий процесс или изменить PORT в .env
```

### Очистить всё и начать заново (dev только)

```bash
# Остановить контейнеры и удалить volumes (все данные будут потеряны!)
docker compose down -v
docker compose up -d
npm run seed
```

---

## Полезные команды

```bash
# Войти в контейнер приложения
docker compose exec app sh

# Войти в PostgreSQL
docker compose exec postgres psql -U wf_user -d workforce

# Войти в Redis CLI
docker compose exec redis redis-cli

# Посмотреть использование ресурсов
docker stats

# Перезапустить только бота (после изменений)
docker compose restart bot

# Посмотреть переменные окружения контейнера
docker compose exec app env | grep -v SECRET | grep -v PASSWORD
```
