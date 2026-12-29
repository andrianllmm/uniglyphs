import assert from "node:assert/strict";
import { test } from "node:test";
import { formatHotkey, getHotkey } from "@workspace/ui/lib/hotkey";

const none = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };

test("a hotkey includes every pressed modifier", () => {
  const altShift = { ...none, altKey: true, shiftKey: true };
  assert.equal(getHotkey({ ...altShift, code: "KeyU" }), "Alt+Shift+KeyU");
  assert.equal(
    getHotkey({ ...altShift, ctrlKey: true, code: "KeyU" }),
    "Ctrl+Alt+Shift+KeyU",
  );
});

test("a hotkey is displayed without its key code prefix", () => {
  assert.equal(formatHotkey("Alt+Shift+KeyU"), "Alt+Shift+U");
  assert.equal(formatHotkey("Alt+Digit1"), "Alt+1");
  assert.equal(formatHotkey("Alt+F2"), "Alt+F2");
});
