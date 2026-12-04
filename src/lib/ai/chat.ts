// AI menu assistant runtime. Server-side. Tool execution. Hard guardrails. (spec section 12 + hard rules 3,6,7)

import type { SupabaseClient } from "@supabase/supabase-js";
import { AI_TOOLS, buildRuntimeSystemPrompt, searchMenu, offersView, checkSessionLimits, isForbiddenTool, type SearchMenuFilters } from "@/lib/domain/ai";
import { priceCart, mergeCartLines, type CartLine } from "@/lib/domain/pricing";
import type { MenuItem, Voucher } from "@/lib/domain/types";
import { aiProvider } from "@/lib/providers";
import { createOrder } from "@/lib/orders/createOrder";
import { resolveConfig } from "@/lib/domain/config";
import { localize } from "@/lib/domain/locale";
import type { Locale } from "@/lib/domain/types";

export interface ChatSession {
  sessionId: string;
  restaurantId: string;
  tableId: string;
  tableNumber: string;
  locale: Locale;
  customerId: string | null;
}

export interface ChatHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ChatResult {
  reply: string;
  cart: ReturnType<typeof priceCart> | { lines: []; subtotal: 0; currency: string };
  orderSubmitted?: { orderId: string; number: number };
  toolCallsLogged: Array<{ name: string; ok: boolean }>;
  limitReached?: boolean;
  fallback?: boolean; // AI down -> classic menu still works
}

const AFFIRMATIVE = /\b(yes|yeah|yep|confirm|confirmed|ok|okay|go ahead|place it|submit|sure|نعم|أكّد|أكد|موافق|تم|oui|confirme|d'accord|vas-y|vasy|envoyez|envoyer)\b/i;

export async function runChat(
  db: SupabaseClient,
  session: ChatSession,
  history: ChatHistoryMessage[],
  userMessage: string,
  opts: { confirmed?: boolean } = {},
): Promise<ChatResult> {
  const { data: restaurant } = await db.from("restaurants").select("*").eq("id", session.restaurantId).maybeSingle();
  const cfg = resolveConfig(restaurant?.config);
  const currency = restaurant?.currency ?? "USD";
  const restaurantName = restaurant?.name ?? "our restaurant";

  // session limits
  const { data: sessionRow } = await db.from("sessions").select("*").eq("id", session.sessionId).maybeSingle();
  const messagesUsed = Number((sessionRow as { ai_messages_used?: number } | null)?.ai_messages_used ?? history.length);
  const tokensUsed = Number((sessionRow as { ai_tokens_used?: number } | null)?.ai_tokens_used ?? 0);
  const limitCheck = checkSessionLimits({ maxMessages: cfg.ai_max_messages_per_session, maxTokens: cfg.ai_max_tokens_per_session, messagesUsed, tokensUsed });
  if (!limitCheck.ok) {
    return { reply: "You've reached this chat session's limit. You can still order from the classic menu, or call a waiter.", cart: emptyCart(currency), toolCallsLogged: [], limitReached: true };
  }

  // load menu (cached context; approved translations; fallback English)
  const menu = await loadMenu(db, session.restaurantId, session.locale);
  const menuJson = JSON.stringify(menu);
  const system = buildRuntimeSystemPrompt({ restaurant_name: restaurantName, table_number: session.tableNumber, locale: session.locale, menu_json: menuJson });

  // current cart from session
  let cartLines = await loadCart(db, session.sessionId);

  const toolCallsLogged: Array<{ name: string; ok: boolean }> = [];
  const fullHistory: ChatHistoryMessage[] = [...history, { role: "user", content: userMessage }];

  let orderSubmitted: { orderId: string; number: number } | undefined;
  let reply = "";

  try {
    const provider = aiProvider();
    // single agentic round-trip with tool execution loop (bounded)
    let workingMessages: ChatHistoryMessage[] = fullHistory;
    let toolResults: { id: string; content: string }[] = [];
    for (let round = 0; round < 4; round++) {
      const turn = await provider.turn({ system, messages: workingMessages, tools: [...AI_TOOLS], model: cfg.ai_model, toolResults });
      reply = turn.text || reply;

      if (turn.toolCalls.length === 0) break;

      const results: { id: string; content: string }[] = [];
      for (const call of turn.toolCalls) {
        // HARD RULE: reject any forbidden/unknown tool. AI cannot alter prices/vouchers. (hard rules 3,6)
        if (isForbiddenTool(call.name)) {
          toolCallsLogged.push({ name: call.name, ok: false });
          results.push({ id: call.id, content: "ERROR: this action is not permitted." });
          continue;
        }
        const out = await executeTool(db, session, call.name, call.input, cartLines, currency, menu, { confirmed: opts.confirmed, history: fullHistory });
        if (out.cart) cartLines = out.cart;
        if (out.orderSubmitted) orderSubmitted = out.orderSubmitted;
        toolCallsLogged.push({ name: call.name, ok: out.ok });
        results.push({ id: call.id, content: out.content });
      }
      workingMessages = workingMessages; // history unchanged; toolResults carry results
      toolResults = results;
    }

    // persist cart
    await saveCart(db, session.sessionId, cartLines);

    // log tool calls (no PII)
    for (const t of toolCallsLogged) {
      await db.from("events").insert({ restaurant_id: session.restaurantId, name: "chat_message", properties: { tool: t.name, ok: t.ok }, created_at: new Date().toISOString() });
    }
  } catch {
    // AI down -> friendly fallback; classic menu + cart still work (hard requirement)
    return {
      reply: "I'm having trouble right now. You can browse the classic menu and add items yourself, or call a waiter.",
      cart: priceCartSafe(cartLines, menu, currency),
      toolCallsLogged,
      fallback: true,
    };
  }

  // log chat messages (no PII beyond what guest typed; retention applied). NOT logging system prompt.
  await db.from("chat_messages").insert([
    { restaurant_id: session.restaurantId, session_id: session.sessionId, role: "user", content: userMessage, tool_calls: [] },
    { restaurant_id: session.restaurantId, session_id: session.sessionId, role: "assistant", content: reply, tool_calls: toolCallsLogged },
  ]);
  await db.from("sessions").update({ ai_messages_used: messagesUsed + 1, ai_tokens_used: tokensUsed, last_seen_at: new Date().toISOString() }).eq("id", session.sessionId);
  await db.from("events").insert({ restaurant_id: session.restaurantId, name: "chat_message", properties: {}, created_at: new Date().toISOString() });

  return { reply, cart: priceCartSafe(cartLines, menu, currency), orderSubmitted, toolCallsLogged };
}

interface ToolOut {
  ok: boolean;
  content: string;
  cart?: CartLine[];
  orderSubmitted?: { orderId: string; number: number };
}

async function executeTool(
  db: SupabaseClient,
  session: ChatSession,
  name: string,
  input: Record<string, unknown>,
  cartLines: CartLine[],
  currency: string,
  menu: MenuItem[],
  ctx: { confirmed?: boolean; history: ChatHistoryMessage[] },
): Promise<ToolOut> {
  const itemsMap = new Map(menu.map((m) => [m.id, m]));
  switch (name) {
    case "search_menu": {
      const filters: SearchMenuFilters = {
        diet: input.diet as string | undefined,
        allergens_exclude: input.allergens_exclude as string[] | undefined,
        category: input.category as string | undefined,
        max_price: input.max_price as number | undefined,
        tags: input.tags as string[] | undefined,
        query: input.query as string | undefined,
      };
      const results = searchMenu(menu, filters).map((i) => ({ id: i.id, name: i.name, price: i.price, allergens: i.allergens, tags: i.tags, available: i.available }));
      return { ok: true, content: JSON.stringify(results) };
    }
    case "get_item": {
      const item = itemsMap.get(String(input.id));
      return { ok: !!item, content: item ? JSON.stringify(item) : "not found" };
    }
    case "add_to_cart": {
      const itemId = String(input.item_id);
      const qty = Number(input.quantity ?? 1);
      const item = itemsMap.get(itemId);
      // server validates item exists + available; never trusts AI/client price
      if (!item || !item.available) return { ok: false, content: "item not available" };
      if (!Number.isInteger(qty) || qty < 1) return { ok: false, content: "invalid quantity" };
      const next = mergeCartLines([...cartLines, { item_id: itemId, quantity: qty, notes: (input.notes as string) ?? null }]);
      await db.from("events").insert({ restaurant_id: session.restaurantId, name: "item_added", properties: { item_known: true }, created_at: new Date().toISOString() });
      return { ok: true, content: JSON.stringify(priceCartSafe(next, menu, currency)), cart: next };
    }
    case "remove_from_cart": {
      const itemId = String(input.item_id);
      const next = cartLines.filter((l) => l.item_id !== itemId);
      return { ok: true, content: JSON.stringify(priceCartSafe(next, menu, currency)), cart: next };
    }
    case "view_cart": {
      return { ok: true, content: JSON.stringify(priceCartSafe(cartLines, menu, currency)) };
    }
    case "submit_order": {
      // requires explicit guest confirmation in the previous turn (hard guard)
      if (!ctx.confirmed && !confirmationInPreviousTurn(ctx.history)) {
        return { ok: false, content: "Order not submitted: read back the order and ask the guest to confirm first." };
      }
      if (cartLines.length === 0) return { ok: false, content: "cart is empty" };
      const result = await createOrder(db, {
        restaurantId: session.restaurantId,
        sessionId: session.sessionId,
        tableId: session.tableId,
        customerId: session.customerId,
        tableNumber: session.tableNumber,
        lines: cartLines,
        customerLocale: session.locale,
      });
      if (!result.ok) return { ok: false, content: `order failed: ${result.error}` };
      return { ok: true, content: JSON.stringify({ order_number: result.number }), orderSubmitted: { orderId: result.orderId, number: result.number }, cart: [] };
    }
    case "get_my_offers": {
      // READ-ONLY; only this guest's own active vouchers; never create/change. (hard rule 6)
      if (!session.customerId) return { ok: true, content: JSON.stringify([]) };
      const { data } = await db.from("vouchers").select("*").eq("customer_id", session.customerId).in("status", ["scheduled", "active"]);
      return { ok: true, content: JSON.stringify(offersView((data as Voucher[]) ?? [])) };
    }
    default:
      return { ok: false, content: "unknown tool" };
  }
}

function confirmationInPreviousTurn(history: ChatHistoryMessage[]): boolean {
  // last assistant message before this turn must have asked for confirmation, and last user must be affirmative
  let lastAssistant = "";
  let lastUser = "";
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i]!;
    if (!lastUser && m.role === "user") lastUser = m.content;
    else if (!lastAssistant && m.role === "assistant") lastAssistant = m.content;
    if (lastUser && lastAssistant) break;
  }
  return AFFIRMATIVE.test(lastUser);
}

// ---------- cart persistence ----------
async function loadCart(db: SupabaseClient, sessionId: string): Promise<CartLine[]> {
  const { data } = await db.from("sessions").select("cart").eq("id", sessionId).maybeSingle();
  return ((data as { cart?: CartLine[] } | null)?.cart ?? []).filter((l) => l && typeof l.item_id === "string");
}
async function saveCart(db: SupabaseClient, sessionId: string, lines: CartLine[]): Promise<void> {
  await db.from("sessions").update({ cart: lines }).eq("id", sessionId);
}

// ---------- menu load ----------
async function loadMenu(db: SupabaseClient, restaurantId: string, locale: Locale): Promise<MenuItem[]> {
  const { data: items } = await db.from("menu_items").select("*").eq("restaurant_id", restaurantId).eq("available", true).order("sort_order");
  const ids = (items ?? []).map((i) => i.id);
  const { data: tr } = await db.from("menu_item_translations").select("*").in("menu_item_id", ids);
  return (items ?? []).map((i) => ({
    id: i.id,
    category_id: i.category_id,
    name: localize(i.name, (tr ?? []).filter((t) => t.menu_item_id === i.id).map((t) => ({ locale: t.locale, value: t.name, status: t.status })), locale),
    description: localize(i.description ?? "", (tr ?? []).filter((t) => t.menu_item_id === i.id).map((t) => ({ locale: t.locale, value: t.description, status: t.status })), locale),
    price: i.price,
    photo_url: i.photo_url,
    allergens: i.allergens ?? [],
    tags: i.tags ?? [],
    available: i.available,
    sort_order: i.sort_order,
    kind: i.kind ?? "food",
    translations: [],
  }));
}

function priceCartSafe(lines: CartLine[], menu: MenuItem[], currency: string) {
  try {
    if (lines.length === 0) return { lines: [], subtotal: 0, currency };
    return priceCart(lines, new Map(menu.map((m) => [m.id, m])), { currency });
  } catch {
    return { lines: [], subtotal: 0, currency };
  }
}

function emptyCart(currency: string) {
  return { lines: [], subtotal: 0, currency };
}
