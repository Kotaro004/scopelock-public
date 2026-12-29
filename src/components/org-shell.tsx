"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import type { Membership } from "../client/types";
import { ErrorView } from "./error-view";
import { useSession, useSignedIn } from "./session";
import { Loading } from "./ui";

export const orgHome = (membership: Membership) =>
  `/o/${membership.organization.id}/${membership.role === "agency" ? "proyectos" : "solicitudes"}`;

const roleLabel = (membership: Membership) => (membership.role === "agency" ? "Agencia" : "Cliente");

export function RequireSession({ children }: { children: ReactNode }) {
  const { state, retry } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const reason = state.status === "signed-out" ? state.reason : undefined;

  useEffect(() => {
    // Solo se conserva el destino de quien llega sin sesión. Al caducar se descarta la selección.
    if (reason === "none" && pathname.startsWith("/o/")) router.replace(`/?volver=${encodeURIComponent(pathname)}`);
    else if (reason) router.replace("/");
  }, [reason, pathname, router]);

  if (state.status === "signed-in") return children;
  return (
    <main id="contenido" className="mx-auto w-full max-w-6xl px-5 py-12 sm:px-8">
      {state.status === "failed" ? (
        <ErrorView code={state.error.code} onRetry={retry} />
      ) : (
        <Loading label="Comprobando tu sesión" />
      )}
    </main>
  );
}

export function DemoStrip() {
  const { runtime } = useSession();
  if (!runtime?.demo) return null;
  const { reset } = runtime.demo;
  return (
    <aside aria-label="Entorno de desarrollo" className="border-t border-rule text-sm text-soft">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 sm:px-8">
        <span>Entorno de desarrollo con datos ficticios.</span>
        <button
          type="button"
          className="min-h-8 rounded-sm font-semibold underline underline-offset-4"
          onClick={() => {
            reset();
            window.location.reload();
          }}
        >
          Restablecer datos
        </button>
      </div>
    </aside>
  );
}

function OrgSwitcher({ current }: { current: Membership }) {
  const { me } = useSignedIn();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open]);

  const name = (
    <>
      <span className="truncate font-semibold">{current.organization.name}</span>
      <span className="text-sm text-white/80 max-sm:sr-only">{roleLabel(current)}</span>
    </>
  );
  if (me.memberships.length < 2) {
    return <p className="flex min-w-0 items-baseline gap-2 max-sm:order-3 max-sm:flex-1">{name}</p>;
  }

  return (
    <div
      ref={root}
      className="relative min-w-0 max-sm:order-3 max-sm:flex-1"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        setOpen(false);
        trigger.current?.focus();
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls="cambiar-organizacion"
        onClick={() => setOpen(!open)}
        className="flex min-h-11 max-w-full items-center gap-2 rounded-md px-2 hover:bg-white/10 max-sm:-ml-2"
      >
        <span className="sr-only">Cambiar de organización. Actual: </span>
        {name}
        <svg viewBox="0 0 12 12" className="size-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <path d="m2 4 4 4 4-4" />
        </svg>
      </button>
      <ul
        id="cambiar-organizacion"
        hidden={!open}
        className="absolute left-0 z-20 mt-2 w-72 max-w-[calc(100vw-2.5rem)] rounded-lg border border-rule bg-sheet p-1.5 text-ink shadow-[0_12px_32px_-8px_rgb(11_50_39/0.35)]"
      >
        {me.memberships.map((membership) => {
          const isCurrent = membership.organization.id === current.organization.id;
          return (
            <li key={membership.organization.id}>
              <Link
                href={orgHome(membership)}
                aria-current={isCurrent ? "true" : undefined}
                onClick={() => setOpen(false)}
                className="flex min-h-11 items-center justify-between gap-3 rounded px-3 py-2 outline-bottle! hover:bg-desk aria-[current]:bg-approved-wash"
              >
                <span className="font-semibold">{membership.organization.name}</span>
                <span className="text-sm text-soft">{roleLabel(membership)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const MembershipContext = createContext<Membership | null>(null);

export function useMembership() {
  const membership = useContext(MembershipContext);
  if (!membership) throw new Error("useMembership necesita OrgShell");
  return membership;
}

export function OrgShell({ orgId, children }: { orgId: string; children: ReactNode }) {
  const { signOut } = useSession();
  const { me } = useSignedIn();
  const pathname = usePathname();
  const membership = me.memberships.find((item) => item.organization.id === orgId);

  const links =
    membership?.role === "client"
      ? [
          { href: `/o/${orgId}/solicitudes`, label: "Pendientes" },
          { href: `/o/${orgId}/proyectos`, label: "Proyectos" },
        ]
      : membership
        ? [{ href: `/o/${orgId}/proyectos`, label: "Proyectos" }]
        : [];

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#contenido"
        className="sr-only z-30 rounded-md bg-sheet px-4 py-3 font-semibold text-bottle focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Saltar al contenido
      </a>
      <header className="on-dark bg-bottle text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 px-5 sm:gap-x-6 py-2 sm:px-8">
          <Link href="/organizaciones" className="wide flex min-h-11 items-center rounded-sm font-bold tracking-wide">
            SCOPELOCK
          </Link>
          {membership && <OrgSwitcher key={orgId} current={membership} />}
          <nav aria-label="Principal" className="flex gap-1 max-sm:order-4 max-sm:-mr-3 sm:ml-auto">
            {links.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                aria-current={pathname === href ? "page" : pathname.startsWith(`${href}/`) ? "true" : undefined}
                className="flex min-h-11 items-center rounded-md px-3 decoration-2 underline-offset-8 hover:bg-white/10 aria-[current]:font-semibold aria-[current]:underline"
              >
                {label}
              </Link>
            ))}
          </nav>
          <span aria-hidden className="order-2 h-0 basis-full sm:hidden" />
          <button
            type="button"
            onClick={() => void signOut()}
            className="min-h-11 rounded-md px-3 hover:bg-white/10 max-sm:order-1 max-sm:-mr-3 max-sm:ml-auto sm:-mr-3"
          >
            Cerrar sesión
          </button>
        </div>
      </header>
      <main id="contenido" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 outline-none sm:px-8 sm:py-12">
        {membership ? (
          <MembershipContext value={membership}>{children}</MembershipContext>
        ) : (
          <ErrorView code="not_found" />
        )}
      </main>
      <DemoStrip />
    </div>
  );
}

export function OrgHomeRedirect() {
  const membership = useMembership();
  const router = useRouter();
  useEffect(() => router.replace(orgHome(membership)), [membership, router]);
  return <Loading label="Abriendo la organización" />;
}
