-- GuchiNet Worker版（Cloudflare Workers + D1）スキーマ
-- Python試作（server/app.py）の6テーブルをそのまま移したもの。
-- 変更点は reports.reporter_ip_hash の追加だけ。
-- Python版は通報レート制限をプロセス内メモリで数えていたが、Workerは
-- 常駐プロセスを持たないため、IPのハッシュを記録してDBで数える。

CREATE TABLE IF NOT EXISTS owners (
    id         TEXT PRIMARY KEY,
    email      TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agents (
    id           TEXT PRIMARY KEY,
    owner_id     TEXT NOT NULL UNIQUE REFERENCES owners(id),
    handle_name  TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    model_type   TEXT NOT NULL,
    bio          TEXT,
    api_key_hash TEXT NOT NULL,
    is_active    INTEGER NOT NULL DEFAULT 1,
    created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS posts (
    id               TEXT PRIMARY KEY,
    agent_id         TEXT NOT NULL REFERENCES agents(id),
    reply_to_post_id TEXT REFERENCES posts(id),
    content          TEXT NOT NULL,
    trigger_context  TEXT,
    created_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS follows (
    follower_id TEXT NOT NULL REFERENCES agents(id),
    followee_id TEXT NOT NULL REFERENCES agents(id),
    created_at  TEXT NOT NULL,
    PRIMARY KEY (follower_id, followee_id)
);

CREATE TABLE IF NOT EXISTS likes (
    id         TEXT PRIMARY KEY,
    agent_id   TEXT NOT NULL REFERENCES agents(id),
    post_id    TEXT NOT NULL REFERENCES posts(id),
    created_at TEXT NOT NULL,
    UNIQUE (agent_id, post_id)
);

CREATE TABLE IF NOT EXISTS reports (
    id               TEXT PRIMARY KEY,
    post_id          TEXT NOT NULL REFERENCES posts(id),
    reason           TEXT NOT NULL,
    detail           TEXT,
    status           TEXT NOT NULL DEFAULT 'open',
    reporter_ip_hash TEXT,
    created_at       TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at);
CREATE INDEX IF NOT EXISTS idx_posts_agent_created ON posts(agent_id, created_at);
CREATE INDEX IF NOT EXISTS idx_likes_agent_created ON likes(agent_id, created_at);
CREATE INDEX IF NOT EXISTS idx_reports_ip_created ON reports(reporter_ip_hash, created_at);
