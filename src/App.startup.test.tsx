import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { Lang } from "./course";
import { courseFor, DEFAULT_PACK } from "./course";
import { loadLang } from "./ui";

const { loadCourseMock } = vi.hoisted(() => ({
  loadCourseMock: vi.fn<(packId: string, lang: Lang) => Promise<unknown>>(),
}));

vi.mock("./course", async () => {
  const actual = await vi.importActual<typeof import("./course")>("./course");
  return {
    ...actual,
    loadCourse: (packId: string, lang: Lang) => loadCourseMock(packId, lang),
  };
});

let failSnapshotPutsAfter = Number.POSITIVE_INFINITY;

function installMemoryIndexedDB() {
  const stores = new Map<string, Map<string, unknown>>();
  let snapshotPuts = 0;
  class FakeRequest {
    result: unknown;
    error: unknown = null;
    onsuccess: (() => void) | null = null;
    onerror: (() => void) | null = null;
  }
  class FakeTransaction {
    error: unknown = null;
    oncomplete: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    pending = 0;
    objectStore(name: string) {
      return new FakeStore(name, this);
    }
    settle() {
      this.pending -= 1;
      if (this.pending === 0) {
        setTimeout(() => {
          if (this.pending === 0) this.oncomplete?.();
        }, 0);
      }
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
      const request = new FakeRequest();
      this.transaction.pending += 1;
      setTimeout(() => {
        if (this.transaction.error) return;
        if (this.name === "snapshots") snapshotPuts += 1;
        if (this.name === "snapshots" && snapshotPuts > failSnapshotPutsAfter) {
          const error = new Error("quota");
          request.error = error;
          this.transaction.error = error;
          request.onerror?.();
          this.transaction.onerror?.();
          return;
        }
        const record = value as Record<string, unknown>;
        this.map().set(key ?? String(record.eventId), value);
        request.onsuccess?.();
        this.transaction.settle();
      }, 0);
      return request;
    }
  }
  class FakeDatabase {
    objectStoreNames = {
      contains: (name: string) => ["snapshots", "events", "meta"].includes(name),
    };
    onversionchange: (() => void) | null = null;
    createObjectStore(name: string) {
      stores.set(name, new Map());
    }
    transaction() {
      return new FakeTransaction();
    }
    close() {}
  }
  class FakeOpenRequest {
    result: FakeDatabase | null = null;
    onupgradeneeded: ((event: { target: { result: FakeDatabase } }) => void) | null = null;
    onsuccess: (() => void) | null = null;
    onerror: (() => void) | null = null;
  }
  vi.stubGlobal("indexedDB", {
    open() {
      const request = new FakeOpenRequest();
      setTimeout(() => {
        const database = new FakeDatabase();
        request.result = database;
        request.onupgradeneeded?.({ target: { result: database } });
        request.onsuccess?.();
      }, 0);
      return request;
    },
  });
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function renderApp() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<App />);
  });
}

// Boot is done once the home card is on screen. The signal is the English
// string because English is the default language now.
async function waitForHome() {
  const started = Date.now();
  while (!document.body.textContent?.includes("Let’s play")) {
    if (Date.now() - started > 2000) {
      throw new Error(`still booting: ${document.body.textContent}`);
    }
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  failSnapshotPutsAfter = Number.POSITIVE_INFINITY;
  installMemoryIndexedDB();
  const actual = await vi.importActual<typeof import("./course")>("./course");
  loadCourseMock.mockImplementation((packId, lang) => actual.loadCourse(packId, lang));
});

afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("startup failures", () => {
  it("leaves the loading screen when IndexedDB cannot be opened", async () => {
    vi.stubGlobal("indexedDB", {
      open() {
        throw new Error("idb-blocked");
      },
    });
    await renderApp();
    await waitForHome();
    expect(document.querySelector(".loading")).toBeNull();
    expect(document.querySelector("[role='alert']")?.textContent).toContain("read saved progress");
  });

  it("retries a failed snapshot write without reloading the app", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    // Boot commits the fresh profile. Meeting a pair triggers the next write.
    failSnapshotPutsAfter = 1;
    installMemoryIndexedDB();
    await renderApp();
    await waitForHome();
    vi.stubGlobal("Audio", undefined);
    await act(async () => document.querySelector<HTMLButtonElement>(".today .btn")!.click());
    await act(async () => document.querySelector<HTMLButtonElement>(".lesson .icon-btn")!.click());
    const started = Date.now();
    while (!document.querySelector("[role='alert']")) {
      if (Date.now() - started > 2000) {
        throw new Error(`save failure was not surfaced: ${document.body.textContent}`);
      }
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
    }
    expect(document.querySelector("[role='alert']")?.textContent).toContain("progress hasn’t been saved");
    expect(errorSpy).toHaveBeenCalledWith("Failed to save learning progress", expect.any(Error));
    failSnapshotPutsAfter = Number.POSITIVE_INFINITY;
    const retry = document.querySelector<HTMLButtonElement>("[role='alert'] button");
    expect(retry?.textContent).toBe("Retry saving");
    await act(async () => retry!.click());
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(document.querySelector("[role='alert']")).toBeNull();
    });
    errorSpy.mockRestore();
  });

  it("boots the default pack offline, in the restored language", async () => {
    // The English edition of the default level ships in the main bundle, so
    // the first screen renders with no fetch at all.
    expect(courseFor(DEFAULT_PACK, "en-US")).toBeDefined();

    localStorage.setItem("kachi-lang", "en-US");
    await renderApp();
    await waitForHome();
    expect(document.querySelector(".loading")).toBeNull();
    expect(loadLang()).toBe("en-US");
    expect(document.querySelector(".pill")?.getAttribute("aria-label")).toBe(
      "0-day streak, 0 of 26 pairs met",
    );
  });
});

it("falls back to the bundled English level when the stored Chinese edition cannot load", async () => {
  localStorage.setItem("kachi-lang", "zh-CN");
  loadCourseMock.mockRejectedValueOnce(new Error("offline"));
  await renderApp();
  await waitForHome();
  expect(document.documentElement.lang).toBe("en-US");
  expect(loadLang()).toBe("zh-CN");
  expect(document.querySelector("[role=alert] button")?.textContent).toBe("Try again");
});

it("keeps the current level and language after a failed switch, then retries the same request", async () => {
  // jsdom has no <dialog>.showModal; the sheet falls back to the open attribute.
  await renderApp();
  await waitForHome();
  const levelButton = document.querySelector<HTMLButtonElement>(".level-btn");
  expect(levelButton?.textContent).toContain("Read the front page");
  await act(async () => {
    levelButton!.click();
    await import("./screens/LevelsSheet");
  });
  const started = Date.now();
  while (!document.querySelector(".level-item")) {
    if (Date.now() - started > 2000) throw new Error("levels sheet did not open");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
  const bonds = [...document.querySelectorAll<HTMLButtonElement>(".level-item")].find((item) =>
    item.textContent?.includes("Bonds and rates"),
  );
  expect(bonds).toBeDefined();
  loadCourseMock.mockRejectedValueOnce(new Error("offline"));
  await act(async () => bonds!.click());
  expect(document.querySelector('[role="alert"]')?.textContent).toContain(
    "current course and progress are kept",
  );
  expect(loadLang()).toBe("en-US");
  expect(document.querySelector('.level-item[aria-pressed="true"]')?.textContent).toContain(
    "Read the front page",
  );
  const retry = document.querySelector<HTMLButtonElement>(".banner.alert button");
  await act(async () => {
    retry!.click();
    await loadCourseMock.mock.results.at(-1)?.value;
  });
  expect(document.querySelector(".banner.alert")).toBeNull();
  expect(document.querySelector(".level-btn")?.textContent).toContain("Bonds and rates");
  expect(localStorage.getItem("kachi-pack")).toBe("t3-bonds-rates");
  expect(loadLang()).toBe("en-US");
});
