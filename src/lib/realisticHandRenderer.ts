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
  liftArc: number; // 0..1 natural lift-off during string/fret transitions (0 during slides)
  pressBounce: number;
  lastTargetKey: string;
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
 * True anatomical finger proportions (viewBox units) so fingers NEVER stretch like rubber
 * or collapse into tiny stubs!
 * Ratio matches real human hand: Index 0.91 : Middle 1.00 : Ring 0.94 : Pinky 0.76
 */
const ANATOMICAL_FINGER_SPECS: Record<
  '1' | '2' | '3' | '4',
  {
    maxLen: number;
    minCurledLen: number;
    restLen: number;
    restFretOffset: number;
    knuckleLocalX: number;
    knuckleLocalY: number;
    naturalBowX: number;
    widths: { base: number; pip: number; dip: number; tip: number };
  }
> = {
  '1': {
    maxLen: 124,
    minCurledLen: 64,
    restLen: 74,
    restFretOffset: 0,
    knuckleLocalX: -39,
    knuckleLocalY: -18,
    naturalBowX: -5,
    widths: { base: 11.4, pip: 10.0, dip: 9.0, tip: 8.4 },
  },
  '2': {
    maxLen: 136,
    minCurledLen: 70,
    restLen: 82,
    restFretOffset: 1,
    knuckleLocalX: -13,
    knuckleLocalY: -22,
    naturalBowX: -1.5,
    widths: { base: 11.6, pip: 10.2, dip: 9.2, tip: 8.6 },
  },
  '3': {
    maxLen: 128,
    minCurledLen: 66,
    restLen: 77,
    restFretOffset: 2,
    knuckleLocalX: 14,
    knuckleLocalY: -18,
    naturalBowX: 2.5,
    widths: { base: 10.9, pip: 9.5, dip: 8.6, tip: 8.1 },
  },
  '4': {
    maxLen: 104,
    minCurledLen: 54,
    restLen: 62,
    restFretOffset: 3,
    knuckleLocalX: 37,
    knuckleLocalY: -9,
    naturalBowX: 5.5,
    widths: { base: 9.4, pip: 8.2, dip: 7.5, tip: 7.0 },
  },
};

export function createRealisticHandAnimator(geom: HandGeometryHelpers): RealisticHandAnimator {
  const startPalmX = (geom.fretCenterX(2) + geom.fretCenterX(3)) * 0.5;
  const startPalmY = geom.boardBottom + 44;

  const makeFinger = (code: '1' | '2' | '3' | '4'): ArticulatedFingerState => {
    const spec = ANATOMICAL_FINGER_SPECS[code];
    const x = geom.fretCenterX(1 + spec.restFretOffset);
    const mcpY = startPalmY + spec.knuckleLocalY;
    return {
      tipX: x,
      tipY: mcpY - spec.restLen,
      pipX: x,
      pipY: mcpY - spec.restLen * 0.52,
      mcpX: startPalmX + spec.knuckleLocalX,
      mcpY,
      active: 0,
      barreMix: 0,
      liftArc: 0,
      pressBounce: 0,
      lastTargetKey: '',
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
      '1': makeFinger('1'),
      '2': makeFinger('2'),
      '3': makeFinger('3'),
      '4': makeFinger('4'),
      T: {
        tipX: startPalmX - 24,
        tipY: geom.boardTop + 5,
        pipX: startPalmX - 30,
        pipY: geom.boardTop - 12,
        mcpX: startPalmX - 36,
        mcpY: geom.boardTop - 30,
        active: 0,
        barreMix: 0,
        liftArc: 0,
        pressBounce: 0,
        lastTargetKey: '',
      },
    },
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  if (!Number.isFinite(n)) return [56, 189, 248];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(r: number, g: number, b: number, a: number): string {
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

function perpUnit(dx: number, dy: number): JointPoint {
  const len = Math.hypot(dx, dy);
  if (len < 0.001) return { x: 1, y: 0 };
  return { x: -dy / len, y: dx / len };
}

/**
 * Draw a lifelike 3-phalanx human finger with true 3D arch foreshortening:
 * - Fixed anatomical length proportions (foreshortening increases PIP joint arch + cast shadow, never rubber-stretches!)
 * - Zero ctx.filter blur / zero shadowBlur for locked 60fps performance
 */
function drawLifelikeFinger(
  ctx: CanvasRenderingContext2D,
  mcp: JointPoint,
  pip: JointPoint,
  tip: JointPoint,
  widths: { base: number; pip: number; dip: number; tip: number },
  accentHex: string,
  active: number,
  curlRatio: number, // 0 = fully straight/extended, 1 = tightly arched/curled toward viewer
  liftArc: number, // 0..1 natural lift during finger transition
  opacityMul: number,
  isBarre: boolean,
  isThumb = false,
) {
  const seg1Len = Math.hypot(pip.x - mcp.x, pip.y - mcp.y);
  const seg2Len = Math.hypot(tip.x - pip.x, tip.y - pip.y);
  if (!Number.isFinite(seg1Len) || !Number.isFinite(seg2Len) || seg1Len + seg2Len < 8) {
    return;
  }

  const [ar, ag, ab] = hexToRgb(accentHex);

  const dip: JointPoint = {
    x: pip.x + (tip.x - pip.x) * 0.62,
    y: pip.y + (tip.y - pip.y) * 0.62,
  };

  const pProxMid: JointPoint = {
    x: mcp.x + (pip.x - mcp.x) * 0.5,
    y: mcp.y + (pip.y - mcp.y) * 0.5,
  };
  const pMidWaist: JointPoint = {
    x: pip.x + (dip.x - pip.x) * 0.52,
    y: pip.y + (dip.y - pip.y) * 0.52,
  };

  // Subtle 3D perspective scale on PIP joint when the finger arches up toward the viewer
  const archBulge = 1 + curlRatio * 0.1;

  const spine: Array<{ pt: JointPoint; r: number }> = [
    { pt: mcp, r: widths.base },
    { pt: pProxMid, r: widths.base * 0.89 },
    { pt: pip, r: widths.pip * 1.04 * archBulge },
    { pt: pMidWaist, r: widths.dip * 0.94 },
    { pt: dip, r: widths.dip * 1.02 },
    { pt: tip, r: widths.tip },
  ];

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
    for (let i = 1; i < leftPts.length - 1; i++) {
      const mx = (leftPts[i].x + leftPts[i + 1].x) * 0.5;
      const my = (leftPts[i].y + leftPts[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(leftPts[i].x, leftPts[i].y, mx, my);
    }
    const lastL = leftPts[leftPts.length - 1];
    ctx.lineTo(lastL.x, lastL.y);

    ctx.arc(
      tip.x,
      tip.y,
      widths.tip,
      tipDirAngle + Math.PI / 2,
      tipDirAngle - Math.PI / 2,
      true,
    );

    for (let i = rightPts.length - 2; i >= 1; i--) {
      const mx = (rightPts[i].x + rightPts[i - 1].x) * 0.5;
      const my = (rightPts[i].y + rightPts[i - 1].y) * 0.5;
      ctx.quadraticCurveTo(rightPts[i].x, rightPts[i].y, mx, my);
    }
    ctx.lineTo(rightPts[0].x, rightPts[0].y);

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

  // 1. Lightweight cast shadow reflecting 3D arch height & transition lift (zero ctx.filter!)
  ctx.save();
  const shadowOffset = (1 - active) * 4.5 + curlRatio * 3.0 + liftArc * 5.5 + 1.5;
  ctx.translate(shadowOffset * 0.5, shadowOffset);
  traceContour();
  ctx.fillStyle = `rgba(3, 7, 18, ${(0.16 + active * 0.1 - liftArc * 0.05) * opacityMul})`;
  ctx.fill();
  ctx.restore();

  // 2. Translucent frosted porcelain skin-glass body fill
  const bodyGrad = ctx.createLinearGradient(mcp.x, mcp.y, tip.x, tip.y);
  const baseFillA = (0.17 + active * 0.23) * opacityMul;
  const midFillA = (0.24 + active * 0.27) * opacityMul;
  const tipFillA = (0.3 + active * 0.34) * opacityMul;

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

  // 3. Cylindrical 3D volume shading + arch knuckle highlight + skin creases + pearlescent fingernail
  ctx.save();
  traceContour();
  ctx.clip();

  const crossN = perpUnit(tip.x - mcp.x, tip.y - mcp.y);
  const cylGrad = ctx.createLinearGradient(
    pip.x - crossN.x * widths.pip * 1.25,
    pip.y - crossN.y * widths.pip * 1.25,
    pip.x + crossN.x * widths.pip * 1.25,
    pip.y + crossN.y * widths.pip * 1.25,
  );
  cylGrad.addColorStop(0, `rgba(15, 23, 42, ${0.25 * opacityMul})`);
  cylGrad.addColorStop(0.32, `rgba(255, 245, 238, ${(0.18 + active * 0.14) * opacityMul})`);
  cylGrad.addColorStop(0.55, `rgba(255, 255, 255, ${(0.06 + active * 0.08) * opacityMul})`);
  cylGrad.addColorStop(1, `rgba(15, 23, 42, ${0.23 * opacityMul})`);
  ctx.fillStyle = cylGrad;
  ctx.fillRect(
    Math.min(mcp.x, tip.x) - 40,
    Math.min(mcp.y, tip.y) - 40,
    Math.abs(tip.x - mcp.x) + 80,
    Math.abs(tip.y - mcp.y) + 80,
  );

  // Specular ridge along the arched back of the finger (brighter at PIP crest when curled!)
  ctx.strokeStyle = `rgba(255, 252, 248, ${(0.22 + active * 0.22 + curlRatio * 0.1) * opacityMul})`;
  ctx.lineWidth = Math.max(1.5, widths.tip * 0.34);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(mcp.x - crossN.x * 2, mcp.y - crossN.y * 2);
  ctx.quadraticCurveTo(
    pip.x - crossN.x * 2.2,
    pip.y - crossN.y * 2.2,
    dip.x - crossN.x * 1.5,
    dip.y - crossN.y * 1.5,
  );
  ctx.stroke();

  // Joint skin creases at PIP & DIP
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

  drawJointCrease(pip, tip, widths.pip, 0.24 + active * 0.18 + curlRatio * 0.1);
  drawJointCrease(dip, tip, widths.dip, 0.2 + active * 0.15);

  // Curved pearlescent translucent fingernail (foreshortens cleanly with curlRatio)
  ctx.save();
  ctx.translate(tip.x, tip.y);
  ctx.rotate(tipDirAngle);
  const nailLen = isThumb
    ? widths.tip * 0.95
    : widths.tip * (isBarre ? 0.9 : 0.78 - curlRatio * 0.14);
  const nailW = widths.tip * 0.65;
  const nailOffsetX = isBarre ? -nailLen * 0.34 : -nailLen * 0.44;

  const nailGrad = ctx.createLinearGradient(
    nailOffsetX - nailLen * 0.5,
    0,
    nailOffsetX + nailLen * 0.6,
    0,
  );
  nailGrad.addColorStop(0, `rgba(255, 240, 232, ${(0.22 + active * 0.2) * opacityMul})`);
  nailGrad.addColorStop(0.65, `rgba(255, 250, 248, ${(0.36 + active * 0.24) * opacityMul})`);
  nailGrad.addColorStop(1, `rgba(255, 255, 255, ${(0.5 + active * 0.26) * opacityMul})`);

  ctx.fillStyle = nailGrad;
  ctx.strokeStyle = `rgba(255, 255, 255, ${(0.34 + active * 0.26) * opacityMul})`;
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

  ctx.fillStyle = `rgba(255, 255, 255, ${(0.28 + active * 0.2) * opacityMul})`;
  ctx.beginPath();
  ctx.arc(nailOffsetX - nailLen * 0.28, 0, nailW * 0.46, -Math.PI / 2, Math.PI / 2);
  ctx.fill();
  ctx.restore();

  ctx.restore(); // end clip

  // 4. Fast double-stroke luminous rim (zero shadowBlur!)
  traceContour();
  const rimR = 236 * (1 - active * 0.85) + ar * (active * 0.85);
  const rimG = 216 * (1 - active * 0.85) + ag * (active * 0.85);
  const rimB = 204 * (1 - active * 0.85) + ab * (active * 0.85);
  if (active > 0.35) {
    ctx.strokeStyle = rgba(ar, ag, ab, 0.24 * active * opacityMul);
    ctx.lineWidth = 4.4;
    ctx.stroke();
  }
  ctx.strokeStyle = rgba(rimR, rimG, rimB, (0.28 + active * 0.62) * opacityMul);
  ctx.lineWidth = active > 0.35 ? 1.85 : 1.15;
  ctx.stroke();

  // 5. Tactile fingertip contact aura directly under the pressed string
  if (active > 0.25 && liftArc < 0.45) {
    const contactGain = active * (1 - liftArc * 0.8);
    const halo = ctx.createRadialGradient(tip.x, tip.y, 1.5, tip.x, tip.y, 19);
    halo.addColorStop(0, rgba(ar, ag, ab, 0.46 * contactGain * opacityMul));
    halo.addColorStop(0.55, rgba(ar, ag, ab, 0.15 * contactGain * opacityMul));
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 19, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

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
  const wy = Math.max(viewBoxHeight + 16, anim.palmY + 62);

  ctx.save();

  // Lightweight cast shadow under palm edge
  ctx.save();
  ctx.translate(2.5, 4.5);
  ctx.fillStyle = `rgba(2, 6, 23, ${0.18 * opacityMul})`;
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

  const palmGrad = ctx.createRadialGradient(
    anim.palmX - 4,
    anim.palmY - 6,
    8,
    anim.palmX,
    anim.palmY + 14,
    86,
  );
  palmGrad.addColorStop(0, `rgba(250, 224, 208, ${0.24 * opacityMul})`);
  palmGrad.addColorStop(0.55, `rgba(232, 202, 188, ${0.16 * opacityMul})`);
  palmGrad.addColorStop(1, `rgba(148, 163, 184, ${0.05 * opacityMul})`);

  const tracePalm = () => {
    ctx.beginPath();
    ctx.moveTo(wx - 42, wy);
    ctx.bezierCurveTo(
      k1.x - 32,
      anim.palmY + 24,
      k1.x - 24,
      k1.y + 18,
      k1.x - 11,
      k1.y + 2,
    );
    ctx.quadraticCurveTo((k1.x + k2.x) * 0.5, Math.max(k1.y, k2.y) + 4, k2.x, k2.y - 2);
    ctx.quadraticCurveTo((k2.x + k3.x) * 0.5, Math.max(k2.y, k3.y) + 4, k3.x, k3.y);
    ctx.quadraticCurveTo((k3.x + k4.x) * 0.5, Math.max(k3.y, k4.y) + 5, k4.x + 10, k4.y + 5);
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
    ctx.quadraticCurveTo((wx + k.x) * 0.5, anim.palmY + 10, k.x, k.y + 3);
    ctx.stroke();

    const dome = ctx.createRadialGradient(k.x, k.y + 3, 1, k.x, k.y + 3, 9);
    dome.addColorStop(0, `rgba(255, 248, 242, ${0.26 * opacityMul})`);
    dome.addColorStop(1, 'rgba(255, 248, 242, 0)');
    ctx.fillStyle = dome;
    ctx.beginPath();
    ctx.arc(k.x, k.y + 3, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  tracePalm();
  ctx.strokeStyle = `rgba(244, 218, 204, ${0.32 * opacityMul})`;
  ctx.lineWidth = 1.35;
  ctx.stroke();

  ctx.restore();
}

/**
 * Update physics & render the lifelike 60fps translucent human left hand with strict
 * anatomical bone-length constraints, dynamic palm tracking, and human lift/slide transitions.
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

  // --- 1. SOLVE ANATOMICAL TARGET PALM (X, Y, TILT) TO SATISFY FIXED FINGER BONE LENGTHS! ---
  const leftFretX = geom.fretCenterX(anchor);
  const rightFretX = geom.fretCenterX(Math.min(geom.totalFrets, anchor + 3));
  const windowSpan = Math.max(76, rightFretX - leftFretX);
  // Real human knuckle spacing is nearly fixed (only slight splay between frets ~1.0x)
  const spreadScale = Math.max(0.84, Math.min(1.12, windowSpan / 128));

  // Collect exact active finger targets to constrain palm position & tilt
  const activeFingerTargets: Array<{
    code: '1' | '2' | '3' | '4';
    tx: number;
    ty: number;
    maxLen: number;
    minLen: number;
    knuckleLocalX: number;
    knuckleLocalY: number;
  }> = [];

  for (const code of ['1', '2', '3', '4'] as const) {
    const spec = ANATOMICAL_FINGER_SPECS[code];
    const fNotes = notesByFinger.get(code) ?? [];
    if (code === '1' && primaryBarre) {
      const tx = geom.fretCenterX(primaryBarre.fret);
      const ty = geom.stringY(Math.max(0, primaryBarre.fromString - 1)) - 4;
      activeFingerTargets.push({
        code,
        tx,
        ty,
        maxLen: spec.maxLen * 1.16, // full flat barré extension
        minLen: spec.minCurledLen,
        knuckleLocalX: spec.knuckleLocalX * spreadScale,
        knuckleLocalY: spec.knuckleLocalY,
      });
    } else if (fNotes.length > 0) {
      const topNote = fNotes.reduce((best, cur) =>
        cur.stringNumber < best.stringNumber ? cur : best,
      );
      activeFingerTargets.push({
        code,
        tx: geom.fretCenterX(topNote.fret),
        ty: geom.stringY(Math.max(0, topNote.stringNumber - 1)),
        maxLen: spec.maxLen,
        minLen: spec.minCurledLen,
        knuckleLocalX: spec.knuckleLocalX * spreadScale,
        knuckleLocalY: spec.knuckleLocalY,
      });
    }
  }

  // Solve optimal palmX so each active finger sits comfortably above its own knuckle (minimal sideways twist!)
  let targetPalmX = (leftFretX + rightFretX) * 0.5;
  if (activeFingerTargets.length > 0) {
    const sumAlignedPalmX = activeFingerTargets.reduce(
      (sum, t) => sum + (t.tx - t.knuckleLocalX),
      0,
    );
    targetPalmX = sumAlignedPalmX / activeFingerTargets.length;
  }

  // Solve optimal palmY so EVERY active finger's length stays strictly inside [minLen, maxLen]!
  // For each active finger: knuckleY = palmY + knuckleLocalY, and we want (knuckleY - ty) inside [minLen, maxLen].
  let upperBoundPalmY = geom.boardBottom + 66; // lowest on screen (largest Y) before highest finger over-stretches
  let lowerBoundPalmY = geom.boardBottom - 16; // highest on screen (smallest Y) before lowest finger gets stubby
  let idealPalmYSum = 0;

  for (const t of activeFingerTargets) {
    const dx = Math.abs(t.tx - (targetPalmX + t.knuckleLocalX));
    // Vertical reach capacity from Pythagoras: maxDy = sqrt(maxLen^2 - dx^2)
    const maxDy = Math.sqrt(Math.max(36 * 36, t.maxLen * t.maxLen - dx * dx));
    const minDy = Math.max(t.minLen * 0.72, Math.sqrt(Math.max(24 * 24, t.minLen * t.minLen - dx * dx)));

    const maxAllowedPalmY = t.ty + maxDy - t.knuckleLocalY;
    const minAllowedPalmY = t.ty + minDy - t.knuckleLocalY;

    upperBoundPalmY = Math.min(upperBoundPalmY, maxAllowedPalmY);
    lowerBoundPalmY = Math.max(lowerBoundPalmY, minAllowedPalmY);

    // Ideal comfortable finger arch sits at ~78% of maxLen
    idealPalmYSum += t.ty + maxDy * 0.8 - t.knuckleLocalY;
  }

  let targetPalmY: number;
  if (activeFingerTargets.length > 0) {
    const avgIdeal = idealPalmYSum / activeFingerTargets.length;
    if (lowerBoundPalmY <= upperBoundPalmY) {
      targetPalmY = Math.max(lowerBoundPalmY, Math.min(upperBoundPalmY, avgIdeal));
    } else {
      // Wide multi-string span (like F barré or open G): compromise gracefully prioritizing top reach
      targetPalmY = upperBoundPalmY * 0.65 + lowerBoundPalmY * 0.35;
    }
    // Allow palm to lift smoothly when playing treble-only strings so fingers never over-elongate,
    // while staying anchored below the lower fretboard edge for bass strings and full barrés
    const minPalmY = primaryBarre ? geom.boardBottom - 22 : geom.boardBottom - 46;
    targetPalmY = Math.max(minPalmY, Math.min(geom.boardBottom + 76, targetPalmY));
  } else {
    targetPalmY = geom.boardBottom + 44;
  }

  // Solve natural wrist/palm tilt from chord diagonal slope (e.g., C chord tilts -14°, D chord tilts +5°)
  let targetPalmTilt = primaryBarre ? -0.02 : -0.06;
  if (activeFingerTargets.length >= 2 && !primaryBarre) {
    const sortedByX = activeFingerTargets.slice().sort((a, b) => a.tx - b.tx);
    const first = sortedByX[0];
    const last = sortedByX[sortedByX.length - 1];
    const spanX = Math.max(24, last.tx - first.tx);
    const slope = (last.ty - first.ty) / spanX;
    // Clamp wrist rotation strictly to comfortable human pronation/supination (±16°)
    targetPalmTilt = Math.max(-0.28, Math.min(0.24, slope * 0.24));
  }

  const targetWristX = targetPalmX - 18 - (anchor / 22) * 14;

  // Detect beat transition to trigger natural finger lift-and-press vs flush slide
  const isNewBeat = beatState.beatId !== anim.lastBeatId;
  if (isNewBeat) {
    anim.lastBeatId = beatState.beatId;
  }

  const lerpPalm = Math.min(1, dt * 11);
  const lerpFinger = Math.min(1, dt * 15.5);

  if (!Number.isFinite(anim.palmX)) anim.palmX = targetPalmX;
  if (!Number.isFinite(anim.palmY)) anim.palmY = targetPalmY;

  anim.palmX += (targetPalmX - anim.palmX) * lerpPalm;
  anim.palmY += (targetPalmY - anim.palmY) * lerpPalm;
  anim.wristX += (targetWristX - anim.wristX) * lerpPalm;
  anim.palmTilt += (targetPalmTilt - anim.palmTilt) * lerpPalm;

  const vibDx = beatState.hasVibrato ? Math.sin(sec * 30) * 2.8 : 0;
  const bendDy = beatState.hasBend ? -5.5 : 0;

  const cosT = Math.cos(anim.palmTilt);
  const sinT = Math.sin(anim.palmTilt);

  const rotateKnuckle = (localX: number, localY: number): JointPoint => ({
    x: anim.palmX + (localX * cosT - localY * sinT),
    y: anim.palmY + (localX * sinT + localY * cosT),
  });

  const knuckles: Record<'1' | '2' | '3' | '4', JointPoint> = {
    '1': rotateKnuckle(ANATOMICAL_FINGER_SPECS['1'].knuckleLocalX * spreadScale, ANATOMICAL_FINGER_SPECS['1'].knuckleLocalY),
    '2': rotateKnuckle(ANATOMICAL_FINGER_SPECS['2'].knuckleLocalX * spreadScale, ANATOMICAL_FINGER_SPECS['2'].knuckleLocalY),
    '3': rotateKnuckle(ANATOMICAL_FINGER_SPECS['3'].knuckleLocalX * spreadScale, ANATOMICAL_FINGER_SPECS['3'].knuckleLocalY),
    '4': rotateKnuckle(ANATOMICAL_FINGER_SPECS['4'].knuckleLocalX * spreadScale, ANATOMICAL_FINGER_SPECS['4'].knuckleLocalY),
  };

  // --- 2. ANATOMICAL THUMB (T) peaking naturally over top edge ---
  {
    const tState = anim.fingers.T;
    const tNotes = notesByFinger.get('T') ?? [];
    const hasThumb = tNotes.length > 0;
    const tNote = tNotes[0];

    tState.pressBounce = Math.max(0, tState.pressBounce - dt * 5);
    tState.liftArc = Math.max(0, tState.liftArc - dt * 6);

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
      { base: 14.2, pip: 12.8, dip: 11.6, tip: 10.4 },
      FINGER_META.T.color,
      tState.active,
      0.35,
      tState.liftArc,
      opacityMul,
      false,
      true,
    );
  }

  // --- 3. TRANSLUCENT PALM, WRIST & INTERDIGITAL WEBBING ---
  drawLifelikePalmAndWebbing(ctx, anim, knuckles, opacityMul, geom.viewBoxHeight);

  // --- 4. ARTICULATED 3-PHALANX FINGERS WITH FIXED BONE-LENGTH & 3D ARCH FORESHORTENING ---
  const drawOrder: Array<'4' | '3' | '2' | '1'> = ['4', '3', '2', '1'];

  for (const code of drawOrder) {
    const spec = ANATOMICAL_FINGER_SPECS[code];
    const fState = anim.fingers[code];
    const fNotes = notesByFinger.get(code) ?? [];
    const isBarreFinger = code === '1' && primaryBarre !== null;
    const isActive = fNotes.length > 0 || isBarreFinger;

    fState.pressBounce = Math.max(0, fState.pressBounce - dt * 5.4);
    fState.liftArc = Math.max(0, fState.liftArc - dt * 6.2);

    const mcp = knuckles[code];
    let targetTipX: number;
    let targetTipY: number;
    let targetKey = 'rest';

    if (isBarreFinger && primaryBarre) {
      targetTipX = geom.fretCenterX(primaryBarre.fret) + vibDx;
      targetTipY = geom.stringY(Math.max(0, primaryBarre.fromString - 1)) - 4 + bendDy;
      targetKey = `barre:${primaryBarre.fret}:${primaryBarre.fromString}`;
      fState.barreMix += (1 - fState.barreMix) * lerpFinger;
    } else if (fNotes.length > 0) {
      const topNote = fNotes.reduce((best, cur) =>
        cur.stringNumber < best.stringNumber ? cur : best,
      );
      targetTipX = geom.fretCenterX(topNote.fret) + vibDx;
      targetTipY =
        geom.stringY(Math.max(0, topNote.stringNumber - 1)) +
        bendDy +
        fState.pressBounce * 2.0;
      targetKey = `${topNote.stringNumber}:${topNote.fret}`;
      fState.barreMix += (0 - fState.barreMix) * lerpFinger;
    } else {
      // Relaxed resting finger maintains its true natural curled resting length (`spec.restLen`)!
      const homeFret = Math.min(geom.totalFrets, anchor + spec.restFretOffset);
      const restAngle = Math.atan2(
        -spec.restLen,
        (geom.fretCenterX(homeFret) - mcp.x) * 0.55 + spec.naturalBowX * 0.6,
      );
      targetTipX = mcp.x + Math.cos(restAngle) * spec.restLen;
      targetTipY = mcp.y + Math.sin(restAngle) * spec.restLen + Math.sin(sec * 2 + Number(code)) * 1.4;
      fState.barreMix += (0 - fState.barreMix) * lerpFinger;
    }

    // Trigger subtle natural lift-off when moving a finger to a new position (except flush slides!)
    if (isNewBeat && isActive && targetKey !== fState.lastTargetKey) {
      fState.pressBounce = 1;
      if (fState.lastTargetKey && !beatState.hasSlide) {
        fState.liftArc = 0.85;
      }
      fState.lastTargetKey = targetKey;
    } else if (!isActive) {
      fState.lastTargetKey = '';
    }

    // Enforce realistic human anatomical length envelope `[minLen, hardMaxLen]` so a finger
    // NEVER stretches like rubber past physical bone limits!
    const rawDx = targetTipX - mcp.x;
    const rawDy = targetTipY - mcp.y;
    const rawDist = Math.hypot(rawDx, rawDy);
    const hardMaxLen = isBarreFinger ? spec.maxLen * 1.24 : spec.maxLen * 1.08;
    const effectiveMcp: JointPoint = { x: mcp.x, y: mcp.y };

    // If an extreme chord still exceeds hardMaxLen slightly, nudge this finger's knuckle base
    // slightly upward/forward within realistic metacarpal flex (~12px) rather than detaching fingertip from the fret!
    if (rawDist > hardMaxLen && rawDist > 1) {
      const excess = Math.min(18, rawDist - hardMaxLen);
      effectiveMcp.x += (rawDx / rawDist) * excess;
      effectiveMcp.y += (rawDy / rawDist) * excess;
    }

    // Compute true 3D arch curl ratio from actual projected length vs full extended bone length
    const currentDist = Math.hypot(targetTipX - effectiveMcp.x, targetTipY - effectiveMcp.y);
    const lengthRatio = Math.max(0.42, Math.min(1, currentDist / spec.maxLen));
    const curlRatio = isBarreFinger ? 0.05 : Math.max(0, Math.min(1, (1 - lengthRatio) / 0.52));

    // PIP joint arches subtly outward & upward when finger is curled (3D foreshortening!)
    const archCurve = 1 - fState.barreMix;
    const targetPipX =
      effectiveMcp.x +
      (targetTipX - effectiveMcp.x) * (isBarreFinger ? 0.52 : 0.48) +
      spec.naturalBowX * archCurve * (0.85 + curlRatio * 0.65);
    const targetPipY =
      effectiveMcp.y +
      (targetTipY - effectiveMcp.y) * (isBarreFinger ? 0.5 : 0.55) -
      (isActive ? (3 + curlRatio * 9) * archCurve : -3) -
      fState.liftArc * 5;

    fState.mcpX += (effectiveMcp.x - fState.mcpX) * lerpPalm;
    fState.mcpY += (effectiveMcp.y - fState.mcpY) * lerpPalm;
    fState.pipX += (targetPipX - fState.pipX) * lerpFinger;
    fState.pipY += (targetPipY - fState.pipY) * lerpFinger;
    fState.tipX += (targetTipX - fState.tipX) * lerpFinger;
    fState.tipY += (targetTipY - fState.tipY) * lerpFinger;
    fState.active += ((isActive ? 1 : 0) - fState.active) * lerpFinger;

    const widths =
      fState.barreMix > 0.25
        ? {
            base: spec.widths.base * 1.07,
            pip: spec.widths.pip * 1.05,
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
      curlRatio,
      fState.liftArc,
      opacityMul,
      fState.barreMix > 0.35,
      false,
    );
  }
}
