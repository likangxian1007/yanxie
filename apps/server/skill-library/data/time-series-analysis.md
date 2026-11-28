---
slug: time-series-analysis
name: 时间序列分析
nameEn: Time series analysis
summary: 识别趋势与季节、检验平稳性，建 ARIMA/VAR/中断时间序列等模型并评估预测
summaryEn: Identify trend and seasonality, test stationarity, fit ARIMA/VAR/interrupted series models and evaluate forecasts
description: 当数据是按时间顺序等间隔观测的序列（日度、月度、年度指标、传感器读数、监测数据），需要描述趋势与季节、做预测、检验干预或政策前后的变化、分析多个序列之间的动态关系时加载：给出分解、平稳性检验、ARIMA/SARIMA、VAR 与协整、中断时间序列、结构突变和预测评估流程。
category: data
group: 统计推断
disciplines: [general, econ, eng, life, social]
stages: [analyze]
version: 1
---

## 什么时候用

- 单个或多个按时间记录的序列，需要描述、建模或预测。
- 评估某个时点的干预、政策、事件对序列的影响（中断时间序列）。
- 判断序列中是否存在结构突变。
- 研究多个序列之间的领先滞后关系或长期均衡关系。

多个单位的面板数据转 `panel-fixed-effects` 或 `did-analysis`；仪器信号的滤波与频谱分析转 `signal-processing`。

## 你需要准备

缺哪项就问成员：

1. 序列的定义、单位、采样频率与时间范围；是否等间隔，是否有缺失时点。
2. 分析目的：描述、预测（预测期多长）、干预效应、变量间关系。
3. 已知的季节周期（周、月、年）、节假日或日历效应、口径变化。
4. 干预或事件的时点（如有），以及是否有对照序列。
5. 软件：R（forecast、fable、tseries、urca、vars、strucchange）、Python（statsmodels）、Stata（tsset 系列）、EViews。

## 步骤

1. **整理与作图**（edit_notebook、run_notebook_cells）。设置时间索引（R `tsibble::as_tsibble()`，Python `pd.DatetimeIndex` 加 `asfreq()`，Stata `tsset`）；检查缺失时点和重复时点；画时序图、季节子序列图（R `feasts::gg_subseries()`）、按年叠加图。口径变化或异常点先标注。
2. **分解**。STL 分解为趋势、季节、残差（R `stl()` 或 `feasts::STL()`，Python `statsmodels.tsa.seasonal.STL`）；方差随水平增大时先取对数或 Box–Cox 变换。
   日历与口径处理：月度数据的工作日数、春节等移动假日会造成伪季节波动，可加入日历回归变量，或使用 X-13ARIMA-SEATS 做季节调整（R `seasonal::seas()`）；统计口径变化、行政区划调整要在变化点加虚拟变量或做衔接处理，不能直接当作趋势；缺失时点少量时用线性插值或季节性插值（R `imputeTS::na_seadec()`），并在报告中注明数量与方法，连续大段缺失则只分析完整区间。
3. **平稳性检验**。ADF 检验（原假设有单位根；R `tseries::adf.test()`、`urca::ur.df()`，Python `statsmodels.tsa.stattools.adfuller`，Stata `dfuller`）与 KPSS 检验（原假设平稳；`kpss`）结合判断；不平稳时差分（季节差分加普通差分），R `forecast::ndiffs()`、`nsdiffs()` 给出建议差分阶数。
4. **自相关结构**。ACF 与 PACF 图初判 AR、MA 阶数；季节滞后处的显著自相关提示季节项。
5. **单变量建模**：
   - ARIMA/SARIMA：R `forecast::auto.arima()` 或 `fable::ARIMA()`，Python `statsmodels.tsa.arima.model.ARIMA`、`SARIMAX`（可加外生变量）；按 AICc 选阶，自动选择结果需人工复核；
   - 指数平滑 ETS：`forecast::ets()`、`fable::ETS()`，适合趋势与季节明显的预测；
   - 多重季节或日度数据可用 TBATS、Prophet（需注意其默认设定，结果要与简单基准比较）；
   - 波动率建模：GARCH（R `rugarch`，Python `arch`）。
6. **残差诊断**。残差 ACF 图与 Ljung–Box 检验（R `Box.test(type = "Ljung-Box")`、`forecast::checkresiduals()`，Python `acorr_ljungbox`），残差应接近白噪声；仍有自相关时调整模型。
7. **干预效应：中断时间序列（ITS）**。分段回归 y = β₀ + β₁·时间 + β₂·干预后 + β₃·干预后时间 + 季节项，β₂ 为水平变化，β₃ 为斜率变化；用 Newey–West 标准误（R `sandwich::NeweyWest()`，Stata `newey`）或在 ARIMA 中加入干预变量处理自相关；干预前至少约 8 个时点更稳妥（Bernal 等 2017 教程）。有对照序列时用对照 ITS，增强因果解释。
8. **结构突变**。已知断点用 Chow 检验；未知断点用 Bai–Perron 多重断点检验（R `strucchange::breakpoints()`，Stata `estat sbsingle`）。
9. **多变量关系**。各序列平稳时用 VAR（R `vars::VAR()`，按 AIC 或 SC 选滞后，Python `statsmodels.tsa.api.VAR`）、脉冲响应和方差分解；同阶单整时先做协整检验（Engle–Granger 两步法或 Johansen 检验，R `urca::ca.jo()`），存在协整用 VECM。Granger 因果只表示预测意义上的领先关系，不等于因果。
10. **预测评估**。保留最后一段作为测试期，或用滚动原点交叉验证（R `forecast::tsCV()`、`fable::stretch_tsibble()`）；指标用 MAE、RMSE、MASE（可跨序列比较）；必须与朴素基准（随机游走、季节朴素）比较；报告预测区间而不只是点预测。
11. **报告写法**。写明数据频率与时间范围、变换与差分、模型阶数及选择依据（AICc、残差检验）、估计软件与版本、测试期设定、与基准的比较结果；预测结果附预测区间及其含义（模型设定正确时的覆盖概率），并说明区间未包含模型设定不确定性和未来结构变化。干预分析写明干预时点的确定依据、是否设置过渡期、是否存在同期其他事件。
12. **记录**。模型选择用 ask_decision 请成员确认；主要结论用 research_finding 记录，附笔记本单元位置。

## 产出物

- 笔记本：作图、分解、平稳性检验、建模、残差诊断、干预或断点分析、预测评估；
- 课题文档「时间序列分析报告」（create_document）：数据描述与时序图、分解图、检验结果表、模型设定与参数表、残差诊断、干预效应或预测结果、与基准的比较、局限说明。

检验结果表：| 序列 | 变换 | ADF 统计量 (p) | KPSS 统计量 (p) | 差分阶数 |

## 检查清单

- [ ] 时间索引完整，缺失与重复时点已处理
- [ ] 做了时序图与分解，变换有依据
- [ ] ADF 与 KPSS 结合判断平稳性
- [ ] 残差通过白噪声检验
- [ ] 干预分析处理了自相关和季节性
- [ ] 预测与朴素基准比较，报告预测区间
- [ ] 非平稳序列回归前检查了协整

## 常见坑

- 两个都有趋势的非平稳序列直接回归，得到伪回归的高 R² 和显著系数。
- 用随机划分的交叉验证评估预测，未来信息泄漏到训练中。
- 中断时间序列不处理自相关，标准误过小。
- 把 Granger 因果写成因果关系。
- 只报告复杂模型的预测精度，不和朴素预测比较。
- 忽略口径变化或节假日，把它们当成干预效应。

## 使用案例

### 评估干预前后的序列变化
**你说**：/time-series-analysis 我的课题是【研究问题】，序列是【指标，频率，时间范围】，干预发生在【时点】，可能的季节周期是【周期】，有/无对照序列【对照】，请做中断时间序列分析。
**产出**：
- 时序图与分解图：【趋势、季节、干预时点标注】
- 平稳性与自相关：| 检验 | 统计量 | p | 结论 |
- 分段回归结果：| 参数 | 含义 | 估计 | Newey–West SE | 95% CI |
- 残差诊断：【Ljung–Box 结果】
- 反事实对比图：【干预后实际值 vs 无干预预测】

### 序列预测
**你说**：/time-series-analysis 我的课题需要预测【指标】未来【期数】，历史数据是【频率与长度】，请比较几种模型并给出预测区间。
**产出**：
- 模型比较：| 模型 | 测试期 MAE | RMSE | MASE |（含朴素基准）
- 最终模型与参数：【……】
- 预测表：| 时期 | 点预测 | 80% 区间 | 95% 区间 |
