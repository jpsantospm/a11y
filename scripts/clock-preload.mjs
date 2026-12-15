// Preloaded into Node processes the gate starts (node --import): moves `Date` to A11Y_CLOCK and lets it keep running.
// The offset is measured from A11Y_CLOCK_SINCE (when the gate started), so a restarted process does not jump back.
// Date stays a Date: same prototype and statics; only `new Date()`, `Date()` and `Date.now()` are shifted.
const target = Date.parse(process.env.A11Y_CLOCK ?? '');
if (!Number.isNaN(target)) {
  const Real = Date;
  const since = Number(process.env.A11Y_CLOCK_SINCE);
  const offset = target - (Number.isFinite(since) && process.env.A11Y_CLOCK_SINCE ? since : Real.now());
  const now = () => Real.now() + offset;
  const Shifted = new Proxy(Real, {
    construct: (t, args, nt) => Reflect.construct(t, args.length ? args : [now()], nt === Shifted ? t : nt),
    apply: () => new Real(now()).toString(),
    get: (t, k) => (k === 'now' ? now : Reflect.get(t, k, t)),
  });
  Object.defineProperty(Real.prototype, 'constructor', { value: Shifted, writable: true, configurable: true });
  globalThis.Date = Shifted;
}
