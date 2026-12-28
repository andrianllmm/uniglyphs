import { useEffect, useRef } from "react";
import { Providers } from "@/components/providers";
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
 */
function moveToolbar(portalContainer: HTMLElement, textbox: HTMLElement) {
  const root = portalContainer.getRootNode();
  const host = root instanceof ShadowRoot ? root.host : null;
  // Older browsers without popovers keep the toolbar on the page
  if (!(host instanceof HTMLElement) || !("showPopover" in host)) return;

  const dialog = textbox.closest("dialog:modal");
  const parent = dialog ?? document.body;
  if (host.parentElement !== parent) parent.append(host);

  // Shown again on every focus, since a reopened dialog would cover it
  host.popover = null;
  if (!dialog) return;
  host.popover = "manual";
  host.showPopover();
}

export function App({ portalContainer }: { portalContainer: HTMLElement }) {
  const textboxRef = useRef<TextboxElement | null>(null);
  const [isActive, setIsActive] = useState(false);

  useEffect(() => {
    const handleFocus = (event: FocusEvent) => {
      const target = event.target;

      if ((target && isTextInput(target)) || isContentEditable(target)) {
        textboxRef.current = target;
        moveToolbar(portalContainer, target);
        setIsActive(true);
      }
    };
    document.addEventListener("focus", handleFocus, true);
    return () => {
      document.removeEventListener("focus", handleFocus, true);
    };
  }, [portalContainer]);

  if (!isActive) return null;

  return (
    <Providers>
      <ToolbarStateProvider textboxRef={textboxRef} showOnSelection>
        <ToolbarProvider textboxRef={textboxRef}>
          <Toolbar portalContainer={portalContainer} />
        </ToolbarProvider>
      </ToolbarStateProvider>
    </Providers>
  );
}
