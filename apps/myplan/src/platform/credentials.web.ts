// A browser may only use the HttpOnly cookie set by the gateway.
export async function credentials(): Promise<Record<string, string>> {
  return {};
}
export async function storeToken(_token?: string) {}
export const cookiePolicy = "same-origin" as const;
export const apiOrigin = () => globalThis.location.origin;
export const streamFetch: typeof fetch = (...args) => fetch(...args);

/** The QR beside the passcode in myPresenter opens `/#booth=ID&code=PASSCODE`. A fragment never reaches a server.
 * It leaves the address at once, so the passcode stays out of the history and of a copied link. */
export const scannedBooth = (() => {
  const empty = { accessId: "", passcode: "" };
  if (typeof location === "undefined" || !location.hash.startsWith("#booth=")) return empty;
  const link = new URLSearchParams(location.hash.slice(1));
  history.replaceState(history.state, "", location.pathname + location.search);
  return { accessId: link.get("booth") ?? "", passcode: link.get("code") ?? "" };
})();
