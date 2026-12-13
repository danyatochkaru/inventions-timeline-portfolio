/**
 * Generates a wheel figure as ordered rows of points on its surface.
 * Rim: torus grid (many segments around x several rows through the tube).
 * Hub: cylinder grid. Spokes: dense rows along each spoke length.
 * Total ~7000-9000 points, normalized to bounding radius = 1.
 */
export function generateWheelPoints(): Float32Array {
  const points: number[] = [];

  // Rim: torus grid in XY plane (Z is thickness/axis)
  const rimSegments = 220; // around the circle
  const rimRows = 16; // through the tube
  const rimRadius = 0.85; // major radius
  const tubeRadius = 0.08; // minor radius

  for (let i = 0; i < rimSegments; i++) {
    const theta = (i / rimSegments) * Math.PI * 2;
    for (let j = 0; j < rimRows; j++) {
      const phi = (j / rimRows) * Math.PI * 2;
      const x = (rimRadius + tubeRadius * Math.cos(phi)) * Math.cos(theta);
      const y = (rimRadius + tubeRadius * Math.cos(phi)) * Math.sin(theta);
      const z = tubeRadius * Math.sin(phi);
      points.push(x, y, z);
    }
  }

  // Hub: cylinder grid with axis along Z
  const hubSegments = 64;
  const hubRows = 10;
  const hubRadius = 0.15;
  const hubHeight = 0.1;

  for (let i = 0; i < hubSegments; i++) {
    const theta = (i / hubSegments) * Math.PI * 2;
    for (let j = 0; j < hubRows; j++) {
      const z = (j / hubRows) * hubHeight - hubHeight / 2;
      const x = hubRadius * Math.cos(theta);
      const y = hubRadius * Math.sin(theta);
      points.push(x, y, z);
    }
  }

  // Spokes: 8 spokes, dense rows along length, thin cylinder around axis
  const spokeCount = 8;
  const spokeRows = 60;
  const spokeAround = 6;
  const spokeInner = hubRadius;
  const spokeOuter = rimRadius - tubeRadius;
  const spokeThickness = 0.02;

  for (let s = 0; s < spokeCount; s++) {
    const theta = (s / spokeCount) * Math.PI * 2;
    const dirX = Math.cos(theta);
    const dirY = Math.sin(theta);

    for (let r = 0; r < spokeRows; r++) {
      const t = r / (spokeRows - 1);
      const radius = spokeInner + t * (spokeOuter - spokeInner);
      const baseX = radius * dirX;
      const baseY = radius * dirY;

      // Thin cylinder around spoke axis
      for (let a = 0; a < spokeAround; a++) {
        const phi = (a / spokeAround) * Math.PI * 2;
        const offsetX = spokeThickness * Math.cos(phi);
        const offsetY = spokeThickness * Math.sin(phi);
        const x = baseX + offsetX * dirY;
        const y = baseY - offsetX * dirX;
        const z = offsetY;
        points.push(x, y, z);
      }
    }
  }

  // Normalize to bounding radius = 1
  let maxDist = 0;
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i];
    const y = points[i + 1];
    const z = points[i + 2];
    const dist = Math.sqrt(x * x + y * y + z * z);
    if (dist > maxDist) maxDist = dist;
  }

  const scale = 1 / maxDist;
  for (let i = 0; i < points.length; i++) {
    points[i] *= scale;
  }

  return new Float32Array(points);
}