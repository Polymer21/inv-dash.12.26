import checkUrl from "../assets/icons/icon-check.svg";
import closeUrl from "../assets/icons/icon-close.svg";
import downloadUrl from "../assets/icons/icon-download.svg";
import dragUrl from "../assets/icons/icon-drag-handle.svg";
import plusUrl from "../assets/icons/icon-plus.svg";
import refreshUrl from "../assets/icons/icon-refresh.svg";
import removeUrl from "../assets/icons/icon-remove.svg";
import resetUrl from "../assets/icons/icon-reset.svg";
import searchUrl from "../assets/icons/icon-search.svg";
import sortUrl from "../assets/icons/icon-sort-desc.svg";
import xUrl from "../assets/icons/icon-x.svg";
import anchorUrl from "../assets/icons/tooltip-anchor.svg";

const urls = {
  check: checkUrl,
  close: closeUrl,
  download: downloadUrl,
  drag: dragUrl,
  plus: plusUrl,
  refresh: refreshUrl,
  remove: removeUrl,
  reset: resetUrl,
  search: searchUrl,
  sort: sortUrl,
  x: xUrl,
  anchor: anchorUrl,
} as const;

export function Icon({ name, size = 16 }: { name: keyof typeof urls; size?: 12 | 14 | 16 }) {
  return <img src={urls[name]} alt="" className={`icon-${size}`} draggable={false} />;
}

export function WorkspaceMark() {
  return (
    <svg className="mark" viewBox="0 0 28 28" aria-hidden="true">
      <rect width="28" height="28" rx="8" fill="#2563EB" />
      <rect x="6" y="6" width="6.5" height="6.5" rx="1.5" fill="#fff" />
      <rect x="15.5" y="6" width="6.5" height="6.5" rx="1.5" fill="#fff" />
      <rect x="6" y="15.5" width="6.5" height="6.5" rx="1.5" fill="#fff" />
      <rect x="15.5" y="15.5" width="6.5" height="6.5" rx="1.5" fill="#fff" />
    </svg>
  );
}

export function GridIcon({ outlined = false }: { outlined?: boolean }) {
  if (outlined) {
    return (
      <svg className="icon-16" viewBox="0 0 16 16" aria-hidden="true">
        <rect x="1.8" y="1.8" width="4.6" height="4.6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" />
        <rect x="9.6" y="1.8" width="4.6" height="4.6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" />
        <rect x="1.8" y="9.6" width="4.6" height="4.6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" />
        <rect x="9.6" y="9.6" width="4.6" height="4.6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    );
  }
  return (
    <svg className="icon-16" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1.5" y="1.5" width="5" height="5" rx="1.2" fill="currentColor" />
      <rect x="9.5" y="1.5" width="5" height="5" rx="1.2" fill="currentColor" />
      <rect x="1.5" y="9.5" width="5" height="5" rx="1.2" fill="currentColor" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="1.2" fill="currentColor" />
    </svg>
  );
}

export function Chevrons({ direction }: { direction: "left" | "right" }) {
  const d = direction === "left" ? "M9.2 3.2 5.4 8l3.8 4.8M5.6 3.2 1.8 8l3.8 4.8" : "M6.8 3.2 10.6 8 6.8 12.8M10.4 3.2 14.2 8l-3.8 4.8";
  return (
    <svg className="icon-16" viewBox="0 0 16 16" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function GearIcon() {
  return (
    <svg className="icon-16" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="2.1" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M8 1.6v1.5M8 12.9v1.5M1.6 8h1.5M12.9 8h1.5M3.3 3.3l1.1 1.1M11.6 11.6l1.1 1.1M12.7 3.3l-1.1 1.1M4.4 11.6l-1.1 1.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function WarningIcon() {
  return (
    <svg className="icon-14" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 2.1 14.3 13.4H1.7L8 2.1Z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M8 6.1v3.3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <circle cx="8" cy="11.3" r="0.7" fill="currentColor" />
    </svg>
  );
}
