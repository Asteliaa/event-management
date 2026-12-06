// Звезда MeetGrid: 16 лучей. Рисуется по формуле, чтобы не хранить длинные списки точек
function starPoints(rays, outer, inner) {
  const pts = [];
  for (let i = 0; i < rays * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI * i) / rays - Math.PI / 2;
    pts.push(`${(50 + r * Math.cos(a)).toFixed(1)},${(50 + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}
const LOGO = starPoints(8, 50, 28);
const BIG = starPoints(12, 50, 36);

export function Logo({ size = 28 }) {
  return <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true"><polygon points={LOGO} fill="var(--logo)" /></svg>;
}

// Декоративная звезда в шапке страницы: только главная, вход, регистрация и «О сервисе»
export function HeroStar({ size = 200, className = '' }) {
  return <svg className={`hero-star ${className}`} width={size} height={size} viewBox="0 0 100 100" aria-hidden="true"><polygon points={BIG} fill="var(--star)" /></svg>;
}
