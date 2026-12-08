"""Write or verify private recovery-point metadata without saving it as plaintext."""

import hashlib
import json
import os
from pathlib import Path
import re
import sys


def digest(path):
    with path.open("rb") as stream:
        total = hashlib.sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            total.update(chunk)
        return total.hexdigest()


def components(volumes):
    if not isinstance(volumes, list) or len(volumes) != len(set(volumes)) or any(
        not re.fullmatch(r"srh-nb-[a-z0-9][a-z0-9._-]*", volume) for volume in volumes
    ):
        raise ValueError("invalid notebook volume names")
    return ["database.age", "files.age"] + [
        f"notebook-{number:06d}.age" for number in range(len(volumes))
    ]


def sync_directory(path):
    if os.name == "posix":
        fd = os.open(path, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def main():
    action, directory, *volumes = sys.argv[1:]
    directory = Path(directory)
    if action == "publish":
        target = Path(volumes[0])
        if target.exists():
            raise ValueError("recovery point already exists")
        for child in directory.iterdir():
            with child.open("r+b") as stream:
                os.fsync(stream.fileno())
        sync_directory(directory)
        directory.rename(target)
        sync_directory(target.parent)
        return
    if action == "write":
        metadata = {
            "version": 1,
            "notebookVolumes": volumes,
            "components": {part: digest(directory / part) for part in components(volumes)},
        }
        json.dump(metadata, sys.stdout)
        return

    if action != "verify":
        raise ValueError("invalid recovery point operation")
    metadata = json.load(sys.stdin)
    volumes = metadata["notebookVolumes"]
    files = components(volumes)
    if metadata["version"] != 1 or set(files) != set(metadata["components"]):
        raise ValueError("invalid recovery point")
    if set(files + ["manifest.age"]) != {path.name for path in directory.iterdir()}:
        raise ValueError("incomplete recovery point")
    for part in files + ["manifest.age"]:
        if not (directory / part).is_file() or (directory / part).is_symlink():
            raise ValueError("non-regular recovery point member")
    for part in files:
        if metadata["components"][part] != digest(directory / part):
            raise ValueError("invalid recovery point checksum")
    print("\n".join(volumes), end="")


if __name__ == "__main__":
    try:
        main()
    except (KeyError, ValueError, TypeError, OSError):
        sys.exit("恢复点清单或密文校验失败")
