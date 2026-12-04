// Generate a signed table QR (PNG + URL) for phone scanning. TypeScript. `npm run qr [tableNumber] [outPath]`.
// Requires Supabase env + TABLE_TOKEN_SECRET + NEXT_PUBLIC_APP_URL (set to your LAN IP for phone scanning).
import { createClient } from "@supabase/supabase-js";
import QRCode from "qrcode";
import { signTableToken } from "@/lib/domain/tableToken";

async function main() {
  const tableNumber = process.argv[2] ?? "1";
  const outPath = process.argv[3] ?? "table-qr.png";
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const secret = process.env.TABLE_TOKEN_SECRET ?? "dev-table-token-secret-change-me";
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  if (!url || !key) throw new Error("Set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY");

  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data: restaurant } = await db.from("restaurants").select("id,slug").order("created_at").limit(1).maybeSingle();
  if (!restaurant) throw new Error("No restaurant seeded");
  const { data: table } = await db.from("tables").select("id,restaurant_id,token_version,number").eq("restaurant_id", restaurant.id).eq("number", tableNumber).maybeSingle();
  if (!table) throw new Error(`No table ${tableNumber}`);

  const token = signTableToken({ restaurant_id: table.restaurant_id, table_id: table.id, token_version: table.token_version, issued_at: Date.now() }, secret);
  const scanUrl = `${appUrl}/r/${restaurant.slug}/t/${encodeURIComponent(token)}`;

  await QRCode.toFile(outPath, scanUrl, { margin: 2, width: 512 });
  console.log(JSON.stringify({ scanUrl, outPath, table: table.number, slug: restaurant.slug }, null, 2));
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
