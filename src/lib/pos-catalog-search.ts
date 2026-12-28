type SearchableProduct = {
  name: string;
  barcode: string;
  allBarcodes?: readonly string[];
  packageBarcodes?: readonly { barcode: string }[];
  category: string;
};

/** The cache lives only as long as this immutable catalog snapshot. Normalize lazily
 * so a POS that never searches by name pays no extra startup cost. */
export function createPosCatalogSearch<T extends SearchableProduct>(products: readonly T[]) {
  const normalized = new WeakMap<T, string[]>();
  return (query: string, category: string, barcodelessOnly: boolean): T[] => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return products.filter(product => {
      if (barcodelessOnly && (product.barcode.trim() || product.allBarcodes?.length || product.packageBarcodes?.length)) return false;
      if (category !== "Tümü" && product.category !== category) return false;
      if (!q) return true;
      let terms = normalized.get(product);
      if (!terms) {
        terms = [product.name, product.barcode, ...(product.allBarcodes ?? []),
          ...(product.packageBarcodes ?? []).map(pack => pack.barcode)].map(term => term.toLocaleLowerCase("tr-TR"));
        normalized.set(product, terms);
      }
      return terms.some(term => term.includes(q));
    });
  };
}
