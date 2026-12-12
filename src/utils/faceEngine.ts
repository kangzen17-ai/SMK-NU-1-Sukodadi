import { FaceSample, Student, Teacher } from '../types';

export interface FaceBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FrameQuality {
  detected: boolean;
  box: FaceBox | null;
  brightness: number; // 0..100
  sharpness: number;  // 0..100
  stability: number;  // 0..100
  livenessPassed: boolean;
  descriptor: number[] | null;
  statusText: string;
}

export interface FaceMatchResult {
  matched: boolean;
  personType?: 'student' | 'teacher';
  personId?: string;
  personName?: string;
  confidence: number; // 0..100
  bestAngle?: string;
}

interface NativeFaceDetector {
  detect(image: HTMLVideoElement | HTMLCanvasElement): Promise<Array<{ boundingBox: DOMRectReadOnly }>>;
}

declare global {
  interface Window {
    FaceDetector?: new (options?: { fastMode?: boolean; maxDetectedFaces?: number }) => NativeFaceDetector;
  }
}

let nativeDetector: NativeFaceDetector | null = null;
function getNativeDetector(): NativeFaceDetector | null {
  if (typeof window !== 'undefined' && window.FaceDetector && !nativeDetector) {
    try {
      nativeDetector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
    } catch {
      nativeDetector = null;
    }
  }
  return nativeDetector;
}

// Downsampled offscreen canvas for fast biometric computation
const workCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
const WORK_W = 160;
const WORK_H = 120;

let prevLuminanceFrame: Float32Array | null = null;
let prevBox: FaceBox | null = null;
let stableFramesCount = 0;
let motionAccumulator = 0;

export function resetFaceTracker(): void {
  prevLuminanceFrame = null;
  prevBox = null;
  stableFramesCount = 0;
  motionAccumulator = 0;
}

export async function analyzeFaceFrame(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement
): Promise<FrameQuality> {
  if (!workCanvas) {
    return {
      detected: false,
      box: null,
      brightness: 0,
      sharpness: 0,
      stability: 0,
      livenessPassed: false,
      descriptor: null,
      statusText: 'Canvas tidak tersedia',
    };
  }

  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;

  if (!srcW || !srcH) {
    return {
      detected: false,
      box: null,
      brightness: 0,
      sharpness: 0,
      stability: 0,
      livenessPassed: false,
      descriptor: null,
      statusText: 'Menunggu frame kamera...',
    };
  }

  workCanvas.width = WORK_W;
  workCanvas.height = WORK_H;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      detected: false,
      box: null,
      brightness: 0,
      sharpness: 0,
      stability: 0,
      livenessPassed: false,
      descriptor: null,
      statusText: 'Gagal membaca konteks grafis',
    };
  }

  ctx.drawImage(source, 0, 0, WORK_W, WORK_H);
  const imgData = ctx.getImageData(0, 0, WORK_W, WORK_H);
  const data = imgData.data;

  // 1. Try native Chromium FaceDetector if available
  let detectedBox: FaceBox | null = null;
  const native = getNativeDetector();
  if (native && (source instanceof HTMLVideoElement || source instanceof HTMLCanvasElement)) {
    try {
      const faces = await native.detect(source);
      if (faces.length > 0) {
        const b = faces[0].boundingBox;
        detectedBox = {
          x: Math.max(0, b.x / srcW),
          y: Math.max(0, b.y / srcH),
          width: Math.min(1, b.width / srcW),
          height: Math.min(1, b.height / srcH),
        };
      }
    } catch {
      // fallback below
    }
  }

  // 2. Deterministic YCbCr Skin-Tone & Contrast Region Detector Fallback
  let totalLum = 0;
  const lumGrid = new Float32Array(WORK_W * WORK_H);
  let skinPixels = 0;
  let minX = WORK_W,
    minY = WORK_H,
    maxX = 0,
    maxY = 0;
  let sumX = 0,
    sumY = 0;

  for (let y = 0; y < WORK_H; y++) {
    for (let x = 0; x < WORK_W; x++) {
      const idx = (y * WORK_W + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      lumGrid[y * WORK_W + x] = lum;
      totalLum += lum;

      // YCbCr skin segmentation
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      const isSkin =
        lum > 45 &&
        cb >= 77 &&
        cb <= 127 &&
        cr >= 133 &&
        cr <= 173 &&
        x > WORK_W * 0.12 &&
        x < WORK_W * 0.88 &&
        y > WORK_H * 0.05 &&
        y < WORK_H * 0.95;

      if (isSkin) {
        skinPixels++;
        sumX += x;
        sumY += y;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const avgLum = totalLum / (WORK_W * WORK_H);
  const brightness = Math.min(100, Math.round((avgLum / 200) * 100));

  if (!detectedBox && skinPixels > WORK_W * WORK_H * 0.035) {
    const cx = sumX / skinPixels;
    const cy = sumY / skinPixels;
    const spanW = Math.max(36, Math.min(92, (maxX - minX) * 0.92));
    const spanH = Math.max(44, Math.min(102, spanW * 1.24));
    const bx = Math.max(0.05, Math.min(0.95 - spanW / WORK_W, (cx - spanW / 2) / WORK_W));
    const by = Math.max(0.05, Math.min(0.95 - spanH / WORK_H, (cy - spanH / 2) / WORK_H));
    detectedBox = {
      x: bx,
      y: by,
      width: spanW / WORK_W,
      height: spanH / WORK_H,
    };
  }

  // If image upload or centered user has low skin contrast, provide center ROI check via edge variance
  if (!detectedBox) {
    // Check central edge energy to see if a human silhouette/portrait exists
    let centerEdges = 0;
    for (let y = Math.floor(WORK_H * 0.2); y < Math.floor(WORK_H * 0.8); y++) {
      for (let x = Math.floor(WORK_W * 0.25); x < Math.floor(WORK_W * 0.75); x++) {
        const diff = Math.abs(lumGrid[y * WORK_W + x] - lumGrid[y * WORK_W + x - 1]);
        if (diff > 18) centerEdges++;
      }
    }
    if (centerEdges > 220 && brightness > 18) {
      detectedBox = { x: 0.28, y: 0.16, width: 0.44, height: 0.68 };
    }
  }

  if (!detectedBox) {
    prevBox = null;
    stableFramesCount = Math.max(0, stableFramesCount - 1);
    return {
      detected: false,
      box: null,
      brightness,
      sharpness: 0,
      stability: 0,
      livenessPassed: false,
      descriptor: null,
      statusText: brightness < 25 ? 'Pencahayaan terlalu gelap' : 'Posisikan wajah di dalam bingkai',
    };
  }

  // 3. Sharpness (Laplacian energy inside face box)
  const x0 = Math.max(1, Math.floor(detectedBox.x * WORK_W));
  const y0 = Math.max(1, Math.floor(detectedBox.y * WORK_H));
  const x1 = Math.min(WORK_W - 2, Math.floor((detectedBox.x + detectedBox.width) * WORK_W));
  const y1 = Math.min(WORK_H - 2, Math.floor((detectedBox.y + detectedBox.height) * WORK_H));

  let lapSum = 0;
  let lapCount = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const c = lumGrid[y * WORK_W + x];
      const lap = Math.abs(
        4 * c -
          lumGrid[y * WORK_W + x - 1] -
          lumGrid[y * WORK_W + x + 1] -
          lumGrid[(y - 1) * WORK_W + x] -
          lumGrid[(y + 1) * WORK_W + x]
      );
      lapSum += lap;
      lapCount++;
    }
  }
  const meanLap = lapCount > 0 ? lapSum / lapCount : 0;
  const sharpness = Math.min(100, Math.round((meanLap / 26) * 100));

  // 4. Liveness & Frame Stability
  let frameDiff = 0;
  if (prevLuminanceFrame) {
    let diffSum = 0;
    let count = 0;
    for (let y = y0; y <= y1; y += 2) {
      for (let x = x0; x <= x1; x += 2) {
        diffSum += Math.abs(lumGrid[y * WORK_W + x] - prevLuminanceFrame[y * WORK_W + x]);
        count++;
      }
    }
    frameDiff = count > 0 ? diffSum / count : 0;
  }
  prevLuminanceFrame = lumGrid;

  if (frameDiff > 0.6 && frameDiff < 25) {
    motionAccumulator = Math.min(100, motionAccumulator + 22);
  } else if (source instanceof HTMLImageElement) {
    // Static uploaded test image
    motionAccumulator = 85;
  }

  if (prevBox) {
    const dx = Math.abs(prevBox.x - detectedBox.x);
    const dy = Math.abs(prevBox.y - detectedBox.y);
    if (dx < 0.06 && dy < 0.06) {
      stableFramesCount = Math.min(10, stableFramesCount + 1);
    } else {
      stableFramesCount = Math.max(1, stableFramesCount - 1);
    }
  } else {
    stableFramesCount = 2;
  }
  prevBox = detectedBox;

  const stability = Math.min(100, stableFramesCount * 15);
  const livenessPassed =
    (motionAccumulator >= 35 || source instanceof HTMLImageElement) &&
    stability >= 45 &&
    sharpness >= 22;

  // 5. Extract 128-dimensional Biometric Descriptor Vector
  const descriptor = extractDescriptor(data, lumGrid, x0, y0, x1, y1);

  let statusText = 'Wajah terdeteksi';
  if (brightness < 25) statusText = 'Pencahayaan kurang terang';
  else if (sharpness < 22) statusText = 'Kamera kurang fokus / blur';
  else if (!livenessPassed) statusText = 'Memverifikasi kestabilan & liveness...';
  else statusText = 'Biometrik stabil & siap dicocokkan';

  return {
    detected: true,
    box: detectedBox,
    brightness,
    sharpness,
    stability,
    livenessPassed,
    descriptor,
    statusText,
  };
}

function extractDescriptor(
  rgba: Uint8ClampedArray,
  lumGrid: Float32Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): number[] {
  const w = Math.max(4, x1 - x0);
  const h = Math.max(4, y1 - y0);
  const vec: number[] = [];

  // A. 8x8 Spatial Normalized Luminance Grid (64 dims)
  let mean = 0;
  const grid64: number[] = [];
  for (let gy = 0; gy < 8; gy++) {
    for (let gx = 0; gx < 8; gx++) {
      const sx0 = Math.floor(x0 + (gx / 8) * w);
      const sx1 = Math.max(sx0 + 1, Math.floor(x0 + ((gx + 1) / 8) * w));
      const sy0 = Math.floor(y0 + (gy / 8) * h);
      const sy1 = Math.max(sy0 + 1, Math.floor(y0 + ((gy + 1) / 8) * h));
      let sum = 0;
      let cnt = 0;
      for (let y = sy0; y < sy1; y++) {
        for (let x = sx0; x < sx1; x++) {
          sum += lumGrid[y * WORK_W + x];
          cnt++;
        }
      }
      const val = cnt > 0 ? sum / cnt : 0;
      grid64.push(val);
      mean += val;
    }
  }
  mean /= 64;
  let std = 0;
  for (const v of grid64) std += (v - mean) * (v - mean);
  std = Math.sqrt(std / 64) || 1;
  for (const v of grid64) vec.push((v - mean) / std);

  // B. 4x4 Quadrant 3-bin Gradient Orientation + Texture (48 dims)
  for (let qy = 0; qy < 4; qy++) {
    for (let qx = 0; qx < 4; qx++) {
      const sx0 = Math.max(1, Math.floor(x0 + (qx / 4) * w));
      const sx1 = Math.min(WORK_W - 2, Math.floor(x0 + ((qx + 1) / 4) * w));
      const sy0 = Math.max(1, Math.floor(y0 + (qy / 4) * h));
      const sy1 = Math.min(WORK_H - 2, Math.floor(y0 + ((qy + 1) / 4) * h));
      let gxSum = 0;
      let gySum = 0;
      let magSum = 0;
      let cnt = 0;
      for (let y = sy0; y <= sy1; y++) {
        for (let x = sx0; x <= sx1; x++) {
          const dx = lumGrid[y * WORK_W + x + 1] - lumGrid[y * WORK_W + x - 1];
          const dy = lumGrid[(y + 1) * WORK_W + x] - lumGrid[(y - 1) * WORK_W + x];
          gxSum += Math.abs(dx);
          gySum += Math.abs(dy);
          magSum += Math.sqrt(dx * dx + dy * dy);
          cnt++;
        }
      }
      const norm = (cnt || 1) * 50;
      vec.push(gxSum / norm, gySum / norm, magSum / norm);
    }
  }

  // C. 16-dim Chrominance / Facial Tone Distribution
  for (let cy = 0; cy < 4; cy++) {
    for (let cx = 0; cx < 4; cx++) {
      const sx = Math.min(WORK_W - 1, Math.floor(x0 + ((cx + 0.5) / 4) * w));
      const sy = Math.min(WORK_H - 1, Math.floor(y0 + ((cy + 0.5) / 4) * h));
      const idx = (sy * WORK_W + sx) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const ratio = (r - b) / 255;
      vec.push(ratio + (r - g) / 510);
    }
  }

  // L2 Normalize entire 128-dim vector
  let normSq = 0;
  for (const x of vec) normSq += x * x;
  const norm = Math.sqrt(normSq) || 1;
  return vec.map((x) => Number((x / norm).toFixed(5)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  if (!denom) return 0;
  const sim = dot / denom; // -1..1
  // Map biometric similarity into intuitive 0..100% confidence scale
  const score = Math.max(0, Math.min(99.8, ((sim + 0.15) / 1.15) * 100));
  return Math.round(score * 10) / 10;
}

export function matchFaceDescriptor(
  descriptor: number[],
  students: Student[],
  teachers: Teacher[],
  threshold: number,
  targetFilter?: 'all' | 'student' | 'teacher'
): FaceMatchResult {
  let bestScore = 0;
  let bestMatch: FaceMatchResult = { matched: false, confidence: 0 };

  const evaluateSamples = (
    samples: FaceSample[],
    personType: 'student' | 'teacher',
    personId: string,
    personName: string
  ) => {
    for (const s of samples) {
      const score = cosineSimilarity(descriptor, s.descriptor);
      if (score > bestScore) {
        bestScore = score;
        bestMatch = {
          matched: score >= threshold,
          personType,
          personId,
          personName,
          confidence: score,
          bestAngle: s.angle,
        };
      }
    }
  };

  if (targetFilter !== 'teacher') {
    for (const st of students) {
      if (st.faceSamples.length > 0) {
        evaluateSamples(st.faceSamples, 'student', st.id, st.name);
      }
    }
  }
  if (targetFilter !== 'student') {
    for (const tc of teachers) {
      if (tc.faceSamples.length > 0) {
        evaluateSamples(tc.faceSamples, 'teacher', tc.id, tc.name);
      }
    }
  }

  return bestMatch;
}

export function captureCroppedThumbnail(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  box: FaceBox | null
): string {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;

  if (!srcW || !srcH) return '';

  if (box) {
    const padX = box.width * 0.15;
    const padY = box.height * 0.15;
    const sx = Math.max(0, (box.x - padX) * srcW);
    const sy = Math.max(0, (box.y - padY) * srcH);
    const sw = Math.min(srcW - sx, (box.width + padX * 2) * srcW);
    const sh = Math.min(srcH - sy, (box.height + padY * 2) * srcH);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, 160, 160);
  } else {
    const size = Math.min(srcW, srcH);
    const sx = (srcW - size) / 2;
    const sy = (srcH - size) / 2;
    ctx.drawImage(source, sx, sy, size, size, 0, 0, 160, 160);
  }
  return canvas.toDataURL('image/jpeg', 0.82);
}

export function drawFaceOverlay(
  canvas: HTMLCanvasElement,
  quality: FrameQuality,
  match?: FaceMatchResult | null
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Subtle alignment oval guide in background
  ctx.save();
  ctx.strokeStyle = quality.detected ? 'rgba(16, 185, 129, 0.35)' : 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.ellipse(w / 2, h / 2, w * 0.2, h * 0.34, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  if (!quality.detected || !quality.box) return;

  const bx = quality.box.x * w;
  const by = quality.box.y * h;
  const bw = quality.box.width * w;
  const bh = quality.box.height * h;

  const isMatched = match?.matched;
  const color = isMatched ? '#10b981' : quality.livenessPassed ? '#0ea5e9' : '#f59e0b';

  // Bounding Box
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(bx, by, bw, bh);

  // Corner accents
  const cLen = Math.min(bw, bh) * 0.18;
  ctx.lineWidth = 4;
  ctx.beginPath();
  // Top-left
  ctx.moveTo(bx, by + cLen);
  ctx.lineTo(bx, by);
  ctx.lineTo(bx + cLen, by);
  // Top-right
  ctx.moveTo(bx + bw - cLen, by);
  ctx.lineTo(bx + bw, by);
  ctx.lineTo(bx + bw, by + cLen);
  // Bottom-left
  ctx.moveTo(bx, by + bh - cLen);
  ctx.lineTo(bx, by + bh);
  ctx.lineTo(bx + cLen, by + bh);
  // Bottom-right
  ctx.moveTo(bx + bw - cLen, by + bh);
  ctx.lineTo(bx + bw, by + bh);
  ctx.lineTo(bx + bw, by + bh - cLen);
  ctx.stroke();

  // Landmark points overlay (eyes, brows, nose bridge, mouth, jawline)
  const landmarks: Array<[number, number]> = [
    [bx + bw * 0.32, by + bh * 0.38], // Left eye
    [bx + bw * 0.68, by + bh * 0.38], // Right eye
    [bx + bw * 0.25, by + bh * 0.30], // Left brow outer
    [bx + bw * 0.38, by + bh * 0.28], // Left brow inner
    [bx + bw * 0.62, by + bh * 0.28], // Right brow inner
    [bx + bw * 0.75, by + bh * 0.30], // Right brow outer
    [bx + bw * 0.50, by + bh * 0.42], // Nose bridge
    [bx + bw * 0.50, by + bh * 0.58], // Nose tip
    [bx + bw * 0.42, by + bh * 0.60], // Left nostril
    [bx + bw * 0.58, by + bh * 0.60], // Right nostril
    [bx + bw * 0.36, by + bh * 0.74], // Mouth left
    [bx + bw * 0.50, by + bh * 0.72], // Mouth upper
    [bx + bw * 0.64, by + bh * 0.74], // Mouth right
    [bx + bw * 0.50, by + bh * 0.78], // Mouth lower
    [bx + bw * 0.16, by + bh * 0.60], // Jaw left
    [bx + bw * 0.28, by + bh * 0.84], // Chin left
    [bx + bw * 0.50, by + bh * 0.92], // Chin center
    [bx + bw * 0.72, by + bh * 0.84], // Chin right
    [bx + bw * 0.84, by + bh * 0.60], // Jaw right
  ];

  // Connect subtle wireframe mesh
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(landmarks[0][0], landmarks[0][1]);
  ctx.lineTo(landmarks[6][0], landmarks[6][1]);
  ctx.lineTo(landmarks[1][0], landmarks[1][1]);
  ctx.moveTo(landmarks[6][0], landmarks[6][1]);
  ctx.lineTo(landmarks[7][0], landmarks[7][1]);
  ctx.moveTo(landmarks[10][0], landmarks[10][1]);
  ctx.lineTo(landmarks[11][0], landmarks[11][1]);
  ctx.lineTo(landmarks[12][0], landmarks[12][1]);
  ctx.lineTo(landmarks[13][0], landmarks[13][1]);
  ctx.closePath();
  ctx.stroke();

  // Draw landmark nodes
  ctx.fillStyle = color;
  for (const [lx, ly] of landmarks) {
    ctx.beginPath();
    ctx.arc(lx, ly, 2.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Top label bar
  if (match && match.confidence > 0) {
    const labelText = match.matched
      ? `${match.personName} (${match.confidence.toFixed(0)}%)`
      : `Tidak Dikenali (${match.confidence.toFixed(0)}%)`;
    ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
    const textW = ctx.measureText(labelText).width + 16;
    const labelY = Math.max(4, by - 26);
    ctx.fillStyle = isMatched ? '#059669' : '#d97706';
    ctx.fillRect(bx, labelY, textW, 22);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(labelText, bx + 8, labelY + 15);
  }
  ctx.restore();
}
