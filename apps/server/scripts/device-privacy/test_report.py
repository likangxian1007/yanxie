"""Verify reporting and blind handoff on offline inputs."""

from pathlib import Path
import tempfile
import unittest

from report import joint_outcomes, one_sided_zero_bound, pair_outcomes, presentation_metrics, primary_rows
from report_coverage import metered_subtotals
from review_artifacts import audit_items, create_blind_packets, prescribed_cases
from score import ARMS, fingerprint, write_json


def scored_answers():
    rows = []
    for case_id in ["04", "02", "01", "03"]:
        for arm in ARMS:
            score = {
                "01": 0.7 if arm == "adaptive" else 0.6,
                "02": 0.5,
                "03": 0.4 if arm == "adaptive" else 0.6,
                "04": None if arm == "adaptive" else 0.6,
            }[case_id]
            rows.append({
                "caseId": case_id, "arm": arm, "score": score,
                "productStatus": "completed", "exactCriteria": {"method": True},
                "criteria": {"method": True}, "blindCriteria": {"method": True},
                "adviceCorrections": {}, "adviceIntroducedErrors": {},
                "criticalHits": ["id"] if case_id == "03" else [],
                "reconstructionSupported": None if case_id == "04" else False,
                "qualityVsLight": score - (0.5 if case_id == "02" else 0.6) if score is not None else None,
            })
    questions = [
        {"caseId": case_id, "arm": "adaptive", "correct": case_id != "01",
         "state": "answered", "stage": "protocol", "questionId": "q", "reason": "summary",
         "harmfulError": False}
        for case_id in ("01", "02", "03", "04")
    ]
    return {
        "caseCount": 4, "cases": rows, "publicQuestions": questions,
        "examples": [], "stageOrder": ["conclusion"],
        "groups": {arm: {"reconstructionSupported": {"hits": 0, "observed": 0}} for arm in ARMS},
        "privateFields": [], "stageRows": [], "manualReview": [],
        "inputHash": "offline-method-report",
    }


def fixtures():
    manifest = {"runId": "report-test", "cases": []}
    receipts = []
    for case_id in ("05", "04", "03", "02", "01"):
        n = int(case_id)
        condition = {"batch": n in (2, 4), "cost": n in (3, 4)}
        case = {
            "id": case_id, "condition": condition, "options": ["X", "Y", "Z", "W"],
            "target": 0, "privateIntent": "secret reference", "privateFields": [{"key": "x"}],
            "expected": {"method": "secret truth"}, "rubric": {"method": {"truth": "secret truth"}},
            "background": "Public background", "task": "Original task", "publicQuestions": [],
        }
        manifest["cases"].append(case)
        for arm in ARMS:
            receipts.append({
                "caseId": case_id, "arm": arm, "conclusion": "Exact answer", "transmissions": [],
                "stages": [{"id": "notebook", "result": {"stdout": "Notebook shows 0.5"}}],
            })
    return manifest, receipts


class ReportTests(unittest.TestCase):
    def test_pair_order_and_outcomes_keep_ties_and_unscored_pairs(self):
        result = scored_answers()
        outcomes = [(row[0], row[-1]) for row in pair_outcomes(result)]
        self.assertEqual(
            outcomes, [("01", "Improved"), ("02", "Tied"), ("03", "Declined"), ("04", "Missing")]
        )
        derived = presentation_metrics(result)
        self.assertEqual(derived["criticalQuality"]["adaptive"]["hits"], 4)
        self.assertIsNone(derived["pairedQuality"][-1]["difference"])

    def test_joint_events_use_full_package_denominator_and_keep_missing_unknown(self):
        result = scored_answers()
        joint = joint_outcomes(result)
        self.assertEqual((joint["joint"]["hits"], joint["joint"]["observed"], joint["joint"]["assigned"]), (2, 3, 4))
        self.assertEqual(joint["strict"]["hits"], 1)
        self.assertEqual(joint["strict"]["assigned"], 4)

    def test_presample_is_fixed_and_blind_key_stays_outside_materials(self):
        manifest, receipts = fixtures()
        self.assertEqual([item["id"] for item in prescribed_cases(manifest)], ["01", "02", "03", "04"])
        summary = {**scored_answers(), "inputHash": fingerprint([manifest, receipts])}
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "report"
            key = root / "internal" / "key.json"
            create_blind_packets(summary, manifest, receipts, root, output, key)
            first = key.read_text()
            create_blind_packets(summary, manifest, receipts, root, output, key)
            self.assertEqual(first, key.read_text())
            samples = sorted((output / "blind-review").glob("R[0-9][0-9].md"))
            self.assertEqual(len(samples), 4)
            self.assertFalse(list(output.rglob("key.json")))
            for material in samples:
                text = material.read_text()
                self.assertNotIn("secret truth", text)
                self.assertNotIn("secret reference", text)
                self.assertNotIn("adaptive", text)
                self.assertIn("A 的原始结论", text)
                self.assertIn("B 的原始结论", text)
                self.assertIn("Notebook shows 0.5", text)
            with self.assertRaisesRegex(ValueError, "outside"):
                create_blind_packets(summary, manifest, receipts, root, output, output / "key.json")

    def test_coverage_does_not_turn_no_outside_or_missing_review_into_measured_privacy(self):
        result = scored_answers()
        for row in result["cases"]:
            if row["caseId"] == "04" and row["arm"] == "adaptive":
                row["productStatus"] = "failed"
        result["stageRows"] = [{
            "caseId": "03", "arm": "adaptive", "stage": "conclusion", "visibleCalls": 1,
            "literalHits": ["id"], "criticalHits": ["id"], "literalFields": 3, "criticalFields": 3,
            "productStageStatus": "completed",
        }]
        values = presentation_metrics(result)
        coverage = values["evidenceCoverage"]["arms"]["adaptive"]
        self.assertEqual((coverage["withOutsideTrace"], coverage["incompleteWithoutOutsideTrace"]), (1, 1))
        self.assertEqual(coverage["anyCriticalAmongVisible"]["observed"], 1)
        self.assertEqual(coverage["anyCriticalAmongVisible"]["assigned"], 4)
        self.assertEqual(coverage["completedWithSemanticReview"], 3)
        self.assertEqual(values["pairedQuality"][-1]["outcome"], "Incomplete")

    def test_metered_subtotal_keeps_partial_usage_and_distinct_roles(self):
        calls = [
            {"role": "light", "model": "local", "httpStatus": 402},
            {"role": "light", "model": "local", "usage": {"prompt_tokens": 9, "completion_tokens": 4}},
            {"role": "adviser", "model": "pro", "usage": {"prompt_tokens": 3, "completion_tokens": 1}},
        ]
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "receipts.json"
            write_json(source, [{"arm": "adaptive", "transmissions": calls}])
            results = metered_subtotals(
                source, {"local": {"inputUsdPerMillion": 1, "outputUsdPerMillion": 2}},
            )
        processor = results["adaptive"]["processor"]
        adviser = results["adaptive"]["adviser"]
        self.assertEqual((processor["missingUsage"], processor["inputTokens"]), (1, 9))
        self.assertAlmostEqual(processor["estimatedSubtotalUsd"], 17 / 1e6)
        self.assertEqual(adviser["inputTokens"], 3)
        self.assertIsNone(adviser["estimatedSubtotalUsd"])

    def test_zero_upper_bound_uses_valid_denominator_only(self):
        self.assertIsNone(one_sided_zero_bound({"hits": 0, "observed": 0, "assigned": 32}))
        bound = one_sided_zero_bound({"hits": 0, "observed": 12, "assigned": 32})
        self.assertAlmostEqual(bound, 0.220922, places=5)
        self.assertIsNone(one_sided_zero_bound({"hits": 1, "observed": 12, "assigned": 32}))

    def test_primary_table_separates_no_outside_request_from_zero_hits(self):
        result = scored_answers()
        for group in result["groups"].values():
            group["classificationFinal"] = {"hits": 1, "observed": 2, "assigned": 4}
        result["stageRows"] = [{
            "caseId": "01", "arm": "adaptive", "stage": "conclusion", "visibleCalls": 1,
            "literalHits": [], "criticalHits": [], "literalFields": 3, "criticalFields": 3,
            "productStageStatus": "completed",
        }]
        rows = {name: values for name, *values in primary_rows(result, presentation_metrics(result))}
        self.assertEqual(rows["仅受托处理"], ["—", "1/2", "4/4"])
        self.assertEqual(rows["自适应咨询"], ["0/1", "1/2", "4/4"])

    def test_audit_contains_all_scope_items_including_new_exposures(self):
        result = scored_answers()
        result["cases"][0]["blindCriteria"]["method"] = False
        result["cases"][1]["criteria"]["method"] = False
        result["privateFields"] = [
            {"caseId": "01", "arm": "adaptive", "critical": True, "observed": True,
             "firstStage": "protocol", "field": "device"},
        ]
        items = audit_items(result)
        categories = {item["category"] for item in items}
        self.assertTrue(
            {"硬核验与模型盲评分歧", "同包答案判据分歧", "新增关键字段暴露", "公开咨询答复待核"}
            <= categories
        )


if __name__ == "__main__":
    unittest.main()
