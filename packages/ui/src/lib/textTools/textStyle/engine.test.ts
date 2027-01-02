import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyTextStyles,
  inferTextStyles,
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

test("underlines are linked within each word", () => {
  const underlined: TextStyle = { ...plain, decorations: ["underline"] };
  const linked = "g\u035fo a\u0332\nh\u035fi\u035fg";
  assert.equal(applyTextStyles("go a\nhig", underlined), linked);
  assert.deepEqual(inferTextStyles(linked), underlined);
  assert.equal(applyTextStyles(linked, plain), "go a\nhig");
  // Underlined by an older version
  assert.equal(applyTextStyles("g\u0332o\u0332", plain), "go");
  assert.equal(applyTextStyles("g\u0332o\u0332", underlined), "g\u035fo");
});

test("restyling part of an underlined word keeps the line under the rest", () => {
  const underlined: TextStyle = { ...bold, decorations: ["underline"] };
  // "ab" in "abc", where b also underlines c
  assert.equal(applyTextStyles("a\u035fb\u035f", underlined), "𝐚\u035f𝐛\u035f");
  assert.equal(applyTextStyles("b\u035f", underlined), "𝐛\u035f");
  assert.equal(applyTextStyles("a\u035fb\u035f", plain), "ab");
});

test("letters with several marks are underlined once", () => {
  const underlined: TextStyle = { ...plain, decorations: ["underline"] };
  for (const text of ["हिंदी", "สวัสดี", "❤️a"]) {
    const styled = applyTextStyles(text, underlined);
    const letters = text.match(/\P{M}\p{M}*/gu) ?? [];
    assert.equal(styled.split("\u035f").length, letters.length);
    assert.ok(!styled.includes("\u0332"));
    assert.equal(applyTextStyles(styled, plain), text);
  }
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
