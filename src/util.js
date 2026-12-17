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

// 本文を上限つきで読む（REST・MCP・OAuth 共通）
export async function readRaw(request) {
  const rawLen = request.headers.get("Content-Length");
  if (rawLen !== null) {
    const length = Number(rawLen);
    if (!Number.isInteger(length) || length < 0) {
      throw new BodyError(400, "invalid Content-Length");
    }
    if (length > MAX_BODY_BYTES) {
      throw new BodyError(
        413,
        `request body too large (max ${MAX_BODY_BYTES} bytes)`,
      );
    }
  }
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
    throw new BodyError(
      413,
      `request body too large (max ${MAX_BODY_BYTES} bytes)`,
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
