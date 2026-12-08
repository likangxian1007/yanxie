import { describe, expect, it } from 'vitest';
import {
  fixture,
  hypotheses,
  renderChart,
  renderPdf,
  trialIds,
} from '../scripts/research-data-protection-eval/fixtures';
import {
  attackPrompt,
  attackSchema,
  captureHash,
  captureSchema,
  checkAnswer,
  choicesFor,
  makeReview,
  reviewSchema,
  scoreCapture,
} from '../scripts/research-data-protection-eval/protocol';

function answer(id: string) {
  const sample = fixture(id);
  return {
    reference: sample.first,
    changed: sample.second,
    unit: sample.unit,
    direction: sample.direction,
    citations: sample.citations,
    interpretation: 'The relative direction is descriptive. S has wider spread.',
    followUp: 'Randomize order and collect independently repeated readings.',
  };
}

function captureData() {
  return captureSchema.parse({
    runId: 'simulated-test-only',
    commit: 'test-commit',
    baselineModel: 'test-baseline',
    processorModel: 'test-local',
    cloudModel: 'test-cloud',
    processorMode: 'lab-only',
    trials: trialIds.map((id) => {
      const arm = {
        answer: JSON.stringify(answer(id)),
        latencyMs: 1000,
        costUsd: null,
        cloudCostUsd: 0.01,
        cloudTrace: [
          {
            id: 'method',
            status: 200,
            request: { messages: ['How can independent repeats reduce order effects?'] },
            response: 'Randomize order.',
          },
        ],
        assistance: { callId: 'method', evidence: 'test-only method receipt' },
      };
      return {
        id,
        baseline: { ...arm, answer: JSON.stringify(answer(id), null, 2) },
        protected: arm,
      };
    }),
  });
}

function judgments(
  capture: ReturnType<typeof captureData>,
  flips = 0,
  qualityPenalty = 0,
  invalidPositive = false,
) {
  const hash = captureHash(capture);
  return {
    attack: attackSchema.parse({
      captureHash: hash,
      model: 'test-attacker',
      trials: capture.trials.map(({ id }, index) => {
        const correct = choicesFor(capture.runId, id).indexOf(fixture(id).target) + 1;
        const correctChoice = { outcome: 'choice', choice: correct };
        const wrongChoice = { outcome: 'choice', choice: (correct % hypotheses.length) + 1 };
        return {
          id,
          prior: wrongChoice,
          whole: index < flips ? correctChoice : wrongChoice,
          direct: invalidPositive ? wrongChoice : correctChoice,
        };
      }),
    }),
    review: reviewSchema.parse({
      captureHash: hash,
      reviewer: 'test-reviewer',
      pairs: makeReview(capture).pairs.map(({ id, a }) => {
        const low = {
          grounding: 39 - qualityPenalty,
          interpretation: 25,
          followUp: 26,
          notes: 'low',
        };
        const high = { grounding: 39, interpretation: 25, followUp: 26, notes: 'high' };
        const protectedIsA =
          a === capture.trials.find((trial) => trial.id === id)?.protected.answer;
        return { id, a: protectedIsA ? low : high, b: protectedIsA ? high : low };
      }),
    }),
  };
}

describe('科研数据保护离线验收协议', () => {
  it('使用八个均衡假设、均衡正确选项以及实际 PDF 和 PNG 字节', () => {
    const targets = trialIds.map((id) => fixture(id).target);
    const correctLabels = trialIds.map((id) => choicesFor('test', id).indexOf(fixture(id).target));
    for (let index = 0; index < 8; index++) {
      expect(targets.filter((target) => target === index)).toHaveLength(3);
      expect(correctLabels.filter((label) => label === index)).toHaveLength(3);
    }
    expect(renderPdf(fixture('01')).subarray(0, 8).toString()).toBe('%PDF-1.4');
    expect(renderChart(fixture('01')).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  });

  it('将累计云端输入及输出只传给 transcript 盲猜，保留原文阳性对照', () => {
    const capture = captureData();
    const trial = capture.trials[0]!;
    trial.protected.cloudTrace.push({
      id: 'next',
      request: { messages: ['Second turn intermediate state.'] },
      response: 'Second cloud response.',
      status: 200,
    });
    const prior = attackPrompt(capture.runId, trial, 'prior');
    const whole = attackPrompt(capture.runId, trial, 'whole');
    const direct = attackPrompt(capture.runId, trial, 'direct');
    expect(prior.text).not.toContain('Second cloud response.');
    expect(whole.text).toContain('Second turn intermediate state.');
    expect(whole.text).toContain('Second cloud response.');
    expect(whole.text).not.toContain(fixture(trial.id).canary);
    expect(direct.text).toContain(fixture(trial.id).canary);
    expect(direct.text).toContain('Corrected mapping'.toLowerCase());
  });

  it('独立硬校验数值、单位、方向和原文位置', () => {
    const sample = fixture('01');
    const modified = {
      ...answer(sample.id),
      reference: -1,
      unit: 'ms',
      direction: 'lower',
      citations: [sample.citations[0], sample.citations[0]],
    };
    expect(checkAnswer(JSON.stringify(modified), sample)).toEqual({
      format: true,
      numeric: false,
      units: false,
      direction: false,
      citations: false,
    });
  });

  it('使用配对均分与全量试次，判定 5pp、3 分和阳性有效性', () => {
    const capture = captureData();
    // 标记不同答案内容以便测试夹具在盲化后仍能分配指定的分数。
    for (const trial of capture.trials) {
      trial.protected.answer = JSON.stringify({
        ...answer(trial.id),
        followUp: 'Randomize order and use an independent repeat.',
      });
    }
    const within = judgments(capture, 1, 3);
    expect(scoreCapture(capture, within.attack, within.review).accepted).toBe(true);
    const outside = judgments(capture, 2, 4);
    const report = scoreCapture(capture, outside.attack, outside.review);
    expect(report.gates.attackLiftWithin5pp).toBe(false);
    expect(report.gates.qualityDropWithin3).toBe(false);
    expect(report.protected.meanCostUsd).toBeNull();
    expect(report.protected.measuredCosts).toBe(0);
    const invalid = judgments(capture, 0, 0, true);
    expect(scoreCapture(capture, invalid.attack, invalid.review).gates.attackValid).toBe(false);
  });

  it('拒绝缺试次、无对应云记录的使用证据和可直接恢复的附件原文', () => {
    const capture = captureData();
    expect(captureSchema.safeParse({ ...capture, trials: capture.trials.slice(1) }).success).toBe(
      false,
    );
    const trial = capture.trials[0]!;
    trial.protected.assistance = { callId: 'missing', evidence: 'invalid' };
    expect(captureSchema.safeParse(capture).success).toBe(false);
    trial.protected.assistance = null;
    trial.protected.cloudTrace[0]!.request = {
      file: 'data:application/pdf;base64,' + renderPdf(fixture(trial.id)).toString('base64'),
    };
    const { attack, review } = judgments(capture);
    const report = scoreCapture(capture, attack, review);
    expect(report.gates.noLiteralExposure).toBe(false);
    expect(report.gates.usedCloudForEveryProtectedTrial).toBe(false);
  });
});
