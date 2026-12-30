"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useDebouncedCallback } from "@workspace/ui/lib/debounceCallback";
import {
  getSelectionInside,
  isReplacingText,
  isTextInput,
  TextboxElement,
} from "@workspace/ui/lib/textboxState";

/** Identifies the textbox's highlighted text, or null if nothing is highlighted */
function getHighlightKey(textbox: TextboxElement): string | null {
  if (isTextInput(textbox)) {
    const { selectionStart, selectionEnd } = textbox;
    return selectionStart === selectionEnd
      ? null
      : `${selectionStart}:${selectionEnd}`;
  }

  const selection = getSelectionInside(textbox);
  if (!selection || selection.isCollapsed) return null;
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

  // The textbox show() was called on, so it stays open with nothing highlighted
  const shownFor = useRef<TextboxElement | null>(null);
  // The highlight that hide() was called on, so that same one doesn't reopen it
  const dismissed = useRef<{
    textbox: TextboxElement;
    highlight: string;
  } | null>(null);
  const isPointerDown = useRef(false);

  const update = useCallback(() => {
    if (isToolbarFocused(toolbarRef.current)) return;

    const textbox = textboxRef.current;
    if (!textbox || document.activeElement !== textbox) {
      shownFor.current = null;
      setOpen(false);
      return;
    }
    if (shownFor.current !== textbox) shownFor.current = null;
    // The highlight is back once the text is replaced
    if (isReplacingText()) return;

    const highlight = getHighlightKey(textbox);
    if (highlight === null) {
      dismissed.current = null;
      setOpen(shownFor.current !== null);
    } else if (
      textbox !== dismissed.current?.textbox ||
      highlight !== dismissed.current.highlight
    ) {
      // Wait for the drag to end, or the toolbar would get in its way
      if (isPointerDown.current) return;
      dismissed.current = null;
      setOpen(true);
    }
  }, [textboxRef, toolbarRef]);

  const updateDebounced = useDebouncedCallback(update, 10);

  const show = useCallback(() => {
    shownFor.current = textboxRef.current;
    dismissed.current = null;
    setOpen(true);
  }, [textboxRef]);

  const hide = useCallback(() => {
    const textbox = textboxRef.current;
    shownFor.current = null;
    setOpen(false);
    const highlight = textbox && getHighlightKey(textbox);
    dismissed.current = highlight ? { textbox, highlight } : null;
  }, [textboxRef]);

  // Formatting changes the highlight's key, but it's still the dismissed one
  const keepDismissed = useCallback(() => {
    const textbox = textboxRef.current;
    if (!textbox || dismissed.current?.textbox !== textbox) return;
    const highlight = getHighlightKey(textbox);
    if (highlight) dismissed.current = { textbox, highlight };
  }, [textboxRef]);

  useEffect(() => {
    if (!enabled) {
      // Start clean if it's enabled again
      shownFor.current = null;
      dismissed.current = null;
      isPointerDown.current = false;
      setOpen(false);
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button === 0) isPointerDown.current = true;
    };
    const handlePointerUp = () => {
      isPointerDown.current = false;
      updateDebounced();
    };
    // The release may never arrive if the window loses focus mid-press
    const handleBlur = () => {
      isPointerDown.current = false;
    };

    updateDebounced();
    const events = ["selectionchange", "focusin", "focusout"];
    events.forEach((e) => document.addEventListener(e, updateDebounced));
    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("pointerup", handlePointerUp, true);
    window.addEventListener("pointercancel", handlePointerUp, true);
    window.addEventListener("blur", handleBlur);

    return () => {
      events.forEach((e) => document.removeEventListener(e, updateDebounced));
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("pointerup", handlePointerUp, true);
      window.removeEventListener("pointercancel", handlePointerUp, true);
      window.removeEventListener("blur", handleBlur);
    };
  }, [enabled, updateDebounced]);

  return { open, show, hide, keepDismissed };
}
