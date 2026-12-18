// The one rule for "the pinned time": Date moves by a fixed offset and keeps running; nothing else changes.
// Date stays a Date: same prototype and statics; only `new Date()`, `Date()` and `Date.now()` are shifted.
// Self-contained (no imports, no outer names) because the browser gets its source: `context.addInitScript(shiftDate, offset)`.
/** Shift Date in the current realm by `offset` ms. */
export function shiftDate(offset) {
  const Real = Date;
  const now = () => Real.now() + offset;
  const Shifted = new Proxy(Real, {
    construct: (t, args, nt) => Reflect.construct(t, args.length ? args : [now()], nt === Shifted ? t : nt),
    apply: () => new Real(now()).toString(),
    get: (t, k) => (k === 'now' ? now : Reflect.get(t, k, t)),
  });
  Object.defineProperty(Real.prototype, 'constructor', { value: Shifted, writable: true, configurable: true });
  globalThis.Date = Shifted;
}
