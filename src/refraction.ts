import { DEG_TO_RAD } from "./angles.js";
import {
  SkyGeometryError,
  assertRange,
  normalizeZero,
} from "./errors.js";
import type {
  AtmosphericConditions,
  RefractionConfig,
  RefractionModel,
  RefractionOption,
} from "./types.js";

/** Standard atmospheric pressure in hectopascals (hPa / mbar) used by Meeus Ch. 16. */
export const DEFAULT_PRESSURE_HPA = 1010;

/** Standard ambient temperature in degrees Celsius used by Meeus Ch. 16. */
export const DEFAULT_TEMPERATURE_C = 10;

const MIN_PRESSURE_HPA = 0;
const MAX_PRESSURE_HPA = 2000;
const MIN_TEMPERATURE_C = -100;
const MAX_TEMPERATURE_C = 100;

const FORMULA_MIN_ALT_DEG = -1;
const TAPER_ZERO_ALT_DEG = -10;

const SAEMUNDSSON_ZENITH_OFFSET_ARCMIN =
  -1.02 / Math.tan((90 + 10.3 / (90 + 5.11)) * DEG_TO_RAD);

const BENNETT_ZENITH_OFFSET_ARCMIN =
  -1 / Math.tan((90 + 7.31 / (90 + 4.4)) * DEG_TO_RAD);

const SAEMUNDSSON_AT_MIN_ALT_ARCMIN =
  1.02 /
    Math.tan((FORMULA_MIN_ALT_DEG + 10.3 / (FORMULA_MIN_ALT_DEG + 5.11)) * DEG_TO_RAD) +
  SAEMUNDSSON_ZENITH_OFFSET_ARCMIN;

const BENNETT_AT_MIN_ALT_ARCMIN =
  1 /
    Math.tan((FORMULA_MIN_ALT_DEG + 7.31 / (FORMULA_MIN_ALT_DEG + 4.4)) * DEG_TO_RAD) +
  BENNETT_ZENITH_OFFSET_ARCMIN;

function smoothTaper(altitudeDeg: number): number {
  const t =
    (altitudeDeg - TAPER_ZERO_ALT_DEG) /
    (FORMULA_MIN_ALT_DEG - TAPER_ZERO_ALT_DEG);
  return t * t * (3 - 2 * t);
}

function atmosphericScale(options?: AtmosphericConditions): number {
  if (options !== undefined && (options === null || typeof options !== "object")) {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected atmospheric conditions to be an object.",
      "options",
    );
  }
  const pressureHpa = options?.pressureHpa ?? DEFAULT_PRESSURE_HPA;
  const temperatureC = options?.temperatureC ?? DEFAULT_TEMPERATURE_C;
  assertRange(pressureHpa, MIN_PRESSURE_HPA, MAX_PRESSURE_HPA, "pressureHpa");
  assertRange(temperatureC, MIN_TEMPERATURE_C, MAX_TEMPERATURE_C, "temperatureC");
  return (pressureHpa / DEFAULT_PRESSURE_HPA) * (283.15 / (273.15 + temperatureC));
}

function normalizeRefractionOption(
  option: RefractionOption | undefined,
  defaultModel: RefractionModel,
): Required<RefractionConfig> {
  if (option === undefined) {
    return {
      model: defaultModel,
      pressureHpa: DEFAULT_PRESSURE_HPA,
      temperatureC: DEFAULT_TEMPERATURE_C,
    };
  }
  if (typeof option === "string") {
    if (option !== "none" && option !== "saemundsson" && option !== "bennett") {
      throw new SkyGeometryError(
        "INVALID_OPTIONS",
        `Unsupported refraction model "${String(option)}". Expected "none", "saemundsson", or "bennett".`,
        "refraction",
      );
    }
    return {
      model: option,
      pressureHpa: DEFAULT_PRESSURE_HPA,
      temperatureC: DEFAULT_TEMPERATURE_C,
    };
  }
  if (option === null || typeof option !== "object") {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected refraction option to be a model string or configuration object.",
      "refraction",
    );
  }
  if (
    option.model !== "none" &&
    option.model !== "saemundsson" &&
    option.model !== "bennett"
  ) {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      `Unsupported refraction model "${String(option.model)}". Expected "none", "saemundsson", or "bennett".`,
      "refraction.model",
    );
  }
  const pressureHpa = option.pressureHpa ?? DEFAULT_PRESSURE_HPA;
  const temperatureC = option.temperatureC ?? DEFAULT_TEMPERATURE_C;
  assertRange(pressureHpa, MIN_PRESSURE_HPA, MAX_PRESSURE_HPA, "pressureHpa");
  assertRange(temperatureC, MIN_TEMPERATURE_C, MAX_TEMPERATURE_C, "temperatureC");
  return {
    model: option.model,
    pressureHpa,
    temperatureC,
  };
}

function rawSaemundssonDeg(trueAltitudeDeg: number, scale: number): number {
  if (scale === 0 || trueAltitudeDeg >= 90 || trueAltitudeDeg <= TAPER_ZERO_ALT_DEG) {
    return 0;
  }
  let arcmin: number;
  if (trueAltitudeDeg >= FORMULA_MIN_ALT_DEG) {
    const argDeg = trueAltitudeDeg + 10.3 / (trueAltitudeDeg + 5.11);
    arcmin =
      1.02 / Math.tan(argDeg * DEG_TO_RAD) + SAEMUNDSSON_ZENITH_OFFSET_ARCMIN;
  } else {
    arcmin = SAEMUNDSSON_AT_MIN_ALT_ARCMIN * smoothTaper(trueAltitudeDeg);
  }
  return normalizeZero((Math.max(0, arcmin) * scale) / 60);
}

function rawBennettDeg(apparentAltitudeDeg: number, scale: number): number {
  if (
    scale === 0 ||
    apparentAltitudeDeg >= 90 ||
    apparentAltitudeDeg <= TAPER_ZERO_ALT_DEG
  ) {
    return 0;
  }
  let arcmin: number;
  if (apparentAltitudeDeg >= FORMULA_MIN_ALT_DEG) {
    const argDeg = apparentAltitudeDeg + 7.31 / (apparentAltitudeDeg + 4.4);
    arcmin =
      1 / Math.tan(argDeg * DEG_TO_RAD) + BENNETT_ZENITH_OFFSET_ARCMIN;
  } else {
    arcmin = BENNETT_AT_MIN_ALT_ARCMIN * smoothTaper(apparentAltitudeDeg);
  }
  return normalizeZero((Math.max(0, arcmin) * scale) / 60);
}

function solveMonotoneInverse(
  fn: (x: number) => number,
  target: number,
): number {
  if (target <= -90) {
    return -90;
  }
  if (target >= 90) {
    return 90;
  }
  let lo = -90;
  let hi = 90;
  for (let i = 0; i < 64; i++) {
    const mid = 0.5 * (lo + hi);
    const val = fn(mid);
    if (val < target) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return normalizeZero(0.5 * (lo + hi));
}

/**
 * Compute atmospheric refraction in degrees from geometric (true, airless)
 * altitude using Saemundsson's (1986) formula (Meeus Ch. 16, Eq. 16.4),
 * adjusted so refraction is exactly `0` at the zenith (`90` deg) and smoothly
 * tapered to `0` below `-1` deg down to `-10` deg.
 *
 * Add the returned value to `trueAltitudeDeg` to obtain apparent altitude.
 */
export function refractionSaemundssonDeg(
  trueAltitudeDeg: number,
  options?: AtmosphericConditions,
): number {
  assertRange(trueAltitudeDeg, -90, 90, "trueAltitudeDeg");
  const scale = atmosphericScale(options);
  return rawSaemundssonDeg(trueAltitudeDeg, scale);
}

/**
 * Compute atmospheric refraction in degrees from apparent (refracted) altitude
 * using Bennett's (1982) formula (Meeus Ch. 16, Eq. 16.3), adjusted so
 * refraction is exactly `0` at the zenith (`90` deg) and smoothly tapered to
 * `0` below `-1` deg down to `-10` deg.
 *
 * Subtract the returned value from `apparentAltitudeDeg` to obtain true altitude.
 */
export function refractionBennettDeg(
  apparentAltitudeDeg: number,
  options?: AtmosphericConditions,
): number {
  assertRange(apparentAltitudeDeg, -90, 90, "apparentAltitudeDeg");
  const scale = atmosphericScale(options);
  return rawBennettDeg(apparentAltitudeDeg, scale);
}

/**
 * Convert geometric (true, airless) altitude in degrees to apparent (refracted)
 * altitude in degrees using the specified refraction model (`"none"`,
 * `"saemundsson"`, or `"bennett"`). Default model is `"saemundsson"`.
 */
export function trueToApparentAltitudeDeg(
  trueAltitudeDeg: number,
  options?: RefractionOption,
): number {
  assertRange(trueAltitudeDeg, -90, 90, "trueAltitudeDeg");
  const cfg = normalizeRefractionOption(options, "saemundsson");
  if (cfg.model === "none") {
    return normalizeZero(trueAltitudeDeg);
  }
  const scale = atmosphericScale(cfg);
  if (cfg.model === "saemundsson") {
    const apparent = trueAltitudeDeg + rawSaemundssonDeg(trueAltitudeDeg, scale);
    return normalizeZero(Math.min(90, Math.max(-90, apparent)));
  }
  return solveMonotoneInverse(
    (hApp) => hApp - rawBennettDeg(hApp, scale),
    trueAltitudeDeg,
  );
}

/**
 * Convert apparent (refracted) altitude in degrees to geometric (true, airless)
 * altitude in degrees using the specified refraction model (`"none"`,
 * `"saemundsson"`, or `"bennett"`). Default model is `"saemundsson"`, ensuring
 * an exact round-trip inverse with `trueToApparentAltitudeDeg` by default.
 */
export function apparentToTrueAltitudeDeg(
  apparentAltitudeDeg: number,
  options?: RefractionOption,
): number {
  assertRange(apparentAltitudeDeg, -90, 90, "apparentAltitudeDeg");
  const cfg = normalizeRefractionOption(options, "saemundsson");
  if (cfg.model === "none") {
    return normalizeZero(apparentAltitudeDeg);
  }
  const scale = atmosphericScale(cfg);
  if (cfg.model === "bennett") {
    const trueAlt =
      apparentAltitudeDeg - rawBennettDeg(apparentAltitudeDeg, scale);
    return normalizeZero(Math.min(90, Math.max(-90, trueAlt)));
  }
  return solveMonotoneInverse(
    (hTrue) => hTrue + rawSaemundssonDeg(hTrue, scale),
    apparentAltitudeDeg,
  );
}
