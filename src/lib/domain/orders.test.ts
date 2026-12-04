import { describe, it, expect } from "vitest";
import { parseAcknowledgement, evaluateEscalation, kitchenView, ACK_KEYWORDS } from "./orders";

describe("acknowledgement parsing", () => {
  it("OK <order#>", () => { const r = parseAcknowledgement("OK 123"); expect(r.matched).toBe(true); expect(r.orderNumber).toBe(123); });
  it("OK123 no space", () => expect(parseAcknowledgement("OK123").orderNumber).toBe(123));
  it("case insensitive", () => expect(parseAcknowledgement("ok 5").matched).toBe(true));
  it("Arabic تم", () => { const r = parseAcknowledgement("تم 7"); expect(r.matched).toBe(true); expect(r.orderNumber).toBe(7); });
  it("French REÇU + RECU", () => { expect(parseAcknowledgement("REÇU 9").matched).toBe(true); expect(parseAcknowledgement("RECU 9").matched).toBe(true); });
  it("non ack", () => expect(parseAcknowledgement("hello there").matched).toBe(false));
  it("keywords list", () => { for (const k of ["OK", "تم", "REÇU"]) expect((ACK_KEYWORDS as readonly string[]).includes(k)).toBe(true); });
});

describe("escalation", () => {
  const NOW = new Date("2026-06-15T12:00:00Z");
  it("no escalation before timeout", () => expect(evaluateEscalation({ status: "new", submittedAt: new Date(NOW.getTime() - 30_000), acknowledgedAt: null, now: NOW, orderAckTimeoutSeconds: 90 }).action).toBe("none"));
  it("escalate after timeout if unacknowledged", () => {
    const d = evaluateEscalation({ status: "new", submittedAt: new Date(NOW.getTime() - 100_000), acknowledgedAt: null, now: NOW, orderAckTimeoutSeconds: 90 });
    expect(d.action).toBe("escalate");
    if (d.action === "escalate") { expect(d.resendToSameNumber).toBe(true); expect(d.alertSecondNumber).toBe(true); expect(d.markNeedsAttention).toBe(true); expect(d.showGuestFallback).toBe(true); }
  });
  it("no escalation when acknowledged", () => expect(evaluateEscalation({ status: "new", submittedAt: new Date(NOW.getTime() - 100_000), acknowledgedAt: NOW, now: NOW, orderAckTimeoutSeconds: 90 }).action).toBe("none"));
  it("no double escalation", () => expect(evaluateEscalation({ status: "new", submittedAt: new Date(NOW.getTime() - 100_000), acknowledgedAt: null, now: NOW, orderAckTimeoutSeconds: 90, alreadyEscalated: true }).action).toBe("none"));
});

describe("kitchen view", () => {
  it("sending before delivery", () => expect(kitchenView({ status: "new", deliveredOrBoardAck: false, needsAttention: false })).toBe("sending"));
  it("sent_to_kitchen after delivery", () => expect(kitchenView({ status: "new", deliveredOrBoardAck: true, needsAttention: false })).toBe("sent_to_kitchen"));
  it("confirmed", () => expect(kitchenView({ status: "acknowledged", deliveredOrBoardAck: true, needsAttention: false })).toBe("confirmed"));
  it("served", () => expect(kitchenView({ status: "served", deliveredOrBoardAck: true, needsAttention: false })).toBe("served"));
  it("call waiter when needs attention", () => expect(kitchenView({ status: "new", deliveredOrBoardAck: true, needsAttention: true })).toBe("please_call_waiter"));
});
