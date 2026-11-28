"""通用数据科学环境自检：导入 + 小计算 + 出图。说明见 ../../selftest/srh_selftest.py。"""

import os
import sys

sys.path.insert(0, os.environ.get("SRH_SELFTEST_LIB", "/opt/srh/selftest"))
from srh_selftest import SelfTest, rng  # noqa: E402

t = SelfTest("general")
t.imports(
    [
        "numpy",
        "pandas",
        "scipy",
        "matplotlib",
        "seaborn",
        "sklearn=scikit-learn",
        "statsmodels",
        "sympy",
        "pyarrow",
        "openpyxl",
    ]
)
t.kernel("python3", "import numpy as np; print(int(np.arange(5).sum()))", "10")


@t.check("pandas 分组汇总与 Parquet / Excel 往返")
def _():
    import io

    import pandas as pd

    r = rng()
    df = pd.DataFrame({"组": r.choice(["甲", "乙", "丙"], 300), "值": r.normal(10, 2, 300)})
    g = df.groupby("组")["值"].mean()
    buf = io.BytesIO()
    df.to_parquet(buf)
    back = pd.read_parquet(io.BytesIO(buf.getvalue()))
    assert back.shape == df.shape
    xbuf = io.BytesIO()
    df.head(20).to_excel(xbuf, index=False)
    assert pd.read_excel(io.BytesIO(xbuf.getvalue())).shape == (20, 2)
    return f"3 组均值 {g.round(2).to_dict()}"


@t.check("scipy 独立样本 t 检验")
def _():
    from scipy import stats

    r = rng()
    a, b = r.normal(0, 1, 200), r.normal(0.5, 1, 200)
    res = stats.ttest_ind(a, b)
    assert res.pvalue < 0.01
    return f"t = {res.statistic:.2f}，p = {res.pvalue:.1e}"


@t.check("scikit-learn 逻辑回归 5 折交叉验证")
def _():
    from sklearn.datasets import make_classification
    from sklearn.linear_model import LogisticRegression
    from sklearn.model_selection import cross_val_score

    X, y = make_classification(n_samples=400, n_features=8, random_state=0)
    acc = cross_val_score(LogisticRegression(max_iter=500), X, y, cv=5).mean()
    assert acc > 0.7
    return f"平均准确率 {acc:.3f}"


@t.check("statsmodels OLS 回归")
def _():
    import pandas as pd
    import statsmodels.formula.api as smf

    r = rng()
    x = r.normal(size=300)
    df = pd.DataFrame({"x": x, "y": 2 * x + 1 + r.normal(scale=0.5, size=300)})
    fit = smf.ols("y ~ x", data=df).fit()
    assert abs(fit.params["x"] - 2) < 0.2
    return f"斜率 {fit.params['x']:.3f}，R² {fit.rsquared:.3f}"


@t.check("sympy 符号求导与积分")
def _():
    import sympy as sp

    x = sp.symbols("x")
    d = sp.diff(sp.sin(x) * sp.exp(x), x)
    i = sp.integrate(sp.exp(-(x**2)), (x, -sp.oo, sp.oo))
    assert i == sp.sqrt(sp.pi)
    return f"d/dx = {d}"


def draw(ax):
    import seaborn as sns

    r = rng()
    sns.histplot(x=r.normal(0, 1, 500), ax=ax, color="#3E63DD", label="对照组")
    sns.histplot(x=r.normal(1, 1, 500), ax=ax, color="#F76B15", label="实验组")
    ax.set_xlabel("测量值")
    ax.set_ylabel("人数")
    ax.legend()


t.plot("通用环境自检：两组分布", draw)
t.finish()
