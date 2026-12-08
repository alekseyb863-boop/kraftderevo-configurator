// Угол галки Н027-1: внутренний угол «V» в плане (180° − 2α). Чистая математика, без replicad.
// Формула как в model.js derive: C = (A/2)·tg α + t·cos α, t — размер профиля в глубину (первая цифра «50x25»).

const D2R = Math.PI / 180, MAX_ALPHA = 75;

function bisect(f, lo, hi, it = 100) {
  let flo = f(lo);
  for (let i = 0; i < it; i++) { const m = (lo + hi) / 2, fm = f(m); if ((fm < 0) === (flo < 0)) { lo = m; flo = fm; } else hi = m; }
  return (lo + hi) / 2;
}

/** целое, если близко к целому, иначе 1 знак */
export function fmtGalka(deg) {
  const r = Math.round(deg);
  return Math.abs(deg - r) < 0.15 ? `${r}°` : `${deg.toFixed(1)}°`;
}

/** внутренний угол галки в градусах, или null если сочетание не строится */
export function galkaInteriorDeg(p) {
  // вкладка «Столы»: параметры ножки с префиксом leg_, ширина верха = ширина столешницы − 2·отступ по ширине
  const tbl = p.leg_D != null;
  const A = tbl ? Number(p.W) - 2 * Number(p.offW || 0) : Number(p.WT), C = Number(tbl ? p.leg_D : p.D);
  const t = Number(String((tbl ? p.leg_profile : p.profile) || "").split("x")[0]);
  if (!(t > 0 && A > 0 && C > t)) return null;
  const f = (a) => (A / 2) * Math.tan(a) + t * Math.cos(a) - C;
  const hi = MAX_ALPHA * D2R;
  if (f(hi) < 0) return null;
  return 180 - 2 * bisect(f, 0, hi, 100) / D2R;
}

export function galkaLabel(p) {
  const deg = galkaInteriorDeg(p);
  return deg == null ? "" : `Угол галки: ${fmtGalka(deg)}`;
}
