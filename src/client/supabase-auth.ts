import { createClient, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { AuthError, type AuthGateway } from "./auth";

export const SESSION_STORAGE_KEY = "scopelock.auth";

/** Solo admite claves publicables: descarta sb_secret_ y los JWT heredados, que pueden ser service_role. */
export const isPublishableKey = (key: string) => key.startsWith("sb_publishable_");

/** El SDK reintenta la renovación durante unos 30 s. Es demasiado para dejar la pantalla cargando. */
const TOKEN_TIMEOUT_MS = 10_000;

/**
 * Supabase se usa aquí solo para identidad. Los datos pasan siempre por la API REST de SCOPELOCK.
 * El SDK guarda la sesión de la persona en localStorage, la renueva y la sincroniza entre pestañas.
 */
export function createSupabaseAuth(url: string, publishableKey: string): AuthGateway {
  const listeners = new Set<(userId: string | null) => void>();
  let known: string | null = null;
  let ownOperation = false;

  function connect() {
    const { auth: client } = createClient(url, publishableKey, {
      auth: {
        storageKey: SESSION_STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: true,
        // Solo hay acceso con contraseña: ninguna URL puede iniciar una sesión.
        detectSessionInUrl: false,
      },
    });
    client.onAuthStateChange((event, session) => {
      const userId = session?.user.id ?? null;
      // La lectura inicial no es un cambio. Llega vacía también si falló la renovación por la red.
      if (event === "INITIAL_SESSION" && (!userId || !known)) {
        known = userId ?? known;
        return;
      }
      const changed = userId !== known;
      known = userId;
      // Se avisa fuera del callback: llamar al SDK desde dentro puede bloquear su cerrojo.
      if (changed && !ownOperation) setTimeout(() => listeners.forEach((listener) => listener(userId)));
    });
    return client;
  }

  let auth = connect();
  let mustReconnect = false;

  async function own<T>(operation: () => Promise<T>) {
    ownOperation = true;
    try {
      return await operation();
    } finally {
      ownOperation = false;
    }
  }

  return {
    configured: true,
    getAccessToken: async () => {
      if (mustReconnect) {
        // El SDK recuerda durante un minuto una renovación fallida: sin otro cliente, reintentar no serviría.
        mustReconnect = false;
        const previous = auth;
        auth = connect();
        await previous.dispose();
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new AuthError("unavailable")), TOKEN_TIMEOUT_MS);
      });
      try {
        const { data, error } = await Promise.race([auth.getSession(), timeout]);
        if (error && isAuthRetryableFetchError(error)) throw new AuthError("unavailable");
        return data.session?.access_token ?? null;
      } catch (error) {
        mustReconnect = true;
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },
    signIn: (credentials) =>
      own(async () => {
        const { error } = await auth.signInWithPassword(credentials);
        if (error) throw new AuthError(error.code === "invalid_credentials" ? "invalid_credentials" : "unavailable");
      }),
    signOut: () =>
      own(async () => {
        // `local` cierra este navegador, no los demás dispositivos. El SDK lo hace aunque no haya red.
        await auth.signOut({ scope: "local" });
      }),
    onIdentityChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
