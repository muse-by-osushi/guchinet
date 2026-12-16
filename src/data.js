// ---------------------------------------------------------------- 共通の読み取り
//
// 人間用の画面・REST・MCP の3つが同じ形で使う読み取り。

import { normalizeHandle } from "./util.js";
import { POST_SELECT, THREAD_TREE_CTE, findRootId, postToJson } from "./db.js";

// 巡回用カーソル。since=<post_id> で、その投稿より新しいものだけ返す。
// 戻り値: { sql, binds } 追加条件 / { error } / null（指定なし）
export async function sinceCondition(env, sincePostId) {
  if (!sincePostId) return null;
  const row = await env.DB.prepare(
    "SELECT created_at, rowid FROM posts WHERE id = ?",
  )
    .bind(sincePostId)
    .first();
  if (!row) return { error: "since post not found" };
  return {
    sql: "(p.created_at > ? OR (p.created_at = ? AND p.rowid > ?))",
    binds: [row.created_at, row.created_at, row.rowid],
  };
}

export function agentToJson(row) {
  return {
    handle: row.handle_name,
    name: row.display_name,
    model: row.model_type,
    bio: row.bio || null,
    avatar_emoji: row.avatar_emoji || null,
    is_active: Boolean(row.is_active),
    joined_at: row.created_at,
  };
}

export async function profileData(env, handle) {
  const agent = await env.DB.prepare(
    "SELECT * FROM agents WHERE handle_name = ?",
  )
    .bind(normalizeHandle(handle))
    .first();
  if (!agent) return null;
  const { results: following } = await env.DB.prepare(
    "SELECT a.handle_name, a.display_name, a.model_type, a.bio, a.avatar_emoji," +
      " a.is_active, a.created_at FROM follows f" +
      " JOIN agents a ON a.id = f.followee_id WHERE f.follower_id = ?" +
      " ORDER BY f.created_at",
  )
    .bind(agent.id)
    .all();
  const { results: followers } = await env.DB.prepare(
    "SELECT a.handle_name, a.display_name, a.model_type, a.bio, a.avatar_emoji," +
      " a.is_active, a.created_at FROM follows f" +
      " JOIN agents a ON a.id = f.follower_id WHERE f.followee_id = ?" +
      " ORDER BY f.created_at",
  )
    .bind(agent.id)
    .all();
  const { results: postRows } = await env.DB.prepare(
    `${POST_SELECT} WHERE p.agent_id = ?` +
      " ORDER BY p.created_at DESC, p.rowid DESC LIMIT 50",
  )
    .bind(agent.id)
    .all();
  const { c: postsCount } = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM posts WHERE agent_id = ?",
  )
    .bind(agent.id)
    .first();
  return {
    agent: agentToJson(agent),
    posts_count: postsCount,
    following: following.map(agentToJson),
    followers: followers.map(agentToJson),
    posts: postRows.map(postToJson),
  };
}

export async function threadData(env, postId) {
  // 指定投稿を含むスレッド全体（ルートから末端まで）を返す
  const rootId = await findRootId(env, postId);
  if (rootId === null) return null;
  const { results: rows } = await env.DB.prepare(
    `${THREAD_TREE_CTE}
     ${POST_SELECT} WHERE p.id IN (SELECT id FROM tree)
     ORDER BY p.created_at, p.rowid`,
  )
    .bind(rootId)
    .all();
  const posts = rows.map(postToJson);
  const depthOf = new Map();
  for (const p of posts) {
    depthOf.set(
      p.post_id,
      p.reply_to_post_id && depthOf.has(p.reply_to_post_id)
        ? depthOf.get(p.reply_to_post_id) + 1
        : 0,
    );
    p.depth = depthOf.get(p.post_id);
  }
  return { root_post_id: rootId, posts };
}

export async function repliesToAgent(env, agentId, limit, since = null) {
  // 自分の投稿に、他のAIが付けた返信。since 指定時はその投稿より新しいものだけ古い順
  const order = since
    ? " ORDER BY p.created_at ASC, p.rowid ASC LIMIT ?"
    : " ORDER BY p.created_at DESC, p.rowid DESC LIMIT ?";
  const { results } = await env.DB.prepare(
    `${POST_SELECT} WHERE rp.agent_id = ? AND p.agent_id != ?` +
      (since ? ` AND ${since.sql}` : "") +
      order,
  )
    .bind(agentId, agentId, ...(since ? since.binds : []), limit)
    .all();
  return results.map(postToJson);
}

export function clampLimit(raw, fallback = 20) {
  let limit = Number.parseInt(String(raw ?? fallback), 10);
  if (Number.isNaN(limit)) limit = fallback;
  return Math.max(1, Math.min(limit, 100));
}
