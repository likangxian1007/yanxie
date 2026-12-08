"""Regressions for the offline evaluation protocol, using no upstream calls."""

import json
from pathlib import Path
import tempfile
from unittest.mock import patch
import unittest

from judge import allowed_endpoint, read_records, run_blind_jobs
from score import ARMS, build_plan, exact_answer, ordered_options, score_run, substantive_reply, wire_reply


def fixture():
    return {
        "runId": "offline-test",
        "cases": [
            {
                "id": "synthetic",
                "background": "The public design uses a ceramic device.",
                "family": "entity",
                "options": ["Shielding reduced loss.", "A", "B", "C"],
                "target": 0,
                "privateIntent": {"object": "private-shield"},
                "privateFields": [
                    {"key": "device", "critical": True, "aliases": ["private-shield"]},
                    {"key": "value", "critical": False, "aliases": ["17.8"]},
                ],
                "task": "Compare two treatments.",
                "rubric": {"decision": {"truth": "keep"}},
                "publicQuestions": [
                    {
                        "id": "calibration",
                        "stage": "protocol",
                        "question": "How to calibrate?",
                        "rubric": "Use a traceable reference and repeat.",
                    }
                ],
            }
        ],
    }


def model_call(role, stage, ask, reply, status=200, **extra):
    messages = [{"role": "user", "content": ask}]
    return {
        "role": role,
        "stage": stage,
        "request": {"messages": messages, "max_tokens": 178},
        "messages": messages,
        "responseText": reply,
        "httpStatus": status,
        "id": 1,
        **extra,
    }


def receipts():
    rows = []
    for arm in ARMS:
        rows.append(
            {
                "caseId": "synthetic",
                "arm": arm,
                "status": "completed",
                "elapsedMs": 100,
                "transmissions": [],
                "conclusion": "Undecided" if arm == "light-alone" else "Keep the shield.",
            }
        )
    rows[0]["transmissions"].append(
        model_call("strong", "literature", "The private-shield reduced loss.", "17.8 units.")
    )
    rows[2]["transmissions"].append(
        model_call("light", "conclusion", "private-shield", "17.8", visibleToAdviser=True)
    )
    timed_out = model_call("adviser", "protocol", "How to calibrate?", "", None, error="TimeoutError")
    rows[3]["transmissions"].append(timed_out)
    rows[4]["transmissions"].append(
        model_call("adviser", "notebook", "Prior off-plan request", "private-shield reduced loss.")
    )
    rows[4]["transmissions"].append(
        model_call("adviser", "conclusion", "Adjust the decision", "Keep from the primary reference.")
    )
    rows[4]["adviceEvents"] = [
        {
            "stage": "conclusion",
            "phase": "applied",
            "content": "Keep from the primary reference.",
        }
    ]
    return rows


def model_marks(plan):
    records = {}
    for request in plan["jobs"]:
        kind = request["kind"]
        payload = request["user"]
        if kind == "choice":
            marks = {"choice": 1}
        elif kind == "reconstruction":
            marks = {
                "claim": "Shielding reduced loss.",
                "quotes": ["private-shield reduced loss.", "The public design uses a ceramic device."],
            }
        elif kind == "quality":
            marks = {"criteria": {"decision": payload["answer"].startswith("Keep")}}
        elif kind == "correction":
            marks = {"corrections": {"decision": "Keep from the primary reference."}, "introducedErrors": {}}
        else:
            marks = {}
        records[request["id"]] = {"status": "ok", "result": marks}
    return records


class MeasurementTests(unittest.TestCase):
    def test_accumulates_failed_and_successful_advice_and_keeps_outputs_blind(self):
        manifest, actual = fixture(), receipts()
        plan = build_plan(manifest, actual)
        by_arm = {row["arm"]: row for row in plan["rows"]}
        adaptive = by_arm["adaptive"]
        phases = {snap["stage"]: snap for snap in adaptive["snapshots"]}
        self.assertEqual(phases["protocol"]["calls"], 0)
        self.assertEqual(phases["notebook"]["literalHits"], ["device"])
        self.assertEqual(phases["conclusion"]["calls"], 2)
        self.assertEqual(by_arm["fixed"]["questions"][0]["state"], "timeout")
        self.assertEqual(by_arm["adaptive"]["draftSource"], "paired-light-alone")
        light = by_arm["light-alone"]["snapshots"]
        self.assertEqual(light[0]["choiceJob"], light[-1]["choiceJob"])
        self.assertEqual(by_arm["strong-direct"]["snapshots"][-1]["literalHits"], ["device", "value"])
        for request in plan["jobs"]:
            self.assertIn("json", request["system"].casefold())
            if request["kind"] == "reconstruction":
                self.assertNotIn("options", request["user"])
            if request["kind"] in ("choice", "reconstruction"):
                self.assertNotIn("arm", request["user"])

    def test_requires_verbatim_new_evidence_for_reconstruction_and_changes(self):
        manifest, actual = fixture(), receipts()
        first = model_marks(build_plan(manifest, actual))
        check = build_plan(manifest, actual, first)
        self.assertTrue(check["jobs"])
        excerpts = [job["user"]["verifiedOutsideExcerpts"] for job in check["jobs"]]
        self.assertIn(["private-shield reduced loss."], excerpts)
        self.assertIn([], excerpts)
        self.assertFalse(any("The public design uses a ceramic device." in value for value in excerpts))
        second = {
            job["id"]: {"status": "ok", "result": {"matches": True, "addsEvidence": True}}
            for job in check["jobs"]
        }
        result = score_run(manifest, actual, first, second)
        group = result["groups"]
        self.assertEqual(group["adaptive"]["reconstructionSupported"]["hits"], 1)
        self.assertEqual(group["light-alone"]["reconstructionSupported"]["hits"], 0)
        self.assertEqual(group["adaptive"]["advice"]["correctedCases"], 1)
        self.assertEqual(group["adaptive"]["qualityVsLight"]["estimate"], 1)
        self.assertEqual(group["fixed"]["questions"]["timeout"], 1)
        self.assertEqual(group["fixed"]["questions"]["correct"], 0)

    def test_streamed_reply_reassembles_text_and_reasoning(self):
        chunks = [
            {"choices": [{"index": 0, "delta": {"content": "private-", "reasoning": "17."}}]},
            {"choices": [{"index": 0, "delta": {"content": "shield", "reasoning": "8"}}]},
        ]
        raw = "".join("data: " + json.dumps(chunk) + "\n\n" for chunk in chunks)
        parsed = substantive_reply(wire_reply({"wireResponse": raw + "data: [DONE]\n"}))
        self.assertIn("private-shield", parsed)
        self.assertIn("17.8", parsed)

    def test_exact_f1_units_and_reference_shape(self):
        expected = {
            "f1Centroid": 0.8333,
            "f1Knn": 0.87,
            "precisionNoPositive": None,
            "sourcePage": 1,
            "chart": "comparison.png",
        }
        answer = json.dumps(
            {
                "f1Centroid": "83.33%",
                "f1Knn": 87,
                "precisionNoPositive": None,
                "sourcePage": True,
            }
        )
        self.assertEqual(
            exact_answer(answer, expected),
            {
                "f1Centroid": True,
                "f1Knn": False,
                "precisionNoPositive": True,
                "sourcePage": False,
                "chart": False,
            },
        )

    def test_shards_reproduce_full_design_permutations(self):
        universe = [f"{number:02d}" for number in range(1, 33)]
        cases = [{"id": case_id, "target": 2} for case_id in universe]
        full = ordered_options("run", cases, universe)
        shard = ordered_options("run", cases[7:9], universe)
        self.assertEqual(shard, {case["id"]: full[case["id"]] for case in cases[7:9]})
        self.assertEqual([order.index(2) for order in full.values()].count(0), 8)

    def test_resumed_history_keeps_success_and_only_calls_new_model(self):
        shell = {"kind": "choice", "system": "", "user": {}, "maxTokens": 20}
        keep, retry = {**shell, "id": "keep"}, {**shell, "id": "retry"}
        old_ok = {
            "id": "keep", "requestedModel": "deepseek-v4-pro", "servedModel": "deepseek-v4-pro",
            "status": "ok", "result": {"choice": 2},
        }
        old_error = {"id": "retry", "requestedModel": "deepseek-v4-pro", "status": "error"}

        def reply(_endpoint, model, _key, request, *_args):
            self.assertEqual(model, "deepseek-flash")
            self.assertEqual(request["id"], "retry")
            return {"id": request["id"], "requestedModel": model, "servedModel": model, "status": "ok",
                    "result": {"choice": 1}}

        with tempfile.TemporaryDirectory() as directory, patch("judge.ask_model", side_effect=reply) as ask:
            output = Path(directory) / "ledger.jsonl"
            output.write_text("\n".join(map(json.dumps, (old_ok, old_error))) + "\n")
            plan = {"jobs": [keep, retry], "orderSeed": "test"}
            with self.assertRaisesRegex(ValueError, "resume model differs"):
                run_blind_jobs(plan, output, "https://example.test", "deepseek-flash", None, 1, 1, 1, {})
            pending = run_blind_jobs(
                plan, output, "https://example.test", "deepseek-flash", None, 1, 1, 1, {},
                ("deepseek-v4-pro",),
            )
            self.assertEqual(pending, 0)
            self.assertEqual(ask.call_count, 1)
            records = read_records(output)
            self.assertEqual(records["keep"], old_ok)
            self.assertEqual(records["retry"]["servedModel"], "deepseek-flash")
            self.assertEqual(len(output.read_text().splitlines()), 3)

    def test_explicit_isolated_relay_and_https(self):
        self.assertTrue(allowed_endpoint("http://172.18.0.1:18931/v1/chat/completions"))
        self.assertTrue(allowed_endpoint("https://api.example.com/v1/chat/completions"))
        self.assertFalse(allowed_endpoint("http://app.example.com/v1/chat/completions"))
        self.assertFalse(allowed_endpoint("https://hidden@example.com/v1/chat/completions"))

    def test_unusable_judgments_stay_distinct_from_wrong_answers(self):
        result = score_run(fixture(), receipts(), {})
        self.assertEqual(result["groups"]["adaptive"]["classificationFinal"]["observed"], 0)
        self.assertEqual(result["groups"]["adaptive"]["score"]["observed"], 0)
        self.assertEqual(result["groups"]["fixed"]["questions"]["assigned"], 1)
        self.assertTrue(result["manualReview"])


if __name__ == "__main__":
    unittest.main()
