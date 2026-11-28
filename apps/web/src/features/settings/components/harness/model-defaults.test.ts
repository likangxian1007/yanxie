import { describe, expect, it } from 'vitest';
import type { ModelCatalog } from '@srh/shared';
import {
  defaultsPatch,
  effortAfterModelChange,
  effortOptions,
  modelOptions,
} from './model-defaults';

const catalog = {
  defaultModel: 'ds/flash',
  defaultEffort: 'high',
  providers: [
    {
      id: 'ds',
      enabled: true,
      models: [
        {
          id: 'ds/flash',
          model: 'flash',
          name: 'Flash',
          efforts: ['off', 'high', 'max'],
          defaultEffort: 'high',
        },
        { id: 'lab/q', model: 'q', name: 'Qwen', efforts: ['high'], defaultEffort: 'high' },
      ],
    },
  ],
} as unknown as ModelCatalog;

describe('协作台默认的选项', () => {
  it('模型：第一项是部署默认，后面是目录里的模型', () => {
    expect(modelOptions(catalog).map((o) => [o.value, o.label])).toEqual([
      ['', '部署默认（Flash）'],
      ['ds/flash', 'Flash'],
      ['lab/q', 'Qwen'],
    ]);
  });

  it('强度：跟着所选模型；只有一档时只有「模型默认」', () => {
    expect(effortOptions(catalog, null).map((o) => o.value)).toEqual(['', 'off', 'high', 'max']);
    expect(effortOptions(catalog, 'lab/q')).toEqual([{ value: '', label: '模型默认（高）' }]);
  });

  it('换模型时不支持的强度清掉；空值存成 null', () => {
    expect(effortAfterModelChange(catalog, 'lab/q', 'max')).toBeNull();
    expect(effortAfterModelChange(catalog, 'ds/flash', 'max')).toBe('max');
    expect(defaultsPatch(catalog, { threadEffort: 'max' }, 'thread', { model: 'lab/q' })).toEqual({
      threadModel: 'lab/q',
      threadEffort: null,
    });
    expect(defaultsPatch(catalog, {}, 'coordinator', { model: '' })).toEqual({
      coordinatorModel: null,
      coordinatorEffort: null,
    });
    expect(defaultsPatch(catalog, {}, 'coordinator', { effort: 'max' })).toEqual({
      coordinatorEffort: 'max',
    });
    expect(defaultsPatch(catalog, {}, 'thread', { effort: '' })).toEqual({ threadEffort: null });
  });
});
