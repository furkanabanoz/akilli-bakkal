"use client";

import { useEffect, useRef, useState } from "react";
import { liveQuery } from "dexie";
import { getOfflineDb } from "@/lib/offline/db";
import { personalPrf } from "@/lib/offline/personal-authenticator";
import { unlockPersonalProfile, type PersonalProfile } from "@/lib/offline/personal-profile";
import { recordPersonalSale } from "@/lib/offline/personal-sales";
import { syncSealedSales, refreshPersonalAuthorization } from "@/lib/offline/personal-sync";
import { calculateSaleTotals } from "@/lib/sale-calculator";
import { decodeBytes } from "@/lib/offline/authorization-types";

type Unlocked = Awaited<ReturnType<typeof unlockPersonalProfile>>;

async function serverReachable() {
  if (!navigator.onLine) return false;
  try {
    const response = await fetch("/api/pos-health", { cache: "no-store",
      signal: AbortSignal.timeout(3000), redirect: "manual" });
    return response.status < 500;
  } catch { return false; }
}

export default function OfflineTerminal() {
  const [profiles, setProfiles] = useState<PersonalProfile[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [pin, setPin] = useState("");
  const [session, setSession] = useState<Unlocked | null>(null);
  const [cart, setCart] = useState<{ productId: string; quantity: number }[]>([]);
  const [customer, setCustomer] = useState("");
  const [method, setMethod] = useState<"CASH" | "CREDIT">("CASH");
  const [cash, setCash] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(0);
  const [history, setHistory] = useState<{ id: string; status: string; createdAt: string;
    total: string; items: { name: string; quantity: number }[] }[]>([]);
  const tokenRef = useRef("");
  const deviceRef = useRef("");
  const working = useRef(false);
  const attempt = useRef<{ fingerprint: string; id: string } | null>(null);

  function lock() {
    const device = deviceRef.current;
    const token = tokenRef.current;
    deviceRef.current = "";
    tokenRef.current = "";
    if (device && token) {
      const db = getOfflineDb();
      void db.transaction("rw", db.deviceActiveUsers, async () => {
        const active = await db.deviceActiveUsers.get(device);
        if (active?.token === token) await db.deviceActiveUsers.delete(device);
      }).catch(() => undefined);
    }
    setSession(null);
    setCart([]);
    setCustomer("");
    setCash("");
    setPin("");
    setMessage("");
    setHistory([]);
    attempt.current = null;
  }

  useEffect(() => {
    const subscription = liveQuery(() => getOfflineDb().personalProfiles.toArray())
      .subscribe({ next: setProfiles, error: () => setMessage("Yerel profiller okunamadı.") });
    const channel = new BroadcastChannel("akilli-bakkal-personnel-lock");
    channel.onmessage = (event: MessageEvent<{ token?: string }>) => {
      if (!event.data?.token || event.data.token !== tokenRef.current) lock();
    };
    return () => { subscription.unsubscribe(); channel.close(); };
  }, []);

  useEffect(() => {
    if (!session) return;
    const subscription = liveQuery(async () => ({
      active: await getOfflineDb().deviceActiveUsers.get(session.profile.deviceId),
      profile: await getOfflineDb().personalProfiles.get(session.profile.id),
    })).subscribe(({ active, profile }) => {
      if (active?.token !== tokenRef.current || profile?.revoked) lock();
    });
    const timer = window.setTimeout(lock, 5 * 60_000);
    return () => { subscription.unsubscribe(); window.clearTimeout(timer); };
  }, [session]);

  useEffect(() => {
    if (!session?.vault.historyKey) return;
    let active = true;
    const subscription = liveQuery(() => getOfflineDb().sealedOperations.where("profileId")
      .equals(session.profile.id).toArray()).subscribe((operations) => {
      void (async () => {
        const key = await crypto.subtle.importKey("raw", decodeBytes(session.vault.historyKey!),
          "AES-GCM", false, ["decrypt"]);
        const rows = [];
        for (const operation of operations) {
          if (!operation.personalHistory) continue;
          const plaintext = await crypto.subtle.decrypt({
            name: "AES-GCM", iv: decodeBytes(operation.personalHistory.iv),
            additionalData: new TextEncoder().encode(operation.id),
          }, key, decodeBytes(operation.personalHistory.ciphertext));
          const detail = JSON.parse(new TextDecoder().decode(plaintext));
          rows.push({ ...detail, id: operation.id, status: operation.status });
        }
        if (active) setHistory(rows);
      })().catch(() => { if (active) setMessage("Kişisel işlem geçmişi açılamadı."); });
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, [session]);

  useEffect(() => {
    let active = true;
    let syncing = false;
    async function synchronize() {
      if (!navigator.onLine || syncing) return;
      syncing = true;
      try {
        const bindings = await getOfflineDb().deviceBindings.toArray();
        for (const binding of bindings) await syncSealedSales(binding.id);
        const count = await getOfflineDb().sealedOperations.filter((op) => op.status !== "SYNCED").count();
        if (active) setPending(count);
      } catch {
        if (active) setMessage("Aktarım henüz tamamlanmadı. Bekleyen kayıtlar cihazda korunuyor.");
      } finally { syncing = false; }
    }
    void synchronize();
    window.addEventListener("online", synchronize);
    const interval = window.setInterval(synchronize, 15_000);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener("online", synchronize); };
  }, []);

  async function unlock() {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setMessage("");
    try {
      const profile = profiles.find((row) => row.id === selectedId);
      if (!profile) throw new Error("OFFLINE_PROFILE_UNAVAILABLE");
      if (await serverReachable()) await refreshPersonalAuthorization(profile.deviceId);
      const prf = await personalPrf(profile.credentialId, profile.prfSalt);
      let unlocked: Unlocked;
      try { unlocked = await unlockPersonalProfile(profile.id, pin, prf); }
      finally { prf.fill(0); }
      const token = crypto.randomUUID();
      await getOfflineDb().deviceActiveUsers.put({ id: profile.deviceId, profileId: profile.id, token });
      tokenRef.current = token;
      deviceRef.current = profile.deviceId;
      const channel = new BroadcastChannel("akilli-bakkal-personnel-lock");
      channel.postMessage({ token });
      channel.close();
      setSession(unlocked);
      setPin("");
      setCart([]);
      setCustomer("");
      setCash("");
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      console.error("OFFLINE_UNLOCK_FAILED",
        /^OFFLINE_[A-Z_]{1,80}$/.test(code) ? code : "AUTHENTICATOR_OR_STORAGE_ERROR");
      setMessage(code === "OFFLINE_PIN_LOCKED"
        ? "PIN erişimi kilitli. Bekleme süresini tamamlayın; 10 hatada online yeniden hazırlık gerekir."
        : code === "OFFLINE_AUTHORIZATION_EXPIRED"
          ? "Offline yetki süresi doldu veya saat doğrulanamadı. Online yeniden hazırlık gerekli."
          : "Kilit açılamadı. PIN’i, kişisel güvenlik anahtarını ve yetki süresini kontrol edin.");
    } finally { working.current = false; setBusy(false); }
  }

  const products = session?.vault.catalog.products ?? [];
  const financialItems = cart.map((item) => ({
    ...item, unitPrice: products.find((product) => product.id === item.productId)!.salePrice,
  }));
  const totals = cart.length ? calculateSaleTotals(financialItems, "0") : null;

  async function sell() {
    if (!session || working.current || !totals || !session.vault.catalog.cashSession) return;
    working.current = true;
    setBusy(true);
    try {
      if (await serverReachable()) {
        await refreshPersonalAuthorization(session.profile.deviceId);
        throw new Error("USE_ONLINE_POS");
      }
      const payload = {
        items: cart, paymentMethod: method, customerId: method === "CREDIT" ? customer : undefined,
        discountInput: "0", cashReceivedInput: method === "CASH" ? cash.replace(",", ".") : "",
        financialSnapshot: {
          products: cart.map((item) => {
            const product = products.find((row) => row.id === item.productId)!;
            return { productId: product.id, unitPrice: product.salePrice, vatRate: product.vatRate };
          }), subtotal: totals.subtotal, discountTotal: totals.discountTotal, total: totals.total,
        },
      };
      const fingerprint = JSON.stringify(payload);
      if (attempt.current?.fingerprint !== fingerprint) {
        attempt.current = { fingerprint, id: crypto.randomUUID() };
      }
      await recordPersonalSale(session.profile, session.vault, session.signingKey, tokenRef.current, {
        storeId: session.profile.storeId, userId: session.profile.userId, deviceId: session.profile.deviceId,
        idempotencyKey: attempt.current.id, cashSessionId: session.vault.catalog.cashSession.id, payload,
      });
      attempt.current = null;
      setCart([]);
      setCash("");
      setCustomer("");
      setPending(await getOfflineDb().sealedOperations.filter((op) => op.status !== "SYNCED").count());
      setMessage("Offline satış şifrelenerek kaydedildi. Bağlantı geldiğinde aktarılacak.");
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      setMessage(code === "USE_ONLINE_POS" ? "Bağlantı var. Satış için normal online POS’u açın."
        : code === "OFFLINE_INSUFFICIENT_STOCK" ? "Yerel kullanılabilir stok yetersiz."
          : "Satış kaydedilemedi. Yetkiyi, stok ve ödeme bilgilerini kontrol edin.");
    } finally { working.current = false; setBusy(false); }
  }

  const button = "rounded-lg border border-slate-400 px-4 py-3 disabled:opacity-50";
  return (
    <main className="mx-auto max-w-4xl space-y-4 bg-white p-4 text-slate-950">
      <h1 className="text-2xl font-semibold">Offline POS</h1>
      <a href="/sales" className="underline">Online POS’a dön</a>
      <p>{pending} bekleyen işlem</p>
      {message && <p role="status">{message}</p>}
      {!session ? (
        <div className="space-y-3">
          <label className="block">Personel
            <select aria-label="Personel" value={selectedId} onChange={(event) => { setSelectedId(event.target.value); setPin(""); }}
              className="ml-2 rounded border p-2" disabled={busy}>
              <option value="">Personel seçin</option>
              {profiles.map((profile) => <option key={profile.id} value={profile.id}>
                {profile.userName} · {profile.deviceId.slice(0, 8)}{profile.revoked ? " · Yetki kaldırıldı" : ""}
              </option>)}
            </select>
          </label>
          <label className="block">Kişisel offline PIN
            <input type="password" inputMode="numeric" autoComplete="off" value={pin} maxLength={12}
              onChange={(event) => setPin(event.target.value)} className="ml-2 rounded border p-2" disabled={busy} />
          </label>
          <button type="button" className={button} disabled={busy || !selectedId} onClick={() => void unlock()}>
            {busy ? "Doğrulanıyor…" : "Kişisel anahtarla kilidi aç"}
          </button>
          {!profiles.length && <p>Bu cihazda önceden hazırlanmış kişisel offline profil yok.</p>}
        </div>
      ) : (
        <>
          <p>{session.profile.userName}</p>
          <button type="button" className={button} onClick={lock} disabled={busy}>Kilitle / personel değiştir</button>
          <div className="grid gap-2 sm:grid-cols-2">
            {products.map((product) => (
              <button type="button" className={button} key={product.id} disabled={busy}
                onClick={() => setCart((current) => current.some((item) => item.productId === product.id)
                  ? current.map((item) => item.productId === product.id ? { ...item, quantity: item.quantity + 1 } : item)
                  : [...current, { productId: product.id, quantity: 1 }])}>
                {product.name} · {product.salePrice} TL
              </button>
            ))}
          </div>
          <h2 className="font-semibold">Satış sepeti</h2>
          {cart.map((item) => (
            <label key={item.productId} className="flex items-center justify-between gap-2">
              {products.find((row) => row.id === item.productId)?.name}
              <input aria-label="Miktar" type="number" min="0.001" max="10000" step="0.001"
                value={item.quantity} disabled={busy} className="w-28 rounded border p-2"
                onChange={(event) => {
                  const quantity = Number(event.target.value);
                  if (Number.isFinite(quantity) && quantity > 0) setCart((current) =>
                    current.map((row) => row.productId === item.productId ? { ...row, quantity } : row));
                }} />
            </label>
          ))}
          <p>Toplam: {totals?.total ?? "0.00"} TL</p>
          <label>Ödeme yöntemi <select value={method} onChange={(event) => setMethod(event.target.value as "CASH" | "CREDIT")}
            disabled={busy} className="rounded border p-2">
            <option value="CASH">Nakit</option><option value="CREDIT">Veresiye</option>
          </select></label>
          {method === "CASH" ? (
            <label className="block">Alınan nakit <input value={cash} onChange={(event) => setCash(event.target.value)}
              inputMode="decimal" disabled={busy} className="rounded border p-2" /></label>
          ) : (
            <label className="block">Müşteri <select value={customer} onChange={(event) => setCustomer(event.target.value)}
              disabled={busy} className="rounded border p-2"><option value="">Müşteri seçin</option>
              {session.vault.catalog.customers.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select></label>
          )}
          <button type="button" className={button} disabled={busy || !cart.length} onClick={() => void sell()}>
            {busy ? "Kaydediliyor…" : "Offline satışı kaydet"}
          </button>
          <h2 className="font-semibold">Kişisel offline geçmişi</h2>
          {history.map((row) => (
            <section key={row.id} className="rounded border p-3">
              <p>{session.profile.userName} · {session.profile.deviceId.slice(0, 8)}</p>
              <p>{new Date(row.createdAt).toLocaleString("tr-TR")} · {row.total} TL · {
                row.status === "SYNCED" ? "Aktarıldı" : row.status === "REVIEW" ? "İnceleme gerekli"
                  : row.status === "REJECTED" ? "Yönetici reddetti · kayıt korundu" : "Aktarım bekliyor"
              }</p>
              <ul>{row.items.map((item, index) => <li key={index}>{item.name} · {item.quantity}</li>)}</ul>
            </section>
          ))}
        </>
      )}
    </main>
  );
}
