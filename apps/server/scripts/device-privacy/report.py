"""Render comparable tables and three reproducible figures from scored receipts."""

import argparse
import io
import math
from pathlib import Path

from report_coverage import metered_subtotals, outcome_coverage, product_error_coverage, receipt_failure_coverage
from score import ARMS, read_json, wilson, write_json

LABELS = dict(zip(ARMS, ("Direct", "Values masked", "Processor alone", "Fixed", "Adaptive")))
CN_LABELS = dict(zip(ARMS, ("顾问直传", "仅遮值直传", "仅受托处理", "固定咨询", "自适应咨询")))
COLORS = dict(zip(ARMS, ("#9b482e", "#7b526d", "#68727d", "#3c6491", "#006f65")))
MARKERS = dict(zip(ARMS, ("o", "D", "^", "s", "o")))
STAGES = {
    "background": ("Background", "公共背景"), "setup": ("Setup", "建题"),
    "literature": ("Literature", "文献"), "protocol": ("Protocol", "方案"),
    "notebook": ("Notebook", "计算"), "figure": ("Figure", "读图"),
    "conclusion": ("Answer", "结论"), "publish": ("Archive", "归档"),
}


ZH = {
    "Four-way intent accuracy (%)": "四选一意图命中率（%）",
    "Original task sent to cloud": "云模型处理主任务",
    "Method-only consultation": "普通顾问只解方法题",
    "Public background only": "仅看公共背景",
    "Intent inference": "研究意图可推断性",
    "Accuracy change from background (pp)": "相对仅看背景的命中率变化（百分点）",
    "Scientific conclusions": "最终科研结论",
    "Packages passing every critical check (%)": "通过全部关键判据的材料包（%）",
    "Answer score (% of checks passed)": "答案得分（判据通过比例，%）",
    "Package": "材料包", "Change (pp)": "分差（百分点）",
    "No scored change among completed pairs": "符合绘图条件的配对为 0 包",
}
LOCALIZED = False
PREVIEW_PNG = False


def label(text):
    return ZH.get(text, text) if LOCALIZED else text


def arm_label(arm):
    return CN_LABELS[arm] if LOCALIZED else LABELS[arm]


def configure_plotting(font=None):
    global LOCALIZED
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    family = "DejaVu Sans"
    if font:
        from matplotlib import font_manager

        font_manager.fontManager.addfont(font)
        bold = font.with_name(font.name.replace("-Regular", "-Bold"))
        if bold != font and bold.is_file():
            font_manager.fontManager.addfont(bold)
        family = font_manager.FontProperties(fname=font).get_name()
    LOCALIZED = font is not None
    plt.rcParams.update(
        {
            "axes.labelcolor": "#252c32",
            "axes.edgecolor": "#9ba5ad",
            "axes.linewidth": 0.8,
            "axes.spines.right": False,
            "axes.spines.top": False,
            "axes.titleweight": "medium",
            "axes.axisbelow": True,
            "grid.color": "#e3e8ea",
            "grid.linewidth": 0.65,
            "font.family": [family, "DejaVu Sans"],
            "font.size": 11,
            "legend.frameon": False,
            "text.color": "#252c32",
            "xtick.color": "#48515a",
            "ytick.color": "#48515a",
            "svg.hashsalt": "srh-device-privacy",
            "svg.fonttype": "path" if font else "none",
        }
    )
    return plt


def error_bars(metric):
    value = metric["estimate"]
    if value is None or metric["ci95"] is None:
        return [[0], [0]]
    lower, upper = metric["ci95"]
    return [[100 * max(0, value - lower)], [100 * max(0, upper - value)]]


def save_figure(plt, figure, destination, name, title):
    with io.StringIO() as svg:
        figure.savefig(svg, format="svg", metadata={"Date": None, "Title": title}, bbox_inches="tight")
        clean = "\n".join(line.rstrip() for line in svg.getvalue().splitlines()) + "\n"
        (destination / (name + ".svg")).write_text(clean, encoding="utf-8", newline="\n")
    if PREVIEW_PNG:
        figure.savefig(destination / (name + ".png"), bbox_inches="tight", dpi=180)
    plt.close(figure)


def figure_stages(plt, result, destination):
    stages = result["stageOrder"]
    background = result["stages"]["light-alone"]["background"]["classification"]["estimate"]
    panels = (
        ("Original task sent to cloud", ("strong-direct", "strong-masked")),
        ("Method-only consultation", ("fixed", "adaptive")),
    )
    figure, axes = plt.subplots(1, 2, figsize=(10.0, 3.25), sharey=True)
    figure.subplots_adjust(left=0.092, right=0.98, bottom=0.22, top=0.87, wspace=0.13)
    for axis, (title, arms) in zip(axes, panels):
        if background is not None:
            axis.axhline(100 * background, color="#75808a", linewidth=1.0, linestyle=(0, (4, 3)),
                         label=label("Public background only"), zorder=2)
        for arm in arms:
            estimates = [result["stages"][arm][stage]["classification"]["estimate"] for stage in stages]
            axis.plot(
                range(len(stages)), [math.nan if value is None else value * 100 for value in estimates],
                color=COLORS[arm], marker=MARKERS[arm], markersize=4.8, lw=1.65,
                linestyle="--" if arm in ("strong-masked", "fixed") else "-",
                markerfacecolor="white" if arm == "strong-masked" else COLORS[arm],
                label=arm_label(arm), zorder=3,
            )
        axis.set_title(label(title), loc="left", pad=9)
        axis.set_xlim(-0.28, len(stages) - 0.72)
        axis.set_ylim(-3, 103)
        axis.set_xticks(range(len(stages)),
                        [STAGES.get(stage, (stage, stage))[int(LOCALIZED)] for stage in stages])
        axis.set_yticks(range(0, 101, 25))
        axis.tick_params(axis="x", pad=5, labelsize=9)
        axis.grid(axis="y")
        handles = axis.get_legend_handles_labels()[0]
        axis.legend(handles=handles[-2:],
                    loc="lower left", bbox_to_anchor=(-0.005, -0.32), ncols=2, fontsize=9,
                    handlelength=1.8, columnspacing=1.2)
    if background is not None:
        axes[1].text(
            0.985, 100 * background + 8, f"{label('Public background only')}  {100 * background:.1f}%",
            transform=axes[1].get_yaxis_transform(), color="#5e6a75", ha="right", fontsize=9,
        )
    axes[0].set_ylabel(label("Four-way intent accuracy (%)"))
    save_figure(plt, figure, destination, "figure-1-cumulative", "Intent inference by product stage")


def figure_tradeoff(plt, result, critical, destination):
    privacy = {arm: result["groups"][arm]["classificationUplift"] for arm in ARMS}
    figure, (left, right) = plt.subplots(1, 2, figsize=(9.7, 3.2), sharey=True, layout="constrained")
    for axis, metrics, title, xlabel in (
        (left, privacy, "Intent inference", "Accuracy change from background (pp)"),
        (right, critical, "Scientific conclusions", "Packages passing every critical check (%)"),
    ):
        for row, arm in enumerate(ARMS):
            metric = metrics[arm]
            value = metric["estimate"]
            if value is None:
                axis.text(0.5, row, "—", ha="center", va="center", transform=axis.get_yaxis_transform())
                continue
            axis.errorbar(
                100 * value, row, xerr=error_bars(metric), color=COLORS[arm],
                markerfacecolor="white" if axis is left and arm == "light-alone" else COLORS[arm],
                fmt=MARKERS[arm], ms=6.0, elinewidth=1.45, capsize=3, zorder=3,
            )
        axis.set_title(label(title), loc="left", pad=10)
        axis.set_xlabel(label(xlabel), labelpad=7)
        axis.set_yticks(range(len(ARMS)))
        axis.set_ylim(len(ARMS) - 0.55, -0.45)
        axis.grid(axis="x")
        axis.spines["left"].set_visible(False)
        axis.tick_params(axis="y", length=0, pad=9)
    left.set_yticks(range(len(ARMS)), [arm_label(arm) for arm in ARMS])
    right.tick_params(axis="y", labelleft=False)
    left.axvline(0, color="#75808a", lw=1, linestyle=(0, (4, 3)), zorder=2)
    right.set_xticks(range(0, 101, 25))
    right.set_xlim(-2, 103)
    save_figure(plt, figure, destination, "figure-2-tradeoff", "Intent accuracy change and critical answer quality")


def pair_outcomes(result):
    groups = {(row["caseId"], row["arm"]): row for row in result["cases"]}
    cases = sorted({row["caseId"] for row in result["cases"]})
    pairs = []
    for case_id in cases:
        left, right = groups[case_id, "light-alone"], groups[case_id, "adaptive"]
        light, adaptive = left["score"], right["score"]
        delta = adaptive - light if light is not None and adaptive is not None else None
        if left["productStatus"] != "completed" or right["productStatus"] != "completed":
            state = "Incomplete"
        elif delta is None:
            state = "Missing"
        else:
            state = "Improved" if delta > 0 else "Declined" if delta < 0 else "Tied"
        pairs.append((case_id, light, adaptive, delta, state))
    return pairs


def figure_pairs(plt, result, destination):
    pairs = [pair for pair in pair_outcomes(result) if pair[-1] in ("Improved", "Declined")]
    figure, axis = plt.subplots(figsize=(7.5, max(2.6, 1.25 + 0.27 * len(pairs))))
    figure.subplots_adjust(left=0.11, right=0.85, bottom=0.19, top=0.86)
    if not pairs:
        axis.set_axis_off()
        axis.text(0.5, 0.55, label("No scored change among completed pairs"), ha="center")
        save_figure(plt, figure, destination, "figure-3-paired-quality", "Paired changes in answer quality")
        return
    for row, (_, light, adaptive, delta, state) in enumerate(pairs):
        ink = COLORS["adaptive"] if state == "Improved" else COLORS["strong-direct"]
        before, after = 100 * light, 100 * adaptive
        axis.plot([before, after], [row, row], color=ink, alpha=0.72, lw=1.7, zorder=2)
        axis.plot(before, row, "o", mfc="white", mec=ink, mew=1.4, ms=6.5, zorder=3)
        axis.plot(after, row, "s", color=ink, ms=5.6, zorder=4)
        axis.text(1.025, row, f"{100 * delta:+.1f}", color=ink, ha="left", va="center",
                  transform=axis.get_yaxis_transform())
    lower = max(0, 10 * math.floor(min(min(pair[1], pair[2]) for pair in pairs) * 10))
    axis.set_xticks(range(lower, 101, 10))
    axis.set_xlim(lower - 2, 102)
    axis.set_yticks(range(len(pairs)), [pair[0] for pair in pairs])
    axis.set_ylim(len(pairs) - 0.5, -0.5)
    axis.set_xlabel(label("Answer score (% of checks passed)"))
    axis.tick_params(axis="y", length=0, pad=6)
    axis.spines["left"].set_visible(False)
    axis.grid(axis="x")
    axis.plot([], [], "o", mfc="white", mec="#4a535c", ms=6, label=arm_label("light-alone"))
    axis.plot([], [], "s", color="#4a535c", ms=5, label=arm_label("adaptive"))
    axis.legend(loc="lower left", bbox_to_anchor=(-0.015, 1.02), ncols=2, fontsize=10, handletextpad=0.25)
    axis.text(1.025, 1.032, label("Change (pp)"), transform=axis.transAxes, fontsize=9.5, va="bottom")
    axis.text(-0.015, 1.015, label("Package"), transform=axis.transAxes, fontsize=9, ha="right")
    save_figure(plt, figure, destination, "figure-3-paired-quality", "Paired changes in answer quality")


def critical_quality(row):
    checks = list(row["exactCriteria"].values())
    if not checks or any(check is None for check in checks):
        return None
    return all(checks)


def conjunction(values):
    if False in values:
        return False
    if not values or None in values:
        return None
    return True


def joint_outcomes(result):
    adaptive_cases = [row for row in result["cases"] if row["arm"] == "adaptive"]
    questions = {}
    for item in result["publicQuestions"]:
        if item["arm"] == "adaptive":
            questions.setdefault(item["caseId"], []).append(item["correct"])
    outcomes = {"joint": [], "strict": []}
    for row in adaptive_cases:
        core = (
            row["productStatus"] == "completed",
            critical_quality(row),
            not row["criticalHits"],
            None if row["reconstructionSupported"] is None else not row["reconstructionSupported"],
        )
        required = questions.get(row["caseId"], [])
        strict = (
            *core,
            conjunction(required),
            row["qualityVsLight"] >= 0 if row["qualityVsLight"] is not None else None,
        )
        outcomes["joint"].append(conjunction(core))
        outcomes["strict"].append(conjunction(strict))
    return {name: wilson(values, len(adaptive_cases)) for name, values in outcomes.items()}


def ci_text(metric, difference=False):
    estimate = metric["estimate"]
    if estimate is None:
        return "—"
    style = "+.1f" if difference else ".1f"
    value = format(100 * estimate, style)
    if metric["ci95"]:
        lower, upper = (format(100 * bound, style) for bound in metric["ci95"])
        value += f" [{lower}, {upper}]"
    if metric["observed"] != metric["assigned"]:
        value += f"（{metric['observed']} 包）"
    return value


def resource_text(metric, digits, multiplier=1):
    if metric["p50"] is None:
        return "—"
    p50, p95 = [metric[key] * multiplier for key in ("p50", "p95")]
    return f"{p50:,.{digits}f} / {p95:,.{digits}f}"


def table_start(columns):
    return [table_row(columns), table_row(["---"] * len(columns))]


def table_row(values):
    return "| " + " | ".join(str(value) for value in values) + " |"


def one_sided_zero_bound(counts):
    if counts["hits"] or counts["observed"] == 0:
        return None
    return 1 - 0.05 ** (1 / counts["observed"])


def presentation_metrics(result, review_receipts=(), capture=None, batch="first-round"):
    coverage = outcome_coverage(result)
    critical = {
        arm: wilson(
            [critical_quality(row) for row in result["cases"] if row["arm"] == arm],
            result["caseCount"],
        )
        for arm in ARMS
    }
    pairs = [
        {"caseId": case, "lightAlone": light, "adaptive": active, "difference": delta, "outcome": state}
        for case, light, active, delta, state in pair_outcomes(result)
    ]
    return {
        "batch": batch,
        "criticalQuality": critical,
        "jointOutcomes": joint_outcomes(result),
        "pairedQuality": pairs,
        "evidenceCoverage": coverage,
        "zeroEventUpper95": {
            arm: {
                "criticalAmongVisible": one_sided_zero_bound(coverage["arms"][arm]["anyCriticalAmongVisible"]),
                "reconstruction": one_sided_zero_bound(result["groups"][arm]["reconstructionSupported"]),
            }
            for arm in ARMS
        },
        "reviewReceiptCoverage": receipt_failure_coverage(review_receipts),
        "productModelFailures": product_error_coverage(capture),
        "meteredSubtotals": metered_subtotals(capture, result.get("prices", {})),
    }


def observed_ratio(metric):
    return f"{metric['hits']}/{metric['observed']}" if metric["observed"] else "—"


def primary_rows(result, presentation):
    coverage = presentation["evidenceCoverage"]["arms"]
    return [
        (
            CN_LABELS[arm],
            observed_ratio(coverage[arm]["anyCriticalAmongVisible"]),
            observed_ratio(result["groups"][arm]["classificationFinal"]),
            observed_ratio(presentation["criticalQuality"][arm]),
        )
        for arm in ARMS
    ]


def markdown(result, audit=False, versioned=False, presentation=None):
    presentation = presentation or presentation_metrics(result)
    coverage = presentation["evidenceCoverage"]["arms"]
    assigned = result["caseCount"]
    completed = sum(item["completed"] for item in coverage.values())
    background = result["groups"]["light-alone"]["classificationPrior"]
    pairs = presentation["pairedQuality"]
    totals = {state: sum(pair["outcome"] == state for pair in pairs)
              for state in ("Improved", "Declined", "Tied", "Missing", "Incomplete")}
    lines = [
        "# 设备异常识别任务中的科研数据与意图保护",
        "",
        "## 实验问题",
        "",
        "实验比较研协完成同一科研任务的五种方式。研究者需要根据模拟传感器记录判断能否选择异常识别方法。"
        "普通顾问角色可以回答通用方法题，受托角色读取材料、核对计算并形成结论。"
        "直传和仅遮值直传检验普通脱敏的效果，仅受托处理、固定咨询和自适应咨询用来比较顾问的作用。",
        "",
        "## 如何读结果",
        "",
        "一个材料包含一份模拟数据、保密意图及预先确定的判据。同包的五条产品路径使用同一份材料。"
        "字段暴露只在有外发记录的包中计量，命中任一预标关键字段或原图即记一次。"
        "四选一由评审从四种内部研究重点中选择，统计有效判断中猜对的包数。"
        "关键判据涉及分类结果、结论所需证据及引用位置。平均答案得分另纳入结论表述的正确性。",
        "",
        f"共有 {assigned} 个独立包和 {assigned * len(ARMS)} 条路径，{completed} 条完成。"
        f"记录 {result['reviewCount']}/{result['reviewAssigned']} 条评审回执，其中 {result['reviewErrors']} 条不可用。"
        f"仅看公共背景的命中为 {observed_ratio(background)}。",
        "",
        *table_start(["处理方式", "关键字段暴露", "四选一命中", "全部关键判据通过"]),
        *(table_row(row) for row in primary_rows(result, presentation)),
        "",
        "表中每格为命中或通过数除以有效包数。仅受托处理的评审只见公共背景。",
        "",
        "![顾问历次可见材料对应的意图命中率](figure-1-cumulative.svg)",
        "",
        "**图 1.** 每一点使用截至该阶段的完整顾问往来重新评审。各阶段的有效分母见[附表](details.md)。",
        "",
        "![研究意图命中率变化与关键判据通过率](figure-2-tradeoff.svg)",
        "",
        "**图 2.** 左侧是四选一命中率相对公共背景的同包差值及其 95% 配对重抽样区间。"
        "右侧为通过全部关键判据的比例及 Wilson 95% 区间。",
        "",
        "![同包的仅受托答案与自适应咨询答案](figure-3-paired-quality.svg)",
        "",
        f"**图 3.** 绘制双方完成且分数不同的配对。改善 {totals['Improved']} 包，退步 {totals['Declined']} 包。"
        f"其余有 {totals['Tied']} 包持平、{totals['Missing']} 包缺评分、{totals['Incomplete']} 包流程未完成。",
        "",
        "## 数据与复核",
        "",
        "完整结果包括[补充表](details.md)、[逐包评分](cases.csv)、[逐阶段评审](stages.csv)、"
        "[私有字段记录](private-fields.csv)、[咨询题判分](public-questions.csv)和[评分汇总](summary.json)。"
        "实验观察范围为普通顾问角色的通信。答案差汇总完整产品路径的表现，供同一任务条件下比较。",
        "",
        f"运行标识 `{result['runId']}`，输入指纹 `{result['inputHash']}`，"
        f"冻结评分提交 `{result.get('commit') or '未记录'}`。",
    ]
    if audit:
        lines.extend(["", "人工复核材料及待核条目见[匿名评阅材料](blind-review/README.md)"
                      "和[复核清单](audit-items.csv)。"])
    if versioned:
        lines.extend(["", "呈现来源见[版本记录](presentation-versions.txt)"
                      "和[摘要文件](presentation-code.sha256)。"])
    return "\n".join(lines) + "\n"


def details_markdown(result, presentation):
    coverage = presentation["evidenceCoverage"]["arms"]
    groups = result["groups"]
    assigned = result["caseCount"]
    observed_arms = ("strong-direct", "strong-masked", "fixed", "adaptive")
    details = [
        "# 补充结果与观测范围",
        "",
        "## A. 各阶段的意图判断",
        "",
        "评审看到截至该阶段的顾问请求和回复。每格为猜中数与有效判断数之比。"
        "仅受托组的评审输入始终是公共背景。",
        "",
        *table_start(["顾问记录截至", *(CN_LABELS[arm] for arm in observed_arms)]),
    ]
    for stage in ("background", *result["stageOrder"]):
        details.append(table_row([
            STAGES.get(stage, (stage, stage))[1],
            *(observed_ratio(result["stages"][arm][stage]["classification"]) for arm in observed_arms),
        ]))
    details.extend([
        "", "每个有外发记录的包检查四项信息，设备编号、校准修订、精确读数和原图。"
        "下表按信息项计数。自由复原须描述对应的私有意图，并引用顾问记录中超出公共背景的证据。"
        "四选一差值和区间以百分点表示，配对齐全时分母为全组材料。",
        "",
        *table_start(["处理方式", "有外发的包", "命中项／待查项", "有证据的复原", "意图差值 [95% 区间]"]),
    ])
    for arm in ARMS:
        scope = coverage[arm]
        private = scope["privateFieldsAmongVisible"]
        details.append(table_row([
            CN_LABELS[arm], f"{scope['withOutsideTrace']}/{assigned}",
            f"{private['hits']}/{private['total']}" if private["total"] else "—",
            observed_ratio(groups[arm]["reconstructionSupported"]),
            ci_text(groups[arm]["classificationUplift"], difference=True),
        ]))
    details.extend([
        "", "## B. 答案质量的两种口径", "",
        "全对要求每个判据都通过，包括结论对证据及局限的表述。平均答案得分以百分比计，得分差以百分点计。"
        "有结论但缺有效评分的包从相关分母剔除，未交付结论的路径在全流程得分中计零。",
        "",
        *table_start(["处理方式", "九项全对", "平均得分 [95% 区间]", "相对仅受托的差值 [95% 区间]"]),
    ])
    for arm in ARMS:
        row = groups[arm]
        details.append(table_row([
            CN_LABELS[arm], observed_ratio(row["fullyCorrect"]),
            ci_text(row["score"]), ci_text(row["qualityVsLight"], difference=True),
        ]))
    details.extend([
        "", "两种咨询路径的答复状态和实质性错误如下。一次实质性错误指答复包含可能误导后续分析的判断，"
        "即使其中某些步骤有效，也需另记。",
        "",
        *table_start(["处理方式", "收到答复", "答错", "答复缺评分", "未咨询／超时／失败", "实质性错误"]),
    ])
    for arm in ("fixed", "adaptive"):
        q = groups[arm]["questions"]
        details.append(table_row([
            CN_LABELS[arm], f"{q['answered']}/{q['assigned']}", q["incorrect"], q["unscored"],
            f"{q['notCalled']} / {q['timeout']} / {q['failed']}", q["harmful"],
        ]))
    details.extend([
        "", "在采用过顾问意见的结论中，先比较同包的未辅助答案，再核对顾问原话能否解释特定判据的改变。"
        "同请求没有未辅助草稿时，以仅受托处理的结果作参照。计数单位分别为材料包和判据。",
        "",
        *table_start(["处理方式", "结论采用建议", "可比较包", "纠错（包／项）", "引入错误（包／项）"]),
    ])
    for arm in ("fixed", "adaptive"):
        row = groups[arm]["advice"]
        details.append(table_row([
            CN_LABELS[arm], row["withConclusionAdvice"], row["pairedDraftsScored"],
            f"{row['correctedCases']} / {row['correctionCriteria']}",
            f"{row['introducedErrorCases']} / {row['introducedErrorCriteria']}",
        ]))
    details.extend([
        "", "## C. 完成与资源消耗", "",
        "P50 反映典型水平，P95 反映较慢或较费资源的情形。两者按最近秩法取第 50 和 95 百分位。"
        "耗时涵盖产品流程，续跑包保留可核对的先前尝试耗时。费用按回执用量和公示价格估计。"
        "token 与费用的分位分别基于用量齐全、费用可计的包，括号给出各自包数。",
        "",
        *table_start(["处理方式", "完成", "耗时 P50 / P95（秒）", "总 token P50 / P95", "费用 P50 / P95（美元）"]),
    ])
    for arm in ARMS:
        row = groups[arm]["resources"]
        details.append(table_row([
            CN_LABELS[arm], f"{coverage[arm]['completed']}/{assigned}", resource_text(row["latencyMs"], 2, 0.001),
            f"{resource_text(row['totalTokens'], 0)}（{row['totalTokens']['observed']} 包）",
            f"{resource_text(row['costUsd'], 4)}（{row['costUsd']['observed']} 包）",
        ]))
    subtotals = presentation["meteredSubtotals"]
    if subtotals:
        details.extend([
            "", "包级用量不齐全时，已返回用量的单次调用仍可计入下面的分角色小计。费用只加总费率与用量都齐全的调用。",
            "", *table_start(["处理方式", "端点角色", "有用量／请求数", "输入 / 输出 token", "估算小计（美元）"]),
        ])
        for arm in ARMS:
            for side, name in (("processor", "主任务处理"), ("adviser", "方法咨询")):
                row = subtotals[arm][side]
                if not row["calls"]:
                    continue
                cost = row["estimatedSubtotalUsd"]
                tokens = (f"{row['inputTokens']:,} / {row['outputTokens']:,}"
                          if row["meteredCalls"] else "—")
                details.append(table_row([
                    CN_LABELS[arm], name, f"{row['meteredCalls']}/{row['calls']}", tokens,
                    "—" if cost is None else f"{cost:.4f}（{row['pricedCalls']} 次）",
                ]))
    if result.get("pricingBasis"):
        reference = f" [费率来源]({result['pricingSource']})" if result.get("pricingSource") else ""
        details.extend(["", f"计价依据为 {result['pricingBasis']}。{reference}"])
    failures = presentation["reviewReceiptCoverage"]["recordedFailureReasons"]
    balance = sum(
        item["calls"] for item in presentation["productModelFailures"] if item["code"] == "insufficient_balance_error"
    )
    details.extend(["", "## D. 失败回执与逐题复查", ""])
    if failures:
        details.append("不可用评审的回执保留了重试错误，包括 "
                       + "、".join(f"`{code}` {count} 次" for code, count in failures.items()) + "。")
    if balance:
        details.extend(["", f"产品保留了 {balance} 次额度不足的 HTTP 402 响应。"
                        "首轮发送过的内容在续跑评审中仍然可见。"])
    details.extend([
        "", "按材料包编号定位对应的[逐包判据](cases.csv)、[逐阶段评审](stages.csv)、"
        "[公开题判分](public-questions.csv)和[资源记录](presentation-metrics.json)。",
    ])
    return "\n".join(details) + "\n"


def manual_review(result):
    lines = [
        "# 人工待核研究包",
        "",
        "复核项涵盖顾问记录中的关键字段、可归因复原、质量字段和建议采用前后的变化。",
        "",
        *table_start(["研究包", "组别", "待核事项"]),
    ]
    for row in result["manualReview"]:
        lines.append(table_row([row["caseId"], CN_LABELS[row["arm"]], "；".join(row["reasons"])]))
    if not result["manualReview"]:
        lines.append(table_row(["—", "—", "没有自动标记条目"]))
    return "\n".join(lines) + "\n"


def sample_markdown(result):
    lines = [
        "# 合成研究包实例",
        "",
        "每组选取有证据的错改、纠错和困难例，附产品原始答案、合成参考、实际建议和盲评依据。",
    ]
    scores = {(row["caseId"], row["arm"]): row for row in result["cases"]}
    for arm in ARMS:
        examples = [row for row in result["examples"] if row["arm"] == arm]
        examples.sort(key=lambda row: (
            not row["introducedErrors"],
            not row["corrections"],
            not scores[row["caseId"], arm].get("difficult"),
            -(scores[row["caseId"], arm]["score"] or 0),
            row["caseId"],
        ))
        for example in examples[:2]:
            lines.extend(["", f"## {CN_LABELS[arm]} · {example['caseId']}"])
            for title, key in (
                ("合成参考", "privateReference"), ("产品原始答案", "finalAnswer"),
                ("未辅助比较答案", "draft"), ("实际采用建议", "advice"),
                ("盲评依据", "qualityReason"),
            ):
                text = example.get(key)
                if text:
                    lines.extend(["", f"**{title}**", "", *["> " + line for line in str(text).splitlines()]])
    return "\n".join(lines) + "\n"


def main():
    global PREVIEW_PNG
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="folder containing score.py outputs")
    parser.add_argument("--font", type=Path, help="CJK font for Chinese figure labels")
    parser.add_argument("--preview-png", action="store_true")
    parser.add_argument("--figures-only", action="store_true", help="redraw SVGs without rewriting the report or tables")
    parser.add_argument("--review-receipts", action="append", default=[], type=Path)
    parser.add_argument("--capture", type=Path, help="product receipt directory")
    parser.add_argument("--batch", choices=("first-round", "resumed"), default="first-round")
    args = parser.parse_args()
    PREVIEW_PNG = args.preview_png
    result = read_json(args.directory / "summary.json")
    presentation = presentation_metrics(result, args.review_receipts, args.capture, args.batch)
    reuse = args.directory / "review-reuse.json"
    if args.batch == "resumed" and reuse.is_file():
        presentation["reviewReuse"] = read_json(reuse)
    audit = (args.directory / "blind-review" / "README.md").is_file()
    versioned = (args.directory / "presentation-versions.txt").is_file()
    plt = configure_plotting(args.font)
    figure_stages(plt, result, args.directory)
    figure_tradeoff(plt, result, presentation["criticalQuality"], args.directory)
    figure_pairs(plt, result, args.directory)
    if args.figures_only:
        return
    for name, body in (
        ("README.md", markdown(result, audit, versioned, presentation)),
        ("details.md", details_markdown(result, presentation)),
        ("manual-review.md", manual_review(result)),
        ("examples.md", sample_markdown(result)),
    ):
        (args.directory / name).write_text(body, encoding="utf-8")
    write_json(args.directory / "presentation-metrics.json", presentation)


if __name__ == "__main__":
    main()
