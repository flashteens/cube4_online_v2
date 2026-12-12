import React, { useEffect, useRef } from 'react';
import { isWildCard, type PublicPlayerInfo } from '@cube4/shared';
import { audioEngine } from '../audio/audioEngine';
import { cardAssetStore } from './assetLoader';

export interface CanvasFxEvent {
  id: number;
  kind: 'match' | 'half_match' | 'cut' | 'pass' | 'timeout';
  actorId: number;
  playedCardCode: number;
  wasWild: boolean;
  label: string;
  timestampMs: number;
}

export interface InspectedPlayerInfo {
  player: PublicPlayerInfo;
  anchorX: number;
  anchorY: number;
  source: 'hover' | 'drag';
}

interface TableCanvasProps {
  players: PublicPlayerInfo[];
  myPlayerId: number;
  currentTurnPlayerId: number | null;
  isMyTurn: boolean;
  hand: number[];
  pendingHandIndex: number | null;
  tableCard: number | null;
  tableCardWasWild: boolean;
  previousTableCard: number | null;
  previousTableCardWasWild: boolean;
  remainingSeconds: number | null;
  lastFx: CanvasFxEvent | null;
  yourTurnBannerAtMs: number | null;
  someoneWonAtMs: number | null;
  paused: boolean;
  disabled: boolean;
  emptyTableLabel: string;
  timesUpLabel: string;
  yourTurnPedestalLabel: string;
  yourTurnSplashLabel: string;
  someoneWonSplashLabel: string;
  onCardClick: (handIndex: number, cardCode: number) => void;
  onInspectPlayer: (info: InspectedPlayerInfo | null) => void;
}

interface CardHitBox {
  index: number;
  cardCode: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
  angle: number;
}

interface StandeeHitBox {
  player: PublicPlayerInfo;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  cx: number;
  topY: number;
  z: number;
}

const FLY_DURATION_MS = 230;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawCardCountBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  count: number,
  nowMs: number,
): void {
  let fill = '#10B981';
  let border = '#A7F3D0';
  if (count === 3) {
    fill = '#84CC16';
    border = '#ECFCCB';
  } else if (count === 2) {
    fill = '#EAB308';
    border = '#FEF08A';
  } else if (count <= 1) {
    fill = '#F97316';
    border = '#FED7AA';
  }

  const pulse = count === 1 ? 1 + 0.08 * Math.sin(nowMs * 0.011) : 1;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(pulse, pulse);

  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(1.6, radius * 0.11);
  ctx.strokeStyle = border;
  ctx.stroke();

  if (count <= 4) {
    const shown = Math.max(1, count);
    const cw = radius * 0.52;
    const ch = radius * 0.82;
    const step = shown === 1 ? 0 : (radius * 0.44) / (shown - 1);
    const startX = -((shown - 1) * step) / 2;
    for (let i = 0; i < shown; i++) {
      const ox = startX + i * step;
      const oy = (i - (shown - 1) / 2) * (radius * 0.12);
      drawRoundedRect(ctx, ox - cw / 2, oy - ch / 2, cw, ch, 2);
      ctx.fillStyle = '#FEFCE8';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#1E293B';
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = '#052E16';
    ctx.font = `900 ${Math.round(radius * 1.05)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(count), 0, 1);
  }
  ctx.restore();
}

function drawCrownIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(100, 116, 139, 0.88)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#FACC15';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-r * 0.52, r * 0.34);
  ctx.lineTo(-r * 0.58, -r * 0.24);
  ctx.lineTo(-r * 0.2, r * 0.05);
  ctx.lineTo(0, -r * 0.42);
  ctx.lineTo(r * 0.2, r * 0.05);
  ctx.lineTo(r * 0.58, -r * 0.24);
  ctx.lineTo(r * 0.52, r * 0.34);
  ctx.closePath();
  ctx.fillStyle = '#FDE047';
  ctx.fill();
  ctx.restore();
}

function drawForfeitIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(71, 85, 105, 0.88)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#94A3B8';
  ctx.stroke();

  const d = r * 0.42;
  ctx.beginPath();
  ctx.moveTo(-d, -d);
  ctx.lineTo(d, d);
  ctx.moveTo(d, -d);
  ctx.lineTo(-d, d);
  ctx.lineWidth = Math.max(2.4, r * 0.2);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();
  ctx.restore();
}

/**
 * Renders a textured perspective-warped vertical quadrilateral using sliced strips
 * so the closer edge is genuinely taller than the farther edge (true 2.5D depth).
 */
function drawPerspectiveQuadCard(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  xL: number,
  yTopL: number,
  yBotL: number,
  xR: number,
  yTopR: number,
  yBotR: number,
  isTurn: boolean,
  isHovered: boolean,
): void {
  ctx.save();

  // Clip to exact perspective quadrilateral
  ctx.beginPath();
  ctx.moveTo(xL, yTopL);
  ctx.lineTo(xR, yTopR);
  ctx.lineTo(xR, yBotR);
  ctx.lineTo(xL, yBotL);
  ctx.closePath();

  if (isTurn) {
    ctx.save();
    ctx.shadowColor = '#FDE047';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#312E81';
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.clip();

  const slices = 10;
  if (img && img.naturalWidth > 0) {
    const sw = img.naturalWidth / slices;
    for (let s = 0; s < slices; s++) {
      const u0 = s / slices;
      const u1 = (s + 1) / slices;
      const sx0 = xL + (xR - xL) * u0;
      const sx1 = xL + (xR - xL) * u1;
      const yt0 = yTopL + (yTopR - yTopL) * u0;
      const yb0 = yBotL + (yBotR - yBotL) * u0;
      const yt1 = yTopL + (yTopR - yTopL) * u1;
      const yb1 = yBotL + (yBotR - yBotL) * u1;

      const sliceX = Math.min(sx0, sx1);
      const sliceW = Math.max(1, Math.abs(sx1 - sx0) + 0.7);
      const sliceTop = (yt0 + yt1) * 0.5;
      const sliceBot = (yb0 + yb1) * 0.5;
      ctx.drawImage(
        img,
        s * sw,
        0,
        sw,
        img.naturalHeight,
        sliceX,
        sliceTop,
        sliceW,
        Math.max(1, sliceBot - sliceTop),
      );
    }
  } else {
    const g = ctx.createLinearGradient(xL, yTopL, xR, yBotR);
    g.addColorStop(0, '#4338CA');
    g.addColorStop(1, '#1E1B4B');
    ctx.fillStyle = g;
    ctx.fill();
  }
  ctx.restore();

  // Stroke crisp quadrilateral border
  ctx.beginPath();
  ctx.moveTo(xL, yTopL);
  ctx.lineTo(xR, yTopR);
  ctx.lineTo(xR, yBotR);
  ctx.lineTo(xL, yBotL);
  ctx.closePath();
  ctx.lineWidth = isTurn ? 3.2 : isHovered ? 2.6 : 1.5;
  ctx.strokeStyle = isTurn ? '#FDE047' : isHovered ? '#38BDF8' : 'rgba(125, 211, 252, 0.58)';
  ctx.stroke();

  ctx.restore();
}

export const TableCanvas: React.FC<TableCanvasProps> = ({
  players,
  myPlayerId,
  currentTurnPlayerId,
  isMyTurn,
  hand,
  pendingHandIndex,
  tableCard,
  tableCardWasWild,
  previousTableCard,
  previousTableCardWasWild,
  remainingSeconds,
  lastFx,
  yourTurnBannerAtMs,
  someoneWonAtMs,
  paused,
  disabled,
  emptyTableLabel,
  timesUpLabel,
  yourTurnPedestalLabel,
  yourTurnSplashLabel,
  someoneWonSplashLabel,
  onCardClick,
  onInspectPlayer,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({
    players,
    myPlayerId,
    currentTurnPlayerId,
    isMyTurn,
    hand,
    pendingHandIndex,
    tableCard,
    tableCardWasWild,
    previousTableCard,
    previousTableCardWasWild,
    remainingSeconds,
    lastFx,
    yourTurnBannerAtMs,
    someoneWonAtMs,
    paused,
    disabled,
    emptyTableLabel,
    timesUpLabel,
    yourTurnPedestalLabel,
    yourTurnSplashLabel,
    someoneWonSplashLabel,
    onCardClick,
    onInspectPlayer,
  });
  propsRef.current = {
    players,
    myPlayerId,
    currentTurnPlayerId,
    isMyTurn,
    hand,
    pendingHandIndex,
    tableCard,
    tableCardWasWild,
    previousTableCard,
    previousTableCardWasWild,
    remainingSeconds,
    lastFx,
    yourTurnBannerAtMs,
    someoneWonAtMs,
    paused,
    disabled,
    emptyTableLabel,
    timesUpLabel,
    yourTurnPedestalLabel,
    yourTurnSplashLabel,
    someoneWonSplashLabel,
    onCardClick,
    onInspectPlayer,
  };

  // Interactive refs (zero React re-renders inside RAF loop)
  const wheelAngleRef = useRef(0);
  const wheelReturningRef = useRef(false);
  const arrowAngleRef = useRef(0);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    lastX: number;
    tickAccumRad: number;
  }>({ active: false, pointerId: -1, lastX: 0, tickAccumRad: 0 });
  const hoverCardIdxRef = useRef<number>(-1);
  const hoverStandeeIdRef = useRef<number | null>(null);
  const cardHitBoxesRef = useRef<CardHitBox[]>([]);
  const standeeHitBoxesRef = useRef<StandeeHitBox[]>([]);
  const wheelSeatPosRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const lastInspectSigRef = useRef<string>('');
  const lastClickHandPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    cardAssetStore.preloadAll();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = 800;
    let height = 500;
    let lastTime = performance.now();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      width = rect.width;
      height = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const drawCardSprite = (
      cardCode: number,
      x: number,
      y: number,
      w: number,
      h: number,
      nowMs: number,
      alpha = 1,
    ) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      drawRoundedRect(ctx, x, y, w, h, Math.max(7, w * 0.08));
      ctx.clip();

      if (isWildCard(cardCode)) {
        const cycle = (nowMs / 600) % 4;
        const idx0 = Math.floor(cycle);
        const idx1 = (idx0 + 1) % 4;
        const frac = cycle - idx0;
        const img0 = cardAssetStore.getWildFrame(idx0);
        const img1 = cardAssetStore.getWildFrame(idx1);
        if (img0) ctx.drawImage(img0, x, y, w, h);
        else {
          ctx.fillStyle = '#FEF9C3';
          ctx.fillRect(x, y, w, h);
        }
        if (img1) {
          ctx.globalAlpha = alpha * frac;
          ctx.drawImage(img1, x, y, w, h);
        }
      } else {
        const img = cardAssetStore.getCardImage(cardCode);
        if (img) {
          ctx.drawImage(img, x, y, w, h);
        } else {
          ctx.fillStyle = '#FEF9C3';
          ctx.fillRect(x, y, w, h);
        }
      }
      ctx.restore();
    };

    const emitInspect = (info: InspectedPlayerInfo | null) => {
      const sig = info
        ? `${info.source}:${info.player.id}:${info.player.cardCount}:${info.player.status}:${Math.round(info.anchorX / 8)}:${Math.round(info.anchorY / 8)}`
        : '';
      if (sig !== lastInspectSigRef.current) {
        lastInspectSigRef.current = sig;
        propsRef.current.onInspectPlayer(info);
      }
    };

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const p = propsRef.current;

      // Auto-reset wheel smoothly back to 0 upon pointer release
      if (!dragRef.current.active && wheelReturningRef.current) {
        let diff = -wheelAngleRef.current;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const step = diff * Math.min(1, dt * 6.5);
        wheelAngleRef.current += step;
        dragRef.current.tickAccumRad += Math.abs(step);
        const tenDeg = Math.PI / 18;
        if (dragRef.current.tickAccumRad >= tenDeg) {
          dragRef.current.tickAccumRad %= tenDeg;
          audioEngine.playSfx('HD', 0.28);
        }
        if (Math.abs(diff) < 0.005) {
          wheelAngleRef.current = 0;
          wheelReturningRef.current = false;
          if (hoverStandeeIdRef.current === null) {
            emitInspect(null);
          }
        }
      }

      // Clear background
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#02052E');
      bgGrad.addColorStop(0.55, '#070E48');
      bgGrad.addColorStop(1, '#02052E');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      const isPortrait = width < 640 && height > width;
      const largeFactor = width > 1000 ? Math.min(1, (width - 1000) / 650) : 0;

      const wheelZoneH = isPortrait ? height * 0.34 : height * (0.43 - largeFactor * 0.02);
      const trayTop = wheelZoneH + 6;
      const trayH = height - trayTop - 8;
      const trayMarginX = Math.max(10, width * 0.025);
      const trayW = width - trayMarginX * 2;

      // =====================================================
      // 1. UNIFIED 3D PERSPECTIVE TURNTABLE & 5:8 STANDEES FLUSH ON RIM
      // =====================================================
      const wheelCx = width / 2;
      const wheelCy = wheelZoneH * 0.72;
      const wheelRx = Math.min(width * 0.43, 450 + largeFactor * 120);
      const wheelRy = Math.min(wheelZoneH * 0.23, 62 + largeFactor * 14);
      const camZ = 3.6;

      // Exact 5:8 card aspect ratio (750 / 1200 = 0.625) — never squashed or over-wide!
      const standeeAspect = 750 / 1200;
      const standeeHeightBase = Math.min(
        136 + largeFactor * 28,
        Math.max(76, wheelZoneH * 0.54),
      );
      const maxCardFrontW = standeeHeightBase * standeeAspect;
      // Compute 3D half-width directly from maxCardFrontW / wheelRx so front width === 0.625 * height!
      const crowdScale = p.players.length > 14 ? 0.82 : p.players.length > 10 ? 0.9 : 1.0;
      const standeeHalfW3D = (maxCardFrontW * 0.5 * crowdScale) / Math.max(1, wheelRx);

      const project3D = (X: number, Y: number, Z: number) => {
        const persp = (camZ - 1.0) / (camZ - Z);
        return {
          sx: wheelCx + X * wheelRx * persp,
          sy: wheelCy + Z * wheelRy * persp - Y * standeeHeightBase * persp,
          persp,
        };
      };

      // Draw true perspective-projected turntable disc (72-point 3D circle at Y = 0, R = 1.0)
      // so every standee's bottom aligns 100% flush with the outer circumference!
      ctx.save();
      ctx.beginPath();
      const rimSegments = 72;
      for (let i = 0; i <= rimSegments; i++) {
        const a = (i * Math.PI * 2) / rimSegments;
        const pt = project3D(Math.sin(a), 0, Math.cos(a));
        if (i === 0) ctx.moveTo(pt.sx, pt.sy);
        else ctx.lineTo(pt.sx, pt.sy);
      }
      ctx.closePath();

      const discGrad = ctx.createRadialGradient(
        wheelCx,
        wheelCy,
        wheelRx * 0.08,
        wheelCx,
        wheelCy,
        wheelRx,
      );
      discGrad.addColorStop(0, '#1E1B4B');
      discGrad.addColorStop(0.55, '#3730A3');
      discGrad.addColorStop(0.88, '#4F46E5');
      discGrad.addColorStop(1, '#38BDF8');
      ctx.fillStyle = discGrad;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.82)';
      ctx.stroke();

      ctx.clip();
      const centerPt = project3D(0, 0, 0);
      const spokes = Math.max(4, Math.min(p.players.length || 4, 12));
      for (let i = 0; i < spokes; i++) {
        const a = wheelAngleRef.current + (i * Math.PI * 2) / spokes;
        const rimPt = project3D(Math.sin(a), 0, Math.cos(a));
        ctx.beginPath();
        ctx.moveTo(centerPt.sx, centerPt.sy);
        ctx.lineTo(rimPt.sx, rimPt.sy);
        ctx.strokeStyle = 'rgba(147, 197, 253, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      // Perspective inner ring (R = 0.56)
      ctx.beginPath();
      for (let i = 0; i <= rimSegments; i++) {
        const a = (i * Math.PI * 2) / rimSegments;
        const pt = project3D(Math.sin(a) * 0.56, 0, Math.cos(a) * 0.56);
        if (i === 0) ctx.moveTo(pt.sx, pt.sy);
        else ctx.lineTo(pt.sx, pt.sy);
      }
      ctx.closePath();
      ctx.strokeStyle = 'rgba(165, 180, 252, 0.3)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Rotating turn arrow on turntable pointing toward currentTurnPlayerId (in unified 3D space!)
      const totalPlayers = p.players.length;
      const mySeatIdx = Math.max(
        0,
        p.players.findIndex((pl) => pl.id === p.myPlayerId),
      );
      const turnSeatIdx =
        p.currentTurnPlayerId !== null
          ? p.players.findIndex((pl) => pl.id === p.currentTurnPlayerId)
          : -1;

      if (turnSeatIdx !== -1 && totalPlayers > 0) {
        const targetPhi =
          wheelAngleRef.current + ((turnSeatIdx - mySeatIdx) * Math.PI * 2) / totalPlayers;
        let dPhi = targetPhi - arrowAngleRef.current;
        while (dPhi > Math.PI) dPhi -= Math.PI * 2;
        while (dPhi < -Math.PI) dPhi += Math.PI * 2;
        arrowAngleRef.current += dPhi * Math.min(1, dt * 12);

        const aSin = Math.sin(arrowAngleRef.current);
        const aCos = Math.cos(arrowAngleRef.current);
        const tipPt = project3D(aSin * 0.84, 0, aCos * 0.84);
        const baseL = project3D(aSin * 0.42 + aCos * 0.085, 0, aCos * 0.42 - aSin * 0.085);
        const baseR = project3D(aSin * 0.42 - aCos * 0.085, 0, aCos * 0.42 + aSin * 0.085);

        ctx.beginPath();
        ctx.moveTo(centerPt.sx, centerPt.sy);
        ctx.lineTo(tipPt.sx, tipPt.sy);
        ctx.strokeStyle = '#FEF08A';
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(tipPt.sx, tipPt.sy);
        ctx.lineTo(baseL.sx, baseL.sy);
        ctx.lineTo(baseR.sx, baseR.sy);
        ctx.closePath();
        ctx.fillStyle = '#FDE047';
        ctx.fill();
      }
      ctx.restore();

      // Project every standee's 3D quadrilateral flush on the outer rim (R = 0.995)
      const projected = p.players.map((player, idx) => {
        const phi =
          wheelAngleRef.current +
          (totalPlayers > 0 ? ((idx - mySeatIdx) * Math.PI * 2) / totalPlayers : 0);
        const rimR = 0.995;
        const cx3 = Math.sin(phi) * rimR;
        const cz3 = Math.cos(phi) * rimR;
        const tx = Math.cos(phi);
        const tz = -Math.sin(phi);

        const x3L = cx3 - standeeHalfW3D * tx;
        const z3L = cz3 - standeeHalfW3D * tz;
        const x3R = cx3 + standeeHalfW3D * tx;
        const z3R = cz3 + standeeHalfW3D * tz;

        const bL = project3D(x3L, 0, z3L);
        const bR = project3D(x3R, 0, z3R);
        const tL = project3D(x3L, 1.0, z3L);
        const tR = project3D(x3R, 1.0, z3R);
        const centerProj = project3D(cx3, 0.5, cz3);

        // Order screen left/right cleanly so card face never flips inside-out
        const swap = bL.sx > bR.sx;
        let xL = swap ? bR.sx : bL.sx;
        let xR = swap ? bL.sx : bR.sx;
        const yBotL = swap ? bR.sy : bL.sy;
        const yBotR = swap ? bL.sy : bR.sy;
        const yTopL = swap ? tR.sy : tL.sy;
        const yTopR = swap ? tL.sy : tR.sy;

        // Guarantee subtle minimum visual thickness when nearly edge-on
        if (xR - xL < 6) {
          const mid = (xL + xR) * 0.5;
          xL = mid - 3;
          xR = mid + 3;
        }

        wheelSeatPosRef.current.set(player.id, { x: centerProj.sx, y: centerProj.sy });

        return {
          player,
          phi,
          z: cz3,
          persp: centerProj.persp,
          cx: (xL + xR) * 0.5,
          xL,
          xR,
          yBotL,
          yBotR,
          yTopL,
          yTopR,
        };
      });

      projected.sort((a, b) => a.z - b.z);

      const cardBackImg = cardAssetStore.getCardBack();
      const standeeHitBoxes: StandeeHitBox[] = [];

      // If dragging or returning, surface front-most opponent info automatically
      if (dragRef.current.active || wheelReturningRef.current) {
        let bestItem: (typeof projected)[number] | null = null;
        for (const item of projected) {
          if (item.player.id !== p.myPlayerId && (!bestItem || item.z > bestItem.z)) {
            bestItem = item;
          }
        }
        if (bestItem && Math.abs(wheelAngleRef.current) > 0.08) {
          emitInspect({
            player: bestItem.player,
            anchorX: bestItem.cx,
            anchorY: Math.min(bestItem.yTopL, bestItem.yTopR),
            source: 'drag',
          });
        }
      }

      const refCardW = maxCardFrontW * crowdScale;
      const refCardH = standeeHeightBase;

      for (const item of projected) {
        const { player, persp, cx, xL, xR, yBotL, yBotR, yTopL, yTopR, z } = item;
        const isSelf = player.id === p.myPlayerId;
        const isTurn = player.id === p.currentTurnPlayerId;
        const isHovered = hoverStandeeIdRef.current === player.id;

        const minY = Math.min(yTopL, yTopR);
        const maxY = Math.max(yBotL, yBotR);

        if (isSelf) {
          const pw = Math.max(58, refCardW * 1.18 * persp);
          const ph = (isTurn ? 46 : 36) * persp;
          const baseY = (yBotL + yBotR) * 0.5;
          const topY = baseY - ph - 6 * persp;

          standeeHitBoxes.push({
            player,
            minX: cx - pw / 2,
            maxX: cx + pw / 2,
            minY: topY,
            maxY: baseY,
            cx,
            topY,
            z,
          });

          ctx.save();
          // Pedestal legs
          ctx.fillStyle = isTurn ? '#FACC15' : '#84CC16';
          ctx.fillRect(cx - pw * 0.26, baseY - 8 * persp, pw * 0.14, 10 * persp);
          ctx.fillRect(cx + pw * 0.12, baseY - 8 * persp, pw * 0.14, 10 * persp);

          if (isTurn) {
            ctx.shadowColor = '#FDE047';
            ctx.shadowBlur = 18;
          }
          drawRoundedRect(ctx, cx - pw / 2, topY, pw, ph, 9 * persp);
          const selfGrad = ctx.createLinearGradient(cx, topY, cx, topY + ph);
          if (isTurn) {
            selfGrad.addColorStop(0, '#FEF08A');
            selfGrad.addColorStop(0.5, '#F59E0B');
            selfGrad.addColorStop(1, '#DC2626');
          } else {
            selfGrad.addColorStop(0, '#D9F99D');
            selfGrad.addColorStop(1, '#65A30D');
          }
          ctx.fillStyle = selfGrad;
          ctx.fill();
          ctx.lineWidth = isTurn ? 3 : 2;
          ctx.strokeStyle = isTurn ? '#FFFFFF' : '#38BDF8';
          ctx.stroke();

          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          if (isTurn) {
            // Prominent "輪到您了" / "YOUR TURN" plaque on pedestal
            ctx.fillStyle = '#FFFFFF';
            ctx.font = `900 ${Math.round(Math.max(11, 13 * persp))}px system-ui, sans-serif`;
            ctx.fillText(p.yourTurnPedestalLabel, cx, topY + ph * 0.36);
            ctx.fillStyle = '#FEF08A';
            ctx.font = `800 ${Math.round(Math.max(10, 11 * persp))}px system-ui, sans-serif`;
            ctx.fillText(String(player.id), cx, topY + ph * 0.74);
          } else {
            ctx.fillStyle = '#C2410C';
            ctx.font = `900 ${Math.round(Math.max(12, 16 * persp))}px system-ui, sans-serif`;
            ctx.fillText(String(player.id), cx, topY + ph * 0.52);
          }
          ctx.restore();
        } else {
          standeeHitBoxes.push({
            player,
            minX: xL - 4,
            maxX: xR + 4,
            minY: minY - 4,
            maxY: maxY + 4,
            cx,
            topY: minY,
            z,
          });

          const quadW = xR - xL;
          const midTopY = (yTopL + yTopR) * 0.5;
          const midBotY = (yBotL + yBotR) * 0.5;
          const midH = Math.max(12, midBotY - midTopY);
          const slope = ((yTopR + yBotR) * 0.5 - (yTopL + yBotL) * 0.5) / Math.max(1, quadW);
          const scaleX = quadW / refCardW;
          const scaleY = midH / refCardH;

          if (player.status === 'playing' || player.status === 'waiting') {
            // True 2.5D Perspective Quadrilateral standee
            drawPerspectiveQuadCard(
              ctx,
              cardBackImg,
              xL,
              yTopL,
              yBotL,
              xR,
              yTopR,
              yBotR,
              isTurn,
              isHovered,
            );

            // Transform interior UI (Numeric ID oval + card count badge) proportionally onto the perspective plane!
            ctx.save();
            ctx.transform(scaleX, slope * scaleX, 0, scaleY, cx, midTopY);

            // Teal numeric ID oval (STRICTLY numeric ID so it never overflows!)
            const ovalRx = refCardW * 0.42;
            const ovalRy = refCardH * 0.11;
            ctx.beginPath();
            ctx.ellipse(0, refCardH * 0.22, ovalRx, ovalRy, 0, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(13, 148, 136, 0.94)';
            ctx.fill();
            ctx.lineWidth = 1.6;
            ctx.strokeStyle = isTurn ? '#FEF08A' : '#67E8F9';
            ctx.stroke();

            if (quadW > 14) {
              ctx.fillStyle = '#FFFFFF';
              ctx.font = `900 ${Math.round(refCardH * 0.145)}px system-ui, sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(String(player.id), 0, refCardH * 0.225);
            }

            // Card count badge
            const badgeR = Math.min(refCardW * 0.38, refCardH * 0.22);
            drawCardCountBadge(ctx, 0, refCardH * 0.62, badgeR, player.cardCount, now);
            ctx.restore();
          } else {
            // Won or Forfeited standee (perspective-scaled oval + crown/X)
            ctx.save();
            const badgeR = Math.max(12, refCardW * 0.34 * persp);
            ctx.beginPath();
            ctx.ellipse(cx, midTopY + midH * 0.24, badgeR * 1.0, badgeR * 0.44, 0, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(15, 118, 110, 0.78)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(103, 232, 249, 0.65)';
            ctx.lineWidth = 1.2;
            ctx.stroke();

            ctx.fillStyle = '#ECFEFF';
            ctx.font = `800 ${Math.round(Math.max(10, 12 * persp))}px system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(player.id), cx, midTopY + midH * 0.245);

            if (player.status === 'won') {
              drawCrownIcon(ctx, cx, midTopY + midH * 0.62, badgeR);
              if (player.rank !== null) {
                ctx.fillStyle = '#FEF08A';
                ctx.font = `900 ${Math.round(Math.max(10, 11 * persp))}px system-ui, sans-serif`;
                ctx.fillText(`#${player.rank}`, cx, midTopY + midH * 0.62 + badgeR + 10 * persp);
              }
            } else {
              drawForfeitIcon(ctx, cx, midTopY + midH * 0.62, badgeR);
            }
            ctx.restore();
          }

          // Mini action callout floating briefly above the acting opponent standee on the wheel
          if (p.lastFx && p.lastFx.actorId === player.id) {
            const age = now - p.lastFx.timestampMs;
            if (age >= 0 && age < 950) {
              const alpha = age > 650 ? Math.max(0, 1 - (age - 650) / 300) : 1;
              ctx.save();
              ctx.globalAlpha = alpha;
              const tagY = minY - 12 - (age / 950) * 10;
              ctx.font = `900 ${Math.round(Math.max(11, 13 * persp))}px system-ui, sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              if (p.lastFx.kind === 'pass' || p.lastFx.kind === 'timeout') {
                ctx.fillStyle = '#DC2626';
                ctx.beginPath();
                ctx.ellipse(cx, tagY, 24 * persp, 11 * persp, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = '#FDE047';
                ctx.lineWidth = 1.8;
                ctx.stroke();
                ctx.fillStyle = '#FDE047';
                ctx.fillText('PASS', cx, tagY + 0.5);
              } else {
                ctx.lineWidth = 3.5;
                ctx.strokeStyle = '#0F172A';
                ctx.strokeText(p.lastFx.label, cx, tagY);
                ctx.fillStyle =
                  p.lastFx.kind === 'cut'
                    ? '#FDE047'
                    : p.lastFx.kind === 'match'
                      ? '#4ADE80'
                      : '#7DD3FC';
                ctx.fillText(p.lastFx.label, cx, tagY);
              }
              ctx.restore();
            }
          }
        }
      }
      standeeHitBoxesRef.current = standeeHitBoxes;

      // =====================================================
      // 2. EMERALD PLAY TRAY + YOUR TURN GLOW + CUT FLASH
      // =====================================================
      const trayRadius = 24;
      drawRoundedRect(ctx, trayMarginX, trayTop, trayW, trayH, trayRadius);
      const trayGrad = ctx.createRadialGradient(
        width / 2,
        trayTop + trayH * 0.45,
        trayW * 0.05,
        width / 2,
        trayTop + trayH * 0.5,
        trayW * 0.65,
      );
      trayGrad.addColorStop(0, p.isMyTurn ? '#55A64E' : '#4A8E46');
      trayGrad.addColorStop(1, p.isMyTurn ? '#2D6630' : '#26532A');
      ctx.fillStyle = trayGrad;
      ctx.fill();

      // Persistent glowing golden-lime rim while it is YOUR turn
      if (p.isMyTurn && !p.paused) {
        const turnPulse = 0.55 + 0.45 * Math.sin(now * 0.0065);
        ctx.save();
        drawRoundedRect(ctx, trayMarginX, trayTop, trayW, trayH, trayRadius);
        ctx.shadowColor = '#FDE047';
        ctx.shadowBlur = 16 + turnPulse * 14;
        ctx.lineWidth = 5;
        ctx.strokeStyle = `rgba(253, 224, 71, ${(0.55 + 0.4 * turnPulse).toFixed(3)})`;
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#86EFAC';
        ctx.stroke();
      }

      drawRoundedRect(
        ctx,
        trayMarginX + 5,
        trayTop + 5,
        trayW - 10,
        trayH - 10,
        trayRadius - 4,
      );
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#052E16';
      ctx.stroke();

      // CUT pulsing electric border flash (inside Canvas -> strictly below React's X button!)
      if (p.lastFx && p.lastFx.kind === 'cut') {
        const age = now - p.lastFx.timestampMs;
        if (age >= 0 && age < 750) {
          const flashAlpha = (1 - age / 750) * (0.55 + 0.45 * Math.sin(age * 0.05));
          ctx.save();
          drawRoundedRect(ctx, trayMarginX, trayTop, trayW, trayH, trayRadius);
          ctx.lineWidth = 11;
          ctx.strokeStyle = `rgba(250, 204, 21, ${flashAlpha.toFixed(3)})`;
          ctx.shadowColor = '#38BDF8';
          ctx.shadowBlur = 28;
          ctx.stroke();
          ctx.restore();
        }
      }

      // =====================================================
      // 3. RESPONSIVE CARD LAYOUTS (LARGER ON PC > 1000px)
      // =====================================================
      const cardRatio = 750 / 1200; // 0.625
      let tableCardW: number;
      let tableCardH: number;
      let tableCardX: number;
      let tableCardY: number;

      let handCenterX: number;
      let handBaseY: number;
      let handCardH: number;
      let handCardW: number;

      let centerHudX: number;
      let centerHudY: number;

      if (isPortrait) {
        tableCardH = Math.min(trayH * 0.38, 152);
        tableCardW = tableCardH * cardRatio;
        tableCardX = trayMarginX + trayW * 0.72 - tableCardW / 2;
        tableCardY = trayTop + 18;

        // Countdown & Time's Up burst sit neatly in upper-left beside Table Card (above PASS button)
        centerHudX = trayMarginX + trayW * 0.29;
        centerHudY = trayTop + 18 + tableCardH * 0.36;

        // Size & position fan hand strictly inside the green tray (accounting for rotation + arc drop)
        handCardH = Math.min(trayH * 0.38, 152);
        handCardW = handCardH * cardRatio;
        handCenterX = width / 2;
        const maxRotReach = handCardH * 0.5 * 0.96 + handCardW * 0.5 * 0.34;
        const portraitArcDrop = 10;
        handBaseY = trayTop + trayH - 16 - maxRotReach - portraitArcDrop;
      } else {
        const maxTableH = 224 + largeFactor * 146; // up to ~370px on 1920x900
        const maxHandH = 218 + largeFactor * 140;  // up to ~358px on 1920x900
        const pct = 0.78 + largeFactor * 0.09;     // 78% -> 87% of tray height

        tableCardH = Math.min(trayH * pct, maxTableH);
        tableCardW = tableCardH * cardRatio;
        tableCardX = trayMarginX + trayW * 0.81 - tableCardW / 2;
        tableCardY = trayTop + (trayH - tableCardH) / 2;

        centerHudX = trayMarginX + trayW * 0.54;
        centerHudY = trayTop + trayH * 0.44;

        handCardH = Math.min(trayH * (pct - 0.01), maxHandH);
        handCardW = handCardH * cardRatio;
        handCenterX = trayMarginX + trayW * 0.255;
        handBaseY = trayTop + trayH * 0.54;
      }

      // --- Non-Duplicating Table Card Slot ---
      // While the newly played card is still flying toward the table, show the PREVIOUS table card!
      const isCardFlying =
        p.lastFx !== null &&
        p.lastFx.kind !== 'timeout' &&
        now - p.lastFx.timestampMs >= 0 &&
        now - p.lastFx.timestampMs < FLY_DURATION_MS;

      const displayedTableCard = isCardFlying ? p.previousTableCard : p.tableCard;
      const displayedTableWild = isCardFlying ? p.previousTableCardWasWild : p.tableCardWasWild;

      if (displayedTableCard !== null) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.46)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 6;
        drawCardSprite(displayedTableCard, tableCardX, tableCardY, tableCardW, tableCardH, now);
        ctx.restore();

        if (displayedTableWild) {
          const hue = (now * 0.12) % 360;
          ctx.save();
          drawRoundedRect(ctx, tableCardX - 2, tableCardY - 2, tableCardW + 4, tableCardH + 4, 12);
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = `hsl(${hue}, 95%, 65%)`;
          ctx.stroke();

          const bw = 58 + largeFactor * 12;
          const bh = 22 + largeFactor * 4;
          drawRoundedRect(
            ctx,
            tableCardX + tableCardW / 2 - bw / 2,
            tableCardY - bh / 2,
            bw,
            bh,
            11,
          );
          ctx.fillStyle = `hsl(${hue}, 85%, 52%)`;
          ctx.fill();
          ctx.fillStyle = '#0F172A';
          ctx.font = `900 ${Math.round(11 + largeFactor * 2)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('WILD', tableCardX + tableCardW / 2, tableCardY);
          ctx.restore();
        }
      } else {
        ctx.save();
        drawRoundedRect(ctx, tableCardX, tableCardY, tableCardW, tableCardH, 14);
        ctx.setLineDash([8, 6]);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.stroke();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.font = `700 ${Math.round(12 + largeFactor * 4)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.emptyTableLabel, tableCardX + tableCardW / 2, tableCardY + tableCardH / 2);
        ctx.restore();
      }

      // --- Flying Card Animation (origin -> table slot, zero duplicate!) ---
      if (isCardFlying && p.lastFx) {
        const age = now - p.lastFx.timestampMs;
        const u = age / FLY_DURATION_MS;
        const ease = 1 - Math.pow(1 - u, 3);
        const origin =
          p.lastFx.actorId === p.myPlayerId && lastClickHandPosRef.current
            ? lastClickHandPosRef.current
            : wheelSeatPosRef.current.get(p.lastFx.actorId) ?? {
                x: centerHudX,
                y: wheelCy,
              };
        const targetX = tableCardX + tableCardW / 2;
        const targetY = tableCardY + tableCardH / 2;
        const fx = origin.x + (targetX - origin.x) * ease;
        const fy = origin.y + (targetY - origin.y) * ease - Math.sin(u * Math.PI) * 38;
        const fs = 0.68 + 0.32 * ease;
        const rot = (1 - ease) * (p.lastFx.actorId === p.myPlayerId ? -0.22 : 0.24);

        ctx.save();
        ctx.translate(fx, fy);
        ctx.rotate(rot);
        ctx.scale(fs, fs);
        ctx.shadowColor = 'rgba(0,0,0,0.48)';
        ctx.shadowBlur = 16;
        drawCardSprite(
          p.lastFx.playedCardCode,
          -tableCardW / 2,
          -tableCardH / 2,
          tableCardW,
          tableCardH,
          now,
        );
        ctx.restore();
      }

      // --- Draw Fan-Arranged Player Hand ---
      const hitBoxes: CardHitBox[] = [];
      const handLen = p.hand.length;
      if (handLen > 0) {
        const maxSpanDeg = Math.min(40, Math.max(10, (handLen - 1) * 9.5));
        const spanRad = (maxSpanDeg * Math.PI) / 180;
        const maxFanWidth = isPortrait ? trayW * 0.78 : trayW * (0.37 + largeFactor * 0.03);
        const spacing =
          handLen <= 1 ? 0 : Math.min(handCardW * 0.44, maxFanWidth / Math.max(1, handLen - 1));

        for (let i = 0; i < handLen; i++) {
          const code = p.hand[i]!;
          const tNorm = handLen <= 1 ? 0 : (i / (handLen - 1)) * 2 - 1;
          const angle = tNorm * (spanRad / 2);
          const isHovered = !p.paused && !p.disabled && hoverCardIdxRef.current === i;
          const isPending = p.pendingHandIndex === i;

          const lift = isHovered ? -(isPortrait ? 12 : 18 + largeFactor * 8) : isPending ? -10 : 0;
          const cx = handCenterX + (i - (handLen - 1) / 2) * spacing;
          const arcDrop = Math.abs(tNorm) * Math.abs(tNorm) * (isPortrait ? 10 : 16 + largeFactor * 6);
          const cy = handBaseY + arcDrop + lift;

          hitBoxes.push({
            index: i,
            cardCode: code,
            cx,
            cy,
            w: handCardW,
            h: handCardH,
            angle,
          });

          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(angle);
          ctx.shadowColor = isHovered ? 'rgba(56, 189, 248, 0.85)' : 'rgba(0, 0, 0, 0.38)';
          ctx.shadowBlur = isHovered ? 22 : 12;
          ctx.shadowOffsetY = 5;

          drawCardSprite(
            code,
            -handCardW / 2,
            -handCardH / 2,
            handCardW,
            handCardH,
            now,
            isPending ? 0.62 : 1,
          );

          if (isHovered) {
            drawRoundedRect(
              ctx,
              -handCardW / 2 - 1,
              -handCardH / 2 - 1,
              handCardW + 2,
              handCardH + 2,
              Math.max(8, handCardW * 0.085),
            );
            ctx.lineWidth = 3.5;
            ctx.strokeStyle = '#38BDF8';
            ctx.stroke();
          }
          ctx.restore();
        }
      }
      cardHitBoxesRef.current = hitBoxes;

      // =====================================================
      // 4. TIERED ACTION CALLOUTS OVER THE TABLE CARD (CUT > Match > Half-match, + PASS Stamp)
      // =====================================================
      if (p.lastFx && p.lastFx.kind !== 'timeout') {
        const calloutStart = p.lastFx.timestampMs + FLY_DURATION_MS * 0.7;
        const callAge = now - calloutStart;
        const tCx = tableCardX + tableCardW / 2;
        const tCy = tableCardY + tableCardH / 2;

        if (p.lastFx.kind === 'cut' && callAge >= 0 && callAge < 1100) {
          // --- CUT: MOST SPECTACULAR ---
          const u = callAge / 1100;
          const alpha = u > 0.72 ? Math.max(0, 1 - (u - 0.72) / 0.28) : 1;
          const slam = u < 0.14 ? 2.1 - (u / 0.14) * 1.0 : 1.1 + Math.sin(u * Math.PI * 3) * 0.05;

          ctx.save();
          ctx.translate(tCx, tCy);
          ctx.globalAlpha = alpha;

          // Expanding twin electric shockwave rings
          const r1 = tableCardW * (0.25 + u * 1.05);
          const r2 = tableCardW * (0.1 + u * 0.8);
          ctx.beginPath();
          ctx.arc(0, 0, r1, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(250, 204, 21, ${(1 - u).toFixed(3)})`;
          ctx.lineWidth = 5 * (1 - u) + 1;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(0, 0, r2, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(56, 189, 248, ${(1 - u).toFixed(3)})`;
          ctx.lineWidth = 3.5 * (1 - u) + 1;
          ctx.stroke();

          // 14 radiating star sparks
          const sparkCount = 14;
          for (let s = 0; s < sparkCount; s++) {
            const ang = (s * Math.PI * 2) / sparkCount + u * 0.35;
            const dist = tableCardW * (0.22 + u * 0.85) * (s % 2 === 0 ? 1.0 : 0.72);
            const sx = Math.cos(ang) * dist;
            const sy = Math.sin(ang) * dist;
            const sr = (1 - u) * (s % 2 === 0 ? 7 : 5) * (1 + largeFactor * 0.4);
            ctx.beginPath();
            ctx.arc(sx, sy, Math.max(1, sr), 0, Math.PI * 2);
            ctx.fillStyle = s % 3 === 0 ? '#FDE047' : s % 3 === 1 ? '#38BDF8' : '#FB7185';
            ctx.fill();
          }

          // Multi-colored vibrant bold "C U T" block letters
          ctx.scale(slam, slam);
          const fontSize = Math.round(tableCardW * 0.42);
          ctx.font = `900 ${fontSize}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const letters: Array<{ ch: string; dx: number; fill: string }> = [
            { ch: 'C', dx: -fontSize * 0.72, fill: '#38BDF8' },
            { ch: 'U', dx: 0, fill: '#FACC15' },
            { ch: 'T', dx: fontSize * 0.72, fill: '#F97316' },
          ];
          for (const l of letters) {
            ctx.lineWidth = Math.max(6, fontSize * 0.18);
            ctx.lineJoin = 'round';
            ctx.strokeStyle = '#0F172A';
            ctx.strokeText(l.ch, l.dx, 0);
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = '#FFFFFF';
            ctx.strokeText(l.ch, l.dx, 0);
            ctx.fillStyle = l.fill;
            ctx.fillText(l.ch, l.dx, 0);
          }
          ctx.restore();
        } else if (p.lastFx.kind === 'match' && callAge >= 0 && callAge < 950) {
          // --- MATCH (連貫!): SECOND MOST VIBRANT ---
          const u = callAge / 950;
          const alpha = u > 0.68 ? Math.max(0, 1 - (u - 0.68) / 0.32) : 1;
          const pop = u < 0.16 ? 0.55 + (u / 0.16) * 0.62 : 1.17 - (u - 0.16) * 0.16;

          ctx.save();
          ctx.translate(tCx, tCy - u * 14);
          ctx.globalAlpha = alpha;

          // Radiant emerald glow halo
          const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, tableCardW * 0.68);
          halo.addColorStop(0, 'rgba(74, 222, 128, 0.52)');
          halo.addColorStop(1, 'rgba(74, 222, 128, 0)');
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(0, 0, tableCardW * 0.68, 0, Math.PI * 2);
          ctx.fill();

          // 8 rising diamond sparkles
          for (let s = 0; s < 8; s++) {
            const ang = (s * Math.PI * 2) / 8 + 0.3;
            const dist = tableCardW * (0.28 + u * 0.45);
            const sx = Math.cos(ang) * dist;
            const sy = Math.sin(ang) * dist - u * 18;
            const sr = (1 - u) * 5.5;
            ctx.fillStyle = s % 2 === 0 ? '#BEF264' : '#6EE7B7';
            ctx.beginPath();
            ctx.moveTo(sx, sy - sr);
            ctx.lineTo(sx + sr, sy);
            ctx.lineTo(sx, sy + sr);
            ctx.lineTo(sx - sr, sy);
            ctx.closePath();
            ctx.fill();
          }

          ctx.scale(pop, pop);
          const fontSize = Math.round(tableCardW * 0.29);
          ctx.font = `900 ${fontSize}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = Math.max(5.5, fontSize * 0.2);
          ctx.lineJoin = 'round';
          ctx.strokeStyle = '#052E16';
          ctx.strokeText(p.lastFx.label, 0, 0);

          const mGrad = ctx.createLinearGradient(0, -fontSize / 2, 0, fontSize / 2);
          mGrad.addColorStop(0, '#FEF08A');
          mGrad.addColorStop(0.5, '#4ADE80');
          mGrad.addColorStop(1, '#10B981');
          ctx.fillStyle = mGrad;
          ctx.fillText(p.lastFx.label, 0, 0);
          ctx.restore();
        } else if (p.lastFx.kind === 'half_match' && callAge >= 0 && callAge < 900) {
          // --- HALF-MATCH (半連貫!): CLEAN & DISTINCT ---
          const u = callAge / 900;
          const alpha = u > 0.68 ? Math.max(0, 1 - (u - 0.68) / 0.32) : 1;
          const pop = u < 0.16 ? 0.72 + (u / 0.16) * 0.33 : 1.05;

          ctx.save();
          ctx.translate(tCx, tCy - u * 16);
          ctx.globalAlpha = alpha;

          // Subtle concentric sky ripple
          ctx.beginPath();
          ctx.arc(0, 0, tableCardW * (0.2 + u * 0.52), 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(125, 211, 252, ${(0.75 * (1 - u)).toFixed(3)})`;
          ctx.lineWidth = 3;
          ctx.stroke();

          ctx.scale(pop, pop);
          const fontSize = Math.round(tableCardW * 0.24);
          ctx.font = `900 ${fontSize}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = Math.max(5, fontSize * 0.2);
          ctx.lineJoin = 'round';
          ctx.strokeStyle = '#0C4A6E';
          ctx.strokeText(p.lastFx.label, 0, 0);
          ctx.fillStyle = '#E0F2FE';
          ctx.fillText(p.lastFx.label, 0, 0);
          ctx.restore();
        } else if (p.lastFx.kind === 'pass' && callAge >= 0 && callAge < 950) {
          // --- PASS: ICONIC CRIMSON-RED OVAL WITH BRIGHT YELLOW BORDER & YELLOW TEXT ---
          const u = callAge / 950;
          const alpha = u > 0.72 ? Math.max(0, 1 - (u - 0.72) / 0.28) : 1;
          const stamp = u < 0.14 ? 1.55 - (u / 0.14) * 0.55 : 1.0;

          ctx.save();
          ctx.translate(tCx, tCy);
          ctx.scale(stamp, stamp);
          ctx.globalAlpha = alpha;

          const rx = tableCardW * 0.44;
          const ry = tableCardW * 0.24;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          const passGrad = ctx.createLinearGradient(0, -ry, 0, ry);
          passGrad.addColorStop(0, '#EF4444');
          passGrad.addColorStop(1, '#B91C1C');
          ctx.fillStyle = passGrad;
          ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
          ctx.shadowBlur = 12;
          ctx.fill();
          ctx.shadowBlur = 0;

          ctx.lineWidth = Math.max(3.5, tableCardW * 0.032);
          ctx.strokeStyle = '#FDE047';
          ctx.stroke();

          const fontSize = Math.round(tableCardW * 0.24);
          ctx.font = `900 ${fontSize}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#FEF08A';
          ctx.fillText('PASS', 0, 1);
          ctx.restore();
        }
      }

      // =====================================================
      // 5. 10-SECOND COUNTDOWN & TIME'S UP STARBURST EXPLOSION
      // =====================================================
      const isTimesUpBurst =
        p.lastFx && p.lastFx.kind === 'timeout' && now - p.lastFx.timestampMs < 1200;

      if (isTimesUpBurst && p.lastFx) {
        const age = now - p.lastFx.timestampMs;
        const u = age / 1200;
        const burstScale =
          (1 + largeFactor * 0.35) *
          (u < 0.18 ? 0.3 + (u / 0.18) * 0.85 : 1.15 - (u - 0.18) * 0.18);
        const alpha = u > 0.75 ? Math.max(0, 1 - (u - 0.75) / 0.25) : 1;

        ctx.save();
        ctx.translate(centerHudX, centerHudY + 22);
        ctx.scale(burstScale, burstScale);
        ctx.globalAlpha = alpha;

        ctx.beginPath();
        const spikes = 12;
        for (let i = 0; i < spikes * 2; i++) {
          const r = i % 2 === 0 ? 60 : 26;
          const a = (i * Math.PI) / spikes + u * 0.8;
          const sx = Math.cos(a) * r;
          const sy = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        const expGrad = ctx.createRadialGradient(0, 0, 6, 0, 0, 60);
        expGrad.addColorStop(0, '#FEF08A');
        expGrad.addColorStop(0.55, '#F97316');
        expGrad.addColorStop(1, '#DC2626');
        ctx.fillStyle = expGrad;
        ctx.fill();

        drawRoundedRect(ctx, -68, -38, 136, 32, 9);
        ctx.fillStyle = '#DC2626';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#FEF08A';
        ctx.stroke();

        ctx.fillStyle = '#FEF08A';
        ctx.font = '900 18px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.timesUpLabel, 0, -22);
        ctx.restore();
      } else if (
        !p.paused &&
        p.remainingSeconds !== null &&
        p.remainingSeconds >= 1 &&
        p.remainingSeconds <= 10
      ) {
        const urgent = p.remainingSeconds <= 3;
        const pulse = urgent ? 1 + 0.14 * Math.sin(now * 0.018) : 1 + 0.04 * Math.sin(now * 0.008);
        const r = (urgent ? 32 : 26) * (1 + largeFactor * 0.35);

        ctx.save();
        ctx.translate(centerHudX, centerHudY - 12);
        ctx.scale(pulse, pulse);

        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        const cGrad = ctx.createRadialGradient(-6, -6, 4, 0, 0, r);
        if (urgent) {
          cGrad.addColorStop(0, '#FEF08A');
          cGrad.addColorStop(0.5, '#F97316');
          cGrad.addColorStop(1, '#DC2626');
        } else {
          cGrad.addColorStop(0, '#FEF9C3');
          cGrad.addColorStop(1, '#84CC16');
        }
        ctx.fillStyle = cGrad;
        ctx.fill();
        ctx.lineWidth = urgent ? 4 : 3;
        ctx.strokeStyle = urgent ? '#FEF08A' : '#DCFCE7';
        ctx.stroke();

        ctx.fillStyle = urgent ? '#7F1D1D' : '#1E293B';
        ctx.font = `900 ${Math.round(r * 1.05)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(p.remainingSeconds), 0, 2);
        ctx.restore();
      }

      // =====================================================
      // 6. BIG DRAMATIC "YOUR TURN!!" & "SOMEONE WON!" SPLASH BANNERS
      // =====================================================
      if (p.yourTurnBannerAtMs !== null && !p.paused) {
        const age = now - p.yourTurnBannerAtMs;
        if (age >= 0 && age < 1050) {
          const u = age / 1050;
          const alpha = u > 0.72 ? Math.max(0, 1 - (u - 0.72) / 0.28) : 1;
          const sc = u < 0.14 ? 0.45 + (u / 0.14) * 0.65 : 1.1 - (u - 0.14) * 0.1;

          ctx.save();
          ctx.translate(width / 2, trayTop + trayH * 0.46);
          ctx.scale(sc, sc);
          ctx.globalAlpha = alpha;

          const fontSize = Math.round(Math.min(trayW * 0.11, 58 + largeFactor * 28));
          ctx.font = `900 ${fontSize}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineJoin = 'round';

          ctx.shadowColor = 'rgba(234, 88, 12, 0.85)';
          ctx.shadowBlur = 24;
          ctx.lineWidth = Math.max(8, fontSize * 0.18);
          ctx.strokeStyle = '#7C2D12';
          ctx.strokeText(p.yourTurnSplashLabel, 0, 0);

          ctx.shadowBlur = 0;
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#FFFFFF';
          ctx.strokeText(p.yourTurnSplashLabel, 0, 0);

          const g = ctx.createLinearGradient(0, -fontSize / 2, 0, fontSize / 2);
          g.addColorStop(0, '#FEF9C3');
          g.addColorStop(0.5, '#FACC15');
          g.addColorStop(1, '#F97316');
          ctx.fillStyle = g;
          ctx.fillText(p.yourTurnSplashLabel, 0, 0);
          ctx.restore();
        }
      }

      if (p.someoneWonAtMs !== null && !p.paused) {
        const age = now - p.someoneWonAtMs;
        if (age >= 0 && age < 1400) {
          const u = age / 1400;
          const alpha = u > 0.72 ? Math.max(0, 1 - (u - 0.72) / 0.28) : 1;
          const sc = u < 0.16 ? 0.55 + (u / 0.16) * 0.55 : 1.1;

          ctx.save();
          ctx.translate(width / 2, trayTop + trayH * 0.44);
          ctx.scale(sc, sc);
          ctx.globalAlpha = alpha;

          const fontSize = Math.round(Math.min(trayW * 0.1, 48 + largeFactor * 22));
          ctx.font = `900 ${fontSize}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineJoin = 'round';
          ctx.lineWidth = Math.max(7, fontSize * 0.16);
          ctx.strokeStyle = '#1E293B';
          ctx.strokeText(p.someoneWonSplashLabel, 0, 0);

          const wg = ctx.createLinearGradient(0, -fontSize / 2, 0, fontSize / 2);
          wg.addColorStop(0, '#FEF08A');
          wg.addColorStop(1, '#86EFAC');
          ctx.fillStyle = wg;
          ctx.fillText(p.someoneWonSplashLabel, 0, 0);
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const hitTestHand = (clientX: number, clientY: number): CardHitBox | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    const boxes = cardHitBoxesRef.current;
    for (let i = boxes.length - 1; i >= 0; i--) {
      const box = boxes[i]!;
      const dx = x - box.cx;
      const dy = y - box.cy;
      const cos = Math.cos(-box.angle);
      const sin = Math.sin(-box.angle);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (Math.abs(lx) <= box.w / 2 && Math.abs(ly) <= box.h / 2) {
        return box;
      }
    }
    return null;
  };

  const hitTestStandee = (clientX: number, clientY: number): StandeeHitBox | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    // Reverse z-order (front-most standee wins hit)
    const boxes = standeeHitBoxesRef.current;
    for (let i = boxes.length - 1; i >= 0; i--) {
      const box = boxes[i]!;
      if (x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY) {
        return box;
      }
    }
    return null;
  };

  const isInWheelZone = (clientY: number): boolean => {
    const canvas = canvasRef.current;
    if (!canvas) return false;
    const rect = canvas.getBoundingClientRect();
    const y = clientY - rect.top;
    return y <= rect.height * 0.44;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    audioEngine.unlock();
    const p = propsRef.current;

    if (isInWheelZone(e.clientY)) {
      dragRef.current = {
        active: true,
        pointerId: e.pointerId,
        lastX: e.clientX,
        tickAccumRad: 0,
      };
      wheelReturningRef.current = false;
      e.currentTarget.setPointerCapture(e.pointerId);
      audioEngine.playSfx('HP', 0.7);
      return;
    }

    if (p.paused || p.disabled) return;
    const hit = hitTestHand(e.clientX, e.clientY);
    if (hit) {
      lastClickHandPosRef.current = { x: hit.cx, y: hit.cy };
      p.onCardClick(hit.index, hit.cardCode);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current.active && dragRef.current.pointerId === e.pointerId) {
      const dx = e.clientX - dragRef.current.lastX;
      dragRef.current.lastX = e.clientX;
      const deltaRad = dx * 0.0085;
      wheelAngleRef.current += deltaRad;
      dragRef.current.tickAccumRad += Math.abs(deltaRad);

      const fiveDeg = Math.PI / 36;
      if (dragRef.current.tickAccumRad >= fiveDeg) {
        dragRef.current.tickAccumRad %= fiveDeg;
        audioEngine.playSfx('HD', 0.55);
      }
      return;
    }

    const p = propsRef.current;

    // Hovering over standees on the wheel pops up rich player info popover
    if (isInWheelZone(e.clientY)) {
      hoverCardIdxRef.current = -1;
      const standee = hitTestStandee(e.clientX, e.clientY);
      if (standee) {
        hoverStandeeIdRef.current = standee.player.id;
        p.onInspectPlayer({
          player: standee.player,
          anchorX: standee.cx,
          anchorY: standee.topY,
          source: 'hover',
        });
      } else if (hoverStandeeIdRef.current !== null) {
        hoverStandeeIdRef.current = null;
        if (!wheelReturningRef.current) {
          p.onInspectPlayer(null);
        }
      }
      return;
    }

    if (hoverStandeeIdRef.current !== null) {
      hoverStandeeIdRef.current = null;
      if (!wheelReturningRef.current) {
        p.onInspectPlayer(null);
      }
    }

    if (p.paused || p.disabled) {
      hoverCardIdxRef.current = -1;
      return;
    }
    const hit = hitTestHand(e.clientX, e.clientY);
    hoverCardIdxRef.current = hit ? hit.index : -1;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current.active && dragRef.current.pointerId === e.pointerId) {
      dragRef.current.active = false;
      dragRef.current.pointerId = -1;
      // Automatically ease back to default front orientation upon release!
      wheelReturningRef.current = true;
      audioEngine.playSfx('HR', 0.65);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={() => {
        hoverCardIdxRef.current = -1;
        hoverStandeeIdRef.current = null;
        if (!dragRef.current.active && !wheelReturningRef.current) {
          propsRef.current.onInspectPlayer(null);
        }
      }}
      className="block h-full w-full touch-none select-none cursor-pointer"
    />
  );
};
