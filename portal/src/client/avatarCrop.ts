const MAX_AVATAR_BYTES = 32 * 1024;
const TARGET_SIZE = 128;

function byteLen(str: string): number {
  return new TextEncoder().encode(str).byteLength;
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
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
 * Center-crops an uploaded image into a 128x128 square and compresses it into
 * a WebP or JPEG Data URL strictly within the 32KB KV storage budget.
 */
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

export async function compressAvatarFile(file: File): Promise<string> {
  const hasImageMime = file.type.startsWith("image/");
  const hasUnknownMime = !file.type || file.type === "application/octet-stream";
  if (!hasImageMime && !(hasUnknownMime && IMAGE_EXT_RE.test(file.name || ""))) {
    throw new Error("請選擇圖片檔案（JPG / PNG / WebP / GIF） / Please select an image file (JPG / PNG / WebP / GIF).");
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error("原始圖片過大（上限 12MB） / Image file is too large (max 12MB).");
  }

  const img = await loadImageFromFile(file);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) {
    throw new Error("無效的圖片尺寸 / Invalid image dimensions.");
  }

  const side = Math.min(w, h);
  const sx = Math.floor((w - side) / 2);
  const sy = Math.floor((h - side) / 2);

  const canvas = document.createElement("canvas");
  canvas.width = TARGET_SIZE;
  canvas.height = TARGET_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("瀏覽器不支援 Canvas 圖片處理 / Canvas 2D context unavailable.");
  }

  // Fill white background for JPEG fallback if source has transparency
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, TARGET_SIZE, TARGET_SIZE);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, side, side, 0, 0, TARGET_SIZE, TARGET_SIZE);

  // Prefer WebP first, then JPEG fallback
  const attempts: Array<{ mime: "image/webp" | "image/jpeg"; qualities: number[] }> = [
    { mime: "image/webp", qualities: [0.86, 0.72, 0.58, 0.45, 0.32] },
    { mime: "image/jpeg", qualities: [0.85, 0.72, 0.58, 0.45, 0.32] }
  ];

  for (const { mime, qualities } of attempts) {
    for (const q of qualities) {
      const dataUrl = canvas.toDataURL(mime, q);
      if (!dataUrl.startsWith(`data:${mime};base64,`)) {
        // Browser does not support encoding this mime type; try next mime
        break;
      }
      if (byteLen(dataUrl) <= MAX_AVATAR_BYTES) {
        return dataUrl;
      }
    }
  }

  throw new Error("頭像壓縮後仍超過 32KB，請嘗試較簡潔的圖片 / Compressed avatar exceeds 32KB.");
}
