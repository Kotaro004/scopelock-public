/** Frontera con el proveedor de identidad. La interfaz solo conoce este tipo. */
export interface AuthGateway {
  /** Falso cuando el entorno no tiene proveedor de identidad. */
  readonly configured: boolean;
  /**
   * Token vigente, renovado si hace falta. Null si no hay sesión. Lanza AuthError("unavailable") si
   * hay sesión pero no se pudo renovar por un fallo temporal: en ese caso no debe cerrarse.
   */
  getAccessToken(): Promise<string | null>;
  signIn(credentials: { email: string; password: string }): Promise<void>;
  signOut(): Promise<void>;
  /**
   * Avisa cuando la identidad cambia sin que lo pida esta vista: cierre u otro acceso en otra pestaña,
   * o renovación rechazada. Recibe null si ya no hay sesión. Devuelve la función para dejar de escuchar.
   */
  onIdentityChange(listener: (userId: string | null) => void): () => void;
}

export class AuthError extends Error {
  constructor(readonly code: "invalid_credentials" | "unavailable") {
    super(code);
    this.name = "AuthError";
  }
}

/** Un entorno sin proveedor no concede ninguna sesión. */
export const unconfiguredAuth: AuthGateway = {
  configured: false,
  getAccessToken: async () => null,
  signIn: async () => {
    throw new AuthError("unavailable");
  },
  signOut: async () => {},
  onIdentityChange: () => () => {},
};
