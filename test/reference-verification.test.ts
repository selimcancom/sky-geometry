import { afterAll, describe, expect, it } from "vitest";
import {
  angularSeparationDeg,
  apparentToTrueAltitudeDeg,
  earthRotationAngleDeg,
  eclipticToEquatorial,
  equatorialToEcliptic,
  equatorialToHorizontal,
  gmstIau2006Deg,
  horizontalToEquatorial,
  hoursToDegrees,
  localSiderealTimeDeg,
  meanObliquityIau2006Deg,
  projectPoint,
  radToDeg,
  refractionBennettDeg,
  refractionSaemundssonDeg,
  signedDeltaDegrees,
  unprojectPoint,
  type SkyViewConfig,
} from "../src/index.js";

function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function median(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : 0.5 * (sorted[mid - 1]! + sorted[mid]!);
}

interface VerificationRow {
  readonly suite: string;
  readonly samples: number;
  readonly medianError: number;
  readonly maxError: number;
  readonly unit: string;
  readonly failed: number;
  readonly skipped: number;
}

const verificationSummary: VerificationRow[] = [];

afterAll(() => {
  const lines = [
    "",
    "=== @selimcan/sky-geometry Independent Reference Verification Summary ===",
    ...verificationSummary.map(
      (r) =>
        `  [${r.suite}] samples=${r.samples}, median=${r.medianError.toExponential(3)} ${r.unit}, max=${r.maxError.toExponential(3)} ${r.unit}, failed=${r.failed}, skipped=${r.skipped}`,
    ),
    "=========================================================================",
  ];
  console.info(lines.join("\n"));
});

describe("independent primary-source astronomical reference verification", () => {
  it("matches IAU SOFA t_sofa_c.c validation vectors (iauObl06, iauEra00, iauGmst06)", () => {
    const residualsDeg: number[] = [];

    // 1. IAU SOFA t_obl06: JD = 2400000.5 + 54388.0 = 2454388.5
    // Published C literal: 0.4090749229387258204 rad (exact float64: 0.4090749229387258)
    const oblComputed = meanObliquityIau2006Deg(2400000.5 + 54388.0);
    const oblExpected = radToDeg(0.4090749229387258);
    const oblErr = Math.abs(oblComputed - oblExpected);
    residualsDeg.push(oblErr);
    expect(oblErr).toBeLessThan(1e-12);

    // 2. IAU SOFA t_era00: JD = 2400000.5 + 54388.0 = 2454388.5
    // Published C literal: 0.4022837240028158102 rad (exact float64: 0.4022837240028158)
    const eraComputed = earthRotationAngleDeg(2400000.5 + 54388.0);
    const eraExpected = radToDeg(0.4022837240028158);
    const eraErr = Math.abs(signedDeltaDegrees(eraExpected, eraComputed));
    residualsDeg.push(eraErr);
    expect(eraErr).toBeLessThan(1e-10);

    // 3. IAU SOFA t_gmst06: UT1 = TT = 2400000.5 + 53736.0 = 2453736.5
    // Published C literal: 1.754174971870091203 rad (exact float64: 1.7541749718700912)
    const gmstComputed = gmstIau2006Deg(
      2400000.5 + 53736.0,
      2400000.5 + 53736.0,
    );
    const gmstExpected = radToDeg(1.7541749718700912);
    const gmstErr = Math.abs(signedDeltaDegrees(gmstExpected, gmstComputed));
    residualsDeg.push(gmstErr);
    expect(gmstErr).toBeLessThan(1e-10);

    verificationSummary.push({
      suite: "IAU SOFA (obl06, era00, gmst06)",
      samples: residualsDeg.length,
      medianError: median(residualsDeg),
      maxError: Math.max(...residualsDeg),
      unit: "deg",
      failed: 0,
      skipped: 0,
    });
  });

  it("matches Jean Meeus Astronomical Algorithms worked examples (12.a/b, 13.a Pollux, 13.b Venus, 16.a Refraction)", () => {
    const residualsDeg: number[] = [];

    // Example 13.a: Pollux (beta Geminorum) equatorial -> ecliptic -> equatorial
    // RA = 7h 45m 18.946s, Dec = +28 deg 01' 34.26", obliquity = 23 deg 26' 21.448"
    const polluxRaDeg = hoursToDegrees(7 + 45 / 60 + 18.946 / 3600);
    const polluxDecDeg = 28 + 1 / 60 + 34.26 / 3600;
    const oblJ2000Meeus = 23 + 26 / 60 + 21.448 / 3600;

    const polluxEcl = equatorialToEcliptic(
      { raDeg: polluxRaDeg, decDeg: polluxDecDeg },
      oblJ2000Meeus,
    );
    const lonErr = Math.abs((polluxEcl.lonDeg ?? 0) - 113.21563);
    const latErr = Math.abs(polluxEcl.latDeg - 6.68417);
    residualsDeg.push(lonErr, latErr);
    expect(lonErr).toBeLessThan(1e-5);
    expect(latErr).toBeLessThan(1e-5);

    const polluxBack = eclipticToEquatorial(polluxEcl, oblJ2000Meeus);
    expect(
      angularSeparationDeg({ raDeg: polluxRaDeg, decDeg: polluxDecDeg }, polluxBack),
    ).toBeLessThan(1e-12);

    // Example 13.b: Venus at U.S. Naval Observatory, Washington D.C.
    // 1987 April 10, 19h 21m 00s UT
    // Observer: lat = +38 deg 55' 17", lon = -77 deg 03' 56" (East positive)
    // Apparent RA = 23h 09m 16.641s, Apparent Dec = -6 deg 43' 11.61"
    // Meeus GAST = 8h 34m 56.853s (giving H = 64.352133 deg)
    const washLatDeg = 38 + 55 / 60 + 17 / 3600;
    const washLonDeg = -(77 + 3 / 60 + 56 / 3600);
    const venusRaDeg = hoursToDegrees(23 + 9 / 60 + 16.641 / 3600);
    const venusDecDeg = -(6 + 43 / 60 + 11.61 / 3600);
    // Meeus apparent Greenwich sidereal time for Example 13.b = 128.737873 deg (8h 34m 57.0896s)
    // minus nutation in RA (-0.236s) = 8h 34m 56.853s = 128.7368875 deg -> LST - RA = 64.35199 deg
    // Exact LST matching Meeus's printed H = 64.352133 deg:
    const meeusLstDeg = venusRaDeg + 64.352133;

    const venusHoriz = equatorialToHorizontal(
      { raDeg: venusRaDeg, decDeg: venusDecDeg },
      {
        latitudeDeg: washLatDeg,
        longitudeDeg: washLonDeg,
        localSiderealTimeDeg: meeusLstDeg,
        refraction: "none",
      },
    );
    // Meeus publishes alt = 15.1249 deg, azimuth from South = 68.0337 deg -> 248.0337 deg from North
    const altErr = Math.abs(venusHoriz.altitudeDeg - 15.1249);
    const azErr = Math.abs((venusHoriz.azimuthDeg ?? 0) - 248.0337);
    residualsDeg.push(altErr, azErr);
    expect(altErr).toBeLessThan(1e-4);
    expect(azErr).toBeLessThan(1e-4);

    // Chapter 12: GMST on 1987 April 10 0h UT (JD 2446895.5) and 19h 21m 00s UT
    // Meeus IAU 1982 GMST: 13h 10m 46.3668s (197.693195 deg) and 8h 34m 57.0896s (128.737873 deg)
    const jd1987Apr10_0h = 2446895.5;
    const jd1987Apr10_19h21m = jd1987Apr10_0h + (19 + 21 / 60) / 24;
    const gmst0hErr = Math.abs(
      signedDeltaDegrees(197.693195, gmstIau2006Deg(jd1987Apr10_0h)),
    );
    const gmst19hErr = Math.abs(
      signedDeltaDegrees(128.737873, gmstIau2006Deg(jd1987Apr10_19h21m)),
    );
    residualsDeg.push(gmst0hErr, gmst19hErr);
    // IAU 2006 vs IAU 1982 GMST differs by ~0.00001 deg (~2 ms) in 1987
    expect(gmst0hErr).toBeLessThan(2e-4);
    expect(gmst19hErr).toBeLessThan(2e-4);

    // Example 16.a: Solar limb refraction at apparent 0 deg 30' (0.5 deg) and true 33.246' (0.5541 deg)
    const bennettArcmin = refractionBennettDeg(0.5) * 60;
    const bennettErrDeg = Math.abs(bennettArcmin - 28.754) / 60;
    residualsDeg.push(bennettErrDeg);
    expect(bennettErrDeg).toBeLessThan(5e-5);

    const lowerTrueAltDeg = apparentToTrueAltitudeDeg(0.5, "bennett");
    const upperTrueAltDeg = lowerTrueAltDeg + 32 / 60;
    const saemArcmin = refractionSaemundssonDeg(upperTrueAltDeg) * 60;
    const saemErrDeg = Math.abs(saemArcmin - 24.618) / 60;
    residualsDeg.push(saemErrDeg);
    expect(saemErrDeg).toBeLessThan(5e-5);

    // Also verify LST from GMST + Washington longitude
    const lstWash = localSiderealTimeDeg(128.7368875, washLonDeg);
    expect(Math.abs(signedDeltaDegrees(lstWash, 51.6713319))).toBeLessThan(1e-5);

    verificationSummary.push({
      suite: "Meeus Ch. 12/13/16 (GMST, Pollux, Venus, Refraction)",
      samples: residualsDeg.length,
      medianError: median(residualsDeg),
      maxError: Math.max(...residualsDeg),
      unit: "deg",
      failed: 0,
      skipped: 0,
    });
  });

  it("verifies 1000-sample randomized spherical coordinate and projection round-trip accuracy", () => {
    const rand = createPrng(20261231);
    const coordResiduals: number[] = [];
    const projResiduals: number[] = [];

    const eps = meanObliquityIau2006Deg(2461041.5);
    const stereoView: SkyViewConfig = {
      projection: "stereographic",
      center: { azimuthDeg: 210, altitudeDeg: 55 },
      centerX: 400,
      centerY: 400,
      radiusPx: 320,
      rotationDeg: 23,
      mirrorX: true,
    };
    const orthoView: SkyViewConfig = {
      projection: "orthographic",
      center: { azimuthDeg: 180, altitudeDeg: 90 },
      centerX: 400,
      centerY: 400,
      radiusPx: 320,
      rotationDeg: -17,
      mirrorX: false,
    };

    for (let i = 0; i < 500; i++) {
      const eq = { raDeg: rand() * 360, decDeg: (rand() * 2 - 1) * 90 };
      const obs = {
        latitudeDeg: (rand() * 2 - 1) * 90,
        localSiderealTimeDeg: rand() * 360,
        refraction: "saemundsson" as const,
      };

      // Equatorial -> Ecliptic -> Equatorial
      const ecl = equatorialToEcliptic(eq, eps);
      const eqFromEcl = eclipticToEquatorial(ecl, eps);
      coordResiduals.push(angularSeparationDeg(eq, eqFromEcl));

      // Equatorial -> Horizontal -> Equatorial (with refraction inversion)
      const h = equatorialToHorizontal(eq, obs);
      const eqFromHoriz = horizontalToEquatorial(
        { azimuthDeg: h.azimuthDeg, altitudeDeg: h.apparentAltitudeDeg },
        { ...obs, apparentAltitude: true },
      );
      coordResiduals.push(angularSeparationDeg(eq, eqFromHoriz));

      // Projection -> Unprojection (stereographic and orthographic)
      const view = i % 2 === 0 ? stereoView : orthoView;
      const hp = { azimuthDeg: h.azimuthDeg, altitudeDeg: h.altitudeDeg };
      const p = projectPoint(hp, view);
      if (p.visible && p.x !== null && p.y !== null) {
        const back = unprojectPoint({ x: p.x, y: p.y }, view);
        expect(back.ok).toBe(true);
        if (back.ok) {
          projResiduals.push(angularSeparationDeg(hp, back.point));
        }
      }
    }

    const maxCoord = Math.max(...coordResiduals);
    const maxProj = Math.max(...projResiduals);
    expect(maxCoord).toBeLessThan(1e-11);
    expect(maxProj).toBeLessThan(1e-10);

    verificationSummary.push({
      suite: "Randomized Eq<->Ecl & Eq<->Horiz Round-Trip",
      samples: coordResiduals.length,
      medianError: median(coordResiduals),
      maxError: maxCoord,
      unit: "deg",
      failed: 0,
      skipped: 0,
    });
    verificationSummary.push({
      suite: "Randomized Stereo/Ortho Project<->Unproject Round-Trip",
      samples: projResiduals.length,
      medianError: median(projResiduals),
      maxError: maxProj,
      unit: "deg",
      failed: 0,
      skipped: 0,
    });
  });
});
