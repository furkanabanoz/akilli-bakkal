import { readFile, stat } from "node:fs/promises";
import { extname } from "node:path";
import Papa from "papaparse";

const MAX_ROWS = 20000;
const MAX_BYTES = 20 * 1024 * 1024;

function normalizeHeader(value: string) {
  return value.trim()
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]/g, "");
}

const aliases = [
  ["barkod", "barkodno", "barkodnumarasi", "barcode", "barcodes", "ean", "ean13", "gtin", "upc"],
  ["urunadi", "urunismi", "urun", "name", "product", "productname", "title", "maladi"],
  ["satisfiyati", "satisfiyat", "fiyat", "price", "saleprice", "sellingprice", "retailprice"],
  ["kdv", "kdvorani", "kdvyuzdesi", "vat", "vatrate", "tax", "taxrate"],
];

function mapHeaders(headers: string[]) {
  const normalized = headers.map(normalizeHeader);

  return aliases.map((names, field) => {
    const matches = normalized.flatMap((name, index) =>
      names.includes(name) ? [index] : []
    );

    if (matches.length > 1 || (field < 2 && !matches.length)) {
      throw new Error("Eksik veya belirsiz sutun: " + names[0]);
    }

    return matches[0] ?? -1;
  });
}

async function readProducts(file: string): Promise<string[][]> {
  const info = await stat(file);

  if (info.size > MAX_BYTES) {
    throw new Error("Dosya 20 MB sinirini asiyor.");
  }

  const buffer = await readFile(file);
  const extension = extname(file).toLowerCase();

  if (extension === ".xlsx") {
    const { readSheet } = await import("read-excel-file/node");
    const sheet = await readSheet(buffer);

    if (sheet.length > 0) {
      const headers = sheet[0].map(cell => String(cell ?? ""));
      const barcodeColumn = mapHeaders(headers)[0];

      if (sheet.slice(1).some(
        row => typeof row[barcodeColumn] === "number"
      )) {
        throw new Error(
          "Excel barkodlari metin biciminde olmalidir."
        );
      }
    }

    const table = sheet.map(row =>
      row.map(cell => String(cell ?? "").trim())
    );
    return mapTable(table);
  }

  let content: string;

  try {
    content = new TextDecoder("utf-8", {
      fatal: true,
    }).decode(buffer);
  } catch {
    content = new TextDecoder("windows-1254").decode(buffer);
  }

  content = content.replace(/^\uFEFF/, "");

  if (extension === ".json") {
    const parsed: unknown = JSON.parse(content);
    const items = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && "products" in parsed
        ? parsed.products
        : null;

    if (!Array.isArray(items) || items.length > MAX_ROWS) {
      throw new Error("Gecersiz JSON urun listesi.");
    }

    return items.map((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw new Error(`${index + 1}. JSON urunu gecersiz.`);
      }

      const entries = Object.entries(item);
      const mapping = mapHeaders(entries.map(([key]) => key));

      return mapping.map((column, field) => {
        if (column < 0) return "";

        const value: unknown = entries[column][1];

        if (value === null || value === undefined) return "";

        if (field === 0 && typeof value !== "string") {
          throw new Error("JSON barkodlari metin olmalidir.");
        }

        if (typeof value !== "string" && typeof value !== "number") {
          throw new Error("Gecersiz JSON alan degeri.");
        }

        return String(value).trim();
      });
    });
  }

  if (extension !== ".csv" && extension !== ".tsv") {
    throw new Error("Desteklenen formatlar: CSV, TSV, XLSX, JSON.");
  }

  const parsed = Papa.parse<string[]>(content, {
    skipEmptyLines: "greedy",
    dynamicTyping: false,
    delimitersToGuess: [";", ",", "\t", "|"],
  });

  const error = parsed.errors.find(
    item => item.code !== "UndetectableDelimiter"
  );

  if (error) throw new Error(error.message);

  return mapTable(parsed.data);
}

function mapTable(table: string[][]): string[][] {
  if (table.length < 2 || table.length > MAX_ROWS + 1) {
    throw new Error("Gecersiz urun sayisi.");
  }

  const width = table[0].length;

  if (width < 2 || width > 50) {
    throw new Error("Gecersiz sutun sayisi.");
  }

  if (table.some(row => row.length !== width)) {
    throw new Error("Sutun sayilari uyusmuyor.");
  }

  const mapping = mapHeaders(table[0]);

  return table.slice(1).map(row =>
    mapping.map(column =>
      column < 0 ? "" : String(row[column] ?? "").trim()
    )
  );
}

async function importToDatabase(
  rows: string[][],
  apply: boolean,
) {
  const { config } = await import("dotenv");
  config({ quiet: true });

  const email = process.env.IMPORT_EMAIL;
  const password = process.env.IMPORT_PASSWORD;

  delete process.env.IMPORT_PASSWORD;

  if (!email || !password) {
    throw new Error("Terminal kimlik bilgileri eksik.");
  }

  const { prisma } = await import("../src/lib/prisma");

  try {
    const { authenticateCredentials } =
      await import("../src/lib/auth-credentials");

    const { runProductImport } =
      await import("../src/lib/product-import");

    const actor = await authenticateCredentials({ email, password });

    if (!actor || !["OWNER", "MANAGER"].includes(actor.role)) {
      throw new Error("Kimlik dogrulama veya yetki kontrolu basarisiz.");
    }

    const store = await prisma.store.findUniqueOrThrow({
      where: { id: actor.storeId },
      select: { id: true, name: true },
    });

    console.log("Magaza:", store.name);
    console.log("Magaza ID:", store.id);
    console.log("Operator:", actor.name);
    console.log("Rol:", actor.role);

    async function verifyActor() {
      const current = await prisma.user.findFirst({
        where: {
          id: actor!.id,
          storeId: store.id,
          active: true,
          emailVerified: true,
          authVersion: actor!.authVersion,
          role: { in: ["OWNER", "MANAGER"] },
        },
        select: { id: true },
      });

      if (!current) {
        throw new Error("Operator yetkisi degisti.");
      }
    }

    const options = {
      onlyNew: true,
      allowIncomplete: true,
    };

    const batches: string[][][] = [];

    for (let i = 0; i < rows.length; i += 100) {
      batches.push(rows.slice(i, i + 100));
    }

    const tokens: string[] = [];
    let newCount = 0;
    let skippedCount = 0;
    let inactiveCount = 0;
    let errorCount = 0;

    for (const [index, batch] of batches.entries()) {
      await verifyActor();

      const result = await runProductImport(
        store.id, actor.id, batch, undefined, options, actor.authVersion
      );

      tokens.push(result.token);

      for (const row of result.preview) {
        if (row.skipped) {
          skippedCount++;
        } else if (row.error) {
          errorCount++;
          console.error(row.barcode, row.error);
        } else {
          newCount++;
          if (row.incomplete) inactiveCount++;
        }
      }

      console.log(`Onizleme: ${index + 1}/${batches.length}`);
    }

    console.log("Yeni urun:", newCount);
    console.log("Atlanan:", skippedCount);
    console.log("Pasif urun:", inactiveCount);
    console.log("Hatali:", errorCount);

    if (errorCount) {
      throw new Error("Hatali satirlar nedeniyle aktarim durduruldu.");
    }

    if (!apply) {
      console.log("Urun kaydi yapilmadi.");
      return;
    }

    if (!newCount) {
      console.log("Eklenecek yeni urun yok.");
      return;
    }

    const { createInterface } =
      await import("node:readline/promises");

    const terminal = createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    const expected = `IMPORT ${store.id} ${newCount}`;

    let confirmation: string;

    try {
      console.log("Onaylamak icin aynen yazin:", expected);
      confirmation = await terminal.question("Onay: ");
    } finally {
      terminal.close();
    }

    if (confirmation !== expected) {
      console.log("Aktarim iptal edildi.");
      return;
    }

    let saved = 0;

    for (const [index, batch] of batches.entries()) {
      try {
        await verifyActor();

        const result = await runProductImport(
          store.id, actor.id, batch, tokens[index], options, actor.authVersion
        );

        if (!result.saved) {
          throw new Error("Onizleme degisti. Yeniden kontrol gerekli.");
        }

        saved += result.preview.filter(row => !row.skipped).length;

        console.log(`Kayit: ${index + 1}/${batches.length}`);
      } catch (error) {
        console.error("Kaydi dogrulanan yeni urun:", saved);
        console.error("Son denenen grup:", index + 1);
        console.error("Tekrar denemeden once urun listesini kontrol edin.");
        throw error;
      }
    }

    console.log("Kaydedilen yeni urun:", saved);
    console.log("Aktarim tamamlandi.");
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  const file = process.argv[2];

  const mode = process.argv[3] ?? "--validate";

  if (!file || process.argv.length > 4 ||
      !["--validate", "--preview", "--apply"].includes(mode)) {
    throw new Error(
      "Kullanim: pnpm exec tsx scripts/import-products.ts <dosya> [--validate|--preview|--apply]"
    );
  }

  const rows = await readProducts(file);

  if (!rows.length || rows.length > MAX_ROWS) {
    throw new Error("Gecersiz urun sayisi.");
  }

  const seen = new Set<string>();
  const errors: string[] = [];
  let incomplete = 0;

  rows.forEach(([barcode, name, price, tax], index) => {
    const line = index + 2;
    const salePrice = price.replace(",", ".");
    const vatRate = tax.replace(",", ".");

    if (!/^\d{3,30}$/.test(barcode)) {
      errors.push(`${line}: Gecersiz barkod`);
    }

    if (name.length < 2 || name.length > 150) {
      errors.push(`${line}: Gecersiz urun adi`);
    }

    if (seen.has(barcode)) {
      errors.push(`${line}: Mukerrer barkod ${barcode}`);
    }

    seen.add(barcode);

    if (price && !/^\d{1,10}(\.\d{1,2})?$/.test(salePrice)) {
      errors.push(`${line}: Gecersiz fiyat`);
    }

    if (tax && (
      !/^\d{1,3}(\.\d{1,2})?$/.test(vatRate) ||
      Number(vatRate) > 100
    )) {
      errors.push(`${line}: Gecersiz KDV`);
    }

    if (!price || Number(salePrice) === 0 || !tax) {
      incomplete++;
    }
  });

  console.log("\n=== AKILLI BAKKAL URUN AKTARIMI ===");
  console.log("Mod: Yerel dosya dogrulama");
  console.log("Toplam urun:", rows.length);
  console.log("Eksik bilgili urun:", incomplete);
  console.log("Dogrulama hatasi:", errors.length);
  console.log("Veritabanina yazilan urun: 0");

  for (const error of errors.slice(0, 30)) {
    console.error(error);
  }

  if (errors.length) {
    process.exitCode = 1;
    return;
  }

  if (mode !== "--validate") {
    await importToDatabase(rows, mode === "--apply");
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
