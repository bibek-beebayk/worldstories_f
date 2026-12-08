import { trackAnalyticsEvent } from "@/lib/analytics";

export const VIDEO_MILESTONES = [0.25, 0.5, 0.75, 1] as const;

/** Matches COMPLETION_THRESHOLD on the backend so near-end rounding counts as 100%. */
export const VIDEO_COMPLETION_THRESHOLD = 0.995;

/**
 * Returns every video playback milestone (0.25, 0.5, 0.75, 1) strictly above
 * `previous` and reached by `current`.
 */
export function videoMilestonesCrossed(previous: number, current: number): number[] {
  const effective = current >= VIDEO_COMPLETION_THRESHOLD ? 1 : current;
  return VIDEO_MILESTONES.filter((m) => m > previous && effective >= m);
}

export function emitVideoMilestones(
  videoId: number,
  itemSlug: string,
  previous: number,
  current: number
): number {
  const crossed = videoMilestonesCrossed(previous, current);
  for (const milestone of crossed) {
    trackAnalyticsEvent({
      event_type: "video_progressed",
      video_id: videoId,
      value: milestone,
      metadata: {
        format: "video",
        milestone,
        item_slug: itemSlug,
      },
    });
  }
  const effective = current >= VIDEO_COMPLETION_THRESHOLD ? 1 : current;
  return Math.max(previous, effective);
}
