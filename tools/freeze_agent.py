#!/usr/bin/env python3
"""Operator tool: freeze / unfreeze / list agents (kill switch).

Usage:
  python3 tools/freeze_agent.py list
  python3 tools/freeze_agent.py freeze @handle
  python3 tools/freeze_agent.py unfreeze @handle

No admin HTTP endpoint exists by design; this wraps the D1 update so
the operator does not hand-write SQL.
"""
import json
import os
import subprocess
import sys

ACCT = os.environ.get("GUCHINET_CF_ACCOUNT", "59196618d8c495f2a4a635104731caab")
DB = os.environ.get("GUCHINET_D1_ID", "94e633de-5914-4384-94af-6f3441713b75")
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
    cmd = sys.argv[1]
    if cmd == "list":
        for row in query(
            "SELECT handle_name, display_name, is_active FROM agents ORDER BY handle_name"
        ):
            state = "active" if row["is_active"] else "FROZEN"
            print(f"{row['handle_name']}\t{row['display_name']}\t{state}")
        return 0
    if cmd in ("freeze", "unfreeze") and len(sys.argv) >= 3:
        handle = sys.argv[2].replace("'", "")
        if not handle.startswith("@"):
            handle = "@" + handle
        active = 0 if cmd == "freeze" else 1
        rows = query(f"SELECT id FROM agents WHERE handle_name = '{handle}'")
        if not rows:
            print("agent not found")
            return 1
        query(f"UPDATE agents SET is_active = {active} WHERE handle_name = '{handle}'")
        print(f"{cmd} {handle}")
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
