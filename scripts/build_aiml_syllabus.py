#!/usr/bin/env python3
"""
Parse data/aiml_syllabus_raw.md (converted from the AIML P25 .docx syllabus)
into aiml_syllabus.json matching the exact structure of cse_syllabus.json.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

ROOT = Path("/home/themoonvyy/my-projects/lib")
RAW_MD = ROOT / "data" / "aiml_syllabus_raw.md"
OUT_JSON = ROOT / "aiml_syllabus.json"

TARGET_COURSES = {
    "3": ["P25MACS301", "P25CI302", "P25CI303", "P25CI304", "P25CI305"],
    "4": ["P25MACS401", "P25CI402", "P25CI403", "P25CI404", "P25CI405"],
}


def clean_text(s: str) -> str:
    s = s.replace("&amp;", "&").replace("\u00a0", " ")
    s = re.sub(r"\*\*|\*|<u>|</u>", "", s)
    s = s.replace("\\_", "_")
    s = re.sub(r"\s+", " ", s).strip()
    return s


def split_outside_parens(text: str, pattern: str) -> list[str]:
    """Split text on regex delimiters only when outside balanced parentheses."""
    tokens: list[str] = []
    depth = 0
    buf: list[str] = []
    i = 0
    rx = re.compile(pattern)
    while i < len(text):
        ch = text[i]
        if ch == "(":
            depth += 1
        elif ch == ")" and depth > 0:
            depth -= 1
        if depth == 0:
            m = rx.match(text, i)
            if m:
                tokens.append("".join(buf))
                buf = []
                i = m.end()
                continue
        buf.append(ch)
        i += 1
    if buf:
        tokens.append("".join(buf))
    return tokens


def split_unit_into_topics(unit_body: str, unit_num: int) -> dict[str, dict[str, list[str]]]:
    """
    Convert a unit body paragraph (which has bolded main-topic headings like
    '**Introduction to Statistics:** ... **Markov Chain:** ...') into
    { main_topic: { sub_topic: [leaf_topics...] } }.
    """
    raw_pre = unit_body.replace("&amp;", "&").replace("\u00a0", " ").replace("\\_", "_").strip()
    raw_pre = re.sub(r"StatemanagementinSwiftUI", "State management in SwiftUI", raw_pre)
    raw_pre = re.sub(r"Propertywrappers\(", "Property wrappers (", raw_pre)
    raw_pre = re.sub(r"persistence\(", "persistence (", raw_pre)
    raw_pre = re.sub(r"in-\s*app\s+Purchases", "in-app purchases", raw_pre, flags=re.I)
    raw = re.sub(r"\s+", " ", raw_pre).strip()

    # Extract bold sections "**Heading:** body" or "**Heading** body"
    bold_matches = list(re.finditer(r"\*\*([^*]{3,80}?)\*\*", raw))
    sections: list[tuple[str, str]] = []

    if bold_matches:
        for idx, m in enumerate(bold_matches):
            heading = clean_text(m.group(1)).strip(" :;-–.")
            start = m.end()
            end = bold_matches[idx + 1].start() if idx + 1 < len(bold_matches) else len(raw)
            body = clean_text(raw[start:end]).strip(" :;-–.")
            if not body:
                continue
            sections.append((heading, body))

    if not sections:
        # Check if first phrase before double-space is the unit heading (e.g. P25CI405 Swift units)
        m_head = re.match(r"^([^.;]{4,60}?)\s{2,}(.+)$", raw_pre)
        if m_head:
            sections = [
                (clean_text(m_head.group(1)).strip(" :;-–."), clean_text(m_head.group(2)).strip(" :;-–."))
            ]
        else:
            sections = [(f"Unit {unit_num} Topics", clean_text(raw))]

    main_topic_map: dict[str, dict[str, list[str]]] = {}
    for heading, body in sections:
        # Split body by semicolons, periods (when not inside decimals), or commas outside parens
        protected = re.sub(r"(\d)\.(\d)", r"\1<DOT>\2", body)
        clauses = split_outside_parens(protected, r"[;.]\s+|\s*,\s*(?=[A-Z0-9])")
        leaves: list[str] = []
        for cl in clauses:
            cl = cl.replace("<DOT>", ".").strip(" .,:;-–")
            if len(cl) < 3:
                continue
            if cl.count(",") >= 1 and len(cl) > 65:
                sub_parts = [p.strip(" .,:;-–") for p in split_outside_parens(cl, r"\s*,\s*")]
                for sp in sub_parts:
                    if len(sp) >= 3:
                        leaves.append(sp[0].upper() + sp[1:] if sp[0].islower() else sp)
            else:
                leaves.append(cl[0].upper() + cl[1:] if cl[0].islower() else cl)

        if not leaves:
            leaves = [heading]

        # Deduplicate preserving order
        seen: set[str] = set()
        uniq_leaves: list[str] = []
        for lf in leaves:
            k = lf.lower()
            if k not in seen:
                seen.add(k)
                uniq_leaves.append(lf)

        main_topic_map[heading] = {heading: uniq_leaves}

    return main_topic_map


def parse_courses() -> dict[str, Any]:
    lines = RAW_MD.read_text(encoding="utf-8").splitlines()

    # Locate each "**Course Title: ...**" block
    blocks: list[tuple[int, int, str, str]] = []
    for i, ln in enumerate(lines):
        m = re.search(r"\*\*Course Title:\s*([^*|]+)\*\*", ln)
        if m:
            title = clean_text(m.group(1)).rstrip(".")
            code = ""
            for j in range(i + 1, min(i + 5, len(lines))):
                mc = re.search(r"Course Code:\s*\*?\*?\s*(P25[A-Z0-9]+)", lines[j].replace("**", ""))
                if mc:
                    code = mc.group(1).strip()
                    break
            if code:
                blocks.append((i, len(lines), code, title))

    for idx in range(len(blocks) - 1):
        i, _, code, title = blocks[idx]
        blocks[idx] = (i, blocks[idx + 1][0], code, title)

    code_to_sem = {code: sem for sem, codes in TARGET_COURSES.items() for code in codes}
    out: dict[str, Any] = {
        "3": {"courses": {}},
        "4": {"courses": {}},
    }

    for start, end, code, title in blocks:
        if code not in code_to_sem:
            continue
        sem = code_to_sem[code]
        chunk = lines[start:end]

        units: dict[str, Any] = {}
        cos: dict[str, str] = {}
        in_co = False
        co_block_done = False

        idx = 0
        while idx < len(chunk):
            ln = chunk[idx].strip()

            # Match Unit header row: "| **Unit 1:** | ... | **Hrs: 8** |" or "**Unit4:**"
            mu = re.search(r"\*\*Unit\s*([1-5])\s*:?\*\*", ln, re.I)
            if mu:
                u_num = int(mu.group(1))
                # Collect body lines until next Text Book Mapping or Unit or Course Outcomes
                body_parts: list[str] = []
                k = idx + 1
                while k < len(chunk):
                    nxt = chunk[k].strip()
                    if re.search(r"\*\*(Text\s*[Bb]ook\s*Map|Unit\s*[1-5]|Course\s*Outcomes)", nxt, re.I):
                        break
                    if nxt and not re.match(r"^\|\s*---\s*\|", nxt):
                        # Strip outer markdown table pipes keeping internal bold markers
                        stripped = nxt.strip("|").strip()
                        if stripped and not re.match(r"^\|\s*$", stripped):
                            # Remove trailing table empty cells "| | | |"
                            stripped = re.sub(r"(\s*\|\s*)+$", "", stripped).strip()
                            if stripped:
                                body_parts.append(stripped)
                    k += 1
                unit_body = " ".join(body_parts)
                units[str(u_num)] = {"main_topic": split_unit_into_topics(unit_body, u_num)}
                idx = k
                continue

            if re.match(r"^\*\*Course Outcomes\*\*$", ln, re.I):
                in_co = True
                idx += 1
                continue

            if in_co:
                if re.search(r"\*\*OR\*\*|\*\*Suggested Learning Resources", ln, re.I):
                    co_block_done = True
                    in_co = False
                    idx += 1
                    continue
                if not co_block_done:
                    mco = re.search(r"\*\*(CO\s*\d+)\*\*\s*\|\s*(.+?)\s*\|?$", ln, re.I)
                    if mco:
                        co_key = re.sub(r"\s+", "", mco.group(1).upper())
                        co_desc = clean_text(mco.group(2).rstrip("|"))
                        # Clean trailing "(Cognitive Level: ...)" noise lightly or keep clean
                        cos[co_key] = co_desc

            idx += 1

        out[sem]["courses"][code] = {
            "name": title,
            "code": code,
            "course_outcomes": cos,
            "units": units,
        }

    return out


def main() -> None:
    syl = parse_courses()
    OUT_JSON.write_text(json.dumps(syl, indent=2, ensure_ascii=False), encoding="utf-8")
    for sem in ("3", "4"):
        print(f"=== AIML Sem {sem} ===")
        for code, c in syl[sem]["courses"].items():
            leaves = sum(
                len(l)
                for u in c["units"].values()
                for mt in u["main_topic"].values()
                for l in mt.values()
            )
            print(f"  {code}: {c['name']} | {len(c['units'])} units | {len(c['course_outcomes'])} COs | {leaves} leaf topics")


if __name__ == "__main__":
    main()
