"""Create a throwaway local PostgreSQL container holding a copy of the production database.

    python3 database/dev/prod_copy.py                      # fresh pg_dump of production
    python3 database/dev/prod_copy.py --from-dump FILE     # restore an existing archive instead
    python3 database/dev/prod_copy.py --replace            # remove an existing copy first

The copy runs in its own container (`sedaia-prod-copy`, 127.0.0.1:5433) so it never touches the
`database:dev-*` container on 5432. Production is only read: pg_dump runs inside a
`postgres:18-alpine` container using DATABASE_URL_UNPOOLED from `.env/neondb`, and the
connection string is passed by environment variable name only, so it never appears in a
process list. Archives must be `pg_dump --format=custom`, like sedaia-backup's R2 archives.
"""

import argparse
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = ROOT / ".env" / "neondb"
IMAGE = "postgres:18-alpine"  # Matches the production Neon major version.
CONTAINER = "sedaia-prod-copy"
PORT = 5433
USER, PASSWORD, DATABASE = "sedaia", "sedaia_dev", "sedaia"  # Local-only credential.


def fail(message: str) -> None:
    sys.exit(f"prod_copy: {message}")


def docker(*args: str, check: bool = True, **kwargs) -> subprocess.CompletedProcess:
    return subprocess.run(["docker", *args], check=check, **kwargs)


def read_env_value(path: Path, key: str) -> str:
    if not path.is_file():
        fail(f"{path} not found")
    for line in path.read_text().splitlines():
        name, sep, value = line.partition("=")
        if sep and name.strip() == key:
            return value.strip().strip("'\"")
    fail(f"{key} is not set in {path}")


def container_exists() -> bool:
    result = docker("container", "inspect", CONTAINER, check=False, capture_output=True)
    return result.returncode == 0


def start_container(replace: bool) -> None:
    if container_exists():
        if not replace:
            fail(f"container {CONTAINER} already exists; pass --replace to rebuild it")
        print(f"Removing the existing {CONTAINER} container")
        docker("rm", "--force", "--volumes", CONTAINER, capture_output=True)
    print(f"Starting {CONTAINER} on 127.0.0.1:{PORT}")
    docker(
        "run", "--detach", "--name", CONTAINER,
        "--env", f"POSTGRES_USER={USER}",
        "--env", f"POSTGRES_PASSWORD={PASSWORD}",
        "--env", f"POSTGRES_DB={DATABASE}",
        "--publish", f"127.0.0.1:{PORT}:5432",
        IMAGE,
        capture_output=True,
    )
    # The entrypoint restarts the server once after initialising, so wait for a real query.
    for _ in range(60):
        ready = docker(
            "exec", CONTAINER, "psql", "-U", USER, "-d", DATABASE, "-c", "SELECT 1",
            check=False, capture_output=True,
        )
        if ready.returncode == 0:
            return
        time.sleep(1)
    fail(f"{CONTAINER} did not become ready; see `docker logs {CONTAINER}`")


def restore_command() -> list[str]:
    # --no-owner/--no-privileges drop Neon's roles and grants, which don't exist locally.
    return [
        "docker", "exec", "-i", CONTAINER,
        "pg_restore", "--no-owner", "--no-privileges", "--exit-on-error",
        "-U", USER, "-d", DATABASE,
    ]


def restore_from_file(dump: Path) -> None:
    print(f"Restoring {dump}")
    with dump.open("rb") as source:
        subprocess.run(restore_command(), stdin=source, check=True)


def restore_from_production() -> None:
    env = {**os.environ, "DATABASE_URL_UNPOOLED": read_env_value(ENV_FILE, "DATABASE_URL_UNPOOLED")}
    print("Dumping production (read-only) and restoring it")
    dump = subprocess.Popen(
        [
            "docker", "run", "--rm", "--env", "DATABASE_URL_UNPOOLED", IMAGE,
            "sh", "-c", 'exec pg_dump --dbname="$DATABASE_URL_UNPOOLED" --format=custom --no-password',
        ],
        stdout=subprocess.PIPE,
        env=env,
    )
    restore = subprocess.Popen(restore_command(), stdin=dump.stdout)
    dump.stdout.close()  # Let pg_dump see a broken pipe if pg_restore exits early.
    restore_code, dump_code = restore.wait(), dump.wait()
    if dump_code or restore_code:
        fail(f"pg_dump exited {dump_code}, pg_restore exited {restore_code}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--from-dump", type=Path, metavar="FILE", help="restore this custom-format archive")
    parser.add_argument("--replace", action="store_true", help=f"remove an existing {CONTAINER} first")
    args = parser.parse_args()

    if not shutil.which("docker"):
        fail("docker is not on PATH")
    if docker("info", check=False, capture_output=True).returncode != 0:
        fail("Docker is not running")
    if args.from_dump and not args.from_dump.is_file():
        fail(f"{args.from_dump} not found")

    start_container(args.replace)
    try:
        if args.from_dump:
            restore_from_file(args.from_dump)
        else:
            restore_from_production()
    except (subprocess.CalledProcessError, SystemExit):
        print(f"Restore failed; {CONTAINER} is left running for inspection (remove it with --replace)")
        raise

    url = f"postgresql://{USER}:{PASSWORD}@127.0.0.1:{PORT}/{DATABASE}"
    print(f"\nReady: {url}")
    print(f"  Migrations: DATABASE_URL={url} node database/migrate.mjs check")
    print(f"  wrangler dev: set CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE={url}")
    print(f"  Remove it:  docker rm --force --volumes {CONTAINER}")


if __name__ == "__main__":
    main()
