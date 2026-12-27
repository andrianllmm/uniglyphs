import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyTextStyles,
  stripTextStyles,
  type TextStyle,
} from "@workspace/ui/lib/textTools/textStyle/engine";

const plain: TextStyle = {
  family: "serif",
  bold: false,
  italic: false,
  decorations: [],
};
const bold: TextStyle = { ...plain, bold: true };

test("styling keeps accents", () => {
  assert.equal(applyTextStyles("é ñ", bold), "𝐞\u0301 𝐧\u0303");
});

test("an accented letter is decorated once", () => {
  const underlined: TextStyle = { ...bold, decorations: ["underline"] };
  assert.equal(applyTextStyles("é", underlined), "𝐞\u0301\u0332");
  // The dot stays next to its letter, with the underline below it
  assert.equal(applyTextStyles("ẹ", underlined), "𝐞\u0323\u0332");
  // x̂ has no precomposed form, so its accent is a separate character
  assert.equal(applyTextStyles("x\u0302", underlined), "𝐱\u0332\u0302");
});

test("removing styles restores the original text", () => {
  // ẹ and ế check mark ordering, 한 and й check letters that have no styles
  const text = "café ñ ẹ ế x\u0302 한 й";
  const styled = applyTextStyles(text, {
    ...bold,
    decorations: ["underline", "strikethrough"],
  });
  assert.equal(stripTextStyles(styled), text);
  assert.equal(applyTextStyles(styled, plain), text);
});
