#!/usr/bin/env python3
"""Interactive CLI & downloader for parsed_lib.db."""

import argparse
import concurrent.futures
import curses
import json
import os
import re
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

DEFAULT_DB_PATH = Path("/home/themoonvyy/my-projects/lib/parsed_lib.db")
BASE_DOWNLOAD_URL = "http://192.168.10.87:4000/bitstreams/{uuid}/download"


def sanitize_path_component(value: str | None, fallback: str = "unknown") -> str:
    """Sanitize a string so it is safe as a single filesystem path component."""
    if not value:
        return fallback
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", str(value)).strip()
    cleaned = cleaned.strip(".")
    return cleaned or fallback


def resolve_db_path(cli_db: str | None) -> Path:
    """Resolve the SQLite database path."""
    if cli_db:
        return Path(cli_db).expanduser().resolve()
    if DEFAULT_DB_PATH.exists():
        return DEFAULT_DB_PATH
    local_db = Path.cwd() / "parsed_lib.db"
    if local_db.exists():
        return local_db
    return DEFAULT_DB_PATH


def get_connection(db_path: Path) -> sqlite3.Connection:
    """Open a read-only SQLite connection with Row factory."""
    if not db_path.exists():
        raise FileNotFoundError(f"Database not found: {db_path}")
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    return conn


def fetch_communities(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    """Fetch all communities with collection and item counts."""
    rows = conn.execute(
        """
        SELECT
            c.id,
            c.code,
            c.name,
            (SELECT COUNT(*) FROM collections col WHERE col.community_id = c.id) AS collection_count,
            (SELECT COUNT(*) FROM items it WHERE it.community_id = c.id) AS item_count
        FROM communities c
        ORDER BY c.name COLLATE NOCASE, c.id
        """
    ).fetchall()
    return [dict(r) for r in rows]


def fetch_collections(conn: sqlite3.Connection, community_id: int) -> list[dict[str, Any]]:
    """Fetch all collections for a community."""
    rows = conn.execute(
        """
        SELECT
            col.id,
            col.community_id,
            col.name,
            (SELECT COUNT(*) FROM items it WHERE it.collection_id = col.id) AS item_count
        FROM collections col
        WHERE col.community_id = ?
        ORDER BY col.name COLLATE NOCASE, col.id
        """,
        (community_id,),
    ).fetchall()
    return [dict(r) for r in rows]


def fetch_items(
    conn: sqlite3.Connection, community_id: int, collection_id: int | None
) -> list[dict[str, Any]]:
    """Fetch items for a community and optional collection (NULL for direct items)."""
    if collection_id is None:
        rows = conn.execute(
            """
            SELECT id, community_id, collection_id, title, data_json
            FROM items
            WHERE community_id = ? AND collection_id IS NULL
            ORDER BY title COLLATE NOCASE, id
            """,
            (community_id,),
        ).fetchall()
    else:
        rows = conn.execute(
            """
            SELECT id, community_id, collection_id, title, data_json
            FROM items
            WHERE community_id = ? AND collection_id = ?
            ORDER BY title COLLATE NOCASE, id
            """,
            (community_id, collection_id),
        ).fetchall()
    return [dict(r) for r in rows]


def fetch_community_all_items(conn: sqlite3.Connection, community_id: int) -> list[dict[str, Any]]:
    """Fetch all items belonging to a community (across all collections or NULL)."""
    rows = conn.execute(
        """
        SELECT
            it.id,
            it.community_id,
            it.collection_id,
            col.name AS collection_name,
            it.title,
            it.data_json
        FROM items it
        LEFT JOIN collections col ON col.id = it.collection_id
        WHERE it.community_id = ?
        ORDER BY col.name COLLATE NOCASE, it.title COLLATE NOCASE, it.id
        """,
        (community_id,),
    ).fetchall()
    return [dict(r) for r in rows]


def fetch_bitstream_map(conn: sqlite3.Connection) -> dict[str, dict[str, Any]]:
    """Fetch all bitstreams keyed by UUID."""
    rows = conn.execute(
        "SELECT uuid, item_id, filename, size_bytes, mime_type FROM bitstreams"
    ).fetchall()
    return {r["uuid"]: dict(r) for r in rows}


def parse_data_json(raw: Any) -> list[dict[str, Any]]:
    """Parse data_json whether it is a JSON string or already decoded."""
    if isinstance(raw, str):
        return json.loads(raw)
    if isinstance(raw, list):
        return raw
    return []


def build_export_payload(
    parent_id: int,
    items: list[dict[str, Any]],
    collection_id: int | None = None,
    collection_name: str | None = None,
) -> dict[str, Any]:
    """Build the export JSON payload matching the required schema."""
    exported_items = []
    for it in items:
        entry: dict[str, Any] = {
            "title": it.get("title") or "",
            "data_json": parse_data_json(it.get("data_json")),
        }
        if it.get("collection_name") and not collection_name:
            entry["collection_name"] = it["collection_name"]
        exported_items.append(entry)

    payload: dict[str, Any] = {
        "parent_id": parent_id,
    }
    if collection_id is not None:
        payload["collection_id"] = collection_id
    if collection_name is not None:
        payload["collection_name"] = collection_name
    payload["items"] = exported_items
    return payload


def write_export_file(payload: dict[str, Any], base_name: str) -> Path:
    """Write the exported JSON payload to the current working directory."""
    safe_name = sanitize_path_component(base_name, "export").replace(" ", "_")
    out_path = Path.cwd() / f"{safe_name}.json"
    counter = 1
    while out_path.exists():
        out_path = Path.cwd() / f"{safe_name}_{counter}.json"
        counter += 1
    with out_path.open("w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)
    return out_path


def extract_year(date_issued: str | None) -> str:
    """Extract 4-digit year from dateIssued string."""
    if not date_issued:
        return "unknown_year"
    match = re.match(r"(\d{4})", str(date_issued).strip())
    return match.group(1) if match else sanitize_path_component(str(date_issued), "unknown_year")


def _download_single_file(
    idx: int,
    total: int,
    uuid: str,
    dest_path: Path,
    mime_type: str,
    expected_size: int | None,
    retries: int,
    print_lock: threading.Lock,
) -> str:
    """Download a single bitstream with HTTP Range resume and retry support.

    Returns one of: 'downloaded', 'skipped', 'failed'.
    """
    rel_path = dest_path.relative_to(Path.cwd())
    if dest_path.exists() and dest_path.stat().st_size > 0:
        if expected_size is None or dest_path.stat().st_size == expected_size:
            with print_lock:
                print(f"[{idx}/{total}] SKIP (exists): {rel_path}")
            return "skipped"

    url = BASE_DOWNLOAD_URL.format(uuid=uuid)
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = dest_path.with_suffix(dest_path.suffix + ".part")

    for attempt in range(1, retries + 1):
        existing_bytes = tmp_path.stat().st_size if tmp_path.exists() else 0
        if expected_size is not None and existing_bytes == expected_size and expected_size > 0:
            tmp_path.replace(dest_path)
            with print_lock:
                print(f"[{idx}/{total}] RESUME-DONE: {rel_path}")
            return "downloaded"

        headers = {
            "Accept": mime_type,
            "User-Agent": "lib-cli-downloader/1.0",
        }
        if existing_bytes > 0:
            headers["Range"] = f"bytes={existing_bytes}-"

        req = urllib.request.Request(url, headers=headers)
        try:
            with print_lock:
                action = f"RESUME@{existing_bytes}" if existing_bytes > 0 else "GET"
                print(f"[{idx}/{total}] {action} {url} ({mime_type}) -> {rel_path}")
            with urllib.request.urlopen(req, timeout=30) as resp:
                status = getattr(resp, "status", 200)
                mode = "ab" if (status == 206 and existing_bytes > 0) else "wb"
                with tmp_path.open(mode) as out_f:
                    while True:
                        chunk = resp.read(65536)
                        if not chunk:
                            break
                        out_f.write(chunk)
            tmp_path.replace(dest_path)
            return "downloaded"
        except urllib.error.HTTPError as exc:
            if exc.code == 416 and existing_bytes > 0:
                if expected_size is None or existing_bytes >= expected_size:
                    tmp_path.replace(dest_path)
                    return "downloaded"
                tmp_path.unlink(missing_ok=True)
            last_err: Exception = exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last_err = exc

        if attempt < retries:
            time.sleep(min(2 ** (attempt - 1), 4))
        else:
            with print_lock:
                print(
                    f"[{idx}/{total}] FAILED {uuid} after {retries} attempt(s): {last_err}",
                    file=sys.stderr,
                )
    return "failed"


def download_from_json(
    json_path: Path, db_path: Path, workers: int = 4, retries: int = 3
) -> int:
    """Download all bitstreams referenced in an exported JSON file in parallel batches."""
    if not json_path.exists():
        print(f"Error: JSON file not found: {json_path}", file=sys.stderr)
        return 1

    with json_path.open("r", encoding="utf-8") as f:
        data = json.load(f)

    parent_id = data.get("parent_id")
    top_collection_name = data.get("collection_name")
    items = data.get("items", [])

    conn = get_connection(db_path)
    try:
        bitstream_map = fetch_bitstream_map(conn)
        community_name = None
        if parent_id is not None:
            row = conn.execute(
                "SELECT name FROM communities WHERE id = ?", (parent_id,)
            ).fetchone()
            if row:
                community_name = row["name"]
    finally:
        conn.close()

    downloads_root = Path.cwd() / "downloads"
    tasks: list[tuple[str, Path, str, int | None]] = []

    for item in items:
        title = item.get("title") or "untitled"
        col_name = (
            item.get("collection_name")
            or top_collection_name
            or community_name
            or "No Collection"
        )
        safe_col = sanitize_path_component(col_name, "No Collection")
        safe_title = sanitize_path_component(title, "untitled")
        data_json = parse_data_json(item.get("data_json"))

        for author_block in data_json:
            author = author_block.get("author") or ""
            safe_author = sanitize_path_component(author, "unknown_author")

            for group in author_block.get("groups", []):
                year = extract_year(group.get("dateIssued"))
                for sub_item in group.get("items", []):
                    for uuid in sub_item.get("files", []):
                        bs = bitstream_map.get(uuid, {})
                        mime_type = bs.get("mime_type") or "application/pdf"
                        filename = bs.get("filename")
                        if not filename:
                            ext = ".doc" if "msword" in mime_type else ".pdf"
                            filename = f"{uuid}{ext}"
                        safe_filename = sanitize_path_component(filename, f"{uuid}.pdf")
                        dest_path = (
                            downloads_root
                            / safe_col
                            / safe_title
                            / safe_author
                            / year
                            / uuid
                            / safe_filename
                        )
                        tasks.append((uuid, dest_path, mime_type, bs.get("size_bytes")))

    total = len(tasks)
    if total == 0:
        print("No bitstreams found in the provided JSON file.")
        return 0

    print(
        f"Found {total} file(s) to download into {downloads_root} "
        f"(workers={workers}, retries={retries})"
    )
    downloaded = 0
    skipped = 0
    failed = 0
    print_lock = threading.Lock()

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, workers)) as executor:
        futures = [
            executor.submit(
                _download_single_file,
                idx,
                total,
                uuid,
                dest_path,
                mime_type,
                expected_size,
                max(1, retries),
                print_lock,
            )
            for idx, (uuid, dest_path, mime_type, expected_size) in enumerate(tasks, start=1)
        ]
        for fut in concurrent.futures.as_completed(futures):
            try:
                result = fut.result()
            except Exception as exc:  # noqa: BLE001 - never crash batch on one file
                with print_lock:
                    print(f"Unexpected download error: {exc}", file=sys.stderr)
                result = "failed"
            if result == "downloaded":
                downloaded += 1
            elif result == "skipped":
                skipped += 1
            else:
                failed += 1

    print(
        f"\nDone. Downloaded: {downloaded}, Skipped: {skipped}, Failed: {failed}, Total: {total}"
    )
    return 1 if failed > 0 else 0


class MenuState:
    """Represents one level in the navigation stack."""

    def __init__(
        self,
        kind: str,
        title: str,
        rows: list[dict[str, Any]],
        community: dict[str, Any] | None = None,
        collection: dict[str, Any] | None = None,
        item: dict[str, Any] | None = None,
    ) -> None:
        self.kind = kind  # 'communities', 'collections', 'items', 'item_detail'
        self.title = title
        self.all_rows = rows
        self.filter_text = ""
        self.cursor = 0
        self.scroll = 0
        self.community = community
        self.collection = collection
        self.item = item

    @property
    def rows(self) -> list[dict[str, Any]]:
        if not self.filter_text:
            return self.all_rows
        q = self.filter_text.lower()
        return [r for r in self.all_rows if q in self.row_label(r).lower()]

    def row_label(self, row: dict[str, Any]) -> str:
        if self.kind == "communities":
            code = f"[{row['code']}] " if row.get("code") else ""
            if row["collection_count"] > 0:
                meta = f"({row['collection_count']} collections, {row['item_count']} items)"
            else:
                meta = f"({row['item_count']} items, direct)"
            return f"{code}{row['name']}  {meta}"
        if self.kind == "collections":
            return f"{row['name']}  ({row['item_count']} items)"
        if self.kind == "items":
            return row.get("title") or "(Untitled)"
        return row.get("label", "")

    def clamp_cursor(self, list_height: int) -> None:
        visible = self.rows
        if not visible:
            self.cursor = 0
            self.scroll = 0
            return
        self.cursor = max(0, min(self.cursor, len(visible) - 1))
        if self.cursor < self.scroll:
            self.scroll = self.cursor
        elif self.cursor >= self.scroll + list_height:
            self.scroll = self.cursor - list_height + 1


def build_item_detail_rows(
    conn: sqlite3.Connection, item: dict[str, Any], bitstream_map: dict[str, dict[str, Any]]
) -> list[dict[str, Any]]:
    """Build display lines for an item's detail view."""
    lines: list[dict[str, Any]] = [
        {"label": f"Title: {item.get('title') or '(Untitled)'}"},
        {"label": f"Item ID: {item['id']}"},
        {"label": ""},
    ]
    data = parse_data_json(item.get("data_json"))
    for a_block in data:
        author = a_block.get("author") or "(No author)"
        lines.append({"label": f"Author: {author}"})
        for grp in a_block.get("groups", []):
            date_issued = grp.get("dateIssued") or "unknown"
            lines.append({"label": f"  Date Issued: {date_issued}"})
            for sub in grp.get("items", []):
                for uuid in sub.get("files", []):
                    bs = bitstream_map.get(uuid, {})
                    fname = bs.get("filename") or "(unknown filename)"
                    mime = bs.get("mime_type") or "application/pdf (fallback)"
                    size = bs.get("size_bytes")
                    size_str = f"{size:,} B" if size is not None else "?"
                    lines.append({"label": f"    - {fname} [{size_str}, {mime}]"})
                    lines.append({"label": f"      UUID: {uuid}"})
    return lines


def prompt_choice(stdscr: curses.window, message: str, valid_keys: str) -> str | None:
    """Display a 1-line prompt at the bottom and wait for a key in valid_keys."""
    height, width = stdscr.getmaxyx()
    stdscr.move(height - 1, 0)
    stdscr.clrtoeol()
    stdscr.addnstr(height - 1, 0, message, width - 1, curses.A_REVERSE)
    stdscr.refresh()
    while True:
        ch = stdscr.getch()
        if ch in (27,):  # Esc
            return None
        if 0 <= ch <= 255:
            c = chr(ch).lower()
            if c in valid_keys:
                return c


def prompt_filter(stdscr: curses.window, current_filter: str) -> str:
    """Prompt user for a filter string."""
    height, width = stdscr.getmaxyx()
    curses.echo()
    curses.curs_set(1)
    try:
        stdscr.move(height - 1, 0)
        stdscr.clrtoeol()
        prefix = "Filter: "
        stdscr.addnstr(height - 1, 0, prefix, width - 1)
        stdscr.refresh()
        raw = stdscr.getstr(height - 1, len(prefix), max(1, width - len(prefix) - 2))
        return raw.decode("utf-8", errors="ignore").strip()
    finally:
        curses.noecho()
        curses.curs_set(0)


def handle_export(
    stdscr: curses.window, conn: sqlite3.Connection, state: MenuState
) -> str:
    """Export the current menu's tree (or chosen scope) to JSON."""
    if state.kind == "communities":
        visible = state.rows
        if not visible:
            return "Nothing to export."
        comm = visible[state.cursor]
        items = fetch_community_all_items(conn, comm["id"])
        payload = build_export_payload(
            parent_id=comm["id"],
            items=items,
            collection_name=comm["name"],
        )
        out_path = write_export_file(payload, f"community_{comm['name']}")
        return f"Exported {len(items)} items -> {out_path.name} (run: -d {out_path.name})"

    if state.kind == "collections":
        comm = state.community
        assert comm is not None
        visible = state.rows
        if visible:
            choice = prompt_choice(
                stdscr,
                "Export: [s] Selected collection  [c] Entire community  [Esc] Cancel",
                "sc",
            )
            if choice is None:
                return "Export cancelled."
            if choice == "s":
                col = visible[state.cursor]
                items = fetch_items(conn, comm["id"], col["id"])
                payload = build_export_payload(
                    parent_id=comm["id"],
                    items=items,
                    collection_id=col["id"],
                    collection_name=col["name"],
                )
                out_path = write_export_file(payload, f"{comm['name']}_{col['name']}")
                return f"Exported {len(items)} items -> {out_path.name} (run: -d {out_path.name})"

        items = fetch_community_all_items(conn, comm["id"])
        payload = build_export_payload(
            parent_id=comm["id"],
            items=items,
            collection_name=comm["name"],
        )
        out_path = write_export_file(payload, f"community_{comm['name']}")
        return f"Exported {len(items)} items -> {out_path.name} (run: -d {out_path.name})"

    if state.kind == "items":
        comm = state.community
        col = state.collection
        assert comm is not None
        items = state.all_rows
        col_id = col["id"] if col else None
        col_name = col["name"] if col else comm["name"]
        payload = build_export_payload(
            parent_id=comm["id"],
            items=items,
            collection_id=col_id,
            collection_name=col_name,
        )
        base = f"{comm['name']}_{col['name']}" if col else comm["name"]
        out_path = write_export_file(payload, base)
        return f"Exported {len(items)} items -> {out_path.name} (run: -d {out_path.name})"

    if state.kind == "item_detail":
        comm = state.community
        col = state.collection
        item = state.item
        assert comm is not None and item is not None
        col_id = col["id"] if col else None
        col_name = col["name"] if col else comm["name"]
        payload = build_export_payload(
            parent_id=comm["id"],
            items=[item],
            collection_id=col_id,
            collection_name=col_name,
        )
        out_path = write_export_file(payload, item.get("title") or f"item_{item['id']}")
        return f"Exported 1 item -> {out_path.name} (run: -d {out_path.name})"

    return "Nothing to export."


def run_tui(stdscr: curses.window, db_path: Path) -> None:
    """Main curses TUI loop."""
    curses.curs_set(0)
    stdscr.keypad(True)
    if curses.has_colors():
        curses.start_color()
        curses.use_default_colors()
        curses.init_pair(1, curses.COLOR_CYAN, -1)
        curses.init_pair(2, curses.COLOR_GREEN, -1)

    conn = get_connection(db_path)
    try:
        bitstream_map = fetch_bitstream_map(conn)
        communities = fetch_communities(conn)
        stack: list[MenuState] = [
            MenuState(kind="communities", title="Communities", rows=communities)
        ]
        status_msg = "Ready."

        while stack:
            state = stack[-1]
            height, width = stdscr.getmaxyx()
            list_height = max(1, height - 4)
            state.clamp_cursor(list_height)

            stdscr.erase()
            breadcrumb = " > ".join(s.title for s in stack)
            if state.filter_text:
                breadcrumb += f"  [filter: {state.filter_text}]"
            header_attr = curses.color_pair(1) | curses.A_BOLD if curses.has_colors() else curses.A_BOLD
            stdscr.addnstr(0, 0, breadcrumb, width - 1, header_attr)
            stdscr.hline(1, 0, curses.ACS_HLINE, width)

            visible = state.rows
            if not visible:
                stdscr.addnstr(2, 2, "(empty)", width - 3)
            else:
                end_idx = min(len(visible), state.scroll + list_height)
                for row_idx in range(state.scroll, end_idx):
                    y = 2 + (row_idx - state.scroll)
                    label = state.row_label(visible[row_idx])
                    is_selected = row_idx == state.cursor and state.kind != "item_detail"
                    attr = curses.A_REVERSE if is_selected else curses.A_NORMAL
                    prefix = "> " if is_selected else "  "
                    stdscr.addnstr(y, 0, f"{prefix}{label}", width - 1, attr)

            stdscr.hline(height - 2, 0, curses.ACS_HLINE, width)
            help_line = "Up/Down/j/k: Move | Enter: Open | Backspace/b: Back | /: Filter | d: Export JSON | q: Quit"
            footer = f"{status_msg} | {help_line}" if status_msg else help_line
            footer_attr = curses.color_pair(2) if curses.has_colors() and status_msg.startswith("Exported") else curses.A_NORMAL
            stdscr.addnstr(height - 1, 0, footer, width - 1, footer_attr)
            stdscr.refresh()

            ch = stdscr.getch()
            status_msg = ""

            if ch in (ord("q"), ord("Q")):
                break
            if ch in (curses.KEY_UP, ord("k")):
                if state.kind == "item_detail":
                    state.scroll = max(0, state.scroll - 1)
                else:
                    state.cursor = max(0, state.cursor - 1)
            elif ch in (curses.KEY_DOWN, ord("j")):
                if state.kind == "item_detail":
                    state.scroll = min(max(0, len(visible) - list_height), state.scroll + 1)
                else:
                    state.cursor = min(max(0, len(visible) - 1), state.cursor + 1)
            elif ch == curses.KEY_PPAGE:
                state.cursor = max(0, state.cursor - list_height)
            elif ch == curses.KEY_NPAGE:
                state.cursor = min(max(0, len(visible) - 1), state.cursor + list_height)
            elif ch in (curses.KEY_HOME, ord("g")):
                state.cursor = 0
                state.scroll = 0
            elif ch in (curses.KEY_END, ord("G")):
                state.cursor = max(0, len(visible) - 1)
            elif ch in (curses.KEY_BACKSPACE, 127, 8, curses.KEY_LEFT, ord("h"), ord("b"), 27):
                if state.filter_text and ch == 27:
                    state.filter_text = ""
                    state.cursor = 0
                    state.scroll = 0
                elif len(stack) > 1:
                    stack.pop()
            elif ch == ord("/"):
                state.filter_text = prompt_filter(stdscr, state.filter_text)
                state.cursor = 0
                state.scroll = 0
            elif ch in (ord("d"), ord("D")):
                status_msg = handle_export(stdscr, conn, state)
            elif ch in (10, 13, curses.KEY_ENTER, curses.KEY_RIGHT, ord("l")):
                if not visible:
                    continue
                if state.kind == "communities":
                    comm = visible[state.cursor]
                    if comm["collection_count"] > 0:
                        cols = fetch_collections(conn, comm["id"])
                        stack.append(
                            MenuState(
                                kind="collections",
                                title=comm["name"],
                                rows=cols,
                                community=comm,
                            )
                        )
                    else:
                        items = fetch_items(conn, comm["id"], None)
                        stack.append(
                            MenuState(
                                kind="items",
                                title=comm["name"],
                                rows=items,
                                community=comm,
                                collection=None,
                            )
                        )
                elif state.kind == "collections":
                    col = visible[state.cursor]
                    items = fetch_items(conn, col["community_id"], col["id"])
                    stack.append(
                        MenuState(
                            kind="items",
                            title=col["name"],
                            rows=items,
                            community=state.community,
                            collection=col,
                        )
                    )
                elif state.kind == "items":
                    item = visible[state.cursor]
                    detail_rows = build_item_detail_rows(conn, item, bitstream_map)
                    stack.append(
                        MenuState(
                            kind="item_detail",
                            title=item.get("title") or "(Untitled)",
                            rows=detail_rows,
                            community=state.community,
                            collection=state.collection,
                            item=item,
                        )
                    )
    finally:
        conn.close()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Interactive tree menu & downloader for parsed_lib.db"
    )
    parser.add_argument(
        "--db",
        help="Path to parsed_lib.db (default: /home/themoonvyy/my-projects/lib/parsed_lib.db)",
    )
    parser.add_argument(
        "-d",
        "--download",
        metavar="JSON_FILE",
        help="Download bitstreams listed in an exported JSON file",
    )
    parser.add_argument(
        "-w",
        "--workers",
        type=int,
        default=4,
        help="Number of parallel download workers (default: 4)",
    )
    parser.add_argument(
        "--retries",
        type=int,
        default=3,
        help="Number of retry attempts per file (default: 3)",
    )
    args = parser.parse_args()
    db_path = resolve_db_path(args.db)

    if args.download:
        return download_from_json(
            Path(args.download).expanduser().resolve(),
            db_path,
            workers=args.workers,
            retries=args.retries,
        )

    if not db_path.exists():
        print(f"Error: Database not found: {db_path}", file=sys.stderr)
        return 1

    curses.wrapper(run_tui, db_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
