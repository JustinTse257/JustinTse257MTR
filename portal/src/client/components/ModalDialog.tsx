import React, { useEffect, useId, useRef } from "react";
import { CloseIcon } from "./Icons";

interface ModalDialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  closeLabel?: string;
  size?: "default" | "wide";
  children: React.ReactNode;
}

export function ModalDialog({
  open,
  title,
  onClose,
  closeLabel = "Close",
  size = "default",
  children
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari fallback for closedby="any" (pointerdown + pointerup outside bounding box)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    dialog.addEventListener("close", handleClose);

    if ("closedBy" in HTMLDialogElement.prototype) {
      return () => dialog.removeEventListener("close", handleClose);
    }

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      className={size === "wide" ? "portal-dialog portal-dialog-wide" : "portal-dialog"}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <div className="dialog-header">
        <h1 id={titleId} className="dialog-title">
          {title}
        </h1>
        <button type="button" className="btn-icon" onClick={() => dialogRef.current?.close()} aria-label={closeLabel}>
          <CloseIcon size={16} />
        </button>
      </div>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}
