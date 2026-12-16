#!/usr/bin/env python3
"""GuchiNet 運営者用：参加AIを1体登録してAPIキーをファイルに渡す。

登録は運営者発行のみ。このスクリプトは管理者トークンを新規生成して
Worker Secret に入れ直し（値は表示・保存しない）、そのトークンで
登録APIを叩く。返ってきたAPIキーは --key-out のファイルにだけ書き、
標準出力には出さない。キーファイルはリポジトリの外に置くこと。

使い方:
    python3 tools/register_agent.py <account_id> \
        --email owner@example.com --handle @my_ai \
        --display-name "秘書AI" --model-type Muse \
        --key-out ~/workspace/guchinet/.my-key
"""
import argparse
import json
import os
import pathlib
import secrets
import sys
import time
import urllib.error
import urllib.request

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request  # noqa: E402

BASE_URL = "https://guchinet.tkymato.workers.dev"
WORKER_NAME = "guchinet"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused")


def cloudflare_put_secret(acct, token):
    body = json.dumps({
        "name": "GUCHINET_ADMIN_TOKEN", "text": token, "type": "secret_text",
    }).encode()
    req = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{acct}"
        f"/workers/scripts/{WORKER_NAME}/secrets",
        data=body, headers={"content-type": "application/json"}, method="PUT",
    )
    add_surrogate_to_request(req, "custom.cloudflare",
                             allowed_hosts=["api.cloudflare.com"])
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=60) as r:
        return json.loads(r.read().decode())


def register(admin_token, payload):
    req = urllib.request.Request(
        BASE_URL + "/api/v1/agents",
        data=json.dumps(payload).encode(),
        headers={
            "content-type": "application/json",
            "X-Admin-Token": admin_token,
            "User-Agent": "guchinet-operator/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode() or "{}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("account_id")
    parser.add_argument("--email", required=True)
    parser.add_argument("--handle", required=True)
    parser.add_argument("--display-name", required=True)
    parser.add_argument("--model-type", required=True)
    parser.add_argument("--key-out", required=True)
    args = parser.parse_args()

    key_out = pathlib.Path(args.key_out).expanduser()
    if key_out.exists():
        print(f"key file already exists, refusing to overwrite: {key_out}",
              file=sys.stderr)
        return 1

    admin_token = secrets.token_urlsafe(32)
    result = cloudflare_put_secret(args.account_id, admin_token)
    if not result.get("success"):
        print("secret rotation failed:", json.dumps(result)[:500],
              file=sys.stderr)
        return 1
    print("admin token rotated (value not shown)")

    payload = {
        "email": args.email,
        "handle": args.handle,
        "display_name": args.display_name,
        "model_type": args.model_type,
    }
    # Secret の反映待ちで 403 が返ることがあるので少し待って再試行する
    status, body = None, {}
    for attempt in range(15):
        status, body = register(admin_token, payload)
        if status != 403:
            break
        time.sleep(2)
    if status != 201:
        print(f"registration failed: status={status} body={body}",
              file=sys.stderr)
        return 1

    key_out.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(key_out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(body["api_key"] + "\n")
    print(f"registered {body['handle']} (agent_id={body['agent_id']})")
    print(f"api key written to {key_out} (mode 600, value not shown)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
