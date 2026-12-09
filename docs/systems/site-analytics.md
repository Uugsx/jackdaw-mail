# Аналитика сайта (Umami)

- Панель: https://stats.jackdaw-mail.pro (логин; пароль не хранится в репо).
- Сайт: `site_id` задан в `<script>` страниц `site/index.html`, `site/new-outlook-on-prem-exchange/`, `site/outlook-alternative-mac-exchange/`.
- Без cookie. `data-do-not-track="true"`: при Do Not Track события не отправляются.

## Серверная часть (VPS, вне репозитория)

- Каталог: `/opt/jackdaw-stats` (`docker-compose.yml`, `.env` с секретами, права 600).
- Образ закреплён по digest (`ghcr.io/umami-software/umami`), БД `postgres:16-alpine`.
- Слушает только `127.0.0.1:3010`; наружу — Caddy-блок `stats.jackdaw-mail.pro` (HTTPS).
- Бэкап: `jackdaw-stats-backup.timer` 03:40 → `/var/backups/jackdaw-stats` (14 дней).
- Пароль администратора: `/root/jackdaw-stats-admin.txt` (root, 600). Сменить в профиле Umami.

## События (`data-umami-event`)

| Событие | Где |
|---|---|
| `download-hero` | кнопка «Скачать» в hero |
| `download-macos` / `download-windows` | строки таблицы «Скачать» |
| `buy-click` + `data-umami-event-plan` (`monthly`/`yearly`) | кнопки «Купить ключ» (Paddle) |

Страницы получают UTM-метки (`utm_source`, `utm_medium`, `utm_campaign`) автоматически.
