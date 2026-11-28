"""R 统计环境自检：Python 底层 + R 内核（IRkernel）真实执行 + R 包检查（selftest.R）。"""

import json
import os
import subprocess
import sys
import tempfile

sys.path.insert(0, os.environ.get("SRH_SELFTEST_LIB", "/opt/srh/selftest"))
from srh_selftest import SelfTest  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))

t = SelfTest("r")
t.imports(["numpy", "pandas", "matplotlib"])
t.kernel("ir", "cat(sum(1:4))", "10")

tmp = tempfile.mkdtemp()
out_json, out_png = os.path.join(tmp, "r.json"), os.path.join(tmp, "r.png")


@t.check("运行 R 自检脚本（selftest.R）")
def _():
    p = subprocess.run(["Rscript", os.path.join(HERE, "selftest.R"), out_json, out_png], capture_output=True, text=True, timeout=600)
    print(p.stdout[-4000:], p.stderr[-2000:])
    if not os.path.exists(out_json):
        raise RuntimeError(f"Rscript 退出码 {p.returncode}")
    return "完成"


if os.path.exists(out_json):
    with open(out_json, encoding="utf-8") as f:
        r = json.load(f)
    t.checks.extend(r["checks"])
    t.extra["r"] = r["r"]
    t.extra["rPackages"] = r["packages"]
    if os.path.exists(out_png):
        t.attach_png("R 环境自检：睡眠剥夺与反应时", out_png, "Noto Sans CJK SC")
t.finish()
