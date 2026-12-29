"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { AuthError } from "../client/auth";
import { ErrorView } from "./error-view";
import { DemoStrip, orgHome } from "./org-shell";
import { useSession } from "./session";
import { Button, Field, Notice, useFocusFirstError } from "./ui";

type Errors = { email?: string; password?: string };

function returnPath() {
  const path = new URLSearchParams(window.location.search).get("volver");
  return path?.startsWith("/o/") ? path : undefined;
}

/** Ejemplo de aceptación de docs/PRODUCT.md. */
const EXAMPLE = [
  { label: "Original", money: "2.000,00 €", date: "10 may" },
  { label: "Fichas de producto", money: "+350,00 €", date: "+3 días" },
];

export function SignIn() {
  const { state, runtime, signIn, retry } = useSession();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const form = useFocusFirstError(errors);

  useEffect(() => {
    if (state.status !== "signed-in") return;
    const [first, ...others] = state.me.memberships;
    router.replace(returnPath() ?? (first && !others.length ? orgHome(first) : "/organizaciones"));
  }, [state, router]);

  async function enter(credentials: { email: string; password: string }) {
    setBusy(true);
    setFailure("");
    try {
      await signIn(credentials);
    } catch (error) {
      setFailure(
        error instanceof AuthError && error.code === "invalid_credentials"
          ? "El correo o la contraseña no coinciden. Revísalos y vuelve a intentarlo."
          : "Ahora mismo no se puede iniciar sesión. Vuelve a intentarlo dentro de un momento.",
      );
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const found: Errors = {};
    if (!/^\S+@\S+$/.test(email.trim())) found.email = "Escribe tu correo, por ejemplo nombre@empresa.com.";
    if (!password) found.password = "Escribe tu contraseña.";
    setErrors(found);
    if (!Object.keys(found).length) void enter({ email: email.trim(), password });
  }

  const waiting = state.status === "loading" || state.status === "signed-in";
  const unavailable = runtime && !runtime.auth.configured;

  return (
    <div className="flex min-h-dvh flex-col">
      <main className="grid flex-1 lg:grid-cols-2">
        <section className="on-dark flex flex-col justify-between gap-14 bg-bottle px-5 py-8 text-white sm:px-10 lg:p-14">
          <h1 className="wide text-xl font-bold tracking-wide">SCOPELOCK</h1>
          <div className="grid max-w-xl gap-10">
            <p className="wide text-3xl leading-[1.12] font-semibold tracking-tight text-balance sm:text-5xl">
              Cada cambio de alcance, acordado antes de empezar
            </p>
            <figure className="hidden sm:block">
              <figcaption className="mb-3 text-white/80">Ejemplo de un proyecto con un cambio aprobado</figcaption>
              <dl className="text-lg">
                {EXAMPLE.map(({ label, money, date }) => (
                  <div key={label} className="grid grid-cols-[1fr_auto_5rem] gap-x-6 border-t border-white/25 py-3">
                    <dt>{label}</dt>
                    <dd className="text-right">{money}</dd>
                    <dd className="text-right">{date}</dd>
                  </div>
                ))}
                <div className="wide grid grid-cols-[1fr_auto_5rem] gap-x-6 border-t-4 border-double border-white py-3 font-semibold">
                  <dt>Vigente</dt>
                  <dd className="text-right">2.350,00 €</dd>
                  <dd className="text-right">13 may</dd>
                </div>
              </dl>
            </figure>
          </div>
          <p className="hidden max-w-md text-white/80 lg:block">
            La agencia propone, el cliente decide y el historial conserva quién aprobó cada euro y cada día.
          </p>
        </section>

        <section className="flex items-center px-5 py-10 sm:px-10 lg:p-14">
          <div className="mx-auto grid w-full max-w-sm gap-6">
            <h2 className="wide text-2xl font-semibold tracking-tight">Entrar</h2>
            {state.status === "signed-out" && state.reason === "expired" && (
              <Notice tone="info">Tu sesión ha caducado. Vuelve a entrar para continuar.</Notice>
            )}
            {state.status === "signed-out" && state.reason === "ended" && (
              <Notice tone="info">La sesión se ha cerrado. Vuelve a entrar para continuar.</Notice>
            )}
            {unavailable && (
              <Notice tone="info">El inicio de sesión todavía no está configurado en este entorno.</Notice>
            )}
            {failure && <Notice tone="error">{failure}</Notice>}
            {state.status === "failed" ? (
              <ErrorView code={state.error.code} onRetry={retry} />
            ) : (
              // method="post" evita que un envío sin JavaScript ponga la contraseña en la URL.
              <form ref={form} method="post" noValidate onSubmit={submit} className="grid gap-5">
                <Field label="Correo" error={errors.email}>
                  {(control) => (
                    <input
                      {...control}
                      name="email"
                      type="email"
                      autoComplete="username"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                    />
                  )}
                </Field>
                <Field label="Contraseña" error={errors.password}>
                  {(control) => (
                    <input
                      {...control}
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  )}
                </Field>
                <Button type="submit" disabled={busy || waiting || !runtime || unavailable}>
                  {busy ? "Entrando…" : "Entrar"}
                </Button>
              </form>
            )}
            {runtime?.demo && (
              <section aria-labelledby="cuentas-ficticias" className="border-t border-rule pt-5">
                <h3 id="cuentas-ficticias" className="font-semibold">
                  Cuentas ficticias
                </h3>
                <ul className="mt-2">
                  {runtime.demo.accounts.map((account) => (
                    <li key={account.email}>
                      <button
                        type="button"
                        disabled={busy || waiting}
                        onClick={() => void enter(account)}
                        className="-mx-2 grid min-h-11 w-[calc(100%+1rem)] rounded-md px-2 py-1.5 text-left hover:bg-desk"
                      >
                        <span className="font-medium text-bottle">{account.label}</span>
                        <span className="text-sm text-soft">{account.detail}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </section>
      </main>
      <DemoStrip />
    </div>
  );
}
