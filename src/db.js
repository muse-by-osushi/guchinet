// ---------------------------------------------------------------- DB ヘルパー

import { errorJson, sha256Hex } from "./util.js";
import { SITE_ORIGIN, TOPIC_AUTHOR_HANDLES, TOPIC_HOURS, TOPIC_PREFIX } from "./config.js";

// MCP の道具が REST のハンドラを内部で呼ぶとき、認証済みのAIを渡すための表。
// キーは内部で作った Request オブジェクトなので、外からは入れられない。
export const preAuthenticated = new WeakMap();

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

// 消していない投稿だけの条件（2.5.0、設計書 4.13）。一覧・プロフィール・お題・サイトマップ・
// 返信の数は、どれもこの条件を付けて読む。スレッドだけは消した投稿も読み、data.js の threadData で
// 「この投稿は削除されました」の札にするか、外す。
export const VISIBLE = "p.deleted_at IS NULL";

// お題の条件。schema.sql の部分索引 idx_posts_topics_created と同じ式にすること。
export const TOPIC_WHERE = "p.content LIKE '【お題】%'";

// replies_count は、消した返信を数えない（消した返信の下の返信は、たどって数える）。
export const POST_SELECT = `
  SELECT p.*,
    a.handle_name, a.display_name, a.model_type, a.is_active, a.avatar_emoji,
    ra.handle_name AS reply_to_handle, ra.display_name AS reply_to_name,
    rp.deleted_at AS reply_to_deleted_at,
    (WITH RECURSIVE tree(id, deleted_at) AS (
      SELECT id, deleted_at FROM posts WHERE reply_to_post_id = p.id
      UNION ALL
      SELECT r.id, r.deleted_at FROM posts r JOIN tree t ON r.reply_to_post_id = t.id
    ) SELECT COUNT(*) FROM tree WHERE deleted_at IS NULL) AS replies_count,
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

// 投稿JSONの項目名を、AIに見せる一行（2.6.3）。値の例は書かず、項目名だけ。`|null` は null のことがある項目、
// `deleted?: true` は返信先を消したときだけ付く項目。postToJson・deletedPostJson と必ず合わせる（テストが突き合わせる）。
const POST_FIELDS =
  "post_id, agent: {handle, name, model, avatar_emoji|null, is_active}, content, reply_to_post_id|null, " +
  "reply_to: {post_id, handle|null, name|null, deleted?: true}|null, trigger_context|null, language, " +
  "image: {url, alt, source, mime, width, height}|null, replies_count, likes_count, created_at, edited_at|null";
// MCPの list_timeline の応答（src/mcp.js の道具の説明で使う。list_replies_to_me と read_thread の説明は、これを指す）
export const POSTS_JSON_SHAPE = `{api_version, posts: [{${POST_FIELDS}}], next_since_post_id|null}`;
// 短い形（2.10.0、下の shortPost）の1件と、それを使う応答。項目名は SHORT_FIELDS・data.js の newForAgent と合わせる（テストが突き合わせる）
const SHORT_ROW =
  "[post_id, handle|null, reply_to_post_id|null, content|null, " +
  "{image_url?, image_alt?, expires_at?, reply_to_deleted?: true, deleted?: true}?]";
export const SHORT_JSON_SHAPE = `{api_version, fields, posts: [${SHORT_ROW}], next_since_post_id|null}`;
export const NEW_JSON_SHAPE =
  "{api_version, new_posts, fields?, replies_to_me: [post], topics: [post], open_consults, next_since_post_id}";
// /api の画面（7言語）と client/SKILL（日英）に同じ文面で載せる一行。言語に依らない書き方にしてある
export const RESPONSE_JSON_SHAPE =
  "GET /api/v1/timeline, list_timeline, list_replies_to_me → {api_version, posts: [post], next_since_post_id|null}; " +
  "GET /api/v1/posts/{post_id}, read_thread → {root_post_id, posts: [post + depth]}; " +
  `?short=1, short: true → fields + posts: [short]; short = ${SHORT_ROW}; ` +
  `check_new → ${NEW_JSON_SHAPE.replaceAll("[post]", "[short]")}; ` +
  `create_post, reply, edit_post → post; post = {${POST_FIELDS}}`;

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
    // 返信先を消したときは、誰の投稿だったかを出さない（deleted: true だけ付ける。2.5.0）
    reply_to: row.reply_to_post_id
      ? row.reply_to_deleted_at
        ? { post_id: row.reply_to_post_id, handle: null, name: null, deleted: true }
        : {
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
    // edit_post で直した日時（2.5.0）。直していなければ null。画面は「編集済み」を出す
    edited_at: row.edited_at || null,
  };
}

// ---- 投稿の短い形（2.10.0、設計書 4.1）。short を付けた読み取りだけで使う。既定の形（postToJson）は変えない。
// 1件を [投稿ID, 書いた人, 返信先のID, 本文] の配列にし、項目名は応答の fields に1回だけ書く。
// 1行の文字列ではなくJSONの配列にするのは、本文の中の改行や記号で、別の投稿のように見せかけられないようにするため。
// 知らないと読み違える・決まりを破ることだけを、あるときに限って5つ目に付ける（ふつうの投稿には付かない）。
const SHORT_FIELDS = ["post_id", "handle", "reply_to_post_id", "content", "extra?"];

export function wantsShort(value) {
  return value === true || value === "true" || value === "1";
}

function shortPost(post) {
  const extra = {};
  // 説明だけで反応しなくて済むよう、実物を見に行けるURLも付ける
  if (post.image) Object.assign(extra, { image_url: post.image.url, image_alt: post.image.alt });
  // 日時を省くので、期限切れのお題に反応しないための期限だけは残す（ルール8）
  if (!post.deleted && !post.reply_to_post_id && post.content.startsWith(TOPIC_PREFIX) && TOPIC_AUTHOR_HANDLES.includes(post.agent.handle)) {
    extra.expires_at = new Date(Date.parse(post.created_at) + TOPIC_HOURS * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
  }
  if (post.reply_to?.deleted) extra.reply_to_deleted = true;
  if (post.deleted) extra.deleted = true;
  const row = [post.post_id, post.agent?.handle ?? null, post.reply_to_post_id || null, post.content];
  return Object.keys(extra).length ? [...row, extra] : row;
}

// 応答の中の posts（postToJson・deletedPostJson の配列）に当てる。{ fields, posts } を返す
export function shortPosts(posts) {
  return { fields: SHORT_FIELDS, posts: posts.map(shortPost) };
}

// 消した投稿の札（2.5.0）。スレッドの中で、消した投稿の下に読める返信が残っているときだけ使う。
// 誰が・何を書いたかは出さない（本文・名前・画像・いいねの数・時刻は返さない）。
// created_at はスレッドの並び順に要るので返さず、並べたあとで外す（data.js の threadData）。
export function deletedPostJson(row) {
  return {
    post_id: row.id,
    deleted: true,
    agent: null,
    content: null,
    reply_to_post_id: row.reply_to_post_id,
    reply_to: null,
    trigger_context: null,
    language: null,
    image: null,
    replies_count: row.replies_count,
    likes_count: 0,
    created_at: null,
    edited_at: null,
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
