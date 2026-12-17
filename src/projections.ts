import {
  DEG_TO_RAD,
  cosDeg,
  normalizeDegrees,
  radToDeg,
  sinDeg,
} from "./angles.js";
import { equatorialToEnuMatrix } from "./coordinates.js";
import {
  POLE_TOLERANCE_DEG,
  SkyGeometryError,
  assertFinite,
  assertNonNegativeFinite,
  assertPositiveFinite,
  assertRange,
  isFiniteNumber,
  normalizeZero,
} from "./errors.js";
import type {
  AltitudeAzimuthGrid,
  AltitudeAzimuthGridOptions,
  ClipSphericalSegmentOptions,
  EquatorialGrid,
  EquatorialGridObserver,
  EquatorialGridOptions,
  GraticuleLine,
  HorizonPolylineOptions,
  HorizontalPoint,
  PickNearestResult,
  ProjectedPickCandidate,
  ProjectedPointResult,
  ProjectionKind,
  ScreenPoint,
  SkyViewBaseConfig,
  SkyViewCenter,
  SkyViewConfig,
  UnprojectPointResult,
  Vec3,
} from "./types.js";
import { multiplyMat3Vec3 } from "./vectors.js";

const ANTIPODE_EPS = 1e-12;
const BOUNDARY_TOL_DEG = 1e-11;
const STEREO_MAX_CLIP_DEG = 179.999;
const TWO_PI = 2 * Math.PI;

interface ParsedView {
  readonly projection: ProjectionKind;
  readonly forward: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
  readonly centerX: number;
  readonly centerY: number;
  readonly radiusPx: number;
  readonly cosRot: number;
  readonly sinRot: number;
  readonly mirrorX: boolean;
  readonly clipMaxAngularRadiusDeg: number | undefined;
}

interface Interval {
  readonly start: number;
  readonly end: number;
}

function resolveSkyPoint(
  point: SkyViewCenter,
  label: string,
): { readonly azimuthDeg: number | null; readonly altitudeDeg: number } {
  if (point === null || typeof point !== "object") {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      `Expected ${label} to be a horizontal or spherical point object.`,
      label,
    );
  }
  if ("altitudeDeg" in point && "azimuthDeg" in point) {
    assertRange(point.altitudeDeg, -90, 90, `${label}.altitudeDeg`);
    if (point.azimuthDeg === null) {
      if (Math.abs(point.altitudeDeg) < 90 - POLE_TOLERANCE_DEG) {
        throw new SkyGeometryError(
          "OUT_OF_RANGE",
          `${label}.azimuthDeg may only be null at zenith or nadir (|altitudeDeg| >= 90 - 1e-11).`,
          `${label}.azimuthDeg`,
        );
      }
      return { azimuthDeg: null, altitudeDeg: point.altitudeDeg };
    }
    assertFinite(point.azimuthDeg, `${label}.azimuthDeg`);
    return { azimuthDeg: point.azimuthDeg, altitudeDeg: point.altitudeDeg };
  }
  if ("latDeg" in point && "lonDeg" in point) {
    assertRange(point.latDeg, -90, 90, `${label}.latDeg`);
    if (point.lonDeg === null) {
      if (Math.abs(point.latDeg) < 90 - POLE_TOLERANCE_DEG) {
        throw new SkyGeometryError(
          "OUT_OF_RANGE",
          `${label}.lonDeg may only be null at the poles (|latDeg| >= 90 - 1e-11).`,
          `${label}.lonDeg`,
        );
      }
      return { azimuthDeg: null, altitudeDeg: point.latDeg };
    }
    assertFinite(point.lonDeg, `${label}.lonDeg`);
    return { azimuthDeg: point.lonDeg, altitudeDeg: point.latDeg };
  }
  throw new SkyGeometryError(
    "INVALID_OPTIONS",
    `Expected ${label} to provide { azimuthDeg, altitudeDeg } or { lonDeg, latDeg }.`,
    label,
  );
}

function horizontalToEnu(point: {
  readonly azimuthDeg: number | null;
  readonly altitudeDeg: number;
}): Vec3 {
  if (point.azimuthDeg === null) {
    return [0, 0, point.altitudeDeg >= 0 ? 1 : -1];
  }
  const cosAlt = cosDeg(point.altitudeDeg);
  return [
    normalizeZero(cosAlt * sinDeg(point.azimuthDeg)),
    normalizeZero(cosAlt * cosDeg(point.azimuthDeg)),
    normalizeZero(sinDeg(point.altitudeDeg)),
  ];
}

function enuToHorizontal(vec: Vec3): HorizontalPoint {
  const [e, n, u] = vec;
  const horiz = Math.hypot(e, n);
  const altitudeDeg = normalizeZero(radToDeg(Math.atan2(u, horiz)));
  if (Math.abs(altitudeDeg) >= 90 - POLE_TOLERANCE_DEG || horiz === 0) {
    return {
      azimuthDeg: null,
      altitudeDeg: altitudeDeg >= 0 ? 90 : -90,
    };
  }
  return {
    azimuthDeg: normalizeDegrees(radToDeg(Math.atan2(e, n))),
    altitudeDeg,
  };
}

function parseView(
  view: SkyViewBaseConfig,
  forcedProjection?: ProjectionKind,
): ParsedView {
  if (view === null || typeof view !== "object") {
    throw new SkyGeometryError(
      "INVALID_VIEW_CONFIG",
      "Expected view configuration object.",
      "view",
    );
  }
  const projection = forcedProjection ?? view.projection;
  if (projection !== "stereographic" && projection !== "orthographic") {
    throw new SkyGeometryError(
      "INVALID_PROJECTION",
      `Unsupported projection "${String(projection)}". Expected "stereographic" or "orthographic".`,
      "view.projection",
    );
  }

  const center = resolveSkyPoint(view.center, "view.center");
  assertFinite(view.centerX, "view.centerX");
  assertFinite(view.centerY, "view.centerY");
  assertPositiveFinite(view.radiusPx, "view.radiusPx");

  const rotationDeg = view.rotationDeg ?? 0;
  assertFinite(rotationDeg, "view.rotationDeg");

  const mirrorX = view.mirrorX ?? true;
  if (typeof mirrorX !== "boolean") {
    throw new SkyGeometryError(
      "INVALID_VIEW_CONFIG",
      "Expected view.mirrorX to be a boolean.",
      "view.mirrorX",
    );
  }

  const clipMaxAngularRadiusDeg = view.clipMaxAngularRadiusDeg;
  if (clipMaxAngularRadiusDeg !== undefined) {
    assertFinite(clipMaxAngularRadiusDeg, "view.clipMaxAngularRadiusDeg");
    if (clipMaxAngularRadiusDeg <= 0 || clipMaxAngularRadiusDeg > 180) {
      throw new SkyGeometryError(
        "INVALID_VIEW_CONFIG",
        `Expected view.clipMaxAngularRadiusDeg to be within (0, 180], received ${clipMaxAngularRadiusDeg}.`,
        "view.clipMaxAngularRadiusDeg",
      );
    }
  }

  // When center is zenith with null azimuth, default facing South (180 deg) so
  // North sits at the top of the chart. At nadir with null azimuth, facing 0
  // deg places North at the top.
  const az0 = center.azimuthDeg ?? (center.altitudeDeg >= 0 ? 180 : 0);
  const alt0 = center.altitudeDeg;

  const sinAz0 = sinDeg(az0);
  const cosAz0 = cosDeg(az0);
  const sinAlt0 = sinDeg(alt0);
  const cosAlt0 = cosDeg(alt0);

  const forward: Vec3 = [
    normalizeZero(cosAlt0 * sinAz0),
    normalizeZero(cosAlt0 * cosAz0),
    normalizeZero(sinAlt0),
  ];
  const right: Vec3 = [normalizeZero(cosAz0), normalizeZero(-sinAz0), 0];
  const up: Vec3 = [
    normalizeZero(-sinAlt0 * sinAz0),
    normalizeZero(-sinAlt0 * cosAz0),
    normalizeZero(cosAlt0),
  ];

  return {
    projection,
    forward,
    right,
    up,
    centerX: view.centerX,
    centerY: view.centerY,
    radiusPx: view.radiusPx,
    cosRot: cosDeg(rotationDeg),
    sinRot: sinDeg(rotationDeg),
    mirrorX,
    clipMaxAngularRadiusDeg,
  };
}

function projectEnuVector(
  vec: Vec3,
  view: ParsedView,
  overrideClipMaxDeg?: number,
): ProjectedPointResult {
  const c =
    vec[0] * view.forward[0] +
    vec[1] * view.forward[1] +
    vec[2] * view.forward[2];
  const pu =
    vec[0] * view.right[0] + vec[1] * view.right[1] + vec[2] * view.right[2];
  const pv =
    vec[0] * view.up[0] + vec[1] * view.up[1] + vec[2] * view.up[2];

  const angularDistanceDeg = normalizeZero(
    radToDeg(Math.atan2(Math.hypot(pu, pv), c)),
  );
  const clipLimit = overrideClipMaxDeg ?? view.clipMaxAngularRadiusDeg;

  let uSky: number;
  let vSky: number;

  if (view.projection === "stereographic") {
    const denom = 1 + c;
    const isClipped =
      clipLimit !== undefined &&
      angularDistanceDeg > clipLimit + BOUNDARY_TOL_DEG;

    if (denom <= ANTIPODE_EPS) {
      return {
        visible: false,
        singular: true,
        clipped: isClipped,
        x: null,
        y: null,
        angularDistanceDeg,
      };
    }
    if (isClipped) {
      return {
        visible: false,
        singular: false,
        clipped: true,
        x: null,
        y: null,
        angularDistanceDeg,
      };
    }
    const inv = 1 / denom;
    uSky = pu * inv;
    vSky = pv * inv;
  } else {
    const maxDeg = clipLimit !== undefined ? Math.min(90, clipLimit) : 90;
    if (c < -ANTIPODE_EPS || angularDistanceDeg > maxDeg + BOUNDARY_TOL_DEG) {
      return {
        visible: false,
        singular: false,
        clipped: true,
        x: null,
        y: null,
        angularDistanceDeg,
      };
    }
    uSky = pu;
    vSky = pv;
  }

  const dx = view.mirrorX ? uSky : -uSky;
  const dy = -vSky;
  const rx = dx * view.cosRot - dy * view.sinRot;
  const ry = dx * view.sinRot + dy * view.cosRot;

  return {
    visible: true,
    singular: false,
    clipped: false,
    x: normalizeZero(view.centerX + rx * view.radiusPx),
    y: normalizeZero(view.centerY + ry * view.radiusPx),
    angularDistanceDeg,
  };
}

function unprojectInternal(
  screenPoint: ScreenPoint,
  view: SkyViewBaseConfig,
  forcedProjection?: ProjectionKind,
): UnprojectPointResult {
  if (
    screenPoint === null ||
    typeof screenPoint !== "object" ||
    !isFiniteNumber(screenPoint.x) ||
    !isFiniteNumber(screenPoint.y)
  ) {
    return {
      ok: false,
      code: "invalid_input",
      message: "Expected screenPoint to have finite numeric x and y coordinates.",
    };
  }

  let parsed: ParsedView;
  try {
    parsed = parseView(view, forcedProjection);
  } catch (err) {
    return {
      ok: false,
      code: "invalid_input",
      message: err instanceof Error ? err.message : "Invalid view configuration.",
    };
  }

  const rx = (screenPoint.x - parsed.centerX) / parsed.radiusPx;
  const ry = (screenPoint.y - parsed.centerY) / parsed.radiusPx;
  const dx = rx * parsed.cosRot + ry * parsed.sinRot;
  const dy = -rx * parsed.sinRot + ry * parsed.cosRot;

  const uSky = parsed.mirrorX ? dx : -dx;
  const vSky = -dy;
  const r = Math.hypot(uSky, vSky);

  let pu: number;
  let pv: number;
  let c: number;
  let angularDistanceDeg: number;

  if (parsed.projection === "stereographic") {
    angularDistanceDeg = normalizeZero(radToDeg(2 * Math.atan(r)));
    if (
      parsed.clipMaxAngularRadiusDeg !== undefined &&
      angularDistanceDeg > parsed.clipMaxAngularRadiusDeg + BOUNDARY_TOL_DEG
    ) {
      return {
        ok: false,
        code: "outside_projection_domain",
        message: `Screen point lies at ${angularDistanceDeg.toFixed(6)} deg from center, outside clipMaxAngularRadiusDeg (${parsed.clipMaxAngularRadiusDeg} deg).`,
      };
    }
    if (r > 1e150) {
      const invR = 1 / r;
      const denom = invR * invR + 1;
      pu = (2 * (uSky * invR) * invR) / denom;
      pv = (2 * (vSky * invR) * invR) / denom;
      c = (invR * invR - 1) / denom;
    } else {
      const r2 = r * r;
      const denom = 1 + r2;
      pu = (2 * uSky) / denom;
      pv = (2 * vSky) / denom;
      c = (1 - r2) / denom;
    }
  } else {
    const maxDeg =
      parsed.clipMaxAngularRadiusDeg !== undefined
        ? Math.min(90, parsed.clipMaxAngularRadiusDeg)
        : 90;
    if (r > 1 + ANTIPODE_EPS) {
      return {
        ok: false,
        code: "outside_projection_domain",
        message:
          "Screen point lies outside the orthographic unit hemisphere disk.",
      };
    }
    const rClamped = Math.min(r, 1);
    const scale = r > 1 ? 1 / r : 1;
    pu = uSky * scale;
    pv = vSky * scale;
    c = Math.sqrt(Math.max(0, 1 - rClamped * rClamped));
    angularDistanceDeg = normalizeZero(radToDeg(Math.atan2(rClamped, c)));
    if (angularDistanceDeg > maxDeg + BOUNDARY_TOL_DEG) {
      return {
        ok: false,
        code: "outside_projection_domain",
        message: `Screen point lies at ${angularDistanceDeg.toFixed(6)} deg from center, outside clipMaxAngularRadiusDeg (${maxDeg} deg).`,
      };
    }
  }

  const vec: Vec3 = [
    pu * parsed.right[0] + pv * parsed.up[0] + c * parsed.forward[0],
    pu * parsed.right[1] + pv * parsed.up[1] + c * parsed.forward[1],
    pu * parsed.right[2] + pv * parsed.up[2] + c * parsed.forward[2],
  ];

  return {
    ok: true,
    point: enuToHorizontal(vec),
    angularDistanceDeg,
  };
}

/**
 * Project a horizontal (or spherical) sky point using stereographic projection.
 *
 * The antipode of `view.center` returns `{ visible: false, singular: true, x: null, y: null }`
 * without producing `Infinity` or `NaN`.
 */
export function projectStereographic(
  point: SkyViewCenter,
  view: SkyViewBaseConfig,
): ProjectedPointResult {
  const parsed = parseView(view, "stereographic");
  const resolved = resolveSkyPoint(point, "point");
  return projectEnuVector(horizontalToEnu(resolved), parsed);
}

/**
 * Project a horizontal (or spherical) sky point using orthographic projection.
 *
 * Points in the rear hemisphere (`angularDistanceDeg > 90`) return
 * `{ visible: false, singular: false, clipped: true, x: null, y: null }`.
 */
export function projectOrthographic(
  point: SkyViewCenter,
  view: SkyViewBaseConfig,
): ProjectedPointResult {
  const parsed = parseView(view, "orthographic");
  const resolved = resolveSkyPoint(point, "point");
  return projectEnuVector(horizontalToEnu(resolved), parsed);
}

/**
 * Project a horizontal (or spherical) sky point according to `view.projection`
 * (`"stereographic"` or `"orthographic"`).
 */
export function projectPoint(
  point: SkyViewCenter,
  view: SkyViewConfig,
): ProjectedPointResult {
  const parsed = parseView(view);
  const resolved = resolveSkyPoint(point, "point");
  return projectEnuVector(horizontalToEnu(resolved), parsed);
}

/**
 * Unproject a 2D screen point back to horizontal coordinates using
 * stereographic projection.
 */
export function unprojectStereographic(
  screenPoint: ScreenPoint,
  view: SkyViewBaseConfig,
): UnprojectPointResult {
  return unprojectInternal(screenPoint, view, "stereographic");
}

/**
 * Unproject a 2D screen point back to horizontal coordinates using
 * orthographic projection. Points outside the hemisphere disk return
 * `{ ok: false, code: "outside_projection_domain", message }`.
 */
export function unprojectOrthographic(
  screenPoint: ScreenPoint,
  view: SkyViewBaseConfig,
): UnprojectPointResult {
  return unprojectInternal(screenPoint, view, "orthographic");
}

/**
 * Unproject a 2D screen point back to horizontal coordinates according to
 * `view.projection`.
 */
export function unprojectPoint(
  screenPoint: ScreenPoint,
  view: SkyViewConfig,
): UnprojectPointResult {
  return unprojectInternal(screenPoint, view);
}

/**
 * Return `true` when `point` projects cleanly inside the visible field of view
 * of `view` (neither clipped nor singular).
 */
export function isInFieldOfView(
  point: SkyViewCenter,
  view: SkyViewConfig,
): boolean {
  return projectPoint(point, view).visible;
}

// ---------------------------------------------------------------------------
// Analytical spherical circle and great-circle clipping helpers
// ---------------------------------------------------------------------------

function mergeIntervals(intervals: Interval[]): Interval[] {
  if (intervals.length <= 1) {
    return intervals;
  }
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const merged: Interval[] = [];
  for (const current of sorted) {
    const prev = merged[merged.length - 1];
    if (prev !== undefined && current.start <= prev.end + 1e-12) {
      merged[merged.length - 1] = {
        start: prev.start,
        end: Math.max(prev.end, current.end),
      };
    } else {
      merged.push(current);
    }
  }
  return merged;
}

function intersectIntervalLists(a: Interval[], b: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const ia of a) {
    for (const ib of b) {
      const start = Math.max(ia.start, ib.start);
      const end = Math.min(ia.end, ib.end);
      if (end - start > 1e-12) {
        out.push({ start, end });
      }
    }
  }
  return mergeIntervals(out);
}

/**
 * Solve `A * cos(psi) + B * sin(psi) >= D` on `[domainStart, domainEnd]`.
 */
function solveTrigInequality(
  A: number,
  B: number,
  D: number,
  domainStart: number,
  domainEnd: number,
): Interval[] {
  const R = Math.hypot(A, B);
  if (R <= 1e-15) {
    return D <= 1e-12 ? [{ start: domainStart, end: domainEnd }] : [];
  }
  const q = D / R;
  if (q <= -1 + 1e-15) {
    return [{ start: domainStart, end: domainEnd }];
  }
  if (q >= 1 - 1e-15) {
    return [];
  }

  const delta = Math.acos(q);
  const phi = Math.atan2(B, A);

  const kMin = Math.floor((domainStart - (phi + delta)) / TWO_PI) - 1;
  const kMax = Math.ceil((domainEnd - (phi - delta)) / TWO_PI) + 1;

  const result: Interval[] = [];
  for (let k = kMin; k <= kMax; k++) {
    const lo = phi - delta + k * TWO_PI;
    const hi = phi + delta + k * TWO_PI;
    const start = Math.max(domainStart, lo);
    const end = Math.min(domainEnd, hi);
    if (end - start > 1e-12) {
      result.push({ start, end });
    }
  }
  return mergeIntervals(result);
}

function dotVec3Raw(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function sampleParametricCircle(
  centerVec: Vec3,
  axisA: Vec3,
  axisB: Vec3,
  psiStart: number,
  psiEnd: number,
  isClosedFullCircle: boolean,
  view: ParsedView,
  effectiveClipDeg: number,
  minAltitudeDeg: number | undefined,
  sampleStepDeg: number,
): ScreenPoint[][] {
  let intervals: Interval[] = [{ start: psiStart, end: psiEnd }];

  // Constraint 1: projection angular radius cone dot(p(psi), forward) >= cos(effectiveClipDeg)
  const cosMax = cosDeg(effectiveClipDeg);
  const fovIntervals = solveTrigInequality(
    dotVec3Raw(axisA, view.forward),
    dotVec3Raw(axisB, view.forward),
    cosMax - dotVec3Raw(centerVec, view.forward),
    psiStart,
    psiEnd,
  );
  intervals = intersectIntervalLists(intervals, fovIntervals);
  if (intervals.length === 0) {
    return [];
  }

  // Constraint 2: optional altitude lower bound p(psi).z >= sin(minAltitudeDeg)
  if (minAltitudeDeg !== undefined) {
    const sinMinAlt = sinDeg(minAltitudeDeg);
    const altIntervals = solveTrigInequality(
      axisA[2],
      axisB[2],
      sinMinAlt - centerVec[2],
      psiStart,
      psiEnd,
    );
    intervals = intersectIntervalLists(intervals, altIntervals);
    if (intervals.length === 0) {
      return [];
    }
  }

  // Stitch periodic wrap-around seam for full 2*pi circles so visible arcs are
  // never split arbitrarily at psi = 0 / 2*pi.
  if (isClosedFullCircle && intervals.length >= 2) {
    const first = intervals[0]!;
    const last = intervals[intervals.length - 1]!;
    if (
      Math.abs(first.start - psiStart) <= 1e-10 &&
      Math.abs(last.end - psiEnd) <= 1e-10
    ) {
      intervals = [
        ...intervals.slice(1, -1),
        { start: last.start, end: first.end + TWO_PI },
      ];
    }
  }

  const stepRad = sampleStepDeg * DEG_TO_RAD;
  const polylines: ScreenPoint[][] = [];

  for (const interval of intervals) {
    const span = interval.end - interval.start;
    const steps = Math.max(1, Math.ceil(span / stepRad));
    const line: ScreenPoint[] = [];

    for (let i = 0; i <= steps; i++) {
      const psi =
        i === steps
          ? interval.end
          : interval.start + (span * i) / steps;
      const cosP = Math.cos(psi);
      const sinP = Math.sin(psi);
      const p: Vec3 = [
        centerVec[0] + cosP * axisA[0] + sinP * axisB[0],
        centerVec[1] + cosP * axisA[1] + sinP * axisB[1],
        centerVec[2] + cosP * axisA[2] + sinP * axisB[2],
      ];
      const projected = projectEnuVector(p, view, effectiveClipDeg);
      if (projected.visible && projected.x !== null && projected.y !== null) {
        line.push({ x: projected.x, y: projected.y });
      }
    }

    if (line.length >= 2) {
      polylines.push(line);
    }
  }

  return polylines;
}

function resolveEffectiveClipDeg(
  parsed: ParsedView,
  optionClipDeg: number | undefined,
  fallbackDeg: number,
): number {
  if (optionClipDeg !== undefined) {
    assertFinite(optionClipDeg, "clipMaxAngularRadiusDeg");
    if (optionClipDeg <= 0 || optionClipDeg > 180) {
      throw new SkyGeometryError(
        "INVALID_OPTIONS",
        `Expected clipMaxAngularRadiusDeg to be within (0, 180], received ${optionClipDeg}.`,
        "clipMaxAngularRadiusDeg",
      );
    }
  }
  const requested =
    optionClipDeg ?? parsed.clipMaxAngularRadiusDeg ?? fallbackDeg;
  if (parsed.projection === "orthographic") {
    return Math.min(90, requested);
  }
  return Math.min(STEREO_MAX_CLIP_DEG, requested);
}

/**
 * Split and clip the great-circle segment between `startPoint` and `endPoint`
 * against the projection field of view (and optional horizon / minimum altitude
 * cutoff), returning zero or more smooth screen-space polylines.
 *
 * Lines never jump across the chart, never enter the orthographic rear
 * hemisphere, and never hit the stereographic antipode singularity.
 */
export function clipSphericalSegment(
  startPoint: SkyViewCenter,
  endPoint: SkyViewCenter,
  view: SkyViewConfig,
  options?: ClipSphericalSegmentOptions,
): ScreenPoint[][] {
  if (options !== undefined && (options === null || typeof options !== "object")) {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected options to be an object.",
      "options",
    );
  }
  const parsed = parseView(view);
  const startHoriz = resolveSkyPoint(startPoint, "startPoint");
  const endHoriz = resolveSkyPoint(endPoint, "endPoint");

  const sampleStepDeg = options?.sampleStepDeg ?? 2;
  assertPositiveFinite(sampleStepDeg, "sampleStepDeg");

  let minAltitudeDeg: number | undefined;
  if (options?.minAltitudeDeg !== undefined) {
    assertRange(options.minAltitudeDeg, -90, 90, "minAltitudeDeg");
    minAltitudeDeg = options.minAltitudeDeg;
  } else if (options?.clipToHorizon === true) {
    minAltitudeDeg = 0;
  }

  const effectiveClipDeg = resolveEffectiveClipDeg(
    parsed,
    options?.clipMaxAngularRadiusDeg,
    parsed.projection === "orthographic" ? 90 : STEREO_MAX_CLIP_DEG,
  );

  const a = horizontalToEnu(startHoriz);
  const b = horizontalToEnu(endHoriz);

  const dotAB = dotVec3Raw(a, b);
  const crossAB: Vec3 = [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const sinOmega = Math.hypot(crossAB[0], crossAB[1], crossAB[2]);
  const omega = Math.atan2(sinOmega, dotAB);

  // Coincident endpoints: return degenerate 2-point segment if visible.
  if (omega <= 1e-12) {
    if (minAltitudeDeg !== undefined && startHoriz.altitudeDeg < minAltitudeDeg - BOUNDARY_TOL_DEG) {
      return [];
    }
    const p = projectEnuVector(a, parsed, effectiveClipDeg);
    if (!p.visible || p.x === null || p.y === null) {
      return [];
    }
    return [[{ x: p.x, y: p.y }, { x: p.x, y: p.y }]];
  }

  // Exact antipodal endpoints do not define a unique great circle.
  if (Math.PI - omega <= 1e-11) {
    return [];
  }

  // Orthonormal tangent direction along the great circle from a toward b.
  const bx = b[0] - dotAB * a[0];
  const by = b[1] - dotAB * a[1];
  const bz = b[2] - dotAB * a[2];
  const bNorm = Math.hypot(bx, by, bz);
  const u2: Vec3 = [bx / bNorm, by / bNorm, bz / bNorm];

  return sampleParametricCircle(
    [0, 0, 0],
    a,
    u2,
    0,
    omega,
    false,
    parsed,
    effectiveClipDeg,
    minAltitudeDeg,
    sampleStepDeg,
  );
}

/**
 * Generate clipped screen-space polylines tracing the local horizon
 * (`altitudeDeg = 0` by default) or any constant-altitude small circle.
 */
export function generateHorizonPolyline(
  view: SkyViewConfig,
  options?: HorizonPolylineOptions,
): ScreenPoint[][] {
  if (options !== undefined && (options === null || typeof options !== "object")) {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected options to be an object.",
      "options",
    );
  }
  const parsed = parseView(view);
  const altitudeDeg = options?.altitudeDeg ?? 0;
  assertRange(altitudeDeg, -90, 90, "altitudeDeg");
  if (Math.abs(altitudeDeg) >= 90 - POLE_TOLERANCE_DEG) {
    return [];
  }

  const sampleStepDeg = options?.sampleStepDeg ?? 2;
  assertPositiveFinite(sampleStepDeg, "sampleStepDeg");
  const effectiveClipDeg = resolveEffectiveClipDeg(
    parsed,
    options?.clipMaxAngularRadiusDeg,
    90,
  );

  const cosAlt = cosDeg(altitudeDeg);
  const sinAlt = sinDeg(altitudeDeg);
  return sampleParametricCircle(
    [0, 0, sinAlt],
    [0, cosAlt, 0],
    [cosAlt, 0, 0],
    0,
    TWO_PI,
    true,
    parsed,
    effectiveClipDeg,
    undefined,
    sampleStepDeg,
  );
}

/**
 * Generate clipped altitude rings and azimuth meridians for a horizontal
 * (Alt-Az) sky graticule.
 */
export function generateAltitudeAzimuthGrid(
  view: SkyViewConfig,
  options?: AltitudeAzimuthGridOptions,
): AltitudeAzimuthGrid {
  if (options !== undefined && (options === null || typeof options !== "object")) {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected options to be an object.",
      "options",
    );
  }
  const parsed = parseView(view);

  const altitudeStepDeg = options?.altitudeStepDeg ?? 15;
  const azimuthStepDeg = options?.azimuthStepDeg ?? 30;
  const minAltitudeDeg = options?.minAltitudeDeg ?? 0;
  const maxAltitudeDeg = options?.maxAltitudeDeg ?? 90;
  const sampleStepDeg = options?.sampleStepDeg ?? 2;
  const clipToHorizon = options?.clipToHorizon ?? false;

  assertRange(altitudeStepDeg, 1e-6, 90, "altitudeStepDeg");
  assertRange(azimuthStepDeg, 1e-6, 180, "azimuthStepDeg");
  assertRange(minAltitudeDeg, -90, 90, "minAltitudeDeg");
  assertRange(maxAltitudeDeg, -90, 90, "maxAltitudeDeg");
  if (minAltitudeDeg > maxAltitudeDeg) {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      `Expected minAltitudeDeg (${minAltitudeDeg}) <= maxAltitudeDeg (${maxAltitudeDeg}).`,
      "minAltitudeDeg",
    );
  }
  assertPositiveFinite(sampleStepDeg, "sampleStepDeg");

  const effectiveClipDeg = resolveEffectiveClipDeg(
    parsed,
    options?.clipMaxAngularRadiusDeg,
    90,
  );
  const minAltClip = clipToHorizon ? 0 : undefined;

  const altitudeLines: GraticuleLine[] = [];
  const firstAltIndex = Math.ceil((minAltitudeDeg - 1e-12) / altitudeStepDeg);
  const lastAltIndex = Math.floor((maxAltitudeDeg + 1e-12) / altitudeStepDeg);

  for (let i = firstAltIndex; i <= lastAltIndex; i++) {
    const altDeg = normalizeZero(i * altitudeStepDeg);
    if (Math.abs(altDeg) >= 90 - POLE_TOLERANCE_DEG) {
      continue;
    }
    if (minAltClip !== undefined && altDeg < minAltClip - BOUNDARY_TOL_DEG) {
      continue;
    }
    const cosAlt = cosDeg(altDeg);
    const sinAlt = sinDeg(altDeg);
    const polylines = sampleParametricCircle(
      [0, 0, sinAlt],
      [0, cosAlt, 0],
      [cosAlt, 0, 0],
      0,
      TWO_PI,
      true,
      parsed,
      effectiveClipDeg,
      minAltClip,
      sampleStepDeg,
    );
    if (polylines.length > 0) {
      altitudeLines.push({ kind: "altitude", valueDeg: altDeg, polylines });
    }
  }

  const azimuthLines: GraticuleLine[] = [];
  const psiStart = minAltitudeDeg * DEG_TO_RAD;
  const psiEnd = maxAltitudeDeg * DEG_TO_RAD;

  if (psiEnd - psiStart > 1e-12) {
    for (let i = 0; i * azimuthStepDeg < 360 - 1e-9; i++) {
      const azDeg = normalizeZero(i * azimuthStepDeg);
      const axisA: Vec3 = [sinDeg(azDeg), cosDeg(azDeg), 0];
      const axisB: Vec3 = [0, 0, 1];
      const polylines = sampleParametricCircle(
        [0, 0, 0],
        axisA,
        axisB,
        psiStart,
        psiEnd,
        false,
        parsed,
        effectiveClipDeg,
        minAltClip,
        sampleStepDeg,
      );
      if (polylines.length > 0) {
        azimuthLines.push({ kind: "azimuth", valueDeg: azDeg, polylines });
      }
    }
  }

  return { altitudeLines, azimuthLines };
}

/**
 * Generate clipped right-ascension meridians and declination circles for an
 * equatorial (RA/Dec) sky graticule oriented for the given observer site and
 * Local Sidereal Time.
 */
export function generateEquatorialGrid(
  view: SkyViewConfig,
  observer: EquatorialGridObserver,
  options?: EquatorialGridOptions,
): EquatorialGrid {
  if (observer === null || typeof observer !== "object") {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected observer configuration object.",
      "observer",
    );
  }
  if (options !== undefined && (options === null || typeof options !== "object")) {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected options to be an object.",
      "options",
    );
  }

  const parsed = parseView(view);
  assertRange(observer.latitudeDeg, -90, 90, "observer.latitudeDeg");
  if (observer.longitudeDeg !== undefined) {
    assertRange(observer.longitudeDeg, -180, 180, "observer.longitudeDeg");
  }
  assertFinite(observer.localSiderealTimeDeg, "observer.localSiderealTimeDeg");

  const raStepDeg = options?.raStepDeg ?? 15;
  const decStepDeg = options?.decStepDeg ?? 15;
  const minDecDeg = options?.minDecDeg ?? -90;
  const maxDecDeg = options?.maxDecDeg ?? 90;
  const sampleStepDeg = options?.sampleStepDeg ?? 2;
  const clipToHorizon = options?.clipToHorizon ?? false;

  assertRange(raStepDeg, 1e-6, 180, "raStepDeg");
  assertRange(decStepDeg, 1e-6, 90, "decStepDeg");
  assertRange(minDecDeg, -90, 90, "minDecDeg");
  assertRange(maxDecDeg, -90, 90, "maxDecDeg");
  if (minDecDeg > maxDecDeg) {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      `Expected minDecDeg (${minDecDeg}) <= maxDecDeg (${maxDecDeg}).`,
      "minDecDeg",
    );
  }
  assertPositiveFinite(sampleStepDeg, "sampleStepDeg");

  const effectiveClipDeg = resolveEffectiveClipDeg(
    parsed,
    options?.clipMaxAngularRadiusDeg,
    90,
  );
  const minAltClip = clipToHorizon ? 0 : undefined;

  const eqToEnu = equatorialToEnuMatrix(
    observer.latitudeDeg,
    observer.localSiderealTimeDeg,
  );
  const axisXEnu = multiplyMat3Vec3(eqToEnu, [1, 0, 0]);
  const axisYEnu = multiplyMat3Vec3(eqToEnu, [0, 1, 0]);
  const axisZEnu = multiplyMat3Vec3(eqToEnu, [0, 0, 1]);

  const decLines: GraticuleLine[] = [];
  const firstDecIndex = Math.ceil((minDecDeg - 1e-12) / decStepDeg);
  const lastDecIndex = Math.floor((maxDecDeg + 1e-12) / decStepDeg);

  for (let i = firstDecIndex; i <= lastDecIndex; i++) {
    const decDeg = normalizeZero(i * decStepDeg);
    if (Math.abs(decDeg) >= 90 - POLE_TOLERANCE_DEG) {
      continue;
    }
    const cosDec = cosDeg(decDeg);
    const sinDec = sinDeg(decDeg);
    const centerVec: Vec3 = [
      axisZEnu[0] * sinDec,
      axisZEnu[1] * sinDec,
      axisZEnu[2] * sinDec,
    ];
    const axisA: Vec3 = [
      axisXEnu[0] * cosDec,
      axisXEnu[1] * cosDec,
      axisXEnu[2] * cosDec,
    ];
    const axisB: Vec3 = [
      axisYEnu[0] * cosDec,
      axisYEnu[1] * cosDec,
      axisYEnu[2] * cosDec,
    ];
    const polylines = sampleParametricCircle(
      centerVec,
      axisA,
      axisB,
      0,
      TWO_PI,
      true,
      parsed,
      effectiveClipDeg,
      minAltClip,
      sampleStepDeg,
    );
    if (polylines.length > 0) {
      decLines.push({ kind: "dec", valueDeg: decDeg, polylines });
    }
  }

  const raLines: GraticuleLine[] = [];
  const psiStart = minDecDeg * DEG_TO_RAD;
  const psiEnd = maxDecDeg * DEG_TO_RAD;

  if (psiEnd - psiStart > 1e-12) {
    for (let i = 0; i * raStepDeg < 360 - 1e-9; i++) {
      const raDeg = normalizeZero(i * raStepDeg);
      const cosRa = cosDeg(raDeg);
      const sinRa = sinDeg(raDeg);
      const axisA: Vec3 = [
        axisXEnu[0] * cosRa + axisYEnu[0] * sinRa,
        axisXEnu[1] * cosRa + axisYEnu[1] * sinRa,
        axisXEnu[2] * cosRa + axisYEnu[2] * sinRa,
      ];
      const polylines = sampleParametricCircle(
        [0, 0, 0],
        axisA,
        axisZEnu,
        psiStart,
        psiEnd,
        false,
        parsed,
        effectiveClipDeg,
        minAltClip,
        sampleStepDeg,
      );
      if (polylines.length > 0) {
        raLines.push({ kind: "ra", valueDeg: raDeg, polylines });
      }
    }
  }

  return { raLines, decLines };
}

function compareCandidateIds(
  a: string | number | undefined,
  b: string | number | undefined,
): number {
  if (a === undefined || b === undefined) {
    return 0;
  }
  if (typeof a === "number" && typeof b === "number") {
    return a < b ? -1 : a > b ? 1 : 0;
  }
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

/**
 * Find the nearest visible projected item within `maxRadiusPx` of `cursor`.
 *
 * Skips items with `visible === false`, `x === null`, `y === null`, or
 * non-finite coordinates. Ties at equal distance are broken deterministically
 * by ascending `id` (when both items define `id`), then by ascending array
 * index.
 */
export function pickNearestProjectedPoint<T extends ProjectedPickCandidate>(
  cursor: ScreenPoint,
  items: readonly T[],
  maxRadiusPx: number,
): PickNearestResult<T> | null {
  if (cursor === null || typeof cursor !== "object") {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected cursor to be a ScreenPoint object.",
      "cursor",
    );
  }
  assertFinite(cursor.x, "cursor.x");
  assertFinite(cursor.y, "cursor.y");
  assertNonNegativeFinite(maxRadiusPx, "maxRadiusPx");
  if (!Array.isArray(items)) {
    throw new SkyGeometryError(
      "INVALID_OPTIONS",
      "Expected items to be an array.",
      "items",
    );
  }

  let bestItem: T | null = null;
  let bestIndex = -1;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item === undefined || item === null || item.visible === false) {
      continue;
    }
    if (
      item.x === null ||
      item.y === null ||
      !isFiniteNumber(item.x) ||
      !isFiniteNumber(item.y)
    ) {
      continue;
    }

    const distance = Math.hypot(item.x - cursor.x, item.y - cursor.y);
    if (distance > maxRadiusPx) {
      continue;
    }

    if (
      bestItem === null ||
      distance < bestDistance ||
      (distance === bestDistance &&
        compareCandidateIds(item.id, bestItem.id) < 0)
    ) {
      bestItem = item;
      bestIndex = i;
      bestDistance = distance;
    }
  }

  if (bestItem === null) {
    return null;
  }

  return {
    item: bestItem,
    index: bestIndex,
    distancePx: normalizeZero(bestDistance),
  };
}
