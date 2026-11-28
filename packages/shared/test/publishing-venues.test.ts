import { describe, expect, it } from 'vitest';
import {
  publishingVenue,
  publishingVenueBatch,
  publishingVenueProfile,
  publishingVenueProfiles,
  publishingVenues,
  publishingVenueWindow,
} from '../src';

describe('独立刊会和固定批次', () => {
  it('六个新刊会独立编号，旧标识仍解析原名及规则', () => {
    expect(publishingVenueProfiles).toHaveLength(6);
    expect(new Set(publishingVenueProfiles.map((venue) => venue.code)).size).toBe(6);
    expect(publishingVenueProfiles.map(({ legacyId }) => legacyId)).toEqual(
      publishingVenues.map(({ id }) => id),
    );
    for (const profile of publishingVenueProfiles) {
      expect(publishingVenue(profile.id)?.ruleVersion).toBe('2');
      expect(publishingVenue(profile.legacyId)?.ruleVersion).toBe('1');
      expect(publishingVenueProfile(profile.legacyId)).toBeUndefined();
      expect(new Set(profile.reviewSeats.map(({ id }) => id)).size).toBe(3);
    }
  });

  it('批次明确使用 AoE 或上海时区，截止当刻顺延至下一轮', () => {
    const token = publishingVenueBatch('token-gesture', 'TG-2026-12')!;
    const street = publishingVenueBatch('street-history', 'SH-2026-12')!;
    expect(token.submissionDueAt).toBe('2026-12-26T12:00:00.000Z');
    expect(street.submissionDueAt).toBe('2026-12-25T16:00:00.000Z');
    expect(token.metaReviewAt).toBe(token.commitOpensAt);
    expect(token.commitDueAt! < token.decisionAt).toBe(true);
    expect(street.commitDueAt).toBeUndefined();
    for (const [id, round] of [
      ['token-gesture', token],
      ['street-history', street],
    ] as const) {
      expect(
        publishingVenueWindow(id, new Date(Date.parse(round.submissionDueAt) - 1)).current?.id,
      ).toBe(round.id);
      const after = publishingVenueWindow(id, new Date(round.submissionDueAt));
      expect(after.current).toBeUndefined();
      expect(after.next?.id).toMatch(/-2027-01$/u);
      expect(publishingVenueWindow(id, new Date(after.next!.opensAt)).current?.id).toBe(
        after.next?.id,
      );
    }
  });
});
