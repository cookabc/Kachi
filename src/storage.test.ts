import { beforeEach, describe, expect, it } from "vitest";
import type { LearnerState } from "./domain";
import { emptyLearnerState } from "./engine";
import {
  exportLearnerData,
  INCOMPATIBLE_LEARNER_FILE,
  importLearnerData,
  loadLearnerState,
  REJECTED_PROFILE_KEY,
  readLearnerBackup,
  STALE_LEARNER_STATE,
  saveLearnerState,
} from "./storage";

/* A minimal in-memory IndexedDB that satisfies exactly what storage.ts uses:
   open+upgrade with three stores, get/put requests, and a transaction that
   completes only after every request on it has settled. */
function installFakeIndexedDB() {
  const stores = new Map<string, Map<string, unknown>>();
  let latestConnection: FakeDatabase;
  let failNextPut: string | undefined;
  let eventsWritten = 0;
  class FakeRequest {
    result: unknown;
    error: unknown = null;
    onsuccess: (() => void) | null = null;
    onerror: (() => void) | null = null;
  }
  class FakeTransaction {
    oncomplete: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    pending = 0;
    aborted = false;
    abort() {
      this.aborted = true;
      this.onabort?.();
    }
    objectStore(name: string) {
      return new FakeStore(name, this);
    }
    settle() {
      this.pending -= 1;
      if (this.pending === 0)
        setTimeout(() => {
          if (this.pending === 0) this.oncomplete?.();
        }, 0);
    }
  }
  class FakeStore {
    constructor(
      private name: string,
      private transaction: FakeTransaction,
    ) {}
    private map() {
      if (!stores.has(this.name)) stores.set(this.name, new Map());
      return stores.get(this.name)!;
    }
    get(key: string) {
      const request = new FakeRequest();
      this.transaction.pending += 1;
      setTimeout(() => {
        request.result = this.map().get(key);
        request.onsuccess?.();
        this.transaction.settle();
      }, 0);
      return request;
    }
    put(value: unknown, key?: string) {
      if (this.name === failNextPut) {
        failNextPut = undefined;
        throw new DOMException("quota exceeded", "QuotaExceededError");
      }
      const request = new FakeRequest();
      this.transaction.pending += 1;
      setTimeout(() => {
        if (this.transaction.aborted) return;
        if (this.name === "events") eventsWritten++;
        const record = value as Record<string, unknown>;
        this.map().set(key ?? String(record.eventId), value);
        request.onsuccess?.();
        this.transaction.settle();
      }, 0);
      return request;
    }
  }
  class FakeDatabase {
    onclose: (() => void) | null = null;
    closed = false;
    objectStoreNames = { contains: (name: string) => ["snapshots", "events", "meta"].includes(name) };
    createObjectStore(name: string) {
      stores.set(name, new Map());
    }
    transaction() {
      if (this.closed) throw new Error("closed");
      return new FakeTransaction();
    }
    close() {
      this.closed = true;
    }
  }
  class FakeOpenRequest {
    result: FakeDatabase | null = null;
    onupgradeneeded: ((event: { target: { result: FakeDatabase } }) => void) | null = null;
    onsuccess: (() => void) | null = null;
    onerror: (() => void) | null = null;
  }
  const factory = {
    open() {
      const request = new FakeOpenRequest();
      setTimeout(() => {
        const database = new FakeDatabase();
        latestConnection = database;
        request.result = database;
        request.onupgradeneeded?.({ target: { result: database } });
        request.onsuccess?.();
      }, 0);
      return request;
    },
  };
  // Tabs get distinct IndexedDB factories backed by the same stores.
  function newTab() {
    const ownFactory = { ...factory };
    return () => {
      (global as { indexedDB?: unknown }).indexedDB = ownFactory;
    };
  }
  const firstTab = newTab();
  firstTab();
  return {
    firstTab,
    newTab,
    disconnect() {
      latestConnection.close();
      latestConnection.onclose?.();
    },
    failOnce(store: string) {
      failNextPut = store;
    },
    get eventsWritten() {
      return eventsWritten;
    },
    seed(store: string, key: string, value: unknown) {
      if (!stores.has(store)) stores.set(store, new Map());
      stores.get(store)!.set(key, value);
    },
    read(store: string, key: string) {
      return stores.get(store)?.get(key);
    },
  };
}

let fakeDatabase: ReturnType<typeof installFakeIndexedDB>;

beforeEach(() => {
  fakeDatabase = installFakeIndexedDB();
});

function fileOf(payload: unknown): File {
  // jsdom's File lacks Blob.text(); storage.ts only needs text()
  return { text: async () => JSON.stringify(payload) } as unknown as File;
}

// jsdom's Blob lacks Blob.text() too, so read through FileReader.
function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

function sampleMastery() {
  return {
    confusionPairId: "hedge::pledge",
    consecutiveCorrect: 2,
    lapses: 1,
    evidenceTypes: ["meaning", "fill"] as Array<"meaning" | "fill">,
    unseenScenarioCorrect: false,
    firstSeenAt: "2026-08-28T08:00:00.000Z",
    lastReviewedAt: "2026-08-29T08:00:00.000Z",
    dueAt: "2026-09-01T08:00:00.000Z",
    schedulerVersion: "0.1.0",
  };
}

function sampleState(): LearnerState {
  return {
    ...emptyLearnerState(),
    xp: 130,
    streak: 4,
    lastLessonDate: "2026-08-29",
    completedLessonIds: ["hedge-or-pledge/u1l1"],
    seenConceptIds: ["hedge", "pledge"],
    attempts: [
      {
        eventId: "event-1",
        deviceId: "device",
        contentVersion: "1",
        engineVersion: "0.1.0",
        exerciseId: "u1l1a",
        conceptIds: ["hedge"],
        exerciseType: "meaning",
        answer: "Insurance on a bet you already have.",
        correct: true,
        hintUsed: false,
        latencyMs: 0,
        occurredAt: "2026-08-29T08:00:00.000Z",
      },
    ],
  };
}

describe("learner storage", () => {
  it("migrates old concept ids on load and when importing a legacy export", async () => {
    const old = {
      ...sampleState(),
      vocabularyRevision: undefined,
      seenConceptIds: ["capital expenditure", "margin"],
      completedLessonIds: ["hedge-or-pledge/u1l3"],
    };
    fakeDatabase.seed("snapshots", "local-profile", old);
    const loaded = await loadLearnerState();
    expect(loaded.seenConceptIds).toEqual(["capex", "margin-collateral"]);
    expect(loaded.xp).toBe(old.xp);
    expect(fakeDatabase.read("snapshots", "local-profile")).toEqual(loaded);
    const imported = await importLearnerData(fileOf({ schemaVersion: 1, learnerState: old }));
    expect(imported).toEqual(loaded);
    expect(await loadLearnerState()).toEqual(loaded);
  });

  it("round-trips a saved learner state through IndexedDB", async () => {
    const state = sampleState();
    await saveLearnerState(state);
    const loaded = await loadLearnerState();
    expect(loaded).toEqual(state);
  });

  it("starts from an empty state", async () => {
    const loaded = await loadLearnerState();
    expect(loaded).toEqual(emptyLearnerState());
    expect(fakeDatabase.read("snapshots", REJECTED_PROFILE_KEY)).toBeUndefined();
  });

  it("prevents an empty second tab from importing over newer progress, even after reconnecting", async () => {
    await loadLearnerState();
    const secondTab = fakeDatabase.newTab();
    secondTab();
    const stale = await loadLearnerState();
    const file = fileOf({ schemaVersion: 1, learnerState: { ...stale, xp: 50 } });
    const preview = await readLearnerBackup(file);

    fakeDatabase.firstTab();
    const current = sampleState();
    await saveLearnerState(current);
    secondTab();
    await expect(saveLearnerState(preview)).rejects.toThrow(STALE_LEARNER_STATE);
    await expect(importLearnerData(file)).rejects.toThrow(STALE_LEARNER_STATE);
    fakeDatabase.disconnect();
    await expect(saveLearnerState({ ...stale, xp: 10 })).rejects.toThrow(STALE_LEARNER_STATE);
    expect(fakeDatabase.read("snapshots", "local-profile")).toEqual(current);
    expect(fakeDatabase.eventsWritten).toBe(1);

    // The user can always keep the unsaved copy and explicitly reload to
    // resume from the winning tab's history.
    expect(JSON.parse(await blobText(await exportLearnerData(preview))).learnerState).toEqual(preview);
    expect(JSON.parse(await blobText(await exportLearnerData())).learnerState).toEqual(current);
    await expect(saveLearnerState(preview)).rejects.toThrow(STALE_LEARNER_STATE);
    expect(await loadLearnerState()).toEqual(current);
    await saveLearnerState({ ...current, xp: 150 });
    expect(fakeDatabase.eventsWritten).toBe(1);
    expect(await loadLearnerState()).toEqual({ ...current, xp: 150 });
  });

  it("adopts pre-revision profiles on load and detects changes even with identical counters", async () => {
    const legacy = sampleState();
    fakeDatabase.seed("snapshots", "local-profile", legacy);
    await expect(saveLearnerState(emptyLearnerState())).rejects.toThrow(STALE_LEARNER_STATE);
    expect(await loadLearnerState()).toEqual(legacy);
    const otherTab = fakeDatabase.newTab();
    otherTab();
    expect(await loadLearnerState()).toEqual(legacy);
    const newer = { ...legacy, seenConceptIds: [...legacy.seenConceptIds, "bond"] };
    await saveLearnerState(newer);
    fakeDatabase.firstTab();
    await expect(saveLearnerState(legacy)).rejects.toThrow(STALE_LEARNER_STATE);
    expect(await loadLearnerState()).toEqual(newer);
  });

  it("permits a retry after a failed revision write and a forced disconnect", async () => {
    const current = await loadLearnerState();
    const next = sampleState();
    fakeDatabase.failOnce("meta");
    await expect(saveLearnerState(next)).rejects.toThrow("quota exceeded");
    fakeDatabase.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fakeDatabase.read("snapshots", "local-profile")).toEqual(current);
    expect(fakeDatabase.eventsWritten).toBe(0);
    await saveLearnerState(next);
    expect(await loadLearnerState()).toEqual(next);
    expect(fakeDatabase.eventsWritten).toBe(1);
  });

  it("exports a portable envelope around the learner state", async () => {
    const state = sampleState();
    await saveLearnerState(state);
    const parsed = JSON.parse(await blobText(await exportLearnerData()));
    expect(parsed.schemaVersion).toBe(1);
    expect(typeof parsed.exportedAt).toBe("string");
    expect(parsed.learnerState).toEqual(state);
  });

  it("re-imports an exported envelope", async () => {
    const state = sampleState();
    const envelope = { schemaVersion: 1, exportedAt: "2026-08-29T08:00:00.000Z", learnerState: state };
    const imported = await importLearnerData(fileOf(envelope));
    expect(imported).toEqual(state);
    expect(await loadLearnerState()).toEqual(state);
  });

  it("previews a migrated backup without replacing the current profile or its events", async () => {
    const current = sampleState();
    await saveLearnerState(current);
    const legacy = { ...current, vocabularyRevision: undefined, seenConceptIds: ["capital expenditure"] };
    const preview = await readLearnerBackup(fileOf({ schemaVersion: 1, learnerState: legacy }));
    expect(preview.seenConceptIds).toEqual(["capex"]);
    expect(await loadLearnerState()).toEqual(current);
    expect(fakeDatabase.eventsWritten).toBe(1);
  });

  it("rolls back an already queued snapshot when importing an event throws, then permits retry", async () => {
    const current = sampleState();
    await saveLearnerState(current);
    const replacement = {
      ...current,
      xp: 190,
      attempts: [{ ...current.attempts[0], packId: "hedge-or-pledge" }],
    };
    const file = fileOf({ schemaVersion: 1, learnerState: replacement });
    fakeDatabase.failOnce("events");
    await expect(importLearnerData(file)).rejects.toThrow("quota exceeded");
    expect(await loadLearnerState()).toEqual(current);
    expect(fakeDatabase.read("events", "event-1")).toEqual(current.attempts[0]);

    await importLearnerData(file);
    expect(await loadLearnerState()).toEqual(replacement);
    expect(fakeDatabase.read("events", "event-1")).toEqual(replacement.attempts[0]);
  });

  it("keeps the original live profile if the recovery metadata cannot be saved", async () => {
    const broken = { ...sampleState(), attempts: false };
    fakeDatabase.seed("snapshots", "local-profile", broken);
    fakeDatabase.failOnce("meta");
    await expect(loadLearnerState()).rejects.toThrow("quota exceeded");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fakeDatabase.read("snapshots", "local-profile")).toEqual(broken);
    expect(fakeDatabase.read("snapshots", REJECTED_PROFILE_KEY)).toBeUndefined();
  });

  it("caches immutable attempts only for the lifetime of a connection", async () => {
    const state = sampleState();
    await saveLearnerState(state);
    const next = { ...state, attempts: [...state.attempts, { ...state.attempts[0], eventId: "event-2" }] };
    await saveLearnerState(next);
    expect(fakeDatabase.eventsWritten).toBe(2);
    fakeDatabase.disconnect();
    await saveLearnerState(next);
    expect(fakeDatabase.eventsWritten).toBe(4);
    expect(await loadLearnerState()).toEqual(next);
  });

  it("rejects envelopes that are not Kachi learning data", async () => {
    await expect(importLearnerData(fileOf(null))).rejects.toThrow(INCOMPATIBLE_LEARNER_FILE);
    await expect(importLearnerData(fileOf({ hello: "world" }))).rejects.toThrow(INCOMPATIBLE_LEARNER_FILE);
    await expect(
      importLearnerData(fileOf({ schemaVersion: 2, learnerState: sampleState() })),
    ).rejects.toThrow(INCOMPATIBLE_LEARNER_FILE);
    // A file that is not JSON at all fails with the same localized message,
    // not a raw English SyntaxError.
    await expect(
      importLearnerData({ text: async () => "not json at all" } as unknown as File),
    ).rejects.toThrow(INCOMPATIBLE_LEARNER_FILE);
  });

  it("rejects learner states whose required collections are missing or malformed", async () => {
    const broken = { schemaVersion: 1, learnerState: { version: 2, xp: 5, streak: "many" } };
    await expect(importLearnerData(fileOf(broken))).rejects.toThrow(INCOMPATIBLE_LEARNER_FILE);

    const noAttempts = { schemaVersion: 1, learnerState: { ...emptyLearnerState(), attempts: "log" } };
    await expect(importLearnerData(fileOf(noAttempts))).rejects.toThrow(INCOMPATIBLE_LEARNER_FILE);
  });

  it("rejects impossible calendar days, conflicting event IDs and malformed pack IDs before writing", async () => {
    const current = sampleState();
    await saveLearnerState(current);
    const attempt = current.attempts[0];
    const invalid = [
      { lastLessonDate: "2026-02-29" },
      { lastLessonDate: "08/29/2026" },
      { lastLessonDate: "2026-13-01" },
      { xp: Number.MAX_SAFE_INTEGER + 1 },
      { attempts: [attempt, { ...attempt, answer: "conflicting answer" }] },
      { attempts: [{ ...attempt, packId: 42 }] },
      { attempts: [{ ...attempt, packId: " " }] },
    ];
    for (const fields of invalid) {
      const learnerState = { ...current, ...fields };
      await expect(importLearnerData(fileOf({ schemaVersion: 1, learnerState }))).rejects.toThrow(
        INCOMPATIBLE_LEARNER_FILE,
      );
    }
    expect(await loadLearnerState()).toEqual(current);
    expect(fakeDatabase.eventsWritten).toBe(1);
  });

  it("rejects attempt collections containing malformed events", async () => {
    const partialEvent = {
      schemaVersion: 1,
      learnerState: { ...emptyLearnerState(), attempts: [{ eventId: "x" }] },
    };
    await expect(importLearnerData(fileOf(partialEvent))).rejects.toThrow(INCOMPATIBLE_LEARNER_FILE);

    const unknownType = {
      schemaVersion: 1,
      learnerState: {
        ...emptyLearnerState(),
        attempts: [{ ...sampleState().attempts[0], exerciseType: "spelling" }],
      },
    };
    await expect(importLearnerData(fileOf(unknownType))).rejects.toThrow(INCOMPATIBLE_LEARNER_FILE);

    const badDate = {
      schemaVersion: 1,
      learnerState: {
        ...emptyLearnerState(),
        attempts: [{ ...sampleState().attempts[0], occurredAt: "yesterday" }],
      },
    };
    await expect(importLearnerData(fileOf(badDate))).rejects.toThrow(INCOMPATIBLE_LEARNER_FILE);
  });

  it("rejects mastery maps whose entries are not mastery states", async () => {
    const nullEntry = {
      schemaVersion: 1,
      learnerState: { ...emptyLearnerState(), mastery: { "hedge::pledge": null } },
    };
    await expect(importLearnerData(fileOf(nullEntry))).rejects.toThrow(INCOMPATIBLE_LEARNER_FILE);

    const partialEntry = {
      schemaVersion: 1,
      learnerState: {
        ...emptyLearnerState(),
        mastery: { "hedge::pledge": { confusionPairId: "hedge::pledge" } },
      },
    };
    await expect(importLearnerData(fileOf(partialEntry))).rejects.toThrow(INCOMPATIBLE_LEARNER_FILE);
  });

  it("rejects invalid collection members and negative or fractional counters", async () => {
    const invalidStates = [
      { ...emptyLearnerState(), completedLessonIds: ["u1l1", 42] },
      { ...emptyLearnerState(), seenConceptIds: [null] },
      { ...emptyLearnerState(), xp: -1 },
      { ...emptyLearnerState(), streak: 1.5 },
      { ...emptyLearnerState(), attempts: [{ ...sampleState().attempts[0], conceptIds: ["hedge", {}] }] },
      { ...emptyLearnerState(), attempts: [{ ...sampleState().attempts[0], latencyMs: -1 }] },
    ];
    for (const learnerState of invalidStates) {
      await expect(importLearnerData(fileOf({ schemaVersion: 1, learnerState }))).rejects.toThrow(
        INCOMPATIBLE_LEARNER_FILE,
      );
    }
  });

  it("keeps progress that includes listen and audit answers", async () => {
    // These two exercise types were missing from the validator's list, so any
    // profile that had answered one was rejected and reset on the next load.
    const state = sampleState();
    state.attempts.push(
      { ...state.attempts[0], eventId: "listen-1", exerciseType: "listen" },
      { ...state.attempts[0], eventId: "audit-1", exerciseType: "audit" },
    );
    const mastery = sampleMastery();
    state.mastery[mastery.confusionPairId] = { ...mastery, evidenceTypes: ["listen", "audit"] };
    await saveLearnerState(state);
    const loaded = await loadLearnerState();
    expect(loaded.mastery).toEqual(state.mastery);
    expect(loaded.attempts.map((attempt) => attempt.exerciseType)).toEqual(
      expect.arrayContaining(["listen", "audit"]),
    );
    expect(loaded.attempts).toHaveLength(state.attempts.length);
  });

  it("accepts first attempts without a retry marker", async () => {
    // First attempts omit isRetry; loading must preserve that valid shape.
    const authored = sampleState();
    for (const attempt of authored.attempts) delete (attempt as { isRetry?: boolean }).isRetry;
    await saveLearnerState(authored);
    const loaded = await loadLearnerState();
    expect(loaded.attempts).toHaveLength(authored.attempts.length);
    expect(loaded.attempts[0].isRetry).toBeUndefined();
  });

  it("accepts an explicit retry flag and rejects a non-boolean one", async () => {
    const marked = sampleState();
    marked.attempts[0].isRetry = true;
    await expect(saveLearnerState(marked)).resolves.toBeUndefined();
    await expect(
      importLearnerData(
        fileOf({
          schemaVersion: 1,
          learnerState: {
            ...sampleState(),
            attempts: [{ ...sampleState().attempts[0], isRetry: "yes" }],
          },
        }),
      ),
    ).rejects.toThrow(INCOMPATIBLE_LEARNER_FILE);
  });

  it("rejects invalid mastery counters, evidence types, and pair identities", async () => {
    const mastery = sampleMastery();
    const invalidEntries = [
      { key: "hedge::pledge", value: { ...mastery, consecutiveCorrect: 0.5 } },
      { key: "hedge::pledge", value: { ...mastery, consecutiveCorrect: 999 } },
      { key: "hedge::pledge", value: { ...mastery, lapses: -1 } },
      { key: "hedge::pledge", value: { ...mastery, evidenceTypes: ["meaning", "spelling"] } },
      { key: "hedge::pledge", value: { ...mastery, evidenceTypes: ["meaning", "meaning"] } },
      { key: "hedge::pledge", value: { ...mastery, confusionPairId: "call::put" } },
      { key: "pledge::hedge", value: { ...mastery, confusionPairId: "pledge::hedge" } },
      { key: "hedge::hedge", value: { ...mastery, confusionPairId: "hedge::hedge" } },
    ];
    for (const entry of invalidEntries) {
      const learnerState = { ...emptyLearnerState(), mastery: { [entry.key]: entry.value } };
      await expect(importLearnerData(fileOf({ schemaVersion: 1, learnerState }))).rejects.toThrow(
        INCOMPATIBLE_LEARNER_FILE,
      );
    }
    const invalidAttempt = {
      ...emptyLearnerState(),
      attempts: [{ ...sampleState().attempts[0], confusionPairId: "pledge::hedge" }],
    };
    await expect(
      importLearnerData(fileOf({ schemaVersion: 1, learnerState: invalidAttempt })),
    ).rejects.toThrow(INCOMPATIBLE_LEARNER_FILE);
  });

  it("accepts a complete canonical mastery entry", async () => {
    const mastery = sampleMastery();
    const learnerState = {
      ...emptyLearnerState(),
      mastery: { [mastery.confusionPairId]: mastery },
    } as LearnerState;
    await expect(importLearnerData(fileOf({ schemaVersion: 1, learnerState }))).resolves.toEqual(
      learnerState,
    );
  });

  it("keeps the original snapshot when an invalid profile is replaced with an empty state", async () => {
    const broken = { ...emptyLearnerState(), attempts: "broken", xp: 77 };
    fakeDatabase.seed("snapshots", "local-profile", broken);

    expect(await loadLearnerState()).toEqual(emptyLearnerState());
    expect(fakeDatabase.read("snapshots", "local-profile")).toEqual(emptyLearnerState());
    expect(fakeDatabase.read("snapshots", REJECTED_PROFILE_KEY)).toEqual(broken);
    expect(fakeDatabase.read("meta", "recovery")).toMatchObject({
      reason: "invalid-snapshot",
      preservedKey: REJECTED_PROFILE_KEY,
    });

    expect(await loadLearnerState()).toEqual(emptyLearnerState());
    expect(fakeDatabase.read("snapshots", REJECTED_PROFILE_KEY)).toEqual(broken);
    expect(fakeDatabase.read("meta", "upgrade")).toBeUndefined();
  });

  it("rejects a different state version without overwriting progress during import", async () => {
    const current = sampleState();
    await saveLearnerState(current);
    const input = { ...current, version: 1, completedLessonIds: ["u1l1"] };
    await expect(importLearnerData(fileOf({ schemaVersion: 1, learnerState: input }))).rejects.toThrow(
      INCOMPATIBLE_LEARNER_FILE,
    );
    expect(await loadLearnerState()).toEqual(current);
  });

  it("preserves current progress exactly without inferring retries or lesson ownership", async () => {
    const current = sampleState();
    fakeDatabase.seed("snapshots", "local-profile", current);
    expect(await loadLearnerState()).toEqual(current);
    expect(fakeDatabase.read("snapshots", "local-profile")).toEqual(current);
  });
});

it("exports the live snapshot even when storage cannot be read", async () => {
  const snapshot = { ...emptyLearnerState(), xp: 123 };
  const previous = globalThis.indexedDB;
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    value: {
      open() {
        throw new Error("blocked");
      },
    },
  });
  try {
    const blob = await exportLearnerData(snapshot);
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsText(blob);
    });
    expect(JSON.parse(text).learnerState.xp).toBe(123);
  } finally {
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: previous });
  }
});
