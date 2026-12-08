import { LIMITS } from '@tgcloud/lib/limits.js';

/** Meters stay hidden until usage reaches this fraction of the ceiling. */
export const METER_VISIBILITY_THRESHOLD = 0.8;

/**
 * Live limit meters for the footer: each dimension as a usage ratio, plus the
 * first exceeded dimension (same priority order as checkLimits). A dimension
 * is `visible` only at ≥80% of its ceiling so the footer stays quiet while
 * there is comfortable headroom.
 *
 * @param {{ chars: number, blocks: number, media: number }} stats
 */
export function limitUsage(stats) {
  const entry = (value, max) => ({
    value,
    max,
    ratio: max > 0 ? Math.min(1, value / max) : 0,
    over: value > max,
    visible: max > 0 && value / max >= METER_VISIBILITY_THRESHOLD,
  });
  const chars = entry(stats.chars || 0, LIMITS.CHARS);
  const blocks = entry(stats.blocks || 0, LIMITS.BLOCKS);
  const media = entry(stats.media || 0, LIMITS.MEDIA);
  let over = null;
  if (chars.over) over = 'chars';
  else if (blocks.over) over = 'blocks';
  else if (media.over) over = 'media';
  return { chars, blocks, media, over };
}
