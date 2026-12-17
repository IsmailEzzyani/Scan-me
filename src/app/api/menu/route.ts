import { adminClient } from "@/lib/db/supabase";
import { getRestaurant } from "@/lib/db/restaurant";
import { pickLocale } from "@/lib/domain/locale";
import { localize } from "@/lib/domain/locale";
import { json, serverError } from "@/lib/http";
import type { Locale } from "@/lib/domain/types";

// Classic menu (works regardless of AI). Approved translations only; fallback to English. (spec section 5.2 + hard rule 8)
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const locale: Locale = pickLocale(url.searchParams.get("locale"), "en");
    const restaurant = await getRestaurant(url.searchParams.get("slug") ?? undefined);
    const db = adminClient();

    const [{ data: categories }, { data: items }, { data: catTr }, { data: itemTr }] = await Promise.all([
      db.from("menu_categories").select("*").eq("restaurant_id", restaurant.id).eq("active", true).order("sort_order"),
      db.from("menu_items").select("*").eq("restaurant_id", restaurant.id).order("sort_order"),
      db.from("menu_category_translations").select("*"),
      db.from("menu_item_translations").select("*"),
    ]);

    const cats = (categories ?? []).map((c) => ({
      id: c.id,
      name: localize(c.name, (catTr ?? []).filter((t) => t.menu_category_id === c.id).map((t) => ({ locale: t.locale, value: t.name, status: t.status })), locale),
      sort_order: c.sort_order,
    }));

    const menuItems = (items ?? []).map((i) => {
      const tr = (itemTr ?? []).filter((t) => t.menu_item_id === i.id);
      return {
        id: i.id,
        category_id: i.category_id,
        name: localize(i.name, tr.map((t) => ({ locale: t.locale, value: t.name, status: t.status })), locale),
        description: localize(i.description ?? "", tr.map((t) => ({ locale: t.locale, value: t.description, status: t.status })), locale),
        price: i.price,
        photo_url: i.photo_url,
        allergens: i.allergens ?? [],
        tags: i.tags ?? [],
        available: Boolean(i.available) && (i.is_available === undefined ? true : Boolean(i.is_available)),
        sort_order: i.sort_order,
        kind: i.kind ?? "food",
      };
    });

    return json({
      restaurant: { id: restaurant.id, name: restaurant.name, currency: restaurant.currency, locale, google_review_url: restaurant.google_place_id ? `https://search.google.com/local/writereview?placeid=${encodeURIComponent(restaurant.google_place_id)}` : null },
      categories: cats,
      items: menuItems,
      // allergen disclaimer always shown with menu UI + allergy AI answers (hard rule 7)
      allergen_disclaimer_key: "allergen.disclaimer",
    });
  } catch {
    return serverError();
  }
}
