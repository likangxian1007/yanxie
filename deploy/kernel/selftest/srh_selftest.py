"""计算环境自检的公共部分：逐项检查（导入、小计算）、出一张带中文的图、写报告。

每个环境的 envs/<id>/selftest.py 调用它。镜像构建的最后一步运行自检（见 ../Dockerfile），
任何一项失败都让构建失败，坏镜像不会被打上标签；报告写到 /opt/srh/env-report.json，
build-env.sh 再把报告压缩进镜像标签 srh.env.report，服务端读标签显示「已自检 · 日期」和包清单。

也可以在本机虚拟环境里直接运行（本地验证）：python selftest.py --out report.json
"""

from __future__ import annotations

import argparse
import base64
import importlib
import importlib.metadata as md
import io
import json
import os
import platform
import sys
import time
import traceback
import warnings
from datetime import datetime, timezone
from typing import Callable

REPORT_SCHEMA = 1


class SelfTest:
    def __init__(self, env: str):
        self.env = env
        self.checks: list[dict] = []
        self.figure: dict | None = None
        self.extra: dict = {}
        self.started = time.perf_counter()
        parser = argparse.ArgumentParser(description=f"计算环境自检：{env}")
        parser.add_argument("--out", default=os.environ.get("SRH_SELFTEST_OUT", "/opt/srh/env-report.json"))
        self.args, _ = parser.parse_known_args()

    # ------------------------------------------------------------ 检查项

    def check(self, name: str) -> Callable[[Callable[[], object]], None]:
        """装饰器：运行函数，记录耗时；函数的返回值写进 detail（一行短说明）。"""

        def run(fn: Callable[[], object]) -> None:
            t0 = time.perf_counter()
            try:
                detail = fn()
                ok, msg = True, "" if detail is None else str(detail)
            except Exception as e:  # noqa: BLE001 - 自检要把任何异常都记下来
                ok = False
                msg = f"{type(e).__name__}: {e}"
                traceback.print_exc()
            ms = round((time.perf_counter() - t0) * 1000)
            self.checks.append({"name": name, "ok": ok, "ms": ms, "detail": msg[:300]})
            print(f"[{'通过' if ok else '失败'}] {name}（{ms} ms）{msg[:120]}", flush=True)

        return run

    def imports(self, modules: list[str]) -> None:
        """逐个 import，记下版本。模块名与发行包名不同时写成 'import名=包名'。"""
        for spec in modules:
            mod, _, dist = spec.partition("=")

            def _imp(mod: str = mod, dist: str = dist) -> str:
                m = importlib.import_module(mod)
                ver = getattr(m, "__version__", None)
                if not ver:
                    try:
                        ver = md.version(dist or mod)
                    except md.PackageNotFoundError:
                        ver = "?"
                return str(ver)

            self.check(f"import {mod}")(_imp)

    def kernel(self, name: str, code: str, expect: str) -> None:
        """真的起一个 Jupyter 内核执行一段代码：确认 Notebook 用的内核（python3 / ir）能启动并出结果。"""

        def _run() -> str:
            from jupyter_client.manager import start_new_kernel

            km, kc = start_new_kernel(kernel_name=name, startup_timeout=120)
            out: list[str] = []
            try:

                def hook(msg: dict) -> None:
                    c = msg.get("content", {})
                    if msg["msg_type"] == "stream":
                        out.append(c.get("text", ""))
                    elif msg["msg_type"] in ("execute_result", "display_data"):
                        out.append(c.get("data", {}).get("text/plain", ""))
                    elif msg["msg_type"] == "error":
                        out.append(f"{c.get('ename')}: {c.get('evalue')}")

                reply = kc.execute_interactive(code, timeout=120, output_hook=hook)
                if reply["content"]["status"] != "ok":
                    raise RuntimeError("".join(out) or "执行失败")
            finally:
                kc.stop_channels()
                km.shutdown_kernel(now=True)
            text = "".join(out).strip()
            if expect not in text:
                raise RuntimeError(f"输出 {text[:80]!r}，应包含 {expect!r}")
            return f"{name} 内核输出 {text[:60]}"

        self.check(f"Jupyter 内核 {name} 启动并执行")(_run)

    # ------------------------------------------------------------ 出图

    def plot(self, title: str, draw: Callable[[object], None]) -> None:
        """用 matplotlib 画一张图：检查中文字形没有缺失（缺字时 matplotlib 会发 Glyph missing 警告）。"""

        def _fig() -> str:
            import matplotlib

            matplotlib.use("Agg")
            import matplotlib.pyplot as plt

            fig, ax = plt.subplots(figsize=(4.8, 3.0), dpi=80)
            draw(ax)
            ax.set_title(title)
            buf = io.BytesIO()
            with warnings.catch_warnings(record=True) as caught:
                warnings.simplefilter("always")
                fig.tight_layout()
                fig.savefig(buf, format="png", dpi=80)
            plt.close(fig)
            missing = [str(w.message) for w in caught if "missing from font" in str(w.message)]
            if missing:
                raise RuntimeError(f"中文字形缺失：{missing[0]}")
            png = buf.getvalue()
            self.figure = {
                "title": title,
                "png": base64.b64encode(png).decode("ascii"),
                "bytes": len(png),
                "font": matplotlib.rcParams["font.sans-serif"][0],
            }
            return f"PNG {len(png) // 1024} KB，字体 {self.figure['font']}"

        self.check("出图（含中文标签）")(_fig)

    def attach_png(self, title: str, path: str, font: str = "") -> None:
        """用其他语言（R）画好的图作为报告里的自检图。"""
        with open(path, "rb") as f:
            png = f.read()
        self.figure = {"title": title, "png": base64.b64encode(png).decode("ascii"), "bytes": len(png), "font": font}

    # ------------------------------------------------------------ 报告

    def finish(self) -> None:
        packages = sorted(
            {(d.metadata["Name"] or "").lower().replace("_", "-"): d.version for d in md.distributions() if d.metadata["Name"]}.items()
        )
        passed = all(c["ok"] for c in self.checks) and bool(self.checks)
        report = {
            "schema": REPORT_SCHEMA,
            "env": self.env,
            "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "passed": passed,
            "durationMs": round((time.perf_counter() - self.started) * 1000),
            "python": platform.python_version(),
            "platform": f"{sys.platform}-{platform.machine()}",
            "local": os.environ.get("SRH_SELFTEST_LOCAL") or None,
            "checks": self.checks,
            "figure": self.figure,
            "packages": [[n, v] for n, v in packages],
            **self.extra,
        }
        out = self.args.out
        os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
        with open(out, "w", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False)
        failed = [c["name"] for c in self.checks if not c["ok"]]
        print(f"自检{'通过' if passed else '失败'}：{len(self.checks)} 项，失败 {len(failed)} 项，报告 {out}", flush=True)
        if not passed:
            sys.exit(1)


def rng(seed: int = 20261125):
    import numpy as np

    return np.random.default_rng(seed)
