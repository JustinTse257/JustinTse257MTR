export const MAX_AVATAR_BYTES = 32 * 1024;
export const AVATAR_OUTPUT_SIZE = 128;
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

export interface AvatarCropTransform {
  zoom: number; // 1.0 - 3.0
  offsetX: number; // px in viewport coordinates
  offsetY: number; // px in viewport coordinates
  rotationDeg: number; // 0, 90, 180, 270
}

function byteLen(str: string): number {
  return new TextEncoder().encode(str).byteLength;
}

export function validateAvatarImageFile(file: File): void {
  const hasImageMime = file.type.startsWith("image/");
  const hasUnknownMime = !file.type || file.type === "application/octet-stream";
  if (!hasImageMime && !(hasUnknownMime && IMAGE_EXT_RE.test(file.name || ""))) {
    throw new Error("請選擇圖片檔案（JPG / PNG / WebP / GIF） / Please select an image file (JPG / PNG / WebP / GIF).");
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error("原始圖片過大（上限 12MB） / Image file is too large (max 12MB).");
  }
}

export function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  validateAvatarImageFile(file);
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("無法讀取圖片檔案 / Failed to decode image file."));
    };
    img.src = objectUrl;
  });
}

/**
 * Computes base cover-fit dimensions inside a square viewport of `viewportSize`,
 * accounting for 90-degree rotations, and clamps pan offsets so the image always
 * covers the entire circular crop area with no empty gaps.
 */
export function computeAvatarDrawMetrics(
  imgW: number,
  imgH: number,
  viewportSize: number,
  transform: AvatarCropTransform
): {
  baseScale: number;
  drawW: number;
  drawH: number;
  clampedX: number;
  clampedY: number;
  zoom: number;
  rotationDeg: number;
} {
  const safeW = Math.max(1, imgW);
  const safeH = Math.max(1, imgH);
  const safeVp = Math.max(1, viewportSize);
  const zoom = Math.min(3, Math.max(1, Number.isFinite(transform.zoom) ? transform.zoom : 1));
  const normRot = (((Math.round(transform.rotationDeg / 90) * 90) % 360) + 360) % 360;
  const swapped = normRot === 90 || normRot === 270;
  const effW = swapped ? safeH : safeW;
  const effH = swapped ? safeW : safeH;

  // Scale so the shorter rotated side fills the viewport at zoom=1
  const baseScale = Math.max(safeVp / effW, safeVp / effH);
  const scaledEffW = effW * baseScale * zoom;
  const scaledEffH = effH * baseScale * zoom;

  const maxOffsetX = Math.max(0, (scaledEffW - safeVp) / 2);
  const maxOffsetY = Math.max(0, (scaledEffH - safeVp) / 2);
  const clampedX = Math.max(-maxOffsetX, Math.min(maxOffsetX, Number.isFinite(transform.offsetX) ? transform.offsetX : 0));
  const clampedY = Math.max(-maxOffsetY, Math.min(maxOffsetY, Number.isFinite(transform.offsetY) ? transform.offsetY : 0));

  return {
    baseScale,
    drawW: safeW * baseScale * zoom,
    drawH: safeH * baseScale * zoom,
    clampedX,
    clampedY,
    zoom,
    rotationDeg: normRot
  };
}

export function encodeCanvasWithinBudget(canvas: HTMLCanvasElement, maxBytes = MAX_AVATAR_BYTES): string {
  const attempts: Array<{ mime: "image/webp" | "image/jpeg"; qualities: number[] }> = [
    { mime: "image/webp", qualities: [0.86, 0.72, 0.58, 0.45, 0.32, 0.22] },
    { mime: "image/jpeg", qualities: [0.85, 0.72, 0.58, 0.45, 0.32, 0.22] }
  ];

  for (const { mime, qualities } of attempts) {
    for (const q of qualities) {
      const dataUrl = canvas.toDataURL(mime, q);
      if (!dataUrl.startsWith(`data:${mime};base64,`)) {
        break;
      }
      if (byteLen(dataUrl) <= maxBytes) {
        return dataUrl;
      }
    }
  }
  throw new Error("頭像壓縮後仍超過 32KB，請嘗試較簡潔的圖片 / Compressed avatar exceeds 32KB.");
}

/**
 * Renders the user-adjusted crop (pan, zoom 1x-3x, 90° rotation) onto a 128x128
 * HTML5 Canvas and compresses it strictly within the 32KB KV budget.
 */
export function renderCroppedAvatarToDataUrl(
  img: HTMLImageElement,
  transform: AvatarCropTransform,
  viewportSize: number
): string {
  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;
  if (!imgW || !imgH) {
    throw new Error("無效的圖片尺寸 / Invalid image dimensions.");
  }

  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_OUTPUT_SIZE;
  canvas.height = AVATAR_OUTPUT_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("瀏覽器不支援 Canvas 圖片處理 / Canvas 2D context unavailable.");
  }

  const metrics = computeAvatarDrawMetrics(imgW, imgH, viewportSize, transform);
  const ratio = AVATAR_OUTPUT_SIZE / Math.max(1, viewportSize);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, AVATAR_OUTPUT_SIZE, AVATAR_OUTPUT_SIZE);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  ctx.save();
  ctx.translate(AVATAR_OUTPUT_SIZE / 2 + metrics.clampedX * ratio, AVATAR_OUTPUT_SIZE / 2 + metrics.clampedY * ratio);
  ctx.rotate((metrics.rotationDeg * Math.PI) / 180);
  ctx.drawImage(
    img,
    -(metrics.drawW * ratio) / 2,
    -(metrics.drawH * ratio) / 2,
    metrics.drawW * ratio,
    metrics.drawH * ratio
  );
  ctx.restore();

  return encodeCanvasWithinBudget(canvas, MAX_AVATAR_BYTES);
}

/**
 * Center-crops an uploaded image into a 128x128 square and compresses it into
 * a WebP or JPEG Data URL strictly within the 32KB KV storage budget.
 */
export async function compressAvatarFile(file: File): Promise<string> {
  const img = await loadImageFromFile(file);
  return renderCroppedAvatarToDataUrl(
    img,
    { zoom: 1, offsetX: 0, offsetY: 0, rotationDeg: 0 },
    AVATAR_OUTPUT_SIZE
  );
}
