"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, type ScopelockApi } from "../client/rest";
import { loadRuntime, type Runtime } from "../client/runtime";
import type { Me } from "../client/types";

type SessionState =
  | { status: "loading" }
  /**
   * `none`: no había sesión. `expired`: la API devolvió 401. `left`: la persona cerró sesión.
   * `ended`: terminó fuera de esta pestaña.
   */
  | { status: "signed-out"; reason: "none" | "expired" | "left" | "ended" }
  | { status: "signed-in"; me: Me }
  | { status: "failed"; error: ApiError };

type SessionContextValue = {
  state: SessionState;
  runtime: Runtime | undefined;
  signIn: (credentials: { email: string; password: string }) => Promise<void>;
  signOut: () => Promise<void>;
  retry: () => void;
  reportError: (error: unknown) => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export const toApiError = (error: unknown) =>
  error instanceof ApiError ? error : new ApiError("internal", "Error inesperado.");

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const [runtime, setRuntime] = useState<Runtime>();
  // Descarta respuestas de /me que lleguen después de cambiar o cerrar la sesión.
  const generation = useRef(0);

  const end = useCallback(async (active: Runtime, reason: "expired" | "left") => {
    generation.current += 1;
    await active.auth.signOut().catch(() => {});
    setState({ status: "signed-out", reason });
  }, []);

  const loadMe = useCallback(
    async (active: Runtime, quiet = false) => {
      const current = ++generation.current;
      try {
        const me = await active.api.getMe();
        if (current === generation.current) setState({ status: "signed-in", me });
      } catch (cause) {
        if (current !== generation.current) return;
        const error = toApiError(cause);
        if (error.code === "unauthorized") await end(active, "expired");
        else if (!quiet) setState({ status: "failed", error });
      }
    },
    [end],
  );

  useEffect(() => {
    let cancelled = false;
    let stopListening = () => {};
    void (async () => {
      const active = await loadRuntime();
      if (cancelled) return;
      stopListening = active.auth.onIdentityChange((userId) => {
        generation.current += 1;
        if (!userId) return setState({ status: "signed-out", reason: "ended" });
        // Otra persona ha entrado en este navegador: se retiran los datos de la anterior.
        setState({ status: "loading" });
        void loadMe(active);
      });
      const token = await active.auth.getAccessToken().catch(toApiError);
      if (cancelled) return;
      setRuntime(active);
      if (token instanceof ApiError) {
        // Hay sesión, pero no se pudo renovar: se conserva y se ofrece reintentar.
        setState({ status: "failed", error: new ApiError("network", "No se pudo renovar la sesión.") });
      } else if (token) await loadMe(active);
      else setState({ status: "signed-out", reason: "none" });
    })();
    return () => {
      cancelled = true;
      stopListening();
    };
  }, [loadMe]);

  const value = useMemo<SessionContextValue>(
    () => ({
      state,
      runtime,
      signIn: async (credentials) => {
        if (!runtime) return;
        await runtime.auth.signIn(credentials);
        await loadMe(runtime);
      },
      signOut: async () => {
        if (runtime) await end(runtime, "left");
      },
      retry: () => {
        if (!runtime) return;
        setState({ status: "loading" });
        void loadMe(runtime);
      },
      reportError: (error) => {
        if (!runtime || !(error instanceof ApiError)) return;
        if (error.code === "unauthorized") void end(runtime, "expired");
        // Un 404 puede indicar una membresía revocada: se comprueba en /me.
        if (error.code === "not_found") void loadMe(runtime, true);
      },
    }),
    [state, runtime, loadMe, end],
  );

  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession necesita SessionProvider");
  return session;
}

/** Solo para componentes dentro de RequireSession. */
export function useSignedIn() {
  const { state, runtime, reportError } = useSession();
  if (state.status !== "signed-in" || !runtime) throw new Error("useSignedIn necesita una sesión");
  return { me: state.me, api: runtime.api, reportError };
}

type Resource<T> = { data?: T; error?: ApiError; reload: () => Promise<void> };

/** Carga datos ligados a `key`. Al cambiar la clave nunca muestra datos de la anterior. */
export function useResource<T>(key: string, load: (api: ScopelockApi, signal?: AbortSignal) => Promise<T>): Resource<T> {
  const { api, reportError } = useSignedIn();
  const [state, setState] = useState<{ key: string; data?: T; error?: ApiError }>({ key: "" });
  const latest = useRef({ key, load, reportError });
  useEffect(() => {
    latest.current = { key, load, reportError };
  });

  const run = useCallback(
    async (signal?: AbortSignal) => {
      const { key: startedFor, load: loader } = latest.current;
      const isStale = () => signal?.aborted || latest.current.key !== startedFor;
      try {
        const data = await loader(api, signal);
        if (!isStale()) setState({ key: startedFor, data });
      } catch (error) {
        if (isStale()) return;
        setState({ key: startedFor, error: toApiError(error) });
        latest.current.reportError(error);
      }
    },
    [api],
  );

  useEffect(() => {
    const controller = new AbortController();
    void run(controller.signal);
    return () => controller.abort();
  }, [key, run]);

  const reload = useCallback(() => run(), [run]);
  return state.key === key ? { data: state.data, error: state.error, reload } : { reload };
}
