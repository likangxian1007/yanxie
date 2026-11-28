import { describe, expect, it } from 'vitest';
import type { NbOutput } from '@srh/shared';
import { loadConfig } from '../../src/config';
import { DockerHost, envImage } from '../../src/modules/notebooks/kernel/host';
import { envBrief, missingModuleHint } from '../../src/agents/tools/notebooks';

const missing = (mod: string): NbOutput[] => [
  {
    output_type: 'error',
    ename: 'ModuleNotFoundError',
    evalue: `No module named '${mod}'`,
    traceback: [],
  },
];

describe('计算环境：容器与镜像命名', () => {
  const config = loadConfig({ KERNEL_MODE: 'docker', KERNEL_IMAGE_PREFIX: 'srh-kernel' });
  const host = new DockerHost(config);

  it('通用环境沿用旧容器名，其他环境加后缀；网络和数据卷整个课题共用', () => {
    expect(host.names('prj_ABC')).toEqual({
      container: 'srh-kernel-prj_abc',
      network: 'srh-kn-prj_abc',
      volume: 'srh-nb-prj_abc',
    });
    expect(host.names('prj_ABC', 'social')).toEqual({
      container: 'srh-kernel-prj_abc-social',
      network: 'srh-kn-prj_abc',
      volume: 'srh-nb-prj_abc',
    });
  });

  it('镜像名 = 前缀-环境:latest', () => {
    expect(envImage(config, 'r')).toBe('srh-kernel-r:latest');
    expect(envImage(loadConfig({ KERNEL_IMAGE_PREFIX: 'reg/kn' }), 'ml')).toBe('reg/kn-ml:latest');
  });
});

describe('计算环境：给 agent 的说明', () => {
  it('envBrief 列出主要包和版本、语言和用法提示', () => {
    const b = envBrief('social');
    expect(b.language).toBe('python');
    expect(b.key_packages.some((p) => /^semopy \d/.test(p))).toBe(true);
    expect(b.hint.length).toBeGreaterThan(10);
    expect(envBrief('r').language).toBe('r');
    expect(envBrief('r').key_packages.some((p) => p.startsWith('lavaan '))).toBe(true);
  });

  it('ModuleNotFoundError 时指出哪个环境预装了这个包（含 import 名与包名不同的情况）', () => {
    expect(missingModuleHint(missing('semopy'), 'general')).toContain('社会科学定量');
    expect(missingModuleHint(missing('rdkit.Chem'), 'general')).toContain('化学与材料');
    expect(missingModuleHint(missing('sklearn'), 'text')).toContain('预装的包，却导入失败');
    expect(missingModuleHint(missing('nonexistent_pkg_xyz'), 'general')).toContain('pip install');
    expect(missingModuleHint([], 'general')).toBeNull();
  });
});
