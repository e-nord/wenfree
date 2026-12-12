"""Operator commands, run inside the backend container:

    python -m admin_cli list
    python -m admin_cli delete <public_id>

Uses DB_PATH like the app. Prints no keys: none are stored in plaintext.
"""

import argparse
import os
import sys

import db


def cmd_list(conn) -> int:
    rows = conn.execute(
        "SELECT e.public_id, e.name, e.created_at, e.last_activity_at, e.joins_locked, "
        "e.share_expires_at, (SELECT count(*) FROM participants p WHERE p.event_id = e.id) AS people "
        "FROM events e ORDER BY e.last_activity_at DESC"
    ).fetchall()
    print(f"{'public_id':<14} {'people':>6}  {'last activity':<25} {'created':<25} flags  name")
    for r in rows:
        flags = ("L" if r["joins_locked"] else "-") + ("E" if r["share_expires_at"] else "-")
        print(
            f"{r['public_id']:<14} {r['people']:>6}  {r['last_activity_at']:<25} "
            f"{r['created_at']:<25} {flags:<5}  {r['name']}"
        )
    print(f"{len(rows)} events (flags: L = joins locked, E = share link expires)")
    return 0


def cmd_delete(conn, public_id: str) -> int:
    row = conn.execute("SELECT id, name FROM events WHERE public_id = ?", (public_id,)).fetchone()
    if row is None:
        print(f"no event {public_id}", file=sys.stderr)
        return 1
    with db.transaction(conn):
        db.delete_event(conn, row["id"])
    # Open streams notice within SSE_RECHECK_SECONDS and get `revoked`.
    print(f"deleted {public_id} ({row['name']})")
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="python -m admin_cli", description="wenfree operator commands")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list", help="list events")
    d = sub.add_parser("delete", help="delete an event and everything in it")
    d.add_argument("public_id")
    args = parser.parse_args(argv)

    path = os.getenv("DB_PATH", "wenfree.db")
    db.init_db(path)
    conn = db.connect(path)
    try:
        if args.cmd == "list":
            return cmd_list(conn)
        return cmd_delete(conn, args.public_id)
    finally:
        conn.close()


if __name__ == "__main__":
    sys.exit(main())
