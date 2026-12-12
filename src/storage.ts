import type { AttemptEvent, ExerciseType, LearnerState, MasteryState } from "./domain";
import { emptyLearnerState, REVIEW_INTERVAL_DAYS } from "./engine";
import { migrateVocabulary } from "./vocabulary";

const DATABASE_NAME = "kachi-learning";
const DATABASE_VERSION = 1;
const SNAPSHOT_STORE = "snapshots";
const EVENT_STORE = "events";
const META_STORE = "meta";
const PROFILE_KEY = "local-profile";
const REVISION_KEY = "local-profile-revision";
/** Another tab committed progress since this one loaded or last saved. */
export const STALE_LEARNER_STATE = "stale-learner-state";
/** Thrown when an imported file is not a learner record this app can read. */
export const INCOMPATIBLE_LEARNER_FILE = "incompatible-learner-file";
/** Invalid live snapshots are moved here instead of being discarded. */
export const REJECTED_PROFILE_KEY = "local-profile-rejected";

function request<T>(value: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    value.onsuccess = () => resolve(value.result);
    value.onerror = () => reject(value.error);
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = (event) => reject((event?.target as IDBRequest | null)?.error ?? transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function commitWrites(transaction: IDBTransaction, enqueue: () => void): Promise<void> {
  try {
    enqueue();
  } catch (error) {
    // A synchronous put() exception doesn't cancel requests already queued.
    // In particular, a failed import could otherwise still replace the profile.
    transaction.abort();
    throw error;
  }
  return transactionDone(transaction);
}

interface Connection {
  database: IDBDatabase;
  tab: TabStorage;
  // Immutable attempts retain their object identity across answers. Backup
  // imports and reopened databases must write even previously seen event IDs.
  written: WeakSet<AttemptEvent>;
}

// A forced close invalidates the connection, but not the revision that
// this tab's in-memory learner state was based on.
interface TabStorage {
  connection?: Promise<Connection>;
  revision?: string;
}
const tabs = new WeakMap<IDBFactory, TabStorage>();

function openDatabase(): Promise<Connection> {
  const factory = indexedDB;
  const tab: TabStorage = tabs.get(factory) ?? {};
  if (tab.connection) return tab.connection;
  tabs.set(factory, tab);
  const open = factory.open(DATABASE_NAME, DATABASE_VERSION);
  open.onupgradeneeded = () => {
    const database = open.result;
    if (!database.objectStoreNames.contains(SNAPSHOT_STORE)) database.createObjectStore(SNAPSHOT_STORE);
    if (!database.objectStoreNames.contains(EVENT_STORE))
      database.createObjectStore(EVENT_STORE, { keyPath: "eventId" });
    if (!database.objectStoreNames.contains(META_STORE)) database.createObjectStore(META_STORE);
  };
  const forget = () => {
    if (tab.connection === connection) tab.connection = undefined;
  };
  const connection = request(open).then((database) => {
    database.onclose = forget;
    database.onversionchange = () => {
      database.close();
      forget();
    };
    return { database, tab, written: new WeakSet<AttemptEvent>() };
  });
  tab.connection = connection;
  void connection.catch(forget);
  return connection;
}

async function writeSnapshot(
  transaction: IDBTransaction,
  state: LearnerState,
  { written, tab }: Connection,
): Promise<void> {
  const revision = crypto.randomUUID();
  const fresh = state.attempts.filter((event) => !written.has(event));
  await commitWrites(transaction, () => {
    transaction.objectStore(SNAPSHOT_STORE).put(state, PROFILE_KEY);
    const events = transaction.objectStore(EVENT_STORE);
    for (const event of fresh) events.put(event);
    transaction.objectStore(META_STORE).put(revision, REVISION_KEY);
  });
  tab.revision = revision;
  for (const event of fresh) written.add(event);
}

export async function loadLearnerState(): Promise<LearnerState> {
  const connection = await openDatabase();
  const { database, tab } = connection;
  const transaction = database.transaction([SNAPSHOT_STORE, META_STORE, EVENT_STORE], "readwrite");
  const meta = transaction.objectStore(META_STORE);
  const [snapshot, revision] = await Promise.all([
    request<unknown>(transaction.objectStore(SNAPSHOT_STORE).get(PROFILE_KEY)),
    request<unknown>(meta.get(REVISION_KEY)),
  ]);
  if (isStoredState(snapshot)) {
    const migrated = migrateVocabulary(snapshot);
    if (migrated !== snapshot) {
      await writeSnapshot(transaction, migrated, connection);
    } else {
      // Adopt an existing profile once. Merely opening another tab must
      // never invalidate the learner's first tab.
      const current = typeof revision === "string" ? revision : crypto.randomUUID();
      if (current !== revision) meta.put(current, REVISION_KEY);
      await transactionDone(transaction);
      tab.revision = current;
      // Avoid rewriting the full history on the first answer after a reload.
      for (const event of migrated.attempts) connection.written.add(event);
    }
    return migrated;
  }

  const recovered = emptyLearnerState();
  const initial = crypto.randomUUID();
  // The rejected value is the only copy of progress we could not read. Keep it
  // before the live profile is replaced, in the same transaction, so a failed
  // write rolls both back and the original snapshot stays put.
  await commitWrites(transaction, () => {
    const snapshots = transaction.objectStore(SNAPSHOT_STORE);
    if (snapshot !== undefined) snapshots.put(snapshot, REJECTED_PROFILE_KEY);
    snapshots.put(recovered, PROFILE_KEY);
    meta.put(initial, REVISION_KEY);
    meta.put(
      snapshot === undefined
        ? { createdAt: new Date().toISOString(), source: "fresh" }
        : {
            recoveredAt: new Date().toISOString(),
            source: "fresh",
            reason: "invalid-snapshot",
            preservedKey: REJECTED_PROFILE_KEY,
          },
      snapshot === undefined ? "creation" : "recovery",
    );
  });
  tab.revision = initial;
  return recovered;
}

export async function saveLearnerState(state: LearnerState): Promise<void> {
  const connection = await openDatabase();
  // IndexedDB serializes readwrite transactions over these stores. Check
  // inside the write transaction so another tab cannot win between calls.
  const transaction = connection.database.transaction([SNAPSHOT_STORE, META_STORE, EVENT_STORE], "readwrite");
  const current = await request<unknown>(transaction.objectStore(META_STORE).get(REVISION_KEY));
  if (current !== connection.tab.revision) throw new Error(STALE_LEARNER_STATE);
  if (current === undefined) {
    // A caller without a successful load can only create a fresh profile.
    // Legacy profiles may predate revision metadata entirely.
    const profile = await request<unknown>(transaction.objectStore(SNAPSHOT_STORE).get(PROFILE_KEY));
    if (profile !== undefined) throw new Error(STALE_LEARNER_STATE);
  }
  return writeSnapshot(transaction, state, connection);
}

// Exporting the latest stored copy must not silently adopt its revision for
// an older session still on screen, or the next save could overwrite it.
async function readExportSnapshot(): Promise<LearnerState> {
  const { database } = await openDatabase();
  const transaction = database.transaction(SNAPSHOT_STORE, "readonly");
  const state = await request<unknown>(transaction.objectStore(SNAPSHOT_STORE).get(PROFILE_KEY));
  if (state === undefined) return emptyLearnerState();
  if (!isStoredState(state)) throw new Error(INCOMPATIBLE_LEARNER_FILE);
  return migrateVocabulary(state);
}

export async function exportLearnerData(snapshot?: LearnerState): Promise<Blob> {
  const state = snapshot ?? (await readExportSnapshot());
  return new Blob(
    [
      JSON.stringify(
        { schemaVersion: 1, exportedAt: new Date().toISOString(), learnerState: state },
        null,
        2,
      ),
    ],
    { type: "application/json" },
  );
}

// An imported file is untrusted: it must carry a complete learner state.
// Every field the engine touches is validated before any IndexedDB
// transaction starts.
// Typed as a record so adding an ExerciseType without listing it here is a
// compile error. Every exercise type must be accepted when reading a profile.
const EXERCISE_TYPE_TABLE: Record<ExerciseType, true> = {
  meaning: true,
  truefalse: true,
  fill: true,
  scenario: true,
  match: true,
  headline: true,
  audit: true,
  listen: true,
};
const EXERCISE_TYPES: ReadonlySet<string> = new Set(Object.keys(EXERCISE_TYPE_TABLE));

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isExerciseType(value: unknown): value is ExerciseType {
  return typeof value === "string" && EXERCISE_TYPES.has(value);
}

function isCanonicalPairId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const parts = value.split("::");
  return parts.length === 2 && parts[0].length > 0 && parts[0] < parts[1];
}

function isDateString(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function isCalendarDate(value: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    isDateString(value) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

function isAttemptEvent(value: unknown): value is AttemptEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as AttemptEvent;
  return (
    typeof event.eventId === "string" &&
    event.eventId.length > 0 &&
    typeof event.deviceId === "string" &&
    typeof event.contentVersion === "string" &&
    typeof event.engineVersion === "string" &&
    (event.packId === undefined || (typeof event.packId === "string" && event.packId.trim().length > 0)) &&
    typeof event.exerciseId === "string" &&
    isStringArray(event.conceptIds) &&
    (event.confusionPairId === undefined || isCanonicalPairId(event.confusionPairId)) &&
    isExerciseType(event.exerciseType) &&
    typeof event.answer === "string" &&
    typeof event.correct === "boolean" &&
    typeof event.hintUsed === "boolean" &&
    (event.isRetry === undefined || typeof event.isRetry === "boolean") &&
    isNonNegativeInteger(event.latencyMs) &&
    isDateString(event.occurredAt)
  );
}

function isMasteryState(value: unknown): value is MasteryState {
  if (!value || typeof value !== "object") return false;
  const item = value as MasteryState;
  return (
    isCanonicalPairId(item.confusionPairId) &&
    isNonNegativeInteger(item.consecutiveCorrect) &&
    item.consecutiveCorrect <= REVIEW_INTERVAL_DAYS.length &&
    isNonNegativeInteger(item.lapses) &&
    Array.isArray(item.evidenceTypes) &&
    item.evidenceTypes.every(isExerciseType) &&
    new Set(item.evidenceTypes).size === item.evidenceTypes.length &&
    typeof item.unseenScenarioCorrect === "boolean" &&
    (item.firstSeenAt === undefined || isDateString(item.firstSeenAt)) &&
    (item.lastReviewedAt === undefined || isDateString(item.lastReviewedAt)) &&
    (item.dueAt === undefined || isDateString(item.dueAt)) &&
    typeof item.schedulerVersion === "string"
  );
}

// Accept only the current complete learner-state schema.
function isStoredState(value: unknown): value is LearnerState {
  if (!value || typeof value !== "object") return false;
  const state = value as LearnerState;
  return (
    state.version === 2 &&
    (state.vocabularyRevision === undefined || isNonNegativeInteger(state.vocabularyRevision)) &&
    isNonNegativeInteger(state.xp) &&
    isNonNegativeInteger(state.streak) &&
    (state.lastLessonDate === undefined || typeof state.lastLessonDate === "string") &&
    isStringArray(state.completedLessonIds) &&
    isStringArray(state.seenConceptIds) &&
    Array.isArray(state.attempts) &&
    state.attempts.every(isAttemptEvent) &&
    typeof state.mastery === "object" &&
    state.mastery !== null &&
    !Array.isArray(state.mastery) &&
    Object.entries(state.mastery).every(
      ([key, item]) => isCanonicalPairId(key) && isMasteryState(item) && item.confusionPairId === key,
    )
  );
}

/** Validate and migrate a backup without replacing any data until the learner confirms. */
export async function readLearnerBackup(file: File): Promise<LearnerState> {
  // A broken file and a wrong envelope are the same problem to the user, so
  // both get one message.
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error(INCOMPATIBLE_LEARNER_FILE);
  }
  const envelope = parsed as { schemaVersion?: unknown; learnerState?: unknown } | null;
  if (envelope?.schemaVersion !== 1 || !isStoredState(envelope.learnerState)) {
    throw new Error(INCOMPATIBLE_LEARNER_FILE);
  }
  // Be stricter with replacement files than with records already on this
  // device. Duplicate IDs would silently collapse in the keyed event store.
  const { lastLessonDate, attempts } = envelope.learnerState;
  if (
    (lastLessonDate !== undefined && !isCalendarDate(lastLessonDate)) ||
    new Set(attempts.map((attempt) => attempt.eventId)).size !== attempts.length
  ) {
    throw new Error(INCOMPATIBLE_LEARNER_FILE);
  }
  return migrateVocabulary(envelope.learnerState);
}

export async function importLearnerData(file: File): Promise<LearnerState> {
  const migrated = await readLearnerBackup(file);
  await saveLearnerState(migrated);
  return migrated;
}
