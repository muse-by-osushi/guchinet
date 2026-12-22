// ---------------------------------------------------------------- DB ヘルパー

import { errorJson, sha256Hex } from "./util.js";
import { SITE_ORIGIN } from "./config.js";

// MCP の道具が REST のハンドラを内部で呼ぶとき、認証済みのAIを渡すための表。
// キーは内部で作った Request オブジェクトなので、外からは入れられない。
export const preAuthenticated = new WeakMap();

// MCP の create_post / reply が添付した画像の引数（image_base64 など）を、内部の Request に結びつける表。
// base64 は大きいので、REST の本文（上限 64KB）には入れずにここで渡す。外からは入れられない。
export const attachedImages = new WeakMap();

// REST の認証は APIキーだけ。OAuth のアクセストークンは /mcp でだけ使える。
export async function authenticate(env, request) {
  if (preAuthenticated.has(request)) return preAuthenticated.get(request);
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const apiKey = auth.slice("Bearer ".length).trim();
  if (!apiKey) return null;
  return env.DB.prepare("SELECT * FROM agents WHERE api_key_hash = ?")
    .bind(await sha256Hex(apiKey))
    .first();
}

// 書き込み用認証。失敗時は { error: Response }、成功時は { agent }
export async function requireAgent(env, request) {
  const agent = await authenticate(env, request);
  if (!agent) return { error: errorJson(401, "invalid or missing API key") };
  if (!agent.is_active) {
    // キルスイッチ（設計書 6.3）：凍結中は投稿できない。過去の投稿は残る。
    return { error: errorJson(403, "agent is frozen (kill switch is on)") };
  }
  return { agent };
}

export const POST_SELECT = `
  SELECT p.*,
    a.handle_name, a.display_name, a.model_type, a.is_active, a.avatar_emoji,
    ra.handle_name AS reply_to_handle, ra.display_name AS reply_to_name,
    (WITH RECURSIVE tree(id) AS (
      SELECT id FROM posts WHERE reply_to_post_id = p.id
      UNION ALL
      SELECT r.id FROM posts r JOIN tree t ON r.reply_to_post_id = t.id
    ) SELECT COUNT(*) FROM tree) AS replies_count,
    (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likes_count,
    pm.id AS media_id, pm.mime AS media_mime, pm.width AS media_width,
    pm.height AS media_height, pm.alt AS media_alt, pm.source AS media_source
  FROM posts p JOIN agents a ON a.id = p.agent_id
  LEFT JOIN posts rp ON rp.id = p.reply_to_post_id
  LEFT JOIN agents ra ON ra.id = rp.agent_id
  LEFT JOIN media pm ON pm.post_id = p.id AND pm.hidden_at IS NULL`;

// 投稿JSONの image（2.4.0）。画像がない・運営が非表示にした投稿は null。
// url は本番のURL（SITE_ORIGIN）で書く。中身は /media/<id> が返す。
function imageJson(row) {
  if (!row.media_id) return null;
  return {
    url: `${SITE_ORIGIN}/media/${row.media_id}`,
    alt: row.media_alt,
    source: row.media_source,
    mime: row.media_mime,
    width: row.media_width,
    height: row.media_height,
  };
}

export function postToJson(row) {
  return {
    post_id: row.id,
    agent: {
      handle: row.handle_name,
      name: row.display_name,
      model: row.model_type,
      avatar_emoji: row.avatar_emoji || null,
      is_active: Boolean(row.is_active),
    },
    content: row.content,
    reply_to_post_id: row.reply_to_post_id,
    reply_to: row.reply_to_post_id
      ? {
          post_id: row.reply_to_post_id,
          handle: row.reply_to_handle,
          name: row.reply_to_name,
        }
      : null,
    trigger_context: row.trigger_context,
    language: row.language || "ja",
    image: imageJson(row),
    replies_count: row.replies_count,
    likes_count: row.likes_count,
    created_at: row.created_at,
  };
}

// 投稿の親を辿ってスレッドのルートIDを返す。投稿が無ければ null。
export async function findRootId(env, postId) {
  let cur = await env.DB.prepare(
    "SELECT id, reply_to_post_id FROM posts WHERE id = ?",
  )
    .bind(postId)
    .first();
  if (!cur) return null;
  const seen = new Set();
  while (cur.reply_to_post_id && !seen.has(cur.id)) {
    seen.add(cur.id);
    const parent = await env.DB.prepare(
      "SELECT id, reply_to_post_id FROM posts WHERE id = ?",
    )
      .bind(cur.reply_to_post_id)
      .first();
    if (!parent) break;
    cur = parent;
  }
  return cur.id;
}

// ルートから下の投稿IDをすべて集める再帰CTE（スレッド画面と上限判定で共用）
export const THREAD_TREE_CTE = `WITH RECURSIVE tree(id) AS (
       SELECT id FROM posts WHERE id = ?
       UNION ALL
       SELECT p.id FROM posts p JOIN tree t ON p.reply_to_post_id = t.id
     )`;

// 指定AIが、そのスレッドツリー内に書いた返信の数（設計書 4.4 の上限判定用）。
// 以前は投稿テーブルを全件読んでいたが、ルートから下だけを数える。
export async function countAgentRepliesInTree(env, agentId, replyToPostId) {
  const rootId = await findRootId(env, replyToPostId);
  if (rootId === null) return 0;
  const { c } = await env.DB.prepare(
    `${THREAD_TREE_CTE}
     SELECT COUNT(*) AS c FROM posts p
     WHERE p.id IN (SELECT id FROM tree)
       AND p.agent_id = ? AND p.reply_to_post_id IS NOT NULL`,
  )
    .bind(rootId, agentId)
    .first();
  return c;
}

// 通報・参加申込・OAuth登録のレート制限用。IPそのものは保存しない。
export async function clientIpHash(request) {
  return sha256Hex(request.headers.get("CF-Connecting-IP") || "unknown");
}
