import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRESSURE_HPA,
  DEFAULT_TEMPERATURE_C,
  J2000_JD,
  SkyGeometryError,
  angularSeparationDeg,
  apparentToTrueAltitudeDeg,
  earthRotationAngleDeg,
  eclipticToEquatorial,
  equatorialToEcliptic,
  equatorialToHorizontal,
  gmstIau2006Deg,
  horizontalToEquatorial,
  localSiderealTimeDeg,
  meanObliquityIau2006Deg,
  refractionBennettDeg,
  refractionSaemundssonDeg,
  trueToApparentAltitudeDeg,
} from "../src/index.js";

function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("atmospheric refraction models", () => {
  it("evaluates exact zero at zenith and deep below horizon without poles or NaN", () => {
    expect(refractionSaemundssonDeg(90)).toBe(0);
    expect(refractionBennettDeg(90)).toBe(0);
    expect(refractionSaemundssonDeg(-10)).toBe(0);
    expect(refractionBennettDeg(-10)).toBe(0);
    expect(refractionSaemundssonDeg(-90)).toBe(0);
    expect(refractionBennettDeg(-90)).toBe(0);

    // Denominator singular points of raw formulas (-5.11 and -4.4) remain smooth and finite
    for (const alt of [-5.11, -4.4, -2.5, -1, -0.5, 0, 5, 30, 60, 89.999]) {
      const rs = refractionSaemundssonDeg(alt);
      const rb = refractionBennettDeg(alt);
      expect(Number.isFinite(rs)).toBe(true);
      expect(Number.isFinite(rb)).toBe(true);
      expect(rs).toBeGreaterThanOrEqual(0);
      expect(rb).toBeGreaterThanOrEqual(0);
    }

    // Zero atmospheric pressure yields zero refraction
    expect(refractionSaemundssonDeg(0, { pressureHpa: 0 })).toBe(0);
    expect(refractionBennettDeg(0, { pressureHpa: 0 })).toBe(0);

    // Higher pressure and colder air increase refraction
    const standard = refractionSaemundssonDeg(5);
    const coldHighP = refractionSaemundssonDeg(5, {
      pressureHpa: 1050,
      temperatureC: -20,
    });
    expect(coldHighP).toBeGreaterThan(standard);
    expect(DEFAULT_PRESSURE_HPA).toBe(1010);
    expect(DEFAULT_TEMPERATURE_C).toBe(10);
  });

  it("maintains strict monotonicity and < 1e-12 deg round-trip across [-90, 90] for all models", () => {
    const models = ["none", "saemundsson", "bennett"] as const;
    const conditions = [
      { pressureHpa: 1010, temperatureC: 10 },
      { pressureHpa: 850, temperatureC: 35 },
      { pressureHpa: 2000, temperatureC: -100 },
    ];

    for (const model of models) {
      for (const cond of conditions) {
        const cfg = { model, ...cond };
        let prevApparent = -Number.POSITIVE_INFINITY;
        let maxRoundTripErr = 0;

        for (let alt = -90; alt <= 90; alt += 0.5) {
          const apparent = trueToApparentAltitudeDeg(alt, cfg);
          expect(apparent).toBeGreaterThan(prevApparent);
          prevApparent = apparent;

          const back = apparentToTrueAltitudeDeg(apparent, cfg);
          maxRoundTripErr = Math.max(maxRoundTripErr, Math.abs(back - alt));
        }

        expect(maxRoundTripErr).toBeLessThan(1e-12);
      }
    }

    // Default model round-trips accurately
    const app = trueToApparentAltitudeDeg(12.5);
    expect(app).toBeGreaterThan(12.5);
    expect(Math.abs(apparentToTrueAltitudeDeg(app) - 12.5)).toBeLessThan(1e-12);
    expect(trueToApparentAltitudeDeg(12.5, "none")).toBe(12.5);
    expect(apparentToTrueAltitudeDeg(12.5, "none")).toBe(12.5);
  });

  it("rejects out-of-range altitude, pressure, temperature, or unknown model", () => {
    expect(() => refractionSaemundssonDeg(91)).toThrow(SkyGeometryError);
    expect(() => refractionBennettDeg(-91)).toThrow(SkyGeometryError);
    expect(() => refractionSaemundssonDeg(10, { pressureHpa: -1 })).toThrow(
      SkyGeometryError,
    );
    expect(() => refractionSaemundssonDeg(10, { pressureHpa: 2001 })).toThrow(
      SkyGeometryError,
    );
    expect(() => refractionSaemundssonDeg(10, { temperatureC: -101 })).toThrow(
      SkyGeometryError,
    );
    expect(() => refractionSaemundssonDeg(10, { temperatureC: 101 })).toThrow(
      SkyGeometryError,
    );
    expect(() => refractionSaemundssonDeg(10, null as never)).toThrow(
      SkyGeometryError,
    );
    expect(() =>
      trueToApparentAltitudeDeg(10, "invalid" as never),
    ).toThrow(SkyGeometryError);
    expect(() =>
      apparentToTrueAltitudeDeg(10, { model: "invalid" as never }),
    ).toThrow(SkyGeometryError);
    expect(() => trueToApparentAltitudeDeg(10, null as never)).toThrow(
      SkyGeometryError,
    );
  });
});

describe("time scales, obliquity, and sidereal time", () => {
  it("computes J2000.0 obliquity, ERA, GMST, and LST accurately", () => {
    expect(meanObliquityIau2006Deg(J2000_JD)).toBeCloseTo(84381.406 / 3600, 12);
    expect(earthRotationAngleDeg(J2000_JD)).toBeCloseTo(
      0.779057273264 * 360,
      12,
    );
    expect(gmstIau2006Deg(J2000_JD)).toBeCloseTo(
      0.779057273264 * 360 + 0.014506 / 3600,
      12,
    );

    // Explicit jdTt accounts for Delta T
    const gmstSame = gmstIau2006Deg(J2000_JD + 10000);
    const gmstWithTt = gmstIau2006Deg(J2000_JD + 10000, J2000_JD + 10000 + 70 / 86400);
    expect(Math.abs(gmstWithTt - gmstSame)).toBeGreaterThan(0);
    expect(Math.abs(gmstWithTt - gmstSame)).toBeLessThan(1e-4);

    // East positive, West negative
    expect(localSiderealTimeDeg(100, 29)).toBe(129);
    expect(localSiderealTimeDeg(10, -77)).toBe(293);
  });

  it("rejects non-finite Julian Dates or out-of-range longitudes", () => {
    expect(() => meanObliquityIau2006Deg(Number.NaN)).toThrow(SkyGeometryError);
    expect(() => earthRotationAngleDeg(Number.POSITIVE_INFINITY)).toThrow(
      SkyGeometryError,
    );
    expect(() => gmstIau2006Deg(J2000_JD, Number.NaN)).toThrow(SkyGeometryError);
    expect(() => localSiderealTimeDeg(100, 181)).toThrow(SkyGeometryError);
    expect(() => localSiderealTimeDeg(100, -181)).toThrow(SkyGeometryError);
  });
});

describe("equatorial <-> ecliptic coordinate transformations", () => {
  it("handles equinoxes, solstices, and celestial/ecliptic poles cleanly", () => {
    const eps = meanObliquityIau2006Deg(J2000_JD);

    // Vernal equinox
    const vernal = equatorialToEcliptic({ raDeg: 0, decDeg: 0 }, eps);
    expect(vernal.lonDeg).toBe(0);
    expect(vernal.latDeg).toBe(0);

    // Summer solstice
    const summer = equatorialToEcliptic({ raDeg: 90, decDeg: eps }, eps);
    expect(summer.lonDeg).toBeCloseTo(90, 12);
    expect(summer.latDeg).toBeCloseTo(0, 12);

    // North Ecliptic Pole has equatorial coordinates (270, 90 - eps) -> lonDeg: null
    const nep = equatorialToEcliptic({ raDeg: 270, decDeg: 90 - eps }, eps);
    expect(nep.lonDeg).toBeNull();
    expect(nep.latDeg).toBe(90);

    const nepBack = eclipticToEquatorial(nep, eps);
    expect(nepBack.raDeg).toBeCloseTo(270, 12);
    expect(nepBack.decDeg).toBeCloseTo(90 - eps, 12);

    // North Celestial Pole -> ecliptic (90, 90 - eps) -> back gives raDeg: null
    const ncpEcl = equatorialToEcliptic({ raDeg: null, decDeg: 90 }, eps);
    expect(ncpEcl.lonDeg).toBeCloseTo(90, 12);
    expect(ncpEcl.latDeg).toBeCloseTo(90 - eps, 12);

    const ncpBack = eclipticToEquatorial(ncpEcl, eps);
    expect(ncpBack.raDeg).toBeNull();
    expect(ncpBack.decDeg).toBe(90);
  });

  it("round-trips 500 random points to < 1e-11 deg", () => {
    const rand = createPrng(133701);
    const eps = meanObliquityIau2006Deg(J2000_JD);
    let maxSep = 0;

    for (let i = 0; i < 500; i++) {
      const orig = { raDeg: rand() * 360, decDeg: (rand() * 2 - 1) * 90 };
      const ecl = equatorialToEcliptic(orig, eps);
      const back = eclipticToEquatorial(ecl, eps);
      const sep = angularSeparationDeg(orig, back);
      maxSep = Math.max(maxSep, sep);
    }
    expect(maxSep).toBeLessThan(1e-11);
  });

  it("rejects invalid inputs for equatorial/ecliptic transforms", () => {
    expect(() => equatorialToEcliptic(null as never, 23.4)).toThrow(
      SkyGeometryError,
    );
    expect(() => eclipticToEquatorial(null as never, 23.4)).toThrow(
      SkyGeometryError,
    );
    expect(() =>
      equatorialToEcliptic({ raDeg: 0, decDeg: 0 }, 200),
    ).toThrow(SkyGeometryError);
  });
});

describe("equatorial <-> horizontal coordinate transformations", () => {
  it("computes exact cardinal azimuths, zenith/nadir null azimuth, and parallactic angles", () => {
    const obs = {
      latitudeDeg: 40,
      longitudeDeg: 29,
      localSiderealTimeDeg: 100,
      refraction: "none" as const,
    };

    // Zenith: dec === lat, H === 0 (ra === lst)
    const zenith = equatorialToHorizontal({ raDeg: 100, decDeg: 40 }, obs);
    expect(zenith.altitudeDeg).toBe(90);
    expect(zenith.apparentAltitudeDeg).toBe(90);
    expect(zenith.refractionDeg).toBe(0);
    expect(zenith.azimuthDeg).toBeNull();
    expect(zenith.hourAngleDeg).toBe(0);
    expect(zenith.parallacticAngleDeg).toBeNull();

    // Nadir: dec === -lat, H === -180 (ra === lst + 180)
    const nadir = equatorialToHorizontal({ raDeg: 280, decDeg: -40 }, obs);
    expect(nadir.altitudeDeg).toBe(-90);
    expect(nadir.azimuthDeg).toBeNull();
    expect(nadir.parallacticAngleDeg).toBeNull();

    // Rising due East: dec === 0, H === -90 (ra === lst + 90)
    const east = equatorialToHorizontal({ raDeg: 190, decDeg: 0 }, obs);
    expect(east.altitudeDeg).toBeCloseTo(0, 12);
    expect(east.azimuthDeg).toBeCloseTo(90, 12);
    expect(east.parallacticAngleDeg).not.toBeNull();
    expect(east.parallacticAngleDeg!).toBeLessThan(0);

    // Setting due West: dec === 0, H === +90 (ra === lst - 90)
    const west = equatorialToHorizontal({ raDeg: 10, decDeg: 0 }, obs);
    expect(west.altitudeDeg).toBeCloseTo(0, 12);
    expect(west.azimuthDeg).toBeCloseTo(270, 12);
    expect(west.parallacticAngleDeg).not.toBeNull();
    expect(west.parallacticAngleDeg!).toBeCloseTo(-east.parallacticAngleDeg!, 12);

    // Transiting South of zenith: dec < lat, H === 0
    const south = equatorialToHorizontal({ raDeg: 100, decDeg: 10 }, obs);
    expect(south.altitudeDeg).toBeCloseTo(60, 12);
    expect(south.azimuthDeg).toBeCloseTo(180, 12);
    expect(south.parallacticAngleDeg).toBe(0);

    // Transiting North of zenith: dec > lat, H === 0
    const northOfZenith = equatorialToHorizontal({ raDeg: 100, decDeg: 70 }, obs);
    expect(northOfZenith.altitudeDeg).toBeCloseTo(60, 12);
    expect(northOfZenith.azimuthDeg).toBeCloseTo(0, 12);
    expect(northOfZenith.parallacticAngleDeg).toBe(-180);

    // North Celestial Pole (null raDeg and numeric raDeg)
    const ncpNull = equatorialToHorizontal({ raDeg: null, decDeg: 90 }, obs);
    expect(ncpNull.altitudeDeg).toBeCloseTo(40, 12);
    expect(ncpNull.azimuthDeg).toBeCloseTo(0, 12);
    expect(ncpNull.hourAngleDeg).toBeNull();
    expect(ncpNull.parallacticAngleDeg).toBeNull();

    // Inverse from zenith with null azimuth recovers (ra = lst, dec = lat)
    const zenithBack = horizontalToEquatorial(
      { azimuthDeg: null, altitudeDeg: 90 },
      obs,
    );
    expect(zenithBack.raDeg).toBeCloseTo(100, 12);
    expect(zenithBack.decDeg).toBeCloseTo(40, 12);
    expect(zenithBack.hourAngleDeg).toBeCloseTo(0, 12);

    // Inverse from North Celestial Pole on sky recovers dec = 90, raDeg = null
    const ncpBack = horizontalToEquatorial(
      { azimuthDeg: 0, altitudeDeg: 40 },
      obs,
    );
    expect(ncpBack.raDeg).toBeNull();
    expect(ncpBack.decDeg).toBe(90);
    expect(ncpBack.hourAngleDeg).toBeNull();
  });

  it("works cleanly at Earth's North Pole, South Pole, and Equator", () => {
    for (const lat of [-90, 0, 90]) {
      const obs = {
        latitudeDeg: lat,
        localSiderealTimeDeg: 45,
        refraction: "none" as const,
      };
      const eq = { raDeg: 120, decDeg: 25 };
      const horiz = equatorialToHorizontal(eq, obs);
      expect(Number.isFinite(horiz.altitudeDeg)).toBe(true);
      const back = horizontalToEquatorial(
        { azimuthDeg: horiz.azimuthDeg, altitudeDeg: horiz.altitudeDeg },
        obs,
      );
      expect(angularSeparationDeg(eq, back)).toBeLessThan(1e-11);
    }
  });

  it("round-trips 500 random points both geometrically and with atmospheric refraction to < 1e-11 deg", () => {
    const rand = createPrng(998877);
    let maxGeomSep = 0;
    let maxRefrSep = 0;

    for (let i = 0; i < 500; i++) {
      const eq = { raDeg: rand() * 360, decDeg: (rand() * 2 - 1) * 90 };
      const lat = (rand() * 2 - 1) * 90;
      const lst = rand() * 360;
      const model = i % 2 === 0 ? "saemundsson" : "bennett";
      const obs = {
        latitudeDeg: lat,
        localSiderealTimeDeg: lst,
        refraction: { model, pressureHpa: 1013.25, temperatureC: 15 } as const,
      };

      const horiz = equatorialToHorizontal(eq, obs);

      const backGeom = horizontalToEquatorial(
        { azimuthDeg: horiz.azimuthDeg, altitudeDeg: horiz.altitudeDeg },
        obs,
      );
      maxGeomSep = Math.max(maxGeomSep, angularSeparationDeg(eq, backGeom));

      const backRefr = horizontalToEquatorial(
        { azimuthDeg: horiz.azimuthDeg, altitudeDeg: horiz.apparentAltitudeDeg },
        { ...obs, apparentAltitude: true },
      );
      maxRefrSep = Math.max(maxRefrSep, angularSeparationDeg(eq, backRefr));
    }

    expect(maxGeomSep).toBeLessThan(1e-11);
    expect(maxRefrSep).toBeLessThan(1e-11);
  });

  it("rejects invalid observer and coordinate arguments", () => {
    const validObs = { latitudeDeg: 40, localSiderealTimeDeg: 100 };
    expect(() =>
      equatorialToHorizontal(null as never, validObs),
    ).toThrow(SkyGeometryError);
    expect(() =>
      equatorialToHorizontal({ raDeg: 0, decDeg: 0 }, null as never),
    ).toThrow(SkyGeometryError);
    expect(() =>
      equatorialToHorizontal({ raDeg: null, decDeg: 10 }, validObs),
    ).toThrow(SkyGeometryError);
    expect(() =>
      equatorialToHorizontal(
        { raDeg: 0, decDeg: 0 },
        { latitudeDeg: 95, localSiderealTimeDeg: 0 },
      ),
    ).toThrow(SkyGeometryError);
    expect(() =>
      equatorialToHorizontal(
        { raDeg: 0, decDeg: 0 },
        { latitudeDeg: 0, longitudeDeg: 185, localSiderealTimeDeg: 0 },
      ),
    ).toThrow(SkyGeometryError);

    expect(() => horizontalToEquatorial(null as never, validObs)).toThrow(
      SkyGeometryError,
    );
    expect(() =>
      horizontalToEquatorial({ azimuthDeg: 0, altitudeDeg: 0 }, null as never),
    ).toThrow(SkyGeometryError);
    expect(() =>
      horizontalToEquatorial(
        { azimuthDeg: null, altitudeDeg: 20 },
        validObs,
      ),
    ).toThrow(SkyGeometryError);
    expect(() =>
      horizontalToEquatorial(
        { azimuthDeg: 0, altitudeDeg: 10 },
        { latitudeDeg: 0, longitudeDeg: -181, localSiderealTimeDeg: 0 },
      ),
    ).toThrow(SkyGeometryError);
  });
});
