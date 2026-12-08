// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { emitVideoMilestones, videoMilestonesCrossed } from "./videoMilestones";

const trackAnalyticsEvent = vi.fn();
vi.mock("@/lib/analytics", () => ({
  trackAnalyticsEvent: (...args: unknown[]) => trackAnalyticsEvent(...args),
}));

beforeEach(() => trackAnalyticsEvent.mockClear());

describe("videoMilestones", () => {
  it("crosses 25, 50, 75, and 100% milestones once each", () => {
    expect(videoMilestonesCrossed(0, 0.24)).toEqual([]);
    expect(videoMilestonesCrossed(0, 0.25)).toEqual([0.25]);
    expect(videoMilestonesCrossed(0.25, 0.6)).toEqual([0.5]);
    expect(videoMilestonesCrossed(0.5, 0.995)).toEqual([0.75, 1]);
    expect(videoMilestonesCrossed(1, 1)).toEqual([]);
  });

  it("emits video_progressed events with video_id and milestone metadata", () => {
    let highest = 0;
    highest = emitVideoMilestones(42, "intro-clip", highest, 0.55);
    expect(highest).toBe(0.55);
    expect(trackAnalyticsEvent).toHaveBeenCalledTimes(2);
    expect(trackAnalyticsEvent).toHaveBeenNthCalledWith(1, {
      event_type: "video_progressed",
      video_id: 42,
      value: 0.25,
      metadata: { format: "video", milestone: 0.25, item_slug: "intro-clip" },
    });
    expect(trackAnalyticsEvent).toHaveBeenNthCalledWith(2, {
      event_type: "video_progressed",
      video_id: 42,
      value: 0.5,
      metadata: { format: "video", milestone: 0.5, item_slug: "intro-clip" },
    });

    // Seeking backwards does not re-emit already crossed milestones.
    highest = emitVideoMilestones(42, "intro-clip", highest, 0.3);
    expect(highest).toBe(0.55);
    expect(trackAnalyticsEvent).toHaveBeenCalledTimes(2);

    // Reaching the end emits 75% and 100%.
    highest = emitVideoMilestones(42, "intro-clip", highest, 1);
    expect(highest).toBe(1);
    expect(trackAnalyticsEvent).toHaveBeenCalledTimes(4);
    expect(trackAnalyticsEvent).toHaveBeenLastCalledWith({
      event_type: "video_progressed",
      video_id: 42,
      value: 1,
      metadata: { format: "video", milestone: 1, item_slug: "intro-clip" },
    });
  });
});
