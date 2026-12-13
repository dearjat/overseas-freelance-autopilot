/**
 * DeepSeek API client (OpenAI-compatible, zero dependencies, Node.js v24+)
 * Loads credentials strictly from local .env file.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENV_PATH = path.resolve(__dirname, "..", ".env");

export function loadEnv() {
  const env = {};
  if (!fs.existsSync(ENV_PATH)) return env;
  const lines = fs.readFileSync(ENV_PATH, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    env[key] = val;
  }
  return env;
}

export async function callDeepSeek(messages, { jsonMode = false, temperature = 0.2, maxTokens = 2500 } = {}) {
  const env = loadEnv();
  const apiKey = process.env.DEEPSEEK_API_KEY || env.DEEPSEEK_API_KEY;
  const baseUrl = (process.env.DEEPSEEK_BASE_URL || env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/$/, "");
  const model = process.env.DEEPSEEK_MODEL || env.DEEPSEEK_MODEL || "deepseek-chat";

  if (!apiKey) {
    throw new Error("Missing DEEPSEEK_API_KEY in autopilot/.env");
  }

  const body = {
    model,
    messages,
    temperature,
    max_tokens: maxTokens,
  };
  if (jsonMode) {
    body.response_format = { type: "json_object" };
  }

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`DeepSeek API error (${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content || "";
  if (jsonMode) {
    try {
      return JSON.parse(content);
    } catch {
      const match = content.match(/\{[\s\S]*\}/);
      if (match) return JSON.parse(match[0]);
      throw new Error(`Failed to parse DeepSeek JSON: ${content.slice(0, 200)}`);
    }
  }
  return content;
}

/**
 * Reads a full Reddit buyer post (title + selftext) and determines if it fits
 * our standardized high-success scope (CSV/Excel cleaning, PDF-to-Excel, automated reports).
 */
export async function analyzeBuyerPost(post) {
  const system = `You are a sharp freelance automation strategist screening Reddit job posts for a solo Python freelancer (Alex Lin) who ONLY takes standardized, async text-only micro-gigs:
- Cleaning/merging messy Excel or CSV spreadsheets (pandas/openpyxl)
- Extracting PDF invoices, receipts, or tables into structured Excel/CSV (pdfplumber/pymupdf)
- Building automated weekly Excel reports with formulas/charts or simple local Python file-processing scripts

Reject or give low score (<40) to:
- Sellers advertising themselves ([For Hire] / [Offer])
- Full-time jobs, video/phone interviews, US-only restrictions, complex SaaS/mobile apps, design/video editing/social media marketing

CRITICAL: Carefully read the post body for any anti-bot instruction (e.g., "Include the word 'banana' in your DM", "Tell me your favorite color", "Comment first"). If found, extract it into antibot_keyword AND naturally weave it into dm_draft!

Return STRICT JSON with keys:
{
  "is_buyer_post": boolean,
  "is_standard_gig": boolean,
  "fit_score": number (0-100),
  "category": "excel_csv" | "pdf_extract" | "report_script" | "other",
  "budget": string,
  "zh_summary": string (1-2 concise Chinese sentences summarizing what the buyer wants and why it fits or doesn't),
  "antibot_keyword": string (empty string if none),
  "comment_draft": string (short natural 1-line public Reddit comment),
  "dm_draft": string (concise, warm, specific English DM referencing their exact need, including any antibot keyword, and offering a FREE 10-row or 1-page sample preview)
}`;

  const user = `Subreddit: ${post.subreddit}
Author: u/${post.author || "unknown"}
Title: ${post.title}
Body:
${(post.body || "(no body text)").slice(0, 3000)}`;

  return await callDeepSeek(
    [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    { jsonMode: true, temperature: 0.2, maxTokens: 1200 }
  );
}

export function getPayoutInstruction() {
  const env = loadEnv();
  const email = (process.env.PAYPAL_EMAIL || env.PAYPAL_EMAIL || "").trim();
  const me = (process.env.PAYPAL_ME_LINK || env.PAYPAL_ME_LINK || "").trim();
  if (email && me) {
    return `PayPal email: ${email} (or direct link: ${me}). Also happy to send a formal PayPal Invoice upon request.`;
  }
  if (email) {
    return `PayPal email: ${email} (or I can send a formal PayPal Invoice to your email).`;
  }
  if (me) {
    return `PayPal link: ${me} (or I can send a formal PayPal Invoice upon request).`;
  }
  return `PayPal (please insert your PayPal email [YOUR_PAYPAL_EMAIL] or offer to send a PayPal Invoice).`;
}

/**
 * Classifies an incoming buyer message (Reddit or Fiverr) and drafts the exact reply.
 */
export async function analyzeInboxMessage(msg) {
  const payout = getPayoutInstruction();
  const system = `You are the assistant for freelancer Alex Lin (Python automation for Excel/CSV cleaning, PDF-to-Excel extraction, and automated Excel reports).
Preferred payment method: ${payout}
Analyze an incoming message from Reddit or Fiverr and return STRICT JSON:
{
  "is_buyer_lead": boolean (false for Reddit mod/welcome/system notifications or spam),
  "stage": "INQUIRY" | "SAMPLE_SENT" | "ORDER_CONFIRMED" | "REVISION" | "PAYMENT_ASK" | "SYSTEM_OR_SPAM",
  "urgency": "HIGH" | "MEDIUM" | "LOW",
  "zh_summary": string (concise Chinese summary of what the buyer said and what to do next),
  "extracted_links": string[] (any Google Drive, Dropbox, GitHub, Pastebin, or file URLs mentioned),
  "delivery_spec": string (if the buyer described a concrete file/automation task, write a clean engineering spec; else empty string),
  "reply_draft": string (natural, concise, async-friendly English reply ready to send to the buyer; never agree to video calls; if SAMPLE_SENT, confirm you're running a quick preview; if PAYMENT_ASK or ORDER_CONFIRMED, include the exact preferred PayPal payment details above clearly)
}`;

  const user = `Platform: ${msg.platform}
From: ${msg.from}
Subject/Context: ${msg.subject || ""}
Message:
${(msg.body || "").slice(0, 3000)}`;

  return await callDeepSeek(
    [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    { jsonMode: true, temperature: 0.2, maxTokens: 1200 }
  );
}

/**
 * Generates a self-contained Python automation script, client README, and English handoff message.
 * Uses clean section delimiters (instead of JSON-escaping large Python scripts) for 100% reliability.
 */
export async function generateDeliverySolution({ taskSpec, inputFileSummaries, previousError = null }) {
  const payout = getPayoutInstruction();
  const system = `You are a senior Python automation engineer producing a concise, production-ready deliverable for a freelance client.
Environment available via local venv: Python 3.11+, pandas, openpyxl, pdfplumber, fpdf2, pillow, and Python standard library.
Freelancer's preferred payment method for Reddit/direct clients: ${payout}

Requirements for solve.py:
- Keep solve.py clean and concise (around 70-130 lines)
- Read input files from sys.argv[1] (default "./input") and write outputs to sys.argv[2] (default "./output") using pathlib.Path
- Style output Excel workbooks cleanly (navy header #1F4E78, bold white font, auto-fitted widths, freeze A2, proper currency/date formats, live SUM formulas)
- Print a clear processing summary to stdout
- Be 100% self-contained and defensive against messy encoding/whitespace/missing values

Output ONLY these 4 tagged blocks in exact order (no extra markdown fences around the tags):
<<<SOLVE_PY>>>
(complete runnable Python script)
<<<README_TXT>>>
(concise non-technical client instructions on what the script/output does and how to run it)
<<<DELIVERY_MESSAGE>>>
(warm, concise English delivery message explaining what was completed, key stats, and clearly including the PayPal payment method above so the buyer can pay smoothly once satisfied)
<<<ZH_REVIEW_NOTES>>>
(3 concise Chinese bullet points telling Alex what to verify in 10 seconds before sending)`;

  let user = `Client Requirement:\n${taskSpec}\n\nInput Files Available in ./input:\n${inputFileSummaries}`;
  if (previousError) {
    user += `\n\nPREVIOUS EXECUTION FAILED WITH THIS ERROR — FIX IT COMPLETELY:\n${previousError}`;
  }

  const raw = await callDeepSeek(
    [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    { jsonMode: false, temperature: 0.15, maxTokens: 6000 }
  );

  const extract = (tag, nextTag) => {
    const start = raw.indexOf(tag);
    if (start === -1) return "";
    const from = start + tag.length;
    const end = nextTag ? raw.indexOf(nextTag, from) : raw.length;
    let chunk = (end === -1 ? raw.slice(from) : raw.slice(from, end)).trim();
    chunk = chunk.replace(/^```[a-z]*\r?\n/i, "").replace(/\r?\n```$/i, "").trim();
    return chunk;
  };

  return {
    solve_py: extract("<<<SOLVE_PY>>>", "<<<README_TXT>>>"),
    readme_txt: extract("<<<README_TXT>>>", "<<<DELIVERY_MESSAGE>>>"),
    delivery_message: extract("<<<DELIVERY_MESSAGE>>>", "<<<ZH_REVIEW_NOTES>>>"),
    zh_review_notes: extract("<<<ZH_REVIEW_NOTES>>>", null),
  };
}
