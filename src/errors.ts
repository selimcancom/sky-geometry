/**
 * Error codes produced by `@selimcan/sky-geometry` when invalid numeric or
 * configuration arguments are supplied.
 */
export type SkyGeometryErrorCode =
  | "INVALID_NUMBER"
  | "OUT_OF_RANGE"
  | "ZERO_VECTOR"
  | "INVALID_PROJECTION"
  | "INVALID_VIEW_CONFIG"
  | "INVALID_OPTIONS";

/**
 * Typed error thrown for invalid inputs (such as `NaN`, `Infinity`,
 * out-of-range geographic coordinates, zero-length vectors, or invalid view
 * parameters). Expected astronomical or geometric non-occurrences (such as
 * zenith azimuth singularity or points outside a projection hemisphere) never
 * throw and instead return structured results with `null` or status fields.
 */
export class SkyGeometryError extends Error {
  readonly code: SkyGeometryErrorCode;
  readonly field: string | undefined;

  constructor(code: SkyGeometryErrorCode, message: string, field?: string) {
    super(message);
    this.name = "SkyGeometryError";
    this.code = code;
    this.field = field;
  }
}

/**
 * Angular tolerance in degrees around poles, zenith, and nadir where azimuthal
 * or longitudinal angles become geometrically singular.
 */
export const POLE_TOLERANCE_DEG = 1e-11;

/**
 * Convert `-0` to `+0` while leaving all other numbers unchanged.
 */
export function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

/**
 * Return `true` when `value` is a finite JavaScript number.
 */
export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Assert that `value` is a finite number.
 */
export function assertFinite(value: number, field: string): void {
  if (!isFiniteNumber(value)) {
    throw new SkyGeometryError(
      "INVALID_NUMBER",
      `Expected ${field} to be a finite number, received ${String(value)}.`,
      field,
    );
  }
}

/**
 * Assert that `value` is a finite number within the closed interval `[min, max]`.
 */
export function assertRange(
  value: number,
  min: number,
  max: number,
  field: string,
): void {
  assertFinite(value, field);
  if (value < min || value > max) {
    throw new SkyGeometryError(
      "OUT_OF_RANGE",
      `Expected ${field} to be within [${min}, ${max}], received ${value}.`,
      field,
    );
  }
}

/**
 * Assert that `value` is a finite number strictly greater than zero.
 */
export function assertPositiveFinite(value: number, field: string): void {
  assertFinite(value, field);
  if (value <= 0) {
    throw new SkyGeometryError(
      "OUT_OF_RANGE",
      `Expected ${field} to be greater than 0, received ${value}.`,
      field,
    );
  }
}

/**
 * Assert that `value` is a finite number greater than or equal to zero.
 */
export function assertNonNegativeFinite(value: number, field: string): void {
  assertFinite(value, field);
  if (value < 0) {
    throw new SkyGeometryError(
      "OUT_OF_RANGE",
      `Expected ${field} to be greater than or equal to 0, received ${value}.`,
      field,
    );
  }
}
