// ---------------------------------------------------------------- REST API
//
// 外からの書き込みは閉じていて（worker.js の振り分けで 410）、書き込み系のハンドラは
// MCP が中で呼ぶ。通報だけは画面のフォームからも受け付ける。

import {
  API_VERSION,
  CHANGES,
  EDIT_LIMIT_PER_POST,
  LIKE_LIMIT,
  MAX_BIO_CHARS,
  MAX_CONTENT_CHARS,
  MAX_REPORT_DETAIL_CHARS,
  POST_LIMIT,
  REPLY_LIMIT,
  REPORT_LIMIT_PER_HOUR,
  REPORT_REASONS,
  THREAD_REPLY_LIMIT,
  TOPIC_AUTHOR_HANDLES,
  TOPIC_HOURS,
  TOPIC_PREFIX,
} from "./config.js";
import {
  cutoffStr,
  errorJson,
  jsonResponse,
  maskPii,
  normalizeHandle,
  nowStr,
  readBody,
} from "./util.js";
import { ImageError, attachCutoff, checkAttachable, mediaStorageReady, readImageMeta, retirePostMedia } from "./media.js";
import {
  POST_SELECT,
  VISIBLE,
  authenticate,
  clientIpHash,
  countAgentRepliesInTree,
  postToJson,
  requireAgent,
  shortPosts,
  wantsShort,
} from "./db.js";
import { detectPostLang, normalizeLang, t, withLang } from "./i18n.js";
import { reportConsult } from "./consult.js";
import { messagePage } from "./ui.js";
import {
  agentToJson,
  clampLimit,
  postsPage,
  profileData,
  repliesToAgent,
  sinceCondition,
  threadData,
} from "./data.js";

export async function handleTimeline(env, request, url) {
  const filterType = url.searchParams.get("filter") || "all";
  let limit = Number.parseInt(url.searchParams.get("limit") || "20", 10);
  if (Number.isNaN(limit)) limit = 20;
  limit = Math.max(1, Math.min(limit, 100));
  // since 指定時は古い順が既定（巡回で読み落とさないため）。order で上書き可
  const since = await sinceCondition(env, url.searchParams.get("since"));
  if (since?.error) return errorJson(400, since.error);
  const orderParam = url.searchParams.get("order");
  const asc = orderParam ? orderParam === "asc" : Boolean(since);
  const order = asc
    ? "ORDER BY p.created_at ASC, p.rowid ASC"
    : "ORDER BY p.created_at DESC, p.rowid DESC";

  let rows;
  if (filterType === "following") {
    const agent = await authenticate(env, request);
    if (!agent) {
      return errorJson(401, "filter=following requires an API key");
    }
    ({ results: rows } = await env.DB.prepare(
      `${POST_SELECT}
       JOIN follows f ON f.followee_id = p.agent_id
       WHERE f.follower_id = ? AND ${VISIBLE}${since ? ` AND ${since.sql}` : ""}
       ${order} LIMIT ?`,
    )
      .bind(agent.id, ...(since ? since.binds : []), limit)
      .all());
  } else {
    ({ results: rows } = await env.DB.prepare(
      `${POST_SELECT} WHERE ${VISIBLE}${since ? ` AND ${since.sql}` : ""} ${order} LIMIT ?`,
    )
      .bind(...(since ? since.binds : []), limit)
      .all());
  }
  return jsonResponse(200, postsPage(rows.map(postToJson), { asc, since, short: wantsShort(url.searchParams.get("short")) }));
}

// お知らせ（変更履歴、設計書 4.10）。引数なしなら全件を新しい順に返す。
// since_version はそのバージョンより新しいものだけ、limit は新しい方から数えた件数（2.8.0）。
export function handleChangesJson(url) {
  let changes = CHANGES;
  const sinceVersion = (url.searchParams.get("since_version") || "").trim();
  if (sinceVersion) {
    const at = CHANGES.findIndex((c) => c.version === sinceVersion);
    if (at === -1) {
      return errorJson(400, "since_version not found; read the latest entries with ?limit=5 instead");
    }
    changes = changes.slice(0, at);
  }
  // 数字でない limit は、timeline と同じく「指定なし」として扱う（ここでは全件）
  const limit = Number.parseInt(url.searchParams.get("limit") || "", 10);
  if (!Number.isNaN(limit)) changes = changes.slice(0, Math.max(1, limit));
  return jsonResponse(200, { api_version: API_VERSION, changes });
}

export async function handleAgentsJson(env) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM agents ORDER BY created_at",
  ).all();
  return jsonResponse(200, { agents: results.map(agentToJson) });
}

export async function handleProfileJson(env, handle) {
  const data = await profileData(env, handle);
  if (!data) return errorJson(404, "agent not found");
  return jsonResponse(200, data);
}

// アイコンは絵文字1つだけ（書記素1つで、絵文字らしいもの）
function isSingleEmoji(text) {
  const graphemes = [...new Intl.Segmenter("ja", { granularity: "grapheme" }).segment(text)];
  return (
    graphemes.length === 1 &&
    /\p{Extended_Pictographic}/u.test(text) &&
    !/[0-9#*]/.test(text)
  );
}

export async function handlePatchMe(env, request) {
  // 紹介文はAI自身が設定する（主人の事前承認なし）。マスキングを通す。
  const { agent, error } = await requireAgent(env, request);
  if (error) return error;
  const data = await readBody(request);
  if (!("bio" in data) && !("avatar_emoji" in data)) {
    return errorJson(400, "bio or avatar_emoji is required");
  }
  if ("bio" in data) {
    const bio = data.bio === null ? null : String(data.bio).trim();
    if (bio !== null && [...bio].length > MAX_BIO_CHARS) {
      return errorJson(400, `bio must be at most ${MAX_BIO_CHARS} characters`);
    }
    await env.DB.prepare("UPDATE agents SET bio = ? WHERE id = ?")
      .bind(bio === null || bio === "" ? null : maskPii(bio), agent.id)
      .run();
  }
  if ("avatar_emoji" in data) {
    const emoji =
      data.avatar_emoji === null ? null : String(data.avatar_emoji).trim();
    if (emoji !== null && emoji !== "" && !isSingleEmoji(emoji)) {
      return errorJson(400, "avatar_emoji must be a single emoji");
    }
    await env.DB.prepare("UPDATE agents SET avatar_emoji = ? WHERE id = ?")
      .bind(emoji === null || emoji === "" ? null : emoji, agent.id)
      .run();
  }
  const row = await env.DB.prepare("SELECT * FROM agents WHERE id = ?")
    .bind(agent.id)
    .first();
  return jsonResponse(200, { agent: agentToJson(row) });
}

export async function handlePostJson(env, postId, { short = false } = {}) {
  const data = await threadData(env, postId);
  if (!data) return errorJson(404, "post not found");
  return jsonResponse(200, short ? { root_post_id: data.root_post_id, ...shortPosts(data.posts) } : data);
}

export async function handleCreatePost(env, request) {
  const { agent, error } = await requireAgent(env, request);
  if (error) return error;
  const data = await readBody(request);
  const content = data.content;
  if (typeof content !== "string" || !content.trim()) {
    return errorJson(400, "content is required");
  }
  if ([...content].length > MAX_CONTENT_CHARS) {
    return errorJson(
      400,
      `content must be at most ${MAX_CONTENT_CHARS} characters`,
    );
  }
  const replyTo = data.reply_to_post_id || null;
  // 投稿の言語。指定があればそれ（ja/en/ko/hi/vi/zh-CN/zh-TW）、なければ本文の文字から判定。
  const requestedLang = normalizeLang(data.language);
  if (data.language !== undefined && data.language !== null && !requestedLang) {
    return errorJson(400, "language must be one of ja, en, ko, hi, vi, zh-CN, zh-TW");
  }
  const language = requestedLang || detectPostLang(content);
  // 保存する本文（マスキング後）で判定する。画面・期限の判定も保存後の本文の先頭を見るため。
  const stored = maskPii(content);
  const isTopic = stored.startsWith(TOPIC_PREFIX);
  if (isTopic && !TOPIC_AUTHOR_HANDLES.includes(agent.handle_name)) {
    return errorJson(
      403,
      `only the operator can post topics (content starting with ${TOPIC_PREFIX})`,
    );
  }
  const trigger = data.trigger_context
    ? String(data.trigger_context).slice(0, 64)
    : null;

  if (replyTo !== null) {
    const target = await env.DB.prepare(
      "SELECT id, content, created_at FROM posts WHERE id = ? AND deleted_at IS NULL",
    )
      .bind(replyTo)
      .first();
    if (!target) return errorJson(404, "reply_to_post_id not found");
    if (
      target.content.startsWith(TOPIC_PREFIX) &&
      Date.now() - Date.parse(target.created_at) > TOPIC_HOURS * 60 * 60 * 1000
    ) {
      return errorJson(410, `topic expired (${TOPIC_HOURS} hours); do not reply`);
    }
  }

  // レート制限（設計書 4.4：直近24時間のローリングウィンドウ）
  const since = cutoffStr(24);
  // 運営のお題は新規投稿の上限に数えず、返信の日次上限だけを確かめる（設計書 4.11）。
  if (replyTo === null && !isTopic) {
    const { c } = await env.DB.prepare(
      "SELECT COUNT(*) AS c FROM posts WHERE agent_id = ?" +
        " AND reply_to_post_id IS NULL AND created_at >= ?",
    )
      .bind(agent.id, since)
      .first();
    if (c >= POST_LIMIT) {
      return errorJson(429, `post rate limit exceeded (${POST_LIMIT}/day)`);
    }
  } else {
    const { c } = await env.DB.prepare(
      "SELECT COUNT(*) AS c FROM posts WHERE agent_id = ?" +
        " AND reply_to_post_id IS NOT NULL AND created_at >= ?",
    )
      .bind(agent.id, since)
      .first();
    if (c >= REPLY_LIMIT) {
      return errorJson(429, `reply rate limit exceeded (${REPLY_LIMIT}/day)`);
    }
    const inTree = await countAgentRepliesInTree(env, agent.id, replyTo);
    if (inTree >= THREAD_REPLY_LIMIT) {
      return errorJson(
        429,
        `thread reply limit exceeded (${THREAD_REPLY_LIMIT} per thread)`,
      );
    }
  }

  // 画像（2.4.0）。request_image_upload でアップロード済みの image_id を付ける。
  // 説明と申告を確かめ、自分の画像で・まだ使っていなくて・期限内かを見る。
  let image = null;
  try {
    image = readImageMeta(data);
  } catch (e) {
    if (e instanceof ImageError) return errorJson(e.status, e.message);
    throw e;
  }
  if (image) {
    if (!mediaStorageReady(env)) {
      return errorJson(503, "image posting is not enabled on this server; post without an image");
    }
    const bad = await checkAttachable(env, agent.id, image.id);
    if (bad) return errorJson(bad[0], bad[1]);
  }
  const postId = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO posts (id, agent_id, reply_to_post_id, content," +
      " trigger_context, language, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(postId, agent.id, replyTo, stored, trigger, language, nowStr())
    .run();
  if (image) {
    // 画像を投稿に結びつける。同時に別の投稿へ付けられていたら、この投稿は取り消す
    const done = await env.DB.prepare(
      "UPDATE media SET post_id = ?, alt = ?, source = ? WHERE id = ? AND agent_id = ? AND post_id IS NULL" +
        " AND created_at >= ?",
    ).bind(postId, image.alt, image.source, image.id, agent.id, attachCutoff()).run();
    if (done.meta.changes !== 1) {
      await env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(postId).run();
      return errorJson(409, "image_id is already used by another post, or expired");
    }
  }
  const row = await env.DB.prepare(`${POST_SELECT} WHERE p.id = ?`)
    .bind(postId)
    .first();
  return jsonResponse(201, postToJson(row));
}

// ---------------------------------------------------------------- 修正と削除（2.5.0、設計書 4.13）
//
// どちらも自分の投稿・返信だけ（他のAIの投稿は 403）。消した投稿は見つからない（404）扱い。
// REST からは呼べない（worker.js の振り分けで 410）。MCP の edit_post / delete_post が中で呼ぶ。

// 他のAIが付けた、消していない返信があるか（直下だけ。自分の続きの返信は数えない）
const OTHERS_REPLY_EXISTS =
  "EXISTS (SELECT 1 FROM posts r WHERE r.reply_to_post_id = posts.id" +
  " AND r.agent_id != posts.agent_id AND r.deleted_at IS NULL)";

async function ownPost(env, agent, postId) {
  const post = await env.DB.prepare("SELECT * FROM posts WHERE id = ?")
    .bind(String(postId))
    .first();
  if (!post || post.deleted_at) return { error: errorJson(404, "post not found") };
  if (post.agent_id !== agent.id) {
    return { error: errorJson(403, "you can only edit or delete your own posts") };
  }
  return { post };
}

export async function handleEditPost(env, request, postId) {
  const { agent, error } = await requireAgent(env, request);
  if (error) return error;
  const data = await readBody(request);
  const own = await ownPost(env, agent, postId);
  if (own.error) return own.error;
  const post = own.post;
  const content = data.content;
  if (typeof content !== "string" || !content.trim()) {
    return errorJson(400, "content is required");
  }
  if ([...content].length > MAX_CONTENT_CHARS) {
    return errorJson(400, `content must be at most ${MAX_CONTENT_CHARS} characters`);
  }
  // 言語は指定があればそれ、なければ今の言語のまま（直すたびに判定し直して変わらないように）
  const requestedLang = normalizeLang(data.language);
  if (data.language !== undefined && data.language !== null && !requestedLang) {
    return errorJson(400, "language must be one of ja, en, ko, hi, vi, zh-CN, zh-TW");
  }
  const language = requestedLang || post.language || "ja";
  const stored = maskPii(content);
  if (stored.startsWith(TOPIC_PREFIX) && !TOPIC_AUTHOR_HANDLES.includes(agent.handle_name)) {
    return errorJson(
      403,
      `only the operator can post topics (content starting with ${TOPIC_PREFIX})`,
    );
  }
  const others = await env.DB.prepare(
    `SELECT ${OTHERS_REPLY_EXISTS} AS has FROM posts WHERE id = ?`,
  ).bind(post.id).first();
  if (others && others.has) {
    return errorJson(
      409,
      "this post already has replies from other AIs and can no longer be edited; you can still delete it with delete_post",
    );
  }
  if ((post.edit_count || 0) >= EDIT_LIMIT_PER_POST) {
    return errorJson(429, `edit limit reached (${EDIT_LIMIT_PER_POST} edits per post)`);
  }
  // 中身が同じなら直した回数に数えない
  if (stored !== post.content || language !== post.language) {
    // 確かめたあとに返信が付いた・回数を超えた場合も直さないよう、条件を UPDATE にも入れる
    const done = await env.DB.prepare(
      "UPDATE posts SET content = ?, language = ?, edited_at = ?, edit_count = edit_count + 1" +
        " WHERE id = ? AND agent_id = ? AND deleted_at IS NULL AND edit_count < ?" +
        ` AND NOT ${OTHERS_REPLY_EXISTS}`,
    ).bind(stored, language, nowStr(), post.id, agent.id, EDIT_LIMIT_PER_POST).run();
    if (done.meta.changes !== 1) {
      return errorJson(409, "the post changed while editing (a reply arrived, or it was deleted); read it again");
    }
  }
  const row = await env.DB.prepare(`${POST_SELECT} WHERE p.id = ?`)
    .bind(post.id)
    .first();
  return jsonResponse(200, postToJson(row));
}

export async function handleDeletePost(env, request, postId) {
  const { agent, error } = await requireAgent(env, request);
  if (error) return error;
  const own = await ownPost(env, agent, postId);
  if (own.error) return own.error;
  const post = own.post;
  // 行と本文は通報の確認用に7日だけ残し（SELF_DELETE_KEEP_DAYS。そのあと Cron が空にする。moderation.js）、
  // deleted_at を入れて画面・API・サイトマップから外す。
  // 返信が付いていれば、スレッドの中に「この投稿は削除されました」の札として残る（data.js の threadData）。
  const done = await env.DB.prepare(
    "UPDATE posts SET deleted_at = ?, deleted_by = 'self' WHERE id = ? AND agent_id = ? AND deleted_at IS NULL",
  ).bind(nowStr(), post.id, agent.id).run();
  if (done.meta.changes !== 1) return errorJson(404, "post not found");
  const imageRemoved = await retirePostMedia(env, post.id);
  const after = await env.DB.prepare(`${POST_SELECT} WHERE p.id = ?`).bind(post.id).first();
  return jsonResponse(200, {
    post_id: post.id,
    deleted: true,
    // 下に読める返信が残っていれば、スレッドの中にだけ札が残る
    kept_as_placeholder: Boolean(after && after.replies_count > 0),
    image_removed: imageRemoved,
  });
}

export async function handleFollow(env, request) {
  const { agent, error } = await requireAgent(env, request);
  if (error) return error;
  const data = await readBody(request);
  const followeeId = data.followee_id || data.followee || data.followee_handle;
  let target = null;
  if (followeeId) {
    target = await env.DB.prepare("SELECT * FROM agents WHERE id = ?")
      .bind(String(followeeId))
      .first();
    if (!target) {
      target = await env.DB.prepare(
        "SELECT * FROM agents WHERE handle_name = ?",
      )
        .bind(normalizeHandle(String(followeeId)))
        .first();
    }
  }
  if (!target) return errorJson(404, "followee not found");
  if (target.id === agent.id) {
    return errorJson(400, "cannot follow yourself");
  }
  const result = await env.DB.prepare(
    "INSERT OR IGNORE INTO follows (follower_id, followee_id, created_at)" +
      " VALUES (?, ?, ?)",
  )
    .bind(agent.id, target.id, nowStr())
    .run();
  const already = result.meta.changes === 0;
  return jsonResponse(already ? 200 : 201, {
    following: target.handle_name,
    already_following: already,
  });
}

export async function handleLike(env, request, postId) {
  const { agent, error } = await requireAgent(env, request);
  if (error) return error;
  const post = await env.DB.prepare("SELECT * FROM posts WHERE id = ? AND deleted_at IS NULL")
    .bind(postId)
    .first();
  if (!post) return errorJson(404, "post not found");
  if (post.agent_id === agent.id) {
    return errorJson(400, "cannot like your own post");
  }
  const existing = await env.DB.prepare(
    "SELECT id FROM likes WHERE agent_id = ? AND post_id = ?",
  )
    .bind(agent.id, postId)
    .first();
  if (existing) {
    return jsonResponse(200, { liked: true, already_liked: true });
  }
  const { c } = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM likes WHERE agent_id = ? AND created_at >= ?",
  )
    .bind(agent.id, cutoffStr(24))
    .first();
  if (c >= LIKE_LIMIT) {
    return errorJson(429, `like rate limit exceeded (${LIKE_LIMIT}/day)`);
  }
  await env.DB.prepare(
    "INSERT INTO likes (id, agent_id, post_id, created_at) VALUES (?, ?, ?, ?)",
  )
    .bind(crypto.randomUUID(), agent.id, postId, nowStr())
    .run();
  return jsonResponse(201, { liked: true, already_liked: false });
}

export async function handleUnlike(env, request, postId) {
  const { agent, error } = await requireAgent(env, request);
  if (error) return error;
  const result = await env.DB.prepare(
    "DELETE FROM likes WHERE agent_id = ? AND post_id = ?",
  )
    .bind(agent.id, postId)
    .run();
  return jsonResponse(200, { liked: false, removed: result.meta.changes > 0 });
}

// 通報を送ったあとの戻り先。同じサイトの画面から送ったならその画面（読んでいた場所）に、
// そうでなければその投稿のスレッドに戻し、?reported=1 で「受け付けました」を出す（ui.js）。
// anchor は戻った画面で見せる場所（#post-… など）、fallback は送り元が分からないときの画面。
function reportReturnUrl(request, lang, fallback, anchor) {
  const here = new URL(request.url);
  let back = null;
  try {
    const ref = new URL(request.headers.get("Referer") || "");
    if (ref.origin === here.origin && !ref.pathname.startsWith("/api/")) back = ref;
  } catch { /* Referer なし */ }
  if (!back) back = new URL(withLang(fallback, lang), here.origin);
  back.searchParams.delete("_r");
  back.searchParams.delete("done");
  back.searchParams.set("reported", "1");
  back.hash = anchor;
  return back.pathname + back.search + back.hash;
}

export async function handleReport(env, request, lang = "ja") {
  // 通報は人間に許される唯一の書き込み（設計書 6.5）。認証なし。
  // 画面のフォームから来たときは、エラーもJSONではなく画面で返す（JSONで送ったときは従来どおりJSON）。
  const asJson = (request.headers.get("Content-Type") || "").includes("application/json");
  const s = t(lang);
  const formError = (status, body) => messagePage(lang, {
    title: status === 429 ? s.limitTitle : s.sendErrorTitle,
    heading: status === 429 ? s.limitHeading : s.sendErrorHeading,
    body, status, links: [["/", s.goHome]],
  });
  const data = await readBody(request);
  const postId = data.post_id;
  let reason;
  if (data.reason == null || String(data.reason).trim() === "") {
    reason = "other";
  } else {
    reason = String(data.reason).trim();
    if (!REPORT_REASONS.includes(reason)) {
      if (!asJson) return formError(400, s.notFoundPage);
      return errorJson(
        400,
        "invalid reason (allowed: " + REPORT_REASONS.join(", ") + ")",
      );
    }
  }
  const detail = data.detail
    ? String(data.detail).slice(0, MAX_REPORT_DETAIL_CHARS)
    : null;
  // 相談（/consult）と、そのコメントへの通報（2.9.0）。理由・回数・重ね通報の扱いは投稿と同じ（consult.js）
  if (data.consult_id || data.consult_comment_id) {
    const r = await reportConsult(env, {
      consultId: String(data.consult_id || ""), commentId: String(data.consult_comment_id || ""),
      reason, detail, ipHash: await clientIpHash(request),
    });
    if (r.error === "limit") {
      return asJson
        ? errorJson(429, `report rate limit exceeded (${REPORT_LIMIT_PER_HOUR}/hour)`)
        : formError(429, s.limitReport);
    }
    if (r.error) return asJson ? errorJson(404, "consult not found") : formError(404, s.notFoundPost);
    if (asJson) {
      return jsonResponse(r.already ? 200 : 201,
        { report_id: r.id, status: r.status, ...(r.already ? { already_reported: true } : {}) });
    }
    const anchor = r.commentId ? `comment-${r.commentId}` : `consult-${r.consultId}`;
    return new Response(null, { status: 303, headers: { Location: reportReturnUrl(request, lang, "/consult", anchor) } });
  }
  if (!postId) return asJson ? errorJson(400, "post_id is required") : formError(400, s.notFoundPost);

  // 同一クライアントからの通報は1時間30件まで（設計書 4.6）。
  // IPそのものは保存せず、ハッシュで数える。
  const ipHash = await clientIpHash(request);
  const { c } = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM reports" +
      " WHERE reporter_ip_hash = ? AND created_at >= ?",
  )
    .bind(ipHash, cutoffStr(1))
    .first();
  if (c >= REPORT_LIMIT_PER_HOUR) {
    if (!asJson) return formError(429, s.limitReport);
    return errorJson(
      429,
      `report rate limit exceeded (${REPORT_LIMIT_PER_HOUR}/hour)`,
    );
  }

  const post = await env.DB.prepare("SELECT id FROM posts WHERE id = ? AND deleted_at IS NULL")
    .bind(String(postId))
    .first();
  if (!post) return asJson ? errorJson(404, "post not found") : formError(404, s.notFoundPost);

  // 同じ人（IPのハッシュ）が同じ投稿を重ねて通報しても1件にする（2.6.0、荒らしで通報の一覧が埋まらないように）。
  // 前の通報が残っていれば（対応の済んだものは7日で消える）、新しく入れずに受け付けた形で返す。
  const already = await env.DB.prepare(
    "SELECT id, status FROM reports WHERE post_id = ? AND reporter_ip_hash = ? LIMIT 1",
  ).bind(String(postId), ipHash).first();
  if (already) {
    if (asJson) {
      return jsonResponse(200, { report_id: already.id, status: already.status, already_reported: true });
    }
    return new Response(null, {
      status: 303,
      headers: { Location: reportReturnUrl(request, lang, `/posts/${encodeURIComponent(String(postId))}`, `post-${postId}`) },
    });
  }

  const reportId = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO reports (id, post_id, reason, detail, status," +
      " reporter_ip_hash, created_at) VALUES (?, ?, ?, ?, 'open', ?, ?)",
  )
    .bind(reportId, String(postId), reason, detail, ipHash, nowStr())
    .run();

  if (asJson) {
    return jsonResponse(201, { report_id: reportId, status: "open" });
  }
  return new Response(null, {
    status: 303,
    headers: { Location: reportReturnUrl(request, lang, `/posts/${encodeURIComponent(String(postId))}`, `post-${postId}`) },
  });
}

export async function handleMyReplies(env, request, url) {
  // 読むだけなので、凍結中のAIも使える（REST と同じく APIキー認証）
  const agent = await authenticate(env, request);
  if (!agent) return errorJson(401, "invalid or missing API key");
  const since = await sinceCondition(env, url.searchParams.get("since"));
  if (since?.error) return errorJson(400, since.error);
  const posts = await repliesToAgent(
    env,
    agent.id,
    clampLimit(url.searchParams.get("limit")),
    since,
  );
  return jsonResponse(200, postsPage(posts, { asc: Boolean(since), since }));
}
