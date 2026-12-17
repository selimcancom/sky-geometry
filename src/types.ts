/**
 * 3D Cartesian vector `[x, y, z]`.
 */
export type Vec3 = readonly [number, number, number];

/**
 * Row-major 3x3 matrix stored as a 9-element tuple:
 * `[m00, m01, m02, m10, m11, m12, m20, m21, m22]`.
 */
export type Mat3 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/**
 * General spherical coordinates with longitude and latitude in degrees.
 * At exact poles (`|latDeg| >= 90 - 1e-11`), `lonDeg` may be `null`.
 */
export interface SphericalPoint {
  readonly lonDeg: number | null;
  readonly latDeg: number;
}

/**
 * Input for `sphericalToCartesian` with optional radial length (default `1`).
 */
export interface SphericalCartesianInput extends SphericalPoint {
  readonly radius?: number;
}

/**
 * Output of `cartesianToSpherical`.
 * `lonDeg` is `null` when `hypot(x, y) === 0` (exact pole).
 */
export interface CartesianToSphericalResult {
  readonly lonDeg: number | null;
  readonly latDeg: number;
  readonly radius: number;
}

/**
 * Equatorial coordinates with right ascension and declination in degrees.
 * Right ascension is explicitly in degrees (`[0, 360)`), not hours.
 */
export interface EquatorialCoordinates {
  readonly raDeg: number;
  readonly decDeg: number;
}

/**
 * Equatorial coordinates where `raDeg` may be `null` at the celestial poles
 * (`|decDeg| >= 90 - 1e-11`).
 */
export interface NullableEquatorialCoordinates {
  readonly raDeg: number | null;
  readonly decDeg: number;
}

/**
 * Ecliptic coordinates with ecliptic longitude and latitude in degrees.
 * At the ecliptic poles (`|latDeg| >= 90 - 1e-11`), `lonDeg` is `null`.
 */
export interface EclipticCoordinates {
  readonly lonDeg: number | null;
  readonly latDeg: number;
}

/**
 * Horizontal coordinates where azimuth is measured clockwise from true North
 * (`0` North, `90` East, `180` South, `270` West) in `[0, 360)` and altitude
 * is measured from the horizon in `[-90, 90]`.
 * At zenith or nadir (`|altitudeDeg| >= 90 - 1e-11`), `azimuthDeg` may be `null`.
 */
export interface HorizontalPoint {
  readonly azimuthDeg: number | null;
  readonly altitudeDeg: number;
}

/**
 * Any angular sky coordinate representation accepted by `angularSeparationDeg`.
 */
export type AngularPosition =
  | SphericalPoint
  | NullableEquatorialCoordinates
  | HorizontalPoint;

/**
 * Atmospheric refraction model selector.
 * - `"none"`: zero atmospheric refraction.
 * - `"saemundsson"`: Saemundsson (1986) formula from true altitude to apparent altitude.
 * - `"bennett"`: Bennett (1982) formula from apparent altitude to true altitude.
 */
export type RefractionModel = "none" | "saemundsson" | "bennett";

/**
 * Atmospheric pressure and temperature parameters for refraction calculations.
 */
export interface AtmosphericConditions {
  /** Atmospheric pressure in hectopascals (hPa / millibars). Default `1010`. Range `[0, 2000]`. */
  readonly pressureHpa?: number;
  /** Ambient air temperature in degrees Celsius. Default `10`. Range `[-100, 100]`. */
  readonly temperatureC?: number;
}

/**
 * Explicit refraction configuration combining model selection and atmospheric conditions.
 */
export interface RefractionConfig extends AtmosphericConditions {
  readonly model: RefractionModel;
}

/**
 * Refraction option accepted by coordinate transformation and altitude conversion functions.
 */
export type RefractionOption = RefractionModel | RefractionConfig;

/**
 * Observer site and local sidereal time parameters for equatorial-to-horizontal conversion.
 */
export interface EquatorialToHorizontalObserver {
  /** Observer geographic latitude in degrees, North positive, in `[-90, 90]`. */
  readonly latitudeDeg: number;
  /** Optional observer geographic longitude in degrees, East positive, in `[-180, 180]`. */
  readonly longitudeDeg?: number;
  /** Local Sidereal Time in degrees (use `localSiderealTimeDeg(gmstDeg, longitudeDeg)`). */
  readonly localSiderealTimeDeg: number;
  /** Refraction model applied to compute `refractionDeg` and `apparentAltitudeDeg`. Default `{ model: "saemundsson", pressureHpa: 1010, temperatureC: 10 }`. */
  readonly refraction?: RefractionOption;
}

/**
 * Output of `equatorialToHorizontal`.
 */
export interface HorizontalCoordinatesResult {
  /** Geometric (airless) altitude in degrees in `[-90, 90]`. */
  readonly altitudeDeg: number;
  /** Refracted (apparent) altitude in degrees in `[-90, 90]`. */
  readonly apparentAltitudeDeg: number;
  /** Atmospheric refraction shift (`apparentAltitudeDeg - altitudeDeg`) in degrees. */
  readonly refractionDeg: number;
  /** Azimuth clockwise from true North in `[0, 360)`, or `null` at zenith/nadir (`|altitudeDeg| >= 90 - 1e-11`). */
  readonly azimuthDeg: number | null;
  /** Local hour angle `normalizeSignedDegrees(LST - RA)` in `[-180, 180)`, or `null` if input `raDeg` is `null`. */
  readonly hourAngleDeg: number | null;
  /** Parallactic angle in `[-180, 180)`, or `null` at zenith, nadir, or celestial poles. */
  readonly parallacticAngleDeg: number | null;
}

/**
 * Narrowed output of `equatorialToHorizontal` when numeric `raDeg` is provided.
 */
export interface DefiniteHorizontalCoordinatesResult
  extends HorizontalCoordinatesResult {
  readonly hourAngleDeg: number;
}

/**
 * Observer site and options for horizontal-to-equatorial conversion.
 */
export interface HorizontalToEquatorialObserver {
  /** Observer geographic latitude in degrees, North positive, in `[-90, 90]`. */
  readonly latitudeDeg: number;
  /** Optional observer geographic longitude in degrees, East positive, in `[-180, 180]`. */
  readonly longitudeDeg?: number;
  /** Local Sidereal Time in degrees. */
  readonly localSiderealTimeDeg: number;
  /** Set `true` when input `altitudeDeg` is apparent (refracted) rather than geometric. Default `false`. */
  readonly apparentAltitude?: boolean;
  /** Refraction model used when `apparentAltitude` is `true`. Default `{ model: "saemundsson", pressureHpa: 1010, temperatureC: 10 }`. */
  readonly refraction?: RefractionOption;
}

/**
 * Output of `horizontalToEquatorial`.
 */
export interface HorizontalToEquatorialResult {
  /** Right ascension in degrees in `[0, 360)`, or `null` at celestial poles (`|decDeg| >= 90 - 1e-11`). */
  readonly raDeg: number | null;
  /** Declination in degrees in `[-90, 90]`. */
  readonly decDeg: number;
  /** Local hour angle in `[-180, 180)`, or `null` at celestial poles. */
  readonly hourAngleDeg: number | null;
  /** Geometric (airless) altitude in degrees used for the inverse transform. */
  readonly trueAltitudeDeg: number;
}

/**
 * Supported sky map projection types.
 */
export type ProjectionKind = "stereographic" | "orthographic";

/**
 * Projection center accepted in horizontal (`azimuthDeg`, `altitudeDeg`) or
 * spherical (`lonDeg`, `latDeg`) coordinates.
 */
export type SkyViewCenter = HorizontalPoint | SphericalPoint;

/**
 * Configuration shared by projection functions.
 */
export interface SkyViewBaseConfig {
  readonly projection?: ProjectionKind;
  /** Center of the sky map view. For zenith-centered North-up charts, use `{ azimuthDeg: 180, altitudeDeg: 90 }` or `{ azimuthDeg: null, altitudeDeg: 90 }`. */
  readonly center: SkyViewCenter;
  /** Horizontal pixel coordinate of the projection center. */
  readonly centerX: number;
  /** Vertical pixel coordinate of the projection center. */
  readonly centerY: number;
  /** Scale radius in pixels corresponding to 90 degrees angular distance from center. Must be > 0. */
  readonly radiusPx: number;
  /** Clockwise screen-plane rotation in degrees. Default `0`. */
  readonly rotationDeg?: number;
  /**
   * Horizontal orientation flag. Default `true` for interior sky-dome view
   * (looking up from Earth: North at top places East on the left and West on
   * the right). Set `false` for exterior globe or top-down compass orientation
   * (North at top places East on the right and West on the left).
   */
  readonly mirrorX?: boolean;
  /**
   * Optional maximum angular radius in degrees from `center` before clipping.
   * Must be in `(0, 180]`. For orthographic projection, the geometric horizon
   * limit of `90` degrees always applies.
   */
  readonly clipMaxAngularRadiusDeg?: number;
}

/**
 * Complete sky map view configuration with explicit `projection`.
 */
export interface SkyViewConfig extends SkyViewBaseConfig {
  readonly projection: ProjectionKind;
}

/**
 * 2D screen-space point in pixels (`+x` right, `+y` down).
 */
export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * Result of projecting a sky point to 2D screen coordinates.
 */
export interface ProjectedPointResult {
  /** `true` when the point is inside the projection domain and unclipped. */
  readonly visible: boolean;
  /** `true` when the point lies on a projection singularity (stereographic antipode). */
  readonly singular: boolean;
  /** `true` when the point is outside the visible hemisphere or `clipMaxAngularRadiusDeg`. */
  readonly clipped: boolean;
  /** Projected screen X coordinate in pixels, or `null` when not visible. */
  readonly x: number | null;
  /** Projected screen Y coordinate in pixels, or `null` when not visible. */
  readonly y: number | null;
  /** Great-circle angular distance from `view.center` in degrees (`[0, 180]`). */
  readonly angularDistanceDeg: number;
}

/**
 * Error code returned by `unprojectPoint`, `unprojectStereographic`, and `unprojectOrthographic`.
 */
export type UnprojectErrorCode = "outside_projection_domain" | "invalid_input";

/**
 * Discriminated union result of inverse projection from screen pixels to horizontal sky coordinates.
 */
export type UnprojectPointResult =
  | {
      readonly ok: true;
      readonly point: HorizontalPoint;
      readonly angularDistanceDeg: number;
    }
  | {
      readonly ok: false;
      readonly code: UnprojectErrorCode;
      readonly message: string;
    };

/**
 * Options for `clipSphericalSegment`.
 */
export interface ClipSphericalSegmentOptions {
  /** Maximum angular spacing between consecutive sampled points along the curved arc in degrees. Default `2`. */
  readonly sampleStepDeg?: number;
  /** When `true`, also clip segments to `altitudeDeg >= 0` (local horizon). Default `false`. */
  readonly clipToHorizon?: boolean;
  /** Optional minimum altitude cutoff in degrees in `[-90, 90]`. Overrides `clipToHorizon` when specified. */
  readonly minAltitudeDeg?: number;
  /** Optional angular clipping radius in degrees overriding `view.clipMaxAngularRadiusDeg`. */
  readonly clipMaxAngularRadiusDeg?: number;
}

/**
 * Options for `generateHorizonPolyline`.
 */
export interface HorizonPolylineOptions {
  /** Altitude of the horizontal circle in degrees. Default `0` (mathematical horizon). */
  readonly altitudeDeg?: number;
  /** Angular sampling interval around the circle in degrees. Default `2`. */
  readonly sampleStepDeg?: number;
  /** Optional angular clipping radius in degrees. Defaults to `view.clipMaxAngularRadiusDeg ?? 90`. */
  readonly clipMaxAngularRadiusDeg?: number;
}

/**
 * A single coordinate grid curve with its value and zero or more clipped screen polylines.
 */
export interface GraticuleLine {
  readonly kind: "altitude" | "azimuth" | "ra" | "dec";
  readonly valueDeg: number;
  readonly polylines: ReadonlyArray<ReadonlyArray<ScreenPoint>>;
}

/**
 * Options for `generateAltitudeAzimuthGrid`.
 */
export interface AltitudeAzimuthGridOptions {
  /** Spacing between altitude rings in degrees. Default `15`. */
  readonly altitudeStepDeg?: number;
  /** Spacing between azimuth meridians in degrees. Default `30`. */
  readonly azimuthStepDeg?: number;
  /** Minimum altitude for grid lines in degrees. Default `0`. */
  readonly minAltitudeDeg?: number;
  /** Maximum altitude for azimuth meridians in degrees. Default `90`. */
  readonly maxAltitudeDeg?: number;
  /** Angular sampling step along curves in degrees. Default `2`. */
  readonly sampleStepDeg?: number;
  /** When `true`, clips all curves to `altitudeDeg >= 0`. Default `false`. */
  readonly clipToHorizon?: boolean;
  /** Optional angular clipping radius in degrees. Defaults to `view.clipMaxAngularRadiusDeg ?? 90`. */
  readonly clipMaxAngularRadiusDeg?: number;
}

/**
 * Output of `generateAltitudeAzimuthGrid`.
 */
export interface AltitudeAzimuthGrid {
  readonly altitudeLines: ReadonlyArray<GraticuleLine>;
  readonly azimuthLines: ReadonlyArray<GraticuleLine>;
}

/**
 * Observer parameters required for `generateEquatorialGrid`.
 */
export interface EquatorialGridObserver {
  /** Observer geographic latitude in degrees in `[-90, 90]`. */
  readonly latitudeDeg: number;
  /** Optional observer geographic longitude in degrees in `[-180, 180]`. */
  readonly longitudeDeg?: number;
  /** Local Sidereal Time in degrees. */
  readonly localSiderealTimeDeg: number;
}

/**
 * Options for `generateEquatorialGrid`.
 */
export interface EquatorialGridOptions {
  /** Spacing between right-ascension meridians in degrees. Default `15` (1 hour). */
  readonly raStepDeg?: number;
  /** Spacing between declination circles in degrees. Default `15`. */
  readonly decStepDeg?: number;
  /** Minimum declination for RA meridians and Dec circles in degrees. Default `-90`. */
  readonly minDecDeg?: number;
  /** Maximum declination for RA meridians and Dec circles in degrees. Default `90`. */
  readonly maxDecDeg?: number;
  /** Angular sampling step along curves in degrees. Default `2`. */
  readonly sampleStepDeg?: number;
  /** When `true`, clips all curves to `altitudeDeg >= 0`. Default `false`. */
  readonly clipToHorizon?: boolean;
  /** Optional angular clipping radius in degrees. Defaults to `view.clipMaxAngularRadiusDeg ?? 90`. */
  readonly clipMaxAngularRadiusDeg?: number;
}

/**
 * Output of `generateEquatorialGrid`.
 */
export interface EquatorialGrid {
  readonly raLines: ReadonlyArray<GraticuleLine>;
  readonly decLines: ReadonlyArray<GraticuleLine>;
}

/**
 * Screen-space item shape accepted by `pickNearestProjectedPoint`.
 */
export interface ProjectedPickCandidate {
  readonly x: number | null;
  readonly y: number | null;
  readonly visible?: boolean;
  readonly id?: string | number;
}

/**
 * Result of `pickNearestProjectedPoint`.
 */
export interface PickNearestResult<T extends ProjectedPickCandidate> {
  readonly item: T;
  readonly index: number;
  readonly distancePx: number;
}
