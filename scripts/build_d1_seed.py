#!/usr/bin/env python3
"""
Phase 3: Generate D1-compatible SQL seed files (no BEGIN/COMMIT transactions,
batched multi-row INSERTs, chunked under 400 KB per file) from:
  - parsed_lib.db (Organized Library)
  - data/key_topics.json (CSE & AIML 2nd Year Key Topics & Revision)
"""

from __future__ import annotations

import json
import re
import sqlite3
from collections import defaultdict
from pathlib import Path
from typing import Any

ROOT = Path("/home/themoonvyy/my-projects/lib")
LIB_DB = ROOT / "parsed_lib.db"
TOPICS_JSON = ROOT / "data" / "key_topics.json"
DB_DIR = ROOT / "db"
SEEDS_DIR = DB_DIR / "seeds"

DOWNLOAD_URL_TEMPLATE = "http://192.168.10.87:4000/bitstreams/{uuid}/download"
MAX_CHUNK_BYTES = 350_000


def sql_val(v: Any) -> str:
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "1" if v else "0"
    if isinstance(v, (int, float)):
        return str(v)
    s = str(v).replace("\x00", "")
    # Escape single quotes for SQLite
    return "'" + s.replace("'", "''") + "'"


def batched_inserts(table: str, cols: list[str], rows: list[tuple[Any, ...]], batch_size: int = 40) -> list[str]:
    if not rows:
        return []
    col_list = ", ".join(cols)
    stmts: list[str] = []
    for i in range(0, len(rows), batch_size):
        chunk = rows[i : i + batch_size]
        values_sql = ",\n  ".join("(" + ", ".join(sql_val(x) for x in r) + ")" for r in chunk)
        stmts.append(f"INSERT INTO {table} ({col_list}) VALUES\n  {values_sql};")
    return stmts


def write_chunked_sql(prefix: str, stmts: list[str]) -> list[Path]:
    SEEDS_DIR.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []
    buf: list[str] = []
    buf_bytes = 0
    part = 1

    def flush():
        nonlocal buf, buf_bytes, part
        if not buf:
            return
        path = SEEDS_DIR / f"{prefix}_{part:02d}.sql"
        path.write_text("\n\n".join(buf) + "\n", encoding="utf-8")
        written.append(path)
        buf = []
        buf_bytes = 0
        part += 1

    for st in stmts:
        st_bytes = len(st.encode("utf-8")) + 2
        if buf and buf_bytes + st_bytes > MAX_CHUNK_BYTES:
            flush()
        buf.append(st)
        buf_bytes += st_bytes
    flush()
    return written


def build_library_statements() -> list[str]:
    conn = sqlite3.connect(LIB_DB)
    comms = conn.execute("SELECT id, code, name FROM communities ORDER BY id").fetchall()
    cols = conn.execute("SELECT id, community_id, name FROM collections ORDER BY id").fetchall()
    items = conn.execute("SELECT id, community_id, collection_id, title, data_json FROM items ORDER BY id").fetchall()
    bitstreams = conn.execute("SELECT uuid, item_id, filename, size_bytes, mime_type FROM bitstreams").fetchall()
    conn.close()

    comm_map = {cid: (code, name) for cid, code, name in comms}
    col_map = {col_id: name for col_id, _, name in cols}
    bs_info = {uuid: (item_id, fn, sz, mime) for uuid, item_id, fn, sz, mime in bitstreams}

    comm_cols_count: dict[int, int] = defaultdict(int)
    for _, comm_id, _ in cols:
        comm_cols_count[comm_id] += 1

    comm_items_count: dict[int, int] = defaultdict(int)
    col_items_count: dict[int, int] = defaultdict(int)
    comm_files_count: dict[int, int] = defaultdict(int)
    col_files_count: dict[int, int] = defaultdict(int)

    item_rows: list[tuple[Any, ...]] = []
    item_fts_rows: list[tuple[Any, ...]] = []
    bitstream_rows: list[tuple[Any, ...]] = []
    seen_bs: set[str] = set()

    for item_id, comm_id, col_id, title, data_json in items:
        comm_code, comm_name = comm_map.get(comm_id, (None, ""))
        col_name = col_map.get(col_id) if col_id is not None else None
        comm_items_count[comm_id] += 1
        if col_id is not None:
            col_items_count[col_id] += 1

        authors: list[str] = []
        years: set[int] = set()
        file_count = 0

        for entry in json.loads(data_json):
            author = (entry.get("author") or "").strip()
            if author and author not in authors:
                authors.append(author)
            for grp in entry.get("groups", []):
                date_issued = (grp.get("dateIssued") or "").strip()
                m_yr = re.search(r"(20\d{2}|19\d{2})", date_issued)
                yr = int(m_yr.group(1)) if m_yr else None
                if yr:
                    years.add(yr)
                for sub_it in grp.get("items", []):
                    item_num = sub_it.get("itemNum")
                    for uuid in sub_it.get("files", []):
                        file_count += 1
                        comm_files_count[comm_id] += 1
                        if col_id is not None:
                            col_files_count[col_id] += 1
                        if uuid not in seen_bs:
                            seen_bs.add(uuid)
                            _, fn, sz, mime = bs_info.get(uuid, (item_id, None, None, None))
                            bitstream_rows.append(
                                (
                                    uuid,
                                    item_id,
                                    comm_id,
                                    col_id,
                                    fn,
                                    sz,
                                    mime,
                                    author or None,
                                    date_issued or None,
                                    yr,
                                    item_num,
                                    DOWNLOAD_URL_TEMPLATE.format(uuid=uuid),
                                )
                            )

        author_names = ", ".join(authors)
        years_json = json.dumps(sorted(years, reverse=True))
        item_rows.append(
            (
                item_id,
                comm_id,
                col_id,
                title or "",
                comm_name or "",
                comm_code,
                col_name,
                author_names,
                years_json,
                file_count,
                data_json,
            )
        )
        item_fts_rows.append(
            (
                item_id,
                comm_id,
                col_id,
                title or "",
                comm_name or "",
                col_name or "",
                author_names,
            )
        )

    comm_rows = [
        (cid, code, name, comm_cols_count[cid], comm_items_count[cid], comm_files_count[cid])
        for cid, code, name in comms
    ]
    col_rows = [
        (col_id, comm_id, name, col_items_count[col_id], col_files_count[col_id])
        for col_id, comm_id, name in cols
    ]

    stmts: list[str] = []
    stmts += batched_inserts("communities", ["id", "code", "name", "collection_count", "item_count", "file_count"], comm_rows, 50)
    stmts += batched_inserts("collections", ["id", "community_id", "name", "item_count", "file_count"], col_rows, 50)
    stmts += batched_inserts(
        "items",
        ["id", "community_id", "collection_id", "title", "community_name", "community_code", "collection_name", "author_names", "years_json", "file_count", "data_json"],
        item_rows,
        25,
    )
    stmts += batched_inserts(
        "bitstreams",
        ["uuid", "item_id", "community_id", "collection_id", "filename", "size_bytes", "mime_type", "author", "date_issued", "exam_year", "item_num", "download_url"],
        bitstream_rows,
        40,
    )
    stmts += batched_inserts(
        "items_fts",
        ["item_id", "community_id", "collection_id", "title", "community_name", "collection_name", "author_names"],
        item_fts_rows,
        40,
    )
    return stmts


def build_topics_statements() -> tuple[list[str], list[str]]:
    data = json.load(TOPICS_JSON.open(encoding="utf-8"))

    course_rows: list[tuple[Any, ...]] = []
    co_rows: list[tuple[Any, ...]] = []
    node_rows: list[tuple[Any, ...]] = []
    paper_rows: list[tuple[Any, ...]] = []
    question_rows: list[tuple[Any, ...]] = []
    question_fts_rows: list[tuple[Any, ...]] = []

    for dept_code, dept_data in data["departments"].items():
        dept_name = dept_data["dept_name"]
        for c in dept_data["courses"]:
            code = c["course_code"]
            st = c["stats"]
            course_rows.append(
                (
                    dept_code,
                    dept_name,
                    code,
                    c["course_name"],
                    c["semester"],
                    c["strategy_note"],
                    c["has_cross_dept_sources"],
                    json.dumps(c["source_badges"]),
                    st["papers_used_count"],
                    st["leaf_topics_total"],
                    st["leaf_topics_covered"],
                    st["question_count"],
                    st["distinct_papers_count"],
                    st["total_marks"],
                    json.dumps(st["bloom_counts"]),
                    json.dumps(st["co_counts"]),
                )
            )

            for co_code, desc in sorted(c["course_outcomes"].items()):
                co_rows.append((dept_code, code, co_code, desc))

            for ps in c["papers_used"]:
                paper_rows.append(
                    (
                        ps["paper_id"],
                        dept_code,
                        code,
                        ps["bitstream_uuid"],
                        ps["download_url"],
                        ps["paper_code"],
                        ps["paper_title"],
                        ps["exam_session"],
                        ps["exam_year"],
                        ps["source_dept"],
                        ps["is_cross_dept"],
                        ps["source_label"],
                        ps["is_partial_paper"],
                        ps["mapped_questions"],
                    )
                )

            for u_idx, u in enumerate(c["units"], 1):
                ust = u["stats"]
                node_rows.append(
                    (
                        u["node_id"],
                        dept_code,
                        code,
                        None,
                        "unit",
                        u["unit"],
                        u_idx,
                        u["title"],
                        ust["question_count"],
                        ust["distinct_papers_count"],
                        ust["total_marks"],
                        json.dumps(ust["bloom_counts"]),
                        json.dumps(ust["co_counts"]),
                        json.dumps(ust["years_asked"]),
                        ust["high_yield_score"],
                    )
                )

                for mt_idx, mt in enumerate(u["main_topics"], 1):
                    mst = mt["stats"]
                    node_rows.append(
                        (
                            mt["node_id"],
                            dept_code,
                            code,
                            u["node_id"],
                            "main_topic",
                            u["unit"],
                            mt_idx,
                            mt["title"],
                            mst["question_count"],
                            mst["distinct_papers_count"],
                            mst["total_marks"],
                            json.dumps(mst["bloom_counts"]),
                            json.dumps(mst["co_counts"]),
                            json.dumps(mst["years_asked"]),
                            mst["high_yield_score"],
                        )
                    )

                    for st_idx, sub in enumerate(mt["sub_topics"], 1):
                        sst = sub["stats"]
                        node_rows.append(
                            (
                                sub["node_id"],
                                dept_code,
                                code,
                                mt["node_id"],
                                "sub_topic",
                                u["unit"],
                                st_idx,
                                sub["title"],
                                sst["question_count"],
                                sst["distinct_papers_count"],
                                sst["total_marks"],
                                json.dumps(sst["bloom_counts"]),
                                json.dumps(sst["co_counts"]),
                                json.dumps(sst["years_asked"]),
                                sst["high_yield_score"],
                            )
                        )

                        for lf_idx, lf in enumerate(sub["leaf_topics"], 1):
                            lst = lf["stats"]
                            node_rows.append(
                                (
                                    lf["node_id"],
                                    dept_code,
                                    code,
                                    sub["node_id"],
                                    "leaf_topic",
                                    u["unit"],
                                    lf_idx,
                                    lf["title"],
                                    lst["question_count"],
                                    lst["distinct_papers_count"],
                                    lst["total_marks"],
                                    json.dumps(lst["bloom_counts"]),
                                    json.dumps(lst["co_counts"]),
                                    json.dumps(lst["years_asked"]),
                                    lst["high_yield_score"],
                                )
                            )

                            for q in lf["questions"]:
                                question_rows.append(
                                    (
                                        q["question_id"],
                                        dept_code,
                                        code,
                                        lf["node_id"],
                                        sub["node_id"],
                                        mt["node_id"],
                                        u["unit"],
                                        q["paper_id"],
                                        q["bitstream_uuid"],
                                        q["download_url"],
                                        q["paper_code"],
                                        q["paper_title"],
                                        q["exam_session"],
                                        q["exam_year"],
                                        q["source_dept"],
                                        q["is_cross_dept"],
                                        q["source_label"],
                                        q["q_path"],
                                        q["part"],
                                        q["paper_unit"],
                                        q["parent_prompt"],
                                        q["text"],
                                        q["full_prompt"],
                                        q["marks"],
                                        q["bloom_level"],
                                        json.dumps(q["cos"]),
                                        q["inherited_meta"],
                                        q["match_score"],
                                        q["match_confidence"],
                                    )
                                )
                                question_fts_rows.append(
                                    (
                                        q["question_id"],
                                        dept_code,
                                        code,
                                        lf["node_id"],
                                        q["full_prompt"],
                                        q["paper_title"],
                                    )
                                )

    meta_stmts: list[str] = []
    meta_stmts += batched_inserts(
        "syllabus_courses",
        [
            "dept_code", "dept_name", "course_code", "course_name", "semester", "strategy_note",
            "has_cross_dept_sources", "source_badges_json", "papers_used_count", "leaf_topics_total",
            "leaf_topics_covered", "question_count", "distinct_papers_count", "total_marks",
            "bloom_counts_json", "co_counts_json",
        ],
        course_rows,
        20,
    )
    meta_stmts += batched_inserts("course_outcomes", ["dept_code", "course_code", "co_code", "description"], co_rows, 50)
    meta_stmts += batched_inserts(
        "syllabus_nodes",
        [
            "node_id", "dept_code", "course_code", "parent_id", "level", "unit_no", "sort_order", "title",
            "question_count", "distinct_papers_count", "total_marks", "bloom_counts_json",
            "co_counts_json", "years_asked_json", "high_yield_score",
        ],
        node_rows,
        40,
    )
    meta_stmts += batched_inserts(
        "parsed_papers",
        [
            "paper_id", "dept_code", "course_code", "bitstream_uuid", "download_url", "paper_code",
            "paper_title", "exam_session", "exam_year", "source_dept", "is_cross_dept",
            "source_label", "is_partial_paper", "mapped_questions",
        ],
        paper_rows,
        30,
    )

    q_stmts: list[str] = []
    q_stmts += batched_inserts(
        "questions",
        [
            "question_id", "dept_code", "course_code", "node_id", "sub_topic_id", "main_topic_id", "unit_no",
            "paper_id", "bitstream_uuid", "download_url", "paper_code", "paper_title",
            "exam_session", "exam_year", "source_dept", "is_cross_dept", "source_label",
            "q_path", "part", "paper_unit", "parent_prompt", "text", "full_prompt",
            "marks", "bloom_level", "cos_json", "inherited_meta", "match_score", "match_confidence",
        ],
        question_rows,
        25,
    )
    q_stmts += batched_inserts(
        "questions_fts",
        ["question_id", "dept_code", "course_code", "node_id", "full_prompt", "paper_title"],
        question_fts_rows,
        40,
    )
    return meta_stmts, q_stmts


def main() -> None:
    if SEEDS_DIR.exists():
        for old in SEEDS_DIR.glob("*.sql"):
            old.unlink()

    lib_stmts = build_library_statements()
    meta_stmts, q_stmts = build_topics_statements()

    files: list[Path] = []
    files += write_chunked_sql("01_library", lib_stmts)
    files += write_chunked_sql("02_syllabus_meta", meta_stmts)
    files += write_chunked_sql("03_questions", q_stmts)

    print("Generated seed files:")
    for f in files:
        print(f"  {f.relative_to(ROOT)} ({f.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
