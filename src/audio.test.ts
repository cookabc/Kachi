import { afterEach, describe, expect, it, vi } from "vitest";
import { pickVoice, speak, stopSpeech, termAudioUrl, type VoiceInfo } from "./audio";

// Voice picking is pure so it can be tested without a browser. The ranking
// encodes one product decision: the platform-default voice beats third-party
// ones, because it is the voice the user has actually heard on their device.
const voice = (name: string, lang: string, extra: Partial<VoiceInfo> = {}): VoiceInfo => ({
  name,
  lang,
  ...extra,
});

describe("pickVoice", () => {
  const voices = [
    voice("Google UK English Female", "en-GB", { localService: false }),
    voice("Samantha", "en-US", { default: true, localService: true }),
    voice("Ting-Ting", "zh-CN"),
    voice("Karen", "en-AU", { default: true, localService: true }),
    voice("Daniel", "en-GB", { default: true, localService: true }),
  ];

  it("prefers an exact locale match", () => {
    expect(pickVoice(voices, "en-US")?.name).toBe("Samantha");
    expect(pickVoice(voices, "en-GB")?.name).toBe("Daniel");
  });

  it("treats underscore and hyphen locale forms as equivalent", () => {
    // macOS historically reports en_US; the accent constants use en-US.
    expect(pickVoice([voice("Alex", "en_US")], "en-US")?.name).toBe("Alex");
  });

  it("falls back to any English voice when the accent is absent", () => {
    const gb = voices.filter((v) => v.lang !== "en-GB" && v.lang !== "en_US");
    expect(pickVoice(gb, "en-GB")?.lang.startsWith("en")).toBe(true);
  });

  it("ranks platform-default voices above non-default ones in the same tier", () => {
    const tied = [voice("Zira", "en-US", { localService: false }), voice("Ava", "en-US", { default: true })];
    expect(pickVoice(tied, "en-US")?.name).toBe("Ava");
  });

  it("returns undefined when there are no English voices", () => {
    expect(pickVoice([voice("Ting-Ting", "zh-CN")], "en-US")).toBeUndefined();
    expect(pickVoice([], "en-US")).toBeUndefined();
  });

  it("is deterministic for equal-ranked voices", () => {
    const tied = [voice("B", "en-US"), voice("A", "en-US")];
    expect(pickVoice(tied, "en-US")?.name).toBe("A");
  });
});

describe("pre-generated term audio", () => {
  // Recorded clips exist for terms only. speak() prefers them and falls back to
  // synthesis, so a new term without a clip still speaks rather than going mute.
  it("returns a URL for a term that has a recording", () => {
    // "rally" is in every generated pack, so a clip is guaranteed to exist.
    expect(termAudioUrl("rally", "en-US")).toBe("/audio/rally-us.mp3");
    expect(termAudioUrl("rally", "en-GB")).toBe("/audio/rally-gb.mp3");
  });

  it("returns undefined for a term with no clip, leaving synthesis to handle it", () => {
    expect(termAudioUrl("not-a-real-term", "en-US")).toBeUndefined();
  });
});

describe("pronunciation playback", () => {
  function mockAudio() {
    vi.useFakeTimers();
    const clips: Clip[] = [];
    class Clip {
      constructor(readonly url: string) {
        clips.push(this);
      }
      playbackRate = 1;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      pause = vi.fn();
      play = async () => {};
    }
    class Utterance {
      constructor(readonly text: string) {}
      onend: (() => void) | null = null;
    }
    const synth = {
      getVoices: () => [voice("Samantha", "en-US")],
      speak: vi.fn<(utterance: Utterance) => void>(),
      cancel: vi.fn(),
    };
    vi.stubGlobal("Audio", Clip);
    vi.stubGlobal("speechSynthesis", synth);
    vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
    return { clips, synth };
  }

  afterEach(() => {
    stopSpeech();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("plays a slower recorded replay without synthesizing the interrupted word later", async () => {
    const { clips, synth } = mockAudio();
    const first = speak("rally", { conceptId: "rally" });
    const second = speak("selloff", { conceptId: "selloff", rate: 0.75, accent: "en-GB" });
    expect(clips[0].pause).toHaveBeenCalledOnce();
    expect(await first).toBe(false);
    expect(clips[1].url).toBe("/audio/selloff-gb.mp3");
    expect(clips[1].playbackRate).toBe(0.75);
    clips[1].onended?.();
    expect(await second).toBe(true);
    await vi.advanceTimersByTimeAsync(16_000);
    expect(synth.speak).not.toHaveBeenCalled();
  });

  it("cancels a pending voice lookup and an active utterance when leaving a lesson", async () => {
    const { synth } = mockAudio();
    const pending = speak("First example");
    stopSpeech();
    expect(await pending).toBe(false);
    expect(synth.speak).not.toHaveBeenCalled();

    const active = speak("Second example");
    await vi.advanceTimersByTimeAsync(0);
    expect(synth.speak).toHaveBeenCalledOnce();
    stopSpeech();
    expect(synth.cancel).toHaveBeenCalledOnce();
    expect(await active).toBe(false);
  });

  it("falls back on an actual recording error and lets the next clip stop that speech", async () => {
    const { clips, synth } = mockAudio();
    const failed = speak("rally", { conceptId: "rally" });
    clips[0].onerror?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(synth.speak.mock.calls[0][0].text).toBe("rally");
    const next = speak("selloff", { conceptId: "selloff" });
    expect(synth.cancel).toHaveBeenCalledOnce();
    expect(await failed).toBe(false);
    stopSpeech();
    expect(await next).toBe(false);
    expect(synth.speak).toHaveBeenCalledOnce();
  });
});
