const DAY_MS = 86_400_000;

const money = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", useGrouping: "always" });
const dayFormat = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const instantFormat = new Intl.DateTimeFormat("es-ES", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** Formatea desde texto decimal para no perder céntimos en importes grandes. */
export function formatMoney(cents: number) {
  const digits = String(cents).padStart(3, "0");
  return money.format(`${digits.slice(0, -2)}.${digits.slice(-2)}` as Intl.StringNumericLiteral);
}

export const formatExtraMoney = (cents: number) => (cents === 0 ? "Sin coste" : `+${formatMoney(cents)}`);

export const formatDays = (days: number) =>
  `${new Intl.NumberFormat("es-ES", { useGrouping: "always" }).format(days)} ${days === 1 ? "día" : "días"}`;

export const formatExtraDays = (days: number) => (days === 0 ? "Mismo plazo" : `+${formatDays(days)}`);

/** Devuelve NaN si no es una fecha de calendario real en formato YYYY-MM-DD. */
export function parseDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const time = Date.parse(`${date}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(date) ? time : NaN;
}

export function formatDate(date: string) {
  const time = parseDate(date);
  return Number.isNaN(time) ? date : dayFormat.format(time);
}

/** Suma días naturales sin depender de la zona horaria del navegador. */
export const addDays = (date: string, days: number) =>
  new Date(parseDate(date) + days * DAY_MS).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string) => Math.round((parseDate(to) - parseDate(from)) / DAY_MS);

export const formatInstant = (instant: string) => instantFormat.format(new Date(instant));
