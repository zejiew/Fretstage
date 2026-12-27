import { useEffect, useRef } from 'react';
import type { Live2DTelemetry } from '../types/guitar';

interface AnimeGuitaristRigProps {
  telemetryRef: React.MutableRefObject<Live2DTelemetry>;
  swayIntensity: number;
  eyeTracking: boolean;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
  winkTrigger: number;
}

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

/**
 * Analytical 2-bone 2D IK solver for natural elbow bending on the character's arms.
 */
function solveTwoBoneIK(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  l1: number,
  l2: number,
  preferLowerElbow: boolean,
): { ex: number; ey: number; hx: number; hy: number } {
  const dx = tx - sx;
  const dy = ty - sy;
  const rawDist = Math.hypot(dx, dy);
  const maxReach = Math.max(0.001, l1 + l2 - 1);
  const minReach = Math.abs(l1 - l2) + 1;
  const d = Math.max(minReach, Math.min(maxReach, rawDist));

  const scale = rawDist > 0.001 ? d / rawDist : 1;
  const hx = sx + dx * scale;
  const hy = sy + dy * scale;

  const cosA = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const angleToTarget = Math.atan2(hy - sy, hx - sx);
  const delta = Math.acos(cosA);

  const a1 = angleToTarget + delta;
  const a2 = angleToTarget - delta;
  const e1 = { ex: sx + Math.cos(a1) * l1, ey: sy + Math.sin(a1) * l1 };
  const e2 = { ex: sx + Math.cos(a2) * l1, ey: sy + Math.sin(a2) * l1 };

  // Pick the elbow solution that hangs naturally with gravity (larger Y on canvas)
  const chosen = preferLowerElbow
    ? e1.ey >= e2.ey
      ? e1
      : e2
    : e1.ex >= e2.ex
      ? e1
      : e2;

  return { ex: chosen.ex, ey: chosen.ey, hx, hy };
}

export function AnimeGuitaristRig({
  telemetryRef,
  swayIntensity,
  eyeTracking,
  pointerRef,
  winkTrigger,
}: AnimeGuitaristRigProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const swayRef = useRef(swayIntensity);
  const eyeTrackRef = useRef(eyeTracking);
  const winkUntilRef = useRef(0);

  useEffect(() => {
    swayRef.current = swayIntensity;
  }, [swayIntensity]);

  useEffect(() => {
    eyeTrackRef.current = eyeTracking;
  }, [eyeTracking]);

  useEffect(() => {
    if (winkTrigger > 0) {
      winkUntilRef.current = performance.now() + 420;
    }
  }, [winkTrigger]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();

    // Spring & physics state
    let smoothFret = 0.22;
    let smoothHeadX = 0;
    let smoothHeadY = 0;
    let smoothHeadTilt = 0;
    let hairSway = 0;
    let hairVel = 0;
    let strumPos = 0; // -1 (above strings) to +1 (below strings)
    let strumTarget = 0;
    let pickFlash = 0;
    let fretPress = 0;
    let bodyBounce = 0;
    let lastStrumId = -1;
    let nextBlinkAt = performance.now() + 2200;
    let blinkAmount = 0;
    let stringPhases = [0, 0, 0, 0, 0, 0];
    let stringAmps = [0, 0, 0, 0, 0, 0];
    const sparks: SparkParticle[] = [];

    const resizeCanvas = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const rect = parent.getBoundingClientRect();
      const w = Math.max(260, Math.floor(rect.width));
      const h = Math.max(340, Math.floor(rect.height));
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
    };

    resizeCanvas();
    const ro = new ResizeObserver(resizeCanvas);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      if (document.hidden) {
        lastTime = now;
        return;
      }

      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const t = telemetryRef.current;
      const sway = swayRef.current;
      const ptr = eyeTrackRef.current ? pointerRef.current : { x: 0, y: 0 };

      // Trigger strum & string vibration on new beat/note event
      if (t.strumTriggerId !== lastStrumId) {
        lastStrumId = t.strumTriggerId;
        if (t.strumDirection === 'down') {
          strumTarget = 1;
          pickFlash = 0.95;
          fretPress = 1;
        } else if (t.strumDirection === 'up') {
          strumTarget = -0.95;
          pickFlash = 0.9;
          fretPress = 1;
        } else if (t.strumDirection === 'pick') {
          strumTarget = strumTarget >= 0 ? -0.45 : 0.45;
          pickFlash = 0.7;
          fretPress = 0.85;
        }

        const active = t.activeStrings.length > 0 ? t.activeStrings : [3];
        for (const s of active) {
          const idx = Math.max(0, Math.min(5, s - 1));
          stringAmps[idx] = Math.min(1, 0.55 + t.intensity * 0.45);
        }

        // Emit subtle stage sparks on strum
        const count = t.chordDensity > 0.4 ? 5 : 2;
        const colors =
          t.guitarStyle === 'electric'
            ? ['#38BDF8', '#F59E0B', '#FB7185']
            : ['#FBBF24', '#FDE68A', '#34D399'];
        for (let i = 0; i < count; i++) {
          sparks.push({
            x: 196 + (Math.random() - 0.5) * 26,
            y: 356 + (Math.random() - 0.5) * 20,
            vx: (Math.random() - 0.5) * 48,
            vy: -22 - Math.random() * 44,
            life: 0,
            maxLife: 0.55 + Math.random() * 0.4,
            color: colors[i % colors.length],
            size: 1.8 + Math.random() * 2.2,
          });
        }
      }

      // Groove & breathing math
      const sec = now / 1000;
      const beatRad = sec * (t.bpm / 60) * Math.PI;
      const activeFactor = t.isPlaying ? 1 : 0.2;

      smoothFret += (t.fretNorm - smoothFret) * Math.min(1, dt * 11);
      strumPos += (strumTarget - strumPos) * Math.min(1, dt * 18);
      if (!t.isPlaying) {
        strumTarget *= Math.pow(0.2, dt);
      }
      pickFlash = Math.max(0, pickFlash - dt * 3.4);
      fretPress = Math.max(0, fretPress - dt * 4.5);

      const targetBounce =
        Math.sin(beatRad * 2) * (t.isPlaying ? 4.2 * sway : 1.5) +
        Math.sin(sec * 1.9) * 1.8;
      bodyBounce += (targetBounce - bodyBounce) * Math.min(1, dt * 10);

      const targetHeadX =
        (smoothFret - 0.35) * 11 * activeFactor +
        Math.sin(beatRad * 0.5) * 4.5 * sway * activeFactor +
        ptr.x * 8;
      const targetHeadY =
        Math.sin(beatRad) * 4.8 * sway * activeFactor +
        (t.hasBend ? -3.5 : 0) +
        ptr.y * 5;
      const targetHeadTilt =
        Math.sin(beatRad * 0.5) * 0.095 * sway * activeFactor +
        (smoothFret - 0.3) * 0.08 * activeFactor +
        (t.hasVibrato ? Math.sin(sec * 24) * 0.02 : 0) +
        ptr.x * 0.05;

      smoothHeadX += (targetHeadX - smoothHeadX) * Math.min(1, dt * 9);
      smoothHeadY += (targetHeadY - smoothHeadY) * Math.min(1, dt * 10);
      smoothHeadTilt += (targetHeadTilt - smoothHeadTilt) * Math.min(1, dt * 9);

      // Hair spring-damper physics reacting to head tilt
      const hairTarget = -smoothHeadTilt * 26 - smoothHeadX * 0.45 + Math.sin(sec * 2.3) * 2.2;
      const springForce = (hairTarget - hairSway) * 58 - hairVel * 6.5;
      hairVel += springForce * dt;
      hairSway += hairVel * dt;

      // Natural blinking
      if (now >= nextBlinkAt) {
        blinkAmount = 1;
        nextBlinkAt = now + 2600 + Math.random() * 2800;
      }
      if (blinkAmount > 0) {
        blinkAmount = Math.max(0, blinkAmount - dt * 7.5);
      }
      const isWinking = now < winkUntilRef.current;

      // Update string vibration decay
      for (let i = 0; i < 6; i++) {
        stringPhases[i] += dt * (44 + i * 7);
        stringAmps[i] *= Math.pow(0.08, dt);
      }

      // Prepare scaled virtual stage coordinate space (340 x 470)
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const cw = canvas.width / dpr;
      const ch = canvas.height / dpr;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cw, ch);

      const scale = Math.min(cw / 340, ch / 430) * 1.04;
      const ox = (cw - 340 * scale) / 2;
      const oy = (ch - 430 * scale) / 2 - 14;

      ctx.translate(ox, oy);
      ctx.scale(scale, scale);

      const isElectric = t.guitarStyle === 'electric';
      const primaryGlow = isElectric ? 'rgba(56, 189, 248,' : 'rgba(251, 191, 36,';
      const accentGlow = isElectric ? 'rgba(245, 158, 11,' : 'rgba(52, 211, 153,';

      // --- 1. AMBIENT CONCERT BACKLIGHT & BEAT RING ---
      const pulseRadius = 118 + Math.sin(beatRad * 2) * (t.isPlaying ? 10 : 3) + pickFlash * 12;
      const bgGrad = ctx.createRadialGradient(170, 215, 18, 170, 215, pulseRadius + 55);
      bgGrad.addColorStop(0, `${primaryGlow} ${0.22 + pickFlash * 0.14})`);
      bgGrad.addColorStop(0.55, `${accentGlow} 0.08)`);
      bgGrad.addColorStop(1, 'rgba(11, 13, 18, 0)');
      ctx.fillStyle = bgGrad;
      ctx.beginPath();
      ctx.arc(170, 215, pulseRadius + 55, 0, Math.PI * 2);
      ctx.fill();

      // Subtle rhythmic halo ring behind character
      ctx.save();
      ctx.translate(170, 190);
      ctx.strokeStyle = `${primaryGlow} ${0.18 + pickFlash * 0.2})`;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([6, 8]);
      ctx.rotate(sec * (t.isPlaying ? 0.35 : 0.08));
      ctx.beginPath();
      ctx.arc(0, 0, 108 + pickFlash * 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const bodyY = bodyBounce;

      // --- 2. BACK HAIR LAYER (behind shoulders) ---
      ctx.save();
      ctx.translate(170 + smoothHeadX * 0.65, 155 + smoothHeadY * 0.55 + bodyY * 0.7);
      ctx.rotate(smoothHeadTilt * 0.5);

      const backHairGrad = ctx.createLinearGradient(-70, -70, 70, 150);
      backHairGrad.addColorStop(0, '#1E1B4B');
      backHairGrad.addColorStop(0.55, '#312E81');
      backHairGrad.addColorStop(1, '#1E293B');
      ctx.fillStyle = backHairGrad;

      ctx.beginPath();
      ctx.moveTo(-64, -22);
      ctx.bezierCurveTo(-84, 34, -84 + hairSway * 0.9, 108, -62 + hairSway * 1.25, 154);
      ctx.quadraticCurveTo(-30 + hairSway * 0.8, 166, -4 + hairSway * 0.5, 146);
      ctx.quadraticCurveTo(28 + hairSway * 0.8, 168, 66 + hairSway * 1.25, 150);
      ctx.bezierCurveTo(88 + hairSway * 0.9, 104, 84, 30, 64, -22);
      ctx.bezierCurveTo(50, -82, -50, -82, -64, -22);
      ctx.closePath();
      ctx.fill();

      // Rim highlight on back hair
      ctx.strokeStyle = isElectric ? 'rgba(96, 165, 250, 0.35)' : 'rgba(251, 191, 36, 0.35)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();

      // --- 3. TORSO & JACKET ---
      ctx.save();
      ctx.translate(170, 275 + bodyY);
      ctx.rotate(smoothHeadTilt * 0.24);

      // Shoulders & dark studio jacket
      const jacketGrad = ctx.createLinearGradient(-75, -50, 75, 170);
      jacketGrad.addColorStop(0, '#1E293B');
      jacketGrad.addColorStop(0.6, '#0F172A');
      jacketGrad.addColorStop(1, '#090D16');
      ctx.fillStyle = jacketGrad;
      ctx.beginPath();
      ctx.moveTo(-58, -44);
      ctx.quadraticCurveTo(-80, -34, -86, 12);
      ctx.lineTo(-76, 165);
      ctx.lineTo(76, 165);
      ctx.lineTo(86, 12);
      ctx.quadraticCurveTo(80, -34, 58, -44);
      ctx.quadraticCurveTo(0, -56, -58, -44);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Inner crisp white studio shirt + tie/ribbon
      ctx.fillStyle = '#F1F5F9';
      ctx.beginPath();
      ctx.moveTo(-28, -46);
      ctx.lineTo(0, 14);
      ctx.lineTo(28, -46);
      ctx.closePath();
      ctx.fill();

      // Jacket amber/cyan lapels
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(-28, -46);
      ctx.lineTo(-46, -24);
      ctx.lineTo(-10, 18);
      ctx.lineTo(0, 12);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(28, -46);
      ctx.lineTo(46, -24);
      ctx.lineTo(10, 18);
      ctx.lineTo(0, 12);
      ctx.closePath();
      ctx.fill();

      // Accent ribbon tie
      ctx.fillStyle = isElectric ? '#0EA5E9' : '#F59E0B';
      ctx.beginPath();
      ctx.moveTo(-8, -32);
      ctx.lineTo(8, -32);
      ctx.lineTo(4, -6);
      ctx.lineTo(0, 2);
      ctx.lineTo(-4, -6);
      ctx.closePath();
      ctx.fill();

      // Guitar strap crossing diagonally over left shoulder
      ctx.fillStyle = '#18181B';
      ctx.strokeStyle = isElectric ? '#38BDF8' : '#F59E0B';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-48, -45);
      ctx.lineTo(-32, -46);
      ctx.lineTo(44, 72);
      ctx.lineTo(26, 76);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Neck
      ctx.fillStyle = '#FCE1CC';
      ctx.beginPath();
      ctx.roundRect(-13, -72, 26, 36, 10);
      ctx.fill();
      // Neck shadow
      ctx.fillStyle = 'rgba(217, 149, 118, 0.45)';
      ctx.beginPath();
      ctx.ellipse(0, -56, 13, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // --- 4. HEAD, EXPRESSIVE FACE & FRONT HAIR ---
      ctx.save();
      ctx.translate(170 + smoothHeadX, 152 + smoothHeadY + bodyY * 0.85);
      ctx.rotate(smoothHeadTilt);

      // Head base (anime jaw taper)
      const skinGrad = ctx.createLinearGradient(0, -56, 0, 62);
      skinGrad.addColorStop(0, '#FFF0E5');
      skinGrad.addColorStop(0.75, '#FCE0CC');
      skinGrad.addColorStop(1, '#F5CBAF');
      ctx.fillStyle = skinGrad;
      ctx.beginPath();
      ctx.moveTo(-50, -14);
      ctx.bezierCurveTo(-52, 26, -34, 52, 0, 60);
      ctx.bezierCurveTo(34, 52, 52, 26, 50, -14);
      ctx.bezierCurveTo(50, -56, -50, -56, -50, -14);
      ctx.closePath();
      ctx.fill();

      // Ears + glowing in-ear stage monitor
      for (const side of [-1, 1]) {
        ctx.fillStyle = '#F7D2BA';
        ctx.beginPath();
        ctx.ellipse(side * 50, 8, 7, 12, side * 0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isElectric ? '#38BDF8' : '#F59E0B';
        ctx.beginPath();
        ctx.arc(side * 50, 11, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Soft cheek blush
      const blushAlpha = 0.22 + (t.isPlaying ? t.intensity * 0.14 : 0);
      ctx.fillStyle = `rgba(251, 113, 133, ${blushAlpha})`;
      ctx.beginPath();
      ctx.ellipse(-28, 22, 10, 5.5, 0, 0, Math.PI * 2);
      ctx.ellipse(28, 22, 10, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Eyes (gaze tracks fret position + mouse)
      const gazeX = Math.max(-4.5, Math.min(4.5, (smoothFret - 0.5) * -4.2 + ptr.x * 3.8));
      const gazeY = Math.max(-2.5, Math.min(3.5, (t.isPlaying ? 1.8 : 0.4) + ptr.y * 2.5));

      const drawEye = (ex: number, isRightEye: boolean) => {
        const closed = isRightEye && isWinking ? 1 : blinkAmount;
        ctx.save();
        ctx.translate(ex, 6);

        if (closed > 0.65) {
          // Cute closed / winking arc
          ctx.strokeStyle = '#1E1B4B';
          ctx.lineWidth = 3.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-13, 2);
          ctx.quadraticCurveTo(0, -6, 13, 2);
          ctx.stroke();
        } else {
          const openScale = 1 - closed * 0.8;
          ctx.scale(1, Math.max(0.15, openScale));

          // Sclera
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.ellipse(0, 0, 13.5, 12, 0, 0, Math.PI * 2);
          ctx.fill();

          // Iris
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(0, 0, 13, 11.5, 0, 0, Math.PI * 2);
          ctx.clip();

          const irisGrad = ctx.createLinearGradient(0, -10, 0, 11);
          if (isElectric) {
            irisGrad.addColorStop(0, '#1D4ED8');
            irisGrad.addColorStop(0.55, '#38BDF8');
            irisGrad.addColorStop(1, '#FDE68A');
          } else {
            irisGrad.addColorStop(0, '#92400E');
            irisGrad.addColorStop(0.55, '#F59E0B');
            irisGrad.addColorStop(1, '#FEF3C7');
          }
          ctx.fillStyle = irisGrad;
          ctx.beginPath();
          ctx.ellipse(gazeX, gazeY, 8.8, 9.6, 0, 0, Math.PI * 2);
          ctx.fill();

          // Pupil
          ctx.fillStyle = '#0F172A';
          ctx.beginPath();
          ctx.ellipse(gazeX, gazeY + 0.5, 4.1, 4.7, 0, 0, Math.PI * 2);
          ctx.fill();

          // Anime dual specular catchlights
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(gazeX - 3.6, gazeY - 3.8, 2.8, 0, Math.PI * 2);
          ctx.arc(gazeX + 3.2, gazeY + 3.2, 1.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // Thick curved upper eyelash
          ctx.strokeStyle = '#1E1B4B';
          ctx.lineWidth = 3.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(-14.5, -2);
          ctx.quadraticCurveTo(0, -15, 14.5, -2);
          ctx.stroke();

          // Subtle lower lash
          ctx.strokeStyle = 'rgba(30, 27, 75, 0.45)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(-9, 10.5);
          ctx.quadraticCurveTo(0, 12.5, 9, 10.5);
          ctx.stroke();
        }
        ctx.restore();
      };

      drawEye(-22, false);
      drawEye(22, true);

      // Expressive Eyebrows
      const browFocus = t.hasBend ? 3.5 : t.isPlaying && t.intensity > 0.7 ? 1.8 : 0;
      ctx.strokeStyle = '#312E81';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-34, -14 - browFocus * 0.4);
      ctx.quadraticCurveTo(-22, -19 + browFocus, -11, -13 + browFocus * 0.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(34, -14 - browFocus * 0.4);
      ctx.quadraticCurveTo(22, -19 + browFocus, 11, -13 + browFocus * 0.9);
      ctx.stroke();

      // Tiny anime nose hint
      ctx.fillStyle = 'rgba(180, 120, 95, 0.5)';
      ctx.beginPath();
      ctx.arc(0, 21, 1.3, 0, Math.PI * 2);
      ctx.fill();

      // Expressive Mouth (reacts to music energy & bends)
      const mouthOpen = t.isPlaying
        ? Math.min(8.5, 1.8 + t.intensity * 4.5 + pickFlash * 3.5 + (t.hasBend ? 2.5 : 0))
        : 0;
      ctx.save();
      ctx.translate(0, 35);
      if (mouthOpen > 2.4) {
        ctx.fillStyle = '#BE123C';
        ctx.beginPath();
        ctx.moveTo(-9, -1);
        ctx.quadraticCurveTo(0, -3.5, 9, -1);
        ctx.quadraticCurveTo(7, mouthOpen + 1, 0, mouthOpen + 2);
        ctx.quadraticCurveTo(-7, mouthOpen + 1, -9, -1);
        ctx.closePath();
        ctx.fill();
        // Tongue highlight
        ctx.fillStyle = '#FB7185';
        ctx.beginPath();
        ctx.ellipse(0, mouthOpen * 0.65, 5, mouthOpen * 0.35, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = '#9F1239';
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-8, 0);
        ctx.quadraticCurveTo(0, 5.5, 8, 0);
        ctx.stroke();
      }
      ctx.restore();

      // Front Hair Crown, Bangs & Side Locks
      const frontHairGrad = ctx.createLinearGradient(-56, -75, 56, 48);
      frontHairGrad.addColorStop(0, '#312E81');
      frontHairGrad.addColorStop(0.5, '#4338CA');
      frontHairGrad.addColorStop(1, '#1E1B4B');
      ctx.fillStyle = frontHairGrad;

      // Top hair cap + sweeping bangs
      ctx.beginPath();
      ctx.moveTo(-58, -10);
      ctx.bezierCurveTo(-62, -62, -26, -80, 2, -78);
      ctx.bezierCurveTo(36, -78, 64, -56, 58, -6);
      // Right side lock
      ctx.bezierCurveTo(64, 24, 58 + hairSway * 0.35, 56, 46 + hairSway * 0.5, 72);
      ctx.quadraticCurveTo(44, 34, 46, -6);
      // Bangs fringe
      ctx.lineTo(36, 4);
      ctx.quadraticCurveTo(28, -22, 22, -4);
      ctx.lineTo(14, 7);
      ctx.quadraticCurveTo(4, -22, -4, 6);
      ctx.lineTo(-16, -8);
      ctx.quadraticCurveTo(-24, -22, -32, 6);
      ctx.lineTo(-46, -6);
      // Left side lock
      ctx.quadraticCurveTo(-45, 34, -46 + hairSway * 0.5, 74);
      ctx.bezierCurveTo(-60 + hairSway * 0.35, 54, -64, 20, -58, -10);
      ctx.closePath();
      ctx.fill();

      // Anime glossy hair highlight ribbon
      ctx.strokeStyle = 'rgba(199, 210, 254, 0.52)';
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-34, -44);
      ctx.quadraticCurveTo(-8, -54, 18, -46);
      ctx.stroke();

      // Glowing guitar-pick hair clip!
      ctx.save();
      ctx.translate(34, -28);
      ctx.rotate(0.35);
      ctx.fillStyle = isElectric ? '#38BDF8' : '#FBBF24';
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.quadraticCurveTo(8, -2, 0, 8);
      ctx.quadraticCurveTo(-8, -2, 0, -7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.restore(); // end head

      // --- 5. GUITAR HELD DIAGONALLY ACROSS BODY ---
      // Define guitar neck endpoints in virtual space so IK left hand locks directly onto frets!
      const guitarShiftY = bodyY * 0.7;
      const neckNutX = 36;
      const neckNutY = 232 + guitarShiftY;
      const neckBodyJoinX = 160;
      const neckBodyJoinY = 304 + guitarShiftY;
      const bridgeX = 224;
      const bridgeY = 342 + guitarShiftY;
      const guitarAngle = Math.atan2(bridgeY - neckNutY, bridgeX - neckNutX);

      ctx.save();
      ctx.translate(bridgeX, bridgeY);
      ctx.rotate(guitarAngle);

      // Guitar Body (drawn in local guitar coords where +X is bridge->tail, -X is neck)
      if (isElectric) {
        // Sleek double-cutaway electric sunburst
        const bodyGrad = ctx.createRadialGradient(-10, 0, 12, -4, 0, 84);
        bodyGrad.addColorStop(0, '#F59E0B');
        bodyGrad.addColorStop(0.55, '#B45309');
        bodyGrad.addColorStop(1, '#1C1917');
        ctx.fillStyle = bodyGrad;
        ctx.strokeStyle = 'rgba(253, 230, 138, 0.55)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-64, -18);
        ctx.bezierCurveTo(-56, -42, -26, -54, 8, -46);
        ctx.bezierCurveTo(46, -56, 76, -34, 72, 2);
        ctx.bezierCurveTo(76, 38, 42, 58, 6, 46);
        ctx.bezierCurveTo(-24, 52, -52, 42, -62, 16);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Pickguard
        ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
        ctx.beginPath();
        ctx.ellipse(-26, 16, 26, 16, 0.15, 0, Math.PI * 2);
        ctx.fill();

        // Dual chrome humbuckers
        for (const px of [-36, -12]) {
          ctx.fillStyle = '#0F172A';
          ctx.strokeStyle = '#CBD5E1';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(px - 7, -19, 14, 38, 3);
          ctx.fill();
          ctx.stroke();
        }

        // Chrome bridge
        ctx.fillStyle = '#94A3B8';
        ctx.beginPath();
        ctx.roundRect(6, -18, 12, 36, 2);
        ctx.fill();

        // Knobs
        ctx.fillStyle = '#FDE68A';
        ctx.beginPath();
        ctx.arc(14, 30, 4.5, 0, Math.PI * 2);
        ctx.arc(28, 22, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Warm acoustic dreadnought body
        const bodyGrad = ctx.createRadialGradient(-8, 0, 14, 0, 0, 88);
        bodyGrad.addColorStop(0, '#FDE68A');
        bodyGrad.addColorStop(0.55, '#D97706');
        bodyGrad.addColorStop(1, '#78350F');
        ctx.fillStyle = bodyGrad;
        ctx.strokeStyle = '#FEF3C7';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-66, -24);
        ctx.bezierCurveTo(-50, -56, -8, -50, 8, -42);
        ctx.bezierCurveTo(36, -62, 80, -44, 78, 0);
        ctx.bezierCurveTo(80, 44, 36, 62, 8, 42);
        ctx.bezierCurveTo(-8, 50, -50, 56, -66, 24);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Soundhole + rosette
        ctx.fillStyle = '#1C1410';
        ctx.beginPath();
        ctx.arc(-26, 0, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#FDE68A';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(-26, 0, 23, 0, Math.PI * 2);
        ctx.stroke();

        // Acoustic bridge
        ctx.fillStyle = '#291D16';
        ctx.beginPath();
        ctx.roundRect(10, -20, 10, 40, 3);
        ctx.fill();
      }

      // Guitar Neck & Fretboard
      const neckLen = Math.hypot(bridgeX - neckNutX, bridgeY - neckNutY) - 62;
      ctx.fillStyle = '#29201B';
      ctx.beginPath();
      ctx.moveTo(-62, -13);
      ctx.lineTo(-62 - neckLen, -9.5);
      ctx.lineTo(-62 - neckLen, 9.5);
      ctx.lineTo(-62, 13);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#78716C';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Metallic fret wires
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
      ctx.lineWidth = 1;
      for (let f = 0; f <= 16; f++) {
        const u = f / 16;
        const fx = -62 - neckLen * (1 - u);
        const halfH = 9.5 + u * 3.5;
        ctx.beginPath();
        ctx.moveTo(fx, -halfH);
        ctx.lineTo(fx, halfH);
        ctx.stroke();
      }

      // Headstock
      ctx.fillStyle = isElectric ? '#0F172A' : '#451A03';
      ctx.strokeStyle = isElectric ? '#38BDF8' : '#F59E0B';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-62 - neckLen, -10);
      ctx.lineTo(-62 - neckLen - 34, -17);
      ctx.lineTo(-62 - neckLen - 40, 5);
      ctx.lineTo(-62 - neckLen, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 6 Vibrating Mini-Strings on the character's guitar!
      for (let s = 0; s < 6; s++) {
        const ratio = s / 5 - 0.5;
        const yNut = ratio * 15;
        const yBridge = ratio * 23;
        const amp = stringAmps[s];
        const vib = Math.sin(stringPhases[s]) * amp * 2.8;

        ctx.strokeStyle =
          amp > 0.12
            ? isElectric
              ? `rgba(56, 189, 248, ${0.55 + amp * 0.45})`
              : `rgba(251, 191, 36, ${0.55 + amp * 0.45})`
            : 'rgba(226, 232, 240, 0.42)';
        ctx.lineWidth = amp > 0.12 ? 1.55 : 0.8 + s * 0.12;
        ctx.beginPath();
        ctx.moveTo(-62 - neckLen, yNut);
        ctx.quadraticCurveTo(-50, (yNut + yBridge) / 2 + vib, 10, yBridge);
        ctx.stroke();
      }

      // Glowing fret dot on the character's fretboard showing live hand position
      const localFretX = -62 - neckLen * (1 - Math.max(0, Math.min(1, smoothFret)));
      const fretDotGrad = ctx.createRadialGradient(localFretX, 0, 1, localFretX, 0, 13);
      fretDotGrad.addColorStop(0, isElectric ? 'rgba(56, 189, 248, 0.95)' : 'rgba(251, 191, 36, 0.95)');
      fretDotGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = fretDotGrad;
      ctx.beginPath();
      ctx.arc(localFretX, 0, 13, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore(); // end guitar

      // --- 6. LEFT FRETTING ARM & HAND (2-bone IK locked to live fret position!) ---
      const fretT = Math.max(0.02, Math.min(0.95, smoothFret));
      const vibJitter = t.hasVibrato ? Math.sin(sec * 28) * 3.2 : 0;
      const bendShift = t.hasBend ? -4.5 : 0;
      const targetLeftX =
        neckNutX + (neckBodyJoinX - neckNutX) * fretT + vibJitter;
      const targetLeftY =
        neckNutY + (neckBodyJoinY - neckNutY) * fretT + 6 + bendShift - fretPress * 2;

      const leftShoulderX = 104;
      const leftShoulderY = 248 + bodyY;
      const leftIK = solveTwoBoneIK(
        leftShoulderX,
        leftShoulderY,
        targetLeftX,
        targetLeftY,
        74,
        74,
        true,
      );

      // Sleeve upper + forearm
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.moveTo(leftShoulderX, leftShoulderY);
      ctx.lineTo(leftIK.ex, leftIK.ey);
      ctx.lineTo(leftIK.hx, leftIK.hy);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(leftShoulderX, leftShoulderY);
      ctx.lineTo(leftIK.ex, leftIK.ey);
      ctx.lineTo(leftIK.hx, leftIK.hy);
      ctx.stroke();

      // Left fretting hand & animated fingers pressing the strings
      ctx.save();
      ctx.translate(leftIK.hx, leftIK.hy);
      ctx.rotate(guitarAngle);
      ctx.fillStyle = '#FCE0CC';
      ctx.beginPath();
      ctx.ellipse(0, 4, 11, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let f = -1; f <= 2; f++) {
        const fingerCurl = fretPress * (f % 2 === 0 ? 3.2 : 1.8);
        ctx.fillStyle = '#F7C9AC';
        ctx.beginPath();
        ctx.roundRect(f * 5 - 3, -9 + fingerCurl, 4.2, 12, 2);
        ctx.fill();
      }
      ctx.restore();

      // --- 7. RIGHT STRUMMING / PICKING ARM & HAND (2-bone IK!) ---
      const palmMuteShiftX = t.isPalmMute ? 16 : 0;
      const strumArcX = 194 + palmMuteShiftX + strumPos * -9;
      const strumArcY = 326 + guitarShiftY + strumPos * 22;

      const rightShoulderX = 236;
      const rightShoulderY = 248 + bodyY;
      const rightIK = solveTwoBoneIK(
        rightShoulderX,
        rightShoulderY,
        strumArcX,
        strumArcY,
        74,
        70,
        false,
      );

      // Right sleeve
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.moveTo(rightShoulderX, rightShoulderY);
      ctx.lineTo(rightIK.ex, rightIK.ey);
      ctx.lineTo(rightIK.hx, rightIK.hy);
      ctx.stroke();

      // Pick strum trail glow
      if (pickFlash > 0.15) {
        ctx.strokeStyle = `${primaryGlow} ${pickFlash * 0.65})`;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(rightIK.hx - 8, rightIK.hy - strumPos * 18);
        ctx.quadraticCurveTo(rightIK.hx + 10, rightIK.hy, rightIK.hx - 4, rightIK.hy + strumPos * 8);
        ctx.stroke();
      }

      // Right hand + glowing guitar pick
      ctx.save();
      ctx.translate(rightIK.hx, rightIK.hy);
      ctx.rotate(strumPos * 0.35);
      ctx.fillStyle = '#FCE0CC';
      ctx.beginPath();
      ctx.ellipse(0, 0, 11, 9, 0.2, 0, Math.PI * 2);
      ctx.fill();

      // Guitar pick held between thumb and index
      ctx.fillStyle = isElectric ? '#38BDF8' : '#FBBF24';
      ctx.beginPath();
      ctx.moveTo(-12, -3);
      ctx.lineTo(-2, -7);
      ctx.lineTo(-4, 7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // --- 8. FLOATING STAGE SPARKS ---
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          sparks.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const alpha = 1 - p.life / p.maxLife;
        ctx.fillStyle = p.color;
        ctx.globalAlpha = alpha * 0.85;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.6 + alpha * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      ctx.restore();
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [telemetryRef, pointerRef]);

  return (
    <canvas
      ref={canvasRef}
      className="block h-full w-full select-none"
      aria-label="Live2D 吉他演奏角色舞台"
    />
  );
}
