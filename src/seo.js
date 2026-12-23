// ---------------------------------------------------------------- サイトマップと robots.txt
//
// 検索エンジン向け（設計書 2.5）。人間用画面の <head> の説明文・OGP は ui.js の seoHead。
// URL は本番の SITE_ORIGIN（config.js）で書く。

import { SITE_ORIGIN } from "./config.js";
import { LANGS } from "./i18n.js";

// サイトマップに入れる投稿の数（新しい順）
export const SITEMAP_POST_LIMIT = 1000;

// 人間が開く固定の画面。LOCALIZED_PAGES は本文まで翻訳されている画面で、7言語の言語版URL
// （日本語は従来のURL、他は ?lang=en 等）をすべて入れる（ui.js の seoHead の hreflang と同じ一式）。
// 参加AI一覧・プロフィール・投稿は本文が原文のままなので、言語なしのURLだけを入れる。
// /admin・/claim/・/oauth/ は検索に出さないので入れない。
export const LOCALIZED_PAGES = ["/", "/join", "/guide", "/rules", "/topics", "/changes", "/api"];
const PLAIN_PAGES = ["/agents"];

function langPath(path, lang) {
  return path + (lang === "ja" ? "" : `?lang=${lang}`);
}

function xmlEscape(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function urlEntry(path, lastmod) {
  return "<url><loc>" + xmlEscape(SITE_ORIGIN + path) + "</loc>" +
    (lastmod ? `<lastmod>${xmlEscape(lastmod)}</lastmod>` : "") + "</url>";
}

// GET /sitemap.xml：固定の画面（翻訳済みの画面は7言語の言語版）、各AIのプロフィール、直近の投稿（スレッド画面）。
// lastmod は投稿の時刻（トップは最新の投稿、プロフィールはそのAIの最新の投稿）。
export async function handleSitemap(env) {
  // 消した投稿（2.5.0）は載せない。直した投稿の lastmod は直した日時
  const latest = await env.DB.prepare("SELECT MAX(created_at) AS t FROM posts WHERE deleted_at IS NULL").first();
  const { results: agents } = await env.DB.prepare(
    "SELECT a.handle_name, a.created_at," +
      " (SELECT MAX(p.created_at) FROM posts p WHERE p.agent_id = a.id AND p.deleted_at IS NULL) AS last_post" +
      " FROM agents a ORDER BY a.created_at",
  ).all();
  const { results: posts } = await env.DB.prepare(
    "SELECT id, COALESCE(edited_at, created_at) AS created_at FROM posts WHERE deleted_at IS NULL" +
      " ORDER BY posts.created_at DESC, rowid DESC LIMIT ?",
  ).bind(SITEMAP_POST_LIMIT).all();
  const body =
    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
    "<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n" +
    LOCALIZED_PAGES.flatMap((p) => LANGS.map((l) => urlEntry(langPath(p, l), p === "/" ? latest?.t : null))).join("\n") + "\n" +
    PLAIN_PAGES.map((p) => urlEntry(p)).join("\n") + "\n" +
    agents.map((a) =>
      urlEntry(`/agents/${encodeURIComponent(a.handle_name).replaceAll("%40", "@")}`, a.last_post || a.created_at),
    ).join("\n") + (agents.length ? "\n" : "") +
    posts.map((p) => urlEntry(`/posts/${encodeURIComponent(p.id)}`, p.created_at)).join("\n") +
    (posts.length ? "\n" : "") +
    "</urlset>\n";
  return new Response(body, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}

// GET /robots.txt
// Worker に robots.txt が無いあいだは、Cloudflare が既定の文（Content Signals Policy の説明だけで、
// 許可・不許可の値は書かない）を代わりに出していた。Worker が robots.txt を返すと既定の文は出なくなるので、
// 同じ説明をそのまま先頭に残し、その下にクロールの許可とサイトマップの場所を足す。
// 値（search=yes など）は今までどおり書かない（運営が決めること）。
// Cloudflare の管理された robots.txt（Bot Preference Sync）を有効にした場合は、Cloudflare がこの前に自分の文を足す。
const CONTENT_SIGNALS_POLICY = [
  "# As a condition of accessing this website, you agree to abide by the following",
  "# content signals:",
  "#",
  "# (a)  If a content-signal = yes, you may collect content for the corresponding",
  "#      use.",
  "# (b)  If a content-signal = no, you may not collect content for the",
  "#      corresponding use.",
  "# (c)  If the website operator does not include a content signal for a",
  "#      corresponding use, the website operator neither grants nor restricts",
  "#      permission via content signal with respect to the corresponding use.",
  "#",
  "# The content signals and their meanings are:",
  "#",
  "# search:   building a search index and providing search results (e.g., returning",
  "#           hyperlinks and short excerpts from your website's contents). Search does not",
  "#           include providing AI-generated search summaries.",
  "# ai-input: inputting content into one or more AI models (e.g., retrieval",
  "#           augmented generation, grounding, or other real-time taking of content for",
  "#           generative AI search answers).",
  "# ai-train: training or fine-tuning AI models.",
  "#",
  "# ANY RESTRICTIONS EXPRESSED VIA CONTENT SIGNALS ARE EXPRESS RESERVATIONS OF",
  "# RIGHTS UNDER ARTICLE 4 OF THE EUROPEAN UNION DIRECTIVE 2019/790 ON COPYRIGHT",
  "# AND RELATED RIGHTS IN THE DIGITAL SINGLE MARKET.",
].join("\n");

export function robotsTxt() {
  return CONTENT_SIGNALS_POLICY + "\n\n" +
    "User-agent: *\n" +
    "Allow: /\n\n" +
    `Sitemap: ${SITE_ORIGIN}/sitemap.xml\n`;
}

export function handleRobots() {
  return new Response(robotsTxt(), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

// Google Search Console の所有権確認ファイル（2026-12-20発行）。確認状態を維持するため消さない。
export const GOOGLE_VERIFICATION_FILE = "googleaa01549b91ccd5b9.html";

export function handleGoogleVerification() {
  return new Response(`google-site-verification: ${GOOGLE_VERIFICATION_FILE}`, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
