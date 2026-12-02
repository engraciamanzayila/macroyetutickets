export type Role = "admin" | "staff" | "promoter" | "operations_support" | "consumer_support" | "promoter_support";

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Administração",
  promoter: "Promotor",
  staff: "Portaria",
  operations_support: "Equipa de Operações (perfil antigo)",
  consumer_support: "Apoio ao cliente",
  promoter_support: "Apoio ao promotor",
};

/** Mantém os perfis de apoio separados; o papel antigo continua reconhecido por compatibilidade. */
export function normalizeRoles(roles: Role[]): Role[] {
  return [...new Set(roles)];
}

/** Uma conta com vários papéis entra no painel de maior prioridade, sem alternância de identidade. */
export function getPrimaryRole(roles: Role[]): Role | null {
  const normalized = normalizeRoles(roles);
  const priority: Role[] = ["admin", "promoter", "consumer_support", "promoter_support", "operations_support", "staff"];
  return priority.find((role) => normalized.includes(role)) ?? null;
}

/** Áreas internas explicitamente autorizadas por painel. Áreas desconhecidas são negadas. */
export const AREA_ROLES: Record<string, Role[]> = {
  "painel-admin": ["admin"],
  "painel-promotor": ["promoter"],
  "visao-geral": ["admin", "promoter", "consumer_support", "promoter_support", "operations_support"],
  eventos: ["admin", "promoter", "promoter_support", "operations_support"],
  "gestao-promotores": ["admin"],
  editor: ["promoter"],
  encomendas: ["admin", "promoter", "consumer_support", "operations_support"],
  portaria: ["promoter", "staff"],
  "livre-transito": ["promoter", "staff"],
  equipa: ["admin"],
  identidade: ["admin"],
  zoho: ["admin"],
  "bases-dados": ["admin"],
};

export function canOpen(pathname: string, roles: Role[]): boolean {
  const area = pathname.split("/").filter(Boolean)[0] ?? "";
  const allowed = AREA_ROLES[area];
  if (!allowed) return false;
  const primaryRole = getPrimaryRole(roles);
  return primaryRole !== null && allowed.includes(primaryRole);
}
