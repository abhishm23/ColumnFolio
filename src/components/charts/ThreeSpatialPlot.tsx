import { ChevronDown, ChevronUp, Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Spatial3DPPoint, Spatial3DSpec } from '../../engine/types';
import { ChartEmptyState } from './ChartChrome';
import {
  CHART_MONO_FONT,
  CHART_SANS_FONT,
  ResolvedChartTheme,
  resolveSemanticHex,
  toSafeHex,
  truncateChartLabel,
  useResolvedChartTheme,
} from './chartTheme';

interface ThreeSpatialPlotProps {
  spec: Spatial3DSpec;
  darkMode?: boolean;
  accentHex?: string;
  positiveHex?: string;
  negativeHex?: string;
  warningHex?: string;
  initialCameraPreset?: 'isometric' | 'elevation' | 'top-down';
  onSelectEntity?: (xLabel: string) => void;
}

interface AnimatedTowerHandle {
  point: Spatial3DPPoint;
  wx: number;
  wz: number;
  targetHeight: number;
  currentHeight: number;
  heightVelocity: number;
  delayRemaining: number;
  hoverAmount: number;
  phase: number;
  baseColor: THREE.Color;
  columnMesh: THREE.Mesh;
  columnMat: THREE.MeshPhysicalMaterial;
  ribGroup: THREE.Group;
  crownMesh: THREE.Mesh;
  gyroGroup: THREE.Group;
  beaconMat: THREE.MeshStandardMaterial;
}

interface AnimatedPulseOrb {
  curve: THREE.CatmullRomCurve3;
  orbMesh: THREE.Group;
  speed: number;
  offset: number;
}

const CAMERA_PRESETS: Record<
  'isometric' | 'elevation' | 'top-down',
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  isometric: { pos: [8.4, 5.8, 9.0], target: [0, 1.05, 0] },
  elevation: { pos: [0.25, 2.9, 10.6], target: [0, 1.32, 0] },
  'top-down': { pos: [0.01, 11.8, 1.4], target: [0, 0, 0] },
};

function computeMaxAbsY(pts: Spatial3DPPoint[]): number {
  let maxAbs = 1e-6;
  for (let i = 0; i < pts.length; i++) {
    const v = Math.abs(pts[i].yValue);
    if (Number.isFinite(v) && v > maxAbs) maxAbs = v;
  }
  return maxAbs;
}

// Pre-allocated scratch math helpers outside render loop (zero per-frame GC)
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();
const _orbitOffset = new THREE.Vector3();
const _curvePt = new THREE.Vector3();

function detectSoftwareRenderer(gl: WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function disposeMaterialMaps(mat: THREE.Material) {
  const rec = mat as unknown as Record<string, unknown>;
  for (const key of ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'normalMap']) {
    const tex = rec[key];
    if (tex && typeof (tex as THREE.Texture).dispose === 'function') {
      (tex as THREE.Texture).dispose();
    }
  }
}

function disposeObject3D(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && typeof mesh.geometry.dispose === 'function') {
      mesh.geometry.dispose();
    }
    const mat = (mesh as { material?: THREE.Material | THREE.Material[] }).material;
    if (Array.isArray(mat)) {
      for (const m of mat) {
        disposeMaterialMaps(m);
        m.dispose();
      }
    } else if (mat) {
      disposeMaterialMaps(mat);
      mat.dispose();
    }
  });
}

function createProceduralGridTexture(
  isDark: boolean,
  brassHex: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new THREE.CanvasTexture(canvas);
  }

  ctx.fillStyle = isDark ? '#161412' : '#EDE8DC';
  ctx.fillRect(0, 0, 256, 256);

  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 180);
  grad.addColorStop(0, isDark ? 'rgba(200, 164, 100, 0.07)' : 'rgba(255, 255, 255, 0.45)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Major archival ledger grid cell
  ctx.strokeStyle = isDark ? 'rgba(200, 164, 100, 0.22)' : 'rgba(143, 106, 42, 0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, 256, 256);

  // Fine architectural sub-divisions
  ctx.strokeStyle = isDark ? 'rgba(244, 239, 230, 0.055)' : 'rgba(24, 21, 18, 0.065)';
  ctx.lineWidth = 1;
  for (let i = 64; i < 256; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }

  // Corner fiducial ticks
  ctx.fillStyle = brassHex;
  ctx.globalAlpha = isDark ? 0.62 : 0.48;
  ctx.fillRect(0, 0, 9, 2);
  ctx.fillRect(0, 0, 2, 9);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 7);
  tex.anisotropy = Math.max(1, maxAnisotropy);
  return tex;
}

function resolvePlotPalette(
  theme: ResolvedChartTheme,
  accentHex?: string,
  positiveHex?: string,
  negativeHex?: string,
  warningHex?: string,
) {
  return {
    accent: resolveSemanticHex(accentHex, theme.brass, theme.brass, theme.isDark),
    positive: resolveSemanticHex(positiveHex, theme.positive, theme.positive, theme.isDark),
    negative: resolveSemanticHex(negativeHex, theme.negative, theme.negative, theme.isDark),
    warning: resolveSemanticHex(warningHex, theme.warning, theme.warning, theme.isDark),
    neutral: theme.inkMuted,
  };
}

/**
 * Interactive 2.5D Isometric SVG fallback when WebGL2 is unavailable (e.g., headless CI without GPU).
 * Zero console errors and full click/hover entity parity.
 */
function Spatial2DFallback({
  spec,
  theme,
  palette,
  heightScale,
  hoveredId,
  onHoverPoint,
  onSelectEntity,
}: {
  spec: Spatial3DSpec;
  theme: ResolvedChartTheme;
  palette: ReturnType<typeof resolvePlotPalette>;
  heightScale: number;
  hoveredId: string | null;
  onHoverPoint: (info: { point: Spatial3DPPoint; x: number; y: number } | null) => void;
  onSelectEntity?: (xLabel: string) => void;
}) {
  const pts = spec.points;
  const nx = Math.max(1, spec.xCategories.length);
  const nz = Math.max(1, spec.zCategories.length);
  const maxAbsY = computeMaxAbsY(pts);

  const W = 640;
  const H = 416;
  const cx = W / 2;
  const cy = 244;
  const spanX = Math.min(40, 190 / Math.max(1, nx));
  const spanZ = Math.min(30, 140 / Math.max(1, nz));
  const halfW = Math.min(17, Math.min(spanX, spanZ) * 0.42);
  const halfD = halfW * 0.54;

  const project = (xi: number, zi: number) => {
    const dx = xi - (nx - 1) / 2;
    const dz = zi - (nz - 1) / 2;
    return {
      px: cx + (dx - dz) * spanX,
      py: cy + (dx + dz) * spanZ * 0.54,
    };
  };

  // Painter's algorithm sort: back-to-front by (xIndex + zIndex)
  const ordered = [...pts].sort(
    (a, b) => a.xIndex + a.zIndex - (b.xIndex + b.zIndex) || a.xIndex - b.xIndex,
  );

  const toneHex = (tone: Spatial3DPPoint['colorTone']) => palette[tone] ?? palette.neutral;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid meet"
      className="w-full h-full block select-none"
      role="img"
      aria-label="2.5D Isometric spatial topology fallback view"
    >
      {/* Isometric deck diamond */}
      <polygon
        points={`${cx},${cy - ((nx + nz) * spanZ * 0.32 + 26)} ${cx + (nx + nz) * spanX * 0.58},${cy} ${cx},${cy + (nx + nz) * spanZ * 0.34 + 26} ${cx - (nx + nz) * spanX * 0.58},${cy}`}
        fill={theme.isDark ? '#181512' : '#EDE8DC'}
        stroke={theme.hairlineStrong}
        strokeWidth={1}
      />

      {ordered.map((pt) => {
        const { px, py } = project(pt.xIndex, pt.zIndex);
        const h = Math.max(
          10,
          Math.min(116, (Math.abs(pt.yValue) / maxAbsY) * 76 * heightScale),
        );
        const fill = toneHex(pt.colorTone);
        const isHov = hoveredId === pt.id;
        const opacity = hoveredId === null ? 0.92 : isHov ? 1 : 0.45;

        const topPts = `${px},${py - h - halfD} ${px + halfW},${py - h} ${px},${py - h + halfD} ${px - halfW},${py - h}`;
        const leftPts = `${px - halfW},${py - h} ${px},${py - h + halfD} ${px},${py + halfD} ${px - halfW},${py}`;
        const rightPts = `${px},${py - h + halfD} ${px + halfW},${py - h} ${px + halfW},${py} ${px},${py + halfD}`;

        return (
          <g
            key={pt.id}
            role="button"
            tabIndex={0}
            aria-label={`${pt.tooltipTitle}: ${pt.tooltipMetric}`}
            onMouseEnter={(e) => {
              const svgRect = e.currentTarget.ownerSVGElement?.getBoundingClientRect();
              onHoverPoint({
                point: pt,
                x: svgRect ? e.clientX - svgRect.left : px,
                y: svgRect ? e.clientY - svgRect.top : py - h,
              });
            }}
            onMouseLeave={() => onHoverPoint(null)}
            onFocus={() => onHoverPoint({ point: pt, x: px * 0.7, y: Math.max(40, py - h) })}
            onBlur={() => onHoverPoint(null)}
            onClick={() => onSelectEntity?.(pt.xLabel)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectEntity?.(pt.xLabel);
              }
            }}
            className="cursor-pointer focus:outline-none"
            style={{ opacity }}
          >
            <polygon points={leftPts} fill={fill} fillOpacity={0.78} stroke={theme.canvas} strokeWidth={0.75} />
            <polygon points={rightPts} fill={fill} fillOpacity={0.58} stroke={theme.canvas} strokeWidth={0.75} />
            <polygon
              points={topPts}
              fill={fill}
              stroke={isHov ? theme.ink : theme.canvas}
              strokeWidth={isHov ? 1.2 : 0.75}
            />
          </g>
        );
      })}
    </svg>
  );
}

export function ThreeSpatialPlot({
  spec,
  darkMode,
  accentHex,
  positiveHex,
  negativeHex,
  warningHex,
  initialCameraPreset = 'isometric',
  onSelectEntity,
}: ThreeSpatialPlotProps) {
  const theme = useResolvedChartTheme(darkMode);
  const palette = resolvePlotPalette(theme, accentHex, positiveHex, negativeHex, warningHex);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const onSelectRef = useRef(onSelectEntity);
  onSelectRef.current = onSelectEntity;

  const themeRef = useRef(theme);
  themeRef.current = theme;
  const paletteRef = useRef(palette);
  paletteRef.current = palette;

  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [activeCamera, setActiveCamera] = useState<'isometric' | 'elevation' | 'top-down'>(
    initialCameraPreset,
  );
  const [liveOrbit, setLiveOrbit] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [heightScale, setHeightScale] = useState<number>(1.0);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [hoveredPoint, setHoveredPoint] = useState<{
    point: Spatial3DPPoint;
    x: number;
    y: number;
  } | null>(null);

  const liveOrbitRef = useRef<boolean>(liveOrbit);
  liveOrbitRef.current = liveOrbit;

  const prevSpecRef = useRef<Spatial3DSpec | null>(null);
  const hasPoints = spec.points.length > 0;

  const engineRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    hemiLight: THREE.HemisphereLight;
    keyLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    dataGroup: THREE.Group;
    floorMat: THREE.MeshStandardMaterial;
    rimMat: THREE.MeshStandardMaterial;
    compassMat: THREE.MeshBasicMaterial;
    reticleGroup: THREE.Group;
    reticleMat: THREE.MeshBasicMaterial;
    interactables: THREE.Object3D[];
    towers: AnimatedTowerHandle[];
    pulses: AnimatedPulseOrb[];
    hoveredMeshRef: { current: THREE.Object3D | null };
    isSoftwareGl: boolean;
    transitionToCamera: (preset: 'isometric' | 'elevation' | 'top-down') => void;
    replayEmergence: () => void;
  } | null>(null);

  useEffect(() => {
    setActiveCamera(initialCameraPreset);
    engineRef.current?.transitionToCamera(initialCameraPreset);
  }, [initialCameraPreset]);

  // Mount WebGLRenderer safely once when data is present, falling back cleanly if WebGL2 is unavailable
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!hasPoints || !container) return;

    const width = Math.max(280, container.clientWidth);
    const height = Math.max(280, container.clientHeight);

    const glCanvas = document.createElement('canvas');
    let gl: WebGL2RenderingContext | null = null;
    try {
      if (typeof WebGL2RenderingContext !== 'undefined') {
        gl = glCanvas.getContext('webgl2', {
          alpha: true,
          antialias: true,
          depth: true,
          stencil: true,
          preserveDrawingBuffer: true,
          failIfMajorPerformanceCaveat: false,
        });
      }
    } catch {
      gl = null;
    }

    if (!gl || gl.isContextLost()) {
      setWebglUnavailable(true);
      return;
    }

    const isSoftwareGl = detectSoftwareRenderer(gl);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: glCanvas,
        context: gl,
        antialias: !isSoftwareGl,
        powerPreference: isSoftwareGl ? 'default' : 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    let disposed = false;
    let rafId = 0;
    let timerId = 0;

    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
      setWebglUnavailable(true);
    };
    glCanvas.addEventListener('webglcontextlost', handleContextLost, false);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    glCanvas.style.width = '100%';
    glCanvas.style.height = '100%';
    glCanvas.style.display = 'block';
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const initTheme = themeRef.current;
    const initPal = paletteRef.current;

    const scene = new THREE.Scene();
    const bgHex = initTheme.isDark ? 0x121110 : 0xf5f1e8;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.Fog(bgHex, 15, 34);

    let envTex: THREE.Texture | null = null;
    try {
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envTex = pmremGenerator.fromScene(roomEnv, 0.04).texture;
      scene.environment = envTex;
      roomEnv.dispose();
      pmremGenerator.dispose();
    } catch {
      envTex = null;
    }

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
    const initPreset = CAMERA_PRESETS[initialCameraPreset];
    camera.position.set(...initPreset.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.minDistance = 5.0;
    controls.maxDistance = 24;
    controls.maxPolarAngle = Math.PI * 0.475;
    controls.target.set(...initPreset.target);
    controls.update();

    // Balanced Archival Noir 3-point warm/ivory lighting rig
    const hemiLight = new THREE.HemisphereLight(
      initTheme.isDark ? 0xf4efe6 : 0xffffff,
      initTheme.isDark ? 0x221d17 : 0x8c7f6a,
      initTheme.isDark ? 0.92 : 1.05,
    );
    hemiLight.position.set(0, 18, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(
      initTheme.isDark ? 0xfff4e0 : 0xfffaf0,
      initTheme.isDark ? 1.75 : 1.65,
    );
    keyLight.position.set(8.5, 13.5, 9.2);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      const d = 8.5;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 32;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xc8a464, initTheme.isDark ? 0.88 : 0.62);
    rimLight.position.set(-9, 7.5, -8.5);
    scene.add(rimLight);

    // Architectural machined stage floor with procedural grid texture
    const gridTex = createProceduralGridTexture(
      initTheme.isDark,
      initPal.accent,
      renderer.capabilities.getMaxAnisotropy(),
    );
    const floorGeo = new THREE.BoxGeometry(9.6, 0.22, 8.2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: gridTex,
      roughness: 0.72,
      metalness: 0.16,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.set(0, -0.11, 0);
    floorMesh.receiveShadow = !isSoftwareGl;
    scene.add(floorMesh);

    const rimGeo = new THREE.BoxGeometry(9.88, 0.15, 8.48);
    const rimMat = new THREE.MeshStandardMaterial({
      color: initTheme.isDark ? 0x2b251f : 0xc7bca7,
      roughness: 0.34,
      metalness: 0.68,
    });
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.position.set(0, -0.15, 0);
    scene.add(rimMesh);

    const compassOuterGeo = new THREE.RingGeometry(3.82, 3.88, 64);
    compassOuterGeo.rotateX(-Math.PI / 2);
    const compassInnerGeo = new THREE.RingGeometry(2.62, 2.66, 48);
    compassInnerGeo.rotateX(-Math.PI / 2);
    const compassMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(toSafeHex(initPal.accent, '#C8A464')),
      transparent: true,
      opacity: initTheme.isDark ? 0.34 : 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const compassOuterMesh = new THREE.Mesh(compassOuterGeo, compassMat);
    compassOuterMesh.position.y = 0.012;
    const compassInnerMesh = new THREE.Mesh(compassInnerGeo, compassMat);
    compassInnerMesh.position.y = 0.012;
    scene.add(compassOuterMesh);
    scene.add(compassInnerMesh);

    const reticleGroup = new THREE.Group();
    reticleGroup.position.set(0, 0.026, 0);
    reticleGroup.visible = false;

    const outerReticleGeo = new THREE.RingGeometry(0.52, 0.6, 32);
    outerReticleGeo.rotateX(-Math.PI / 2);
    const innerReticleGeo = new THREE.RingGeometry(0.36, 0.41, 24);
    innerReticleGeo.rotateX(-Math.PI / 2);
    const reticleMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(toSafeHex(initPal.accent, '#C8A464')),
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    reticleGroup.add(new THREE.Mesh(outerReticleGeo, reticleMat));
    reticleGroup.add(new THREE.Mesh(innerReticleGeo, reticleMat));
    scene.add(reticleGroup);

    const dataGroup = new THREE.Group();
    scene.add(dataGroup);

    const interactables: THREE.Object3D[] = [];
    const towers: AnimatedTowerHandle[] = [];
    const pulses: AnimatedPulseOrb[] = [];
    const hoveredMeshRef: { current: THREE.Object3D | null } = { current: null };

    let cameraAnimating = false;
    let userDragging = false;
    let lastFrameMs = performance.now();
    let elapsedSec = 0;

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const ctx = renderer.getContext() as WebGL2RenderingContext;
      if (ctx && typeof ctx.fenceSync === 'function') {
        const sync = ctx.fenceSync(ctx.SYNC_GPU_COMMANDS_COMPLETE, 0);
        ctx.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && ctx.getSyncParameter(sync, ctx.SYNC_STATUS);
          if (state === ctx.UNSIGNALED) {
            timerId = window.setTimeout(poll, 5);
          } else {
            if (sync) ctx.deleteSync(sync);
            timerId = window.setTimeout(cb, 80);
          }
        };
        timerId = window.setTimeout(poll, 5);
      } else {
        timerId = window.setTimeout(cb, 80);
      }
    }

    function tick() {
      if (disposed) return;
      const nowMs = performance.now();
      const dt = Math.min(0.065, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;
      elapsedSec += dt;

      if (cameraAnimating) {
        const k = 1 - Math.exp(-8.5 * dt);
        camera.position.lerp(_targetPos, k);
        controls.target.lerp(_targetLook, k);
        if (
          camera.position.distanceToSquared(_targetPos) < 0.0025 &&
          controls.target.distanceToSquared(_targetLook) < 0.0025
        ) {
          camera.position.copy(_targetPos);
          controls.target.copy(_targetLook);
          cameraAnimating = false;
        }
      } else if (liveOrbitRef.current && !userDragging && !hoveredMeshRef.current) {
        _orbitOffset.copy(camera.position).sub(controls.target);
        const angle = 0.42 * dt;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const nx = _orbitOffset.x * cosA - _orbitOffset.z * sinA;
        const nz = _orbitOffset.x * sinA + _orbitOffset.z * cosA;
        _orbitOffset.x = nx;
        _orbitOffset.z = nz;
        camera.position.copy(controls.target).add(_orbitOffset);
      }

      controls.update();

      compassOuterMesh.rotation.y = elapsedSec * 0.14;
      compassInnerMesh.rotation.y = -elapsedSec * 0.24;

      let activeHoveredTower: AnimatedTowerHandle | null = null;

      for (let i = 0; i < towers.length; i++) {
        const t = towers[i];
        const isHovered = hoveredMeshRef.current === t.columnMesh;
        if (isHovered) activeHoveredTower = t;

        const targetHover = isHovered ? 1 : 0;
        t.hoverAmount += (targetHover - t.hoverAmount) * (1 - Math.exp(-16 * dt));

        if (t.delayRemaining > 0) {
          t.delayRemaining = Math.max(0, t.delayRemaining - dt);
        } else {
          const desiredH = t.targetHeight * (1 + t.hoverAmount * 0.22);
          const springForce = -155 * (t.currentHeight - desiredH);
          const dampingForce = -16.5 * t.heightVelocity;
          t.heightVelocity += (springForce + dampingForce) * dt;
          t.currentHeight = Math.max(0.03, t.currentHeight + t.heightVelocity * dt);
        }

        const lateralScale = 1 + t.hoverAmount * 0.14;
        const baseLift = 0.08 + t.hoverAmount * 0.065;

        t.columnMesh.position.y = baseLift;
        t.columnMesh.scale.set(lateralScale, t.currentHeight, lateralScale);

        t.ribGroup.position.y = baseLift;
        t.ribGroup.scale.set(lateralScale, t.currentHeight, lateralScale);

        const crownY = baseLift + t.currentHeight + 0.05;
        t.crownMesh.position.y = crownY;
        t.crownMesh.scale.set(lateralScale, 1, lateralScale);

        const bob = Math.sin(elapsedSec * 2.6 + t.phase) * 0.048;
        t.gyroGroup.position.y = crownY + 0.2 + bob + t.hoverAmount * 0.09;
        t.gyroGroup.rotation.y = elapsedSec * (1.7 + t.hoverAmount * 3.0) + t.phase;
        t.gyroGroup.rotation.x = Math.sin(elapsedSec * 1.7 + t.phase) * 0.3;

        const idlePulse = 0.05 + Math.sin(elapsedSec * 2.1 + t.phase) * 0.025;
        const anyHovered = hoveredMeshRef.current !== null;
        t.columnMat.emissive.copy(t.baseColor);
        t.columnMat.emissiveIntensity = isHovered ? 0.52 : anyHovered ? 0.015 : idlePulse;
        t.beaconMat.emissiveIntensity = isHovered ? 1.05 : 0.38 + idlePulse * 2;
      }

      if (activeHoveredTower) {
        reticleGroup.visible = true;
        const rk = 1 - Math.exp(-18 * dt);
        reticleGroup.position.x += (activeHoveredTower.wx - reticleGroup.position.x) * rk;
        reticleGroup.position.z += (activeHoveredTower.wz - reticleGroup.position.z) * rk;
        reticleGroup.rotation.y = elapsedSec * 2.1;
        const pulseScale = 1 + Math.sin(elapsedSec * 6.5) * 0.07;
        reticleGroup.scale.set(pulseScale, 1, pulseScale);
      } else {
        reticleGroup.visible = false;
      }

      for (let i = 0; i < pulses.length; i++) {
        const p = pulses[i];
        const u = (elapsedSec * p.speed + p.offset) % 1;
        p.curve.getPointAt(u, _curvePt);
        p.orbMesh.position.copy(_curvePt);
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    }

    function transitionToCamera(preset: 'isometric' | 'elevation' | 'top-down') {
      const cfg = CAMERA_PRESETS[preset];
      _targetPos.set(...cfg.pos);
      _targetLook.set(...cfg.target);
      cameraAnimating = true;
    }

    function replayEmergence() {
      for (let i = 0; i < towers.length; i++) {
        const t = towers[i];
        t.currentHeight = 0.03;
        t.heightVelocity = 0;
        t.delayRemaining = t.point.xIndex * 0.07 + t.point.zIndex * 0.05;
      }
    }

    const handleControlStart = () => {
      userDragging = true;
      cameraAnimating = false;
    };
    const handleControlEnd = () => {
      userDragging = false;
    };
    controls.addEventListener('start', handleControlStart);
    controls.addEventListener('end', handleControlEnd);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let lastRaycastMs = 0;

    const handlePointerMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (now - lastRaycastMs < 32) return;
      lastRaycastMs = now;

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      if (hits.length > 0) {
        const hitMesh = hits[0].object;
        const pt = hitMesh.userData.spatialPoint as Spatial3DPPoint | undefined;
        if (pt) {
          hoveredMeshRef.current = hitMesh;
          renderer.domElement.style.cursor = 'pointer';
          setHoveredPoint({
            point: pt,
            x: ev.clientX - rect.left,
            y: ev.clientY - rect.top,
          });
          return;
        }
      }
      hoveredMeshRef.current = null;
      renderer.domElement.style.cursor = 'grab';
      setHoveredPoint(null);
    };

    const handlePointerLeave = () => {
      hoveredMeshRef.current = null;
      setHoveredPoint(null);
    };

    const handleClick = (ev: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      if (hits.length > 0) {
        const pt = hits[0].object.userData.spatialPoint as Spatial3DPPoint | undefined;
        if (pt && onSelectRef.current) {
          onSelectRef.current(pt.xLabel);
        }
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerleave', handlePointerLeave);
    renderer.domElement.addEventListener('click', handleClick);

    const resizeObserver = new ResizeObserver((entries) => {
      if (disposed) return;
      for (const entry of entries) {
        const w = Math.max(240, Math.round(entry.contentRect.width));
        const h = Math.max(240, Math.round(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        renderer.render(scene, camera);
      }
    });
    resizeObserver.observe(container);

    engineRef.current = {
      renderer,
      scene,
      camera,
      controls,
      hemiLight,
      keyLight,
      rimLight,
      dataGroup,
      floorMat,
      rimMat,
      compassMat,
      reticleGroup,
      reticleMat,
      interactables,
      towers,
      pulses,
      hoveredMeshRef,
      isSoftwareGl,
      transitionToCamera,
      replayEmergence,
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.removeEventListener('end', handleControlEnd);
      glCanvas.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerleave', handlePointerLeave);
      renderer.domElement.removeEventListener('click', handleClick);

      disposeObject3D(dataGroup);
      dataGroup.clear();
      interactables.length = 0;
      towers.length = 0;
      pulses.length = 0;

      controls.dispose();
      envTex?.dispose();
      floorMat.map?.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      rimGeo.dispose();
      rimMat.dispose();
      compassOuterGeo.dispose();
      compassInnerGeo.dispose();
      compassMat.dispose();
      outerReticleGeo.dispose();
      innerReticleGeo.dispose();
      reticleMat.dispose();
      renderer.renderLists?.dispose();
      renderer.forceContextLoss?.();
      renderer.dispose();
      container.innerHTML = '';
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasPoints]);

  // Rebuild 7-part Archival Noir monuments & spline conduits whenever data, theme, or scale updates
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng || webglUnavailable) return;

    const isDark = theme.isDark;
    const specChanged = prevSpecRef.current !== spec;
    prevSpecRef.current = spec;

    const bgHex = isDark ? 0x121110 : 0xf5f1e8;
    eng.scene.background = new THREE.Color(bgHex);
    eng.scene.fog = new THREE.Fog(bgHex, 15, 34);

    eng.hemiLight.color.setHex(isDark ? 0xf4efe6 : 0xffffff);
    eng.hemiLight.groundColor.setHex(isDark ? 0x221d17 : 0x8c7f6a);
    eng.hemiLight.intensity = isDark ? 0.92 : 1.05;
    eng.keyLight.color.setHex(isDark ? 0xfff4e0 : 0xfffaf0);
    eng.keyLight.intensity = isDark ? 1.75 : 1.65;
    eng.rimLight.color.setHex(0xc8a464);
    eng.rimLight.intensity = isDark ? 0.88 : 0.62;

    const safeAccent = toSafeHex(palette.accent, isDark ? '#C8A464' : '#8F6A2A');
    eng.rimMat.color.setHex(isDark ? 0x2b251f : 0xc7bca7);
    eng.compassMat.color.set(safeAccent);
    eng.compassMat.opacity = isDark ? 0.34 : 0.24;
    eng.reticleMat.color.set(safeAccent);

    const oldMap = eng.floorMat.map;
    eng.floorMat.map = createProceduralGridTexture(
      isDark,
      safeAccent,
      eng.renderer.capabilities.getMaxAnisotropy(),
    );
    eng.floorMat.needsUpdate = true;
    oldMap?.dispose();

    disposeObject3D(eng.dataGroup);
    eng.dataGroup.clear();
    eng.interactables.length = 0;
    eng.towers.length = 0;
    eng.pulses.length = 0;
    eng.hoveredMeshRef.current = null;

    const pts = spec.points;
    if (pts.length === 0) return;

    const nx = Math.max(1, spec.xCategories.length);
    const nz = Math.max(1, spec.zCategories.length);
    const maxAbsY = computeMaxAbsY(pts);

    const spacingX = Math.min(2.15, 7.2 / Math.max(1, nx));
    const spacingZ = Math.min(1.38, 5.8 / Math.max(1, nz));
    const barFoot = Math.min(0.66, Math.min(spacingX, spacingZ) * 0.56);

    const shadowGeo = new THREE.CircleGeometry(barFoot * 0.92, 24);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: isDark ? 0x050403 : 0x181512,
      transparent: true,
      opacity: isDark ? 0.54 : 0.18,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const plinthGeo = new THREE.BoxGeometry(barFoot * 1.16, 0.08, barFoot * 1.16);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x22201d : 0xd8d0c0,
      roughness: 0.68,
      metalness: 0.3,
    });

    const collarGeo = new THREE.CylinderGeometry(barFoot * 0.56, barFoot * 0.62, 0.036, 8);
    const collarMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0xc8a464 : 0x8f6a2a,
      roughness: 0.26,
      metalness: 0.85,
    });

    const half = barFoot * 0.43;
    const shape = new THREE.Shape();
    shape.moveTo(-half, -half);
    shape.lineTo(half, -half);
    shape.lineTo(half, half);
    shape.lineTo(-half, half);
    shape.closePath();

    const unitTowerGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 1,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: barFoot * 0.065,
      bevelThickness: 0.03,
    });
    unitTowerGeo.rotateX(-Math.PI / 2);

    const ribGeo = new THREE.BoxGeometry(barFoot * 0.08, 1, barFoot * 1.02);
    ribGeo.translate(0, 0.5, 0);
    const ribMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0xeae3d5 : 0x2b251f,
      roughness: 0.24,
      metalness: 0.78,
    });

    const capGeo = new THREE.CylinderGeometry(barFoot * 0.34, barFoot * 0.42, 0.075, 16);
    const capMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0xf4efe6 : 0x181512,
      roughness: 0.2,
      metalness: 0.78,
    });

    const torusGeo = new THREE.TorusGeometry(barFoot * 0.26, 0.016, 10, 24);
    const crystalGeo = new THREE.OctahedronGeometry(barFoot * 0.11, 0);

    const toneColors: Record<Spatial3DPPoint['colorTone'], string> = {
      accent: safeAccent,
      positive: toSafeHex(palette.positive, isDark ? '#10B981' : '#059669'),
      negative: toSafeHex(palette.negative, isDark ? '#F43F5E' : '#E11D48'),
      warning: toSafeHex(palette.warning, isDark ? '#F59E0B' : '#D97706'),
      neutral: toSafeHex(palette.neutral, isDark ? '#878075' : '#6F685E'),
    };

    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const ridgePointsByZ = new Map<number, THREE.Vector3[]>();

    for (let idx = 0; idx < pts.length; idx++) {
      const pt = pts[idx];
      const safeXIndex = Number.isFinite(pt.xIndex) ? pt.xIndex : 0;
      const safeZIndex = Number.isFinite(pt.zIndex) ? pt.zIndex : 0;
      const safeY = Number.isFinite(pt.yValue) ? Math.abs(pt.yValue) : 0;
      const wx = (safeXIndex - (nx - 1) / 2) * spacingX;
      const wz = (safeZIndex - (nz - 1) / 2) * spacingZ;
      const normH = Math.max(0.16, (safeY / maxAbsY) * 2.75 * heightScale);
      const baseColor = new THREE.Color(toneColors[pt.colorTone] ?? safeAccent);

      const towerGroup = new THREE.Group();
      towerGroup.position.set(wx, 0, wz);

      const contactDisc = new THREE.Mesh(shadowGeo.clone(), shadowMat.clone());
      contactDisc.position.y = 0.014;
      towerGroup.add(contactDisc);

      const plinth = new THREE.Mesh(plinthGeo.clone(), plinthMat.clone());
      plinth.position.y = 0.04;
      plinth.receiveShadow = !eng.isSoftwareGl;
      towerGroup.add(plinth);

      const collar = new THREE.Mesh(collarGeo.clone(), collarMat.clone());
      collar.position.y = 0.085;
      collar.rotation.y = Math.PI / 8;
      towerGroup.add(collar);

      const colMat = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        emissive: baseColor,
        emissiveIntensity: 0.05,
        roughness: 0.24,
        metalness: 0.24,
        clearcoat: 0.85,
        clearcoatRoughness: 0.16,
      });

      const startH =
        !specChanged || reduceMotion
          ? normH
          : eng.isSoftwareGl
            ? normH * 0.72
            : 0.04;

      const columnMesh = new THREE.Mesh(unitTowerGeo.clone(), colMat);
      columnMesh.position.y = 0.08;
      columnMesh.scale.set(1, startH, 1);
      columnMesh.castShadow = !eng.isSoftwareGl;
      columnMesh.receiveShadow = !eng.isSoftwareGl;
      columnMesh.userData.spatialPoint = pt;
      towerGroup.add(columnMesh);
      eng.interactables.push(columnMesh);

      const ribGroup = new THREE.Group();
      ribGroup.position.y = 0.08;
      ribGroup.scale.set(1, startH, 1);
      ribGroup.add(new THREE.Mesh(ribGeo.clone(), ribMat.clone()));
      towerGroup.add(ribGroup);

      const crown = new THREE.Mesh(capGeo.clone(), capMat.clone());
      crown.position.y = 0.08 + startH + 0.05;
      towerGroup.add(crown);

      const gyroGroup = new THREE.Group();
      gyroGroup.position.y = 0.08 + startH + 0.24;
      const beaconMat = new THREE.MeshStandardMaterial({
        color: baseColor,
        emissive: baseColor,
        emissiveIntensity: 0.38,
        roughness: 0.2,
        metalness: 0.74,
      });
      const ringMesh = new THREE.Mesh(torusGeo.clone(), beaconMat);
      ringMesh.rotation.x = Math.PI / 2;
      const crystalMesh = new THREE.Mesh(crystalGeo.clone(), beaconMat);
      gyroGroup.add(ringMesh);
      gyroGroup.add(crystalMesh);
      towerGroup.add(gyroGroup);

      eng.dataGroup.add(towerGroup);

      eng.towers.push({
        point: pt,
        wx,
        wz,
        targetHeight: normH,
        currentHeight: startH,
        heightVelocity: 0,
        delayRemaining:
          !specChanged || reduceMotion || eng.isSoftwareGl
            ? 0
            : pt.xIndex * 0.065 + pt.zIndex * 0.045,
        hoverAmount: 0,
        phase: idx * 0.75,
        baseColor,
        columnMesh,
        columnMat: colMat,
        ribGroup,
        crownMesh: crown,
        gyroGroup,
        beaconMat,
      });

      const list = ridgePointsByZ.get(safeZIndex) ?? [];
      list.push(new THREE.Vector3(wx, 0.14 + normH, wz));
      ridgePointsByZ.set(safeZIndex, list);
    }

    let zIdxCounter = 0;
    ridgePointsByZ.forEach((vecList) => {
      const sortedVecs = vecList.sort((a, b) => a.x - b.x);
      const uniqueVecs: THREE.Vector3[] = [];
      for (const v of sortedVecs) {
        const prev = uniqueVecs[uniqueVecs.length - 1];
        if (!prev || prev.distanceToSquared(v) > 1e-6) {
          uniqueVecs.push(v);
        }
      }
      if (uniqueVecs.length >= 2) {
        const curve = new THREE.CatmullRomCurve3(uniqueVecs);
        const tubeGeo = new THREE.TubeGeometry(
          curve,
          Math.max(16, uniqueVecs.length * 8),
          0.02,
          8,
          false,
        );
        const tubeMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(safeAccent),
          emissive: new THREE.Color(safeAccent),
          emissiveIntensity: 0.22,
          roughness: 0.26,
          metalness: 0.68,
          transparent: true,
          opacity: 0.76,
        });
        eng.dataGroup.add(new THREE.Mesh(tubeGeo, tubeMat));

        const orbGroup = new THREE.Group();
        const orbCoreGeo = new THREE.SphereGeometry(0.068, 12, 12);
        const orbCoreMat = new THREE.MeshBasicMaterial({
          color: isDark ? 0xf4efe6 : 0x181512,
        });
        const orbHaloGeo = new THREE.SphereGeometry(0.138, 12, 12);
        const orbHaloMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(safeAccent),
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        });
        orbGroup.add(new THREE.Mesh(orbCoreGeo, orbCoreMat));
        orbGroup.add(new THREE.Mesh(orbHaloGeo, orbHaloMat));
        curve.getPointAt(0, _curvePt);
        orbGroup.position.copy(_curvePt);
        eng.dataGroup.add(orbGroup);

        eng.pulses.push({
          curve,
          orbMesh: orbGroup,
          speed: 0.34,
          offset: (zIdxCounter * 0.29) % 1,
        });
        zIdxCounter++;
      }
    });

    shadowGeo.dispose();
    shadowMat.dispose();
    plinthGeo.dispose();
    plinthMat.dispose();
    collarGeo.dispose();
    collarMat.dispose();
    unitTowerGeo.dispose();
    ribGeo.dispose();
    ribMat.dispose();
    capGeo.dispose();
    capMat.dispose();
    torusGeo.dispose();
    crystalGeo.dispose();

    eng.renderer.render(eng.scene, eng.camera);
  }, [
    spec,
    theme.isDark,
    palette.accent,
    palette.positive,
    palette.negative,
    palette.warning,
    palette.neutral,
    heightScale,
    webglUnavailable,
  ]);

  if (spec.points.length === 0) {
    return <ChartEmptyState message="No 3D spatial topology nodes available" theme={theme} />;
  }

  const handleCameraChange = (preset: 'isometric' | 'elevation' | 'top-down') => {
    setActiveCamera(preset);
    engineRef.current?.transitionToCamera(preset);
  };

  const containerWidth = rootRef.current?.clientWidth ?? 420;
  const tooltipLeft = hoveredPoint
    ? Math.max(12, Math.min(hoveredPoint.x + 14, Math.max(12, containerWidth - 224)))
    : 12;
  const tooltipTop = hoveredPoint ? Math.max(48, Math.min(hoveredPoint.y - 52, 290)) : 48;

  const activePresetBg = theme.isDark ? palette.accent : theme.ink;
  const activePresetFg = theme.isDark ? theme.canvas : '#FAF7F2';

  return (
    <div
      ref={rootRef}
      className="relative w-full h-[412px] sm:h-[428px] rounded-lg overflow-hidden border select-none"
      style={{
        backgroundColor: theme.canvas,
        borderColor: theme.hairline,
        fontFamily: CHART_SANS_FONT,
      }}
    >
      {/* WebGL Canvas OR Clean 2.5D SVG Fallback */}
      {webglUnavailable ? (
        <div
          data-testid="three-spatial-canvas"
          data-webgl-fallback="2d-isometric"
          className="w-full h-full"
        >
          <Spatial2DFallback
            spec={spec}
            theme={theme}
            palette={palette}
            heightScale={heightScale}
            hoveredId={hoveredPoint?.point.id ?? null}
            onHoverPoint={setHoveredPoint}
            onSelectEntity={onSelectEntity}
          />
        </div>
      ) : (
        <div
          ref={canvasMountRef}
          data-testid="three-spatial-canvas"
          data-live-orbit={liveOrbit ? 'active' : 'paused'}
          className="w-full h-full"
        />
      )}

      {/* Minimal Top-Left Axis Legend (1px hairline, zero shadow, zero backdrop blur over WebGL) */}
      <div
        className="absolute top-3 left-3 z-10 pointer-events-none max-w-[calc(100%-24px)] truncate px-2.5 py-1.5 rounded-md border text-[11px]"
        style={{
          backgroundColor: theme.surface1,
          borderColor: theme.hairlineStrong,
          color: theme.inkSecondary,
        }}
      >
        <span className="font-semibold" style={{ color: theme.ink }}>
          {truncateChartLabel(spec.xAxisLabel, 18)}
        </span>
        <span aria-hidden="true"> × </span>
        <span className="font-semibold" style={{ color: theme.ink }}>
          {truncateChartLabel(spec.zAxisLabel, 18)}
        </span>
        <span aria-hidden="true"> → </span>
        <span style={{ fontFamily: CHART_MONO_FONT, color: palette.accent }}>
          {truncateChartLabel(spec.yAxisLabel, 18)}
        </span>
        <span className="hidden sm:inline" style={{ color: theme.inkMuted }}>
          {webglUnavailable
            ? ' · 2D Topology Mode · Hover Nodes'
            : ' · Drag to Orbit · Hover Towers'}
        </span>
      </div>

      {/* Raycasted 3D / 2D Hover Inspection Card */}
      {hoveredPoint && (
        <div
          className="absolute z-20 pointer-events-none w-[208px] px-3 py-2 rounded-md border text-xs"
          style={{
            left: tooltipLeft,
            top: tooltipTop,
            backgroundColor: theme.surface1,
            borderColor: palette.accent,
            color: theme.ink,
          }}
        >
          <div
            className="text-[10px] uppercase tracking-wider truncate"
            style={{ color: palette.accent, fontFamily: CHART_MONO_FONT }}
          >
            Node Locked · Click to Filter
          </div>
          <div className="font-semibold mt-0.5 truncate">{hoveredPoint.point.tooltipTitle}</div>
          <div
            className="font-mono tabular-nums text-sm font-semibold mt-0.5 truncate"
            style={{ color: palette.accent, fontFamily: CHART_MONO_FONT }}
          >
            {hoveredPoint.point.tooltipMetric}
          </div>
        </div>
      )}

      {/* Unified Collapsible Monochrome Bottom Control Dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center w-max max-w-[calc(100%-16px)]">
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          aria-label={dockCollapsed ? 'Show 3D viewport controls' : 'Hide 3D viewport controls'}
          className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-t-md border border-b-0 whitespace-nowrap shrink-0 transition-colors"
          style={{
            backgroundColor: theme.surface1,
            borderColor: theme.hairlineStrong,
            color: theme.inkSecondary,
          }}
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3 h-3" />
              <span>Show Controls</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3 h-3" />
              <span>Hide Controls</span>
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div
            className="flex flex-wrap items-center justify-center gap-0.5 sm:gap-1 px-1.5 py-1 rounded-md border max-w-full"
            style={{
              backgroundColor: theme.surface1,
              borderColor: theme.hairlineStrong,
              color: theme.inkSecondary,
            }}
          >
            {!webglUnavailable && (
              <>
                <div className="flex items-center gap-0.5" role="group" aria-label="3D camera view presets">
                  {(['isometric', 'elevation', 'top-down'] as const).map((preset) => {
                    const isActive = activeCamera === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleCameraChange(preset)}
                        className="px-1.5 py-0.5 text-[10.5px] font-medium rounded transition-colors whitespace-nowrap shrink-0"
                        style={
                          isActive
                            ? { backgroundColor: activePresetBg, color: activePresetFg }
                            : { color: theme.inkSecondary }
                        }
                      >
                        {preset === 'isometric'
                          ? 'Isometric'
                          : preset === 'elevation'
                            ? 'Elevation'
                            : 'Top-Down'}
                      </button>
                    );
                  })}
                </div>

                <div
                  className="hidden sm:block h-3.5 w-px mx-0.5"
                  style={{ backgroundColor: theme.hairline }}
                />

                <button
                  type="button"
                  aria-pressed={liveOrbit}
                  onClick={() => setLiveOrbit((v) => !v)}
                  className="flex items-center gap-1 px-1.5 py-0.5 text-[10.5px] font-medium rounded border transition-colors whitespace-nowrap shrink-0"
                  style={
                    liveOrbit
                      ? {
                          borderColor: palette.accent,
                          color: palette.accent,
                          backgroundColor: theme.isDark
                            ? 'rgba(200, 164, 100, 0.12)'
                            : 'rgba(143, 106, 42, 0.09)',
                        }
                      : {
                          borderColor: 'transparent',
                          color: theme.inkSecondary,
                        }
                  }
                >
                  {liveOrbit ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
                  <span>{liveOrbit ? 'Live Orbit' : 'Paused'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => engineRef.current?.replayEmergence()}
                  className="flex items-center gap-1 px-1.5 py-0.5 text-[10.5px] font-medium rounded transition-colors whitespace-nowrap shrink-0"
                  style={{ color: theme.ink }}
                  title="Replay staggered 3D spring emergence animation"
                >
                  <RotateCw className="w-2.5 h-2.5" style={{ color: palette.accent }} />
                  <span>Replay</span>
                </button>

                <div
                  className="hidden sm:block h-3.5 w-px mx-0.5"
                  style={{ backgroundColor: theme.hairline }}
                />
              </>
            )}

            <label
              className="flex items-center gap-1 text-[10.5px] whitespace-nowrap shrink-0"
              style={{ color: theme.inkSecondary }}
            >
              <span>Scale</span>
              <input
                type="range"
                min="0.5"
                max="1.8"
                step="0.1"
                value={heightScale}
                onChange={(e) => setHeightScale(Number(e.target.value))}
                aria-label="3D elevation scale"
                className="w-9 sm:w-11 cursor-pointer"
                style={{ accentColor: palette.accent }}
              />
              <span
                className="font-mono tabular-nums w-6 text-right"
                style={{ fontFamily: CHART_MONO_FONT, color: theme.ink }}
              >
                {heightScale.toFixed(1)}×
              </span>
            </label>

            <button
              type="button"
              onClick={() => {
                setHeightScale(1.0);
                if (!webglUnavailable) {
                  setLiveOrbit(true);
                  handleCameraChange('isometric');
                  engineRef.current?.replayEmergence();
                }
              }}
              aria-label="Reset 3D camera"
              className="p-1 rounded transition-colors shrink-0"
              style={{ color: theme.inkSecondary }}
              title="Reset Orbit & Scale"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
