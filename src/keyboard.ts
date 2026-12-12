export type ShortcutPhase = "teach" | "question" | "feedback" | "complete";

/** Never let the lesson behind a modal, browser shortcut or text input handle the same key. */
export function canUseShortcut(event: KeyboardEvent): boolean {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.repeat
  )
    return false;
  const target = event.target;
  if (
    target instanceof Element &&
    target.closest("input, textarea, select, [contenteditable], dialog, [role=dialog]")
  )
    return false;
  return !document.querySelector("dialog[open]");
}

export function handleEnterShortcut(
  event: KeyboardEvent,
  options: {
    shareOpen: boolean;
    phase: ShortcutPhase;
    inSession: boolean;
    onLessonEnter: () => void;
  },
): void {
  if (event.key !== "Enter" || options.shareOpen || !canUseShortcut(event)) return;
  const target = event.target;
  // A selected answer can be checked with Enter. Every other control owns its
  // native activation, including pronunciation, disclosures and the quit button.
  if (
    target instanceof Element &&
    target.closest("button, a, summary") &&
    !(options.phase === "question" && target.closest(".opt[aria-pressed=true], .chip-btn[aria-pressed=true]"))
  )
    return;
  if (!options.inSession) return;
  event.preventDefault();
  if (options.phase === "complete")
    document.querySelector<HTMLElement>(".done-screen .hero-actions .btn")?.click();
  else options.onLessonEnter();
}
