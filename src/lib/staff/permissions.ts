// Role model & permission matrix. Pure domain module (no I/O).

export const STAFF_ROLES = ["owner", "manager", "waiter", "host", "kitchen", "runner"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export type Permission =
  | "orders:read"
  | "orders:ack"
  | "orders:status_kitchen"
  | "orders:status_runner"
  | "orders:cancel_early"
  | "orders:override"
  | "vouchers:redeem"
  | "vouchers:manage"
  | "tables:read"
  | "tables:session"
  | "tables:manage"
  | "menu:86"
  | "menu:manage"
  | "customers:read"
  | "feedback:read"
  | "feedback:manage"
  | "messages:manage"
  | "analytics:read"
  | "data_requests:manage"
  | "audit:read"
  | "alerts:read"
  | "alerts:manage"
  | "alerts:call_manager"
  | "shift:read"
  | "shift:note"
  | "staff:manage"
  | "staff:manage_owner"
  | "settings:manage"
  | "budget:manage"
  | "secrets:rotate";

const ALL_PERMISSIONS: readonly Permission[] = [
  "orders:read",
  "orders:ack",
  "orders:status_kitchen",
  "orders:status_runner",
  "orders:cancel_early",
  "orders:override",
  "vouchers:redeem",
  "vouchers:manage",
  "tables:read",
  "tables:session",
  "tables:manage",
  "menu:86",
  "menu:manage",
  "customers:read",
  "feedback:read",
  "feedback:manage",
  "messages:manage",
  "analytics:read",
  "data_requests:manage",
  "audit:read",
  "alerts:read",
  "alerts:manage",
  "alerts:call_manager",
  "shift:read",
  "shift:note",
  "staff:manage",
  "staff:manage_owner",
  "settings:manage",
  "budget:manage",
  "secrets:rotate",
];

export const ROLE_PERMISSIONS: Record<StaffRole, ReadonlySet<Permission>> = {
  owner: new Set(ALL_PERMISSIONS),
  manager: new Set<Permission>([
    "orders:read",
    "orders:ack",
    "orders:status_kitchen",
    "orders:status_runner",
    "orders:cancel_early",
    "orders:override",
    "vouchers:redeem",
    "vouchers:manage",
    "tables:read",
    "tables:session",
    "tables:manage",
    "menu:86",
    "menu:manage",
    "customers:read",
    "feedback:read",
    "feedback:manage",
    "messages:manage",
    "analytics:read",
    "data_requests:manage",
    "audit:read",
    "alerts:read",
    "alerts:manage",
    "alerts:call_manager",
    "shift:read",
    "shift:note",
    "staff:manage",
  ]),
  waiter: new Set<Permission>([
    "orders:read",
    "orders:ack",
    "orders:status_kitchen",
    "orders:status_runner",
    "orders:cancel_early",
    "vouchers:redeem",
    "tables:read",
    "tables:session",
    "menu:86",
    "shift:read",
    "shift:note",
    "alerts:call_manager",
  ]),
  host: new Set<Permission>([
    "tables:read",
    "tables:session",
    "vouchers:redeem",
    "shift:read",
    "alerts:call_manager",
  ]),
  kitchen: new Set<Permission>([
    "orders:read",
    "orders:status_kitchen",
    "menu:86",
    "shift:read",
  ]),
  runner: new Set<Permission>([
    "orders:read",
    "orders:status_runner",
    "shift:read",
  ]),
};

/** Normalize legacy roles ('admin' -> 'owner', 'staff' -> 'waiter'). */
export function normalizeStaffRole(role: string | null | undefined): StaffRole | null {
  if (!role) return null;
  if (role === "admin") return "owner";
  if (role === "staff") return "waiter";
  return (STAFF_ROLES as readonly string[]).includes(role) ? (role as StaffRole) : null;
}

export function hasPermission(role: string | null | undefined, perm: Permission): boolean {
  const norm = normalizeStaffRole(role);
  if (!norm) return false;
  return ROLE_PERMISSIONS[norm].has(perm);
}
