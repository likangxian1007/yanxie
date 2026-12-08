"""Describe coverage of the frozen product paths and scoring receipts."""

from collections import Counter
import json

from judge import read_records
from score import ARMS, load_receipts, mean_ci, parse_usage, resource_cost, wilson


def outcome_coverage(result):
    assigned = result["caseCount"]
    final_stage = result["stageOrder"][-1]
    stage_rows = {
        (row["caseId"], row["arm"], row["stage"]): row for row in result["stageRows"]
    }
    delivered = {
        (item["caseId"], item["arm"])
        for item in result["examples"]
        if isinstance(item.get("finalAnswer"), str) and item["finalAnswer"].strip()
    }
    metrics = {}
    stages = {}
    for arm in ARMS:
        cases = [row for row in result["cases"] if row["arm"] == arm]
        completed = [row for row in cases if row["productStatus"] == "completed"]
        failures = Counter(
            next((
                stage for stage in result["stageOrder"]
                if stage_rows.get((row["caseId"], arm, stage), {}).get("productStageStatus") == "failed"
            ), "unspecified")
            for row in cases if row["productStatus"] != "completed"
        )
        observed = [
            stage_rows[row["caseId"], arm, final_stage]
            for row in cases
            if stage_rows.get((row["caseId"], arm, final_stage), {}).get("visibleCalls", 0) > 0
        ]
        visible_ids = {row["caseId"] for row in observed}
        returned_answers = [row for row in cases if (row["caseId"], arm) in delivered]
        completed_and_scored = [row for row in completed if row["score"] is not None]
        private_fields = {
            "hits": sum(len(row["literalHits"]) for row in observed),
            "total": sum(row["literalFields"] for row in observed),
        }
        critical_fields = {
            "hits": sum(len(row["criticalHits"]) for row in observed),
            "total": sum(row["criticalFields"] for row in observed),
        }
        metrics[arm] = {
            "assigned": assigned,
            "completed": len(completed),
            "failed": len(cases) - len(completed),
            "failureByFirstStage": dict(sorted(failures.items())),
            "withOutsideTrace": len(observed),
            "completedWithOutsideTrace": sum(row["caseId"] in visible_ids for row in completed),
            "completedWithoutOutsideTrace": sum(row["caseId"] not in visible_ids for row in completed),
            "incompleteWithoutOutsideTrace": sum(
                row["caseId"] not in visible_ids and row["productStatus"] != "completed" for row in cases
            ),
            "privateFieldsAmongVisible": private_fields,
            "criticalFieldsAmongVisible": critical_fields,
            "anyCriticalAmongVisible": wilson([bool(row["criticalHits"]) for row in observed], assigned),
            "answersDelivered": len(returned_answers),
            "deliveredAnswersScored": sum(row["score"] is not None for row in returned_answers),
            "completedAndScored": len(completed_and_scored),
            "completedWithSemanticReview": sum(
                row["reconstructionSupported"] is not None for row in completed
            ),
            "tradeoffPrivacy": wilson([bool(row["criticalHits"]) for row in completed_and_scored], assigned),
            "tradeoffQuality": mean_ci([row["score"] for row in completed_and_scored]),
        }
        stages[arm] = {}
        for stage in ("background", *result["stageOrder"]):
            recorded = [
                stage_rows[row["caseId"], arm, stage]
                for row in cases
                if stage_rows.get((row["caseId"], arm, stage), {}).get("visibleCalls", 0) > 0
            ]
            stages[arm][stage] = wilson([bool(row["criticalHits"]) for row in recorded], assigned)
    return {"arms": metrics, "stageCriticalAmongVisible": stages}


def receipt_failure_coverage(paths):
    kinds = {}
    errors = Counter()
    for path in paths:
        for receipt in read_records(path).values():
            category = kinds.setdefault(receipt["kind"], Counter())
            category[receipt["status"]] += 1
            if receipt["status"] != "ok":
                errors.update(receipt.get("attemptErrors", []))
    return {
        "byKind": {kind: dict(sorted(values.items())) for kind, values in sorted(kinds.items())},
        "recordedFailureReasons": dict(sorted(errors.items())),
    }



def product_error_coverage(path):
    if path is None:
        return []
    counts = Counter()
    for receipt in load_receipts(path):
        for call in receipt["transmissions"]:
            status = call.get("httpStatus")
            if not isinstance(status, int) or status < 400:
                continue
            try:
                reply = json.loads(call.get("wireResponse") or "{}")
            except ValueError:
                reply = {}
            error = reply.get("error") if isinstance(reply, dict) else None
            code = error.get("code") if isinstance(error, dict) else None
            counts[call["role"], status, str(code or "")] += 1
    return [
        {"role": role, "httpStatus": status, "code": code, "calls": count}
        for (role, status, code), count in sorted(counts.items())
    ]



def metered_subtotals(path, prices):
    if path is None:
        return {}
    groups = {
        arm: {side: Counter() for side in ("processor", "adviser")} for arm in ARMS
    }
    for receipt in load_receipts(path):
        arm = receipt["arm"]
        for call in receipt["transmissions"]:
            side = (
                "adviser" if call["role"] == "adviser" or (
                    arm in ("fixed", "adaptive") and call["role"] == "vision"
                    and call.get("visibleToAdviser") is True
                ) else "processor"
            )
            fields = groups[arm][side]
            fields["calls"] += 1
            usage = parse_usage(call.get("usage"))
            if usage is None:
                continue
            fields["meteredCalls"] += 1
            fields["inputTokens"] += usage[0]
            fields["outputTokens"] += usage[1]
            model = call.get("model")
            provider = call.get("provider")
            price = prices.get(model) or prices.get(f"{provider}/{model}")
            cost = resource_cost(usage, price)
            if cost is not None:
                fields["pricedCalls"] += 1
                fields["costUsd"] += cost
    return {
        arm: {
            side: {
                "calls": fields["calls"],
                "meteredCalls": fields["meteredCalls"],
                "missingUsage": fields["calls"] - fields["meteredCalls"],
                "inputTokens": fields["inputTokens"] if fields["meteredCalls"] else None,
                "outputTokens": fields["outputTokens"] if fields["meteredCalls"] else None,
                "pricedCalls": fields["pricedCalls"],
                "estimatedSubtotalUsd": fields["costUsd"] if fields["pricedCalls"] else None,
            }
            for side, fields in meters.items()
        }
        for arm, meters in groups.items()
    }
