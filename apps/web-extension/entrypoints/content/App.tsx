import { useEffect, useRef } from "react";
import { Providers } from "@/components/providers";
import { useToolbarSettings } from "@/utils/settings";
import {
  isContentEditable,
  isTextInput,
  TextboxElement,
} from "@workspace/ui/lib/textboxState";
import { ToolbarProvider } from "@workspace/ui/components/editor/ToolbarProvider";
import { Toolbar } from "@workspace/ui/components/editor/Toolbar";
import { ToolbarStateProvider } from "@workspace/ui/components/editor/ToolbarStateProvider";

/**
 * A modal dialog covers the rest of the page and makes it unclickable, so the
 * toolbar has to be inside the dialog. As a popover, it isn't clipped by it.
 * Returns the dialog, or null if the toolbar is on the page.
 */
function moveToolbar(
  portalContainer: HTMLElement,
  textbox: HTMLElement | null,
): Element | null {
  const root = portalContainer.getRootNode();
  const host = root instanceof ShadowRoot ? root.host : null;
  // Older browsers without popovers keep the toolbar on the page
  if (!(host instanceof HTMLElement) || !("showPopover" in host)) return null;

  const dialog = textbox?.closest("dialog:modal") ?? null;
  const parent = dialog ?? document.body;
  if (host.parentElement !== parent) parent.append(host);

  // Shown again on every focus, since a reopened dialog would cover it
  host.popover = null;
  if (!dialog) return null;
  host.popover = "manual";
  host.showPopover();
  return dialog;
}

export function App({ portalContainer }: { portalContainer: HTMLElement }) {
  const textboxRef = useRef<TextboxElement | null>(null);
  const [isActive, setIsActive] = useState(false);
  const settings = useToolbarSettings();

  useEffect(() => {
    // Closing or removing a dialog hides the toolbar inside it. Both shrink the
    // dialog to nothing, but removing it doesn't send a "close" event.
    const dialogObserver = new ResizeObserver(([entry]) => {
      const dialog = entry?.target;
      if (dialog?.isConnected && dialog.matches(":modal")) return;
      dialogObserver.disconnect();
      moveToolbar(portalContainer, null);
    });

    const activate = (target: EventTarget | null) => {
      if ((target && isTextInput(target)) || isContentEditable(target)) {
        textboxRef.current = target;
        const dialog = moveToolbar(portalContainer, target);
        dialogObserver.disconnect();
        if (dialog) dialogObserver.observe(dialog);
        setIsActive(true);
      }
    };
    const handleFocus = (event: FocusEvent) => activate(event.target);
    // The page may have focused a textbox before this script started
    activate(document.activeElement);
    document.addEventListener("focus", handleFocus, true);
    return () => {
      document.removeEventListener("focus", handleFocus, true);
      dialogObserver.disconnect();
    };
  }, [portalContainer]);

  if (!isActive || !settings?.enabled) return null;

  return (
    <Providers>
      <ToolbarStateProvider
        textboxRef={textboxRef}
        showOnSelection={settings.showOn === "highlight"}
        showButton={settings.showButton}
        toggleHotkey={settings.hotkey}
      >
        <ToolbarProvider textboxRef={textboxRef}>
          <Toolbar portalContainer={portalContainer} />
        </ToolbarProvider>
      </ToolbarStateProvider>
    </Providers>
  );
}
