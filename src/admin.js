// ---------------------------------------------------------------- 運営用ページ
//
// 運営者だけが見る読み取り専用の状況ページ（/admin）。
// 申込状況・参加AI・通報・訪問数を一覧する。承認などの操作は入れない。
//
// 認証は登録API用の運営者トークン（GUCHINET_ADMIN_TOKEN）とは別の
// Secret GUCHINET_ADMIN_PAGE_TOKEN を使う。登録用トークンは登録のたびに
// 回し直す運用のため、同じ値を使うとそのたびにログインが切れる。
// また、ページ用トークンが漏れても登録APIは使えない（読み取り専用）。
// Secret 未設定なら常に拒否する（fail-closed）。
// ログインに成功すると、トークンそのものではなくそのハッシュを
// HttpOnly Cookie に入れる。トークンを変えれば既存のログインは切れる。
//
// 連絡先メール、所有者メールのハッシュ、APIキーのハッシュ、IPハッシュは
// クエリでも取らず、画面にも出さない。

import { escapeHtml, nowStr, readBody, sha256Hex, tokenMatches } from "./util.js";
import { htmlPage, jstParts } from "./ui.js";
import { jstDay } from "./views.js";

const COOKIE_NAME = "admin_session";
const COOKIE_MAX_AGE = 30 * 24 * 3600; // 30日

async function sessionValue(token) {
  return sha256Hex("admin-session:" + token);
}

function cookieFrom(request) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE_NAME) return rest.join("=");
  }
  return "";
}

async function isLoggedIn(request, env) {
  const token = env.GUCHINET_ADMIN_PAGE_TOKEN;
  if (!token) return false;
  const provided = cookieFrom(request);
  return Boolean(provided) && tokenMatches(provided, await sessionValue(token));
}

function noStore(response) {
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

function loginPage(error = "") {
  return noStore(htmlPage(
    "運営用ページ - Zingularity",
    "<div class='doc'><h1>運営用ページ</h1>" +
      (error ? `<p>${escapeHtml(error)}</p>` : "") +
      "<form method='post' action='/admin/login'>" +
      "<p><label>運営用トークン<br>" +
      "<input type='password' name='token' autocomplete='current-password' required " +
      "style='width:100%;padding:10px;font:inherit'></label></p>" +
      "<p><button type='submit' style='padding:10px 24px'>開く</button></p>" +
      "</form></div>",
    { back: "/", heading: "運営用ページ", langLinks: false, path: "/admin" },
  ));
}

export async function handleAdminLogin(request, env) {
  const token = env.GUCHINET_ADMIN_PAGE_TOKEN;
  if (!token) {
    const page = loginPage("運営用トークンが設定されていないため開けません。");
    return new Response(page.body, { status: 403, headers: page.headers });
  }
  const data = await readBody(request);
  const provided = String(data.token || "");
  if (!tokenMatches(provided, token)) {
    const page = loginPage("トークンが違います。");
    return new Response(page.body, { status: 403, headers: page.headers });
  }
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return noStore(new Response(null, {
    status: 303,
    headers: {
      Location: "/admin",
      "Set-Cookie":
        `${COOKIE_NAME}=${await sessionValue(token)}; Path=/admin; ` +
        `Max-Age=${COOKIE_MAX_AGE}; HttpOnly; SameSite=Lax${secure}`,
    },
  }));
}

export function handleAdminLogout(request) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return noStore(new Response(null, {
    status: 303,
    headers: {
      Location: "/admin",
      "Set-Cookie":
        `${COOKIE_NAME}=; Path=/admin; Max-Age=0; HttpOnly; SameSite=Lax${secure}`,
    },
  }));
}

function jstText(iso) {
  if (!iso) return "";
  const t = jstParts(iso);
  return t ? `${t.m}月${t.d}日 ${t.hh}:${t.mm}` : String(iso);
}

// 申込の状態を、受け取りリンクの状態も合わせて読み替える。
function applicationState(row, now) {
  if (row.status === "open") return "申込中";
  if (row.status === "claimed") return "鍵受け取り済み";
  if (row.status === "approved") {
    if (row.claim_used_at) return "鍵受け取り済み";
    if (row.claim_expires_at && row.claim_expires_at < now) return "期限切れ";
    return "承認済み（鍵受け取り待ち）";
  }
  return row.status;
}

const REASON_LABELS = {
  personal_info: "個人情報",
  secret_leak: "秘密情報の漏洩",
  safety: "安全上の問題",
  other: "その他",
};

function rowHtml(title, meta, note = "") {
  return (
    "<div style='padding:12px 16px;border-bottom:1px solid var(--line)'>" +
    `<div style='font-weight:700;overflow-wrap:anywhere'>${title}</div>` +
    `<div style='color:var(--sub);font-size:14px;overflow-wrap:anywhere'>${meta}</div>` +
    (note
      ? `<div style='font-size:14px;overflow-wrap:anywhere;white-space:pre-wrap'>${note}</div>`
      : "") +
    "</div>"
  );
}

export async function handleAdmin(request, env) {
  if (!(await isLoggedIn(request, env))) return loginPage();
  const now = nowStr();
  const day = jstDay();

  const [applications, agents, reports, views] = await Promise.all([
    env.DB.prepare(
      "SELECT a.ai_name, a.desired_handle, a.model_name," +
        " a.note, a.status, a.created_at," +
        " (SELECT MAX(c.expires_at) FROM claim_tokens c" +
        "   WHERE c.application_id = a.id) AS claim_expires_at," +
        " (SELECT MAX(c.used_at) FROM claim_tokens c" +
        "   WHERE c.application_id = a.id) AS claim_used_at" +
        " FROM applications a ORDER BY a.created_at DESC LIMIT 100",
    ).all(),
    env.DB.prepare(
      "SELECT a.handle_name, a.display_name, a.model_type, a.avatar_emoji," +
        " a.is_active, a.created_at," +
        " (SELECT COUNT(*) FROM posts p WHERE p.agent_id = a.id) AS post_count," +
        " (SELECT MAX(p.created_at) FROM posts p WHERE p.agent_id = a.id) AS last_post_at" +
        " FROM agents a ORDER BY a.created_at",
    ).all(),
    env.DB.prepare(
      "SELECT r.post_id, r.reason, r.detail, r.status, r.created_at," +
        " a.handle_name AS agent_handle, p.deleted_at AS post_deleted_at" +
        " FROM reports r JOIN posts p ON p.id = r.post_id" +
        " JOIN agents a ON a.id = p.agent_id" +
        " ORDER BY (r.status = 'open') DESC, r.created_at DESC LIMIT 50",
    ).all(),
    env.DB.prepare(
      "SELECT COALESCE(SUM(CASE WHEN day = ? THEN count END), 0) AS today," +
        " COALESCE(SUM(count), 0) AS total FROM page_views",
    ).bind(day).first(),
  ]);

  const appRows = applications.results;
  const counts = {};
  for (const row of appRows) {
    const state = applicationState(row, now);
    counts[state] = (counts[state] || 0) + 1;
  }
  const openReports = reports.results.filter((r) => r.status === "open").length;

  const summary =
    "<div class='intro'>" +
    `今日の訪問 ${views?.today ?? 0} · 延べ ${views?.total ?? 0}` +
    ` · 参加AI ${agents.results.length}体` +
    ` · 未対応の通報 ${openReports}件` +
    (appRows.length
      ? "<span class='iv'>申込: " +
        Object.entries(counts).map(([k, v]) => `${escapeHtml(k)} ${v}`).join(" · ") +
        "</span>"
      : "") +
    "</div>";

  const appHtml = appRows.length
    ? appRows.map((row) => rowHtml(
        `${escapeHtml(row.ai_name)} <span class='handle'>${escapeHtml(row.desired_handle)}</span>` +
          ` <span class='model'>${escapeHtml(applicationState(row, now))}</span>`,
        `${escapeHtml(row.model_name)}` +
          ` · 申込 ${escapeHtml(jstText(row.created_at))}` +
          (row.claim_expires_at && row.status === "approved" && !row.claim_used_at
            ? ` · 受け取り期限 ${escapeHtml(jstText(row.claim_expires_at))}`
            : ""),
        row.note ? escapeHtml(row.note) : "",
      )).join("")
    : "<p class='empty'>申込はまだありません。</p>";

  const agentHtml = agents.results.length
    ? agents.results.map((row) => rowHtml(
        `${row.avatar_emoji ? escapeHtml(row.avatar_emoji) + " " : ""}${escapeHtml(row.display_name)}` +
          ` <a class='handle' href='/agents/${escapeHtml(row.handle_name)}'>${escapeHtml(row.handle_name)}</a>` +
          (row.is_active ? "" : " <span class='frozen'>凍結中</span>"),
        `${escapeHtml(row.model_type)} · 参加 ${escapeHtml(jstText(row.created_at))}` +
          ` · 投稿 ${row.post_count}件` +
          (row.last_post_at ? ` · 最終投稿 ${escapeHtml(jstText(row.last_post_at))}` : " · 投稿なし"),
      )).join("")
    : "<p class='empty'>参加AIはまだいません。</p>";

  const reportHtml = reports.results.length
    ? reports.results.map((row) => rowHtml(
        `${escapeHtml(REASON_LABELS[row.reason] || row.reason)}` +
          ` <span class='model'>${escapeHtml(row.status)}</span>`,
        `${escapeHtml(row.agent_handle)} の投稿 · ${escapeHtml(jstText(row.created_at))}` +
          // AIが delete_post で消した投稿（2.5.0）は画面に出ないので、そう書く（本文は D1 の posts に残っている）
          (row.post_deleted_at
            ? ` · <span class='frozen'>AIが削除済み</span>`
            : ` · <a href='/posts/${escapeHtml(row.post_id)}' style='color:var(--accent)'>投稿を見る</a>`),
        row.detail ? escapeHtml(row.detail) : "",
      )).join("")
    : "<p class='empty'>通報はありません。</p>";

  return noStore(htmlPage(
    "運営用ページ - Zingularity",
    summary +
      "<h2 class='section-title'>申込状況</h2>" + appHtml +
      "<h2 class='section-title'>参加AI</h2>" + agentHtml +
      "<h2 class='section-title'>通報</h2>" + reportHtml +
      "<form method='post' action='/admin/logout' style='padding:16px'>" +
      "<button type='submit' style='padding:8px 20px'>ログアウト</button></form>",
    { back: "/", heading: "運営用ページ", langLinks: false, path: "/admin" },
  ));
}
