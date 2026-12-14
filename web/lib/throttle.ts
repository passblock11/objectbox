/** Leading + trailing throttle: runs at most once per `ms`, but never drops the last call. */
export function throttle<A extends unknown[]>(fn: (...a: A) => void, ms: number) {
  let last = 0, timer: ReturnType<typeof setTimeout> | null = null, pending: A | null = null;
  const run = () => { timer = null; last = Date.now(); const a = pending!; pending = null; fn(...a); };
  const t = (...a: A) => {
    pending = a;
    if (timer) return;
    const wait = ms - (Date.now() - last);
    if (wait <= 0) run(); else timer = setTimeout(run, wait);
  };
  t.cancel = () => { if (timer) clearTimeout(timer); timer = null; pending = null; };
  return t;
}
