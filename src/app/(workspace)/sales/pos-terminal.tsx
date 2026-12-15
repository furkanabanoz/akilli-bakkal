
"use client";

import {
  useMemo,
  useState,
  useRef,
  useEffect,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import { useRouter } from "next/navigation";
import Link from "next/link";

import {
  Barcode,
  CheckCircle2,
  Minus,
  Plus,
  ShoppingCart,
  Trash2,
  Package,
  ScanLine,
  LayoutGrid,
  X,
  Banknote,
  CreditCard,
  AlertCircle,
  UserRound,
} from "lucide-react";

import { completeSale } from "./actions";

type ProductUnit =
  | "PIECE"
  | "KG"
  | "GRAM"
  | "LITER"
  | "METER";

type Product = {
  id: string;
  name: string;
  price: number;
  stock: number;
  barcode: string;
  category: string;
  unit: ProductUnit;
  vatRate: number;
};

type CartItem = {
  productId: string;
  quantity: number;
};

type CustomerOption = {
  id: string;
  name: string;
};


type NekacaSearchItem = {
  id: number;
  name: string;
  brand?: string;
  price: {
    min: number;
    currency: string;
    offer_count: number;
    checked_at: string;
  };
  url: string;
};

const currency = (value: number) =>
  value.toLocaleString("tr-TR", {
    style: "currency",
    currency: "TRY",
  });

const unitLabels: Record<ProductUnit, string> = {
  PIECE: "adet",
  KG: "kg",
  GRAM: "gram",
  LITER: "litre",
  METER: "metre",
};

function formatQuantity(value: number) {
  return value.toLocaleString("tr-TR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}

function getQuantityStep(unit: ProductUnit) {
  return unit === "PIECE" ? 1 : 0.001;
}

function calculateVatIncluded(gross: number, rate: number) {
  if (rate <= 0) return 0;

  return gross - gross / (1 + rate / 100);
}

function parseMoneyCents(value: string) {
  const normalized = value.trim().replace(",", ".");
  if (!/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(normalized)) return null;
  const cents = Math.round(Number(normalized) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

export default function PosTerminal({
  products,
}: {
  products: Product[];
}) {
  const router = useRouter();

  const [barkodOkuBarcode, setBarkodOkuBarcode] = useState("");
  const [barkodOkuItems, setBarkodOkuItems] = useState<any[]>([]);
  const [barkodOkuLoading, setBarkodOkuLoading] = useState(false);
  const [barkodOkuError, setBarkodOkuError] = useState("");

  const searchRef = useRef<HTMLInputElement>(null);
  const checkoutFormRef = useRef<HTMLFormElement>(null);

  // Barkod okuyucu değişkenleri.
  const barcodeBufferRef = useRef("");
  const barcodeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastBarcodeTimeRef = useRef(0);
  const barcodeFastRef = useRef(true);
  const barcodeProcessingRef = useRef(false);
  const checkoutAttemptRef = useRef<{
    fingerprint: string;
    idempotencyKey: string;
  } | null>(null);

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Tümü");

  const [nekacaItems, setNekacaItems] = useState<NekacaSearchItem[]>([]);
  const [nekacaLoading, setNekacaLoading] = useState(false);
  const [nekacaQueriedQuery, setNekacaQueriedQuery] = useState("");
  const [nekacaError, setNekacaError] = useState("");

  const [cart, setCart] = useState<CartItem[]>([]);

  const [quantityInputs, setQuantityInputs] = useState<
    Record<string, string>
  >({});

  const [paymentMethod, setPaymentMethod] =
    useState<"CASH" | "CARD" | "CREDIT" | "MIXED">("CASH");
  const [cashSplitInput, setCashSplitInput] = useState("0");
  const [cardSplitInput, setCardSplitInput] = useState("0");
  const [creditSplitInput, setCreditSplitInput] = useState("0");
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerResults, setCustomerResults] = useState<CustomerOption[]>([]);
  const [selectedCustomer, setSelectedCustomer] =
    useState<CustomerOption | null>(null);
  const [customerSearchError, setCustomerSearchError] = useState("");
  const [discountInput, setDiscountInput] = useState("0");
  const [cashReceivedInput, setCashReceivedInput] = useState("");
  const [receiptSaleId, setReceiptSaleId] = useState("");

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [busy, setBusy] = useState(false);
  const [scannerFocused, setScannerFocused] = useState(false);
  const [showPos, setShowPos] = useState(false);

  // Kategorileri otomatik oluştur.
  const categories = useMemo(
    () => [
      "Tümü",
      ...Array.from(
        new Set(
          products
            .map((p) => p.category.trim())
            .filter((c) => c && c !== "Kategorisiz"),
        ),
      ).sort((a, b) => a.localeCompare(b, "tr")),
      ...(products.some((p) => p.category === "Kategorisiz")
        ? ["Kategorisiz"]
        : []),
    ],
    [products],
  );

  // Ürün arama.
  const filteredProducts = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr-TR");

    return products.filter((product) => {
      const matchesCategory =
        category === "Tümü" || product.category === category;

      const matchesSearch =
        !q ||
        product.name.toLocaleLowerCase("tr-TR").includes(q) ||
        product.barcode.toLocaleLowerCase("tr-TR").includes(q);

      return matchesCategory && matchesSearch;
    });
  }, [products, query, category]);

  // Sepet ürünlerinin detayları.
  const cartDetails = useMemo(
    () =>
      cart.flatMap((item) => {
        const product = products.find(
          (p) => p.id === item.productId,
        );

        return product
          ? [{ ...product, quantity: item.quantity }]
          : [];
      }),
    [cart, products],
  );

  // Toplam hesaplamaları.
  const total = cartDetails.reduce(
    (sum, item) => sum + Math.round(item.price * item.quantity * 100),
    0,
  ) / 100;

  const totalVat = cartDetails.reduce(
    (sum, item) =>
      sum +
      calculateVatIncluded(
        item.price * item.quantity,
        item.vatRate,
      ),
    0,
  );

  const subtotal = total - totalVat;
  const discountValue = Number(discountInput.replace(",", "."));
  const displayedDiscount =
    Number.isFinite(discountValue) && discountValue > 0
      ? Math.min(discountValue, total)
      : 0;
  const payableTotal =
    Math.round(Math.max(0, total - displayedDiscount) * 100) / 100;
  const receivedValue = Number(cashReceivedInput.replace(",", "."));
  const mixedCashCents = parseMoneyCents(cashSplitInput);
  const mixedCardCents = parseMoneyCents(cardSplitInput);
  const mixedCreditCents = parseMoneyCents(creditSplitInput);
  const mixedTotalCents =
    mixedCashCents === null || mixedCardCents === null || mixedCreditCents === null
      ? null
      : mixedCashCents + mixedCardCents + mixedCreditCents;
  const mixedPayableCents = Math.round(payableTotal * 100);
  const needsCreditCustomer =
    paymentMethod === "CREDIT" ||
    (paymentMethod === "MIXED" &&
      mixedCreditCents !== null &&
      mixedCreditCents > 0);
  const cashTenderCents =
    paymentMethod === "MIXED"
      ? mixedCashCents
      : paymentMethod === "CASH"
        ? mixedPayableCents
        : 0;
  const needsCashReceived =
    paymentMethod === "CASH" ||
    (paymentMethod === "MIXED" &&
      mixedCashCents !== null &&
      mixedCashCents > 0);

  const totalQuantity = cart.reduce(
    (sum, item) => sum + item.quantity,
    0,
  );

  // İlk açılışta barkod alanına odaklan.
  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  // POS klavye kısayolları: F2 ürün arama, Escape aramayı temizle.
  useEffect(() => {
    function handleGlobalShortcuts(event: globalThis.KeyboardEvent) {
      if (event.key === "F2" && !showPos) {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }

      if (event.key === "F8" && !showPos) {
        event.preventDefault();
        checkoutFormRef.current?.requestSubmit();
      }

      if (event.key === "Escape" && !showPos) {
        setQuery("");
        setError("");
        resetBarcodeBuffer();
      }
    }

    window.addEventListener("keydown", handleGlobalShortcuts);
    return () => window.removeEventListener("keydown", handleGlobalShortcuts);
  }, [showPos]);



  useEffect(() => {
    const q = customerQuery.trim();
    if (!needsCreditCustomer || q.length < 2 || selectedCustomer) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/customers/search?q=${encodeURIComponent(q)}`,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error("customer search failed");
        const data = (await response.json()) as {
          customers: CustomerOption[];
        };
        setCustomerResults(data.customers);
        setCustomerSearchError("");
      } catch {
        if (!controller.signal.aborted) {
          setCustomerResults([]);
          setCustomerSearchError("Müşteri araması yapılamadı.");
        }
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [customerQuery, needsCreditCustomer, selectedCustomer]);


  // Nekaça sorgusu yalnızca kullanıcı butona bastığında çalışır.
  async function searchNekaca() {
    const q = query.trim();

    if (q.length < 2 || nekacaLoading || nekacaQueriedQuery === q) {
      return;
    }

    setNekacaLoading(true);
    setNekacaItems([]);
    setNekacaError("");
    setNekacaQueriedQuery(q);

    try {
      const response = await fetch(
        `/api/nekaca/search?q=${encodeURIComponent(q)}`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Nekaça sorgusu başarısız.");
      }

      const items = Array.isArray(data.items) ? data.items : [];

setNekacaItems(items);

if (items.length === 0) {
  setNekacaError("Nekaça'da eşleşen ürün bulunamadı.");
}
    } catch (err) {
      setNekacaQueriedQuery("");
      setNekacaError(
        err instanceof Error ? err.message : "Nekaça bağlantı hatası."
      );
    } finally {
      setNekacaLoading(false);
    }
  }
  async function searchBarkodOku() {
  const barcode = barkodOkuBarcode.trim();

  if (!/^\d{8,14}$/.test(barcode) || barkodOkuLoading) {
    setBarkodOkuError("Geçerli bir barkod numarası girin.");
    return;
  }

  setBarkodOkuLoading(true);
  setBarkodOkuItems([]);
  setBarkodOkuError("");

  try {
    const response = await fetch(
      `/api/barkodoku/search?barcode=${encodeURIComponent(barcode)}`
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "BarkodOku sorgusu başarısız.");
    }

    const items = Array.isArray(data) ? data : [];

    setBarkodOkuItems(items);

    if (items.length === 0) {
      setBarkodOkuError("Bu barkodla eşleşen ürün bulunamadı.");
    } else if (!items.some((item) => item.text)) {
      setBarkodOkuError("Ürün adı bilgisi bulunamadı.");
    }
  } catch (error) {
    setBarkodOkuError(
      error instanceof Error ? error.message : "Bağlantı hatası."
    );
  } finally {
    setBarkodOkuLoading(false);
  }
}

  // Bekleyen barkod zamanlayıcısını temizle.
  useEffect(() => {
    return () => {
      if (barcodeTimerRef.current) {
        clearTimeout(barcodeTimerRef.current);
      }
    };
  }, []);

  // Barkod tamponunu sıfırla.
  function resetBarcodeBuffer() {
    barcodeBufferRef.current = "";
    lastBarcodeTimeRef.current = 0;
    barcodeFastRef.current = true;

    if (barcodeTimerRef.current) {
      clearTimeout(barcodeTimerRef.current);
      barcodeTimerRef.current = null;
    }
  }

  // Ürünü sepete ekle.
  function addProduct(product: Product) {
    if (busy) return;

    setError("");
    setSuccess("");
    setReceiptSaleId("");

    if (product.stock <= 0) {
      setError(`${product.name}: Stokta ürün yok.`);
      return;
    }

    const existing = cart.find(
      (item) => item.productId === product.id,
    );

    const step = getQuantityStep(product.unit);

    const nextQuantity =
      (existing?.quantity ?? 0) + step;

    if (nextQuantity > product.stock) {
      setError(`${product.name}: Stok miktarı yetersiz.`);
      return;
    }

    setCart((current) => {
      const found = current.some(
        (item) => item.productId === product.id,
      );

      if (found) {
        return current.map((item) =>
          item.productId === product.id
            ? { ...item, quantity: nextQuantity }
            : item,
        );
      }

      return [
        ...current,
        {
          productId: product.id,
          quantity: step,
        },
      ];
    });

    setQuantityInputs((current) => {
      const next = { ...current };
      delete next[product.id];
      return next;
    });

    setQuery("");

    searchRef.current?.focus();
  }

  // Barkod okutma işlemi.
  function processBarcode(code: string) {
    const barcode = code.trim();

    if (!barcode || busy) return;

    if (barcodeProcessingRef.current) return;

    barcodeProcessingRef.current = true;

    resetBarcodeBuffer();

    // Barkod okutulduğunda aramayı temizle.
    setQuery("");
    setError("");
    setSuccess("");

    const product = products.find(
      (item) => item.barcode.trim() === barcode,
    );

    if (!product) {
      setError(`Barkod bulunamadı: ${barcode}`);
      barcodeProcessingRef.current = false;
      searchRef.current?.focus();
      return;
    }

    if (product.stock <= 0) {
      setError(`${product.name}: Stokta ürün yok.`);
      barcodeProcessingRef.current = false;
      searchRef.current?.focus();
      return;
    }

    addProduct(product);

    barcodeProcessingRef.current = false;

    searchRef.current?.focus();
  }

  // Enter göndermeyen barkod okuyucuyu algıla.
  function handleScannerCharacter(
    event: KeyboardEvent<HTMLInputElement>,
  ) {
    if (event.key.length !== 1) return;

    if (
      event.ctrlKey ||
      event.altKey ||
      event.metaKey
    ) {
      return;
    }

    const now = performance.now();

    const previous = lastBarcodeTimeRef.current;

    if (
      previous > 0 &&
      now - previous > 45
    ) {
      barcodeFastRef.current = false;
    }

    if (!barcodeBufferRef.current) {
      barcodeFastRef.current = true;
    }

    barcodeBufferRef.current += event.key;

    lastBarcodeTimeRef.current = now;

    if (barcodeTimerRef.current) {
      clearTimeout(barcodeTimerRef.current);
    }

    barcodeTimerRef.current = setTimeout(() => {
      const scannedCode = barcodeBufferRef.current;

      const isFastInput = barcodeFastRef.current;

      resetBarcodeBuffer();

      // En az 6 karakterlik hızlı giriş barkod olarak değerlendirilir.
      if (
        isFastInput &&
        scannedCode.length >= 6
      ) {
        processBarcode(scannedCode);
      }
    }, 100);
  }

  // Enter tuşu kontrolü.
  function handleSearchKeyDown(
    event: KeyboardEvent<HTMLInputElement>,
  ) {
    if (event.key === "Enter") {
      event.preventDefault();

      if (busy) return;

      const scannedCode = query.trim();

      if (!scannedCode) return;

      const exactBarcode = products.find(
        (product) =>
          product.barcode.trim() === scannedCode,
      );

      if (exactBarcode) {
        processBarcode(scannedCode);
        return;
      }

      // Manuel arama sonucu tek ürünse ekle.
      if (filteredProducts.length === 1) {
        resetBarcodeBuffer();
        addProduct(filteredProducts[0]);
        return;
      }

      setError(
        filteredProducts.length === 0
          ? "Ürün veya barkod bulunamadı."
          : "Birden fazla ürün bulundu. Lütfen ürün seçin.",
      );

      return;
    }

    // Hızlı barkod girişlerini izle.
    handleScannerCharacter(event);
  }

  // Arama alanını temizle.
  function handleClearSearch() {
    resetBarcodeBuffer();

    setQuery("");
    setError("");

    searchRef.current?.focus();
  }

  // Sepet miktarını artır veya azalt.
  function changeQuantity(productId: string, delta: number) {
    if (busy) return;

    setError("");
    setSuccess("");

    const item = cart.find(
      (entry) => entry.productId === productId,
    );

    const product = products.find(
      (entry) => entry.id === productId,
    );

    if (!item || !product) return;

    const next =
      Math.round((item.quantity + delta) * 1000) / 1000;

    if (next <= 0) {
      removeProduct(productId);
      return;
    }

    if (next > product.stock) {
      setError(`${product.name}: Stok miktarı yetersiz.`);
      return;
    }

    if (
      product.unit === "PIECE" &&
      !Number.isInteger(next)
    ) {
      setError("Adet ürünlerinde küsurat kullanılamaz.");
      return;
    }

    setCart((current) =>
      current.map((entry) =>
        entry.productId === productId
          ? { ...entry, quantity: next }
          : entry,
      ),
    );

    setQuantityInputs((current) => ({
      ...current,
      [productId]: String(next),
    }));
  }

  // Miktarı elle güncelle.
  function updateQuantity(
    productId: string,
    value: string,
  ) {
    if (busy) return;

    setError("");

    setQuantityInputs((current) => ({
      ...current,
      [productId]: value,
    }));

    if (value.trim() === "") return;

    const quantity = Number(value.replace(",", "."));

    if (!Number.isFinite(quantity) || quantity <= 0) {
      return;
    }

    const product = products.find(
      (p) => p.id === productId,
    );

    if (!product) return;

    if (
      product.unit === "PIECE" &&
      !Number.isInteger(quantity)
    ) {
      setError("Adet ürünlerinde tam sayı girilmelidir.");
      return;
    }

    if (quantity > product.stock) {
      setError("Girilen miktar stoktan fazla.");
      return;
    }

    setCart((current) =>
      current.map((item) =>
        item.productId === productId
          ? { ...item, quantity }
          : item,
      ),
    );
  }

  // Miktar alanından çıkıldığında doğrula.
  function finalizeQuantityInput(productId: string) {
    const item = cart.find(
      (entry) => entry.productId === productId,
    );

    if (!item) return;

    const value = quantityInputs[productId];

    if (value === undefined || value.trim() === "") {
      setQuantityInputs((current) => ({
        ...current,
        [productId]: String(item.quantity),
      }));

      return;
    }

    const quantity = Number(value.replace(",", "."));

    const product = products.find(
      (p) => p.id === productId,
    );

    if (
      !product ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      quantity > product.stock ||
      (product.unit === "PIECE" &&
        !Number.isInteger(quantity))
    ) {
      setQuantityInputs((current) => ({
        ...current,
        [productId]: String(item.quantity),
      }));

      return;
    }

    setQuantityInputs((current) => ({
      ...current,
      [productId]: String(quantity),
    }));
  }

  // Sepetten ürün kaldır.
  function removeProduct(productId: string) {
    if (busy) return;

    setCart((current) =>
      current.filter(
        (item) => item.productId !== productId,
      ),
    );

    setQuantityInputs((current) => {
      const next = { ...current };
      delete next[productId];
      return next;
    });

    setError("");
    setSuccess("");
  }

  // Sepeti temizle.
  function clearCart() {
    if (busy) return;

    setCart([]);
    setQuantityInputs({});
    checkoutAttemptRef.current = null;
    setError("");
    setSuccess("");
  }

  function getPaymentValidationError() {
    if (needsCreditCustomer && !selectedCustomer) {
      return "Veresiye satış için önce müşteri seçin.";
    }
    if (
      paymentMethod === "MIXED" &&
      (mixedTotalCents === null ||
        mixedTotalCents !== mixedPayableCents ||
        [mixedCashCents, mixedCardCents, mixedCreditCents].filter(
          (amount) => amount !== null && amount > 0,
        ).length < 2)
    ) {
      return "En az iki ödeme yöntemi seçin ve tutarların toplamını satış tutarına eşitleyin.";
    }
    if (needsCashReceived) {
      const receivedCents = parseMoneyCents(cashReceivedInput);
      if (
        receivedCents === null ||
        cashTenderCents === null ||
        receivedCents < cashTenderCents
      ) {
        return "Alınan nakit, nakit ödeme payından az olamaz.";
      }
    }
    return null;
  }

  // Satışı tamamla.
  async function finalizeSale() {
    if (busy) return;

    setError("");
    setSuccess("");

    if (cart.length === 0) {
      setError("Önce sepete ürün ekleyin.");
      return;
    }
    const paymentError = getPaymentValidationError();
    if (paymentError) {
      setError(paymentError);
      return;
    }

    setBusy(true);

    try {
      const requestFingerprint = JSON.stringify({
        cart: [...cart]
          .map(({ productId, quantity }) => [productId, quantity])
          .sort(([left], [right]) =>
            String(left).localeCompare(String(right)),
          ),
        paymentMethod,
        customerId: needsCreditCustomer ? selectedCustomer?.id ?? null : null,
        discount: discountInput.trim().replace(",", "."),
        payments:
          paymentMethod === "MIXED"
            ? {
                cash: cashSplitInput.trim().replace(",", "."),
                card: cardSplitInput.trim().replace(",", "."),
                credit: creditSplitInput.trim().replace(",", "."),
              }
            : null,
        cashReceived:
          needsCashReceived
            ? cashReceivedInput.trim().replace(",", ".")
            : null,
      });
      let checkoutAttempt = checkoutAttemptRef.current;
      if (checkoutAttempt?.fingerprint !== requestFingerprint) {
        checkoutAttempt = {
          fingerprint: requestFingerprint,
          idempotencyKey: crypto.randomUUID(),
        };
        checkoutAttemptRef.current = checkoutAttempt;
      }

      const result = await completeSale(
        checkoutAttempt.idempotencyKey,
        cart,
        paymentMethod,
        needsCreditCustomer ? selectedCustomer?.id : undefined,
        discountInput,
        needsCashReceived
          ? cashReceivedInput
          : "",
        paymentMethod === "MIXED"
          ? [
              { method: "CASH" as const, amount: cashSplitInput },
              { method: "CARD" as const, amount: cardSplitInput },
              { method: "CREDIT" as const, amount: creditSplitInput },
            ]
          : undefined,
      );

      if (!result.success) {
        setError(result.error);
        return;
      }

      setShowPos(false);

      setCart([]);
      setQuantityInputs({});
      checkoutAttemptRef.current = null;
      setDiscountInput("0");
      setCashReceivedInput("");

      setQuery("");
      setCategory("Tümü");

      setSuccess(
        `Satış tamamlandı. Tutar: ${currency(
          Number(result.total),
        )} · No: ${result.saleId}`,
      );
      setReceiptSaleId(result.saleId);

      router.refresh();
    } catch {
      setError(
        "Bağlantı hatası oluştu. Satış durumunu kontrol edin.",
      );
    } finally {
      setBusy(false);
      searchRef.current?.focus();
    }
  }

  // Ödeme formu.
  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (busy) return;

    setError("");
    setSuccess("");

    if (cart.length === 0) {
      setError("Önce sepete ürün ekleyin.");
      return;
    }
    const paymentError = getPaymentValidationError();
    if (paymentError) {
      setError(paymentError);
      return;
    }

    if (
      paymentMethod === "CARD" ||
      (paymentMethod === "MIXED" &&
        mixedCardCents !== null &&
        mixedCardCents > 0)
    ) {
      setShowPos(true);
      return;
    }

    await finalizeSale();
  }

  function choosePaymentMethod(method: "CASH" | "CARD" | "CREDIT" | "MIXED") {
    setPaymentMethod(method);
    setError("");
    if (method === "MIXED") {
      setCashSplitInput(payableTotal.toFixed(2));
      setCardSplitInput("0");
      setCreditSplitInput("0");
    } else if (method !== "CREDIT") {
      setSelectedCustomer(null);
      setCustomerQuery("");
      setCustomerResults([]);
    }
  }

  return (
    <>
      {/* SANAL POS EKRANI */}

      {showPos && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">

            <div className="bg-gray-900 px-6 py-5 text-white">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex size-11 items-center justify-center rounded-xl bg-emerald-600">
                    <CreditCard size={24} />
                  </div>

                  <div>
                    <h2 className="text-lg font-bold">
                      Sanal POS
                    </h2>

                    <p className="text-xs text-gray-400">
                      Kartlı ödeme simülasyonu
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowPos(false)}
                  disabled={busy}
                  className="rounded-lg p-2 text-gray-300 hover:bg-gray-800 disabled:opacity-50"
                >
                  <X size={22} />
                </button>
              </div>
            </div>

            <div className="p-6">
              <div className="rounded-2xl bg-gray-100 p-6 text-center">
                <p className="text-sm text-gray-500">
                  Ödenecek tutar
                </p>

                <p className="mt-3 text-4xl font-bold text-gray-900">
                  {currency(
                    paymentMethod === "MIXED"
                      ? (mixedCardCents ?? 0) / 100
                      : payableTotal,
                  )}
                </p>

                <div className="mt-5 flex items-center justify-center gap-2 text-emerald-700">
                  <CreditCard size={20} />

                  <span className="text-sm font-semibold">
                    {paymentMethod === "MIXED"
                      ? "Kart ödeme payı"
                      : "Kart ile ödeme"}
                  </span>
                </div>
              </div>

              <div className="my-6 rounded-xl border border-blue-200 bg-blue-50 p-4">
                <div className="flex items-start gap-3">
                  <AlertCircle
                    className="shrink-0 text-blue-600"
                    size={21}
                  />

                  <div>
                    <p className="font-semibold text-blue-900">
                      Test POS cihazı
                    </p>

                    <p className="mt-1 text-sm text-blue-800">
                      Bu ekran yalnızca simülasyondur.
                      Gerçek karttan para çekilmez.
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <button
                  type="button"
                  disabled={busy || cart.length === 0}
                  onClick={() => void finalizeSale()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-4 font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <CheckCircle2 size={20} />

                  {busy
                    ? "İşlem yapılıyor..."
                    : "Ödemeyi simüle et ve onayla"}
                </button>

                <button
                  type="button"
                  onClick={() => setShowPos(false)}
                  disabled={busy}
                  className="w-full rounded-xl border border-gray-200 px-5 py-3 font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                >
                  İptal et
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ANA POS EKRANI */}

      <div className="grid items-start gap-6 xl:grid-cols-[1.25fr_0.85fr]">

        {/* ÜRÜN SEÇİM ALANI */}

        <section className="min-w-0 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">

          <div className="border-b border-gray-100 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-gray-900">
                  Ürün seçimi
                </h3>

                <p className="mt-1 text-sm text-gray-500">
                  Kategori seçebilir, ürün arayabilir veya barkod okutabilirsin.
                </p>
              </div>

              <span className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
                {products.length} aktif ürün
              </span>
            </div>

            {/* BARKOD VE ÜRÜN ARAMA */}

            <div className="mt-5">
              <div
                className={`relative rounded-2xl border-2 transition ${
                  scannerFocused
                    ? "border-emerald-500 bg-emerald-50/30"
                    : "border-gray-200"
                }`}
              >
                <ScanLine
                  size={22}
                  className="absolute left-4 top-1/2 -translate-y-1/2 text-emerald-700"
                />

                <input
                  ref={searchRef}
                  type="text"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={query}
                  disabled={busy}
                  onFocus={() => setScannerFocused(true)}
                  onBlur={() => setScannerFocused(false)}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setError("");
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Ürün adı yaz veya barkod okut..."
                  className="w-full rounded-2xl bg-transparent py-4 pl-12 pr-12 text-base outline-none placeholder:text-gray-400"
                />

                {query && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    disabled={busy}
                    aria-label="Aramayı temizle"
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                  >
                    <X size={19} />
                  </button>
                )}
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs text-gray-500">
                  <Barcode size={15} />

                  Barkod okuyucular USB veya kablosuz klavye gibi çalışabilir.
                </p>

                <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <span className="size-2 rounded-full bg-emerald-500" />

                  {scannerFocused
                    ? "Okumaya hazır"
                    : "Arama alanına tıkla"}
                </span>
              </div>
            </div>
          </div>

          {/* KATEGORİLER */}

          <div className="border-b border-gray-100 px-5 py-4 sm:px-6">
            <div className="mb-3 flex items-center gap-2">
              <LayoutGrid
                size={17}
                className="text-emerald-700"
              />

              <h4 className="text-sm font-semibold text-gray-800">
                Kategoriler
              </h4>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-2">
              {categories.map((item) => {
                const count =
                  item === "Tümü"
                    ? products.length
                    : products.filter(
                        (product) => product.category === item,
                      ).length;

                return (
                  <button
                    key={item}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setCategory(item);
                      setError("");
                    }}
                    className={`shrink-0 rounded-xl border px-4 py-2.5 text-sm font-medium transition ${
                      category === item
                        ? "border-emerald-700 bg-emerald-700 text-white shadow-sm"
                        : "border-gray-200 bg-white text-gray-700 hover:border-emerald-300 hover:bg-emerald-50"
                    }`}
                  >
                    {item}

                    <span
                      className={`ml-2 text-xs ${
                        category === item
                          ? "text-emerald-100"
                          : "text-gray-400"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>


          {/* BAĞIMSIZ BARKOD SORGULAMA */}
          <div className="mx-5 my-5 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 sm:mx-6">
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                <Barcode size={21} />
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="font-semibold text-gray-900">
                  BarkodOku ürün sorgulama
                </h4>
                <p className="mt-1 text-xs text-gray-500">
                  Barkod numarasıyla ürün adı ve mevcut fiyat kayıtlarını sorgula.
                </p>
              </div>
            </div>

            <form
              className="mt-4 flex flex-col gap-2 sm:flex-row"
              onSubmit={(event) => {
                event.preventDefault();
                void searchBarkodOku();
              }}
            >
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={14}
                value={barkodOkuBarcode}
                onChange={(event) => {
                  setBarkodOkuBarcode(event.target.value.replace(/\D/g, "").slice(0, 14));
                  setBarkodOkuError("");
                }}
                placeholder="8–14 haneli barkod numarası"
                disabled={barkodOkuLoading || busy}
                className="min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-emerald-600"
              />
              <button
                type="submit"
                disabled={barkodOkuLoading || busy}
                className="rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {barkodOkuLoading ? "Sorgulanıyor..." : "Barkodu sorgula"}
              </button>
            </form>

            {barkodOkuError && (
              <p role="status" className="mt-3 text-sm text-red-600">
                {barkodOkuError}
              </p>
            )}

            {barkodOkuItems.map((item, index) => (
              <div
                key={`${item.barcode}-${index}`}
                className="mt-3 rounded-xl border border-emerald-200 bg-white p-3"
              >
                <p className="font-semibold text-gray-900">
                  {item.text || "Ürün adı bulunamadı"}
                </p>
                <p className="mt-2 text-sm text-gray-600">
                  Barkod: {item.barcode}
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  {item.prices?.length
                    ? `${item.prices.length} fiyat kaydı bulundu.`
                    : "Henüz fiyat bilgisi bulunmuyor."}
                </p>
              </div>
            ))}
          </div>

          {/* MANUEL NEKAÇA FİYAT SORGUSU */}
          {query.trim().length >= 2 && (
            <div className="mx-5 mb-5 rounded-2xl border border-blue-100 bg-blue-50/50 p-4 sm:mx-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="font-semibold text-gray-900">
                    Nekaça fiyat karşılaştırması
                  </h4>
                  <p className="mt-1 text-xs text-gray-500">
                    Yalnızca butona bastığında sorgulama yapılır.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void searchNekaca()}
                  disabled={nekacaLoading || nekacaQueriedQuery === query.trim()}
                  className="rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {nekacaLoading
                    ? "Sorgulanıyor..."
                    : nekacaQueriedQuery === query.trim()
                      ? "Sorgulandı"
                      : "Nekaça'da fiyat sorgula"}
                </button>
               
              </div>

              {nekacaError && (
                <p className="mt-3 text-sm text-gray-600">
                  {nekacaError}
                </p>
              )}

              {nekacaItems.map((item) => (
                <div
                  key={item.id}
                  className="mt-3 rounded-xl border border-blue-100 bg-white p-3"
                >
                  <p className="font-semibold text-sm text-gray-900">
                    {item.name}
                  </p>

                  <p className="mt-2 text-xl font-bold text-blue-800">
                    {item.price.min.toLocaleString("tr-TR", {
                      style: "currency",
                      currency: item.price.currency || "TRY",
                    })}
                  </p>

                  <p className="mt-1 text-xs text-gray-500">
                    {item.price.offer_count} teklif
                  </p>

                  <p className="mt-1 text-xs text-gray-400">
                    Son güncelleme:{" "}
                    {new Date(item.price.checked_at).toLocaleString("tr-TR")}
                  </p>

                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-block text-sm font-semibold text-blue-700 hover:underline"
                  >
                    Nekaça'da incele →
                  </a>
                </div>
              ))}

              {nekacaItems.length > 0 && (
                <div className="mt-3 border-t border-blue-100 pt-3">
                  <p className="text-xs text-gray-500">
                    Fiyatlar mağazalar tarafından değiştirilebilir.
                  </p>
                  <p className="mt-1 text-xs text-gray-600">
                    Fiyatlar:{" "}
                    <a
                      href="https://www.nekaca.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-700 underline"
                    >
                      Nekaça
                    </a>
                  </p>
                </div>
              )}
            </div>
          )}

          {/* ÜRÜN LİSTESİ */}

          <div className="p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h4 className="font-semibold text-gray-900">
                  {category === "Tümü"
                    ? "Bütün ürünler"
                    : category}
                </h4>

                <p className="mt-1 text-xs text-gray-500">
                  {filteredProducts.length} ürün listeleniyor
                </p>
              </div>

              <Package
                size={21}
                className="text-gray-400"
              />
            </div>

            {filteredProducts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-gray-300 py-14 text-center">
                <Package
                  size={36}
                  className="mx-auto text-gray-300"
                />

                <p className="mt-3 font-medium text-gray-700">
                  Ürün bulunamadı
                </p>

                <p className="mt-1 text-sm text-gray-500">
                  Arama kelimesini veya kategoriyi değiştirebilirsin.
                </p>

                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setCategory("Tümü");
                    setError("");
                    searchRef.current?.focus();
                  }}
                  className="mt-4 text-sm font-semibold text-emerald-700 hover:underline"
                >
                  Filtreleri temizle
                </button>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-2">
                {filteredProducts.map((product) => {
                  const inCart = cart.find(
                    (item) => item.productId === product.id,
                  );

                  const outOfStock = product.stock <= 0;

                  return (
                    <button
                      key={product.id}
                      type="button"
                      disabled={busy || outOfStock}
                      onClick={() => addProduct(product)}
                      className="group relative rounded-2xl border border-gray-200 p-4 text-left transition hover:border-emerald-400 hover:bg-emerald-50/50 hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="line-clamp-2 min-h-10 font-semibold text-gray-900">
                            {product.name}
                          </p>

                          <p className="mt-1 text-xs text-gray-400">
                            {product.category}
                          </p>
                        </div>

                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 transition group-hover:bg-emerald-100">
                          {inCart ? (
                            <span className="text-sm font-bold">
                              {formatQuantity(inCart.quantity)}
                            </span>
                          ) : (
                            <Plus size={19} />
                          )}
                        </span>
                      </div>

                      <p className="mt-4 text-lg font-bold text-emerald-800">
                        {currency(product.price)}

                        <span className="ml-1 text-xs font-normal text-gray-500">
                          / {unitLabels[product.unit]}
                        </span>
                      </p>

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <span
                          className={`text-xs font-medium ${
                            outOfStock
                              ? "text-red-600"
                              : product.stock <= 5
                                ? "text-orange-600"
                                : "text-gray-500"
                          }`}
                        >
                          Stok: {formatQuantity(product.stock)}{" "}
                          {unitLabels[product.unit]}
                        </span>

                        <span className="text-xs text-blue-700">
                          KDV %{product.vatRate}
                        </span>
                      </div>

                      {product.barcode && (
                        <div className="mt-3 flex items-center gap-1.5 border-t border-gray-100 pt-3 text-xs text-gray-400">
                          <Barcode size={14} />

                          {product.barcode}
                        </div>
                      )}

                      {outOfStock && (
                        <span className="mt-2 block text-xs font-semibold text-red-600">
                          Stokta yok
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* SEPET ALANI */}

        <section className="min-w-0 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm xl:sticky xl:top-4 sm:p-6">

          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold text-gray-900">
                Satış sepeti
              </h3>

              <p className="mt-1 text-xs text-gray-500">
                Eklenen ürünleri buradan yönetebilirsin.
              </p>
            </div>

            <span className="flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
              <ShoppingCart size={16} />
              {cart.length}
            </span>
          </div>

          {/* SEPET ÜRÜNLERİ */}

          {cartDetails.length === 0 ? (
            <div className="py-14 text-center">
              <div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-gray-50">
                <ShoppingCart
                  size={30}
                  className="text-gray-300"
                />
              </div>

              <p className="mt-4 font-medium text-gray-700">
                Sepet henüz boş
              </p>

              <p className="mt-1 text-sm text-gray-400">
                Satış yapmak için ürün seçmeye başlayabilirsin.
              </p>
            </div>
          ) : (
            <div className="mt-5 divide-y divide-gray-100">
              {cartDetails.map((item) => {
                const gross = item.price * item.quantity;

                const vat = calculateVatIncluded(
                  gross,
                  item.vatRate,
                );

                return (
                  <div key={item.id} className="py-4">

                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-gray-900">
                          {item.name}
                        </p>

                        <p className="mt-1 text-xs text-gray-500">
                          {currency(item.price)} /{" "}
                          {unitLabels[item.unit]}
                        </p>

                        <p className="mt-1 text-xs text-blue-700">
                          KDV dahil · %{item.vatRate}
                        </p>
                      </div>

                      <p className="shrink-0 font-bold text-gray-900">
                        {currency(gross)}
                      </p>
                    </div>

                    {/* MİKTAR KONTROLÜ */}

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            changeQuantity(
                              item.id,
                              -getQuantityStep(item.unit),
                            )
                          }
                          aria-label="Miktarı azalt"
                          className="flex size-9 items-center justify-center rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-50"
                        >
                          <Minus size={16} />
                        </button>

                        <input
                          type="text"
                          inputMode="decimal"
                          value={
                            quantityInputs[item.id] ??
                            String(item.quantity)
                          }
                          disabled={busy}
                          onChange={(event) =>
                            updateQuantity(
                              item.id,
                              event.target.value,
                            )
                          }
                          onBlur={() =>
                            finalizeQuantityInput(item.id)
                          }
                          aria-label={`${item.name} miktarı`}
                          className="w-20 rounded-lg border border-gray-200 px-2 py-2 text-center text-sm font-semibold outline-none focus:border-emerald-600"
                        />

                        <button
                          type="button"
                          disabled={
                            busy ||
                            item.quantity +
                              getQuantityStep(item.unit) >
                              item.stock
                          }
                          onClick={() =>
                            changeQuantity(
                              item.id,
                              getQuantityStep(item.unit),
                            )
                          }
                          aria-label="Miktarı artır"
                          className="flex size-9 items-center justify-center rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-50"
                        >
                          <Plus size={16} />
                        </button>

                        <span className="text-xs text-gray-500">
                          {unitLabels[item.unit]}
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => removeProduct(item.id)}
                        aria-label={`${item.name} ürününü sil`}
                        className="rounded-lg p-2 text-red-500 transition hover:bg-red-50"
                      >
                        <Trash2 size={17} />
                      </button>
                    </div>

                    <p className="mt-2 text-right text-xs text-gray-400">
                      KDV: {currency(vat)}
                    </p>

                  </div>
                );
              })}
            </div>
          )}

          {/* SEPETİ TEMİZLE */}

          {cart.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={clearCart}
              className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-red-600 hover:underline disabled:opacity-50"
            >
              <Trash2 size={14} />
              Sepeti temizle
            </button>
          )}

          {/* ÖDEME FORMU */}

          <form
            ref={checkoutFormRef}
            onSubmit={handleSubmit}
            className="mt-5 space-y-5 border-t border-gray-100 pt-5"
          >

            {/* ÖDEME YÖNTEMİ */}

            <div>
              <p className="mb-3 text-sm font-semibold text-gray-800">
                Ödeme yöntemi
              </p>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => choosePaymentMethod("CASH")}
                  className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-semibold transition ${
                    paymentMethod === "CASH"
                      ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  <Banknote size={19} />
                  Nakit
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => choosePaymentMethod("CARD")}
                  className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-semibold transition ${
                    paymentMethod === "CARD"
                      ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  <CreditCard size={19} />
                  Kart
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => choosePaymentMethod("CREDIT")}
                  className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-xs font-semibold transition sm:text-sm ${
                    paymentMethod === "CREDIT"
                      ? "border-amber-600 bg-amber-50 text-amber-800"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  <UserRound size={18} />
                  Veresiye
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => choosePaymentMethod("MIXED")}
                  className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-xs font-semibold transition sm:text-sm ${
                    paymentMethod === "MIXED"
                      ? "border-blue-600 bg-blue-50 text-blue-800"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  Çoklu ödeme
                </button>
              </div>
            </div>

            {paymentMethod === "MIXED" && (
              <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/60 p-3">
                <p className="text-sm font-semibold text-blue-950">
                  Ödeme dağılımı
                </p>
                {([
                  ["Nakit", cashSplitInput, setCashSplitInput],
                  ["Kart", cardSplitInput, setCardSplitInput],
                  ["Veresiye", creditSplitInput, setCreditSplitInput],
                ] as const).map(([label, value, setValue]) => (
                  <label key={label} className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-medium text-gray-700">{label}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={value}
                      onChange={(event) => setValue(event.target.value)}
                      disabled={busy}
                      aria-label={`${label} ödeme tutarı`}
                      className="w-32 rounded-lg border border-gray-200 bg-white px-3 py-2 text-right"
                    />
                  </label>
                ))}
                <p className="text-xs text-gray-600" aria-live="polite">
                  Dağıtılan:{" "}
                  {mixedTotalCents === null
                    ? "Geçersiz tutar"
                    : currency(mixedTotalCents / 100)}{" "}
                  / {currency(payableTotal)}
                </p>
              </div>
            )}

            {needsCreditCustomer && (
              <div className="space-y-2">
                <label htmlFor="credit-customer" className="text-sm font-semibold text-gray-800">
                  Veresiye müşterisi
                </label>
                {selectedCustomer ? (
                  <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3 py-3">
                    <span className="text-sm font-medium text-amber-950">
                      {selectedCustomer.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCustomer(null);
                        setCustomerQuery("");
                        setCustomerResults([]);
                      }}
                      className="text-xs font-semibold text-amber-800 underline"
                    >
                      Değiştir
                    </button>
                  </div>
                ) : (
                  <>
                    <input
                      id="credit-customer"
                      type="search"
                      value={customerQuery}
                      onChange={(event) => {
                        setCustomerQuery(event.target.value);
                        setCustomerResults([]);
                        setCustomerSearchError("");
                      }}
                      placeholder="Müşteri adının en az 2 harfini yazın"
                      autoComplete="off"
                      className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-emerald-600"
                    />
                    {customerSearchError && (
                      <p role="alert" className="text-xs text-red-700">
                        {customerSearchError}
                      </p>
                    )}
                    {customerResults.length > 0 && (
                      <ul className="max-h-44 overflow-y-auto rounded-xl border border-gray-200 bg-white">
                        {customerResults.map((customer) => (
                          <li key={customer.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedCustomer(customer);
                                setCustomerQuery(customer.name);
                                setCustomerResults([]);
                              }}
                              className="w-full px-3 py-2.5 text-left text-sm hover:bg-emerald-50"
                            >
                              {customer.name}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {customerQuery.trim().length >= 2 &&
                      !customerSearchError &&
                      customerResults.length === 0 && (
                        <p className="text-xs text-gray-500">
                          Sonuç yoksa önce müşteri kaydı oluşturun.
                        </p>
                      )}
                  </>
                )}
              </div>
            )}

            {/* FİYAT HESAPLAMALARI */}

            <div className="space-y-3 border-t border-gray-100 pt-4">

              <div className="flex justify-between text-sm text-gray-500">
                <span>Toplam ürün miktarı</span>
                <span>{formatQuantity(totalQuantity)}</span>
              </div>

              <div className="flex justify-between text-sm text-gray-500">
                <span>Ara toplam (KDV hariç)</span>
                <span>{currency(subtotal)}</span>
              </div>

              <div className="flex justify-between text-sm text-gray-500">
                <span>Toplam KDV</span>
                <span>{currency(totalVat)}</span>
              </div>

              <label className="flex items-center justify-between gap-3 text-sm text-gray-600">
                <span>İndirim (₺)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={discountInput}
                  onChange={(event) => setDiscountInput(event.target.value)}
                  disabled={busy}
                  className="w-32 rounded-lg border border-gray-200 px-3 py-2 text-right text-gray-900"
                />
              </label>

              <div className="rounded-2xl bg-emerald-50 p-4">
                <div className="flex items-center justify-between gap-3">

                  <div>
                    <p className="text-sm font-medium text-emerald-800">
                      Genel toplam
                    </p>

                    <p className="mt-1 text-xs text-emerald-700">
                      KDV dahil
                    </p>
                  </div>

                  <p className="text-2xl font-bold text-emerald-900">
                    {currency(payableTotal)}
                  </p>

                </div>
              </div>

              {paymentMethod === "CASH" ||
              (paymentMethod === "MIXED" &&
                mixedCashCents !== null &&
                mixedCashCents > 0) ? (
                <div className="space-y-2 rounded-xl border border-gray-200 p-3">
                  <label className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-medium text-gray-700">Alınan nakit</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={cashReceivedInput}
                      onChange={(event) => setCashReceivedInput(event.target.value)}
                      disabled={busy}
                      placeholder="0,00"
                      className="w-32 rounded-lg border border-gray-200 px-3 py-2 text-right"
                    />
                  </label>
                  <div className="flex justify-between text-sm text-gray-600">
                    <span>Para üstü</span>
                    <span className="font-semibold">
                      {currency(
                        Number.isFinite(receivedValue)
                            ? Math.max(0, receivedValue - (cashTenderCents ?? 0) / 100)
                          : 0,
                      )}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>

            {/* HATA MESAJI */}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
              >
                <AlertCircle
                  size={18}
                  className="mt-0.5 shrink-0"
                />

                <p>{error}</p>
              </div>
            )}

            {/* BAŞARI MESAJI */}

            {success && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"
              >
                <CheckCircle2
                  size={19}
                  className="mt-0.5 shrink-0"
                />

                <p>{success}</p>
                {receiptSaleId && (
                  <Link
                    href={`/sales/history/${receiptSaleId}`}
                    className="ml-auto shrink-0 font-semibold underline"
                  >
                    Fişi aç / yazdır
                  </Link>
                )}
              </div>
            )}

            {/* SATIŞI TAMAMLA */}

            <button
              type="submit"
              disabled={busy || cart.length === 0}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-4 text-base font-bold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? (
                <>
                  <span className="size-5 animate-spin rounded-full border-2 border-white/30 border-t-white" />

                  Satış kaydediliyor...
                </>
              ) : (
                <>
                  <CheckCircle2 size={20} />

                  Satışı tamamla
                </>
              )}
            </button>

            <p className="text-center text-xs text-gray-400">
              Satış tamamlandığında stok miktarı güncellenir.
            </p>

          </form>
        </section>

      </div>
    </>
  );
}
