import {
  POLE_TOLERANCE_DEG,
  SkyGeometryError,
  assertFinite,
  assertRange,
  normalizeZero,
} from "./errors.js";
import type { AngularPosition } from "./types.js";

/** Radians per degree (`Math.PI / 180`). */
export const DEG_TO_RAD = Math.PI / 180;

/** Degrees per radian (`180 / Math.PI`). */
export const RAD_TO_DEG = 180 / Math.PI;

/** Degrees per hour of right ascension or sidereal time (`15`). */
export const HOURS_TO_DEG = 15;

/** Hours of right ascension or sidereal time per degree (`1 / 15`). */
export const DEG_TO_HOURS = 1 / 15;

/**
 * Normalize an angle in degrees into the half-open interval `[0, 360)`.
 * Normalizes `-0` to `0`.
 */
export function normalizeDegrees(deg: number): number {
  assertFinite(deg, "deg");
  const mod = ((deg % 360) + 360) % 360;
  return normalizeZero(mod >= 360 ? 0 : mod);
}

/**
 * Normalize an angle in degrees into the half-open interval `[-180, 180)`.
 * Normalizes `-0` to `0` and maps `+180` to `-180`.
 */
export function normalizeSignedDegrees(deg: number): number {
  assertFinite(deg, "deg");
  if (deg >= -180 && deg < 180) {
    return normalizeZero(deg);
  }
  const wrapped = normalizeDegrees(deg);
  const signed = wrapped >= 180 ? wrapped - 360 : wrapped;
  return normalizeZero(signed);
}

/**
 * Compute the shortest signed angular difference from `fromDeg` to `toDeg` in
 * `[-180, 180)`.
 *
 * Examples:
 * - `signedDeltaDegrees(359, 1) === 2`
 * - `signedDeltaDegrees(1, 359) === -2`
 * - `signedDeltaDegrees(30, 210) === -180`
 */
export function signedDeltaDegrees(fromDeg: number, toDeg: number): number {
  assertFinite(fromDeg, "fromDeg");
  assertFinite(toDeg, "toDeg");
  const diff = toDeg - fromDeg;
  if (Number.isFinite(diff)) {
    return normalizeSignedDegrees(diff);
  }
  return normalizeSignedDegrees(
    normalizeDegrees(toDeg) - normalizeDegrees(fromDeg),
  );
}

/**
 * Convert an angle from degrees to radians.
 */
export function degToRad(deg: number): number {
  assertFinite(deg, "deg");
  return normalizeZero(deg * DEG_TO_RAD);
}

/**
 * Convert an angle from radians to degrees.
 */
export function radToDeg(rad: number): number {
  assertFinite(rad, "rad");
  return normalizeZero(rad * RAD_TO_DEG);
}

/**
 * Convert right ascension or sidereal time from hours (`[0, 24)`) to degrees (`[0, 360)`).
 * Does not wrap modulo 360 so durations or multi-day intervals remain intact.
 */
export function hoursToDegrees(hours: number): number {
  assertFinite(hours, "hours");
  return normalizeZero(hours * HOURS_TO_DEG);
}

/**
 * Convert an angle in degrees to hours (`deg / 15`).
 * Does not wrap modulo 24 so durations or negative hour angles remain intact.
 */
export function degreesToHours(deg: number): number {
  assertFinite(deg, "deg");
  return normalizeZero(deg * DEG_TO_HOURS);
}

/**
 * Exact-cardinal sine for degree inputs, returning exact `0`, `1`, and `-1`
 * at multiples of 90 degrees while preserving full precision near zero.
 */
export function sinDeg(deg: number): number {
  const reduced =
    deg >= -180 && deg <= 180 ? deg : normalizeSignedDegrees(deg);
  if (reduced === 0 || reduced === 180 || reduced === -180) {
    return 0;
  }
  if (reduced === 90) {
    return 1;
  }
  if (reduced === -90) {
    return -1;
  }
  return normalizeZero(Math.sin(reduced * DEG_TO_RAD));
}

/**
 * Exact-cardinal cosine for degree inputs, returning exact `0`, `1`, and `-1`
 * at multiples of 90 degrees while preserving full precision near zero.
 */
export function cosDeg(deg: number): number {
  const reduced =
    deg >= -180 && deg <= 180 ? deg : normalizeSignedDegrees(deg);
  if (reduced === 0) {
    return 1;
  }
  if (reduced === 90 || reduced === -90) {
    return 0;
  }
  if (reduced === 180 || reduced === -180) {
    return -1;
  }
  return normalizeZero(Math.cos(reduced * DEG_TO_RAD));
}

function extractLonLat(
  position: AngularPosition,
  label: string,
): { readonly lonDeg: number | null; readonly latDeg: number } {
  if (position === null || typeof position !== "object") {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      `Expected ${label} to be a coordinate object.`,
      label,
    );
  }
  if ("latDeg" in position && "lonDeg" in position) {
    assertRange(position.latDeg, -90, 90, `${label}.latDeg`);
    if (position.lonDeg === null) {
      if (Math.abs(position.latDeg) < 90 - POLE_TOLERANCE_DEG) {
        throw new SkyGeometryError(
          "OUT_OF_RANGE",
          `${label}.lonDeg may only be null at the poles (|latDeg| >= 90 - 1e-11).`,
          `${label}.lonDeg`,
        );
      }
      return { lonDeg: null, latDeg: position.latDeg };
    }
    assertFinite(position.lonDeg, `${label}.lonDeg`);
    return { lonDeg: position.lonDeg, latDeg: position.latDeg };
  }
  if ("decDeg" in position && "raDeg" in position) {
    assertRange(position.decDeg, -90, 90, `${label}.decDeg`);
    if (position.raDeg === null) {
      if (Math.abs(position.decDeg) < 90 - POLE_TOLERANCE_DEG) {
        throw new SkyGeometryError(
          "OUT_OF_RANGE",
          `${label}.raDeg may only be null at the celestial poles (|decDeg| >= 90 - 1e-11).`,
          `${label}.raDeg`,
        );
      }
      return { lonDeg: null, latDeg: position.decDeg };
    }
    assertFinite(position.raDeg, `${label}.raDeg`);
    return { lonDeg: position.raDeg, latDeg: position.decDeg };
  }
  if ("altitudeDeg" in position && "azimuthDeg" in position) {
    assertRange(position.altitudeDeg, -90, 90, `${label}.altitudeDeg`);
    if (position.azimuthDeg === null) {
      if (Math.abs(position.altitudeDeg) < 90 - POLE_TOLERANCE_DEG) {
        throw new SkyGeometryError(
          "OUT_OF_RANGE",
          `${label}.azimuthDeg may only be null at zenith or nadir (|altitudeDeg| >= 90 - 1e-11).`,
          `${label}.azimuthDeg`,
        );
      }
      return { lonDeg: null, latDeg: position.altitudeDeg };
    }
    assertFinite(position.azimuthDeg, `${label}.azimuthDeg`);
    return { lonDeg: position.azimuthDeg, latDeg: position.altitudeDeg };
  }
  throw new SkyGeometryError(
    "INVALID_OPTIONS",
    `Expected ${label} to provide { lonDeg, latDeg }, { raDeg, decDeg }, or { azimuthDeg, altitudeDeg }.`,
    label,
  );
}

/**
 * Compute the great-circle angular separation in degrees (`[0, 180]`) between
 * two points on the celestial sphere using a cancellation-free Vincenty
 * `atan2(cross, dot)` formulation accurate from `1e-12` degrees to exact
 * `180` degree antipodal points.
 *
 * Accepts spherical (`{ lonDeg, latDeg }`), equatorial (`{ raDeg, decDeg }`),
 * or horizontal (`{ azimuthDeg, altitudeDeg }`) coordinates (both arguments
 * must be in the same reference frame).
 */
export function angularSeparationDeg(
  a: AngularPosition,
  b: AngularPosition,
): number {
  const p1 = extractLonLat(a, "a");
  const p2 = extractLonLat(b, "b");

  const dLonDeg =
    p1.lonDeg === null || p2.lonDeg === null
      ? 0
      : signedDeltaDegrees(p1.lonDeg, p2.lonDeg);

  const sinLat1 = sinDeg(p1.latDeg);
  const cosLat1 = cosDeg(p1.latDeg);
  const sinLat2 = sinDeg(p2.latDeg);
  const cosLat2 = cosDeg(p2.latDeg);
  const sinDLon = sinDeg(dLonDeg);
  const cosDLon = cosDeg(dLonDeg);

  const y1 = cosLat2 * sinDLon;
  let y2: number;
  if (cosDLon >= 0) {
    const sinHalfDLon = sinDeg(dLonDeg * 0.5);
    y2 =
      sinDeg(p2.latDeg - p1.latDeg) +
      2 * sinLat1 * cosLat2 * sinHalfDLon * sinHalfDLon;
  } else {
    const cosHalfDLon = cosDeg(dLonDeg * 0.5);
    y2 =
      sinDeg(p1.latDeg + p2.latDeg) -
      2 * sinLat1 * cosLat2 * cosHalfDLon * cosHalfDLon;
  }

  const crossMag = Math.hypot(y1, y2);
  const dotVal = sinLat1 * sinLat2 + cosLat1 * cosLat2 * cosDLon;
  return normalizeZero(radToDeg(Math.atan2(crossMag, dotVal)));
}
