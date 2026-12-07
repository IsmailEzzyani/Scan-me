import { existsSync } from "node:fs";
import path from "node:path";
import { adminClient } from "@/lib/db/supabase";
import { requireStaff } from "@/lib/staff/auth";
import { signTableToken } from "@/lib/domain/tableToken";
import { env } from "@/lib/env";
import { unauthorized, badRequest } from "@/lib/http";

// Printable QR PDF: one page per table or a sheet; text "Scan for the menu" in en/ar/fr. (spec section 13 + 4)
const SCAN_TEXT = { en: "Scan for the menu", ar: "امسح للقائمة", fr: "Scannez pour la carte" };

export async function GET(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const url = new URL(req.url);
  const mode = url.searchParams.get("mode") ?? "per-page"; // per-page | sheet

  const { data: tables } = await db.from("tables").select("*").eq("restaurant_id", staff.restaurant_id).eq("active", true).order("number");
  const { data: restaurant } = await db.from("restaurants").select("slug,name").eq("id", staff.restaurant_id).maybeSingle();
  if (!tables || tables.length === 0) return badRequest("no_tables");
  const slug = (restaurant as { slug?: string })?.slug ?? "restaurant";
  const appUrl = env().NEXT_PUBLIC_APP_URL;
  const secret = env().TABLE_TOKEN_SECRET;

  const { default: PDFDocument } = await import("pdfkit");
  const QRCode = await import("qrcode");

  const arabicFontCandidates = [
    path.join(process.cwd(), "public/fonts/NotoSansArabic-Regular.ttf"),
    "/usr/share/fonts/noto/NotoSansArabic-Regular.ttf",
    "/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf",
  ];
  const arabicFontPath = arabicFontCandidates.find((p) => existsSync(p)) ?? null;

  const doc = new PDFDocument({ size: "A4", margin: 48 });
  if (arabicFontPath) doc.registerFont("ArabicFont", arabicFontPath);
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  async function tableUrl(t: { id: string; restaurant_id: string; token_version: number }): Promise<string> {
    const token = signTableToken({ restaurant_id: t.restaurant_id, table_id: t.id, token_version: t.token_version, issued_at: Date.now() }, secret);
    return `${appUrl}/r/${slug}/t/${encodeURIComponent(token)}`;
  }

  if (mode === "sheet") {
    // 2x2 grid sheet
    let col = 0; let row = 0;
    const cellW = (doc.page.width - 96) / 2; const cellH = (doc.page.height - 96) / 2;
    for (const t of tables) {
      const x = 48 + col * cellW; const y = 48 + row * cellH;
      await drawQr(doc, QRCode, await tableUrl(t), x + cellW / 2 - 80, y + 10, 160, `Table ${t.number}`);
      drawScanText(doc, x, y + 180, cellW, !!arabicFontPath);
      col++; if (col === 2) { col = 0; row++; if (row === 2) { doc.addPage(); row = 0; } }
    }
  } else {
    for (let i = 0; i < tables.length; i++) {
      const t = tables[i]!;
      if (i > 0) doc.addPage();
      doc.font("Helvetica").fontSize(24).text(`Table ${t.number}`, { align: "center" });
      await drawQr(doc, QRCode, await tableUrl(t), doc.page.width / 2 - 110, 120, 220, "");
      drawScanText(doc, 48, 380, doc.page.width - 96, !!arabicFontPath);
    }
  }

  doc.end();
  const pdf = await done;
  return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": "inline; filename=table-qr.pdf" } });
}

async function drawQr(doc: PDFKit.PDFDocument, QRCode: typeof import("qrcode"), text: string, x: number, y: number, size: number, caption: string): Promise<void> {
  const dataUrl = await QRCode.toDataURL(text, { margin: 1, width: 512 });
  const base64 = dataUrl.split(",")[1]!;
  doc.image(Buffer.from(base64, "base64"), x, y, { width: size, height: size });
  if (caption) doc.fontSize(14).text(caption, x, y + size + 4, { width: size, align: "center" });
}

function drawScanText(doc: PDFKit.PDFDocument, x: number, y: number, width: number, hasArabicFont: boolean): void {
  doc.font("Helvetica").fontSize(14).text(SCAN_TEXT.en, x, y, { width, align: "center" });
  if (hasArabicFont) doc.font("ArabicFont");
  doc.fontSize(14).text(SCAN_TEXT.ar, x, y + 22, { width, align: "center" });
  doc.font("Helvetica").fontSize(14).text(SCAN_TEXT.fr, x, y + 44, { width, align: "center" });
}
