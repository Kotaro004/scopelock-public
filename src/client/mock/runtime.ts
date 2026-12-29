import { AuthError, type AuthGateway } from "../auth";
import { createRestClient } from "../rest";
import type { Runtime } from "../runtime";
import { createFixtures, DEMO_PASSWORD, type MockDb } from "./fixtures";
import { createMockFetch, type MockOperation, mockToken } from "./server";

/**
 * Los datos viven en localStorage (compartidos entre pestañas) y la sesión en sessionStorage (una por
 * pestaña). Así se puede abrir la agencia en una pestaña y el cliente en otra.
 *
 * Claves que usan las pruebas:
 *   scopelock.mock.fault    {"decideChange": 409} fuerza ese estado una vez
 *   scopelock.mock.latency  milisegundos de espera por petición
 */
const DB_KEY = "scopelock.mock.db.v1";
const SESSION_KEY = "scopelock.mock.session";
const FAULT_KEY = "scopelock.mock.fault";
const LATENCY_KEY = "scopelock.mock.latency";

function readDb(): MockDb {
  const stored = localStorage.getItem(DB_KEY);
  return stored ? (JSON.parse(stored) as MockDb) : createFixtures();
}

function takeFault(operation: MockOperation) {
  const faults = JSON.parse(localStorage.getItem(FAULT_KEY) ?? "{}") as Partial<Record<MockOperation, number>>;
  const status = faults[operation];
  if (status) {
    delete faults[operation];
    localStorage.setItem(FAULT_KEY, JSON.stringify(faults));
  }
  return status;
}

export function createMockRuntime(): Runtime {
  const auth: AuthGateway = {
    configured: true,
    getAccessToken: async () => sessionStorage.getItem(SESSION_KEY),
    signIn: async ({ email, password }) => {
      const user = readDb().users.find((candidate) => candidate.email === email.trim().toLowerCase());
      if (!user || password !== DEMO_PASSWORD) throw new AuthError("invalid_credentials");
      sessionStorage.setItem(SESSION_KEY, mockToken(user.id));
    },
    signOut: async () => sessionStorage.removeItem(SESSION_KEY),
    onIdentityChange: () => () => {},
  };

  return {
    auth,
    api: createRestClient({
      getAccessToken: auth.getAccessToken,
      fetch: createMockFetch({
        read: readDb,
        write: (db) => localStorage.setItem(DB_KEY, JSON.stringify(db)),
        takeFault,
        delay: () => Number(localStorage.getItem(LATENCY_KEY) ?? 200),
      }),
    }),
    demo: {
      accounts: createFixtures().users.map(({ email, label, detail }) => ({
        email,
        label,
        detail,
        password: DEMO_PASSWORD,
      })),
      reset: () => localStorage.removeItem(DB_KEY),
    },
  };
}
