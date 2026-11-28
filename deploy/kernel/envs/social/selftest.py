"""社会科学定量环境自检：问卷信效度、因子分析、结构方程、面板回归、生存分析、读写 SPSS / Stata。"""

import os
import sys
import tempfile

sys.path.insert(0, os.environ.get("SRH_SELFTEST_LIB", "/opt/srh/selftest"))
from srh_selftest import SelfTest, rng  # noqa: E402

t = SelfTest("social")
t.imports(
    [
        "numpy",
        "pandas",
        "scipy",
        "statsmodels",
        "linearmodels",
        "pingouin",
        "semopy",
        "factor_analyzer=factor-analyzer",
        "lifelines",
        "pyreadstat",
        "scikit_posthocs=scikit-posthocs",
        "sklearn=scikit-learn",
        "matplotlib",
        "seaborn",
    ]
)
t.kernel("python3", "import pingouin as pg; print(pg.__name__)", "pingouin")


def survey(n: int = 300):
    """两个潜变量、各 3 题的 5 点量表问卷"""
    import numpy as np
    import pandas as pd

    r = rng()
    f1, f2 = r.normal(size=n), r.normal(size=n)
    cols = {}
    for i in range(3):
        cols[f"q{i + 1}"] = f1 * 0.8 + r.normal(scale=0.6, size=n)
        cols[f"q{i + 4}"] = f2 * 0.8 + r.normal(scale=0.6, size=n)
    df = pd.DataFrame(cols)
    return df.apply(lambda s: np.clip(np.round(3 + s), 1, 5)).astype(int)


@t.check("问卷信度 Cronbach's α（pingouin）")
def _():
    import pingouin as pg

    alpha, ci = pg.cronbach_alpha(data=survey()[["q1", "q2", "q3"]])
    assert alpha > 0.6
    return f"α = {alpha:.3f}，95% CI {ci}"


@t.check("KMO / Bartlett 球形检验与探索性因子分析（factor_analyzer）")
def _():
    from factor_analyzer import FactorAnalyzer
    from factor_analyzer.factor_analyzer import calculate_bartlett_sphericity, calculate_kmo

    df = survey()
    _, kmo = calculate_kmo(df)
    chi2, p = calculate_bartlett_sphericity(df)
    fa = FactorAnalyzer(n_factors=2, rotation="varimax").fit(df)
    assert fa.loadings_.shape == (6, 2) and p < 0.001
    return f"KMO = {kmo:.3f}，Bartlett χ² = {chi2:.0f}（p < 0.001）"


@t.check("验证性因子分析 CFA（semopy）")
def _():
    import semopy

    m = semopy.Model("F1 =~ q1 + q2 + q3\nF2 =~ q4 + q5 + q6")
    m.fit(survey())
    stats = semopy.calc_stats(m)
    cfi = float(stats["CFI"].iloc[0])
    assert cfi > 0.9
    return f"CFI = {cfi:.3f}，RMSEA = {float(stats['RMSEA'].iloc[0]):.3f}"


@t.check("OLS 稳健标准误（statsmodels）")
def _():
    import pandas as pd
    import statsmodels.formula.api as smf

    r = rng()
    x = r.normal(size=400)
    df = pd.DataFrame({"收入": 3 + 0.5 * x + r.normal(scale=1 + abs(x), size=400), "教育": x})
    fit = smf.ols("收入 ~ 教育", data=df).fit(cov_type="HC3")
    return f"β = {fit.params['教育']:.3f}，HC3 se = {fit.bse['教育']:.3f}"


@t.check("面板固定效应 + 聚类标准误（linearmodels）")
def _():
    import numpy as np
    import pandas as pd
    from linearmodels.panel import PanelOLS

    r = rng()
    ent, yrs = np.repeat(np.arange(50), 8), np.tile(np.arange(2010, 2018), 50)
    alpha = np.repeat(r.normal(size=50), 8)
    x = r.normal(size=400) + alpha
    y = 1.5 * x + alpha + r.normal(size=400)
    df = pd.DataFrame({"y": y, "x": x, "id": ent, "年": yrs}).set_index(["id", "年"])
    res = PanelOLS.from_formula("y ~ x + EntityEffects", data=df).fit(cov_type="clustered", cluster_entity=True)
    assert abs(res.params["x"] - 1.5) < 0.2
    return f"β = {res.params['x']:.3f}（真值 1.5）"


@t.check("Kaplan–Meier 与 Cox 回归（lifelines）")
def _():
    import pandas as pd
    from lifelines import CoxPHFitter, KaplanMeierFitter

    r = rng()
    g = r.integers(0, 2, 300)
    T = r.exponential(10 / (1 + g), 300)
    E = r.random(300) < 0.8
    km = KaplanMeierFitter().fit(T, E)
    cox = CoxPHFitter().fit(pd.DataFrame({"T": T, "E": E, "g": g}), "T", "E")
    return f"中位生存 {km.median_survival_time_:.2f}，HR = {float(cox.hazard_ratios_['g']):.2f}"


@t.check("Kruskal–Wallis 与 Dunn 事后检验（pingouin / scikit-posthocs）")
def _():
    import pandas as pd
    import pingouin as pg
    import scikit_posthocs as sp

    r = rng()
    df = pd.DataFrame({"组": ["A"] * 60 + ["B"] * 60 + ["C"] * 60, "分": r.normal([0] * 60 + [0.6] * 60 + [1.2] * 60)})
    kw = pg.kruskal(df, dv="分", between="组")
    ph = sp.posthoc_dunn(df, val_col="分", group_col="组", p_adjust="holm")
    assert ph.shape == (3, 3)
    return f"H = {float(kw['H'].iloc[0]):.1f}"


@t.check("读写 SPSS .sav / Stata .dta（pyreadstat）")
def _():
    import pyreadstat

    df = survey(50)
    with tempfile.TemporaryDirectory() as d:
        sav, dta = os.path.join(d, "问卷.sav"), os.path.join(d, "问卷.dta")
        pyreadstat.write_sav(df, sav, column_labels=[f"第{i}题" for i in range(1, 7)])
        back, meta = pyreadstat.read_sav(sav)
        pyreadstat.write_dta(df, dta)
        back2, _ = pyreadstat.read_dta(dta)
    assert back.shape == df.shape == back2.shape
    return f"{back.shape[0]} 行 × {back.shape[1]} 列，题目标签：{meta.column_labels[0]}"


def draw(ax):
    import pandas as pd

    df = survey()
    m = pd.DataFrame({"题目": df.columns, "均值": df.mean().values})
    ax.bar(m["题目"], m["均值"], color=["#3E63DD"] * 3 + ["#12A594"] * 3)
    ax.set_ylim(1, 5)
    ax.set_xlabel("题目（前三题：因子一，后三题：因子二）")
    ax.set_ylabel("平均得分")


t.plot("社科环境自检：问卷各题均值", draw)
t.finish()
