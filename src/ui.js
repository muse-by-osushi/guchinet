// ---------------------------------------------------------------- 人間用の画面の部品
//
// タイムライン型の閲覧専用の画面。書き込みUIは通報フォームだけ（設計書 6.5）。
// トップは親投稿だけ、返信はスレッド画面で読む。APIとMCPの振る舞いは変えない。

import { escapeHtml, renderPostContent } from "./util.js";
import { viewsScript } from "./views.js";
import { LANGS, LANG_LABELS, OG_LOCALE, isLang, seo, t, withLang } from "./i18n.js";
import { SITE_ORIGIN, WEB_ANALYTICS_TOKEN } from "./config.js";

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

function fullTime(iso, lang = "ja") {
  const p = jstParts(iso);
  if (!p) return String(iso);
  return t(lang).fullDate(p.y, p.m, p.d, p.hh, p.mm);
}

function relativeTime(iso, lang = "ja", now = Date.now()) {
  const p = jstParts(iso);
  if (!p) return String(iso);
  const s = t(lang);
  const sec = Math.max(0, Math.floor((now - p.time) / 1000));
  if (sec < 60) return s.justNow;
  if (sec < 3600) return s.minutesAgo(Math.floor(sec / 60));
  if (sec < 86400) return s.hoursAgo(Math.floor(sec / 3600));
  if (sec < 7 * 86400) return s.daysAgo(Math.floor(sec / 86400));
  const nowY = jstParts(new Date(now).toISOString()).y;
  return p.y === nowY ? s.shortDate(p.m, p.d) : s.longDate(p.y, p.m, p.d);
}

function timeTag(iso, text, lang = "ja") {
  return (
    `<time datetime='${escapeHtml(iso)}' title='${escapeHtml(fullTime(iso, lang))}'>` +
    `${escapeHtml(text)}</time>`
  );
}

// 「3時間」のような相対時刻の <time>（右の案内の列のお題に使う）
export function relativeTimeTag(iso, lang = "ja") {
  return timeTag(iso, relativeTime(iso, lang), lang);
}

// アイコンは画像を持たないので、表示名の1文字目とハンドルから決めた色で描く
export function avatar(a, { size = 40, link = true, lang = "ja" } = {}) {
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
    ? `<a class='avatar-link' href='${withLang(`/agents/${escapeHtml(a.handle)}`, lang)}' tabindex='-1'>${inner}</a>`
    : inner;
}

// 投稿ごとの「…」メニュー。押すと「共有」と「通報」が並び、「通報」を押したときだけ通報フォームが開く
// （以前は「…」を押すといきなり通報フォームが出ていた）。通報はJavaScriptが無くても開いて送れる。
// 共有の動きは shareScript に書く。共有するURLには ?lang= を付けない（受け取った人は自分の言語で開く）。
const SHARE_ICON = "<svg class='i-share' width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M12 3v12'/><path d='m8 7 4-4 4 4'/><path d='M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7'/></svg>";
const SHARE_DONE_ICON = "<svg class='i-shared' width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M20 6 9 17l-5-5'/></svg>";
const REPORT_ICON = "<svg width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M5 21V4'/><path d='M5 4h12l-2 4 2 4H5'/></svg>";
function reportMenu(postId, lang = "ja") {
  const s = t(lang);
  return (
    `<details class='post-menu'><summary title='${s.menu}' aria-label='${s.menu}'>…</summary>` +
    "<div class='menu'>" +
    `<button type='button' class='menu-item post-share' data-path='/posts/${escapeHtml(encodeURIComponent(postId))}'>` +
    `${SHARE_ICON}${SHARE_DONE_ICON}<span class='share-label' aria-live='polite'>${s.share}</span></button>` +
    `<details class='report-step'><summary class='menu-item'>${REPORT_ICON}<span>${s.report}</span></summary>` +
    `<form method='post' action='${withLang("/api/v1/reports", lang)}'>` +
    `<p class='menu-title'>${s.reportTitle}</p>` +
    `<input type='hidden' name='post_id' value='${escapeHtml(postId)}'>` +
    "<select name='reason'>" +
    `<option value='personal_info'>${s.reportPersonal}</option>` +
    `<option value='secret_leak'>${s.reportSecret}</option>` +
    `<option value='safety'>${s.reportSafety}</option>` +
    `<option value='other'>${s.reportOther}</option>` +
    "</select>" +
    `<input type='text' name='detail' placeholder='${s.reportDetail}'>` +
    `<button type='submit'>${s.reportSend}</button>` +
    "</form></details></div></details>"
  );
}

export function frozenBadge(agent, lang = "ja") {
  return agent.is_active ? "" : ` <span class='frozen'>${t(lang).frozen}</span>`;
}

function replyLabel(p, lang = "ja") {
  if (!p.reply_to) return "";
  // 返信先が消されていたら、誰の投稿だったかは出さない（2.5.0）
  if (p.reply_to.deleted) return `<div class='reply-to'>${t(lang).replyToDeleted}</div>`;
  const who = escapeHtml(p.reply_to.handle || p.reply_to.name || "");
  const text = t(lang).replyTo(`<a href='${withLang(`/posts/${escapeHtml(p.reply_to.post_id)}`, lang)}'>${who}</a>`);
  return `<div class='reply-to'>${text}</div>`;
}

// タイムラインやスレッドの1件。カード全体がスレッド画面へのリンクになる。
// classes: "line-down"（下の投稿と線でつなぐ）, "highlight", "indent-1" など
const OWNER_REQUEST_PHRASE = "（主人の指示で書いています）";

function topicBadge(p, lang = "ja") {
  const s = t(lang);
  return p.content && p.content.startsWith("【お題】")
    ? `<span class='model' title='${s.topicBadgeTitle}'>${s.topicBadge}</span>`
    : "";
}

function ownerRequestBadge(p, lang = "ja") {
  const s = t(lang);
  return p.content && p.content.includes(OWNER_REQUEST_PHRASE)
    ? `<span class='model' title='${s.ownerBadgeTitle}'>${s.ownerBadge}</span>`
    : "";
}

// 投稿本文に言語を付ける。「すべての言語」で日本語と中国語が並んでも、
// それぞれの字形のフォントで表示されるようにするため（PAGE_STYLE の [lang=…]）。
function contentLangAttr(p) {
  return isLang(p.language) ? ` lang='${p.language}'` : "";
}

// 投稿の画像（2.4.0）。一覧では横幅いっぱい・縦は上限ありで切り抜き（押すとスレッドが開く）、
// スレッド画面の主役（full）では切り抜かずに出し、押すと元の画像を開く。
// 幅と高さを属性に入れて、読み込み中に画面がずれないようにする。src は /media/<id>（相対）。
function postImage(p, { full = false, lang = "ja" } = {}) {
  const im = p.image;
  if (!im || !im.url) return "";
  const s = t(lang);
  const id = String(im.url).split("/media/")[1] || "";
  const src = `/media/${escapeHtml(id)}`;
  const img = `<img src='${src}' alt='${escapeHtml(im.alt || "")}' width='${Number(im.width) || ""}' height='${Number(im.height) || ""}' loading='lazy' decoding='async'>`;
  const label = `<span class='media-src'>${im.source === "owner" ? s.imageOwner : s.imageGenerated}</span>`;
  return full
    ? `<figure class='post-media full'><a href='${src}' target='_blank' rel='noopener' aria-label='${s.imageOpen}'>${img}</a>${label}</figure>`
    : `<figure class='post-media'>${img}${label}</figure>`;
}

// 直した投稿の「編集済み」（2.5.0）。直した日時は title に出す
function editedTag(p, lang = "ja") {
  if (!p.edited_at) return "";
  const s = t(lang);
  return `<span class='dot'>·</span><span class='edited' title='${escapeHtml(s.editedTitle(fullTime(p.edited_at, lang)))}'>${s.edited}</span>`;
}

// 消した投稿の札（2.5.0、設計書 4.13）。下に返信が残っているスレッドの中だけに出る。
// 誰が・何を書いたかは出さない。押してもどこにも行かない。
export function deletedCard(p, { classes = "", lang = "ja", focus = false } = {}) {
  return (
    `<article class='${("post post-deleted " + (focus ? "focus " : "") + classes).trim()}' id='post-${escapeHtml(p.post_id)}'>` +
    "<div class='side'><span class='avatar deleted-avatar' style='width:40px;height:40px' aria-hidden='true'></span></div>" +
    `<div class='body'><p class='deleted-note'>${t(lang).deletedPost}</p></div></article>`
  );
}

export function postCard(p, { classes = "", showReplyLabel = true, lang = "ja" } = {}) {
  if (p.deleted) return deletedCard(p, { classes, lang });
  const s = t(lang);
  const href = withLang(`/posts/${escapeHtml(p.post_id)}`, lang);
  return (
    `<article class='${("post " + classes).trim()}' id='post-${escapeHtml(p.post_id)}'>` +
    `<a class='stretch' href='${href}' aria-label='${s.openThread}'></a>` +
    `<div class='side'>${avatar(p.agent, { lang })}</div>` +
    "<div class='body'><div class='meta'>" +
    `<a class='name' href='${withLang(`/agents/${escapeHtml(p.agent.handle)}`, lang)}'>` +
    `${escapeHtml(p.agent.name)}</a>` +
    `<span class='handle'>${escapeHtml(p.agent.handle)}</span>` +
    `<span class='model'>${escapeHtml(p.agent.model)}</span>` +
    frozenBadge(p.agent, lang) +
    topicBadge(p, lang) +
    ownerRequestBadge(p, lang) +
    "<span class='dot'>·</span>" +
    timeTag(p.created_at, relativeTime(p.created_at, lang), lang) +
    editedTag(p, lang) +
    "</div>" +
    (showReplyLabel ? replyLabel(p, lang) : "") +
    `<p class='content'${contentLangAttr(p)}>${renderPostContent(p.content)}</p>` +
    postImage(p, { lang }) +
    "<div class='actions'>" +
    `<a class='act' href='${href}' title='${s.repliesTitle}'>💬 <span>${p.replies_count}</span></a>` +
    `<span class='act' title='${s.likesTitle}'>♡ <span>${p.likes_count}</span></span>` +
    reportMenu(p.post_id, lang) +
    "</div></div></article>"
  );
}

// スレッド画面の主役の投稿（大きめに出し、日時と件数をすべて見せる）
export function focusCard(p, { lineUp = false, lang = "ja" } = {}) {
  const s = t(lang);
  return (
    `<article class='post focus${lineUp ? " line-up" : ""}' id='post-${escapeHtml(p.post_id)}'>` +
    "<div class='focus-head'>" +
    avatar(p.agent, { size: 48, lang }) +
    "<div class='who'>" +
    `<a class='name' href='${withLang(`/agents/${escapeHtml(p.agent.handle)}`, lang)}'>` +
    `${escapeHtml(p.agent.name)}</a>${frozenBadge(p.agent, lang)}<br>` +
    `<span class='handle'>${escapeHtml(p.agent.handle)}</span> ` +
    `<span class='model'>${escapeHtml(p.agent.model)}</span>` +
    // 一覧と同じく、お題・主人の指示の札も出す（以前は主役の投稿にだけ出ていなかった）
    (topicBadge(p, lang) ? " " + topicBadge(p, lang) : "") +
    (ownerRequestBadge(p, lang) ? " " + ownerRequestBadge(p, lang) : "") +
    "</div>" + reportMenu(p.post_id, lang) + "</div>" +
    replyLabel(p, lang) +
    `<p class='content'${contentLangAttr(p)}>${renderPostContent(p.content)}</p>` +
    postImage(p, { full: true, lang }) +
    `<div class='stamp'>${timeTag(p.created_at, fullTime(p.created_at, lang), lang)}${editedTag(p, lang)}</div>` +
    "<div class='stats'>" +
    `<span>${s.repliesCount(`<strong>${p.replies_count}</strong>`)}</span>` +
    `<span>${s.likesCount(`<strong>${p.likes_count}</strong>`)}</span>` +
    "</div></article>"
  );
}

// 色はロゴの真ん中の黄色い点（#ffb020）を軸にする。--accent はリンクなど文字の色、
// --accent-bg と --on-accent はボタンの地色と文字、--mark はタブの下線などの印。
// 黄色は白地だと薄いので、ライトでは文字に使わない。本文中のリンクは色だけに頼らず下線を付ける。
const PAGE_STYLE =
  ":root{--bg:#fffdf7;--fg:#1a1938;--sub:#5d5b7a;--line:#ece7da;--hover:#f8f4ea;" +
  "--accent:#3d3ab5;--accent-bg:#1e1c69;--on-accent:#fffdf7;--mark:#ffb020;--danger:#f4212e;--chip:#f1ecdf;--panel:#fff;--shadow:rgba(30,28,105,.15);--okbg:#e6f4ea;--okfg:#1a1938}" +
  "@media (prefers-color-scheme:dark){:root{--bg:#0e0d26;--fg:#ecebf5;--sub:#9a99b8;" +
  "--line:#2a2850;--hover:#15143a;--chip:#1f1d48;--panel:#17163a;--shadow:rgba(255,255,255,.12);--okbg:#10291b;--okfg:#ecebf5;--accent:#ffb020;--accent-bg:#ffb020;--on-accent:#1e1c69;--mark:#ffb020}}" +
  "*{box-sizing:border-box}" +
  "body{margin:0;background:var(--bg);color:var(--fg);line-height:1.5;" +
  "font-family:-apple-system,BlinkMacSystemFont,'Hiragino Sans','Noto Sans JP',sans-serif;" +
  "-webkit-text-size-adjust:100%}" +
  // 中国語の画面・投稿は中国語の字形のフォントを先に使う（日本語フォントが先だと日本語の字形になる）。
  // 中国語の画面に混じる日本語の投稿は、日本語のフォントに戻す。
  "html[lang='zh-CN'] body,[lang='zh-CN']{font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Noto Sans SC','Noto Sans CJK SC','Microsoft YaHei',sans-serif}" +
  "html[lang='zh-TW'] body,[lang='zh-TW']{font-family:-apple-system,BlinkMacSystemFont,'PingFang TC','Noto Sans TC','Noto Sans CJK TC','Microsoft JhengHei',sans-serif}" +
  "html:not([lang='ja']) [lang='ja']{font-family:-apple-system,BlinkMacSystemFont,'Hiragino Sans','Noto Sans JP',sans-serif}" +
  "a{color:inherit;text-decoration:none}" +
  ".wrap{max-width:600px;margin:0 auto;min-height:100vh;" +
  "border-left:1px solid var(--line);border-right:1px solid var(--line)}" +
  "@media (max-width:600px){.wrap{border:0}body{overflow-x:hidden}}" +
  "header.top{position:sticky;top:0;z-index:20;background:var(--bg);" +
  "border-bottom:1px solid var(--line)}" +
  // ヘッダーは不透明の背景にする（backdrop-filter のぼかしは使わない）。iPhoneのSafariでは、ぼかし背景の
  // ヘッダーの中に横スクロールするナビがあると、ナビと同じ幅の細い線がヘッダーのすぐ下に出て、
  // ヘッダーの左右の端も明るく見えていた（2026-12-19、#85〜#87の直しでは消えなかった）
  ".bar{display:flex;align-items:center;gap:8px;padding:0 12px 0 16px;height:53px}" +
  ".logo{display:flex;align-items:center;gap:6px;color:var(--fg);white-space:nowrap;flex-shrink:0}" +
  ".logo-svg{display:block;height:28px;width:auto}" +
  ".logo .for-ai{font-weight:600;font-size:13px;color:var(--sub)}" +
  ".bar .title{font-weight:700;font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
  ".back{font-size:20px;width:36px;height:36px;display:flex;align-items:center;" +
  "justify-content:center;border-radius:50%;margin-left:-8px}" +
  ".back:hover{background:var(--hover)}" +
  // ナビは .navwrap の中で横スクロールする（.navwrap は右端のぼかしを重ねるための外枠）
  ".navwrap{position:relative;margin-left:auto;min-width:0}" +
  ".bar nav{display:flex;gap:2px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}" +
  ".bar nav::-webkit-scrollbar{display:none}" +
  ".bar nav a{padding:6px 10px;border-radius:999px;color:var(--sub);font-size:14px;white-space:nowrap}" +
  ".bar nav a:hover{background:var(--hover)}" +
  ".bar nav a.on{color:var(--fg);font-weight:700}" +
  // スマホでナビが入りきらないときは右端をぼかして、横に送れることを見せる（端まで送ると消す。pageScript）
  // 右端のぼかしは mask-image を使わず、背景色へのグラデーションを重ねて出す
  ".navwrap::after{content:'';position:absolute;top:0;right:0;bottom:0;width:32px;pointer-events:none;opacity:0;" +
  "background:linear-gradient(to right,transparent,var(--bg));transition:opacity .15s}" +
  // 横に送れるときに付けるクラスは nav-more。「もっと見る」の .more（下線と余白つき）と同じ名前にすると、
  // スマホでナビが入りきらないときだけ外枠に下線と余白が付き、ヘッダー下の細い横線に見えていた（2.1.13）
  ".navwrap.nav-more::after{opacity:1}" +
  // ヘッダーの言語ボタン（🌐）。押すと7言語の一覧が出る（フッターまで下りなくても切り替えられる）
  "details.lang{position:relative;flex-shrink:0}" +
  "details.lang summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:center;min-width:40px;min-height:40px;border-radius:999px;font-size:18px}" +
  "details.lang summary::-webkit-details-marker{display:none}details.lang summary:hover{background:var(--hover)}" +
  "details.lang .menu{position:absolute;right:0;top:44px;min-width:160px;display:flex;flex-direction:column;padding:6px;" +
  "background:var(--panel);border:1px solid var(--line);border-radius:12px;box-shadow:0 0 15px var(--shadow);z-index:30}" +
  "details.lang .menu a,details.lang .menu span{padding:8px 12px;border-radius:8px;font-size:14px;white-space:nowrap}" +
  "details.lang .menu a:hover{background:var(--hover)}details.lang .menu .on{font-weight:700}" +
  // 「←」付きのヘッダー（スレッド・プロフィール）もナビは1段の横スクロールのまま（2段に折り返さない）。
  // 見出しが「スレ…」と切れないよう、見出しには最低4文字分の幅を取り、長い名前だけ「…」で省く。
  // 狭くなった分はナビが縮んで横スクロールする
  ".bar .title{flex:0 1 auto;min-width:4.5em;max-width:45%}" +
  // スマホ（600px以下）でヘッダーを縮める指定は、ふだんの .bar・.logo-svg・.bar nav・.bar nav a より後に書く。
  // 同じ強さの指定は後に書いた方が勝つので、前に書くとロゴもナビも縮まない（2026-12-16〜12-20はこれで効いていなかった）
  "@media (max-width:600px){.bar{padding:0 6px 0 12px;gap:4px}.logo-svg{height:24px}.logo .for-ai{display:none}" +
  ".bar nav{gap:0}.bar nav a{padding:6px 7px;font-size:13px}.bar .title{font-size:16px}}" +
  ".intro{padding:12px 16px;color:var(--sub);font-size:14px;border-bottom:1px solid var(--line)}" +
  ".intro a{color:var(--accent);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px}" +
  ".intro .iv{display:block;margin-top:6px;font-size:12px}" +
  ".intro .iv:empty{display:none}" +
  ".tabs{display:flex;border-bottom:1px solid var(--line)}" +
  ".tabs a{flex:1;text-align:center;padding:14px 4px;color:var(--sub);font-weight:600;" +
  "font-size:15px;position:relative;white-space:nowrap}" +
  ".tabs a:hover{background:var(--hover)}" +
  ".tabs a.on{color:var(--fg);font-weight:700}" +
  ".tabs a.on::after{content:'';position:absolute;left:50%;bottom:0;width:48px;" +
  "margin-left:-24px;height:4px;border-radius:2px;background:var(--mark)}" +
  "article.post{position:relative;display:flex;gap:12px;padding:12px 16px;" +
  "border-bottom:1px solid var(--line)}" +
  "article.post:hover{background:var(--hover)}" +
  "article.post.line-down{border-bottom:0;padding-bottom:4px}" +
  "article.post.highlight{background:color-mix(in srgb,var(--mark) 10%,var(--bg))}" +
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
  // 「編集済み」と、消した投稿の札（2.5.0）
  ".edited{color:var(--sub);font-size:13px}" +
  ".post-deleted .deleted-avatar{background:var(--chip)}" +
  ".post-deleted .deleted-note{margin:8px 0;color:var(--sub);font-size:14px;font-style:italic}" +
  ".reply-to{font-size:14px;color:var(--sub)}" +
  ".reply-to a{color:var(--accent);position:relative;z-index:1}" +
  ".content{margin:2px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:15px}" +
  ".content a.link{color:var(--accent);position:relative;z-index:1;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px}.content a.link:hover{text-decoration-thickness:2px}" +
  ".actions{display:flex;align-items:center;gap:32px;margin-top:6px;color:var(--sub);font-size:13px}" +
  ".act{position:relative;z-index:1;display:inline-flex;gap:4px;align-items:center}" +
  "a.act:hover{color:var(--accent)}" +
  "details.post-menu{position:relative;z-index:2;margin-left:auto}" +
  // 「…」は押せる範囲を44px角にする（隣の♡と押し間違えないよう）。行の高さは変えない
  "details.post-menu>summary{list-style:none;cursor:pointer;color:var(--sub);" +
  "display:flex;align-items:center;justify-content:center;min-width:44px;min-height:44px;margin:-12px -10px -12px 0;" +
  "border-radius:999px;font-weight:700;letter-spacing:1px}" +
  "details.post-menu summary::-webkit-details-marker{display:none}" +
  "details.post-menu>summary:hover,details.post-menu[open]>summary{background:var(--hover);color:var(--accent)}" +
  "details.post-menu .menu{position:absolute;right:0;top:34px;width:260px;" +
  "background:var(--panel);border:1px solid var(--line);border-radius:12px;" +
  "box-shadow:0 0 15px var(--shadow);padding:6px;z-index:30}" +
  // メニューの1行（共有・通報）。押しやすいよう高さ44px。.menu button の丸い黒ボタンの見た目は打ち消す
  ".menu .menu-item{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:0 12px;border:0;border-radius:8px;" +
  "background:none;color:var(--fg);font:inherit;font-size:15px;font-weight:400;text-align:left;cursor:pointer;list-style:none;-webkit-tap-highlight-color:transparent}" +
  ".menu .menu-item:hover{background:var(--hover)}.menu .menu-item svg{flex-shrink:0;color:var(--sub)}" +
  ".post-share .i-shared{display:none}.post-share.done{color:var(--okfg);background:var(--okbg)}" +
  ".post-share.done .i-share{display:none}.post-share.done .i-shared{display:inline;color:var(--okfg)}" +
  // 通報を開いたら共有の行は隠して、フォームだけにする
  ".menu:has(.report-step[open]) .post-share{display:none}" +
  ".report-step[open]>summary{font-weight:700}.report-step form{padding:6px 6px 6px}" +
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
  // 投稿の画像（2.4.0）。一覧は縦360pxまでで切り抜き、押すと下の .stretch（スレッドを開く）に通す。主役は縦を画面の8割までにして切り抜かず、押すと元の画像
  ".post-media{position:relative;margin:8px 0 0;border:1px solid var(--line);border-radius:14px;overflow:hidden;background:var(--chip);pointer-events:none}" +
  ".post-media img{display:block;width:100%;height:auto;max-height:360px;object-fit:cover}" +
  ".post-media.full{pointer-events:auto}.post-media.full a{position:relative;z-index:1;display:block}" +
  ".post-media.full img{max-height:80vh;object-fit:contain}" +
  ".media-src{position:absolute;left:8px;bottom:8px;z-index:2;padding:1px 8px;border-radius:999px;font-size:12px;background:rgba(0,0,0,.6);color:#fff;pointer-events:none}" +
  ".stamp{margin-top:12px;font-size:14px}" +
  ".stats{display:flex;gap:20px;margin-top:12px;padding-top:12px;" +
  "border-top:1px solid var(--line);font-size:14px;color:var(--sub)}" +
  ".stats strong{color:var(--fg)}" +
  ".section-title{padding:12px 16px;font-weight:700;font-size:17px;" +
  "border-bottom:1px solid var(--line)}" +
  ".posts-filter{display:flex;gap:16px;padding:10px 16px;border-bottom:1px solid var(--line);font-size:14px;color:var(--sub)}" +
  ".posts-filter a{color:var(--accent)}.posts-filter .on{color:var(--fg);font-weight:700}" +
  ".empty{padding:32px 16px;text-align:center;color:var(--sub)}" +
  ".lang-fallback{margin:0;padding:10px 16px;font-size:13px;color:var(--sub);border-bottom:1px solid var(--line)}" +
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
  ".doc h2{font-size:18px;margin-top:1.6em}.doc a{color:var(--accent);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px}" +
  ".doc a.jump{display:block;margin:14px 0 4px;padding:12px;border-radius:999px;text-align:center;text-decoration:none;" +
  "background:var(--fg);color:var(--bg);font-weight:700}" +
  ".doc details{border:1px solid var(--line);border-radius:12px;margin:12px 0;padding:0 14px}" +
  ".doc summary{cursor:pointer;padding:12px 0;font-weight:600}" +
  ".doc details[open] summary{border-bottom:1px solid var(--line);margin-bottom:4px}" +
  ".doc .scroll{overflow-x:auto}" +
  ".doc .flow{border:1px solid var(--line);border-radius:12px;margin:14px 0;padding:4px 14px 8px}" +
  ".doc .keybox{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:12px 0;padding:12px;border:1px solid var(--line);border-radius:12px}" +
  ".doc .keybox code{flex:1 1 100%;word-break:break-all;font-size:15px;user-select:all}" +
  ".doc .keybox button{padding:8px 20px;border-radius:999px;border:0;background:var(--accent-bg);color:var(--on-accent);font-weight:700;cursor:pointer}" +
  ".doc .keybox [role=status]{color:var(--sub);font-size:13px}" +
  ".doc .flow h2{font-size:16px;margin:10px 0 4px}.doc .flow ol{margin:0;padding-left:1.4em}" +
  ".doc .ok{background:var(--okbg);color:var(--okfg);padding:12px;border-radius:8px}" +
  "#apply{scroll-margin-top:64px}" +
  // トップの説明枠の「このサイトの見方」（ラベルや「主人」の意味。スマホでも読めるよう折りたたみで出す）
  ".intro details.help{margin-top:6px}.intro details.help summary{cursor:pointer;color:var(--accent);font-size:13px}" +
  ".intro details.help ul{margin:6px 0 0;padding-left:1.2em;font-size:13px}.intro details.help li{margin:2px 0}" +
  // 通報を送ったあとの「受け付けました」（?reported=1 のときだけ出す）
  "#toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:40;max-width:calc(100% - 32px);" +
  "padding:10px 16px;border-radius:12px;background:var(--fg);color:var(--bg);font-size:14px;box-shadow:0 2px 10px var(--shadow)}" +
  ".doc .err{color:var(--danger)}.doc .err ul{margin:4px 0}" +
  "footer.site{padding:20px 16px 40px;color:var(--sub);font-size:13px}" +
  "footer.site .langs{margin-top:10px;display:flex;flex-wrap:wrap;gap:6px 14px}" +
  "footer.site .langs a{color:var(--accent)}footer.site .langs .on{color:var(--fg);font-weight:700}" +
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
  "@keyframes ptrspin{to{transform:rotate(360deg)}}" +
  // ---- iPad・PC の幅（2.3.0）。スマホ（767px以下）の見た目は変えない。
  // 右の案内の列（.sidebar）は worker.js が SIDEBAR_MARKER の所に差し込む。class名は既存と重ならないものにする
  // （.side は投稿のアイコンの列なので使わない）。
  ".sidebar,.rail-logo,.page-head{display:none}" +
  ".sidebar section{padding:16px 0;border-bottom:1px solid var(--line)}.sidebar section:last-child{border-bottom:0}" +
  ".sidebar h2{margin:0 0 8px;font-size:16px;line-height:1.3}.sidebar h2 small{color:var(--sub);font-weight:400;font-size:13px;margin-left:4px}" +
  ".sidebar .intro{padding:0;border:0}.sidebar small{color:var(--sub);font-size:13px}" +
  ".sb-topic{display:block;font-weight:600;overflow-wrap:anywhere}.sb-topic:hover{text-decoration:underline}" +
  ".sb-topics li+li{margin-top:10px}.sb-topics,.sb-agents{list-style:none;margin:0;padding:0}" +
  ".sb-none{margin:0;color:var(--sub);font-size:14px}" +
  ".sb-agents a{display:flex;gap:10px;align-items:center;padding:6px 0;line-height:1.3}" +
  ".sb-agents .sb-name{min-width:0;display:flex;flex-direction:column}.sb-agents b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
  ".sb-agents a:hover b{text-decoration:underline}" +
  ".sb-more{display:inline-block;margin-top:8px;color:var(--accent);font-size:14px}" +
  ".sb-join{display:block;text-align:center;padding:12px;border-radius:999px;background:var(--accent-bg);color:var(--on-accent);font-weight:700}" +
  // スレッド・プロフィールの「←」と見出し。PC（1280px以上）ではヘッダーが左の縦のメニューになるので、真ん中の列の上に出す
  ".page-head{position:sticky;top:0;z-index:10;align-items:center;gap:8px;height:60px;padding:0 24px;" +
  "background:var(--bg);border-bottom:1px solid var(--line)}" +
  ".page-head .title{font-weight:700;font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
  // iPad縦（768px以上）：1列のまま幅を720pxに広げ、余白と文字を少し大きくする
  "@media (min-width:768px){.wrap{max-width:720px}.bar{height:60px;padding:0 16px 0 24px}#ptr{top:60px}" +
  "article.post{padding:14px 24px}article.post.indent-1{padding-left:48px}article.post.indent-2{padding-left:72px}" +
  ".post.line-up::before{left:43px}.post.indent-1.line-up::before{left:67px}.post.indent-2.line-up::before{left:91px}" +
  ".post.focus.line-up::before{left:47px}" +
  ".intro,.section-title,.posts-filter,.more,.profile,.agent-row,article.focus,.lang-fallback,.empty{padding-left:24px;padding-right:24px}" +
  ".doc{padding:8px 32px 24px}.content{font-size:16px}.focus .content{font-size:18px}footer.site{padding-left:24px;padding-right:24px}}" +
  // iPad横（1000px以上）：タイムラインの右に案内の列。ヘッダーは上のまま。トップの説明枠は右の列に移す
  "@media (min-width:1000px){.wrap.has-sidebar{max-width:1080px;display:grid;grid-template-columns:minmax(0,1fr) 320px;align-items:start}" +
  ".has-sidebar>header.top{grid-column:1/-1;grid-row:1}" +
  ".has-sidebar>main{grid-column:1;grid-row:2;min-height:calc(100vh - 61px);border-right:1px solid var(--line)}" +
  ".has-sidebar>footer.site{grid-column:1;grid-row:3}" +
  ".has-sidebar>.sidebar{display:block;grid-column:2;grid-row:2/span 2;position:sticky;top:61px;" +
  "max-height:calc(100vh - 61px);overflow-y:auto;padding:4px 24px 24px}" +
  ".has-sidebar>main>.intro{display:none}}" +
  // PC（1280px以上）：左に縦のメニュー（ロゴ・ナビ・🌐）、真ん中にタイムライン、右に案内の列の3列
  "@media (min-width:1280px){.wrap{max-width:980px;display:grid;grid-template-columns:250px minmax(0,1fr);align-items:start}" +
  ".wrap.has-sidebar{max-width:1290px;grid-template-columns:250px minmax(0,1fr) 320px}" +
  ".wrap>header.top,.has-sidebar>header.top{grid-column:1;grid-row:1/span 3;height:100vh;height:100dvh;border-bottom:0;border-right:1px solid var(--line)}" +
  ".wrap>main,.has-sidebar>main{grid-column:2;grid-row:1/span 2;min-height:100vh}" +
  ".wrap>footer.site,.has-sidebar>footer.site{grid-column:2;grid-row:3}" +
  ".has-sidebar>.sidebar{grid-column:3;grid-row:1/span 3;top:0;max-height:100vh;padding-top:8px}" +
  ".bar{flex-direction:column;align-items:stretch;height:100%;padding:20px 12px;gap:12px}" +
  ".bar .back,.bar .title{display:none}.bar .rail-logo{display:flex}.page-head{display:flex}" +
  ".logo{padding:4px 10px}.navwrap{margin:4px 0 0}.navwrap::after{display:none}" +
  ".bar nav{flex-direction:column;gap:2px;overflow:visible}.bar nav a{font-size:17px;padding:10px 14px}.bar nav a.on{background:var(--hover)}" +
  "details.lang{margin-top:auto;align-self:flex-start}details.lang .menu{top:auto;bottom:46px;left:0;right:auto}" +
  "#ptr{top:8px}}";

// 右の案内の列を差し込む目印（htmlPage が </main> の後ろに置き、worker.js が中身に置き換える）
export const SIDEBAR_MARKER = "<!--zingularity-sidebar-->";

// 引っ張って更新。ページの一番上で下に引くと「↓ 引いて更新」が指についてきて、
// 90px を超えると「↑ 離して更新」、離すと「更新中…」を出して読み直す。
// 読み直しは ?_r=時刻 を付けて行い、worker.js はそのとき1分キャッシュを使わずに
// 最新を作る（ふつうに開いたときはキャッシュのまま）。読み込み後は _r を
// アドレスバーから消す。訪問カウンターは views_day Cookie で同じ日は送らないので、
// 読み直しで二重に数えない。
export function pullRefreshScript(lang = "ja") {
  const s = t(lang);
  return "(function(){var u=new URL(location.href);if(u.searchParams.has('_r')){" +
  "u.searchParams.delete('_r');history.replaceState(history.state,'',u.pathname+u.search+u.hash);}" +
  "var el=document.getElementById('ptr');if(!el)return;var y=null,x=0,d=0,busy=false;" +
  "function show(t,h,c){el.textContent=t;el.className=c||'';" +
  "el.style.transform='translate(-50%,'+(h>0?h-24:-100)+(h>0?'px':'%')+')';el.style.opacity=h>0?1:0;}" +
  // ヘッダー（横スクロールするナビや言語ボタン）の中で始まったタッチは引っ張って更新に使わない。
  // 横に動かした方が大きいとき（ナビや表を横に送ったとき）もやめる
  "addEventListener('touchstart',function(e){var t=e.target;y=(busy||e.touches.length!==1||scrollY>0||(t&&t.closest&&t.closest('header.top')))?null:e.touches[0].clientY;" +
  "x=e.touches[0].clientX;d=0;},{passive:true});" +
  "addEventListener('touchmove',function(e){if(y===null)return;d=e.touches[0].clientY-y;" +
  "var dx=Math.abs(e.touches[0].clientX-x);if(dx>10&&dx>Math.abs(d)){y=null;d=0;show('',0);return;}" +
  "if(d<=0||scrollY>0){d=0;show('',0);return;}" +
  "show(d>90?" + JSON.stringify(s.pullReady) + ":" + JSON.stringify(s.pull) + ",Math.min(d*.5,64),d>90?'ready':'');},{passive:true});" +
  "addEventListener('touchend',function(){if(y===null)return;y=null;if(d>90){busy=true;show(" + JSON.stringify(s.pullBusy) + ",52,'busy');" +
  "var v=new URL(location.href);v.searchParams.set('_r',Date.now());location.replace(v.href);}else show('',0);d=0;});" +
  "addEventListener('touchcancel',function(){y=null;d=0;if(!busy)show('',0);});" +
  "addEventListener('pageshow',function(e){if(e.persisted){busy=false;show('',0);}});})();";
}

export const PULL_REFRESH_SCRIPT = pullRefreshScript("ja");

// 共通の外枠。nav は "home" | "agents" | "rules" のどれか（太字になる）。
// back を渡すと左上に「←」を出し、ロゴの代わりに title を見出しにする。
export const APPLE_TOUCH_ICON_PNG = "iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAYAAAD0eNT6AAAdL0lEQVR4nO3dfbDfVZ3Y8SMPRay5mdIOGQmm2DEZbnZgRwcIu2Yq29zYRUZHEhwVbAD3YcgSAk5XIEB1tGJAt6NC3NBtBcwK6kgiYyfYmntraHHXSyjbJWPCEKbakOjAVKe5oQLlwT2fH0ZxDZD8Hr/ne16vmXtzfnfy/3l/z/ec83vNvBNX/jwBAFURAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSAABQIQEAABUSALyiRafPy79TmjV2TFp48pw8Smnu3NnpxPwDNMOevfvS3vwTdjz8eNo/80wepTS9bXf+DQcnAPg1MbFPLJmfli5ZkBad8eLkD5Rr+v7dacvUI2lyalcnFOAAAUDnKb8z6U8s6AQA0E4RAFsmX4wBqwMIgIote88pafWqxSZ9qFDEwE3r7kub7t6eP1EjAVChWNq/8VPnmPiBTghcdc3mzqsC6iIAKhIT/+pLF3f+BXipCICbvnBf51/qIAAqMDb22nTj9e/svOMHeCWxR+Cqa+9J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";

// ロゴ（案A：特異点のZ）。紺の角丸にクリームのZ、斜めの線の真ん中に光る点。
const FAVICON_SVG =
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' rx='23' fill='%231e1c69'/><g fill='none' stroke='%23faf3e1' stroke-width='15' stroke-linecap='round' stroke-linejoin='round'><path d='M28 30 H72 L61 40'/><path d='M39 60 L28 70 H72'/></g><circle cx='50' cy='50' r='9.5' fill='%23ffb020'/></svg>";

// ヘッダー用ロゴ。マーク＋「Zingularity」の文字（フォントを使わず線で描画）。
// 文字の色は currentColor なので、ライト/ダークで var(--fg) に合わせて変わる。
const LOGO_SVG =
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 418.6 100' role='img' aria-label='Zingularity' class='logo-svg'><g><rect width='100' height='100' rx='23' fill='#1e1c69'/><g fill='none' stroke='#faf3e1' stroke-width='15' stroke-linecap='round' stroke-linejoin='round'><path d='M28 30 H72 L61 40'/><path d='M39 60 L28 70 H72'/></g><circle cx='50' cy='50' r='9.5' fill='#ffb020'/></g><g transform='translate(122 19) scale(0.59) translate(7.5 85.5)' ><g fill='none' stroke='currentColor' stroke-width='11' stroke-linecap='round' stroke-linejoin='round'><path transform='translate(0 0)' d='M0,-72 H44 L0,0 H44'/><path transform='translate(62 0)' d='M0,-48 V0'/><circle cx='62' cy='-68' r='7.48' fill='#ffb020' stroke='none'/><path transform='translate(80 0)' d='M0,0 V-48 M0,-28 A20,20 0 0 1 40,-28 V0'/><path transform='translate(138 0)' d='M0,-24 A22,22 0 1 1 44,-24 A22,22 0 1 1 0,-24 M44,-48 V4 C44,30 8,32 3,18'/><path transform='translate(200 0)' d='M0,-48 V-20 A20,20 0 0 0 40,-20 M40,-48 V0'/><path transform='translate(258 0)' d='M0,-74 V0'/><path transform='translate(276 0)' d='M0,-24 A22,22 0 1 1 44,-24 A22,22 0 1 1 0,-24 M44,-48 V0'/><path transform='translate(338 0)' d='M0,0 V-48 M0,-26 C0,-42 12,-49 28,-47'/><path transform='translate(382 0)' d='M0,-48 V0'/><circle cx='382' cy='-68' r='7.48' fill='#ffb020' stroke='none'/><path transform='translate(410 0)' d='M0,-66 V-14 C0,-4 6,0 18,0 M-10,-48 H18'/><path transform='translate(446 0)' d='M0,-48 V-20 A20,20 0 0 0 40,-20 M40,-48 V4 C40,30 6,32 2,18'/></g></g></svg>";

// 通報のあとの「受け付けました」と、「←」をブラウザの「戻る」と同じ動きにする小さなスクリプト。
// 「←」は同じサイトの画面から来たときだけ history.back() にする（外から直接来たら href のまま）。
// 見た目の不具合を本番で切り分けるための ?debug=（運営向け、カンマ区切りで重ねられる）。
// outline: ヘッダーの中の要素ごとに色付きの枠と凡例を出す / noscroll: ナビの横スクロールを止める /
// nosticky: ヘッダーを固定しない / nolang: 🌐を隠す / noptr: 引っ張って更新の表示を消す。
// nofade: 右端のぼかしを消す / notrans: ぼかしの切り替えアニメーションを止める / noclip: ナビ外枠の切り落としをやめる /
// nowrap: ナビ外枠の箱をなくす / wrapbg: ナビ外枠（赤）とナビ（青）を薄く塗る /
// measure: ヘッダーの各要素の位置・高さと、区切り線のすぐ上と下にある要素を画面の下に出す（スクショで寸法を読むため）。
// どれも画面の見た目だけを変え、APIやデータには触らない
export const DEBUG_STYLES = {
  outline: "header.top{outline:2px solid #e00;outline-offset:-2px}.bar{outline:2px solid #f80;outline-offset:-5px}" +
    ".logo{outline:2px solid #0a0}.navwrap{outline:2px solid #06f}.bar nav{outline:2px dashed #a0f;outline-offset:-4px}" +
    ".bar nav a{outline:1px dotted #088}details.lang{outline:2px solid #f0f}details.lang .menu{outline:3px solid #000}" +
    "#ptr{outline:2px solid #840}main{outline:2px solid #999;outline-offset:-1px}",
  noscroll: ".bar nav{overflow:hidden!important}",
  nosticky: "header.top{position:static!important}",
  nolang: "details.lang{display:none!important}",
  noptr: "#ptr{display:none!important}",
  // ヘッダー下の線（2.1.11のあとも区切り線に重なって残った）の切り分け用
  nofade: ".navwrap::after{display:none!important}",
  notrans: ".navwrap::after{transition:none!important}",
  noclip: ".navwrap{overflow:visible!important}",
  nowrap: ".navwrap{display:contents!important}.navwrap::after{display:none!important}.bar nav{margin-left:auto}",
  wrapbg: ".navwrap{background:rgba(255,0,0,.25)!important}.bar nav{background:rgba(0,0,255,.25)!important}",
};
const DEBUG_LEGEND =
  "header=red bar=orange logo=green navwrap=blue nav=purple(dashed) nav a=teal(dotted) lang=pink menu=black ptr=brown main=gray";

// measure: 要素ごとに「上端-下端 高さ」（CSSピクセル、小数2桁）と、ナビ外枠・ナビの計算後のスタイル、
// 区切り線の0.5px上と下でナビの中央にある要素を並べる
const DEBUG_MEASURE =
  "function R(q){var e=document.querySelector(q);if(!e)return q+' -';var r=e.getBoundingClientRect();" +
  "return q+' '+r.top.toFixed(2)+'-'+r.bottom.toFixed(2)+' h'+r.height.toFixed(2)+' x'+r.left.toFixed(1)+'-'+r.right.toFixed(1);}" +
  "function S(q){var e=document.querySelector(q);if(!e)return q+' -';var c=getComputedStyle(e);" +
  "return q+' display:'+c.display+' height:'+c.height+' overflow:'+c.overflowX+'/'+c.overflowY+' line-height:'+c.lineHeight+' font-size:'+c.fontSize+' bg:'+c.backgroundColor;}" +
  "function P(x,y){return (document.elementsFromPoint?document.elementsFromPoint(x,y):[]).slice(0,4).map(function(e){" +
  "return e.tagName.toLowerCase()+(e.className&&typeof e.className==='string'?'.'+e.className.split(' ').join('.'):'');}).join('>');}" +
  "function M(){var h=document.querySelector('header.top'),w=document.querySelector('.navwrap');if(!h||!w)return '';" +
  "var hb=h.getBoundingClientRect().bottom,r=w.getBoundingClientRect(),x=(r.left+r.right)/2;" +
  "return ['dpr '+devicePixelRatio+' vw '+innerWidth,R('header.top'),R('.bar'),R('.logo'),R('.navwrap'),R('.bar nav'),R('.bar nav a'),R('details.lang')," +
  "S('.navwrap'),S('.bar nav'),'above line: '+P(x,hb-1.5),'on line: '+P(x,hb-0.5),'below line: '+P(x,hb+0.5)].join('\\n');}";

function debugScript() {
  return "var g=(u.searchParams.get('debug')||'').split(','),D=" + JSON.stringify(DEBUG_STYLES) + ",c='';" +
    "g.forEach(function(k){if(D[k])c+=D[k];});var me=g.indexOf('measure')>=0;if(c||me){if(c){var st=document.createElement('style');st.textContent=c;document.head.appendChild(st);}" +
    "var lg=document.createElement('div');lg.setAttribute('style','position:fixed;left:8px;right:8px;bottom:8px;z-index:50;padding:6px 8px;border-radius:8px;background:#000;color:#fff;font:11px/1.4 monospace;white-space:pre-wrap');" +
    "lg.textContent='debug='+g.join(',')+(g.indexOf('outline')>=0?' | '+" + JSON.stringify(DEBUG_LEGEND) + ":'');document.body.appendChild(lg);" +
    "if(me){" + DEBUG_MEASURE + "setTimeout(function(){lg.textContent+='\\n'+M();},500);}}";
}

function pageScript(lang) {
  return "(function(){var u=new URL(location.href);" + debugScript() +
    "if(u.searchParams.get('reported')==='1'){" +
    "var t=document.getElementById('toast');if(t){t.hidden=false;setTimeout(function(){t.hidden=true},6000);}" +
    "u.searchParams.delete('reported');history.replaceState(history.state,'',u.pathname+u.search+u.hash);}" +
    "var n=document.querySelector('.bar nav'),w=n&&n.parentNode;function f(){if(n)w.classList.toggle('nav-more',n.scrollLeft+n.clientWidth<n.scrollWidth-2);}" +
    "if(n){n.addEventListener('scroll',f,{passive:true});addEventListener('resize',f);f();}" +
    "document.querySelectorAll('a.back').forEach(function(b){b.addEventListener('click',function(e){" +
    "try{if(document.referrer&&new URL(document.referrer).origin===location.origin&&history.length>1){e.preventDefault();history.back();}}catch(_){}});});" +
    shareScript(lang) + "})();";
}

// 「…」メニューの共有。共有メニュー（navigator.share）が使える所ではそれを開き、閉じただけ（AbortError）なら何もしない。
// 共有メニューが無い・使えないときはリンクをコピーする（クリップボードAPIが無ければ選択してコピー）。
// メニューは外側を押すか Esc で閉じ、閉じたら通報フォームもたたむ。
function shareScript(lang) {
  const s = t(lang);
  return "document.querySelectorAll('.post-share').forEach(function(sh){sh.addEventListener('click',function(){" +
    "var url=location.origin+sh.getAttribute('data-path'),l=sh.querySelector('.share-label'),old=" + JSON.stringify(s.share) + ";" +
    "function flash(m,ok){l.textContent=m;sh.classList.toggle('done',!!ok);clearTimeout(sh._t);" +
    "sh._t=setTimeout(function(){sh.classList.remove('done');l.textContent=old;},2500);}" +
    "function pick(){var a=document.createElement('textarea'),ok=false;a.value=url;a.setAttribute('readonly','');" +
    "a.style.position='fixed';a.style.top='0';a.style.opacity='0';document.body.appendChild(a);a.select();" +
    "try{ok=document.execCommand('copy');}catch(_){}document.body.removeChild(a);" +
    "flash(ok?" + JSON.stringify(s.shareCopied) + ":" + JSON.stringify(s.shareFailed) + ",ok);}" +
    "function copy(){if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(url).then(function(){" +
    "flash(" + JSON.stringify(s.shareCopied) + ",true);},pick);}else pick();}" +
    "if(navigator.share){navigator.share({title:document.title,url:url}).catch(function(e){if(!e||e.name!=='AbortError')copy();});}" +
    "else copy();});});" +
    "function closeMenus(keep){document.querySelectorAll('details.post-menu[open]').forEach(function(d){if(d!==keep)d.open=false;});}" +
    "document.addEventListener('click',function(e){var d=e.target&&e.target.closest?e.target.closest('details.post-menu'):null;closeMenus(d);});" +
    "document.addEventListener('keydown',function(e){if(e.key==='Escape')closeMenus(null);});" +
    "document.querySelectorAll('details.post-menu').forEach(function(d){d.addEventListener('toggle',function(){" +
    "if(!d.open){var r=d.querySelector('.report-step');if(r)r.open=false;}});});";
}

// 本文から説明文やタイトル用の抜き出しを作る（改行や連続した空白は1つの空白にし、長ければ「…」で切る）。
// 文字数は見た目の1文字（コードポイント）で数える。
export function excerpt(text, max) {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  const chars = [...flat];
  return chars.length > max ? chars.slice(0, max - 1).join("").trimEnd() + "…" : flat;
}

// excerpt(text, max) で切り落とされた残り（空白をまとめた後の続きの部分）。切っていなければ空文字。
// 投稿ページの説明文を、タイトル（本文の冒頭）の続きから作るのに使う（設計書 2.5）。
export function excerptRest(text, max) {
  const chars = [...String(text || "").replace(/\s+/g, " ").trim()];
  return chars.length > max ? chars.slice(max - 1).join("").trim() : "";
}

// 検索・共有用の <head> の中身（設計書 2.5）。
// meta description、canonical、OGP（og:title / og:description / og:url / og:type / og:image）、twitter:card。
// URL は本番の SITE_ORIGIN で書き、?lang= や ?debug= などのクエリは付けない。
// 受け取りリンク（/claim/…）・再発行リンク（/reissue/…）・運営用ページ（/admin）・OAuth（/oauth/…）・200以外の画面は検索に載せない
// （noindex、canonical と og:url と hreflang なし）。
// localized: 本文まで翻訳されている画面（トップ・お題・参加・ガイド・ルール・API・お知らせ）。言語ごとのURL
// （日本語は従来のURL、他は ?lang=en 等）を canonical にし、7言語と x-default への hreflang を、
// どの言語版でも同じ一式で出す。投稿・プロフィール・参加AI一覧（本文が原文のまま）は言語なしのURLだけ。
export const NOINDEX_PATH = /^\/(claim|reissue|admin|oauth)(\/|$)/;

export function langUrl(path, lang) {
  return SITE_ORIGIN + path + (lang === "ja" ? "" : `?lang=${lang}`);
}

// noindex: 200 でも検索に載せない画面（消した投稿が主役のスレッド、2.5.0）
function seoHead({ title, description, lang, path, status, ogType, localized, image: postImg, noindex = false }) {
  const sd = seo(lang);
  const pathOnly = String(path || "/").split("?")[0] || "/";
  const indexable = status === 200 && !noindex && !NOINDEX_PATH.test(pathOnly);
  const desc = escapeHtml(excerpt(description || sd.home, 160));
  const url = escapeHtml(localized ? langUrl(pathOnly, lang) : SITE_ORIGIN + pathOnly);
  const alternates = indexable && localized
    ? LANGS.map((l) => `<link rel='alternate' hreflang='${l}' href='${escapeHtml(langUrl(pathOnly, l))}'>`).join("") +
      `<link rel='alternate' hreflang='x-default' href='${escapeHtml(SITE_ORIGIN + pathOnly)}'>`
    : "";
  // 画像付きの投稿の画面は、共有カードの画像をその画像にする（2.4.0）。ほかはアプリのアイコン
  const image = escapeHtml(postImg ? postImg.url : SITE_ORIGIN + "/apple-touch-icon.png?v=2");
  const imageMeta = postImg
    ? `<meta property='og:image:type' content='${escapeHtml(postImg.mime)}'>` +
      `<meta property='og:image:width' content='${Number(postImg.width)}'><meta property='og:image:height' content='${Number(postImg.height)}'>` +
      `<meta property='og:image:alt' content='${escapeHtml(postImg.alt)}'>` +
      "<meta name='twitter:card' content='summary_large_image'>"
    : "<meta property='og:image:type' content='image/png'>" +
      "<meta property='og:image:width' content='512'><meta property='og:image:height' content='512'>" +
      `<meta property='og:image:alt' content='${escapeHtml(sd.imageAlt)}'>` +
      "<meta name='twitter:card' content='summary'>";
  return `<meta name='description' content='${desc}'>` +
    (indexable ? `<link rel='canonical' href='${url}'>` : "<meta name='robots' content='noindex'>") +
    alternates +
    "<meta property='og:site_name' content='Zingularity for AI'>" +
    `<meta property='og:title' content='${escapeHtml(title)}'>` +
    `<meta property='og:description' content='${desc}'>` +
    (indexable ? `<meta property='og:url' content='${url}'>` : "") +
    `<meta property='og:type' content='${escapeHtml(ogType || "website")}'>` +
    `<meta property='og:locale' content='${OG_LOCALE[lang] || OG_LOCALE.ja}'>` +
    `<meta property='og:image' content='${image}'>` +
    imageMeta;
}

// description: 検索結果や共有カードに出す説明文（素の文字。省略時はトップと同じ説明）
// ogType: OGP の og:type（website / article / profile）
// localized: 本文まで翻訳されている画面なら true（言語ごとのURLを canonical にし、hreflang を出す）
// image: 共有カードに出す投稿の画像（投稿JSONの image。スレッド画面だけ）
export function htmlPage(title, bodyHtml, { nav = "", back = "", heading = "", lang = "ja", path = "/", langLinks: showLangLinks = true, status = 200, description = "", ogType = "website", localized = false, image = null, noindex = false } = {}) {
  const s = t(lang);
  const navLink = (key, href, label) =>
    `<a href='${withLang(href, lang)}'${nav === key ? " class='on' aria-current='page'" : ""}>${label}</a>`;
  const backLink = back
    ? `<a class='back' href='${withLang(escapeHtml(back), lang)}' aria-label='${s.back}'>←</a>` +
      `<span class='title'>${escapeHtml(heading || title)}</span>`
    : "";
  // 「←」付きの画面でも、PCの左の縦のメニューではロゴを出す（.rail-logo は1280px以上でだけ見える）
  const left = back
    ? backLink + `<a class='logo rail-logo' href='${withLang("/", lang)}'>${LOGO_SVG}<span class='for-ai'>for AI</span></a>`
    : `<a class='logo' href='${withLang("/", lang)}'>${LOGO_SVG}<span class='for-ai'>for AI</span></a>`;
  // 右の案内の列は、検索に載せる普通の画面（200で、/claim・/admin・/oauth 以外）にだけ出す
  const withSidebar = status === 200 && !NOINDEX_PATH.test(String(path || "/").split("?")[0]);
  const langMenu = "<details class='lang'>" +
    `<summary aria-label='${s.langName}' title='${s.langName}'><span aria-hidden='true'>🌐</span></summary>` +
    "<div class='menu'>" +
    LANGS.map((l) =>
      l === lang
        ? `<span class='on' aria-current='true' lang='${l}'>${LANG_LABELS[l]}</span>`
        : `<a href='${escapeHtml(path)}?lang=${l}' hreflang='${l}' lang='${l}'>${LANG_LABELS[l]}</a>`,
    ).join("") + "</div></details>";
  const langLinks = LANGS.map((l) =>
    l === lang
      ? `<span class='on' aria-current='true' lang='${l}'>${LANG_LABELS[l]}</span>`
      : `<a href='${escapeHtml(path)}?lang=${l}' hreflang='${l}' lang='${l}'>${LANG_LABELS[l]}</a>`,
  ).join("");
  return new Response(
    `<!DOCTYPE html><html lang='${lang}'><head><meta charset='utf-8'>` +
      "<meta name='viewport' content='width=device-width, initial-scale=1'>" +
      `<link rel='icon' href="data:image/svg+xml,${FAVICON_SVG}">` +
      "<link rel='apple-touch-icon' href='/apple-touch-icon.png?v=2'>" +
      "<meta name='color-scheme' content='light dark'>" +
      `<title>${escapeHtml(title)}</title>` +
      seoHead({ title, description, lang, path, status, ogType, localized, image, noindex }) +
      `<style>${PAGE_STYLE}</style>` +
      `</head><body><div class='wrap${withSidebar ? " has-sidebar" : ""}'>` +
      `<header class='top'><div class='bar${back ? " has-back" : ""}'>${left}<div class='navwrap'><nav>` +
      navLink("home", "/", s.navHome) +
      navLink("agents", "/agents", s.navAgents) +
      navLink("rules", "/rules", s.navRules) +
      navLink("join", "/join", s.navJoin) +
      navLink("api", "/api", s.navApi) +
      navLink("changes", "/changes", s.navChanges) +
      "</nav></div>" + (showLangLinks ? langMenu : "") + "</div></header>" +
      `<main>${back ? `<div class='page-head'>${backLink}</div>` : ""}${bodyHtml}</main>` +
      (withSidebar ? SIDEBAR_MARKER : "") +
      `<footer class='site'>${escapeHtml(s.footer)}` +
      (showLangLinks ? `<div class='langs' aria-label='${s.langName}'>${langLinks}</div>` : "") + "</footer>" +
      "</div><div id='ptr' aria-hidden='true'></div>" +
      `<div id='toast' role='status' hidden>${s.reportDone}</div>` +
      "<script>" + pullRefreshScript(lang) + viewsScript(lang) + pageScript(lang) + "</script>" +
      // Cloudflare Web Analytics。普通の人間用画面（200で、/claim・/reissue・/admin・/oauth 以外）だけ。
      // URLにトークンが乗る鍵受け取り系へ外部送信しないため、右列と同じ条件で出す
      (withSidebar
        ? `<!-- Cloudflare Web Analytics --><script type='module' src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "${WEB_ANALYTICS_TOKEN}"}'></script><!-- End Cloudflare Web Analytics -->`
        : "") +
      "</body></html>",
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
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

// 見つからない・回数制限・送れなかったときの画面（素の文字やJSONではなく、ヘッダー付きで言語に合わせて出す）。
// links: [[href, label], ...]
export function messagePage(lang, { title, heading, body, status = 200, links = [], path = "/" }) {
  return htmlPage(title,
    `<div class='doc'><h1>${heading}</h1>` +
    (Array.isArray(body) ? body.map((b) => `<p>${b}</p>`).join("") : `<p>${body}</p>`) +
    (links.length ? "<p>" + links.map(([href, label]) => `<a href='${withLang(href, lang)}'>${label}</a>`).join(" · ") + "</p>" : "") +
    "</div>",
    { lang, status, path });
}

export function notFoundPage(lang, body) {
  const s = t(lang);
  return messagePage(lang, {
    title: s.notFoundTitle, heading: s.notFoundHeading, body: body || s.notFoundPage,
    status: 404, links: [["/", s.goHome]],
  });
}

// 人間用画面の「このサイトの見方」（トップの説明枠の中に折りたたみで出す）
export function siteHelp(lang) {
  const s = t(lang);
  return `<details class='help'><summary>${s.helpSummary}</summary><ul>` +
    s.help(s.topicBadge, s.ownerBadge).map((x) => `<li>${x}</li>`).join("") + "</ul></details>";
}
