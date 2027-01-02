import { isContentEditable, isTextInput, TextboxElement } from "./textboxState";

// CSS properties to copy from the input
const STYLE_PROPERTIES = [
  "direction",
  "boxSizing",
  "width",
  "height",
  "overflowX",
  "overflowY",

  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",

  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",

  "fontStyle",
  "fontVariant",
  "fontWeight",
  "fontStretch",
  "fontSize",
  "fontSizeAdjust",
  "lineHeight",
  "fontFamily",

  "textAlign",
  "textTransform",
  "textIndent",
  "textDecoration",

  "letterSpacing",
  "wordSpacing",
] as const;

/**
 * Determines caret position of a textbox element
 */
export function getCaretPos(
  el: TextboxElement,
): { top: number; left: number } | null {
  if (isTextInput(el)) return getPosInInput(el);
  if (isContentEditable(el)) return getPosInContentEditable(el);
  return null;
}

/**
 * Calculates caret position inside an input or textarea
 */
export function getPosInInput(
  element: HTMLInputElement | HTMLTextAreaElement,
): { top: number; left: number } {
  // Create hidden mirror div and span to replicate text layout
  const mirrorDiv = document.createElement("div");
  const caretSpan = document.createElement("span");
  const beforeCaretText = document.createTextNode("");
  const afterCaretText = document.createTextNode("");

  // Get computed styles to match input appearance
  const computedStyle = getComputedStyle(element);
  const mirrorStyle = mirrorDiv.style;

  // Setup mirror styles
  mirrorStyle.whiteSpace = "pre-wrap";
  if (element.nodeName !== "INPUT") mirrorStyle.wordBreak = "break-word";
  mirrorStyle.position = "absolute";
  mirrorStyle.visibility = "hidden";
  mirrorStyle.overflow = "hidden";

  // Copy relevant styles to mirror
  for (const prop of STYLE_PROPERTIES) {
    mirrorStyle[prop] = computedStyle[prop];
  }

  // Build mirror DOM
  mirrorDiv.appendChild(beforeCaretText);
  caretSpan.appendChild(afterCaretText);
  mirrorDiv.appendChild(caretSpan);
  document.body.appendChild(mirrorDiv);

  // Replace spaces to match input rendering
  const replaceSpaces = (str: string) =>
    element.nodeName === "INPUT" ? str.replace(/\s/g, "\u00a0") : str;

  const value = element.value;
  const selStart = element.selectionStart ?? 0; // caret position index

  // Set mirror text before and after caret
  beforeCaretText.nodeValue = replaceSpaces(value.substring(0, selStart));
  afterCaretText.nodeValue = value.substring(selStart) || "."; // fallback to a visible char

  // Calculate caret position relative to input
  const top =
    caretSpan.offsetTop + parseInt(computedStyle.borderTopWidth || "0", 10);
  const left =
    caretSpan.offsetLeft + parseInt(computedStyle.borderLeftWidth || "0", 10);

  // Clean up mirror from DOM
  document.body.removeChild(mirrorDiv);

  return { top, left };
}

/**
 * Chromium can't measure a caret next to a "\n" in text, so measure the "\n".
 * Inserting something to measure would split the text, which crashes Draft.js.
 */
function getLineBreakRect({ startContainer, startOffset }: Range) {
  if (!(startContainer instanceof Text) || !startContainer.length) return;
  const range = document.createRange();
  const offset = Math.min(startOffset, startContainer.length - 1);
  range.setStart(startContainer, offset);
  range.setEnd(startContainer, offset + 1);
  return range.getClientRects()[0];
}

/**
 * Browsers can't measure a caret with no text next to it, like on an empty line,
 * so measure what's around it. Inserting something to measure would make editors
 * or Firefox move focus back to the textbox.
 */
function getEmptyCaretRect({ startContainer: node, startOffset }: Range) {
  // Skip what has no position, like hidden elements or the empty text that
  // editors leave around mentions. The caret can be inside that text too
  const hasPosition = (sibling: Node) =>
    sibling instanceof Element
      ? sibling.getClientRects().length > 0
      : sibling instanceof Text && sibling.length > 0;
  const inText = node instanceof Text;
  let next = inText ? node.nextSibling : node.childNodes[startOffset];
  while (next && !hasPosition(next)) next = next.nextSibling;
  let previous = inText
    ? node.previousSibling
    : node.childNodes[startOffset - 1];
  while (previous && !hasPosition(previous))
    previous = previous.previousSibling;

  const range = document.createRange();
  // Before text, like between a mention and the text after it
  if (next instanceof Text) {
    range.setStart(next, 0);
    const rect = getLineBreakRect(range);
    if (rect) return rect;
  }
  if (next instanceof Element || !previous) {
    const line = next ?? node;
    const element = line instanceof Element ? line : line.parentElement;
    // The first rect is the first line, if it wraps
    const rect = element?.getClientRects()[0];
    if (!element || !rect) return;
    const {
      display,
      paddingLeft,
      paddingRight,
      paddingTop,
      textAlign,
      direction,
    } = getComputedStyle(element);
    const top = rect.top + parseFloat(paddingTop);
    const left = rect.left + parseFloat(paddingLeft);
    // On an empty line, the caret is where the first letter would be aligned
    const isEmptyLine =
      !display.startsWith("inline") &&
      !element.textContent &&
      !element.querySelector("img");
    if (isEmptyLine) {
      const right = rect.right - parseFloat(paddingRight);
      const rightAligned =
        direction === "rtl" ? /right|start|justify/ : /right|end/;
      if (textAlign.includes("center"))
        return new DOMRect((left + right) / 2, top);
      if (rightAligned.test(textAlign)) return new DOMRect(right, top);
    }
    return new DOMRect(left, top);
  }

  // At the end, like after a mention or an image
  range.selectNode(previous);
  const rects = range.getClientRects();
  const last = rects[rects.length - 1];
  const element =
    previous instanceof Element ? previous : previous.parentElement;
  if (!last || !element) return;
  // Text sits at the bottom of an image, so go up by about one letter
  const { fontSize } = getComputedStyle(element);
  return new DOMRect(last.right, last.bottom - parseFloat(fontSize));
}

/**
 * Calculates caret position inside a contenteditable element
 */
export function getPosInContentEditable(
  element: HTMLElement,
): { top: number; left: number } | null {
  // Get the current user selection
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;

  // Clone the first selected range to avoid changing the actual selection
  const range = selection.getRangeAt(0).cloneRange();

  // Ignore if the caret is not inside the target element
  if (!element.contains(range.startContainer)) return null;

  // Measure before collapsing, since Firefox can't measure a caret whose container is an element
  const selectionRect = range.getClientRects()[0] ?? getLineBreakRect(range);

  // Moves the selection to a single point at the start (caret position)
  range.collapse(true);

  // Get caret and container rect (object with position and size relative to viewport)
  let rect: DOMRect | undefined =
    selectionRect ?? range.getBoundingClientRect();

  if (!selectionRect && rect.left === 0 && rect.top === 0) {
    rect = getEmptyCaretRect(range);
    if (!rect) return null;
  }

  const containerRect = element.getBoundingClientRect();

  // Calculate caret position relative to element
  const top = rect.top - containerRect.top;
  const left = rect.left - containerRect.left;

  return { top, left };
}
