const FAIR_BAND_PCT = 10;
const STAMP_DUTY_RATE = 0.004;
const INCOME_GUIDELINE_RATIO = 0.3;

const asNumber = (value, fallback = 0) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const emptyFairResult = (quotedRent) => ({
  valid: false,
  status: null,
  quotedRent: Number.isFinite(quotedRent) ? quotedRent : null,
  range: null,
  midpoint: null,
  pctDiff: null,
  fairLow: null,
  fairHigh: null,
  bandPct: FAIR_BAND_PCT,
});

/**
 * Compare a quoted rent with a station's indicative reference band.
 * A quote within +/- 10% of the band midpoint is classified as `fair`.
 */
export function evaluateFairRent(station, roomType, quotedRent) {
  const rent = asNumber(quotedRent, Number.NaN);
  const range = station?.rents?.[roomType];
  if (
    !Number.isFinite(rent) ||
    rent <= 0 ||
    !range ||
    !Number.isFinite(range.low) ||
    !Number.isFinite(range.high) ||
    range.low <= 0 ||
    range.high < range.low
  ) {
    return emptyFairResult(rent);
  }

  const midpoint = (range.low + range.high) / 2;
  const pctDiff = ((rent - midpoint) / midpoint) * 100;
  let status = 'fair';
  if (pctDiff < -FAIR_BAND_PCT) status = 'below';
  if (pctDiff > FAIR_BAND_PCT) status = 'high';

  return {
    valid: true,
    status,
    quotedRent: rent,
    range: { low: range.low, high: range.high },
    midpoint,
    pctDiff,
    fairLow: midpoint * (1 - FAIR_BAND_PCT / 100),
    fairHigh: midpoint * (1 + FAIR_BAND_PCT / 100),
    bandPct: FAIR_BAND_PCT,
  };
}

const DEFAULTS = Object.freeze({
  baseRent: 0,
  utilities: 80,
  wifi: 40,
  airconAmortization: 60,
  transport: 120,
  leaseMonths: 12,
  depositMonths: 1,
});

/**
 * Estimate recurring monthly and upfront move-in costs.
 *
 * Stamp-duty estimate follows the 0.4% rate commonly used for residential
 * leases of up to four years, applied to the rent over the selected lease and
 * rounded to the nearest dollar:
 *   round(annualizedRent * 0.004 * leaseMonths / 12)
 *
 * This is a planning estimate, not tax or legal advice.
 */
export function calculateTrueCost(params = {}) {
  const source = params && typeof params === 'object' ? params : {};
  const baseRent = clamp(asNumber(source.baseRent, DEFAULTS.baseRent), 0, 100000);
  const utilities = clamp(asNumber(source.utilities, DEFAULTS.utilities), 0, 2000);
  const wifi = clamp(asNumber(source.wifi, DEFAULTS.wifi), 0, 500);
  const airconAmortization = clamp(
    asNumber(source.airconAmortization, DEFAULTS.airconAmortization),
    0,
    1000,
  );
  const transport = clamp(asNumber(source.transport, DEFAULTS.transport), 0, 3000);
  const leaseMonths = Math.round(
    clamp(asNumber(source.leaseMonths, DEFAULTS.leaseMonths), 1, 48),
  );
  const depositMonths = clamp(
    asNumber(source.depositMonths, DEFAULTS.depositMonths),
    0,
    3,
  );

  const annualizedRent = baseRent * 12;
  const stampDuty = Math.round(
    annualizedRent * STAMP_DUTY_RATE * (leaseMonths / 12),
  );
  const monthlyRecurring = baseRent + utilities + wifi + airconAmortization + transport;
  const monthlyStampDuty = stampDuty / leaseMonths;
  const monthlyAmortizedTotal = monthlyRecurring + monthlyStampDuty;
  const deposit = baseRent * depositMonths;
  const upfrontCash = baseRent + deposit + stampDuty;
  const recommendedGrossIncome = Math.ceil(
    monthlyAmortizedTotal / INCOME_GUIDELINE_RATIO,
  );

  return {
    valid: baseRent > 0,
    baseRent,
    utilities,
    wifi,
    airconAmortization,
    transport,
    leaseMonths,
    depositMonths,
    annualizedRent,
    stampDuty,
    deposit,
    monthlyRecurring,
    monthlyStampDuty,
    monthlyAmortizedTotal,
    firstMonthRent: baseRent,
    upfrontCash,
    recommendedGrossIncome,
    incomeGuidelineRatio: INCOME_GUIDELINE_RATIO,
    stampDutyRate: STAMP_DUTY_RATE,
  };
}
