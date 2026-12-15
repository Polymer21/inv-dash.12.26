const denver: Intl.DateTimeFormatOptions = { timeZone: "America/Denver" };

function parts(iso: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-US", { ...denver, ...options }).formatToParts(new Date(iso));
}

function part(list: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes) {
  return list.find((entry) => entry.type === type)?.value ?? "";
}

/** "Dec 14, 2026, 8:05 PM MST" */
export function formatDataAsOf(iso: string) {
  const list = parts(iso, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short",
  });
  return `${part(list, "month")} ${part(list, "day")}, ${part(list, "year")}, ${part(list, "hour")}:${part(list, "minute")} ${part(list, "dayPeriod")} ${part(list, "timeZoneName")}`;
}

/** "Updated 8:05 PM" */
export function formatUpdated(iso: string) {
  const list = parts(iso, { hour: "numeric", minute: "2-digit", hour12: true });
  return `Updated ${part(list, "hour")}:${part(list, "minute")} ${part(list, "dayPeriod")}`;
}

export function formatSynced(iso: string, now: number) {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "Synced";
  const minutes = Math.max(0, Math.floor((now - then) / 60000));
  if (minutes < 1) return "Synced just now";
  if (minutes === 1) return "Synced 1 min ago";
  return `Synced ${minutes} min ago`;
}

export function formatUnits(value: number) {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(value);
}

export function formatAddress(address: { line1: string; city: string; state: string; zip: string }) {
  return `${address.line1}, ${address.city}, ${address.state} ${address.zip}`;
}
