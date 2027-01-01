// A deliberately isolated, in-memory example. No database, auth, APIs, payment
// integration, offline queue, browser storage, or application-domain imports.
export const demoProducts = [
  { id: "D001", name: "Süt 1 L", category: "Süt ve kahvaltı", price: 3950, stock: 8, minimum: 3 },
  { id: "D002", name: "Ekmek", category: "Fırın", price: 1500, stock: 12, minimum: 3 },
  { id: "D003", name: "Yumurta 10'lu", category: "Süt ve kahvaltı", price: 7900, stock: 5, minimum: 2 },
  { id: "D004", name: "Su 1.5 L", category: "İçecek", price: 1250, stock: 18, minimum: 4 },
  { id: "D005", name: "Filtre kahve 250 g", category: "İçecek", price: 18900, stock: 4, minimum: 2 },
  { id: "D006", name: "Makarna 500 g", category: "Temel gıda", price: 3200, stock: 10, minimum: 3 },
] as const;
export type DemoPayment = "CASH" | "CARD";
type DemoProductId = typeof demoProducts[number]["id"];
type Counts = Record<DemoProductId, number>;
export type DemoSale = { number: number; units: number; total: number; payment: DemoPayment };
export type DemoState = {
  stock: Counts; cart: Counts; sales: DemoSale[]; saleCount: number; units: number;
  cash: number; card: number; message: string;
};
type Action = { type: "add" | "remove"; id: DemoProductId } | { type: "sale"; payment: DemoPayment } | { type: "clear" | "reset" };

function counts(value: "stock" | "zero"): Counts {
  return Object.fromEntries(demoProducts.map(p => [p.id, value === "stock" ? p.stock : 0])) as Counts;
}
export function initialDemo(): DemoState {
  return { stock: counts("stock"), cart: counts("zero"), sales: [], saleCount: 0, units: 0, cash: 0, card: 0, message: "Bir ürün seçerek örnek satışa başlayın." };
}
export function demoCart(state: DemoState) {
  const lines = demoProducts.filter(p => state.cart[p.id] > 0).map(p => ({ ...p, quantity: state.cart[p.id], subtotal: p.price * state.cart[p.id] }));
  return { lines, total: lines.reduce((sum, p) => sum + p.subtotal, 0), units: lines.reduce((sum, p) => sum + p.quantity, 0) };
}
export function demoReduce(state: DemoState, action: Action): DemoState {
  if (action.type === "reset") return initialDemo();
  if (action.type === "clear") return { ...state, cart: counts("zero"), message: "Örnek sepet temizlendi; stok değişmedi." };
  if (action.type === "add" || action.type === "remove") {
    const product = demoProducts.find(p => p.id === action.id);
    if (!product) return state;
    const quantity = state.cart[product.id];
    if (action.type === "add" && quantity >= state.stock[product.id]) return { ...state, message: "Örnek stok sınırına ulaştınız." };
    return { ...state, cart: { ...state.cart, [product.id]: Math.max(0, quantity + (action.type === "add" ? 1 : -1)) }, message: action.type === "add" ? product.name + " sepete eklendi." : product.name + " adedi azaltıldı." };
  }
  if (action.type === "sale") {
    if (action.payment !== "CASH" && action.payment !== "CARD") return state;
    const { lines, total, units } = demoCart(state);
    if (!units) return { ...state, message: "Önce sepete ürün ekleyin." };
    if (lines.some(p => p.quantity > state.stock[p.id])) return { ...state, message: "Örnek stok yetersiz." };
    const stock = { ...state.stock };
    for (const p of lines) stock[p.id] -= p.quantity;
    const sale = { number: state.saleCount + 1, units, total, payment: action.payment };
    return { ...state, stock, cart: counts("zero"), sales: [sale, ...state.sales].slice(0, 5), saleCount: sale.number, units: state.units + units,
      cash: state.cash + (action.payment === "CASH" ? total : 0), card: state.card + (action.payment === "CARD" ? total : 0),
      message: `Örnek satış #${sale.number} tamamlandı. Stok ve örnek kasa güncellendi.` };
  }
  return state;
}
