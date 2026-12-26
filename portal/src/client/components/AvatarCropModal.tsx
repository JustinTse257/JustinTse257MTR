import React, { useEffect, useRef, useState } from "react";
import type { Lang } from "../../shared/types";
import { computeAvatarDrawMetrics, renderCroppedAvatarToDataUrl, type AvatarCropTransform } from "../avatarCrop";
import { ModalDialog } from "./ModalDialog";

const VIEWPORT_SIZE = 240;

interface AvatarCropModalProps {
  open: boolean;
  lang: Lang;
  image: HTMLImageElement | null;
  onCancel: () => void;
  onApply: (dataUrl: string) => void;
  onError: (msg: string) => void;
}

/**
 * Zero-dependency HTML5 Canvas avatar photo editor:
 * supports mouse & touch drag panning, 1x-3x zoom slider, 90° rotation,
 * and real-time circular mask preview, exporting <= 32KB WebP/JPEG.
 */
export function AvatarCropModal({ open, lang, image, onCancel, onApply, onError }: AvatarCropModalProps) {
  const [transform, setTransform] = useState<AvatarCropTransform>({
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
    rotationDeg: 0
  });
  const [dragging, setDragging] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );

  // Reset transform whenever a new image is opened
  useEffect(() => {
    if (open && image) {
      setTransform({ zoom: 1, offsetX: 0, offsetY: 0, rotationDeg: 0 });
    }
  }, [open, image]);

  // Draw live preview with circular mask
  useEffect(() => {
    if (!open || !image || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = VIEWPORT_SIZE * dpr;
    canvas.height = VIEWPORT_SIZE * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const imgW = image.naturalWidth || image.width;
    const imgH = image.naturalHeight || image.height;
    const metrics = computeAvatarDrawMetrics(imgW, imgH, VIEWPORT_SIZE, transform);

    ctx.clearRect(0, 0, VIEWPORT_SIZE, VIEWPORT_SIZE);
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, VIEWPORT_SIZE, VIEWPORT_SIZE);

    ctx.save();
    ctx.translate(VIEWPORT_SIZE / 2 + metrics.clampedX, VIEWPORT_SIZE / 2 + metrics.clampedY);
    ctx.rotate((metrics.rotationDeg * Math.PI) / 180);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, -metrics.drawW / 2, -metrics.drawH / 2, metrics.drawW, metrics.drawH);
    ctx.restore();

    // Dim area outside the circular crop mask
    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.58)";
    ctx.beginPath();
    ctx.rect(0, 0, VIEWPORT_SIZE, VIEWPORT_SIZE);
    ctx.arc(VIEWPORT_SIZE / 2, VIEWPORT_SIZE / 2, VIEWPORT_SIZE / 2 - 4, 0, Math.PI * 2, true);
    ctx.fill("evenodd");

    ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(VIEWPORT_SIZE / 2, VIEWPORT_SIZE / 2, VIEWPORT_SIZE / 2 - 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }, [open, image, transform]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!image) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: transform.offsetX,
      origY: transform.offsetY
    };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current || dragRef.current.pointerId !== e.pointerId || !image) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const imgW = image.naturalWidth || image.width;
    const imgH = image.naturalHeight || image.height;
    setTransform((prev) => {
      const m = computeAvatarDrawMetrics(imgW, imgH, VIEWPORT_SIZE, {
        ...prev,
        offsetX: dragRef.current!.origX + dx,
        offsetY: dragRef.current!.origY + dy
      });
      return { ...prev, offsetX: m.clampedX, offsetY: m.clampedY };
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
      dragRef.current = null;
      setDragging(false);
    }
  };

  const handleZoomChange = (nextZoom: number) => {
    if (!image) return;
    const imgW = image.naturalWidth || image.width;
    const imgH = image.naturalHeight || image.height;
    setTransform((prev) => {
      const m = computeAvatarDrawMetrics(imgW, imgH, VIEWPORT_SIZE, { ...prev, zoom: nextZoom });
      return { ...prev, zoom: m.zoom, offsetX: m.clampedX, offsetY: m.clampedY };
    });
  };

  const handleRotate = (deltaDeg: number) => {
    if (!image) return;
    const imgW = image.naturalWidth || image.width;
    const imgH = image.naturalHeight || image.height;
    setTransform((prev) => {
      const nextRot = (((prev.rotationDeg + deltaDeg) % 360) + 360) % 360;
      const m = computeAvatarDrawMetrics(imgW, imgH, VIEWPORT_SIZE, { ...prev, rotationDeg: nextRot });
      return { ...prev, rotationDeg: m.rotationDeg, offsetX: m.clampedX, offsetY: m.clampedY };
    });
  };

  const handleApply = () => {
    if (!image) return;
    try {
      const dataUrl = renderCroppedAvatarToDataUrl(image, transform, VIEWPORT_SIZE);
      onApply(dataUrl);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to crop avatar");
    }
  };

  return (
    <ModalDialog
      open={open && Boolean(image)}
      onClose={onCancel}
      title={lang === "zh" ? "裁切與調整頭像相片" : "Crop & Adjust Avatar Photo"}
    >
      <div className="stack-md">
        <p className="muted-sm" style={{ margin: 0 }}>
          {lang === "zh"
            ? "可拖拉相片調整位置、拖動滑桿縮放（1×–3×）或旋轉 90°；套用後將自動壓縮至 ≤ 32KB。"
            : "Drag to reposition, use the slider to zoom (1×–3×), or rotate 90°. Output is automatically compressed to ≤ 32KB."}
        </p>

        <div className="avatar-crop-stage">
          <canvas
            ref={canvasRef}
            className={`avatar-crop-canvas ${dragging ? "is-dragging" : ""}`}
            style={{ width: VIEWPORT_SIZE, height: VIEWPORT_SIZE }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          />
        </div>

        <div className="field">
          <div className="row-between">
            <label htmlFor="avatar-crop-zoom">{lang === "zh" ? "縮放倍率" : "Zoom"}</label>
            <span className="muted-xs mono">{transform.zoom.toFixed(2)}×</span>
          </div>
          <input
            id="avatar-crop-zoom"
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={transform.zoom}
            onChange={(e) => handleZoomChange(Number(e.target.value))}
          />
        </div>

        <div className="row-gap wrap-row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleRotate(-90)}>
            ↺ {lang === "zh" ? "向左轉 90°" : "Rotate -90°"}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleRotate(90)}>
            ↻ {lang === "zh" ? "向右轉 90°" : "Rotate +90°"}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setTransform({ zoom: 1, offsetX: 0, offsetY: 0, rotationDeg: 0 })}
          >
            {lang === "zh" ? "重設位置" : "Reset"}
          </button>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            {lang === "zh" ? "取消" : "Cancel"}
          </button>
          <button type="button" className="btn btn-primary" onClick={handleApply}>
            {lang === "zh" ? "套用頭像" : "Apply Avatar"}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
