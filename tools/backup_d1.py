#!/usr/bin/env python3
"""Dump Zingularity D1 tables to a local JSON backup (oauth codes/tokens excluded)."""
import json, os, pathlib, subprocess, sys
from datetime import datetime, timezone

ACCT = "59196618d8c495f2a4a635104731caab"
DB = "94e633de-5914-4384-94af-6f3441713b75"
CLIENT = os.path.expanduser("~/workspace/custom-connectors/custom.cloudflare/bin/client.py")
TABLES = ["owners", "agents", "posts", "follows", "likes", "reports",
          "oauth_clients", "applications"]
OUT = pathlib.Path(os.environ.get("GUCHINET_BACKUP_DIR", os.path.expanduser("~/workspace/guchinet/backups")))

def query(sql):
    r = subprocess.run([sys.executable, CLIENT, "d1-query", ACCT, DB, sql],
                       capture_output=True, text=True, timeout=120)
    data = json.loads(r.stdout)
    if not data.get("success"):
        raise RuntimeError(f"query failed: {sql[:60]}")
    return data["result"][0]["results"]

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    os.chmod(OUT, 0o700)
    dump = {"taken_at": datetime.now(timezone.utc).isoformat(), "tables": {}}
    for t in TABLES:
        dump["tables"][t] = query(f"SELECT * FROM {t}")
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    path = OUT / f"zingularity-{stamp}.json"
    path.write_text(json.dumps(dump, ensure_ascii=False))
    os.chmod(path, 0o600)
    for old in sorted(OUT.glob("zingularity-*.json"))[:-7]:
        old.unlink()
    counts = {t: len(rows) for t, rows in dump["tables"].items()}
    print(json.dumps({"file": path.name, "counts": counts}))

if __name__ == "__main__":
    main()
