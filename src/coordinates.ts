import {
  cosDeg,
  normalizeDegrees,
  normalizeSignedDegrees,
  radToDeg,
  sinDeg,
} from "./angles.js";
import {
  POLE_TOLERANCE_DEG,
  SkyGeometryError,
  assertFinite,
  assertRange,
  normalizeZero,
} from "./errors.js";
import {
  apparentToTrueAltitudeDeg,
  trueToApparentAltitudeDeg,
} from "./refraction.js";
import type {
  DefiniteHorizontalCoordinatesResult,
  EclipticCoordinates,
  EquatorialCoordinates,
  EquatorialToHorizontalObserver,
  HorizontalCoordinatesResult,
  HorizontalPoint,
  HorizontalToEquatorialObserver,
  HorizontalToEquatorialResult,
  Mat3,
  NullableEquatorialCoordinates,
} from "./types.js";
import {
  multiplyMat3Vec3,
  rotateX,
  sphericalToCartesian,
} from "./vectors.js";

/** Julian Date of the J2000.0 standard epoch (`2000-01-01T12:00:00 TT`). */
export const J2000_JD = 2451545.0;

/** Number of Julian days in one Julian century (`36525`). */
export const DAYS_PER_JULIAN_CENTURY = 36525.0;

/**
 * Compute the IAU 2006 mean obliquity of the ecliptic in degrees as a function
 * of Terrestrial Time Julian Date `jdTt`.
 *
 * Uses the Capitaine, Wallace & Chapront (2003) / IAU 2006 P03 fifth-degree
 * polynomial (matching IAU SOFA `iauObl06`).
 */
export function meanObliquityIau2006Deg(jdTt: number): number {
  assertFinite(jdTt, "jdTt");
  const t = (jdTt - J2000_JD) / DAYS_PER_JULIAN_CENTURY;
  const arcsec =
    84381.406 +
    t *
      (-46.836769 +
        t *
          (-0.0001831 +
            t * (0.0020034 + t * (-0.000000576 + t * -0.0000000434))));
  return normalizeZero(arcsec / 3600);
}

/**
 * Compute the IAU 2000 Earth Rotation Angle (ERA) in degrees (`[0, 360)`) from
 * a UT1 Julian Date `jdUt1` (Capitaine et al. 2000; matching IAU SOFA
 * `iauEra00`).
 */
export function earthRotationAngleDeg(jdUt1: number): number {
  assertFinite(jdUt1, "jdUt1");
  const d = jdUt1 - J2000_JD;
  const fracDay = d - Math.trunc(d);
  const turns = fracDay + 0.779057273264 + 0.00273781191135448 * d;
  const fracTurns = ((turns % 1) + 1) % 1;
  return normalizeDegrees(fracTurns * 360);
}

/**
 * Compute Greenwich Mean Sidereal Time (GMST) in degrees (`[0, 360)`) under
 * the IAU 2006/2000A standard (Capitaine et al. 2003; matching IAU SOFA
 * `iauGmst06`).
 *
 * Pass `jdTt` explicitly when Terrestrial Time differs from UT1 by Delta T.
 * When `jdTt` is omitted, `jdUt1` is used for the precession polynomial.
 */
export function gmstIau2006Deg(jdUt1: number, jdTt?: number): number {
  assertFinite(jdUt1, "jdUt1");
  const tt = jdTt ?? jdUt1;
  assertFinite(tt, "jdTt");

  const t = (tt - J2000_JD) / DAYS_PER_JULIAN_CENTURY;
  const eraDeg = earthRotationAngleDeg(jdUt1);
  const precessionArcsec =
    0.014506 +
    t *
      (4612.156534 +
        t *
          (1.3915817 +
            t * (-0.00000044 + t * (-0.000029956 + t * -0.0000000368))));

  return normalizeDegrees(eraDeg + precessionArcsec / 3600);
}

/**
 * Compute Local Sidereal Time (LST) in degrees (`[0, 360)`) from Greenwich
 * Sidereal Time `gmstDeg` and observer geographic longitude `longitudeDeg`
 * (`[-180, 180]`, East positive, West negative).
 */
export function localSiderealTimeDeg(
  gmstDeg: number,
  longitudeDeg: number,
): number {
  assertFinite(gmstDeg, "gmstDeg");
  assertRange(longitudeDeg, -180, 180, "longitudeDeg");
  return normalizeDegrees(gmstDeg + longitudeDeg);
}

/**
 * Transform equatorial coordinates `{ raDeg, decDeg }` into ecliptic
 * coordinates `{ lonDeg, latDeg }` for the given ecliptic obliquity
 * `obliquityDeg` (mean or true obliquity of the same equinox).
 *
 * Returns `lonDeg: null` at the ecliptic poles (`|latDeg| >= 90 - 1e-11`).
 */
export function equatorialToEcliptic(
  coords: NullableEquatorialCoordinates,
  obliquityDeg: number,
): EclipticCoordinates {
  if (coords === null || typeof coords !== "object") {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected equatorial coordinates object.",
      "coords",
    );
  }
  assertRange(obliquityDeg, -180, 180, "obliquityDeg");
  const vecEq = sphericalToCartesian({
    lonDeg: coords.raDeg,
    latDeg: coords.decDeg,
  });
  const vecEcl = multiplyMat3Vec3(rotateX(-obliquityDeg), vecEq);
  const xy = Math.hypot(vecEcl[0], vecEcl[1]);
  const latDeg = normalizeZero(radToDeg(Math.atan2(vecEcl[2], xy)));
  if (Math.abs(latDeg) >= 90 - POLE_TOLERANCE_DEG || xy === 0) {
    return { lonDeg: null, latDeg: latDeg >= 0 ? 90 : -90 };
  }
  return {
    lonDeg: normalizeDegrees(radToDeg(Math.atan2(vecEcl[1], vecEcl[0]))),
    latDeg,
  };
}

/**
 * Transform ecliptic coordinates `{ lonDeg, latDeg }` into equatorial
 * coordinates `{ raDeg, decDeg }` for the given ecliptic obliquity
 * `obliquityDeg`.
 *
 * Returns `raDeg: null` at the celestial poles (`|decDeg| >= 90 - 1e-11`).
 */
export function eclipticToEquatorial(
  coords: EclipticCoordinates,
  obliquityDeg: number,
): NullableEquatorialCoordinates {
  if (coords === null || typeof coords !== "object") {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected ecliptic coordinates object.",
      "coords",
    );
  }
  assertRange(obliquityDeg, -180, 180, "obliquityDeg");
  const vecEcl = sphericalToCartesian({
    lonDeg: coords.lonDeg,
    latDeg: coords.latDeg,
  });
  const vecEq = multiplyMat3Vec3(rotateX(obliquityDeg), vecEcl);
  const xy = Math.hypot(vecEq[0], vecEq[1]);
  const decDeg = normalizeZero(radToDeg(Math.atan2(vecEq[2], xy)));
  if (Math.abs(decDeg) >= 90 - POLE_TOLERANCE_DEG || xy === 0) {
    return { raDeg: null, decDeg: decDeg >= 0 ? 90 : -90 };
  }
  return {
    raDeg: normalizeDegrees(radToDeg(Math.atan2(vecEq[1], vecEq[0]))),
    decDeg,
  };
}

/**
 * Construct the proper orthogonal 3x3 matrix mapping equatorial unit vectors
 * (equinox +X, RA 90 +Y, NCP +Z) into local East-North-Up (ENU) unit vectors
 * (East +X, North +Y, Zenith +Z).
 */
export function equatorialToEnuMatrix(
  latitudeDeg: number,
  localSiderealTimeDegValue: number,
): Mat3 {
  assertRange(latitudeDeg, -90, 90, "latitudeDeg");
  assertFinite(localSiderealTimeDegValue, "localSiderealTimeDeg");

  const sinLat = sinDeg(latitudeDeg);
  const cosLat = cosDeg(latitudeDeg);
  const sinLst = sinDeg(localSiderealTimeDegValue);
  const cosLst = cosDeg(localSiderealTimeDegValue);

  return [
    normalizeZero(-sinLst),
    normalizeZero(cosLst),
    0,
    normalizeZero(-sinLat * cosLst),
    normalizeZero(-sinLat * sinLst),
    normalizeZero(cosLat),
    normalizeZero(cosLat * cosLst),
    normalizeZero(cosLat * sinLst),
    normalizeZero(sinLat),
  ];
}

/**
 * Transform equatorial coordinates `{ raDeg, decDeg }` into local horizontal
 * coordinates (altitude, apparent altitude, refraction, azimuth clockwise from
 * true North, hour angle, and parallactic angle).
 *
 * - `azimuthDeg` is `null` at zenith or nadir (`|altitudeDeg| >= 90 - 1e-11`).
 * - `parallacticAngleDeg` is `null` at zenith, nadir, or the celestial poles.
 * - Default refraction is `{ model: "saemundsson", pressureHpa: 1010, temperatureC: 10 }`.
 *   Pass `refraction: "none"` for strictly geometric coordinates (`refractionDeg === 0`).
 */
export function equatorialToHorizontal(
  coords: EquatorialCoordinates,
  observer: EquatorialToHorizontalObserver,
): DefiniteHorizontalCoordinatesResult;
export function equatorialToHorizontal(
  coords: NullableEquatorialCoordinates,
  observer: EquatorialToHorizontalObserver,
): HorizontalCoordinatesResult;
export function equatorialToHorizontal(
  coords: NullableEquatorialCoordinates,
  observer: EquatorialToHorizontalObserver,
): HorizontalCoordinatesResult {
  if (coords === null || typeof coords !== "object") {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected equatorial coordinates object.",
      "coords",
    );
  }
  if (observer === null || typeof observer !== "object") {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected observer configuration object.",
      "observer",
    );
  }

  assertRange(coords.decDeg, -90, 90, "decDeg");
  assertRange(observer.latitudeDeg, -90, 90, "latitudeDeg");
  if (observer.longitudeDeg !== undefined) {
    assertRange(observer.longitudeDeg, -180, 180, "longitudeDeg");
  }
  assertFinite(observer.localSiderealTimeDeg, "localSiderealTimeDeg");

  const atCelestialPole = Math.abs(coords.decDeg) >= 90 - POLE_TOLERANCE_DEG;
  let hourAngleDeg: number | null;
  if (coords.raDeg === null) {
    if (!atCelestialPole) {
      throw new SkyGeometryError(
        "OUT_OF_RANGE",
        "raDeg may only be null at the celestial poles (|decDeg| >= 90 - 1e-11).",
        "raDeg",
      );
    }
    hourAngleDeg = null;
  } else {
    assertFinite(coords.raDeg, "raDeg");
    hourAngleDeg = normalizeSignedDegrees(
      observer.localSiderealTimeDeg - coords.raDeg,
    );
  }

  const sinLat = sinDeg(observer.latitudeDeg);
  const cosLat = cosDeg(observer.latitudeDeg);
  const sinDec = sinDeg(coords.decDeg);
  const cosDec = cosDeg(coords.decDeg);
  const sinH = hourAngleDeg === null ? 0 : sinDeg(hourAngleDeg);
  const cosH = hourAngleDeg === null ? 1 : cosDeg(hourAngleDeg);

  // Local North, East, Up components of the unit line-of-sight vector.
  const n = -sinLat * cosDec * cosH + cosLat * sinDec;
  const e = -cosDec * sinH;
  const u = cosLat * cosDec * cosH + sinLat * sinDec;

  const horiz = Math.hypot(n, e);
  const altitudeDeg = normalizeZero(radToDeg(Math.atan2(u, horiz)));
  const atZenithOrNadir = Math.abs(altitudeDeg) >= 90 - POLE_TOLERANCE_DEG;

  const azimuthDeg = atZenithOrNadir
    ? null
    : normalizeDegrees(radToDeg(Math.atan2(e, n)));

  let parallacticAngleDeg: number | null;
  if (atZenithOrNadir || atCelestialPole || hourAngleDeg === null) {
    parallacticAngleDeg = null;
  } else {
    const qY = cosLat * sinH;
    const qX = sinLat * cosDec - cosLat * sinDec * cosH;
    if (Math.hypot(qY, qX) <= 1e-12) {
      parallacticAngleDeg = null;
    } else {
      parallacticAngleDeg = normalizeSignedDegrees(
        radToDeg(Math.atan2(qY, qX)),
      );
    }
  }

  const apparentAltitudeDeg = trueToApparentAltitudeDeg(
    altitudeDeg,
    observer.refraction ?? "saemundsson",
  );
  const refractionDeg = normalizeZero(apparentAltitudeDeg - altitudeDeg);

  return {
    altitudeDeg,
    apparentAltitudeDeg,
    refractionDeg,
    azimuthDeg,
    hourAngleDeg,
    parallacticAngleDeg,
  };
}

/**
 * Transform local horizontal coordinates `{ azimuthDeg, altitudeDeg }` back
 * into equatorial coordinates `{ raDeg, decDeg, hourAngleDeg, trueAltitudeDeg }`.
 *
 * - Set `observer.apparentAltitude = true` if `coords.altitudeDeg` is refracted.
 * - `raDeg` and `hourAngleDeg` are `null` at the celestial poles (`|decDeg| >= 90 - 1e-11`).
 */
export function horizontalToEquatorial(
  coords: HorizontalPoint,
  observer: HorizontalToEquatorialObserver,
): HorizontalToEquatorialResult {
  if (coords === null || typeof coords !== "object") {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected horizontal coordinates object.",
      "coords",
    );
  }
  if (observer === null || typeof observer !== "object") {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected observer configuration object.",
      "observer",
    );
  }

  assertRange(coords.altitudeDeg, -90, 90, "altitudeDeg");
  assertRange(observer.latitudeDeg, -90, 90, "latitudeDeg");
  if (observer.longitudeDeg !== undefined) {
    assertRange(observer.longitudeDeg, -180, 180, "longitudeDeg");
  }
  assertFinite(observer.localSiderealTimeDeg, "localSiderealTimeDeg");

  const trueAltitudeDeg =
    observer.apparentAltitude === true
      ? apparentToTrueAltitudeDeg(
          coords.altitudeDeg,
          observer.refraction ?? "saemundsson",
        )
      : normalizeZero(coords.altitudeDeg);

  const atZenithOrNadir =
    Math.abs(coords.altitudeDeg) >= 90 - POLE_TOLERANCE_DEG;

  let n: number;
  let e: number;
  let u: number;
  if (coords.azimuthDeg === null) {
    if (!atZenithOrNadir) {
      throw new SkyGeometryError(
        "OUT_OF_RANGE",
        "azimuthDeg may only be null at zenith or nadir (|altitudeDeg| >= 90 - 1e-11).",
        "azimuthDeg",
      );
    }
    n = 0;
    e = 0;
    u = trueAltitudeDeg >= 0 ? 1 : -1;
  } else {
    assertFinite(coords.azimuthDeg, "azimuthDeg");
    const cosAlt = cosDeg(trueAltitudeDeg);
    n = cosAlt * cosDeg(coords.azimuthDeg);
    e = cosAlt * sinDeg(coords.azimuthDeg);
    u = sinDeg(trueAltitudeDeg);
  }

  const sinLat = sinDeg(observer.latitudeDeg);
  const cosLat = cosDeg(observer.latitudeDeg);

  const vM = -sinLat * n + cosLat * u;
  const vW = -e;
  const vP = cosLat * n + sinLat * u;

  const eqPlane = Math.hypot(vM, vW);
  const decDeg = normalizeZero(radToDeg(Math.atan2(vP, eqPlane)));
  if (Math.abs(decDeg) >= 90 - POLE_TOLERANCE_DEG || eqPlane === 0) {
    return {
      raDeg: null,
      decDeg: decDeg >= 0 ? 90 : -90,
      hourAngleDeg: null,
      trueAltitudeDeg,
    };
  }

  const hourAngleDeg = normalizeSignedDegrees(radToDeg(Math.atan2(vW, vM)));
  const raDeg = normalizeDegrees(observer.localSiderealTimeDeg - hourAngleDeg);

  return {
    raDeg,
    decDeg,
    hourAngleDeg,
    trueAltitudeDeg,
  };
}
