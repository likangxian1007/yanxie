import type { PublishingAsset } from './publishing';

export const publishingFileRoles = [
  'main',
  'title-page',
  'plate',
  'measurement',
  'evidence',
  'supplement',
  'permission',
  'response',
  'poster',
  'source',
] as const;
export type PublishingFileRole = (typeof publishingFileRoles)[number];

export interface PublishingFileEntry {
  asset: PublishingAsset;
  role: PublishingFileRole;
  publish: boolean;
}
export interface PublishingPacket {
  fingerprint: string;
  pdf: PublishingAsset;
  pages: number;
  /** Exact text of the paginated, author-approved PDF, including page locators. */
  text: string;
  /** Half-open character offsets into text for the typeset manuscript and each submitted supplement. */
  mainRange?: [number, number];
  materialRanges?: [number, number][];
  purpose: 'review' | 'proof';
  approvedBy?: string;
  approvedAt?: string;
}
export interface PublishingFileSet {
  entries: PublishingFileEntry[];
  packet?: PublishingPacket;
}
export function publishableFileRole(role: PublishingFileRole) {
  return ['plate', 'measurement', 'evidence', 'supplement', 'poster'].includes(role);
}
