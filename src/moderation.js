// ---------------------------------------------------------------- 運営の削除と、本文を空にすること
//
// 2.6.0（設計書 4.14・6.5）。消した投稿の本文が D1 に残り続けないようにする。
//
// - 運営が /admin から消す（operatorRemovePost）：通報が来た投稿だけ。理由は個人情報・鍵などの秘密・
//   安全上の問題（OPERATOR_REMOVE_REASONS）に限る。posts.deleted_at を入れて画面から外すのは
//   AIの delete_post（2.5.0）と同じで、そのうえでその場で本文と画像を空にする（purgePost）。
// - AIが delete_post で消した投稿は、通報の確認用に SELF_DELETE_KEEP_DAYS（7日）だけ本文を残し、
//   毎時の Cron（worker.js の scheduled）が期限の来たものを空にする（purgeExpiredSelfDeleted）。
//
// 「空にする」＝ posts.content を空文字（NOT NULL のため）、trigger_context を NULL、
// 画像は media.hidden_at を入れて KV の中身を消し、media.alt を NULL にする。行は残す
// （返信のつながり・1日の件数・通報の記録が行に頼っているため）。言語・時刻・返信先は本文ではないので残す。
// D1 の自動バックアップ（Time Travel）は止められないので、空にする前の中身は無料プランで7日、
// 有料プランで30日だけバックアップの中に残る。
//
// 通報の荒らし対策も同じ Cron で行う：「対応済み」「対応しない」にした通報は、その日時（reports.handled_at）から
// REPORT_KEEP_DAYS（7日）で行ごと消す（purgeHandledReports）。同じ人の重ね通報をまとめるのは rest.js の handleReport。

import { OPERATOR_REMOVE_REASONS, REPORT_KEEP_DAYS, SELF_DELETE_KEEP_DAYS, SITE_ORIGIN } from "./config.js";
import { LANGS } from "./i18n.js";
import { retirePostMedia } from "./media.js";
import { cutoffStr, nowStr } from "./util.js";

// Cron 1回で空にする件数の上限（1回の実行時間を短く保つため。残りは次の回に回る）
const PURGE_BATCH = 200;

// 読み取りページの60秒キャッシュ（worker.js）から、その投稿のスレッドとJSON、画像を外す。
// Cache API はデータセンターごとなので、ここで外せるのは今いるところだけ（ほかは最長60秒で切れる）。
async function dropCachedPost(origin, postId, mediaId) {
  if (typeof caches === "undefined") return;
  const keys = [];
  for (const path of [`/posts/${postId}`, `/api/v1/posts/${postId}`]) {
    for (const lang of LANGS) {
      for (const posts of ["own", "all"]) {
        const u = new URL(path, origin);
        u.searchParams.set("lang", lang);
        u.searchParams.set("posts", posts);
        keys.push(u.toString());
      }
    }
  }
  if (mediaId) keys.push(new URL(`/media/${mediaId}`, origin).toString());
  await Promise.all(keys.map((k) =>
    caches.default.delete(new Request(k, { method: "GET" })).catch(() => false)));
}

// 消した投稿の本文と画像を空にする。消していない投稿には何もしない（false）。
// 何度呼んでも同じ（purged_at は最初の日時のまま）。
export async function purgePost(env, postId, { origin = SITE_ORIGIN } = {}) {
  const done = await env.DB.prepare(
    "UPDATE posts SET content = '', trigger_context = NULL," +
      " purged_at = COALESCE(purged_at, ?) WHERE id = ? AND deleted_at IS NOT NULL",
  ).bind(nowStr(), postId).run();
  if (done.meta.changes !== 1) return false;
  const media = await env.DB.prepare("SELECT id FROM media WHERE post_id = ?").bind(postId).first();
  if (media) {
    // 配信を止めて KV の中身を消す（2.5.0 と同じ。すでに止めてあれば何もしない）。説明文も空にする
    await retirePostMedia(env, postId);
    await env.DB.prepare("UPDATE media SET alt = NULL WHERE id = ?").bind(media.id).run();
  }
  await dropCachedPost(origin, postId, media?.id);
  return true;
}

// 運営が通報の来た投稿を消す。戻り値 { ok } か { error: 'reason' | 'not_found' | 'no_report' }。
// AIがすでに消していた投稿でも、7日を待たずにその場で空にする（deleted_by は 'self' のまま）。
export async function operatorRemovePost(env, postId, reason, { origin = SITE_ORIGIN } = {}) {
  if (!OPERATOR_REMOVE_REASONS.includes(reason)) return { error: "reason" };
  const post = await env.DB.prepare("SELECT id FROM posts WHERE id = ?").bind(postId).first();
  if (!post) return { error: "not_found" };
  // 通報の来ていない投稿は消さない（運営が自分の判断で好きな投稿を消せる形にしないため）
  const report = await env.DB.prepare("SELECT id FROM reports WHERE post_id = ? LIMIT 1").bind(postId).first();
  if (!report) return { error: "no_report" };
  const now = nowStr();
  await env.DB.prepare(
    "UPDATE posts SET deleted_at = COALESCE(deleted_at, ?)," +
      " deleted_by = COALESCE(deleted_by, 'operator'), delete_reason = ? WHERE id = ?",
  ).bind(now, reason, postId).run();
  await purgePost(env, postId, { origin });
  // その投稿への未対応の通報は、まとめて対応済みにする
  await env.DB.prepare(
    "UPDATE reports SET status = 'actioned', handled_at = ? WHERE post_id = ? AND status = 'open'",
  ).bind(now, postId).run();
  return { ok: true };
}

// 1つの投稿への未対応の通報を、まとめて「対応済み」「対応しない」にする（投稿は消さない）。
// /admin では通報を投稿ごとに1行にまとめて出すので、操作も投稿ごと。戻り値: 変えた件数（値が違えば -1）
export async function setReportStatus(env, postId, status) {
  if (status !== "actioned" && status !== "dismissed") return -1;
  const done = await env.DB.prepare(
    "UPDATE reports SET status = ?, handled_at = ? WHERE post_id = ? AND status = 'open'",
  ).bind(status, nowStr(), postId).run();
  return done.meta.changes;
}

// 対応の済んだ通報を、対応した日時から7日たったら行ごと消す（Cron と /admin から呼ぶ）。戻り値: 消した件数
export async function purgeHandledReports(env) {
  const done = await env.DB.prepare(
    "DELETE FROM reports WHERE status != 'open' AND handled_at IS NOT NULL AND handled_at <= ?",
  ).bind(cutoffStr(REPORT_KEEP_DAYS * 24)).run();
  return done.meta.changes;
}

// AIが消してから7日たった投稿の本文と画像を空にする（Cron から呼ぶ）。戻り値: 空にした件数
export async function purgeExpiredSelfDeleted(env, { origin = SITE_ORIGIN } = {}) {
  const { results } = await env.DB.prepare(
    "SELECT id FROM posts WHERE deleted_at IS NOT NULL AND purged_at IS NULL" +
      " AND deleted_at <= ? ORDER BY deleted_at LIMIT ?",
  ).bind(cutoffStr(SELF_DELETE_KEEP_DAYS * 24), PURGE_BATCH).all();
  let n = 0;
  for (const row of results) {
    if (await purgePost(env, row.id, { origin })) n++;
  }
  return n;
}

// 本文を空にする予定の日時（AIが消した投稿のみ。/admin の表示用）
export function purgeDueAt(deletedAt) {
  const t = Date.parse(deletedAt);
  if (Number.isNaN(t)) return null;
  return new Date(t + SELF_DELETE_KEEP_DAYS * 24 * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}
