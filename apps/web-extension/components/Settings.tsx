import { useState } from "react";
import { ArrowLeftIcon } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@workspace/ui/components/toggle-group";
import { formatHotkey, getHotkey } from "@workspace/ui/lib/hotkey";
import { cn } from "@workspace/ui/lib/utils";
import {
  toolbarSettings,
  ToolbarSettings,
  useToolbarSettings,
} from "@/utils/settings";

// Codes that can't end a hotkey: missing ones, modifiers, and lock keys.
// Not event.key, which Linux changes when Alt+Shift switches the layout
const IGNORED_CODES = /^(|Unidentified)$|^(Control|Alt|Shift|Meta)|Lock$/;

export function Settings({ onBack }: { onBack: () => void }) {
  const settings = useToolbarSettings();

  const update = (changes: Partial<ToolbarSettings>) => {
    if (settings) toolbarSettings.setValue({ ...settings, ...changes });
  };

  return (
    <>
      <header className="flex h-10 w-full items-center gap-1 border-b-2 border-dotted px-3">
        <Button
          variant="ghost"
          size="icon"
          className="p-1 w-fit! h-fit!"
          title="Back to editor"
          onClick={onBack}
          autoFocus
        >
          <ArrowLeftIcon />
        </Button>
        <h1 className="text-base font-semibold">Settings</h1>
      </header>

      {settings && (
        <main className="grow min-h-104 px-4 divide-y">
          <SettingRow
            title="Use on websites"
            description="Off gives sites their shortcuts back"
          >
            <Switch
              label="Use on websites"
              checked={settings.enabled}
              onChange={(enabled) => update({ enabled })}
            />
          </SettingRow>

          <SettingRow title="Show toolbar" description="On social sites">
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              aria-label="Show toolbar"
              value={settings.showOn}
              onValueChange={(showOn: ToolbarSettings["showOn"] | "") => {
                // Empty when the selected option is clicked again
                if (showOn) update({ showOn });
              }}
            >
              {(["highlight", "focus"] as const).map((value) => (
                <ToggleGroupItem
                  key={value}
                  value={value}
                  className="flex-none px-3 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  On {value}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </SettingRow>

          <SettingRow
            title="Show 𝔘 button"
            description="When the toolbar is hidden"
          >
            <Switch
              label="Show 𝔘 button"
              checked={settings.showButton}
              onChange={(showButton) => update({ showButton })}
            />
          </SettingRow>

          <HotkeyRow
            hotkey={settings.hotkey}
            onChange={(hotkey) => update({ hotkey })}
          />

          <div className="py-2">
            <Button
              variant="link"
              className="h-fit p-0 text-muted-foreground underline"
              onClick={() => toolbarSettings.removeValue()}
            >
              Reset to defaults
            </Button>
          </div>
        </main>
      )}
    </>
  );
}

function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-4">
      <div>
        <div className="text-base">{title}</div>
        <div className="text-sm text-muted-foreground" aria-live="polite">
          {description}
        </div>
      </div>
      {children}
    </div>
  );
}

function Switch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      aria-label={label}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="appearance-none shrink-0 h-6 w-10 rounded-full p-0.5 cursor-pointer bg-muted-foreground/60 checked:bg-primary transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 before:block before:size-5 before:rounded-full before:bg-background before:transition-transform checked:before:translate-x-4"
    />
  );
}

function HotkeyRow({
  hotkey,
  onChange,
}: {
  hotkey: string;
  onChange: (hotkey: string) => void;
}) {
  const [recording, setRecording] = useState(false);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (!recording || event.key === "Tab") return;
    event.preventDefault();
    if (event.key === "Escape") return setRecording(false);
    // Requiring Alt avoids the formatting hotkeys and ones like Ctrl+C
    if (IGNORED_CODES.test(event.code) || !event.altKey) return;
    onChange(getHotkey(event.nativeEvent));
    setRecording(false);
  };

  return (
    <SettingRow
      title="Show or hide shortcut"
      description={
        recording ? "Include Alt, or press Esc to cancel" : "Click to change it"
      }
    >
      <Button
        variant="outline"
        size="sm"
        className={cn("border-b-2", recording && "bg-highlight!")}
        aria-label={
          recording
            ? "Press the new shortcut"
            : `Shortcut: ${formatHotkey(hotkey)}`
        }
        onClick={() => setRecording(true)}
        onKeyDown={handleKeyDown}
        onBlur={() => setRecording(false)}
      >
        {recording ? "Press keys…" : formatHotkey(hotkey)}
      </Button>
    </SettingRow>
  );
}
