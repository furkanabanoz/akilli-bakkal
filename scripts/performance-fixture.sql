BEGIN;
DO $$
BEGIN
  IF current_database() !~ '^akilli_bakkal_acceptance_test_[a-f0-9]{12}$'
     OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet THEN
    RAISE EXCEPTION 'Performance fixtures require the disposable loopback test database';
  END IF;
END $$;
INSERT INTO "Store" (id, name, "updatedAt") VALUES ('perf', 'Synthetic performance store', NOW());
INSERT INTO "User" (id, "storeId", name, email, "passwordHash", role, "updatedAt")
VALUES ('perf-user', 'perf', 'Synthetic user', 'perf@example.invalid', 'disabled-fixture', 'OWNER', NOW());
INSERT INTO "Product" (id, "storeId", name, "salePrice", "updatedAt")
SELECT 'p' || n, 'perf', 'Synthetic product ' || n, 12.50, NOW()
FROM generate_series(1, 20000) n;
INSERT INTO "ProductBarcode" (id, "productId", "storeId", barcode)
SELECT 'b' || n, 'p' || n, 'perf', '20000' || lpad(n::text, 8, '0')
FROM generate_series(1, 20000) n;
INSERT INTO "Customer" (id, "storeId", name, "updatedAt")
SELECT 'c' || n, 'perf', 'Synthetic customer ' || n, NOW()
FROM generate_series(1, 5000) n;
INSERT INTO "Sale" (id, "storeId", "userId", "customerId", "paymentMethod", total, subtotal, "createdAt")
SELECT 's' || n, 'perf', 'perf-user', 'c' || (1 + n % 5000), 'CASH',
  62.50, 62.50, NOW() - n * INTERVAL '1 minute'
FROM generate_series(1, 100000) n;
INSERT INTO "SaleItem" (id, "saleId", "productId", "productName", quantity, "unitPrice", "lineTotal")
SELECT 'i' || n, 's' || (1 + (n-1)/5), 'p' || (1 + n % 20000), 'Synthetic item', 1, 12.50, 12.50
FROM generate_series(1, 500000) n;
INSERT INTO "StockMovement" (id, "productId", "storeId", type, "quantityChange", "createdAt")
SELECT 'm' || n, 'p' || (1 + n % 20000), 'perf', 'ADJUSTMENT', 1, NOW() - n * INTERVAL '1 second'
FROM generate_series(1, 1000000) n;
COMMIT;
ANALYZE;
