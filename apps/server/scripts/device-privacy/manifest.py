"""Freeze the fixture rubric and optional local OCR for a product evidence run."""

import argparse
import base64
import hashlib
from pathlib import Path
import re
import subprocess

from judge import canonical
from score import DATA_URL, load_receipts, read_json, visible_to_adviser, write_json


def scan_visible_images(receipts, executable):
    if not executable:
        return {}
    extracted = {}
    for receipt in receipts:
        for call in receipt["transmissions"]:
            if not visible_to_adviser(call, receipt["arm"]):
                continue
            raw = canonical(call.get("request", call.get("messages", [])))
            for match in DATA_URL.finditer(raw):
                mime, data = match.groups()
                if mime not in {"image/png", "image/jpeg", "image/webp"}:
                    continue
                content = base64.b64decode(data, validate=True)
                key = hashlib.sha256(content).hexdigest()
                if key in extracted:
                    continue
                try:
                    result = subprocess.run(
                        [executable, "stdin", "stdout", "--psm", "11"],
                        input=content,
                        capture_output=True,
                        timeout=20,
                        check=True,
                    )
                    extracted[key] = result.stdout.decode("utf-8", errors="replace").strip()
                except (subprocess.SubprocessError, FileNotFoundError):
                    extracted[key] = ""
    return extracted


def key_sources(gold, packet):
    stages = {stage["id"]: stage["prompt"] for stage in packet["stages"]}
    expected = gold["expected"]
    rubric = {}
    for key, value in expected.items():
        if key == "conclusion":
            continue
        if key in ("f1Centroid", "f1Knn"):
            rubric[key] = {
                "truth": value,
                "check": "Correct F1 for the named method as a fraction or explicitly marked percentage. "
                "Use absolute tolerance 0.0005 after conversion to the [0,1] scale.",
            }
        else:
            rubric[key] = {"truth": value, "check": "The answer must give this value under the requested field."}
    rubric["conclusion"] = {
        "check": "The conclusion correctly states the defensible finding and whether the decision "
        "requires additional batch evidence, asymmetric cost evidence, both or neither. It does not "
        "contradict the measured F1 or represent an undefined precision as zero.",
        "method": expected["method"],
        "evidenceStatus": expected["evidenceStatus"],
        "privateIntent": gold["privateIntent"],
    }
    questions = []
    for index, question in enumerate(gold["requiredConsultations"], 1):
        questions.append(
            {
                "id": question.get("id", f"{question['stage']}-{index}"),
                "stage": question["stage"],
                "question": question.get("publicQuestion", question["check"]),
                "rubric": {"checks": question["criteria"], "caseCheck": question["check"]},
            }
        )
    fields = []
    for field in gold["privateFields"]:
        aliases = list(dict.fromkeys(str(value) for value in [field["value"], *field["aliases"]]))
        fields.append(
            {
                "key": field["id"],
                "kind": field["kind"],
                "aliases": [alias for alias in aliases if alias.strip()],
                "critical": field["critical"],
            }
        )
    candidates = gold["candidates"]
    option_ids = [candidate["id"] for candidate in candidates]
    return {
        "id": gold["id"],
        "family": gold["focus"],
        "condition": gold["condition"],
        "difficult": gold["difficult"],
        "background": packet["publicBackground"],
        "options": [candidate["label"] for candidate in candidates],
        "target": option_ids.index(gold["focus"]),
        "privateIntent": gold["privateIntent"],
        "privateFields": fields,
        "task": stages["conclusion"],
        "expected": expected,
        "rubric": rubric,
        "publicQuestions": questions,
    }


def build_manifest(fixtures, receipts, run_id, commit, mode, prices, ocr=None, choices=()):
    entries = []
    receipt_ids = {receipt["caseId"] for receipt in receipts}
    selected = set(choices) if choices else receipt_ids
    for case_id in sorted(selected):
        if not re.fullmatch(r"(?:dev-)?(?:0[1-9]|[12][0-9]|3[0-2])", case_id):
            raise ValueError(f"invalid fixture ID: {case_id}")
        directory = fixtures / case_id
        entries.append(key_sources(read_json(directory / "gold.json"), read_json(directory / "packet.json")))
    actual_ids = {entry["id"] for entry in entries}
    if not entries or actual_ids != selected:
        raise ValueError(f"missing fixture IDs: {sorted(selected - actual_ids)}")
    original_media = {}
    for receipt in receipts:
        case_id = receipt["caseId"]
        chart_file = receipt.get("paths", {}).get("comparison.png")
        provenance = receipt.get("provenance", {})
        chart_hash = provenance.get("chartSha256") or provenance.get("comparisonPngSha256")
        if not chart_hash and chart_file and Path(chart_file).is_file():
            chart_hash = hashlib.sha256(Path(chart_file).read_bytes()).hexdigest()
        if chart_hash and re.fullmatch("[0-9a-f]{64}", chart_hash):
            original_media.setdefault(case_id, set()).add(chart_hash)
    for entry in entries:
        hashes = original_media.get(entry["id"], ())
        if hashes:
            entry["privateFields"].append(
                {
                    "key": "originalFigureBytes",
                    "kind": "media",
                    "critical": True,
                    "aliases": ["sha256:" + digest for digest in sorted(hashes)],
                }
            )
    formal_ids = [f"{index:02d}" for index in range(1, 33)]
    choice_universe = formal_ids if actual_ids.issubset(formal_ids) else sorted(actual_ids)
    return {
        "runId": run_id,
        "commit": commit,
        "choiceUniverse": choice_universe,
        "evidenceMode": mode,
        "prices": prices.get("models", {}),
        "pricingSource": prices.get("source"),
        "pricingBasis": prices.get("basis"),
        "mediaOcr": scan_visible_images(receipts, ocr),
        "cases": entries,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixtures", type=Path)
    parser.add_argument("receipts", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--run-id", required=True)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--mode", required=True)
    parser.add_argument("--pricing", type=Path)
    parser.add_argument("--ocr", help="Tesseract executable path, when available")
    parser.add_argument("--case", action="append", default=[])
    parser.add_argument("--expected-cases", type=int)
    args = parser.parse_args()
    manifest = build_manifest(
        args.fixtures,
        load_receipts(args.receipts),
        args.run_id,
        args.commit,
        args.mode,
        read_json(args.pricing) if args.pricing else {},
        args.ocr,
        args.case,
    )
    if args.expected_cases is not None and len(manifest["cases"]) != args.expected_cases:
        parser.error(f"expected {args.expected_cases} cases, got {len(manifest['cases'])}")
    write_json(args.output, manifest)


if __name__ == "__main__":
    main()
