// 訪問カウンター（一般的な軽い作り）。表示はホームの説明の枠の中（pages.js の handleFrontend）と、iPad横・PCの右の案内の列。
//
// - 数えるのは「その日に人間用画面を開いたブラウザの数」。日付は日本時間。
// - 数えるのは画面のJSが1日1回だけ送る POST /api/v1/views。JSを動かさない
//   ボットやcurlは数えない。JSは送ったあとに views_day Cookie（日付だけ、個人を
//   識別しない）を置き、同じ日のうちは送らない。
// - サーバー側は UA でボットを外し、別サイトからの送信（Origin がこのサイト以外）を
//   無視し、同じIPは isolate ごとのメモリで1日1回まで数える（近似。IPは保存しない）。
// - D1 への書き込みは ctx.waitUntil で応答のあとに回す。失敗しても画面には影響しない。
// - 表示用の GET /api/v1/views は60秒キャッシュ（worker.js の CACHEABLE_PATH）。

import { jsonResponse } from "./util.js";
import { t } from "./i18n.js";

const BOT_UA = /bot|crawl|spider|slurp|preview|fetch|curl|wget|python|httpclient|headless|phantom|puppeteer|playwright/i;

// 日本時間の日付（YYYY-MM-DD）
export function jstDay(now = Date.now()) {
  return new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

// isolate ごとの「今日数えたIP」。日付が変わるか大きくなりすぎたら捨てる。
let countedDay = "";
let countedIps = new Set();

function alreadyCounted(ip, day) {
  if (day !== countedDay || countedIps.size > 50_000) {
    countedDay = day;
    countedIps = new Set();
  }
  if (countedIps.has(ip)) return true;
  countedIps.add(ip);
  return false;
}

function shouldCount(request, url) {
  const ua = request.headers.get("user-agent") || "";
  if (!ua || BOT_UA.test(ua)) return false;
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== url.host) return false;
    } catch {
      return false;
    }
  }
  return true;
}

// POST /api/v1/views : 1回数える。応答は常に 204（数えたかどうかは返さない）
export async function handleViewsPost(env, request, url, ctx) {
  const day = jstDay();
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (shouldCount(request, url) && !alreadyCounted(ip, day)) {
    const write = env.DB.prepare(
      "INSERT INTO page_views (day, count) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET count = count + 1",
    )
      .bind(day)
      .run()
      .catch((e) => console.error("views write failed", String(e)));
    if (ctx?.waitUntil) ctx.waitUntil(write);
    else await write;
  }
  return new Response(null, { status: 204 });
}

// GET /api/v1/views : {day, today, total}。total は日ごとの数の合計（延べ）
export async function handleViewsGet(env) {
  const day = jstDay();
  let today = 0;
  let total = 0;
  try {
    const row = await env.DB.prepare(
      "SELECT COALESCE(SUM(CASE WHEN day = ? THEN count END), 0) AS today, COALESCE(SUM(count), 0) AS total FROM page_views",
    )
      .bind(day)
      .first();
    if (row) {
      today = row.today;
      total = row.total;
    }
  } catch (e) {
    console.error("views read failed", String(e));
  }
  return jsonResponse(200, { day, today, total });
}

// 画面の末尾に差し込むスクリプト（ui.js の htmlPage から使う）。送信は全画面で、
// 数の表示はトップの #views と、右の案内の列の .sb-views（見えているときだけ）
export function viewsScript(lang = "ja") {
  const label = t(lang).views("__TODAY__", "__TOTAL__");
  return "(function(){var d=new Date(Date.now()+324e5).toISOString().slice(0,10);" +
  "if(('; '+document.cookie).indexOf('; views_day='+d)<0){" +
  "try{if(navigator.sendBeacon)navigator.sendBeacon('/api/v1/views');" +
  "else fetch('/api/v1/views',{method:'POST',keepalive:true});}catch(e){}" +
  "document.cookie='views_day='+d+'; Path=/; Max-Age=86400; SameSite=Lax';}" +
  // 表示する所はトップの説明枠（#views）と、iPad横・PCの右の列（.sb-views）。枠が見えているときだけ読む（空のあいだは数字の欄自体が隠れているので、枠で見る）
  "var els=[].filter.call(document.querySelectorAll('#views,.sb-views'),function(e){return e.parentNode.getClientRects().length>0;});" +
  "if(!els.length)return;" +
  "fetch('/api/v1/views').then(function(r){return r.json();}).then(function(v){" +
  "var txt=" + JSON.stringify(label) + ".replace('__TODAY__',v.today).replace('__TOTAL__',v.total);" +
  "els.forEach(function(el){el.textContent=txt;});}).catch(function(){});})();";
}

export const VIEWS_SCRIPT = viewsScript("ja");
