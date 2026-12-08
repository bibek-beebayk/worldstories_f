import { useEffect, useRef } from "react";
import { AnalyticsEventType, trackAnalyticsEvent } from "@/lib/analytics";

export type ContentIdentity = { storySlug: string } | { blogSlug: string } | { videoId: number };

/**
 * Pause reading_session accumulation after this long without scroll, pointer,
 * key, touch, or wheel activity. Active listening/watching sessions are already
 * gated by `enabled = isPlaying` so playback itself counts as activity.
 */
export const SESSION_IDLE_TIMEOUT_MS = 60_000;

export function useContentSessionAnalytics(
  eventType: Extract<AnalyticsEventType, "reading_session" | "listening_session" | "watching_session">,
  identity: ContentIdentity | undefined,
  enabled: boolean = true,
  metadata: Record<string, string | number | boolean | null> = {}
) {
  const metadataRef = useRef(metadata);
  metadataRef.current = metadata;

  const storySlug = identity && "storySlug" in identity ? identity.storySlug : undefined;
  const blogSlug = identity && "blogSlug" in identity ? identity.blogSlug : undefined;
  const videoId = identity && "videoId" in identity ? identity.videoId : undefined;

  useEffect(() => {
    if ((!storySlug && !blogSlug && !videoId) || !enabled) return;
    const useIdleCheck = eventType === "reading_session";
    let startedAt = document.visibilityState === "visible" ? Date.now() : null;
    let accumulatedMs = 0;
    let isIdle = false;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const clearIdleTimer = () => {
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
    };

    const stop = () => {
      if (startedAt === null) return;
      accumulatedMs += Date.now() - startedAt;
      startedAt = null;
    };

    const scheduleIdleTimer = () => {
      if (!useIdleCheck || document.visibilityState !== "visible") return;
      clearIdleTimer();
      idleTimer = setTimeout(() => {
        idleTimer = null;
        isIdle = true;
        stop();
      }, SESSION_IDLE_TIMEOUT_MS);
    };

    const start = () => {
      if (document.visibilityState !== "visible") return;
      isIdle = false;
      if (startedAt === null) startedAt = Date.now();
      scheduleIdleTimer();
    };

    const onActivity = () => {
      if (document.visibilityState !== "visible") return;
      if (isIdle) {
        isIdle = false;
        if (startedAt === null) startedAt = Date.now();
      }
      scheduleIdleTimer();
    };

    // Sends what has accumulated so far, then zeroes it so the unmount cleanup
    // (or a later flush) can never count the same seconds twice. Under the
    // threshold nothing is sent and the time keeps accumulating. A tab close or
    // navigation away never runs the effect cleanup, so pagehide and
    // visibilitychange→hidden are the only places that time can be saved.
    const flush = () => {
      clearIdleTimer();
      stop();
      const seconds = Math.round(accumulatedMs / 1000);
      if (seconds < 2) return;
      accumulatedMs = 0;
      trackAnalyticsEvent({
        event_type: eventType,
        story_slug: storySlug,
        blog_slug: blogSlug,
        video_id: videoId,
        duration_seconds: seconds,
        metadata: { ...metadataRef.current, idle_aware: true },
      });
    };

    const visibilityChanged = () => {
      if (document.visibilityState === "visible") start();
      else flush();
    };

    if (startedAt !== null) {
      scheduleIdleTimer();
    }

    document.addEventListener("visibilitychange", visibilityChanged);
    window.addEventListener("pagehide", flush);
    // A page restored from the back/forward cache resumes without remounting.
    window.addEventListener("pageshow", start);
    if (useIdleCheck) {
      window.addEventListener("scroll", onActivity, { capture: true, passive: true });
      window.addEventListener("pointerdown", onActivity, { passive: true });
      window.addEventListener("pointermove", onActivity, { passive: true });
      window.addEventListener("keydown", onActivity);
      window.addEventListener("touchstart", onActivity, { passive: true });
      window.addEventListener("wheel", onActivity, { passive: true });
    }
    return () => {
      document.removeEventListener("visibilitychange", visibilityChanged);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("pageshow", start);
      if (useIdleCheck) {
        window.removeEventListener("scroll", onActivity, { capture: true });
        window.removeEventListener("pointerdown", onActivity);
        window.removeEventListener("pointermove", onActivity);
        window.removeEventListener("keydown", onActivity);
        window.removeEventListener("touchstart", onActivity);
        window.removeEventListener("wheel", onActivity);
      }
      flush();
    };
  }, [enabled, eventType, storySlug, blogSlug, videoId]);
}
