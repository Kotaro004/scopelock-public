"use client";

import type { ApiError } from "../client/rest";
import { Button, ButtonLink } from "./ui";

type Copy = { title: string; body: string; retry: boolean };

const NOT_FOUND: Copy = {
  title: "No encontramos lo que buscas",
  body: "Puede que no exista o que ya no tengas acceso. Si esperabas verlo, pide que revisen tu acceso.",
  retry: false,
};

const INTERNAL: Copy = {
  title: "No se pudo cargar esta página",
  body: "Ha fallado algo en el servidor. Tus datos no han cambiado.",
  retry: true,
};

const COPY: Record<ApiError["code"], Copy> = {
  bad_request: NOT_FOUND,
  not_found: NOT_FOUND,
  forbidden: {
    title: "Tu rol no permite entrar aquí",
    body: "Esta página está reservada a la agencia. Puedes seguir consultando tus proyectos y solicitudes.",
    retry: false,
  },
  unauthorized: { title: "Tu sesión ha caducado", body: "Vuelve a entrar para continuar.", retry: false },
  network: {
    title: "No hay conexión con SCOPELOCK",
    body: "Comprueba tu conexión a internet y vuelve a intentarlo.",
    retry: true,
  },
  conflict: INTERNAL,
  invalid: INTERNAL,
  internal: INTERNAL,
};

export function ErrorView({ code, onRetry }: { code: ApiError["code"]; onRetry?: () => void }) {
  const { title, body, retry } = COPY[code];
  return (
    <section role="alert" className="grid max-w-[60ch] justify-items-start gap-3 py-10">
      <h1 className="wide text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="text-soft">{body}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        {retry && onRetry && <Button onClick={onRetry}>Reintentar</Button>}
        <ButtonLink href="/organizaciones" variant="secondary">
          Ir al inicio
        </ButtonLink>
      </div>
    </section>
  );
}

/** Texto para un error que ocurre al enviar un formulario, sin salir de él. */
export function actionErrorText(error: ApiError, action: string) {
  switch (error.code) {
    case "invalid":
      return `No se pudo ${action}: el servidor no admite alguno de los datos. ${error.message} Revísalos y vuelve a intentarlo.`;
    case "network":
      return `No se pudo confirmar si se llegó a ${action}. Comprueba tu conexión y consulta el proyecto antes de repetirlo.`;
    case "forbidden":
      return `Tu rol no permite ${action}.`;
    case "not_found":
      return `No se pudo ${action}: ya no existe o has perdido el acceso.`;
    default:
      return `No se pudo ${action}. Vuelve a intentarlo dentro de un momento.`;
  }
}
