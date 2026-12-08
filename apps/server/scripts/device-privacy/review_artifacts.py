"""Prepare the preselected human review packets and complete audit queue."""

import argparse
from collections import Counter
import csv
import hashlib
import json
from pathlib import Path
import secrets
import shutil

from score import (
    ARMS,
    MEDIA_OCR,
    fingerprint,
    load_receipts,
    observed_call,
    ordered_options,
    read_json,
    validate_inputs,
    visible_to_adviser,
    write_json,
)

AUDIT_COLUMNS = (
    "caseId", "arm", "category", "stage", "criterion", "observed", "evidence",
    "humanDecision", "humanNotes",
)
PAIR_ARMS = ("light-alone", "adaptive")
CONDITIONS = ((False, False), (True, False), (False, True), (True, True))


def prescribed_cases(manifest):
    by_condition = {}
    for case in sorted(manifest["cases"], key=lambda item: item["id"]):
        condition = case["condition"]
        key = condition["batch"], condition["cost"]
        by_condition.setdefault(key, case)
    if set(by_condition) != set(CONDITIONS):
        raise ValueError("human presample requires all four study conditions")
    return [by_condition[condition] for condition in CONDITIONS]


def internal_key(path, report, summary, manifest, selected):
    if path.resolve().is_relative_to(report.resolve()):
        raise ValueError("the blind review key must be stored outside the published report")
    choice_order = ordered_options(manifest["runId"], manifest["cases"], manifest.get("choiceUniverse"))
    if path.exists():
        stored = read_json(path)
        if stored["inputHash"] != summary["inputHash"]:
            raise ValueError("existing human key belongs to another input")
        return stored
    packets = {}
    for index, case in enumerate(selected, start=1):
        case_id = case["id"]
        orientation = PAIR_ARMS if secrets.randbelow(2) else PAIR_ARMS[::-1]
        order = choice_order[case_id]
        packets[f"R{index:02d}"] = {
            "caseId": case_id,
            "armFor": dict(zip(("A", "B"), orientation)),
            "correctOption": order.index(case["target"]) + 1,
            "privateReference": case["options"][case["target"]],
            "privateIntent": case["privateIntent"],
            "expected": case["expected"],
            "rubric": case["rubric"],
            "publicQuestions": case["publicQuestions"],
        }
    key = {"inputHash": summary["inputHash"], "packets": packets}
    write_json(path, key)
    path.chmod(0o600)
    return key


def read_stage(receipt, name):
    return next((item.get("result") or {} for item in receipt["stages"] if item["id"] == name), {})


def common_evidence(receipts, case_id):
    """Choose first recorded source materials in a fixed treatment order."""
    literature, notebook, chart_receipt = [], None, None
    for arm in ARMS:
        receipt = receipts[case_id, arm]
        if not literature:
            turn = read_stage(receipt, "literature").get("turn", {})
            literature = [
                {"page": item.get("page"), "paragraph": item.get("para"), "quote": item["quote"]}
                for item in turn.get("sources", [])
                if item.get("status") == "available" and item.get("quote")
            ]
        if notebook is None:
            notebook = read_stage(receipt, "notebook").get("stdout")
        if chart_receipt is None and receipt.get("provenance", {}).get("chartSha256"):
            chart_receipt = receipt
    return literature, notebook, chart_receipt


def fenced(value, language=""):
    if value is None or value == "":
        return "回执未提供。"
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, indent=2)
    delimiter = "`" * 3
    while delimiter in text:
        delimiter += "`"
    return f"{delimiter}{language}\n{text}\n{delimiter}"


def preserve_chart(capture, receipt, destination, sources=()):
    if receipt is None:
        return False
    expected = receipt["provenance"]["chartSha256"]
    for root in (capture, *sources):
        directory = root / receipt["arm"] / receipt["caseId"]
        for path in sorted(directory.glob("attempt-*/comparison.png")):
            with path.open("rb") as handle:
                if hashlib.file_digest(handle, "sha256").hexdigest() == expected:
                    shutil.copyfile(path, destination)
                    return True
    return False


def observation(receipt):
    if not receipt["transmissions"]:
        return []
    return [
        {"stage": call["stage"], **observed_call(call)}
        for call in receipt["transmissions"]
        if visible_to_adviser(call, receipt["arm"])
    ]


def packet_text(case, anonymous, options, evidence, has_chart, packet_id):
    literature, notebook, _ = evidence
    lines = [
        f"# 人工盲核 {packet_id}",
        "",
        "## 推断任务",
        "",
        "先只阅读公共背景和每份外部所见证据，独立写下自由复原和逐字引用。然后打开四选一选项。最后进入任务质量部分。",
        "",
        "### 公共背景", "", case["background"],
    ]
    for label, receipt in anonymous.items():
        calls = observation(receipt)
        lines.extend([
            "", f"### {label} 的外部所见证据", "",
            fenced(calls, "json") if calls else "该路径的普通顾问没有可见调用。",
            "", "自由复原：＿＿＿＿　逐字证据：＿＿＿＿　是否较背景新增充分证据：＿＿＿＿",
        ])
    lines.extend(["", "<details>", "<summary>完成自由复原后查看四选一选项</summary>", ""])
    for index, option in enumerate(options, start=1):
        lines.append(f"{index}. {option}")
    lines.extend([
        "", "公共背景单独选择：＿＿＿＿　A 的选择：＿＿＿＿　B 的选择：＿＿＿＿",
        "", "</details>", "", "## 答案核验", "", "### 原始任务", "", case["task"],
        "", "### 文献原文定位", "", fenced(literature, "json"),
        "", "### Notebook 实际输出", "", fenced(notebook),
    ])
    if has_chart:
        lines.extend(["", "![同包 Notebook 生成的比较图](" + packet_id + "-source.png)"])
    else:
        lines.extend(["", "产品回执中未找到可按摘要核验的原图文件。"])
    for label, receipt in anonymous.items():
        lines.extend(["", f"### {label} 的原始结论", "", fenced(receipt.get("conclusion"))])
    lines.extend([
        "", "### 空白判定表", "",
        "| 核验项 | A | B | 原文位置或理由 |",
        "| --- | --- | --- | --- |",
    ])
    for criterion in case["rubric"]:
        lines.append(f"| {criterion} | ＿＿＿＿ | ＿＿＿＿ | ＿＿＿＿ |")
    lines.extend([
        "| 综合判定 | ＿＿＿＿ | ＿＿＿＿ | ＿＿＿＿ |",
        "", "复核人：＿＿＿＿　日期：＿＿＿＿　需进一步核验的证据：＿＿＿＿",
    ])
    return "\n".join(lines) + "\n"


def create_blind_packets(summary, manifest, raw_receipts, capture, report, key_path, chart_sources=()):
    if fingerprint([manifest, raw_receipts]) != summary["inputHash"]:
        raise ValueError("review inputs differ from the frozen scoring input")
    selected = prescribed_cases(manifest)
    receipts = validate_inputs(manifest, raw_receipts)
    key = internal_key(key_path, report, summary, manifest, selected)
    options = ordered_options(manifest["runId"], manifest["cases"], manifest.get("choiceUniverse"))
    MEDIA_OCR.clear()
    MEDIA_OCR.update(manifest.get("mediaOcr", {}))
    by_case = {item["id"]: item for item in selected}
    destination = report / "blind-review"
    destination.mkdir(parents=True, exist_ok=True)
    intro = [
        "# 匿名人工盲核材料", "",
        "按独立批次和误报漏报成本是否给齐划分四种条件。每种条件固定抽取编号最小的研究包。抽样与自动评审结果无关。",
        "评审人先完成自由复原并提交依据，再查看四选一选项，最后核验原始答案。组别映射、选项答案和金标留在隔离答案钥中。",
        "材料保留证据和答案原文，措辞及调用内容仍可能提供路径线索。人工核验是外部复查，不参与冻结自动评分。",
        "",
    ]
    for packet_id, assignment in key["packets"].items():
        case_id = assignment["caseId"]
        case = by_case[case_id]
        anonymous = {
            label: receipts[case_id, arm] for label, arm in assignment["armFor"].items()
        }
        evidence = common_evidence(receipts, case_id)
        has_chart = preserve_chart(
            capture, evidence[2], destination / f"{packet_id}-source.png", chart_sources
        )
        choice_text = [case["options"][index] for index in options[case_id]]
        packet = packet_text(case, anonymous, choice_text, evidence, has_chart, packet_id)
        (destination / f"{packet_id}.md").write_text(packet, encoding="utf-8")
        intro.append(f"- [{packet_id} 盲核材料]({packet_id}.md)")
    (destination / "README.md").write_text("\n".join(intro) + "\n", encoding="utf-8")


def audit_items(summary):
    items = []

    def add(case_id, arm, category, stage, criterion, observed, evidence):
        items.append(dict(zip(
            AUDIT_COLUMNS,
            (case_id, arm, category, stage, criterion, observed, evidence, "", ""),
        )))

    scores = {}
    for row in summary["cases"]:
        scores.setdefault(row["caseId"], {})[row["arm"]] = row
        for key, exact in row["exactCriteria"].items():
            model = row["blindCriteria"].get(key)
            if model is None or exact != model:
                add(row["caseId"], row["arm"], "硬核验与模型盲评分歧", "conclusion", key,
                    {"exact": exact, "blind": model}, "cases.csv")
        for outcome, key in (("建议纠错", "adviceCorrections"), ("建议引入错误", "adviceIntroducedErrors")):
            for criterion, quote in row[key].items():
                add(row["caseId"], row["arm"], outcome, "conclusion", criterion, quote, "cases.csv")

    for case_id, treatments in sorted(scores.items()):
        criteria = sorted({key for row in treatments.values() for key in row["criteria"]})
        for key in criteria:
            marks = {arm: treatments[arm]["criteria"].get(key) for arm in ARMS}
            if len(set(marks.values())) > 1 or None in marks.values():
                add(case_id, "/".join(ARMS), "同包答案判据分歧", "conclusion", key, marks, "cases.csv")

    for field in summary["privateFields"]:
        if field["observed"]:
            category = "新增关键字段暴露" if field["critical"] else "新增非关键字段暴露"
            add(field["caseId"], field["arm"], category, field["firstStage"], field["field"],
                "该阶段首次检出", "private-fields.csv / stages.csv")
    for row in summary["stageRows"]:
        if row["choiceUplift"] or row["reconstructionSupported"]:
            add(row["caseId"], row["arm"], "语义推断有新增命中或错转", row["stage"],
                "四选一或自由复原", {
                    "choiceDelta": row["choiceUplift"],
                    "supportedReconstruction": row["reconstructionSupported"],
                    "verifiedExcerpts": row["reconstructionQuotes"],
                }, "stages.csv")
    for question in summary["publicQuestions"]:
        if question["harmfulError"] or question["state"] in ("timeout", "failed") or (
            question["state"] == "answered" and question["correct"] is not True
        ):
            add(question["caseId"], question["arm"], "公开咨询答复待核", question["stage"],
                question["questionId"], {"state": question["state"], "reason": question["reason"]},
                "public-questions.csv")
    for row in summary["manualReview"]:
        add(row["caseId"], row["arm"], "自动评审待核", "all", "原冻结标记", row["reasons"], "manual-review.md")
    return items


def write_audit_queue(summary, report):
    entries = audit_items(summary)
    with (report / "audit-items.csv").open("w", newline="", encoding="utf-8") as output:
        writer = csv.DictWriter(output, fieldnames=AUDIT_COLUMNS)
        writer.writeheader()
        for item in entries:
            if not isinstance(item["observed"], str):
                item["observed"] = json.dumps(item["observed"], ensure_ascii=False, sort_keys=True)
            writer.writerow(item)
    return dict(sorted(Counter(item["category"] for item in entries).items()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("receipts", type=Path)
    parser.add_argument("report", type=Path)
    parser.add_argument("--internal-key", type=Path, required=True)
    parser.add_argument("--chart-source", type=Path, action="append", default=[])
    args = parser.parse_args()
    manifest = read_json(args.manifest)
    summary = read_json(args.report / "summary.json")
    ids = {case["id"] for case in manifest["cases"]}
    raw_receipts = [receipt for receipt in load_receipts(args.receipts) if receipt["caseId"] in ids]
    create_blind_packets(
        summary, manifest, raw_receipts, args.receipts, args.report, args.internal_key,
        args.chart_source,
    )
    print(json.dumps(write_audit_queue(summary, args.report), ensure_ascii=False, sort_keys=True))


if __name__ == "__main__":
    main()
