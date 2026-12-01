/** The two ways to copy; a parameter so that tests need no browser. */
export interface CopyWays {
  /** Absent on a page that is not a secure context: plain http on any address but the browser's own machine. */
  clipboard?: Pick<Clipboard, 'writeText'> | undefined;
  legacy: (text: string) => boolean;
}

/** The copy every browser allows from a click, also on a plain http page: select the text, then the copy command. */
function legacyCopy(text: string): boolean {
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const box = document.createElement('textarea');
  box.value = text;
  box.readOnly = true;
  box.setAttribute('aria-hidden', 'true');
  Object.assign(box.style, { position: 'fixed', top: '0', left: '0', opacity: '0' });
  document.body.appendChild(box);
  box.focus({ preventScroll: true });
  box.select();
  box.setSelectionRange(0, text.length); // iOS ignores select() on a read-only box
  let copied = false;
  try { copied = document.execCommand('copy'); } catch { /* refused: reported as not copied */ }
  box.remove();
  before?.focus({ preventScroll: true }); // a field keeps its own selection, so it shows selected again
  return copied;
}

/** Puts the text on the clipboard. Resolves to false when the browser refuses; never throws. */
export async function copyText(text: string, ways: CopyWays = { clipboard: navigator.clipboard, legacy: legacyCopy }): Promise<boolean> {
  if (ways.clipboard) {
    try { await ways.clipboard.writeText(text); return true; } catch { /* refused: the other way may still work */ }
  }
  try { return ways.legacy(text); } catch { return false; }
}
