import { useCallback, useEffect, useRef, useState } from "react";
import type { StoryOpenTrigger } from "./useStoryReadingEvents";

/**
 * Visible time (ms) a reader must remain open before counting as a real read
 * even without a scroll, page turn, or pointer/key/touch interaction.
 * Prevents instant bounces and bots that merely load a reader route from
 * emitting `story_started` / `story_resumed`.
 */
export const READING_DWELL_MS = 10_000;

interface UseReadingActivationOptions {
  /** Only listen / tick once the reader has loaded its content. */
  enabled: boolean;
  /** Reset activation whenever the reader switches to a different story. */
  resetKey: string | undefined;
  /** Override the dwell threshold (defaults to 10 seconds of visible time). */
  dwellMs?: number;
}

/**
 * Tracks whether the reader has actually engaged with a text/EPUB/PDF surface:
 * either via a real user interaction (scroll, key, pointer, touch, wheel, or
 * explicit page turn) or after `dwellMs` of visible time in the foreground tab.
 */
export function useReadingActivation({
  enabled,
  resetKey,
  dwellMs = READING_DWELL_MS,
}: UseReadingActivationOptions) {
  const [state, setState] = useState<{ active: boolean; trigger?: StoryOpenTrigger }>({
    active: false,
  });
  const lastKeyRef = useRef<string | undefined>(resetKey);

  useEffect(() => {
    if (lastKeyRef.current !== resetKey) {
      lastKeyRef.current = resetKey;
      setState({ active: false });
    }
  }, [resetKey]);

  const markInteracted = useCallback(() => {
    setState((prev) => (prev.active ? prev : { active: true, trigger: "interaction" }));
  }, []);

  useEffect(() => {
    if (!enabled || state.active) return;

    const onInteract = () => {
      setState((prev) => (prev.active ? prev : { active: true, trigger: "interaction" }));
    };

    // Capture scroll so inner scroll containers (StoryReader, EpubReader, PdfReader)
    // trigger activation just like window scrolls.
    window.addEventListener("scroll", onInteract, { capture: true, passive: true });
    window.addEventListener("pointerdown", onInteract, { passive: true });
    window.addEventListener("touchstart", onInteract, { passive: true });
    window.addEventListener("keydown", onInteract);
    window.addEventListener("wheel", onInteract, { passive: true });

    let remainingMs = dwellMs;
    let startedAt: number | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleDwell = () => {
      if (document.visibilityState !== "visible") return;
      clearTimer();
      startedAt = Date.now();
      timerId = setTimeout(() => {
        timerId = null;
        startedAt = null;
        setState((prev) => (prev.active ? prev : { active: true, trigger: "dwell" }));
      }, Math.max(0, remainingMs));
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        scheduleDwell();
      } else {
        clearTimer();
        if (startedAt !== null) {
          remainingMs = Math.max(0, remainingMs - (Date.now() - startedAt));
          startedAt = null;
        }
      }
    };

    scheduleDwell();
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      clearTimer();
      window.removeEventListener("scroll", onInteract, { capture: true });
      window.removeEventListener("pointerdown", onInteract);
      window.removeEventListener("touchstart", onInteract);
      window.removeEventListener("keydown", onInteract);
      window.removeEventListener("wheel", onInteract);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled, state.active, dwellMs]);

  return {
    active: state.active,
    trigger: state.trigger,
    markInteracted,
  };
}
