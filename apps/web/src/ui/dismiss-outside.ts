// Calls close when the person presses or moves focus anywhere outside parts; returns the clean-up.
// popover="auto" alone is not enough: Safari before iOS 18.3 ignores taps on plain content, and no browser
// closes a tip when the keyboard moves on, so its text could change while it is open.
export function dismissOutside(
  root: Pick<EventTarget, "addEventListener" | "removeEventListener">,
  parts: readonly Node[],
  close: () => void,
): () => void {
  const check = (event: Event) => {
    const target = event.target as Node;
    if (parts.some((part) => part.contains(target))) return;
    // Pressing the tip's own text focuses the nearest focusable element around it; that is not moving on.
    if (event.type === "focusin" && parts.some((part) => target.contains(part)))
      return;
    close();
  };
  // Captured, so a handler that stops the event cannot keep the tip open.
  root.addEventListener("pointerdown", check, { capture: true });
  root.addEventListener("focusin", check, { capture: true });
  return () => {
    root.removeEventListener("pointerdown", check, { capture: true });
    root.removeEventListener("focusin", check, { capture: true });
  };
}
