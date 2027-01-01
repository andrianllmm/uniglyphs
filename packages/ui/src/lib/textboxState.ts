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
    const { text, nodes } = readText(textbox);
    state.text = text;

    const range = getSelectionInside(textbox)?.getRangeAt(0);
    if (range) {
      state.selectionStart = getPosition(
        nodes,
        range.startContainer,
        range.startOffset,
      );
      state.selectionEnd = getPosition(
        nodes,
        range.endContainer,
        range.endOffset,
      );
    }
  }

  const { text, selectionStart, selectionEnd } = state;
  state.selection = text.slice(selectionStart, selectionEnd);
  state.beforeSelection = text.slice(0, selectionStart);
  state.afterSelection = text.slice(selectionEnd);

  // With its accents and underline, which are separate characters
  state.adjacentChar = /\P{M}\p{M}*$/u.exec(state.beforeSelection)?.[0] ?? "";

  // Extract line
  state.lineStart = state.beforeSelection.lastIndexOf("\n") + 1;
  const lineEndRaw = text.indexOf("\n", selectionEnd);
  state.lineEnd = lineEndRaw === -1 ? text.length : lineEndRaw;
  state.line = text.slice(state.lineStart, state.lineEnd);

  state.beforeLine = text.slice(0, state.lineStart);
  state.afterLine = text.slice(state.lineEnd);

  // With the gaps between paragraphs, like the browser copies it
  if (!isTextInput(textbox) && selectionStart !== selectionEnd) {
    state.selection = window.getSelection()?.toString() ?? "";
  }

  return state;
}

let isInserting = false;

/** True during the "input" event of an edit made by insertTextboxValue */
export const isInsertingText = () => isInserting;

/** Inserts text at current selection in textbox */
export function insertTextboxValue(textbox: TextboxElement, text: string) {
  isInserting = true;
  try {
    insertText(textbox, text);
  } finally {
    isInserting = false;
  }
}

function insertText(textbox: TextboxElement, text: string) {
  textbox.focus();

  if (isTextInput(textbox)) {
    const start = textbox.selectionStart ?? 0;
    const end = textbox.selectionEnd ?? 0;
    const value = textbox.value;
    if (text === "" && start === end) return;
    const newValue = value.slice(0, start) + text + value.slice(end);

    // Keeps the undo history, but would cut the text off at the maxlength
    const fits = textbox.maxLength < 0 || newValue.length <= textbox.maxLength;
    if (fits && execInsert(text)) return;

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
    if (execInsertInEditor(textbox, text)) return;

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
 * Replaces the text between two positions. In rich text editors, only the part
 * of each line that differs is replaced, so paragraphs and formatting stay.
 * `newText` must have as many lines as the text it replaces.
 * Returns false if it stopped, like when the focus moved somewhere else.
 */
export async function replaceLines(
  textbox: TextboxElement,
  start: number,
  end: number,
  newText: string,
): Promise<boolean> {
  if (isTextInput(textbox)) {
    // An edit that changes nothing would still be a step to undo
    if (textbox.value.slice(start, end) === newText) return true;
    updateTextboxSelection(textbox, start, end);
    insertTextboxValue(textbox, newText);
    return true;
  }

  const oldLines = readText(textbox).text.slice(start, end).split("\n");
  const newLines = newText.split("\n");
  let lineEnd = end;
  // Last to first, so the positions of the remaining lines stay valid
  for (let i = oldLines.length - 1; i >= 0; i--) {
    const oldLine = oldLines[i] ?? "";
    const newLine = newLines[i] ?? "";
    const lineStart = lineEnd - oldLine.length;

    if (newLine !== oldLine) {
      const shorter = Math.min(oldLine.length, newLine.length);
      let same = 0;
      while (same < shorter && oldLine.at(-1 - same) === newLine.at(-1 - same))
        same++;
      updateTextboxSelection(textbox, lineStart, lineEnd - same);
      const changed = newLine.slice(0, newLine.length - same);
      if (!(await insertAndWait(textbox, changed))) return false;
      if (!isFocused(textbox)) return false;
    }
    lineEnd = lineStart - 1;
  }
  return true;
}

/**
 * Starts a new line with `prefix` at the cursor, and moves the cursor after it.
 * Returns false if it stopped.
 */
export async function insertLine(
  textbox: TextboxElement,
  prefix: string,
): Promise<boolean> {
  const { selectionStart } = getTextboxState(textbox);

  if (isTextInput(textbox)) {
    insertTextboxValue(textbox, "\n" + prefix);
  } else {
    const added = await editAndWait(textbox, () => pressShiftEnter(textbox));
    if (!added || !isFocused(textbox)) return false;
    await insertAndWait(textbox, prefix);
    if (!isFocused(textbox)) return false;
  }
  const position = selectionStart + 1 + prefix.length;
  updateTextboxSelection(textbox, position, position);
  return true;
}

/**
 * Adds a line break the way the editor does it, since each one handles
 * a different event. In chats, Shift+Enter doesn't send the message.
 */
function pressShiftEnter(textbox: HTMLElement) {
  const keydown = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    key: "Enter",
    code: "Enter",
    keyCode: 13, // Draft.js reads only this
    shiftKey: true,
  });
  if (!textbox.dispatchEvent(keydown)) return;
  if (sendBeforeInput(textbox, "insertLineBreak")) return;
  document.execCommand("insertLineBreak");
}

function isFirefox() {
  return navigator.userAgent.includes("Firefox");
}

/**
 * Tells the editor about an edit first, since Slate only saves edits it hears
 * about this way. Returns true if the editor cancels it, having made the edit itself.
 */
function sendBeforeInput(
  textbox: HTMLElement,
  inputType: string,
  data: string | null = null,
): boolean {
  // Firefox sends it when an extension calls execCommand, and a second one
  // would repeat the edit
  if (isFirefox()) return false;
  return !textbox.dispatchEvent(
    new InputEvent("beforeinput", {
      bubbles: true,
      cancelable: true,
      inputType,
      data,
    }),
  );
}

/**
 * On Chromium, Draft.js stops taking text once execCommand adds some to an empty
 * line, but it handles pasted text. Returns whether it did.
 */
function pasteInEmptyDraftLine(
  textbox: HTMLElement,
  { startContainer, startOffset }: Range,
  text: string,
): boolean {
  const lineBreak = startContainer.childNodes[startOffset];
  if (!(lineBreak instanceof HTMLBRElement && lineBreak.dataset.text))
    return false;
  if (isFirefox()) return false;

  const clipboardData = new DataTransfer();
  clipboardData.setData("text/plain", text);
  return !textbox.dispatchEvent(
    new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData,
    }),
  );
}

/**
 * Replaces the current selection with `text` using execCommand,
 * so the browser performs (and announces) the edit itself.
 * Returns whether the edit was carried out.
 */
function execInsertInEditor(textbox: HTMLElement, text: string): boolean {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return false;

  // With nothing selected, "delete" would eat the preceding character
  if (text === "" && selection.isCollapsed) return true;

  const inputType = text ? "insertText" : "deleteContentBackward";
  if (sendBeforeInput(textbox, inputType, text || null)) return true;
  if (pasteInEmptyDraftLine(textbox, selection.getRangeAt(0), text))
    return true;

  // Firefox deletes or changes spaces next to the edit, unless they're preserved.
  // It should still change the outer ones in `text`, or they'd collapse.
  const { whiteSpace } = textbox.style;
  const preserve =
    isFirefox() &&
    text === text.trim() &&
    !/pre|break/.test(getComputedStyle(textbox).whiteSpace);
  if (preserve) textbox.style.whiteSpace = "pre-wrap";
  try {
    return execInsert(text);
  } finally {
    if (preserve) textbox.style.whiteSpace = whiteSpace;
  }
}

/** Replaces the selection with the browser's own edit. Returns whether it did. */
function execInsert(text: string): boolean {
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

let lastEdit = Promise.resolve();
let isEditing = false;

/** True while the selection is moved around to change the text */
export const isEditingText = () => isEditing;

/**
 * Runs an edit that takes several steps. Waits for the previous one, since that
 * one still has to put the selection back. Skipped if the focus has moved by then.
 */
export function queueEdit(
  textbox: TextboxElement,
  edit: () => Promise<void>,
): Promise<void> {
  // A toolbar button can have it
  textbox.focus();
  let start = 0;
  const current = lastEdit.then(async () => {
    start = performance.now();
    if (!isFocused(textbox)) return;
    isEditing = true;
    try {
      await edit();
    } finally {
      isEditing = false;
    }
  });
  // Editors that redraw later also notice the restored selection later
  lastEdit = current
    .catch(() => {})
    .then(() => wait(Math.min(performance.now() - start, 500)));
  return current;
}

function isFocused(textbox: TextboxElement) {
  return document.activeElement === textbox;
}

/** Replaces the selected text of a contenteditable */
export function replaceSelectedText(
  textbox: HTMLElement,
  replace: (text: string) => string,
): Promise<void> {
  return queueEdit(textbox, () => replacePieces(textbox, replace));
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
    if (!(await insertAndWait(textbox, middle))) return;
    if (kept) {
      if (!selectText(textbox, from, from + kept)) return;
      if (!(await insertAndWait(textbox, ""))) return;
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
 * Makes an edit, then waits for the editor to handle the change.
 * Returns false if nothing changed, since going on could mix up the text.
 */
async function editAndWait(textbox: HTMLElement, edit: () => void) {
  // A new line can add an element without changing the text
  const snapshot = () =>
    `${textbox.getElementsByTagName("*").length} ${textbox.textContent}`;
  const before = snapshot();
  edit();
  await Promise.resolve();
  if (snapshot() !== before) return true;

  // Slate draws its change later, and ignores new selections until just after
  const deadline = performance.now() + 500;
  while (snapshot() === before) {
    if (performance.now() > deadline) return false;
    await wait(0);
  }
  await wait(0);
  return true;
}

function insertAndWait(textbox: HTMLElement, text: string) {
  return editAndWait(textbox, () => insertTextboxValue(textbox, text));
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
  if (!isFocused(root)) return false;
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

    const { nodes } = readText(textbox);
    const endNode = nodes.find(({ end }) => selectionEnd <= end);
    if (!endNode) return;
    const startNode =
      selectionStart === selectionEnd
        ? endNode
        : (nodes.find(({ end }) => selectionStart < end) ?? endNode);

    const range = document.createRange();
    range.setStart(...getPoint(startNode, selectionStart));
    range.setEnd(...getPoint(endNode, selectionEnd));

    selection.removeAllRanges();
    selection.addRange(range);

    // On the document, since React ignores it elsewhere and Draft.js would
    // edit the old selection
    document.dispatchEvent(new Event("selectionchange"));
  }
}

type TextPosition = { node: Text | HTMLBRElement; start: number; end: number };

/**
 * Reads the text of a rich text editor with one "\n" between lines, however
 * they're made, and where each text node and <br> is in it.
 */
function readText(root: HTMLElement) {
  let text = "";
  let newLine = false;
  const nodes: TextPosition[] = [];

  const add = (node: Text | HTMLBRElement, content: string) => {
    if (newLine) text += "\n";
    newLine = false;
    nodes.push({ node, start: text.length, end: text.length + content.length });
    text += content;
  };

  const visit = (parent: Element) => {
    for (const node of parent.childNodes) {
      if (node instanceof Text) {
        const content = getRenderedText(node, parent);
        if (content) add(node, content);
      } else if (node instanceof HTMLBRElement) {
        // Only starts a line if something follows, since editors end lines with one
        add(node, "");
        newLine = true;
      } else if (node instanceof Element) {
        const { display } = getComputedStyle(node);
        if (display === "none") continue;
        const isBlock = !/^(inline|contents)/.test(display);
        if (isBlock && nodes.length) newLine = true;
        visit(node);
        if (isBlock && nodes.length) newLine = true;
      }
    }
  };
  visit(root);

  return { text, nodes };
}

function getRenderedText(node: Text, parent: Element): string {
  const text = node.data.replaceAll("\u00a0", " ");
  if (!text.trim()) {
    // Spaces between tags aren't drawn
    const range = document.createRange();
    range.selectNodeContents(node);
    if (!range.getClientRects().length) return "";
  }
  return !text.includes("\n") ||
    /pre|break/.test(getComputedStyle(parent).whiteSpace)
    ? text
    : text.replaceAll("\n", " ");
}

/** Returns the position in the text of `readText` for a point in the page */
function getPosition(nodes: TextPosition[], container: Node, offset: number) {
  const own = nodes.find(({ node }) => node === container);
  if (own) return Math.min(own.start + offset, own.end);

  const point = document.createRange();
  point.setStart(container, offset);
  const nextIndex = nodes.findIndex(
    ({ node }) => point.comparePoint(node, 0) > 0,
  );
  const next = nodes[nextIndex];
  const previous = nodes.at(nextIndex === -1 ? -1 : nextIndex - 1);
  // Between two lines, the point belongs to the one it's inside of
  if (next && (nextIndex === 0 || container.contains(next.node)))
    return next.start;
  return previous?.end ?? 0;
}

/** Returns the point in the page for a position in the text of `readText` */
function getPoint(
  { node, start }: TextPosition,
  position: number,
): [Node, number] {
  // Text can't be added inside a mention, only around it
  const mention = node.parentElement?.closest('[contenteditable="false"]');
  const outer = mention ?? node;
  if (outer instanceof Text) return [outer, Math.max(0, position - start)];

  const parent = outer.parentNode ?? outer;
  const index = Array.from(parent.childNodes).indexOf(outer as ChildNode);
  return [parent, position > start ? index + 1 : index];
}
