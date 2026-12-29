import { type AuthGateway, unconfiguredAuth } from "./auth";
import { createRestClient, type ScopelockApi } from "./rest";

export type DemoAccount = { email: string; password: string; label: string; detail: string };

export type Runtime = {
  auth: AuthGateway;
  api: ScopelockApi;
  /** Solo existe con los datos ficticios de desarrollo y pruebas. */
  demo?: { accounts: DemoAccount[]; reset: () => void };
};

/**
 * Único punto de composición de la interfaz.
 *
 * Con las dos variables públicas de Supabase se usa el backend real. Los mocks exigen un build que no
 * sea de producción y que ninguna de las dos exista. El bundler sustituye NODE_ENV por su valor
 * literal, por lo que en producción esa rama y su import desaparecen del paquete.
 */
export async function loadRuntime(): Promise<Runtime> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (process.env.NODE_ENV !== "production" && !url && !key) {
    const { createMockRuntime } = await import("./mock/runtime");
    return createMockRuntime();
  }
  let auth = unconfiguredAuth;
  if (url && key) {
    const { createSupabaseAuth, isPublishableKey } = await import("./supabase-auth");
    if (isPublishableKey(key)) auth = createSupabaseAuth(url, key);
  }
  return { auth, api: createRestClient({ getAccessToken: () => auth.getAccessToken() }) };
}
