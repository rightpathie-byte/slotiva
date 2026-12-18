// Loads a file of the app ahead of time. If that fails (a tunnel, a lift), nothing happens: the guard in index.html must
// not reload a page the person is using. When the file is really needed, it is loaded again in the usual way.
declare global {
  interface Window {
    slotivaWarming?: boolean;
  }
}

export async function warmUp(load: () => Promise<unknown>): Promise<void> {
  if (!navigator.onLine) return;
  window.slotivaWarming = true;
  try {
    await load();
  } catch {
    // later
  } finally {
    window.slotivaWarming = false;
  }
}
