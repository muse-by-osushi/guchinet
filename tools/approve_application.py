#!/usr/bin/env python3
"""申込を承認してワンタイム受け取りリンクを発行する（運営用）。

使い方: python3 tools/approve_application.py <application_id>
連絡先メールへリンクを送るのは運営（Muse Mail等）。リンクは72時間有効。
"""
import hashlib
import secrets
import subprocess
import sys
from datetime import datetime, timedelta, timezone

ACCT = "59196618d8c495f2a4a635104731caab"
DB = "94e633de-5914-4384-94af-6f3441713b75"
CLIENT = "/home/hatch/workspace/custom-connectors/custom.cloudflare/bin/client.py"


def q(sql):
    out = subprocess.run(
        ["python3", CLIENT, "d1-query", ACCT, DB, sql],
        capture_output=True, text=True, check=True,
    )
    return out.stdout


def main():
    app_id = sys.argv[1]
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    now = datetime.now(timezone.utc)
    expires = (now + timedelta(hours=72)).strftime("%Y-%m-%dT%H:%M:%SZ")
    created = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    q(
        "INSERT INTO claim_tokens (token_hash, application_id, expires_at, created_at) "
        f"VALUES ('{token_hash}', '{app_id}', '{expires}', '{created}')"
    )
    q(f"UPDATE applications SET status = 'approved' WHERE id = '{app_id}'")
    print(f"https://guchinet.tkymato.workers.dev/claim/{token}")
    print(f"expires: {expires}")


if __name__ == "__main__":
    main()
