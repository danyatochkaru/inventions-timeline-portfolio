import * as THREE from "three";
import { generateWheelPoints } from "./wheelFigure";

export const POINT_COUNT = 7200;

// ── helpers ───────────────────────────────────────────────────────────

function gridPlane(
  cols: number,
  rows: number,
  fn: (u: number, v: number) => THREE.Vector3,
): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      pts.push(fn(i / (cols - 1), j / (rows - 1)));
    }
  }
  return pts;
}

function latLongSphere(
  latSegs: number,
  lonSegs: number,
  radius: number,
): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= latSegs; i++) {
    const phi = (i / latSegs) * Math.PI;
    for (let j = 0; j < lonSegs; j++) {
      const theta = (j / lonSegs) * Math.PI * 2;
      pts.push(
        new THREE.Vector3(
          radius * Math.sin(phi) * Math.cos(theta),
          radius * Math.cos(phi),
          radius * Math.sin(phi) * Math.sin(theta),
        ),
      );
    }
  }
  return pts;
}

function torus(
  majorR: number,
  minorR: number,
  majorSegs: number,
  minorSegs: number,
): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < majorSegs; i++) {
    const theta = (i / majorSegs) * Math.PI * 2;
    for (let j = 0; j < minorSegs; j++) {
      const phi = (j / minorSegs) * Math.PI * 2;
      const r = majorR + minorR * Math.cos(phi);
      pts.push(
        new THREE.Vector3(
          r * Math.cos(theta),
          r * Math.sin(theta),
          minorR * Math.sin(phi),
        ),
      );
    }
  }
  return pts;
}

function cylinderBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  segments: number,
  around: number,
): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const dir = new THREE.Vector3().subVectors(b, a);
  dir.normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(dir, up).normalize();
  const up2 = new THREE.Vector3().crossVectors(right, dir).normalize();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const center = new THREE.Vector3().lerpVectors(a, b, t);
    for (let j = 0; j < around; j++) {
      const angle = (j / around) * Math.PI * 2;
      const offset = new THREE.Vector3()
        .addScaledVector(right, radius * Math.cos(angle))
        .addScaledVector(up2, radius * Math.sin(angle));
      pts.push(center.clone().add(offset));
    }
  }
  return pts;
}

// lineArc removed (no longer used after web rewrite)

// coneTip removed (no longer used after rocket rewrite)

function flatten(pts: THREE.Vector3[]): Float32Array {
  const arr = new Float32Array(pts.length * 3);
  for (let i = 0; i < pts.length; i++) {
    arr[i * 3] = pts[i].x;
    arr[i * 3 + 1] = pts[i].y;
    arr[i * 3 + 2] = pts[i].z;
  }
  return arr;
}

function normalize(pts: THREE.Vector3[]): Float32Array {
  // Center by bbox center
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const cz = (minZ + maxZ) / 2;
  for (const p of pts) {
    p.x -= cx;
    p.y -= cy;
    p.z -= cz;
  }

  // Normalize bounding radius to 1
  let maxDist = 0;
  for (const p of pts) {
    const d = p.length();
    if (d > maxDist) maxDist = d;
  }
  const scale = 1 / maxDist;
  for (const p of pts) p.multiplyScalar(scale);

  return flatten(pts);
}

function resample(
  raw: Float32Array,
  alpha: Float32Array,
  warm: Float32Array,
  count: number,
): { positions: Float32Array; alpha: Float32Array; warm: Float32Array } {
  const rawCount = raw.length / 3;
  const out = new Float32Array(count * 3);
  const outAlpha = new Float32Array(count);
  const outWarm = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const src = Math.floor((i * rawCount) / count);
    const idx = src * 3;
    out[i * 3] = raw[idx];
    out[i * 3 + 1] = raw[idx + 1];
    out[i * 3 + 2] = raw[idx + 2];
    outAlpha[i] = alpha[src];
    outWarm[i] = warm[src];
  }
  return { positions: out, alpha: outAlpha, warm: outWarm };
}

// ── builders ──────────────────────────────────────────────────────────

function buildWheel(count: number) {
  const raw = generateWheelPoints();
  const alpha = new Float32Array(raw.length / 3).fill(1);
  const warm = new Float32Array(raw.length / 3).fill(0);
  return resample(raw, alpha, warm, count);
}

function buildBook(count: number) {
  const pts: THREE.Vector3[] = [];
  const alpha: number[] = [];
  const warm: number[] = [];
  const bookW = 1.35; // width along X
  const bookH = 1.80; // height along Y
  const bookZ = 0.34; // thickness along Z
  const cornerR = 0.09; // rounded corner radius

  // Rounded-rect boundary: given normalized corner params, return clipped x/y
  const roundRect = (x: number, y: number, w: number, h: number, r: number) => {
    const hw = w / 2;
    const hh = h / 2;
    const cx = Math.max(-hw + r, Math.min(hw - r, x));
    const cy = Math.max(-hh + r, Math.min(hh - r, y));
    const dx = x - cx;
    const dy = y - cy;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > r) {
      const scale = r / dist;
      return { x: cx + dx * scale, y: cy + dy * scale };
    }
    return { x, y };
  };

  // ── Front cover: grid XY at z=+0.17 ──
  const frontSegsX = 48;
  const frontSegsY = 68;
  const frontCover = gridPlane(frontSegsX, frontSegsY, (u, v) => {
    const xRaw = (u - 0.5) * bookW;
    const yRaw = (v - 0.5) * bookH;
    const { x, y } = roundRect(xRaw, yRaw, bookW, bookH, cornerR);
    return new THREE.Vector3(x, y, bookZ / 2);
  });
  pts.push(...frontCover);
  for (let i = 0; i < frontCover.length; i++) {
    alpha.push(1);
    warm.push(0);
  }

  // ── Back cover: grid XY at z=-0.17, alpha 0.55 ──
  const backSegsX = 48;
  const backSegsY = 68;
  const backCover = gridPlane(backSegsX, backSegsY, (u, v) => {
    const xRaw = (u - 0.5) * bookW;
    const yRaw = (v - 0.5) * bookH;
    const { x, y } = roundRect(xRaw, yRaw, bookW, bookH, cornerR);
    return new THREE.Vector3(x, y, -bookZ / 2);
  });
  pts.push(...backCover);
  for (let i = 0; i < backCover.length; i++) {
    alpha.push(0.55);
    warm.push(0);
  }

  // ── Spine: half-cylinder at x≈-0.65, axis Y ──
  const spineX = -0.58;
  const spineR = 0.17;
  const spineSegsY = 68;
  const spineSegsArc = 16;
  for (let i = 0; i <= spineSegsY; i++) {
    const t = i / spineSegsY;
    const y = (t - 0.5) * bookH;
    for (let j = 0; j <= spineSegsArc; j++) {
      const angle = -Math.PI / 2 + (j / spineSegsArc) * Math.PI; // from -90° to +90°
      const z = spineR * Math.sin(angle);
      const x = spineX - spineR * Math.cos(angle);
      pts.push(new THREE.Vector3(x, y, z));
      alpha.push(1);
      warm.push(0);
    }
  }

  // ── Page block: three faces between covers ──
  // Bottom face (y=-0.80): XZ plane from x=-0.48 to x=0.60, z from -0.13 to 0.13
  const bottomSegsX = 44;
  const bottomSegsZ = 10;
  const bottomFace = gridPlane(bottomSegsX, bottomSegsZ, (u, v) => {
    const x = -0.48 + u * 1.08;
    const z = (v - 0.5) * 0.26;
    return new THREE.Vector3(x, -0.80, z);
  });
  pts.push(...bottomFace);
  for (let i = 0; i < bottomFace.length; i++) {
    // Layers: alternate alpha by z position
    const zNorm = (i % bottomSegsZ) / bottomSegsZ;
    const isStripe = Math.floor(zNorm * 10) % 2 === 0;
    alpha.push(isStripe ? 1 : 0.55);
    warm.push(0);
  }

  // Top face (y=+0.80): XZ plane
  const topSegsX = 44;
  const topSegsZ = 10;
  const topFace = gridPlane(topSegsX, topSegsZ, (u, v) => {
    const x = -0.48 + u * 1.08;
    const z = (v - 0.5) * 0.26;
    return new THREE.Vector3(x, 0.80, z);
  });
  pts.push(...topFace);
  for (let i = 0; i < topFace.length; i++) {
    const zNorm = (i % topSegsZ) / topSegsZ;
    const isStripe = Math.floor(zNorm * 10) % 2 === 0;
    alpha.push(isStripe ? 1 : 0.55);
    warm.push(0);
  }

  // Front face (x=+0.60): YZ plane between covers
  const frontFaceSegsY = 60;
  const frontFaceSegsZ = 10;
  const frontFace = gridPlane(frontFaceSegsY, frontFaceSegsZ, (u, v) => {
    const y = (u - 0.5) * bookH;
    const z = (v - 0.5) * 0.26;
    return new THREE.Vector3(0.60, y, z);
  });
  pts.push(...frontFace);
  for (let i = 0; i < frontFace.length; i++) {
    const zNorm = (i % frontFaceSegsZ) / frontFaceSegsZ;
    const isStripe = Math.floor(zNorm * 10) % 2 === 0;
    alpha.push(isStripe ? 1 : 0.55);
    warm.push(0);
  }

  // ── Cover edges: perimeter of front/back covers with thickness ──
  const edgeSegs = 80;
  const edgeLayers = 3;
  for (let layer = 0; layer < edgeLayers; layer++) {
    const z = (layer - 1) * 0.08; // from -0.08 to +0.08
    for (let i = 0; i <= edgeSegs; i++) {
      const t = i / edgeSegs;
      const angle = t * Math.PI * 2;
      const xRaw = (bookW / 2) * Math.cos(angle);
      const yRaw = (bookH / 2) * Math.sin(angle);
      const { x, y } = roundRect(xRaw, yRaw, bookW, bookH, cornerR);
      pts.push(new THREE.Vector3(x, y, z));
      alpha.push(1);
      warm.push(0);
    }
  }

  // ── Bottom cover edge: thin strip at y≈-0.88 ──
  const bottomEdgeSegs = 40;
  for (let i = 0; i <= bottomEdgeSegs; i++) {
    const t = i / bottomEdgeSegs;
    const x = (t - 0.5) * bookW;
    pts.push(new THREE.Vector3(x, -0.88, 0));
    alpha.push(1);
    warm.push(0);
  }

  const raw = normalize(pts);
  return resample(raw, new Float32Array(alpha), new Float32Array(warm), count);
}

function buildTelescope(count: number) {
  const pts: THREE.Vector3[] = [];
  const alpha: number[] = [];
  const warm: number[] = [];
  const tubeLen = 2.2;
  const rearLen = 0.9; // distance from pivot to back end of tube
  const tubeRBack = 0.17;
  const tubeRFront = 0.19;
  const tubeSegs = 100;
  const tubeAround = 28;
  const pivot = new THREE.Vector3(0, 0.10, 0);
  const floorY = -1.15;
  const legRadius = 0.85;
  const headY = -0.1;

  // Tube: built along X axis, then rotated around pivot
  // Elevation ~38°, azimuth ~15° from +X to +Z
  const elev = (38 * Math.PI) / 180;
  const azim = (15 * Math.PI) / 180;
  const tubeRot = new THREE.Matrix4()
    .makeRotationY(azim)
    .multiply(new THREE.Matrix4().makeRotationZ(elev));

  // Main tube: rings along X axis, radius nearly constant, from -rearLen to tubeLen-rearLen
  for (let i = 0; i <= tubeSegs; i++) {
    const t = i / tubeSegs;
    const x = -rearLen + t * tubeLen;
    const r = tubeRBack + t * (tubeRFront - tubeRBack);
    for (let j = 0; j < tubeAround; j++) {
      const angle = (j / tubeAround) * Math.PI * 2;
      const p = new THREE.Vector3(x, r * Math.cos(angle), r * Math.sin(angle));
      p.applyMatrix4(tubeRot);
      p.add(pivot);
      pts.push(p);
      alpha.push(1);
      warm.push(0);
    }
  }

  // Front rim: torus at front end (x = tubeLen - rearLen)
  const frontRim = torus(tubeRFront, 0.025, 28, 6);
  for (const p of frontRim) {
    const q = new THREE.Vector3(tubeLen - rearLen + p.z, p.x, p.y);
    q.applyMatrix4(tubeRot);
    q.add(pivot);
    pts.push(q);
    alpha.push(1);
    warm.push(0);
  }

  // Back cap: polar disc at back end (x = -rearLen), radius 0.21
  const capRings = 8;
  const capAround = 24;
  for (let i = 0; i <= capRings; i++) {
    const r = (i / capRings) * 0.21;
    for (let j = 0; j < capAround; j++) {
      const angle = (j / capAround) * Math.PI * 2;
      const p = new THREE.Vector3(-rearLen, r * Math.cos(angle), r * Math.sin(angle));
      p.applyMatrix4(tubeRot);
      p.add(pivot);
      pts.push(p);
      alpha.push(1);
      warm.push(0);
    }
  }

  // Eyepiece: small cylinder along axis behind back end (from x=-rearLen backward)
  const eyeLen = 0.22;
  const eyeR = 0.055;
  const eyeSegs = 10;
  const eyeAround = 12;
  for (let i = 0; i <= eyeSegs; i++) {
    const t = i / eyeSegs;
    const x = -rearLen - t * eyeLen;
    for (let j = 0; j < eyeAround; j++) {
      const angle = (j / eyeAround) * Math.PI * 2;
      const p = new THREE.Vector3(x, eyeR * Math.cos(angle), eyeR * Math.sin(angle));
      p.applyMatrix4(tubeRot);
      p.add(pivot);
      pts.push(p);
      alpha.push(1);
      warm.push(0);
    }
  }

  // Eyepiece rim: torus at end of eyepiece (x = -rearLen - eyeLen)
  const eyeRim = torus(eyeR, 0.015, 12, 6);
  for (const p of eyeRim) {
    const q = new THREE.Vector3(-rearLen - eyeLen + p.z, p.x, p.y);
    q.applyMatrix4(tubeRot);
    q.add(pivot);
    pts.push(q);
    alpha.push(1);
    warm.push(0);
  }

  // Mount: fork under tube at pivot point
  const forkArc = cylinderBetween(
    new THREE.Vector3(pivot.x, pivot.y - 0.15, pivot.z),
    new THREE.Vector3(pivot.x, pivot.y + 0.15, pivot.z),
    0.04,
    20,
    8,
  );
  pts.push(...forkArc);
  for (let i = 0; i < forkArc.length; i++) {
    alpha.push(1);
    warm.push(0);
  }

  // Side disks: two cylinders perpendicular to tube axis at pivot
  const sideDisk1 = cylinderBetween(
    new THREE.Vector3(pivot.x, pivot.y, pivot.z - 0.15),
    new THREE.Vector3(pivot.x, pivot.y, pivot.z + 0.15),
    0.06,
    12,
    8,
  );
  const sideDisk2 = cylinderBetween(
    new THREE.Vector3(pivot.x, pivot.y, pivot.z - 0.15),
    new THREE.Vector3(pivot.x, pivot.y, pivot.z + 0.15),
    0.06,
    12,
    8,
  );
  pts.push(...sideDisk1, ...sideDisk2);
  for (let i = 0; i < sideDisk1.length + sideDisk2.length; i++) {
    alpha.push(1);
    warm.push(0);
  }

  // Vertical column: from fork down to tripod head
  const columnPts = cylinderBetween(
    new THREE.Vector3(pivot.x, pivot.y - 0.15, pivot.z),
    new THREE.Vector3(pivot.x, headY, pivot.z),
    0.05,
    20,
    8,
  );
  pts.push(...columnPts);
  for (let i = 0; i < columnPts.length; i++) {
    alpha.push(1);
    warm.push(0);
  }

  // Handles: two small cylinders on sides of column
  const handle1 = cylinderBetween(
    new THREE.Vector3(pivot.x - 0.15, pivot.y - 0.3, pivot.z),
    new THREE.Vector3(pivot.x + 0.15, pivot.y - 0.3, pivot.z),
    0.04,
    12,
    8,
  );
  const handle2 = cylinderBetween(
    new THREE.Vector3(pivot.x - 0.15, pivot.y - 0.5, pivot.z),
    new THREE.Vector3(pivot.x + 0.15, pivot.y - 0.5, pivot.z),
    0.04,
    12,
    8,
  );
  pts.push(...handle1, ...handle2);
  for (let i = 0; i < handle1.length + handle2.length; i++) {
    alpha.push(1);
    warm.push(0);
  }

  // Tripod: 3 legs from head to floor, 120° apart in XZ plane
  const azimuths = [Math.PI / 6, Math.PI / 6 + (2 * Math.PI) / 3, Math.PI / 6 + (4 * Math.PI) / 3];
  for (const az of azimuths) {
    const footX = legRadius * Math.cos(az);
    const footZ = legRadius * Math.sin(az);
    const legPts = cylinderBetween(
      new THREE.Vector3(pivot.x, headY, pivot.z),
      new THREE.Vector3(footX, floorY, footZ),
      0.05,
      120,
      8,
    );
    pts.push(...legPts);
    for (let i = 0; i < legPts.length; i++) {
      alpha.push(1);
      warm.push(0);
    }
  }

  // Cross braces: 3 cylinders between legs at 30% height, ends on leg axes
  const braceY = floorY + 0.3 * (headY - floorY);
  const rBrace = legRadius * ((headY - braceY) / (headY - floorY));
  for (let i = 0; i < 3; i++) {
    const az1 = azimuths[i];
    const az2 = azimuths[(i + 1) % 3];
    const x1 = pivot.x + rBrace * Math.cos(az1);
    const z1 = pivot.z + rBrace * Math.sin(az1);
    const x2 = pivot.x + rBrace * Math.cos(az2);
    const z2 = pivot.z + rBrace * Math.sin(az2);
    const bracePts = cylinderBetween(
      new THREE.Vector3(x1, braceY, z1),
      new THREE.Vector3(x2, braceY, z2),
      0.02,
      60,
      6,
    );
    pts.push(...bracePts);
    for (let j = 0; j < bracePts.length; j++) {
      alpha.push(1);
      warm.push(0);
    }
  }

  // Weight: vertical rectangular column from head down between legs (4 side faces)
  const weightHalf = 0.075;
  const weightLen = 0.55 * (headY - floorY);
  const weightTopY = headY;
  const weightBotY = headY - weightLen;
  const weightFaces: Array<[number, number, number, number]> = [
    [-weightHalf, -weightHalf, weightHalf, -weightHalf], // z = -weightHalf, x from -half to +half
    [-weightHalf, weightHalf, weightHalf, weightHalf], // z = +weightHalf
    [-weightHalf, -weightHalf, -weightHalf, weightHalf], // x = -weightHalf
    [weightHalf, -weightHalf, weightHalf, weightHalf], // x = +weightHalf
  ];
  for (const [x1, z1, x2, z2] of weightFaces) {
    const facePts = gridPlane(10, 26, (u, v) => {
      const x = x1 + u * (x2 - x1);
      const z = z1 + v * (z2 - z1);
      const y = weightTopY + v * (weightBotY - weightTopY);
      return new THREE.Vector3(x, y, z);
    });
    pts.push(...facePts);
    for (let i = 0; i < facePts.length; i++) {
      alpha.push(1);
      warm.push(0);
    }
  }

  const raw = normalize(pts);
  return resample(raw, new Float32Array(alpha), new Float32Array(warm), count);
}

function buildLocomotive(count: number) {
  const pts: THREE.Vector3[] = [];
  const alpha: number[] = [];
  const warm: number[] = [];

  // Boiler: horizontal cylinder along X from x=-0.45 to x=0.92, center y=0.18, radius 0.34
  const boilerX0 = -0.45;
  const boilerX1 = 0.92;
  const boilerR = 0.34;
  const boilerY = 0.18;
  const boilerRings = 84;
  const boilerAround = 28;
  for (let i = 0; i <= boilerRings; i++) {
    const t = i / boilerRings;
    const x = boilerX0 + t * (boilerX1 - boilerX0);
    for (let j = 0; j < boilerAround; j++) {
      const angle = (j / boilerAround) * Math.PI * 2;
      pts.push(
        new THREE.Vector3(
          x,
          boilerY + boilerR * Math.cos(angle),
          boilerR * Math.sin(angle),
        ),
      );
      alpha.push(1);
      warm.push(0);
    }
  }

  // Front cap: polar disc at x=0.92 in YZ plane
  const capRings = 12;
  const capAround = 32;
  for (let i = 0; i <= capRings; i++) {
    const r = (i / capRings) * boilerR;
    for (let j = 0; j < capAround; j++) {
      const angle = (j / capAround) * Math.PI * 2;
      pts.push(
        new THREE.Vector3(
          boilerX1,
          boilerY + r * Math.cos(angle),
          r * Math.sin(angle),
        ),
      );
      alpha.push(1);
      warm.push(0);
    }
  }
  // Hub circle at center of cap
  for (let j = 0; j < 16; j++) {
    const angle = (j / 16) * Math.PI * 2;
    pts.push(
      new THREE.Vector3(
        boilerX1,
        boilerY + 0.08 * Math.cos(angle),
        0.08 * Math.sin(angle),
      ),
    );
    alpha.push(1);
    warm.push(0);
  }

  // Smokestack: vertical cylinder at x=0.72, y from 0.45 to 0.90, radius 0.10-0.13 with funnel top
  const stackX = 0.72;
  const stackY0 = 0.45;
  const stackY1 = 0.90;
  const stackSegs = 20;
  const stackAround = 16;
  for (let i = 0; i <= stackSegs; i++) {
    const t = i / stackSegs;
    const y = stackY0 + t * (stackY1 - stackY0);
    // Radius: 0.10 at bottom, 0.13 at top, then funnel to 0.17
    let r = 0.10 + t * 0.03;
    if (t > 0.85) {
      r = 0.13 + (t - 0.85) * 0.4 * 0.04; // funnel expansion
    }
    for (let j = 0; j < stackAround; j++) {
      const angle = (j / stackAround) * Math.PI * 2;
      pts.push(
        new THREE.Vector3(
          stackX + r * Math.cos(angle),
          y,
          r * Math.sin(angle),
        ),
      );
      alpha.push(1);
      warm.push(0);
    }
  }
  // Torus rim at top of smokestack (XZ plane)
  const rimPts = torus(0.17, 0.02, 24, 6);
  for (const p of rimPts) {
    pts.push(new THREE.Vector3(stackX + p.x, stackY1 + p.z, p.y));
    alpha.push(1);
    warm.push(0);
  }

  // Dome: hemisphere on boiler at x~0.05
  const domeX = 0.05;
  const domeR = 0.17;
  const domePts = latLongSphere(10, 16, domeR);
  for (const p of domePts) {
    if (p.y >= 0) {
      pts.push(new THREE.Vector3(domeX + p.x, boilerY + boilerR + p.y, p.z));
      alpha.push(1);
      warm.push(0);
    }
  }

  // Cab: box x from -1.05 to -0.48, y from -0.25 to 0.72, z ±0.40
  const cabX0 = -1.05;
  const cabX1 = -0.48;
  const cabY0 = -0.25;
  const cabY1 = 0.72;
  const cabZ = 0.40;

  // Side panels (z=±0.40) with window cutout
  const sideCols = 44;
  const sideRows = 30;
  const winX0 = -0.95;
  const winX1 = -0.58;
  const winY0 = 0.10;
  const winY1 = 0.55;
  for (const sideZ of [cabZ, -cabZ]) {
    for (let i = 0; i < sideCols; i++) {
      for (let j = 0; j < sideRows; j++) {
        const x = cabX0 + (i / (sideCols - 1)) * (cabX1 - cabX0);
        const y = cabY0 + (j / (sideRows - 1)) * (cabY1 - cabY0);
        // Skip points inside window
        if (x > winX0 && x < winX1 && y > winY0 && y < winY1) continue;
        pts.push(new THREE.Vector3(x, y, sideZ));
        alpha.push(1);
        warm.push(0);
      }
    }
    // Window frame: dense border around window
    const frameSegs = 20;
    for (let i = 0; i <= frameSegs; i++) {
      const t = i / frameSegs;
      // Top edge
      pts.push(new THREE.Vector3(winX0 + t * (winX1 - winX0), winY1, sideZ));
      // Bottom edge
      pts.push(new THREE.Vector3(winX0 + t * (winX1 - winX0), winY0, sideZ));
      alpha.push(1, 1);
      warm.push(0, 0);
    }
    for (let i = 0; i <= frameSegs; i++) {
      const t = i / frameSegs;
      // Left edge
      pts.push(new THREE.Vector3(winX0, winY0 + t * (winY1 - winY0), sideZ));
      // Right edge
      pts.push(new THREE.Vector3(winX1, winY0 + t * (winY1 - winY0), sideZ));
      alpha.push(1, 1);
      warm.push(0, 0);
    }
  }

  // Back panel (x=-1.05) with window cutout
  const backCols = 24;
  const backRows = 36;
  const backWinZ0 = -0.18;
  const backWinZ1 = 0.18;
  const backWinY0 = 0.32;
  const backWinY1 = 0.60;
  for (let i = 0; i < backCols; i++) {
    for (let j = 0; j < backRows; j++) {
      const y = cabY0 + (j / (backRows - 1)) * (cabY1 - cabY0);
      const z = (i / (backCols - 1) - 0.5) * 2 * cabZ;
      // Skip points inside window
      if (z > backWinZ0 && z < backWinZ1 && y > backWinY0 && y < backWinY1) continue;
      pts.push(new THREE.Vector3(cabX0, y, z));
      alpha.push(1);
      warm.push(0);
    }
  }
  // Window frame: dense border around back window
  const backFrameSegs = 20;
  for (let i = 0; i <= backFrameSegs; i++) {
    const t = i / backFrameSegs;
    // Top edge
    pts.push(new THREE.Vector3(cabX0, backWinY1, backWinZ0 + t * (backWinZ1 - backWinZ0)));
    // Bottom edge
    pts.push(new THREE.Vector3(cabX0, backWinY0, backWinZ0 + t * (backWinZ1 - backWinZ0)));
    alpha.push(1, 1);
    warm.push(0, 0);
  }
  for (let i = 0; i <= backFrameSegs; i++) {
    const t = i / backFrameSegs;
    // Left edge
    pts.push(new THREE.Vector3(cabX0, backWinY0 + t * (backWinY1 - backWinY0), backWinZ0));
    // Right edge
    pts.push(new THREE.Vector3(cabX0, backWinY0 + t * (backWinY1 - backWinY0), backWinZ1));
    alpha.push(1, 1);
    warm.push(0, 0);
  }

  // Front panel (x=-0.48)
  const frontCols = 16;
  const frontRows = 24;
  for (let i = 0; i < frontCols; i++) {
    for (let j = 0; j < frontRows; j++) {
      const y = cabY0 + (j / (frontRows - 1)) * (cabY1 - cabY0);
      const z = (i / (frontCols - 1) - 0.5) * 2 * cabZ;
      pts.push(new THREE.Vector3(cabX1, y, z));
      alpha.push(1);
      warm.push(0);
    }
  }

  // Roof: flat plane with slight overhang
  const roofCols = 20;
  const roofRows = 12;
  for (let i = 0; i < roofCols; i++) {
    for (let j = 0; j < roofRows; j++) {
      const x = cabX0 + (i / (roofCols - 1)) * (cabX1 - cabX0);
      const z = (j / (roofRows - 1) - 0.5) * 2 * (cabZ + 0.05);
      pts.push(new THREE.Vector3(x, cabY1, z));
      alpha.push(1);
      warm.push(0);
    }
  }

  // Floor
  const floorCols = 20;
  const floorRows = 12;
  for (let i = 0; i < floorCols; i++) {
    for (let j = 0; j < floorRows; j++) {
      const x = cabX0 + (i / (floorCols - 1)) * (cabX1 - cabX0);
      const z = (j / (floorRows - 1) - 0.5) * 2 * cabZ;
      pts.push(new THREE.Vector3(x, cabY0, z));
      alpha.push(1);
      warm.push(0);
    }
  }

  // Frame: two side beams in XY plane at z=±0.34, from x=-1.05 to x=0.95, y from -0.18 to -0.40
  const frameZ = 0.34;
  const frameY0 = -0.18;
  const frameY1 = -0.40;
  const frameX0 = -1.05;
  const frameX1 = 0.95;
  for (const z of [frameZ, -frameZ]) {
    for (let i = 0; i <= 40; i++) {
      const x = frameX0 + (i / 40) * (frameX1 - frameX0);
      for (let j = 0; j <= 8; j++) {
        const y = frameY0 + (j / 8) * (frameY1 - frameY0);
        pts.push(new THREE.Vector3(x, y, z));
        alpha.push(1);
        warm.push(0);
      }
    }
  }
  // Dense bottom edge of frame
  for (let i = 0; i <= 60; i++) {
    const x = frameX0 + (i / 60) * (frameX1 - frameX0);
    pts.push(new THREE.Vector3(x, frameY1, frameZ));
    pts.push(new THREE.Vector3(x, frameY1, -frameZ));
    alpha.push(1, 1);
    warm.push(0, 0);
  }

  // Axles: cylinders along Z through each wheel center
  const wheelY = -0.86;
  const wheelZ = 0.36; // near side
  const wheels = [
    { x: -0.55, r: 0.34 },
    { x: 0.32, r: 0.20 },
    { x: 0.80, r: 0.20 },
  ];
  for (const wheel of wheels) {
    const wx = wheel.x;
    const wr = wheel.r;
    const wy = wheelY + wr; // center y
    const axlePts = cylinderBetween(
      new THREE.Vector3(wx, wy, -0.40),
      new THREE.Vector3(wx, wy, 0.40),
      0.035,
      12,
      8,
    );
    pts.push(...axlePts);
    for (let i = 0; i < axlePts.length; i++) {
      alpha.push(1);
      warm.push(0);
    }
  }

  // Suspension: vertical/diagonal struts from frame to axles
  for (const wheel of wheels) {
    const wx = wheel.x;
    const wr = wheel.r;
    const wy = wheelY + wr;
    const strutPts = cylinderBetween(
      new THREE.Vector3(wx, frameY1, wheelZ),
      new THREE.Vector3(wx, wy, wheelZ),
      0.025,
      10,
      6,
    );
    pts.push(...strutPts);
    for (let i = 0; i < strutPts.length; i++) {
      alpha.push(1);
      warm.push(0);
    }
  }

  // Boiler saddle: block between boiler bottom and frame at x=0.0..0.3
  for (let i = 0; i <= 10; i++) {
    const x = 0.0 + (i / 10) * 0.3;
    for (let j = 0; j <= 6; j++) {
      const y = -0.16 + (j / 6) * 0.04;
      pts.push(new THREE.Vector3(x, y, frameZ));
      pts.push(new THREE.Vector3(x, y, -frameZ));
      alpha.push(1, 1);
      warm.push(0, 0);
    }
  }

  // Connecting rod: horizontal cylinder at z=±0.43, y=-0.52, from big wheel to front small wheel
  for (const rodZ of [0.43, -0.43]) {
    const rodPts = cylinderBetween(
      new THREE.Vector3(-0.55, -0.52, rodZ),
      new THREE.Vector3(0.30, -0.52, rodZ),
      0.028,
      20,
      8,
    );
    pts.push(...rodPts);
    for (let i = 0; i < rodPts.length; i++) {
      alpha.push(1);
      warm.push(0);
    }
  }

  // Wheels: rim, hub, spokes — on both sides (z=+0.36 and z=-0.36)
  for (const wheel of wheels) {
    const wx = wheel.x;
    const wr = wheel.r;
    const wy = wheelY + wr;

    for (const wz of [wheelZ, -wheelZ]) {
      // Rim: torus in XY plane (axis Z)
      const rimPts = torus(wr, 0.04, 64, 6);
      for (const p of rimPts) {
        pts.push(new THREE.Vector3(wx + p.x, wy + p.y, wz + p.z));
        alpha.push(1);
        warm.push(0);
      }

      // Hub: cylinder with axis Z
      const hubPts = cylinderBetween(
        new THREE.Vector3(wx, wy, wz - 0.05),
        new THREE.Vector3(wx, wy, wz + 0.05),
        0.08,
        8,
        12,
      );
      pts.push(...hubPts);
      for (let i = 0; i < hubPts.length; i++) {
        alpha.push(1);
        warm.push(0);
      }

      // Spokes: 6 per wheel, thin cylinders from hub to rim
      for (let s = 0; s < 6; s++) {
        const angle = (s / 6) * Math.PI * 2;
        const spokeStart = new THREE.Vector3(
          wx + 0.08 * Math.cos(angle),
          wy + 0.08 * Math.sin(angle),
          wz,
        );
        const spokeEnd = new THREE.Vector3(
          wx + (wr - 0.04) * Math.cos(angle),
          wy + (wr - 0.04) * Math.sin(angle),
          wz,
        );
        const spokePts = cylinderBetween(spokeStart, spokeEnd, 0.018, 14, 4);
        pts.push(...spokePts);
        for (let i = 0; i < spokePts.length; i++) {
          alpha.push(1);
          warm.push(0);
        }
      }
    }
  }

  // Buffer beam (front bumper): horizontal box at front, x≈1.06
  const beamX = 1.06;
  const beamY0 = -0.38;
  const beamY1 = -0.14;
  const beamZ0 = -0.48;
  const beamZ1 = 0.48;
  // Front face YZ plane
  const beamSegsZ = 28;
  const beamSegsY = 12;
  for (let i = 0; i < beamSegsZ; i++) {
    for (let j = 0; j < beamSegsY; j++) {
      const z = beamZ0 + (i / (beamSegsZ - 1)) * (beamZ1 - beamZ0);
      const y = beamY0 + (j / (beamSegsY - 1)) * (beamY1 - beamY0);
      pts.push(new THREE.Vector3(beamX, y, z));
      alpha.push(1);
      warm.push(0);
    }
  }
  // Top and bottom edges (thickness from x=0.98 to x=1.06)
  const beamDepthSegs = 4;
  for (let i = 0; i <= beamDepthSegs; i++) {
    const x = 0.98 + (i / beamDepthSegs) * 0.08;
    for (let j = 0; j < beamSegsZ; j++) {
      const z = beamZ0 + (j / (beamSegsZ - 1)) * (beamZ1 - beamZ0);
      // Top edge
      pts.push(new THREE.Vector3(x, beamY1, z));
      // Bottom edge
      pts.push(new THREE.Vector3(x, beamY0, z));
      alpha.push(1, 1);
      warm.push(0, 0);
    }
  }

  // Buffers: two circular buffers on beam at z=±0.28, y≈-0.26
  for (const bz of [-0.28, 0.28]) {
    // Shaft: cylinder along +X from x=1.06 to x=1.20
    const shaftPts = cylinderBetween(
      new THREE.Vector3(1.06, -0.26, bz),
      new THREE.Vector3(1.20, -0.26, bz),
      0.04,
      12,
      8,
    );
    pts.push(...shaftPts);
    for (let i = 0; i < shaftPts.length; i++) {
      alpha.push(1);
      warm.push(0);
    }
    // Head: disc at x=1.20..1.25, radius 0.095
    const headRings = 6;
    const headAround = 16;
    for (let i = 0; i <= headRings; i++) {
      const r = (i / headRings) * 0.095;
      for (let j = 0; j < headAround; j++) {
        const angle = (j / headAround) * Math.PI * 2;
        pts.push(
          new THREE.Vector3(
            1.22,
            -0.26 + r * Math.cos(angle),
            bz + r * Math.sin(angle),
          ),
        );
        alpha.push(1);
        warm.push(0);
      }
    }
  }

  // Coupling ring: small torus under beam center at y≈-0.40
  const ringPts = torus(0.06, 0.015, 16, 6);
  for (const p of ringPts) {
    pts.push(new THREE.Vector3(beamX + p.x, -0.40 + p.y, p.z));
    alpha.push(1);
    warm.push(0);
  }

  const raw = normalize(pts);
  return resample(raw, new Float32Array(alpha), new Float32Array(warm), count);
}

function buildBulb(count: number) {
  const pts: THREE.Vector3[] = [];
  const alpha: number[] = [];
  const warm: number[] = [];

  // Glass bulb: lathe profile rotated around Y
  const profileSegs = 48;
  const aroundSegs = 64;
  for (let i = 0; i <= profileSegs; i++) {
    const t = i / profileSegs;
    // Spherical part (75% of height) then narrowing to neck
    let y: number;
    let r: number;
    if (t < 0.75) {
      // Spherical top: center y=0.28, radius 0.62
      const angle = (t / 0.75) * Math.PI; // 0..PI from top to equator
      y = 0.28 + 0.62 * Math.cos(angle);
      r = 0.62 * Math.sin(angle);
    } else {
      // Narrowing to neck at y=-0.28, r=0.20
      const neckT = (t - 0.75) / 0.25;
      y = -0.28 - neckT * 0.07;
      r = 0.20 + neckT * 0.07;
    }
    for (let j = 0; j < aroundSegs; j++) {
      const angle = (j / aroundSegs) * Math.PI * 2;
      pts.push(new THREE.Vector3(r * Math.cos(angle), y, r * Math.sin(angle)));
      alpha.push(0.5); // glass: semi-transparent
      warm.push(0);
    }
  }

  // Filament: W/M zigzag path
  const filamentPath: THREE.Vector3[] = [];
  const zigZagSegs = 240;
  for (let i = 0; i <= zigZagSegs; i++) {
    const t = i / zigZagSegs;
    // 4 zigzag segments from y=0.05 to y=0.48
    const y = 0.05 + t * 0.43;
    const zigPhase = (t * 4) % 1;
    const x = 0.22 * Math.sin(zigPhase * Math.PI * 2);
    filamentPath.push(new THREE.Vector3(x, y, 0));
  }
  // Tube around filament path: 6 points per segment, radius 0.016
  for (let i = 0; i < filamentPath.length; i++) {
    const p = filamentPath[i];
    for (let j = 0; j < 6; j++) {
      const angle = (j / 6) * Math.PI * 2;
      pts.push(
        new THREE.Vector3(
          p.x + 0.016 * Math.cos(angle),
          p.y,
          0.016 * Math.sin(angle),
        ),
      );
      alpha.push(1);
      warm.push(1); // filament: warm amber
    }
  }

  // Holders: two thin cylinders from base to filament start points
  const holder1 = cylinderBetween(
    new THREE.Vector3(-0.14, -0.35, 0),
    new THREE.Vector3(-0.14, 0.05, 0),
    0.012,
    20,
    4,
  );
  const holder2 = cylinderBetween(
    new THREE.Vector3(0.14, -0.35, 0),
    new THREE.Vector3(0.14, 0.05, 0),
    0.012,
    20,
    4,
  );
  pts.push(...holder1, ...holder2);
  for (let i = 0; i < holder1.length + holder2.length; i++) {
    alpha.push(1);
    warm.push(0);
  }

  // Base: cylinder-cone from y=-0.30 (r=0.21) to y=-0.80 (r=0.16)
  const baseSegs = 26;
  const baseAround = 24;
  for (let i = 0; i <= baseSegs; i++) {
    const t = i / baseSegs;
    const y = -0.30 - t * 0.50;
    const r = 0.21 - t * 0.05;
    for (let j = 0; j < baseAround; j++) {
      const angle = (j / baseAround) * Math.PI * 2;
      pts.push(new THREE.Vector3(r * Math.cos(angle), y, r * Math.sin(angle)));
      alpha.push(1);
      warm.push(0);
    }
  }

  // Thread rings: 4 tori in XZ plane
  const threadYs = [-0.38, -0.50, -0.62, -0.72];
  for (const y of threadYs) {
    const ringPts = torus(0.21, 0.02, 36, 5);
    for (const p of ringPts) {
      pts.push(new THREE.Vector3(p.x, y + p.z, p.y));
      alpha.push(1);
      warm.push(0);
    }
  }

  // Bottom disc: flat XZ plane at y=-0.82, radius 0.16 (matches base bottom ring)
  const discRings = 6;
  const discAround = 24;
  for (let i = 0; i <= discRings; i++) {
    const r = (i / discRings) * 0.16;
    for (let j = 0; j < discAround; j++) {
      const angle = (j / discAround) * Math.PI * 2;
      pts.push(new THREE.Vector3(r * Math.cos(angle), -0.82, r * Math.sin(angle)));
      alpha.push(1);
      warm.push(0);
    }
  }

  const raw = normalize(pts);
  return resample(raw, new Float32Array(alpha), new Float32Array(warm), count);
}

function buildAirplane(count: number) {
  const pts: THREE.Vector3[] = [];
  const alpha: number[] = [];
  const warm: number[] = [];

  const push = (p: THREE.Vector3) => {
    pts.push(p);
    alpha.push(1);
    warm.push(0);
  };

  // ── 1. MAIN WINGS (upper/lower), gap ~0.33 ──────────────────────────
  // Span X -1.6..1.6, chord Z +0.45 (LE) .. -0.45 (TE).
  // Upper y=+0.28, lower y=-0.05. Camber hump ~0.05, droop at tips (~-0.07).
  const wingSpan = 1.6;
  const wingLE = 0.45;
  const wingTE = -0.45;
  const wingCols = 84;
  const wingRows = 24;
  for (const wingY of [0.28, -0.05]) {
    for (let i = 0; i < wingCols; i++) {
      const u = i / (wingCols - 1);
      const x = -wingSpan + u * wingSpan * 2;
      const xNorm = Math.abs(x) / wingSpan; // 0 center, 1 tip
      // Droop: tips lower than center by ~0.07
      const droop = -0.07 * xNorm * xNorm;
      for (let j = 0; j < wingRows; j++) {
        const v = j / (wingRows - 1);
        const z = wingLE + v * (wingTE - wingLE);
        // Camber hump ~0.05 at mid-chord (LE above TE)
        const camber = 0.05 * Math.sin(v * Math.PI);
        // Elliptical tip rounding: cut corners near span ends
        if (xNorm > 0.86) {
          const edge = (xNorm - 0.86) / 0.14;
          const zNorm = Math.abs(z) / Math.abs(wingLE);
          if (zNorm > 1 - edge * edge * 0.5) continue;
        }
        push(new THREE.Vector3(x, wingY + droop + camber, z));
      }
    }
  }

  // ── 2. STRUTS between wings ─────────────────────────────────────────
  // Vertical cylinders at z=±0.30, x=±0.30,±0.62,±0.94,±1.26,±1.52, y -0.05..+0.28
  const strutXs = [-1.52, -1.26, -0.94, -0.62, -0.30, 0.30, 0.62, 0.94, 1.26, 1.52];
  for (const sx of strutXs) {
    for (const sz of [-0.30, 0.30]) {
      const cyl = cylinderBetween(
        new THREE.Vector3(sx, -0.05, sz),
        new THREE.Vector3(sx, 0.28, sz),
        0.012,
        14,
        5,
      );
      for (const p of cyl) push(p);
    }
  }
  // Diagonal cross-cables between adjacent strut stations (front & rear planes)
  for (let k = 0; k < strutXs.length - 1; k++) {
    const x0 = strutXs[k];
    const x1 = strutXs[k + 1];
    for (const sz of [-0.30, 0.30]) {
      // Cross: top of left -> bottom of right, and bottom of left -> top of right
      const c1 = cylinderBetween(
        new THREE.Vector3(x0, 0.28, sz),
        new THREE.Vector3(x1, -0.05, sz),
        0.008,
        18,
        4,
      );
      const c2 = cylinderBetween(
        new THREE.Vector3(x0, -0.05, sz),
        new THREE.Vector3(x1, 0.28, sz),
        0.008,
        18,
        4,
      );
      for (const p of c1) push(p);
      for (const p of c2) push(p);
    }
  }

  // ── 3. FRONT ELEVATOR RUDDER: two small planes stacked at front ────
  // Elliptical plan, center z≈+1.02, span X ±0.55, chord Z 0.36, y=+0.14 and y=-0.04.
  const elvZ = 1.02;
  const elvChord = 0.36;
  const elvCols = 40;
  const elvRows = 14;
  for (const elvY of [0.14, -0.04]) {
    for (let i = 0; i < elvCols; i++) {
      const u = i / (elvCols - 1);
      const x = -0.55 + u * 1.10;
      const xNorm = Math.abs(x) / 0.55; // 0 center, 1 tip
      for (let j = 0; j < elvRows; j++) {
        const v = j / (elvRows - 1);
        const z = elvZ + (v - 0.5) * elvChord;
        // Elliptical plan: taper chord toward tips, rounded LE
        const taper = Math.sqrt(Math.max(0, 1 - xNorm * xNorm * 0.85));
        const zHalf = (elvChord / 2) * taper;
        if (Math.abs(z - elvZ) > zHalf) continue;
        push(new THREE.Vector3(x, elvY, z));
      }
    }
  }
  // Forward booms: from wing LE (x=±0.28) forward to elevator, converge to rudder
  for (const bx of [-0.28, 0.28]) {
    for (const by of [0.14, -0.04]) {
      const boom = cylinderBetween(
        new THREE.Vector3(bx, by, wingLE),
        new THREE.Vector3(bx * 0.4, by, elvZ),
        0.014,
        12,
        5,
      );
      for (const p of boom) push(p);
    }
  }
  // Long cables from elevator tips back to main wing LE at x≈±1.1
  for (const ex of [-0.55, 0.55]) {
    for (const wx of [-1.1, 1.1]) {
      const cable = cylinderBetween(
        new THREE.Vector3(ex, 0.05, elvZ),
        new THREE.Vector3(wx, 0.28, wingLE),
        0.008,
        18,
        4,
      );
      for (const p of cable) push(p);
    }
  }
  // Struts between the two elevator planes (sides)
  for (const sx of [-0.50, 0.50]) {
    const link = cylinderBetween(
      new THREE.Vector3(sx, -0.04, elvZ),
      new THREE.Vector3(sx, 0.14, elvZ),
      0.012,
      10,
      5,
    );
    for (const p of link) push(p);
  }

  // ── 4. REAR PROPELLERS: two pusher screws between wings at rear ────
  // Centers x=±0.42, y≈+0.12, z≈-0.55. Hub + 2 blades in XY plane.
  const propXs = [-0.42, 0.42];
  for (const px of propXs) {
    const hub = latLongSphere(6, 10, 0.045);
    for (const p of hub) push(new THREE.Vector3(px + p.x, 0.12 + p.y, -0.55 + p.z));
    // Two blades in XY plane, angles ±30° from vertical, mirrored per side
    const bladeAngle = px < 0 ? (30 * Math.PI) / 180 : -(30 * Math.PI) / 180;
    const bladeSegs = 30;
    const bladeWidth = 8;
    for (const dir of [1, -1]) {
      for (let i = 0; i <= bladeSegs; i++) {
        const t = i / bladeSegs;
        const len = (t - 0.15) * 0.42 * dir; // length ~0.42 from hub
        const ly = len * Math.cos(bladeAngle);
        const lx = len * Math.sin(bladeAngle);
        for (let j = 0; j <= bladeWidth; j++) {
          const wt = j / bladeWidth;
          const w = (wt - 0.5) * 0.11;
          // Taper blade ends
          let ww = w;
          if (i < 3 || i > bladeSegs - 3) ww *= 0.6;
          // Offset perpendicular in XY plane (width along Z-ish)
          const ox = -Math.sin(bladeAngle) * ww;
          const oy = Math.cos(bladeAngle) * ww;
          push(new THREE.Vector3(px + lx + ox, 0.12 + ly + oy, -0.55));
        }
      }
    }
    // Shaft cylinder forward toward engine/frame
    const shaft = cylinderBetween(
      new THREE.Vector3(px, 0.12, -0.55),
      new THREE.Vector3(px, 0.12, -0.05),
      0.012,
      8,
      5,
    );
    for (const p of shaft) push(p);
  }

  // ── 5. CENTER FRAME + PILOT + ENGINE ────────────────────────────────
  // Longitudinal beams along Z at x=±0.15, lower-wing level (y=-0.05)
  for (const fx of [-0.15, 0.15]) {
    const beam = cylinderBetween(
      new THREE.Vector3(fx, -0.05, elvZ),
      new THREE.Vector3(fx, -0.05, -0.70),
      0.014,
      20,
      5,
    );
    for (const p of beam) push(p);
  }
  // Pilot: stretched capsule (lat/long sphere scaled in Z) on lower wing, head +Z
  const pilot = latLongSphere(10, 14, 0.09);
  for (const p of pilot) {
    push(new THREE.Vector3(p.x * 0.7, 0.02 + p.y * 0.5, p.z * 1.6));
  }
  // Engine block on lower wing, right of pilot (x≈+0.30, z≈-0.05)
  const engine = gridPlane(10, 8, (u, v) =>
    new THREE.Vector3(0.24 + u * 0.14, -0.02 + v * 0.10, -0.12 + v * 0.14),
  );
  for (const p of engine) push(p);
  // Small vertical radiator cylinder in front of engine
  const radiator = cylinderBetween(
    new THREE.Vector3(0.30, -0.02, 0.02),
    new THREE.Vector3(0.30, 0.10, 0.02),
    0.02,
    8,
    6,
  );
  for (const p of radiator) push(p);

  // ── 6. REAR RUDDER: two vertical fins on booms behind wings ────────
  // YZ planes at x=±0.18, z -0.78..-1.22, y -0.12..+0.42, rounded top corners
  for (const rx of [-0.18, 0.18]) {
    const finCols = 20;
    const finRows = 24;
    for (let i = 0; i < finCols; i++) {
      const u = i / (finCols - 1);
      const z = -0.78 + u * (-1.22 - -0.78);
      const zNorm = (z + 1.22) / 0.44; // 0 rear, 1 front
      for (let j = 0; j < finRows; j++) {
        const v = j / (finRows - 1);
        const y = -0.12 + v * 0.54;
        // Rounded top corners
        if (y > 0.30) {
          const top = (y - 0.30) / 0.12;
          if (zNorm < 1 - top * top * 0.7) continue;
        }
        push(new THREE.Vector3(rx, y, z));
      }
    }
    // Boom cylinder from rear wing LE back to fin
    const boom = cylinderBetween(
      new THREE.Vector3(rx, -0.05, wingTE),
      new THREE.Vector3(rx, -0.05, -1.10),
      0.012,
      10,
      5,
    );
    for (const p of boom) push(p);
  }

  const raw = normalize(pts);
  return resample(raw, new Float32Array(alpha), new Float32Array(warm), count);
}

function buildDNA(count: number) {
  const pts: THREE.Vector3[] = [];
  const alpha: number[] = [];
  const warm: number[] = [];
  const height = 1.9;
  const radius = 0.4;
  const turns = 2;

  // Two helices
  for (let strand = 0; strand < 2; strand++) {
    const phase = strand * Math.PI;
    for (let i = 0; i <= 100; i++) {
      const t = i / 100;
      const angle = t * turns * Math.PI * 2 + phase;
      const y = (t - 0.5) * height;
      // Small tube around each strand
      for (let j = 0; j < 8; j++) {
        const tubeAngle = (j / 8) * Math.PI * 2;
        const tubeR = 0.03;
        const cx = radius * Math.cos(angle);
        const cz = radius * Math.sin(angle);
        pts.push(
          new THREE.Vector3(
            cx + tubeR * Math.cos(tubeAngle),
            y,
            cz + tubeR * Math.sin(tubeAngle),
          ),
        );
        alpha.push(1);
        warm.push(0);
      }
    }
  }

  // Rungs: every ~1/14 height
  const rungCount = 14;
  for (let r = 0; r < rungCount; r++) {
    const t = (r + 0.5) / rungCount;
    const angle1 = t * turns * Math.PI * 2;
    const angle2 = angle1 + Math.PI;
    const y = (t - 0.5) * height;
    const x1 = radius * Math.cos(angle1);
    const z1 = radius * Math.sin(angle1);
    const x2 = radius * Math.cos(angle2);
    const z2 = radius * Math.sin(angle2);

    // Line of points between strands
    for (let i = 0; i <= 10; i++) {
      const lt = i / 10;
      const x = x1 + (x2 - x1) * lt;
      const z = z1 + (z2 - z1) * lt;
      pts.push(new THREE.Vector3(x, y, z));
      alpha.push(1);
      warm.push(0);
    }
  }

  const raw = normalize(pts);
  return resample(raw, new Float32Array(alpha), new Float32Array(warm), count);
}

function buildRocket(count: number) {
  const pts: THREE.Vector3[] = [];
  const alpha: number[] = [];
  const warm: number[] = [];
  const bodyR = 0.27;
  const bodyYStart = -0.55;
  const bodyYEnd = 0.45;
  const noseYEnd = 0.95;
  const noseR = 0.04;
  const nozzleYEnd = -0.78;
  const nozzleRStart = 0.16;
  const nozzleREnd = 0.10;

  // Body: cylinder from y=-0.55 to y=0.45
  for (let i = 0; i <= 84; i++) {
    const t = i / 84;
    const y = bodyYStart + t * (bodyYEnd - bodyYStart);
    for (let j = 0; j < 26; j++) {
      const angle = (j / 26) * Math.PI * 2;
      pts.push(
        new THREE.Vector3(
          bodyR * Math.cos(angle),
          y,
          bodyR * Math.sin(angle),
        ),
      );
      alpha.push(1);
      warm.push(0);
    }
  }

  // Nose: cone from y=0.45 (r=0.27) to y=0.95, radius shrinks to 0.04
  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    const y = bodyYEnd + t * (noseYEnd - bodyYEnd);
    const r = bodyR + t * (noseR - bodyR);
    for (let j = 0; j < 26; j++) {
      const angle = (j / 26) * Math.PI * 2;
      pts.push(
        new THREE.Vector3(
          r * Math.cos(angle),
          y,
          r * Math.sin(angle),
        ),
      );
      alpha.push(1);
      warm.push(0);
    }
  }

  // Nose tip: small sphere at top
  const tipPts = latLongSphere(8, 12, 0.055);
  for (const p of tipPts) {
    pts.push(new THREE.Vector3(p.x, noseYEnd + p.y, p.z));
    alpha.push(1);
    warm.push(0);
  }

  // Porthole: torus on front surface (+Z) at y=0.15
  const portholeY = 0.15;
  const portholeR = 0.105;
  const portholeTube = 0.018;
  const portholePts = torus(portholeR, portholeTube, 36, 6);
  for (const p of portholePts) {
    pts.push(new THREE.Vector3(p.x, p.y + portholeY, p.z + bodyR));
    alpha.push(1);
    warm.push(0);
  }

  // Porthole disc: polar grid inside torus
  for (let ring = 0; ring <= 6; ring++) {
    const r = (ring / 6) * portholeR;
    for (let j = 0; j < 24; j++) {
      const angle = (j / 24) * Math.PI * 2;
      pts.push(
        new THREE.Vector3(
          r * Math.cos(angle),
          r * Math.sin(angle) + portholeY,
          bodyR,
        ),
      );
      alpha.push(1);
      warm.push(0);
    }
  }

  // Ring bands: 2 tori around body at y=-0.15 and y=0.30
  for (const y of [-0.15, 0.30]) {
    const bandPts = torus(bodyR + 0.005, 0.015, 24, 8);
    for (const p of bandPts) {
      pts.push(new THREE.Vector3(p.x, y + p.z, p.y));
      alpha.push(1);
      warm.push(0);
    }
  }

  // Fins: 3 swept fins in radial-vertical planes
  // Directions: two front-side (±0.85, 0, +0.35 normalized), one rear (0,0,-1)
  const finDirs = [
    new THREE.Vector3(0.85, 0, 0.35).normalize(),
    new THREE.Vector3(-0.85, 0, 0.35).normalize(),
    new THREE.Vector3(0, 0, -1),
  ];
  for (const dir of finDirs) {
    const tangent = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    for (let layer = -1; layer <= 1; layer += 2) {
      const offset = tangent.clone().multiplyScalar(layer * 0.012);
      for (let u = 0; u <= 28; u++) {
        const uNorm = u / 28;
        const r = 0.24 + uNorm * 0.34;
        for (let v = 0; v <= 22; v++) {
          const vNorm = v / 22;
          const y = -0.62 + vNorm * 0.57;
          // Swept shape: top outer corner cut by diagonal
          const maxV = 1 - (r - 0.24) / 0.34 * 0.6;
          if (vNorm > maxV) continue;
          pts.push(
            new THREE.Vector3(
              dir.x * r + offset.x,
              y,
              dir.z * r + offset.z,
            ),
          );
          alpha.push(1);
          warm.push(0);
        }
      }
    }
  }

  // Nozzle: truncated cone from y=-0.55 to y=-0.78
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const y = bodyYStart + t * (nozzleYEnd - bodyYStart);
    const r = nozzleRStart + t * (nozzleREnd - nozzleRStart);
    for (let j = 0; j < 20; j++) {
      const angle = (j / 20) * Math.PI * 2;
      pts.push(
        new THREE.Vector3(
          r * Math.cos(angle),
          y,
          r * Math.sin(angle),
        ),
      );
      alpha.push(1);
      warm.push(0);
    }
  }

  // Nozzle disc: polar grid at y=-0.78
  for (let ring = 0; ring <= 4; ring++) {
    const r = (ring / 4) * nozzleREnd;
    for (let j = 0; j < 16; j++) {
      const angle = (j / 16) * Math.PI * 2;
      pts.push(new THREE.Vector3(r * Math.cos(angle), nozzleYEnd, r * Math.sin(angle)));
      alpha.push(1);
      warm.push(0);
    }
  }

  const raw = normalize(pts);
  return resample(raw, new Float32Array(alpha), new Float32Array(warm), count);
}

function buildWeb(count: number) {
  const pts: THREE.Vector3[] = [];
  const alpha: number[] = [];
  const warm: number[] = [];

  // Sphere: lat/long, dense
  const sphereSegs = 44;
  const sphereAround = 80;
  for (let i = 0; i <= sphereSegs; i++) {
    const phi = (i / sphereSegs) * Math.PI;
    for (let j = 0; j < sphereAround; j++) {
      const theta = (j / sphereAround) * Math.PI * 2;
      pts.push(
        new THREE.Vector3(
          Math.sin(phi) * Math.cos(theta),
          Math.cos(phi),
          Math.sin(phi) * Math.sin(theta),
        ),
      );
      alpha.push(0.75); // sphere background
      warm.push(0);
    }
  }

  // 14 deterministic nodes: Fibonacci sphere
  const nodes: THREE.Vector3[] = [];
  for (let i = 0; i < 14; i++) {
    const phi = Math.acos(1 - (2 * i + 1) / 14);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    nodes.push(
      new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta),
        Math.cos(phi),
        Math.sin(phi) * Math.sin(theta),
      ),
    );
  }

  // Small spherical cluster at each node
  for (const node of nodes) {
    const clusterPts = latLongSphere(6, 10, 0.06);
    for (const p of clusterPts) {
      pts.push(node.clone().add(p));
      alpha.push(1);
      warm.push(0);
    }
  }

  // 12 arcs between node pairs (slerp along great circle)
  const arcPairs = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5],
    [5, 6],
    [6, 7],
    [7, 8],
    [8, 9],
    [9, 10],
    [10, 11],
    [11, 12],
  ];
  for (const [a, b] of arcPairs) {
    const start = nodes[a];
    const end = nodes[b];
    const segments = 80;
    const around = 4;
    // Slerp along great circle, radius slightly above surface
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const slerp = new THREE.Vector3().copy(start).lerp(end, t).normalize();
      const r = 1.02 + 0.06 * Math.sin(t * Math.PI); // arc above surface
      const center = slerp.clone().multiplyScalar(r);
      for (let j = 0; j < around; j++) {
        const angle = (j / around) * Math.PI * 2;
        const tubeR = 0.015;
        pts.push(
          new THREE.Vector3(
            center.x + tubeR * Math.cos(angle),
            center.y + tubeR * Math.sin(angle),
            center.z,
          ),
        );
        alpha.push(1);
        warm.push(0);
      }
    }
  }

  const raw = normalize(pts);
  return resample(raw, new Float32Array(alpha), new Float32Array(warm), count);
}

function buildSmartphone(count: number) {
  const pts: THREE.Vector3[] = [];
  const alpha: number[] = [];
  const warm: number[] = [];
  const w = 0.95;
  const h = 1.80;
  const d = 0.11;
  const cornerR = 0.17;
  const zFront = d / 2;
  const zBack = -d / 2;

  // Helper: rounded rect boundary check
  const inRoundedRect = (x: number, y: number, w: number, h: number, r: number) => {
    const cx = Math.max(Math.abs(x) - (w / 2 - r), 0);
    const cy = Math.max(Math.abs(y) - (h / 2 - r), 0);
    return cx * cx + cy * cy <= r * r;
  };

  // Screen area: rounded rect inset from body edges
  const screenW = w - 2 * 0.09; // left/right margin 0.09
  const screenH = h - 0.16 - 0.34; // top margin 0.16 (speaker), bottom margin 0.34 (Home)
  const screenY = (0.16 - 0.34) / 2; // center offset: screen is shifted down
  const screenR = 0.10;

  // Front face: grid in XY, only inside rounded rect
  const frontPts = gridPlane(44, 84, (u, v) => {
    const x = (u - 0.5) * w;
    const y = (v - 0.5) * h;
    return new THREE.Vector3(x, y, zFront);
  });
  for (const p of frontPts) {
    if (inRoundedRect(p.x, p.y, w, h, cornerR)) {
      pts.push(p);
      const inScreen = inRoundedRect(p.x, p.y - screenY, screenW, screenH, screenR);
      alpha.push(inScreen ? 0.15 : 0.45);
      warm.push(0);
    }
  }

  // Icons: 4 columns x 5 rows grid inside screen
  const iconCols = 4;
  const iconRows = 5;
  const iconW = screenW / iconCols;
  const iconH = screenH / iconRows;
  const iconPad = 0.18; // 18% padding
  for (let col = 0; col < iconCols; col++) {
    for (let row = 0; row < iconRows; row++) {
      const cx = (col + 0.5) * iconW - screenW / 2;
      const cy = (row + 0.5) * iconH - screenH / 2 + screenY;
      const halfW = (iconW * (1 - iconPad)) / 2;
      const halfH = (iconH * (1 - iconPad)) / 2;
      // Grid inside icon
      const iconPts = gridPlane(6, 6, (u, v) => {
        const x = cx + (u - 0.5) * 2 * halfW;
        const y = cy + (v - 0.5) * 2 * halfH;
        return new THREE.Vector3(x, y, zFront);
      });
      for (const p of iconPts) {
        pts.push(p);
        alpha.push(1);
        warm.push(0);
      }
    }
  }

  // Home button: torus ring + polar disc at y≈-0.62
  const homeY = -0.62;
  const homeR = 0.105;
  const homeTube = 0.018;
  const homeRing = torus(homeR, homeTube, 36, 6);
  for (const p of homeRing) {
    pts.push(new THREE.Vector3(p.x, p.y + homeY, zFront + p.z));
    alpha.push(1);
    warm.push(0);
  }
  // Home disc: polar grid
  for (let ring = 0; ring <= 4; ring++) {
    const r = (ring / 4) * (homeR - homeTube);
    for (let j = 0; j < 16; j++) {
      const angle = (j / 16) * Math.PI * 2;
      pts.push(new THREE.Vector3(r * Math.cos(angle), homeY + r * Math.sin(angle), zFront + 0.002));
      alpha.push(0.85);
      warm.push(0);
    }
  }

  // Speaker: short horizontal row at y≈+0.74
  for (let i = 0; i <= 14; i++) {
    const x = (i / 14 - 0.5) * 0.26;
    pts.push(new THREE.Vector3(x, 0.74, zFront));
    alpha.push(1);
    warm.push(0);
  }

  // Back face: grid in XY, only inside rounded rect
  const backPts = gridPlane(44, 84, (u, v) => {
    const x = (u - 0.5) * w;
    const y = (v - 0.5) * h;
    return new THREE.Vector3(x, y, zBack);
  });
  for (const p of backPts) {
    if (inRoundedRect(p.x, p.y, w, h, cornerR)) {
      pts.push(p);
      alpha.push(0.35);
      warm.push(0);
    }
  }

  // Back camera: torus ring + polar disc at left top corner (x≈-0.28, y≈+0.62)
  const camX = -0.28;
  const camY = 0.62;
  const camR = 0.09;
  const camTube = 0.015;
  const camRing = torus(camR, camTube, 32, 6);
  for (const p of camRing) {
    pts.push(new THREE.Vector3(camX + p.x, camY + p.y, zBack - p.z));
    alpha.push(0.35);
    warm.push(0);
  }
  // Camera lens: polar grid
  for (let ring = 0; ring <= 4; ring++) {
    const r = (ring / 4) * (camR - camTube);
    for (let j = 0; j < 16; j++) {
      const angle = (j / 16) * Math.PI * 2;
      pts.push(new THREE.Vector3(camX + r * Math.cos(angle), camY + r * Math.sin(angle), zBack - 0.002));
      alpha.push(0.35);
      warm.push(0);
    }
  }

  // Steel ribbon edge: perimeter rows along thickness (3 layers), rounded corners
  const edgeSegs = 120;
  const cornerArcSegs = 12; // segments per corner arc
  for (let layer = 0; layer <= 2; layer++) {
    const z = zBack + (layer / 2) * d;
    for (let i = 0; i < edgeSegs; i++) {
      const t = i / edgeSegs;
      // Top edge (straight part between corners)
      const topX = (t - 0.5) * (w - 2 * cornerR);
      pts.push(new THREE.Vector3(topX, h / 2, z));
      // Bottom edge (straight part between corners)
      pts.push(new THREE.Vector3(topX, -h / 2, z));
      // Left edge (straight part between corners)
      const leftY = (t - 0.5) * (h - 2 * cornerR);
      pts.push(new THREE.Vector3(-w / 2, leftY, z));
      // Right edge (straight part between corners)
      pts.push(new THREE.Vector3(w / 2, leftY, z));
    }
    // Corner arcs: 4 corners, each with cornerArcSegs points
    const corners = [
      { cx: w / 2 - cornerR, cy: h / 2 - cornerR, startAngle: 0, endAngle: Math.PI / 2 }, // top-right
      { cx: -w / 2 + cornerR, cy: h / 2 - cornerR, startAngle: Math.PI / 2, endAngle: Math.PI }, // top-left
      { cx: -w / 2 + cornerR, cy: -h / 2 + cornerR, startAngle: Math.PI, endAngle: 3 * Math.PI / 2 }, // bottom-left
      { cx: w / 2 - cornerR, cy: -h / 2 + cornerR, startAngle: 3 * Math.PI / 2, endAngle: 2 * Math.PI }, // bottom-right
    ];
    for (const corner of corners) {
      for (let j = 0; j <= cornerArcSegs; j++) {
        const angle = corner.startAngle + (j / cornerArcSegs) * (corner.endAngle - corner.startAngle);
        const x = corner.cx + cornerR * Math.cos(angle);
        const y = corner.cy + cornerR * Math.sin(angle);
        pts.push(new THREE.Vector3(x, y, z));
      }
    }
  }
  for (let i = 0; i < 3 * (edgeSegs * 4 + 4 * (cornerArcSegs + 1)); i++) {
    alpha.push(1);
    warm.push(0);
  }

  // Left edge buttons: mute switch (y≈+0.45) and volume rocker (y≈+0.22..0.38)
  for (const [y, btnH] of [[0.45, 0.08], [0.30, 0.16]]) {
    for (let u = 0; u <= 8; u++) {
      for (let v = 0; v <= 5; v++) {
        const x = -w / 2 - 0.012;
        const yy = y + (v / 5 - 0.5) * btnH;
        const z = (u / 8 - 0.5) * 0.064;
        pts.push(new THREE.Vector3(x, yy, z));
        alpha.push(1);
        warm.push(0);
      }
    }
  }

  // Top edge button: power button (x≈+0.25)
  for (let u = 0; u <= 8; u++) {
    for (let v = 0; v <= 5; v++) {
      const x = 0.25 + (u / 8 - 0.5) * 0.12;
      const y = h / 2 + 0.012;
      const z = (v / 5 - 0.5) * 0.064;
      pts.push(new THREE.Vector3(x, y, z));
      alpha.push(1);
      warm.push(0);
    }
  }

  const raw = normalize(pts);
  return resample(raw, new Float32Array(alpha), new Float32Array(warm), count);
}

// ── main export ───────────────────────────────────────────────────────

const builders: Record<string, (count: number) => { positions: Float32Array; alpha: Float32Array; warm: Float32Array }> = {
  wheel: buildWheel,
  book: buildBook,
  telescope: buildTelescope,
  locomotive: buildLocomotive,
  bulb: buildBulb,
  airplane: buildAirplane,
  dna: buildDNA,
  rocket: buildRocket,
  web: buildWeb,
  smartphone: buildSmartphone,
};

export function generateFigurePoints(figure: string, count: number = POINT_COUNT): { positions: Float32Array; alpha: Float32Array; warm: Float32Array } {
  const builder = builders[figure];
  if (!builder) {
    // Fallback: wheel
    return builders.wheel(count);
  }
  return builder(count);
}