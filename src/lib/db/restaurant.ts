// Single-restaurant loading. restaurant_id stamped on every row. (spec section 14, "single restaurant")

import { adminClient } from "./supabase";
import { cached } from "@/lib/cache";
import { resolveConfig, type AppConfig } from "@/lib/domain/config";

export interface Restaurant {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  currency: string;
  default_locale: string;
  google_place_id: string | null;
  branding: Record<string, unknown>;
  config: AppConfig;
}

let _restaurant: Restaurant | null = null;

export async function getRestaurant(slug?: string): Promise<Restaurant> {
  if (_restaurant && !slug) return _restaurant;
  const cacheKey = `restaurant:${slug ?? "_default"}`;
  // shared cache <1ms + per-process; DB remains source of truth. cache short TTL.
  const r = await cached(cacheKey, 30, async () => {
    const db = adminClient();
    let query = db.from("restaurants").select("*").limit(1);
    if (slug) query = db.from("restaurants").select("*").eq("slug", slug).limit(1);
    const { data, error } = await query.maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Restaurant not found");
    return mapRestaurant(data);
  });
  if (!slug) _restaurant = r;
  return r;
}

export function mapRestaurant(row: Record<string, unknown>): Restaurant {
  return {
    id: String(row.id),
    name: String(row.name ?? "TableGift"),
    slug: String(row.slug ?? "restaurant"),
    timezone: String(row.timezone ?? "UTC"),
    currency: String(row.currency ?? "USD"),
    default_locale: String(row.default_locale ?? "en"),
    google_place_id: (row.google_place_id as string | null) ?? null,
    branding: (row.branding as Record<string, unknown>) ?? {},
    config: resolveConfig(row.config),
  };
}

export function googleReviewUrl(placeId: string | null): string {
  const id = placeId ?? "";
  return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(id)}`;
}
