/**
 * Local Chrome CDP Controller (Zero dependencies, Node.js v24+)
 * - Reads full Reddit buyer posts via DOM navigation in logged-in Chrome (avoids .json 403)
 * - Monitors Reddit Inbox (/message/inbox.json - verified HTTP 200) + Chat badge + Fiverr Inbox
 * - Opens a post/conversation in Chrome and pre-fills the AI draft for 10-second human approval
 */

import { loadEnv } from "./deepseek.mjs";

const env = loadEnv();
const CDP_URL = (process.env.CHROME_CDP_URL || env.CHROME_CDP_URL || "http://127.0.0.1:9222").replace(/\/$/, "");

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export class CDPClient {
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

  async evalAsync(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || "Eval error");
    }
    return res?.result?.value;
  }

  close() {
    if (this.ws) this.ws.close();
  }
}

export async function listChromeTabs() {
  try {
    const res = await fetch(`${CDP_URL}/json/list`);
    return (await res.json()).filter((t) => t.type === "page");
  } catch {
    throw new Error("未检测到巡检专用 Chrome（端口 9222）。请先双击启动 start-patrol-chrome.bat！");
  }
}

async function getOrOpenTab(matchFn, fallbackUrl) {
  const tabs = await listChromeTabs();
  const found = tabs.find(matchFn);
  if (found) return found;
  const res = await fetch(`${CDP_URL}/json/new?${encodeURIComponent(fallbackUrl)}`, { method: "PUT" });
  const created = await res.json();
  await sleep(3500);
  return created;
}

const REDDIT_FEEDS = [
  {
    kind: "search",
    label: "全站搜单-Python/Excel/PDF",
    url: "https://www.reddit.com/search/?q=(%22%5Bhiring%5D%22+OR+%22%5Btask%5D%22)+(python+OR+excel+OR+csv+OR+pdf+OR+automation+OR+script)&type=posts&sort=new&t=week",
  },
  {
    kind: "search",
    label: "全站搜单-数据整理/自动化",
    url: "https://www.reddit.com/search/?q=(hiring+OR+looking+for+someone)+(excel+OR+csv+OR+pdf+OR+python+script+OR+automate)+(%24+OR+budget+OR+paid)&type=posts&sort=new&t=week",
  },
  { kind: "sub", label: "r/forhire", url: "https://www.reddit.com/r/forhire/new/" },
  { kind: "sub", label: "r/slavelabour", url: "https://www.reddit.com/r/slavelabour/new/" },
  { kind: "sub", label: "r/freelance_forhire", url: "https://www.reddit.com/r/freelance_forhire/new/" },
  { kind: "sub", label: "r/PythonJobs", url: "https://www.reddit.com/r/PythonJobs/new/" },
];

/**
 * Navigates the logged-in Reddit tab across global searches & target subreddits,
 * collects buyer posts, and opens top candidates to read their FULL post body.
 */
export async function fetchRedditBuyerCandidates({ maxFullBodyReads = 6, seenIds = new Set() } = {}) {
  const tab = await getOrOpenTab(
    (t) => t.url && t.url.includes("reddit.com"),
    "https://www.reddit.com/"
  );
  const cdp = new CDPClient(tab.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send("Page.enable");

  const collected = [];
  const batchIds = new Set();

  try {
    for (const feed of REDDIT_FEEDS) {
      await cdp.send("Page.navigate", { url: feed.url });
      await sleep(3800);

      const items = await cdp.evalAsync(`(() => {
        const out = [];
        const seenHref = new Set();

        // 1) Modern subreddit shreddit-post
        const shreddit = Array.from(document.querySelectorAll('shreddit-post'));
        for (const el of shreddit.slice(0, 25)) {
          const permalink = el.getAttribute('permalink') || '';
          const url = permalink ? ('https://www.reddit.com' + permalink) : '';
          if (!url || seenHref.has(url)) continue;
          seenHref.add(url);
          const idMatch = url.match(/\\/comments\\/([^\\/]+)\\//i);
          out.push({
            id: idMatch ? ('t3_' + idMatch[1]) : (el.getAttribute('id') || url),
            title: (el.getAttribute('post-title') || el.querySelector('a[slot="title"]')?.innerText || '').trim(),
            url,
            subreddit: 'r/' + (el.getAttribute('subreddit-name') || (url.match(/\\/r\\/([^\\/]+)\\//i)?.[1] || 'reddit')),
            author: el.getAttribute('author') || '',
            time: el.getAttribute('created-timestamp') || 'recent',
            body: (el.querySelector('[slot="text-body"]')?.innerText || '').trim().slice(0, 2500)
          });
        }

        // 2) Search results fallback links
        if (out.length === 0) {
          const links = Array.from(document.querySelectorAll('a[data-testid="post-title"], a[href*="/comments/"]'));
          for (const a of links) {
            const href = a.href || '';
            if (!href.includes('/comments/') || seenHref.has(href)) continue;
            const title = (a.innerText || a.getAttribute('aria-label') || '').trim();
            if (!title || title.length < 15) continue;
            seenHref.add(href);
            const subMatch = href.match(/\\/r\\/([^\\/]+)\\//i);
            const idMatch = href.match(/\\/comments\\/([^\\/]+)\\//i);
            out.push({
              id: idMatch ? ('t3_' + idMatch[1]) : href,
              title,
              url: href,
              subreddit: subMatch ? ('r/' + subMatch[1]) : 'Reddit',
              author: '',
              time: 'past 7d',
              body: ''
            });
            if (out.length >= 25) break;
          }
        }
        return out;
      })()`);

      for (const p of items || []) {
        if (!p.title || batchIds.has(p.id)) continue;
        const tl = p.title.toLowerCase();
        const isSeller = tl.includes("[for hire]") || tl.includes("[offer]") || tl.startsWith("for hire");
        if (isSeller) continue;
        const isBuyer = tl.includes("[hiring]") || tl.includes("[task]") || /hiring|looking for|need someone|will pay|budget|\$\d/i.test(p.title);
        if (!isBuyer) continue;
        batchIds.add(p.id);
        collected.push(p);
      }
    }

    // Prioritize unseen & tech/data-related posts for FULL BODY reading
    const techRe = /python|excel|csv|pdf|spreadsheet|google sheet|automat|script|data|invoice|merge|report|scrape|bot|tool|convert/i;
    collected.sort((a, b) => {
      const aScore = (seenIds.has(a.id) ? 0 : 10) + (techRe.test(a.title) ? 20 : 0);
      const bScore = (seenIds.has(b.id) ? 0 : 10) + (techRe.test(b.title) ? 20 : 0);
      return bScore - aScore;
    });

    let fullReads = 0;
    for (const post of collected) {
      if (fullReads >= maxFullBodyReads) break;
      if (post.body && post.body.length > 80) continue;
      if (seenIds.has(post.id)) continue;
      fullReads++;
      try {
        await cdp.send("Page.navigate", { url: post.url });
        await sleep(3200);
        const detail = await cdp.evalAsync(`(() => {
          const sp = document.querySelector('shreddit-post');
          const bodyEl = document.querySelector('[slot="text-body"], [data-test-id="post-content"], .usertext-body');
          return {
            author: sp?.getAttribute('author') || '',
            time: sp?.getAttribute('created-timestamp') || '',
            body: (bodyEl?.innerText || '').trim().slice(0, 3500)
          };
        })()`);
        if (detail?.body) post.body = detail.body;
        if (detail?.author) post.author = detail.author;
        if (detail?.time) post.time = detail.time;
      } catch {}
    }

    return collected;
  } finally {
    cdp.close();
  }
}

/**
 * Monitors Reddit Inbox (/message/inbox.json - verified HTTP 200) + Chat unread indicator.
 */
export async function fetchRedditInboxMessages() {
  const tab = await getOrOpenTab(
    (t) => t.url && t.url.includes("reddit.com"),
    "https://www.reddit.com/"
  );
  const cdp = new CDPClient(tab.webSocketDebuggerUrl);
  await cdp.connect();

  try {
    const res = await cdp.evalAsync(`(async () => {
      const items = [];
      let chatUnread = 0;
      try {
        const r = await fetch('/message/inbox.json?limit=15', { credentials: 'include' });
        if (r.ok) {
          const json = await r.json();
          for (const ch of (json?.data?.children || [])) {
            const d = ch?.data;
            if (!d) continue;
            items.push({
              id: 'reddit_' + (d.name || d.id),
              platform: 'Reddit',
              from: d.author || 'reddit_system',
              subject: d.subject || '',
              body: d.body || '',
              isUnread: !!d.new,
              createdUtc: d.created_utc || 0,
              url: d.context ? ('https://www.reddit.com' + d.context) : 'https://www.reddit.com/message/inbox/'
            });
          }
        }
        // Check header chat badge text if visible
        const chatBadge = document.querySelector('a[href*="/chat"] [class*="badge"], faceplate-number[number]');
        if (chatBadge) {
          const num = parseInt(chatBadge.textContent || chatBadge.getAttribute('number') || '0', 10);
          if (!Number.isNaN(num)) chatUnread = num;
        }
      } catch {}
      return { items, chatUnread };
    })()`);
    return res || { items: [], chatUnread: 0 };
  } finally {
    cdp.close();
  }
}

/**
 * Monitors Fiverr Inbox if a logged-in Fiverr tab exists in patrol Chrome.
 */
export async function fetchFiverrInboxMessages() {
  const tabs = await listChromeTabs();
  const fiverrTab = tabs.find(
    (t) => t.url && t.url.includes("fiverr.com") && !t.url.includes("help.fiverr")
  );
  if (!fiverrTab) return [];

  const cdp = new CDPClient(fiverrTab.webSocketDebuggerUrl);
  await cdp.connect();
  try {
    const res = await cdp.evalAsync(`(async () => {
      try {
        const r = await fetch('/inbox/contacts?limit=10', {
          credentials: 'include',
          headers: { 'Accept': 'application/json' }
        });
        if (!r.ok) return [];
        const data = await r.json();
        const list = Array.isArray(data) ? data : (data?.contacts || data?.conversations || []);
        return list.slice(0, 10).map((c, idx) => ({
          id: 'fiverr_' + (c.id || c.username || idx),
          platform: 'Fiverr',
          from: c.username || c.displayName || 'fiverr_buyer',
          subject: 'Fiverr Inbox',
          body: c.lastMessage?.body || c.recentMessage || '',
          isUnread: !!(c.unreadCount > 0 || c.unread),
          createdUtc: Math.floor((c.lastMessageDate || Date.now()) / 1000),
          url: c.username ? ('https://www.fiverr.com/inbox/' + c.username) : 'https://www.fiverr.com/inbox'
        }));
      } catch {
        return [];
      }
    })()`);
    return Array.isArray(res) ? res : [];
  } finally {
    cdp.close();
  }
}

/**
 * Opens a target URL in a new Chrome tab, brings it to front, and attempts to pre-fill
 * the comment/message box with the AI-generated draft (NEVER auto-clicks Send!).
 */
export async function openAndPrefillInChrome(targetUrl, draftText) {
  const res = await fetch(`${CDP_URL}/json/new?${encodeURIComponent(targetUrl)}`, { method: "PUT" });
  const tab = await res.json();
  const cdp = new CDPClient(tab.webSocketDebuggerUrl);
  await cdp.connect();
  try {
    await cdp.send("Page.bringToFront");
    await sleep(4000);
    if (!draftText) return { opened: true, prefilled: false };

    const filled = await cdp.evalAsync(`(() => {
      const text = ${JSON.stringify(draftText)};
      const trigger = document.querySelector('faceplate-textarea-input, shreddit-composer, button[aria-label*="comment" i]');
      if (trigger) trigger.click();
      const box = document.querySelector('textarea:not([disabled]), div[contenteditable="true"][role="textbox"]');
      if (!box) return { prefilled: false, reason: '请按 Ctrl+V 直接粘贴（已同步复制到剪贴板）' };
      box.scrollIntoView({ block: 'center' });
      box.focus();
      if (box.tagName === 'TEXTAREA') {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        setter.call(box, text);
        box.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        box.innerText = text;
        box.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return { prefilled: true };
    })()`);
    return { opened: true, ...filled };
  } finally {
    cdp.close();
  }
}
