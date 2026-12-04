// Order acknowledgement + escalation. (spec section 10 + Definition of Done)

export type OrderStatus = "new" | "acknowledged" | "preparing" | "served" | "cancelled";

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
  // find keyword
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
  status: OrderStatus;
  submittedAt: Date;
  acknowledgedAt: Date | null;
  now: Date;
  orderAckTimeoutSeconds: number;
  /** has the retry/escalation already fired? */
  alreadyEscalated?: boolean;
}

export type EscalationAction =
  | { action: "none" }
  | { action: "escalate"; resendToSameNumber: boolean; alertSecondNumber: boolean; markNeedsAttention: true; showGuestFallback: true };

/** If not acknowledged within timeout -> resend + alert second number + needs_attention + guest fallback. */
export function evaluateEscalation(i: EscalationInputs): EscalationAction {
  if (i.acknowledgedAt) return { action: "none" };
  if (i.status === "acknowledged" || i.status === "preparing" || i.status === "served" || i.status === "cancelled") {
    return { action: "none" };
  }
  const elapsedSec = (i.now.getTime() - i.submittedAt.getTime()) / 1000;
  if (elapsedSec < i.orderAckTimeoutSeconds) return { action: "none" };
  if (i.alreadyEscalated) return { action: "none" };
  return { action: "escalate", resendToSameNumber: true, alertSecondNumber: true, markNeedsAttention: true, showGuestFallback: true };
}

/** Customer-facing kitchen status derived from order state + delivery. */
export type KitchenView = "sending" | "sent_to_kitchen" | "confirmed" | "served" | "please_call_waiter";
export function kitchenView(opts: { status: OrderStatus; deliveredOrBoardAck: boolean; needsAttention: boolean }): KitchenView {
  if (opts.needsAttention) return "please_call_waiter";
  if (opts.status === "served") return "served";
  if (opts.status === "acknowledged" || opts.status === "preparing") return "confirmed";
  if (opts.deliveredOrBoardAck) return "sent_to_kitchen";
  return "sending";
}
