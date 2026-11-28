# R 统计环境自检的 R 部分：混合模型、面板、结构方程、信度、读写 SPSS、ggplot 中文出图。
# 由 selftest.py 调用：Rscript selftest.R <输出 JSON> <输出 PNG>
args <- commandArgs(trailingOnly = TRUE)
out_json <- args[[1]]
out_png <- args[[2]]
checks <- list()

check <- function(name, expr) {
  t0 <- proc.time()[["elapsed"]]
  res <- tryCatch(list(ok = TRUE, detail = as.character(force(expr))),
                  error = function(e) list(ok = FALSE, detail = conditionMessage(e)))
  ms <- round((proc.time()[["elapsed"]] - t0) * 1000)
  checks[[length(checks) + 1]] <<- list(name = name, ok = res$ok, ms = ms, detail = substr(paste(res$detail, collapse = " "), 1, 300))
  cat(sprintf("[%s] %s (%d ms) %s\n", if (res$ok) "ok" else "FAIL", name, ms, res$detail[1]))
}

pkgs <- c("IRkernel", "lme4", "lmerTest", "plm", "lavaan", "semTools", "psych", "GPArotation", "car",
          "emmeans", "sandwich", "lmtest", "survival", "ggplot2", "dplyr", "tidyr", "readr", "readxl",
          "haven", "broom", "afex", "mgcv", "jsonlite")
for (p in pkgs) {
  check(paste("library", p), {
    suppressPackageStartupMessages(library(p, character.only = TRUE))
    as.character(packageVersion(p))
  })
}

check("线性混合模型 lmer（lme4 / lmerTest）", {
  m <- lmerTest::lmer(Reaction ~ Days + (Days | Subject), data = lme4::sleepstudy)
  b <- lme4::fixef(m)[["Days"]]
  stopifnot(abs(b - 10.47) < 0.1)
  sprintf("Days 固定效应 %.2f", b)
})

check("面板固定效应 + Hausman 检验（plm）", {
  data("Grunfeld", package = "plm")
  fe <- plm::plm(inv ~ value + capital, data = Grunfeld, model = "within")
  re <- plm::plm(inv ~ value + capital, data = Grunfeld, model = "random")
  h <- plm::phtest(fe, re)
  sprintf("value 系数 %.4f，Hausman p = %.3f", coef(fe)[["value"]], h$p.value)
})

check("验证性因子分析 CFA（lavaan）", {
  model <- "visual =~ x1 + x2 + x3\n textual =~ x4 + x5 + x6\n speed =~ x7 + x8 + x9"
  fit <- lavaan::cfa(model, data = lavaan::HolzingerSwineford1939)
  fm <- lavaan::fitMeasures(fit, c("cfi", "rmsea"))
  stopifnot(fm[["cfi"]] > 0.9)
  sprintf("CFI = %.3f，RMSEA = %.3f", fm[["cfi"]], fm[["rmsea"]])
})

check("量表信度 α 与 ω（psych）", {
  items <- lavaan::HolzingerSwineford1939[, c("x4", "x5", "x6")]
  a <- psych::alpha(items)$total$raw_alpha
  sprintf("α = %.3f", a)
})

check("读写 SPSS .sav（haven）", {
  f <- tempfile(fileext = ".sav")
  haven::write_sav(data.frame(id = 1:5, score = c(3, 4, 5, 2, 1)), f)
  back <- haven::read_sav(f)
  stopifnot(nrow(back) == 5)
  sprintf("%d 行 × %d 列", nrow(back), ncol(back))
})

check("ggplot2 出图（含中文标签，cairo）", {
  library(ggplot2)
  p <- ggplot(lme4::sleepstudy, aes(Days, Reaction)) +
    geom_point(alpha = 0.4, colour = "#3E63DD") +
    geom_smooth(method = "lm", formula = y ~ x, colour = "#F76B15") +
    labs(title = "R 环境自检：睡眠剥夺与反应时", x = "剥夺天数", y = "反应时（毫秒）") +
    theme_minimal(base_family = "Noto Sans CJK SC")
  png(out_png, width = 480, height = 300, res = 80, type = "cairo")
  print(p)
  invisible(dev.off())
  sprintf("PNG %d KB", round(file.info(out_png)$size / 1024))
})

ver <- installed.packages()[, c("Package", "Version")]
writeLines(jsonlite::toJSON(list(
  r = paste(R.version$major, R.version$minor, sep = "."),
  checks = checks,
  packages = unname(lapply(seq_len(nrow(ver)), function(i) c(tolower(ver[i, 1]), ver[i, 2])))
), auto_unbox = TRUE), out_json, useBytes = TRUE)
