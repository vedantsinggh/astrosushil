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
        parsed = urlparse(uri)
        return parsed.scheme or None, parsed.hostname or None
    except Exception:
        return None, None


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
        labels = (item.get("Config") or {}).get("Labels") or {}
        compose_proj = labels.get("com.docker.compose.project")
        compose_svc = labels.get("com.docker.compose.service")
        image = (item.get("Config") or {}).get("Image") or ""
        state = item.get("State") or {}
        running = bool(state.get("Running", False))
        status = state.get("Status") or "unknown"
        started_at = state.get("StartedAt") or ""
        created = item.get("Created") or ""

        cmd = (item.get("Config") or {}).get("Cmd") or []
        entrypoint = (item.get("Config") or {}).get("Entrypoint") or []
        env_list = (item.get("Config") or {}).get("Env") or []

        # Inspect env keys ONLY (never store/print secret values)
        has_mongo_env = False
        mongo_host = None
        mongo_scheme = None
        has_redis_env = False
        has_pg_env = False
        for entry in env_list:
            if "=" not in entry:
                continue
            k, v = entry.split("=", 1)
            ku = k.upper()
            if ku in ("MONGODB_URL", "MONGODB_URI", "MONGO_URL", "MONGO_URI"):
                if v.strip():
                    has_mongo_env = True
                    mongo_scheme, mongo_host = _parse_mongo_host(v.strip())
            elif ku in ("REDIS_URL", "REDIS_HOST"):
                if v.strip():
                    has_redis_env = True
            elif ku in ("DATABASE_URL", "POSTGRES_DB"):
                if v.strip():
                    has_pg_env = True

        net_names = sorted(((item.get("NetworkSettings") or {}).get("Networks") or {}).keys())
        ports_map = (item.get("NetworkSettings") or {}).get("Ports") or {}
        published_host_ports: list[str] = []
        for bindings in ports_map.values():
            if isinstance(bindings, list):
                for b in bindings:
                    if b.get("HostPort"):
                        published_host_ports.append(str(b["HostPort"]))

        # Inspect live processes inside running container
        top_cmds: list[str] = []
        if running:
            rc_top, out_top, _ = run_cmd(["docker", "top", name, "-eo", "pid,args"])
            if rc_top == 0:
                for line in out_top.splitlines()[1:]:
                    top_cmds.append(line.strip())

        cmd_blob = " ".join([*(entrypoint or []), *(cmd or []), *top_cmds]).lower()

        serves_caddy_http = False
        matched_upstream = None
        if name in active_caddy_targets and (not caddy_nets or bool(caddy_nets & set(net_names))):
            serves_caddy_http = True
            matched_upstream = name
        elif any(p in active_caddy_ports for p in published_host_ports):
            serves_caddy_http = True
            matched_upstream = f"host_port:{','.join(sorted(set(published_host_ports) & active_caddy_ports))}"

        # Determine background worker / Mongo write capability from live process + env
        runs_worker_proc = any(
            kw in cmd_blob for kw in ("worker.js", "bullmq", "queue", "cron", "scheduler")
        )
        runs_http_proc = any(
            kw in cmd_blob for kw in ("server.js", "index.js", "app.js", "express", "fastify", "next-server", "nginx")
        )
        # Express monoliths often run BullMQ workers inside the same Node process as HTTP
        capable_of_mongo_writes = bool(
            running
            and has_mongo_env
            and compose_proj not in ("astro_production", "astro_testing")
            and (runs_worker_proc or runs_http_proc or "node" in cmd_blob)
        )

        # Classification into the 5 required audit categories
        if compose_proj == "astro_production":
            category = "Required by current production"
            role = f"New production service ({compose_svc})"
        elif name == caddy_info.get("container") or "caddy" in name.lower():
            category = "Required by current production"
            role = "Shared production & testing Caddy reverse proxy"
        elif compose_proj == "astro_testing":
            category = "Testing-only"
            role = f"Testing Compose service ({compose_svc})"
        elif serves_caddy_http:
            category = "Required by current production" if not compose_proj else "Required for rollback"
            role = f"Production-facing legacy HTTP backend (Caddy upstream: {matched_upstream})"
            if has_mongo_env:
                role += " + MongoDB/BullMQ capable"
        elif has_mongo_env:
            if running:
                category = "Required for rollback"
                role = "Running legacy/rollback backend capable of MongoDB/BullMQ background writes"
            else:
                category = "Required for rollback" if ("before-" in name or "staging" in name) else "Confirmed unused"
                role = "Stopped legacy backend container (rollback candidate)"
        elif running and any(k in name.lower() for k in ("test", "tmp", "debug", "oneoff")):
            category = "Unknown; manual review required"
            role = "Running non-Compose container"
        elif not running and not compose_proj:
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
                "serves_caddy_http": serves_caddy_http,
                "matched_upstream": matched_upstream,
                "runs_worker_proc": runs_worker_proc,
                "runs_http_proc": runs_http_proc,
                "capable_of_mongo_writes": capable_caddy_or_writer(capable_of_mongo_writes),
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
            print(
                f"{w['name']}\thttp_via_caddy={w['serves_caddy_http']}\t"
                f"worker_proc={w['runs_worker_proc']}\tmongo_host={w['mongo_host'] or 'set'}\trole={w['role']}"
            )
        return 0

    caddy = inv["caddy"]
    print(f"Caddy container: {caddy['container']} (found={caddy['found']}, running={caddy['running']}, net={caddy['network_mode']})")
    print(f"Caddyfile mount: {caddy.get('caddyfile_host_path')}")
    print(f"Caddy volumes: {', '.join(caddy.get('volumes') or [])}")
    for c in inv["containers"]:
        print(
            f"[{c['category']}] {c['name']} ({c['status']}) | http={c['serves_caddy_http']} | "
            f"mongo_writer={c['capable_of_mongo_writes']} | {c['role']}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
