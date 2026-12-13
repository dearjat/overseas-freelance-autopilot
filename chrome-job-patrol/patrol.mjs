/**
 * Local Chrome Job Patrol (Zero-Dependency, Node.js v24+)
 * Connects to your local Chrome via CDP (port 9222), scans target Reddit
 * subreddits for [Hiring]/[Task] gigs matching Python/Excel/CSV/PDF automation,
 * scores them for AI-deliverable async fit, and builds a clickable HTML dashboard
 * with one-click tailored DM & comment templates.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exec } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CDP_URL = "http://127.0.0.1:9222";
const SEEN_FILE = path.join(__dirname, "seen_jobs.json");
const REPORT_FILE = path.join(__dirname, "patrol-report.html");

const SUBREDDITS = [
  "forhire",
  "slavelabour",
  "freelance_forhire",
  "PythonJobs",
];

const GLOBAL_SEARCH_URLS = [
  {
    label: "Reddit全站-Python/Excel/PDF搜单",
    url: "https://www.reddit.com/search/?q=(%22%5Bhiring%5D%22+OR+%22%5Btask%5D%22)+(python+OR+excel+OR+csv+OR+pdf+OR+automation+OR+script+OR+scraping)&type=posts&sort=new&t=week",
  },
  {
    label: "Reddit全站-数据清洗/脚本搜单",
    url: "https://www.reddit.com/search/?q=(hiring+OR+looking+for+someone)+(excel+OR+csv+OR+pdf+OR+python+script+OR+automate)+(%24+OR+budget+OR+paid)&type=posts&sort=new&t=week",
  },
];

const POSITIVE_KEYWORDS = [
  { word: "python", weight: 25 },
  { word: "excel", weight: 22 },
  { word: "csv", weight: 22 },
  { word: "pdf", weight: 22 },
  { word: "spreadsheet", weight: 18 },
  { word: "google sheet", weight: 18 },
  { word: "automat", weight: 20 },
  { word: "script", weight: 18 },
  { word: "data clean", weight: 22 },
  { word: "scrape", weight: 15 },
  { word: "scraping", weight: 15 },
  { word: "invoice", weight: 18 },
  { word: "merge", weight: 15 },
  { word: "pandas", weight: 25 },
  { word: "report", weight: 12 },
  { word: "convert", weight: 12 },
  { word: "batch", weight: 12 },
  { word: "rename", weight: 12 },
  { word: "macro", weight: 12 },
  { word: "bot", weight: 12 },
  { word: "data entry", weight: 10 },
];

const NEGATIVE_KEYWORDS = [
  { word: "video call", weight: -25 },
  { word: "phone call", weight: -20 },
  { word: "interview", weight: -15 },
  { word: "us only", weight: -40 },
  { word: "usa only", weight: -40 },
  { word: "on-site", weight: -50 },
  { word: "full-time", weight: -15 },
  { word: "voice", weight: -15 },
];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function loadSeen() {
  try {
    return JSON.parse(fs.readFileSync(SEEN_FILE, "utf8"));
  } catch {
    return {};
  }
}

function saveSeen(seen) {
  fs.writeFileSync(SEEN_FILE, JSON.stringify(seen, null, 2), "utf8");
}

function extractBudget(text) {
  const m = text.match(/(\$\s?\d[\d,]*(?:\s?[-–]\s?\$?\d[\d,]*)?(?:\s?\/\s?hr)?|£\s?\d[\d,]*|€\s?\d[\d,]*|\d+\s?USD)/i);
  return m ? m[0].trim() : "Budget not stated";
}

function scoreJob(title) {
  const lower = title.toLowerCase();
  let score = 20; // Base score for being a buyer post
  const matched = [];

  for (const kw of POSITIVE_KEYWORDS) {
    if (lower.includes(kw.word)) {
      score += kw.weight;
      matched.push(kw.word);
    }
  }
  for (const kw of NEGATIVE_KEYWORDS) {
    if (lower.includes(kw.word)) {
      score += kw.weight;
    }
  }

  const budget = extractBudget(title);
  if (budget !== "Budget not stated") score += 10;

  return {
    score: Math.max(0, Math.min(100, score)),
    matched: [...new Set(matched)],
    budget,
  };
}

function buildTailoredDM(job) {
  const lower = job.title.toLowerCase();
  if (lower.includes("pdf") || lower.includes("invoice")) {
    return `Hi! I saw your post: "${job.title}".\n\nI specialize in Python PDF-to-Excel/CSV extraction (pdfplumber / openpyxl) and can turn your documents into a clean, structured spreadsheet with totals and validation checks.\n\nIf you send over 1 sanitized sample PDF, I'll extract it for free as a quick preview so you can verify accuracy before committing. Happy to handle everything via async text with a 24-48h turnaround!`;
  }
  if (lower.includes("excel") || lower.includes("csv") || lower.includes("sheet") || lower.includes("data")) {
    return `Hi! I saw your post: "${job.title}".\n\nI specialize in Python/pandas spreadsheet cleaning, merging, and automation. I can deliver both the cleaned output and a reusable script if needed.\n\nSend me 10 sample rows and I'll send back a cleaned preview for free so you can check the exact format first. Fast turnaround (24h) and pure async text communication!`;
  }
  return `Hi! I saw your post: "${job.title}".\n\nI build clean, reliable Python automation scripts with clear step-by-step run instructions (even for non-technical users).\n\nFeel free to share a quick sample input/output and I can send a small proof-of-concept preview first. Happy to work within your budget via async text!`;
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    if (this.ws) this.ws.close();
  }
}

async function getOrCreatePatrolTab() {
  let targets;
  try {
    const res = await fetch(`${CDP_URL}/json/list`);
    targets = await res.json();
  } catch {
    throw new Error(
      "无法连接到本地 Chrome 调试端口 (127.0.0.1:9222)。请先双击运行 start-patrol-chrome.bat 启动巡检专用 Chrome！"
    );
  }

  const redditTarget = targets.find(
    (t) => t.type === "page" && t.url && t.url.includes("reddit.com")
  );
  if (redditTarget) return redditTarget;

  const pageTarget = targets.find(
    (t) => t.type === "page" && t.url && !t.url.startsWith("devtools://") && !t.url.includes("fiverr.com")
  );
  if (pageTarget) return pageTarget;

  const newRes = await fetch(`${CDP_URL}/json/new?https://www.reddit.com`, { method: "PUT" });
  return await newRes.json();
}

async function scrapeSubredditViaChrome(cdp, sub) {
  const url = `https://www.reddit.com/r/${sub}/new/`;
  console.log(`[Patrol] Navigating Chrome to ${url} ...`);
  await cdp.send("Page.navigate", { url });
  await sleep(4000);

  const evalRes = await cdp.send("Runtime.evaluate", {
    returnByValue: true,
    expression: `(() => {
      const bodyText = (document.body?.innerText || '').slice(0, 600);
      const blocked = /blocked by network security|whoa there, pardner|prove your humanity|log in to continue/i.test(bodyText);

      // 1) Modern Reddit (www.reddit.com) shreddit-post elements
      const shredditPosts = Array.from(document.querySelectorAll('shreddit-post'));
      if (shredditPosts.length > 0) {
        return {
          blocked,
          posts: shredditPosts.slice(0, 25).map(el => {
            const permalink = el.getAttribute('permalink') || '';
            return {
              id: el.getAttribute('id') || permalink,
              title: (el.getAttribute('post-title') || el.querySelector('a[slot="title"]')?.textContent || '').trim(),
              url: permalink ? ('https://www.reddit.com' + permalink) : location.href,
              time: el.getAttribute('created-timestamp') || '',
              author: el.getAttribute('author') || ''
            };
          })
        };
      }

      // 2) Old Reddit (old.reddit.com) div.thing.link elements
      const things = Array.from(document.querySelectorAll('div.thing.link'));
      return {
        blocked,
        posts: things.slice(0, 25).map(el => {
          const a = el.querySelector('a.title');
          const timeEl = el.querySelector('time');
          const authorEl = el.querySelector('a.author');
          const permalink = el.getAttribute('data-permalink') || '';
          return {
            id: el.getAttribute('data-fullname') || permalink,
            title: a ? a.textContent.trim() : '',
            url: permalink ? ('https://www.reddit.com' + permalink) : (a ? a.href : ''),
            time: timeEl ? timeEl.getAttribute('title') || timeEl.textContent.trim() : '',
            author: authorEl ? authorEl.textContent.trim() : ''
          };
        })
      };
    })()`,
  });

  const payload = evalRes?.result?.value || { blocked: false, posts: [] };
  if (payload.blocked && payload.posts.length === 0) {
    console.log(`[Patrol] ⚠️ r/${sub} 触发了 Reddit 未登录/网络安全提示，请先在巡检 Chrome 窗口登录 Reddit 账号后再运行！`);
  }

  const posts = payload.posts || [];
  // Filter to buyer posts only ([Hiring] or [Task], excluding [For Hire] / [Offer])
  return posts
    .filter((p) => {
      const t = p.title.toLowerCase();
      const isBuyer = t.includes("[hiring]") || t.includes("[task]") || t.includes("hiring");
      const isSeller = t.includes("[for hire]") || t.includes("[offer]");
      return p.title && isBuyer && !isSeller;
    })
    .map((p) => {
      const scored = scoreJob(p.title);
      return {
        ...p,
        subreddit: `r/${sub}`,
        ...scored,
        dmTemplate: buildTailoredDM(p),
      };
    });
}

async function scrapeGlobalSearchViaChrome(cdp, searchCfg) {
  console.log(`[Patrol] Searching Chrome: ${searchCfg.label} ...`);
  await cdp.send("Page.navigate", { url: searchCfg.url });
  await sleep(4500);

  const evalRes = await cdp.send("Runtime.evaluate", {
    returnByValue: true,
    expression: `(() => {
      const results = [];
      // Modern Reddit search results: links to /r/.../comments/...
      const links = Array.from(document.querySelectorAll('a[data-testid="post-title"], a[href*="/comments/"]'));
      const seenHref = new Set();
      for (const a of links) {
        const href = a.href || '';
        if (!href.includes('/comments/') || seenHref.has(href)) continue;
        const title = (a.innerText || a.getAttribute('aria-label') || '').trim();
        if (!title || title.length < 15) continue;
        seenHref.add(href);
        const subMatch = href.match(/\\/r\\/([^\\/]+)\\//i);
        const idMatch = href.match(/\\/comments\\/([^\\/]+)\\//i);
        results.push({
          id: idMatch ? ('t3_' + idMatch[1]) : href,
          title,
          url: href,
          subreddit: subMatch ? ('r/' + subMatch[1]) : 'Reddit',
          time: 'past 7d',
          author: ''
        });
        if (results.length >= 25) break;
      }
      return results;
    })()`,
  });

  const posts = evalRes?.result?.value || [];
  return posts
    .filter((p) => {
      const t = p.title.toLowerCase();
      const isSeller = t.includes("[for hire]") || t.includes("[offer]") || t.startsWith("for hire");
      const hasIntent = t.includes("[hiring]") || t.includes("[task]") || /hiring|looking for|need someone|will pay|budget|\$\d/i.test(t);
      return p.title && hasIntent && !isSeller;
    })
    .map((p) => {
      const scored = scoreJob(p.title);
      return {
        ...p,
        ...scored,
        dmTemplate: buildTailoredDM(p),
      };
    });
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function generateHtmlReport(jobs, runTime) {
  const cards = jobs
    .map((j, idx) => {
      const badgeColor = j.score >= 55 ? "#16a34a" : j.score >= 35 ? "#d97706" : "#64748b";
      const newBadge = j.isNew ? `<span class="badge new">NEW</span>` : "";
      const tags = j.matched.map((k) => `<span class="tag">${escapeHtml(k)}</span>`).join("");
      const commentText = "Sent you a DM with a quick approach and a free sample preview offer!";
      return `
      <div class="card">
        <div class="card-head">
          <div>
            <span class="badge" style="background:${badgeColor}">匹配度 ${j.score}</span>
            <span class="badge sub">${escapeHtml(j.subreddit)}</span>
            <span class="badge budget">${escapeHtml(j.budget)}</span>
            ${newBadge}
          </div>
          <span class="time">${escapeHtml(j.time || "recent")}</span>
        </div>
        <h3><a href="${escapeHtml(j.url)}" target="_blank">${escapeHtml(j.title)}</a></h3>
        <div class="tags">${tags || '<span class="tag">general hiring</span>'}</div>
        <div class="actions">
          <a class="btn primary" href="${escapeHtml(j.url)}" target="_blank">在 Chrome 打开原帖</a>
          <button class="btn" onclick="copyText('comment-${idx}', this)">复制先发评论</button>
          <button class="btn accent" onclick="copyText('dm-${idx}', this)">复制定制英文私信</button>
        </div>
        <textarea id="comment-${idx}" class="hidden">${escapeHtml(commentText)}</textarea>
        <textarea id="dm-${idx}" class="hidden">${escapeHtml(j.dmTemplate)}</textarea>
      </div>`;
    })
    .join("\n");

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<title>海外 0 成本接单巡检看板</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #0f172a; color: #e2e8f0; margin: 0; padding: 24px; }
  .wrap { max-width: 960px; margin: 0 auto; }
  h1 { margin: 0 0 6px; font-size: 24px; }
  .meta { color: #94a3b8; margin-bottom: 20px; font-size: 14px; }
  .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 16px; margin-bottom: 14px; }
  .card-head { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
  .badge { display: inline-block; padding: 3px 8px; border-radius: 6px; font-size: 12px; font-weight: 600; color: #fff; margin-right: 6px; }
  .badge.sub { background: #334155; }
  .badge.budget { background: #0284c7; }
  .badge.new { background: #dc2626; }
  .time { font-size: 12px; color: #94a3b8; }
  h3 { margin: 6px 0 10px; font-size: 16px; line-height: 1.4; }
  h3 a { color: #f8fafc; text-decoration: none; }
  h3 a:hover { text-decoration: underline; color: #38bdf8; }
  .tags { margin-bottom: 12px; }
  .tag { display: inline-block; background: #0f172a; color: #38bdf8; border: 1px solid #1e3a5f; padding: 2px 7px; border-radius: 999px; font-size: 12px; margin-right: 6px; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; }
  .btn { cursor: pointer; border: 1px solid #475569; background: #334155; color: #fff; padding: 7px 12px; border-radius: 8px; font-size: 13px; text-decoration: none; }
  .btn:hover { background: #475569; }
  .btn.primary { background: #2563eb; border-color: #2563eb; }
  .btn.accent { background: #059669; border-color: #059669; }
  .hidden { position: absolute; left: -9999px; }
  .empty { text-align: center; padding: 48px; background: #1e293b; border-radius: 12px; color: #94a3b8; }
</style>
</head>
<body>
<div class="wrap">
  <h1>海外 0 成本接单巡检看板（Python / Excel / PDF 自动化）</h1>
  <div class="meta">最近巡检时间：${escapeHtml(runTime)} ｜ 共发现 ${jobs.length} 条买家发单（按 AI 可交付匹配度降序）</div>
  ${cards || '<div class="empty">本次未抓到符合条件的买家发单（请确认已在巡检 Chrome 中正常打开 Reddit 且代理畅通）。</div>'}
</div>
<script>
  function copyText(id, btn) {
    const el = document.getElementById(id);
    navigator.clipboard.writeText(el.value).then(() => {
      const old = btn.textContent;
      btn.textContent = "已复制!";
      setTimeout(() => btn.textContent = old, 1500);
    });
  }
</script>
</body>
</html>`;

  fs.writeFileSync(REPORT_FILE, html, "utf8");
}

function sendWindowsNotification(title, message) {
  const safeTitle = String(title).replace(/'/g, "''");
  const safeMsg = String(message).replace(/'/g, "''");
  const ps = `Add-Type -AssemblyName System.Windows.Forms; $n = New-Object System.Windows.Forms.NotifyIcon; $n.Icon = [System.Drawing.SystemIcons]::Information; $n.BalloonTipTitle = '${safeTitle}'; $n.BalloonTipText = '${safeMsg}'; $n.Visible = $true; $n.ShowBalloonTip(8000); Start-Sleep -Seconds 9; $n.Dispose()`;
  exec(`powershell -NoProfile -WindowStyle Hidden -Command "${ps.replace(/"/g, '\\"')}"`);
}

async function runOnce(openReport = true) {
  const target = await getOrCreatePatrolTab();
  const cdp = new CDPClient(target.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send("Page.enable");

  const seen = loadSeen();
  const allJobs = [];
  const batchIds = new Set();

  try {
    for (const searchCfg of GLOBAL_SEARCH_URLS) {
      const jobs = await scrapeGlobalSearchViaChrome(cdp, searchCfg);
      for (const j of jobs) {
        if (batchIds.has(j.id)) continue;
        batchIds.add(j.id);
        j.isNew = !seen[j.id];
        seen[j.id] = { title: j.title, firstSeen: new Date().toISOString() };
        allJobs.push(j);
      }
    }
    for (const sub of SUBREDDITS) {
      const jobs = await scrapeSubredditViaChrome(cdp, sub);
      for (const j of jobs) {
        if (batchIds.has(j.id)) continue;
        batchIds.add(j.id);
        j.isNew = !seen[j.id];
        seen[j.id] = { title: j.title, firstSeen: new Date().toISOString() };
        allJobs.push(j);
      }
    }
  } finally {
    cdp.close();
  }

  allJobs.sort((a, b) => b.score - a.score);
  saveSeen(seen);

  const nowStr = new Date().toLocaleString("zh-CN", { hour12: false });
  generateHtmlReport(allJobs, nowStr);

  const highScoreNew = allJobs.filter((j) => j.isNew && j.score >= 45);
  console.log(`\n[Patrol] Done at ${nowStr}. Found ${allJobs.length} buyer posts (${highScoreNew.length} NEW high-match).`);
  console.log(`[Patrol] Dashboard saved to: ${REPORT_FILE}`);

  if (highScoreNew.length > 0) {
    const top = highScoreNew[0];
    sendWindowsNotification(
      `发现 ${highScoreNew.length} 条高匹配美元新单！`,
      `[${top.subreddit}] (匹配${top.score}) ${top.title.slice(0, 70)}`
    );
  }

  if (openReport || highScoreNew.length > 0) {
    exec(`start "" "${REPORT_FILE}"`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const watchIdx = args.indexOf("--watch");

  if (watchIdx !== -1) {
    const minutes = Math.max(5, Number(args[watchIdx + 1]) || 15);
    console.log(`[Patrol] Watch mode enabled: scanning every ${minutes} minutes via local Chrome...`);
    let first = true;
    while (true) {
      try {
        await runOnce(first);
        first = false;
      } catch (err) {
        console.error("[Patrol Error]", err.message);
      }
      await sleep(minutes * 60 * 1000);
    }
  } else {
    await runOnce(true);
  }
}

main().catch((err) => {
  console.error("\n[Patrol Error]", err.message);
  process.exit(1);
});
