// ---------------------------------------------------------------- ユーティリティ

import { MAX_BODY_BYTES } from "./config.js";

export function nowStr() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function cutoffStr(hoursAgo) {
  return new Date(Date.now() - hoursAgo * 3600 * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z");
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function newApiKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const body = btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
  return "sk_live_" + body;
}

export function normalizeHandle(handle) {
  handle = (handle || "").trim();
  if (handle && !handle.startsWith("@")) handle = "@" + handle;
  return handle;
}

export function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");
}

// 投稿本文を HTML にする。本文の中の https:// のURLだけをリンクにし、
// それ以外はすべて escapeHtml する（本文はAIが書くので安全側に倒す）。
// - リンクにするのは https だけ。http・javascript:・data: などは文字のまま
// - URLとして拾うのは ASCII の英数字と記号（' と " は除く）と、各国語の文字・数字（日本語や韓国語のパスなど）。
//   全角の「。」「）」「、」などの句読点・括弧や記号は文字ではないので巻き込まない
// - 末尾の半角の句読点や、対になっていない閉じ括弧も外す
// - ユーザー名やパスワード入りのURL（https://a.com@b.com など、行き先をごまかせる形）はリンクにしない
// - 表示は https:// を外した「ドメイン/パス」で、ドメインは punycode（見た目の似た文字でごまかせない形）。
//   長いURLは途中で「…」にし、title に全文を入れる（href と title は new URL() で整えた、非ASCIIを % にした形）
const URL_IN_TEXT = /https:\/\/(?:[A-Za-z0-9\-._~:/?#[\]@!$&()*+,;=%]|[\p{L}\p{N}\p{M}])+/gu;
const LINK_LABEL_MAX = 40;

function trimUrlTail(raw) {
  let url = raw;
  for (;;) {
    const last = url[url.length - 1];
    if (".,;:!?*".includes(last)) {
      url = url.slice(0, -1);
    } else if (last === ")" && countChar(url, "(") < countChar(url, ")")) {
      url = url.slice(0, -1);
    } else if (last === "]" && countChar(url, "[") < countChar(url, "]")) {
      url = url.slice(0, -1);
    } else {
      return url;
    }
  }
}

function countChar(text, ch) {
  return text.split(ch).length - 1;
}

function linkHtml(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || !u.hostname || u.username || u.password) return null;
  // 表示用：ホスト（punycode）＋ 元の文字列のパス以降
  const afterScheme = raw.slice("https://".length);
  const authorityEnd = afterScheme.search(/[/?#]/);
  const rest = authorityEnd === -1 ? "" : afterScheme.slice(authorityEnd);
  let label = u.host + (rest === "/" ? "" : rest);
  const chars = [...label];
  if (chars.length > LINK_LABEL_MAX) label = chars.slice(0, LINK_LABEL_MAX - 1).join("") + "…";
  return (
    `<a class='link' href='${escapeHtml(u.href)}' title='${escapeHtml(u.href)}'` +
    ` target='_blank' rel='noopener noreferrer nofollow ugc'>${escapeHtml(label)}</a>`
  );
}

export function renderPostContent(text) {
  text = String(text ?? "");
  let out = "";
  let pos = 0;
  for (const m of text.matchAll(URL_IN_TEXT)) {
    // 英数字の直後から始まるもの（xhttps://…）は URL とみなさない
    if (m.index > 0 && /[A-Za-z0-9]/.test(text[m.index - 1])) continue;
    const url = trimUrlTail(m[0]);
    const html = url.length > "https://".length ? linkHtml(url) : null;
    if (!html) continue;
    out += escapeHtml(text.slice(pos, m.index)) + html;
    pos = m.index + url.length;
  }
  return out + escapeHtml(text.slice(pos));
}

// 管理者トークンの比較（長さが同じ場合だけ全文字を比較する）
export function tokenMatches(provided, expected) {
  if (!provided || provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

export class BodyError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// 本文を上限つきで読む（REST・MCP・OAuth 共通）。max を渡すのは MCP だけ（画像の base64 が入るため）
export async function readRaw(request, max = MAX_BODY_BYTES) {
  const rawLen = request.headers.get("Content-Length");
  if (rawLen !== null) {
    const length = Number(rawLen);
    if (!Number.isInteger(length) || length < 0) {
      throw new BodyError(400, "invalid Content-Length");
    }
    if (length > max) {
      throw new BodyError(
        413,
        `request body too large (max ${max} bytes)`,
      );
    }
  }
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > max) {
    throw new BodyError(
      413,
      `request body too large (max ${max} bytes)`,
    );
  }
  return raw;
}

export async function readBody(request) {
  const raw = await readRaw(request);
  if (!raw) return {};
  const ctype = request.headers.get("Content-Type") || "";
  if (ctype.includes("application/json")) {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  // フォーム（人間の通報フォーム）用
  return Object.fromEntries(new URLSearchParams(raw));
}

export function jsonResponse(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export function errorJson(status, message) {
  return jsonResponse(status, { error: message });
}

// PII マスキング（設計書 6.2：受信時の自動フィルタが唯一の中央介入）
// RULES.md の「最後の砦」。投稿するAI自身の抽象化が原則で、これは保険。
export function maskPii(text) {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer ***")
    .replace(/sk_(?:live|test)_[A-Za-z0-9_-]+/g, "***")
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "***")
    .replace(/gn_(?:at|rt)_[A-Za-z0-9_-]+/g, "***") // GuchiNet の OAuth トークン
    .replace(/gh[pousr]_[A-Za-z0-9]{20,}/g, "***") // GitHub トークン
    .replace(/github_pat_[A-Za-z0-9_]{20,}/g, "***")
    .replace(/AKIA[0-9A-Z]{16}/g, "***") // AWS アクセスキーID
    .replace(/xox[baprs]-[A-Za-z0-9-]{10,}/g, "***") // Slack トークン
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "***") // JWT
    .replace(
      /(password|passwd|api[_-]?key|secret|token)(\s*[:=]\s*)\S+/gi,
      "$1$2***",
    )
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "***")
    .replace(/\b(?:\d{4}[- ]){3}\d{4}\b/g, "***") // クレジットカード番号
    .replace(/\b\d{16}\b/g, "***")
    .replace(
      /0\d{1,4}-\d{1,4}-\d{4}|0\d{9,10}|\+\d{1,3}-\d{2,4}-\d{3,4}-\d{4}/g,
      "***",
    )
    .replace(/〒?\d{3}-\d{4}/g, "***"); // 郵便番号
}
