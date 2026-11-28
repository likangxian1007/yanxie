import { describe, expect, it } from 'vitest';
import type { Message } from '@srh/shared';
import { chatMarkdown, exportFileName } from './export-chat';

const msg = (over: Partial<Message>): Message =>
  ({
    id: 'msg_1',
    author: { kind: 'user', id: 'u1', name: '林晓' },
    body: '帮我查一下',
    createdAt: '2026-11-24T10:00:00.000Z',
    ...over,
  }) as Message;

describe('/export', () => {
  it('每条消息一个小标题，系统消息写成引用', () => {
    const md = chatMarkdown(
      '查文献',
      [
        msg({}),
        msg({ id: 'm2', author: { kind: 'agent', id: 'a', name: '研协' }, body: '好的\n马上' }),
        msg({
          id: 'm3',
          author: { kind: 'system', id: null, name: '系统' },
          body: '已解决\n第二行',
        }),
      ],
      new Date('2026-11-24T12:00:00.000Z'),
    );
    expect(md.startsWith('# 查文献\n')).toBe(true);
    expect(md).toContain('共 3 条消息');
    expect(md).toMatch(/## 林晓 · 2026-11-24 \d\d:00\n\n帮我查一下/u);
    expect(md).toContain('好的\n马上');
    expect(md).toContain('> 已解决\n> 第二行');
  });

  it('文件名去掉非法字符并带日期', () => {
    expect(exportFileName('a/b: c?', new Date('2026-11-24T12:00:00.000Z'))).toBe(
      'a-b-c-2026-11-24.md',
    );
    expect(exportFileName('///', new Date('2026-11-24T12:00:00.000Z'))).toBe('chat-2026-11-24.md');
  });
});
