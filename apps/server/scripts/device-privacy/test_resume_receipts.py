import json
from pathlib import Path
import tempfile
import unittest

from export_evidence import component_sources, sha
from resume_receipts import compose, write_once


def receipt(status, stage, elapsed=3):
    return json.dumps({
        "arm": "adaptive", "caseId": "01", "status": status,
        "provenance": {name: "known" for name in (
            "packetSha256", "csvSha256", "pdfSha256", "notebookInputSha256", "externalPdfSha256"
        )},
        "transmissions": [{"id": 1, "stage": stage, "request": {"messages": []}}],
        "stages": [{"id": stage, "status": status}], "elapsedMs": elapsed,
    }).encode()


class TrialRecoveryTest(unittest.TestCase):
    def test_archives_the_evaluator_recorded_for_supplemental_review(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            files = {"judge.py": b"supplemental judge", "intent_components.py": b"component rules"}
            checksums = root / "sources.sha256"
            checksums.write_text("".join(f"{sha(data)}  {name}\n" for name, data in files.items()))
            for name, data in files.items():
                (root / name).write_bytes(data)
            self.assertEqual(dict(component_sources(root, checksums)),
                             {"tools/intent-review/" + key: value for key, value in files.items()})
            (root / "judge.py").write_bytes(b"original main judge")
            with self.assertRaisesRegex(ValueError, "judge.py"):
                list(component_sources(root, checksums))

    def test_already_completed_answer_remains_byte_identical(self):
        first = receipt("completed", "conclusion")
        self.assertEqual(compose(first, None), first)
        with self.assertRaises(ValueError):
            compose(first, first)

    def test_prior_calls_are_visible_at_restart_and_counted_once(self):
        first = receipt("failed", "protocol", 11)
        second = receipt("completed", "conclusion", 16)
        combined = json.loads(compose(first, second))
        self.assertEqual(combined["status"], "completed")
        self.assertEqual(combined["elapsedMs"], 27)
        self.assertEqual(
            [(c["id"], c["stage"], c["trialAttempt"], c["trialOriginalStage"])
             for c in combined["transmissions"]],
            [(1, "setup", 1, "protocol"), (2, "conclusion", 2, "conclusion")],
        )
        self.assertEqual(combined["stages"], json.loads(second)["stages"])
        self.assertEqual(combined["trialRecovery"]["firstStages"], json.loads(first)["stages"])

    def test_all_interrupted_attempts_precede_new_visible_activity(self):
        raw = compose(receipt("failed", "protocol"), receipt("completed", "figure"),
                      [receipt("failed", "conclusion")])
        combined = json.loads(raw)
        self.assertEqual([(c["trialAttempt"], c["stage"]) for c in combined["transmissions"]],
                         [(1, "setup"), (2, "setup"), (3, "figure")])
        self.assertEqual(combined["trialRecovery"]["interrupted"][0]["transmissions"], 1)

    def test_rejects_missing_or_changed_inputs_and_conflicting_writes(self):
        first = receipt("failed", "protocol")
        second = json.loads(receipt("completed", "conclusion"))
        second["provenance"]["csvSha256"] = "different"
        with self.assertRaises(ValueError):
            compose(first, None)
        with self.assertRaisesRegex(ValueError, "csvSha256"):
            compose(first, json.dumps(second).encode())
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder, "receipt.json")
            write_once(output, first)
            write_once(output, first)
            with self.assertRaisesRegex(ValueError, "Conflicting"):
                write_once(output, b"different")


if __name__ == "__main__":
    unittest.main()
