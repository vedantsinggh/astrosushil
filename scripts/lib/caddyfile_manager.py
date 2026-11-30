#!/usr/bin/env python3
"""Safely update or remove Astro Sushil production blocks in an existing Caddyfile.

Preserves unrelated site blocks, testing site blocks, comments, and global options.
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

BEGIN_MARKER = "# BEGIN ASTRO SUSHIL PRODUCTION"
END_MARKER = "# END ASTRO SUSHIL PRODUCTION"


def normalize_host(token: str) -> str:
    t = token.strip().lower()
    t = re.sub(r"^https?://", "", t)
    t = t.split("/", 1)[0].split(":", 1)[0]
    return t.rstrip(".")


def strip_managed_marker_block(text: str) -> str:
    pattern = re.compile(
        rf"(?ms)^\s*{re.escape(BEGIN_MARKER)}\b.*?^\s*{re.escape(END_MARKER)}\s*\n?"
    )
    return pattern.sub("", text)


def remove_matching_site_blocks(text: str, target_hosts: set[str]) -> tuple[str, list[str]]:
    """Remove top-level site blocks whose host list overlaps `target_hosts`.

    If a top-level site block contains BOTH a target host and an unrelated host,
    raise ValueError rather than silently breaking an unrelated site.
    """
    lines = text.splitlines(keepends=True)
    kept: list[str] = []
    removed_headers: list[str] = []
    i = 0
    n = len(lines)

    while i < n:
        raw = lines[i]
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            kept.append(raw)
            i += 1
            continue

        # Global options `{ ... }`, snippets `(name) { ... }`, or single-line directives
        if stripped.startswith("{") or stripped.startswith("(") or "{" not in stripped:
            if "{" in stripped:
                depth = stripped.count("{") - stripped.count("}")
                kept.append(raw)
                i += 1
                while i < n and depth > 0:
                    kept.append(lines[i])
                    depth += lines[i].count("{") - lines[i].count("}")
                    i += 1
            else:
                kept.append(raw)
                i += 1
            continue

        header_part = stripped.split("{", 1)[0].strip()
        raw_tokens = [h.strip().rstrip(",") for h in re.split(r"[\s,]+", header_part) if h.strip()]
        norm_tokens = {normalize_host(h) for h in raw_tokens}
        overlap = norm_tokens & target_hosts

        depth = stripped.count("{") - stripped.count("}")
        block_lines = [raw]
        i += 1
        while i < n and depth > 0:
            block_lines.append(lines[i])
            depth += lines[i].count("{") - lines[i].count("}")
            i += 1

        if overlap:
            unrelated = norm_tokens - target_hosts
            if unrelated:
                raise ValueError(
                    f"Caddyfile block '{header_part}' mixes Astro Sushil production hosts ({sorted(overlap)}) "
                    f"with unrelated hosts ({sorted(unrelated)}). Resolve manually before deploying."
                )
            removed_headers.append(header_part)
        else:
            kept.extend(block_lines)

    return "".join(kept), removed_headers


def upsert_production_block(
    existing_text: str,
    rendered_prod_block: str,
    target_hosts: set[str],
) -> tuple[str, list[str]]:
    cleaned = strip_managed_marker_block(existing_text)
    cleaned, removed = remove_matching_site_blocks(cleaned, target_hosts)
    cleaned = cleaned.rstrip()
    managed = f"{BEGIN_MARKER}\n{rendered_prod_block.strip()}\n{END_MARKER}\n"
    if cleaned:
        return f"{cleaned}\n\n{managed}", removed
    return managed, removed


def main() -> int:
    parser = argparse.ArgumentParser(description="Safely update Astro Sushil blocks in a Caddyfile")
    parser.add_argument("--caddyfile", required=True, help="Path to source Caddyfile")
    parser.add_argument("--prod-snippet", required=True, help="Path to rendered Astro Sushil production block")
    parser.add_argument("--out", required=True, help="Output Caddyfile path")
    parser.add_argument("--domains", required=True, help="Comma-separated production hostnames to replace")
    args = parser.parse_args()

    existing = Path(args.caddyfile).read_text(encoding="utf-8")
    snippet = Path(args.prod_snippet).read_text(encoding="utf-8")
    targets = {normalize_host(d) for d in args.domains.split(",") if d.strip()}
    if not targets:
        print("ERROR: --domains cannot be empty", file=sys.stderr)
        return 2

    updated, removed = upsert_production_block(existing, snippet, targets)
    Path(args.out).write_text(updated, encoding="utf-8")
    print(f"Replaced {len(removed)} legacy site block(s): {', '.join(removed) if removed else 'none'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
