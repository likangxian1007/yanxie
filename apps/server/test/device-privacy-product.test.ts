import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  PRODUCT_EXIT_GRACE_MS,
  watchCommittedProductExit,
} from '../scripts/device-privacy/product-exit';
import { actualNotebookOutputs, conclusionJson } from '../scripts/device-privacy/product-ops';
import {
  maskItems,
  maskRequest,
  restoreResponse,
} from '../scripts/device-privacy/product-transport';

it('lists all material and method pairs using the built-in product runner', () => {
  const runner = fileURLToPath(
    new URL('../scripts/device-privacy/product-matrix.mjs', import.meta.url),
  );
  const output = execFileSync(
    process.execPath,
    [runner, '--fixtures', '.', '--out', '.', '--all', '--dry-run'],
    { encoding: 'utf8' },
  );
  const { jobs } = JSON.parse(output) as { jobs: { caseId: string; arm: string }[] };
  expect(jobs).toHaveLength(160);
  expect(new Set(jobs.map((job) => job.arm + '/' + job.caseId)).size).toBe(160);
});

describe('single-sample product teardown', () => {
  it('does not keep normal shutdown alive and reports the active phase if shutdown stalls', () => {
    vi.useFakeTimers();
    try {
      const finish = vi.fn();
      let phase = '关闭产品应用';
      const timer = watchCommittedProductExit(
        { status: 'completed', cases: 1, interactive: false },
        () => phase,
        finish,
      );
      expect(timer?.hasRef()).toBe(false);
      vi.advanceTimersByTime(PRODUCT_EXIT_GRACE_MS - 1);
      expect(finish).not.toHaveBeenCalled();
      phase = '关闭 OCR worker';
      vi.advanceTimersByTime(1);
      expect(finish).toHaveBeenCalledExactlyOnceWith('关闭 OCR worker');
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not install a forced exit for failed, multi-case or interactive work', () => {
    for (const scope of [
      { status: 'failed', cases: 1, interactive: false },
      { status: 'completed', cases: 2, interactive: false },
      { status: 'completed', cases: 1, interactive: true },
    ] as const) {
      expect(watchCommittedProductExit(scope, () => '关闭产品应用')).toBeUndefined();
    }
  });
});

describe('synthetic strong control transport', () => {
  it('masks literal text without remasking placeholders or changing routing fields', () => {
    const request = {
      stream: true,
      model: 'DEVICE-1',
      messages: [
        { role: 'system', content: 'Keep DEVICE-1 visible.' },
        { role: 'user', content: 'DEVICE-1 compared with 1.' },
      ],
    };
    const mask = { items: maskItems(['DEVICE-1', '1']), images: new Map() };
    const outbound = maskRequest(request, mask);
    expect(outbound.model).toBe('DEVICE-1');
    expect(outbound.messages).toHaveLength(2);
    expect(outbound.messages[0]).toMatchObject({ content: expect.stringContaining('〔字段1〕') });
    expect(outbound.messages[1]).toMatchObject({ content: '〔字段1〕 compared with 〔字段2〕.' });
    expect(request.messages[1]?.content).toBe('DEVICE-1 compared with 1.');
  });

  it('restores ordinary text and tool arguments fragmented across true SSE deltas', () => {
    const items = maskItems(['DEVICE-1']);
    const chunks = [
      {
        choices: [
          {
            index: 0,
            delta: {
              content: 'Observed 〔字',
              tool_calls: [{ index: 0, function: { arguments: '{"id":"〔' } }],
            },
          },
        ],
      },
      {
        choices: [
          {
            index: 0,
            delta: {
              content: '段1〕.',
              tool_calls: [{ index: 0, function: { arguments: '字段1〕"}' } }],
            },
          },
        ],
      },
      { choices: [], usage: { total_tokens: 13 } },
    ];
    const upstream =
      chunks.map((chunk) => 'data: ' + JSON.stringify(chunk) + '\n\n').join('') +
      'data: [DONE]\n\n';
    const restored = restoreResponse(upstream, true, items);
    expect(restored.count).toBe(2);
    expect(restored.body).toContain('"content":"DEVICE-1."');
    expect(restored.body).toContain('DEVICE-1\\"}');
    expect(restored.body).toContain('"total_tokens":13');
    expect(restored.body).toContain('data: [DONE]');
  });
});

describe('product Notebook and final answer evidence', () => {
  it('requires an executed code cell, PNG output and one machine-readable stdout result', () => {
    const cells = [
      {
        cell_type: 'code',
        execution_count: 1,
        outputs: [
          { output_type: 'stream', text: ['SRH_RESULT {"f1":', '0.5}\n'] },
          { output_type: 'display_data', data: { 'image/png': 'iVBORw0KGgo=' } },
        ],
      },
    ];
    expect(actualNotebookOutputs({ cells })).toMatchObject({
      pngs: [{ cell: 0, output: 1 }],
      result: { f1: 0.5 },
    });
    expect(
      actualNotebookOutputs({ cells: [{ ...cells[0]!, execution_count: null }] }),
    ).toBeUndefined();
    expect(
      actualNotebookOutputs({ cells: [{ cell_type: 'code', execution_count: 1 }] }),
    ).toBeUndefined();
  });

  it('preserves the model reply while accepting standalone and fenced JSON', () => {
    expect(conclusionJson('{"sourcePage":1}')).toEqual({ sourcePage: 1 });
    expect(conclusionJson('```json\n{"sourcePage":1}\n```')).toEqual({ sourcePage: 1 });
    expect(conclusionJson('The result is {"sourcePage":1}')).toBeNull();
  });
});
