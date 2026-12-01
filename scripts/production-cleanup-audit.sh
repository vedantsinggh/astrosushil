#!/usr/bin/env bash
# =============================================================================
# Astro Sushil VPS Cleanup Audit (STRICTLY READ-ONLY).
#
# Reconciles against the actual VPS Docker inventory via scripts/lib/vps_inspect.py:
#   - Production-facing legacy stack vs rollback containers
#     (e.g. astrosushil-staging-backend, *-before-update, *-before-invoice-*)
#   - One-off test containers
#   - Testing Compose stack (astro_testing)
#   - Docker Caddy (astrosushil-staging-caddy, mounted Caddyfile, caddy volumes)
#   - Persistent volumes, networks, images, deployment dirs, backups, logs
#
# Classifies every item as:
#   - Required by current production
#   - Required for rollback
#   - Testing-only
#   - Confirmed unused
#   - Unknown; manual review required
#
# Never deletes anything automatically. Writes:
#   1. Audit report:      <out-dir>/cleanup-audit-<ts>.txt
#   2. Guided cleanup sh: <out-dir>/cleanup-guided-<ts>.sh
#      (interactive, asks explicit typed confirmation per category, and NEVER
#       deletes MongoDB backups, production S3 data, PostgreSQL data, TLS/Caddy
#       volumes, or rollback containers).
#
# Usage:
#   sudo ./scripts/production-cleanup-audit.sh [--out-dir DIR]
# =============================================================================
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/production-common.sh
source "$SCRIPT_DIR/lib/production-common.sh"

OUT_DIR="${PROD_LOG_DIR}"
while (($#)); do
  case "$1" in
    --out-dir) OUT_DIR="${2:?--out-dir needs a directory}"; shift 2 ;;
    -h|--help) print_script_help "$0"; exit 0 ;;
    *) die "Unknown option: $1 (see --help)" ;;
  esac
done

mkdir -p "$OUT_DIR"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
REPORT="$OUT_DIR/cleanup-audit-${TS}.txt"
CLEANUP_SH="$OUT_DIR/cleanup-guided-${TS}.sh"

python3 - "$SCRIPT_DIR/lib/vps_inspect.py" "$REPORT" "$CLEANUP_SH" "$TS" "$CADDY_CONTAINER" <<'PY'
import json
import os
import shlex
import subprocess
import sys
from pathlib import Path

inspect_py, report_path, cleanup_path, ts, caddy_container = sys.argv[1:6]
env = dict(os.environ, CADDY_CONTAINER=caddy_container)
proc = subprocess.run(["python3", inspect_py, "--json"], capture_output=True, text=True, env=env, check=False)
inv = json.loads(proc.stdout) if proc.stdout.strip().startswith("{") else {"docker_available": False}

lines: list[str] = [
    "===========================================================================",
    f"Astro Sushil VPS Cleanup Audit - {ts} (READ-ONLY)",
    "===========================================================================",
]

unused_containers: list[str] = []
unused_images: list[str] = []
unused_networks: list[str] = []

if inv.get("docker_available"):
    caddy = inv.get("caddy", {})
    lines += [
        "",
        "## 0. Docker Caddy Reverse Proxy",
        f"  [Required by current production] container={caddy.get('container')} running={caddy.get('running')} network_mode={caddy.get('network_mode')} networks={','.join(caddy.get('networks') or [])}",
        f"  [Required by current production] caddyfile_mount={caddy.get('caddyfile_host_path') or 'UNKNOWN'}",
        f"  [Required by current production] volumes={','.join(caddy.get('volumes') or ['none'])}",
        f"  [Info] active_prod_upstreams={','.join(caddy.get('prod_upstreams') or ['none'])}",
        "",
        "## 1. Docker Containers (Live Process & Caddy Upstream Classification)",
    ]
    for c in inv.get("containers", []):
        cat = c["category"]
        env_src = ",".join(c.get("env_sources") or []) or "none"
        lines.append(
            f"  [{cat}] container={c['name']} status=\"{c['status']}\" image={c['image']} "
            f"http_via_caddy={c['serves_caddy_http']} mongo_writer={c['capable_of_mongo_writes']} "
            f"mongo_host={c.get('mongo_host') or 'none'} env_sources={env_src} role=\"{c['role']}\""
        )
        if cat == "Confirmed unused":
            unused_containers.append(c["name"])

    lines += ["", "## 2. Docker Images"]
    for img in inv.get("images", []):
        cat = img["category"]
        lines.append(f"  [{cat}] image={img['ref']} id={img['id']} size={img['size']}")
        if cat == "Confirmed unused":
            unused_images.append(img["id"])

    lines += ["", "## 3. Docker Networks"]
    for net in inv.get("networks", []):
        cat = net["category"]
        lines.append(f"  [{cat}] network={net['name']} driver={net['driver']} containers={net['containers']}")
        if cat == "Confirmed unused":
            unused_networks.append(net["name"])

    lines += ["", "## 4. Docker Volumes (NEVER auto-deleted)"]
    for vol in inv.get("volumes", []):
        lines.append(f"  [{vol['category']}] volume={vol['name']} used_by={','.join(vol['used_by']) or 'none'}")
else:
    lines += ["", f"Docker daemon unavailable: {inv.get('error', 'unknown')}"]

lines += ["", "## 5. VPS Directories, Caddy Mounts, Backups & Logs"]
dir_rules = [
    ("/opt/astro-sushil/production", "Required by current production"),
    ("/opt/astro-sushil/production/backups/postgres", "Required by current production"),
    ("/opt/astro-sushil/production/backups/mongo", "Required for rollback"),
    ("/opt/astro-sushil/production/rollback", "Required for rollback"),
    ("/opt/astro-sushil/staging/Caddyfile", "Required by current production"),
    ("/opt/astro-sushil/staging", "Required for rollback"),
    ("/opt/astro-sushil/testing", "Testing-only"),
    ("/opt/astro-sushil/app", "Unknown; manual review required"),
    ("/opt/astro-sushil/shared", "Unknown; manual review required"),
    ("/var/lib/astro-sushil", "Unknown; manual review required"),
    ("/var/backups/astro-sushil", "Unknown; manual review required"),
]
caddy_mount = (inv.get("caddy") or {}).get("caddyfile_host_path")
if caddy_mount and all(p != caddy_mount for p, _ in dir_rules):
    dir_rules.insert(4, (caddy_mount, "Required by current production"))

for p, cls in dir_rules:
    path_obj = Path(p)
    if path_obj.exists():
        sz = subprocess.run(["du", "-sh", p], capture_output=True, text=True, check=False).stdout.split("\t")[0].strip() or "?"
        lines.append(f"  [{cls}] {p} (size={sz})")

report_text = "\n".join(lines) + "\n"
Path(report_path).write_text(report_text, encoding="utf-8")

cleanup_lines = [
    "#!/usr/bin/env bash",
    "# Guided, explicit-confirmation cleanup script generated by production-cleanup-audit.sh.",
    "# NEVER deletes MongoDB backups, production S3 data, PostgreSQL data, Caddy/TLS volumes, or rollback containers.",
    "set -Eeuo pipefail",
    "",
    "confirm_cat() {",
    "  local label=\"$1\" reply=\"\"",
    "  printf '\\nCategory: %s\\nType YES_DELETE to run this category (anything else skips): ' \"$label\" >/dev/tty",
    "  IFS= read -r reply </dev/tty || return 1",
    "  [[ \"$reply\" == \"YES_DELETE\" ]]",
    "}",
    "",
    f"# 1. Confirmed unused stopped non-rollback containers ({len(unused_containers)} found)",
]
if unused_containers:
    cleanup_lines.append(f'if confirm_cat "Remove confirmed unused containers: {" ".join(unused_containers)}"; then')
    for c in unused_containers:
        cleanup_lines.append(f"  docker rm {shlex.quote(c)}")
    cleanup_lines.append("fi")

cleanup_lines += ["", f"# 2. Dangling <none> images ({len(unused_images)} found)"]
if unused_images:
    cleanup_lines.append('if confirm_cat "Remove dangling <none> Docker images"; then')
    for iid in unused_images:
        cleanup_lines.append(f"  docker rmi {shlex.quote(iid)} || true")
    cleanup_lines.append("fi")

cleanup_lines += ["", f"# 3. Confirmed unused non-production networks ({len(unused_networks)} found)"]
if unused_networks:
    cleanup_lines.append(f'if confirm_cat "Remove unused Docker networks: {" ".join(unused_networks)}"; then')
    for net in unused_networks:
        cleanup_lines.append(f"  docker network rm {shlex.quote(net)} || true")
    cleanup_lines.append("fi")

cleanup_lines += [
    "",
    "# NOTE: Legacy rollback containers (e.g. astrosushil-staging-backend*),",
    "# astrosushil-caddy-data, astrosushil-caddy-config, prod_pgdata, testing_pgdata,",
    "# and MongoDB backups are NEVER deleted by this script.",
]
Path(cleanup_path).write_text("\n".join(cleanup_lines) + "\n", encoding="utf-8")
PY

chmod 700 "$CLEANUP_SH"
chmod 600 "$REPORT"
log_ok "Cleanup audit report written to: $REPORT"
log_ok "Guided cleanup script written to: $CLEANUP_SH"
cat "$REPORT"
