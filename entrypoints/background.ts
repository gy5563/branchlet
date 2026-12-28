export default defineBackground(() => {
  const BOARD_URL = browser.runtime.getURL('/board.html');

  // Open (or focus) the single persistent Branchlet board window. The toolbar
  // icon opens it directly (no popup): a popup would only add a click, and it
  // unloads on focus loss so it cannot host Document PiP anyway.
  async function openBoardWindow(): Promise<number | undefined> {
    const wins = await browser.windows.getAll({ populate: true });
    for (const w of wins) {
      if (w.tabs?.some((t) => t.url?.startsWith(BOARD_URL))) {
        await browser.windows.update(w.id!, { focused: true });
        return w.id;
      }
    }
    const w = await browser.windows.create({
      url: BOARD_URL,
      type: 'popup',
      width: 860,
      height: 600,
    });
    return w?.id;
  }

  browser.action.onClicked.addListener(() => {
    void openBoardWindow().catch((err) => {
      console.error('[Branchlet] failed to open board window', err);
    });
  });

  browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    // Defense-in-depth: only this extension's own pages may drive the worker.
    // (Without externally_connectable, web pages can't message us anyway.)
    if (sender.id !== browser.runtime.id) return;
    if (msg?.type === 'open-board-window') {
      void openBoardWindow()
        .then((windowId) => sendResponse({ ok: true, windowId }))
        .catch((err) =>
          sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
        );
      return true; // keep the message channel open for the async reply
    }
  });

  // One-time cleanup of the pre-Branchlet notes model on extension update.
  browser.runtime.onInstalled.addListener((details) => {
    if (details.reason === 'update') {
      void browser.storage?.local.remove(['notes', 'pipNote']);
    }
  });
});
