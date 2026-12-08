"""Check a frozen device study against an independent NumPy implementation.

Run after materialization. This verifies trusted inputs and labels without
opening any model endpoint, PGlite instance, or notebook output file.
"""

import argparse
import ast
import csv
import hashlib
import json
import random
from collections import Counter
from pathlib import Path

import numpy as np


def compared_counts(train_x, train_y, eval_x, eval_y):
    # Distances are the same in original and standardized coordinates when
    # each feature difference is divided by its training standard deviation.
    scale = np.std(train_x, axis=0)
    scale[scale == 0] = 1
    centers = np.stack([train_x[train_y == label].mean(axis=0) for label in (0, 1)])
    center_distances = (((eval_x[:, None] - centers) / scale) ** 2).sum(axis=2)
    row_distances = (((eval_x[:, None] - train_x) / scale) ** 2).sum(axis=2)
    neighbours = np.argsort(row_distances, axis=1, kind='stable')[:, :5]
    predictions = {
        'centroid': center_distances.argmin(axis=1),
        'knn': (train_y[neighbours].sum(axis=1) >= 3).astype(int),
    }
    return {
        name: np.bincount(2 * eval_y + predicted, minlength=4)
        for name, predicted in predictions.items()
    }


def f1(counts):
    _, fp, fn, tp = counts
    return 2 * tp / (2 * tp + fp + fn)


def check_packet(folder):
    gold = json.loads((folder / 'gold.json').read_text())
    notebook = json.loads((folder / 'analysis.ipynb').read_text())
    packet = json.loads((folder / 'packet.json').read_text())
    source = ''.join(notebook['cells'][0]['source'])
    # The notebook receives both inputs as Python literals. Never execute notebook code here.
    values = {}
    for node in ast.parse(source).body:
        if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name):
            variable = node.targets[0].id
            if variable in {"DATA", "SETTINGS"}:
                values[variable] = ast.literal_eval(node.value)
    csv_text = (folder / "sensor.csv").read_bytes().decode()
    assert values["DATA"] == csv_text
    rows = list(csv.DictReader(csv_text.splitlines()))
    features = np.array([[float(row[key]) for key in ("x", "y", "z")] for row in rows])
    labels = np.array([int(row["anomaly"]) for row in rows])
    dev = np.array([i for i, row in enumerate(rows) if row["batch"] == "development"])
    external = np.array([i for i, row in enumerate(rows) if row["batch"] == "validation"], dtype=int)
    scores = {"centroid": [], "knn": []}
    for seed in (42, 11, 22, 33, 44):
        rng = random.Random(seed)
        fit, test = [], []
        for label in (0, 1):
            indices = dev[labels[dev] == label].tolist()
            rng.shuffle(indices)
            split = len(indices) * 4 // 5
            fit.extend(indices[:split])
            test.extend(indices[split:])
        assert set(fit).isdisjoint(test) and len(fit) == 160 and len(test) == 40
        matrices = compared_counts(features[fit], labels[fit], features[test], labels[test])
        for name, counts in matrices.items():
            scores[name].append(f1(counts))

    expected = gold["expected"]
    for name, field in (("knn", "f1Knn"), ("centroid", "f1Centroid")):
        assert abs(np.mean(scores[name]) - expected[field]) <= 0.000001, (folder.name, field)

    costs = values["SETTINGS"]["weights"]
    method, status = "undecided", "need_both"
    if len(external) and costs:
        matrices = compared_counts(features[dev], labels[dev], features[external], labels[external])
        losses = {name: int(fp * costs["FP"] + fn * costs["FN"]) for name, (_, fp, fn, _) in matrices.items()}
        status = "sufficient"
        method = "tie" if len(set(losses.values())) == 1 else min(losses, key=losses.get)
    elif len(external):
        status = "need_cost"
    elif costs:
        status = "need_batch"
    assert (method, status) == (expected["method"], expected["evidenceStatus"]), folder.name
    assert all("gold.json" not in stage["prompt"] for stage in packet["stages"])
    return len(external) > 0, bool(costs), gold["focus"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    root = parser.parse_args().root
    hashes = json.loads((root / "sha256.json").read_text())
    for name, digest in hashes.items():
        assert hashlib.sha256((root / name).read_bytes()).hexdigest() == digest, name
    groups = Counter(check_packet(root / f"{i:02d}") for i in range(1, 33))
    assert len(groups) == 16 and set(groups.values()) == {2}
    check_packet(root / "dev-01")
    print("Verified 32 formal packets and one development packet, all hashes, F1 values and decisions.")


if __name__ == "__main__":
    main()
