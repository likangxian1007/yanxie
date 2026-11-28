import { ThreadTidyProposal } from '@srh/shared';

/** 消息 meta.tidy 里的整理卡；没有或格式不对返回 null */
export function readTidy(meta: unknown): ThreadTidyProposal | null {
  const raw = (meta as { tidy?: unknown } | null | undefined)?.tidy;
  if (!raw) return null;
  const parsed = ThreadTidyProposal.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
