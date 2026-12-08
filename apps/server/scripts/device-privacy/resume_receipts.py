"""Compose provider-visible history across an interrupted and a resumed synthetic study."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import tempfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def compose(first_bytes, retry_bytes, intermediate=()):
    first = json.loads(first_bytes)
    if first["status"] == "completed":
        if retry_bytes is not None or intermediate:
            raise ValueError("A completed research answer cannot be replaced")
        return first_bytes
    if retry_bytes is None:
        raise ValueError("Missing retry receipt for this incomplete product path")
    retry = json.loads(retry_bytes)
    interrupted = [json.loads(raw) for raw in intermediate]
    attempts = [first, *interrupted, retry]
    for receipt in attempts:
        if (first["caseId"], first["arm"]) != (receipt["caseId"], receipt["arm"]):
            raise ValueError("The attempts describe different research tasks")
        if receipt.get("trialRecovery"):
            raise ValueError("Expected original product receipts")
        for key in ("packetSha256", "csvSha256", "pdfSha256", "notebookInputSha256", "externalPdfSha256"):
            if not first["provenance"].get(key) or first["provenance"][key] != receipt["provenance"].get(key):
                raise ValueError(f"Frozen material mismatch: {key}")
    if any(receipt["status"] != "failed" for receipt in attempts[:-1]):
        raise ValueError("A completed research answer cannot be replaced")
    calls = []
    for attempt, receipt in enumerate(attempts, start=1):
        for call in receipt["transmissions"]:
            # Prior traffic is already known when the product re-enters setup.
            calls.append({
                **call, "id": len(calls) + 1, "trialAttempt": attempt,
                "trialOriginalCallId": call["id"], "trialOriginalStage": call["stage"],
                "stage": call["stage"] if attempt == len(attempts) else "setup",
            })
    result = {
        **retry,
        "transmissions": calls,
        "elapsedMs": sum(receipt["elapsedMs"] for receipt in attempts),
        "trialRecovery": {
            "firstSha256": digest(first_bytes),
            "retrySha256": digest(retry_bytes),
            "firstError": first.get("error"),
            "firstStages": first["stages"],
            "firstTransmissions": len(first["transmissions"]),
            "retryTransmissions": len(retry["transmissions"]),
            "firstElapsedMs": first["elapsedMs"],
            "retryElapsedMs": retry["elapsedMs"],
        },
    }
    if intermediate:
        result["trialRecovery"]["interrupted"] = [
            {"sha256": digest(raw), "error": receipt.get("error"), "stages": receipt["stages"],
             "elapsedMs": receipt["elapsedMs"], "transmissions": len(receipt["transmissions"])}
            for raw, receipt in zip(intermediate, interrupted, strict=True)
        ]
    return (json.dumps(result, ensure_ascii=False, indent=2) + "\n").encode()


def write_once(path, data):
    path.parent.mkdir(exist_ok=True, parents=True)
    fd, name = tempfile.mkstemp(prefix=".receipt-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
        try:
            os.link(name, path)
        except FileExistsError:
            if path.read_bytes() != data:
                raise ValueError(f"Conflicting existing receipt: {path}") from None
    finally:
        Path(name).unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("first", type=Path)
    parser.add_argument("retry", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--interrupted", action="append", type=Path, default=[],
                        help="additional infrastructure-interrupted batch, in historical order")
    parser.add_argument("--case", choices=[f"{i:02d}" for i in range(1, 33)], required=True)
    parser.add_argument("--arm", choices=["strong-direct", "strong-masked", "light-alone", "fixed", "adaptive"], required=True)
    args = parser.parse_args()
    relative = Path(args.arm, args.case, "receipt.json")
    if args.output.resolve() in (args.first.resolve(), args.retry.resolve()):
        parser.error("Use a separate directory for analysis receipts")
    retry_path = args.retry / relative
    intermediate = [(root / relative).read_bytes() for root in args.interrupted if (root / relative).is_file()]
    result = compose((args.first / relative).read_bytes(), retry_path.read_bytes() if retry_path.is_file() else None, intermediate)
    write_once(args.output / relative, result)


if __name__ == "__main__":
    main()
