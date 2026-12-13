/**
 * Freelance Autopilot Control Center (Zero dependencies, Node.js v24+)
 * Bound strictly to 127.0.0.1:3888
 * Combines:
 *  1) DeepSeek Full-Post Reddit Job Patrol
 *  2) Reddit + Fiverr Buyer Inbox Monitor & Classifier
 *  3) Chrome 1-Click Open & Draft Pre-fill (95% auto safety gate)
 *  4) AI Auto-Delivery Factory (solve.py + self-healing + delivery_bundle.zip)
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exec } from "node:child_process";
import { loadEnv, analyzeBuyerPost, analyzeInboxMessage } from "./lib/deepseek.mjs";
import {
  fetchRedditBuyerCandidates,
  fetchRedditInboxMessages,
  fetchFiverrInboxMessages,
  openAndPrefillInChrome,
} from "./lib/chrome-cdp.mjs";
import { buildDeliveryJob, listDeliveryJobs } from "./lib/delivery-factory.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const env = loadEnv();
const PORT = Number(process.env.PORT || env.PORT || 3888);
const PATROL_MIN = Math.max(5, Number(env.PATROL_INTERVAL_MIN || 15));
const INBOX_MIN = Math.max(2, Number(env.INBOX_INTERVAL_MIN || 5));

const DATA_DIR = path.join(__dirname, "data");
const STATE_FILE = path.join(DATA_DIR, "state.json");
const SAMPLE_CSV_DIR = path.resolve(__dirname, "..", "portfolio-demos", "sample_inputs", "demo1_messy_csvs");

fs.mkdirSync(DATA_DIR, { recursive: true });

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return {
      lastPatrolAt: null,
      lastInboxAt: null,
      redditChatUnread: 0,
      jobs: {},
      inbox: {},
    };
  }
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf8");
}

function notifyWindows(title, message) {
  const t = String(title).replace(/'/g, "''");
  const m = String(message).replace(/'/g, "''");
  const ps = `Add-Type -AssemblyName System.Windows.Forms; $n = New-Object System.Windows.Forms.NotifyIcon; $n.Icon = [System.Drawing.SystemIcons]::Information; $n.BalloonTipTitle = '${t}'; $n.BalloonTipText = '${m}'; $n.Visible = $true; $n.ShowBalloonTip(8000); Start-Sleep -Seconds 9; $n.Dispose()`;
  exec(`powershell -NoProfile -WindowStyle Hidden -Command "${ps.replace(/"/g, '\\"')}"`);
}

let state = loadState();
let busy = { patrol: false, inbox: false, deliver: false };

export async function runPatrolCycle() {
  if (busy.patrol) return { skipped: true, reason: "巡检正在进行中" };
  busy.patrol = true;
  try {
    const seenIds = new Set(Object.keys(state.jobs));
    const candidates = await fetchRedditBuyerCandidates({ maxFullBodyReads: 6, seenIds });
    let newAnalyzed = 0;
    const highAlerts = [];

    for (const post of candidates) {
      if (state.jobs[post.id]) continue;
      if (newAnalyzed >= 8) break; // Cost & speed guard per cycle
      newAnalyzed++;
      try {
        const ai = await analyzeBuyerPost(post);
        state.jobs[post.id] = {
          ...post,
          ai,
          analyzedAt: new Date().toISOString(),
          isNew: true,
        };
        if (ai.is_buyer_post && ai.fit_score >= 65) {
          highAlerts.push(state.jobs[post.id]);
        }
      } catch (err) {
        console.error("[DeepSeek Patrol Error]", post.id, err.message);
      }
    }

    state.lastPatrolAt = new Date().toISOString();
    saveState(state);

    if (highAlerts.length > 0) {
      const top = highAlerts.sort((a, b) => (b.ai?.fit_score || 0) - (a.ai?.fit_score || 0))[0];
      notifyWindows(
        `🎯 发现 ${highAlerts.length} 条高匹配美元新单！`,
        `[${top.subreddit} | ${top.ai.fit_score}分] ${top.title.slice(0, 75)}`
      );
    }

    return { ok: true, candidatesFound: candidates.length, newAnalyzed, highAlerts: highAlerts.length };
  } finally {
    busy.patrol = false;
  }
}

export async function runInboxCycle() {
  if (busy.inbox) return { skipped: true, reason: "收件箱检查中" };
  busy.inbox = true;
  try {
    const redditRes = await fetchRedditInboxMessages();
    const fiverrMsgs = await fetchFiverrInboxMessages();
    state.redditChatUnread = redditRes.chatUnread || 0;

    const all = [...(redditRes.items || []), ...fiverrMsgs];
    let newMsgs = 0;
    const buyerAlerts = [];

    for (const msg of all) {
      if (state.inbox[msg.id]) continue;
      newMsgs++;
      try {
        const ai = await analyzeInboxMessage(msg);
        state.inbox[msg.id] = {
          ...msg,
          ai,
          analyzedAt: new Date().toISOString(),
        };
        if (ai.is_buyer_lead && ai.stage !== "SYSTEM_OR_SPAM") {
          buyerAlerts.push(state.inbox[msg.id]);
        }
      } catch (err) {
        console.error("[DeepSeek Inbox Error]", msg.id, err.message);
      }
    }

    state.lastInboxAt = new Date().toISOString();
    saveState(state);

    if (buyerAlerts.length > 0) {
      const top = buyerAlerts[0];
      notifyWindows(
        `💬 收到 ${buyerAlerts.length} 条买家新回复！`,
        `[${top.platform} | ${top.ai.stage}] ${top.from}: ${(top.ai.zh_summary || top.body).slice(0, 70)}`
      );
    } else if (state.redditChatUnread > 0) {
      notifyWindows(
        `💬 Reddit Chat 有 ${state.redditChatUnread} 条未读私信！`,
        "请打开巡检 Chrome 的 Reddit Chat 查看买家回复"
      );
    }

    return {
      ok: true,
      checked: all.length,
      newAnalyzed: newMsgs,
      buyerLeads: buyerAlerts.length,
      redditChatUnread: state.redditChatUnread,
    };
  } finally {
    busy.inbox = false;
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 25 * 1024 * 1024) {
        reject(new Error("Payload too large (>25MB)"));
      }
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

function updateEnvFile(updates) {
  const envPath = path.join(__dirname, ".env");
  let lines = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8").split(/\r?\n/) : [];
  for (const [k, v] of Object.entries(updates)) {
    const cleanVal = String(v ?? "").replace(/[\r\n]/g, "").trim();
    const idx = lines.findIndex((l) => l.trim().startsWith(`${k}=`));
    if (idx !== -1) lines[idx] = `${k}=${cleanVal}`;
    else lines.push(`${k}=${cleanVal}`);
  }
  fs.writeFileSync(envPath, lines.filter((l, i, arr) => i < arr.length - 1 || l !== "").join("\n") + "\n", "utf8");
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  try {
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      const html = fs.readFileSync(path.join(__dirname, "public", "index.html"), "utf8");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/state") {
      const curEnv = loadEnv();
      const jobs = Object.values(state.jobs).sort(
        (a, b) => (b.ai?.fit_score || 0) - (a.ai?.fit_score || 0)
      );
      const inbox = Object.values(state.inbox).sort(
        (a, b) => (b.createdUtc || 0) - (a.createdUtc || 0)
      );
      sendJson(res, 200, {
        busy,
        lastPatrolAt: state.lastPatrolAt,
        lastInboxAt: state.lastInboxAt,
        redditChatUnread: state.redditChatUnread,
        patrolIntervalMin: PATROL_MIN,
        inboxIntervalMin: INBOX_MIN,
        payout: {
          paypalEmail: curEnv.PAYPAL_EMAIL || "",
          paypalMeLink: curEnv.PAYPAL_ME_LINK || "",
        },
        jobs,
        inbox,
        deliveries: listDeliveryJobs(),
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/payout") {
      const body = await readJsonBody(req);
      updateEnvFile({
        PAYPAL_EMAIL: body.paypalEmail || "",
        PAYPAL_ME_LINK: body.paypalMeLink || "",
      });
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/patrol") {
      const result = await runPatrolCycle();
      sendJson(res, 200, result);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/inbox") {
      const result = await runInboxCycle();
      sendJson(res, 200, result);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/prefill") {
      const body = await readJsonBody(req);
      const result = await openAndPrefillInChrome(body.url, body.draftText || "");
      sendJson(res, 200, { ok: true, ...result });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/deliver") {
      if (busy.deliver) return sendJson(res, 429, { error: "已有交付任务在生成中，请稍候" });
      busy.deliver = true;
      try {
        const body = await readJsonBody(req);
        let inputFiles = [];
        if (body.useSample && fs.existsSync(SAMPLE_CSV_DIR)) {
          for (const fname of fs.readdirSync(SAMPLE_CSV_DIR)) {
            inputFiles.push({
              name: fname,
              buffer: fs.readFileSync(path.join(SAMPLE_CSV_DIR, fname)),
            });
          }
        } else if (Array.isArray(body.files)) {
          inputFiles = body.files.map((f) => ({
            name: f.name,
            buffer: Buffer.from(f.base64, "base64"),
          }));
        }
        const record = await buildDeliveryJob({
          title: body.title || "Client Automation Task",
          taskSpec: body.taskSpec || "",
          inputFiles,
        });
        sendJson(res, 200, { ok: true, record });
      } finally {
        busy.deliver = false;
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/open-folder") {
      const body = await readJsonBody(req);
      const deliveriesRoot = path.resolve(__dirname, "deliveries");
      const target = path.resolve(body.folderPath || deliveriesRoot);
      if (!target.startsWith(deliveriesRoot)) {
        return sendJson(res, 403, { error: "Invalid folder path" });
      }
      exec(`explorer.exe "${target}"`);
      sendJson(res, 200, { ok: true });
      return;
    }

    sendJson(res, 404, { error: "Not found" });
  } catch (err) {
    console.error("[API Error]", url.pathname, err.message);
    sendJson(res, 500, { error: err.message });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`\n=======================================================`);
  console.log(`  海外自由职业 95% 自动接单与交付控制台已启动!`);
  console.log(`  控制台地址: http://127.0.0.1:${PORT}`);
  console.log(`  自动盯收件箱: 每 ${INBOX_MIN} 分钟 | 自动抢单巡检: 每 ${PATROL_MIN} 分钟`);
  console.log(`=======================================================\n`);

  if (process.argv.includes("--open")) {
    exec(`start "" "http://127.0.0.1:${PORT}"`);
  }

  // Background schedulers
  setInterval(() => {
    runInboxCycle().catch((e) => console.error("[Auto Inbox Error]", e.message));
  }, INBOX_MIN * 60 * 1000);

  setInterval(() => {
    runPatrolCycle().catch((e) => console.error("[Auto Patrol Error]", e.message));
  }, PATROL_MIN * 60 * 1000);
});
