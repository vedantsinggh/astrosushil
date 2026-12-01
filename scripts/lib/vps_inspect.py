#!/usr/bin/env python3
"""Read-only inspection of Docker Caddy, legacy backend containers, and VPS Docker inventory.

Never prints secret environment variable values. Only inspects presence of DB/Redis
keys and parses connection scheme + hostname for MongoDB URIs.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Any
from urllib.parse import urlparse


PROD_DOMAINS_DEFAULT = {
    "astrosushil.com",
    "www.astrosushil.com",
    "admin.astrosushil.com",
    "api.astrosushil.com",
    "backend.astrosushil.com",
}


def run_cmd(cmd: list[str]) -> tuple[int, str, str]:
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        return proc.returncode, proc.stdout, proc.stderr
    except FileNotFoundError:
        return 127, "", f"Command not found: {cmd[0]}"


def docker_available() -> bool:
    rc, _, _ = run_cmd(["docker", "info"])
    return rc == 0


def parse_caddy_sites(caddyfile_text: str) -> list[dict[str, Any]]:
    """Extract top-level site blocks and their reverse_proxy upstream targets."""
    lines = caddyfile_text.splitlines()
    blocks: list[dict[str, Any]] = []
    i = 0
    n = len(lines)
    while i < n:
        raw = lines[i]
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            i += 1
            continue
        # Skip global options `{ ... }`, snippets `(name) { ... }`, or single-line directives (import, etc.)
        if stripped.startswith("{") or stripped.startswith("("):
            depth = stripped.count("{") - stripped.count("}")
            i += 1
            while i < n and depth > 0:
                depth += lines[i].count("{") - lines[i].count("}")
                i += 1
            continue
        if "{" not in stripped:
            i += 1
            continue

        header_part = stripped.split("{", 1)[0].strip()
        hosts = [h.strip().rstrip(",") for h in re.split(r"[\s,]+", header_part) if h.strip()]
        depth = stripped.count("{") - stripped.count("}")
        body_lines = [raw]
        start_line = i + 1
        i += 1
        while i < n and depth > 0:
            body_lines.append(lines[i])
            depth += lines[i].count("{") - lines[i].count("}")
            i += 1
        body_text = "\n".join(body_lines)
        upstreams: list[str] = []
        for m in re.finditer(r"^\s*reverse_proxy\s+([^\s{]+)", body_text, re.MULTILINE):
            upstreams.append(m.group(1))
        blocks.append(
            {
                "hosts": hosts,
                "start_line": start_line,
                "end_line": i,
                "upstreams": upstreams,
            }
        )
    return blocks


def normalize_caddy_host(token: str) -> str:
    t = token.strip().lower()
    t = re.sub(r"^https?://", "", t)
    t = t.split("/", 1)[0].split(":", 1)[0]
    return t.rstrip(".")


def inspect_caddy_container(container_name: str = "astrosushil-staging-caddy") -> dict[str, Any]:
    info: dict[str, Any] = {
        "container": container_name,
        "found": False,
        "running": False,
        "network_mode": None,
        "networks": [],
        "caddyfile_host_path": None,
        "caddyfile_container_path": "/etc/caddy/Caddyfile",
        "volumes": [],
        "mounts": [],
        "sites": [],
        "prod_upstreams": [],
        "error": None,
    }
    rc, out, err = run_cmd(["docker", "inspect", container_name])
    if rc != 0:
        info["error"] = err.strip() or f"Container '{container_name}' not found"
        return info

    try:
        data = json.loads(out)[0]
    except Exception as exc:
        info["error"] = f"Failed to parse docker inspect output: {exc}"
        return info

    info["found"] = True
    state = data.get("State", {})
    info["running"] = bool(state.get("Running", False))
    info["status"] = state.get("Status")
    host_cfg = data.get("HostConfig", {})
    info["network_mode"] = host_cfg.get("NetworkMode")
    net_settings = data.get("NetworkSettings", {})
    info["networks"] = sorted((net_settings.get("Networks") or {}).keys())

    for m in data.get("Mounts", []):
        mount_entry = {
            "type": m.get("Type"),
            "name": m.get("Name"),
            "source": m.get("Source"),
            "destination": m.get("Destination"),
            "rw": m.get("RW"),
        }
        info["mounts"].append(mount_entry)
        if m.get("Type") == "volume" and m.get("Name"):
            info["volumes"].append(m["Name"])
        dest = (m.get("Destination") or "").rstrip("/")
        if dest == "/etc/caddy/Caddyfile":
            info["caddyfile_host_path"] = m.get("Source")
            info["caddyfile_container_path"] = m.get("Destination")
        elif dest == "/etc/caddy" and m.get("Source"):
            candidate = Path(m["Source"]) / "Caddyfile"
            if candidate.exists() and not info["caddyfile_host_path"]:
                info["caddyfile_host_path"] = str(candidate)

    caddy_text = ""
    host_path = info.get("caddyfile_host_path")
    if host_path and Path(host_path).is_file():
        caddy_text = Path(host_path).read_text(encoding="utf-8", errors="replace")
    elif info["running"]:
        rc_cat, out_cat, _ = run_cmd(["docker", "exec", container_name, "cat", "/etc/caddy/Caddyfile"])
        if rc_cat == 0:
            caddy_text = out_cat

    if caddy_text:
        sites = parse_caddy_sites(caddy_text)
        info["sites"] = sites
        prod_upstreams: list[str] = []
        for s in sites:
            norm_hosts = {normalize_caddy_host(h) for h in s["hosts"]}
            if norm_hosts & PROD_DOMAINS_DEFAULT:
                for u in s["upstreams"]:
                    if u not in prod_upstreams:
                        prod_upstreams.append(u)
        info["prod_upstreams"] = prod_upstreams

    return info


def _extract_upstream_names(upstreams: list[str]) -> set[str]:
    targets: set[str] = set()
    for u in upstreams:
        u_clean = re.sub(r"^https?://", "", u.strip())
        host = u_clean.split("/", 1)[0].split(":", 1)[0]
        if host:
            targets.add(host)
    return targets


def _parse_mongo_host(uri: str) -> tuple[str | None, str | None]:
    try:
        v = uri.strip()
        if not v:
            return None, None
        if "://" not in v:
            # Bare host or user:pass@host:port/db without scheme; strip any credentials.
            host_part = v.rsplit("@", 1)[-1].split("/", 1)[0].split(":", 1)[0].strip()
            return None, host_part or None
        parsed = urlparse(v)
        return parsed.scheme or None, parsed.hostname or None
    except Exception:
        return None, None


_MONGO_ENV_KEYS = {
    "MONGODB_URL",
    "MONGODB_URI",
    "MONGO_URL",
    "MONGO_URI",
    "MONGO_CONNECTION_STRING",
    "MONGODB_CONNECTION_STRING",
    "MONGO_HOST",
    "MONGODB_HOST",
}
_REDIS_ENV_KEYS = {"REDIS_URL", "REDIS_URI", "REDIS_HOST", "REDIS_PORT"}
_PG_ENV_KEYS = {"DATABASE_URL", "POSTGRES_DB", "POSTGRES_HOST", "PGHOST"}
_NON_ENV_SUFFIXES = (".js", ".ts", ".jsx", ".tsx", ".mjs", ".cjs", ".json", ".map", ".md", ".lock", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".pdf", ".pem", ".crt", ".key", ".log", ".sock", ".pid", ".db", ".sqlite")


def _is_mongo_uri_value(val: str) -> bool:
    v = val.strip().lower()
    return v.startswith("mongodb://") or v.startswith("mongodb+srv://")


def _is_env_filename(name: str) -> bool:
    n = name.strip().lower()
    if not n:
        return False
    if n == ".env" or n.startswith(".env.") or n.endswith(".env"):
        return True
    return "env" in n and not n.endswith(_NON_ENV_SUFFIXES)


def _unquote_env_value(raw_val: str) -> str:
    val = raw_val.strip()
    if len(val) >= 2 and val[0] == val[-1] and val[0] in ('"', "'"):
        return val[1:-1]
    if " #" in val:
        val = val.split(" #", 1)[0].rstrip()
    return val


def _scan_env_entries(entries: list[str], source_label: str, state: dict[str, Any]) -> None:
    matched_in_source = False
    for raw_line in entries:
        line = raw_line.rstrip("\r\n").strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].lstrip()
        if "=" not in line:
            continue
        k, raw_v = line.split("=", 1)
        key = k.strip()
        if not re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", key):
            continue
        val = _unquote_env_value(raw_v).strip()
        if not val:
            continue
        ku = key.upper()
        if ku in _MONGO_ENV_KEYS or ((ku.endswith("_URL") or ku.endswith("_URI")) and _is_mongo_uri_value(val)):
            state["has_mongo_env"] = True
            matched_in_source = True
            state["env_keys"].add(key)
            scheme, host = _parse_mongo_host(val)
            if scheme and not state["mongo_scheme"]:
                state["mongo_scheme"] = scheme
            if host and not state["mongo_host"]:
                state["mongo_host"] = host
        elif ku in _REDIS_ENV_KEYS:
            state["has_redis_env"] = True
            matched_in_source = True
            state["env_keys"].add(key)
        elif ku in _PG_ENV_KEYS:
            state["has_pg_env"] = True
            matched_in_source = True
            state["env_keys"].add(key)
    if matched_in_source and source_label not in state["env_sources"]:
        state["env_sources"].append(source_label)


def _read_host_env_file(path: Path, source_label: str, state: dict[str, Any]) -> bool:
    try:
        if not path.is_file() or path.stat().st_size > 262144:
            return False
        text = path.read_text(encoding="utf-8", errors="replace")
        _scan_env_entries(text.splitlines(), source_label, state)
        return True
    except OSError:
        return False


def _inspect_container_env(item: dict[str, Any], name: str, active: bool) -> dict[str, Any]:
    """Inspect Config.Env, mounted env files, and in-container env files without exposing secrets."""
    cfg = item.get("Config") or {}
    state: dict[str, Any] = {
        "has_mongo_env": False,
        "mongo_scheme": None,
        "mongo_host": None,
        "has_redis_env": False,
        "has_pg_env": False,
        "env_sources": [],
        "env_keys": set(),
        "env_inspection_gaps": [],
    }

    # 1. Container process Config.Env
    _scan_env_entries(cfg.get("Env") or [], "Config.Env", state)

    # 2. Mounted environment files / directories (e.g. /var/env/astrosushil-staging/backend.env -> /app/.env)
    covered_dests: set[str] = set()
    unreadable_dests: list[str] = []
    for m in item.get("Mounts") or []:
        src = (m.get("Source") or "").strip()
        dest = (m.get("Destination") or "").strip()
        dest_norm = dest.rstrip("/")
        if not dest_norm or dest_norm in ("/var/run/docker.sock", "/etc/caddy", "/etc/caddy/Caddyfile"):
            continue
        dest_name = Path(dest_norm).name
        src_path = Path(src) if src else None
        if _is_env_filename(dest_name) or (src_path and _is_env_filename(src_path.name)):
            label = f"mount:{src}->{dest}" if src else f"mount:{dest}"
            if src_path and _read_host_env_file(src_path, label, state):
                covered_dests.add(dest_norm)
            else:
                unreadable_dests.append(dest_norm)
        elif src_path and src_path.is_dir():
            try:
                for child in sorted(src_path.iterdir()):
                    if _is_env_filename(child.name) and child.is_file():
                        child_dest = f"{dest_norm}/{child.name}"
                        if _read_host_env_file(child, f"mount:{child}->{child_dest}", state):
                            covered_dests.add(child_dest)
            except OSError:
                unreadable_dests.append(dest_norm)

    # 3. Fallback for active containers: inspect mounted/workdir .env inside container (never printed)
    if active:
        work_dir = (cfg.get("WorkingDir") or "").strip().rstrip("/")
        candidates: list[str] = []
        for d in unreadable_dests:
            if d not in candidates:
                candidates.append(d)
        for base in [d for d in (work_dir, "/app", "/app/backend") if d]:
            for fname in (".env", ".env.production", ".env.staging", ".env.local"):
                cand = f"{base}/{fname}"
                if cand not in covered_dests and cand not in candidates:
                    candidates.append(cand)
        if candidates:
            rc_ex, out_ex, _ = run_cmd(
                [
                    "docker",
                    "exec",
                    name,
                    "sh",
                    "-c",
                    'for f in "$@"; do if [ -r "$f" ] && [ -f "$f" ]; then printf "__ASTRO_ENV_FILE__=%s\\n" "$f"; cat "$f"; printf "\\n"; fi; done',
                    "_",
                    *candidates,
                ]
            )
            if rc_ex == 0:
                cur_file: str | None = None
                buf: list[str] = []
                for line in out_ex.splitlines():
                    if line.startswith("__ASTRO_ENV_FILE__="):
                        if cur_file is not None and buf:
                            _scan_env_entries(buf, f"container:{cur_file}", state)
                        cur_file = line.split("=", 1)[1].strip()
                        buf = []
                    elif cur_file is not None:
                        buf.append(line)
                if cur_file is not None and buf:
                    _scan_env_entries(buf, f"container:{cur_file}", state)
                out_ex = ""
                unreadable_dests = [d for d in unreadable_dests if f"container:{d}" not in state["env_sources"]]
            else:
                state["env_inspection_gaps"].append("container_exec_env_unavailable")

    for d in unreadable_dests:
        gap = f"unreadable_env_mount:{d}"
        if gap not in state["env_inspection_gaps"]:
            state["env_inspection_gaps"].append(gap)

    state["env_keys"] = sorted(state["env_keys"])
    return state


def inspect_all_containers(caddy_info: dict[str, Any]) -> list[dict[str, Any]]:
    rc, out, _ = run_cmd(["docker", "ps", "-a", "--format", "{{.Names}}"])
    if rc != 0:
        return []
    names = [line.strip() for line in out.splitlines() if line.strip()]
    if not names:
        return []

    rc_insp, out_insp, _ = run_cmd(["docker", "inspect", *names])
    if rc_insp != 0:
        return []
    inspected = json.loads(out_insp)

    active_caddy_targets = _extract_upstream_names(caddy_info.get("prod_upstreams", []))
    # Also check ports published on localhost/host that Caddy proxies to
    active_caddy_ports: set[str] = set()
    for u in caddy_info.get("prod_upstreams", []):
        m = re.search(r":(\d+)$", u.strip())
        if m:
            active_caddy_ports.add(m.group(1))

    caddy_nets = set(caddy_info.get("networks") or [])
    results: list[dict[str, Any]] = []

    for item in inspected:
        name = (item.get("Name") or "").lstrip("/")
        cfg = item.get("Config") or {}
        labels = cfg.get("Labels") or {}
        compose_proj = labels.get("com.docker.compose.project")
        compose_svc = labels.get("com.docker.compose.service")
        image = cfg.get("Image") or ""
        state = item.get("State") or {}
        running = bool(state.get("Running", False))
        status = state.get("Status") or "unknown"
        active = running or status.lower() in ("running", "restarting")
        started_at = state.get("StartedAt") or ""
        created = item.get("Created") or ""

        config_path = item.get("Path") or ""
        config_args = item.get("Args") or []
        cmd = cfg.get("Cmd") or []
        entrypoint = cfg.get("Entrypoint") or []

        # Inspect Config.Env, mounted env files, and in-container env files cleanly (no secrets stored/printed)
        env_info = _inspect_container_env(item, name, active)
        has_mongo_env = env_info["has_mongo_env"]
        mongo_host = env_info["mongo_host"]
        mongo_scheme = env_info["mongo_scheme"]
        has_redis_env = env_info["has_redis_env"]
        has_pg_env = env_info["has_pg_env"]
        env_sources = env_info["env_sources"]
        env_keys = env_info["env_keys"]
        env_inspection_gaps = env_info["env_inspection_gaps"]

        net_names = sorted(((item.get("NetworkSettings") or {}).get("Networks") or {}).keys())
        ports_map = (item.get("NetworkSettings") or {}).get("Ports") or {}
        published_host_ports: list[str] = []
        for bindings in ports_map.values():
            if isinstance(bindings, list):
                for b in bindings:
                    if b.get("HostPort"):
                        published_host_ports.append(str(b["HostPort"]))

        # Inspect live processes inside active container
        top_cmds: list[str] = []
        if active:
            rc_top, out_top, _ = run_cmd(["docker", "top", name, "-eo", "pid,args"])
            if rc_top != 0:
                rc_top, out_top, _ = run_cmd(["docker", "top", name])
            if rc_top == 0:
                for line in out_top.splitlines()[1:]:
                    top_cmds.append(line.strip())

        cmd_blob = " ".join([config_path, *(config_args or []), *(entrypoint or []), *(cmd or []), *top_cmds]).lower()

        serves_caddy_http = False
        matched_upstream = None
        if name in active_caddy_targets and (not caddy_nets or bool(caddy_nets & set(net_names))):
            serves_caddy_http = True
            matched_upstream = name
        elif any(p in active_caddy_ports for p in published_host_ports):
            serves_caddy_http = True
            matched_upstream = f"host_port:{','.join(sorted(set(published_host_ports) & active_caddy_ports))}"

        # Determine background worker / HTTP / Mongo write capability from live process + env.
        # Do NOT assume a running `node src/server.js` is harmless: legacy monoliths start MongoDB/BullMQ/crons in-process.
        runs_worker_proc = any(
            kw in cmd_blob for kw in ("worker.js", "bullmq", "queue", "cron", "scheduler", "agenda")
        )
        runs_node_server = any(
            kw in cmd_blob for kw in ("src/server.js", "server.js", "index.js", "app.js", "dist/main.js", "express", "fastify")
        )
        runs_node_proc = runs_worker_proc or runs_node_server or bool(
            re.search(r"(^|[\s/])(node|nodejs|tsx|ts-node|npm|pm2|nodemon)\b", cmd_blob)
        )
        runs_http_proc = runs_node_server or any(kw in cmd_blob for kw in ("next-server", "nginx"))

        is_caddy = name == caddy_info.get("container") or "caddy" in name.lower()
        is_managed_stack = compose_proj in ("astro_production", "astro_testing")
        img_l = image.lower()
        is_pure_infra_image = (
            any(img_l.startswith(p) or f"/{p}" in img_l for p in ("postgres", "redis", "mongo", "caddy", "nginx", "traefik"))
            and not runs_node_proc
            and not has_mongo_env
        )

        capable_of_mongo_writes = False
        writer_reason = ""
        if active and not is_managed_stack and not is_caddy and not is_pure_infra_image:
            if has_mongo_env:
                capable_of_mongo_writes = True
                src_note = ", ".join(env_sources) if env_sources else "env"
                proc_note = "src/server.js" if "src/server.js" in cmd_blob else ("worker" if runs_worker_proc else ("node" if runs_node_proc else "active-proc"))
                writer_reason = f"MongoDB config detected ({src_note}) with running process ({proc_note})"
            elif runs_node_proc and (not has_pg_env or bool(env_inspection_gaps)):
                capable_of_mongo_writes = True
                gap_note = f"; gaps={','.join(env_inspection_gaps)}" if env_inspection_gaps else ""
                proc_note = "src/server.js" if "src/server.js" in cmd_blob else ("worker" if runs_worker_proc else "node")
                writer_reason = f"Running unverified Node process ({proc_note}; no PostgreSQL-only proof{gap_note})"

        # Classification into the 5 required audit categories
        name_l = name.lower()
        is_named_legacy_rollback = ("before-" in name_l) or ("staging" in name_l)
        if compose_proj == "astro_production":
            category = "Required by current production"
            role = f"New production service ({compose_svc})"
        elif is_caddy:
            category = "Required by current production"
            role = "Shared production & testing Caddy reverse proxy"
        elif compose_proj == "astro_testing":
            category = "Testing-only"
            role = f"Testing Compose service ({compose_svc})"
        elif serves_caddy_http:
            category = "Required by current production" if not compose_proj else "Required for rollback"
            role = f"Production-facing legacy HTTP backend (Caddy upstream: {matched_upstream})"
            if capable_of_mongo_writes or has_mongo_env:
                role += f" + potential MongoDB/BullMQ writer ({', '.join(env_sources) or 'active node'})"
        elif has_mongo_env or capable_of_mongo_writes:
            if active:
                category = "Required for rollback" if is_named_legacy_rollback else "Unknown; manual review required"
                src_desc = ", ".join(env_sources) if env_sources else "unverified node process"
                role = f"Running legacy/non-production backend ({src_desc}) - potential MongoDB/BullMQ writer"
            else:
                category = "Required for rollback" if is_named_legacy_rollback else "Confirmed unused"
                role = "Stopped legacy backend container (rollback candidate)"
        elif active and any(k in name_l for k in ("test", "tmp", "debug", "oneoff")):
            category = "Unknown; manual review required"
            role = "Running non-Compose container"
        elif not active and not compose_proj:
            category = "Confirmed unused"
            role = "Stopped non-Compose container"
        else:
            category = "Unknown; manual review required"
            role = "Unclassified container"

        results.append(
            {
                "name": name,
                "image": image,
                "running": running,
                "active": active,
                "status": status,
                "started_at": started_at,
                "created": created,
                "compose_project": compose_proj,
                "compose_service": compose_svc,
                "networks": net_names,
                "published_host_ports": sorted(set(published_host_ports)),
                "has_mongo_env": has_mongo_env,
                "mongo_scheme": mongo_scheme,
                "mongo_host": mongo_host,
                "has_redis_env": has_redis_env,
                "has_pg_env": has_pg_env,
                "env_sources": env_sources,
                "env_keys": env_keys,
                "env_inspection_gaps": env_inspection_gaps,
                "serves_caddy_http": serves_caddy_http,
                "matched_upstream": matched_upstream,
                "runs_worker_proc": runs_worker_proc,
                "runs_node_proc": runs_node_proc,
                "runs_http_proc": runs_http_proc,
                "capable_of_mongo_writes": capable_caddy_or_writer(capable_of_mongo_writes),
                "writer_reason": writer_reason,
                "top_processes": top_cmds[:8],
                "category": category,
                "role": role,
            }
        )
    return results


def capable_caddy_or_writer(flag: bool) -> bool:
    return bool(flag)


def inspect_docker_inventory(caddy_container: str = "astrosushil-staging-caddy") -> dict[str, Any]:
    if not docker_available():
        return {"docker_available": False, "error": "Docker daemon unreachable"}

    caddy = inspect_caddy_container(caddy_container)
    containers = inspect_all_containers(caddy)

    # Volumes
    rc_v, out_v, _ = run_cmd(["docker", "volume", "ls", "--format", "{{.Name}}"])
    volumes: list[dict[str, Any]] = []
    caddy_vols = set(caddy.get("volumes") or []) | {"astrosushil-caddy-data", "astrosushil-caddy-config"}
    for vol in (out_v.splitlines() if rc_v == 0 else []):
        vname = vol.strip()
        if not vname:
            continue
        _, used_out, _ = run_cmd(["docker", "ps", "-a", "--filter", f"volume={vname}", "--format", "{{.Names}}"])
        used_by = [x.strip() for x in used_out.splitlines() if x.strip()]
        if vname in caddy_vols:
            cat = "Required by current production"
        elif vname.startswith("astro_production_"):
            cat = "Required by current production"
        elif vname.startswith("astro_testing_"):
            cat = "Testing-only"
        elif used_by:
            cat = "Required for rollback"
        else:
            cat = "Unknown; manual review required"
        volumes.append({"name": vname, "used_by": used_by, "category": cat})

    # Networks
    rc_n, out_n, _ = run_cmd(["docker", "network", "ls", "--format", "{{.Name}}\t{{.Driver}}"])
    networks: list[dict[str, Any]] = []
    caddy_nets = set(caddy.get("networks") or [])
    for line in (out_n.splitlines() if rc_n == 0 else []):
        if "\t" not in line:
            continue
        nname, drv = line.split("\t", 1)
        _, cnt_out, _ = run_cmd(["docker", "network", "inspect", "-f", "{{len .Containers}}", nname])
        cnt = int(cnt_out.strip()) if cnt_out.strip().isdigit() else 1
        if nname in ("bridge", "host", "none") or nname.startswith("astro_production_") or nname in caddy_nets:
            cat = "Required by current production"
        elif nname.startswith("astro_testing_"):
            cat = "Testing-only"
        elif cnt == 0:
            cat = "Confirmed unused"
        else:
            cat = "Unknown; manual review required"
        networks.append({"name": nname, "driver": drv, "containers": cnt, "category": cat})

    # Images
    rc_i, out_i, _ = run_cmd(["docker", "images", "--format", "{{.Repository}}\t{{.Tag}}\t{{.ID}}\t{{.Size}}"])
    images: list[dict[str, Any]] = []
    running_images = {c["image"] for c in containers if c["running"]}
    all_container_images = {c["image"] for c in containers}
    for line in (out_i.splitlines() if rc_i == 0 else []):
        parts = line.split("\t")
        if len(parts) < 4:
            continue
        repo, tag, iid, size = parts[:4]
        ref = f"{repo}:{tag}"
        if repo.startswith("astro-prod-"):
            cat = "Required by current production"
        elif repo.startswith("astro-testing-"):
            cat = "Testing-only"
        elif ref in running_images or iid in running_images:
            cat = "Required by current production"
        elif ref in all_container_images:
            cat = "Required for rollback"
        elif repo == "<none>":
            cat = "Confirmed unused"
        else:
            cat = "Unknown; manual review required"
        images.append({"ref": ref, "id": iid, "size": size, "category": cat})

    return {
        "docker_available": True,
        "caddy": caddy,
        "containers": containers,
        "volumes": volumes,
        "networks": networks,
        "images": images,
    }


def main() -> int:
    args = sys.argv[1:]
    caddy_name = os.environ.get("CADDY_CONTAINER", "astrosushil-staging-caddy")
    mode = "summary"
    if "--json" in args:
        mode = "json"
    elif "--mongo-writers" in args:
        mode = "mongo-writers"
    elif "--caddy-json" in args:
        mode = "caddy-json"

    if mode == "caddy-json":
        print(json.dumps(inspect_caddy_container(caddy_name), indent=2))
        return 0

    inv = inspect_docker_inventory(caddy_name)
    if mode == "json":
        print(json.dumps(inv, indent=2))
        return 0

    if not inv.get("docker_available"):
        print(f"ERROR: {inv.get('error')}", file=sys.stderr)
        return 1

    if mode == "mongo-writers":
        writers = [c for c in inv["containers"] if c["capable_of_mongo_writes"]]
        for w in writers:
            mongo_desc = w["mongo_host"] or ("configured" if w["has_mongo_env"] else "unverified-node-proc")
            sources_desc = ",".join(w.get("env_sources") or []) or "none"
            print(
                f"{w['name']}\thttp_via_caddy={w['serves_caddy_http']}\t"
                f"node_proc={w.get('runs_node_proc')}\tworker_proc={w['runs_worker_proc']}\t"
                f"mongo_host={mongo_desc}\tenv_sources={sources_desc}\treason={w.get('writer_reason') or w['role']}"
            )
        return 0

    caddy = inv["caddy"]
    print(f"Caddy container: {caddy['container']} (found={caddy['found']}, running={caddy['running']}, net={caddy['network_mode']})")
    print(f"Caddyfile mount: {caddy.get('caddyfile_host_path')}")
    print(f"Caddy volumes: {', '.join(caddy.get('volumes') or [])}")
    for c in inv["containers"]:
        sources_desc = ",".join(c.get("env_sources") or []) or "none"
        print(
            f"[{c['category']}] {c['name']} ({c['status']}) | http={c['serves_caddy_http']} | "
            f"mongo_writer={c['capable_of_mongo_writes']} | env_sources={sources_desc} | {c['role']}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
