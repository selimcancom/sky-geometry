import { describe, expect, it } from "vitest";
import {
  SkyGeometryError,
  angularSeparationDeg,
  clipSphericalSegment,
  generateAltitudeAzimuthGrid,
  generateEquatorialGrid,
  generateHorizonPolyline,
  horizontalToEquatorial,
  isInFieldOfView,
  pickNearestProjectedPoint,
  projectOrthographic,
  projectPoint,
  projectStereographic,
  signedDeltaDegrees,
  unprojectOrthographic,
  unprojectPoint,
  unprojectStereographic,
  type SkyViewConfig,
} from "../src/index.js";

function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("sky map projections (stereographic and orthographic)", () => {
  it("orients zenith North-up sky-dome view with East-left (mirrorX=true) and East-right (mirrorX=false)", () => {
    const skyDomeView: SkyViewConfig = {
      projection: "stereographic",
      center: { azimuthDeg: null, altitudeDeg: 90 },
      centerX: 400,
      centerY: 300,
      radiusPx: 200,
    };

    // Center (Zenith) -> (400, 300)
    const zenith = projectPoint({ azimuthDeg: null, altitudeDeg: 90 }, skyDomeView);
    expect(zenith).toEqual({
      visible: true,
      singular: false,
      clipped: false,
      x: 400,
      y: 300,
      angularDistanceDeg: 0,
    });

    // North (top), South (bottom), East (left), West (right)
    const north = projectPoint({ azimuthDeg: 0, altitudeDeg: 0 }, skyDomeView);
    const south = projectPoint({ azimuthDeg: 180, altitudeDeg: 0 }, skyDomeView);
    const east = projectPoint({ azimuthDeg: 90, altitudeDeg: 0 }, skyDomeView);
    const west = projectPoint({ azimuthDeg: 270, altitudeDeg: 0 }, skyDomeView);

    expect(north.x).toBeCloseTo(400, 12);
    expect(north.y).toBeCloseTo(100, 12);
    expect(south.x).toBeCloseTo(400, 12);
    expect(south.y).toBeCloseTo(500, 12);
    expect(east.x).toBeCloseTo(200, 12);
    expect(east.y).toBeCloseTo(300, 12);
    expect(west.x).toBeCloseTo(600, 12);
    expect(west.y).toBeCloseTo(300, 12);

    // Exterior / compass orientation (mirrorX: false) puts East on right, West on left
    const radarView: SkyViewConfig = { ...skyDomeView, mirrorX: false };
    const eastRadar = projectPoint({ azimuthDeg: 90, altitudeDeg: 0 }, radarView);
    const westRadar = projectPoint({ azimuthDeg: 270, altitudeDeg: 0 }, radarView);
    expect(eastRadar.x).toBeCloseTo(600, 12);
    expect(westRadar.x).toBeCloseTo(200, 12);

    // Clockwise rotation by 90 deg moves top (North) to right (+x)
    const rotView: SkyViewConfig = { ...skyDomeView, rotationDeg: 90 };
    const northRot = projectPoint({ azimuthDeg: 0, altitudeDeg: 0 }, rotView);
    expect(northRot.x).toBeCloseTo(600, 12);
    expect(northRot.y).toBeCloseTo(300, 12);

    // Nadir center with null azimuth puts North at top
    const nadirView: SkyViewConfig = {
      projection: "orthographic",
      center: { azimuthDeg: null, altitudeDeg: -90 },
      centerX: 100,
      centerY: 100,
      radiusPx: 50,
    };
    const nadirNorth = projectPoint({ azimuthDeg: 0, altitudeDeg: 0 }, nadirView);
    expect(nadirNorth.x).toBeCloseTo(100, 12);
    expect(nadirNorth.y).toBeCloseTo(50, 12);
  });

  it("handles stereographic antipode singularity and clipping without Infinity or NaN", () => {
    const view: SkyViewConfig = {
      projection: "stereographic",
      center: { azimuthDeg: 180, altitudeDeg: 90 },
      centerX: 250,
      centerY: 250,
      radiusPx: 200,
    };

    // Exact antipode (nadir)
    const anti = projectStereographic({ azimuthDeg: null, altitudeDeg: -90 }, view);
    expect(anti.visible).toBe(false);
    expect(anti.singular).toBe(true);
    expect(anti.clipped).toBe(false);
    expect(anti.x).toBeNull();
    expect(anti.y).toBeNull();
    expect(anti.angularDistanceDeg).toBe(180);
    expect(isInFieldOfView({ azimuthDeg: null, altitudeDeg: -90 }, view)).toBe(false);

    // Wide-angle point (120 deg from zenith = -30 deg alt) projects when unclipped
    const wide = projectStereographic({ azimuthDeg: 0, altitudeDeg: -30 }, view);
    expect(wide.visible).toBe(true);
    expect(wide.singular).toBe(false);
    expect(wide.clipped).toBe(false);
    expect(wide.angularDistanceDeg).toBeCloseTo(120, 12);
    // tan(60 deg) * 200 = sqrt(3) * 200
    expect(wide.y).toBeCloseTo(250 - Math.sqrt(3) * 200, 10);

    // With clipMaxAngularRadiusDeg: 90, 120 deg is clipped and antipode is singular + clipped
    const clippedView: SkyViewConfig = { ...view, clipMaxAngularRadiusDeg: 90 };
    const wideClipped = projectPoint({ azimuthDeg: 0, altitudeDeg: -30 }, clippedView);
    expect(wideClipped.visible).toBe(false);
    expect(wideClipped.singular).toBe(false);
    expect(wideClipped.clipped).toBe(true);
    expect(wideClipped.x).toBeNull();
    expect(wideClipped.y).toBeNull();

    const antiClipped = projectPoint({ azimuthDeg: null, altitudeDeg: -90 }, clippedView);
    expect(antiClipped.visible).toBe(false);
    expect(antiClipped.singular).toBe(true);
    expect(antiClipped.clipped).toBe(true);

    // Unprojecting outside clipMaxAngularRadiusDeg returns outside_projection_domain
    const unprojClipped = unprojectStereographic({ x: 250, y: 250 - 250 }, clippedView);
    expect(unprojClipped.ok).toBe(false);
    if (!unprojClipped.ok) {
      expect(unprojClipped.code).toBe("outside_projection_domain");
    }

    // Extreme finite screen coordinates do not overflow to NaN
    const extreme = unprojectStereographic({ x: 1e160, y: 0 }, view);
    expect(extreme.ok).toBe(true);
    if (extreme.ok) {
      expect(Number.isFinite(extreme.point.altitudeDeg)).toBe(true);
      expect(extreme.angularDistanceDeg).toBeCloseTo(180, 10);
    }
  });

  it("handles orthographic rear hemisphere and outside-disk unprojection cleanly", () => {
    const view: SkyViewConfig = {
      projection: "orthographic",
      center: { azimuthDeg: 180, altitudeDeg: 35 },
      centerX: 300,
      centerY: 300,
      radiusPx: 200,
    };

    // Rear hemisphere point: (az=0, alt=0) is 145 deg away from (az=180, alt=35) via zenith (55 + 90)
    const rear = projectOrthographic({ azimuthDeg: 0, altitudeDeg: 0 }, view);
    expect(rear.visible).toBe(false);
    expect(rear.singular).toBe(false);
    expect(rear.clipped).toBe(true);
    expect(rear.x).toBeNull();
    expect(rear.y).toBeNull();
    expect(rear.angularDistanceDeg).toBeCloseTo(145, 11);
    expect(isInFieldOfView({ azimuthDeg: 0, altitudeDeg: 0 }, view)).toBe(false);

    // Outside unit disk in screen space
    const outside = unprojectOrthographic({ x: 501, y: 300 }, view);
    expect(outside.ok).toBe(false);
    if (!outside.ok) {
      expect(outside.code).toBe("outside_projection_domain");
    }

    // Tighter clipMaxAngularRadiusDeg: 45
    const narrowView: SkyViewConfig = { ...view, clipMaxAngularRadiusDeg: 45 };
    const outsideClip = unprojectOrthographic({ x: 300 + 180, y: 300 }, narrowView);
    expect(outsideClip.ok).toBe(false);
    if (!outsideClip.ok) {
      expect(outsideClip.code).toBe("outside_projection_domain");
    }

    // Exactly on rim (r = 1 + 1e-13 within tolerance) still unprojects cleanly
    const rim = unprojectOrthographic({ x: 500 + 1e-13, y: 300 }, view);
    expect(rim.ok).toBe(true);
    if (rim.ok) {
      expect(rim.angularDistanceDeg).toBeCloseTo(90, 9);
    }
  });

  it("round-trips unproject(project(p)) to < 1e-10 deg across 600 random points, mirrors, and rotations", () => {
    const rand = createPrng(20260401);
    const configs: SkyViewConfig[] = [
      {
        projection: "stereographic",
        center: { azimuthDeg: 180, altitudeDeg: 90 },
        centerX: 400,
        centerY: 400,
        radiusPx: 300,
        mirrorX: true,
        rotationDeg: 0,
      },
      {
        projection: "stereographic",
        center: { lonDeg: 123.4, latDeg: 27.8 },
        centerX: -120,
        centerY: 85,
        radiusPx: 175,
        mirrorX: false,
        rotationDeg: -42.5,
      },
      {
        projection: "orthographic",
        center: { azimuthDeg: 215, altitudeDeg: 40 },
        centerX: 500,
        centerY: 350,
        radiusPx: 250,
        mirrorX: true,
        rotationDeg: 137,
      },
      {
        projection: "orthographic",
        center: { azimuthDeg: 0, altitudeDeg: 0 },
        centerX: 0,
        centerY: 0,
        radiusPx: 100,
        mirrorX: false,
        rotationDeg: 25,
      },
    ];

    let maxErr = 0;
    let tested = 0;

    for (const view of configs) {
      for (let i = 0; i < 150; i++) {
        const point = {
          azimuthDeg: rand() * 360,
          altitudeDeg: (rand() * 2 - 1) * 90,
        };
        const projected = projectPoint(point, view);
        if (!projected.visible) {
          continue;
        }
        expect(projected.x).not.toBeNull();
        expect(projected.y).not.toBeNull();

        const back = unprojectPoint(
          { x: projected.x!, y: projected.y! },
          view,
        );
        expect(back.ok).toBe(true);
        if (back.ok) {
          const sep = angularSeparationDeg(point, back.point);
          maxErr = Math.max(maxErr, sep);
          tested++;
        }
      }
    }

    expect(tested).toBeGreaterThan(400);
    expect(maxErr).toBeLessThan(1e-10);
  });

  it("returns invalid_input from unprojectPoint on bad screen points or views", () => {
    const validView: SkyViewConfig = {
      projection: "stereographic",
      center: { azimuthDeg: 0, altitudeDeg: 45 },
      centerX: 200,
      centerY: 200,
      radiusPx: 150,
    };

    const badScreen = unprojectPoint({ x: Number.NaN, y: 10 }, validView);
    expect(badScreen.ok).toBe(false);
    if (!badScreen.ok) {
      expect(badScreen.code).toBe("invalid_input");
    }

    const badView = unprojectPoint(
      { x: 200, y: 200 },
      { ...validView, radiusPx: 0 },
    );
    expect(badView.ok).toBe(false);
    if (!badView.ok) {
      expect(badView.code).toBe("invalid_input");
    }

    const badProj = unprojectPoint(
      { x: 200, y: 200 },
      { ...validView, projection: "mercator" as never },
    );
    expect(badProj.ok).toBe(false);
    if (!badProj.ok) {
      expect(badProj.code).toBe("invalid_input");
    }
  });
});

describe("clipSphericalSegment", () => {
  it("clips great-circle arcs accurately at orthographic hemisphere, stereographic boundary, and horizon", () => {
    const orthoView: SkyViewConfig = {
      projection: "orthographic",
      center: { azimuthDeg: 180, altitudeDeg: 90 },
      centerX: 300,
      centerY: 300,
      radiusPx: 200,
    };

    // Arc crossing from inside (alt +40) to behind hemisphere (alt -40) along South meridian
    const crossed = clipSphericalSegment(
      { azimuthDeg: 180, altitudeDeg: 40 },
      { azimuthDeg: 180, altitudeDeg: -40 },
      orthoView,
    );
    expect(crossed.length).toBe(1);
    const poly = crossed[0]!;
    expect(poly.length).toBeGreaterThan(5);
    // Last vertex must sit right on the horizon rim at distance radiusPx (200)
    const end = poly[poly.length - 1]!;
    expect(Math.hypot(end.x - 300, end.y - 300)).toBeCloseTo(200, 9);

    // Chord whose BOTH endpoints lie in the rear hemisphere (-20 deg alt on opposite sides)
    // Wait: a great circle between (az 0, alt -10) and (az 180, alt -10) actually goes through nadir;
    // instead take two points tilted around a 60 deg clip circle so the great circle passes through zenith!
    const tightView: SkyViewConfig = {
      projection: "stereographic",
      center: { azimuthDeg: 180, altitudeDeg: 90 },
      centerX: 300,
      centerY: 300,
      radiusPx: 200,
      clipMaxAngularRadiusDeg: 45,
    };
    // Endpoints at alt 20 (70 deg from zenith, outside 45 deg clip), separated by 170 deg in azimuth:
    // shortest great circle passes near zenith (inside 45 deg clip)!
    const chord = clipSphericalSegment(
      { azimuthDeg: 0, altitudeDeg: 20 },
      { azimuthDeg: 170, altitudeDeg: 20 },
      tightView,
    );
    expect(chord.length).toBe(1);
    const chordPts = chord[0]!;
    expect(chordPts.length).toBeGreaterThan(5);
    const clipRadiusPx = Math.tan((45 * Math.PI) / 360) * 200;
    const first = chordPts[0]!;
    const last = chordPts[chordPts.length - 1]!;
    expect(Math.hypot(first.x - 300, first.y - 300)).toBeCloseTo(clipRadiusPx, 7);
    expect(Math.hypot(last.x - 300, last.y - 300)).toBeCloseTo(clipRadiusPx, 7);

    // Horizon clipping on a tilted view
    const tiltedView: SkyViewConfig = {
      projection: "stereographic",
      center: { azimuthDeg: 180, altitudeDeg: 10 },
      centerX: 300,
      centerY: 300,
      radiusPx: 200,
      clipMaxAngularRadiusDeg: 90,
    };
    const horizonClipped = clipSphericalSegment(
      { azimuthDeg: 180, altitudeDeg: 30 },
      { azimuthDeg: 180, altitudeDeg: -30 },
      tiltedView,
      { clipToHorizon: true },
    );
    expect(horizonClipped.length).toBe(1);
    const hEnd = horizonClipped[0]![horizonClipped[0]!.length - 1]!;
    const hUnproj = unprojectPoint(hEnd, tiltedView);
    expect(hUnproj.ok).toBe(true);
    if (hUnproj.ok) {
      expect(hUnproj.point.altitudeDeg).toBeCloseTo(0, 9);
    }

    // Segment inside FOV cone yet completely below horizon gets clipped out by clipToHorizon
    const belowHorizonInFov = clipSphericalSegment(
      { azimuthDeg: 170, altitudeDeg: -10 },
      { azimuthDeg: 190, altitudeDeg: -15 },
      tiltedView,
      { clipToHorizon: true },
    );
    expect(belowHorizonInFov).toEqual([]);

    // Coincident visible and invisible endpoints
    const coinVis = clipSphericalSegment(
      { azimuthDeg: 180, altitudeDeg: 45 },
      { azimuthDeg: 180, altitudeDeg: 45 },
      orthoView,
    );
    expect(coinVis.length).toBe(1);
    expect(coinVis[0]!.length).toBe(2);

    const coinInvis = clipSphericalSegment(
      { azimuthDeg: 180, altitudeDeg: -45 },
      { azimuthDeg: 180, altitudeDeg: -45 },
      orthoView,
    );
    expect(coinInvis.length).toBe(0);

    const coinBelowMinAlt = clipSphericalSegment(
      { azimuthDeg: 180, altitudeDeg: 5 },
      { azimuthDeg: 180, altitudeDeg: 5 },
      orthoView,
      { minAltitudeDeg: 20 },
    );
    expect(coinBelowMinAlt.length).toBe(0);

    // Exact antipodal endpoints return [] cleanly
    const antipodal = clipSphericalSegment(
      { azimuthDeg: 0, altitudeDeg: 30 },
      { azimuthDeg: 180, altitudeDeg: -30 },
      orthoView,
    );
    expect(antipodal).toEqual([]);

    // Segment passing near stereographic antipode on unclipped stereographic view never emits NaN
    const unclippedStereo: SkyViewConfig = {
      projection: "stereographic",
      center: { azimuthDeg: 180, altitudeDeg: 90 },
      centerX: 300,
      centerY: 300,
      radiusPx: 200,
    };
    const nearAntipode = clipSphericalSegment(
      { azimuthDeg: 0, altitudeDeg: -85 },
      { azimuthDeg: 179.9, altitudeDeg: -85 },
      unclippedStereo,
    );
    for (const seg of nearAntipode) {
      for (const pt of seg) {
        expect(Number.isFinite(pt.x)).toBe(true);
        expect(Number.isFinite(pt.y)).toBe(true);
      }
    }
  });
});

describe("horizon polyline and Alt-Az / Equatorial graticules", () => {
  it("generates closed horizon in zenith view and stitched open horizon in tilted view", () => {
    const zenithView: SkyViewConfig = {
      projection: "stereographic",
      center: { azimuthDeg: 180, altitudeDeg: 90 },
      centerX: 400,
      centerY: 400,
      radiusPx: 300,
    };
    const fullHorizon = generateHorizonPolyline(zenithView, { sampleStepDeg: 5 });
    expect(fullHorizon.length).toBe(1);
    const ring = fullHorizon[0]!;
    expect(ring.length).toBeGreaterThan(60);
    for (const pt of ring) {
      expect(Math.hypot(pt.x - 400, pt.y - 400)).toBeCloseTo(300, 8);
    }
    // Closed loop: first and last points match
    expect(ring[0]!.x).toBeCloseTo(ring[ring.length - 1]!.x, 9);
    expect(ring[0]!.y).toBeCloseTo(ring[ring.length - 1]!.y, 9);

    // Looking North horizon (azimuth 0 sits in center -> wrap-around seam 0/360 must stitch into 1 polyline!)
    const northView: SkyViewConfig = {
      projection: "orthographic",
      center: { azimuthDeg: 0, altitudeDeg: 0 },
      centerX: 200,
      centerY: 200,
      radiusPx: 150,
    };
    const stitched = generateHorizonPolyline(northView);
    expect(stitched.length).toBe(1);
    expect(stitched[0]!.length).toBeGreaterThan(40);
    // Horizontal line across center y = 200 from x = 50 to x = 350
    for (const pt of stitched[0]!) {
      expect(pt.y).toBeCloseTo(200, 8);
    }

    // Pole altitude returns empty
    expect(generateHorizonPolyline(zenithView, { altitudeDeg: 90 })).toEqual([]);
  });

  it("generates Alt-Az grid whose points unproject back onto exact altitude and azimuth values", () => {
    const view: SkyViewConfig = {
      projection: "stereographic",
      center: { azimuthDeg: 180, altitudeDeg: 45 },
      centerX: 400,
      centerY: 400,
      radiusPx: 300,
      clipMaxAngularRadiusDeg: 75,
    };

    const grid = generateAltitudeAzimuthGrid(view, {
      altitudeStepDeg: 15,
      azimuthStepDeg: 45,
      minAltitudeDeg: -30,
      maxAltitudeDeg: 90,
      clipToHorizon: true,
    });

    expect(grid.altitudeLines.length).toBeGreaterThan(0);
    expect(grid.altitudeLines.every((l) => l.valueDeg >= 0)).toBe(true);
    expect(grid.azimuthLines.length).toBeGreaterThan(0);

    for (const line of grid.altitudeLines) {
      for (const poly of line.polylines) {
        for (const pt of poly) {
          const u = unprojectPoint(pt, view);
          expect(u.ok).toBe(true);
          if (u.ok) {
            expect(u.point.altitudeDeg).toBeCloseTo(line.valueDeg, 8);
          }
        }
      }
    }

    for (const line of grid.azimuthLines) {
      for (const poly of line.polylines) {
        for (const pt of poly) {
          const u = unprojectPoint(pt, view);
          expect(u.ok).toBe(true);
          if (u.ok && u.point.azimuthDeg !== null && Math.abs(u.point.altitudeDeg) < 89.9) {
            expect(
              Math.abs(signedDeltaDegrees(u.point.azimuthDeg, line.valueDeg)),
            ).toBeLessThan(1e-7);
          }
        }
      }
    }
  });

  it("generates Equatorial grid whose points unproject back onto exact RA and Dec curves", () => {
    const view: SkyViewConfig = {
      projection: "orthographic",
      center: { azimuthDeg: 180, altitudeDeg: 90 },
      centerX: 400,
      centerY: 400,
      radiusPx: 300,
    };
    const observer = {
      latitudeDeg: 41.0082,
      longitudeDeg: 28.9784,
      localSiderealTimeDeg: 135,
    };

    const eqGrid = generateEquatorialGrid(view, observer, {
      raStepDeg: 30,
      decStepDeg: 30,
      minDecDeg: -60,
      maxDecDeg: 90,
      clipToHorizon: true,
    });

    expect(eqGrid.raLines.length).toBeGreaterThan(0);
    expect(eqGrid.decLines.length).toBeGreaterThan(0);

    for (const line of eqGrid.decLines) {
      for (const poly of line.polylines) {
        for (const pt of poly) {
          const u = unprojectPoint(pt, view);
          expect(u.ok).toBe(true);
          if (u.ok) {
            expect(u.point.altitudeDeg).toBeGreaterThanOrEqual(-1e-8);
            const eq = horizontalToEquatorial(u.point, observer);
            // At the exact orthographic limb (r = 1), sqrt(1 - r^2) amplifies float64 ulp to ~1e-6 deg
            expect(eq.decDeg).toBeCloseTo(line.valueDeg, 5);
          }
        }
      }
    }

    for (const line of eqGrid.raLines) {
      for (const poly of line.polylines) {
        for (const pt of poly) {
          const u = unprojectPoint(pt, view);
          expect(u.ok).toBe(true);
          if (u.ok) {
            const eq = horizontalToEquatorial(u.point, observer);
            if (eq.raDeg !== null && Math.abs(eq.decDeg) < 89.9) {
              expect(
                Math.abs(signedDeltaDegrees(eq.raDeg, line.valueDeg)),
              ).toBeLessThan(1e-5);
            }
          }
        }
      }
    }

    // In stereographic projection there is no limb derivative singularity (< 1e-10 deg)
    const stereoView: SkyViewConfig = {
      ...view,
      projection: "stereographic",
      clipMaxAngularRadiusDeg: 90,
    };
    const stereoEqGrid = generateEquatorialGrid(stereoView, observer, {
      raStepDeg: 45,
      decStepDeg: 30,
      clipToHorizon: true,
    });
    expect(stereoEqGrid.raLines.length).toBeGreaterThan(0);
    for (const line of stereoEqGrid.decLines) {
      for (const poly of line.polylines) {
        for (const pt of poly) {
          const u = unprojectPoint(pt, stereoView);
          expect(u.ok).toBe(true);
          if (u.ok) {
            const eq = horizontalToEquatorial(u.point, observer);
            expect(Math.abs(eq.decDeg - line.valueDeg)).toBeLessThan(1e-10);
          }
        }
      }
    }
  });
});

describe("pickNearestProjectedPoint", () => {
  it("picks the nearest visible point and breaks exact ties deterministically", () => {
    const items = [
      { id: "hidden", x: 100, y: 100, visible: false },
      { id: "nullPt", x: null, y: null, visible: true },
      { id: "nanPt", x: Number.NaN, y: 100, visible: true },
      { id: "vega", x: 112, y: 100, visible: true },
      { id: "altair", x: 105, y: 100, visible: true },
    ];

    const hit = pickNearestProjectedPoint({ x: 100, y: 100 }, items, 10);
    expect(hit).not.toBeNull();
    expect(hit!.item.id).toBe("altair");
    expect(hit!.index).toBe(4);
    expect(hit!.distancePx).toBe(5);

    // Miss outside maxRadiusPx
    expect(pickNearestProjectedPoint({ x: 100, y: 100 }, items, 4.9)).toBeNull();
    // Empty list
    expect(pickNearestProjectedPoint({ x: 0, y: 0 }, [], 20)).toBeNull();

    // Deterministic tie-breaker by string id regardless of array order
    const tiedStrA = [
      { id: "star-b", x: 10, y: 0 },
      { id: "star-a", x: -10, y: 0 },
    ];
    const tiedStrB = [...tiedStrA].reverse();
    expect(pickNearestProjectedPoint({ x: 0, y: 0 }, tiedStrA, 15)?.item.id).toBe(
      "star-a",
    );
    expect(pickNearestProjectedPoint({ x: 0, y: 0 }, tiedStrB, 15)?.item.id).toBe(
      "star-a",
    );

    // Deterministic tie-breaker by numeric id (2 < 10 numerically)
    const tiedNum = [
      { id: 10, x: 5, y: 0 },
      { id: 2, x: -5, y: 0 },
    ];
    expect(pickNearestProjectedPoint({ x: 0, y: 0 }, tiedNum, 10)?.item.id).toBe(2);

    // Deterministic tie-breaker by array index when id is absent
    const tiedNoId = [
      { x: 5, y: 0, name: "first" },
      { x: -5, y: 0, name: "second" },
    ];
    const pickNoId = pickNearestProjectedPoint({ x: 0, y: 0 }, tiedNoId, 10);
    expect(pickNoId?.index).toBe(0);
    expect(pickNoId?.item.name).toBe("first");
  });

  it("rejects invalid cursor, items, or negative maxRadiusPx", () => {
    expect(() =>
      pickNearestProjectedPoint({ x: Number.NaN, y: 0 }, [], 10),
    ).toThrow(SkyGeometryError);
    expect(() =>
      pickNearestProjectedPoint({ x: 0, y: 0 }, [], -1),
    ).toThrow(SkyGeometryError);
    expect(() =>
      pickNearestProjectedPoint(null as never, [], 10),
    ).toThrow(SkyGeometryError);
    expect(() =>
      pickNearestProjectedPoint({ x: 0, y: 0 }, null as never, 10),
    ).toThrow(SkyGeometryError);
  });
});

describe("projection config and options validation", () => {
  const baseView: SkyViewConfig = {
    projection: "stereographic",
    center: { azimuthDeg: 180, altitudeDeg: 90 },
    centerX: 200,
    centerY: 200,
    radiusPx: 150,
  };

  it("throws typed SkyGeometryError on invalid views and options", () => {
    expect(() => projectPoint({ azimuthDeg: 0, altitudeDeg: 0 }, null as never)).toThrow(
      SkyGeometryError,
    );
    expect(() =>
      projectPoint(
        { azimuthDeg: 0, altitudeDeg: 0 },
        { ...baseView, projection: "bad" as never },
      ),
    ).toThrow(SkyGeometryError);
    expect(() =>
      projectPoint(
        { azimuthDeg: 0, altitudeDeg: 0 },
        { ...baseView, radiusPx: -10 },
      ),
    ).toThrow(SkyGeometryError);
    expect(() =>
      projectPoint(
        { azimuthDeg: 0, altitudeDeg: 0 },
        { ...baseView, mirrorX: "yes" as never },
      ),
    ).toThrow(SkyGeometryError);
    expect(() =>
      projectPoint(
        { azimuthDeg: 0, altitudeDeg: 0 },
        { ...baseView, clipMaxAngularRadiusDeg: 181 },
      ),
    ).toThrow(SkyGeometryError);
    expect(() =>
      projectPoint(
        { azimuthDeg: 0, altitudeDeg: 0 },
        { ...baseView, clipMaxAngularRadiusDeg: 0 },
      ),
    ).toThrow(SkyGeometryError);
    expect(() =>
      projectPoint(
        { azimuthDeg: null, altitudeDeg: 45 },
        baseView,
      ),
    ).toThrow(SkyGeometryError);
    expect(() =>
      projectPoint(
        { lonDeg: null, latDeg: 45 },
        baseView,
      ),
    ).toThrow(SkyGeometryError);
    expect(() =>
      projectPoint({} as never, baseView),
    ).toThrow(SkyGeometryError);
    expect(() =>
      projectPoint(null as never, baseView),
    ).toThrow(SkyGeometryError);

    expect(() =>
      clipSphericalSegment(
        { azimuthDeg: 0, altitudeDeg: 0 },
        { azimuthDeg: 90, altitudeDeg: 0 },
        baseView,
        null as never,
      ),
    ).toThrow(SkyGeometryError);
    expect(() =>
      clipSphericalSegment(
        { azimuthDeg: 0, altitudeDeg: 0 },
        { azimuthDeg: 90, altitudeDeg: 0 },
        baseView,
        { clipMaxAngularRadiusDeg: 200 },
      ),
    ).toThrow(SkyGeometryError);
    expect(() => generateHorizonPolyline(baseView, null as never)).toThrow(
      SkyGeometryError,
    );
    expect(() =>
      generateAltitudeAzimuthGrid(baseView, {
        minAltitudeDeg: 60,
        maxAltitudeDeg: 30,
      }),
    ).toThrow(SkyGeometryError);
    expect(() => generateAltitudeAzimuthGrid(baseView, null as never)).toThrow(
      SkyGeometryError,
    );
    expect(() =>
      generateEquatorialGrid(baseView, null as never),
    ).toThrow(SkyGeometryError);
    expect(() =>
      generateEquatorialGrid(
        baseView,
        { latitudeDeg: 40, localSiderealTimeDeg: 0 },
        null as never,
      ),
    ).toThrow(SkyGeometryError);
    expect(() =>
      generateEquatorialGrid(
        baseView,
        { latitudeDeg: 40, localSiderealTimeDeg: 0 },
        { minDecDeg: 50, maxDecDeg: -50 },
      ),
    ).toThrow(SkyGeometryError);
  });
});
