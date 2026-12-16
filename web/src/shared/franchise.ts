/**
 * Ориентировочный калькулятор доходности сети постаматов НаПрокатБеру.
 * Якорь модели — данные франшизы: точка стоит 2 млн ₽ / 3 = ~667 тыс. ₽, в
 * городе 500 тыс.–1 млн приносит ~58,7 тыс. ₽ прибыли в месяц (после роялти
 * 20% от оборота), окупаемость ~12 мес.
 * Стартовая конфигурация — 2 постамата: ~1,33 млн ₽ инвестиций и 117 000 ₽
 * прибыли в месяц по базовому сценарию.
 * `base` — прибыль с одной точки в месяц при базовом сценарии.
 */
export const INVESTMENT_PER_POSTAMAT = 2_000_000 / 3;
export const FRANCHISE_FEE = 250_000;

export const COUNT_MIN = 2;
export const COUNT_MAX = 20;

export const CITIES = [
  { id: "s", label: "До 500 тыс.", base: 55_000, hint: "спрос ниже среднего" },
  { id: "m", label: "500 тыс.–1 млн", base: 176_000 / 3, hint: "стабильный спрос" },
  { id: "l", label: "Более 1 млн", base: 68_000, hint: "высокий спрос" },
  { id: "x", label: "Москва / СПб", base: 80_000, hint: "максимальный спрос" },
] as const;

export const SCENARIOS = [
  { id: "low", label: "Осторожный", mult: 0.85 },
  { id: "real", label: "Базовый", mult: 1 },
  { id: "high", label: "Активный", mult: 1.3 },
] as const;

function roundTo(value: number, step: number) {
  return Math.round(value / step) * step;
}

export function formatRub(value: number) {
  return `${Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ")} ₽`;
}

// Крупные суммы коротко («2,75 млн ₽»), чтобы не переносились в узких плитках.
export function formatRubCompact(value: number) {
  if (value >= 1_000_000) {
    const mln = Math.round((value / 1_000_000) * 100) / 100;
    return `${mln.toString().replace(".", ",")} млн ₽`;
  }
  return formatRub(value);
}

export function calculateNetwork(
  count: number,
  city: (typeof CITIES)[number],
  scenario: (typeof SCENARIOS)[number],
) {
  const profitPerPostamat = city.base * scenario.mult;
  const profitMonth = roundTo(count * profitPerPostamat, 1_000);
  const investment = count * INVESTMENT_PER_POSTAMAT;
  const payback = Math.max(1, Math.ceil(INVESTMENT_PER_POSTAMAT / profitPerPostamat));
  const profitYear = roundTo(profitMonth * 12, 100_000);
  return { profitMonth, investment, payback, profitYear };
}
