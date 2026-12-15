// Preloaded into Node processes the gate starts (node --import): moves `Date` to A11Y_CLOCK and lets it keep running.
// Date stays a Date: same prototype, same statics; only `new Date()`, `Date()` and `Date.now()` are shifted.
const target = Date.parse(process.env.A11Y_CLOCK ?? '');
if (!Number.isNaN(target)) {
  const Real = Date;
  const offset = target - Real.now();
  const now = () => Real.now() + offset;
  const Shifted = new Proxy(Real, {
    construct: (t, args, nt) => Reflect.construct(t, args.length ? args : [now()], nt === Shifted ? t : nt),
    apply: () => new Real(now()).toString(),
    get: (t, k) => (k === 'now' ? now : Reflect.get(t, k, t)),
  });
  globalThis.Date = Shifted;
}
