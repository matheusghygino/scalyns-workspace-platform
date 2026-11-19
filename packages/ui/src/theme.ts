import { useSyncExternalStore } from "react";

export type ThemeChoice = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

const storageKey = "scalyns.theme";
const legacyKey = "scalyns.crm.theme";
const listeners = new Set<() => void>();
const media = typeof window === "undefined" ? null : window.matchMedia("(prefers-color-scheme: dark)");

function readChoice(): ThemeChoice {
  try {
    const value = localStorage.getItem(storageKey) ?? localStorage.getItem(legacyKey);
    if (value === "light" || value === "dark" || value === "system") return value;
  } catch { /* Keep preferences usable when browser storage is unavailable. */ }
  return "light";
}

function resolve(choice: ThemeChoice): ResolvedTheme {
  return choice === "system" ? media?.matches ? "dark" : "light" : choice;
}

let choice = readChoice();
let snapshot = { choice, resolved: resolve(choice) };

function applyTheme() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.toggle("dark", snapshot.resolved === "dark");
  root.dataset.theme = snapshot.resolved;
  root.style.colorScheme = snapshot.resolved;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", snapshot.resolved === "dark" ? "#0f1326" : "#f8fafc");
}

function refresh() {
  const resolved = resolve(choice);
  if (snapshot.choice === choice && snapshot.resolved === resolved) return;
  snapshot = { choice, resolved };
  applyTheme();
  listeners.forEach((listener) => listener());
}

export function setTheme(next: ThemeChoice) {
  choice = next;
  try { localStorage.setItem(storageKey, next); } catch { /* Optional preference. */ }
  refresh();
}

export function getThemeSnapshot() { return snapshot; }

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

media?.addEventListener("change", () => { if (choice === "system") refresh(); });
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey || event.key === legacyKey || event.key === null) {
      choice = readChoice();
      refresh();
    }
  });
}
applyTheme();

export function useTheme() { return useSyncExternalStore(subscribe, getThemeSnapshot, getThemeSnapshot); }
export function toggleTheme() { setTheme(snapshot.resolved === "dark" ? "light" : "dark"); }
