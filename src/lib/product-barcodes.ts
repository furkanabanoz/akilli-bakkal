export type PackageBarcode = { barcode: string; packageId: string; name: string; baseQuantity: string; baseUnitSnapshot: string };
type BarcodeRow = { barcode: string; package?: { id: string; name: string; baseQuantity: { toString(): string }; baseUnitSnapshot: string; active: boolean; storeId: string; productId: string } | null };

export function productBarcodeCatalog(rows: BarcodeRow[], scope: { storeId: string; productId: string; unit: string }) {
  return {
    // Older clients must never treat a newly introduced carton barcode as one base unit.
    barcodes: rows.filter(row => !row.package).map(row => row.barcode),
    packageBarcodes: rows.flatMap(row => {
      const pack = row.package;
      return pack?.active && pack.storeId === scope.storeId && pack.productId === scope.productId && pack.baseUnitSnapshot === scope.unit
        ? [{ barcode: row.barcode, packageId: pack.id, name: pack.name, baseQuantity: pack.baseQuantity.toString(), baseUnitSnapshot: pack.baseUnitSnapshot }] : [];
    }),
  };
}
