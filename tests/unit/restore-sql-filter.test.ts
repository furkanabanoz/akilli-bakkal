import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { describe, expect, it } from "vitest";
import { createRestoreSqlFilter } from "../../scripts/restore-sql-filter";

async function filtered(input: string, chunkSize: number) {
  const bytes = Buffer.from(input, "utf8");
  const chunks: Buffer[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) chunks.push(bytes.subarray(offset, offset + chunkSize));
  const result: Buffer[] = [];
  await pipeline(Readable.from(chunks), createRestoreSqlFilter(), new Writable({
    write(chunk, _encoding, done) { result.push(Buffer.from(chunk)); done(); },
  }));
  return Buffer.concat(result).toString("utf8");
}

describe("portable PostgreSQL restore SQL filter", () => {
  const annotation = 'ALTER TABLE ONLY public."Store" ALTER COLUMN name SET (pg_attver=12);';
  const payload = `COPY public."Store" (name) FROM stdin;\nİşletme: Çığ, Şöğüt, ğüşiöç 🛒\n${annotation}\n\\.\n`;
  it("keeps Unicode and COPY rows byte-for-byte at split UTF-8 boundaries", async () => {
    const input = `${annotation}\n${payload}SELECT 'Espiye';\n`;
    for (const size of [1, 2, 3, 5, 23, 4096]) expect(await filtered(input, size)).toBe(`${payload}SELECT 'Espiye';\n`);
  });
  it("preserves CRLF, ordinary SQL, and final lines without a newline", async () => {
    const input = `${annotation}\r\nSELECT 'Türkçe';\r\n${annotation}`;
    expect(await filtered(input, 1)).toBe("SELECT 'Türkçe';\r\n");
    expect(await filtered("SELECT 'İ';", 1)).toBe("SELECT 'İ';");
  });
});
