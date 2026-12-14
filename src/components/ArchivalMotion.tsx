import { useEffect, useRef, type ButtonHTMLAttributes, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { motion, useMotionValue, useSpring, useTransform } from 'motion/react';

interface NoirAmbientFieldProps {
  dark: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseR: number;
  alpha: number;
  shape: 'dot' | 'cross' | 'diamond';
  brass: boolean;
  phase: number;
  depth: number;
}

interface ClickRipple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

const OCTA_VERTS: Vec3[] = [
  { x: 0, y: -1.15, z: 0 },
  { x: 1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 0, z: -1 },
  { x: 0, y: 1.15, z: 0 },
  { x: 0.42, y: 0, z: 0.42 },
  { x: -0.42, y: 0, z: 0.42 },
  { x: -0.42, y: 0, z: -0.42 },
  { x: 0.42, y: 0, z: -0.42 },
];

const OCTA_EDGES: Array<[number, number]> = [
  [0, 1],
  [0, 2],
  [0, 3],
  [0, 4],
  [5, 1],
  [5, 2],
  [5, 3],
  [5, 4],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 1],
  [6, 7],
  [7, 8],
  [8, 9],
  [9, 6],
  [0, 6],
  [5, 8],
];

function projectPolyhedron(
  cx: number,
  cy: number,
  radius: number,
  rx: number,
  ry: number,
  rz: number,
): Array<{ x: number; y: number; z: number }> {
  const cosX = Math.cos(rx);
  const sinX = Math.sin(rx);
  const cosY = Math.cos(ry);
  const sinY = Math.sin(ry);
  const cosZ = Math.cos(rz);
  const sinZ = Math.sin(rz);
  const fov = 340;

  return OCTA_VERTS.map((v) => {
    const y1 = v.y * cosX - v.z * sinX;
    const z1 = v.y * sinX + v.z * cosX;
    const x2 = v.x * cosY + z1 * sinY;
    const z2 = -v.x * sinY + z1 * cosY;
    const x3 = x2 * cosZ - y1 * sinZ;
    const y3 = x2 * sinZ + y1 * cosZ;
    const zScaled = z2 * radius;
    const scale = fov / (fov + zScaled + 120);
    return {
      x: cx + x3 * radius * scale,
      y: cy + y3 * radius * scale,
      z: z2,
    };
  });
}

export function NoirAmbientField({ dark }: NoirAmbientFieldProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const darkRef = useRef(dark);

  useEffect(() => {
    darkRef.current = dark;
  }, [dark]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const count = width < 768 ? 48 : 96;
    const particles: Particle[] = Array.from({ length: count }, (_, i) => {
      const seed = (i + 1) * 137.508;
      const frac = (n: number) => n - Math.floor(n);
      const px = frac(Math.sin(seed) * 43758.5453) * width;
      const py = frac(Math.cos(seed * 1.13) * 29481.2317) * height;
      const angle = frac(Math.sin(seed * 2.1) * 19381.4) * Math.PI * 2;
      const depth = 0.35 + frac(Math.sin(seed * 5.3) * 12491.7) * 1.35;
      const speed =
        (0.12 + frac(Math.cos(seed * 3.7) * 9182.3) * 0.24) * (0.65 + depth * 0.35);
      const shape: Particle['shape'] =
        i % 6 === 0 ? 'cross' : i % 9 === 0 ? 'diamond' : 'dot';
      return {
        x: px,
        y: py,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        baseR: 1.15 + frac(Math.sin(seed * 7.1) * 5182.9) * 1.35,
        alpha: 0.24 + frac(Math.cos(seed * 4.3) * 7712.1) * 0.28,
        shape,
        brass: i % 5 < 2,
        phase: seed,
        depth,
      };
    });

    const ripples: ClickRipple[] = [];
    let clickPulse = 0;

    const pointer = {
      targetX: width * 0.55,
      targetY: height * 0.38,
      x: width * 0.55,
      y: height * 0.38,
      vx: 0,
      vy: 0,
      active: false,
      presence: 0.32,
    };

    const onPointerMove = (e: globalThis.PointerEvent) => {
      pointer.targetX = e.clientX;
      pointer.targetY = e.clientY;
      pointer.active = true;
    };

    const onPointerLeave = () => {
      pointer.active = false;
    };

    const onPointerDown = (e: globalThis.PointerEvent) => {
      ripples.push({
        x: e.clientX,
        y: e.clientY,
        r: 10,
        maxR: 220,
        alpha: 0.5,
      });
      if (ripples.length > 5) ripples.shift();
      clickPulse = 1;
    };

    let rafId = 0;
    let hidden = document.hidden;

    const onVisibility = () => {
      hidden = document.hidden;
    };

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave);
    document.addEventListener('visibilitychange', onVisibility);

    let time = 0;

    const render = () => {
      rafId = window.requestAnimationFrame(render);
      if (hidden) return;

      time += 0.012;
      clickPulse *= 0.92;

      const prevX = pointer.x;
      const prevY = pointer.y;
      pointer.x += (pointer.targetX - pointer.x) * 0.095;
      pointer.y += (pointer.targetY - pointer.y) * 0.095;
      pointer.vx = pointer.x - prevX;
      pointer.vy = pointer.y - prevY;
      pointer.presence += ((pointer.active ? 1 : 0.3) - pointer.presence) * 0.065;

      ctx.clearRect(0, 0, width, height);

      const isDark = darkRef.current;
      const brassRgb = isDark ? '200, 164, 100' : '143, 106, 42';
      const ivoryRgb = isDark ? '244, 239, 230' : '24, 21, 18';

      // 1. Subtle cursor candlelight halo
      const haloRadius = width < 768 ? 260 : 440;
      const grad = ctx.createRadialGradient(
        pointer.x,
        pointer.y,
        0,
        pointer.x,
        pointer.y,
        haloRadius,
      );
      if (isDark) {
        grad.addColorStop(0, `rgba(200, 164, 100, ${(0.15 * pointer.presence).toFixed(3)})`);
        grad.addColorStop(0.45, `rgba(200, 164, 100, ${(0.055 * pointer.presence).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(200, 164, 100, 0)');
      } else {
        grad.addColorStop(0, `rgba(143, 106, 42, ${(0.11 * pointer.presence).toFixed(3)})`);
        grad.addColorStop(0.48, `rgba(143, 106, 42, ${(0.04 * pointer.presence).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(143, 106, 42, 0)');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // 2. Perspective drafting mesh
      const cols = width < 768 ? 10 : 22;
      const rows = width < 768 ? 8 : 13;
      const fov = 560;
      const camX = (pointer.x / Math.max(width, 1) - 0.5) * 38;
      const camY = (pointer.y / Math.max(height, 1) - 0.5) * 26;
      const gridPoints: Array<{ x: number; y: number; energy: number }> = new Array(
        cols * rows,
      );

      for (let r = 0; r < rows; r++) {
        const v = r / (rows - 1);
        for (let c = 0; c < cols; c++) {
          const u = c / (cols - 1) - 0.5;
          const wx = u * width * 1.48;
          const wy = (v - 0.48) * height * 1.18;
          const wz = (1 - v) * 260 + 40 + Math.sin(time * 0.9 + c * 0.48 + r * 0.36) * 8;

          const scale = fov / (fov + wz);
          let px = width * 0.5 + (wx - camX) * scale;
          let py = height * 0.53 + (wy - camY) * scale;
          let energy = 0;

          const dx = pointer.x - px;
          const dy = pointer.y - py;
          const dist = Math.hypot(dx, dy);
          if (dist < 250 && dist > 0.5) {
            const inf = Math.pow(1 - dist / 250, 2) * pointer.presence;
            px += (dx / dist) * inf * 16;
            py += (dy / dist) * inf * 10 - inf * 18;
            energy = Math.max(energy, inf);
          }

          for (let rIdx = 0; rIdx < ripples.length; rIdx++) {
            const rp = ripples[rIdx];
            const rdist = Math.hypot(px - rp.x, py - rp.y);
            const band = Math.abs(rdist - rp.r);
            if (band < 46) {
              const wave = (1 - band / 46) * rp.alpha;
              py -= wave * 16;
              energy = Math.max(energy, wave);
            }
          }

          gridPoints[r * cols + c] = { x: px, y: py, energy };
        }
      }

      const baseGridAlpha = isDark ? 0.042 : 0.05;
      ctx.lineWidth = 0.75;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const idx = r * cols + c;
          const pt = gridPoints[idx];
          if (c < cols - 1) {
            const right = gridPoints[idx + 1];
            const e = Math.max(pt.energy, right.energy);
            const a = baseGridAlpha + e * (isDark ? 0.25 : 0.22);
            ctx.strokeStyle = `rgba(${brassRgb}, ${a.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(pt.x, pt.y);
            ctx.lineTo(right.x, right.y);
            ctx.stroke();
          }
          if (r < rows - 1) {
            const down = gridPoints[idx + cols];
            const e = Math.max(pt.energy, down.energy);
            const a = baseGridAlpha + e * (isDark ? 0.25 : 0.22);
            ctx.strokeStyle = `rgba(${brassRgb}, ${a.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(pt.x, pt.y);
            ctx.lineTo(down.x, down.y);
            ctx.stroke();
          }
        }
      }

      // 3. Peripheral 3D wireframe polyhedra on desktop
      if (width >= 1024) {
        const anchors = [
          { x: width * 0.06, y: height * 0.34, r: 42 * (1 + clickPulse * 0.12), dir: 1 },
          { x: width * 0.94, y: height * 0.68, r: 48 * (1 + clickPulse * 0.12), dir: -1 },
        ];
        const edgeAlpha = isDark ? 0.2 : 0.18;
        const vertAlpha = isDark ? 0.5 : 0.42;

        for (let aIdx = 0; aIdx < anchors.length; aIdx++) {
          const anchor = anchors[aIdx];
          const lookX = ((pointer.x - anchor.x) / width) * 1.2;
          const lookY = ((pointer.y - anchor.y) / height) * 1.2;
          const rx = time * 0.28 * anchor.dir - lookY;
          const ry = time * 0.38 * anchor.dir + lookX;
          const rz = time * 0.16 * anchor.dir;
          const projected = projectPolyhedron(anchor.x, anchor.y, anchor.r, rx, ry, rz);

          ctx.strokeStyle = `rgba(${brassRgb}, ${edgeAlpha.toFixed(3)})`;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          for (let eIdx = 0; eIdx < OCTA_EDGES.length; eIdx++) {
            const [u, v] = OCTA_EDGES[eIdx];
            ctx.moveTo(projected[u].x, projected[u].y);
            ctx.lineTo(projected[v].x, projected[v].y);
          }
          ctx.stroke();

          ctx.fillStyle = `rgba(${brassRgb}, ${vertAlpha.toFixed(3)})`;
          for (let vIdx = 0; vIdx < 6; vIdx++) {
            const pv = projected[vIdx];
            ctx.beginPath();
            ctx.arc(pv.x, pv.y, 1.5 + (pv.z + 1) * 0.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // 4. Magnetic constellation particles
      const normX = (pointer.x / Math.max(width, 1) - 0.5) * -28;
      const normY = (pointer.y / Math.max(height, 1) - 0.5) * -22;
      const magneticRadius = 260;
      const linkRadius = 170;
      const nearCursor: Array<{ sx: number; sy: number; dist: number }> = [];

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;

        if (p.x < -24) p.x = width + 24;
        else if (p.x > width + 24) p.x = -24;
        if (p.y < -24) p.y = height + 24;
        else if (p.y > height + 24) p.y = -24;

        let sx = p.x + normX * p.depth;
        let sy = p.y + normY * p.depth;

        const dx = pointer.x - sx;
        const dy = pointer.y - sy;
        const dist = Math.hypot(dx, dy);

        let boost = 0;
        if (dist < magneticRadius && dist > 1) {
          const force = (1 - dist / magneticRadius) * pointer.presence;
          const pull = force * 32 * p.depth;
          sx += (dx / dist) * pull - (dy / dist) * force * 11;
          sy += (dy / dist) * pull + (dx / dist) * force * 11;
          p.x += pointer.vx * force * 0.085;
          p.y += pointer.vy * force * 0.085;
          boost = force;

          if (dist < linkRadius) {
            nearCursor.push({ sx, sy, dist });
          }
        }

        const twinkle = 0.85 + 0.15 * Math.sin(time * 2.0 + p.phase);
        const alpha = Math.min(0.88, (p.alpha + boost * 0.4) * twinkle);
        const radius = p.baseR * (0.72 + p.depth * 0.24) + boost * 1.0;

        if (p.shape === 'cross') {
          const arm = radius * 2.0;
          ctx.strokeStyle = `rgba(${brassRgb}, ${(alpha * 0.9).toFixed(3)})`;
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(sx - arm, sy);
          ctx.lineTo(sx + arm, sy);
          ctx.moveTo(sx, sy - arm);
          ctx.lineTo(sx, sy + arm);
          ctx.stroke();
        } else if (p.shape === 'diamond') {
          const d = radius * 1.55;
          ctx.strokeStyle = `rgba(${brassRgb}, ${(alpha * 0.85).toFixed(3)})`;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(sx, sy - d);
          ctx.lineTo(sx + d, sy);
          ctx.lineTo(sx, sy + d);
          ctx.lineTo(sx - d, sy);
          ctx.closePath();
          ctx.stroke();
        } else {
          ctx.fillStyle = p.brass
            ? `rgba(${brassRgb}, ${alpha.toFixed(3)})`
            : `rgba(${ivoryRgb}, ${(alpha * 0.8).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (pointer.presence > 0.3 && nearCursor.length > 1) {
        ctx.lineWidth = 0.8;
        for (let i = 0; i < nearCursor.length; i++) {
          const a = nearCursor[i];
          const cursorFade = (1 - a.dist / linkRadius) * 0.28 * pointer.presence;
          if (cursorFade > 0.02) {
            ctx.strokeStyle = `rgba(${brassRgb}, ${cursorFade.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.lineTo(pointer.x, pointer.y);
            ctx.stroke();
          }
          for (let j = i + 1; j < nearCursor.length; j++) {
            const b = nearCursor[j];
            const pairDist = Math.hypot(a.sx - b.sx, a.sy - b.sy);
            if (pairDist < 115) {
              const pairAlpha = (1 - pairDist / 115) * 0.22 * pointer.presence;
              ctx.strokeStyle = `rgba(${brassRgb}, ${pairAlpha.toFixed(3)})`;
              ctx.beginPath();
              ctx.moveTo(a.sx, a.sy);
              ctx.lineTo(b.sx, b.sy);
              ctx.stroke();
            }
          }
        }
      }

      // 5. Click ripples
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.r += 4.4;
        rp.alpha *= 0.94;
        if (rp.r >= rp.maxR || rp.alpha < 0.012) {
          ripples.splice(i, 1);
          continue;
        }
        ctx.strokeStyle = `rgba(${brassRgb}, ${(rp.alpha * 0.72).toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.stroke();
      }
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="no-print pointer-events-none fixed inset-0 z-0 h-full w-full"
    />
  );
}

interface NoirTiltCardProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  title?: string;
  'data-testid'?: string;
  maxTilt?: number;
  dark?: boolean;
  glare?: boolean;
  bare?: boolean;
  onClick?: () => void;
}

export function NoirTiltCard({
  children,
  className = '',
  style,
  title,
  'data-testid': dataTestId,
  maxTilt = 1.6,
  dark = true,
  glare = true,
  bare = false,
  onClick,
}: NoirTiltCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const glareRef = useRef<HTMLDivElement | null>(null);
  const animRef = useRef({
    targetRx: 0,
    targetRy: 0,
    rx: 0,
    ry: 0,
    running: false,
    rafId: 0,
  });

  useEffect(() => {
    const state = animRef.current;
    return () => {
      if (state.rafId) window.cancelAnimationFrame(state.rafId);
    };
  }, []);

  const step = () => {
    const state = animRef.current;
    const el = cardRef.current;
    if (!el) {
      state.running = false;
      return;
    }

    state.rx += (state.targetRx - state.rx) * 0.13;
    state.ry += (state.targetRy - state.ry) * 0.13;

    const settled =
      Math.abs(state.targetRx - state.rx) < 0.015 &&
      Math.abs(state.targetRy - state.ry) < 0.015;

    if (settled) {
      state.rx = state.targetRx;
      state.ry = state.targetRy;
    }

    el.style.transform = `perspective(1350px) rotateX(${state.rx.toFixed(2)}deg) rotateY(${state.ry.toFixed(2)}deg) translateZ(0)`;

    if (!settled) {
      state.rafId = window.requestAnimationFrame(step);
    } else {
      state.running = false;
    }
  };

  const ensureRunning = () => {
    const state = animRef.current;
    if (!state.running) {
      state.running = true;
      state.rafId = window.requestAnimationFrame(step);
    }
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const px = x / Math.max(rect.width, 1);
    const py = y / Math.max(rect.height, 1);

    el.style.setProperty('--mx', `${x.toFixed(1)}px`);
    el.style.setProperty('--my', `${y.toFixed(1)}px`);

    if (glareRef.current) {
      glareRef.current.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
      glareRef.current.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
      glareRef.current.style.opacity = '1';
    }

    animRef.current.targetRx = (0.5 - py) * maxTilt * 2;
    animRef.current.targetRy = (px - 0.5) * maxTilt * 2;
    ensureRunning();
  };

  const handlePointerLeave = () => {
    animRef.current.targetRx = 0;
    animRef.current.targetRy = 0;
    if (glareRef.current) {
      glareRef.current.style.opacity = '0';
    }
    ensureRunning();
  };

  const borderClass = bare
    ? ''
    : `noir-brass-border ${!dark ? 'noir-brass-border-light' : ''}`;

  return (
    <div
      ref={cardRef}
      data-testid={dataTestId}
      title={title}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={onClick}
      style={{ transformStyle: 'preserve-3d', willChange: 'transform', ...style }}
      className={`${borderClass} ${className}`.trim()}
    >
      {!bare && glare && (
        <div
          ref={glareRef}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-300 ${
            dark ? 'noir-glare-layer' : 'noir-glare-layer-light'
          }`}
        />
      )}
      {children}
    </div>
  );
}

interface MagneticButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  strength?: number;
}

export function MagneticButton({
  children,
  className = '',
  strength = 6,
  onClick,
  type = 'button',
  disabled,
  ...rest
}: MagneticButtonProps) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const x = useSpring(rawX, { stiffness: 280, damping: 18, mass: 0.6 });
  const y = useSpring(rawY, { stiffness: 280, damping: 18, mass: 0.6 });
  const innerX = useTransform(x, (v) => v * 0.35);
  const innerY = useTransform(y, (v) => v * 0.35);

  const handleMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (disabled || e.pointerType === 'touch' || !ref.current) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const rect = ref.current.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
    const ny = (e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
    rawX.set(nx * strength * 2);
    rawY.set(ny * strength * 2);
  };

  const handleLeave = () => {
    rawX.set(0);
    rawY.set(0);
  };

  return (
    <motion.button
      ref={ref}
      type={type}
      disabled={disabled}
      style={{ x, y }}
      whileHover={disabled ? undefined : { scale: 1.02 }}
      whileTap={disabled ? undefined : { scale: 0.97 }}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      onClick={onClick}
      className={className}
      {...(rest as Record<string, unknown>)}
    >
      <motion.span
        style={{ x: innerX, y: innerY }}
        className="pointer-events-none inline-flex items-center justify-center gap-1.5"
      >
        {children}
      </motion.span>
    </motion.button>
  );
}
