#!/usr/bin/env python3
"""Walk a directory and convert documents (PDF, DOC, DOCX, etc.) to sibling .md files using markitdown."""

from __future__ import annotations

import argparse
import concurrent.futures
import os
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

from markitdown import MarkItDown

DEFAULT_EXTENSIONS: tuple[str, ...] = (
    ".pdf",
    ".doc",
    ".docx",
    ".ppt",
    ".pptx",
    ".xls",
    ".xlsx",
    ".epub",
    ".html",
    ".htm",
    ".msg",
    ".ipynb",
    ".csv",
)

# Worker-local MarkItDown instance (one per process in ProcessPoolExecutor)
_worker_converter: MarkItDown | None = None


def _init_worker() -> None:
    """Initialize a MarkItDown instance once per worker process."""
    global _worker_converter
    _worker_converter = MarkItDown()


@dataclass(frozen=True)
class ConvertResult:
    source: Path
    target: Path
    status: str  # "converted" | "skipped" | "failed"
    error: str | None = None


def _convert_one(task: tuple[Path, bool]) -> ConvertResult:
    """Convert a single file to a sibling .md file."""
    source, overwrite = task
    target = source.with_suffix(".md")

    if not overwrite and target.exists():
        return ConvertResult(source=source, target=target, status="skipped")

    converter = _worker_converter if _worker_converter is not None else MarkItDown()
    try:
        result = converter.convert(source)
        content = result.text_content or ""
        target.write_text(content, encoding="utf-8")
        return ConvertResult(source=source, target=target, status="converted")
    except Exception as exc:  # noqa: BLE001
        return ConvertResult(
            source=source,
            target=target,
            status="failed",
            error=f"{type(exc).__name__}: {exc}",
        )


def normalize_extensions(raw_exts: list[str] | None) -> set[str]:
    """Normalize CLI extension inputs into lowercase dot-prefixed suffixes."""
    if not raw_exts:
        return set(DEFAULT_EXTENSIONS)

    exts: set[str] = set()
    for item in raw_exts:
        for part in item.split(","):
            cleaned = part.strip().lower()
            if not cleaned:
                continue
            if not cleaned.startswith("."):
                cleaned = f".{cleaned}"
            if cleaned != ".md":
                exts.add(cleaned)
    return exts


def collect_files(root: Path, extensions: set[str]) -> list[Path]:
    """Walk root recursively and collect matching files sorted deterministically."""
    if root.is_file():
        return [root] if root.suffix.lower() in extensions else []

    matched: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(root):
        # Skip hidden directories such as .git or .venv
        dirnames[:] = sorted(d for d in dirnames if not d.startswith("."))
        for filename in sorted(filenames):
            file_path = Path(dirpath) / filename
            if file_path.suffix.lower() in extensions:
                matched.append(file_path)
    return matched


def iter_batches(items: list[Path], batch_size: int) -> Iterable[list[Path]]:
    """Yield slices of items of size up to batch_size."""
    for start in range(0, len(items), batch_size):
        yield items[start : start + batch_size]


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Recursively convert documents (PDF, DOC, DOCX, etc.) in a folder "
            "to sibling .md files using markitdown in parallel batches."
        )
    )
    parser.add_argument(
        "path",
        type=Path,
        help="Root directory (or single file) to walk and convert.",
    )
    parser.add_argument(
        "-w",
        "--workers",
        type=int,
        default=os.cpu_count() or 4,
        help="Number of parallel worker processes (default: CPU count).",
    )
    parser.add_argument(
        "-b",
        "--batch-size",
        type=int,
        default=50,
        help="Number of files to process per batch (default: 50).",
    )
    parser.add_argument(
        "-e",
        "--extensions",
        action="append",
        help=(
            "Extensions to convert (comma-separated or repeatable, e.g. "
            "-e pdf,docx -e doc). Default: "
            + ",".join(ext.lstrip(".") for ext in DEFAULT_EXTENSIONS)
        ),
    )
    parser.add_argument(
        "-f",
        "--force",
        action="store_true",
        help="Overwrite existing sibling .md files (default: skip existing).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Show files that would be processed without converting them.",
    )
    parser.add_argument(
        "-v",
        "--verbose",
        action="store_true",
        help="Print per-file conversion status.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    root = args.path.expanduser().resolve()

    if not root.exists():
        print(f"Error: path does not exist: {root}", file=sys.stderr)
        return 2

    if args.workers < 1:
        print("Error: --workers must be at least 1.", file=sys.stderr)
        return 2

    if args.batch_size < 1:
        print("Error: --batch-size must be at least 1.", file=sys.stderr)
        return 2

    extensions = normalize_extensions(args.extensions)
    if not extensions:
        print("Error: no valid extensions specified.", file=sys.stderr)
        return 2

    files = collect_files(root, extensions)
    total = len(files)
    if total == 0:
        print(f"No matching files found under {root}")
        return 0

    if args.dry_run:
        to_convert = 0
        to_skip = 0
        for f in files:
            target = f.with_suffix(".md")
            if not args.force and target.exists():
                to_skip += 1
                if args.verbose:
                    print(f"[SKIP] {f} -> {target} (already exists)")
            else:
                to_convert += 1
                print(f"[DRY-RUN] {f} -> {target}")
        print(
            f"Dry run complete: {total} matched "
            f"({to_convert} to convert, {to_skip} to skip)."
        )
        return 0

    batches = list(iter_batches(files, args.batch_size))
    total_batches = len(batches)
    converted = 0
    skipped = 0
    failures: list[ConvertResult] = []

    print(
        f"Found {total} file(s) under {root}. "
        f"Running in {total_batches} batch(es) of up to {args.batch_size} "
        f"using {args.workers} worker(s)..."
    )

    start_time = time.monotonic()
    with concurrent.futures.ProcessPoolExecutor(
        max_workers=args.workers,
        initializer=_init_worker,
    ) as executor:
        for batch_idx, batch in enumerate(batches, start=1):
            tasks = [(f, args.force) for f in batch]
            batch_converted = 0
            batch_skipped = 0
            batch_failed = 0

            for res in executor.map(_convert_one, tasks):
                if res.status == "converted":
                    converted += 1
                    batch_converted += 1
                    if args.verbose:
                        print(f"[OK] {res.source} -> {res.target}")
                elif res.status == "skipped":
                    skipped += 1
                    batch_skipped += 1
                    if args.verbose:
                        print(f"[SKIP] {res.source} (sibling .md exists)")
                else:
                    failures.append(res)
                    batch_failed += 1
                    print(
                        f"[FAIL] {res.source}: {res.error}",
                        file=sys.stderr,
                    )

            processed = converted + skipped + len(failures)
            elapsed = time.monotonic() - start_time
            print(
                f"Batch {batch_idx}/{total_batches} done "
                f"(+{batch_converted} converted, +{batch_skipped} skipped, "
                f"+{batch_failed} failed) | "
                f"Total: {processed}/{total} in {elapsed:.1f}s"
            )

    total_elapsed = time.monotonic() - start_time
    print(
        f"\nDone in {total_elapsed:.1f}s: "
        f"{converted} converted, {skipped} skipped, {len(failures)} failed."
    )

    if failures:
        print("\nFailed files:", file=sys.stderr)
        for fail in failures:
            print(f"  - {fail.source}: {fail.error}", file=sys.stderr)
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
