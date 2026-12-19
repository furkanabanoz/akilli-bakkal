import { Client } from "pg";

const db = new Client({ connectionString: process.env.DIRECT_URL });
const queries = {
  posName: `SELECT id, name FROM "Product" WHERE "storeId" = 'perf' AND active
    AND name ILIKE '%product 199%' ORDER BY name LIMIT 40`,
  barcode: `SELECT "productId" FROM "ProductBarcode" WHERE "storeId" = 'perf' AND barcode = '2000000019999'`,
  dashboard: `SELECT COUNT(*), SUM(total) FROM "Sale" WHERE "storeId" = 'perf'
    AND "createdAt" >= NOW() - INTERVAL '1 day'`,
  dashboardStockBefore: `SELECT p.id, p.name, p."minStock", c.name AS category, i.quantity
    FROM "Product" p LEFT JOIN "Inventory" i ON i."productId" = p.id AND i."storeId" = p."storeId"
    LEFT JOIN "Category" c ON c.id = p."categoryId" AND c."storeId" = p."storeId"
    WHERE p."storeId" = 'perf' AND p.active`,
  dashboardStockAfter: `WITH stock AS (
    SELECT p.id, p.name, p."minStock", p."categoryId", COALESCE(i.quantity,0) AS quantity
    FROM "Product" p LEFT JOIN "Inventory" i ON i."productId" = p.id AND i."storeId" = p."storeId"
    WHERE p."storeId" = 'perf' AND p.active
  ), low AS (
    SELECT * FROM stock WHERE quantity <= "minStock" ORDER BY quantity, id LIMIT 8
  ) SELECT COALESCE(SUM(quantity),0)::text AS total,
    COUNT(*) FILTER (WHERE quantity <= "minStock")::int AS count,
    (SELECT json_agg(json_build_object('quantity',low.quantity::text,'product',json_build_object(
      'id',low.id,'name',low.name,'minStock',low."minStock"::text,'category',c.name
    )) ORDER BY low.quantity,low.id) FROM low
    LEFT JOIN "Category" c ON c.id=low."categoryId" AND c."storeId"='perf') AS low
    FROM stock`,
  report: `SELECT p."productId", SUM(p."lineTotal") FROM "SaleItem" p JOIN "Sale" s ON s.id=p."saleId"
    WHERE s."storeId" = 'perf' AND s."createdAt" >= NOW() - INTERVAL '30 days'
    GROUP BY p."productId" ORDER BY SUM(p."lineTotal") DESC LIMIT 20`,
  accountingHistory: `SELECT id, "createdAt", total FROM "Sale" WHERE "storeId" = 'perf'
    AND "createdAt" >= NOW() - INTERVAL '30 days' ORDER BY "createdAt" DESC LIMIT 50`,
  historyDeepOffset: `SELECT id, "createdAt" FROM "Sale" WHERE "storeId" = 'perf'
    ORDER BY "createdAt" DESC, id DESC OFFSET 90000 LIMIT 50`,
  stockHistory: `SELECT id, "quantityChange" FROM "StockMovement" WHERE "storeId" = 'perf'
    AND "productId" = 'p19999' ORDER BY "createdAt" DESC LIMIT 50`,
};

await db.connect();
try {
  await db.query("BEGIN READ ONLY");
  await db.query("SET LOCAL statement_timeout = '30s'");
  const counts = await db.query(`SELECT
    (SELECT COUNT(*) FROM "Product") AS products, (SELECT COUNT(*) FROM "Sale") AS sales,
    (SELECT COUNT(*) FROM "SaleItem") AS items, (SELECT COUNT(*) FROM "Customer") AS customers,
    (SELECT COUNT(*) FROM "StockMovement") AS movements`);
  console.log(JSON.stringify(counts.rows[0]));
  for (const [label, sql] of Object.entries(queries)) {
    const times = [];
    for (let run = 0; run < 6; run++) {
      const { rows } = await db.query("EXPLAIN (ANALYZE, FORMAT JSON) " + sql);
      if (run > 0) times.push(rows[0]["QUERY PLAN"][0]["Execution Time"]);
    }
    times.sort((a, b) => a - b);
    const result = await db.query(sql);
    console.log(JSON.stringify({ label, medianMs: times[2], maxMs: times[4],
      rows: result.rowCount, jsonBytes: Buffer.byteLength(JSON.stringify(result.rows)) }));
  }
} finally {
  await db.end();
}
