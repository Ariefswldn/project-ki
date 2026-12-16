export type Role = "USER" | "ADMIN";

export type UserPayload = {
  id: number;
  email: string;
  role: Role;
  iat?: number;
  exp?: number;
};

// Membuat c.get("user") bertipe di semua route tanpa generic tambahan.
declare module "hono" {
  interface ContextVariableMap {
    user: UserPayload;
  }
}
