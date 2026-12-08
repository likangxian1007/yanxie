import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
} from 'drizzle-orm/pg-core';
import type {
  ComputeBenchmark,
  ComputeCloudInstance,
  ComputeHostAuthType,
  ComputeHostCategory,
  ComputeHostInfo,
  ComputeHostKind,
  ComputeHardware,
  ComputeJobTemplate,
  ComputePython,
  ComputeService,
  ComputeTier,
} from '@srh/shared';
import { createdAt, id, ts, updatedAt } from './_helpers';
import { projects, users } from './core';

/** 节点最近一次 hello 的内容（离线时也能显示硬件） */
export interface ComputeNodeInfo {
  agentVersion: string;
  os: string;
  hardware: ComputeHardware;
  devices: string[];
  services: ComputeService[];
  executors: string[];
  labels: string[];
  templates: ComputeJobTemplate[];
  /** 科研计算（§5）：Python 环境、脚本开关、单价；benchmark 跨重连保留 */
  python?: ComputePython | null;
  science?: {
    allowScripts: boolean;
    maxCores: number | null;
    pricePerHourUsd: number | null;
    cloudInstanceId: string | null;
  } | null;
  benchmark?: ComputeBenchmark | null;
  /** 研协本机助手（docs/desktop-client.md）：平台与本机主人打开的能力 */
  desktop?: {
    platform: string;
    capabilities: { inference: boolean; scripts: boolean; computerUse: boolean };
  } | null;
}

/**
 * 算力节点身份（docs/compute.md）。归属：后端（modules/compute）。
 * 令牌只存 sha256；吊销 = 写 revoked_at（行保留，便于审计）。在线状态、负载只在内存里。
 */
export const computeNodes = pgTable(
  'compute_nodes',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    tier: text('tier').$type<ComputeTier>().notNull().default('pc'),
    tokenHash: text('token_hash').notNull().unique(),
    info: jsonb('info').$type<ComputeNodeInfo>(),
    lastSeenAt: ts('last_seen_at'),
    revokedAt: ts('revoked_at'),
    createdAt: createdAt(),
  },
  (t) => [index('compute_nodes_user_idx').on(t.userId)],
);

/**
 * 自动开机的云主机（Vultr，docs/compute.md §6）：开机、就绪、销毁时间与单价，费用 = 时长 × 单价。
 * 只记录本程序自己创建（带标签）的实例。
 */
export const computeCloudInstances = pgTable(
  'compute_cloud_instances',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').$type<'vultr'>().notNull().default('vultr'),
    /** 云厂商的实例 id；创建请求失败时为 null */
    instanceId: text('instance_id'),
    plan: text('plan').notNull(),
    region: text('region').notNull(),
    status: text('status').$type<ComputeCloudInstance['status']>().notNull(),
    nodeId: text('node_id'),
    hourlyUsd: doublePrecision('hourly_usd').notNull(),
    reason: text('reason').notNull().default(''),
    error: text('error'),
    createdAt: createdAt(),
    readyAt: ts('ready_at'),
    destroyedAt: ts('destroyed_at'),
    /** 「可租规格」里成员手动租的（不装节点程序，不按空闲 / 掉线规则销毁，到 auto_destroy_at 才销毁） */
    manual: boolean('manual').notNull().default(false),
    /** 成员起的名字（手动租用） */
    label: text('label'),
    /** 公网 IPv4（就绪后从 Vultr 读回；界面默认打码） */
    mainIp: text('main_ip'),
    vcpus: integer('vcpus'),
    ramMb: integer('ram_mb'),
    diskGb: integer('disk_gb'),
    /** Vultr power_status：running / stopped */
    power: text('power'),
    /** 到这个时间自动销毁；null = 不自动（仍受每日预算约束） */
    autoDestroyAt: ts('auto_destroy_at'),
  },
  (t) => [index('compute_cloud_instances_user_idx').on(t.userId)],
);

/**
 * 云主机与服务器（docs/compute.md §8）：租来的 Vultr 实例与成员自己添加的 SSH 服务器
 * （学校算力 / Slurm 登录节点、自有服务器）。密码 / 私钥用 AES-256-GCM 加密后只存服务端。
 */
export const computeHosts = pgTable(
  'compute_hosts',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<ComputeHostKind>().notNull(),
    category: text('category').$type<ComputeHostCategory>().notNull().default('server'),
    name: text('name').notNull(),
    host: text('host'),
    port: integer('port').notNull().default(22),
    username: text('username').notNull().default('root'),
    authType: text('auth_type').$type<ComputeHostAuthType>().notNull().default('srh-key'),
    /** 加密后的密码或私钥（srh-key 时为 null，用成员的研协密钥） */
    secretEnc: text('secret_enc'),
    /** 第一次连上时记下的主机指纹（sha256），之后不一致就拒绝连接 */
    hostKeySha256: text('host_key_sha256'),
    cloudInstanceId: text('cloud_instance_id').references(() => computeCloudInstances.id, {
      onDelete: 'set null',
    }),
    info: jsonb('info').$type<ComputeHostInfo>(),
    lastCheckAt: ts('last_check_at'),
    lastCheckOk: boolean('last_check_ok'),
    lastCheckMessage: text('last_check_message'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('compute_hosts_user_idx').on(t.userId)],
);

/** 每个成员一把研协 SSH 密钥（ed25519）：租用时写进实例，也可以复制到学校服务器 */
export const computeUserKeys = pgTable('compute_user_keys', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  publicKey: text('public_key').notNull(),
  privateEnc: text('private_enc').notNull(),
  createdAt: createdAt(),
});

/** 每个用户的调度策略 */
export const computePolicies = pgTable('compute_policies', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  preferLocal: boolean('prefer_local').notNull().default(true),
  allowCloudFallback: boolean('allow_cloud_fallback').notNull().default(true),
  maxCloudSpendPerDay: doublePrecision('max_cloud_spend_per_day'),
  updatedAt: updatedAt(),
});
