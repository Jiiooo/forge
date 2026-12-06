# Forge

**A personal trading workstation: a TradingView-style chart with drawing tools, replay and server-side alerts, plus manual order entry to MetaTrader 5 accounts. It runs in the browser on PC and phone, or as a Windows desktop app.**

Forge is a single-user, multi-account app. A FastAPI backend talks to local MetaTrader 5 terminals through the official `MetaTrader5` Python package, and a React + KLineChart frontend renders charts and trade panels. Forge was previously called *TradeDesk*.

> **Status:** private personal project, built and tested on a Windows PC with MT5 **demo** accounts. Real-money trading is implemented behind a three-layer lock but has never been used. See [Security notes](#security-notes).

## Screenshots

All screenshots are the real UI (React + KLineChart) running against the demo server described in [Demo mode](#demo-mode-no-mt5-needed): fake gateway, made-up prices and placeholder accounts. No broker data is shown.

![Main chart with drawing tools, watchlist and order panel](docs/screenshots/chart.png)
*Live chart with indicators, drawings (trend line, Fibonacci, long-position projection, rectangle, text), open positions with SL/TP lines, watchlist and the order panel.*

![Order ticket with draft SL/TP lines on the chart](docs/screenshots/order-ticket.png)
*Order ticket: typing SL/TP draws draft lines and a risk readout on the chart; pending orders are listed below.*

![Server-side price alerts](docs/screenshots/alerts.png)
*Server-side alerts, evaluated by the backend even when the browser is closed.*

![Bar-by-bar replay with simulated trading](docs/screenshots/replay.png)
*Replay: step through history bar by bar and practise entries with simulated orders.*

![Dark theme with the drawings list](docs/screenshots/dark-theme.png)
*Dark theme, with the object list for the active symbol.*

| Phone: chart | Phone: order sheet |
|---|---|
| ![Phone layout, chart](docs/screenshots/mobile-chart.png) | ![Phone layout, order sheet](docs/screenshots/mobile-order.png) |

## Features

Feature descriptions below follow the user guide ([`docs/panduan-pengguna.md`](docs/panduan-pengguna.md), written in Indonesian).

**Charting**
- Live candles from MT5 with 21 official MT5 timeframes, plus custom timeframes (e.g. 45 minutes, 5 hours, 2 days) built by aggregating smaller bars.
- Chart types: bars, candles, hollow candles, volume candles, line variants, area variants, baseline, columns, high-low and Heikin Ashi.
- Multi-chart grid (1–4 charts) with four sync switches (one chart + tabs on phone), and layouts saved on the server.
- Per-account watchlists, symbol mapping across brokers, a candle close timer, dark/light/system themes, and chart snapshots (PNG).

**Indicators**
- 38 MT5 indicators, checked against golden CSV exports from MT5 itself.
- Custom Pine v5/v6 `indicator()` scripts, run in a sandboxed iframe with [PineTS](https://github.com/LuxAlgo/PineTS) (see [Third-party notices](#license-and-third-party-notices)).

**Drawing tools**
- A TradingView-like toolbar with submenus (lines, Fibonacci, Pitchfork, patterns, Long/Short position, text and more), favourites, magnet, lock/hide, undo/redo and per-timeframe visibility.
- Drawings are stored on the server per symbol, so they show up on the phone too. Reusable style templates.

**Replay**
- Bar-by-bar market replay with play/pause/step controls.
- Simulated replay trading with SL/TP, and "Replay this trade" from the journal.

**Alerts**
- Evaluated by the server, so they keep firing when the browser or phone is closed (as long as the server and MT5 terminal are running).
- Price alerts, drawing alerts, and MT5-indicator alerts (cross a value, cross another line, change direction, change colour).
- Delivery through Web Push; desktop notifications in the Tauri app.

**Trading**
- Manual orders to any connected account, with confirmation dialogs, drag-to-modify SL/TP, bulk close/delete, and a risk calculator (% or money, lot size computed from `order_calc_profit`) with draft entry/SL/TP lines on the chart.
- Multi-account risk cockpit.
- A trade journal synced from MT5 deals, with statistics, notes/tags/attachments, SL/TP change history and discipline flags, and CSV export.
- Demo-only bots (`sma_cross`, `indicator_rules`) with limits, a global kill switch and a rules preview.

**Platform**
- Add/remove accounts from the UI, daily database backups with a restore CLI, PWA install on the phone, and optional Windows autostart.
- Memory-saving "eco" mode in the desktop app.

## Architecture

```mermaid
flowchart LR
    B["Browser / PWA<br/>React + KLineChart"] -- "REST + WebSocket<br/>(UTC ms)" --> S
    D["Desktop app<br/>Tauri + WebView2"] -- "same UI" --> S
    subgraph PC ["Windows PC"]
        S["FastAPI supervisor<br/>(1 process)"]
        S --- DB[("SQLite<br/>accounts, drawings,<br/>alerts, journal")]
        S -- "1 process per account" --> W1["Worker"]
        S --> W2["Worker"]
        W1 -- "MetaTrader5 package" --> T1["MT5 terminal<br/>(portable)"]
        W2 --> T2["MT5 terminal<br/>(portable)"]
    end
    T1 --> BR["Broker"]
    T2 --> BR
    P["Phone"] -. "HTTPS via Tailscale" .-> S
```

- **One worker process per MT5 terminal.** The `MetaTrader5` package is not thread-safe and binds to one terminal per process, so every MT5 call happens inside a worker. The supervisor restarts failed workers with backoff and verifies the account login/server after every (re)connect.
- **UTC everywhere.** Workers detect the broker's server-time offset and all timestamps cross the API as UTC milliseconds.
- **Single origin.** In production the backend serves the built frontend (`frontend/dist`) and the API under `/api/*` (WebSocket at `/api/ws`).
- **Alerts and bots run on the server**, using a shared bar history and a Python port of the 38 MT5 indicators.
- **Phone access** goes only through HTTPS via Tailscale (`tailscale serve`); the server binds to `127.0.0.1`.

## Tech stack

| Area | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, [KLineChart](https://github.com/klinecharts/KLineChart), lucide-react, IBM Plex fonts, Vitest |
| Backend | Python (>= 3.12; developed on 3.14), FastAPI, uvicorn, SQLite, argon2-cffi, pywebpush, psutil, pytest |
| Trading | Official `MetaTrader5` Python package (Windows only) with MT5 terminals |
| Desktop | Tauri v2 + WebView2, NSIS per-user installer with an embedded Python runtime |
| Remote access | Tailscale (HTTPS), PWA, Web Push |

## Project structure

```
backend/     FastAPI app and workers (package `forge/`), PowerShell launchers, tests with a fake MT5
  forge/       api, supervisor, worker, mt5gw, orders, alerts, bots, journal, mt5ind (38 indicators), ...
  tests/       pytest suite; uses tests/fake_mt5.py, no MT5 terminal needed
  scripts/     real-terminal checks (demo accounts only)
frontend/    React + TypeScript + Vite app (chart, drawing, indicators, pine, replay, trading, journal, ...)
desktop/     Tauri v2 desktop shell and installer build script
shared/      JSON shared by TypeScript and Python (MT5 indicator specs, timeframes)
tools/mql5/  Read-only MQL5 script used to export the golden indicator CSVs
mockup/      Static interactive prototype (simulated data)
spikes/      Throwaway experiments, not used by the app
docs/        User guide, install guide, autostart, VPS checklist, design docs
```

## Getting started

Forge targets **Windows**: the `MetaTrader5` package only ships Windows wheels and the launch scripts are PowerShell. The backend test suite uses a fake MT5 and does not need a terminal.

Prerequisites: Python 3.12+ (3.14 recommended), Node.js (LTS), and an MT5 terminal from your broker. The full step-by-step guide, including portable terminals and the `accounts.json` format, is in [`docs/instalasi-laptop-baru.md`](docs/instalasi-laptop-baru.md) (Indonesian).

### Backend

```powershell
cd backend
py -3.14 -m venv .venv
.venv\Scripts\python -m pip install -e ".[dev]"

# one time: set the app password (this is NOT your broker password)
.venv\Scripts\python -m forge.auth set-password

# run the tests (no MT5 required)
.venv\Scripts\python -m pytest -q

# start the server at http://127.0.0.1:8000
.venv\Scripts\python -m forge.api
```

Accounts are listed in `backend/accounts.json` (git-ignored; copy the shape from [`backend/accounts.example.json`](backend/accounts.example.json)), or added from the UI. Each account points to a portable MT5 terminal; you log in to the broker inside that terminal.

### Frontend

```bash
cd frontend
npm ci
npm run dev      # Vite on http://127.0.0.1:5173, proxies /api to the backend on :8000
npm run build    # produces frontend/dist, which the backend serves
npm test         # Vitest
```

### Demo mode (no MT5 needed)

`backend/scripts/demo_server.py` starts the real API with a **fake MT5 gateway** (the same `FakeMT5` the tests use, extended with moving prices, generated candles and a few sample positions/orders). It is **demo only**: it never touches a broker, uses placeholder accounts (`10000001`, `10000002`) and keeps its data in a throw-away folder. It works on Linux, macOS and Windows. This is how the screenshots above were produced.

```bash
cd backend
pip install -e ".[dev]"                       # or any env with the backend dependencies
cd ../frontend && npm ci && npm run build && cd ../backend

python scripts/demo_server.py --password "choose-a-demo-password"   # http://127.0.0.1:8000
```

Optional, in a second terminal: open the page once and log in (this lets the fake broker clock be detected), then add a demo watchlist, drawings and alerts:

```bash
python scripts/demo_seed.py --password "choose-a-demo-password"
```

Pass `--data-dir <folder>` to keep the demo data, and `--port` to change the port. The server only binds to `127.0.0.1`.

### Configuration

All settings are environment variables; none are required for a default local setup. Values are never stored in the repo. Each `FORGE_*` name also falls back to the legacy `TRADEDESK_*` name.

| Variable | Purpose |
|---|---|
| `FORGE_HOST`, `FORGE_PORT` | Bind address and port (default `127.0.0.1:8000`) |
| `FORGE_DB` | SQLite database file (useful for testing without touching your data) |
| `FORGE_ACCOUNTS` | Path to the accounts file |
| `FORGE_TERMINALS_DIR` | Where Forge creates portable MT5 terminal copies |
| `FORGE_FRONTEND` | Path to the built frontend |
| `FORGE_PUBLIC_ORIGINS` | Allowed HTTPS origins (set by the Tailscale launcher) |
| `FORGE_ALLOW_REMOTE` | Emergency switch for non-loopback binding |
| `FORGE_ALLOW_REAL` | First of the three locks for real-money trading (leave unset) |
| `FORGE_BACKUP_DIR`, `FORGE_BACKUP_KEEP` | Backup location and retention |
| `FORGE_METRICS`, `FORGE_LOG_DIR`, `FORGE_ECO` | Metrics output, log folder, low-memory mode |

## Deployment

- **Desktop app:** a Tauri v2 shell wraps the same UI and runs the backend itself. The standalone installer (built with `desktop\build-bundle.ps1`) bundles an embedded Python, the backend and the frontend, installs per user without admin rights, and keeps data in `%APPDATA%\Forge\data`. See the user guide, section "Aplikasi desktop" in [`docs/panduan-pengguna.md`](docs/panduan-pengguna.md).
- **PC with desktop shortcut and autostart:** [`docs/autostart.md`](docs/autostart.md).
- **Phone access:** HTTPS through Tailscale, installable as a PWA; see section 8 of [`docs/instalasi-laptop-baru.md`](docs/instalasi-laptop-baru.md) and section 12 of the user guide.
- **Moving to a VPS:** not done yet; a checklist is in [`docs/vps-checklist.md`](docs/vps-checklist.md).
- **Backups:** the server backs up its database on start and every 24 hours; restore with `python -m forge.backup restore <file>` while the server is stopped.

## Security notes

- **Credentials stay local.** Forge never asks for, stores or transmits your broker password. You log in inside the MT5 terminal (its own "save password" option may be used). The app password is stored only as an Argon2 hash in the local database.
- **Never commit secrets or personal data.** `.env*`, `backend/accounts.json`, databases and backups are git-ignored. Do not commit MT5 logins or terminal folders.
- **Local-only by default.** The server binds to `127.0.0.1`. Phone access is HTTPS-only through Tailscale; there is no CORS, sessions use `HttpOnly`/`SameSite=Strict` cookies, and state-changing calls require a custom header and an allowed Origin.
- **Official path only.** The terminal plus the `MetaTrader5` package; no cloud service holds credentials.
- **Real accounts are locked.** Orders on real accounts (and `contest` accounts) need all three: `FORGE_ALLOW_REAL=1` on the server, a per-account switch (re-enter the app password), and a per-bot switch for bots. Bots are demo-only otherwise. This path has never been used with real money.
- **Audit.** A security audit was run in stage 13 (0 critical/high findings); lower-severity items are tracked in [`TODOS.md`](TODOS.md).
- Forge is a personal tool, not financial advice, and comes with no warranty.

## Documentation

The long guides are written in Indonesian:

| Document | Contents |
|---|---|
| [`docs/panduan-pengguna.md`](docs/panduan-pengguna.md) | User guide for every feature, plus troubleshooting |
| [`docs/instalasi-laptop-baru.md`](docs/instalasi-laptop-baru.md) | Install on a new Windows laptop, move data, update |
| [`docs/autostart.md`](docs/autostart.md) | Autostart and desktop launcher |
| [`docs/vps-checklist.md`](docs/vps-checklist.md) | Checklist for moving to a Windows VPS |
| [`DESIGN.md`](DESIGN.md) | Frontend design system (tokens, themes, components) |
| [`docs/designs/`](docs/designs/) | Per-stage design and review documents |
| [`TODOS.md`](TODOS.md) | Deferred work |

## License and third-party notices

Forge is released under the [MIT License](LICENSE), Copyright (c) 2026 Jiiooo.

Third-party components are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). Note in particular that **PineTS** (used for custom Pine indicators) is licensed under **AGPL-3.0**. That is fine for personal single-user use; if Forge is ever distributed or offered as a service, either open the source as AGPL requires, obtain a commercial licence from the PineTS authors, or remove the Pine feature first. IBM Plex fonts are SIL OFL 1.1 and lucide-react is ISC.
