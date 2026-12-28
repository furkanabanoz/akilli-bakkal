// CPU-only, synthetic comparison of the previous filter and snapshot search.
// Run separately from browser/load suites: node --import tsx scripts/measure-pos-catalog-search.ts
import assert from "node:assert/strict";
import { createPosCatalogSearch } from "../src/lib/pos-catalog-search";

const products = Array.from({ length: 20_000 }, (_, i) => ({
  id: `p${i}`, name: `IŞIK İNCİR Synthetic product ${i}`, barcode: `20000000${i}`,
  allBarcodes: [`secondary${i}`], packageBarcodes: [{ barcode: `pack${i}` }],
  category: i % 2 ? "Meyve" : "Genel",
}));
function previousSearch(query: string, category: string, barcodelessOnly: boolean) {
  const q = query.trim().toLocaleLowerCase("tr-TR");
  return products.filter(product => {
    if (barcodelessOnly && (product.barcode.trim() || product.allBarcodes.length || product.packageBarcodes.length)) return false;
    const matchesCategory = category === "Tümü" || product.category === category;
    const matchesSearch = !q || product.name.toLocaleLowerCase("tr-TR").includes(q) ||
      product.barcode.toLocaleLowerCase("tr-TR").includes(q) ||
      product.allBarcodes.some(code => code.toLocaleLowerCase("tr-TR").includes(q)) ||
      product.packageBarcodes.some(pack => pack.barcode.toLocaleLowerCase("tr-TR").includes(q));
    return matchesCategory && matchesSearch;
  });
}
const queries = ["", "s", "sy", "syn", "synthetic", "synthetic product 19", "2000000019999", "secondary19999", "pack19999", "ışık", "incir", "no result"];
const cases = queries.flatMap(query => ["Tümü", "Meyve"].map(category => ({ query, category, barcodelessOnly: false })));
cases.push({ query: "", category: "Tümü", barcodelessOnly: true });
const search = createPosCatalogSearch(products);
for (const { query, category, barcodelessOnly } of cases) {
  assert.deepEqual(search(query, category, barcodelessOnly).map(p => p.id),
    previousSearch(query, category, barcodelessOnly).map(p => p.id));
}
function run(filter: typeof previousSearch) {
  let count = 0;
  const start = performance.now();
  for (const { query, category, barcodelessOnly } of cases) count += filter(query, category, barcodelessOnly).length;
  return { ms: performance.now() - start, count };
}
const before: number[] = [], after: number[] = [], cold: number[] = [];
for (let i = 0; i < 5; i++) {
  const times = i % 2 ? [run(search), run(previousSearch)] : [run(previousSearch), run(search)];
  const [a, b] = i % 2 ? times.reverse() : times;
  assert.equal(a.count, b.count);
  before.push(a.ms); after.push(b.ms);
  const firstSearch = run(createPosCatalogSearch(products));
  assert.equal(firstSearch.count, a.count);
  cold.push(firstSearch.ms);
}
const median = (xs: number[]) => Math.round([...xs].sort((a,b) => a-b)[Math.floor(xs.length / 2)] * 100) / 100;
console.log(JSON.stringify({ products: products.length, queriesPerRound: cases.length, rounds: 5,
  equivalentResults: true, previousMedianMs: median(before), warmSnapshotMedianMs: median(after), newSnapshotMedianMs: median(cold) }));
