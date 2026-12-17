import { describe, expect, it } from "vitest";
import {
  DEG_TO_HOURS,
  DEG_TO_RAD,
  HOURS_TO_DEG,
  RAD_TO_DEG,
  SkyGeometryError,
  angularSeparationDeg,
  cartesianToSpherical,
  cross3,
  degToRad,
  degreesToHours,
  dot3,
  hoursToDegrees,
  multiplyMat3,
  multiplyMat3Vec3,
  norm3,
  normalize3,
  normalizeDegrees,
  normalizeSignedDegrees,
  radToDeg,
  rotateX,
  rotateY,
  rotateZ,
  signedDeltaDegrees,
  sphericalToCartesian,
  transposeMat3,
  type Mat3,
  type Vec3,
} from "../src/index.js";

function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("angles and unit conversions", () => {
  it("normalizes degrees into [0, 360) without returning -0 or 360", () => {
    expect(normalizeDegrees(0)).toBe(0);
    expect(Object.is(normalizeDegrees(-0), 0)).toBe(true);
    expect(Object.is(normalizeDegrees(-360), 0)).toBe(true);
    expect(normalizeDegrees(360)).toBe(0);
    expect(normalizeDegrees(725.5)).toBeCloseTo(5.5, 12);
    expect(normalizeDegrees(-1)).toBe(359);
    expect(normalizeDegrees(-721)).toBe(359);
    expect(normalizeDegrees(-1e-17)).toBe(0);
  });

  it("normalizes signed degrees into [-180, 180) and maps +180 to -180", () => {
    expect(Object.is(normalizeSignedDegrees(-0), 0)).toBe(true);
    expect(normalizeSignedDegrees(0)).toBe(0);
    expect(normalizeSignedDegrees(180)).toBe(-180);
    expect(normalizeSignedDegrees(-180)).toBe(-180);
    expect(normalizeSignedDegrees(540)).toBe(-180);
    expect(normalizeSignedDegrees(181)).toBe(-179);
    expect(normalizeSignedDegrees(-181)).toBe(179);
    expect(normalizeSignedDegrees(359)).toBe(-1);
    expect(normalizeSignedDegrees(-1e-12)).toBe(-1e-12);
  });

  it("computes shortest signed angular deltas accurately", () => {
    expect(signedDeltaDegrees(359, 1)).toBe(2);
    expect(signedDeltaDegrees(1, 359)).toBe(-2);
    expect(signedDeltaDegrees(30, 210)).toBe(-180);
    expect(signedDeltaDegrees(210, 30)).toBe(-180);
    expect(Object.is(signedDeltaDegrees(45, 45), 0)).toBe(true);
    expect(signedDeltaDegrees(-170, 170)).toBe(-20);
    expect(signedDeltaDegrees(170, -170)).toBe(20);
    // Extreme finite values whose direct difference would overflow
    const extreme = signedDeltaDegrees(-1e308, 1e308);
    expect(Number.isFinite(extreme)).toBe(true);
    expect(extreme).toBeGreaterThanOrEqual(-180);
    expect(extreme).toBeLessThan(180);
  });

  it("converts degrees, radians, and right-ascension hours cleanly", () => {
    expect(degToRad(180)).toBeCloseTo(Math.PI, 15);
    expect(radToDeg(Math.PI)).toBeCloseTo(180, 15);
    expect(Object.is(degToRad(-0), 0)).toBe(true);
    expect(Object.is(radToDeg(-0), 0)).toBe(true);

    expect(hoursToDegrees(6)).toBe(90);
    expect(hoursToDegrees(24)).toBe(360);
    expect(degreesToHours(90)).toBe(6);
    expect(degreesToHours(-45)).toBe(-3);
    expect(Object.is(hoursToDegrees(-0), 0)).toBe(true);
    expect(Object.is(degreesToHours(-0), 0)).toBe(true);

    expect(DEG_TO_RAD * RAD_TO_DEG).toBeCloseTo(1, 15);
    expect(HOURS_TO_DEG * DEG_TO_HOURS).toBeCloseTo(1, 15);
  });

  it("rejects NaN and Infinity in angle helpers", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => normalizeDegrees(bad)).toThrow(SkyGeometryError);
      expect(() => normalizeSignedDegrees(bad)).toThrow(SkyGeometryError);
      expect(() => signedDeltaDegrees(bad, 0)).toThrow(SkyGeometryError);
      expect(() => signedDeltaDegrees(0, bad)).toThrow(SkyGeometryError);
      expect(() => degToRad(bad)).toThrow(SkyGeometryError);
      expect(() => radToDeg(bad)).toThrow(SkyGeometryError);
      expect(() => hoursToDegrees(bad)).toThrow(SkyGeometryError);
      expect(() => degreesToHours(bad)).toThrow(SkyGeometryError);
    }
  });
});

describe("angularSeparationDeg", () => {
  it("handles coincident, ultra-close (1e-12 deg), orthogonal, and exact antipodal points", () => {
    expect(
      angularSeparationDeg({ lonDeg: 35, latDeg: 40 }, { lonDeg: 35, latDeg: 40 }),
    ).toBe(0);

    // Ultra-close points in latitude and longitude (exact up to float64 representation of 45 + 1e-12)
    const lat2 = 45 + 1e-12;
    const tinyLat = angularSeparationDeg(
      { lonDeg: 120, latDeg: 45 },
      { lonDeg: 120, latDeg: lat2 },
    );
    expect(Math.abs(tinyLat - (lat2 - 45))).toBeLessThan(1e-15);
    expect(Math.abs(tinyLat - 1e-12)).toBeLessThan(1e-14);

    const tinyLon = angularSeparationDeg(
      { lonDeg: 10, latDeg: 0 },
      { lonDeg: 10 + 1e-9, latDeg: 0 },
    );
    expect(Math.abs(tinyLon - 1e-9)).toBeLessThan(1e-14);

    // Orthogonal points
    expect(
      angularSeparationDeg({ lonDeg: 0, latDeg: 0 }, { lonDeg: 90, latDeg: 0 }),
    ).toBe(90);
    expect(
      angularSeparationDeg({ lonDeg: 0, latDeg: 0 }, { lonDeg: null, latDeg: 90 }),
    ).toBe(90);

    // Exact antipodes at multiple latitudes
    for (const [lon, lat] of [
      [0, 0],
      [25, 37],
      [142.3, -61.8],
      [359.5, 89.9],
    ] as const) {
      expect(
        angularSeparationDeg(
          { lonDeg: lon, latDeg: lat },
          { lonDeg: lon + 180, latDeg: -lat },
        ),
      ).toBe(180);
    }

    // Near antipode (1e-9 deg shy of 180)
    const nearAnti = angularSeparationDeg(
      { lonDeg: 20, latDeg: 37 },
      { lonDeg: 200, latDeg: -37 + 1e-9 },
    );
    expect(Math.abs(nearAnti - (180 - 1e-9))).toBeLessThan(1e-12);

    // Poles with null longitude/RA/azimuth
    expect(
      angularSeparationDeg({ lonDeg: null, latDeg: 90 }, { lonDeg: null, latDeg: -90 }),
    ).toBe(180);
    expect(
      angularSeparationDeg({ raDeg: null, decDeg: 90 }, { raDeg: 123, decDeg: 30 }),
    ).toBeCloseTo(60, 12);
    expect(
      angularSeparationDeg(
        { azimuthDeg: null, altitudeDeg: 90 },
        { azimuthDeg: 270, altitudeDeg: 15 },
      ),
    ).toBeCloseTo(75, 12);
  });

  it("satisfies symmetry, non-negativity, and triangle inequality over 500 random triples", () => {
    const rand = createPrng(20261217);
    for (let i = 0; i < 500; i++) {
      const a = { lonDeg: rand() * 360, latDeg: (rand() * 2 - 1) * 90 };
      const b = { lonDeg: rand() * 360, latDeg: (rand() * 2 - 1) * 90 };
      const c = { lonDeg: rand() * 360, latDeg: (rand() * 2 - 1) * 90 };

      const ab = angularSeparationDeg(a, b);
      const ba = angularSeparationDeg(b, a);
      const bc = angularSeparationDeg(b, c);
      const ac = angularSeparationDeg(a, c);

      expect(Number.isFinite(ab)).toBe(true);
      expect(ab).toBeGreaterThanOrEqual(0);
      expect(ab).toBeLessThanOrEqual(180);
      expect(Math.abs(ab - ba)).toBeLessThan(1e-12);
      expect(ac).toBeLessThanOrEqual(ab + bc + 1e-11);
    }
  });

  it("rejects malformed or out-of-range inputs", () => {
    expect(() =>
      angularSeparationDeg({ lonDeg: null, latDeg: 45 }, { lonDeg: 0, latDeg: 0 }),
    ).toThrow(SkyGeometryError);
    expect(() =>
      angularSeparationDeg({ raDeg: null, decDeg: 10 }, { raDeg: 0, decDeg: 0 }),
    ).toThrow(SkyGeometryError);
    expect(() =>
      angularSeparationDeg(
        { azimuthDeg: null, altitudeDeg: 20 },
        { azimuthDeg: 0, altitudeDeg: 0 },
      ),
    ).toThrow(SkyGeometryError);
    expect(() =>
      angularSeparationDeg({ lonDeg: 0, latDeg: 91 }, { lonDeg: 0, latDeg: 0 }),
    ).toThrow(SkyGeometryError);
    expect(() =>
      angularSeparationDeg(null as never, { lonDeg: 0, latDeg: 0 }),
    ).toThrow(SkyGeometryError);
    expect(() =>
      angularSeparationDeg({} as never, { lonDeg: 0, latDeg: 0 }),
    ).toThrow(SkyGeometryError);
  });
});

describe("3D vectors and rotation matrices", () => {
  it("converts spherical to Cartesian and back with exact pole null handling", () => {
    expect(sphericalToCartesian({ lonDeg: 0, latDeg: 0 })).toEqual([1, 0, 0]);
    expect(sphericalToCartesian({ lonDeg: 90, latDeg: 0 })).toEqual([0, 1, 0]);
    expect(sphericalToCartesian({ lonDeg: 180, latDeg: 0 })).toEqual([-1, 0, 0]);
    expect(sphericalToCartesian({ lonDeg: null, latDeg: 90 })).toEqual([0, 0, 1]);
    expect(sphericalToCartesian({ lonDeg: null, latDeg: -90, radius: 2.5 })).toEqual([
      0, 0, -2.5,
    ]);

    expect(cartesianToSpherical([0, 0, 1])).toEqual({
      lonDeg: null,
      latDeg: 90,
      radius: 1,
    });
    expect(cartesianToSpherical([0, 0, -4])).toEqual({
      lonDeg: null,
      latDeg: -90,
      radius: 4,
    });

    const rand = createPrng(424242);
    let maxErr = 0;
    for (let i = 0; i < 500; i++) {
      const lonDeg = rand() * 360;
      const latDeg = (rand() * 2 - 1) * 89.999;
      const radius = 0.5 + rand() * 10;
      const v = sphericalToCartesian({ lonDeg, latDeg, radius });
      const back = cartesianToSpherical(v);
      expect(back.lonDeg).not.toBeNull();
      const lonErr = Math.abs(signedDeltaDegrees(lonDeg, back.lonDeg!));
      const latErr = Math.abs(latDeg - back.latDeg);
      const radErr = Math.abs(radius - back.radius);
      maxErr = Math.max(maxErr, lonErr, latErr, radErr);
    }
    expect(maxErr).toBeLessThan(1e-11);
  });

  it("computes vector dot, cross, norm, and normalize accurately", () => {
    expect(dot3([1, 2, 3], [4, -5, 6])).toBe(12);
    expect(cross3([1, 0, 0], [0, 1, 0])).toEqual([0, 0, 1]);
    expect(cross3([0, 1, 0], [1, 0, 0])).toEqual([0, 0, -1]);
    expect(norm3([3, 4, 12])).toBe(13);
    expect(normalize3([0, 5, 0])).toEqual([0, 1, 0]);

    // Large magnitude vector does not overflow in norm3 / normalize3
    const huge: Vec3 = [3e200, 4e200, 0];
    expect(norm3(huge)).toBeCloseTo(5e200, -186);
    const unit = normalize3(huge);
    expect(unit[0]).toBeCloseTo(0.6, 15);
    expect(unit[1]).toBeCloseTo(0.8, 15);
    expect(unit[2]).toBe(0);
  });

  it("constructs right-handed orthogonal 3x3 rotation matrices", () => {
    expect(multiplyMat3Vec3(rotateX(90), [0, 1, 0])).toEqual([0, 0, 1]);
    expect(multiplyMat3Vec3(rotateY(90), [0, 0, 1])).toEqual([1, 0, 0]);
    expect(multiplyMat3Vec3(rotateZ(90), [1, 0, 0])).toEqual([0, 1, 0]);

    const r = multiplyMat3(multiplyMat3(rotateZ(37), rotateY(-23)), rotateX(51));
    const rt = transposeMat3(r);
    const id = multiplyMat3(r, rt);
    const expectedId: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    for (let i = 0; i < 9; i++) {
      expect(id[i]).toBeCloseTo(expectedId[i]!, 14);
    }

    // Composition: rotateZ(20) * rotateZ(35) === rotateZ(55)
    const composed = multiplyMat3(rotateZ(20), rotateZ(35));
    const direct = rotateZ(55);
    for (let i = 0; i < 9; i++) {
      expect(composed[i]).toBeCloseTo(direct[i]!, 14);
    }
  });

  it("throws typed SkyGeometryError on zero vectors and invalid inputs", () => {
    expect(() => cartesianToSpherical([0, 0, 0])).toThrow(SkyGeometryError);
    try {
      normalize3([0, 0, 0]);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(SkyGeometryError);
      expect((err as SkyGeometryError).code).toBe("ZERO_VECTOR");
    }

    expect(() => sphericalToCartesian({ lonDeg: null, latDeg: 10 })).toThrow(
      SkyGeometryError,
    );
    expect(() =>
      sphericalToCartesian({ lonDeg: 0, latDeg: 0, radius: 0 }),
    ).toThrow(SkyGeometryError);
    expect(() => sphericalToCartesian(null as never)).toThrow(SkyGeometryError);
    expect(() => dot3([1, 2] as never, [1, 2, 3])).toThrow(SkyGeometryError);
    expect(() =>
      multiplyMat3([1, 2, 3] as never, [1, 0, 0, 0, 1, 0, 0, 0, 1]),
    ).toThrow(SkyGeometryError);
    expect(() => rotateX(Number.NaN)).toThrow(SkyGeometryError);
  });
});
