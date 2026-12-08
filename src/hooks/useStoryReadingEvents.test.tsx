// @vitest-environment jsdom

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStoryReadingEvents, type ReadingFormat, type StoryOpenTrigger } from "./useStoryReadingEvents";
import { READING_DWELL_MS, useReadingActivation } from "./useReadingActivation";
import { useAudioPlayback } from "./audio/useAudioPlayback";

const trackAnalyticsEvent = vi.fn();
vi.mock("@/lib/analytics", () => ({
  trackAnalyticsEvent: (...args: unknown[]) => trackAnalyticsEvent(...args),
}));

function Harness({
  slug,
  progress,
  ready = true,
  active = true,
  format = "chapter",
  trigger = "interaction",
}: {
  // No default: a default parameter also applies to an explicitly passed
  // `undefined`, which would quietly defeat the "no story" test below.
  slug: string | undefined;
  progress: number;
  ready?: boolean;
  active?: boolean;
  format?: ReadingFormat;
  trigger?: StoryOpenTrigger;
}) {
  useStoryReadingEvents({ storySlug: slug, format, progress, ready, active, trigger });
  return null;
}

function ChapterReaderHarness({
  slug,
  progress = 0,
  ready = true,
}: {
  slug: string | undefined;
  progress?: number;
  ready?: boolean;
}) {
  const activation = useReadingActivation({ enabled: Boolean(slug) && ready, resetKey: slug });
  useStoryReadingEvents({
    storySlug: slug,
    format: "chapter",
    progress,
    ready,
    active: activation.active,
    trigger: activation.trigger,
  });
  return <div>Chapter text</div>;
}

function AudioPlayerHarness({
  slug,
  audioSrc,
  progress = 0,
}: {
  slug: string;
  audioSrc: string | null;
  progress?: number;
}) {
  const player = useAudioPlayback({ audioSrc, storySlug: slug });
  useStoryReadingEvents({
    storySlug: slug,
    format: "audio",
    progress,
    ready: true,
    active: player.hasUserPlayed,
    trigger: "play",
  });
  return (
    <div>
      <audio ref={player.audioRef} {...player.audioElementProps} src={audioSrc || undefined} />
      <button type="button" onClick={player.togglePlay}>
        Toggle Play
      </button>
    </div>
  );
}

const eventTypes = () =>
  trackAnalyticsEvent.mock.calls.map((call) => (call[0] as { event_type: string }).event_type);

beforeEach(() => {
  trackAnalyticsEvent.mockClear();
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useStoryReadingEvents", () => {
  it("records a start when the reader arrives at the beginning", () => {
    render(<Harness slug="a-tale" progress={0} />);

    expect(eventTypes()).toEqual(["story_started"]);
    expect(trackAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        story_slug: "a-tale",
        value: 0,
        metadata: { format: "chapter", trigger: "interaction" },
      })
    );
  });

  it("records a resume when the reader arrives partway in", () => {
    render(<Harness slug="a-tale" progress={0.4} />);

    expect(eventTypes()).toEqual(["story_resumed"]);
    expect(trackAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        story_slug: "a-tale",
        value: 0.4,
        metadata: { format: "chapter", trigger: "interaction" },
      })
    );
  });

  it("treats a position barely off zero as a start, not a resume", () => {
    render(<Harness slug="a-tale" progress={0.004} />);

    expect(eventTypes()).toEqual(["story_started"]);
  });

  it("waits for the saved position before deciding", () => {
    const { rerender } = render(<Harness slug="a-tale" progress={0} ready={false} />);
    expect(trackAnalyticsEvent).not.toHaveBeenCalled();

    rerender(<Harness slug="a-tale" progress={0.6} ready />);

    expect(eventTypes()).toEqual(["story_resumed"]);
  });

  it("does not emit on page load until active becomes true", () => {
    const { rerender } = render(
      <Harness slug="a-tale" progress={0} ready active={false} format="audio" trigger="play" />
    );
    expect(trackAnalyticsEvent).not.toHaveBeenCalled();

    rerender(<Harness slug="a-tale" progress={0} ready active format="audio" trigger="play" />);
    expect(eventTypes()).toEqual(["story_started"]);
    expect(trackAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        event_type: "story_started",
        story_slug: "a-tale",
        metadata: { format: "audio", trigger: "play" },
      })
    );
  });

  it("opens a story only once however often progress moves", () => {
    const { rerender } = render(<Harness slug="a-tale" progress={0} />);
    rerender(<Harness slug="a-tale" progress={0.02} />);
    rerender(<Harness slug="a-tale" progress={0.04} />);

    expect(eventTypes()).toEqual(["story_started"]);
  });

  it("records each quarter as the reader passes it", () => {
    const { rerender } = render(<Harness slug="a-tale" progress={0} />);
    rerender(<Harness slug="a-tale" progress={0.3} />);
    rerender(<Harness slug="a-tale" progress={0.55} />);

    expect(eventTypes()).toEqual(["story_started", "story_progressed", "story_progressed"]);
    expect(trackAnalyticsEvent).toHaveBeenLastCalledWith(
      expect.objectContaining({
        event_type: "story_progressed",
        metadata: { format: "chapter", milestone: 0.5 },
      })
    );
  });

  it("does not re-record a quarter the reader scrolls back through", () => {
    const { rerender } = render(<Harness slug="a-tale" progress={0} />);
    rerender(<Harness slug="a-tale" progress={0.3} />);
    rerender(<Harness slug="a-tale" progress={0.1} />);
    rerender(<Harness slug="a-tale" progress={0.3} />);

    expect(eventTypes().filter((type) => type === "story_progressed")).toHaveLength(1);
  });

  it("does not record quarters already behind a resumed reader", () => {
    const { rerender } = render(<Harness slug="a-tale" progress={0.8} />);
    rerender(<Harness slug="a-tale" progress={0.85} />);

    expect(eventTypes()).toEqual(["story_resumed"]);
  });

  it("starts a fresh lifecycle for a different story", () => {
    const { rerender } = render(<Harness slug="a-tale" progress={0.4} />);
    trackAnalyticsEvent.mockClear();

    rerender(<Harness slug="another-tale" progress={0} />);

    expect(eventTypes()).toEqual(["story_started"]);
    expect(trackAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({ story_slug: "another-tale" })
    );
  });

  it("does nothing without a story", () => {
    render(<Harness slug={undefined} progress={0.5} />);

    expect(trackAnalyticsEvent).not.toHaveBeenCalled();
  });
});

describe("Phase 2 activation gates", () => {
  it("audiobook load without pressing play emits no story_started, even if mount autoplay resolves; first play emits exactly one", async () => {
    let paused = true;
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
      paused = false;
      this.dispatchEvent(new Event("play"));
      return Promise.resolve();
    });
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
      paused = true;
      this.dispatchEvent(new Event("pause"));
    });
    const pausedDescriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "paused");
    Object.defineProperty(HTMLMediaElement.prototype, "paused", {
      configurable: true,
      get: () => paused,
    });

    try {
      const { getByRole } = render(<AudioPlayerHarness slug="baskervilles" audioSrc="/audio/ch1.mp3" />);
      // Wait for mount-time autoplay promise to settle.
      await act(async () => {
        await Promise.resolve();
      });
      // Mount autoplay must NOT count as a user start.
      expect(trackAnalyticsEvent).not.toHaveBeenCalled();

      // Pause and press Play as a real user gesture.
      paused = true;
      await act(async () => {
        fireEvent.click(getByRole("button", { name: "Toggle Play" }));
        await Promise.resolve();
      });
      expect(eventTypes()).toEqual(["story_started"]);
      expect(trackAnalyticsEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          event_type: "story_started",
          story_slug: "baskervilles",
          metadata: { format: "audio", trigger: "play" },
        })
      );

      // Pausing and playing again must not emit a second story_started.
      await act(async () => {
        fireEvent.click(getByRole("button", { name: "Toggle Play" }));
        fireEvent.click(getByRole("button", { name: "Toggle Play" }));
        await Promise.resolve();
      });
      expect(eventTypes()).toEqual(["story_started"]);
    } finally {
      playSpy.mockRestore();
      pauseSpy.mockRestore();
      if (pausedDescriptor) {
        Object.defineProperty(HTMLMediaElement.prototype, "paused", pausedDescriptor);
      }
    }
  });

  it("chapter reader emits no story_started on load, then emits with trigger=interaction on scroll", () => {
    render(<ChapterReaderHarness slug="chapter-story" />);
    expect(trackAnalyticsEvent).not.toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });

    expect(eventTypes()).toEqual(["story_started"]);
    expect(trackAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        event_type: "story_started",
        story_slug: "chapter-story",
        metadata: { format: "chapter", trigger: "interaction" },
      })
    );
  });

  it("chapter reader emits story_started with trigger=dwell after 10s of visible time", () => {
    vi.useFakeTimers();
    render(<ChapterReaderHarness slug="dwell-story" />);

    act(() => {
      vi.advanceTimersByTime(READING_DWELL_MS - 1);
    });
    expect(trackAnalyticsEvent).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(eventTypes()).toEqual(["story_started"]);
    expect(trackAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        event_type: "story_started",
        story_slug: "dwell-story",
        metadata: { format: "chapter", trigger: "dwell" },
      })
    );
  });
});
