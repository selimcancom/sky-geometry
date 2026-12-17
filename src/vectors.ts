import { cosDeg, normalizeDegrees, radToDeg, sinDeg } from "./angles.js";
import {
  POLE_TOLERANCE_DEG,
  SkyGeometryError,
  assertFinite,
  assertPositiveFinite,
  assertRange,
  normalizeZero,
} from "./errors.js";
import type {
  CartesianToSphericalResult,
  Mat3,
  SphericalCartesianInput,
  Vec3,
} from "./types.js";

function assertVec3(vec: Vec3, label: string): void {
  if (!Array.isArray(vec) || vec.length !== 3) {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      `Expected ${label} to be a 3-element vector.`,
      label,
    );
  }
  assertFinite(vec[0], `${label}[0]`);
  assertFinite(vec[1], `${label}[1]`);
  assertFinite(vec[2], `${label}[2]`);
}

function assertMat3(mat: Mat3, label: string): void {
  if (!Array.isArray(mat) || mat.length !== 9) {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      `Expected ${label} to be a 9-element row-major 3x3 matrix.`,
      label,
    );
  }
  for (let i = 0; i < 9; i++) {
    const val = mat[i];
    assertFinite(val as number, `${label}[${i}]`);
  }
}

/**
 * Convert spherical coordinates `{ lonDeg, latDeg, radius? }` into a
 * right-handed 3D Cartesian vector `[x, y, z]`.
 *
 * - `x = radius * cos(latDeg) * cos(lonDeg)`
 * - `y = radius * cos(latDeg) * sin(lonDeg)`
 * - `z = radius * sin(latDeg)`
 *
 * At the exact poles (`|latDeg| >= 90 - 1e-11`), `lonDeg` may be `null`.
 */
export function sphericalToCartesian(input: SphericalCartesianInput): Vec3 {
  if (input === null || typeof input !== "object") {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected spherical coordinate object.",
      "input",
    );
  }
  assertRange(input.latDeg, -90, 90, "latDeg");
  const radius = input.radius ?? 1;
  assertPositiveFinite(radius, "radius");

  if (input.lonDeg === null) {
    if (Math.abs(input.latDeg) < 90 - POLE_TOLERANCE_DEG) {
      throw new SkyGeometryError(
        "OUT_OF_RANGE",
        "lonDeg may only be null at the poles (|latDeg| >= 90 - 1e-11).",
        "lonDeg",
      );
    }
    return [0, 0, normalizeZero(radius * (input.latDeg >= 0 ? 1 : -1))];
  }

  assertFinite(input.lonDeg, "lonDeg");
  const cosLat = cosDeg(input.latDeg);
  const sinLat = sinDeg(input.latDeg);
  const cosLon = cosDeg(input.lonDeg);
  const sinLon = sinDeg(input.lonDeg);

  return [
    normalizeZero(radius * cosLat * cosLon),
    normalizeZero(radius * cosLat * sinLon),
    normalizeZero(radius * sinLat),
  ];
}

/**
 * Convert a non-zero 3D Cartesian vector `[x, y, z]` into spherical coordinates
 * `{ lonDeg, latDeg, radius }`.
 *
 * Returns `lonDeg: null` at exact poles when `Math.hypot(x, y) === 0`, never
 * `0` or `NaN`. Throws `SkyGeometryError("ZERO_VECTOR")` for `[0, 0, 0]`.
 */
export function cartesianToSpherical(vec: Vec3): CartesianToSphericalResult {
  assertVec3(vec, "vec");
  const [x, y, z] = vec;
  const xy = Math.hypot(x, y);
  const radius = Math.hypot(xy, z);
  if (radius === 0) {
    throw new SkyGeometryError(
      "ZERO_VECTOR",
      "Cannot convert the zero vector [0, 0, 0] to spherical coordinates.",
      "vec",
    );
  }
  if (xy === 0) {
    return {
      lonDeg: null,
      latDeg: z > 0 ? 90 : -90,
      radius,
    };
  }
  return {
    lonDeg: normalizeDegrees(radToDeg(Math.atan2(y, x))),
    latDeg: normalizeZero(radToDeg(Math.atan2(z, xy))),
    radius,
  };
}

/**
 * Compute the Euclidean dot product `a . b` of two 3D vectors.
 */
export function dot3(a: Vec3, b: Vec3): number {
  assertVec3(a, "a");
  assertVec3(b, "b");
  return normalizeZero(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);
}

/**
 * Compute the right-handed cross product `a x b` of two 3D vectors.
 */
export function cross3(a: Vec3, b: Vec3): Vec3 {
  assertVec3(a, "a");
  assertVec3(b, "b");
  return [
    normalizeZero(a[1] * b[2] - a[2] * b[1]),
    normalizeZero(a[2] * b[0] - a[0] * b[2]),
    normalizeZero(a[0] * b[1] - a[1] * b[0]),
  ];
}

/**
 * Compute the Euclidean length `||v||` of a 3D vector without intermediate
 * overflow or underflow.
 */
export function norm3(v: Vec3): number {
  assertVec3(v, "v");
  return normalizeZero(Math.hypot(v[0], v[1], v[2]));
}

/**
 * Normalize a non-zero 3D vector to unit length.
 * Throws `SkyGeometryError("ZERO_VECTOR")` for `[0, 0, 0]`.
 */
export function normalize3(v: Vec3): Vec3 {
  assertVec3(v, "v");
  const n = Math.hypot(v[0], v[1], v[2]);
  if (n === 0) {
    throw new SkyGeometryError(
      "ZERO_VECTOR",
      "Cannot normalize the zero vector [0, 0, 0].",
      "v",
    );
  }
  return [
    normalizeZero(v[0] / n),
    normalizeZero(v[1] / n),
    normalizeZero(v[2] / n),
  ];
}

/**
 * Construct a right-handed active rotation matrix about the +X axis by
 * `angleDeg` degrees (row-major 3x3).
 *
 * Rotating `[0, 1, 0]` by `+90` degrees yields `[0, 0, 1]`.
 */
export function rotateX(angleDeg: number): Mat3 {
  assertFinite(angleDeg, "angleDeg");
  const c = cosDeg(angleDeg);
  const s = sinDeg(angleDeg);
  return [1, 0, 0, 0, c, normalizeZero(-s), 0, s, c];
}

/**
 * Construct a right-handed active rotation matrix about the +Y axis by
 * `angleDeg` degrees (row-major 3x3).
 *
 * Rotating `[0, 0, 1]` by `+90` degrees yields `[1, 0, 0]`.
 */
export function rotateY(angleDeg: number): Mat3 {
  assertFinite(angleDeg, "angleDeg");
  const c = cosDeg(angleDeg);
  const s = sinDeg(angleDeg);
  return [c, 0, s, 0, 1, 0, normalizeZero(-s), 0, c];
}

/**
 * Construct a right-handed active rotation matrix about the +Z axis by
 * `angleDeg` degrees (row-major 3x3).
 *
 * Rotating `[1, 0, 0]` by `+90` degrees yields `[0, 1, 0]`.
 */
export function rotateZ(angleDeg: number): Mat3 {
  assertFinite(angleDeg, "angleDeg");
  const c = cosDeg(angleDeg);
  const s = sinDeg(angleDeg);
  return [c, normalizeZero(-s), 0, s, c, 0, 0, 0, 1];
}

/**
 * Multiply two row-major 3x3 matrices `a * b`.
 */
export function multiplyMat3(a: Mat3, b: Mat3): Mat3 {
  assertMat3(a, "a");
  assertMat3(b, "b");
  return [
    normalizeZero(a[0] * b[0] + a[1] * b[3] + a[2] * b[6]),
    normalizeZero(a[0] * b[1] + a[1] * b[4] + a[2] * b[7]),
    normalizeZero(a[0] * b[2] + a[1] * b[5] + a[2] * b[8]),

    normalizeZero(a[3] * b[0] + a[4] * b[3] + a[5] * b[6]),
    normalizeZero(a[3] * b[1] + a[4] * b[4] + a[5] * b[7]),
    normalizeZero(a[3] * b[2] + a[4] * b[5] + a[5] * b[8]),

    normalizeZero(a[6] * b[0] + a[7] * b[3] + a[8] * b[6]),
    normalizeZero(a[6] * b[1] + a[7] * b[4] + a[8] * b[7]),
    normalizeZero(a[6] * b[2] + a[7] * b[5] + a[8] * b[8]),
  ];
}

/**
 * Multiply a row-major 3x3 matrix `m` by a 3D column vector `v`.
 */
export function multiplyMat3Vec3(m: Mat3, v: Vec3): Vec3 {
  assertMat3(m, "m");
  assertVec3(v, "v");
  return [
    normalizeZero(m[0] * v[0] + m[1] * v[1] + m[2] * v[2]),
    normalizeZero(m[3] * v[0] + m[4] * v[1] + m[5] * v[2]),
    normalizeZero(m[6] * v[0] + m[7] * v[1] + m[8] * v[2]),
  ];
}

/**
 * Transpose a row-major 3x3 matrix.
 */
export function transposeMat3(m: Mat3): Mat3 {
  assertMat3(m, "m");
  return [
    normalizeZero(m[0]),
    normalizeZero(m[3]),
    normalizeZero(m[6]),
    normalizeZero(m[1]),
    normalizeZero(m[4]),
    normalizeZero(m[7]),
    normalizeZero(m[2]),
    normalizeZero(m[5]),
    normalizeZero(m[8]),
  ];
}
