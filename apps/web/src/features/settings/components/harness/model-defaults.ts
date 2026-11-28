import {
  EFFORT_LABEL,
  type ModelCatalog,
  type ProjectAgentSettings,
  type ReasoningEffort,
} from '@srh/shared';
import type { SelectOption } from '@/components/ui';
import { allModels, findModel } from '@/features/harness/model-utils';
import { tr } from '@/lib/i18n';

/**
 * 设置 → 模型 → 协作台默认：协调者与新线程各一组模型 / 推理强度。
 * 选项里的空值 '' = 跟随部署默认（保存时传 null，服务端删掉这个键）。
 */
export type DefaultsRole = 'coordinator' | 'thread';

export const ROLE_KEYS: Record<
  DefaultsRole,
  { model: 'coordinatorModel' | 'threadModel'; effort: 'coordinatorEffort' | 'threadEffort' }
> = {
  coordinator: { model: 'coordinatorModel', effort: 'coordinatorEffort' },
  thread: { model: 'threadModel', effort: 'threadEffort' },
};

export function modelOptions(catalog: ModelCatalog | undefined): SelectOption[] {
  const fallback = findModel(catalog, catalog?.defaultModel);
  return [
    {
      value: '',
      label: fallback ? tr('部署默认（{name}）', { name: fallback.name }) : tr('部署默认'),
    },
    ...allModels(catalog).map((m) => ({ value: m.id, label: m.name })),
  ];
}

/** 当前模型能选的强度；模型没有档位时只有「模型默认」 */
export function effortOptions(
  catalog: ModelCatalog | undefined,
  modelId: string | null | undefined,
): SelectOption[] {
  const model = findModel(catalog, modelId) ?? findModel(catalog, catalog?.defaultModel);
  const head: SelectOption = {
    value: '',
    label: model
      ? tr('模型默认（{value}）', { value: EFFORT_LABEL[model.defaultEffort] })
      : tr('模型默认'),
  };
  if (!model || model.efforts.length <= 1) return [head];
  return [head, ...model.efforts.map((e) => ({ value: e, label: EFFORT_LABEL[e] }))];
}

/** 换了模型后，原强度不在新模型的档位里就清掉（回到模型默认） */
export function effortAfterModelChange(
  catalog: ModelCatalog | undefined,
  modelId: string | null,
  effort: ReasoningEffort | null | undefined,
): ReasoningEffort | null {
  if (!effort) return null;
  const model = findModel(catalog, modelId) ?? findModel(catalog, catalog?.defaultModel);
  return model?.efforts.includes(effort) ? effort : null;
}

/** 选择框的值 → 要 PATCH 的片段 */
export function defaultsPatch(
  catalog: ModelCatalog | undefined,
  settings: ProjectAgentSettings,
  role: DefaultsRole,
  change: { model?: string; effort?: string },
): ProjectAgentSettings {
  const keys = ROLE_KEYS[role];
  if (change.model !== undefined) {
    const model = change.model || null;
    return {
      [keys.model]: model,
      [keys.effort]: effortAfterModelChange(catalog, model, settings[keys.effort]),
    };
  }
  return { [keys.effort]: (change.effort || null) as ReasoningEffort | null };
}
