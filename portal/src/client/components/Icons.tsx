import React from "react";

interface IconProps {
  size?: number;
  className?: string;
}

const baseProps = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  "aria-hidden": true as const,
  className: className ? `svg-icon ${className}` : "svg-icon"
});

export function AppleIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} fill="currentColor">
      <path d="M16.365 12.66c-.022-2.203 1.797-3.268 1.88-3.32-1.028-1.503-2.625-1.708-3.19-1.732-1.353-.138-2.655.803-3.343.803-.7 0-1.766-.784-2.909-.762-1.49.022-2.87.87-3.634 2.202-1.558 2.7-.397 6.695 1.11 8.882.74 1.07 1.62 2.27 2.772 2.226 1.116-.045 1.538-.718 2.888-.718 1.347 0 1.73.718 2.905.694 1.203-.02 1.963-1.088 2.695-2.162.852-1.24 1.2-2.444 1.22-2.507-.027-.012-2.37-.91-2.394-3.606zM14.17 6.195c.612-.742 1.026-1.77.912-2.795-.883.036-1.958.59-2.592 1.33-.565.654-1.06 1.703-.928 2.707.986.076 1.994-.5 2.608-1.242z" />
    </svg>
  );
}

export function LinuxIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} fill="currentColor">
      <path fillRule="evenodd" d="M12 2.2c-2.3 0-3.7 1.9-3.7 4.4 0 1.2.2 2.1-.4 3.2-.9 1.6-2.7 3.4-2.7 6 0 1 .3 1.8.9 2.4-.5.5-1.4.8-2.1 1.3-.5.4-.2 1 .5 1.2 1.2.3 2.6.3 3.4 1.1.5.5 1.2.6 1.9.4.5-.1.9-.5 1.5-.5h2.4c.6 0 1 .4 1.5.5.7.2 1.4.1 1.9-.4.8-.8 2.2-.8 3.4-1.1.7-.2 1-.8.5-1.2-.7-.5-1.6-.8-2.1-1.3.6-.6.9-1.4.9-2.4 0-2.6-1.8-4.4-2.7-6-.6-1.1-.4-2-.4-3.2 0-2.5-1.4-4.4-3.7-4.4zM10.3 6c.5 0 .9.6.9 1.3s-.4 1.3-.9 1.3-.9-.6-.9-1.3.4-1.3.9-1.3zm3.4 0c.5 0 .9.6.9 1.3s-.4 1.3-.9 1.3-.9-.6-.9-1.3.4-1.3.9-1.3zM12 9c1 0 2 .6 2 1.1 0 .6-1 1.2-2 1.2s-2-.6-2-1.2C10 9.6 11 9 12 9z" />
    </svg>
  );
}

export function WindowsIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} fill="currentColor">
      <path d="M3 5.55 10.65 4.5v7.05H3V5.55zm8.55-1.18L21 3v8.55h-9.45V4.37zM3 12.45h7.65v7.05L3 18.45v-6zm8.55 0H21V21l-9.45-1.37v-7.18z" />
    </svg>
  );
}

export function LockIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="11" width="16" height="10" rx="2.2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

export function InfoTipIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 10.5v6" />
      <circle cx="12" cy="7.2" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function AlertIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <path d="M12 9v4.5" />
      <circle cx="12" cy="17" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function CopyIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

export function RefreshIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}

export function ShieldIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2.5 4.5 5.5v6c0 5.1 3.3 8.8 7.5 10 4.2-1.2 7.5-4.9 7.5-10v-6L12 2.5z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

export function SearchIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.6-3.6" />
    </svg>
  );
}

export function PackageIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="m12 2.5 8.5 4.75v9.5L12 21.5l-8.5-4.75v-9.5L12 2.5z" />
      <path d="M12 12 3.5 7.25M12 12l8.5-4.75M12 12v9.5" />
    </svg>
  );
}

export function UsersIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="3.5" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16.5 3.63a3.5 3.5 0 0 1 0 6.74" />
    </svg>
  );
}

export function WrenchIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    </svg>
  );
}

export function InboxIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 12h-6l-2 3h-4l-2-3H2" />
      <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </svg>
  );
}

export function UploadIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m17 8-5-5-5 5" />
      <path d="M12 3v12" />
    </svg>
  );
}

export function CheckIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

export function KeyIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="m11 12 9.5-9.5M17 6l3 3M14.5 8.5l2.5 2.5" />
    </svg>
  );
}

export function TrashIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    </svg>
  );
}

export function ClockIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 7v5l3.5 2" />
    </svg>
  );
}

export function ArrowUpIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
      <path d="m12 19V5M5 12l7-7 7 7" />
    </svg>
  );
}

export function ExternalLinkIcon({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </svg>
  );
}

export function RocketIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z" />
      <path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z" />
      <path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" />
    </svg>
  );
}

export function ListIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
    </svg>
  );
}

export function ChevronDownIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function HelpCircleIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9.5" />
      <path d="M9.4 9.3a2.7 2.7 0 0 1 5.1.9c0 1.8-2.5 2.2-2.5 3.8" />
      <circle cx="12" cy="17.2" r="0.85" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function ImageIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2.2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="m21 16-5-5-7 7" />
    </svg>
  );
}

export function SlidersIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
    </svg>
  );
}

export function EditIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

export function LogOutIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

export function SparklesIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="m12 3-1.9 5.1L5 10l5.1 1.9L12 17l1.9-5.1L19 10l-5.1-1.9L12 3Z" />
      <path d="M5 3v4M3 5h4M19 17v4M17 19h4" />
    </svg>
  );
}

export function ServerIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="6.5" rx="1.8" />
      <rect x="3" y="13.5" width="18" height="6.5" rx="1.8" />
      <circle cx="7" cy="7.25" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="7" cy="16.75" r="0.9" fill="currentColor" stroke="none" />
      <path d="M11 7.25h6M11 16.75h6" />
    </svg>
  );
}

export function BookOpenIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H10a2 2 0 0 1 2 2v15a2 2 0 0 0-2-2H4.5A2.5 2.5 0 0 0 2 20.5v-15z" />
      <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H14a2 2 0 0 0-2 2v15a2 2 0 0 1 2-2h5.5a2.5 2.5 0 0 1 2.5 2.5v-15z" />
    </svg>
  );
}




export function WifiOffIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="2" y1="2" x2="22" y2="22" />
      <path d="M8.5 16.5a5 5 0 0 1 7 0" />
      <path d="M2 8.82a15 15 0 0 1 4.17-2.65" />
      <path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76" />
      <path d="M16.85 11.25a10 10 0 0 1 2.22 1.68" />
      <path d="M5 12.86a10 10 0 0 1 5.17-2.8" />
      <line x1="12" y1="20" x2="12.01" y2="20" />
    </svg>
  );
}

export function CloseIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
      <line x1="6" y1="6" x2="18" y2="18" />
      <line x1="18" y1="6" x2="6" y2="18" />
    </svg>
  );
}

export function LinkSyncIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

export function ShareIcon({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
      <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
    </svg>
  );
}

