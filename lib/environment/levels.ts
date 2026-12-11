/**
 * When the day's air or pollen counts as high, on the UK Daily Air Quality Index "moderate" bands
 * for daily means (PM2.5 36+, PM10 51+, ozone 101+ micrograms per cubic metre) and the Met Office's
 * "high" pollen counts (grass 50+, birch 80+ grains per cubic metre). Plain thresholds, no AI.
 */
export type EnvironmentDay = { pm2_5: number | null; pm10: number | null; ozone: number | null; grass_pollen: number | null; birch_pollen: number | null };

const n = (v: number | string | null) => (v === null || v === "" ? null : Number(v));

export function highLevels(day: { [K in keyof EnvironmentDay]: number | string | null }): { air: boolean; pollen: boolean; words: string[] } {
  const pm25 = n(day.pm2_5), pm10 = n(day.pm10), ozone = n(day.ozone), grass = n(day.grass_pollen), birch = n(day.birch_pollen);
  const air: string[] = [];
  if (pm25 !== null && pm25 >= 36) air.push("fine particles (PM2.5)");
  if (pm10 !== null && pm10 >= 51) air.push("particles (PM10)");
  if (ozone !== null && ozone >= 101) air.push("ozone");
  const pollen: string[] = [];
  if (grass !== null && grass >= 50) pollen.push("grass pollen");
  if (birch !== null && birch >= 80) pollen.push("birch pollen");
  return { air: air.length > 0, pollen: pollen.length > 0, words: [...air, ...pollen] };
}
