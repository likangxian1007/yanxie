"""生命医学环境自检：单细胞流程（scanpy）、差异表达（pydeseq2）、序列（biopython）、生存分析（lifelines）。"""

import os
import sys

sys.path.insert(0, os.environ.get("SRH_SELFTEST_LIB", "/opt/srh/selftest"))
from srh_selftest import SelfTest, rng  # noqa: E402

t = SelfTest("bio")
t.imports(
    [
        "scanpy",
        "anndata",
        "Bio=biopython",
        "pydeseq2",
        "lifelines",
        "leidenalg",
        "igraph",
        "umap=umap-learn",
        "numpy",
        "pandas",
        "matplotlib",
    ]
)
t.kernel("python3", "import scanpy as sc; print(sc.__name__)", "scanpy")

STATE: dict = {}


@t.check("单细胞：标准化 → PCA → 邻接图 → Leiden 聚类 → UMAP（scanpy）")
def _():
    import anndata as ad
    import numpy as np
    import scanpy as sc

    r = rng()
    # 两群细胞，各自高表达前 / 后 20 个基因
    counts = r.poisson(1.0, size=(200, 60)).astype(np.float32)
    counts[:100, :20] += r.poisson(6.0, size=(100, 20))
    counts[100:, 40:] += r.poisson(6.0, size=(100, 20))
    a = ad.AnnData(counts)
    sc.pp.normalize_total(a, target_sum=1e4)
    sc.pp.log1p(a)
    sc.pp.pca(a, n_comps=10)
    sc.pp.neighbors(a, n_neighbors=10)
    sc.tl.leiden(a, resolution=0.3, flavor="igraph", n_iterations=2, random_state=0)
    sc.tl.umap(a, random_state=0)
    STATE["umap"] = a.obsm["X_umap"]
    STATE["leiden"] = a.obs["leiden"].astype(int).to_numpy()
    n = a.obs["leiden"].nunique()
    assert n >= 2
    return f"200 个细胞 × 60 个基因，聚出 {n} 群"


@t.check("差异表达（pydeseq2）")
def _():
    import pandas as pd
    from pydeseq2.dds import DeseqDataSet
    from pydeseq2.ds import DeseqStats

    r = rng()
    counts = pd.DataFrame(r.negative_binomial(5, 0.3, size=(12, 50)), columns=[f"g{i}" for i in range(50)], index=[f"s{i}" for i in range(12)])
    counts.iloc[6:, :5] *= 4
    meta = pd.DataFrame({"condition": ["A"] * 6 + ["B"] * 6}, index=counts.index)
    dds = DeseqDataSet(counts=counts, metadata=meta, design="~condition", quiet=True)
    dds.deseq2()
    st = DeseqStats(dds, contrast=["condition", "B", "A"], quiet=True)
    st.summary()
    top = st.results_df.sort_values("padj").head(5).index.tolist()
    assert len(set(top) & {"g0", "g1", "g2", "g3", "g4"}) >= 3
    return f"最显著的基因 {top}"


@t.check("序列解析与翻译（biopython）")
def _():
    from Bio.Seq import Seq
    from Bio.SeqUtils import gc_fraction

    s = Seq("ATGGCCATTGTAATGGGCCGCTGAAAGGGTGCCCGATAG")
    protein = str(s.translate(to_stop=True))
    assert protein == "MAIVMGR"
    return f"蛋白 {protein}，GC {gc_fraction(s):.2f}"


@t.check("Kaplan–Meier 与 log-rank 检验（lifelines）")
def _():
    from lifelines import KaplanMeierFitter
    from lifelines.statistics import logrank_test

    r = rng()
    t1, t2 = r.exponential(12, 80), r.exponential(6, 80)
    res = logrank_test(t1, t2)
    km = KaplanMeierFitter().fit(t1)
    return f"中位生存 {km.median_survival_time_:.1f}，log-rank p = {res.p_value:.1e}"


def draw(ax):
    u, c = STATE.get("umap"), STATE.get("leiden")
    if u is None:
        raise RuntimeError("UMAP 没有算出来")
    ax.scatter(u[:, 0], u[:, 1], c=c, s=8, cmap="tab10")
    ax.set_xlabel("UMAP 1")
    ax.set_ylabel("UMAP 2")


t.plot("生命医学环境自检：细胞聚类", draw)
t.finish()
