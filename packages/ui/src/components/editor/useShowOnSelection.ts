"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useDebouncedCallback } from "@workspace/ui/lib/debounceCallback";
import { isTextInput, TextboxElement } from "@workspace/ui/lib/textboxState";

/** Identifies the textbox's highlighted text, or null if nothing is highlighted */
function getHighlightKey(textbox: TextboxElement): string | null {
  if (isTextInput(textbox)) {
    const { selectionStart, selectionEnd } = textbox;
    return selectionStart === selectionEnd
      ? null
      : `${selectionStart}:${selectionEnd}`;
  }

  const selection = window.getSelection();
  if (
    !selection ||
    selection.isCollapsed ||
    !textbox.contains(selection.anchorNode)
  )
    return null;
  return `${selection.anchorOffset}:${selection.focusOffset}:${selection.toString()}`;
}

/** Checks if focus is in the toolbar or its menus */
function isToolbarFocused(toolbar: HTMLElement | null): boolean {
  if (!toolbar) return false;
  // In the extension, the toolbar and its menus live in a shadow root,
  // so the document only sees the shadow host as the active element
  const root = toolbar.getRootNode();
  const container = root instanceof ShadowRoot ? root.host : toolbar;
  return container.contains(document.activeElement);
}

/**
 * Tracks whether the toolbar should be open: while text is highlighted in the
 * textbox, or after `show()` until `hide()` is called or focus leaves.
 */
export function useShowOnSelection({
  enabled,
  textboxRef,
  toolbarRef,
}: {
  enabled: boolean;
  textboxRef: React.RefObject<TextboxElement | null>;
  toolbarRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [open, setOpen] = useState(false);

  // Opened by show(), so it stays open with nothing highlighted
  const shownManually = useRef(false);
  // The highlight that hide() was called on, so that same one doesn't reopen it
  const dismissedHighlight = useRef<string | null>(null);
  const isPointerDown = useRef(false);

  const update = useCallback(() => {
    if (isToolbarFocused(toolbarRef.current)) return;

    const textbox = textboxRef.current;
    if (!textbox || document.activeElement !== textbox) {
      shownManually.current = false;
      setOpen(false);
      return;
    }

    const highlight = getHighlightKey(textbox);
    if (highlight === null) {
      dismissedHighlight.current = null;
      setOpen(shownManually.current);
    } else if (highlight !== dismissedHighlight.current) {
      // Wait for the drag to end, or the toolbar would get in its way
      if (isPointerDown.current) return;
      dismissedHighlight.current = null;
      setOpen(true);
    }
  }, [textboxRef, toolbarRef]);

  const updateDebounced = useDebouncedCallback(update, 10);

  const show = () => {
    shownManually.current = true;
    dismissedHighlight.current = null;
    setOpen(true);
  };

  const hide = () => {
    const textbox = textboxRef.current;
    shownManually.current = false;
    setOpen(false);
    dismissedHighlight.current = textbox ? getHighlightKey(textbox) : null;
  };

  useEffect(() => {
    if (!enabled) return;

    const handlePointerDown = () => {
      isPointerDown.current = true;
    };
    const handlePointerUp = () => {
      isPointerDown.current = false;
      updateDebounced();
    };

    updateDebounced();
    const events = ["selectionchange", "focusin", "focusout"];
    events.forEach((e) => document.addEventListener(e, updateDebounced));
    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("pointerup", handlePointerUp, true);
    window.addEventListener("pointercancel", handlePointerUp, true);

    return () => {
      events.forEach((e) => document.removeEventListener(e, updateDebounced));
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("pointerup", handlePointerUp, true);
      window.removeEventListener("pointercancel", handlePointerUp, true);
    };
  }, [enabled, updateDebounced]);

  return { open, show, hide };
}
