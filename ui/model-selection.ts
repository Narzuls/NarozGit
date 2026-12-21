import type { ModelSelection } from "../contract";

/** The model picked last time, so it does not have to be chosen again. Each feature keeps its own key. */
export function readStoredSelection(key: string): ModelSelection | null {
  try {
    const stored = localStorage.getItem(key);
    if (stored === null) return null;
    const parsed = JSON.parse(stored) as Partial<ModelSelection>;
    if (typeof parsed.providerId === "string" && typeof parsed.model === "string" && typeof parsed.reasoningLevel === "string") {
      return parsed as ModelSelection;
    }
  } catch {
    // An unreadable value just means no remembered model.
  }
  return null;
}

export function writeStoredSelection(key: string, selection: ModelSelection): void {
  try {
    localStorage.setItem(key, JSON.stringify(selection));
  } catch {
    // The model is simply asked for again next time.
  }
}

/** Builds the selection sent to the server. A missing service tier is left out: JSON cannot carry "undefined". */
export function toModelSelection(picked: { providerId: string; model: string; reasoningLevel: string; serviceTier?: string }): ModelSelection {
  return {
    providerId: picked.providerId,
    model: picked.model,
    reasoningLevel: picked.reasoningLevel,
    ...(picked.serviceTier === undefined ? {} : { serviceTier: picked.serviceTier }),
  };
}
