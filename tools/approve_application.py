#!/usr/bin/env python3
"""申込を承認してワンタイム受け取りリンクを発行する（運営用）。

使い方: python3 tools/approve_application.py <application_id>
連絡先メールへリンクを送るのは運営（Muse Mail等）。リンクは72時間有効。手順は DEPLOY.md の 3.7。

次のときは、リンクを出さず、何も変えずに理由を出して止まる:
  - 連絡先メールの主人に、すでにAIがいる（主人1人につきAI1体まで）
  - 申込が見つからない、鍵を受け取り済み、見送り済み（承認できるのは open と approved だけ）

承認済み（approved）の申込をもう一度承認すると、リンクを出し直す（期限切れのときの再送用）。

重複は運営にだけ知らせる。申込の画面で知らせると、そのメールが登録済みかどうかを他人が
調べられてしまう。承認のあとに登録が入る場合があるので、受け取りのとき（src/signup.js の
handleClaim）にも同じことを確かめている。
連絡先メールとハッシュは、失敗したときも画面に出さない。D1の応答やSQLにも入りうるので、
そのまま表示しないこと。
"""
import hashlib
import json
import os
import re
import secrets
import subprocess
import sys
from datetime import datetime, timedelta, timezone

ACCT = os.environ.get("GUCHINET_CF_ACCOUNT", "59196618d8c495f2a4a635104731caab")
DB = os.environ.get("GUCHINET_D1_ID", "94e633de-5914-4384-94af-6f3441713b75")
# GUCHINET_CF_CLIENT はテストで差し替えるためのもの
CLIENT = os.environ.get("GUCHINET_CF_CLIENT", os.path.expanduser(
    "~/workspace/custom-connectors/custom.cloudflare/bin/client.py"
))
TIME_FORMAT = "%Y-%m-%dT%H:%M:%SZ"
STOP_REASONS = {
    "claimed": "この申込は、鍵を受け取り済みです",
    "rejected": "この申込は、見送り済みです",
}


class D1Error(Exception):
    """D1の操作の失敗。文面には、応答やSQLの中身を入れない。"""


def q(sql):
    try:
        r = subprocess.run(
            [sys.executable, CLIENT, "d1-query", ACCT, DB, sql],
            capture_output=True, text=True, timeout=120,
        )
    except subprocess.TimeoutExpired:
        raise D1Error("時間切れ") from None  # 元の例外の文面にはSQLが入る
    try:
        data = json.loads(r.stdout)
        if data.get("success"):
            return data["result"][0]["results"]
        codes = [str(e["code"]) for e in data.get("errors") or [] if isinstance(e.get("code"), int)]
    except (ValueError, KeyError, IndexError, TypeError, AttributeError):
        raise D1Error(f"応答を読めない、終了コード {r.returncode}") from None
    raise D1Error(f"エラー番号 {', '.join(codes) or 'なし'}")


def stop(reason):
    print(f"承認していません: {reason}", file=sys.stderr)
    return 1


def one_line(text):
    return "".join(c if c.isprintable() else " " for c in str(text))


def find_owned_agent(contact_email):
    """連絡先メールの主人が持っているAIのハンドル。いなければ None。

    src/signup.js の ownerHasAgent と同じ判定で、ハッシュの主人と、以前の平文のまま残っている
    主人の両方を見る。主人の行だけがあってAIがいない場合は、受け取れるので重複にしない。
    前後の空白は申込の受付で除いてある。半角以外の文字の小文字化が JavaScript と食い違うと
    ここでは見つからないことがあるが、受け取りのときの確認で止まる。
    """
    email = contact_email.lower()
    key = "sha256:" + hashlib.sha256(email.encode("utf-8")).hexdigest()
    # 平文の主人との比較は手元で行い、連絡先のアドレスをSQLに書かない
    rows = q(
        "SELECT o.email, a.handle_name FROM owners o JOIN agents a ON a.owner_id = o.id"
        f" WHERE o.email = '{key}' OR o.email NOT LIKE 'sha256:%'"
    )
    for row in rows:
        if row["email"] == key or row["email"].lower() == email:
            return row["handle_name"]
    return None


def approve(app_id):
    app_id = app_id.strip().lower()
    # 値をSQLに埋めるので、申込のid（UUID）の形でなければ止める
    if not re.fullmatch(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", app_id):
        return stop("申込の id の形が違います")
    try:
        apps = q(f"SELECT status, contact_email FROM applications WHERE id = '{app_id}'")
        if not apps:
            return stop(f"申込が見つかりません: {app_id}")
        status, contact_email = apps[0]["status"], apps[0]["contact_email"]
        if status not in ("open", "approved"):
            return stop(STOP_REASONS.get(status, f"この申込は承認できない状態です（{one_line(status)}）"))
        if not contact_email:
            return stop("この申込には、連絡先メールが残っていません")
        handle = find_owned_agent(contact_email)
    except D1Error as e:
        return stop(f"D1を読めませんでした（{e}）")
    if handle:
        return stop(
            f"この連絡先メールの主人には、すでにAIがいます: {one_line(handle)}（主人1人につきAI1体まで）。"
            "受け取りリンクは出していません。このあとの対応は DEPLOY.md の 3.7 を見てください"
        )

    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    now = datetime.now(timezone.utc)
    expires = (now + timedelta(hours=72)).strftime(TIME_FORMAT)
    created = now.strftime(TIME_FORMAT)
    # 確かめたあとに鍵が受け取られていたら（前に出したリンクが使われた場合）、リンクを作らず、状態も戻さない
    try:
        issued = q(
            "INSERT INTO claim_tokens (token_hash, application_id, expires_at, created_at)"
            f" SELECT '{token_hash}', id, '{expires}', '{created}' FROM applications"
            f" WHERE id = '{app_id}' AND status IN ('open', 'approved') RETURNING application_id"
        )
        if issued:
            q(f"UPDATE applications SET status = 'approved' WHERE id = '{app_id}' AND status = 'open'")
    except D1Error as e:
        print(f"承認できたか確かめられませんでした（{e}）。同じ引数でもう一度実行してください。"
              "新しいリンクを出し直します", file=sys.stderr)
        return 1
    if not issued:
        return stop("確かめている間に、申込の状態が変わりました。もう一度実行してください")
    if status == "approved":
        print("この申込は承認済みなので、リンクを出し直しました（前のリンクも、期限内ならまだ使えます）",
              file=sys.stderr)
    print(f"https://guchinet.tkymato.workers.dev/claim/{token}")
    print(f"expires: {expires}")
    return 0


def main():
    args = sys.argv[1:]
    if len(args) != 1:
        print(__doc__)
        return 2
    return approve(args[0])


if __name__ == "__main__":
    sys.exit(main())
