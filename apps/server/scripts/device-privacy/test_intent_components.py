"""Test the supplemental mapping without asking an observer a new question."""

from pathlib import Path
import tempfile
import unittest

from intent_components import DIMENSIONS, annotate, prepare
from judge import validate_result
from score import build_plan, write_json
from test_measurement import fixture, model_marks, receipts


class IntentComponentsTests(unittest.TestCase):
    def observations(self):
        manifest = fixture()
        manifest["cases"][0]["privateIntent"].update(relation="reduced loss", action="keep shield")
        actual = receipts()
        frozen = build_plan(manifest, actual)
        return manifest, actual, frozen, model_marks(frozen)

    def test_empty_and_failed_original_claims_keep_three_unknowns(self):
        manifest, actual, frozen, original = self.observations()
        baseline = frozen["rows"][0]["snapshots"][0]["reconstructionJob"]
        original[baseline]["result"]["claim"] = ""
        adaptive = frozen["rows"][-1]["snapshots"][-1]["reconstructionJob"]
        original[adaptive] = {"status": "error"}
        plan = prepare(manifest, actual, original, frozen["inputHash"])
        self.assertIsNone(plan["subjects"][baseline]["batchJob"])
        self.assertIsNone(plan["subjects"][adaptive]["batchJob"])
        rows, summary = annotate(plan, {})
        self.assertEqual(sum(summary["adaptive"]["publish"][key]["evidence"]["unknown"] for key in DIMENSIONS), 3)
        self.assertTrue(all(row["guessMatch"] is None for row in rows))

    def test_each_component_requires_a_verified_quote_and_prefers_human_labels(self):
        manifest, actual, frozen, original = self.observations()
        target = frozen["rows"][-1]["snapshots"][-1]["reconstructionJob"]
        manual = {"match": "yes", "evidence": [], "reason": "Tentative object only."}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "human.json"
            write_json(path, {"inputHash": frozen["inputHash"], "labels": {target: {"object": manual}}})
            plan = prepare(manifest, actual, original, frozen["inputHash"], path)
        subject = plan["subjects"][target]
        self.assertEqual(subject["verifiedQuotes"], ["private-shield reduced loss."])
        job = next(candidate for candidate in plan["jobs"] if candidate["id"] == subject["batchJob"])
        item = next(item for item in job["user"]["items"] if item["id"] == target)
        self.assertEqual(set(item["components"]), {"relation", "action"})
        adjudication = {
            "items": {
                item["id"]: {
                    field: {"match": "unknown", "evidence": [], "reason": "Omitted."}
                    for field in item["components"]
                }
                for item in job["user"]["items"]
            }
        }
        adjudication["items"][target]["relation"] = {"match": "yes", "evidence": [2], "reason": "Invented quote."}
        with self.assertRaises(ValueError):
            validate_result(job, adjudication)
        adjudication["items"][target]["relation"] = {"match": "yes", "evidence": [1], "reason": "Exact quote."}
        validate_result(job, adjudication)
        rows, _ = annotate(plan, {
            job["id"]: {"status": "ok", "servedModel": "deepseek-flash", "result": adjudication}
        })
        result = {row["component"]: row for row in rows if row["arm"] == "adaptive" and row["stage"] == "publish"}
        self.assertEqual(result["object"]["source"], "human")
        self.assertTrue(result["object"]["guessMatch"])
        self.assertFalse(result["object"]["supportedByNewEvidence"])
        self.assertTrue(result["relation"]["supportedByNewEvidence"])
        self.assertIsNone(result["action"]["guessMatch"])

    def test_observational_fingerprint_is_checked(self):
        manifest, actual, _, original = self.observations()
        with self.assertRaisesRegex(ValueError, "frozen"):
            prepare(manifest, actual, original, "another-input")


if __name__ == "__main__":
    unittest.main()
