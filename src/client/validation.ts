import { parseDate } from "./format";
import type { NewChange, NewProject } from "./types";

export type FieldErrors<T extends string> = Partial<Record<T, string>>;
export type Parsed<T, F extends string> = { value: T; errors?: undefined } | { value?: undefined; errors: FieldErrors<F> };

export const LIMITS = { title: 160, scope: 5000, reason: 1000, days: 3650 } as const;

/** Convierte "1.250,50" en céntimos enteros sin pasar por decimales. Devuelve un mensaje si no puede. */
export function parseEuros(input: string): number | string {
  const text = input.replace(/[\s€]/g, "");
  if (!text) return "Escribe un importe. Puede ser 0.";
  if (/^[-−]/.test(text)) return "El importe no puede ser negativo.";
  const spanish = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(text);
  const match = spanish ?? /^(\d+)\.(\d{1,2})$/.exec(text);
  if (!match) return "Escribe el importe en euros, por ejemplo 1.250,50.";
  const cents = BigInt(match[1]!.replaceAll(".", "") + (match[2] ?? "").padEnd(2, "0"));
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) return "El importe es demasiado grande.";
  return Number(cents);
}

export function parseDays(input: string): number | string {
  const text = input.trim();
  if (!text) return "Escribe los días. Puede ser 0.";
  if (/^[-−]/.test(text)) return "Los días no pueden ser negativos.";
  if (!/^\d+$/.test(text)) return "Escribe días completos, sin decimales.";
  const days = Number(text);
  return days > LIMITS.days ? "El máximo es 3.650 días." : days;
}

export function checkText(input: string, max: number, missing: string) {
  if (!input.trim()) return missing;
  // Los límites de JSON Schema cuentan puntos de código, no unidades UTF-16.
  if ([...input.trim()].length > max) return `El máximo es de ${max.toLocaleString("es-ES", { useGrouping: "always" })} caracteres.`;
  return undefined;
}

export const checkReason = (input: string) =>
  checkText(input, LIMITS.reason, "Explica el motivo para que la agencia pueda replantear la propuesta.");

const compact = <F extends string>(errors: FieldErrors<F>) =>
  Object.fromEntries(Object.entries(errors).filter(([, message]) => message)) as FieldErrors<F>;

export type ProjectField = "name" | "clientId" | "budget" | "dueDate";

export function parseProject(input: Record<ProjectField, string>): Parsed<NewProject, ProjectField> {
  const budget = parseEuros(input.budget);
  const errors = compact<ProjectField>({
    name: checkText(input.name, LIMITS.title, "Escribe el nombre del proyecto."),
    clientId: input.clientId ? undefined : "Elige un cliente.",
    budget: typeof budget === "string" ? budget : undefined,
    dueDate: Number.isNaN(parseDate(input.dueDate)) ? "Elige una fecha de entrega válida." : undefined,
  });
  if (Object.keys(errors).length || typeof budget === "string") return { errors };
  return {
    value: { name: input.name.trim(), clientId: input.clientId, baseBudgetCents: budget, baseDueDate: input.dueDate },
  };
}

export type ChangeField = "title" | "scope" | "extra" | "days";

export function parseChange(input: Record<ChangeField, string>): Parsed<NewChange, ChangeField> {
  const extra = parseEuros(input.extra);
  const days = parseDays(input.days);
  const errors = compact<ChangeField>({
    title: checkText(input.title, LIMITS.title, "Escribe un título."),
    scope: checkText(input.scope, LIMITS.scope, "Describe qué trabajo se añade o cambia."),
    extra: typeof extra === "string" ? extra : undefined,
    days: typeof days === "string" ? days : undefined,
  });
  if (Object.keys(errors).length || typeof extra === "string" || typeof days === "string") return { errors };
  return { value: { title: input.title.trim(), scope: input.scope.trim(), extraCents: extra, extraDays: days } };
}
