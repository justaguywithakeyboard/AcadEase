#!/usr/bin/env python3
"""
Phase 1: Audit, deduplicate, and parse question papers (.md) into a structured
hierarchical JSON dataset (data/parsed_papers.json) with an audit report
(data/parse_audit.md).
"""

from __future__ import annotations

import glob
import hashlib
import json
import os
import re
import sqlite3
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any

ROOT = Path("/home/themoonvyy/my-projects/lib")
DB_PATH = ROOT / "parsed_lib.db"
OUT_JSON = ROOT / "data" / "parsed_papers.json"
OUT_AUDIT = ROOT / "data" / "parse_audit.md"

DOWNLOAD_URL_TEMPLATE = "http://192.168.10.87:4000/bitstreams/{uuid}/download"

# First Year folders relevant to CSE 2nd Year syllabus fallback (plus Java/OS/Math/Python)
FY_TARGET_FOLDERS = [
    "Introduction to Internet of Things",
    "Introduction to Internet of Things (IOT)",
    "Operating System",
    "Object Oriented Programming with Java",
    "Linear Algebra & Analysis",
    "Calculus, Differential Equations & Linear Algebra",
    "Calculus, Ordinary Differential Equations & Linear Algebra",
    "Complex Analysis, Statistics Probability & Numerical Techniques",
    "C & Basics of Python Programming",
    "C & Basic of Python Programming",
    "Introduction to Python Programming",
]

ROMAN_TO_INT = {
    "I": 1,
    "II": 2,
    "III": 3,
    "IV": 4,
    "V": 5,
    "VI": 6,
    "1": 1,
    "2": 2,
    "3": 3,
    "4": 4,
    "5": 5,
}

SEM_WORDS = {
    "first": 1,
    "second": 2,
    "third": 3,
    "fourth": 4,
    "fifth": 5,
    "sixth": 6,
    "seventh": 7,
    "eighth": 8,
}


@dataclass
class SourceFile:
    source_dept: str        # "CSE" | "AIML" | "FY"
    source_collection: str  # "2nd Year" | "First Year"
    is_cross_dept: bool
    source_label: str
    folder_subject: str
    folder_branch: str
    folder_year: str
    bitstream_uuid: str
    md_path: Path
    pdf_path: Path | None


def collect_source_files() -> list[SourceFile]:
    """Collect .md files from CSE 2nd Year, AIML 2nd Year, and targeted First Year folders."""
    collected: list[SourceFile] = []

    def add_tree(base: Path, dept: str, coll: str, cross: bool, label: str, folder_filter: set[str] | None = None):
        if not base.exists():
            return
        for md in sorted(base.rglob("*.md")):
            rel = md.relative_to(base)
            parts = rel.parts
            if len(parts) < 5:
                continue
            folder_subject = parts[0]
            if folder_filter is not None and folder_subject not in folder_filter:
                continue
            folder_branch = parts[1]
            folder_year = parts[2]
            uuid = parts[3]
            pdf_candidate = md.with_suffix(".pdf")
            collected.append(
                SourceFile(
                    source_dept=dept,
                    source_collection=coll,
                    is_cross_dept=cross,
                    source_label=label,
                    folder_subject=folder_subject,
                    folder_branch=folder_branch,
                    folder_year=folder_year,
                    bitstream_uuid=uuid,
                    md_path=md,
                    pdf_path=pdf_candidate if pdf_candidate.exists() else None,
                )
            )

    add_tree(ROOT / "cse" / "2nd Year", "CSE", "2nd Year", False, "CSE • 2nd Year")
    add_tree(ROOT / "aiml" / "2nd Year", "AIML", "2nd Year", True, "From AIML • 2nd Year")
    add_tree(
        ROOT / "downloads_old" / "First Year",
        "FY",
        "First Year",
        True,
        "From First Year",
        folder_filter=set(FY_TARGET_FOLDERS),
    )
    return collected


def load_db_metadata() -> dict[str, dict[str, Any]]:
    """Load bitstream + item + community + collection metadata keyed by bitstream UUID."""
    conn = sqlite3.connect(DB_PATH)
    rows = conn.execute(
        """
        SELECT b.uuid, b.filename, b.size_bytes, b.mime_type,
               i.id, i.title, i.data_json,
               c.id, c.code, c.name,
               col.id, col.name
        FROM bitstreams b
        JOIN items i ON i.id = b.item_id
        JOIN communities c ON c.id = i.community_id
        LEFT JOIN collections col ON col.id = i.collection_id
        """
    ).fetchall()
    conn.close()

    meta: dict[str, dict[str, Any]] = {}
    for uuid, fn, sz, mime, item_id, title, data_json, comm_id, comm_code, comm_name, col_id, col_name in rows:
        meta[uuid] = {
            "filename": fn,
            "size_bytes": sz,
            "mime_type": mime,
            "item_id": item_id,
            "db_title": title,
            "community_id": comm_id,
            "community_code": comm_code,
            "community_name": comm_name,
            "collection_id": col_id,
            "collection_name": col_name,
        }
    return meta


def normalize_md_lines(raw_text: str) -> list[str]:
    """Flatten markdown tables into clean lines and strip separator/page-break artifacts."""
    lines: list[str] = []
    for raw in raw_text.splitlines():
        s = raw.strip()
        if not s:
            continue
        # Skip markdown table separator rows: | --- | --- |
        if re.match(r"^\|[\s\-:|]+\|$", s):
            continue
        if s.startswith("|") or s.endswith("|"):
            # Extract non-empty cells from markdown table row
            cells = [c.strip() for c in s.strip("|").split("|")]
            cells = [c for c in cells if c and not re.match(r"^[-:]+$", c)]
            s = "  ".join(cells).strip()
            if not s:
                continue
        # Collapse excessive spaces while keeping double-space hints normalized to single space
        s = re.sub(r"\s+", " ", s).strip()
        # Filter out pure page number / USN / Contd / star lines
        if re.match(r"^Page\s*No\.{0,3}\s*\d*$", s, re.I):
            continue
        if re.match(r"^U\.?\s*S\.?\s*N\.?$", s, re.I):
            continue
        if re.match(r"^Contd[.…\s]*\d*$", s, re.I):
            continue
        if re.match(r"^(?:[*_\-=]\s*){3,}$", s):
            continue
        # Strip inline Page No... / USN / Contd prefixes/suffixes if merged in table row
        s = re.sub(r"\bPage\s*No\.{0,3}\s*\d+\b", "", s, flags=re.I).strip()
        s = re.sub(r"\bU\.?\s*S\.?\s*N\.?\b", "", s, flags=re.I).strip()
        s = re.sub(r"\bContd[.…]+\s*\d*\b", "", s, flags=re.I).strip()
        s = re.sub(r"\s*(?:\*\s+){2,}\*?\s*$", "", s).strip()
        if len(lines) > 8:
            s = re.sub(r"\bP?\d{2}[A-Z]{2,6}(?:[-/][A-Z]{2,4})*\d{2,4}[A-Z]?\b", "", s).strip()
        # Clean PDF font-encoding (cid:N) artifacts and Symbol PUA matrix box chars
        s = re.sub(r"(?:\(cid:\d+\)\s*)+", " [math] ", s)
        s = re.sub(r"[\uf8ee-\uf8fb]", " ", s)
        s = re.sub(r"\s+", " ", s).strip()
        # Strip standalone paper code lines ONLY after top header (page-2+ headers)
        if len(lines) > 8 and re.match(r"^P?\d{2}[A-Z]{2,6}(?:/[A-Z]{2,4})?\d{2,4}[A-Z]?$", s):
            continue
        if s:
            lines.append(s)
    return lines


def extract_header_metadata(lines: list[str], sf: SourceFile) -> dict[str, Any]:
    """Extract paper code, title, semester, exam session/year, and CO definitions."""
    header_lines: list[str] = []
    body_start_idx = 0
    for idx, ln in enumerate(lines):
        if re.match(r"^Q\.?\s*No\.?\b", ln, re.I) or re.match(r"^I\s*:\s*PART\s*-\s*A\b", ln, re.I) or re.match(r"^UNIT\s*[-–:]?\s*[IVX1-5]+\b", ln, re.I):
            body_start_idx = idx
            break
        header_lines.append(ln)
    else:
        body_start_idx = min(len(lines), 30)

    header_text = "\n".join(header_lines)

    # Paper code: look for code token near top (e.g. P22CS302, P24CI306, P18CS43, 18MA41, P22MAAI/CD401, P22AI/CS/IS404)
    paper_code = None
    for ln in header_lines[:10]:
        m = re.search(r"\b(P?\d{2}[A-Z]{2,6}(?:[-/][A-Z]{2,4})*\d{2,4}[A-Z]?)\b", ln)
        if m:
            paper_code = m.group(1)
            break
    if not paper_code:
        m_fn = re.match(r"^(P?\d{2}[A-Z]{2,6}(?:[-/][A-Z]{2,4})*\d{2,4})", sf.md_path.stem, re.I)
        if m_fn:
            paper_code = m_fn.group(1).upper()

    # Semester & session/year
    semester = None
    exam_session = None
    exam_year = None
    for ln in header_lines[:18]:
        m_sem = re.search(r"\b(First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth)\s+Semester\b", ln, re.I)
        if m_sem:
            semester = SEM_WORDS.get(m_sem.group(1).lower())
        m_exam = re.search(r"Examination\s*[;:,]?\s*(.+)$", ln, re.I)
        if m_exam:
            exam_session = m_exam.group(1).strip(" .;-")
            m_yr = re.search(r"(20\d{2})", exam_session)
            if m_yr:
                exam_year = int(m_yr.group(1))

    if exam_year is None and sf.folder_year.isdigit():
        exam_year = int(sf.folder_year)

    # Paper title: typically right after "Examination; ..." and before "Time:" / "Course Outcome" / "(Common"
    paper_title = None
    for idx, ln in enumerate(header_lines[:20]):
        if re.search(r"Examination", ln, re.I):
            for nxt in header_lines[idx + 1 : idx + 5]:
                if re.search(r"^(Time:|Max\.|Course Outcome|Note:|\(Common)", nxt, re.I):
                    break
                if re.match(r"^\(.*\)$", nxt):
                    continue
                # Skip branch lines such as "AI&ML/Computer/Information Science and Engineering"
                if re.search(r"(Science\s+and\s+Engineering|Computer\s*/\s*Information)", nxt, re.I):
                    continue
                paper_title = nxt.strip()
                break
            break
    if not paper_title:
        paper_title = sf.folder_subject

    # Course outcomes
    course_outcomes: dict[str, str] = {}
    co_active: str | None = None
    in_co = False
    for ln in header_lines:
        if re.match(r"^Course\s+Outcomes?\b", ln, re.I):
            in_co = True
            continue
        if re.match(r"^Note\s*:", ln, re.I):
            in_co = False
            co_active = None
            continue
        if in_co:
            if re.match(r"^The\s+Students?\s+will\s+be\s+able\s+to\s*:?$", ln, re.I):
                continue
            m_co = re.match(r"^(CO\s*\d+)\s*[:\-–.]\s*(.+)$", ln, re.I)
            if m_co:
                co_active = re.sub(r"\s+", "", m_co.group(1).upper())
                course_outcomes[co_active] = m_co.group(2).strip()
            elif co_active:
                course_outcomes[co_active] = (course_outcomes[co_active] + " " + ln).strip()

    return {
        "paper_code": paper_code,
        "paper_title": paper_title,
        "semester": semester,
        "exam_session": exam_session,
        "exam_year": exam_year,
        "course_outcomes": course_outcomes,
        "body_start_idx": body_start_idx,
    }


# Regexes for trailing or standalone metadata: Marks (incl. 2+7), BL (L1-L6, L3.4, or 1-6 before CO), CO (CO1-CO6), PO (PO1,2...)
MARKS_EXPR = r"(\d{1,2}(?:\s*\+\s*\d{1,2})?)"
BL_GROUP = r"L[1-6](?:\.[1-6])?(?:\s*[,/&]\s*L?[1-6](?:\.[1-6])?)*"
BL_OR_DIGIT_GROUP = r"(?:L?[1-6](?:\.[1-6])?(?:\s*[,/&]\s*L?[1-6](?:\.[1-6])?)*)"
CO_GROUP = r"CO\s*[1-6](?:\s*[,/&]\s*(?:CO\s*)?[1-6])*"
PO_GROUP = r"PO\s*[\d,\s\-/&]+"

META_FULL_RE = re.compile(
    rf"(?:^|\s){MARKS_EXPR}\s+({BL_OR_DIGIT_GROUP})\s+({CO_GROUP})(?:\s*({PO_GROUP}))?",
    re.I,
)
META_NO_PO_CO_ONLY_RE = re.compile(
    rf"(?:^|\s){MARKS_EXPR}\s+({BL_OR_DIGIT_GROUP})\s+({CO_GROUP})\s*$",
    re.I,
)
META_MARKS_CO_RE = re.compile(
    rf"(?:^|\s){MARKS_EXPR}\s+({CO_GROUP})(?:\s*({PO_GROUP}))?\s*$",
    re.I,
)
META_MARKS_BL_RE = re.compile(rf"(?:^|\s){MARKS_EXPR}\s+({BL_GROUP})\s*$", re.I)
META_BL_CO_ONLY_RE = re.compile(
    rf"^({BL_GROUP})\s+({CO_GROUP})(?:\s*({PO_GROUP}))?\s*$",
    re.I,
)
META_PO_ONLY_LINE_RE = re.compile(rf"^{PO_GROUP}$", re.I)
META_MARKS_ONLY_LINE_RE = re.compile(r"^(\d{1,2})\s*$")
META_TRAILING_MARKS_RE = re.compile(r"\s+(\d{1,2})\s*$")


def parse_marks_expr(raw: str | None) -> int | None:
    if not raw:
        return None
    parts = [int(p) for p in re.findall(r"\d+", raw)]
    if not parts:
        return None
    total = sum(parts)
    return total if 1 <= total <= 25 else None


def parse_co_list(raw_co: str | None) -> list[str]:
    if not raw_co:
        return []
    raw_co = raw_co.upper().replace("CO", "")
    nums = re.findall(r"[1-6]", raw_co)
    return [f"CO{n}" for n in nums]


def parse_bl(raw_bl: str | None) -> str | None:
    if not raw_bl:
        return None
    m = re.search(r"L?([1-6])", raw_bl.upper())
    return f"L{m.group(1)}" if m else None


def extract_inline_meta(line: str, allow_marks_only_eol: bool = False) -> tuple[str, dict[str, Any]]:
    """Strip and return (clean_text, {marks, bloom_level, cos, po}) from a line."""
    meta: dict[str, Any] = {}

    if META_PO_ONLY_LINE_RE.match(line.strip()):
        meta["po"] = line.strip()
        return "", meta

    # Strip trailing PO tag that wrapped onto the end of a question line (e.g. "... PO1,2,")
    line = re.sub(r"\s+PO\s*[\d,\s\-/&]+\s*$", "", line, flags=re.I).strip()

    m = META_FULL_RE.search(line)
    if m:
        marks_val = parse_marks_expr(m.group(1))
        if marks_val is not None:
            meta["marks"] = marks_val
            meta["bloom_level"] = parse_bl(m.group(2))
            meta["cos"] = parse_co_list(m.group(3))
            if m.group(4):
                meta["po"] = m.group(4).strip()
            clean = (line[: m.start()] + " " + line[m.end() :]).strip()
            return clean, meta

    m_mc = META_MARKS_CO_RE.search(line)
    if m_mc:
        marks_val = parse_marks_expr(m_mc.group(1))
        if marks_val is not None:
            meta["marks"] = marks_val
            meta["cos"] = parse_co_list(m_mc.group(2))
            if m_mc.group(3):
                meta["po"] = m_mc.group(3).strip()
            return line[: m_mc.start()].strip(), meta

    # Also catch trailing PO stripped first if BL/CO matched just before it
    m_bc = META_BL_CO_ONLY_RE.match(line.strip())
    if m_bc:
        meta["bloom_level"] = parse_bl(m_bc.group(1))
        meta["cos"] = parse_co_list(m_bc.group(2))
        if m_bc.group(3):
            meta["po"] = m_bc.group(3).strip()
        return "", meta

    m_mb = META_MARKS_BL_RE.search(line)
    if m_mb:
        marks_val = parse_marks_expr(m_mb.group(1))
        if marks_val is not None:
            meta["marks"] = marks_val
            meta["bloom_level"] = parse_bl(m_mb.group(2))
            return line[: m_mb.start()].strip(), meta

    m_mo = META_MARKS_ONLY_LINE_RE.match(line.strip())
    if m_mo:
        marks_val = int(m_mo.group(1))
        if 1 <= marks_val <= 20:
            meta["marks"] = marks_val
            return "", meta

    if allow_marks_only_eol:
        # Careful: only strip trailing integer marks if preceded by sentence-ending punctuation
        m_tm = re.search(r"([.?)])\s+(\d{1,2})\s*$", line)
        if m_tm:
            marks_val = int(m_tm.group(2))
            if 1 <= marks_val <= 20:
                meta["marks"] = marks_val
                clean = line[: m_tm.start(2)].strip()
                return clean, meta

    return line, meta


def merge_meta(target: dict[str, Any], new_meta: dict[str, Any]) -> None:
    if "marks" in new_meta and target.get("marks") is None:
        target["marks"] = new_meta["marks"]
    if "bloom_level" in new_meta and target.get("bloom_level") is None:
        target["bloom_level"] = new_meta["bloom_level"]
    if new_meta.get("cos") and not target.get("cos"):
        target["cos"] = new_meta["cos"]
    if "po" in new_meta and target.get("po") is None:
        target["po"] = new_meta["po"]


# Question start patterns
PART_RE = re.compile(r"^(?:[IVX]+\s*:\s*)?PART\s*[-–:]?\s*([AB])\b", re.I)
UNIT_RE = re.compile(r"^(?:UNIT|MODULE)\s*[-–:]?\s*([IVX]+|[1-5])\b", re.I)
Q_SUB_START_RE = re.compile(r"^(?:(\d{1,2}|I)\s+)?([a-f])\s*[.)]\s*(.*)$")
Q_NUM_ONLY_RE = re.compile(r"^(\d{1,2})\s*[.)]?\s*$")
Q_NUM_START_RE = re.compile(r"^(\d{1,2})\s*[.)]\s+(.*)$")
SUB_SUB_INLINE_RE = re.compile(r"(?:^|\s)(i{1,3}|iv|v|vi{0,2})\s*[)]\s+", re.I)


def split_inline_sub_sub(text: str) -> tuple[str, list[tuple[str, str]]]:
    """
    If text contains inline sub-sub-questions like 'i) ... ii) ...',
    return (stem_text, [(label, part_text), ...]).
    Only triggers when at least 'i)' and 'ii)' or leading 'i)' exist cleanly.
    """
    matches = list(re.finditer(r"(?:^|\s)(i{1,3}|iv|v)\s*\)\s+", text, re.I))
    if not matches:
        return text, []
    labels = [m.group(1).lower() for m in matches]
    # Guard against false positives like single '(i)' or non-sequential random 'i)'
    if labels[0] != "i":
        return text, []
    if len(labels) == 1 and matches[0].start() > 0:
        # Single i) inline might just be a parenthetical; keep unless ii) follows later
        return text, []

    stem = text[: matches[0].start()].strip()
    parts: list[tuple[str, str]] = []
    for idx, m in enumerate(matches):
        lbl = m.group(1).lower()
        start = m.end()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(text)
        part_txt = text[start:end].strip()
        if part_txt:
            parts.append((lbl, part_txt))
    return stem, parts


def parse_paper_questions(lines: list[str], body_start_idx: int, has_bl: bool) -> dict[str, Any]:
    """Parse body lines into hierarchical questions and flattened leaf questions."""
    current_part: str | None = None
    current_unit: int | None = None
    pending_q_num: int | None = None
    pending_pre_lines: list[str] = []

    # Store sub_questions as flat list first, then attach sub-sub-questions
    parsed_items: list[dict[str, Any]] = []
    active_item: dict[str, Any] | None = None
    active_child: dict[str, Any] | None = None

    def flush_child():
        nonlocal active_child
        if active_child is not None and active_item is not None:
            txt = re.sub(r"\s+", " ", active_child["text"]).strip()
            txt, post_meta = extract_inline_meta(txt, allow_marks_only_eol=True)
            merge_meta(active_child, post_meta)
            if txt:
                # Check if another sub-sub-label like "ii) ..." was inline on the same line (e.g. "i) A ii) B")
                sub_matches = list(re.finditer(r"(?:^|\s)(i{2,3}|iv|v)\s*\)\s+", txt))
                if sub_matches:
                    first_txt = txt[: sub_matches[0].start()].strip()
                    if first_txt:
                        active_child["text"] = first_txt
                        active_item["children"].append(active_child)
                    for idx, sm in enumerate(sub_matches):
                        end = sub_matches[idx + 1].start() if idx + 1 < len(sub_matches) else len(txt)
                        part = txt[sm.end() : end].strip()
                        if part:
                            active_item["children"].append(
                                {
                                    "sub_sub_q": sm.group(1).lower(),
                                    "text": part,
                                    "marks": None,
                                    "bloom_level": None,
                                    "cos": [],
                                    "po": None,
                                }
                            )
                else:
                    active_child["text"] = txt
                    active_item["children"].append(active_child)
            active_child = None

    def flush_item():
        nonlocal active_item
        flush_child()
        if active_item is not None:
            raw_txt = re.sub(r"\s+", " ", active_item["text"]).strip()
            clean_post, post_meta = extract_inline_meta(raw_txt, allow_marks_only_eol=True)
            merge_meta(active_item, post_meta)
            active_item["text"] = clean_post
            # Check if inline i) ii) exists inside active_item["text"] and no explicit children yet
            if not active_item["children"] and active_item["text"]:
                stem, parts = split_inline_sub_sub(active_item["text"])
                if len(parts) >= 2:
                    active_item["text"] = stem
                    for lbl, ptxt in parts:
                        clean_ptxt, pmeta = extract_inline_meta(ptxt, allow_marks_only_eol=not has_bl)
                        child = {
                            "sub_sub_q": lbl,
                            "text": clean_ptxt,
                            "marks": pmeta.get("marks"),
                            "bloom_level": pmeta.get("bloom_level"),
                            "cos": pmeta.get("cos", []),
                            "po": pmeta.get("po"),
                        }
                        active_item["children"].append(child)
            if active_item["text"] or active_item["children"]:
                parsed_items.append(active_item)
            active_item = None

    for ln in lines[body_start_idx:]:
        # Skip repeated table header row
        if re.match(r"^Q\.?\s*No\.?\s+Questions\b", ln, re.I):
            continue
        if re.match(r"^Marks\s+BLs?\b", ln, re.I):
            continue
        if re.match(r"^Note\s*:", ln, re.I):
            continue
        if re.match(r"^OR$", ln):
            continue

        # Check PART - A / PART - B
        m_part = PART_RE.match(ln)
        if m_part:
            flush_item()
            pending_pre_lines.clear()
            current_part = f"PART-{m_part.group(1).upper()}"
            if current_part == "PART-A":
                current_unit = None
            continue

        # Check UNIT - I .. V
        m_unit = UNIT_RE.match(ln)
        if m_unit:
            flush_item()
            pending_pre_lines.clear()
            u_tok = m_unit.group(1).upper()
            current_unit = ROMAN_TO_INT.get(u_tok)
            if current_part is None:
                current_part = "FIVE-UNIT"
            continue

        # Standalone question number line e.g. "1." or "2" (prefer treating bare integer without dot as Marks if active item lacks marks)
        m_qonly = Q_NUM_ONLY_RE.match(ln)
        if m_qonly:
            val = int(m_qonly.group(1))
            if active_item is not None and active_item["marks"] is None and "." not in ln and ")" not in ln and 1 <= val <= 20:
                active_item["marks"] = val
            else:
                pending_q_num = val
            continue

        # Check start of Q + sub_q (e.g. "1 a. Define...", "b. Write...", "I a. Let A...")
        m_sub = Q_SUB_START_RE.match(ln)
        if m_sub:
            q_tok, sub_lbl, rest = m_sub.group(1), m_sub.group(2).lower(), m_sub.group(3)
            # Guard against "Match the following" inner items (e.g. "b. Class variable" while in "1 a. Match...")
            in_match_following = (
                active_item is not None
                and "match the following" in active_item["text"].lower()
                and q_tok is None
                and active_item["marks"] is None
            )
            # Also guard against out-of-order sub_lbl jumping backward on same question without marks yet
            sub_order = "abcdef"
            backward_inside_unclosed = (
                q_tok is None
                and active_item is not None
                and active_item["sub_q"] is not None
                and active_item["sub_q"] in sub_order
                and sub_order.index(sub_lbl) <= sub_order.index(active_item["sub_q"])
            )
            is_valid_sub = (
                not in_match_following
                and not backward_inside_unclosed
                and (
                    q_tok is not None
                    or pending_q_num is not None
                    or (active_item is not None and sub_lbl in {"a", "b", "c", "d", "e", "f"})
                )
            )
            if is_valid_sub:
                flush_item()
                if q_tok is not None:
                    q_num = 1 if q_tok == "I" else int(q_tok)
                    pending_q_num = q_num
                elif pending_q_num is not None:
                    q_num = pending_q_num
                else:
                    q_num = active_item["q_num"] if active_item else 1

                clean_rest, meta = extract_inline_meta(rest, allow_marks_only_eol=not has_bl)
                if pending_pre_lines and not clean_rest:
                    clean_rest = " ".join(pending_pre_lines).strip()
                pending_pre_lines.clear()
                # Check if sub-question starts directly with "i) ..." (e.g. "c. i) Write...")
                m_direct_i = re.match(r"^(i)\s*[).]\s*(.+)$", clean_rest, re.I)
                active_item = {
                    "part": current_part,
                    "unit": current_unit,
                    "q_num": q_num,
                    "sub_q": sub_lbl,
                    "text": "" if m_direct_i else clean_rest,
                    "marks": meta.get("marks"),
                    "bloom_level": meta.get("bloom_level"),
                    "cos": meta.get("cos", []),
                    "po": meta.get("po"),
                    "children": [],
                }
                if m_direct_i:
                    active_child = {
                        "sub_sub_q": "i",
                        "text": m_direct_i.group(2).strip(),
                        "marks": None,
                        "bloom_level": None,
                        "cos": [],
                        "po": None,
                    }
                continue

        # Check standalone numbered question without sub_q letter e.g. "1. Explain..."
        m_qstart = Q_NUM_START_RE.match(ln)
        if m_qstart and (current_unit is not None or (current_part is not None and current_part != "PART-A")):
            q_num = int(m_qstart.group(1))
            # Avoid matching years or random numbers like "2024."
            if 1 <= q_num <= 20:
                flush_item()
                pending_q_num = q_num
                clean_rest, meta = extract_inline_meta(m_qstart.group(2), allow_marks_only_eol=not has_bl)
                active_item = {
                    "part": current_part,
                    "unit": current_unit,
                    "q_num": q_num,
                    "sub_q": None,
                    "text": clean_rest,
                    "marks": meta.get("marks"),
                    "bloom_level": meta.get("bloom_level"),
                    "cos": meta.get("cos", []),
                    "po": meta.get("po"),
                    "children": [],
                }
                continue

        # Check start of sub-sub-question on its own line: lowercase "i) ..." or "ii) ..."
        m_child = re.match(r"^(i{1,3}|iv|v)\s*[).]\s*(.+)$", ln)
        if m_child and active_item is not None:
            flush_child()
            lbl = m_child.group(1).lower()
            clean_txt, cmeta = extract_inline_meta(m_child.group(2), allow_marks_only_eol=not has_bl)
            active_child = {
                "sub_sub_q": lbl,
                "text": clean_txt,
                "marks": cmeta.get("marks"),
                "bloom_level": cmeta.get("bloom_level"),
                "cos": cmeta.get("cos", []),
                "po": cmeta.get("po"),
            }
            continue

        # Otherwise continuation or metadata line for active_child or active_item
        clean_ln, lmeta = extract_inline_meta(ln, allow_marks_only_eol=not has_bl)
        if active_child is not None:
            merge_meta(active_child, lmeta)
            if clean_ln:
                active_child["text"] = (active_child["text"] + " " + clean_ln).strip()
        elif active_item is not None:
            merge_meta(active_item, lmeta)
            if clean_ln:
                active_item["text"] = (active_item["text"] + " " + clean_ln).strip()
        elif clean_ln and not re.match(r"^\d{1,3}$", clean_ln):
            # Capture wrapped text that markitdown placed immediately before the first "1 a."
            pending_pre_lines.append(clean_ln)

    flush_item()

    # If a parent item has multiple children (i, ii...) and only the first child captured
    # the table-row Marks/BL/CO (common when markitdown splits a merged table cell mid-item),
    # promote each shared metadata dimension independently to the parent so sibling children inherit it.
    for item in parsed_items:
        ch_list = item["children"]
        if len(ch_list) >= 2:
            first = ch_list[0]
            if item["marks"] is None and first["marks"] is not None and all(c["marks"] is None for c in ch_list[1:]):
                item["marks"] = first["marks"]
            if item["bloom_level"] is None and first["bloom_level"] is not None and all(c["bloom_level"] is None for c in ch_list[1:]):
                item["bloom_level"] = first["bloom_level"]
            if not item["cos"] and first["cos"] and all(not c["cos"] for c in ch_list[1:]):
                item["cos"] = list(first["cos"])

    # Build flattened leaf questions (splitting children i, ii... while preserving parent stem)
    leaf_questions: list[dict[str, Any]] = []
    for item in parsed_items:
        q_label_base = str(item["q_num"]) + (f".{item['sub_q']}" if item["sub_q"] else "")
        if item["children"]:
            for ch in item["children"]:
                leaf_marks = ch["marks"] if ch["marks"] is not None else item["marks"]
                leaf_bl = ch["bloom_level"] if ch["bloom_level"] is not None else item["bloom_level"]
                leaf_cos = ch["cos"] if ch["cos"] else item["cos"]
                inherited = (
                    (ch["marks"] is None and item["marks"] is not None)
                    or (ch["bloom_level"] is None and item["bloom_level"] is not None)
                    or (not ch["cos"] and bool(item["cos"]))
                )
                leaf_questions.append(
                    {
                        "q_path": f"{q_label_base}.{ch['sub_sub_q']}",
                        "part": item["part"],
                        "paper_unit": item["unit"],
                        "q_num": item["q_num"],
                        "sub_q": item["sub_q"],
                        "sub_sub_q": ch["sub_sub_q"],
                        "parent_prompt": item["text"],
                        "text": ch["text"],
                        "full_prompt": f"{item['text']} {ch['text']}".strip(),
                        "marks": leaf_marks,
                        "bloom_level": leaf_bl,
                        "cos": leaf_cos,
                        "inherited_meta": inherited,
                    }
                )
        else:
            leaf_questions.append(
                {
                    "q_path": q_label_base,
                    "part": item["part"],
                    "paper_unit": item["unit"],
                    "q_num": item["q_num"],
                    "sub_q": item["sub_q"],
                    "sub_sub_q": None,
                    "parent_prompt": None,
                    "text": item["text"],
                    "full_prompt": item["text"],
                    "marks": item["marks"],
                    "bloom_level": item["bloom_level"],
                    "cos": item["cos"],
                    "inherited_meta": False,
                }
            )

    return {
        "questions_tree": parsed_items,
        "leaf_questions": leaf_questions,
    }


def main() -> None:
    sources = collect_source_files()
    db_meta = load_db_metadata()

    # Deduplicate by normalized text hash, preferring CSE > AIML > FY
    priority = {"CSE": 0, "AIML": 1, "FY": 2}
    sources.sort(key=lambda s: (priority.get(s.source_dept, 9), str(s.md_path)))

    seen_hashes: dict[str, dict[str, Any]] = {}
    papers: list[dict[str, Any]] = []
    duplicate_records: list[dict[str, Any]] = []

    for sf in sources:
        raw_text = sf.md_path.read_text(encoding="utf-8", errors="replace")
        norm_for_hash = re.sub(r"\s+", " ", raw_text).strip()
        content_hash = hashlib.md5(norm_for_hash.encode("utf-8")).hexdigest()

        if content_hash in seen_hashes:
            canonical = seen_hashes[content_hash]
            canonical["duplicate_uuids"].append(sf.bitstream_uuid)
            duplicate_records.append(
                {
                    "duplicate_uuid": sf.bitstream_uuid,
                    "duplicate_path": str(sf.md_path.relative_to(ROOT)),
                    "canonical_uuid": canonical["bitstream_uuid"],
                    "canonical_path": canonical["md_path"],
                }
            )
            continue

        lines = normalize_md_lines(raw_text)
        header = extract_header_metadata(lines, sf)
        has_bl = bool(re.search(r"\bL[1-6]\b", raw_text))
        parsed = parse_paper_questions(lines, header["body_start_idx"], has_bl=has_bl)
        db_info = db_meta.get(sf.bitstream_uuid, {})

        paper_obj = {
            "paper_id": sf.bitstream_uuid,
            "bitstream_uuid": sf.bitstream_uuid,
            "download_url": DOWNLOAD_URL_TEMPLATE.format(uuid=sf.bitstream_uuid),
            "md_path": str(sf.md_path.relative_to(ROOT)),
            "pdf_path": str(sf.pdf_path.relative_to(ROOT)) if sf.pdf_path else None,
            "content_hash": content_hash,
            "duplicate_uuids": [],
            "source_dept": sf.source_dept,
            "source_collection": sf.source_collection,
            "is_cross_dept": sf.is_cross_dept,
            "source_label": sf.source_label,
            "folder_subject": sf.folder_subject,
            "folder_branch": sf.folder_branch,
            "folder_year": sf.folder_year,
            "db_item_id": db_info.get("item_id"),
            "db_title": db_info.get("db_title"),
            "db_filename": db_info.get("filename"),
            "paper_code": header["paper_code"],
            "paper_title": header["paper_title"],
            "semester": header["semester"],
            "exam_session": header["exam_session"],
            "exam_year": header["exam_year"],
            "course_outcomes": header["course_outcomes"],
            "has_blooms_in_source": has_bl,
            "question_count": len(parsed["leaf_questions"]),
            "questions_tree": parsed["questions_tree"],
            "leaf_questions": parsed["leaf_questions"],
        }
        seen_hashes[content_hash] = paper_obj
        papers.append(paper_obj)

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "stats": {
            "total_md_scanned": len(sources),
            "unique_papers": len(papers),
            "duplicates_collapsed": len(duplicate_records),
            "total_leaf_questions": sum(p["question_count"] for p in papers),
            "papers_with_zero_questions": sum(1 for p in papers if p["question_count"] == 0),
        },
        "duplicates": duplicate_records,
        "papers": papers,
    }
    OUT_JSON.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")

    # Generate audit report
    zero_papers = [p for p in papers if p["question_count"] == 0]
    low_papers = [p for p in papers if 0 < p["question_count"] < 10]
    by_dept = Counter(p["source_dept"] for p in papers)
    by_subj = defaultdict(lambda: {"papers": 0, "questions": 0})
    for p in papers:
        key = f"{p['source_dept']} / {p['folder_subject']}"
        by_subj[key]["papers"] += 1
        by_subj[key]["questions"] += p["question_count"]

    total_leaf = payload["stats"]["total_leaf_questions"]
    with_marks = sum(1 for p in papers for q in p["leaf_questions"] if q["marks"] is not None)
    with_bl = sum(1 for p in papers for q in p["leaf_questions"] if q["bloom_level"] is not None)
    with_co = sum(1 for p in papers for q in p["leaf_questions"] if q["cos"])

    audit_lines = [
        "# Phase 1: Question Paper Parse Audit",
        "",
        "## Summary",
        f"- **Total `.md` files scanned:** {len(sources)}",
        f"- **Unique papers (after content-hash deduplication):** {len(papers)}",
        f"- **Duplicate files collapsed:** {len(duplicate_records)}",
        f"- **Total extracted leaf questions:** {total_leaf}",
        f"- **Leaf questions with Marks:** {with_marks} / {total_leaf}",
        f"- **Leaf questions with Bloom's Level (L1–L6):** {with_bl} / {total_leaf}",
        f"- **Leaf questions with COs (CO1–CO6):** {with_co} / {total_leaf}",
        f"- **By source:** {dict(by_dept)}",
        "",
        f"## Papers with 0 Parsed Questions ({len(zero_papers)})",
    ]
    for p in zero_papers:
        audit_lines.append(f"- `{p['source_dept']}` | `{p['folder_subject']}` | `{p['md_path']}`")

    audit_lines += ["", f"## Papers with < 10 Parsed Questions ({len(low_papers)})"]
    for p in low_papers:
        audit_lines.append(
            f"- `{p['source_dept']}` | `{p['folder_subject']}` | **{p['question_count']} qs** | `{p['md_path']}`"
        )

    audit_lines += ["", "## Breakdown by Folder Subject", "| Source / Subject | Unique Papers | Leaf Questions |", "| --- | ---: | ---: |"]
    for k in sorted(by_subj):
        audit_lines.append(f"| {k} | {by_subj[k]['papers']} | {by_subj[k]['questions']} |")

    OUT_AUDIT.write_text("\n".join(audit_lines) + "\n", encoding="utf-8")
    print(json.dumps(payload["stats"], indent=2))
    print(f"Marks: {with_marks}/{total_leaf}, BL: {with_bl}/{total_leaf}, CO: {with_co}/{total_leaf}")


if __name__ == "__main__":
    main()
