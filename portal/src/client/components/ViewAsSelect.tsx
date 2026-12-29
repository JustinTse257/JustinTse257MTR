import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import type { PublicUser } from "../../shared/types";
import {
  getPreviewMemberBadge,
  getPreviewPresetLabel,
  type PreviewBadgeTone,
  type PreviewPresetMode
} from "../../shared/previewLabel";
import { CheckIcon, ChevronDownIcon } from "./Icons";

interface ViewAsOption {
  value: string;
  label: string;
  badge?: { label: string; tone: PreviewBadgeTone };
  group: "preset" | "member";
}

interface ViewAsSelectProps {
  lang: "zh" | "en";
  value: string;
  members: PublicUser[];
  effectiveUser?: PublicUser | null;
  fallbackLabel?: string;
  labelText: string;
  specificMembersHeading: string;
  onSelect: (value: string, displayLabel: string) => void;
}

const PRESET_MODES: PreviewPresetMode[] = ["", "admin", "approved", "pending", "guest"];

export function ViewAsSelect({
  lang,
  value,
  members,
  effectiveUser,
  fallbackLabel,
  labelText,
  specificMembersHeading,
  onSelect
}: ViewAsSelectProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listboxId = useId();
  const labelId = useId();

  const options = useMemo<ViewAsOption[]>(() => {
    const presetOptions: ViewAsOption[] = PRESET_MODES.map((mode) => ({
      value: mode,
      label: getPreviewPresetLabel(mode, lang),
      group: "preset"
    }));

    const memberOptions: ViewAsOption[] = [];
    if (value.startsWith("user:") && !members.some((m) => `user:${m.id}` === value)) {
      const fallbackBadge = effectiveUser ? getPreviewMemberBadge(effectiveUser, lang) : undefined;
      memberOptions.push({
        value,
        label: effectiveUser?.displayName || fallbackLabel || value.slice(5),
        badge: fallbackBadge,
        group: "member"
      });
    }

    for (const member of members) {
      memberOptions.push({
        value: `user:${member.id}`,
        label: member.displayName,
        badge: getPreviewMemberBadge(member, lang),
        group: "member"
      });
    }

    return [...presetOptions, ...memberOptions];
  }, [effectiveUser, fallbackLabel, lang, members, value]);

  const presetOptions = useMemo(() => options.filter((o) => o.group === "preset"), [options]);
  const memberOptions = useMemo(() => options.filter((o) => o.group === "member"), [options]);

  const selectedIndex = useMemo(() => {
    const idx = options.findIndex((o) => o.value === value);
    return idx >= 0 ? idx : 0;
  }, [options, value]);

  const selectedOption = options[selectedIndex] || options[0];

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const node = optionRefs.current[activeIndex];
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, open]);

  const openPanel = (focusIdx?: number) => {
    setActiveIndex(focusIdx !== undefined ? focusIdx : selectedIndex);
    setOpen(true);
  };

  const commitOption = (opt: ViewAsOption) => {
    setOpen(false);
    onSelect(opt.value, opt.label);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const count = options.length;
    if (count === 0) return;

    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "ArrowDown") {
          openPanel((selectedIndex + 1) % count);
        } else if (e.key === "ArrowUp") {
          openPanel((selectedIndex - 1 + count) % count);
        } else {
          openPanel(selectedIndex);
        }
      }
      return;
    }

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((prev) => (prev + 1) % count);
        break;
      case "ArrowUp":
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((prev) => (prev - 1 + count) % count);
        break;
      case "Home":
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex(0);
        break;
      case "End":
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex(count - 1);
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        e.stopPropagation();
        if (options[activeIndex]) {
          commitOption(options[activeIndex]);
        }
        break;
      case "Escape":
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        setOpen(false);
        triggerRef.current?.focus();
        break;
      case "Tab":
        setOpen(false);
        break;
    }
  };

  const activeOptionId = open ? `${listboxId}-opt-${activeIndex}` : undefined;
  const isPreviewActive = value !== "";

  return (
    <div className="account-dropdown-preview view-as-select" ref={containerRef} onKeyDown={handleKeyDown}>
      <span id={labelId} className="muted-xs view-as-label">
        {labelText}
      </span>
      <button
        ref={triggerRef}
        id="view-as-select"
        type="button"
        role="combobox"
        aria-labelledby={labelId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        className={`view-as-trigger ${open ? "is-open" : ""} ${isPreviewActive ? "is-active" : ""}`}
        onClick={() => {
          if (open) {
            setOpen(false);
          } else {
            openPanel(selectedIndex);
          }
        }}
      >
        <span className="view-as-trigger-content">
          <span className="view-as-trigger-text">{selectedOption?.label}</span>
          {selectedOption?.badge && (
            <span className={`view-as-pill view-as-pill-${selectedOption.badge.tone}`}>
              {selectedOption.badge.label}
            </span>
          )}
        </span>
        <ChevronDownIcon size={14} className={`view-as-chevron ${open ? "is-open" : ""}`} />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-labelledby={labelId}
          className="view-as-panel"
        >
          <div className="view-as-preset-list" role="group" aria-label={labelText}>
            {presetOptions.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === activeIndex;
              return (
                <button
                  key={opt.value || "__off__"}
                  id={`${listboxId}-opt-${idx}`}
                  ref={(el) => {
                    optionRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  tabIndex={-1}
                  className={`view-as-option ${isSelected ? "is-selected" : ""} ${isHighlighted ? "is-highlighted" : ""}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => commitOption(opt)}
                >
                  <span className="view-as-option-name">{opt.label}</span>
                  {isSelected && <CheckIcon size={13} className="view-as-check" />}
                </button>
              );
            })}
          </div>

          {memberOptions.length > 0 && (
            <div className="view-as-member-group" role="group" aria-label={specificMembersHeading}>
              <div className="view-as-group-label">{specificMembersHeading}</div>
              <div
                className={`view-as-member-scroll ${memberOptions.length > 5 ? "is-scrollable" : ""}`}
                data-member-count={memberOptions.length}
              >
                {memberOptions.map((opt, memberIdx) => {
                  const flatIdx = presetOptions.length + memberIdx;
                  const isSelected = opt.value === value;
                  const isHighlighted = flatIdx === activeIndex;
                  return (
                    <button
                      key={opt.value}
                      id={`${listboxId}-opt-${flatIdx}`}
                      ref={(el) => {
                        optionRefs.current[flatIdx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      tabIndex={-1}
                      className={`view-as-option view-as-member-option ${isSelected ? "is-selected" : ""} ${isHighlighted ? "is-highlighted" : ""}`}
                      onMouseEnter={() => setActiveIndex(flatIdx)}
                      onClick={() => commitOption(opt)}
                    >
                      <span className="view-as-option-name">{opt.label}</span>
                      <span className="view-as-option-meta">
                        {opt.badge && (
                          <span className={`view-as-pill view-as-pill-${opt.badge.tone}`}>
                            {opt.badge.label}
                          </span>
                        )}
                        {isSelected && <CheckIcon size={13} className="view-as-check" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
