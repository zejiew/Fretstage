import { useEffect, useRef } from 'react';
import type { Live2DTelemetry } from '../types/guitar';

interface KudryavkaGuitaristRigProps {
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

interface LayerRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Live2DModelMeta {
  width: number;
  height: number;
  headPivot: [number, number];
  footPivot: [number, number];
  waistY: number;
  capeStartY: number;
  capeEndY: number;
  headRect: LayerRect;
  ribbonRect: LayerRect;
  ribbonPivot: [number, number];
  eyeLeft: { center: [number, number]; rx: number; ry: number; irisRect: LayerRect };
  eyeRight: { center: [number, number]; rx: number; ry: number; irisRect: LayerRect };
  mouthCenter: [number, number];
  cheekLeft: [number, number];
  cheekRight: [number, number];
  handRightRect: LayerRect;
  handRightPivot: [number, number];
  guitar: {
    soundhole: [number, number];
    bridgeTop: [number, number];
    bridgeBottom: [number, number];
    nutTop: [number, number];
    nutBottom: [number, number];
    neckJoin: [number, number];
    frettingHandRest: [number, number];
  };
}

// Exact coordinates matching public/characters/kudryavka-live2d/meta.json
const MODEL_META: Live2DModelMeta = {
  width: 770,
  height: 1344,
  headPivot: [355.6, 330.4],
  footPivot: [355.6, 1309.0],
  waistY: 686.0,
  capeStartY: 616.0,
  capeEndY: 1036.0,
  headRect: { x: 154.0, y: 14.0, w: 392, h: 354 },
  ribbonRect: { x: 98.0, y: 154.0, w: 115, h: 182 },
  ribbonPivot: [193.2, 172.2],
  eyeLeft: {
    center: [310.1, 252.7],
    rx: 25.2,
    ry: 21.7,
    irisRect: { x: 284.9, y: 226.1, w: 50, h: 53 },
  },
  eyeRight: {
    center: [401.1, 252.7],
    rx: 25.2,
    ry: 21.7,
    irisRect: { x: 375.9, y: 226.1, w: 50, h: 53 },
  },
  mouthCenter: [355.6, 305.2],
  cheekLeft: [301.0, 285.6],
  cheekRight: [406.0, 285.6],
  handRightRect: { x: 229.6, y: 613.2, w: 101, h: 85 },
  handRightPivot: [246.4, 639.8],
  guitar: {
    soundhole: [310.8, 659.4],
    bridgeTop: [212.8, 674.8],
    bridgeBottom: [235.2, 719.6],
    nutTop: [632.8, 464.1],
    nutBottom: [645.4, 488.6],
    neckJoin: [351.4, 632.8],
    frettingHandRest: [575.4, 519.4],
  },
};

const ASSET_BASE = '/characters/kudryavka-live2d';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * 60fps Layered Live2D-style Guitarist Rig powered by the user's high-res character artwork:
 * - Multi-layer Live2D composition: body (with horizontal strip Warp Deformer), articulated head,
 *   spring-physics beret ribbons, real extracted blue irises with eye tracking & natural blink/wink,
 *   dynamic anime mouth, and articulated strumming hand over the reconstructed acoustic soundhole.
 * - Real-time guitar telemetry sync: 6 vibrating strings aligned to the exact guitar nut/bridge,
 *   active fret glow, strum arcs, beat-synced body/cape physics, and concert stage lighting.
 */
export function KudryavkaGuitaristRig({
  telemetryRef,
  swayIntensity,
  eyeTracking,
  pointerRef,
  winkTrigger,
}: KudryavkaGuitaristRigProps) {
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
      winkUntilRef.current = performance.now() + 460;
    }
  }, [winkTrigger]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;
    let assetsReady = false;
    let bodyImg: HTMLImageElement | null = null;
    let headImg: HTMLImageElement | null = null;
    let ribbonImg: HTMLImageElement | null = null;
    let irisLImg: HTMLImageElement | null = null;
    let irisRImg: HTMLImageElement | null = null;
    let handRightImg: HTMLImageElement | null = null;

    Promise.all([
      loadImage(`${ASSET_BASE}/body.png`),
      loadImage(`${ASSET_BASE}/head.png`),
      loadImage(`${ASSET_BASE}/beret_ribbon.png`),
      loadImage(`${ASSET_BASE}/eye_iris_l.png`),
      loadImage(`${ASSET_BASE}/eye_iris_r.png`),
      loadImage(`${ASSET_BASE}/hand_right.png`),
    ])
      .then(([body, head, ribbon, irisL, irisR, handR]) => {
        if (cancelled) return;
        bodyImg = body;
        headImg = head;
        ribbonImg = ribbon;
        irisLImg = irisL;
        irisRImg = irisR;
        handRightImg = handR;
        assetsReady = true;
      })
      .catch(() => {
        // Silently ignore if unmounted or missing
      });

    let rafId = 0;
    let lastTime = performance.now();

    // Live2D-style parameters (matching Cubism conventions)
    let paramAngleX = 0; // -1..1
    let paramAngleY = 0; // -1..1
    let paramAngleZ = 0; // radians
    let paramBodyZ = 0; // radians
    let paramEyeX = 0; // -1..1
    let paramEyeY = 0; // -1..1

    // Second-order spring physics states (hair ribbon & lower cape)
    let ribbonAngle = 0;
    let ribbonVel = 0;
    let capeSway = 0;
    let capeVel = 0;
    let prevHeadZ = 0;
    let prevBodyZ = 0;

    // Guitar performance states
    let smoothFret = 0.25;
    let strumPos = 0; // -1 (up) .. +1 (down)
    let strumTarget = 0;
    let strumVel = 0;
    let pickFlash = 0;
    let lastStrumId = -1;

    // Blink state
    let nextBlinkAt = performance.now() + 2200;
    let blinkPhase = 0; // 0 = open, 1 = closed
    let blinkDir = 0; // 0 = idle, 1 = closing, -1 = opening

    const stringPhases = [0, 0, 0, 0, 0, 0];
    const stringAmps = [0, 0, 0, 0, 0, 0];
    const sparks: SparkParticle[] = [];

    const resizeCanvas = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = parent.getBoundingClientRect();
      const w = Math.max(260, Math.floor(rect.width));
      const h = Math.max(360, Math.floor(rect.height));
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

    /**
     * Draw one Live2D eye: clipped sclera area + real extracted blue iris + catchlight + eyelid blink/wink.
     */
    const drawLive2DEye = (
      eye: Live2DModelMeta['eyeLeft'],
      irisImg: HTMLImageElement,
      gazeX: number,
      gazeY: number,
      closedAmount: number,
      isHappyWink: boolean,
      sec: number,
    ) => {
      const [cx, cy] = eye.center;
      const openFactor = clamp(1 - closedAmount, 0, 1);

      // 1. Clipped iris movement inside eye opening
      if (openFactor > 0.08) {
        ctx.save();
        ctx.beginPath();
        // Eye aperture shrinks vertically as eyelid closes
        ctx.ellipse(
          cx,
          cy + closedAmount * 3.5,
          eye.rx * 0.96,
          Math.max(1, eye.ry * 0.94 * openFactor),
          0,
          0,
          Math.PI * 2,
        );
        ctx.clip();

        // Subtle anime eye-sparkle micro-jitter
        const microY = Math.sin(sec * 3.4) * 0.35;
        const dx = gazeX * 7.2;
        const dy = gazeY * 4.8 + microY;

        ctx.drawImage(
          irisImg,
          eye.irisRect.x + dx,
          eye.irisRect.y + dy,
          eye.irisRect.w,
          eye.irisRect.h,
        );

        // Subtle animated top catchlight shimmer
        ctx.fillStyle = `rgba(255, 255, 255, ${0.42 + Math.sin(sec * 4.2) * 0.16})`;
        ctx.beginPath();
        ctx.arc(cx - 8 + dx * 0.7, cy - 8 + dy * 0.7, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 2. Eyelid overlay during blink / wink
      if (closedAmount > 0.04) {
        ctx.save();
        // Skin-toned upper eyelid descending over eye
        ctx.fillStyle = '#FCE6D7';
        ctx.beginPath();
        ctx.ellipse(
          cx,
          cy - eye.ry * (1 - closedAmount) + 1,
          eye.rx * 1.06,
          eye.ry * (0.25 + closedAmount * 0.92),
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();

        // Crisp anime eyelash line
        ctx.strokeStyle = '#2B2123';
        ctx.lineCap = 'round';
        ctx.lineWidth = isHappyWink ? 4.4 : 3.8;
        ctx.beginPath();
        if (isHappyWink && closedAmount > 0.65) {
          // Cheerful upward-curved anime wink arc (^ ^)
          ctx.moveTo(cx - eye.rx * 0.85, cy + 5);
          ctx.quadraticCurveTo(cx, cy - 11, cx + eye.rx * 0.85, cy + 5);
        } else {
          // Natural downward-descending blink lid line
          const lidY = cy - eye.ry * 0.65 + closedAmount * (eye.ry * 0.95);
          const arch = lerp(-9, 4, closedAmount);
          ctx.moveTo(cx - eye.rx * 0.88, lidY + 2);
          ctx.quadraticCurveTo(cx, lidY + arch, cx + eye.rx * 0.88, lidY + 2);
        }
        ctx.stroke();
        ctx.restore();
      }
    };

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      if (document.hidden) {
        lastTime = now;
        return;
      }

      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const sec = now / 1000;

      const t = telemetryRef.current;
      const sway = swayRef.current;
      const ptr = eyeTrackRef.current ? pointerRef.current : { x: 0, y: 0 };
      const activeGain = t.isPlaying ? 1 : 0.28;
      const beatRad = sec * (t.bpm / 60) * Math.PI;

      // --- 1. PROCESS STRUM TELEMETRY ---
      if (t.strumTriggerId !== lastStrumId) {
        lastStrumId = t.strumTriggerId;
        if (t.strumDirection === 'down') {
          strumTarget = 1;
          strumVel += 12;
          pickFlash = 1;
        } else if (t.strumDirection === 'up') {
          strumTarget = -0.95;
          strumVel -= 12;
          pickFlash = 0.92;
        } else if (t.strumDirection === 'pick') {
          strumTarget = strumTarget >= 0 ? -0.45 : 0.45;
          strumVel += strumTarget > 0 ? 7 : -7;
          pickFlash = 0.75;
        }

        // Trigger string vibration for active strings
        const activeStrings = t.activeStrings.length > 0 ? t.activeStrings : [3];
        for (const s of activeStrings) {
          const idx = clamp(s - 1, 0, 5);
          stringAmps[idx] = Math.min(1, 0.55 + t.intensity * 0.45);
        }

        // Spawn acoustic stage sparkles around soundhole
        const [shx, shy] = MODEL_META.guitar.soundhole;
        const count = t.chordDensity > 0.45 ? 5 : 2;
        const palette =
          t.guitarStyle === 'electric'
            ? ['#38BDF8', '#F472B6', '#FBBF24']
            : ['#FCD34D', '#F9A8D4', '#7DD3FC'];
        for (let i = 0; i < count; i++) {
          sparks.push({
            x: shx + (Math.random() - 0.5) * 44,
            y: shy + (Math.random() - 0.5) * 38,
            vx: (Math.random() - 0.5) * 65,
            vy: -35 - Math.random() * 60,
            life: 0,
            maxLife: 0.55 + Math.random() * 0.4,
            color: palette[i % palette.length],
            size: 2.5 + Math.random() * 3.2,
          });
        }
      }

      // --- 2. UPDATE LIVE2D PARAMETERS & SPRING PHYSICS ---
      smoothFret += (t.fretNorm - smoothFret) * Math.min(1, dt * 11);

      // Spring-damped strumming hand
      const strumAccel = (strumTarget - strumPos) * 210 - strumVel * 18;
      strumVel += strumAccel * dt;
      strumPos += strumVel * dt;
      if (!t.isPlaying) {
        strumTarget *= Math.pow(0.15, dt);
      }
      pickFlash = Math.max(0, pickFlash - dt * 3.2);

      // Target head & body Live2D angles
      const targetAngleX = clamp(
        ptr.x * 0.85 +
          Math.sin(beatRad * 0.5) * 0.25 * sway * activeGain +
          (smoothFret - 0.35) * 0.22 * activeGain,
        -1,
        1,
      );
      const targetAngleY = clamp(
        ptr.y * 0.75 +
          Math.sin(beatRad) * 0.28 * sway * activeGain -
          (t.hasBend ? 0.35 : 0),
        -1,
        1,
      );
      const targetHeadZ =
        Math.sin(beatRad * 0.5) * 0.062 * sway * activeGain +
        ptr.x * 0.045 +
        strumPos * 0.012 * activeGain;
      const targetBodyZ =
        Math.sin(beatRad * 0.5) * 0.026 * sway * activeGain + ptr.x * 0.014;

      paramAngleX += (targetAngleX - paramAngleX) * Math.min(1, dt * 9);
      paramAngleY += (targetAngleY - paramAngleY) * Math.min(1, dt * 9);
      paramAngleZ += (targetHeadZ - paramAngleZ) * Math.min(1, dt * 10);
      paramBodyZ += (targetBodyZ - paramBodyZ) * Math.min(1, dt * 8);

      // Eye tracking targets cursor + subtle glance toward fretboard while playing
      const targetEyeX = clamp(
        ptr.x * 0.92 + (t.isPlaying ? (smoothFret - 0.3) * 0.32 : 0),
        -1,
        1,
      );
      const targetEyeY = clamp(ptr.y * 0.85 + (t.isPlaying ? 0.14 : 0), -1, 1);
      paramEyeX += (targetEyeX - paramEyeX) * Math.min(1, dt * 15);
      paramEyeY += (targetEyeY - paramEyeY) * Math.min(1, dt * 15);

      // Second-order spring physics for beret ribbons (coupled to head angular velocity + breeze)
      const headAngVel = (paramAngleZ - prevHeadZ) / Math.max(0.001, dt);
      prevHeadZ = paramAngleZ;
      const ribbonBreeze = Math.sin(sec * 2.3) * 0.045 + Math.cos(sec * 3.7) * 0.02;
      const ribbonForce =
        -52 * (ribbonAngle - ribbonBreeze) - 4.8 * ribbonVel - headAngVel * 0.65;
      ribbonVel += ribbonForce * dt;
      ribbonAngle = clamp(ribbonAngle + ribbonVel * dt, -0.35, 0.35);

      // Second-order spring physics for lower cape & skirt sway
      const bodyAngVel = (paramBodyZ - prevBodyZ) / Math.max(0.001, dt);
      prevBodyZ = paramBodyZ;
      const capeTarget =
        Math.sin(beatRad * 0.5 - 0.6) * 7.5 * sway * activeGain +
        Math.sin(sec * 1.7) * 2.2;
      const capeForce =
        -38 * (capeSway - capeTarget) - 5.2 * capeVel - bodyAngVel * 140;
      capeVel += capeForce * dt;
      capeSway = clamp(capeSway + capeVel * dt, -18, 18);

      // Natural blinking state machine
      if (now >= nextBlinkAt && blinkDir === 0) {
        blinkDir = 1;
      }
      if (blinkDir === 1) {
        blinkPhase += dt * 11.5;
        if (blinkPhase >= 1) {
          blinkPhase = 1;
          blinkDir = -1;
        }
      } else if (blinkDir === -1) {
        blinkPhase -= dt * 8.5;
        if (blinkPhase <= 0) {
          blinkPhase = 0;
          blinkDir = 0;
          nextBlinkAt = now + 2400 + Math.random() * 3200;
        }
      }
      const isWinking = now < winkUntilRef.current;

      // Update string vibrations
      for (let i = 0; i < 6; i++) {
        stringPhases[i] += dt * (54 + i * 8);
        stringAmps[i] *= Math.pow(0.06, dt);
      }

      // --- 3. RENDER TO CANVAS ---
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = canvas.width / dpr;
      const ch = canvas.height / dpr;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cw, ch);

      // Fit 770x1344 character cleanly inside stage viewport with balanced breathing room
      const fitScale = Math.min((cw * 0.96) / MODEL_META.width, (ch * 0.97) / MODEL_META.height);
      const ox = (cw - MODEL_META.width * fitScale) / 2;
      const oy = (ch - MODEL_META.height * fitScale) / 2 + 4;

      ctx.translate(ox, oy);
      ctx.scale(fitScale, fitScale);

      const isElectric = t.guitarStyle === 'electric';
      const primaryRgb = isElectric ? '56, 189, 248' : '251, 191, 36';
      const pinkRgb = '244, 114, 182';

      // --- STAGE BACKLIGHT & FLOOR GLOW ---
      const haloR = 320 + Math.sin(beatRad * 2) * (t.isPlaying ? 26 : 8) + pickFlash * 28;
      const halo = ctx.createRadialGradient(385, 560, 40, 385, 560, haloR + 120);
      halo.addColorStop(0, `rgba(${primaryRgb}, ${0.18 + pickFlash * 0.14})`);
      halo.addColorStop(0.55, `rgba(${pinkRgb}, 0.09)`);
      halo.addColorStop(1, 'rgba(9, 12, 18, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(385, 560, haloR + 120, 0, Math.PI * 2);
      ctx.fill();

      // Rotating subtle concert ring behind character
      ctx.save();
      ctx.translate(385, 510);
      ctx.strokeStyle = `rgba(${pinkRgb}, ${0.18 + pickFlash * 0.16})`;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([16, 20]);
      ctx.rotate(sec * (t.isPlaying ? 0.26 : 0.06));
      ctx.beginPath();
      ctx.arc(0, 0, 290 + pickFlash * 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Stage floor shadow & reflection beneath her loafers
      const floorGlow = ctx.createRadialGradient(
        MODEL_META.footPivot[0],
        MODEL_META.footPivot[1] + 8,
        12,
        MODEL_META.footPivot[0],
        MODEL_META.footPivot[1] + 8,
        195,
      );
      floorGlow.addColorStop(0, `rgba(${primaryRgb}, ${0.24 + pickFlash * 0.12})`);
      floorGlow.addColorStop(0.5, 'rgba(15, 23, 42, 0.45)');
      floorGlow.addColorStop(1, 'rgba(9, 12, 18, 0)');
      ctx.fillStyle = floorGlow;
      ctx.beginPath();
      ctx.ellipse(
        MODEL_META.footPivot[0],
        MODEL_META.footPivot[1] + 8,
        195,
        36,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();

      if (!assetsReady || !bodyImg || !headImg || !ribbonImg || !irisLImg || !irisRImg || !handRightImg) {
        ctx.restore();
        return;
      }

      // --- 4. LIVE2D BODY ROOT (anchored at feet so loafers stay planted!) ---
      const breath = Math.sin(sec * 2.2) * 0.5 + 0.5; // 0..1
      const beatBounce = Math.sin(beatRad * 2) * (t.isPlaying ? 6.5 * sway : 1.6);
      const bodyScaleY = 1 + (breath - 0.5) * 0.011 + (t.isPlaying ? pickFlash * 0.005 : 0);
      const bodyScaleX = 1 - (breath - 0.5) * 0.005;

      const [fx, fy] = MODEL_META.footPivot;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(paramBodyZ);
      ctx.scale(bodyScaleX, bodyScaleY);
      ctx.translate(-fx, -fy + beatBounce * 0.45);

      // --- 4A. BODY WITH HORIZONTAL-STRIP WARP DEFORMER (cape sway + organic torso flex) ---
      const STRIPS = 28;
      const stripH = MODEL_META.height / STRIPS;
      for (let i = 0; i < STRIPS; i++) {
        const sy = i * stripH;
        const midY = sy + stripH * 0.5;
        // Horizontal warp weight: strongest around lower cape (y: 720..1040), zero at feet & neck
        let dx = 0;
        if (midY > MODEL_META.capeStartY && midY < 1140) {
          const u = (midY - MODEL_META.capeStartY) / (1140 - MODEL_META.capeStartY);
          const bell = Math.sin(u * Math.PI);
          dx = capeSway * bell * (0.45 + 0.55 * u);
        } else if (midY <= MODEL_META.capeStartY && midY > 310) {
          const u = (MODEL_META.capeStartY - midY) / (MODEL_META.capeStartY - 310);
          dx = paramAngleX * 4.5 * u;
        }
        // Overlap 0.6px to prevent subpixel seam lines between strips
        ctx.drawImage(
          bodyImg,
          0,
          sy,
          MODEL_META.width,
          stripH + 0.6,
          dx,
          sy,
          MODEL_META.width,
          stripH + 0.6,
        );
      }

      // --- 4B. REAL-TIME VIBRATING GUITAR STRINGS & FRET GLOW ---
      const g = MODEL_META.guitar;
      // Active fret glow on neck
      if (t.isPlaying || pickFlash > 0.05) {
        const fretU = clamp(1 - smoothFret * 0.85, 0.12, 0.96);
        const fxNeck = lerp(g.neckJoin[0], (g.nutTop[0] + g.nutBottom[0]) * 0.5, fretU);
        const fyNeck = lerp(g.neckJoin[1], (g.nutTop[1] + g.nutBottom[1]) * 0.5, fretU);
        const vibJitter = t.hasVibrato ? Math.sin(sec * 30) * 4.5 : 0;
        const fretGlow = ctx.createRadialGradient(
          fxNeck + vibJitter,
          fyNeck,
          2,
          fxNeck + vibJitter,
          fyNeck,
          28 + pickFlash * 12,
        );
        fretGlow.addColorStop(
          0,
          `rgba(${primaryRgb}, ${0.65 + pickFlash * 0.3})`,
        );
        fretGlow.addColorStop(1, `rgba(${primaryRgb}, 0)`);
        ctx.fillStyle = fretGlow;
        ctx.beginPath();
        ctx.arc(fxNeck + vibJitter, fyNeck, 28 + pickFlash * 12, 0, Math.PI * 2);
        ctx.fill();
      }

      // 6 Vibrating Strings aligned exactly between illustration's bridge & nut
      for (let s = 0; s < 6; s++) {
        const ratio = s / 5;
        const bx = lerp(g.bridgeTop[0], g.bridgeBottom[0], ratio);
        const by = lerp(g.bridgeTop[1], g.bridgeBottom[1], ratio);
        const nx = lerp(g.nutTop[0], g.nutBottom[0], ratio);
        const ny = lerp(g.nutTop[1], g.nutBottom[1], ratio);
        const amp = stringAmps[s];

        if (amp > 0.04) {
          const midX = (bx + nx) * 0.5;
          const midY = (by + ny) * 0.5;
          const dirX = nx - bx;
          const dirY = ny - by;
          const len = Math.hypot(dirX, dirY) || 1;
          const perpX = -dirY / len;
          const perpY = dirX / len;
          const vib = Math.sin(stringPhases[s]) * amp * 5.2;

          ctx.save();
          ctx.strokeStyle = isElectric
            ? `rgba(125, 211, 252, ${0.45 + amp * 0.55})`
            : `rgba(254, 240, 138, ${0.45 + amp * 0.55})`;
          ctx.lineWidth = 1.4 + amp * 1.8;
          ctx.shadowColor = isElectric ? '#38BDF8' : '#FBBF24';
          ctx.shadowBlur = 8 * amp;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.quadraticCurveTo(midX + perpX * vib, midY + perpY * vib, nx, ny);
          ctx.stroke();
          ctx.restore();
        }
      }

      // --- 4C. ARTICULATED STRUMMING RIGHT HAND (pivoted at red cuff wrist!) ---
      const [hpx, hpy] = MODEL_META.handRightPivot;
      const strumRot = strumPos * 0.21;
      const strumShiftY = strumPos * 14;
      const strumShiftX = strumPos * -4;

      // Translucent strum motion arc behind hand on strike
      if (pickFlash > 0.14) {
        ctx.save();
        ctx.strokeStyle = `rgba(${primaryRgb}, ${pickFlash * 0.55})`;
        ctx.lineWidth = 5.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(g.soundhole[0] - 28, g.soundhole[1] - 32 * Math.sign(strumPos || 1));
        ctx.quadraticCurveTo(
          g.soundhole[0] + 10,
          g.soundhole[1],
          g.soundhole[0] - 18,
          g.soundhole[1] + 32 * Math.sign(strumPos || 1),
        );
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(hpx + strumShiftX, hpy + strumShiftY);
      ctx.rotate(strumRot);
      ctx.drawImage(
        handRightImg,
        MODEL_META.handRightRect.x - hpx,
        MODEL_META.handRightRect.y - hpy,
        MODEL_META.handRightRect.w,
        MODEL_META.handRightRect.h,
      );
      ctx.restore();

      // --- 4D. ARTICULATED HEAD GROUP (beret ribbons + head + eyes + blush + mouth) ---
      const [hx, hy] = MODEL_META.headPivot;
      const headOffsetX = paramAngleX * 6.5;
      const headOffsetY = paramAngleY * 5.0 - breath * 2.2;

      ctx.save();
      ctx.translate(hx + headOffsetX, hy + headOffsetY);
      ctx.rotate(paramAngleZ);
      ctx.translate(-hx, -hy);

      // Beret dangling ribbons with independent spring physics (behind head edge)
      const [rpx, rpy] = MODEL_META.ribbonPivot;
      ctx.save();
      ctx.translate(rpx, rpy);
      ctx.rotate(ribbonAngle);
      ctx.drawImage(
        ribbonImg,
        MODEL_META.ribbonRect.x - rpx,
        MODEL_META.ribbonRect.y - rpy,
        MODEL_META.ribbonRect.w,
        MODEL_META.ribbonRect.h,
      );
      ctx.restore();

      // Base head artwork (beret + bangs + face + clean sclera)
      ctx.drawImage(
        headImg,
        MODEL_META.headRect.x,
        MODEL_META.headRect.y,
        MODEL_META.headRect.w,
        MODEL_META.headRect.h,
      );

      // Left & Right Live2D Eyes
      const leftClosed = isWinking ? 0 : blinkPhase;
      const rightClosed = isWinking ? 1 : blinkPhase;
      drawLive2DEye(MODEL_META.eyeLeft, irisLImg, paramEyeX, paramEyeY, leftClosed, false, sec);
      drawLive2DEye(
        MODEL_META.eyeRight,
        irisRImg,
        paramEyeX,
        paramEyeY,
        rightClosed,
        isWinking,
        sec,
      );

      // Expressive cheek blush boost during playing / winking / bends
      const blushBoost =
        (isWinking ? 0.28 : 0) +
        (t.isPlaying ? (t.intensity * 0.16 + (t.hasBend ? 0.18 : 0)) : 0);
      if (blushBoost > 0.03) {
        ctx.fillStyle = `rgba(244, 114, 182, ${clamp(blushBoost, 0, 0.36)})`;
        ctx.beginPath();
        ctx.ellipse(MODEL_META.cheekLeft[0], MODEL_META.cheekLeft[1], 19, 9.5, 0, 0, Math.PI * 2);
        ctx.ellipse(MODEL_META.cheekRight[0], MODEL_META.cheekRight[1], 19, 9.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore(); // end head group
      ctx.restore(); // end body root

      // --- 5. FLOATING ACOUSTIC SPARKLES ---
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
        ctx.save();
        ctx.globalAlpha = alpha * 0.9;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.5 + alpha * 0.6), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [telemetryRef, pointerRef]);

  return (
    <canvas
      ref={canvasRef}
      className="block h-full w-full select-none"
      aria-label="Live2D 角色吉他演奏舞台"
    />
  );
}
