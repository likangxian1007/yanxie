import { copyFile, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import { migrationsFolder } from '../src/db/migrate';

it('已有项目升级后保留文档改动、版本、评论和当前提醒', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'srh-streamline-'));
  const current = migrationsFolder();
  const journal = JSON.parse(await readFile(join(current, 'meta/_journal.json'), 'utf8')) as {
    entries: { tag: string }[];
  };
  const index = journal.entries.findIndex((e) => e.tag.endsWith('_streamline_workspace'));
  expect(index).toBeGreaterThan(0);
  const prior = { ...journal, entries: journal.entries.slice(0, index) };
  const db = await createDb('pglite:memory');
  try {
    await mkdir(join(dir, 'meta'));
    await writeFile(join(dir, 'meta/_journal.json'), JSON.stringify(prior));
    await Promise.all(
      prior.entries.map((e) => copyFile(join(current, e.tag + '.sql'), join(dir, e.tag + '.sql'))),
    );
    await db.migrate(dir);
    const actor = '{"kind":"user","id":"usr_test","name":"用户"}';
    await db.db.execute(
      sql`insert into users(id,email,name,password_hash) values('usr_test','test@example.test','用户','test')`,
    );
    await db.db.execute(
      sql`insert into projects(id,name,created_by) values('prj_test','课题','usr_test')`,
    );
    await db.db.execute(
      sql`insert into documents(id,project_id,title,created_by) values('doc_test','prj_test','草稿',${actor}::jsonb)`,
    );
    await db.db.execute(
      sql`insert into document_comments(id,document_id,project_id,author,body) values('cmt_test','doc_test','prj_test',${actor}::jsonb,'保留评论')`,
    );
    const hunks = JSON.stringify([
      { id: 'one', decision: 'accepted' },
      { id: 'two', decision: 'rejected' },
    ]);
    await db.db
      .execute(sql`insert into change_proposals(id,project_id,target_kind,target_id,title,author,review_id,base_state,draft_state,hunks)
       values('cp_test','prj_test','document','doc_test','提案',${actor}::jsonb,'rev_old',decode('00','hex'),decode('0102','hex'),${hunks}::jsonb)`);
    await db.db
      .execute(sql`insert into versions(id,project_id,target_kind,target_id,kind,content,content_hash,created_by)
       values('ver_test','prj_test','document','doc_test','manual','{"text":"原稿"}','hash',${actor}::jsonb)`);
    await db.db.execute(sql`insert into inbox_items(id,project_id,user_id,kind,title,href,source_id)
       select kind,'prj_test','usr_test',kind,'通知','/p/prj_test','orig' from unnest(array['decision','mention','conflict','finished','review','assignment']) as kind`);
    await db.db.execute(sql`insert into inbox_items(id,project_id,user_id,kind,title,href,source_id)
       values('keep_recheck','prj_test','usr_test','recheck','投递失败','/settings','notify_1'),
             ('drop_recheck','prj_test','usr_test','recheck','依据','/p/prj_test/plans?basis=tbs_old','tbs_old')`);
    await db.db.execute(sql`insert into events(project_id,seq,type,payload,actor) values
       ('prj_test',1,'todo.created','{"id":"tdo_old"}',${actor}::jsonb),
       ('prj_test',2,'inbox.created','{"id":"drop_recheck"}',${actor}::jsonb),
       ('prj_test',3,'inbox.created','{"id":"keep_recheck"}',${actor}::jsonb),
       ('prj_test',4,'proposal.created','{"id":"cp_test","reviewId":"rev_old"}',${actor}::jsonb)`);
    await db.migrate(current);
    await db.migrate(current);
    const rows = async (query: ReturnType<typeof sql>) =>
      ((await db.db.execute(query)) as unknown as { rows: unknown[] }).rows;
    expect(await rows(sql`select id from inbox_items order by id`)).toEqual(
      ['conflict', 'decision', 'finished', 'keep_recheck', 'mention'].map((id) => ({ id })),
    );
    expect(await rows(sql`select type,payload from events order by seq`)).toEqual([
      { type: 'inbox.created', payload: { id: 'keep_recheck' } },
      { type: 'proposal.created', payload: { id: 'cp_test', reviewId: null } },
    ]);
    expect(
      await rows(
        sql`select hunks,encode(draft_state,'hex') as draft from change_proposals where id='cp_test'`,
      ),
    ).toEqual([{ hunks: JSON.parse(hunks), draft: '0102' }]);
    expect(await rows(sql`select body from document_comments`)).toEqual([{ body: '保留评论' }]);
    expect(await rows(sql`select content from versions`)).toEqual([{ content: { text: '原稿' } }]);
    expect(
      await rows(sql`select table_name from information_schema.tables where table_schema='public'
      and table_name in ('boards','board_columns','cards','todos','reviews','review_participants','review_comments','plans','plan_versions','basis_proposals','personal_memory','team_basis')`),
    ).toEqual([]);
  } finally {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  }
}, 60_000);
