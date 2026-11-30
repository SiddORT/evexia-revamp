// Separate from download release/logging: viewing must not initiate a download.
// Keep URLs alive across library unmounts while their viewer tabs remain open,
// including refreshes. Never use a short timeout or a PDF load event to revoke.
const viewers = new Map();
let cleanupTimer;

function forget(id, viewer) {
  if (viewers.get(id) !== viewer) return;
  if (viewer.url) URL.revokeObjectURL(viewer.url);
  viewers.delete(id);
  if (!viewers.size) {
    clearInterval(cleanupTimer);
    cleanupTimer = undefined;
  }
}

function watchClosedTabs() {
  cleanupTimer ||= setInterval(() => {
    for (const [id, viewer] of viewers) {
      if (viewer.tab.closed) forget(id, viewer);
    }
  }, 1000);
}

export async function viewDocumentPdf({ id, title, createPdf, guard, signal, authorize }) {
  const check = () => { guard(); signal?.throwIfAborted(); };
  check();
  const existing = viewers.get(id);
  if (existing && !existing.tab.closed) {
    // This also rejects re-entry during preparation without reserving more tabs.
    let reusable = true;
    try { existing.guard(); } catch { reusable = false; }
    if (reusable) {
      await authorize?.();
      check();
      existing.tab.focus();
      return;
    }
    // A previous card's aborted signal or a replaced identity must not trap
    // a freshly authorized click in a permanent retry error.
    try { existing.tab.close(); } finally { forget(id, existing); }
  }
  if (existing) forget(id, existing);

  // Reserve synchronously in the click's user activation. Opening with the
  // noopener feature returns null even on success in some browsers, preventing
  // reliable popup-block feedback. Instead sever the initial blank's opener
  // before inserting any content or navigating to the PDF.
  const tab = window.open('about:blank', '_blank');
  if (!tab) throw new Error('Your browser blocked the PDF tab. Allow pop-ups for this site, then choose View again.');
  const viewer = { tab, guard, url: null };
  const cancel = () => {
    try { tab.close(); } finally { forget(id, viewer); }
  };
  try {
    tab.opener = null;
    if (tab.opener !== null) throw new Error('A secure PDF tab could not be opened. Choose View to retry.');
    viewers.set(id, viewer);
    watchClosedTabs();
    tab.document.title = `Preparing ${title}`;
    tab.document.body.textContent = 'Preparing PDF. This tab will close if preparation fails.';
    tab.document.body.setAttribute('role', 'status');
    signal?.addEventListener('abort', cancel, { once: true });
    // Let the library announce its preparing state before synchronous PDF work.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await authorize?.();
    check();
    if (tab.closed) throw new Error('The PDF tab was closed. Choose View to open it again.');
    const blob = createPdf();
    if (!(blob instanceof Blob) || blob.type !== 'application/pdf') throw new Error('The document could not be prepared as a PDF. Choose View to retry.');
    check();
    viewer.url = URL.createObjectURL(blob);
    check();
    tab.location.replace(viewer.url);
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}
