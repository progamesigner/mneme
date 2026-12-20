// The system share menu for a link. Most desktop browsers have none. Where there is one, it opens only shortly after
// a click, so a share that first waits for an upload can be refused and needs another click.
export type SheetResult = "shared" | "cancelled" | "refused";

export const hasShareSheet = (
  nav: Partial<Pick<Navigator, "share">> = globalThis.navigator ?? {},
) => typeof nav.share === "function";

export async function openShareSheet(
  url: string,
  nav: Pick<Navigator, "share"> = navigator,
): Promise<SheetResult> {
  try {
    await nav.share({ url });
    return "shared";
  } catch (error) {
    return error instanceof DOMException && error.name === "AbortError"
      ? "cancelled"
      : "refused";
  }
}
