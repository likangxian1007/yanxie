"""机器学习环境自检：PyTorch（CPU）训练、Transformers 离线建模、XGBoost / LightGBM。

内核只能访问 PyPI，不能从 Hugging Face 下载预训练模型，所以这里用随机初始化的小模型验证前向计算。
"""

import os
import sys

sys.path.insert(0, os.environ.get("SRH_SELFTEST_LIB", "/opt/srh/selftest"))
from srh_selftest import SelfTest  # noqa: E402

t = SelfTest("ml")
t.imports(["torch", "torchvision", "transformers", "xgboost=xgboost-cpu", "lightgbm", "sklearn=scikit-learn", "numpy", "matplotlib"])
t.kernel("python3", "import torch; print(torch.tensor([1, 2]).sum().item())", "3")

LOSS: list = []


@t.check("PyTorch 训练小网络（CPU）")
def _():
    import torch

    assert not torch.cuda.is_available()
    torch.manual_seed(0)
    X = torch.tensor([[0.0, 0.0], [0, 1], [1, 0], [1, 1]])
    y = torch.tensor([[0.0], [1], [1], [0]])
    net = torch.nn.Sequential(torch.nn.Linear(2, 8), torch.nn.Tanh(), torch.nn.Linear(8, 1))
    opt = torch.optim.Adam(net.parameters(), lr=0.05)
    for _ in range(300):
        opt.zero_grad()
        loss = torch.nn.functional.binary_cross_entropy_with_logits(net(X), y)
        loss.backward()
        opt.step()
        LOSS.append(loss.item())
    assert LOSS[-1] < 0.1
    return f"torch {torch.__version__}，XOR 损失 {LOSS[0]:.3f} → {LOSS[-1]:.3f}，线程 {torch.get_num_threads()}"


@t.check("Transformers 小 BERT 前向（离线、随机初始化）")
def _():
    import torch
    from transformers import BertConfig, BertModel

    cfg = BertConfig(vocab_size=100, hidden_size=32, num_hidden_layers=2, num_attention_heads=2, intermediate_size=64)
    out = BertModel(cfg)(input_ids=torch.randint(0, 100, (2, 8)))
    assert tuple(out.last_hidden_state.shape) == (2, 8, 32)
    return f"输出形状 {tuple(out.last_hidden_state.shape)}"


@t.check("XGBoost 与 LightGBM 分类")
def _():
    import lightgbm as lgb
    import xgboost as xgb
    from sklearn.datasets import make_classification
    from sklearn.model_selection import train_test_split

    X, y = make_classification(n_samples=600, n_features=10, random_state=0)
    a, b, ya, yb = train_test_split(X, y, random_state=0)
    s1 = xgb.XGBClassifier(n_estimators=40, max_depth=3).fit(a, ya).score(b, yb)
    s2 = lgb.LGBMClassifier(n_estimators=40, verbose=-1).fit(a, ya).score(b, yb)
    assert s1 > 0.8 and s2 > 0.8
    return f"XGBoost {s1:.3f}，LightGBM {s2:.3f}"


def draw(ax):
    if not LOSS:
        raise RuntimeError("没有训练记录")
    ax.plot(LOSS, color="#6E56CF")
    ax.set_xlabel("迭代次数")
    ax.set_ylabel("训练损失")


t.plot("机器学习环境自检：训练损失", draw)
t.finish()
