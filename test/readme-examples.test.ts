import { describe, expect, it } from "vitest";
import {
  clipSphericalSegment,
  equatorialToHorizontal,
  generateEquatorialGrid,
  generateHorizonPolyline,
  gmstIau2006Deg,
  hoursToDegrees,
  localSiderealTimeDeg,
  pickNearestProjectedPoint,
  projectOrthographic,
  projectPoint,
  projectStereographic,
  signedDeltaDegrees,
  unprojectOrthographic,
  unprojectPoint,
  type SkyViewConfig,
} from "../src/index.js";

describe("README examples", () => {
  it("runs the offline Quick Start example with exact verified outputs", () => {
    // 2025-01-25T18:00:00Z -> JD 2460701.25
    const jdUt1 = 2460701.25;
    const jdTt = jdUt1 + 69.184 / 86400;

    // Observer at Greenwich Observatory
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

    expect(screen.visible).toBe(true);
    expect(screen.x).not.toBeNull();
    expect(screen.y).not.toBeNull();

    const back = unprojectPoint({ x: screen.x!, y: screen.y! }, view);
    expect(back.ok).toBe(true);

    // Exact deterministic values verified for README output block
    expect(gmstDeg.toFixed(4)).toBe("35.2943");
    expect(horiz.azimuthDeg!.toFixed(4)).toBe("133.8264");
    expect(horiz.altitudeDeg.toFixed(4)).toBe("19.6782");
    expect(horiz.apparentAltitudeDeg.toFixed(4)).toBe("19.7247");
    expect(horiz.refractionDeg.toFixed(4)).toBe("0.0465");
    expect(screen.x!.toFixed(2)).toBe("217.21");
    expect(screen.y!.toFixed(2)).toBe("575.45");
    if (back.ok) {
      expect(back.point.azimuthDeg!.toFixed(4)).toBe("133.8264");
      expect(back.point.altitudeDeg.toFixed(4)).toBe("19.7247");
    }
  });

  it("generates a pure-string SVG all-sky map with zero DOM dependencies", () => {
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

    const stars = [
      { id: "betelgeuse", raDeg: 88.7929, decDeg: 7.4071 },
      { id: "rigel", raDeg: 78.6345, decDeg: -8.2016 },
      { id: "bellatrix", raDeg: 81.2828, decDeg: 6.3497 },
      { id: "saiph", raDeg: 86.9391, decDeg: -9.6696 },
    ];

    const projectedStars = stars.map((star) => {
      const horiz = equatorialToHorizontal(star, observer);
      const proj = projectPoint(
        { azimuthDeg: horiz.azimuthDeg, altitudeDeg: horiz.apparentAltitudeDeg },
        view,
      );
      return {
        id: star.id,
        horiz,
        ...proj,
      };
    });

    const horizonPaths = generateHorizonPolyline(view, { sampleStepDeg: 5 });
    const eqGrid = generateEquatorialGrid(view, observer, {
      raStepDeg: 30,
      decStepDeg: 30,
      clipToHorizon: true,
    });

    const beltSegment = clipSphericalSegment(
      {
        azimuthDeg: projectedStars[0]!.horiz.azimuthDeg,
        altitudeDeg: projectedStars[0]!.horiz.apparentAltitudeDeg,
      },
      {
        azimuthDeg: projectedStars[1]!.horiz.azimuthDeg,
        altitudeDeg: projectedStars[1]!.horiz.apparentAltitudeDeg,
      },
      view,
      { clipToHorizon: true },
    );

    const toSvgPath = (points: ReadonlyArray<{ readonly x: number; readonly y: number }>): string =>
      points
        .map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
        .join(" ");

    const gridSvg = [...eqGrid.raLines, ...eqGrid.decLines]
      .flatMap((line) => line.polylines)
      .map((poly) => `<path d="${toSvgPath(poly)}" fill="none" stroke="#334155" stroke-width="0.6"/>`)
      .join("\n");

    const horizonSvg = horizonPaths
      .map((poly) => `<path d="${toSvgPath(poly)}" fill="none" stroke="#94a3b8" stroke-width="1.2"/>`)
      .join("\n");

    const segSvg = beltSegment
      .map((poly) => `<path d="${toSvgPath(poly)}" fill="none" stroke="#38bdf8" stroke-width="1"/>`)
      .join("\n");

    const starSvg = projectedStars
      .filter((s) => s.visible && s.x !== null && s.y !== null)
      .map((s) => `<circle data-id="${s.id}" cx="${s.x!.toFixed(2)}" cy="${s.y!.toFixed(2)}" r="3" fill="#f8fafc"/>`)
      .join("\n");

    const svg = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500">`,
      `<rect width="500" height="500" fill="#0f172a"/>`,
      gridSvg,
      horizonSvg,
      segSvg,
      starSvg,
      `</svg>`,
    ].join("\n");

    expect(svg).toContain("<svg");
    expect(svg).toContain('data-id="betelgeuse"');
    expect(svg).toContain('data-id="rigel"');
    expect(svg).not.toContain("NaN");
    expect(svg).not.toContain("Infinity");

    // Pick nearest star to Betelgeuse's projected screen coordinates
    const betel = projectedStars[0]!;
    const picked = pickNearestProjectedPoint(
      { x: betel.x! + 2, y: betel.y! - 1 },
      projectedStars,
      15,
    );
    expect(picked).not.toBeNull();
    expect(picked!.item.id).toBe("betelgeuse");
    expect(picked!.distancePx).toBeCloseTo(Math.hypot(2, -1), 12);
  });

  it("demonstrates zenith, antipode, rear-hemisphere, and angle wrap edge cases", () => {
    // 1. Zenith azimuth and parallactic angle are null, never 0 or NaN
    const atZenith = equatorialToHorizontal(
      { raDeg: 120, decDeg: 40 },
      { latitudeDeg: 40, localSiderealTimeDeg: 120, refraction: "none" },
    );
    expect(atZenith.altitudeDeg).toBe(90);
    expect(atZenith.azimuthDeg).toBeNull();
    expect(atZenith.parallacticAngleDeg).toBeNull();

    // 2. Stereographic antipode singularity
    const view: SkyViewConfig = {
      projection: "stereographic",
      center: { azimuthDeg: 180, altitudeDeg: 90 },
      centerX: 200,
      centerY: 200,
      radiusPx: 180,
    };
    const antipode = projectStereographic({ azimuthDeg: null, altitudeDeg: -90 }, view);
    expect(antipode).toEqual({
      visible: false,
      singular: true,
      clipped: false,
      x: null,
      y: null,
      angularDistanceDeg: 180,
    });

    // 3. Orthographic rear hemisphere and outside-disk unproject
    const rear = projectOrthographic({ azimuthDeg: 0, altitudeDeg: -20 }, view);
    expect(rear.visible).toBe(false);
    expect(rear.clipped).toBe(true);
    expect(rear.x).toBeNull();

    const outside = unprojectOrthographic({ x: 500, y: 200 }, view);
    expect(outside.ok).toBe(false);
    if (!outside.ok) {
      expect(outside.code).toBe("outside_projection_domain");
    }

    // 4. Shortest signed angular delta across 0/360 seam and 180 antipode
    expect(signedDeltaDegrees(359, 1)).toBe(2);
    expect(signedDeltaDegrees(30, 210)).toBe(-180);
  });
});
