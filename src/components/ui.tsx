"use client";

import Link from "next/link";
import {
  type ButtonHTMLAttributes,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
} from "react";
import type { ChangeStatus } from "../client/types";

const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 py-2 text-center font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60";
const VARIANT = {
  primary: "bg-bottle text-white hover:bg-bottle-deep",
  secondary: "border border-edge bg-sheet text-ink hover:bg-desk",
  danger: "border border-brick bg-sheet text-brick hover:bg-brick-wash",
};
type Variant = keyof typeof VARIANT;

export function Button({
  variant = "primary",
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type={type} className={`${BUTTON} ${VARIANT[variant]} ${className}`} {...props} />;
}

export function ButtonLink({
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={`${BUTTON} ${VARIANT[variant]} ${className}`} {...props} />;
}

export function TextLink({ className = "", ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      className={`rounded-sm font-semibold text-bottle underline decoration-bottle/35 underline-offset-4 hover:decoration-bottle ${className}`}
      {...props}
    />
  );
}

/** El dibujo repite lo que dice el texto para que el estado no dependa del color. */
const STATUS: Record<ChangeStatus, { agency: string; client: string; className: string; icon: ReactNode }> = {
  draft: {
    agency: "Borrador",
    client: "Borrador",
    className: "bg-desk text-soft",
    icon: <circle cx="8" cy="8" r="5.5" strokeDasharray="2.4 2.2" />,
  },
  submitted: {
    agency: "Pendiente del cliente",
    client: "Pendiente de tu decisión",
    className: "bg-ochre-wash text-ochre",
    icon: (
      <>
        <circle cx="8" cy="8" r="5.5" />
        <path d="M8 5v3.2l2 1.3" />
      </>
    ),
  },
  approved: {
    agency: "Aprobado",
    client: "Aprobado",
    className: "bg-approved-wash text-bottle",
    icon: <path d="m3 8.5 3.2 3.2L13 4.8" />,
  },
  rejected: {
    agency: "Rechazado",
    client: "Rechazado",
    className: "bg-brick-wash text-brick",
    icon: <path d="m4 4 8 8m0-8-8 8" />,
  },
};

export function Status({ status, role }: { status: ChangeStatus; role: "agency" | "client" }) {
  const { className, icon, [role]: label } = STATUS[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-sm font-medium ${className}`}>
      <svg viewBox="0 0 16 16" className="size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        {icon}
      </svg>
      {label}
    </span>
  );
}

const TONE = {
  success: "border-bottle bg-approved-wash text-bottle-deep",
  error: "border-brick bg-brick-wash text-brick",
  info: "border-ochre bg-ochre-wash text-ochre",
};

export function Notice({
  tone,
  children,
  ref,
}: {
  tone: keyof typeof TONE;
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-md border px-4 py-3 ${TONE[tone]}`}
    >
      {children}
    </div>
  );
}

export type FieldControl = {
  id: string;
  "aria-invalid": boolean;
  "aria-describedby": string | undefined;
  className: string;
};

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: (control: FieldControl) => ReactNode;
}) {
  const id = useId();
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {children({
        id,
        "aria-invalid": Boolean(error),
        "aria-describedby": describedBy,
        className: `min-h-11 w-full rounded-md border bg-sheet px-3 py-2 text-base ${
          error ? "border-brick outline-brick" : "border-edge"
        }`,
      })}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-brick">
          {error}
        </p>
      )}
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-soft">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Lleva el foco al primer campo con error cada vez que `errors` cambia. */
export function useFocusFirstError(errors: object) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (Object.keys(errors).length) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);
  return form;
}

export function ActionDialog({
  open,
  title,
  confirmLabel,
  busyLabel,
  variant = "primary",
  busy,
  error,
  formRef,
  onConfirm,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  confirmLabel: string;
  busyLabel: string;
  variant?: Variant;
  busy: boolean;
  error?: string;
  formRef?: Ref<HTMLFormElement>;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    // showModal retiene el foco dentro y close lo devuelve al botón que abrió el diálogo.
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // Escape cierra a través del estado, igual que Cancelar.
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClose={() => {
        // close llega con retraso: si el diálogo ya se ha vuelto a abrir, no debe cerrarlo.
        if (!dialog.current?.open) onClose();
      }}
      className="m-auto w-[min(32rem,calc(100%-2rem))] rounded-xl bg-sheet p-6 text-ink sm:p-8"
    >
      <form
        ref={formRef}
        noValidate
        className="grid gap-5"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (!busy) onConfirm();
        }}
      >
        <h2 id={titleId} className="wide text-xl font-semibold">
          {title}
        </h2>
        {children}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant={variant} disabled={busy}>
            {busy ? busyLabel : confirmLabel}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

export function Loading({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <div role="status" className="grid gap-4">
      <span className="sr-only">{label}</span>
      <div className="skeleton h-9 w-64 max-w-full" />
      <div className="mt-4 grid gap-3">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="skeleton h-14" />
        ))}
      </div>
    </div>
  );
}

export function PageTitle({ children, back }: { children: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="grid gap-3">
      {back && (
        <p>
          <TextLink href={back.href}>
            <span aria-hidden>‹ </span>
            {back.label}
          </TextLink>
        </p>
      )}
      <h1 className="wide text-3xl leading-tight font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-4xl">
        {children}
      </h1>
    </div>
  );
}

export function Message({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid max-w-[60ch] justify-items-start gap-3 py-8">
      <h2 className="wide text-xl font-semibold">{title}</h2>
      <div className="text-soft">{children}</div>
      {action && <div className="mt-2 flex flex-wrap gap-3">{action}</div>}
    </div>
  );
}
