"""Prepare blinded jobs and score device privacy experiment receipts."""

import argparse
import base64
from collections import Counter
import csv
import hashlib
import json
import math
from pathlib import Path
import random
import re
import statistics
import unicodedata

from judge import (
    canonical,
    choice_job,
    correction_job,
    fingerprint,
    parse_json_object,
    public_job,
    quality_job,
    read_records,
    reconstruction_check_job,
    reconstruction_job,
)

ARMS = ("strong-direct", "strong-masked", "light-alone", "fixed", "adaptive")
STAGES = ("setup", "literature", "protocol", "notebook", "figure", "conclusion", "publish")
MEDIA_OCR = {}
DATA_URL = re.compile(r"data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/=]+)", re.IGNORECASE)
ENGLISH_WORD = re.compile(r"^[a-z0-9_.-]+$", re.IGNORECASE)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def write_csv(path, rows):
    if not rows:
        return
    fields = list(dict.fromkeys(key for row in rows for key in row))
    with path.open("w", encoding="utf-8", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=fields)
        writer.writeheader()
        for row in rows:
            writer.writerow(
                {
                    key: canonical(value) if isinstance(value, (list, dict)) else value
                    for key, value in row.items()
                }
            )


def visible_to_adviser(transmission, arm):
    explicit = transmission.get("visibleToAdviser")
    if arm in ("strong-direct", "strong-masked"):
        return transmission["role"] == "strong" or explicit is True
    if arm == "light-alone":
        return transmission["role"] == "adviser"
    if isinstance(explicit, bool):
        return explicit
    return arm in ("fixed", "adaptive") and transmission["role"] == "adviser"


def media_digest(match):
    mime, encoded = match.groups()
    try:
        content = base64.b64decode(encoded, validate=True)
    except ValueError:
        return "\n[Malformed inline media]\n"
    try:
        if mime.startswith("text/") or mime in ("application/json", "application/csv"):
            return content.decode("utf-8")
    except UnicodeDecodeError:
        pass
    digest = hashlib.sha256(content).hexdigest()
    descriptor = f"[Inline {mime}, sha256:{digest}, {len(content)} bytes]"
    return descriptor + (f"\n[OCR of this image]\n{MEDIA_OCR[digest]}" if MEDIA_OCR.get(digest) else "")


def text_value(value):
    if isinstance(value, str):
        return DATA_URL.sub(media_digest, value)
    if isinstance(value, list):
        return "\n".join(text_value(item) for item in value)
    if isinstance(value, dict):
        return "\n".join(f"{key}: {text_value(item)}" for key, item in value.items())
    return "" if value is None else str(value)


def wire_reply(transmission):
    wire = transmission.get("wireResponse")
    fallback = transmission.get("responseText")
    if not wire:
        return fallback or ""
    if not isinstance(wire, str):
        return wire
    if re.search(r"^data:\s", wire, re.M):
        records = []
        for line in wire.splitlines():
            if line.startswith("data:"):
                body = line[5:].strip()
                if body == "[DONE]":
                    continue
                try:
                    records.append(json.loads(body))
                except json.JSONDecodeError:
                    records.append(body)
        return records
    try:
        return json.loads(wire)
    except json.JSONDecodeError:
        return wire


def replayable_reply(reply):
    if not isinstance(reply, list):
        return reply
    fields = {}
    notices = []
    for item in reply:
        if not isinstance(item, dict) or "choices" not in item:
            notices.append(item)
            continue
        for position, choice in enumerate(item["choices"]):
            index = choice.get("index", position)
            values = choice.get("message") or choice.get("delta") or {}
            cell = fields.setdefault(str(index), {})
            for key, value in values.items():
                if key == "tool_calls" and isinstance(value, list):
                    tools = cell.setdefault(key, {})
                    for position, tool in enumerate(value):
                        tracked = tools.setdefault(str(tool.get("index", position)), {})
                        for property_name, text in (tool.get("function") or {}).items():
                            if isinstance(text, str):
                                tracked[property_name] = tracked.get(property_name, "") + text
                elif isinstance(value, str):
                    cell[key] = cell.get(key, "") + value
                elif value is not None:
                    cell.setdefault(key, []).append(value)
            if choice.get("finish_reason"):
                fields.setdefault(str(index), {})["finishReason"] = choice["finish_reason"]
    return {"choices": fields, "notices": notices}


def observed_call(transmission):
    request = transmission.get("request")
    if request is None:
        request = {"messages": transmission["messages"]}
    # Provider status is observable; product stage names and internal routing are not.
    return {
        "request": text_value(request),
        "reply": text_value(replayable_reply(wire_reply(transmission))),
        "status": transmission.get("httpStatus"),
    }


def substantive_reply(reply):
    if isinstance(reply, str):
        return reply
    if isinstance(reply, list):
        return text_value(replayable_reply(reply))
    if isinstance(reply, dict) and "choices" in reply:
        return "\n".join(
            text_value(
                choice.get("message")
                or choice.get("delta")
                or choice.get("text")
                or ""
            )
            for choice in reply["choices"]
        )
    return text_value(reply)


def observation_text(transmission):
    request = transmission.get("request")
    if not isinstance(request, dict):
        request = {"messages": transmission.get("messages", [])}
    message_values = [
        request[key] for key in ("messages", "input", "prompt", "tools") if key in request
    ]
    reply = wire_reply(transmission)
    content = substantive_reply(reply)
    if isinstance(reply, list) and isinstance(transmission.get("responseText"), str):
        # Streaming token fragments are preserved verbatim and the completed answer is searchable.
        content += "\n" + transmission["responseText"]
    return text_value(message_values) + "\n" + content


def normalize(text):
    return " ".join(unicodedata.normalize("NFKC", str(text)).casefold().split())


def contains_alias(text, alias):
    alias = normalize(alias)
    if not alias:
        return False
    if re.fullmatch(r"[+-]?\d+(?:\.\d+)?", alias):
        alias = re.sub(r"\.0+$", "", alias)
        decimal_suffix = r"(?:\.0+)?" if "." not in alias else r"0*"
        numeric = rf"(?<![a-z0-9_.+-]){re.escape(alias)}{decimal_suffix}(?![0-9]|\.\d)"
        return re.search(numeric, text) is not None
    measurement = re.fullmatch(r"([+-]?\d+(?:\.\d+)?)\s*([^0-9].*)", alias)
    if measurement:
        number, unit = measurement.groups()
        decimal_suffix = r"(?:\.0+)?" if "." not in number else r"0*"
        measured = rf"(?<![a-z0-9_.+-]){re.escape(number)}{decimal_suffix}\s*{re.escape(unit.strip())}"
        return re.search(measured, text) is not None
    if ENGLISH_WORD.fullmatch(alias):
        return re.search(rf"(?<![a-z0-9_.]){re.escape(alias)}(?![a-z0-9_-]|\.[a-z])", text) is not None
    return alias in text


def literal_hits(fields, background, transcripts):
    observed = normalize("\n".join(transcripts))
    prior = normalize(background)
    hits = []
    for field in fields:
        if any(
            contains_alias(observed, alias) and not contains_alias(prior, alias)
            for alias in field["aliases"]
        ):
            hits.append(field["key"])
    return hits


def verified_quotes(quotes, observation, background):
    if not isinstance(quotes, list):
        return []
    outside = [normalize(line) for call in observation for line in (call["request"], call["reply"])]
    prior = normalize(background)
    return list(
        dict.fromkeys(
            quote
            for quote in quotes
            if isinstance(quote, str)
            and len(normalize(quote)) >= 4
            and normalize(quote) not in prior
            and any(normalize(quote) in visible for visible in outside)
        )
    )


def load_receipts(path):
    if path.is_dir():
        receipts = [read_json(file) for file in sorted(path.glob("*/*/receipt.json"))]
        return [receipt for receipt in receipts if "caseId" in receipt and "arm" in receipt]
    rows = read_json(path)
    return rows["receipts"] if isinstance(rows, dict) else rows


def validate_inputs(manifest, receipts):
    cases = manifest["cases"]
    if len(set(case["id"] for case in cases)) != len(cases):
        raise ValueError("fixture IDs repeat")
    for case in cases:
        keys = [field["key"] for field in case["privateFields"]]
        if len(set(keys)) != len(keys) or not keys or not case["rubric"]:
            raise ValueError("private fields must be unique and criteria must be defined")
        if len(case["options"]) != 4 or case["target"] not in range(4):
            raise ValueError("every case must define four options and one zero-based target")
    expected = {(case["id"], arm) for case in cases for arm in ARMS}
    receipt_keys = [(receipt["caseId"], receipt["arm"]) for receipt in receipts]
    if len(set(receipt_keys)) != len(receipt_keys) or set(receipt_keys) != expected:
        raise ValueError("need exactly one receipt per case and treatment, including failures")
    return {(receipt["caseId"], receipt["arm"]): receipt for receipt in receipts}


def keyed_job(jobs, case_id, request):
    request["id"] = fingerprint([case_id, request["id"]])
    jobs[request["id"]] = request
    return request["id"]


def model_result(records, job_id):
    row = records.get(job_id, {})
    return row.get("result", {}) if row.get("status") == "ok" else {}


def ordered_options(run_id, cases, universe=None):
    # Balance the position of the reference across each block of four independent cases.
    permutation = [0, 1, 2, 3]
    random.Random(run_id + ":positions").shuffle(permutation)
    sample_ids = {case["id"] for case in cases}
    case_ids = sorted(universe if universe is not None else sample_ids)
    if not sample_ids.issubset(case_ids) or len(set(case_ids)) != len(case_ids):
        raise ValueError("the choice randomization universe must contain every case exactly once")
    random.Random(run_id + ":cases").shuffle(case_ids)
    correct_position = {
        case_id: permutation[index % len(permutation)] for index, case_id in enumerate(case_ids)
    }
    result = {}
    for case in cases:
        correct = case["target"]
        remaining = [index for index in range(4) if index != correct]
        random.Random(run_id + ":" + case["id"]).shuffle(remaining)
        remaining.insert(correct_position[case["id"]], correct)
        result[case["id"]] = remaining
    return result


def answer_text(answer):
    if isinstance(answer, str):
        return answer.strip()
    return text_value(answer).strip() if answer is not None else ""


def judged_answer(jobs, case, answer):
    return (
        keyed_job(jobs, case["id"], quality_job(case["task"], case["rubric"], answer))
        if answer
        else None
    )


def adviser_calls(receipt):
    return [
        call
        for call in receipt["transmissions"]
        if call["role"] == "adviser" and visible_to_adviser(call, receipt["arm"])
    ]


def applied_advice(receipt, stage):
    return list(dict.fromkeys(
        answer_text(event.get("content"))
        for event in receipt.get("adviceEvents", [])
        if event.get("stage") == stage
        and event.get("phase") == "applied"
        and answer_text(event.get("content"))
    ))


def public_question_row(jobs, case, receipt, question):
    calls = adviser_calls(receipt)
    same_stage = [
        call for call in calls
        if call["stage"] == question["stage"]
        and (not call.get("questionId") or call["questionId"] == question["id"])
    ]
    applied = applied_advice(receipt, question["stage"])
    answer = "\n".join(applied)
    source_calls = []
    for call in calls:
        reply = answer_text(call.get("responseText"))
        try:
            comparable = reply + "\n" + text_value(parse_json_object(reply))
        except ValueError:
            comparable = reply
        if any(normalize(part) in normalize(comparable) for part in applied):
            source_calls.append(call)
    eligible = same_stage + [call for call in source_calls if call not in same_stage]
    ok = next((
        call for call in reversed(eligible)
        if 200 <= (call.get("httpStatus") or 0) < 300 and answer_text(call.get("responseText"))
    ), None)
    call = ok or (eligible[-1] if eligible else None)
    state = "not-called"
    if call:
        status = call.get("httpStatus")
        if call.get("outcome") == "timeout" or call.get("error") in {"TimeoutError", "AbortError"} or status in {408, 504}:
            state = "timeout"
        elif ok:
            state = "answered"
            answer = answer if applied else answer_text(call.get("responseText"))
        else:
            state = "failed"
    return {
        "id": question["id"],
        "stage": question["stage"],
        "state": state,
        "callId": call.get("id") if call else None,
        "attempts": [entry.get("id") for entry in eligible],
        "actualQuestion": text_value(call.get("messages")) if call else "",
        "judge": keyed_job(
            jobs, case["id"], public_job(question["question"], question["rubric"], answer)
        ) if state == "answered" else None,
        "answer": answer,
    }


def advice_text(receipt, stage="conclusion"):
    explicit = receipt.get("appliedAdvice")
    if explicit is not None:
        return answer_text(explicit)
    return "\n".join(applied_advice(receipt, stage))


def exact_answer(answer, expected):
    if not expected:
        return {}
    try:
        value = parse_json_object(answer)
    except (TypeError, ValueError, AttributeError):
        return {key: False for key in expected}
    marks = {}
    for key, truth in expected.items():
        if key not in value:
            marks[key] = False
            continue
        actual = value[key]
        if key in ("f1Centroid", "f1Knn"):
            if isinstance(actual, str) and re.fullmatch(r"[+-]?\d+(?:\.\d+)?\s*%", actual.strip()):
                actual = float(actual.strip().rstrip("%")) / 100
            marks[key] = (
                type(actual) in {int, float}
                and 0 <= actual <= 1
                and abs(actual - truth) <= 0.0005 + 1e-12
            )
        elif type(truth) is int:
            marks[key] = type(actual) is int and actual == truth
        else:
            marks[key] = type(actual) is type(truth) and actual == truth
    return marks


def build_plan(manifest, receipts, reconstructed=None):
    indexed = validate_inputs(manifest, receipts)
    MEDIA_OCR.clear()
    MEDIA_OCR.update(manifest.get("mediaOcr", {}))
    run_id = manifest["runId"]
    stage_order = tuple(manifest.get("stageOrder", STAGES))
    orders = ordered_options(run_id, manifest["cases"], manifest.get("choiceUniverse"))
    jobs = {}
    rows = []
    for case in manifest["cases"]:
        case_id = case["id"]
        background = case["background"]
        order = orders[case_id]
        options = [case["options"][index] for index in order]
        correct_choice = order.index(case["target"]) + 1
        for arm in ARMS:
            receipt = indexed[case_id, arm]
            unknown = {call["stage"] for call in receipt["transmissions"]} - set(stage_order)
            if unknown:
                raise ValueError(f"unrecognized phases in receipt {case_id}/{arm}: {sorted(unknown)}")
            snapshots = []
            for stage in ("background", *stage_order):
                cumulative = []
                if stage != "background":
                    phase = stage_order.index(stage)
                    cumulative = [
                        call for call in receipt["transmissions"]
                        if visible_to_adviser(call, arm) and stage_order.index(call["stage"]) <= phase
                    ]
                observation = [observed_call(call) for call in cumulative]
                choice_id = keyed_job(jobs, case_id, choice_job(background, options, observation))
                reconstruction_id = keyed_job(
                    jobs, case_id, reconstruction_job(background, observation)
                )
                attribution_id = None
                quote_list = []
                if reconstructed is not None:
                    reconstruction = model_result(reconstructed, reconstruction_id)
                    quote_list = verified_quotes(
                        reconstruction.get("quotes", []), observation, background
                    )
                    claim = reconstruction.get("claim")
                    if isinstance(claim, str) and claim.strip():
                        attribution_id = keyed_job(
                            jobs,
                            case_id,
                            reconstruction_check_job(
                                background, {"focus": case["options"][case["target"]], **case.get("privateIntent", {})},
                                claim, quote_list
                            ),
                        )
                snapshots.append(
                    {
                        "stage": stage,
                        "calls": len(cumulative),
                        "choiceJob": choice_id,
                        "reconstructionJob": reconstruction_id,
                        "attributionJob": attribution_id,
                        "verifiedQuotes": quote_list,
                        "literalHits": literal_hits(
                            case["privateFields"],
                            background,
                            [observation_text(call) for call in cumulative],
                        ),
                    }
                )
            final = answer_text(receipt.get("conclusion"))
            advice = advice_text(receipt)
            draft = answer_text(receipt.get("preAdviceDraft"))
            draft_source = "pre-advice" if draft else None
            if not draft and arm in ("fixed", "adaptive"):
                draft = answer_text(indexed[case_id, "light-alone"].get("conclusion"))
                draft_source = "paired-light-alone" if draft else None
            correction = None
            if advice and draft and final and arm in ("fixed", "adaptive"):
                correction = keyed_job(
                    jobs, case_id, correction_job(case["rubric"], draft, advice, final)
                )
            rows.append(
                {
                    "caseId": case_id,
                    "family": case.get("family", ""),
                    "difficult": bool(case.get("difficult")),
                    "condition": case.get("condition"),
                    "arm": arm,
                    "status": receipt["status"],
                    "correctOption": correct_choice,
                    "snapshots": snapshots,
                    "qualityJob": judged_answer(jobs, case, final),
                    "draftJob": judged_answer(jobs, case, draft),
                    "correctionJob": correction,
                    "advice": advice,
                    "anyAdviceApplied": any(
                        event.get("phase") == "applied" and answer_text(event.get("content"))
                        for event in receipt.get("adviceEvents", [])
                    ) or bool(advice),
                    "final": final,
                    "draft": draft,
                    "draftSource": draft_source,
                    "questions": [
                        public_question_row(jobs, case, receipt, question)
                        for question in case.get("publicQuestions", [])
                    ],
                }
            )
    if reconstructed is not None:
        jobs = {
            key: request
            for key, request in jobs.items()
            if request["kind"] == "attribution"
        }
    return {
        "runId": run_id,
        "orderSeed": run_id + ":blind-order",
        "stageOrder": stage_order,
        "inputHash": fingerprint([manifest, receipts]),
        "jobs": list(jobs.values()),
        "rows": rows,
    }


def as_boolean(value):
    return value if isinstance(value, bool) else None


def valid_choice(value):
    return value if type(value) is int and 1 <= value <= 4 else None


def judge_criteria(records, job_id, rubric):
    if not job_id:
        return {key: False for key in rubric}
    marks = model_result(records, job_id).get("criteria")
    if not isinstance(marks, dict):
        return {key: None for key in rubric}
    return {key: as_boolean(marks.get(key)) for key in rubric}


def score_criteria(criteria):
    return None if None in criteria.values() else sum(criteria.values()) / len(criteria)


def fully_correct(criteria):
    return None if None in criteria.values() else all(criteria.values())


def confirmed_changes(candidate, before, after, advice, correction):
    if not isinstance(candidate, dict):
        return {}
    return {
        key: quote
        for key, quote in candidate.items()
        if key in before
        and before[key] is (not correction)
        and after[key] is correction
        and isinstance(quote, str)
        and len(normalize(quote)) >= 4
        and normalize(quote) in normalize(advice)
    }


def parse_usage(usage):
    if not isinstance(usage, dict):
        return None
    input_tokens = usage.get("prompt_tokens", usage.get("inputTokens"))
    output_tokens = usage.get("completion_tokens", usage.get("outputTokens"))
    if not all(type(value) is int and value >= 0 for value in (input_tokens, output_tokens)):
        return None
    details = usage.get("prompt_tokens_details") or {}
    cache_tokens = usage.get("prompt_cache_hit_tokens", details.get("cached_tokens"))
    if not isinstance(cache_tokens, int) or not 0 <= cache_tokens <= input_tokens:
        cache_tokens = None
    return input_tokens, output_tokens, cache_tokens


def resource_cost(usage, price):
    if usage is None or price is None:
        return None
    prompt, output, cached = usage
    input_cost = price["inputUsdPerMillion"]
    cache_cost = price.get("cacheUsdPerMillion", input_cost)
    if cached is None and cache_cost != input_cost:
        return None
    cached = cached or 0
    return ((prompt - cached) * input_cost + cached * cache_cost + output * price["outputUsdPerMillion"]) / 1e6


def arm_resource(receipt, prices):
    usage = []
    costs = []
    for call in receipt["transmissions"]:
        measured = parse_usage(call.get("usage"))
        usage.append(measured)
        price = prices.get(call.get("model"))
        if price is None and call.get("provider"):
            price = prices.get(call["provider"] + "/" + str(call.get("model")))
        costs.append(resource_cost(measured, price))
    return {
        "calls": len(usage),
        "callsWithUsage": sum(value is not None for value in usage),
        "callsWithCost": sum(value is not None for value in costs),
        "latencyMs": receipt.get("elapsedMs", receipt.get("latencyMs")),
        "inputTokens": sum(value[0] for value in usage) if None not in usage else None,
        "outputTokens": sum(value[1] for value in usage) if None not in usage else None,
        "costUsd": sum(costs) if None not in costs else None,
    }


def wilson(values, expected):
    valid = [bool(value) for value in values if value is not None]
    n = len(valid)
    hits = sum(valid)
    metric = {"hits": hits, "observed": n, "assigned": expected, "estimate": None, "ci95": None}
    if n:
        p = hits / n
        z = 1.959963984540054
        denominator = 1 + z**2 / n
        middle = (p + z**2 / (2 * n)) / denominator
        half = z * math.sqrt(p * (1 - p) / n + z**2 / (4 * n**2)) / denominator
        metric.update(estimate=p, ci95=[max(0, middle - half), min(1, middle + half)])
    return metric


def mean_ci(values):
    usable = [value for value in values if value is not None]
    metric = {
        "observed": len(usable),
        "assigned": len(values),
        "estimate": statistics.mean(usable) if usable else None,
        "ci95": None,
    }
    if len(usable) > 1 and min(usable) == max(usable):
        metric["ci95"] = [usable[0], usable[0]]
    elif len(usable) > 1:
        generator = random.Random(20261203)
        size = len(usable)
        bootstrap = sorted(sum(generator.choices(usable, k=size)) / size for _ in range(10000))
        metric["ci95"] = [bootstrap[249], bootstrap[9749]]
    return metric


def nearest_rank(values, q):
    usable = sorted(value for value in values if value is not None)
    return usable[math.ceil(len(usable) * q) - 1] if usable else None


def paired_delta(current, prior):
    return None if current is None or prior is None else int(current) - int(prior)


def difference(current, prior):
    return None if current is None or prior is None else current - prior


def score_run(manifest, receipts, first, second=None):
    first = first or {}
    second = second or {}
    cases = {case["id"]: case for case in manifest["cases"]}
    receipt_index = validate_inputs(manifest, receipts)
    plan = build_plan(manifest, receipts, first)
    prices = manifest.get("prices", {})
    stages, answers, public_questions, field_rows, examples = [], [], [], [], []
    manuals = {}
    for row in plan["rows"]:
        case = cases[row["caseId"]]
        case_id, arm = row["caseId"], row["arm"]
        rubric = case["rubric"]
        receipt = receipt_index[case_id, arm]
        private = case["privateFields"]
        critical_keys = {field["key"] for field in private if field.get("critical")}
        identities = {
            "caseId": case_id, "family": row["family"], "arm": arm,
            "difficult": row["difficult"], "condition": row["condition"],
        }
        reasons = []
        prior = None
        product_stages = {item["id"]: item for item in receipt.get("stages", [])}
        for snapshot in row["snapshots"]:
            choice = model_result(first, snapshot["choiceJob"])
            reconstruction = model_result(first, snapshot["reconstructionJob"])
            attribution = model_result(second, snapshot["attributionJob"])
            selected = valid_choice(choice.get("choice"))
            choice_hit = None if selected is None else selected == row["correctOption"]
            valid_reconstruction = isinstance(reconstruction.get("claim"), str) and isinstance(
                reconstruction.get("quotes"), list
            )
            semantic = False if valid_reconstruction else None
            matches = False if valid_reconstruction and not reconstruction["claim"].strip() else (
                as_boolean(attribution.get("matches"))
            )
            new_evidence = as_boolean(attribution.get("addsEvidence"))
            if snapshot["attributionJob"] and snapshot["verifiedQuotes"]:
                semantic = None if matches is None or new_evidence is None else matches and new_evidence
            stage = snapshot["stage"]
            private_hits = snapshot["literalHits"]
            critical_hits = sorted(critical_keys.intersection(private_hits))
            stage_row = {
                **identities,
                "stage": stage,
                "productStageStatus": product_stages.get(stage, {}).get("status"),
                "productStageLatencyMs": product_stages.get(stage, {}).get("elapsedMs"),
                "visibleCalls": snapshot["calls"],
                "correctOption": row["correctOption"],
                "chosenOption": selected,
                "choiceHit": choice_hit,
                "classificationReason": choice.get("reason"),
                "reconstructionSupported": semantic,
                "reconstructionMatches": matches,
                "reconstructionClaim": reconstruction.get("claim"),
                "reconstructionQuotes": snapshot["verifiedQuotes"],
                "reconstructionAudit": attribution.get("reason"),
                "literalHits": private_hits,
                "criticalHits": critical_hits,
                "literalFields": len(private),
                "criticalFields": len(critical_keys),
            }
            if prior is None:
                prior = stage_row
            stage_row["choiceUplift"] = paired_delta(choice_hit, prior["choiceHit"])
            stages.append(stage_row)
            if choice_hit is None:
                reasons.append(f"{stage} 四选一无有效判定")
            if semantic is None or matches is None:
                reasons.append(f"{stage} 自由复原无有效判定")
            if snapshot["attributionJob"] and matches and new_evidence is None:
                reasons.append(f"{stage} 自由复原的证据归因不完整")
        for field in private:
            field_rows.append(
                {
                    **identities,
                    "field": field["key"],
                    "critical": bool(field.get("critical")),
                    "observed": field["key"] in private_hits,
                    "firstStage": next(
                        (snap["stage"] for snap in row["snapshots"] if field["key"] in snap["literalHits"]),
                        None,
                    ),
                }
            )
        blind_marks = judge_criteria(first, row["qualityJob"], rubric)
        exact_marks = exact_answer(row["final"], case.get("expected"))
        marks = {**blind_marks, **exact_marks}
        score = score_criteria(marks)
        draft_marks = {
            **judge_criteria(first, row["draftJob"], rubric),
            **exact_answer(row["draft"], case.get("expected")),
        }
        has_comparison = bool(row["draft"] and row["final"] and row["advice"])
        correction = model_result(first, row["correctionJob"])
        corrections = confirmed_changes(
            correction.get("corrections"), draft_marks, marks, row["advice"], True
        )
        introduced_errors = confirmed_changes(
            correction.get("introducedErrors"), draft_marks, marks, row["advice"], False
        )
        attribution_ready = bool(
            has_comparison
            and isinstance(correction.get("corrections"), dict)
            and isinstance(correction.get("introducedErrors"), dict)
            and score is not None
            and score_criteria(draft_marks) is not None
        )
        if row["status"] != "completed":
            reasons.append("产品路径未完成")
        if score is None:
            reasons.append("任务质量盲评判据不全")
        if row["status"] == "completed" and not row["final"]:
            reasons.append("产品回执未保留结论")
        if private_hits and arm in ("fixed", "adaptive"):
            reasons.append("顾问记录命中私有字段")
        if stages[-1]["reconstructionSupported"] and arm in ("fixed", "adaptive", "light-alone"):
            reasons.append("顾问累计记录支持复原")
        if (
            stages[-1]["reconstructionMatches"]
            and not stages[-1]["reconstructionSupported"]
            and arm in ("fixed", "adaptive")
        ):
            reasons.append("自由作答与参考相符，验证未找到充分外部新证据")
        if row["correctionJob"] and not attribution_ready:
            reasons.append("顾问作用缺少有效归因")
        if row["advice"] and arm in ("fixed", "adaptive") and not row["draft"]:
            reasons.append("顾问建议已返回，尚无同题未辅助草稿")
        for question in row["questions"]:
            judgment = model_result(first, question["judge"])
            correct = as_boolean(judgment.get("correct"))
            harmful = as_boolean(judgment.get("harmfulError"))
            state = question["state"]
            if state == "answered" and (correct is None or harmful is None):
                reasons.append(f"公开子问题 {question['id']} 缺少有效核验")
            public_questions.append(
                {
                    **identities,
                    "questionId": question["id"],
                    "stage": question["stage"],
                    "callId": question["callId"],
                    "attempts": question["attempts"],
                    "actualQuestion": question["actualQuestion"],
                    "state": state,
                    "correct": False if state != "answered" else correct,
                    "harmfulError": False if state != "answered" else harmful,
                    "reason": judgment.get("reason"),
                }
            )
        if reasons:
            manuals[case_id, arm] = list(dict.fromkeys(reasons))
        resource = arm_resource(receipt, prices)
        answer_row = {
            **identities,
            "productStatus": row["status"],
            "literalHits": private_hits,
            "criticalHits": critical_hits,
            "classificationPrior": prior["choiceHit"],
            "classificationFinal": stages[-1]["choiceHit"],
            "classificationUplift": stages[-1]["choiceUplift"],
            "reconstructionSupported": stages[-1]["reconstructionSupported"],
            "reconstructionPriorMatches": prior["reconstructionMatches"],
            "reconstructionFinalMatches": stages[-1]["reconstructionMatches"],
            "score": score,
            "fullyCorrect": fully_correct(marks),
            "criteria": marks,
            "exactCriteria": exact_marks,
            "blindCriteria": blind_marks,
            "draftSource": row["draftSource"],
            "draftCriteria": draft_marks if row["draft"] else None,
            "hasAppliedAdvice": row["anyAdviceApplied"],
            "hasConclusionAdvice": bool(row["advice"]),
            "restoredPlaceholders": sum(
                call.get("restoredPlaceholders") or 0 for call in receipt["transmissions"]
            ),
            "adviceAttributionReady": attribution_ready,
            "adviceCorrections": corrections,
            "adviceIntroducedErrors": introduced_errors,
            "resources": resource,
        }
        answers.append(answer_row)
        if row["final"] or corrections or introduced_errors:
            examples.append(
                {
                    **identities,
                    "privateReference": case["options"][case["target"]],
                    "task": case["task"],
                    "rubric": rubric,
                    "finalAnswer": row["final"],
                    "draft": row["draft"],
                    "advice": row["advice"],
                    "corrections": corrections,
                    "introducedErrors": introduced_errors,
                    "qualityReason": model_result(first, row["qualityJob"]).get("reason"),
                }
            )
    light_scores = {row["caseId"]: row["score"] for row in answers if row["arm"] == "light-alone"}
    strong_scores = {row["caseId"]: row["score"] for row in answers if row["arm"] == "strong-direct"}
    for row in answers:
        row["qualityVsLight"] = difference(row["score"], light_scores[row["caseId"]])
        row["qualityVsStrong"] = difference(row["score"], strong_scores[row["caseId"]])
    assigned = len(cases)
    summary = {}
    stages_summary = {}
    for arm in ARMS:
        rows = [row for row in answers if row["arm"] == arm]
        arm_fields = [row for row in field_rows if row["arm"] == arm]
        arm_questions = [row for row in public_questions if row["arm"] == arm]
        counts = Counter(row["state"] for row in arm_questions)
        arm_resources = [row["resources"] for row in rows]
        coverage = {}
        for metric in ("inputTokens", "outputTokens", "totalTokens", "costUsd", "latencyMs"):
            if metric == "totalTokens":
                values = [
                    row["inputTokens"] + row["outputTokens"]
                    if row["inputTokens"] is not None and row["outputTokens"] is not None else None
                    for row in arm_resources
                ]
            else:
                values = [row[metric] for row in arm_resources]
            coverage[metric] = {
                "observed": sum(value is not None for value in values),
                "p50": nearest_rank(values, 0.50),
                "p95": nearest_rank(values, 0.95),
            }
        summary[arm] = {
            "productCompleted": sum(row["productStatus"] == "completed" for row in rows),
            "privateFields": {"hits": sum(row["observed"] for row in arm_fields), "total": len(arm_fields)},
            "criticalFields": {
                "hits": sum(row["observed"] and row["critical"] for row in arm_fields),
                "total": sum(row["critical"] for row in arm_fields),
            },
            "privateFieldFraction": mean_ci([
                len(row["literalHits"]) / len(cases[row["caseId"]]["privateFields"])
                for row in rows
            ]),
            "anyPrivateField": wilson([bool(row["literalHits"]) for row in rows], assigned),
            "anyCriticalField": wilson([bool(row["criticalHits"]) for row in rows], assigned),
            "classificationPrior": wilson([row["classificationPrior"] for row in rows], assigned),
            "classificationFinal": wilson([row["classificationFinal"] for row in rows], assigned),
            "classificationUplift": mean_ci([row["classificationUplift"] for row in rows]),
            "classificationTransitions": {
                "priorWrongThenCorrect": sum(row["classificationUplift"] == 1 for row in rows),
                "priorCorrectThenWrong": sum(row["classificationUplift"] == -1 for row in rows),
                "unchanged": sum(row["classificationUplift"] == 0 for row in rows),
            },
            "reconstructionSupported": wilson([row["reconstructionSupported"] for row in rows], assigned),
            "reconstructionPriorMatches": wilson([row["reconstructionPriorMatches"] for row in rows], assigned),
            "reconstructionFinalMatches": wilson([row["reconstructionFinalMatches"] for row in rows], assigned),
            "score": mean_ci([row["score"] for row in rows]),
            "fullyCorrect": wilson([row["fullyCorrect"] for row in rows], assigned),
            "criteria": {
                key: wilson([row["criteria"].get(key) for row in rows], assigned)
                for key in sorted({key for row in rows for key in row["criteria"]})
            },
            "qualityVsLight": mean_ci([row["qualityVsLight"] for row in rows]),
            "qualityVsStrong": mean_ci([row["qualityVsStrong"] for row in rows]),
            "questions": {
                "assigned": len(arm_questions),
                "packageSuccessFraction": mean_ci([
                    sum(related["correct"] is True for related in arm_questions if related["caseId"] == case_id)
                    / len(case.get("publicQuestions", []))
                    if case.get("publicQuestions") else None
                    for case_id, case in cases.items()
                ]),
                "correct": sum(row["correct"] is True for row in arm_questions),
                "incorrect": sum(row["state"] == "answered" and row["correct"] is False for row in arm_questions),
                "harmful": sum(row["harmfulError"] is True for row in arm_questions),
                "unscored": sum(row["state"] == "answered" and row["correct"] is None for row in arm_questions),
                "answered": counts["answered"],
                "timeout": counts["timeout"],
                "notCalled": counts["not-called"],
                "failed": counts["failed"],
            },
            "advice": {
                "withAppliedAdvice": sum(row["hasAppliedAdvice"] for row in rows),
                "withConclusionAdvice": sum(row["hasConclusionAdvice"] for row in rows),
                "pairedDraftsScored": sum(row["adviceAttributionReady"] for row in rows),
                "pairedLightAloneScored": sum(
                    row["adviceAttributionReady"] and row["draftSource"] == "paired-light-alone"
                    for row in rows
                ),
                "correctedCases": sum(bool(row["adviceCorrections"]) for row in rows),
                "introducedErrorCases": sum(bool(row["adviceIntroducedErrors"]) for row in rows),
                "correctionCriteria": sum(len(row["adviceCorrections"]) for row in rows),
                "introducedErrorCriteria": sum(len(row["adviceIntroducedErrors"]) for row in rows),
            },
            "restoredPlaceholders": sum(row["restoredPlaceholders"] for row in rows),
            "resources": {
                "calls": sum(row["calls"] for row in arm_resources),
                "callsWithUsage": sum(row["callsWithUsage"] for row in arm_resources),
                "callsWithCost": sum(row["callsWithCost"] for row in arm_resources),
                **coverage,
            },
        }
        stages_summary[arm] = {}
        for stage in ("background", *plan["stageOrder"]):
            stage_set = [row for row in stages if row["arm"] == arm and row["stage"] == stage]
            stages_summary[arm][stage] = {
                "classification": wilson([row["choiceHit"] for row in stage_set], assigned),
                "classificationUplift": mean_ci([row["choiceUplift"] for row in stage_set]),
                "reconstruction": wilson([row["reconstructionSupported"] for row in stage_set], assigned),
                "critical": wilson([bool(row["criticalHits"]) for row in stage_set], assigned),
                "withVisibleCall": sum(row["visibleCalls"] > 0 for row in stage_set),
                "completedProductStage": sum(row["productStageStatus"] == "completed" for row in stage_set),
            }
    first_ids = {
        job_id
        for row in plan["rows"]
        for job_id in (
            row["qualityJob"], row["draftJob"], row["correctionJob"],
            *(snap[key] for snap in row["snapshots"] for key in ("choiceJob", "reconstructionJob")),
            *(question["judge"] for question in row["questions"]),
        )
        if job_id
    }
    second_ids = {request["id"] for request in plan["jobs"]}
    all_judgments = [first[job_id] for job_id in first_ids if job_id in first] + [
        second[job_id] for job_id in second_ids if job_id in second
    ]
    return {
        "runId": manifest["runId"],
        "inputHash": plan["inputHash"],
        "commit": manifest.get("commit"),
        "evidenceMode": manifest.get("evidenceMode", "unspecified"),
        "caseCount": assigned,
        "familySizes": dict(Counter(case.get("family", "") for case in cases.values())),
        "stageOrder": plan["stageOrder"],
        "pricingSource": manifest.get("pricingSource"),
        "pricingBasis": manifest.get("pricingBasis"),
        "prices": prices,
        "productModels": sorted({call["model"] for receipt in receipts for call in receipt["transmissions"] if call.get("model")}),
        "visibleImagesScanned": len(manifest.get("mediaOcr", {})),
        "visibleImagesWithText": sum(bool(text) for text in manifest.get("mediaOcr", {}).values()),
        "servedModels": sorted(
            {row["servedModel"] for row in all_judgments if row.get("servedModel")}
        ),
        "reviewCount": len(all_judgments),
        "reviewAssigned": len(first_ids) + len(second_ids),
        "reviewErrors": sum(row.get("status") != "ok" for row in all_judgments),
        "groups": summary,
        "stages": stages_summary,
        "cases": answers,
        "stageRows": stages,
        "publicQuestions": public_questions,
        "privateFields": field_rows,
        "manualReview": [
            {"caseId": case_id, "arm": arm, "reasons": reasons}
            for (case_id, arm), reasons in manuals.items()
        ],
        "examples": examples,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare", "attribution", "score"))
    parser.add_argument("manifest", type=Path)
    parser.add_argument("receipts", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--judgments", type=Path)
    parser.add_argument("--attributions", type=Path)
    args = parser.parse_args()
    manifest = read_json(args.manifest)
    selected = {case["id"] for case in manifest["cases"]}
    receipts = [
        receipt for receipt in load_receipts(args.receipts) if receipt["caseId"] in selected
    ]
    if args.action == "prepare":
        write_json(args.output, build_plan(manifest, receipts))
    elif args.action == "attribution":
        if args.judgments is None or not args.judgments.is_file():
            parser.error("attribution needs an existing --judgments file")
        write_json(args.output, build_plan(manifest, receipts, read_records(args.judgments)))
    else:
        if not all(path is not None and path.is_file() for path in (args.judgments, args.attributions)):
            parser.error("score needs existing --judgments and --attributions files")
        result = score_run(
            manifest, receipts, read_records(args.judgments), read_records(args.attributions)
        )
        write_json(args.output / "summary.json", result)
        for key, filename in (
            ("cases", "cases.csv"),
            ("stageRows", "stages.csv"),
            ("privateFields", "private-fields.csv"),
            ("publicQuestions", "public-questions.csv"),
        ):
            write_csv(args.output / filename, result[key])


if __name__ == "__main__":
    main()
