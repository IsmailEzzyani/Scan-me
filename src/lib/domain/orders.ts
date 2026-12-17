// Order acknowledgement, status pipeline & escalation. (spec section 10 + Phase 0.3)

import { normalizeStaffRole, type StaffRole } from "@/lib/staff/permissions";

export type OrderStatus = "received" | "acknowledged" | "preparing" | "served" | "delivered" | "cancelled";

export const ORDER_STATUS_FLOW: readonly OrderStatus[] = [
  "received",
  "acknowledged",
  "preparing",
  "served",
  "delivered",
] as const;

export function normalizeOrderStatus(status: string): OrderStatus {
  if (status === "new") return "received";
  if (["received", "acknowledged", "preparing", "served", "delivered", "cancelled"].includes(status)) {
    return status as OrderStatus;
  }
  return "received";
}

/**
 * Allowed transitions:
 * - received -> acknowledged -> preparing -> served -> delivered
 * - owner/manager can override to any status
 * - waiter can ack, move forward, and cancel BEFORE preparing (received | acknowledged)
 * - kitchen can move acknowledged -> preparing -> served
 * - runner can move served -> delivered (or preparing -> served)
 */
export function canTransitionOrderStatus(roleInput: string | null | undefined, fromRaw: string, to: OrderStatus): boolean {
  const role: StaffRole | null = normalizeStaffRole(roleInput);
  if (!role) return false;
  const from = normalizeOrderStatus(fromRaw);
  if (from === to) return true;
  if (role === "owner" || role === "manager") return true;
  if (to === "cancelled") {
    return role === "waiter" && (from === "received" || from === "acknowledged");
  }
  if (from === "cancelled" || from === "delivered") return false;

  const fromIdx = ORDER_STATUS_FLOW.indexOf(from);
  const toIdx = ORDER_STATUS_FLOW.indexOf(to);
  if (toIdx <= fromIdx) return false;

  if (role === "waiter") return true;
  if (role === "kitchen") return to === "preparing" || to === "served";
  if (role === "runner") return to === "served" || to === "delivered";
  return false;
}

// staff acknowledge keywords (multilingual): "OK <order#>", Arabic تم, French REÇU
export const ACK_KEYWORDS = ["OK", "تم", "REÇU", "RECU"] as const;

export interface AckParseResult {
  matched: boolean;
  keyword?: string;
  orderNumber?: number;
}

/**
 * Parse an inbound staff message for acknowledgement.
 * Accepts "OK 123", "OK123", "تم 123", "REÇU 123", "RECU 123". Case-insensitive.
 */
export function parseAcknowledgement(text: string): AckParseResult {
  const raw = text.trim();
  for (const kw of ACK_KEYWORDS) {
    const re = new RegExp(`(^|\\s)${escapeRe(kw)}(\\s|#)?\\s*(\\d+)?\\s*$`, "iu");
    const m = raw.match(re);
    if (m) {
      const num = m[3] ? parseInt(m[3], 10) : undefined;
      return { matched: true, keyword: kw, orderNumber: num };
    }
  }
  return { matched: false };
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ---------- Escalation ----------
export interface EscalationInputs {
  status: OrderStatus | "new";
  submittedAt: Date;
  acknowledgedAt: Date | null;
  now: Date;
  orderAckTimeoutSeconds: number;
  alreadyEscalated?: boolean;
}

export type EscalationAction =
  | { action: "none" }
  | { action: "escalate"; resendToSameNumber: boolean; alertSecondNumber: boolean; markNeedsAttention: true; showGuestFallback: true };

/** If not acknowledged within timeout -> resend + alert second number + needs_attention + guest fallback. */
export function evaluateEscalation(i: EscalationInputs): EscalationAction {
  const status = normalizeOrderStatus(i.status);
  if (i.acknowledgedAt) return { action: "none" };
  if (status === "acknowledged" || status === "preparing" || status === "served" || status === "delivered" || status === "cancelled") {
    return { action: "none" };
  }
  const elapsedSec = (i.now.getTime() - i.submittedAt.getTime()) / 1000;
  if (elapsedSec < i.orderAckTimeoutSeconds) return { action: "none" };
  if (i.alreadyEscalated) return { action: "none" };
  return { action: "escalate", resendToSameNumber: true, alertSecondNumber: true, markNeedsAttention: true, showGuestFallback: true };
}

/** Customer-facing kitchen status derived from order state + delivery. */
export type KitchenView = "sending" | "sent_to_kitchen" | "confirmed" | "served" | "delivered" | "please_call_waiter";
export function kitchenView(opts: { status: OrderStatus | "new"; deliveredOrBoardAck: boolean; needsAttention: boolean }): KitchenView {
  const status = normalizeOrderStatus(opts.status);
  if (opts.needsAttention) return "please_call_waiter";
  if (status === "delivered") return "delivered";
  if (status === "served") return "served";
  if (status === "acknowledged" || status === "preparing") return "confirmed";
  if (opts.deliveredOrBoardAck) return "sent_to_kitchen";
  return "sending";
}
