import { FINGER_META } from './musicTheory';
import type {
  ActiveGuitarNote,
  BeatVisualState,
  FingerCode,
} from '../types/guitar';

export interface HandGeometryHelpers {
  fretCenterX: (fret: number) => number;
  stringY: (stringIdxZeroBased: number) => number;
  stringCount: number;
  totalFrets: number;
  boardTop: number;
  boardBottom: number;
  viewBoxHeight: number;
}

interface JointPoint {
  x: number;
  y: number;
}

interface ArticulatedFingerState {
  tipX: number;
  tipY: number;
  pipX: number;
  pipY: number;
  mcpX: number;
  mcpY: number;
  active: number; // 0 = hovering curled, 1 = actively pressing string
  barreMix: number; // 0 = arched press, 1 = flat barré across strings
  barreTopY: number;
  pressBounce: number; // tactile press-down impulse on beat onset
}

export interface RealisticHandAnimator {
  palmX: number;
  palmY: number;
  palmTilt: number;
  wristX: number;
  wristY: number;
  lastBeatId: string;
  fingers: Record<'1' | '2' | '3' | '4' | 'T', ArticulatedFingerState>;
}

/**
 * Create initial state for smooth 60fps spring-interpolated human left hand.
 */
export function createRealisticHandAnimator(geom: HandGeometryHelpers): RealisticHandAnimator {
  const startPalmX = (geom.fretCenterX(2) + geom.fretCenterX(3)) * 0.5;
  const startPalmY = geom.boardBottom + 56;

  const makeFinger = (fret: number, yOff: number): ArticulatedFingerState => {
    const x = geom.fretCenterX(fret);
    return {
      tipX: x,
      tipY: geom.boardBottom - 18 + yOff,
      pipX: x,
      pipY: geom.boardBottom + 10,
      mcpX: x,
      mcpY: startPalmY - 14,
      active: 0,
      barreMix: 0,
      barreTopY: geom.stringY(0),
      pressBounce: 0,
    };
  };

  return {
    palmX: startPalmX,
    palmY: startPalmY,
    palmTilt: -0.06,
    wristX: startPalmX - 18,
    wristY: geom.viewBoxHeight + 18,
    lastBeatId: '',
    fingers: {
      '1': makeFinger(1, 0),
      '2': makeFinger(2, -6),
      '3': makeFinger(3, -4),
      '4': makeFinger(4, 4),
      T: {
        tipX: startPalmX - 24,
        tipY: geom.boardTop + 5,
        pipX: startPalmX - 30,
        pipY: geom.boardTop - 12,
        mcpX: startPalmX - 36,
        mcpY: geom.boardTop - 28,
        active: 0,
        barreMix: 0,
        barreTopY: geom.boardTop,
        pressBounce: 0,
      },
    },
  };
}

/**
 * Parse hex color (#RRGGBB) to RGB tuple for smooth translucent blending with warm porcelain skin tone.
 */
function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  if (!Number.isFinite(n)) return [56, 189, 248];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(r: number, g: number, b: number, a: number): string {
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

/**
 * Compute perpendicular unit normal of vector (dx, dy).
 */
function perpUnit(dx: number, dy: number): JointPoint {
  const len = Math.hypot(dx, dy);
  if (len < 0.001) return { x: 1, y: 0 };
  return { x: -dy / len, y: dx / len };
}

/**
 * Draw a lifelike 3-phalanx human finger (MCP -> PIP -> DIP -> Rounded Tip)
 * with realistic joint swells, phalanx waists, translucent frosted-skin shading,
 * knuckle skin creases, and a delicate curved pearlescent fingernail.
 */
function drawLifelikeFinger(
  ctx: CanvasRenderingContext2D,
  mcp: JointPoint,
  pip: JointPoint,
  tip: JointPoint,
  widths: { base: number; pip: number; dip: number; tip: number },
  accentHex: string,
  active: number,
  opacityMul: number,
  isBarre: boolean,
  isThumb = false,
) {
  const seg1Len = Math.hypot(pip.x - mcp.x, pip.y - mcp.y);
  const seg2Len = Math.hypot(tip.x - pip.x, tip.y - pip.y);
  if (
    !Number.isFinite(seg1Len) ||
    !Number.isFinite(seg2Len) ||
    seg1Len + seg2Len < 6
  ) {
    return;
  }

  const [ar, ag, ab] = hexToRgb(accentHex);

  // Interpolate DIP joint ~64% along PIP -> Tip
  const dip: JointPoint = {
    x: pip.x + (tip.x - pip.x) * 0.62,
    y: pip.y + (tip.y - pip.y) * 0.62,
  };

  // Sample centerline points with organic anatomical width profile:
  // MCP -> proximal waist -> PIP joint swell -> middle waist -> DIP swell -> fingertip
  const pProxMid: JointPoint = {
    x: mcp.x + (pip.x - mcp.x) * 0.5,
    y: mcp.y + (pip.y - mcp.y) * 0.5,
  };
  const pMidWaist: JointPoint = {
    x: pip.x + (dip.x - pip.x) * 0.52,
    y: pip.y + (dip.y - pip.y) * 0.52,
  };

  const spine: Array<{ pt: JointPoint; r: number }> = [
    { pt: mcp, r: widths.base },
    { pt: pProxMid, r: widths.base * 0.89 },
    { pt: pip, r: widths.pip * 1.04 }, // subtle anatomical PIP knuckle bulge
    { pt: pMidWaist, r: widths.dip * 0.93 },
    { pt: dip, r: widths.dip * 1.02 }, // subtle DIP joint contour
    { pt: tip, r: widths.tip },
  ];

  // Build left & right contour edge points perpendicular to local tangent
  const leftPts: JointPoint[] = [];
  const rightPts: JointPoint[] = [];

  for (let i = 0; i < spine.length; i++) {
    const prev = spine[Math.max(0, i - 1)].pt;
    const next = spine[Math.min(spine.length - 1, i + 1)].pt;
    const n = perpUnit(next.x - prev.x, next.y - prev.y);
    const r = spine[i].r;
    leftPts.push({ x: spine[i].pt.x + n.x * r, y: spine[i].pt.y + n.y * r });
    rightPts.push({ x: spine[i].pt.x - n.x * r, y: spine[i].pt.y - n.y * r });
  }

  const tipDirAngle = Math.atan2(tip.y - dip.y, tip.x - dip.x);
  const baseDirAngle = Math.atan2(pip.y - mcp.y, pip.x - mcp.x);

  const traceContour = () => {
    ctx.beginPath();
    ctx.moveTo(leftPts[0].x, leftPts[0].y);

    // Smooth quadratic spline up the left side of the finger
    for (let i = 1; i < leftPts.length - 1; i++) {
      const mx = (leftPts[i].x + leftPts[i + 1].x) * 0.5;
      const my = (leftPts[i].y + leftPts[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(leftPts[i].x, leftPts[i].y, mx, my);
    }
    const lastL = leftPts[leftPts.length - 1];
    ctx.lineTo(lastL.x, lastL.y);

    // Rounded anatomical fingertip cap
    ctx.arc(
      tip.x,
      tip.y,
      widths.tip,
      tipDirAngle + Math.PI / 2,
      tipDirAngle - Math.PI / 2,
      true,
    );

    // Smooth spline back down the right side of the finger
    for (let i = rightPts.length - 2; i >= 1; i--) {
      const mx = (rightPts[i].x + rightPts[i - 1].x) * 0.5;
      const my = (rightPts[i].y + rightPts[i - 1].y) * 0.5;
      ctx.quadraticCurveTo(rightPts[i].x, rightPts[i].y, mx, my);
    }
    ctx.lineTo(rightPts[0].x, rightPts[0].y);

    // Rounded base cap blending into the palm
    ctx.arc(
      mcp.x,
      mcp.y,
      widths.base,
      baseDirAngle - Math.PI / 2,
      baseDirAngle + Math.PI / 2,
      true,
    );
    ctx.closePath();
  };

  ctx.save();

  // 1. Soft cast shadow directly onto fretboard (stronger when hovering/arched, tight when pressing!)
  ctx.save();
  const hoverLift = (1 - active) * 5.5 + 1.8;
  ctx.translate(hoverLift * 0.5, hoverLift);
  traceContour();
  ctx.fillStyle = `rgba(3, 7, 18, ${(0.22 + active * 0.14) * opacityMul})`;
  ctx.filter = 'blur(3px)';
  ctx.fill();
  ctx.restore();

  // 2. Main translucent frosted human skin-glass body gradient
  // Warm porcelain translucent skin tone blending softly into the finger's color-coded fingertip tint
  const bodyGrad = ctx.createLinearGradient(mcp.x, mcp.y, tip.x, tip.y);
  const baseFillA = (0.17 + active * 0.24) * opacityMul;
  const midFillA = (0.24 + active * 0.28) * opacityMul;
  const tipFillA = (0.3 + active * 0.34) * opacityMul;

  // Mix warm natural human skin (248, 218, 200) with finger accent near the fingertip
  const tipR = 248 * (1 - active * 0.58) + ar * (active * 0.58);
  const tipG = 216 * (1 - active * 0.58) + ag * (active * 0.58);
  const tipB = 198 * (1 - active * 0.58) + ab * (active * 0.58);

  bodyGrad.addColorStop(0, rgba(242, 212, 196, baseFillA));
  bodyGrad.addColorStop(0.48, rgba(252, 226, 210, midFillA));
  bodyGrad.addColorStop(0.82, rgba(tipR, tipG, tipB, tipFillA));
  bodyGrad.addColorStop(1, rgba(ar, ag, ab, tipFillA * 1.05));

  traceContour();
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // 3. Cylindrical 3D volume rim-lighting across the finger width (makes it look round & fleshy, not flat!)
  ctx.save();
  traceContour();
  ctx.clip();

  const crossN = perpUnit(tip.x - mcp.x, tip.y - mcp.y);
  const centerPt = pip;
  const cylGrad = ctx.createLinearGradient(
    centerPt.x - crossN.x * widths.pip * 1.2,
    centerPt.y - crossN.y * widths.pip * 1.2,
    centerPt.x + crossN.x * widths.pip * 1.2,
    centerPt.y + crossN.y * widths.pip * 1.2,
  );
  cylGrad.addColorStop(0, `rgba(15, 23, 42, ${0.26 * opacityMul})`);
  cylGrad.addColorStop(0.32, `rgba(255, 245, 238, ${(0.18 + active * 0.14) * opacityMul})`);
  cylGrad.addColorStop(0.55, `rgba(255, 255, 255, ${(0.06 + active * 0.08) * opacityMul})`);
  cylGrad.addColorStop(1, `rgba(15, 23, 42, ${0.24 * opacityMul})`);
  ctx.fillStyle = cylGrad;
  ctx.fillRect(
    Math.min(mcp.x, tip.x) - 40,
    Math.min(mcp.y, tip.y) - 40,
    Math.abs(tip.x - mcp.x) + 80,
    Math.abs(tip.y - mcp.y) + 80,
  );

  // Subtle dorsal specular ridge highlight running down the top of the finger
  ctx.strokeStyle = `rgba(255, 252, 248, ${(0.22 + active * 0.24) * opacityMul})`;
  ctx.lineWidth = Math.max(1.5, widths.tip * 0.34);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(mcp.x - crossN.x * 2, mcp.y - crossN.y * 2);
  ctx.quadraticCurveTo(pip.x - crossN.x * 2.2, pip.y - crossN.y * 2.2, dip.x - crossN.x * 1.5, dip.y - crossN.y * 1.5);
  ctx.stroke();

  // Subtle anatomical knuckle skin creases at PIP & DIP joints (curved double lines)
  const drawJointCrease = (joint: JointPoint, dirPt: JointPoint, halfW: number, strength: number) => {
    const jAng = Math.atan2(dirPt.y - joint.y, dirPt.x - joint.x);
    ctx.save();
    ctx.translate(joint.x, joint.y);
    ctx.rotate(jAng);
    ctx.strokeStyle = `rgba(255, 238, 226, ${strength * opacityMul})`;
    ctx.lineWidth = 1.05;
    for (const off of [-2.0, 1.8]) {
      ctx.beginPath();
      ctx.moveTo(off, -halfW * 0.62);
      ctx.quadraticCurveTo(off + 1.6, 0, off, halfW * 0.62);
      ctx.stroke();
    }
    ctx.restore();
  };

  drawJointCrease(pip, tip, widths.pip, 0.24 + active * 0.2);
  drawJointCrease(dip, tip, widths.dip, 0.2 + active * 0.16);

  // Delicate curved translucent fingernail plate near the distal fingertip!
  ctx.save();
  ctx.translate(tip.x, tip.y);
  ctx.rotate(tipDirAngle);
  const nailLen = isThumb ? widths.tip * 0.95 : widths.tip * (isBarre ? 0.9 : 0.78);
  const nailW = widths.tip * 0.66;
  const nailOffsetX = isBarre ? -nailLen * 0.35 : -nailLen * 0.42;

  const nailGrad = ctx.createLinearGradient(nailOffsetX - nailLen * 0.5, 0, nailOffsetX + nailLen * 0.6, 0);
  nailGrad.addColorStop(0, `rgba(255, 240, 232, ${(0.22 + active * 0.22) * opacityMul})`);
  nailGrad.addColorStop(0.65, `rgba(255, 250, 248, ${(0.36 + active * 0.26) * opacityMul})`);
  nailGrad.addColorStop(1, `rgba(255, 255, 255, ${(0.52 + active * 0.28) * opacityMul})`);

  ctx.fillStyle = nailGrad;
  ctx.strokeStyle = `rgba(255, 255, 255, ${(0.34 + active * 0.28) * opacityMul})`;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.roundRect(nailOffsetX - nailLen * 0.45, -nailW, nailLen * 1.05, nailW * 2, [
    nailW * 0.55,
    nailW * 0.95,
    nailW * 0.95,
    nailW * 0.55,
  ]);
  ctx.fill();
  ctx.stroke();

  // Tiny pale lunula crescent at base of nail
  ctx.fillStyle = `rgba(255, 255, 255, ${(0.28 + active * 0.2) * opacityMul})`;
  ctx.beginPath();
  ctx.arc(nailOffsetX - nailLen * 0.28, 0, nailW * 0.48, -Math.PI / 2, Math.PI / 2);
  ctx.fill();
  ctx.restore();

  ctx.restore(); // end clip

  // 4. Crisp luminous rim outline (soft warm porcelain when resting, vibrant finger-coded rim when pressing!)
  traceContour();
  const rimR = 236 * (1 - active * 0.85) + ar * (active * 0.85);
  const rimG = 216 * (1 - active * 0.85) + ag * (active * 0.85);
  const rimB = 204 * (1 - active * 0.85) + ab * (active * 0.85);
  ctx.strokeStyle = rgba(rimR, rimG, rimB, (0.28 + active * 0.62) * opacityMul);
  ctx.lineWidth = isActiveThreshold(active) ? 1.85 : 1.15;
  if (active > 0.35) {
    ctx.shadowColor = accentHex;
    ctx.shadowBlur = 10 * active;
  }
  ctx.stroke();
  ctx.shadowBlur = 0;

  // 5. Tactile fingertip contact aura directly under the string when pressed
  if (active > 0.25) {
    const halo = ctx.createRadialGradient(tip.x, tip.y, 1.5, tip.x, tip.y, 20);
    halo.addColorStop(0, rgba(ar, ag, ab, 0.48 * active * opacityMul));
    halo.addColorStop(0.55, rgba(ar, ag, ab, 0.16 * active * opacityMul));
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 20, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function isActiveThreshold(active: number): boolean {
  return active > 0.35;
}

/**
 * Draw realistic anatomical translucent palm, wrist taper, extensor tendons, and interdigital webbing.
 */
function drawLifelikePalmAndWebbing(
  ctx: CanvasRenderingContext2D,
  anim: RealisticHandAnimator,
  knuckles: Record<'1' | '2' | '3' | '4', JointPoint>,
  opacityMul: number,
  viewBoxHeight: number,
) {
  const k1 = knuckles['1'];
  const k2 = knuckles['2'];
  const k3 = knuckles['3'];
  const k4 = knuckles['4'];

  const wx = anim.wristX;
  const wy = viewBoxHeight + 16;

  ctx.save();

  // Soft cast shadow under palm edge
  ctx.save();
  ctx.translate(2, 4);
  ctx.fillStyle = `rgba(2, 6, 23, ${0.28 * opacityMul})`;
  ctx.filter = 'blur(5px)';
  ctx.beginPath();
  ctx.moveTo(k1.x - 14, k1.y + 4);
  ctx.quadraticCurveTo((k1.x + k2.x) * 0.5, k2.y - 6, k2.x, k2.y - 2);
  ctx.quadraticCurveTo((k2.x + k3.x) * 0.5, k2.y - 4, k3.x, k3.y);
  ctx.quadraticCurveTo((k3.x + k4.x) * 0.5, k3.y + 2, k4.x + 12, k4.y + 8);
  ctx.quadraticCurveTo(k4.x + 22, anim.palmY + 26, wx + 36, wy);
  ctx.lineTo(wx - 44, wy);
  ctx.quadraticCurveTo(k1.x - 28, anim.palmY + 18, k1.x - 14, k1.y + 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Main translucent porcelain-skin palm & tapered wrist silhouette
  const palmGrad = ctx.createRadialGradient(
    anim.palmX - 4,
    anim.palmY - 6,
    8,
    anim.palmX,
    anim.palmY + 14,
    86,
  );
  palmGrad.addColorStop(0, `rgba(250, 224, 208, ${0.26 * opacityMul})`);
  palmGrad.addColorStop(0.55, `rgba(232, 202, 188, ${0.18 * opacityMul})`);
  palmGrad.addColorStop(1, `rgba(148, 163, 184, ${0.06 * opacityMul})`);

  const tracePalm = () => {
    ctx.beginPath();
    // Outer thumb-side metacarpal edge -> Index MCP
    ctx.moveTo(wx - 42, wy);
    ctx.bezierCurveTo(
      k1.x - 32,
      anim.palmY + 24,
      k1.x - 24,
      k1.y + 18,
      k1.x - 11,
      k1.y + 2,
    );
    // Natural scalloped knuckle bridge across Index -> Middle -> Ring -> Pinky (interdigital webbing)
    ctx.quadraticCurveTo((k1.x + k2.x) * 0.5, Math.max(k1.y, k2.y) + 4, k2.x, k2.y - 2);
    ctx.quadraticCurveTo((k2.x + k3.x) * 0.5, Math.max(k2.y, k3.y) + 4, k3.x, k3.y);
    ctx.quadraticCurveTo((k3.x + k4.x) * 0.5, Math.max(k3.y, k4.y) + 5, k4.x + 10, k4.y + 5);
    // Hypothenar (pinky-side) soft palm curve down into wrist
    ctx.bezierCurveTo(
      k4.x + 22,
      anim.palmY + 16,
      wx + 44,
      anim.palmY + 34,
      wx + 34,
      wy,
    );
    ctx.closePath();
  };

  tracePalm();
  ctx.fillStyle = palmGrad;
  ctx.fill();

  // Subtle dorsal extensor tendons radiating from wrist toward the 4 MCP knuckles
  ctx.save();
  tracePalm();
  ctx.clip();

  for (const k of [k1, k2, k3, k4]) {
    const tGrad = ctx.createLinearGradient(wx, anim.palmY + 36, k.x, k.y);
    tGrad.addColorStop(0, 'rgba(255, 245, 238, 0)');
    tGrad.addColorStop(0.55, `rgba(255, 242, 232, ${0.18 * opacityMul})`);
    tGrad.addColorStop(1, `rgba(255, 250, 246, ${0.26 * opacityMul})`);
    ctx.strokeStyle = tGrad;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(wx + (k.x - anim.palmX) * 0.32, anim.palmY + 40);
    ctx.quadraticCurveTo(
      (wx + k.x) * 0.5,
      anim.palmY + 10,
      k.x,
      k.y + 3,
    );
    ctx.stroke();

    // Subtle glowing MCP knuckle dome highlight
    const dome = ctx.createRadialGradient(k.x, k.y + 3, 1, k.x, k.y + 3, 9);
    dome.addColorStop(0, `rgba(255, 248, 242, ${0.28 * opacityMul})`);
    dome.addColorStop(1, 'rgba(255, 248, 242, 0)');
    ctx.fillStyle = dome;
    ctx.beginPath();
    ctx.arc(k.x, k.y + 3, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Delicate translucent palm rim stroke
  tracePalm();
  ctx.strokeStyle = `rgba(244, 218, 204, ${0.34 * opacityMul})`;
  ctx.lineWidth = 1.35;
  ctx.stroke();

  ctx.restore();
}

/**
 * Update physics & render the lifelike 60fps translucent human left hand over the guitar fretboard.
 */
export function renderRealisticTranslucentHand(
  ctx: CanvasRenderingContext2D,
  anim: RealisticHandAnimator,
  beatState: BeatVisualState,
  geom: HandGeometryHelpers,
  dt: number,
  sec: number,
  opacityMul: number,
): void {
  const anchor = Math.max(1, Math.min(19, beatState.handPositionFret || 1));
  const frettedNotes = beatState.notes.filter((n) => n.fret > 0);

  const notesByFinger = new Map<FingerCode, ActiveGuitarNote[]>();
  for (const n of frettedNotes) {
    const list = notesByFinger.get(n.finger) ?? [];
    list.push(n);
    notesByFinger.set(n.finger, list);
  }

  const primaryBarre = beatState.barres[0] ?? null;

  // Trigger subtle tactile press impulse whenever beat changes
  if (beatState.beatId !== anim.lastBeatId) {
    anim.lastBeatId = beatState.beatId;
    for (const code of ['1', '2', '3', '4', 'T'] as const) {
      if (notesByFinger.has(code) || (code === '1' && primaryBarre)) {
        anim.fingers[code].pressBounce = 1;
      }
    }
  }

  // Compute natural slanted human palm center under the active 4-fret window
  const leftFretX = geom.fretCenterX(anchor);
  const rightFretX = geom.fretCenterX(Math.min(geom.totalFrets, anchor + 3));
  const windowSpan = Math.max(82, rightFretX - leftFretX);

  const activeAvgX =
    frettedNotes.length > 0
      ? frettedNotes.reduce((s, n) => s + geom.fretCenterX(n.fret), 0) / frettedNotes.length
      : (leftFretX + rightFretX) * 0.5;

  const targetPalmX = (leftFretX + rightFretX) * 0.5 + (activeAvgX - (leftFretX + rightFretX) * 0.5) * 0.3;

  // Lift palm organically when fingers reach upper treble strings (1st/2nd string) or barré
  const highestActiveStr =
    frettedNotes.length > 0
      ? Math.min(...frettedNotes.map((n) => n.stringNumber))
      : geom.stringCount;
  const reachLift = (geom.stringCount - highestActiveStr) * 4.2 + (primaryBarre ? 6 : 0);
  const targetPalmY = geom.boardBottom + 56 - reachLift;

  // Subtle wrist angle leaning naturally from lower-left (player's left forearm)
  const targetWristX = targetPalmX - 16 - (anchor / 22) * 14;
  const targetPalmTilt = primaryBarre ? -0.02 : -0.08 + ((highestActiveStr - 1) / 5) * 0.05;

  const lerpPalm = Math.min(1, dt * 11);
  const lerpFinger = Math.min(1, dt * 16);

  if (!Number.isFinite(anim.palmX)) anim.palmX = targetPalmX;
  if (!Number.isFinite(anim.palmY)) anim.palmY = targetPalmY;

  anim.palmX += (targetPalmX - anim.palmX) * lerpPalm;
  anim.palmY += (targetPalmY - anim.palmY) * lerpPalm;
  anim.wristX += (targetWristX - anim.wristX) * lerpPalm;
  anim.palmTilt += (targetPalmTilt - anim.palmTilt) * lerpPalm;

  // Organic vibrato roll & string bend upward push
  const vibDx = beatState.hasVibrato ? Math.sin(sec * 30) * 3.0 : 0;
  const bendDy = beatState.hasBend ? -6.0 : 0;

  // Anatomically slanted MCP knuckle positions (Index highest-left -> Pinky drops lower-right!)
  const spreadScale = Math.max(0.76, Math.min(1.18, windowSpan / 128));
  const cosT = Math.cos(anim.palmTilt);
  const sinT = Math.sin(anim.palmTilt);

  const rotateKnuckle = (localX: number, localY: number): JointPoint => ({
    x: anim.palmX + (localX * cosT - localY * sinT),
    y: anim.palmY + (localX * sinT + localY * cosT),
  });

  const knuckles: Record<'1' | '2' | '3' | '4', JointPoint> = {
    '1': rotateKnuckle(-40 * spreadScale, -18),
    '2': rotateKnuckle(-13 * spreadScale, -22),
    '3': rotateKnuckle(14 * spreadScale, -18),
    '4': rotateKnuckle(38 * spreadScale, -9),
  };

  // --- 1. ANATOMICAL THUMB (T) peaking naturally over the top edge of the neck ---
  {
    const tState = anim.fingers.T;
    const tNotes = notesByFinger.get('T') ?? [];
    const hasThumb = tNotes.length > 0;
    const tNote = tNotes[0];

    tState.pressBounce = Math.max(0, tState.pressBounce - dt * 5);

    const tTargetX = hasThumb
      ? geom.fretCenterX(tNote.fret) + vibDx
      : anim.palmX - 24 * spreadScale;
    const tTargetY = hasThumb
      ? geom.stringY(tNote.stringNumber - 1) + bendDy + tState.pressBounce * 2
      : geom.boardTop + 5 + Math.sin(sec * 1.6) * 0.9;

    const tMcpX = tTargetX - 10;
    const tMcpY = geom.boardTop - 32;
    const tPipX = (tMcpX + tTargetX) * 0.5 - 3;
    const tPipY = (tMcpY + tTargetY) * 0.5;

    tState.tipX += (tTargetX - tState.tipX) * lerpFinger;
    tState.tipY += (tTargetY - tState.tipY) * lerpFinger;
    tState.pipX += (tPipX - tState.pipX) * lerpFinger;
    tState.pipY += (tPipY - tState.pipY) * lerpFinger;
    tState.mcpX += (tMcpX - tState.mcpX) * lerpPalm;
    tState.mcpY += (tMcpY - tState.mcpY) * lerpPalm;
    tState.active += ((hasThumb ? 1 : 0) - tState.active) * lerpFinger;

    drawLifelikeFinger(
      ctx,
      { x: tState.mcpX, y: tState.mcpY },
      { x: tState.pipX, y: tState.pipY },
      { x: tState.tipX, y: tState.tipY },
      { base: 14.5, pip: 13.0, dip: 11.8, tip: 10.6 },
      FINGER_META.T.color,
      tState.active,
      opacityMul,
      false,
      true,
    );
  }

  // --- 2. TRANSLUCENT PALM, WRIST & INTERDIGITAL WEBBING ---
  drawLifelikePalmAndWebbing(ctx, anim, knuckles, opacityMul, geom.viewBoxHeight);

  // --- 3. ARTICULATED 3-PHALANX FINGERS (Pinky 4 -> Ring 3 -> Middle 2 -> Index 1) ---
  const fingerSpecs: Record<
    '1' | '2' | '3' | '4',
    {
      restFretOffset: number;
      restCurlY: number;
      naturalBowX: number;
      widths: { base: number; pip: number; dip: number; tip: number };
    }
  > = {
    '1': {
      restFretOffset: 0,
      restCurlY: -22,
      naturalBowX: -5.5,
      widths: { base: 11.6, pip: 10.2, dip: 9.2, tip: 8.6 },
    },
    '2': {
      restFretOffset: 1,
      restCurlY: -28,
      naturalBowX: -1.5,
      widths: { base: 11.8, pip: 10.4, dip: 9.4, tip: 8.8 },
    },
    '3': {
      restFretOffset: 2,
      restCurlY: -24,
      naturalBowX: 2.8,
      widths: { base: 11.1, pip: 9.7, dip: 8.8, tip: 8.3 },
    },
    '4': {
      restFretOffset: 3,
      restCurlY: -14,
      naturalBowX: 6.5,
      widths: { base: 9.6, pip: 8.4, dip: 7.7, tip: 7.2 },
    },
  };

  const drawOrder: Array<'4' | '3' | '2' | '1'> = ['4', '3', '2', '1'];

  for (const code of drawOrder) {
    const spec = fingerSpecs[code];
    const fState = anim.fingers[code];
    const fNotes = notesByFinger.get(code) ?? [];
    const isBarreFinger = code === '1' && primaryBarre !== null;
    const isActive = fNotes.length > 0 || isBarreFinger;

    fState.pressBounce = Math.max(0, fState.pressBounce - dt * 5.2);

    const mcp = knuckles[code];
    let targetTipX: number;
    let targetTipY: number;

    if (isBarreFinger && primaryBarre) {
      targetTipX = geom.fretCenterX(primaryBarre.fret) + vibDx;
      // Tip extends slightly past the highest barred string so the index finger visibly bars cleanly
      targetTipY =
        geom.stringY(Math.max(0, primaryBarre.fromString - 1)) - 4 + bendDy;
      fState.barreMix += (1 - fState.barreMix) * lerpFinger;
      fState.barreTopY += (targetTipY - fState.barreTopY) * lerpFinger;
    } else if (fNotes.length > 0) {
      const topNote = fNotes.reduce((best, cur) =>
        cur.stringNumber < best.stringNumber ? cur : best,
      );
      targetTipX = geom.fretCenterX(topNote.fret) + vibDx;
      targetTipY =
        geom.stringY(Math.max(0, topNote.stringNumber - 1)) +
        bendDy +
        fState.pressBounce * 2.2;
      fState.barreMix += (0 - fState.barreMix) * lerpFinger;
    } else {
      // Relaxed natural curled resting posture hovering above home fret
      const homeFret = Math.min(geom.totalFrets, anchor + spec.restFretOffset);
      targetTipX =
        mcp.x * 0.35 + geom.fretCenterX(homeFret) * 0.65 + spec.naturalBowX * 0.4;
      targetTipY =
        geom.boardBottom + spec.restCurlY + Math.sin(sec * 2.1 + Number(code) * 0.9) * 1.6;
      fState.barreMix += (0 - fState.barreMix) * lerpFinger;
    }

    // Compute natural PIP middle-joint bend:
    // - When flat barré: PIP aligns almost straight along the fret line!
    // - When arched pressing a string: PIP bows naturally outward (anatomical curve) and rises in a slight 3D arch!
    const archCurve = 1 - fState.barreMix;
    const targetPipX =
      mcp.x +
      (targetTipX - mcp.x) * (isBarreFinger ? 0.52 : 0.48) +
      spec.naturalBowX * archCurve * (isActive ? 1.15 : 0.75);
    const targetPipY =
      mcp.y +
      (targetTipY - mcp.y) * (isBarreFinger ? 0.5 : 0.56) +
      (isActive ? -4 * archCurve : 6);

    fState.mcpX += (mcp.x - fState.mcpX) * lerpPalm;
    fState.mcpY += (mcp.y - fState.mcpY) * lerpPalm;
    fState.pipX += (targetPipX - fState.pipX) * lerpFinger;
    fState.pipY += (targetPipY - fState.pipY) * lerpFinger;
    fState.tipX += (targetTipX - fState.tipX) * lerpFinger;
    fState.tipY += (targetTipY - fState.tipY) * lerpFinger;
    fState.active += ((isActive ? 1 : 0) - fState.active) * lerpFinger;

    const widths =
      fState.barreMix > 0.25
        ? {
            base: spec.widths.base * 1.08,
            pip: spec.widths.pip * 1.06,
            dip: spec.widths.dip * 1.04,
            tip: spec.widths.tip * 1.02,
          }
        : spec.widths;

    drawLifelikeFinger(
      ctx,
      { x: fState.mcpX, y: fState.mcpY },
      { x: fState.pipX, y: fState.pipY },
      { x: fState.tipX, y: fState.tipY },
      widths,
      FINGER_META[code].color,
      fState.active,
      opacityMul,
      fState.barreMix > 0.35,
      false,
    );
  }
}
