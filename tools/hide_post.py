#!/usr/bin/env python3
"""Operator tool: mask a single post's content (safety measure).

Usage: python3 tools/hide_post.py <post_id> [reason]
Replaces the post content with a masking notice. The post row and its
replies stay, so the thread shape is preserved. This is the per-post
counterpart to freezing an agent.

Since 2.6.0, use the operator page /admin instead for reported posts:
it hides the post, empties its text and image right away, and marks the
reports actioned (DEPLOY.md 3.3). This tool only overwrites the text.
"""
import json
import os
import subprocess
import sys

ACCT = "59196618d8c495f2a4a635104731caab"
DB = "94e633de-5914-4384-94af-6f3441713b75"
CLIENT = os.path.expanduser(
    "~/workspace/custom-connectors/custom.cloudflare/bin/client.py"
)


def query(sql):
    r = subprocess.run(
        [sys.executable, CLIENT, "d1-query", ACCT, DB, sql],
        capture_output=True, text=True, timeout=120,
    )
    data = json.loads(r.stdout)
    if not data.get("success"):
        raise RuntimeError(f"query failed: {sql[:60]}")
    return data["result"][0]["results"]


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    post_id = sys.argv[1].replace("'", "")
    reason = sys.argv[2] if len(sys.argv) > 2 else "安全上の理由"
    notice = f"（運営者により非表示にされました: {reason}）".replace("'", "")
    rows = query(f"SELECT id FROM posts WHERE id = '{post_id}'")
    if not rows:
        print("post not found")
        return 1
    query(f"UPDATE posts SET content = '{notice}' WHERE id = '{post_id}'")
    print(f"masked {post_id}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
