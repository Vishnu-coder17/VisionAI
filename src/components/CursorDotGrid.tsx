import { memo, useEffect, useRef } from 'react';
import {
  buildGridColorLookupTable,
  getGridColorLutIndex,
} from '../utils/performanceHelpers';

const MAX_ACTIVE_DOTS = 512;

/**
 * Zero-GC cursor-reactive dotted grid backdrop.
 * - Pre-renders resting dots onto an offscreen canvas at resize time.
 * - Pre-renders the radial cursor aura onto a small reusable offscreen canvas.
 * - Uses precomputed color LUT + preallocated typed buffers so frames do 0 heap allocations.
 * - Caps canvas DPR at 1.5 for fast GPU fill-rate on lightweight/HiDPI laptops.
 */
export const CursorDotGrid = memo(function CursorDotGrid() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const spacing = 24;
    const influenceRadius = 175;
    const influenceRadiusSq = influenceRadius * influenceRadius;
    const baseRadius = 1.05;
    const auraHalf = Math.ceil(influenceRadius * 1.4);
    const auraSize = auraHalf * 2;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let cols = 0;
    let rows = 0;
    let offsetX = 0;
    let offsetY = 0;

    const offscreen = document.createElement('canvas');
    const offCtx = offscreen.getContext('2d');

    // Pre-render the radial cursor aura once at mount
    const auraCanvas = document.createElement('canvas');
    auraCanvas.width = auraSize;
    auraCanvas.height = auraSize;
    const auraCtx = auraCanvas.getContext('2d');
    if (auraCtx) {
      const auraGrad = auraCtx.createRadialGradient(
        auraHalf,
        auraHalf,
        0,
        auraHalf,
        auraHalf,
        influenceRadius * 1.35
      );
      auraGrad.addColorStop(0, 'rgba(255, 107, 43, 0.08)');
      auraGrad.addColorStop(0.45, 'rgba(255, 46, 147, 0.048)');
      auraGrad.addColorStop(0.8, 'rgba(56, 189, 248, 0.022)');
      auraGrad.addColorStop(1, 'rgba(9, 9, 13, 0)');
      auraCtx.fillStyle = auraGrad;
      auraCtx.fillRect(0, 0, auraSize, auraSize);
    }

    const colorLut = buildGridColorLookupTable();
    const dotGx = new Float32Array(MAX_ACTIVE_DOTS);
    const dotGy = new Float32Array(MAX_ACTIVE_DOTS);
    const dotX = new Float32Array(MAX_ACTIVE_DOTS);
    const dotY = new Float32Array(MAX_ACTIVE_DOTS);
    const dotR = new Float32Array(MAX_ACTIVE_DOTS);
    const dotLut = new Int16Array(MAX_ACTIVE_DOTS);

    const pointer = {
      targetX: -9999,
      targetY: -9999,
      x: -9999,
      y: -9999,
      alpha: 0,
      targetAlpha: 0,
    };

    let rafId = 0;
    let isDrawing = false;

    const rebuildRestingGrid = () => {
      cols = Math.ceil(width / spacing) + 1;
      rows = Math.ceil(height / spacing) + 1;
      offsetX = (width % spacing) * 0.5;
      offsetY = (height % spacing) * 0.5;

      if (!offCtx) return;
      offscreen.width = Math.max(1, Math.floor(width * dpr));
      offscreen.height = Math.max(1, Math.floor(height * dpr));
      offCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      offCtx.clearRect(0, 0, width, height);
      offCtx.fillStyle = 'rgba(255, 255, 255, 0.085)';
      offCtx.beginPath();

      for (let row = 0; row < rows; row++) {
        const gy = offsetY + row * spacing;
        for (let col = 0; col < cols; col++) {
          const gx = offsetX + col * spacing;
          offCtx.moveTo(gx + baseRadius, gy);
          offCtx.arc(gx, gy, baseRadius, 0, Math.PI * 2);
        }
      }
      offCtx.fill();
    };

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);

      if (offscreen.width > 0 && offscreen.height > 0) {
        ctx.drawImage(offscreen, 0, 0, width, height);
      }

      if (reducedMotion || pointer.alpha <= 0.01 || pointer.x < -500) {
        return;
      }

      const minCol = Math.max(0, Math.floor((pointer.x - influenceRadius - offsetX) / spacing));
      const maxCol = Math.min(cols - 1, Math.ceil((pointer.x + influenceRadius - offsetX) / spacing));
      const minRow = Math.max(0, Math.floor((pointer.y - influenceRadius - offsetY) / spacing));
      const maxRow = Math.min(rows - 1, Math.ceil((pointer.y + influenceRadius - offsetY) / spacing));

      let count = 0;
      for (let row = minRow; row <= maxRow; row++) {
        const gy = offsetY + row * spacing;
        const dy = gy - pointer.y;
        const dySq = dy * dy;
        for (let col = minCol; col <= maxCol; col++) {
          if (count >= MAX_ACTIVE_DOTS) break;
          const gx = offsetX + col * spacing;
          const dx = gx - pointer.x;
          const distSq = dx * dx + dySq;

          if (distSq >= influenceRadiusSq) continue;

          const dist = Math.sqrt(distSq);
          const t = 1 - dist / influenceRadius;
          const falloff = t * t * pointer.alpha;
          const invDist = dist > 0.001 ? 1 / dist : 0;
          const push = falloff * 3.4;

          dotGx[count] = gx;
          dotGy[count] = gy;
          dotX[count] = gx + dx * invDist * push;
          dotY[count] = gy + dy * invDist * push;
          dotR[count] = baseRadius + falloff * 1.15;
          dotLut[count] = getGridColorLutIndex(dy, dx, falloff);
          count++;
        }
      }

      if (count > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath();
        const clearR = baseRadius + 0.65;
        for (let i = 0; i < count; i++) {
          const gx = dotGx[i];
          const gy = dotGy[i];
          ctx.moveTo(gx + clearR, gy);
          ctx.arc(gx, gy, clearR, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.restore();
      }

      if (auraCanvas.width > 0) {
        ctx.save();
        ctx.globalAlpha = pointer.alpha;
        ctx.drawImage(auraCanvas, pointer.x - auraHalf, pointer.y - auraHalf);
        ctx.restore();
      }

      for (let i = 0; i < count; i++) {
        ctx.fillStyle = colorLut[dotLut[i]];
        ctx.beginPath();
        ctx.arc(dotX[i], dotY[i], dotR[i], 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      rebuildRestingGrid();
      drawFrame();
    };

    const tick = () => {
      if (document.hidden) {
        isDrawing = false;
        return;
      }

      const ease = 0.2;
      if (pointer.x < -1000 && pointer.targetX > -1000) {
        pointer.x = pointer.targetX;
        pointer.y = pointer.targetY;
      } else {
        pointer.x += (pointer.targetX - pointer.x) * ease;
        pointer.y += (pointer.targetY - pointer.y) * ease;
      }
      pointer.alpha += (pointer.targetAlpha - pointer.alpha) * 0.16;

      drawFrame();

      const dx = Math.abs(pointer.targetX - pointer.x);
      const dy = Math.abs(pointer.targetY - pointer.y);
      const da = Math.abs(pointer.targetAlpha - pointer.alpha);

      if (dx > 0.15 || dy > 0.15 || da > 0.005) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        isDrawing = false;
      }
    };

    const scheduleTick = () => {
      if (reducedMotion || isDrawing || document.hidden) return;
      isDrawing = true;
      rafId = window.requestAnimationFrame(tick);
    };

    const onPointerMove = (e: PointerEvent) => {
      pointer.targetX = e.clientX;
      pointer.targetY = e.clientY;
      pointer.targetAlpha = 1;
      scheduleTick();
    };

    const onPointerLeave = () => {
      pointer.targetAlpha = 0;
      scheduleTick();
    };

    const onVisibilityChange = () => {
      if (document.hidden && rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
        isDrawing = false;
      }
    };

    resize();
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="cursor-dot-grid"
      className="pointer-events-none fixed inset-0 z-0 transform-gpu print:hidden"
    />
  );
});
