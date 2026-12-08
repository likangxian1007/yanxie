import { describe, expect, it } from 'vitest';
import {
  ScienceProfiles,
  hostKey,
  planScienceJobMulti,
  scriptKey,
} from '../src/modules/compute/multiobj';
import {
  planScienceJob,
  type CloudOffer,
  type ScienceCandidate,
  type ScienceProfile,
} from '../src/modules/compute/science';

/**
 * 多目标规划与性能画像（docs/compute.md §5.3）：纯函数，不起节点。
 * 数字取自 11-28 线上复测：vc2-4c-8gb 单核分 0.563、32 组伊辛 CPU 511.5 秒 / 墙钟 193 秒。
 */

const pc = (over: Partial<ScienceCandidate> = {}): ScienceCandidate => ({
  id: 'cnd_pc',
  name: '本机 PC',
  tier: 'pc',
  mine: true,
  online: true,
  hasPython: true,
  allowScripts: true,
  cores: 16,
  memoryGb: 63,
  maxCores: null,
  cpuLoad: 10,
  running: 0,
  singleScore: 1.0,
  pricePerHourUsd: null,
  onBattery: false,
  ...over,
});

const offer: CloudOffer = {
  plan: 'vc2-4c-8gb',
  vcpus: 4,
  ramGb: 8,
  hourlyUsd: 0.0595,
  bootSec: 240,
};

const job = (over: Partial<ScienceProfile> = {}): ScienceProfile => ({
  kind: 'script',
  privacy: 'cloud-ok',
  cpuHours: null,
  memGb: 1,
  cases: 32,
  placement: 'auto',
  nodeId: null,
  maxSlices: 8,
  cores: null,
  ...over,
});

const policy = { preferLocal: true, allowCloud: true, cloudBudgetLeftUsd: 2 };

describe('ScienceProfiles 性能画像', () => {
  it('按真实运行记录学到每组 CPU 秒与并行效率', () => {
    const p = new ScienceProfiles();
    const key = scriptKey('def run(p): pass')!;
    p.observe({
      scriptKey: key,
      hostKey: hostKey(null, 'vc2-4c-8gb'),
      cases: 32,
      cores: 4,
      wallSec: 193.1,
      cpuSec: 511.5,
      single: 0.563,
    });
    const cal = p.calibration(key);
    expect(cal.script!.caseRefSec).toBeCloseTo((511.5 * 0.563) / 32, 3);
    const h = cal.host('plan:vc2-4c-8gb')!;
    expect(h.single).toBe(0.563);
    expect(h.efficiency).toBeCloseTo(511.5 / (4 * 193.1), 3);
  });

  it('有历史时用实测规模替代用户声明，预估接近实际', () => {
    const p = new ScienceProfiles();
    const key = scriptKey('ising')!;
    p.observe({
      scriptKey: key,
      hostKey: hostKey(null, 'vc2-4c-8gb'),
      cases: 32,
      cores: 4,
      wallSec: 193.1,
      cpuSec: 511.5,
      single: 0.563,
    });
    // 用户声明 2 CPU·小时（11-28 那次就是这样声明的），本机不可用，只能临时开机
    const prof = job({ cpuHours: 2, placement: 'cloud' });
    const rules = planScienceJob(prof, [], policy, offer);
    const multi = planScienceJobMulti(prof, [], policy, offer, 'balanced', p.calibration(key));
    const actual = 193.1;
    const computeSec = (pl: typeof rules.placements) => pl[0]!.estimateSec;
    expect(Math.abs(computeSec(rules.placements) - actual) / actual).toBeGreaterThan(5);
    expect(Math.abs(computeSec(multi.placements) - actual) / actual).toBeLessThan(0.05);
    expect(multi.reason).toContain('实测');
  });
});

describe('planScienceJobMulti 多目标规划', () => {
  it('小任务留本机：不花钱且不比开机慢多少', () => {
    const plan = planScienceJobMulti(job({ cases: 8 }), [pc()], policy, offer, 'balanced');
    expect(plan.ok).toBe(true);
    expect(plan.placements[0]!.nodeId).toBe('cnd_pc');
    expect(plan.estimateCostUsd).toBe(0);
  });

  it('本机很忙的大任务：均衡目标会用云端分担', () => {
    const plan = planScienceJobMulti(
      job({ cases: 256, cpuHours: 4 }),
      [pc({ cpuLoad: 90 })],
      policy,
      offer,
      'balanced',
    );
    expect(plan.ok).toBe(true);
    expect(plan.placements.some((p) => p.provision)).toBe(true);
  });

  it('省钱目标在同样情况下更倾向本机', () => {
    const big = job({ cases: 256, cpuHours: 1 });
    const cheap = planScienceJobMulti(big, [pc({ cpuLoad: 50 })], policy, offer, 'cheap');
    const fast = planScienceJobMulti(big, [pc({ cpuLoad: 50 })], policy, offer, 'fast');
    expect(cheap.estimateCostUsd!).toBeLessThanOrEqual(fast.estimateCostUsd!);
    expect(fast.estimateSec!).toBeLessThanOrEqual(cheap.estimateSec!);
  });

  it('跑满 2 个任务的节点不参与，写明原因', () => {
    const plan = planScienceJobMulti(job(), [pc({ running: 2 })], policy, offer, 'balanced');
    expect(plan.candidates.find((c) => c.nodeId === 'cnd_pc')?.rejected).toContain('已在跑');
    expect(plan.placements.every((p) => p.provision)).toBe(true);
  });

  it('超预算的方案剔除；都不行时失败', () => {
    const plan = planScienceJobMulti(
      job({ placement: 'cloud' }),
      [],
      { ...policy, cloudBudgetLeftUsd: 0.01 },
      offer,
      'fast',
    );
    expect(plan.ok).toBe(false);
  });

  it('仅本机的数据不会上云', () => {
    const plan = planScienceJobMulti(
      job({ privacy: 'local-only', cases: 512, cpuHours: 10 }),
      [pc({ cpuLoad: 95 })],
      policy,
      offer,
      'fast',
    );
    expect(plan.placements.every((p) => p.nodeId === 'cnd_pc')).toBe(true);
  });
});
