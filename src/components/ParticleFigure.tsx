import { useEffect, useRef } from "react";
import * as THREE from "three";
import { generateFigurePoints, POINT_COUNT } from "../three/figures";

interface ParticleFigureProps {
  figure: string;
  replayKey: number;
}

const OUT_DURATION = 2.4; // seconds
const IN_DURATION = 3.5; // seconds
const MORPH_DURATION = OUT_DURATION + IN_DURATION; // seconds
const OUT_FRACTION = OUT_DURATION / MORPH_DURATION; // ~0.407
const IN_FRACTION = 1 - OUT_FRACTION;

const INITIAL_DURATION = 7.5; // seconds: initial assembly (in-only)



/** Wrap angle to [-PI, PI) so interpolation never spins nearly a full circle back. */
function wrapToPi(angle: number) {
  const TWO_PI = Math.PI * 2;
  let a = angle % TWO_PI;
  if (a >= Math.PI) a -= TWO_PI;
  if (a < -Math.PI) a += TWO_PI;
  return a;
}

const FOV = 42;
const CAM_Z = 8;

/**
 * Position and scale so the wheel always fits entirely in the left half:
 * center at x = -0.5 * halfW (25% of screen width), diameter limited by
 * both screen height (55%) and half-width (82% of halfW).
 * Mobile/tablet (window width <= 1024): centered in the free zone between
 * 10% from the top and the card top (card is ~298px tall + 14px bottom gap),
 * so the figure bottom always stays above the card regardless of window height.
 */
function computeFigureLayout(aspect: number, width: number, heightPx: number) {
  const visibleH = 2 * CAM_Z * Math.tan((FOV * Math.PI) / 360);
  const halfW = (visibleH * aspect) / 2;
  const centerX = -0.5 * halfW;
  const centerY = 0;
  const diameter = Math.min(0.55 * visibleH, 0.82 * halfW);
  const scale = diameter / 2;
  if (width <= 0 || heightPx <= 0) {
    // Transient zero-size viewport (e.g. mid-resize): return a safe layout
    // from the desktop formula so nothing becomes NaN.
    return { centerX, centerY, scale, visibleH, halfW };
  }
  if (width <= 1024) {
    const cardTopFrac = Math.max(0, 1 - 306 / heightPx);
    const radiusFrac = ((cardTopFrac - 0.10) / 2) * 0.92;
    const centerFracTop = 0.10 + (cardTopFrac - 0.10) / 2;
    return {
      centerX: -0.16 * halfW,
      centerY: (0.5 - centerFracTop) * visibleH,
      scale: Math.min(2 * radiusFrac * visibleH, 1.24 * halfW) / 2,
      visibleH,
      halfW,
    };
  }
  return { centerX, centerY, scale, visibleH, halfW };
}

/**
 * Per-figure orientation pose: baseY, baseX, and optional spin flag.
 * Applied as rotation = pose * ease(progress) + sway (smooth from 0 during assembly).
 */
const POSE: Record<string, { baseY: number; baseX: number; spin?: boolean }> = {
  wheel: { baseY: 0.45, baseX: -0.12 },
  book: { baseY: -0.35, baseX: -0.28 },
  telescope: { baseY: 0.05, baseX: 0 },
  locomotive: { baseY: 0.42, baseX: 0.02 },
  bulb: { baseY: 0.55, baseX: -0.22 },
  airplane: { baseY: 1.25, baseX: 0.08 },
  dna: { baseY: 0.30, baseX: 0 },
  rocket: { baseY: 0.25, baseX: 0 },
  web: { baseY: 0, baseX: 0, spin: true },
  smartphone: { baseY: 0.38, baseX: -0.12 },
};

export default function ParticleFigure({ figure, replayKey }: ParticleFigureProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const blurCanvasRef = useRef<HTMLCanvasElement>(null);
  const startTimeRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const pointsRef = useRef<THREE.Points | null>(null);
  const materialRef = useRef<THREE.ShaderMaterial | null>(null);
  const geometryRef = useRef<THREE.BufferGeometry | null>(null);

  // Transition state
  const transitionStartRef = useRef<number | null>(null);
  const transitionKindRef = useRef<"in-only" | "morph" | "retarget-in" | null>(null);
  const snapshotPositionsRef = useRef<Float32Array | null>(null);
  const targetPositionsRef = useRef<Float32Array | null>(null);
  const scatterPositionsRef = useRef<Float32Array | null>(null);
  const outDelaysRef = useRef<Float32Array | null>(null);
  const inDelaysRef = useRef<Float32Array | null>(null);
  const seedsRef = useRef<Float32Array | null>(null);
  const currentPoseRef = useRef<{ baseY: number; baseX: number }>({ baseY: 0, baseX: 0 });
  const targetPoseRef = useRef<{ baseY: number; baseX: number }>({ baseY: 0, baseX: 0 });
  const isAssembledRef = useRef<boolean>(false);
  const assembledTimeRef = useRef<number | null>(null);
  // Rest-state bob: phase driven by assembledElapsed (seconds since assembly),
  // which is already reset on transitions, so the bob restarts from sin(0)=0
  // and never jumps the figure position.
  // Bob exit offset: residual bob displacement captured at transition start,
  // decayed to 0 over the transition so position.y lands exactly at centerY.
  const bobExitOffsetRef = useRef<number>(0);
  const prevFigureRef = useRef<string>(figure);
  const prevReplayKeyRef = useRef<number>(replayKey);
  const pendingTargetAlphaRef = useRef<Float32Array | null>(null);
  const pendingTargetWarmRef = useRef<Float32Array | null>(null);
  const currentFigureRef = useRef<string>(figure);
  // Attribute crossfade: aAlphaFrom/aWarmFrom = snapshot of effective values
  // at transition trigger; aAlpha/aWarm = new target. uAttrMix blends them.
  const attrFromAlphaRef = useRef<Float32Array | null>(null);
  const attrFromWarmRef = useRef<Float32Array | null>(null);
  // Reduced motion: static pose, no spin/sway, no wave animation.
  const reducedMotionRef = useRef<boolean>(
    typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  // Point count chosen at mount: 3600 for small screens, POINT_COUNT otherwise.
  // Fixed for the session — morph between figures requires equal point counts.
  const chosenCountRef = useRef<number>(
    typeof window !== "undefined" && window.innerWidth <= 1024
      ? 3600
      : POINT_COUNT
  );

  // Fallback blur for browsers without backdrop-filter (old Firefox): a second
  // 2D canvas copies the WebGL area under the .card and blurs it via
  // ctx.filter. Active only when backdrop-filter is unsupported.
  const useFallbackBlurRef = useRef<boolean>(false);
  const cardRef = useRef<Element | null>(null);

  // Mount effect: create renderer/scene/camera/points/geometry/material once
  useEffect(() => {
    if (!containerRef.current || !canvasRef.current) return;

    const canvas = canvasRef.current;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio, 1.5);

    // Fallback blur activation: only when backdrop-filter is unsupported.
    const supportsBackdrop =
      CSS.supports("backdrop-filter", "blur(1px)") ||
      CSS.supports("-webkit-backdrop-filter", "blur(1px)");
    useFallbackBlurRef.current = !supportsBackdrop;
    if (useFallbackBlurRef.current && blurCanvasRef.current) {
      blurCanvasRef.current.style.display = "block";
    }

    // Renderer
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: true,
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x000000, 0);
    rendererRef.current = renderer;

    // Scene
    const scene = new THREE.Scene();
    sceneRef.current = scene;

    // Camera
    const fov = FOV;
    const aspect = width / height;
    const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 100);
    camera.position.z = CAM_Z;
    cameraRef.current = camera;

    // Generate initial figure points
    const chosenCount = chosenCountRef.current;
    const { positions: figurePositions, alpha: figureAlpha, warm: figureWarm } = generateFigurePoints(figure, chosenCount);
    targetPositionsRef.current = figurePositions;
    const pointCount = chosenCount;

    // Geometry: start with scatter positions, target is the initial figure
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(pointCount * 3);
    const alphas = new Float32Array(pointCount);
    const warms = new Float32Array(pointCount);

    // Scatter positions for initial assembly — world coords, then to local
    const layout = computeFigureLayout(aspect, width, height);
    for (let i = 0; i < pointCount; i++) {
      const idx = i * 3;
      const worldX = (Math.random() - 0.5) * 2 * layout.halfW;
      const worldY = (Math.random() - 0.5) * layout.visibleH;
      const worldZ = (Math.random() - 0.5) * 4;
      positions[idx] = (worldX - layout.centerX) / layout.scale;
      positions[idx + 1] = (worldY - layout.centerY) / layout.scale;
      positions[idx + 2] = worldZ / layout.scale;
      alphas[i] = figureAlpha[i];
      warms[i] = figureWarm[i];
    }

    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));
    geometry.setAttribute("aWarm", new THREE.BufferAttribute(warms, 1));
    geometry.setAttribute("aAlphaFrom", new THREE.BufferAttribute(new Float32Array(alphas), 1));
    geometry.setAttribute("aWarmFrom", new THREE.BufferAttribute(new Float32Array(warms), 1));
    geometryRef.current = geometry;

    // Shader material
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uProgress: { value: 0 },
        uTime: { value: 0 },
        uViewport: { value: new THREE.Vector2(width, height) },
        uPixelRatio: { value: dpr },
        uAssembled: { value: 0 },
        uAttrMix: { value: 1 },
        uWaveAmp: { value: 1 },
        uMouse: { value: new THREE.Vector2(0, 0) },
        uMouseAmt: { value: 0 },
      },
      vertexShader: `
        uniform float uProgress;
        uniform float uTime;
        uniform vec2 uViewport;
        uniform float uPixelRatio;
        uniform float uAssembled;
        uniform float uAttrMix;
        uniform float uWaveAmp;
        uniform vec2 uMouse;
        uniform float uMouseAmt;

        attribute float aAlpha;
        attribute float aWarm;
        attribute float aAlphaFrom;
        attribute float aWarmFrom;

        varying vec3 vColor;
        varying float vAlpha;
        varying float vWarm;

        vec3 palette(float t) {
          // 5 explicit stops: purple -> blue -> cyan -> magenta -> amber
          vec3 c0 = vec3(0.424, 0.173, 0.851); // #6C2BD9
          vec3 c1 = vec3(0.141, 0.251, 0.878); // #2440E0
          vec3 c2 = vec3(0.000, 0.718, 0.788); // #00B7C9
          vec3 c3 = vec3(0.761, 0.180, 0.816); // #C22ED0
          vec3 c4 = vec3(0.890, 0.604, 0.176); // #E39A2D

          float s = t * 4.0;
          if (s < 1.0) return mix(c0, c1, smoothstep(0.0, 1.0, s));
          if (s < 2.0) return mix(c1, c2, smoothstep(0.0, 1.0, s - 1.0));
          if (s < 3.0) return mix(c2, c3, smoothstep(0.0, 1.0, s - 2.0));
          return mix(c3, c4, smoothstep(0.0, 1.0, s - 3.0));
        }

        void main() {
          vec3 pos = position;

          // Wave in rest state (only when assembled). Under reduced motion
          // uWaveAmp is 0, so the wave stays flat instead of animating.
          float wave = sin(pos.x * 3.0 + uTime * 0.5) * 0.02 * uWaveAmp;
          pos.z += wave * uAssembled;

          // Color by target position (not current pos, no seed noise)
          float colorT = clamp(0.5 + 0.38 * pos.y + 0.22 * pos.z + 0.05 * sin(uTime * 0.15), 0.0, 1.0);
          vColor = palette(colorT);
          float effAlpha = mix(aAlphaFrom, aAlpha, uAttrMix);
          float effWarm = mix(aWarmFrom, aWarm, uAttrMix);
          vAlpha = 0.85 * effAlpha;
          vWarm = effWarm;

          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
          gl_PointSize = clamp(uPixelRatio * 26.0 / -mvPosition.z, 1.0, 6.0 * uPixelRatio);
          vec4 clipPos = projectionMatrix * mvPosition;
          vec2 ndc = clipPos.xy / clipPos.w;
          float aspect = uViewport.x / max(uViewport.y, 1.0);
          vec2 dvec = (uMouse - ndc) * vec2(aspect, 1.0);
          float dist = length(dvec);
          float infl = smoothstep(0.38, 0.0, dist) * uMouseAmt;
          vec2 dir = dist > 0.0001 ? dvec / dist : vec2(0.0);
          // притяжение: до 0.018 NDC (~8px при 900px высоте), квадрат влияния
          vec2 pull = dir * (infl * infl) * 0.018;
          // дрожь: хеш по позиции точки, высокая частота, амплитуда 0.0035 NDC
          float h = fract(sin(dot(position.xy, vec2(12.9898, 78.233))) * 43758.5453);
          vec2 jitter = vec2(sin(uTime * 23.0 + h * 40.0), cos(uTime * 19.0 + h * 57.0)) * infl * 0.0035;
          clipPos.xy += (pull + jitter) * clipPos.w;
          gl_Position = clipPos;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        varying float vWarm;

        void main() {
          float dist = length(gl_PointCoord - vec2(0.5));
          if (dist > 0.5) discard;
          float alpha = smoothstep(0.5, 0.3, dist) * vAlpha;
          vec3 color = mix(vColor, vec3(0.851, 0.510, 0.169), vWarm); // #D9822B deep amber for warm points
          gl_FragColor = vec4(color, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
    });
    materialRef.current = material;
    if (reducedMotionRef.current) material.uniforms.uWaveAmp.value = 0;

    // Points
    const points = new THREE.Points(geometry, material);
    scene.add(points);
    pointsRef.current = points;

    // Position and scale: fit entirely in left half of screen
    points.position.x = layout.centerX;
    points.position.y = layout.centerY;
    points.scale.setScalar(layout.scale);

    // ?still mode: start assembled — no initial transition, positions = target.
    // Reduced motion starts in still mode as well (no assembly animation).
    const urlParams = new URLSearchParams(window.location.search);
    const isStill =
      urlParams.has("still") ||
      (typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (isStill) {
      startTimeRef.current = performance.now() - INITIAL_DURATION * 1000;
      isAssembledRef.current = true;
      material.uniforms.uAssembled.value = 1;
      assembledTimeRef.current = performance.now();

      // Set geometry positions to target immediately
      const posAttr = geometry.getAttribute("position") as THREE.BufferAttribute;
      const posArray = posAttr.array as Float32Array;
      for (let i = 0; i < pointCount * 3; i++) {
        posArray[i] = figurePositions[i];
      }
      posAttr.needsUpdate = true;

      // No transition
      transitionStartRef.current = null;
      transitionKindRef.current = null;

      // Pose
      const newPose = POSE[figure] || { baseY: 0, baseX: 0 };
      points.rotation.y = newPose.baseY;
      points.rotation.x = newPose.baseX;
      currentPoseRef.current = { baseY: newPose.baseY, baseX: newPose.baseX };
      targetPoseRef.current = { baseY: newPose.baseY, baseX: newPose.baseX };

      // Pending alpha/warm already set from geometry
      pendingTargetAlphaRef.current = new Float32Array(alphas);
      pendingTargetWarmRef.current = new Float32Array(warms);
      material.uniforms.uAttrMix.value = 1;
    } else {
      // Set initial transition state: 'in-only' from scatter to target
      scatterPositionsRef.current = new Float32Array(pointCount * 3);
      for (let i = 0; i < pointCount; i++) {
        const idx = i * 3;
        const worldX = (Math.random() - 0.5) * 2 * layout.halfW;
        const worldY = (Math.random() - 0.5) * layout.visibleH;
        const worldZ = (Math.random() - 0.5) * 4;
        scatterPositionsRef.current[idx] = (worldX - layout.centerX) / layout.scale;
        scatterPositionsRef.current[idx + 1] = (worldY - layout.centerY) / layout.scale;
        scatterPositionsRef.current[idx + 2] = worldZ / layout.scale;
      }
      const inDelays = new Float32Array(pointCount);
      const seeds = new Float32Array(pointCount);
      for (let i = 0; i < pointCount; i++) {
        inDelays[i] = Math.random() * 0.35;
        seeds[i] = Math.random();
      }
      inDelaysRef.current = inDelays;
      seedsRef.current = seeds;
      // Capture residual bob offset so the transition can decay it to 0
      const initLayout = computeFigureLayout(aspect, width, height);
      bobExitOffsetRef.current = points.position.y - initLayout.centerY;
      transitionStartRef.current = performance.now();
      transitionKindRef.current = "in-only";
      currentPoseRef.current = { baseY: 0, baseX: 0 };
      targetPoseRef.current = POSE[figure] || { baseY: 0, baseX: 0 };

      // Initialize pending alpha/warm with current figure's attributes (already in geometry)
      pendingTargetAlphaRef.current = new Float32Array(alphas);
      pendingTargetWarmRef.current = new Float32Array(warms);
      material.uniforms.uAttrMix.value = 1; // from==to for in-only, mix not visible
    }

    // Animation loop
    // Throttle rendering in rest state to 50 FPS (one render per 20ms).
    let lastRenderTs = 0;

    // Fallback blur copy: runs right after renderer.render() in the same
    // synchronous frame, while the WebGL buffer is still valid. Copies the
    // area under the .card with a 16 CSS-px expansion against transparent
    // blur fringe at the edges.
    const copyBlurFallback = () => {
      const blurCanvas = blurCanvasRef.current;
      if (!blurCanvas) return;
      if (!cardRef.current) {
        cardRef.current = document.querySelector(".card");
      }
      const card = cardRef.current;
      if (!card) return;
      const rect = card.getBoundingClientRect();
      if (rect.width === 0) return;

      const pr = renderer.getPixelRatio();
      const w = Math.round(rect.width * pr);
      const h = Math.round(rect.height * pr);
      if (blurCanvas.width !== w || blurCanvas.height !== h) {
        blurCanvas.width = w;
        blurCanvas.height = h;
      }
      blurCanvas.style.width = `${rect.width}px`;
      blurCanvas.style.height = `${rect.height}px`;
      blurCanvas.style.left = `${rect.left}px`;
      blurCanvas.style.top = `${rect.top}px`;

      const ctx = blurCanvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, blurCanvas.width, blurCanvas.height);
      ctx.filter = `blur(${6 * pr}px) saturate(1.4)`;

      const E = 16 * pr;
      const srcX = rect.left * pr - E;
      const srcY = rect.top * pr - E;
      const srcW = rect.width * pr + 2 * E;
      const srcH = rect.height * pr + 2 * E;
      const x0 = Math.max(0, srcX);
      const y0 = Math.max(0, srcY);
      const x1 = Math.min(canvas.width, srcX + srcW);
      const y1 = Math.min(canvas.height, srcY + srcH);
      const dx = x0 - srcX;
      const dy = y0 - srcY;
      ctx.drawImage(canvas, x0, y0, x1 - x0, y1 - y0, dx, dy, x1 - x0, y1 - y0);
      ctx.filter = "none";
    };

    const animate = (time: number) => {
      if (startTimeRef.current === null) {
        startTimeRef.current = time;
      }

      const elapsed = (time - startTimeRef.current) / 1000;
      const progress = Math.min(elapsed / INITIAL_DURATION, 1);
      material.uniforms.uProgress.value = progress;
      material.uniforms.uTime.value = elapsed;

      // Mouse attraction + jitter uniforms
      material.uniforms.uMouse.value.set(mouseState.x, mouseState.y);
      material.uniforms.uMouseAmt.value += ((mouseState.active ? 1 : 0) - material.uniforms.uMouseAmt.value) * 0.07;

      // Transition logic
      if (transitionStartRef.current !== null) {
        const transElapsed = (time - transitionStartRef.current) / 1000;
        const kind = transitionKindRef.current;
        const duration = kind === "morph" ? MORPH_DURATION : kind === "retarget-in" ? IN_DURATION : INITIAL_DURATION;
        const transProgress = Math.min(transElapsed / duration, 1);

        let uAssembled = 0;

        if (kind === "morph" && transProgress < OUT_FRACTION) {
          // OUT phase: interpolate from snapshot to scatter
          const outProgress = transProgress / OUT_FRACTION;
          const outEased = outProgress * outProgress * (3.0 - 2.0 * outProgress);

          const snapshot = snapshotPositionsRef.current!;
          const scatter = scatterPositionsRef.current!;
          const outDelays = outDelaysRef.current!;
          const seeds = seedsRef.current!;

          const posAttr = geometry.getAttribute("position") as THREE.BufferAttribute;
          const posArray = posAttr.array as Float32Array;

          for (let i = 0; i < pointCount; i++) {
            const idx = i * 3;
            const delay = outDelays[i];
            const t = Math.max(0, (outProgress - delay) / (1.0 - delay));
            const eased = t * t * (3.0 - 2.0 * t);

            const sx = snapshot[idx];
            const sy = snapshot[idx + 1];
            const sz = snapshot[idx + 2];
            const tx = scatter[idx];
            const ty = scatter[idx + 1];
            const tz = scatter[idx + 2];

            posArray[idx] = sx + (tx - sx) * eased;
            posArray[idx + 1] = sy + (ty - sy) * eased;
            posArray[idx + 2] = sz + (tz - sz) * eased;

            // Turbulence
            const turb = Math.sin(eased * Math.PI) * 0.3;
            posArray[idx] += turb * Math.sin(seeds[i] * 10.0 + elapsed * 2.0);
            posArray[idx + 1] += turb * Math.cos(seeds[i] * 10.0 + elapsed * 2.0);
            posArray[idx + 2] += turb * Math.sin(seeds[i] * 15.0 + elapsed * 1.5);
          }
          posAttr.needsUpdate = true;
          isAssembledRef.current = false;

          // OUT phase: uAssembled smoothly 1 -> 0
          uAssembled = 1.0 - outEased;
        } else if (transProgress < 1.0) {
          // IN phase: interpolate from scatter (or snapshot for retarget-in) to target
          const inProgress = kind === "morph" ? (transProgress - OUT_FRACTION) / IN_FRACTION : transProgress;

          const source = kind === "retarget-in" ? snapshotPositionsRef.current! : scatterPositionsRef.current!;
          const target = targetPositionsRef.current!;
          const inDelays = inDelaysRef.current!;
          const seeds = seedsRef.current!;

          const posAttr = geometry.getAttribute("position") as THREE.BufferAttribute;
          const posArray = posAttr.array as Float32Array;

          for (let i = 0; i < pointCount; i++) {
            const idx = i * 3;
            const delay = inDelays[i];
            const t = Math.max(0, (inProgress - delay) / (1.0 - delay));
            const eased = t * t * (3.0 - 2.0 * t);

            const sx = source[idx];
            const sy = source[idx + 1];
            const sz = source[idx + 2];
            const tx = target[idx];
            const ty = target[idx + 1];
            const tz = target[idx + 2];

            posArray[idx] = sx + (tx - sx) * eased;
            posArray[idx + 1] = sy + (ty - sy) * eased;
            posArray[idx + 2] = sz + (tz - sz) * eased;

            // Turbulence
            const turb = Math.sin(eased * Math.PI) * 0.3;
            posArray[idx] += turb * Math.sin(seeds[i] * 10.0 + elapsed * 2.0);
            posArray[idx + 1] += turb * Math.cos(seeds[i] * 10.0 + elapsed * 2.0);
            posArray[idx + 2] += turb * Math.sin(seeds[i] * 15.0 + elapsed * 1.5);
          }
          posAttr.needsUpdate = true;
          isAssembledRef.current = false;

          // IN phase: uAssembled = 0 at start, smoothly to 1 in last third (0.7..1.0)
          if (kind === "retarget-in") {
            // Direct morph (figure change): wave envelope 1 -> 0 over first ~25%,
            // then 0 -> 1 in last third (like IN phase).
            if (inProgress < 0.25) {
              const env = inProgress / 0.25;
              uAssembled = 1.0 - env * env * (3.0 - 2.0 * env);
            } else if (inProgress < 0.7) {
              uAssembled = 0;
            } else {
              const waveProgress = (inProgress - 0.7) / 0.3;
              uAssembled = waveProgress * waveProgress * (3.0 - 2.0 * waveProgress);
            }
          } else if (inProgress < 0.7) {
            uAssembled = 0;
          } else {
            const waveProgress = (inProgress - 0.7) / 0.3;
            uAssembled = waveProgress * waveProgress * (3.0 - 2.0 * waveProgress);
          }

          // Attribute crossfade: morph IN = smooth 0->1 over inProgress;
          // retarget-in = smooth 0->1 over whole inProgress.
          const attrT = kind === "morph"
            ? Math.max(0, Math.min(1, (inProgress - 0.1) / 0.8))
            : inProgress;
          material.uniforms.uAttrMix.value = attrT * attrT * (3.0 - 2.0 * attrT);
        } else {
          // Transition complete
          transitionStartRef.current = null;
          transitionKindRef.current = null;
          isAssembledRef.current = true;
          assembledTimeRef.current = time;
          uAssembled = 1;
          material.uniforms.uAttrMix.value = 1;

          // Set positions to exact target
          const target = targetPositionsRef.current!;
          const posAttr = geometry.getAttribute("position") as THREE.BufferAttribute;
          const posArray = posAttr.array as Float32Array;
          for (let i = 0; i < pointCount * 3; i++) {
            posArray[i] = target[i];
          }
          posAttr.needsUpdate = true;
        }

        material.uniforms.uAssembled.value = uAssembled;

        // Decay residual bob offset to 0 over the transition so position.y
        // lands exactly at centerY when the transition completes — seamless
        // with the rest-state bob which starts from sin(0)=0.
        const transLayout = computeFigureLayout(
          window.innerWidth / window.innerHeight,
          window.innerWidth,
          window.innerHeight
        );
        points.position.y = transLayout.centerY + bobExitOffsetRef.current * (1 - transProgress);

        // Interpolate pose during transition
        const currentPose = currentPoseRef.current;
        const targetPose = targetPoseRef.current;
        const poseEased = transProgress * transProgress * (3.0 - 2.0 * transProgress);
        points.rotation.y = currentPose.baseY + (targetPose.baseY - currentPose.baseY) * poseEased;
        points.rotation.x = currentPose.baseX + (targetPose.baseX - currentPose.baseX) * poseEased;
      } else if (isAssembledRef.current) {
        // Rest state: sway/spin. Under reduced motion the figure stays
        // statically in its base pose — no spin, no sway.
        const pose = POSE[currentFigureRef.current] || { baseY: 0, baseX: 0 };
        const assembledElapsed = assembledTimeRef.current ? (time - assembledTimeRef.current) / 1000 : 0;

        // Subtle vertical bob in rest state: ~4.5s period, 2% of figure radius.
        // Phase driven by assembledElapsed (seconds since assembly), which is
        // already reset on transitions; disabled under reduced motion.
        const layout = computeFigureLayout(
          window.innerWidth / window.innerHeight,
          window.innerWidth,
          window.innerHeight
        );
        points.position.y =
          layout.centerY +
          (reducedMotionRef.current ? 0 : Math.sin(assembledElapsed * 1.4) * 0.02 * layout.scale);

        if (reducedMotionRef.current) {
          points.rotation.y = pose.baseY;
          points.rotation.x = pose.baseX;
        } else if (pose.spin) {
          // Web: continuous rotation
          points.rotation.y = assembledElapsed * 0.15;
          points.rotation.x = 0;
        } else {
          // Others: continuous spin + sway on X
          const swayX = Math.sin(assembledElapsed * 0.23) * 0.06;
          points.rotation.y = pose.baseY + assembledElapsed * 0.15;
          points.rotation.x = pose.baseX + swayX;
        }

        material.uniforms.uAssembled.value = 1;

        // Rest-state throttling: render at most once per 20ms (50 FPS).
        if (time - lastRenderTs >= 20) {
          renderer.render(scene, camera);
          if (useFallbackBlurRef.current) copyBlurFallback();
          lastRenderTs = time;
        }

        rafRef.current = requestAnimationFrame(animate);
        return;
      } else {
        // Initial assembly: pose * ease + sway
        const pose = POSE[currentFigureRef.current] || { baseY: 0, baseX: 0 };
        const eased = progress * progress * (3.0 - 2.0 * progress);

        if (pose.spin) {
          points.rotation.y = elapsed * 0.15;
          points.rotation.x = 0;
        } else {
          const swayY = Math.sin(elapsed * 0.3) * 0.10;
          const swayX = Math.sin(elapsed * 0.23) * 0.06;
          points.rotation.y = pose.baseY * eased + swayY * eased;
          points.rotation.x = pose.baseX * eased + swayX * eased;
        }
      }

      renderer.render(scene, camera);
      if (useFallbackBlurRef.current) copyBlurFallback();
      lastRenderTs = time;
      rafRef.current = requestAnimationFrame(animate);
    };

    rafRef.current = requestAnimationFrame(animate);

    // Resize
    const onResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      // Transient resize guard: skip layout application while the viewport
      // has zero size, otherwise computeFigureLayout produces NaN positions
      // and the figure disappears.
      if (w === 0 || h === 0) return;

      const newAspect = w / h;
      camera.aspect = newAspect;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      material.uniforms.uViewport.value.set(w, h);

      const layout = computeFigureLayout(newAspect, w, h);
      points.position.x = layout.centerX;
      points.position.y = layout.centerY;
      points.scale.setScalar(layout.scale);
    };

    window.addEventListener("resize", onResize);

    // Mouse interaction: pointer position in NDC + smooth amount
    const mouseState = { x: 0, y: 0, active: false };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
      mouseState.x = (e.clientX / window.innerWidth) * 2 - 1;
      mouseState.y = -((e.clientY / window.innerHeight) * 2 - 1);
      mouseState.active = true;
    };

    const onPointerLeave = () => { mouseState.active = false; };
    const onBlur = () => { mouseState.active = false; };

    if (!reducedMotionRef.current) {
      window.addEventListener("pointermove", onPointerMove);
      document.addEventListener("pointerleave", onPointerLeave);
      window.addEventListener("blur", onBlur);
    }

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("blur", onBlur);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    };
  }, []);

  // Figure/replayKey change effect: start transition without recreating renderer
  useEffect(() => {
    if (!geometryRef.current || !materialRef.current || !pointsRef.current) return;

    const geometry = geometryRef.current;
    const material = materialRef.current;
    const points = pointsRef.current;
    const pointCount = chosenCountRef.current;

    // Skip if this is the initial mount with the same values
    if (figure === prevFigureRef.current && replayKey === prevReplayKeyRef.current) {
      return;
    }

    const prevFigure = prevFigureRef.current;
    prevFigureRef.current = figure;
    prevReplayKeyRef.current = replayKey;
    currentFigureRef.current = figure;

    const aspect = window.innerWidth / window.innerHeight;
    const layout = computeFigureLayout(aspect, window.innerWidth, window.innerHeight);

    // ?still mode: jump directly to target
    const urlParams = new URLSearchParams(window.location.search);
    const isStill =
      urlParams.has("still") ||
      (typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (isStill) {
      const { positions: targetPositions, alpha: targetAlpha, warm: targetWarm } = generateFigurePoints(figure, chosenCountRef.current);
      const posAttr = geometry.getAttribute("position") as THREE.BufferAttribute;
      const posArray = posAttr.array as Float32Array;
      for (let i = 0; i < pointCount * 3; i++) {
        posArray[i] = targetPositions[i];
      }
      posAttr.needsUpdate = true;

      const alphaAttr = geometry.getAttribute("aAlpha") as THREE.BufferAttribute;
      const warmAttr = geometry.getAttribute("aWarm") as THREE.BufferAttribute;
      const alphaFromAttr = geometry.getAttribute("aAlphaFrom") as THREE.BufferAttribute;
      const warmFromAttr = geometry.getAttribute("aWarmFrom") as THREE.BufferAttribute;
      const alphaArray = alphaAttr.array as Float32Array;
      const warmArray = warmAttr.array as Float32Array;
      const alphaFromArray = alphaFromAttr.array as Float32Array;
      const warmFromArray = warmFromAttr.array as Float32Array;
      for (let i = 0; i < pointCount; i++) {
        alphaArray[i] = targetAlpha[i];
        warmArray[i] = targetWarm[i];
        alphaFromArray[i] = targetAlpha[i];
        warmFromArray[i] = targetWarm[i];
      }
      alphaAttr.needsUpdate = true;
      warmAttr.needsUpdate = true;
      alphaFromAttr.needsUpdate = true;
      warmFromAttr.needsUpdate = true;
      attrFromAlphaRef.current = new Float32Array(targetAlpha);
      attrFromWarmRef.current = new Float32Array(targetWarm);
      material.uniforms.uAttrMix.value = 1;

      const newPose = POSE[figure] || { baseY: 0, baseX: 0 };
      points.rotation.y = newPose.baseY;
      points.rotation.x = newPose.baseX;
      material.uniforms.uAssembled.value = 1;
      isAssembledRef.current = true;
      assembledTimeRef.current = performance.now();
      transitionStartRef.current = null;
      transitionKindRef.current = null;
      return;
    }

    // 1. Snapshot current positions (from old figure or intermediate transition state)
    const posAttr = geometry.getAttribute("position") as THREE.BufferAttribute;
    const posArray = posAttr.array as Float32Array;
    snapshotPositionsRef.current = new Float32Array(posArray);

    // 2. Generate new target positions and alpha/warm
    const { positions: newTargetPositions, alpha: newAlpha, warm: newWarm } = generateFigurePoints(figure, chosenCountRef.current);
    targetPositionsRef.current = newTargetPositions;

    // Capture previous target alpha/warm BEFORE overwriting pendingTarget* refs,
    // so the crossfade below mixes the *old* target (not the new one).
    const prevAlphaTo = pendingTargetAlphaRef.current;
    const prevWarmTo = pendingTargetWarmRef.current;
    const prevAlphaFrom = attrFromAlphaRef.current;
    const prevWarmFrom = attrFromWarmRef.current;
    const prevMix = material.uniforms.uAttrMix.value;

    pendingTargetAlphaRef.current = newAlpha;
    pendingTargetWarmRef.current = newWarm;

    // 2b. Attribute crossfade: compute effective current alpha/warm
    // (if previous transition not finished, mix prevFrom/prevTo by current uAttrMix)
    // and write to aAlphaFrom/aWarmFrom. Write new targets to aAlpha/aWarm
    // immediately — shader blends them via uAttrMix.
    const alphaAttr = geometry.getAttribute("aAlpha") as THREE.BufferAttribute;
    const warmAttr = geometry.getAttribute("aWarm") as THREE.BufferAttribute;
    const alphaFromAttr = geometry.getAttribute("aAlphaFrom") as THREE.BufferAttribute;
    const warmFromAttr = geometry.getAttribute("aWarmFrom") as THREE.BufferAttribute;
    const alphaArray = alphaAttr.array as Float32Array;
    const warmArray = warmAttr.array as Float32Array;
    const alphaFromArray = alphaFromAttr.array as Float32Array;
    const warmFromArray = warmFromAttr.array as Float32Array;

    for (let i = 0; i < pointCount; i++) {
      // Effective current value: mix(prevFrom, prevTo, prevMix) if prev transition
      // was active, else the value currently in aAlpha/aWarm.
      const effAlpha = prevAlphaFrom && prevAlphaTo
        ? prevAlphaFrom[i] + (prevAlphaTo[i] - prevAlphaFrom[i]) * prevMix
        : alphaArray[i];
      const effWarm = prevWarmFrom && prevWarmTo
        ? prevWarmFrom[i] + (prevWarmTo[i] - prevWarmFrom[i]) * prevMix
        : warmArray[i];

      alphaFromArray[i] = effAlpha;
      warmFromArray[i] = effWarm;
      alphaArray[i] = newAlpha[i];
      warmArray[i] = newWarm[i];
    }
    alphaAttr.needsUpdate = true;
    warmAttr.needsUpdate = true;
    alphaFromAttr.needsUpdate = true;
    warmFromAttr.needsUpdate = true;

    attrFromAlphaRef.current = new Float32Array(alphaFromArray);
    attrFromWarmRef.current = new Float32Array(warmFromArray);

    // uAttrMix starts at 0 for morph (OUT shows old attrs), 0 for retarget-in
    material.uniforms.uAttrMix.value = 0;

    // 3. Trigger type:
    // - figure changed -> always direct retarget-in (no scatter), even if a
    //   transition is already active (interrupt it from current positions).
    // - replayKey only (same figure) -> full morph (OUT to scatter + IN).
    // - simultaneous figure+replayKey -> figure wins (direct retarget-in).
    const figureChanged = figure !== prevFigure;
    const useRetargetIn = figureChanged || transitionStartRef.current !== null;

    // 4. Generate new scatter positions (full visible volume) — only needed
    // for full morph; retarget-in uses the snapshot as source.
    const scatter = new Float32Array(pointCount * 3);
    for (let i = 0; i < pointCount; i++) {
      const idx = i * 3;
      const worldX = (Math.random() - 0.5) * 2 * layout.halfW;
      const worldY = (Math.random() - 0.5) * layout.visibleH;
      const worldZ = (Math.random() - 0.5) * 4;
      scatter[idx] = (worldX - layout.centerX) / layout.scale;
      scatter[idx + 1] = (worldY - layout.centerY) / layout.scale;
      scatter[idx + 2] = worldZ / layout.scale;
    }
    scatterPositionsRef.current = scatter;

    // Generate new delays and seeds
    const outDelays = new Float32Array(pointCount);
    const inDelays = new Float32Array(pointCount);
    const seeds = new Float32Array(pointCount);
    for (let i = 0; i < pointCount; i++) {
      outDelays[i] = Math.random() * 0.12;
      inDelays[i] = Math.random() * 0.18;
      seeds[i] = Math.random();
    }
    outDelaysRef.current = outDelays;
    inDelaysRef.current = inDelays;
    seedsRef.current = seeds;

    // 5. Pose: from = current rotation (normalized to nearest equivalent of target), to = POSE[figure]
    const newPose = POSE[figure] || { baseY: 0, baseX: 0 };
    const currentY = points.rotation.y;
    const fromY = newPose.baseY + wrapToPi(currentY - newPose.baseY);
    currentPoseRef.current = {
      baseY: fromY,
      baseX: points.rotation.x,
    };
    targetPoseRef.current = { baseY: newPose.baseY, baseX: newPose.baseX };

    // 6. Start transition
    // Capture residual bob offset so the transition can decay it to 0
    bobExitOffsetRef.current = points.position.y - layout.centerY;
    transitionStartRef.current = performance.now();
    transitionKindRef.current = useRetargetIn ? "retarget-in" : "morph";
    isAssembledRef.current = false;
    material.uniforms.uAssembled.value = 0;
  }, [figure, replayKey]);

  return (
    <div
      ref={containerRef}
      style={{
        position: "fixed",
        inset: 0,
        pointerEvents: "none",
        zIndex: 1,
      }}
    >
      <canvas ref={canvasRef} />
      <canvas
        ref={blurCanvasRef}
        style={{
          position: "fixed",
          left: 0,
          top: 0,
          pointerEvents: "none",
          borderRadius: 27,
          display: "none",
        }}
      />
    </div>
  );
}
