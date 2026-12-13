# Overseas Freelance Autopilot（海外自由职业 0 成本 AI 辅助接单与自动交付工作台）

> A zero-dependency (Node.js 22+/24+) local Control Center that connects to your own Chrome browser via CDP + DeepSeek (or any OpenAI-compatible LLM API) + `uv`/Python to automate **95% of freelance job hunting, inbox triage, and Python data-automation delivery** — while keeping a **10-second human approval gate** so you never trigger platform spam bans.

中文简介：一套面向独立开发者 / 数据自动化自由职业者的 **本地 95% 自动接单与交付工作台**。零 npm 依赖，直接连接你本机 Chrome（CDP 端口 `9222`）+ DeepSeek / OpenAI 兼容大模型 + `uv` Python 沙箱，覆盖 **全帖深度巡检 → 买家收件箱监控 → Chrome 一键预填草稿 → AI 自动写代码并自愈打包交付 ZIP** 全流程。

---

## Core Features / 核心特性

1. **AI Full-Post Job Patrol (`autopilot/`)**
   - Uses your own logged-in Chrome via Chrome DevTools Protocol (CDP) to scan Reddit global search & hiring subreddits (`r/forhire`, `r/slavelabour`, `r/freelance_forhire`, `r/PythonJobs`).
   - Reads the **full post body**, automatically catches hidden anti-bot instructions (e.g., *"Include the keyword X in your DM"*), scores standardized Python/Excel/CSV/PDF micro-gig fit (`0–100`), and drafts tailored comments & DMs.
2. **Buyer Inbox Monitor (Reddit + Fiverr)**
   - Polls Reddit Inbox (+ Chat unread indicator) and Fiverr Inbox in read-only mode (zero ban risk).
   - Automatically classifies buyer stages (`INQUIRY`, `SAMPLE_SENT`, `ORDER_CONFIRMED`, `REVISION`, `PAYMENT_ASK`), triggers Windows desktop notifications, and prepares English reply drafts with your configured PayPal details.
3. **Human-in-the-Loop Chrome Pre-Fill (Anti-Ban Safety Gate)**
   - One click opens the target post/thread in your Chrome and pre-fills the AI draft — **never auto-spams or blind-sends**, protecting new accounts from shadowbans.
4. **AI Auto-Delivery Factory (`autopilot/lib/delivery-factory.mjs`)**
   - Drop in a buyer's messy `.csv`, `.xlsx`, or `.pdf` sample files + requirement text.
   - DeepSeek inspects the real file schema, writes a self-contained `solve.py`, executes it inside your local Python venv, **self-heals automatically on error**, and packages the output spreadsheets + `solve.py` + `README.txt` into `delivery_bundle.zip` alongside a client-ready English delivery message and 10-second verification checklist.
5. **Ready-to-Run Portfolio Demos & Gig Assets (`portfolio-demos/`)**
   - 3 runnable Python automation demos (multi-supplier CSV cleaning, batch PDF invoice extraction, executive weekly Excel report with live formulas & native BarChart) + script to render 1280×769 Fiverr gallery visuals.

---

## Project Structure / 目录结构

```text
overseas-freelance/
├── autopilot/                    # 95% Auto Control Center (http://127.0.0.1:3888)
│   ├── server.mjs                # Local HTTP server + background patrol & inbox schedulers
│   ├── public/index.html         # Web UI (Job Radar, Inbox Monitor, Auto-Delivery Factory, PayPal config)
│   ├── lib/
│   │   ├── deepseek.mjs          # DeepSeek / OpenAI-compatible AI brain
│   │   ├── chrome-cdp.mjs        # Chrome DevTools Protocol reader & draft pre-filler
│   │   └── delivery-factory.mjs  # Isolated Python runner + self-healing + ZIP packager
│   ├── .env.example              # Configuration template
│   ├── launch.ps1                # Windows one-click launcher (Chrome + Control Center)
│   └── start-autopilot.bat
├── chrome-job-patrol/            # Lightweight standalone Chrome patrol script (no LLM required)
├── portfolio-demos/              # 3 runnable Python automation demos + Fiverr cover generator
├── 01-market-research.md         # Zero-cost freelance niche & pricing research notes
├── 02-gig-and-outreach-kit.md    # Fiverr gig copy, Reddit DM templates & payout checklist
└── LICENSE                       # MIT License
```

---

## Quick Start / 快速开始 (Windows)

### Prerequisites
- **Google Chrome** installed
- **Node.js v22+** (uses built-in `fetch` and `WebSocket`, zero `npm install` needed)
- **uv** (for managing Python 3.11+ dependencies for the portfolio demos & Auto-Delivery Factory)
- A **DeepSeek API Key** (or any OpenAI-compatible API endpoint)

### 1. Set up the Python environment (for Demos & Auto-Delivery Factory)
```bash
cd portfolio-demos
uv sync
```

### 2. Configure `.env`
```bash
cd autopilot
copy .env.example .env
```
Edit `autopilot/.env` and set your `DEEPSEEK_API_KEY` (and optional `PAYPAL_EMAIL`).

### 3. Launch Patrol Chrome & Control Center
1. Start the isolated Chrome profile on port `9222` (log into Reddit/Fiverr once; session persists locally):
   ```bat
   chrome-job-patrol\start-patrol-chrome.bat
   ```
2. Start the Autopilot Control Center:
   ```bat
   autopilot\start-autopilot.bat
   ```
3. Open **http://127.0.0.1:3888** in your browser.

---

## Security & Responsible Use / 安全与合规声明

- **No Secrets Committed**: `.env`, local runtime state (`data/`), and client files (`deliveries/`) are ignored by `.gitignore`.
- **Local-Only Binding**: The Control Center binds strictly to `127.0.0.1`.
- **Human Approval Required**: Designed for genuine, targeted, human-reviewed freelance outreach and delivery — never for unsolicited bulk spam or bypassing platform security checks.

## License

MIT
