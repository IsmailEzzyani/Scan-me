// Core domain types shared across the app. No I/O here.

export type Locale = "en" | "ar" | "fr";
export const LOCALES: readonly Locale[] = ["en", "ar", "fr"] as const;
export const DEFAULT_LOCALE: Locale = "en";
export const RTL_LOCALES: readonly Locale[] = ["ar"] as const;

export type TranslationStatus = "draft" | "approved";

export interface Translation {
  locale: Locale;
  name?: string;
  description?: string;
  status: TranslationStatus;
}

export type VoucherType = "welcome_gift" | "birthday" | "referral_reward" | "winback";
export type VoucherBenefitType = "free_item" | "percent" | "fixed";
export type VoucherStatus = "scheduled" | "active" | "redeemed" | "expired" | "void";

export type VoucherAppliesTo = "food" | "drinks" | "all";

export interface VoucherRules {
  min_spend?: number; // in currency minor units
  max_discount?: number; // in currency minor units
  requires_main_course?: boolean;
  applies_to?: VoucherAppliesTo;
  free_item_ref?: string; // item id or category id for free_item
}

export interface Voucher {
  id: string;
  restaurant_id: string;
  customer_id: string;
  type: VoucherType;
  benefit_type: VoucherBenefitType;
  benefit_value: number; // percent (e.g. 10) or minor units for fixed; 0 for free_item
  item_ref?: string | null;
  code: string;
  status: VoucherStatus;
  valid_from: string; // ISO UTC
  expires_at: string; // ISO UTC
  rules: VoucherRules;
  source_ref?: string | null;
  redeemed_at?: string | null;
  redeemed_by?: string | null;
  bill_ref?: string | null;
  bill_total?: number | null; // minor units
  created_at: string;
  updated_at: string;
}

export type ConsentPurpose = "service" | "marketing";
export type ConsentChannel = "whatsapp" | "sms" | "email";

export interface Consent {
  customer_id: string;
  purpose: ConsentPurpose;
  channel: ConsentChannel;
  granted_at: string | null;
  revoked_at: string | null;
  source: string;
  policy_version: string;
}

export type MessageCategory = "authentication" | "utility" | "marketing";
export type MessageChannel = "whatsapp" | "sms" | "email";
export type MessageStatus = "scheduled" | "queued" | "sent" | "delivered" | "read" | "failed" | "held" | "suppressed";

export interface ScheduledMessage {
  id: string;
  restaurant_id: string;
  customer_id: string;
  template_key: string;
  params: Record<string, unknown>;
  channel: MessageChannel;
  scheduled_for: string; // ISO UTC
  status: MessageStatus;
  idempotency_key: string;
  category: MessageCategory;
  created_at: string;
  updated_at: string;
}

export type OrderStatus = "received" | "acknowledged" | "preparing" | "served" | "delivered" | "cancelled";
export type OrderNotificationStatus = "pending" | "sent" | "delivered" | "failed" | "acknowledged";

export interface Order {
  id: string;
  restaurant_id: string;
  session_id: string;
  table_id: string;
  customer_id: string | null;
  number: number;
  status: OrderStatus;
  subtotal: number; // minor units
  notes: string | null;
  submitted_at: string;
  acknowledged_at: string | null;
  needs_attention: boolean;
  has_allergy: boolean;
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  item_id: string;
  name_snapshot: string;
  unit_price_snapshot: number; // minor units
  quantity: number;
  notes: string | null;
}

// ---- Cart / pricing ----
export interface CartLine {
  item_id: string;
  quantity: number;
  notes?: string | null;
}

export interface PricedLine {
  item_id: string;
  name_snapshot: string;
  unit_price_snapshot: number;
  quantity: number;
  notes?: string | null;
  line_total: number;
  kind?: string; // e.g. 'food' | 'drink'
}

export interface PricedCart {
  lines: PricedLine[];
  subtotal: number;
  currency: string;
}

// ---- Menu ----
export interface MenuItem {
  id: string;
  category_id: string;
  name: string; // base (English) name
  description?: string | null;
  price: number; // minor units
  photo_url?: string | null;
  allergens: string[];
  tags: string[];
  available: boolean;
  sort_order: number;
  kind?: string; // 'food' | 'drink' | 'main' ...
  translations: Translation[];
}

export interface MenuCategory {
  id: string;
  name: string;
  sort_order: number;
  active: boolean;
  translations: Translation[];
}

// ---- AI tool schemas ----
export type AiToolName =
  | "search_menu"
  | "get_item"
  | "add_to_cart"
  | "remove_from_cart"
  | "view_cart"
  | "submit_order"
  | "get_my_offers";
