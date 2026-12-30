import React, { useCallback, useEffect, useRef, useState } from "react";
import type { AdminPackItemVisibilityEntry, Lang, PackSortMode } from "../../../shared/types";
import type { DragDropTarget } from "./visibilityTypes";

export interface UsePackItemDragSortOptions {
  lang: Lang;
  writeDisabled: boolean;
  sortMode: PackSortMode;
  itemFilterKind: "mod" | "resourcepack";
  filteredPackItems: AdminPackItemVisibilityEntry[];
  setCustomOrderMods: React.Dispatch<React.SetStateAction<string[]>>;
  setCustomOrderRps: React.Dispatch<React.SetStateAction<string[]>>;
}

export function usePackItemDragSort({
  lang,
  writeDisabled,
  sortMode,
  itemFilterKind,
  filteredPackItems,
  setCustomOrderMods,
  setCustomOrderRps
}: UsePackItemDragSortOptions) {
  // v1.5.1: Dedicated drag handle (≡) state & refs for custom item sorting
  const [dragPath, setDragPath] = useState<string | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [dropTarget, setDropTarget] = useState<DragDropTarget | null>(null);
  const [sortAnnouncement, setSortAnnouncement] = useState("");
  const activePointerIdRef = useRef<number | null>(null);
  const dragStartYRef = useRef(0);
  const dragPathRef = useRef<string | null>(null);
  const dropTargetRef = useRef<DragDropTarget | null>(null);
  const itemRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const announceOrderPosition = useCallback(
    (itemPath: string, nextPaths: string[]) => {
      const pos = nextPaths.indexOf(itemPath);
      if (pos === -1) return;
      const item = filteredPackItems.find((i) => i.path === itemPath);
      const label = item?.name || itemPath;
      setSortAnnouncement(
        lang === "zh"
          ? `已將「${label}」移至第 ${pos + 1} 項（共 ${nextPaths.length} 項）`
          : `Moved "${label}" to position ${pos + 1} of ${nextPaths.length}`
      );
    },
    [filteredPackItems, lang]
  );

  const moveItemOrder = useCallback(
    (path: string, action: "up" | "down" | "top") => {
      if (writeDisabled) return;
      const currentPaths = filteredPackItems.map((i) => i.path);
      const idx = currentPaths.indexOf(path);
      if (idx === -1) return;
      const next = [...currentPaths];
      const [moved] = next.splice(idx, 1);
      if (action === "top") next.unshift(moved);
      else if (action === "up") next.splice(Math.max(0, idx - 1), 0, moved);
      else next.splice(Math.min(next.length, idx + 1), 0, moved);

      if (itemFilterKind === "mod") setCustomOrderMods(next);
      else setCustomOrderRps(next);
      announceOrderPosition(path, next);
    },
    [writeDisabled, filteredPackItems, itemFilterKind, setCustomOrderMods, setCustomOrderRps, announceOrderPosition]
  );

  const cancelItemDrag = useCallback(() => {
    activePointerIdRef.current = null;
    dragPathRef.current = null;
    dropTargetRef.current = null;
    setDragPath(null);
    setDragOffsetY(0);
    setDropTarget(null);
    document.documentElement.classList.remove("vis-dragging");
  }, []);

  const commitItemDrag = useCallback(
    (sourcePath: string, target: DragDropTarget | null) => {
      if (!target || target.path === sourcePath) return;
      const currentPaths = filteredPackItems.map((i) => i.path);
      const fromIdx = currentPaths.indexOf(sourcePath);
      const toIdx = currentPaths.indexOf(target.path);
      if (fromIdx === -1 || toIdx === -1) return;
      const next = [...currentPaths];
      const [moved] = next.splice(fromIdx, 1);
      let insertIdx = next.indexOf(target.path);
      if (insertIdx === -1) return;
      if (target.position === "after") insertIdx += 1;
      next.splice(insertIdx, 0, moved);

      if (next.every((p, idx) => p === currentPaths[idx])) return;
      if (itemFilterKind === "mod") setCustomOrderMods(next);
      else setCustomOrderRps(next);
      announceOrderPosition(sourcePath, next);
    },
    [filteredPackItems, itemFilterKind, setCustomOrderMods, setCustomOrderRps, announceOrderPosition]
  );

  useEffect(() => {
    if (!dragPath) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelItemDrag();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [dragPath, cancelItemDrag]);

  useEffect(() => {
    return () => {
      document.documentElement.classList.remove("vis-dragging");
    };
  }, []);

  const computeDropTarget = useCallback(
    (clientY: number, sourcePath: string): DragDropTarget | null => {
      const siblings = filteredPackItems.filter((item) => !item.readOnly && item.path !== sourcePath);
      if (siblings.length === 0) return null;

      let chosen: DragDropTarget | null = null;
      for (const item of siblings) {
        const rowEl = itemRowRefs.current.get(item.path);
        if (!rowEl) continue;
        const rect = rowEl.getBoundingClientRect();
        const midpoint = rect.top + rect.height / 2;
        if (clientY < midpoint) {
          chosen = { path: item.path, position: "before" };
          break;
        }
        chosen = { path: item.path, position: "after" };
      }
      return chosen;
    },
    [filteredPackItems]
  );

  const handleDragHandlePointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    itemPath: string
  ) => {
    if (writeDisabled || sortMode !== "custom") return;
    if (event.button !== 0 || activePointerIdRef.current !== null) return;
    event.preventDefault();
    event.stopPropagation();
    activePointerIdRef.current = event.pointerId;
    dragStartYRef.current = event.clientY;
    dragPathRef.current = itemPath;
    dropTargetRef.current = null;
    setDragPath(itemPath);
    setDragOffsetY(0);
    setDropTarget(null);
    document.documentElement.classList.add("vis-dragging");
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Fallback safely if browser denies pointer capture
    }
  };

  const handleDragHandlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    const sourcePath = dragPathRef.current;
    if (!sourcePath) return;
    event.preventDefault();
    setDragOffsetY(event.clientY - dragStartYRef.current);
    const nextTarget = computeDropTarget(event.clientY, sourcePath);
    dropTargetRef.current = nextTarget;
    setDropTarget(nextTarget);
  };

  const handleDragHandlePointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    const sourcePath = dragPathRef.current;
    const target = dropTargetRef.current;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release failures
    }
    cancelItemDrag();
    if (sourcePath) {
      commitItemDrag(sourcePath, target);
    }
  };

  const handleDragHandlePointerCancel = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return;
    cancelItemDrag();
  };

  const handleDragHandleKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    itemPath: string
  ) => {
    if (writeDisabled || sortMode !== "custom") return;
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveItemOrder(itemPath, "up");
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      moveItemOrder(itemPath, "down");
    } else if (event.key === "Home") {
      event.preventDefault();
      moveItemOrder(itemPath, "top");
    }
  };

  return {
    dragPath,
    dragOffsetY,
    dropTarget,
    sortAnnouncement,
    itemRowRefs,
    moveItemOrder,
    handleDragHandlePointerDown,
    handleDragHandlePointerMove,
    handleDragHandlePointerUp,
    handleDragHandlePointerCancel,
    handleDragHandleKeyDown
  };
}
