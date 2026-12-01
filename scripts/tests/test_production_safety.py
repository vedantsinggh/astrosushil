#!/usr/bin/env python3
"""Deterministic tests for production safety scripts:
- scripts/deploy-production.sh --prepare
- scripts/backup-postgres.sh (pg_restore --list, empty/corrupt failure, sha256 verify, safe retention)
- scripts/migrate-production-from-mongo.sh (pre-stop recording, partial freeze failure, failed state != COMPLETED)

Uses isolated temporary PROD_ROOT directories and a mock docker binary on PATH;
never touches live Docker containers, PostgreSQL, Redis, MongoDB, or Caddy.
"""

from __future__ import annotations

import hashlib
import json
import os
import pty
import select
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = REPO_ROOT / "scripts"
DEPLOY_SH = SCRIPTS_DIR / "deploy-production.sh"
BACKUP_SH = SCRIPTS_DIR / "backup-postgres.sh"
MIGRATE_SH = SCRIPTS_DIR / "migrate-production-from-mongo.sh"

FAKE_DOCKER = r"""#!/usr/bin/env python3
import json
import os
import sys
from pathlib import Path

LOG_PATH = Path(os.environ["MOCK_DOCKER_LOG"])
STATE_DIR = Path(os.environ["MOCK_DOCKER_STATE"])
CADDY_FILE = Path(os.environ["MOCK_CADDYFILE"])
ENV_FILE = Path(os.environ["MOCK_BACKEND_ENV"])

def log_cmd(args):
    with LOG_PATH.open("a", encoding="utf-8") as f:
        f.write(json.dumps(args) + "\n")

args = sys.argv[1:]
log_cmd(args)

if not args:
    sys.exit(0)

cmd = args[0]

if cmd == "info":
    if "--format" in args:
        print(os.environ.get("MOCK_DOCKER_ROOT", str(STATE_DIR)))
    else:
        print("Client: Docker Mock")
    sys.exit(0)

if cmd == "version":
    print("27.0.0")
    sys.exit(0)

if cmd == "images":
    if "-q" in args:
        print("sha256:mockapi")
    sys.exit(0)

if cmd == "volume":
    sys.exit(0)

if cmd == "network":
    if args[1:3] == ["ls", "--format"]:
        print("staging_net\tbridge")
    sys.exit(0)

if cmd == "ps":
    if "-a" in args and "{{.Names}}" in args:
        stopped_flag = STATE_DIR / "stopped_names.txt"
        names = ["astrosushil-staging-caddy"]
        for c in json.loads(os.environ.get("MOCK_LEGACY_WRITERS", "[]")):
            names.append(c)
        print("\n".join(names))
        sys.exit(0)
    if "-q" in args:
        if any("com.docker.compose.service=prod-postgres" in a for a in args):
            print("mock-pg-cid")
        elif any("com.docker.compose.service=prod-redis" in a for a in args):
            print("mock-redis-cid")
        sys.exit(0)
    sys.exit(0)

if cmd == "inspect":
    fmt = ""
    if "--format" in args:
        idx = args.index("--format")
        fmt = args[idx + 1]
        targets = [a for i, a in enumerate(args[1:], start=1) if i not in (idx, idx + 1)]
    else:
        targets = args[1:]

    if targets == ["mock-pg-cid"] or targets == ["mock-redis-cid"]:
        if "Health" in fmt:
            print("healthy")
        sys.exit(0)

    stopped = set()
    if (STATE_DIR / "stopped.txt").exists():
        stopped = {x.strip() for x in (STATE_DIR / "stopped.txt").read_text().splitlines() if x.strip()}

    if "State.Running" in fmt:
        t = targets[0]
        is_run = "false" if t in stopped else "true"
        st = "exited" if t in stopped else "running"
        print(f"{is_run}:{st}")
        sys.exit(0)

    payload = []
    for t in targets:
        if t == "astrosushil-staging-caddy":
            payload.append({
                "Name": "/astrosushil-staging-caddy",
                "Config": {"Image": "caddy:2", "Cmd": ["caddy", "run"], "Entrypoint": [], "Env": [], "Labels": {}},
                "State": {"Running": True, "Status": "running"},
                "HostConfig": {"NetworkMode": "staging_net"},
                "NetworkSettings": {"Networks": {"staging_net": {}}, "Ports": {}},
                "Mounts": [{"Type": "bind", "Source": str(CADDY_FILE), "Destination": "/etc/caddy/Caddyfile", "RW": True}],
            })
        elif t in json.loads(os.environ.get("MOCK_LEGACY_WRITERS", "[]")):
            is_run = t not in stopped
            payload.append({
                "Name": f"/{t}",
                "Config": {"Image": "legacy:latest", "Cmd": ["node", "src/server.js"], "Entrypoint": [], "Env": ["NODE_ENV=production"], "WorkingDir": "/app", "Labels": {}},
                "State": {"Running": is_run, "Status": "running" if is_run else "exited"},
                "NetworkSettings": {"Networks": {"staging_net": {}}, "Ports": {}},
                "Mounts": [{"Type": "bind", "Source": str(ENV_FILE), "Destination": "/app/.env", "RW": False}],
            })
    print(json.dumps(payload))
    sys.exit(0)

if cmd == "top":
    cname = args[1]
    stopped = set()
    if (STATE_DIR / "stopped.txt").exists():
        stopped = {x.strip() for x in (STATE_DIR / "stopped.txt").read_text().splitlines() if x.strip()}
    if cname in stopped:
        sys.exit(1)
    print("PID ARGS\n1 node src/server.js")
    sys.exit(0)

if cmd == "stop":
    cname = args[1]
    fail_on = os.environ.get("MOCK_STOP_FAIL_ON", "")
    if fail_on and cname == fail_on:
        print(f"mock docker stop failure on {cname}", file=sys.stderr)
        sys.exit(1)
    with (STATE_DIR / "stopped.txt").open("a", encoding="utf-8") as f:
        f.write(cname + "\n")
    sys.exit(0)

if cmd == "cp":
    sys.exit(0)

if cmd == "exec":
    # exec -T <container> ...
    if "caddy" in args and "validate" in args:
        sys.exit(0)
    sys.exit(1)

if cmd == "compose":
    if args[1:3] == ["version", "--short"]:
        print("2.29.0")
        sys.exit(0)
    # Strip project/env/file flags to reach compose subcommand
    rest = args[1:]
    sub = []
    i = 0
    while i < len(rest):
        if rest[i] in ("--project-name", "--env-file", "-f", "--profile"):
            i += 2
            continue
        sub = rest[i:]
        break
    if not sub:
        sys.exit(0)
    sc = sub[0]
    if sc in ("config", "build", "up", "stop"):
        sys.exit(0)
    if sc == "ps":
        if "--services" in sub and "--status" in sub:
            print("prod-postgres\nprod-redis")
        sys.exit(0)
    if sc == "run":
        joined = " ".join(sub)
        if "prisma migrate deploy" in joined or "prisma migrate status" in joined:
            sys.exit(0)
        if "dump-mongo-readonly.ts" in joined:
            out_arg = next((a.split("=", 1)[1] for a in sub if a.startswith("--out=")), None)
            if out_arg:
                # /backups/mongo/<ts>/json maps to PROD_ROOT/backups/mongo/<ts>/json
                rel = out_arg.removeprefix("/backups/mongo/")
                host_json = Path(os.environ["PROD_ROOT"]) / "backups" / "mongo" / rel
                host_json.mkdir(parents=True, exist_ok=True)
                (host_json / "_manifest.json").write_text('{"collections":{}}', encoding="utf-8")
            sys.exit(0)
        if "migrate-from-mongo.ts" in joined:
            if "--dry-run" in sub:
                print("Dry run ok: 0 anomalies")
                sys.exit(0)
            sys.exit(0)
        if "reconcile-migration.ts" in joined:
            if os.environ.get("MOCK_FAIL_RECONCILE") == "1":
                print("Reconciliation mismatch!", file=sys.stderr)
                sys.exit(1)
            sys.exit(0)
        if "backfill-report-storage-keys.ts" in joined:
            sys.exit(0)
        sys.exit(0)
    if sc == "exec":
        joined = " ".join(sub)
        if "pg_dump" in joined:
            mode = os.environ.get("MOCK_PG_DUMP_MODE", "valid")
            if mode == "fail":
                sys.exit(1)
            if mode == "empty":
                sys.exit(0)
            sys.stdout.buffer.write(b"PGDMP\x01\x0e\x00\x04\x08mock-valid-custom-dump-content")
            sys.exit(0)
        if "pg_restore" in joined and "--list" in joined:
            data = sys.stdin.buffer.read()
            if os.environ.get("MOCK_PG_RESTORE_FAIL") == "1" or not data.startswith(b"PGDMP"):
                print("pg_restore: error: input file does not appear to be a valid archive", file=sys.stderr)
                sys.exit(1)
            print(";\n; Archive created at 2026-12-01\n1; 0 0 ENCODING ENCODING UTF8\n2; 1234 0 TABLE public users")
            sys.exit(0)
        if "redis-cli" in joined and "ping" in joined:
            print("PONG")
            sys.exit(0)
        if "psql" in joined:
            if "SHOW server_version" in joined:
                print("16.4")
            elif "_prisma_migrations" in joined and "information_schema.tables" in joined:
                mcount = os.environ["MOCK_MIGRATION_COUNT"]
                print(f"{mcount}|0|42")
            elif "pg_stat_activity" in joined or "SELECT count(*)" in joined or "information_schema.tables" in joined:
                print("users=0")
            sys.exit(0)
        sys.exit(0)

sys.exit(0)
"""


def write_valid_prod_envs(prod_root: Path) -> None:
    env_dir = prod_root / "env"
    env_dir.mkdir(parents=True, exist_ok=True)
    (env_dir / "build.env").write_text(
        "\n".join(
            [
                "PROD_IMAGE_TAG=testtag",
                "PROD_DOMAIN=astrosushil.com",
                "PROD_ADMIN_DOMAIN=admin.astrosushil.com",
                "PROD_API_DOMAIN=api.astrosushil.com",
                "PROD_WEBSITE_API_URL=https://api.astrosushil.com/api/v1",
                "PROD_ADMIN_API_URL=https://api.astrosushil.com",
                "PROD_WEBSITE_PORT=28080",
                "PROD_ADMIN_PORT=28081",
                "PROD_API_PORT=28082",
            ]
        )
        + "\n",
        encoding="utf-8",
    )
    (env_dir / "postgres.env").write_text(
        "POSTGRES_USER=astro_user\nPOSTGRES_DB=astro_prod\nPOSTGRES_PASSWORD=strong_pg_pw_test_only_123\n",
        encoding="utf-8",
    )
    (env_dir / "api.env").write_text(
        "\n".join(
            [
                "NODE_ENV=production",
                "DATABASE_URL=postgresql://astro_user:pw@prod-postgres:5432/astro_prod",
                "JWT_SECRET=0123456789abcdef0123456789abcdef0123456789abcdef",
                "PUBLIC_API_URL=https://api.astrosushil.com",
                "CORS_ORIGIN=https://astrosushil.com,https://admin.astrosushil.com",
                "FRONTEND_URL=https://astrosushil.com",
                "ADMIN_URL=https://admin.astrosushil.com",
                "STORAGE_PROVIDER=s3",
                "AWS_STORAGE_BUCKET_NAME=astro-sushil",
                "AWS_S3_REGION_NAME=ap-south-1",
                "AWS_ACCESS_KEY_ID=AKIA_MOCK_KEY_ID",
                "AWS_SECRET_ACCESS_KEY=mock_aws_secret_value_not_real",
                "GEMINI_API_KEY=mock_gemini_key",
                "OPENROUTER_API_KEY=mock_openrouter_key",
                "OPENROUTER_MODEL=google/gemini-2.5-flash",
                "RAZORPAY_KEY_ID=rzp_live_mockid12345",
                "RAZORPAY_KEY_SECRET=mock_rzp_secret",
                "RAZORPAY_WEBHOOK_SECRET=mock_rzp_webhook",
                "INVOICE_SELLER_NAME=Astro Sushil",
                "INVOICE_SELLER_ADDRESS=India",
                "INVOICE_SELLER_GSTIN=09ABCDE1234F1Z5",
                "INVOICE_SELLER_STATE=Uttar Pradesh",
                "SMSLANE_API_KEY=mock_sms_key",
                "SMSLANE_CLIENT_ID=mock_sms_client",
                "SMSLANE_SENDER_ID=ASTROS",
                "WHATCHIMP_API_TOKEN=mock_wa_token",
                "WHATCHIMP_PHONE_NUMBER_ID=123456789",
                "WHATCHIMP_TEMPLATE_ID=tpl_1",
                "WHATSAPP_VERIFY_TOKEN=mock_wa_verify",
                "SMTP_HOST=smtp.example.test",
                "SMTP_USER=noreply@astrosushil.com",
                "SMTP_PASS=mock_smtp_pass",
                "SMTP_FROM=noreply@astrosushil.com",
                "ADMIN_EMAIL=admin@astrosushil.com",
                "ADMIN_PHONE=+919999999999",
                "FIREBASE_PROJECT_ID=mock-fb",
                "FIREBASE_CLIENT_EMAIL=fb@mock.iam.gserviceaccount.com",
                "FIREBASE_PRIVATE_KEY=mock-key",
            ]
        )
        + "\n",
        encoding="utf-8",
    )


def run_with_pty(cmd: list[str], env: dict[str, str], prompt_responses: list[tuple[str, str]]) -> tuple[int, str]:
    master_fd, slave_fd = pty.openpty()
    proc = subprocess.Popen(
        cmd,
        stdin=slave_fd,
        stdout=slave_fd,
        stderr=slave_fd,
        env=env,
        cwd=str(REPO_ROOT),
        preexec_fn=os.setsid,
        close_fds=True,
    )
    os.close(slave_fd)
    captured = bytearray()
    pending = list(prompt_responses)
    try:
        while True:
            r, _, _ = select.select([master_fd], [], [], 0.2)
            if r:
                try:
                    chunk = os.read(master_fd, 4096)
                except OSError:
                    chunk = b""
                if chunk:
                    captured.extend(chunk)
                    text = captured.decode("utf-8", errors="replace")
                    if pending and pending[0][0] in text:
                        _, reply = pending.pop(0)
                        os.write(master_fd, (reply + "\n").encode("utf-8"))
                elif proc.poll() is not None:
                    break
            elif proc.poll() is not None:
                # drain remaining
                while True:
                    r2, _, _ = select.select([master_fd], [], [], 0.05)
                    if not r2:
                        break
                    try:
                        c2 = os.read(master_fd, 4096)
                    except OSError:
                        break
                    if not c2:
                        break
                    captured.extend(c2)
                break
    finally:
        os.close(master_fd)
    return proc.wait(), captured.decode("utf-8", errors="replace")


class ProductionSafetyTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory(prefix=".tmp_safety_test_", dir=str(REPO_ROOT))
        self.addCleanup(self.tmp.cleanup)
        self.tmp_path = Path(self.tmp.name)
        self.prod_root = self.tmp_path / "prod_root"
        self.prod_root.mkdir(parents=True, exist_ok=True)
        write_valid_prod_envs(self.prod_root)

        self.bin_dir = self.tmp_path / "bin"
        self.bin_dir.mkdir()
        docker_bin = self.bin_dir / "docker"
        docker_bin.write_text(FAKE_DOCKER, encoding="utf-8")
        docker_bin.chmod(docker_bin.stat().st_mode | stat.S_IXUSR)

        self.docker_log = self.tmp_path / "docker.log"
        self.docker_state = self.tmp_path / "docker_state"
        self.docker_state.mkdir()

        self.caddyfile = self.tmp_path / "Caddyfile"
        self.caddyfile.write_text(
            "astrosushil.com {\n  reverse_proxy astrosushil-staging-backend:3000\n}\n",
            encoding="utf-8",
        )
        self.backend_env = self.tmp_path / "backend.env"
        self.backend_env.write_text(
            "MONGODB_URL=mongodb+srv://u:p@cluster0.2xs6or9.mongodb.net/astro\nREDIS_HOST=redis\nREDIS_PORT=6379\n",
            encoding="utf-8",
        )

        migration_sqls = list((REPO_ROOT / "apps/api/prisma/migrations").glob("*/migration.sql"))
        self.env = os.environ.copy()
        self.env.update(
            {
                "PATH": f"{self.bin_dir}:{self.env['PATH']}",
                "PROD_ROOT": str(self.prod_root),
                "MOCK_DOCKER_LOG": str(self.docker_log),
                "MOCK_DOCKER_STATE": str(self.docker_state),
                "MOCK_DOCKER_ROOT": str(self.tmp_path),
                "MOCK_CADDYFILE": str(self.caddyfile),
                "MOCK_BACKEND_ENV": str(self.backend_env),
                "MOCK_MIGRATION_COUNT": str(len(migration_sqls)),
                "MOCK_LEGACY_WRITERS": '["astrosushil-staging-backend", "astrosushil-staging-backend-before-update"]',
                "NO_COLOR": "1",
            }
        )

    def tearDown(self) -> None:
        pass

    def _docker_calls(self) -> list[list[str]]:
        if not self.docker_log.exists():
            return []
        return [json.loads(line) for line in self.docker_log.read_text(encoding="utf-8").splitlines() if line.strip()]

    def test_prepare_builds_and_migrates_infra_only_without_apps_caddy_or_freeze(self) -> None:
        caddy_before = self.caddyfile.read_text(encoding="utf-8")
        proc = subprocess.run(
            ["bash", str(DEPLOY_SH), "--prepare"],
            env=self.env,
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            check=False,
        )
        combined = proc.stdout + "\n" + proc.stderr
        self.assertEqual(proc.returncode, 0, f"--prepare failed:\n{combined}")

        calls = self._docker_calls()
        joined_calls = [" ".join(c) for c in calls]

        self.assertTrue(any("build prod-api prod-admin prod-website" in jc for jc in joined_calls))
        self.assertTrue(any("up -d prod-postgres prod-redis" in jc for jc in joined_calls))
        self.assertTrue(any("prisma migrate deploy" in jc for jc in joined_calls))
        self.assertTrue(any("prisma migrate status" in jc for jc in joined_calls))
        self.assertTrue(any("redis-cli ping" in jc for jc in joined_calls))

        # Must NEVER start app containers, touch Caddy, inspect/stop writers, or run Mongo migration
        for forbidden in ("up -d prod-api", "up -d prod-worker", "up -d prod-admin", "up -d prod-website", "network connect", "caddy reload", "dump-mongo-readonly", "migrate-from-mongo"):
            self.assertFalse(any(forbidden in jc for jc in joined_calls), f"Unexpected call matching '{forbidden}': {joined_calls}")
        self.assertFalse(any(c and c[0] in ("stop", "top") for c in calls), f"Unexpected docker stop/top in --prepare: {calls}")
        self.assertEqual(self.caddyfile.read_text(encoding="utf-8"), caddy_before)

        self.assertIn("Production Preparation Summary (--prepare)", combined)
        self.assertIn("Application Services    : NOT started", combined)
        self.assertIn("Public Caddy Routing    : UNTOUCHED", combined)
        self.assertIn("Legacy MongoDB Writers  : UNTOUCHED", combined)
        self.assertIn("MongoDB Data Migration  : NOT run", combined)

    def test_backup_postgres_verifies_pg_restore_list_and_sha256_and_preserves_older_dumps(self) -> None:
        bk_dir = self.prod_root / "backups" / "postgres"
        bk_dir.mkdir(parents=True, exist_ok=True)
        # Seed 20 old backups to prove default/initial migration NEVER deletes older backups
        old_files = []
        for idx in range(20):
            p = bk_dir / f"astro_prod_astro_prod_old_{idx:02d}.dump"
            p.write_bytes(b"PGDMP_OLD")
            old_files.append(p)

        proc = subprocess.run(
            ["bash", str(BACKUP_SH), "--label", "pre-migration"],
            env=self.env,
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            check=False,
        )
        out = proc.stdout + proc.stderr
        self.assertEqual(proc.returncode, 0, f"backup failed:\n{out}")

        joined_calls = [" ".join(c) for c in self._docker_calls()]
        self.assertTrue(any("pg_dump" in jc for jc in joined_calls))
        self.assertTrue(any("pg_restore --list" in jc for jc in joined_calls))

        dumps = sorted(bk_dir.glob("astro_prod_astro_prod_pre-migration_*.dump"))
        self.assertEqual(len(dumps), 1)
        dump = dumps[0]
        sum_file = Path(f"{dump}.sha256")
        meta_file = Path(f"{dump}.meta")
        self.assertTrue(sum_file.is_file())
        self.assertTrue(meta_file.is_file())

        expected_sha = hashlib.sha256(dump.read_bytes()).hexdigest()
        self.assertEqual(sum_file.read_text(encoding="utf-8").split()[0], expected_sha)
        meta_text = meta_file.read_text(encoding="utf-8")
        self.assertIn("sha256_verified=true", meta_text)
        self.assertIn("pg_restore_list_verified=true", meta_text)

        # All 20 seeded backups must remain intact when --keep was not passed
        for old in old_files:
            self.assertTrue(old.exists(), f"Unexpectedly pruned old backup {old}")

        # Explicit --keep 5 prunes older backups down to 5 total dumps
        proc2 = subprocess.run(
            ["bash", str(BACKUP_SH), "--label", "nightly", "--keep", "5"],
            env=self.env,
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc2.returncode, 0, proc2.stdout + proc2.stderr)
        self.assertEqual(len(list(bk_dir.glob("astro_prod_*.dump"))), 5)

    def test_backup_postgres_rejects_empty_corrupt_and_bad_checksum_dumps(self) -> None:
        bk_dir = self.prod_root / "backups" / "postgres"
        for mode_env in ({"MOCK_PG_DUMP_MODE": "empty"}, {"MOCK_PG_RESTORE_FAIL": "1"}):
            env = dict(self.env, **mode_env)
            proc = subprocess.run(
                ["bash", str(BACKUP_SH), "--label", "broken"],
                env=env,
                cwd=str(REPO_ROOT),
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertNotEqual(proc.returncode, 0, f"Expected failure for {mode_env}")
            leftovers = list(bk_dir.glob("*broken*")) if bk_dir.exists() else []
            self.assertEqual(leftovers, [], f"Corrupt backup leftovers not cleaned up: {leftovers}")

        # Verify failed sha256sum -c aborts and removes dump artifacts
        fake_sha = self.bin_dir / "sha256sum"
        fake_sha.write_text(
            "#!/usr/bin/env bash\nif [[ \"${1:-}\" == \"-c\" ]]; then exit 1; fi\nexec /usr/bin/sha256sum \"$@\"\n",
            encoding="utf-8",
        )
        fake_sha.chmod(fake_sha.stat().st_mode | stat.S_IXUSR)
        try:
            proc_sha = subprocess.run(
                ["bash", str(BACKUP_SH), "--label", "badsha"],
                env=self.env,
                cwd=str(REPO_ROOT),
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertNotEqual(proc_sha.returncode, 0, "Expected failure when sha256sum -c fails")
            leftovers = list(bk_dir.glob("*badsha*")) if bk_dir.exists() else []
            self.assertEqual(leftovers, [], f"Bad-checksum leftovers not cleaned up: {leftovers}")
        finally:
            fake_sha.unlink(missing_ok=True)

    def test_migrate_records_writers_before_stop_on_partial_failure(self) -> None:
        env = dict(
            self.env,
            MOCK_STOP_FAIL_ON="astrosushil-staging-backend-before-update",
            MONGODB_URL="mongodb+srv://ro:pw@cluster0.2xs6or9.mongodb.net/astro",
        )
        rc, out = run_with_pty(
            ["bash", str(MIGRATE_SH)],
            env,
            [("FREEZE LEGACY MONGO WRITERS", "FREEZE LEGACY MONGO WRITERS")],
        )
        self.assertNotEqual(rc, 0, "Expected abort on partial docker stop failure")
        frozen_list = self.prod_root / "rollback" / "frozen-legacy-containers.list"
        self.assertTrue(frozen_list.is_file(), f"Missing frozen list:\n{out}")
        lines = [x.strip() for x in frozen_list.read_text(encoding="utf-8").splitlines() if x.strip()]
        self.assertEqual(
            lines,
            ["astrosushil-staging-backend", "astrosushil-staging-backend-before-update"],
        )
        # Never proceeded to Mongo dump
        self.assertFalse(any("dump-mongo-readonly" in " ".join(c) for c in self._docker_calls()))

    def test_failed_migration_never_marks_state_completed(self) -> None:
        env = dict(
            self.env,
            MOCK_LEGACY_WRITERS="[]",
            MOCK_FAIL_RECONCILE="1",
            MONGODB_URL="mongodb+srv://ro:pw@cluster0.2xs6or9.mongodb.net/astro",
        )
        rc, out = run_with_pty(
            ["bash", str(MIGRATE_SH)],
            env,
            [("MIGRATE PRODUCTION FROM MONGO", "MIGRATE PRODUCTION FROM MONGO")],
        )
        self.assertNotEqual(rc, 0, f"Expected failure when reconciliation fails:\n{out}")
        state_file = self.prod_root / "data" / "migration-state.env"
        self.assertTrue(state_file.is_file(), f"Missing migration state file:\n{out}")
        state_text = state_file.read_text(encoding="utf-8")
        self.assertIn("MIGRATION_STATUS=FAILED", state_text)
        self.assertNotIn("MIGRATION_STATUS=COMPLETED", state_text)


if __name__ == "__main__":
    unittest.main(verbosity=2)
