import {
  CITIES, COUNT_MAX, COUNT_MIN, SCENARIOS, calculateNetwork, formatRub, FRANCHISE_FEE,
} from "@/shared/franchise";

export type Options = {
  count: number;
  city: (typeof CITIES)[number];
  scenario: (typeof SCENARIOS)[number];
};

export function readOptions(params = new URLSearchParams()): Options {
  const count = Number(params.get("count"));
  return {
    count: Number.isInteger(count) && count >= COUNT_MIN && count <= COUNT_MAX ? count : COUNT_MIN,
    city: CITIES.find(c => c.id === params.get("city")) ?? CITIES[1],
    scenario: SCENARIOS.find(s => s.id === params.get("scenario")) ?? SCENARIOS[1],
  };
}

export function estimateLink(href: string, { count, city, scenario }: Options) {
  const url = new URL(href);
  url.search = new URLSearchParams({ count: String(count), city: city.id, scenario: scenario.id }).toString();
  url.hash = "calculator";
  return url.href;
}

export function startupBudget(result: ReturnType<typeof calculateNetwork>) {
  const total = result.investment + FRANCHISE_FEE;
  return { total, months: Math.ceil(total / result.profitMonth) };
}

export function leadComment(request: string, { count, city, scenario }: Options) {
  const result = calculateNetwork(count, city, scenario);
  const budget = startupBudget(result);
  return [
    "Запрос — " + request,
    "Постаматов — " + count + ", население — " + city.label + ", сценарий — " + scenario.label,
    "Инвестиции — " + formatRub(result.investment) + ", паушальный взнос отдельно — " + formatRub(FRANCHISE_FEE),
    "Итого — " + formatRub(budget.total) + ", прибыль в месяц — " + formatRub(result.profitMonth) + ", окупаемость со взносом — " + budget.months + " мес.",
  ].join("\n");
}
