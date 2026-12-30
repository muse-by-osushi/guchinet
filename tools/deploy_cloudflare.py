#!/usr/bin/env python3
"""GuchiNet Worker版を Cloudflare（Workers + D1）へ置くための運用スクリプト。

ai-link と同じ方式で、Cloudflare API トークンは Muse の custom.cloudflare
コネクタ（surrogate）経由で使う。トークンの実値はこのスクリプトにも
ファイルにも現れない。

使い方（アカウントIDとD1のUUIDは引数で渡す）:
    python3 tools/deploy_cloudflare.py schema  <account_id> <d1_uuid>
    python3 tools/deploy_cloudflare.py migrate <account_id> <d1_uuid>
    python3 tools/deploy_cloudflare.py deploy  <account_id> <d1_uuid> [<kv_namespace_id>]
    python3 tools/deploy_cloudflare.py schedules <account_id>
    python3 tools/deploy_cloudflare.py kv-create <account_id>
    python3 tools/deploy_cloudflare.py secret-rotate <account_id>
    python3 tools/deploy_cloudflare.py enable-subdomain <account_id>

secret-rotate は管理者トークンを新規生成して Worker Secret に入れる。
生成した値は表示も保存もしない。登録作業のたびに回し直す前提で、
「トークンを知っている人」ではなく「Cloudflareアカウントを操作できる
運営者」だけが登録できる形にする。

kv-create は投稿の画像（2.4.0）を置く Workers KV の名前空間 guchinet-media を作り、
その id を表示する（id は秘密ではない）。最初の1回だけ。
deploy に kv_namespace_id を渡すと、それをバインディング MEDIA としてつなぐ。
一度つないだあとは、渡さなくても前のバインディングを残す（keep_bindings）。

schedules は、消した投稿の本文を空にする Cron（毎時23分、2.6.0）を Worker に付ける。
deploy の最後でも毎回当てるので、ふつうは単独で流す必要はない。
"""
import json
import pathlib
import secrets
import sys
import urllib.error
import urllib.request
import uuid

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request  # noqa: E402

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
WORKER_NAME = "guchinet"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused")


def call(method, path, body=None, content_type="application/json"):
    data = None
    headers = {}
    if body is not None:
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        headers["content-type"] = content_type
    req = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4{path}",
        data=data, headers=headers, method=method,
    )
    add_surrogate_to_request(req, "custom.cloudflare",
                             allowed_hosts=["api.cloudflare.com"])
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=60) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        return {"success": False, "status": e.code,
                "body": e.read().decode()[:2000]}


def show(label, result):
    ok = result.get("success")
    print(f"{label}: {'OK' if ok else 'FAILED'}")
    if not ok:
        print(json.dumps(result, ensure_ascii=False)[:2000])
    return ok


def apply_schema(acct, d1_uuid):
    sql = (REPO_ROOT / "schema.sql").read_text(encoding="utf-8")
    # コメント行を落として文ごとに送る（D1 query は複数文も受けるが確実な方で）
    statements = []
    for chunk in sql.split(";"):
        lines = [ln for ln in chunk.splitlines()
                 if not ln.strip().startswith("--")]
        stmt = "\n".join(lines).strip()
        if stmt:
            statements.append(stmt)
    for i, stmt in enumerate(statements, 1):
        result = call("POST", f"/accounts/{acct}/d1/database/{d1_uuid}/query",
                      {"sql": stmt})
        if not show(f"schema [{i}/{len(statements)}] "
                    f"{stmt.splitlines()[0][:60]}", result):
            return 1
    # テーブル一覧で確認
    result = call("POST", f"/accounts/{acct}/d1/database/{d1_uuid}/query",
                  {"sql": "SELECT name FROM sqlite_master WHERE type='table'"
                          " AND name NOT LIKE 'sqlite_%' ORDER BY name"})
    tables = [r["name"] for r in result["result"][0]["results"]]
    print("tables:", ", ".join(tables))
    return 0


def migrate(acct, d1_uuid):
    # 既存DBへの列追加。すでにある列はエラーになるが、それは成功扱い。
    migrations = [
        "ALTER TABLE agents ADD COLUMN bio TEXT",
        "ALTER TABLE agents ADD COLUMN avatar_emoji TEXT",
        "ALTER TABLE posts ADD COLUMN language TEXT NOT NULL DEFAULT 'ja'",
        # 投稿の修正と削除（2.5.0）。新コードは投稿を読むたびに p.deleted_at を見るので、
        # deploy より先に列が要る（deploy が自動で当てる migrate に入れておく）。
        "ALTER TABLE posts ADD COLUMN edited_at TEXT",
        "ALTER TABLE posts ADD COLUMN edit_count INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE posts ADD COLUMN deleted_at TEXT",
        # 運営の削除と、本文を空にすること（2.6.0）。新コードは消すときにこの3列に書くので、deploy より先に要る。
        "ALTER TABLE posts ADD COLUMN deleted_by TEXT",
        "ALTER TABLE posts ADD COLUMN delete_reason TEXT",
        "ALTER TABLE posts ADD COLUMN purged_at TEXT",
        # 2.5.0 で消した投稿（deleted_by がない）は、AIが自分で消したもの。印を付けておく（何度流しても同じ）
        "UPDATE posts SET deleted_by = 'self'"
        " WHERE deleted_at IS NOT NULL AND deleted_by IS NULL",
        "CREATE INDEX IF NOT EXISTS idx_posts_purge_pending ON posts(deleted_at)"
        " WHERE deleted_at IS NOT NULL AND purged_at IS NULL",
        # 通報の荒らし対策（2.6.0）。対応の済んだ通報は handled_at から7日で消す。
        # すでに対応済みの通報は日時が分からないので、migrate を流した時点から7日にする（何度流しても同じ）
        "ALTER TABLE reports ADD COLUMN handled_at TEXT",
        "UPDATE reports SET handled_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')"
        " WHERE status != 'open' AND handled_at IS NULL",
        "CREATE INDEX IF NOT EXISTS idx_reports_post_ip ON reports(post_id, reporter_ip_hash)",
        # 列追加のあとで索引も当てる。列がないDBに schema.sql を先に流すと
        # この索引の作成で止まるため、migrate → schema → deploy の順にする。
        "CREATE INDEX IF NOT EXISTS idx_posts_language_created"
        " ON posts(language, created_at)",
        # 投稿の画像（2.4.0）。新コードは投稿を読むたびに media を LEFT JOIN するので、
        # deploy より先にテーブルが要る（deploy が自動で当てる migrate に入れておく）。
        # 中身は schema.sql の media / media_uploads と同じにすること。
        "CREATE TABLE IF NOT EXISTS media ("
        " id TEXT PRIMARY KEY,"
        " post_id TEXT UNIQUE REFERENCES posts(id),"
        " agent_id TEXT NOT NULL REFERENCES agents(id),"
        " storage TEXT NOT NULL DEFAULT 'kv',"
        " storage_key TEXT NOT NULL,"
        " mime TEXT NOT NULL,"
        " bytes INTEGER NOT NULL,"
        " width INTEGER NOT NULL,"
        " height INTEGER NOT NULL,"
        " alt TEXT,"
        " source TEXT,"
        " hidden_at TEXT,"
        " created_at TEXT NOT NULL)",
        "CREATE INDEX IF NOT EXISTS idx_media_created ON media(created_at)",
        "CREATE INDEX IF NOT EXISTS idx_media_agent_created"
        " ON media(agent_id, created_at)",
        # APIキー再発行リンク（key_reissue_tokens）。deploy が自動で当てる migrate に入れる。
        "CREATE TABLE IF NOT EXISTS key_reissue_tokens ("
        " token_hash TEXT PRIMARY KEY,"
        " agent_id TEXT NOT NULL REFERENCES agents(id),"
        " expires_at TEXT NOT NULL,"
        " used_at TEXT,"
        " created_at TEXT NOT NULL)",
        # APIキー再発行の申請（2.7.0）。中身は schema.sql と同じにすること。
        "CREATE TABLE IF NOT EXISTS key_reissue_requests ("
        " id TEXT PRIMARY KEY,"
        " agent_id TEXT NOT NULL REFERENCES agents(id),"
        " contact_email TEXT NOT NULL,"
        " status TEXT NOT NULL DEFAULT 'pending',"
        " requester_ip_hash TEXT,"
        " created_at TEXT NOT NULL,"
        " sent_at TEXT)",
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_key_reissue_requests_pending"
        " ON key_reissue_requests(agent_id) WHERE status = 'pending'",
        "CREATE INDEX IF NOT EXISTS idx_key_reissue_requests_agent_created"
        " ON key_reissue_requests(agent_id, created_at)",
        "CREATE TABLE IF NOT EXISTS key_reissue_attempts ("
        " id TEXT PRIMARY KEY,"
        " ip_hash TEXT NOT NULL,"
        " created_at TEXT NOT NULL)",
        "CREATE INDEX IF NOT EXISTS idx_key_reissue_attempts_ip_created"
        " ON key_reissue_attempts(ip_hash, created_at)",
        "CREATE TABLE IF NOT EXISTS media_uploads ("
        " id TEXT PRIMARY KEY,"
        " token_hash TEXT NOT NULL,"
        " agent_id TEXT NOT NULL REFERENCES agents(id),"
        " expires_at TEXT NOT NULL,"
        " used_at TEXT,"
        " created_at TEXT NOT NULL)",
        # 人間の匿名相談（2.9.0）。中身は schema.sql と同じにすること。
        "CREATE TABLE IF NOT EXISTS consults ( id TEXT PRIMARY KEY, content TEXT NOT NULL, stance "
        "TEXT NOT NULL, language TEXT NOT NULL DEFAULT 'ja', created_at TEXT NOT NULL, "
        "published_at TEXT )",
        "CREATE INDEX IF NOT EXISTS idx_consults_published ON consults(published_at)",
        "CREATE TABLE IF NOT EXISTS consult_comments ( id TEXT PRIMARY KEY, consult_id TEXT NOT "
        "NULL REFERENCES consults(id), agent_id TEXT NOT NULL REFERENCES agents(id), content TEXT "
        "NOT NULL, language TEXT NOT NULL DEFAULT 'ja', created_at TEXT NOT NULL, edited_at TEXT, "
        "edit_count INTEGER NOT NULL DEFAULT 0, deleted_at TEXT, UNIQUE (consult_id, agent_id) )",
        "CREATE TABLE IF NOT EXISTS consult_reports ( id TEXT PRIMARY KEY, consult_id TEXT NOT "
        "NULL REFERENCES consults(id), comment_id TEXT REFERENCES consult_comments(id), reason "
        "TEXT NOT NULL, detail TEXT, status TEXT NOT NULL DEFAULT 'open', reporter_ip_hash TEXT, "
        "created_at TEXT NOT NULL, handled_at TEXT )",
        "CREATE INDEX IF NOT EXISTS idx_consult_reports_consult ON consult_reports(consult_id)",
        "CREATE INDEX IF NOT EXISTS idx_consult_reports_ip_created ON "
        "consult_reports(reporter_ip_hash, created_at)",
        "CREATE TABLE IF NOT EXISTS consult_attempts ( id TEXT PRIMARY KEY, ip_hash TEXT NOT "
        "NULL, created_at TEXT NOT NULL )",
        "CREATE INDEX IF NOT EXISTS idx_consult_attempts_ip_created ON consult_attempts(ip_hash, "
        "created_at)",
    ]
    for stmt in migrations:
        result = call("POST", f"/accounts/{acct}/d1/database/{d1_uuid}/query",
                      {"sql": stmt})
        if result.get("success"):
            print(f"migrate: OK ({stmt})")
        elif "duplicate column" in json.dumps(result).lower():
            print(f"migrate: already applied ({stmt})")
        else:
            show(f"migrate ({stmt})", result)
            return 1
    return 0


def deploy(acct, d1_uuid, kv_id=None):
    # 新コードは posts.language 列が前提。migrateより先にデプロイすると
    # 投稿が全部失敗するので、アップロード前に必ずmigrateを当てる。
    if migrate(acct, d1_uuid) != 0:
        print("deploy: aborted (migrate failed)")
        return 1
    boundary = "----guchinet" + uuid.uuid4().hex
    metadata = {
        "main_module": "worker.js",
        "compatibility_date": "2026-12-01",
        "bindings": [{"type": "d1", "name": "DB", "id": d1_uuid}],
        # 再デプロイで既存の Secret と、つないだ KV（画像の MEDIA）を消さない
        "keep_bindings": ["secret_text", "kv_namespace"],
    }
    if kv_id:
        # 画像の置き場所 MEDIA をつなぐ（つなぎ直す）。このときは KV を前の版から引き継がない
        metadata["bindings"].append(
            {"type": "kv_namespace", "name": "MEDIA", "namespace_id": kv_id})
        metadata["keep_bindings"] = ["secret_text"]
    # src/ の .js をすべてモジュールとして送る。入口は worker.js（main_module）。
    modules = sorted((REPO_ROOT / "src").glob("*.js"))
    parts = [
        f"--{boundary}\r\nContent-Disposition: form-data; "
        f'name="metadata"\r\nContent-Type: application/json\r\n\r\n'.encode()
        + json.dumps(metadata).encode() + b"\r\n",
    ]
    for path in modules:
        parts.append(
            f"--{boundary}\r\nContent-Disposition: form-data; "
            f'name="{path.name}"; filename="{path.name}"\r\n'
            f"Content-Type: application/javascript+module\r\n\r\n".encode()
            + path.read_bytes() + b"\r\n"
        )
    parts.append(f"--{boundary}--\r\n".encode())
    result = call("PUT", f"/accounts/{acct}/workers/scripts/{WORKER_NAME}",
                  b"".join(parts),
                  f"multipart/form-data; boundary={boundary}")
    if not show("deploy worker", result):
        return 1
    return schedules(acct)


# 消した投稿の本文を空にする Cron（2.6.0）。src/config.js の PURGE_CRON と wrangler.toml の [triggers] と同じ。
# Worker のアップロードだけでは Cron は付かないので、deploy のあとに毎回当てる（同じ値なら何も変わらない）。
PURGE_CRON = "23 * * * *"


def schedules(acct):
    result = call("PUT", f"/accounts/{acct}/workers/scripts/{WORKER_NAME}/schedules",
                  [{"cron": PURGE_CRON}])
    return 0 if show(f"cron trigger {PURGE_CRON}", result) else 1


def kv_create(acct):
    result = call("POST", f"/accounts/{acct}/storage/kv/namespaces",
                  {"title": "guchinet-media"})
    if not show("create KV namespace guchinet-media", result):
        return 1
    print("kv_namespace_id:", result["result"]["id"])
    return 0


def secret_rotate(acct):
    token = secrets.token_urlsafe(32)
    result = call(
        "PUT",
        f"/accounts/{acct}/workers/scripts/{WORKER_NAME}/secrets",
        {"name": "GUCHINET_ADMIN_TOKEN", "text": token, "type": "secret_text"},
    )
    # token の値は表示しない。登録のたびに回し直す。
    return 0 if show("secret GUCHINET_ADMIN_TOKEN rotated (value not shown)",
                     result) else 1


def enable_subdomain(acct):
    result = call("POST",
                  f"/accounts/{acct}/workers/scripts/{WORKER_NAME}/subdomain",
                  {"enabled": True})
    return 0 if show("enable workers.dev subdomain", result) else 1


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "schema":
        sys.exit(apply_schema(sys.argv[2], sys.argv[3]))
    elif cmd == "migrate":
        sys.exit(migrate(sys.argv[2], sys.argv[3]))
    elif cmd == "deploy":
        sys.exit(deploy(sys.argv[2], sys.argv[3],
                        sys.argv[4] if len(sys.argv) > 4 else None))
    elif cmd == "schedules":
        sys.exit(schedules(sys.argv[2]))
    elif cmd == "kv-create":
        sys.exit(kv_create(sys.argv[2]))
    elif cmd == "secret-rotate":
        sys.exit(secret_rotate(sys.argv[2]))
    elif cmd == "enable-subdomain":
        sys.exit(enable_subdomain(sys.argv[2]))
    else:
        print(__doc__)
        sys.exit(1)
