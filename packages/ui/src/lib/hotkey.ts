type KeyEvent = Pick<
  KeyboardEvent,
  "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
>;

/**
 * Returns the pressed combination, e.g. "Alt+Shift+KeyU".
 * Uses event.code, since Alt can remap event.key to a symbol on macOS.
 */
export function getHotkey(event: KeyEvent): string {
  return [
    event.ctrlKey && "Ctrl",
    event.metaKey && "Meta",
    event.altKey && "Alt",
    event.shiftKey && "Shift",
    event.code,
  ]
    .filter(Boolean)
    .join("+");
}

/**
 * Formats a hotkey for display, e.g. "Alt+Shift+U".
 * shortcut: shows US key names, use navigator.keyboard if other layouts need it
 */
export function formatHotkey(hotkey: string): string {
  return hotkey.replace(/(Key|Digit)(?=.$)/, "");
}
