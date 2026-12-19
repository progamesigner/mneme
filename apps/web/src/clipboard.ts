// Copies text from a click. The Clipboard API needs a secure page and may be refused; the old copy command is the
// fallback, and it only works while the click is being handled, so it runs at once when the API is missing.
export function copyText(text: string): Promise<boolean> {
  if (typeof navigator.clipboard?.writeText !== "function")
    return Promise.resolve(legacyCopy(text));
  return navigator.clipboard.writeText(text).then(
    () => true,
    () => legacyCopy(text),
  );
}

function legacyCopy(text: string) {
  const before = document.activeElement;
  const field = Object.assign(document.createElement("textarea"), {
    value: text,
  });
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    if (before instanceof HTMLElement) before.focus({ preventScroll: true });
  }
}
