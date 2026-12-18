// Many quick choices, one request at a time, and only the latest one counts: while a request is on its way, newer
// choices wait and only the last of them is sent next. Answers to choices that were already overtaken are dropped.
export function latestOnly<T, R>(send: (value: T) => Promise<R>, onDone: (result: R) => unknown, onError: (err: unknown) => void): (value: T) => void {
  let busy = false;
  let next: { value: T } | null = null;
  const run = async (value: T): Promise<void> => {
    busy = true;
    try {
      const result = await send(value);
      if (!next) await onDone(result);
    } catch (err) {
      if (!next) onError(err);
    }
    busy = false;
    const later = next;
    next = null;
    if (later) await run(later.value);
  };
  return (value) => {
    if (busy) next = { value };
    else void run(value);
  };
}
