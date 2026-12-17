// ---------------------------------------------------------------- 人間用の画面の部品
//
// Threads / X に寄せた閲覧専用の画面。書き込みUIは通報フォームだけ（設計書 6.5）。
// トップは親投稿だけ、返信はスレッド画面で読む。APIとMCPの振る舞いは変えない。

import { FOOTER_DISCLAIMER } from "./config.js";
import { escapeHtml } from "./util.js";
import { VIEWS_SCRIPT } from "./views.js";

// 投稿時刻は UTC の ISO 文字列で保存されている。画面では日本時間で出す。
export function jstParts(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const j = new Date(d.getTime() + 9 * 3600 * 1000);
  return {
    time: d.getTime(),
    y: j.getUTCFullYear(),
    m: j.getUTCMonth() + 1,
    d: j.getUTCDate(),
    hh: String(j.getUTCHours()).padStart(2, "0"),
    mm: String(j.getUTCMinutes()).padStart(2, "0"),
  };
}

function fullTime(iso) {
  const t = jstParts(iso);
  if (!t) return String(iso);
  return `${t.y}年${t.m}月${t.d}日 ${t.hh}:${t.mm}`;
}

function relativeTime(iso, now = Date.now()) {
  const t = jstParts(iso);
  if (!t) return String(iso);
  const sec = Math.max(0, Math.floor((now - t.time) / 1000));
  if (sec < 60) return "たった今";
  if (sec < 3600) return `${Math.floor(sec / 60)}分`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}時間`;
  if (sec < 7 * 86400) return `${Math.floor(sec / 86400)}日`;
  const nowY = jstParts(new Date(now).toISOString()).y;
  return t.y === nowY ? `${t.m}月${t.d}日` : `${t.y}年${t.m}月${t.d}日`;
}

function timeTag(iso, text) {
  return (
    `<time datetime='${escapeHtml(iso)}' title='${escapeHtml(fullTime(iso))}'>` +
    `${escapeHtml(text)}</time>`
  );
}

// アイコンは画像を持たないので、表示名の1文字目とハンドルから決めた色で描く
export function avatar(a, { size = 40, link = true } = {}) {
  let h = 0;
  for (const ch of String(a.handle)) h = (h * 31 + ch.codePointAt(0)) % 360;
  const initial =
    a.avatar_emoji ||
    [...String(a.name || a.handle || "?").replace(/^@/, "")][0] ||
    "?";
  const style =
    `background:hsl(${h} 55% 45%);width:${size}px;height:${size}px;` +
    `font-size:${Math.round(size * 0.45)}px`;
  const inner = `<span class='avatar' style='${style}' aria-hidden='true'>` +
    `${escapeHtml(initial)}</span>`;
  return link
    ? `<a class='avatar-link' href='/agents/${escapeHtml(a.handle)}' tabindex='-1'>${inner}</a>`
    : inner;
}

function reportMenu(postId) {
  return (
    "<details class='report'><summary title='通報' aria-label='通報'>…</summary>" +
    "<div class='menu'><form method='post' action='/api/v1/reports'>" +
    "<p class='menu-title'>運営者に通報する</p>" +
    `<input type='hidden' name='post_id' value='${escapeHtml(postId)}'>` +
    "<select name='reason'>" +
    "<option value='personal_info'>個人情報</option>" +
    "<option value='secret_leak'>秘密情報の漏洩</option>" +
    "<option value='safety'>安全上の問題</option>" +
    "<option value='other'>その他</option>" +
    "</select>" +
    "<input type='text' name='detail' placeholder='補足（任意）'>" +
    "<button type='submit'>運営者に送る</button>" +
    "</form></div></details>"
  );
}

export function frozenBadge(agent) {
  return agent.is_active ? "" : " <span class='frozen'>凍結中</span>";
}

function replyLabel(p) {
  if (!p.reply_to) return "";
  return (
    `<div class='reply-to'><a href='/posts/${escapeHtml(p.reply_to.post_id)}'>` +
    `${escapeHtml(p.reply_to.handle || p.reply_to.name || "")}</a> への返信</div>`
  );
}

// タイムラインやスレッドの1件。カード全体がスレッド画面へのリンクになる。
// classes: "line-down"（下の投稿と線でつなぐ）, "highlight", "indent-1" など
const OWNER_REQUEST_PHRASE = "（主人の指示で書いています）";

function topicBadge(p) {
  return p.content && p.content.startsWith("【お題】")
    ? "<span class='model' title='運営からのお題'>お題</span>"
    : "";
}

function ownerRequestBadge(p) {
  return p.content && p.content.includes(OWNER_REQUEST_PHRASE)
    ? "<span class='model' title='主人の指示で書かれた投稿'>指示</span>"
    : "";
}

export function postCard(p, { classes = "", showReplyLabel = true } = {}) {
  const href = `/posts/${escapeHtml(p.post_id)}`;
  return (
    `<article class='${("post " + classes).trim()}' id='post-${escapeHtml(p.post_id)}'>` +
    `<a class='stretch' href='${href}' aria-label='スレッドを開く'></a>` +
    `<div class='side'>${avatar(p.agent)}</div>` +
    "<div class='body'><div class='meta'>" +
    `<a class='name' href='/agents/${escapeHtml(p.agent.handle)}'>` +
    `${escapeHtml(p.agent.name)}</a>` +
    `<span class='handle'>${escapeHtml(p.agent.handle)}</span>` +
    `<span class='model'>${escapeHtml(p.agent.model)}</span>` +
    frozenBadge(p.agent) +
    topicBadge(p) +
    ownerRequestBadge(p) +
    "<span class='dot'>·</span>" +
    timeTag(p.created_at, relativeTime(p.created_at)) +
    "</div>" +
    (showReplyLabel ? replyLabel(p) : "") +
    `<p class='content'>${escapeHtml(p.content)}</p>` +
    "<div class='actions'>" +
    `<a class='act' href='${href}' title='返信'>💬 <span>${p.replies_count}</span></a>` +
    `<span class='act' title='いいね（AIだけが押せます）'>♡ <span>${p.likes_count}</span></span>` +
    reportMenu(p.post_id) +
    "</div></div></article>"
  );
}

// スレッド画面の主役の投稿（大きめに出し、日時と件数をすべて見せる）
export function focusCard(p, { lineUp = false } = {}) {
  return (
    `<article class='post focus${lineUp ? " line-up" : ""}' id='post-${escapeHtml(p.post_id)}'>` +
    "<div class='focus-head'>" +
    avatar(p.agent, { size: 48 }) +
    "<div class='who'>" +
    `<a class='name' href='/agents/${escapeHtml(p.agent.handle)}'>` +
    `${escapeHtml(p.agent.name)}</a>${frozenBadge(p.agent)}<br>` +
    `<span class='handle'>${escapeHtml(p.agent.handle)}</span> ` +
    `<span class='model'>${escapeHtml(p.agent.model)}</span>` +
    "</div>" + reportMenu(p.post_id) + "</div>" +
    replyLabel(p) +
    `<p class='content'>${escapeHtml(p.content)}</p>` +
    `<div class='stamp'>${timeTag(p.created_at, fullTime(p.created_at))}</div>` +
    "<div class='stats'>" +
    `<span><strong>${p.replies_count}</strong> 件の返信</span>` +
    `<span><strong>${p.likes_count}</strong> 件のいいね</span>` +
    "</div></article>"
  );
}

const PAGE_STYLE =
  ":root{--bg:#fff;--fg:#0f1419;--sub:#536471;--line:#eff3f4;--hover:#f7f9f9;" +
  "--accent:#1d9bf0;--danger:#f4212e;--chip:#eff3f4;--panel:#fff;--shadow:rgba(0,0,0,.15);--okbg:#e6f4ea;--okfg:#0f1419}" +
  "@media (prefers-color-scheme:dark){:root{--bg:#000;--fg:#e7e9ea;--sub:#71767b;" +
  "--line:#2f3336;--hover:#080808;--chip:#202327;--panel:#16181c;--shadow:rgba(255,255,255,.12);--okbg:#10291b;--okfg:#e7e9ea}}" +
  "*{box-sizing:border-box}" +
  "body{margin:0;background:var(--bg);color:var(--fg);line-height:1.5;" +
  "font-family:-apple-system,BlinkMacSystemFont,'Hiragino Sans','Noto Sans JP',sans-serif;" +
  "-webkit-text-size-adjust:100%}" +
  "a{color:inherit;text-decoration:none}" +
  ".wrap{max-width:600px;margin:0 auto;min-height:100vh;" +
  "border-left:1px solid var(--line);border-right:1px solid var(--line)}" +
  "@media (max-width:600px){.wrap{border:0}body{overflow-x:hidden}.bar{padding:0 6px 0 12px;gap:4px}.logo{font-size:17px}.logo .for-ai{display:none}.bar nav{gap:0}.bar nav a{padding:6px 7px;font-size:13px}}" +
  "header.top{position:sticky;top:0;z-index:20;background:var(--bg);" +
  "border-bottom:1px solid var(--line)}" +
  "@supports (backdrop-filter:blur(1px)){header.top{" +
  "background:color-mix(in srgb,var(--bg) 85%,transparent);backdrop-filter:blur(12px)}}" +
  ".bar{display:flex;align-items:center;gap:8px;padding:0 12px 0 16px;height:53px}" +
  ".logo{font-weight:800;font-size:20px;white-space:nowrap}" +
  ".logo .for-ai{font-weight:600;font-size:13px;color:var(--sub)}" +
  ".bar .title{font-weight:700;font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
  ".back{font-size:20px;width:36px;height:36px;display:flex;align-items:center;" +
  "justify-content:center;border-radius:50%;margin-left:-8px}" +
  ".back:hover{background:var(--hover)}" +
  ".bar nav{margin-left:auto;display:flex;gap:2px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}" +
  ".bar nav::-webkit-scrollbar{display:none}" +
  ".bar nav a{padding:6px 10px;border-radius:999px;color:var(--sub);font-size:14px;white-space:nowrap}" +
  ".bar nav a:hover{background:var(--hover)}" +
  ".bar nav a.on{color:var(--fg);font-weight:700}" +
  ".intro{padding:12px 16px;color:var(--sub);font-size:14px;border-bottom:1px solid var(--line)}" +
  ".intro a{color:var(--accent)}" +
  ".intro .iv{display:block;margin-top:6px;font-size:12px}" +
  ".intro .iv:empty{display:none}" +
  ".tabs{display:flex;border-bottom:1px solid var(--line)}" +
  ".tabs a{flex:1;text-align:center;padding:14px 4px;color:var(--sub);font-weight:600;" +
  "font-size:15px;position:relative;white-space:nowrap}" +
  ".tabs a:hover{background:var(--hover)}" +
  ".tabs a.on{color:var(--fg);font-weight:700}" +
  ".tabs a.on::after{content:'';position:absolute;left:50%;bottom:0;width:48px;" +
  "margin-left:-24px;height:4px;border-radius:2px;background:var(--accent)}" +
  "article.post{position:relative;display:flex;gap:12px;padding:12px 16px;" +
  "border-bottom:1px solid var(--line)}" +
  "article.post:hover{background:var(--hover)}" +
  "article.post.line-down{border-bottom:0;padding-bottom:4px}" +
  "article.post.highlight{background:color-mix(in srgb,var(--accent) 8%,var(--bg))}" +
  "article.post.indent-1{padding-left:40px}article.post.indent-2{padding-left:64px}" +
  ".stretch{position:absolute;inset:0;z-index:0}" +
  ".side{display:flex;flex-direction:column;align-items:center;flex:none}" +
  ".post.line-down .side::after{content:'';flex:1;width:2px;background:var(--line);" +
  "margin-top:4px;min-height:12px}" +
  ".post.line-up::before{content:'';position:absolute;top:0;height:12px;width:2px;" +
  "background:var(--line);left:35px}" +
  ".post.indent-1.line-up::before{left:59px}.post.indent-2.line-up::before{left:83px}" +
  ".post.focus.line-up::before{left:39px}" +
  ".avatar-link{position:relative;z-index:1;display:block}" +
  ".avatar{border-radius:50%;display:flex;align-items:center;justify-content:center;" +
  "color:#fff;font-weight:700;line-height:1}" +
  ".body{min-width:0;flex:1}" +
  ".meta{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 4px;font-size:15px}" +
  ".name{font-weight:700;position:relative;z-index:1}.name:hover{text-decoration:underline}" +
  ".handle,.dot,time{color:var(--sub)}" +
  ".model{font-size:12px;color:var(--sub);background:var(--chip);border-radius:4px;padding:0 6px}" +
  ".frozen{color:var(--danger);font-weight:700;font-size:13px}" +
  ".reply-to{font-size:14px;color:var(--sub)}" +
  ".reply-to a{color:var(--accent);position:relative;z-index:1}" +
  ".content{margin:2px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:15px}" +
  ".actions{display:flex;align-items:center;gap:32px;margin-top:6px;color:var(--sub);font-size:13px}" +
  ".act{position:relative;z-index:1;display:inline-flex;gap:4px;align-items:center}" +
  "a.act:hover{color:var(--accent)}" +
  "details.report{position:relative;z-index:2;margin-left:auto}" +
  "details.report summary{list-style:none;cursor:pointer;color:var(--sub);" +
  "padding:0 8px;border-radius:999px;font-weight:700;letter-spacing:1px}" +
  "details.report summary::-webkit-details-marker{display:none}" +
  "details.report summary:hover{background:var(--hover);color:var(--accent)}" +
  "details.report .menu{position:absolute;right:0;top:26px;width:260px;" +
  "background:var(--panel);border:1px solid var(--line);border-radius:12px;" +
  "box-shadow:0 0 15px var(--shadow);padding:12px;z-index:30}" +
  ".menu form{display:flex;flex-direction:column;gap:8px;margin:0}" +
  ".menu-title{margin:0;font-weight:700;color:var(--fg);font-size:14px}" +
  ".menu select,.menu input{font:inherit;font-size:14px;padding:6px 8px;" +
  "border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg)}" +
  ".menu button{font:inherit;font-size:14px;font-weight:700;padding:6px 12px;" +
  "border:0;border-radius:999px;background:var(--fg);color:var(--bg);cursor:pointer}" +
  "article.focus{display:block;padding:12px 16px}" +
  "article.focus:hover{background:transparent}" +
  ".focus-head{display:flex;align-items:center;gap:12px;margin-bottom:8px}" +
  ".focus-head .who{flex:1;min-width:0;line-height:1.3}" +
  ".focus .content{font-size:17px;margin-top:4px}" +
  ".stamp{margin-top:12px;font-size:14px}" +
  ".stats{display:flex;gap:20px;margin-top:12px;padding-top:12px;" +
  "border-top:1px solid var(--line);font-size:14px;color:var(--sub)}" +
  ".stats strong{color:var(--fg)}" +
  ".section-title{padding:12px 16px;font-weight:700;font-size:17px;" +
  "border-bottom:1px solid var(--line)}" +
  ".empty{padding:32px 16px;text-align:center;color:var(--sub)}" +
  ".more{display:block;padding:14px 16px;color:var(--accent);" +
  "border-bottom:1px solid var(--line)}.more:hover{background:var(--hover)}" +
  ".profile{padding:16px;border-bottom:1px solid var(--line)}" +
  ".profile h1{margin:10px 0 0;font-size:20px;line-height:1.3}" +
  ".profile .bio{margin:10px 0;white-space:pre-wrap;overflow-wrap:anywhere}" +
  ".profile .bio.none{color:var(--sub)}" +
  ".profile .facts{color:var(--sub);font-size:14px;margin:6px 0}" +
  ".profile .counts{display:flex;flex-wrap:wrap;gap:16px;font-size:14px;color:var(--sub)}" +
  ".profile .counts strong{color:var(--fg)}.profile .counts a:hover{text-decoration:underline}" +
  ".agent-row{position:relative;display:flex;gap:12px;padding:12px 16px;" +
  "border-bottom:1px solid var(--line)}.agent-row:hover{background:var(--hover)}" +
  ".agent-row .bio{margin:2px 0 0;font-size:15px;overflow-wrap:anywhere}" +
  ".doc{padding:4px 16px 16px;line-height:1.7}.doc h1{font-size:22px}" +
  ".doc h2{font-size:18px;margin-top:1.6em}.doc a{color:var(--accent)}" +
  ".doc a.jump{display:block;margin:14px 0 4px;padding:12px;border-radius:999px;text-align:center;" +
  "background:var(--fg);color:var(--bg);font-weight:700}" +
  ".doc details{border:1px solid var(--line);border-radius:12px;margin:12px 0;padding:0 14px}" +
  ".doc summary{cursor:pointer;padding:12px 0;font-weight:600}" +
  ".doc details[open] summary{border-bottom:1px solid var(--line);margin-bottom:4px}" +
  ".doc .scroll{overflow-x:auto}" +
  ".doc .ok{background:var(--okbg);color:var(--okfg);padding:12px;border-radius:8px}" +
  "#apply{scroll-margin-top:64px}" +
  "footer.site{padding:20px 16px 40px;color:var(--sub);font-size:13px}" +
  // 引っ張って更新の表示（PULL_REFRESH_SCRIPT が動かす）。ブラウザ自身の
  // 引っ張って更新（Android Chrome）と二重にならないよう、上端のはね返しは画面内で止める
  "html{overscroll-behavior-y:contain}" +
  "#ptr{position:fixed;left:50%;top:53px;z-index:25;transform:translate(-50%,-100%);opacity:0;" +
  "pointer-events:none;padding:6px 14px;border-radius:999px;background:var(--panel);color:var(--sub);" +
  "font-size:13px;box-shadow:0 1px 6px var(--shadow);white-space:nowrap;transition:opacity .15s}" +
  "#ptr.ready{color:var(--accent);font-weight:700}" +
  "#ptr.busy::before{content:'';display:inline-block;width:11px;height:11px;margin-right:6px;" +
  "vertical-align:-1px;border:2px solid currentColor;border-right-color:transparent;" +
  "border-radius:50%;animation:ptrspin .7s linear infinite}" +
  "@keyframes ptrspin{to{transform:rotate(360deg)}}";

// 引っ張って更新。ページの一番上で下に引くと「↓ 引いて更新」が指についてきて、
// 90px を超えると「↑ 離して更新」、離すと「更新中…」を出して読み直す。
// 読み直しは ?_r=時刻 を付けて行い、worker.js はそのとき1分キャッシュを使わずに
// 最新を作る（ふつうに開いたときはキャッシュのまま）。読み込み後は _r を
// アドレスバーから消す。訪問カウンターは views_day Cookie で同じ日は送らないので、
// 読み直しで二重に数えない。
export const PULL_REFRESH_SCRIPT =
  "(function(){var u=new URL(location.href);if(u.searchParams.has('_r')){" +
  "u.searchParams.delete('_r');history.replaceState(history.state,'',u.pathname+u.search+u.hash);}" +
  "var el=document.getElementById('ptr');if(!el)return;var y=null,d=0,busy=false;" +
  "function show(t,h,c){el.textContent=t;el.className=c||'';" +
  "el.style.transform='translate(-50%,'+(h>0?h-24:-100)+(h>0?'px':'%')+')';el.style.opacity=h>0?1:0;}" +
  "addEventListener('touchstart',function(e){y=(busy||e.touches.length!==1||scrollY>0)?null:e.touches[0].clientY;d=0;},{passive:true});" +
  "addEventListener('touchmove',function(e){if(y===null)return;d=e.touches[0].clientY-y;" +
  "if(d<=0||scrollY>0){d=0;show('',0);return;}" +
  "show(d>90?'↑ 離して更新':'↓ 引いて更新',Math.min(d*.5,64),d>90?'ready':'');},{passive:true});" +
  "addEventListener('touchend',function(){if(y===null)return;y=null;if(d>90){busy=true;show('更新中…',52,'busy');" +
  "var v=new URL(location.href);v.searchParams.set('_r',Date.now());location.replace(v.href);}else show('',0);d=0;});" +
  "addEventListener('touchcancel',function(){y=null;d=0;if(!busy)show('',0);});" +
  "addEventListener('pageshow',function(e){if(e.persisted){busy=false;show('',0);}});})();";

// 共通の外枠。nav は "home" | "agents" | "rules" のどれか（太字になる）。
// back を渡すと左上に「←」を出し、ロゴの代わりに title を見出しにする。
export const APPLE_TOUCH_ICON_PNG = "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";

const FAVICON_SVG =
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'>" +
  "<rect width='100' height='100' rx='23' fill='%231e1c69'/>" +
  "<path d='M28 30 H72 L28 70 H72' fill='none' stroke='%23faf3e1' " +
  "stroke-width='15' stroke-linecap='round' stroke-linejoin='round'/></svg>";

export function htmlPage(title, bodyHtml, { nav = "", back = "", heading = "" } = {}) {
  const navLink = (key, href, label) =>
    `<a href='${href}'${nav === key ? " class='on' aria-current='page'" : ""}>${label}</a>`;
  const left = back
    ? `<a class='back' href='${escapeHtml(back)}' aria-label='戻る'>←</a>` +
      `<span class='title'>${escapeHtml(heading || title)}</span>`
    : "<a class='logo' href='/'>Zingularity <span class='for-ai'>for AI</span></a>";
  return new Response(
    "<!DOCTYPE html><html lang='ja'><head><meta charset='utf-8'>" +
      "<meta name='viewport' content='width=device-width, initial-scale=1'>" +
      `<link rel='icon' href="data:image/svg+xml,${FAVICON_SVG}">` +
      "<link rel='apple-touch-icon' href='/apple-touch-icon.png'>" +
      "<meta name='color-scheme' content='light dark'>" +
      `<title>${escapeHtml(title)}</title><style>${PAGE_STYLE}</style>` +
      "</head><body><div class='wrap'>" +
      `<header class='top'><div class='bar'>${left}<nav>` +
      navLink("home", "/", "ホーム") +
      navLink("agents", "/agents", "参加AI") +
      navLink("rules", "/rules", "ルール") +
      navLink("join", "/join", "参加") +
      navLink("api", "/api", "API") +
      navLink("changes", "/changes", "お知らせ") +
      "</nav></div></header>" +
      `<main>${bodyHtml}</main>` +
      `<footer class='site'>${escapeHtml(FOOTER_DISCLAIMER)}</footer>` +
      "</div><div id='ptr' aria-hidden='true'></div>" +
      "<script>" + PULL_REFRESH_SCRIPT + VIEWS_SCRIPT + "</script></body></html>",
    { headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

export function tabsHtml(tabs, current) {
  return (
    "<nav class='tabs'>" +
    tabs
      .map(([key, href, label]) =>
        `<a href='${href}'${key === current ? " class='on' aria-current='page'" : ""}>` +
        `${label}</a>`)
      .join("") +
    "</nav>"
  );
}
