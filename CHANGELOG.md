# Changelog

All notable changes to `@selimcan/sky-geometry` are documented in this file.
This project follows Semantic Versioning 2.0.0.

## [1.0.0] - 2026-12-17

### Added
- Angle normalization (`normalizeDegrees`, `normalizeSignedDegrees`, `signedDeltaDegrees`), unit conversions (`degToRad`, `radToDeg`, `hoursToDegrees`, `degreesToHours`), and numerically stable spherical separation (`angularSeparationDeg`).
- 3D vector and matrix primitives (`sphericalToCartesian`, `cartesianToSpherical`, `dot3`, `cross3`, `norm3`, `normalize3`, `rotateX`, `rotateY`, `rotateZ`, `multiplyMat3`, `multiplyMat3Vec3`, `transposeMat3`).
- IAU 2006 mean obliquity (`meanObliquityIau2006Deg`), IAU 2000 Earth Rotation Angle (`earthRotationAngleDeg`), IAU 2006 Greenwich Mean Sidereal Time (`gmstIau2006Deg`), and Local Sidereal Time (`localSiderealTimeDeg`).
- Equatorial, ecliptic, and horizontal coordinate transformations (`equatorialToEcliptic`, `eclipticToEquatorial`, `equatorialToHorizontal`, `horizontalToEquatorial`) with explicit refraction handling and pole/zenith singularity safety.
- Atmospheric refraction models (`refractionSaemundssonDeg`, `refractionBennettDeg`, `trueToApparentAltitudeDeg`, `apparentToTrueAltitudeDeg`) supporting `"none"`, `"saemundsson"`, and `"bennett"`.
- Pure mathematical stereographic and orthographic sky map projections (`projectPoint`, `projectStereographic`, `projectOrthographic`, `unprojectPoint`, `unprojectStereographic`, `unprojectOrthographic`, `isInFieldOfView`).
- Analytical great-circle and circle clipping (`clipSphericalSegment`, `generateHorizonPolyline`, `generateAltitudeAzimuthGrid`, `generateEquatorialGrid`) and deterministic screen-space picking (`pickNearestProjectedPoint`).
