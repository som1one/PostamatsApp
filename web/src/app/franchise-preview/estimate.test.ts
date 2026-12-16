import { describe, expect, it } from "vitest";
import { calculateNetwork } from "@/shared/franchise";
import { estimateLink, leadComment, readOptions, startupBudget } from "./estimate";

describe("franchise estimate", () => {
  it("uses the original calculator defaults and shows the entry fee separately", () => {
    const { count, city, scenario } = readOptions();
    const result = calculateNetwork(count, city, scenario);
    expect(result.profitMonth).toBe(117000);
    expect(result.payback).toBe(12);
    expect(startupBudget(result).months).toBe(14);
    expect(startupBudget(result).total).toBeCloseTo(1583333.33, 2);
  });

  it("round-trips just the estimate fields in shared links", () => {
    const params = new URLSearchParams("count=5&city=l&scenario=high");
    const options = readOptions(params);
    const link = new URL(estimateLink("https://example.org/franchise-preview?name=Alice#top", options));
    expect(link.searchParams.toString()).toEqual(params.toString());
    expect(link.hash).toBe("#calculator");
    expect(readOptions(link.searchParams)).toEqual(options);
    const comment = leadComment("План открытия", options);
    for (const text of ["План открытия", "Постаматов — 5", "Более 1 млн", "Активный", "442 000 ₽"]) {
      expect(comment).toContain(text);
    }
  });

  it.each(["1", "3.5", "21", "NaN"])("ignores invalid inputs (%s)", count => {
    expect(readOptions(new URLSearchParams({ count, city: "invalid", scenario: "" }))).toEqual(readOptions());
  });
});
