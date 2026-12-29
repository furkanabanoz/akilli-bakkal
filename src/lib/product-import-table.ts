/** Browser and unit-test safe helpers. Never infer prices or taxes from unlabeled cells. */
export function hasBarcodeNameFirstRow(rows: string[][]): boolean {
  const first = rows[0];
  return !!first && first.length >= 2 && /^\d{3,30}$/.test(first[0].trim()) &&
    first[1].trim().length >= 2 && /\p{L}/u.test(first[1]);
}

export function headerlessProductTable(rows: string[][]): string[][] {
  const width = rows[0]?.length ?? 0;
  if (width < 2 || width > 50) throw new Error("En az 2, en fazla 50 sütun kullanılabilir.");
  return [Array.from({ length: width }, (_, index) =>
    index === 0 ? "Barkod" : index === 1 ? "Ürün adı" : `Sütun ${index + 1}`), ...rows];
}

export function parseBarcodeNameLines(content: string): string[][] | null {
  const lines = content.trim().split(/\r?\n/).filter(line => line.trim());
  const rows = lines.map(line => /^\s*(\d{3,30})[ \t]+(\S.*?)\s*$/.exec(line));
  // Do not guess if the list has any ambiguous line (including mixed delimiters).
  if (!rows.length || rows.some(row => !row || !/\p{L}/u.test(row[2]))) return null;
  return rows.map(row => [row![1], row![2]]);
}
