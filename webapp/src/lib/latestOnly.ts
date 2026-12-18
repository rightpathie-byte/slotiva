// Many quick choices, one saving: a choice is sent once the taps stop for `waitMs`, one request at a time. An answer to
// a choice that was already overtaken by a newer one (waiting or not) is dropped, so nothing on the screen jumps back.
export interface LatestOnly<T> {
  choose: (value: T) => void;
  /** Forgets the choice that is not sent yet; resolves when the request already on its way has ended. */
  cancel: () => Promise<void>;
}

export function latestOnly<T, R>(send: (value: T) => Promise<R>, onDone: (result: R) => void, onError: (err: unknown) => void, waitMs = 0): LatestOnly<T> {
  let version = 0;
  let waiting: { value: T } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | null = null;

  const run = async (value: T): Promise<void> => {
    const mine = version;
    try {
      const result = await send(value);
      if (mine === version) onDone(result);
    } catch (err) {
      if (mine === version) onError(err);
    }
  };
  const flush = (): void => {
    if (running || timer !== undefined || !waiting) return;
    const { value } = waiting;
    waiting = null;
    running = run(value).then(() => {
      running = null;
      flush();
    });
  };
  return {
    choose(value) {
      version++;
      waiting = { value };
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        flush();
      }, waitMs);
    },
    async cancel() {
      version++;
      waiting = null;
      clearTimeout(timer);
      timer = undefined;
      await running;
    },
  };
}
