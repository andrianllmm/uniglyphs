import { useEffect, useState } from "react";
import { storage } from "#imports";

export type ToolbarSettings = {
  /** Run on websites. When off, they also get their shortcuts back */
  enabled: boolean;
  /** What makes the toolbar appear in a text box */
  showOn: "highlight" | "focus";
  /** Show the 𝔘 button while the toolbar is hidden */
  showButton: boolean;
  /** Shows or hides the toolbar, in the format returned by getHotkey */
  hotkey: string;
};

// Extension storage, since the popup and websites don't share localStorage
export const toolbarSettings = storage.defineItem<ToolbarSettings>(
  "local:toolbar-settings",
  {
    fallback: {
      enabled: true,
      showOn: "highlight",
      showButton: false,
      hotkey: "Alt+Shift+KeyU",
    },
  },
);

/** Returns the saved settings, kept up to date, or null while they load */
export function useToolbarSettings(): ToolbarSettings | null {
  const [settings, setSettings] = useState<ToolbarSettings | null>(null);

  useEffect(() => {
    // Settings saved by an older version don't have the newer ones
    const update = (saved: ToolbarSettings) =>
      setSettings({ ...toolbarSettings.fallback, ...saved });
    toolbarSettings.getValue().then(update);
    return toolbarSettings.watch(update);
  }, []);

  return settings;
}
