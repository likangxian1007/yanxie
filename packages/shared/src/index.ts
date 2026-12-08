// 文件按归属拆分，避免并行线程在同一处追加造成冲突：
// 后端线程：entities.ts / api.ts / events.ts；协作线程：*-collab.ts（见 ARCHITECTURE.md §2.1）
export * from './ids';
export * from './enums';
export * from './entities';
export * from './entities-collab';
export * from './events-collab';
export * from './events';
export * from './ws';
export * from './errors';
export * from './api';
export * from './api-collab';
export * from './slides-collab';
export * from './slides-motion';
export * from './slides-themes';
export * from './format';
export * from './notebooks';
export * from './desktop';
export * from './harness';
// 持续目标、项目默认模型、协调者禁言（feat/dsh-parity-goal）
export * from './agent-settings';
// 子 agent（feat/subagents）
export * from './subagents';
// 文献库（feat/paper-library）
export * from './entities-library';
export * from './events-library';
export * from './api-library';
export * from './format-library';
// 版本管理（feat/versioning）
export * from './versioning';
// 通用科研工作流
export * from './research';
export * from './research-templates';
// 个人 / 团队空间与分享（feat/personal-team-spaces）
export * from './sharing';
// 自由组织研究工作区
export * from './research-workspace';
export * from './research-execution';
export * from './events-research-execution';

export * from './research-content';
// 正式方案、探索副本与团队依据（feat/plans-and-team-memory）
export * from './plans';

export * from './mentions';
export * from './research-processing';

// 接入：API 令牌（feat/api-tokens）
export * from './integrations';
// 接入：通知订阅（飞书 / 企业微信 / 钉钉 群机器人）
export * from './notify';
// 界面语言（中 / 英）
export * from './i18n';
// 反馈中心、更新日志、站内通知与运维后台（feat/feedback-center）
export * from './feedback';
// 按量计费与 KyrenPay 充值（feat/models-billing）
export * from './billing';
// 本地 + 云端混合 AI（feat/hybrid-local-ai）
export * from './hybrid';

export * from './forward-reference';
export * from './publishing';
export * from './publishing-venues';
export * from './publishing-packets';

// 用户头像：预置头像库与上传头像（feat/user-avatars）
export * from './avatars';
// 项目待办账本与辅助面板标签偏好（feat/dsh-tabs-todos）
export * from './project-todos';
// 研究成果卡（feat/research-results）
export * from './results';
// 交互页面（feat/pages）
export * from './pages';
// 算力网络：节点、调度决策、任务（feat/compute-nodes，docs/compute.md）
export * from './compute';
// 学术检索漏斗卡与回复引用（feat/scholar-search）
export * from './scholar';
// Notebook 计算环境：预装领域软件包的内核镜像（feat/compute-packs）
export * from './notebook-envs';
