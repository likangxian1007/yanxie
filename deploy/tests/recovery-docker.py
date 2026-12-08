#!/usr/bin/env python3
"""Docker CLI fixture for test-recovery.sh. It cannot access a real Docker engine."""

import argparse
import json
import os
from pathlib import Path
import re
import shlex
import sys


DB_ID = "d111"
APP_ID = "a111"
KERNEL_ID = "b111"
NOTEBOOK_VOLUME = "srh-nb-prj_fixture"
SERVICES = {
    DB_ID: ("db", "postgres:16-alpine", "srh-db-1"),
    APP_ID: ("app", "srh-app:latest", "srh-app-1"),
    KERNEL_ID: ("kernel", "srh-kernel-general:latest", "srh-kernel-prj_fixture"),
}
ROOT = Path(os.environ["DOCKER_FIXTURE_ROOT"])
VOLUMES = ROOT / "volumes"
DATABASE = os.environ["DOCKER_FIXTURE_DATABASE"]
STORAGE = os.environ["DOCKER_FIXTURE_STORAGE"]
MOUNTS = {DB_ID: DATABASE, APP_ID: STORAGE, KERNEL_ID: NOTEBOOK_VOLUME}


def state(identifier):
    return ROOT / f"{identifier}.state"


def running(identifier):
    return state(identifier).is_file() and state(identifier).read_text() == "true"


def compose_config():
    return {
        "services": {
            "db": {
                "environment": {"POSTGRES_USER": "srh", "POSTGRES_DB": "srh"},
                "volumes": [{
                    "type": "volume", "source": "db_disk", "target": "/var/lib/postgresql/data"
                }],
            },
            "app": {
                "environment": {
                    "DATABASE_URL": "postgres://srh@db:5432/srh",
                    "STORAGE_DIR": "/data/storage",
                    "CREDENTIAL_KEYRING_DIR": "/data/credentials",
                    "YANXIE_SECURITY": "standard",
                },
                "volumes": [
                    {"type": "volume", "source": "file_disk", "target": "/data/storage"},
                    {"type": "volume", "source": "keys", "target": "/data/credentials"},
                ],
            },
        },
        "volumes": {
            "db_disk": {
                "external": True,
                "name": os.environ.get("DOCKER_FIXTURE_CONFIG_DATABASE", DATABASE),
            },
            "file_disk": {"external": True, "name": STORAGE},
            "keys": {"name": os.environ.get("DOCKER_FIXTURE_CONFIG_KEYS", "srh_credentials")},
        },
    }


def ps(args):
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("-a", action="store_true")
    parser.add_argument("-q", action="store_true")
    parser.add_argument("--no-trunc", action="store_true")
    parser.add_argument("--filter", action="append", default=[])
    parser.add_argument("--format", default="")
    options = parser.parse_args(args)
    for identifier, (service, image, name) in SERVICES.items():
        if not state(identifier).is_file() or not (options.a or running(identifier)):
            continue
        labels = {
            "label=com.docker.compose.project": "srh",
            "label=com.docker.compose.service": service,
            "volume": MOUNTS[identifier],
        }
        if any(labels[key] != value for key, value in (entry.rsplit("=", 1) for entry in options.filter)):
            continue
        if ".Image" in options.format:
            print(image, "srh" if identifier != KERNEL_ID else "")
        elif options.format:
            print(identifier, name, service)
        else:
            print(identifier)


def inspect(args):
    template = args[args.index("--format") + 1]
    if template == "{{json .Config.Env}}":
        # Legacy app: no protection profile or explicit credential keyring yet.
        print(json.dumps(["DATABASE_URL=postgres://srh@db:5432/srh", "STORAGE_DIR=/data/storage"]))
        print(json.dumps(["POSTGRES_USER=srh", "POSTGRES_DB=srh"]))
    elif ".HostConfig.PortBindings" in template:
        print("0")
    elif template == "{{.Image}}":
        print("postgres:16-alpine")
    elif ".Mounts" in template:
        print(MOUNTS[args[-1]])
    elif ".State.Running" in template:
        print(str(running(args[-1])).lower())
    else:
        raise ValueError("unexpected inspect template")


def volume(args):
    action, *options = args
    if action == "ls":
        filters = [options[i + 1] for i, arg in enumerate(options[:-1]) if arg == "--filter"]
        for item in sorted(VOLUMES.iterdir()):
            if any(f.startswith("name=") and not re.search(f[5:], item.name) for f in filters):
                continue
            if any(f.startswith("label=") and item.name != "srh_storage" for f in filters):
                continue
            print(item.name)
    elif action == "inspect":
        sys.exit(not (VOLUMES / options[-1]).is_dir())
    elif action == "create":
        (VOLUMES / options[-1]).mkdir(exist_ok=True)
        print(options[-1])
    else:
        raise ValueError("unexpected volume subcommand")


def run(args):
    mount = args[args.index("--mount") + 1]
    name = next(option.split("=", 1)[1] for option in mount.split(",") if option.startswith("src="))
    path = VOLUMES / name
    entrypoint = args[args.index("--entrypoint") + 1]
    if entrypoint == "/bin/sh":
        script = args[-1].replace("/snapshot", shlex.quote(str(path))).replace("exec tar", "exec busybox tar")
        os.execvp("sh", ["sh", "-ec", script])
    if entrypoint == "/bin/tar":
        os.execvp("busybox", ["busybox", "tar", "-C", str(path), "-xzpf", "-"])
    raise ValueError("unexpected fixture entrypoint")


def main():
    command, *args = sys.argv[1:]
    if command == "compose" and args[:1] == ["config"]:
        print(json.dumps(compose_config()))
    elif command == "ps":
        ps(args)
    elif command == "inspect":
        inspect(args)
    elif command == "volume":
        volume(args)
    elif command in {"start", "stop"}:
        if args[:1] == ["-t"]:
            args = args[2:]
        for identifier in args:
            state(identifier).write_text(str(command == "start").lower())
    elif command == "exec":
        if args[:1] == ["-i"]:
            args.pop(0)
        assert args.pop(0) == DB_ID
        os.environ.update(POSTGRES_DB="srh", POSTGRES_USER="srh")
        if "show data_directory" in args[2]:
            # PostgreSQL runs on a private Unix socket, so its host data path
            # differs from the in-container path checked by production code.
            os.execvp("pg_isready", ["pg_isready", "-q", "-U", "srh", "-d", "srh"])
        os.execvp(args[0], args)
    elif command == "run":
        run(args)
    else:
        raise ValueError(f"unexpected fixture Docker command: {command}")


if __name__ == "__main__":
    main()
