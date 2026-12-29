"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { DemoStrip, orgHome } from "./org-shell";
import { useSession, useSignedIn } from "./session";
import { Button, Loading } from "./ui";

export function Organizations() {
  const { me } = useSignedIn();
  const { signOut, retry } = useSession();
  const router = useRouter();
  const only = me.memberships.length === 1 ? me.memberships[0] : undefined;

  useEffect(() => {
    if (only) router.replace(orgHome(only));
  }, [only, router]);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="on-dark bg-bottle text-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-5 py-2 sm:px-8">
          <p className="wide font-bold tracking-wide">SCOPELOCK</p>
          <button type="button" onClick={() => void signOut()} className="min-h-11 rounded-md px-3 hover:bg-white/10">
            Cerrar sesión
          </button>
        </div>
      </header>
      <main id="contenido" className="mx-auto w-full max-w-3xl flex-1 px-5 py-12 sm:px-8 sm:py-20">
        {only ? (
          <Loading label="Abriendo tu organización" />
        ) : me.memberships.length === 0 ? (
          <div className="grid max-w-[55ch] justify-items-start gap-4">
            <h1 className="wide text-3xl font-semibold tracking-tight">Todavía no tienes acceso a ningún proyecto</h1>
            <p className="text-soft">
              Tu cuenta funciona, pero no pertenece a ninguna organización activa. Pide a tu agencia que te dé acceso y
              vuelve a comprobarlo.
            </p>
            <div className="mt-2 flex flex-wrap gap-3">
              <Button onClick={retry}>Volver a comprobar</Button>
              <Button variant="secondary" onClick={() => void signOut()}>
                Entrar con otra cuenta
              </Button>
            </div>
          </div>
        ) : (
          <>
            <h1 className="wide text-3xl font-semibold tracking-tight">Elige una organización</h1>
            <p className="mt-2 text-soft">Podrás cambiar desde la cabecera en cualquier momento.</p>
            <ul className="mt-8 border-b border-rule">
              {me.memberships.map((membership) => (
                <li key={membership.organization.id} className="border-t border-rule">
                  <Link
                    href={orgHome(membership)}
                    className="group flex min-h-20 items-center justify-between gap-6 py-4"
                  >
                    <span className="wide text-xl font-semibold text-bottle underline-offset-4 group-hover:underline">
                      {membership.organization.name}
                    </span>
                    <span className="text-right text-soft">
                      {membership.role === "agency" ? "Entras como agencia" : "Entras como cliente"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
      <DemoStrip />
    </div>
  );
}
