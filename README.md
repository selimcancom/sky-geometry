# @selimcan/sky-geometry

Pure TypeScript astronomical coordinate transforms, atmospheric refraction models, and stereographic/orthographic sky map projections with zero runtime dependencies.

The library converts between equatorial, ecliptic, and horizontal frames, evaluates IAU 2000/2006 Earth rotation and sidereal time, projects and unprojects sky coordinates into 2D screen space, clips great-circle segments and coordinate graticules analytically at the projection or horizon boundary, and picks the nearest projected object deterministically. It bundles no star catalog and touches no DOM, Canvas, filesystem, system clock, or network APIs.

## Install

```bash
npm install @selimcan/sky-geometry
```

```bash
pnpm add @selimcan/sky-geometry
```

## Quick Start (Offline, Deterministic)

This example computes the apparent horizontal position and zenith-centered stereographic screen coordinates of Rigel (beta Orionis) from Greenwich Observatory on 2025-01-25 18:00:00 UT1 (`JD 2460701.25`), then unprojects the screen point back to horizontal coordinates.

```ts
import {
  equatorialToHorizontal,
  gmstIau2006Deg,
  hoursToDegrees,
  localSiderealTimeDeg,
  projectPoint,
  unprojectPoint,
  type SkyViewConfig,
} from "@selimcan/sky-geometry";

// Fixed epoch: 2025-01-25T18:00:00 UT1 (Delta T = 69.184 s)
const jdUt1 = 2460701.25;
const jdTt = jdUt1 + 69.184 / 86400;

// Observer at Greenwich Observatory (East longitude positive)
const latitudeDeg = 51.4769;
const longitudeDeg = 0;

const gmstDeg = gmstIau2006Deg(jdUt1, jdTt);
const lstDeg = localSiderealTimeDeg(gmstDeg, longitudeDeg);

// Rigel (beta Orionis), J2000 equatorial coordinates
const rigel = {
  raDeg: hoursToDegrees(5 + 14 / 60 + 32.272 / 3600),
  decDeg: -(8 + 12 / 60 + 5.9 / 3600),
};

const horiz = equatorialToHorizontal(rigel, {
  latitudeDeg,
  longitudeDeg,
  localSiderealTimeDeg: lstDeg,
  refraction: { model: "saemundsson", pressureHpa: 1010, temperatureC: 10 },
});

// Zenith-centered North-up sky-dome chart (East on left, West on right)
const view: SkyViewConfig = {
  projection: "stereographic",
  center: { azimuthDeg: 180, altitudeDeg: 90 },
  centerX: 400,
  centerY: 400,
  radiusPx: 360,
  clipMaxAngularRadiusDeg: 90,
};

const screen = projectPoint(
  { azimuthDeg: horiz.azimuthDeg, altitudeDeg: horiz.apparentAltitudeDeg },
  view,
);

const roundTrip =
  screen.visible && screen.x !== null && screen.y !== null
    ? unprojectPoint({ x: screen.x, y: screen.y }, view)
    : null;

console.log(
  JSON.stringify(
    {
      gmstDeg: Number(gmstDeg.toFixed(4)),
      azimuthDeg: Number(horiz.azimuthDeg!.toFixed(4)),
      altitudeDeg: Number(horiz.altitudeDeg.toFixed(4)),
      apparentAltitudeDeg: Number(horiz.apparentAltitudeDeg.toFixed(4)),
      refractionDeg: Number(horiz.refractionDeg.toFixed(4)),
      x: Number(screen.x!.toFixed(2)),
      y: Number(screen.y!.toFixed(2)),
      roundTripAzimuthDeg:
        roundTrip && roundTrip.ok
          ? Number(roundTrip.point.azimuthDeg!.toFixed(4))
          : null,
      roundTripAltitudeDeg:
        roundTrip && roundTrip.ok
          ? Number(roundTrip.point.altitudeDeg.toFixed(4))
          : null,
    },
    null,
    2,
  ),
);
```

Expected output:

```json
{
  "gmstDeg": 35.2943,
  "azimuthDeg": 133.8264,
  "altitudeDeg": 19.6782,
  "apparentAltitudeDeg": 19.7247,
  "refractionDeg": 0.0465,
  "x": 217.21,
  "y": 575.45,
  "roundTripAzimuthDeg": 133.8264,
  "roundTripAltitudeDeg": 19.7247
}
```

## Advanced Usage: Pure-String SVG Sky Map and Hit-Testing

Because the library outputs plain numeric coordinates and clipped polylines, you can render charts as SVG strings on a server or Cloudflare Worker with zero DOM dependencies, and pick the nearest star to a pointer position with `pickNearestProjectedPoint`.

```ts
import {
  clipSphericalSegment,
  equatorialToHorizontal,
  generateEquatorialGrid,
  generateHorizonPolyline,
  pickNearestProjectedPoint,
  projectPoint,
  type SkyViewConfig,
} from "@selimcan/sky-geometry";

const view: SkyViewConfig = {
  projection: "stereographic",
  center: { azimuthDeg: 180, altitudeDeg: 90 },
  centerX: 250,
  centerY: 250,
  radiusPx: 220,
  mirrorX: true,
  clipMaxAngularRadiusDeg: 90,
};

const observer = {
  latitudeDeg: 41.0082,
  longitudeDeg: 28.9784,
  localSiderealTimeDeg: 90,
};

// Caller supplies catalog entries (no star catalog is bundled)
const stars = [
  { id: "betelgeuse", raDeg: 88.7929, decDeg: 7.4071 },
  { id: "rigel", raDeg: 78.6345, decDeg: -8.2016 },
  { id: "bellatrix", raDeg: 81.2828, decDeg: 6.3497 },
  { id: "saiph", raDeg: 86.9391, decDeg: -9.6696 },
];

const projected = stars.map((star) => {
  const horiz = equatorialToHorizontal(star, observer);
  const pos = projectPoint(
    { azimuthDeg: horiz.azimuthDeg, altitudeDeg: horiz.apparentAltitudeDeg },
    view,
  );
  return { id: star.id, horiz, ...pos };
});

const horizonPaths = generateHorizonPolyline(view, { sampleStepDeg: 5 });
const eqGrid = generateEquatorialGrid(view, observer, {
  raStepDeg: 30,
  decStepDeg: 30,
  clipToHorizon: true,
});
const figureLine = clipSphericalSegment(
  {
    azimuthDeg: projected[0]!.horiz.azimuthDeg,
    altitudeDeg: projected[0]!.horiz.apparentAltitudeDeg,
  },
  {
    azimuthDeg: projected[1]!.horiz.azimuthDeg,
    altitudeDeg: projected[1]!.horiz.apparentAltitudeDeg,
  },
  view,
  { clipToHorizon: true },
);

const toPath = (pts: ReadonlyArray<{ readonly x: number; readonly y: number }>) =>
  pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");

const svg = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500">`,
  `<rect width="500" height="500" fill="#0f172a"/>`,
  ...[...eqGrid.raLines, ...eqGrid.decLines]
    .flatMap((line) => line.polylines)
    .map((poly) => `<path d="${toPath(poly)}" fill="none" stroke="#334155" stroke-width="0.6"/>`),
  ...horizonPaths.map(
    (poly) => `<path d="${toPath(poly)}" fill="none" stroke="#94a3b8" stroke-width="1.2"/>`,
  ),
  ...figureLine.map(
    (poly) => `<path d="${toPath(poly)}" fill="none" stroke="#38bdf8" stroke-width="1"/>`,
  ),
  ...projected
    .filter((s) => s.visible && s.x !== null && s.y !== null)
    .map((s) => `<circle data-id="${s.id}" cx="${s.x!.toFixed(2)}" cy="${s.y!.toFixed(2)}" r="3" fill="#f8fafc"/>`),
  `</svg>`,
].join("\n");

// Deterministic screen-space hit-testing
const hit = pickNearestProjectedPoint(
  { x: projected[0]!.x! + 2, y: projected[0]!.y! - 1 },
  projected,
  15,
);
// hit.item.id === "betelgeuse"
```

## Real Edge Cases and Conventions

### Singularities and Non-Occurrences Return Structured Results

Expected geometric singularities never throw exceptions, never return `NaN` or `Infinity`, and never substitute `0` for an undefined angle:

```ts
import {
  equatorialToHorizontal,
  projectOrthographic,
  projectStereographic,
  signedDeltaDegrees,
  unprojectOrthographic,
  type SkyViewConfig,
} from "@selimcan/sky-geometry";

// 1. Object at exact local zenith: azimuthDeg and parallacticAngleDeg are null
const atZenith = equatorialToHorizontal(
  { raDeg: 120, decDeg: 40 },
  { latitudeDeg: 40, localSiderealTimeDeg: 120, refraction: "none" },
);
// atZenith.altitudeDeg === 90
// atZenith.azimuthDeg === null
// atZenith.parallacticAngleDeg === null

// 2. Stereographic antipode singularity
const view: SkyViewConfig = {
  projection: "stereographic",
  center: { azimuthDeg: 180, altitudeDeg: 90 },
  centerX: 200,
  centerY: 200,
  radiusPx: 180,
};
const antipode = projectStereographic({ azimuthDeg: null, altitudeDeg: -90 }, view);
// { visible: false, singular: true, clipped: false, x: null, y: null, angularDistanceDeg: 180 }

// 3. Orthographic rear hemisphere and outside-disk unprojection
const rear = projectOrthographic({ azimuthDeg: 0, altitudeDeg: -20 }, view);
// { visible: false, singular: false, clipped: true, x: null, y: null, angularDistanceDeg: 110 }

const outside = unprojectOrthographic({ x: 500, y: 200 }, view);
// { ok: false, code: "outside_projection_domain", message: "..." }

// 4. Shortest signed delta across the 0/360 seam and 180 antipode
signedDeltaDegrees(359, 1);  // 2
signedDeltaDegrees(30, 210); // -180
```

### Orientation and `mirrorX`

- Horizontal azimuth is measured clockwise from true North in `[0, 360)`: North `0`, East `90`, South `180`, West `270`.
- Observer longitude is East positive in `[-180, 180]` (for example, Washington D.C. is `-77.0656`, Istanbul is `+28.9784`).
- `SkyViewConfig.mirrorX` defaults to `true`, which matches an interior sky-dome star chart viewed looking up from Earth: with North at the top (`center: { azimuthDeg: 180, altitudeDeg: 90 }` or `{ azimuthDeg: null, altitudeDeg: 90 }`), East is on the left (`x < centerX`) and West is on the right (`x > centerX`).
- Set `mirrorX: false` for a top-down compass/radar chart or exterior celestial globe view where North is at the top and East is on the right.
- `rotationDeg` rotates the projected 2D screen plane clockwise (`+x` right, `+y` down).
- `radiusPx` is the screen radius corresponding to `90` degrees angular distance from `view.center` (the horizon circle in a zenith-centered all-sky chart).

## API Reference

### Angles and Units

| Function | Input / Units | Output / Range |
| --- | --- | --- |
| `normalizeDegrees(deg)` | `deg: number` | `[0, 360)`, `-0` normalized to `0` |
| `normalizeSignedDegrees(deg)` | `deg: number` | `[-180, 180)`, `+180` maps to `-180` |
| `signedDeltaDegrees(fromDeg, toDeg)` | degrees | Shortest signed delta in `[-180, 180)` |
| `degToRad(deg)` / `radToDeg(rad)` | degrees / radians | radians / degrees |
| `hoursToDegrees(hours)` / `degreesToHours(deg)` | hours / degrees | `hours * 15` / `deg / 15` (unwrapped) |
| `angularSeparationDeg(a, b)` | `{ lonDeg, latDeg }`, `{ raDeg, decDeg }`, or `{ azimuthDeg, altitudeDeg }` | Great-circle separation in `[0, 180]` deg using cancellation-free Vincenty `atan2(cross, dot)` |

### 3D Vectors and Matrices

| Function | Input | Output |
| --- | --- | --- |
| `sphericalToCartesian({ lonDeg, latDeg, radius? })` | `latDeg` in `[-90, 90]`, `lonDeg` finite (or `null` at poles), `radius > 0` (default `1`) | `Vec3` (`[x, y, z]`) |
| `cartesianToSpherical(vec)` | non-zero `Vec3` | `{ lonDeg: number \| null, latDeg: number, radius: number }` (`lonDeg: null` when `hypot(x, y) === 0`) |
| `dot3(a, b)`, `cross3(a, b)`, `norm3(v)`, `normalize3(v)` | `Vec3` | `number` or `Vec3` (`normalize3` throws `ZERO_VECTOR` on `[0, 0, 0]`) |
| `rotateX(angleDeg)`, `rotateY(angleDeg)`, `rotateZ(angleDeg)` | `angleDeg` (right-handed active rotation) | Row-major 9-element `Mat3` |
| `multiplyMat3(a, b)`, `multiplyMat3Vec3(m, v)`, `transposeMat3(m)` | `Mat3`, `Vec3` | `Mat3` or `Vec3` |

### Astronomical Time, Obliquity, Coordinates, and Refraction

| Function | Inputs & Explicit Assumptions | Output |
| --- | --- | --- |
| `meanObliquityIau2006Deg(jdTt)` | Terrestrial Time Julian Date `jdTt` | Mean obliquity in degrees (Capitaine et al. 2003 / IAU 2006 P03) |
| `earthRotationAngleDeg(jdUt1)` | UT1 Julian Date `jdUt1` | IAU 2000 ERA in `[0, 360)` deg |
| `gmstIau2006Deg(jdUt1, jdTt?)` | UT1 JD and optional TT JD (defaults to `jdUt1`) | IAU 2006 GMST in `[0, 360)` deg |
| `localSiderealTimeDeg(gmstDeg, longitudeDeg)` | `gmstDeg`, East-positive `longitudeDeg` in `[-180, 180]` | LST in `[0, 360)` deg |
| `equatorialToEcliptic({ raDeg, decDeg }, obliquityDeg)` | Same equinox as `obliquityDeg` | `{ lonDeg: number \| null, latDeg: number }` |
| `eclipticToEquatorial({ lonDeg, latDeg }, obliquityDeg)` | Same equinox as `obliquityDeg` | `{ raDeg: number \| null, decDeg: number }` |
| `equatorialToHorizontal(coords, observer)` | `latitudeDeg` in `[-90, 90]`, optional `longitudeDeg` in `[-180, 180]`, `localSiderealTimeDeg`, optional `refraction` (default `"saemundsson"` at `1010 hPa`, `10 C`) | `{ altitudeDeg, apparentAltitudeDeg, refractionDeg, azimuthDeg: number \| null, hourAngleDeg, parallacticAngleDeg: number \| null }` |
| `horizontalToEquatorial(coords, observer)` | `latitudeDeg`, `localSiderealTimeDeg`, optional `apparentAltitude` (default `false`), optional `refraction` | `{ raDeg: number \| null, decDeg, hourAngleDeg: number \| null, trueAltitudeDeg }` |
| `refractionSaemundssonDeg(trueAltitudeDeg, options?)` | True altitude `[-90, 90]`, optional `{ pressureHpa, temperatureC }` | Refraction shift in degrees (`0` at zenith and `<= -10` deg; smooth taper between `-1` and `-10` deg) |
| `refractionBennettDeg(apparentAltitudeDeg, options?)` | Apparent altitude `[-90, 90]`, optional `{ pressureHpa, temperatureC }` | Refraction shift in degrees (`0` at zenith and `<= -10` deg) |
| `trueToApparentAltitudeDeg(altDeg, options?)` / `apparentToTrueAltitudeDeg(altDeg, options?)` | Altitude `[-90, 90]`, model `"none" \| "saemundsson" \| "bennett"` or `{ model, pressureHpa?, temperatureC? }` | Exact monotone forward and inverse altitude in `[-90, 90]` deg |

### Sky Map Projections, Clipping, Graticules, and Picking

| Function | Inputs | Output |
| --- | --- | --- |
| `projectPoint(point, view)` / `projectStereographic` / `projectOrthographic` | `{ azimuthDeg, altitudeDeg }` or `{ lonDeg, latDeg }`, `SkyViewConfig` | `{ visible, singular, clipped, x: number \| null, y: number \| null, angularDistanceDeg }` |
| `unprojectPoint(screenPoint, view)` / `unprojectStereographic` / `unprojectOrthographic` | `{ x, y }`, `SkyViewConfig` | `{ ok: true, point: { azimuthDeg: number \| null, altitudeDeg }, angularDistanceDeg }` or `{ ok: false, code, message }` |
| `isInFieldOfView(point, view)` | Sky point, `SkyViewConfig` | `boolean` (matches `projectPoint(point, view).visible`) |
| `clipSphericalSegment(start, end, view, options?)` | Endpoints, `SkyViewConfig`, `{ sampleStepDeg?, clipToHorizon?, minAltitudeDeg?, clipMaxAngularRadiusDeg? }` | `ScreenPoint[][]` analytically clipped at FOV cone and optional altitude cutoff |
| `generateHorizonPolyline(view, options?)` | `SkyViewConfig`, `{ altitudeDeg?, sampleStepDeg?, clipMaxAngularRadiusDeg? }` | `ScreenPoint[][]` (stitched across the `0/360` azimuth seam) |
| `generateAltitudeAzimuthGrid(view, options?)` | `SkyViewConfig`, `{ altitudeStepDeg?, azimuthStepDeg?, minAltitudeDeg?, maxAltitudeDeg?, sampleStepDeg?, clipToHorizon?, clipMaxAngularRadiusDeg? }` | `{ altitudeLines, azimuthLines }` |
| `generateEquatorialGrid(view, observer, options?)` | `SkyViewConfig`, `{ latitudeDeg, longitudeDeg?, localSiderealTimeDeg }`, `{ raStepDeg?, decStepDeg?, minDecDeg?, maxDecDeg?, sampleStepDeg?, clipToHorizon?, clipMaxAngularRadiusDeg? }` | `{ raLines, decLines }` |
| `pickNearestProjectedPoint(cursor, items, maxRadiusPx)` | `{ x, y }`, array of `{ x, y, visible?, id? }`, `maxRadiusPx >= 0` | `{ item, index, distancePx } \| null` (ties broken by ascending `id`, then array `index`) |

## Error Codes and Recovery

Invalid arguments throw `SkyGeometryError` (with a `.code` and optional `.field`), except `unprojectPoint`, `unprojectStereographic`, and `unprojectOrthographic`, which return a discriminated union `{ ok: false, code, message }`.

| Error Code | Where Produced | Meaning and Recovery |
| --- | --- | --- |
| `INVALID_NUMBER` | `SkyGeometryError` | `NaN`, `Infinity`, `-Infinity`, or non-number input. Validate user numbers with `Number.isFinite` before calling. |
| `OUT_OF_RANGE` | `SkyGeometryError` | Value outside domain (`latitudeDeg` outside `[-90, 90]`, `longitudeDeg` outside `[-180, 180]`, `radiusPx <= 0`, `maxRadiusPx < 0`, `pressureHpa` outside `[0, 2000]`, `temperatureC` outside `[-100, 100]`, or `null` azimuth/RA/longitude away from poles). Clamp or reject out-of-range inputs at your boundary. |
| `ZERO_VECTOR` | `SkyGeometryError` | `[0, 0, 0]` passed to `normalize3` or `cartesianToSpherical`. Check `norm3(v) > 0` first. |
| `INVALID_PROJECTION` | `SkyGeometryError` | `view.projection` is neither `"stereographic"` nor `"orthographic"`. |
| `INVALID_VIEW_CONFIG` | `SkyGeometryError` | Malformed `view` object, non-boolean `mirrorX`, or `clipMaxAngularRadiusDeg` outside `(0, 180]`. |
| `INVALID_OPTIONS` | `SkyGeometryError` | Malformed coordinate, observer, or options object (for example `minAltitudeDeg > maxAltitudeDeg` or unknown refraction model). |
| `outside_projection_domain` | `UnprojectPointResult` | Screen pixel lies outside the orthographic hemisphere disk or outside `clipMaxAngularRadiusDeg`. Treat as an off-chart pointer event. |
| `invalid_input` | `UnprojectPointResult` | Non-finite screen coordinates or invalid `view` passed to `unproject*`. |

## Accuracy and Independent Verification

Every release is verified against IAU SOFA `t_sofa_c.c` validation vectors, worked examples from Jean Meeus *Astronomical Algorithms* (2nd ed., Chapters 12, 13, and 16), and randomized round-trip invariants across the sphere:

| Verification Suite | Samples | Median Residual | Max Residual | Notes |
| --- | ---: | ---: | ---: | --- |
| IAU SOFA (`iauObl06`, `iauEra00`, `iauGmst06`) | 3 | `0.000e+0 deg` | `2.984e-13 deg` | Sub-microarcsecond agreement with SOFA C test suite |
| Meeus Ch. 12, 13, 16 (GMST, Pollux, Venus, Refraction) | 8 | `1.395e-5 deg` | `3.661e-5 deg` | Matches printed textbook digits (0.13 arcsec max) |
| Randomized Eq <-> Ecl & Eq <-> Horiz Round-Trip | 1000 | `1.202e-14 deg` | `1.167e-13 deg` | Includes Saemundsson and Bennett refraction inversion |
| Randomized Stereo / Ortho Project <-> Unproject | 375 | `1.421e-14 deg` | `7.338e-12 deg` | Across mirrors, rotations, zenith, and tilted views |

Note on orthographic limb precision: right at the `90` degree orthographic disk rim (`r = 1`), `sqrt(1 - r^2)` has infinite slope, so `1e-15` screen rounding translates to roughly `1e-6` degrees (`~0.003` arcsec) when unprojecting boundary vertices. Stereographic unprojection has no limb singularity (`< 1e-10` deg across the disk).

## Runtime Compatibility

| Runtime | Support | Notes |
| --- | --- | --- |
| Node.js | `>= 20.0.0` | Native ESM with explicit `.js` specifiers, zero CJS shims |
| Modern Browsers | Supported | Tree-shakeable ESM (`"sideEffects": false`), zero Node built-ins |
| Cloudflare Workers / Edge | Supported | Pure math, zero `fs`, DOM, timers, or network calls |
| Deno / Bun | Supported | Standard ES2022 ESM |

## Data and Standards Policy

All algorithms are self-contained analytical standards (IAU 2000 ERA, IAU 2006 P03 obliquity and GMST, Saemundsson 1986, Bennett 1982, and exact spherical/projective geometry). No ephemeris files, star catalogs, or IERS Earth orientation tables are bundled, so the package requires no periodic data refreshes. Supply current UT1 and TT Julian Dates (including your chosen Delta T or IERS Bulletin A `UT1 - UTC` offset) and your own object coordinates at call time.

## Changelog and License

See [CHANGELOG.md](./CHANGELOG.md) for release notes. Licensed under the [MIT License](./LICENSE).

## Related Packages

Part of the clean-room astronomy and timekeeping TypeScript library suite by Selimcan Yazilim:

| Package | Scope |
| --- | --- |
| [`@selimcan/historical-timezone`](https://github.com/selimcancom/historical-timezone) | Deterministic IANA historical timezone wall-clock resolver, TZif parser, offset/transition engine, and civil-day interval calculator. |
| [`@selimcan/astronomy-calendar`](https://github.com/selimcancom/astronomy-calendar) | Astronomical calendar conversions, two-part Julian Dates, explicit historical cutover policies, and UTC/TAI/TT/UT1/TDB time scale transforms. |
| [`@selimcan/spk-reader`](https://github.com/selimcancom/spk-reader) | Zero-dependency random-access reader for NAIF DAF/SPK Type 2 and Type 3 Chebyshev ephemeris kernels. |
| [`@selimcan/celestial-mechanics`](https://github.com/selimcancom/celestial-mechanics) | Ephemeris evaluation, IAU 2006/2000B reference frame reduction, astrometric/apparent observation, and passage search. |
| [`@selimcan/solar-ephemeris`](https://github.com/selimcancom/solar-ephemeris) | Offline solar position, sunrise/sunset, twilight, solar noon/nadir, and golden/blue hour light windows. |
| [`@selimcan/lunar-ephemeris`](https://github.com/selimcancom/lunar-ephemeris) | Offline lunar ephemeris (ELP-2000/82), WGS-84 topocentric parallax, phase root-finding, moonrise/moonset/transit events, and moonless windows. |
| [`@selimcan/eclipse-geometry`](https://github.com/selimcancom/eclipse-geometry) | Offline solar and lunar eclipse search, local Besselian contact calculations, visibility intervals, central path generation, and antimeridian-safe GeoJSON export. |

## Security and Contributing

- Security policy and vulnerability reporting: [SECURITY.md](https://github.com/selimcancom/sky-geometry/blob/main/SECURITY.md)
- Contribution guidelines: [CONTRIBUTING.md](https://github.com/selimcancom/sky-geometry/blob/main/CONTRIBUTING.md)
- Code of conduct: [CODE_OF_CONDUCT.md](https://github.com/selimcancom/sky-geometry/blob/main/CODE_OF_CONDUCT.md)
