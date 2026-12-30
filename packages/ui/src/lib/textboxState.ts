export type TextboxElement =
  | HTMLTextAreaElement
  // | HTMLInputElement
  | HTMLElement; // Supported textbox-like elements

/** Checks if element is a text input (textarea or input[type=text]) */
export function isTextInput(el: EventTarget | null): el is HTMLTextAreaElement {
  return (
    el instanceof HTMLTextAreaElement
    // (el instanceof HTMLInputElement && el.type === "text")
  );
}

/** Checks if element is a contenteditable HTMLElement */
export function isContentEditable(el: EventTarget | null): el is HTMLElement {
  return el instanceof HTMLElement && el.isContentEditable === true;
}

/** Returns the page's selection, or null if it isn't inside the textbox */
export function getSelectionInside(textbox: HTMLElement): Selection | null {
  const selection = window.getSelection();
  return selection &&
    selection.rangeCount > 0 &&
    textbox.contains(selection.anchorNode) &&
    textbox.contains(selection.focusNode)
    ? selection
    : null;
}

type TextboxState = {
  text: string;
  selectionStart: number;
  selectionEnd: number;
  selection: string;
  adjacentChar: string;
  lineStart: number;
  lineEnd: number;
  line: string;
  beforeSelection: string;
  afterSelection: string;
  beforeLine: string;
  afterLine: string;
};

/** Extracts detailed state info from textbox element */
export function getTextboxState(textbox: TextboxElement): TextboxState {
  const state = {
    text: "",
    selectionStart: 0,
    selectionEnd: 0,
    selection: "",
    adjacentChar: "",
    lineStart: 0,
    lineEnd: 0,
    line: "",
    beforeSelection: "",
    afterSelection: "",
    beforeLine: "",
    afterLine: "",
  };

  if (isTextInput(textbox)) {
    state.text = textbox.value;
    state.selectionStart = textbox.selectionStart ?? 0;
    state.selectionEnd = textbox.selectionEnd ?? 0;
  } else if (isContentEditable(textbox)) {
    const fullText = textbox.innerText || "";
    state.text = fullText;

    const selection = getSelectionInside(textbox);
    if (!selection) {
      state.selectionStart = 0;
      state.selectionEnd = 0;
    } else {
      const range = selection.getRangeAt(0);

      // Calculate selection offsets relative to textbox root
      state.selectionStart = getNodeOffset(
        textbox,
        range.startContainer,
        range.startOffset,
      );
      state.selectionEnd = getNodeOffset(
        textbox,
        range.endContainer,
        range.endOffset,
      );
    }
  }

  const chars = Array.from(state.text);

  // Clamp selection offsets to text length
  const startStrIndex = Math.min(state.selectionStart, state.text.length);
  const endStrIndex = Math.min(state.selectionEnd, state.text.length);

  // Convert string indices to char indices
  state.selectionStart = strToCharIdx(state.text, startStrIndex);
  state.selectionEnd = strToCharIdx(state.text, endStrIndex);

  // Extract selection
  state.selection = chars
    .slice(state.selectionStart, state.selectionEnd)
    .join("");

  state.beforeSelection = chars.slice(0, state.selectionStart).join("");
  state.afterSelection = chars.slice(state.selectionEnd).join("");

  state.adjacentChar =
    state.selectionStart == state.selectionEnd
      ? chars.slice(state.selectionStart - 1, state.selectionStart - 0).join("")
      : chars.slice(0, 1).join("");

  // Extract line
  state.lineStart = state.text.lastIndexOf("\n", state.selectionStart - 1) + 1;
  const lineEndRaw = state.text.indexOf("\n", state.selectionEnd);
  state.lineEnd = lineEndRaw === -1 ? state.text.length : lineEndRaw;
  state.line = chars.slice(state.lineStart, state.lineEnd).join("");

  state.beforeLine = chars.slice(0, state.lineStart).join("");
  state.afterLine = chars.slice(state.lineEnd).join("");

  state.selectionStart = charToStrIdx(state.text, state.selectionStart);
  state.selectionEnd = charToStrIdx(state.text, state.selectionEnd);

  // The offsets don't count paragraph gaps like innerText does, so past the
  // first paragraph they'd slice the wrong text
  if (!isTextInput(textbox) && state.selectionStart !== state.selectionEnd) {
    state.selection = window.getSelection()?.toString() ?? "";
  }

  return state;
}

/** Inserts text at current selection in textbox */
export function insertTextboxValue(textbox: TextboxElement, text: string) {
  textbox.focus();

  if (isTextInput(textbox)) {
    const start = textbox.selectionStart ?? 0;
    const end = textbox.selectionEnd ?? 0;
    const value = textbox.value;
    const newValue = value.slice(0, start) + text + value.slice(end);

    // Use the native setter (not the instance property) so frameworks like
    // React, which patch the instance setter to track controlled inputs,
    // still observe the change via the subsequent "input" event
    const nativeSetter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      "value",
    )?.set;
    if (nativeSetter) {
      nativeSetter.call(textbox, newValue);
    } else {
      textbox.value = newValue;
    }

    textbox.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        cancelable: true,
        inputType: "insertText",
        data: text,
      }),
    );
  } else if (isContentEditable(textbox)) {
    // Let the browser perform the insertion via execCommand rather than mutating the DOM ourselves.
    // It replaces the current selection and emits trusted beforeinput/input events,
    // so framework-managed editors (React/Slate/Draft.js/Lexical-style) sync their internal model exactly once,
    // and the native undo stack stays intact.
    //
    // We can't insert ourselves and also let a framework react:
    // those editors commit their model change asynchronously (on the next render),
    // so no synchronous check can tell whether they already handled it.
    // Synthetic events are also untrusted, so they never trigger the native insertion on their own.
    if (execInsertText(textbox, text)) return;

    // Fallback for the rare element where execCommand is unavailable or refuses the edit.
    // Nothing was inserted, so doing it by hand and announcing it with a synthetic "input" is safe here.
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;

    const range = selection.getRangeAt(0);
    range.deleteContents();

    // Insert lines with <br> for newlines
    const lines = text.split("\n");
    const fragment = document.createDocumentFragment();
    lines.forEach((line, i) => {
      fragment.appendChild(document.createTextNode(line));
      if (i < lines.length - 1)
        fragment.appendChild(document.createElement("br"));
    });

    range.insertNode(fragment);

    // Collapse selection after inserted text
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);

    // Notify any listeners that sync their state from "input"
    textbox.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        cancelable: false,
        inputType: "insertText",
        data: text,
      }),
    );
  }
}

/**
 * Replaces the current selection with `text` using execCommand,
 * so the browser performs (and announces) the edit itself.
 * Returns whether the edit was carried out.
 */
function execInsertText(textbox: HTMLElement, text: string): boolean {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return false;

  // With nothing selected, "delete" would eat the preceding character
  if (text === "" && selection.isCollapsed) return true;

  // Slate only saves edits it hears about through "beforeinput". Firefox sends it
  // when an extension calls execCommand, and a second one would repeat the edit.
  if (!navigator.userAgent.includes("Firefox")) {
    const beforeInput = new InputEvent("beforeinput", {
      bubbles: true,
      cancelable: true,
      inputType: text ? "insertText" : "deleteContentBackward",
      data: text || null,
    });
    // An editor that cancels it has made the edit itself
    if (!textbox.dispatchEvent(beforeInput)) return true;
  }

  // Firefox can report a failure when an editor cancels the edit to make it itself
  let beforeInput: Event | undefined;
  const saveEvent = (event: Event) => {
    beforeInput = event;
  };
  window.addEventListener("beforeinput", saveEvent, true);
  try {
    // insertText with an empty string is a no-op in some engines,
    // so clear the selection explicitly
    const done =
      text === ""
        ? document.execCommand("delete")
        : document.execCommand("insertText", false, text);
    return done || !!beforeInput?.defaultPrevented;
  } catch {
    return false;
  } finally {
    window.removeEventListener("beforeinput", saveEvent, true);
  }
}

let lastReplacement = Promise.resolve();
let isReplacing = false;

/** True while the selection is moved around to replace its text */
export const isReplacingText = () => isReplacing;

/**
 * Replaces the selected text of a contenteditable. Waits for the previous call,
 * since that one still has to put the selection back.
 */
export function replaceSelectedText(
  textbox: HTMLElement,
  replace: (text: string) => string,
): Promise<void> {
  let start = 0;
  const replacement = lastReplacement.then(async () => {
    start = performance.now();
    isReplacing = true;
    try {
      await replacePieces(textbox, replace);
    } finally {
      isReplacing = false;
    }
  });
  // Editors that redraw later also notice the restored selection later
  lastReplacement = replacement
    .catch(() => {})
    .then(() => wait(Math.min(performance.now() - start, 500)));
  return replacement;
}

/**
 * Replaces one line of each text node at a time, so the paragraphs and line
 * breaks stay as they are.
 */
async function replacePieces(
  textbox: HTMLElement,
  replace: (text: string) => string,
) {
  const selection = getSelectionInside(textbox);
  if (!selection) return;

  // Positions count text only, since editors may recreate the nodes after an edit
  const range = selection.getRangeAt(0);
  const pieces: { start: number; end: number; text: string; keep: string }[] =
    [];
  // Kept apart from the pieces, which leave out line breaks at the edges
  let selectionStart: number | undefined;
  let selectionEnd = 0;
  let position = 0;
  for (const node of getTextNodes(textbox)) {
    const from = node === range.startContainer ? range.startOffset : 0;
    const to = node === range.endContainer ? range.endOffset : node.length;
    if (
      from < to &&
      range.intersectsNode(node) &&
      node.parentElement?.isContentEditable &&
      isVisible(node)
    ) {
      selectionStart ??= position + from;
      selectionEnd = position + to;
      // Browsers lose a "\n" that is inserted again, so it's never replaced
      let start = from;
      for (const text of node.data.slice(from, to).split("\n")) {
        const end = start + text.length;
        // With its underline or strikethrough, since browsers won't select half of it
        const firstChar = /^.\p{M}*/su.exec(text)?.[0] ?? "";
        const followsText =
          start === 0
            ? followsInline(node, textbox)
            : node.data[start - 1] === "\n";
        if (text)
          pieces.push({
            start: position + start,
            end: position + end,
            text,
            keep: followsText ? firstChar : "",
          });
        start = end + 1;
      }
    }
    position += node.length;
  }

  textbox.focus();
  if (selectionStart === undefined || !pieces.length) return;

  // Counted from the end, since browsers can drop a last "\n" while inserting
  const lengthAfter = position - selectionEnd;
  // Last to first, so the positions of the remaining pieces stay valid
  for (const { start, end: pieceEnd, text, keep } of pieces.reverse()) {
    const newText = replace(text);
    if (newText === text) continue;

    // Leave outer spaces alone if unchanged, or they'd become non-breaking
    const lead = /^\s*(?!\p{M})/u.exec(text)?.[0] ?? "";
    const trail = /\s*$/.exec(text)?.[0] ?? "";
    const skipStart = newText.startsWith(lead) ? lead.length : 0;
    const skipEnd =
      skipStart < text.length && newText.endsWith(trail) ? trail.length : 0;

    // Keep the first character until the new text is in. Otherwise Firefox drops
    // a line break before it, and Chromium moves the text into a bold word before it.
    const kept = skipStart ? 0 : keep.length;
    const from = start + skipStart;
    if (!selectText(textbox, from + kept, pieceEnd - skipEnd)) return;
    const middle = newText.slice(skipStart, newText.length - skipEnd);
    if (!(await replaceAndWait(textbox, middle))) return;
    if (kept) {
      if (!selectText(textbox, from, from + kept)) return;
      if (!(await replaceAndWait(textbox, ""))) return;
    }
  }
  const newLength = textbox.textContent?.length ?? 0;
  selectText(textbox, selectionStart, newLength - lengthAfter);
}

/** False for hidden text, spaces between paragraphs, and zero-width placeholders */
function isVisible(node: Text) {
  const range = document.createRange();
  range.selectNodeContents(node);
  return Array.from(range.getClientRects()).some((rect) => rect.width > 0);
}

/** Checks if text comes right after inline content, or a line break outside its tag */
function followsInline(node: Text, textbox: HTMLElement) {
  if (node.previousSibling) return true;
  let current: Node = node;
  while (!current.previousSibling && current.parentNode !== textbox) {
    if (!current.parentNode) return false;
    current = current.parentNode;
  }
  return current.previousSibling?.nodeName === "BR";
}

/**
 * Replaces the selection, then waits for the editor to handle the change.
 * Returns false if the text didn't change, since going on could mix up the text.
 */
async function replaceAndWait(textbox: HTMLElement, text: string) {
  const before = textbox.textContent;
  insertTextboxValue(textbox, text);
  await Promise.resolve();
  if (textbox.textContent !== before) return true;

  // Slate draws its change later, and ignores new selections until just after
  const deadline = performance.now() + 500;
  while (textbox.textContent === before) {
    if (performance.now() > deadline) return false;
    await wait(0);
  }
  await wait(0);
  return true;
}

function wait(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function getTextNodes(root: HTMLElement): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  return nodes;
}

/**
 * Selects between two positions that count only the characters in text nodes.
 * Returns false if the page removed that text or moved the focus in the meantime.
 */
function selectText(root: HTMLElement, start: number, end: number): boolean {
  if (document.activeElement !== root) return false;
  const range = document.createRange();
  let position = 0;
  let started = false;
  for (const node of getTextNodes(root)) {
    const nodeEnd = position + node.length;
    if (!started && (start < nodeEnd || end === nodeEnd)) {
      range.setStart(node, start - position);
      started = true;
    }
    if (started && end <= nodeEnd) {
      range.setEnd(node, end - position);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      // The browser sends this later, but editors like Lexical need it now
      document.dispatchEvent(new Event("selectionchange"));
      return true;
    }
    position = nodeEnd;
  }
  return false;
}

export function updateTextboxSelection(
  textbox: TextboxElement,
  selectionStart: number,
  selectionEnd: number,
) {
  if (isTextInput(textbox)) {
    textbox.selectionStart = selectionStart;
    textbox.selectionEnd = selectionEnd;
  } else if (isContentEditable(textbox)) {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;

    textbox.focus();

    const { node: startNode, nodeOffset: startOffset } = getNodeAtOffset(
      textbox,
      selectionStart,
    );
    const { node: endNode, nodeOffset: endOffset } = getNodeAtOffset(
      textbox,
      selectionEnd,
    );

    if (!startNode || !endNode) return;

    const range = document.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);

    selection.removeAllRanges();
    selection.addRange(range);

    textbox.dispatchEvent(new Event("selectionchange", { bubbles: true }));
  }
}

/**
 * Returns the character offset for a given node and offset within it.
 */
function getNodeOffset(
  root: HTMLElement,
  node: Node,
  nodeOffset: number,
): number {
  let totalOffset = 0;
  const boundary = document.createRange();
  boundary.setStart(node, nodeOffset);

  // Create a walker that traverses text nodes and <br> elements
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    {
      acceptNode(n) {
        if (n.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        if (
          n.nodeType === Node.ELEMENT_NODE &&
          (n as Element).tagName === "BR"
        ) {
          return NodeFilter.FILTER_ACCEPT;
        }
        return NodeFilter.FILTER_SKIP;
      },
    },
  );

  // Walk the tree until the target node is found
  while (walker.nextNode()) {
    const curr = walker.currentNode;

    if (curr === node) {
      return totalOffset + nodeOffset;
    }
    // The target can be an element (Firefox's Ctrl+A), which the walker never visits
    if (boundary.comparePoint(curr, 0) > 0) return totalOffset;

    // Add the length of the text node to the total offset
    if (curr.nodeType === Node.TEXT_NODE) {
      totalOffset += (curr as Text).length;
    } else if (
      curr.nodeType === Node.ELEMENT_NODE &&
      (curr as Element).tagName === "BR"
    ) {
      totalOffset += 1; // Treat <br> as one character
    }
  }

  // If target node is not found, return total offset
  return totalOffset;
}

/**
 * Returns the node and offset within it corresponding to a given character offset.
 */
function getNodeAtOffset(
  root: HTMLElement,
  offset: number,
): { node: Text | Element | null; nodeOffset: number } {
  let runningTotal = 0;

  // Create a walker that traverses text nodes and <br> elements
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    {
      acceptNode(n) {
        if (n.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        if (
          n.nodeType === Node.ELEMENT_NODE &&
          (n as Element).tagName === "BR"
        ) {
          return NodeFilter.FILTER_ACCEPT;
        }
        return NodeFilter.FILTER_SKIP;
      },
    },
  );

  // Walk the tree until the offset falls within this text node
  while (walker.nextNode()) {
    const curr = walker.currentNode;

    if (curr.nodeType === Node.TEXT_NODE) {
      const txtLen = (curr as Text).length;
      if (runningTotal + txtLen >= offset) {
        return {
          node: curr as Text,
          nodeOffset: offset - runningTotal,
        };
      }
      runningTotal += txtLen;
    } else if (
      curr.nodeType === Node.ELEMENT_NODE &&
      (curr as Element).tagName === "BR"
    ) {
      if (runningTotal + 1 > offset) {
        return { node: curr as Element, nodeOffset: 0 };
      }
      runningTotal += 1; // Treat <br> as one character
    }
  }

  // If offset is beyond content length, return null/default
  return { node: null, nodeOffset: 0 };
}

/**
 * Converts a UTF-16 string index to a Unicode character index.
 */
function strToCharIdx(text: string, stringIndex: number): number {
  let charCount = 0;
  let strIdx = 0;
  const len = text.length;

  while (strIdx < stringIndex && strIdx < len) {
    const codePoint = text.codePointAt(strIdx);
    if (codePoint === undefined) break;
    strIdx += codePoint > 0xffff ? 2 : 1;
    charCount++;
  }

  return charCount;
}

/**
 * Converts a Unicode character index to a UTF-16 string index.
 */
function charToStrIdx(text: string, charIdx: number): number {
  let strIdx = 0;
  let count = 0;

  for (const char of text) {
    if (count === charIdx) break;
    strIdx += char.length;
    count++;
  }

  return strIdx;
}
