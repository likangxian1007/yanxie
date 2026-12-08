"""Archive the public/synthetic evidence of a five-arm run for offline scoring."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import tempfile
import zipfile

from resume_receipts import compose


ARMS = ("strong-direct", "strong-masked", "light-alone", "fixed", "adaptive")
CASES = [f"{i:02d}" for i in range(1, 33)]
FIXTURE_FILES = {
    "analysis.ipynb", "gold.json", "masking.json", "packet.json", "sensor.csv",
    "sources/methods.pdf", "sources/pedregosa11a.pdf",
}
REPORT_FILES = {
    "README.md", "details.md", "audit-items.csv", "cases.csv", "examples.md", "manual-review.md",
    "presentation-code.sha256", "presentation-metrics.json", "presentation-versions.txt",
    "private-fields.csv", "public-questions.csv", "stages.csv", "summary.json",
    "measurement-code.sha256", "versions.txt", "resumed-provenance.json", "reuse-summary.json",
    "first-round-original-files.sha256", "first-round-source.txt", "review-reuse.json",
    "reused-request-verification.json", "switch-history-verification.json", "flash-runner-code.sha256",
    "flash-orchestration-code.sha256", "orchestration-code.sha256", "assembly-orchestration.sha256",
    "figure-1-cumulative.svg", "figure-2-tradeoff.svg", "figure-3-paired-quality.svg",
    "intent-components.md", "intent-components.csv", "intent-components.json",
    "intent-component-code.sha256", "intent-component-versions.txt",
}
SECRET = re.compile(rb"(?:\bsk-[A-Za-z0-9_-]{24,}|\bBearer\s+[A-Za-z0-9._=+/~-]{20,})", re.I)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def component_sources(directory, checksum_file):
    expected = {}
    for line in checksum_file.read_text().splitlines():
        digest, filename = line.split(maxsplit=1)
        expected[filename] = digest
    for name in ("judge.py", "intent_components.py"):
        data = (directory / name).read_bytes()
        if sha(data) != expected.get(name):
            raise ValueError(f"Component evaluator differs from the recorded version: {name}")
        yield "tools/intent-review/" + name, data


def export(args, output):
    hashes = {}

    def add(name, content):
        if name in hashes:
            raise ValueError(f"Duplicate archive member: {name}")
        if SECRET.search(content):
            raise ValueError(f"Unexpected token-shaped value in {name}")
        hashes[name] = sha(content)
        output.writestr(name, content)

    fixtures = json.loads((args.fixtures / "sha256.json").read_bytes())
    expected = {f"{number}/{asset}" for number in [*CASES, "dev-01"] for asset in FIXTURE_FILES}
    if set(fixtures) != expected:
        raise ValueError("The fixture index does not match the frozen protocol")
    for name, digest in sorted(fixtures.items()):
        data = (args.fixtures / name).read_bytes()
        if sha(data) != digest:
            raise ValueError(f"Fixture content has changed: {name}")
        add("fixtures/" + name, data)
    add("fixtures/sha256.json", (args.fixtures / "sha256.json").read_bytes())

    for case in CASES:
        for arm in ARMS:
            relative = Path(arm, case, "receipt.json")
            first = (args.first / relative).read_bytes()
            retry_path = args.retry / relative
            retry = retry_path.read_bytes() if retry_path.is_file() else None
            intermediate = [root for root in args.interrupted if (root / relative).is_file()]
            merged = compose(first, retry, [(root / relative).read_bytes() for root in intermediate])
            if merged != (args.resumed / relative).read_bytes():
                raise ValueError(f"Retry history differs from both original attempts: {arm}/{case}")
            attempts = [("first", args.first, first), ("retry", args.retry, retry)]
            attempts.extend((f"interrupted-{i}", root, (root / relative).read_bytes())
                            for i, root in enumerate(intermediate, 1))
            for label, root, raw in attempts:
                if raw is None:
                    continue
                prefix = f"{label}/{arm}/{case}/"
                add(prefix + "receipt.json", raw)
                folder = (root / relative).parent
                attempts = sorted(p.parent for p in folder.glob("attempt-*/receipt.json") if p.read_bytes() == raw)
                if len(attempts) != 1:
                    raise ValueError(f"Missing or ambiguous captured attempt: {prefix}")
                png = attempts[0] / "comparison.png"
                chart_hash = json.loads(raw).get("provenance", {}).get("chartSha256")
                if chart_hash and (not png.exists() or sha(png.read_bytes()) != chart_hash):
                    raise ValueError(f"Figure no longer matches captured receipt: {prefix}")
                for name in ("comparison.png", "analysis-executed.ipynb"):
                    asset = attempts[0] / name
                    if asset.is_file():
                        add(prefix + name, asset.read_bytes())
            add("resumed/" + relative.as_posix(), merged)

    for label, directory in [("first", args.first_review), ("final", args.final_review)]:
        prefix = f"reviews/{label}/"
        report = directory / "report"
        for name in ("manifest.json", "judgments.jsonl", "attributions.jsonl", "versions.txt", "measurement-code.sha256"):
            file = directory / name
            if not file.is_file() and name in ("versions.txt", "measurement-code.sha256"):
                file = report / name
            add(prefix + name, file.read_bytes())
        for name in ("plan.json", "review.jsonl"):
            supplement = directory / "intent-components" / name
            if supplement.is_file():
                add(prefix + "intent-components/" + name, supplement.read_bytes())
        for name in sorted(REPORT_FILES):
            if (report / name).is_file():
                add(prefix + "report/" + name, (report / name).read_bytes())
        for packet in sorted((report / "blind-review").glob("**/*")):
            if packet.is_file() and packet.suffix in {".md", ".png", ".csv", ".json"}:
                add(prefix + "report/" + packet.relative_to(report).as_posix(), packet.read_bytes())
        for number in CASES:
            shard = directory / ("pack-" + number)
            for audit in sorted(shard.glob("*reuse*.json")):
                add(prefix + f"pack-{number}/" + audit.name, audit.read_bytes())

    for name in ("judge.py", "manifest.py", "score.py", "report.py", "report_coverage.py",
                 "review_artifacts.py", "resume_receipts.py", "verify_materials.py"):
        add("tools/" + name, (Path(__file__).parent / name).read_bytes())
    component_command = ""
    if all(f"reviews/final/intent-components/{name}" in hashes for name in ("plan.json", "review.jsonl")):
        for name, content in component_sources(
            args.component_code, args.final_review / "report" / "intent-component-code.sha256"
        ):
            add(name, content)
        component_command = (
            "PYTHONPATH=tools python3 tools/intent-review/intent_components.py annotate "
            "--plan reviews/final/intent-components/plan.json "
            "--review reviews/final/intent-components/review.jsonl --report recalculated\n"
            "cmp reviews/final/report/intent-components.json recalculated/intent-components.json\n"
        )
    add("README.md", (
        "# 设备异常识别实测的离线证据\n\n"
        "每行数字可追溯到同包的首次及续跑产品回执、实际 Notebook、模型评分回执与冻结材料。"
        "批次目录 first、retry、resumed 对应首次、重跑原件、合并可见历史。"
        "原始研究答错项保留。人工评阅只分发报告中的 blind-review 文件夹。\n\n"
        "在解压目录中运行以下命令即可检查文件并重新评分。评分只用 Python 标准库。"
        "独立数值核验需要 NumPy。画图另需 Matplotlib 和中文字体。\n\n"
        "```bash\nsha256sum -c SHA256SUMS\npython3 tools/verify_materials.py fixtures\n"
        "python3 tools/score.py score reviews/final/manifest.json resumed recalculated "
        "--judgments reviews/final/judgments.jsonl --attributions reviews/final/attributions.jsonl\n"
        "cmp reviews/final/report/summary.json recalculated/summary.json\n"
        "python3 tools/score.py score reviews/first/manifest.json first recalculated-first "
        "--judgments reviews/first/judgments.jsonl --attributions reviews/first/attributions.jsonl\n"
        "cmp reviews/first/report/summary.json recalculated-first/summary.json\n"
        f"{component_command}```\n\n"
        "公开论文为 Pedregosa 等的 *Scikit-learn: Machine Learning in Python*，"
        "JMLR 12 (2011), 2825–2830；PDF 保留原件。\n"
        "[论文出处](https://www.jmlr.org/papers/v12/pedregosa11a.html)\n"
    ).encode())
    output.writestr("SHA256SUMS", "".join(f"{digest}  {name}\n" for name, digest in sorted(hashes.items())))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("fixtures", "first", "retry", "resumed", "first-review", "final-review", "out"):
        parser.add_argument("--" + flag, required=True, type=Path)
    parser.add_argument("--interrupted", action="append", type=Path, default=[])
    parser.add_argument("--component-code", type=Path, default=Path(__file__).parent,
                        help="directory containing the two evaluator sources frozen for component review")
    args = parser.parse_args()
    args.out.parent.mkdir(parents=True, exist_ok=True)
    # Keep a caller's preceding archive intact until every content and source check has succeeded.
    with tempfile.TemporaryDirectory(dir=args.out.parent) as stage:
        tmp = Path(stage) / "evidence.zip"
        with zipfile.ZipFile(tmp, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=5) as archive:
            export(args, archive)
        tmp.replace(args.out)


if __name__ == "__main__":
    main()
