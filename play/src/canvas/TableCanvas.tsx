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

interface TableCanvasProps {
  players: PublicPlayerInfo[];
  myPlayerId: number;
  currentTurnPlayerId: number | null;
  hand: number[];
  pendingHandIndex: number | null;
  tableCard: number | null;
  tableCardWasWild: boolean;
  remainingSeconds: number | null;
  lastFx: CanvasFxEvent | null;
  paused: boolean;
  disabled: boolean;
  wheelResetTrigger: number;
  emptyTableLabel: string;
  timesUpLabel: string;
  onCardClick: (handIndex: number, cardCode: number) => void;
  onInspectPlayer: (player: PublicPlayerInfo | null) => void;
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
  let fill = '#10B981'; // 4+ emerald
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

  const pulse = count === 1 ? 1 + 0.08 * Math.sin(nowMs * 0.01) : 1;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(pulse, pulse);

  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, radius * 0.1);
  ctx.strokeStyle = border;
  ctx.stroke();

  // Mini stacked cards inside badge (up to 4) or numeric count if > 4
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
  ctx.fillStyle = 'rgba(100, 116, 139, 0.85)';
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
  ctx.fillStyle = 'rgba(71, 85, 105, 0.85)';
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
  ctx.lineWidth = Math.max(2.5, r * 0.2);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();
  ctx.restore();
}

export const TableCanvas: React.FC<TableCanvasProps> = ({
  players,
  myPlayerId,
  currentTurnPlayerId,
  hand,
  pendingHandIndex,
  tableCard,
  tableCardWasWild,
  remainingSeconds,
  lastFx,
  paused,
  disabled,
  wheelResetTrigger,
  emptyTableLabel,
  timesUpLabel,
  onCardClick,
  onInspectPlayer,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({
    players,
    myPlayerId,
    currentTurnPlayerId,
    hand,
    pendingHandIndex,
    tableCard,
    tableCardWasWild,
    remainingSeconds,
    lastFx,
    paused,
    disabled,
    emptyTableLabel,
    timesUpLabel,
    onCardClick,
    onInspectPlayer,
  });
  propsRef.current = {
    players,
    myPlayerId,
    currentTurnPlayerId,
    hand,
    pendingHandIndex,
    tableCard,
    tableCardWasWild,
    remainingSeconds,
    lastFx,
    paused,
    disabled,
    emptyTableLabel,
    timesUpLabel,
    onCardClick,
    onInspectPlayer,
  };

  // Interactive state refs (never trigger React re-renders inside RAF loop)
  const wheelAngleRef = useRef(0);
  const wheelVelRef = useRef(0);
  const wheelTargetResetRef = useRef<number | null>(null);
  const arrowAngleRef = useRef(0);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    lastX: number;
    tickAccumRad: number;
  }>({ active: false, pointerId: -1, lastX: 0, tickAccumRad: 0 });
  const hoverCardIdxRef = useRef<number>(-1);
  const cardHitBoxesRef = useRef<CardHitBox[]>([]);
  const wheelSeatPosRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const lastInspectedIdRef = useRef<number | null>(null);
  const lastClickHandPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    cardAssetStore.preloadAll();
  }, []);

  useEffect(() => {
    if (wheelResetTrigger > 0) {
      wheelTargetResetRef.current = 0;
      wheelVelRef.current = 0;
    }
  }, [wheelResetTrigger]);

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
      drawRoundedRect(ctx, x, y, w, h, Math.max(6, w * 0.08));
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

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const p = propsRef.current;

      // Update wheel inertia / reset easing
      if (!dragRef.current.active) {
        if (wheelTargetResetRef.current !== null) {
          // Shortest angular delta toward 0
          let diff = wheelTargetResetRef.current - wheelAngleRef.current;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          wheelAngleRef.current += diff * Math.min(1, dt * 10);
          if (Math.abs(diff) < 0.005) {
            wheelAngleRef.current = 0;
            wheelTargetResetRef.current = null;
          }
        } else if (Math.abs(wheelVelRef.current) > 0.001) {
          const step = wheelVelRef.current * dt;
          wheelAngleRef.current += step;
          wheelVelRef.current *= Math.pow(0.08, dt);
          dragRef.current.tickAccumRad += Math.abs(step);
          const fiveDeg = Math.PI / 36;
          if (dragRef.current.tickAccumRad >= fiveDeg) {
            dragRef.current.tickAccumRad %= fiveDeg;
            audioEngine.playSfx('HD', 0.45);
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
      const wheelZoneH = isPortrait ? height * 0.36 : height * 0.44;
      const trayTop = wheelZoneH + 6;
      const trayH = height - trayTop - 8;
      const trayMarginX = Math.max(10, width * 0.025);
      const trayW = width - trayMarginX * 2;

      // =========================
      // 1. 2.5D ROTATING PLAYER WHEEL
      // =========================
      const wheelCx = width / 2;
      const wheelCy = wheelZoneH * 0.64;
      const wheelRx = Math.min(width * 0.42, 420);
      const wheelRy = Math.min(wheelZoneH * 0.27, 62);

      // Draw glowing elliptical turntable disc
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(wheelCx, wheelCy, wheelRx, wheelRy, 0, 0, Math.PI * 2);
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
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.75)';
      ctx.stroke();

      // Rotating radial Cube4 lines on the turntable
      ctx.clip();
      const spokes = Math.max(4, Math.min(p.players.length || 4, 12));
      for (let i = 0; i < spokes; i++) {
        const a = wheelAngleRef.current + (i * Math.PI * 2) / spokes;
        ctx.beginPath();
        ctx.moveTo(wheelCx, wheelCy);
        ctx.lineTo(wheelCx + Math.sin(a) * wheelRx, wheelCy + Math.cos(a) * wheelRy);
        ctx.strokeStyle = 'rgba(147, 197, 253, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.ellipse(wheelCx, wheelCy, wheelRx * 0.56, wheelRy * 0.56, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(165, 180, 252, 0.28)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Compute seats & rotating turn pointer arrow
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

        // Draw turn arrow on disc pointing toward currentTurnPlayerId
        const tipX = wheelCx + Math.sin(arrowAngleRef.current) * wheelRx * 0.76;
        const tipY = wheelCy + Math.cos(arrowAngleRef.current) * wheelRy * 0.76;
        const perpX = Math.cos(arrowAngleRef.current);
        const perpY = -Math.sin(arrowAngleRef.current);
        const shaftX = wheelCx + Math.sin(arrowAngleRef.current) * wheelRx * 0.34;
        const shaftY = wheelCy + Math.cos(arrowAngleRef.current) * wheelRy * 0.34;

        ctx.beginPath();
        ctx.moveTo(wheelCx, wheelCy);
        ctx.lineTo(tipX, tipY);
        ctx.strokeStyle = '#FEF08A';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(shaftX + perpX * 14, shaftY + perpY * 5);
        ctx.lineTo(shaftX - perpX * 14, shaftY - perpY * 5);
        ctx.closePath();
        ctx.fillStyle = '#FDE047';
        ctx.fill();
      }
      ctx.restore();

      // Project & z-sort player standees back-to-front
      const projected = p.players.map((player, idx) => {
        const phi =
          wheelAngleRef.current +
          (totalPlayers > 0 ? ((idx - mySeatIdx) * Math.PI * 2) / totalPlayers : 0);
        const z = Math.cos(phi); // +1 front, -1 back
        const x = wheelCx + Math.sin(phi) * wheelRx * 0.92;
        const y = wheelCy + Math.cos(phi) * wheelRy * 0.92;
        const scale = 0.62 + 0.38 * ((z + 1) / 2);
        const yawScaleX = Math.max(0.24, Math.abs(Math.cos(phi)));
        wheelSeatPosRef.current.set(player.id, { x, y: y - 35 * scale });
        return { player, phi, z, x, y, scale, yawScaleX };
      });

      projected.sort((a, b) => a.z - b.z);

      // Update inspected front-most opponent while dragging
      if (dragRef.current.active || Math.abs(wheelVelRef.current) > 0.05) {
        let best: PublicPlayerInfo | null = null;
        let bestZ = -2;
        for (const item of projected) {
          if (item.player.id !== p.myPlayerId && item.z > bestZ) {
            bestZ = item.z;
            best = item.player;
          }
        }
        const nextId = best?.id ?? null;
        if (nextId !== lastInspectedIdRef.current) {
          lastInspectedIdRef.current = nextId;
          p.onInspectPlayer(best);
        }
      }

      const cardBackImg = cardAssetStore.getCardBack();
      const baseStandeeW = Math.min(72, Math.max(46, wheelZoneH * 0.33));
      const baseStandeeH = baseStandeeW * 1.48;

      for (const item of projected) {
        const { player, x, y, scale, yawScaleX } = item;
        const isSelf = player.id === p.myPlayerId;
        const isTurn = player.id === p.currentTurnPlayerId;

        ctx.save();
        ctx.translate(x, y);

        if (isSelf) {
          // Shorter yellow-green pedestal for self so opponents behind stay clearly visible
          const pw = baseStandeeW * 0.98 * scale;
          const ph = baseStandeeH * 0.38 * scale;

          // Pedestal legs
          ctx.fillStyle = '#84CC16';
          ctx.fillRect(-pw * 0.28, -ph * 0.2, pw * 0.16, ph * 0.28);
          ctx.fillRect(pw * 0.12, -ph * 0.2, pw * 0.16, ph * 0.28);

          drawRoundedRect(ctx, -pw / 2, -ph - ph * 0.15, pw, ph, 8 * scale);
          const selfGrad = ctx.createLinearGradient(0, -ph * 1.15, 0, -ph * 0.15);
          selfGrad.addColorStop(0, isTurn ? '#FEF08A' : '#BEF264');
          selfGrad.addColorStop(1, isTurn ? '#EAB308' : '#65A30D');
          ctx.fillStyle = selfGrad;
          ctx.fill();
          ctx.lineWidth = isTurn ? 3 : 2;
          ctx.strokeStyle = isTurn ? '#FFFFFF' : '#38BDF8';
          ctx.stroke();

          ctx.fillStyle = '#C2410C';
          ctx.font = `900 ${Math.round(14 * scale)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const label = player.nickname
            ? player.nickname.slice(0, 6)
            : `#${player.id}`;
          ctx.fillText(label, 0, -ph * 0.65);
        } else {
          const sw = baseStandeeW * scale * yawScaleX;
          const sh = baseStandeeH * scale;

          if (player.status === 'playing' || player.status === 'waiting') {
            // Active opponent card-back standee
            ctx.save();
            if (isTurn) {
              ctx.shadowColor = '#FDE047';
              ctx.shadowBlur = 16 * scale;
            }
            drawRoundedRect(ctx, -sw / 2, -sh, sw, sh, Math.max(4, 7 * scale));
            ctx.save();
            ctx.clip();
            if (cardBackImg) {
              ctx.drawImage(cardBackImg, -sw / 2, -sh, sw, sh);
            } else {
              ctx.fillStyle = '#312E81';
              ctx.fillRect(-sw / 2, -sh, sw, sh);
            }
            ctx.restore();
            ctx.lineWidth = isTurn ? 2.8 : 1.4;
            ctx.strokeStyle = isTurn ? '#FDE047' : 'rgba(125, 211, 252, 0.5)';
            ctx.stroke();
            ctx.restore();

            // Teal ID / Nickname oval
            const ovalRx = Math.max(12, sw * 0.44);
            const ovalRy = Math.max(8, sh * 0.12);
            ctx.beginPath();
            ctx.ellipse(0, -sh * 0.76, ovalRx, ovalRy, 0, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(15, 118, 110, 0.92)';
            ctx.fill();
            ctx.lineWidth = 1.2;
            ctx.strokeStyle = '#67E8F9';
            ctx.stroke();

            if (yawScaleX > 0.35) {
              ctx.fillStyle = '#ECFEFF';
              ctx.font = `700 ${Math.round(11 * scale)}px system-ui, sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              const shortLabel = player.nickname
                ? player.nickname.slice(0, 5)
                : String(player.id);
              ctx.fillText(shortLabel, 0, -sh * 0.76);
            }

            // Card count badge
            const badgeR = Math.max(10, Math.min(sw * 0.38, sh * 0.21));
            drawCardCountBadge(ctx, 0, -sh * 0.36, badgeR, player.cardCount, now);
          } else {
            // Won or Forfeited/Lost standee (card body fades, leaving oval + crown/X)
            const badgeR = Math.max(12, baseStandeeW * 0.34 * scale);
            ctx.beginPath();
            ctx.ellipse(0, -sh * 0.72, badgeR * 1.05, badgeR * 0.44, 0, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(15, 118, 110, 0.75)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(103, 232, 249, 0.6)';
            ctx.lineWidth = 1;
            ctx.stroke();

            ctx.fillStyle = '#E2E8F0';
            ctx.font = `700 ${Math.round(10 * scale)}px system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const shortLabel = player.nickname
              ? player.nickname.slice(0, 5)
              : String(player.id);
            ctx.fillText(shortLabel, 0, -sh * 0.72);

            if (player.status === 'won') {
              drawCrownIcon(ctx, 0, -sh * 0.36, badgeR);
              if (player.rank !== null) {
                ctx.fillStyle = '#FEF08A';
                ctx.font = `900 ${Math.round(10 * scale)}px system-ui, sans-serif`;
                ctx.fillText(`#${player.rank}`, 0, -sh * 0.36 + badgeR + 9 * scale);
              }
            } else {
              drawForfeitIcon(ctx, 0, -sh * 0.36, badgeR);
            }
          }
        }
        ctx.restore();
      }

      // =========================
      // 2. EMERALD PLAY TRAY
      // =========================
      const trayRadius = 22;
      drawRoundedRect(ctx, trayMarginX, trayTop, trayW, trayH, trayRadius);
      const trayGrad = ctx.createRadialGradient(
        width / 2,
        trayTop + trayH * 0.45,
        trayW * 0.05,
        width / 2,
        trayTop + trayH * 0.5,
        trayW * 0.65,
      );
      trayGrad.addColorStop(0, '#4A8E46');
      trayGrad.addColorStop(1, '#26532A');
      ctx.fillStyle = trayGrad;
      ctx.fill();

      // Double border frame (classic Cube4 motif)
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#86EFAC';
      ctx.stroke();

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

      // CUT pulsing border flash (rendered INSIDE Canvas -> strictly below React's X button!)
      if (p.lastFx && p.lastFx.kind === 'cut') {
        const age = now - p.lastFx.timestampMs;
        if (age >= 0 && age < 600) {
          const flashAlpha = (1 - age / 600) * (0.55 + 0.45 * Math.sin(age * 0.045));
          ctx.save();
          drawRoundedRect(ctx, trayMarginX, trayTop, trayW, trayH, trayRadius);
          ctx.lineWidth = 10;
          ctx.strokeStyle = `rgba(250, 204, 21, ${flashAlpha.toFixed(3)})`;
          ctx.shadowColor = '#38BDF8';
          ctx.shadowBlur = 24;
          ctx.stroke();
          ctx.restore();
        }
      }

      // =========================
      // 3. CARD LAYOUTS (HAND LEFT + TABLE RIGHT, OR STACKED ON PORTRAIT)
      // =========================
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
        tableCardH = Math.min(trayH * 0.4, 156);
        tableCardW = tableCardH * cardRatio;
        tableCardX = trayMarginX + trayW * 0.72 - tableCardW / 2;
        tableCardY = trayTop + 16;

        centerHudX = trayMarginX + trayW * 0.30;
        centerHudY = trayTop + 16 + tableCardH * 0.42;

        handCardH = Math.min(trayH * 0.46, 168);
        handCardW = handCardH * cardRatio;
        handCenterX = width / 2;
        handBaseY = trayTop + trayH - handCardH * 0.56 - 6;
      } else {
        tableCardH = Math.min(trayH * 0.78, 224);
        tableCardW = tableCardH * cardRatio;
        tableCardX = trayMarginX + trayW * 0.81 - tableCardW / 2;
        tableCardY = trayTop + (trayH - tableCardH) / 2;

        centerHudX = trayMarginX + trayW * 0.54;
        centerHudY = trayTop + trayH * 0.44;

        handCardH = Math.min(trayH * 0.76, 218);
        handCardW = handCardH * cardRatio;
        handCenterX = trayMarginX + trayW * 0.26;
        handBaseY = trayTop + trayH * 0.55;
      }

      // --- Draw Table Card Slot ---
      if (p.tableCard !== null) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 6;
        drawCardSprite(p.tableCard, tableCardX, tableCardY, tableCardW, tableCardH, now);
        ctx.restore();

        if (p.tableCardWasWild) {
          // Prismatic WILD glow border + badge
          const hue = (now * 0.12) % 360;
          ctx.save();
          drawRoundedRect(ctx, tableCardX - 2, tableCardY - 2, tableCardW + 4, tableCardH + 4, 12);
          ctx.lineWidth = 3;
          ctx.strokeStyle = `hsl(${hue}, 95%, 65%)`;
          ctx.stroke();

          const bw = 54;
          const bh = 20;
          drawRoundedRect(ctx, tableCardX + tableCardW / 2 - bw / 2, tableCardY - 10, bw, bh, 10);
          ctx.fillStyle = `hsl(${hue}, 85%, 52%)`;
          ctx.fill();
          ctx.fillStyle = '#0F172A';
          ctx.font = '900 11px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('WILD', tableCardX + tableCardW / 2, tableCardY);
          ctx.restore();
        }
      } else {
        // Empty table slot placeholder
        ctx.save();
        drawRoundedRect(ctx, tableCardX, tableCardY, tableCardW, tableCardH, 12);
        ctx.setLineDash([7, 5]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.stroke();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.font = '600 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.emptyTableLabel, tableCardX + tableCardW / 2, tableCardY + tableCardH / 2);
        ctx.restore();
      }

      // --- Flying Card Animation (260ms ease-out cubic) ---
      if (p.lastFx && p.lastFx.kind !== 'timeout') {
        const age = now - p.lastFx.timestampMs;
        const flyDur = 260;
        if (age >= 0 && age < flyDur) {
          const u = age / flyDur;
          const ease = 1 - Math.pow(1 - u, 3);
          const origin =
            p.lastFx.actorId === p.myPlayerId && lastClickHandPosRef.current
              ? lastClickHandPosRef.current
              : wheelSeatPosRef.current.get(p.lastFx.actorId) ?? {
                  x: centerHudX,
                  y: wheelCy,
                };
          const fx = origin.x + (tableCardX + tableCardW / 2 - origin.x) * ease;
          const fy =
            origin.y +
            (tableCardY + tableCardH / 2 - origin.y) * ease -
            Math.sin(u * Math.PI) * 34;
          const fs = 0.65 + 0.35 * ease;
          const rot = (1 - ease) * (p.lastFx.actorId === p.myPlayerId ? -0.22 : 0.25);

          ctx.save();
          ctx.translate(fx, fy);
          ctx.rotate(rot);
          ctx.scale(fs, fs);
          ctx.shadowColor = 'rgba(0,0,0,0.4)';
          ctx.shadowBlur = 12;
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
      }

      // --- Draw Fan-Arranged Player Hand ---
      const hitBoxes: CardHitBox[] = [];
      const handLen = p.hand.length;
      if (handLen > 0) {
        const maxSpanDeg = Math.min(40, Math.max(10, (handLen - 1) * 9.5));
        const spanRad = (maxSpanDeg * Math.PI) / 180;
        const maxFanWidth = isPortrait ? trayW * 0.78 : trayW * 0.38;
        const spacing =
          handLen <= 1 ? 0 : Math.min(handCardW * 0.44, maxFanWidth / Math.max(1, handLen - 1));

        for (let i = 0; i < handLen; i++) {
          const code = p.hand[i]!;
          const tNorm = handLen <= 1 ? 0 : (i / (handLen - 1)) * 2 - 1; // -1..+1
          const angle = tNorm * (spanRad / 2);
          const isHovered = !p.paused && !p.disabled && hoverCardIdxRef.current === i;
          const isPending = p.pendingHandIndex === i;

          const lift = isHovered ? -18 : isPending ? -10 : 0;
          const cx = handCenterX + (i - (handLen - 1) / 2) * spacing;
          const arcDrop = Math.abs(tNorm) * Math.abs(tNorm) * 16;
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
          ctx.shadowColor = isHovered ? 'rgba(56, 189, 248, 0.75)' : 'rgba(0, 0, 0, 0.38)';
          ctx.shadowBlur = isHovered ? 18 : 10;
          ctx.shadowOffsetY = 5;

          drawCardSprite(
            code,
            -handCardW / 2,
            -handCardH / 2,
            handCardW,
            handCardH,
            now,
            isPending ? 0.65 : 1,
          );

          if (isHovered) {
            drawRoundedRect(
              ctx,
              -handCardW / 2 - 1,
              -handCardH / 2 - 1,
              handCardW + 2,
              handCardH + 2,
              Math.max(7, handCardW * 0.085),
            );
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#38BDF8';
            ctx.stroke();
          }
          ctx.restore();
        }
      }
      cardHitBoxesRef.current = hitBoxes;

      // =========================
      // 4. COUNTDOWN BADGE, TIME'S UP EXPLOSION & ACTION CALLOUT
      // =========================
      const isTimesUpBurst =
        p.lastFx && p.lastFx.kind === 'timeout' && now - p.lastFx.timestampMs < 1150;

      if (isTimesUpBurst && p.lastFx) {
        const age = now - p.lastFx.timestampMs;
        const u = age / 1150;
        const burstScale = u < 0.18 ? 0.3 + (u / 0.18) * 0.85 : 1.15 - (u - 0.18) * 0.18;
        const alpha = u > 0.75 ? Math.max(0, 1 - (u - 0.75) / 0.25) : 1;

        ctx.save();
        ctx.translate(centerHudX, centerHudY + 22);
        ctx.scale(burstScale, burstScale);
        ctx.globalAlpha = alpha;

        // 12-point fiery starburst
        ctx.beginPath();
        const spikes = 12;
        for (let i = 0; i < spikes * 2; i++) {
          const r = i % 2 === 0 ? 58 : 26;
          const a = (i * Math.PI) / spikes + u * 0.8;
          const sx = Math.cos(a) * r;
          const sy = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        const expGrad = ctx.createRadialGradient(0, 0, 6, 0, 0, 58);
        expGrad.addColorStop(0, '#FEF08A');
        expGrad.addColorStop(0.55, '#F97316');
        expGrad.addColorStop(1, '#DC2626');
        ctx.fillStyle = expGrad;
        ctx.fill();

        // Time's Up!! banner pill
        drawRoundedRect(ctx, -64, -36, 128, 30, 8);
        ctx.fillStyle = '#DC2626';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#FEF08A';
        ctx.stroke();

        ctx.fillStyle = '#FEF08A';
        ctx.font = '900 18px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.timesUpLabel, 0, -21);
        ctx.restore();
      } else if (
        !p.paused &&
        p.remainingSeconds !== null &&
        p.remainingSeconds >= 1 &&
        p.remainingSeconds <= 10
      ) {
        const urgent = p.remainingSeconds <= 3;
        const pulse = urgent ? 1 + 0.14 * Math.sin(now * 0.018) : 1 + 0.04 * Math.sin(now * 0.008);
        const r = urgent ? 30 : 24;

        ctx.save();
        ctx.translate(centerHudX, centerHudY - 8);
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
        ctx.lineWidth = urgent ? 3.5 : 2.5;
        ctx.strokeStyle = urgent ? '#FEF08A' : '#DCFCE7';
        ctx.stroke();

        ctx.fillStyle = urgent ? '#7F1D1D' : '#1E293B';
        ctx.font = `900 ${urgent ? 30 : 24}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(p.remainingSeconds), 0, 2);
        ctx.restore();
      }

      // Floating action callout banner (Match / Half-match / CUT / PASS)
      if (p.lastFx && p.lastFx.kind !== 'timeout') {
        const age = now - p.lastFx.timestampMs;
        const dur = 950;
        if (age >= 0 && age < dur) {
          const u = age / dur;
          const alpha = u > 0.65 ? Math.max(0, 1 - (u - 0.65) / 0.35) : 1;
          const popScale = u < 0.14 ? 0.5 + (u / 0.14) * 0.65 : 1.05;
          const riseY = -u * 26;

          ctx.save();
          ctx.translate(centerHudX, centerHudY - 56 + riseY);
          ctx.scale(popScale, popScale);
          ctx.globalAlpha = alpha;

          let textColor = '#BAE6FD';
          let strokeColor = '#0C4A6E';
          if (p.lastFx.kind === 'cut') {
            textColor = '#FDE047';
            strokeColor = '#991B1B';
          } else if (p.lastFx.kind === 'half_match') {
            textColor = '#FED7AA';
            strokeColor = '#9A3412';
          } else if (p.lastFx.kind === 'pass') {
            textColor = '#E2E8F0';
            strokeColor = '#1E293B';
          }

          ctx.font = `900 ${p.lastFx.kind === 'cut' ? 32 : 24}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = 5;
          ctx.strokeStyle = strokeColor;
          ctx.strokeText(p.lastFx.label, 0, 0);
          ctx.fillStyle = textColor;
          ctx.fillText(p.lastFx.label, 0, 0);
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

    // Reverse order so top-most overlapping right card wins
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

  const isInWheelZone = (clientY: number): boolean => {
    const canvas = canvasRef.current;
    if (!canvas) return false;
    const rect = canvas.getBoundingClientRect();
    const y = clientY - rect.top;
    return y <= rect.height * 0.45;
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
      wheelTargetResetRef.current = null;
      wheelVelRef.current = 0;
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
      wheelVelRef.current = deltaRad * 55;
      dragRef.current.tickAccumRad += Math.abs(deltaRad);

      const fiveDeg = Math.PI / 36;
      if (dragRef.current.tickAccumRad >= fiveDeg) {
        dragRef.current.tickAccumRad %= fiveDeg;
        audioEngine.playSfx('HD', 0.55);
      }
      return;
    }

    const p = propsRef.current;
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
      audioEngine.playSfx('HR', 0.65);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isInWheelZone(e.clientY)) {
      wheelTargetResetRef.current = 0;
      wheelVelRef.current = 0;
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
      }}
      onDoubleClick={handleDoubleClick}
      className="block h-full w-full touch-none select-none cursor-pointer"
    />
  );
};
