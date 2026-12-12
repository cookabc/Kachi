// Terms have offline recordings in both accents. Examples and unavailable
// recordings use the device's English voices when supported.
import audioManifest from "../content/audio-manifest.json";

export type Accent = "en-US" | "en-GB";

const TERM_AUDIO = (audioManifest as { words: Record<string, { us: string; gb: string }> }).words;

/** The recorded clip for a term, or undefined when none was generated. */
export function termAudioUrl(conceptId: string, accent: Accent): string | undefined {
  const entry = TERM_AUDIO[conceptId];
  if (!entry) return undefined;
  return accent === "en-GB" ? entry.gb : entry.us;
}

let generation = 0;
let cancelPlayback: (() => void) | undefined;

/** Cancel a clip, an utterance, or a request still waiting for device voices. */
export function stopSpeech(): void {
  generation++;
  cancelPlayback?.();
}

// Pausing a clip does not fire "ended". Settle interruptions immediately and
// detach handlers before stopping, including when a browser stalls mid-play.
function playback(
  start: (finish: (ok: boolean) => void) => void,
  cleanup: (ok: boolean) => void,
): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (ok: boolean) => {
      if (cancelPlayback !== cancel) return;
      cancelPlayback = undefined;
      clearTimeout(guard);
      cleanup(ok);
      resolve(ok);
    };
    const cancel = () => finish(false);
    const guard = setTimeout(cancel, 15_000);
    cancelPlayback = cancel;
    try {
      start(finish);
    } catch {
      cancel();
    }
  });
}

function playRecording(url: string, rate: number): Promise<boolean> {
  if (typeof Audio === "undefined") return Promise.resolve(false);
  const element = new Audio(url);
  return playback(
    (finish) => {
      element.onended = () => finish(true);
      element.onerror = () => finish(false);
      element.playbackRate = rate;
      void element.play().catch(() => finish(false));
    },
    (ok) => {
      element.onended = null;
      element.onerror = null;
      if (!ok) element.pause();
    },
  );
}

export function playClip(url: string): Promise<boolean> {
  stopSpeech();
  return playRecording(url, 1);
}

export interface VoiceInfo {
  name: string;
  lang: string;
  /** Platform-default voices rank first; they sound the least synthetic. */
  default?: boolean;
  localService?: boolean;
}

/**
 * Pick the best voice for an accent.
 *
 * Order: exact lang match → same language prefix → anything English. Within a
 * tier, platform-default voices win (they are the ones users have actually
 * heard on their device), then local (offline) voices, then alphabetical for
 * determinism in tests.
 */
export function pickVoice(voices: VoiceInfo[], accent: Accent): VoiceInfo | undefined {
  const english = voices.filter((voice) => /^en/i.test(voice.lang));
  if (!english.length) return undefined;
  const tier = (voice: VoiceInfo) => {
    if (voice.lang.replace("_", "-") === accent) return 0;
    if (voice.lang.slice(0, 2).toLowerCase() === accent.slice(0, 2)) return 1;
    return 2;
  };
  const rank = (voice: VoiceInfo) =>
    tier(voice) * 100 + (voice.default ? 0 : 10) + (voice.localService === false ? 5 : 0);
  return [...english].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))[0];
}

/**
 * Wait until the browser has a voice list. getVoices() is empty on first call
 * on some platforms; voiceschanged fires when the list is ready, but has been
 * observed not to fire in every browser either, so poll as a backstop.
 */
export async function waitForVoices(timeoutMs = 2_000): Promise<VoiceInfo[]> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  const synth = window.speechSynthesis;
  const read = (): VoiceInfo[] =>
    synth.getVoices().map((voice) => ({
      name: voice.name,
      lang: voice.lang,
      default: voice.default,
      localService: voice.localService,
    }));
  const first = read();
  if (first.length) return first;
  return new Promise((resolve) => {
    const done = () => {
      synth.removeEventListener("voiceschanged", done);
      clearInterval(poll);
      clearTimeout(giveUp);
      resolve(read());
    };
    const poll = setInterval(() => {
      if (synth.getVoices().length) done();
    }, 200);
    const giveUp = setTimeout(done, timeoutMs);
    synth.addEventListener("voiceschanged", done);
  });
}

let chosen: { accent: Accent; voice: VoiceInfo } | undefined;

/** Resolve and cache the voice for an accent. Cached because getVoices is not free. */
async function voiceFor(accent: Accent): Promise<VoiceInfo | undefined> {
  if (chosen?.accent === accent) return chosen.voice;
  const voices = await waitForVoices();
  const voice = pickVoice(voices, accent);
  // Voices can populate after the timeout. Allow a later tap to retry.
  if (voice) chosen = { accent, voice };
  return voice;
}

export interface SpeakOptions {
  accent?: Accent;
  /** 1 is normal; slightly slow helps learners parse a word's syllables. */
  rate?: number;
  /** When set, a pre-generated clip for this term is preferred over synthesis. */
  conceptId?: string;
}

/**
 * Speak text and resolve when finished. Resolves false when synthesis could not
 * start (no voices, blocked by autoplay policy) so callers can hide buttons
 * rather than leave a control that does nothing.
 */
export async function speak(text: string, options: SpeakOptions = {}): Promise<boolean> {
  if (typeof window === "undefined") return false;
  stopSpeech();
  const request = generation;
  // A genuine clip error can fall back to synthesis. A newer request or a
  // screen change must never cause the old word to start speaking again.
  if (options.conceptId) {
    const url = termAudioUrl(options.conceptId, options.accent ?? "en-US");
    if (url) {
      const played = await playRecording(url, options.rate ?? 1);
      if (played || request !== generation) return played;
    }
  }
  if (!("speechSynthesis" in window)) return false;
  const synth = window.speechSynthesis;
  const voice = await voiceFor(options.accent ?? "en-US");
  if (!voice || request !== generation) return false;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = null; // matched by name below; see note
  // Setting .voice by object reference works, but matching by name is what
  // survives across the async voice list reload on some platforms.
  const voices = synth.getVoices();
  const match = voices.find((candidate) => candidate.name === voice.name);
  if (match) utterance.voice = match;
  utterance.lang = voice.lang;
  utterance.rate = options.rate ?? 0.9;
  return playback(
    (finish) => {
      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);
      synth.speak(utterance);
    },
    (ok) => {
      utterance.onend = null;
      utterance.onerror = null;
      if (!ok) synth.cancel();
    },
  );
}
