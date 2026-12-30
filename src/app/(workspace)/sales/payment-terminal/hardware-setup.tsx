"use client";

import { useState } from "react";
import Link from "next/link";
import { internalBarcode, retailBarcodeModules } from "@/lib/label-barcode";

const SAMPLE = internalBarcode("0000000001");
const MODULES = retailBarcodeModules(SAMPLE)!;
const control = "min-h-11 rounded-lg border border-border bg-background px-3 text-sm font-medium hover:bg-muted";
const sampleSvg = (width = 234) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="60" viewBox="0 0 119 30" role="img" aria-label="Örnek barkod"><rect width="119" height="30" fill="white"/>${[...MODULES].map((bit,i) => bit === "1" ? `<rect x="${i+12}" y="0" width="1" height="28" fill="black"/>` : "").join("")}</svg>`;

export default function HardwareSetup() {
  const [barcode, setBarcode] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [paper, setPaper] = useState<"58" | "80">("80");
  const [printInfo, setPrintInfo] = useState("");

  function receive() {
    const value = barcode.trim();
    if (!value) return;
    if (value === SAMPLE) setResult("Örnek barkod doğru alındı. Bu yalnız girdi doğrulamasıdır; donanım kimliği otomatik tespit edilmez.");
    else if (retailBarcodeModules(value)) setResult("EAN kontrol basamağı geçerli. Girdi alındı; ürün veya cihaz eşleşmesi yapılmadı.");
    else setResult("Girdi alındı. EAN-8/EAN-13 doğrulanamadı; farklı barkod türü olabilir.");
  }

  function printPreview(kind: "receipt" | "label") {
    const width = kind === "label" ? 50 : Number(paper);
    const markup = kind === "receipt" ? `<h1>AKILLI BAKKAL</h1><p>TERMAL YAZICI KURULUMU</p><p><strong>TEST — MALİ BELGE DEĞİLDİR</strong></p><hr><table><tr><td>Örnek ürün</td><td>1 × 10,00</td></tr><tr><td>Örnek ürün 2</td><td>2 × 5,00</td></tr><tr><th>Örnek toplam</th><th>20,00 TL</th></tr></table><hr><p>Türkçe karakter: ÇĞİÖŞÜ çğıöşü</p>${sampleSvg()}<p>${SAMPLE}</p><p>Her iki kenarını ve yazı okunabilirliğini kontrol edin.</p>` :
      `<h1>TEST ETİKETİ</h1><p>ÖRNEK — SATIŞTA KULLANILMAZ</p>${sampleSvg(200)}<p>${SAMPLE}</p><p>Yazıcı ve okuyucu kurulumu için.</p>`;
    // Self-contained static document: no tenant data, payment data, script or network requests.
    const html = `<!doctype html><html lang="tr"><meta charset="utf-8"><title>Akıllı Bakkal cihaz deneme çıktısı</title><style>
      @page {margin:2mm} *{box-sizing:border-box} body{margin:0 auto;width:${width-4}mm;font:12px Arial,sans-serif;color:#000;background:#fff;text-align:center} h1{font-size:15px;margin:6px 0} p{margin:5px 0;overflow-wrap:anywhere} table{width:100%;border-collapse:collapse;font-size:11px} td,th{text-align:left;padding:3px 0} td:last-child,th:last-child{text-align:right} svg{max-width:100%;height:auto} hr{border:0;border-top:1px dashed #000} .instructions{font-size:12px;border:1px solid #999;padding:8px;margin:12px 0}@media print{.instructions{display:none}}
    </style><main><div class="instructions">Yazdırmak için tarayıcı menüsünden Yazdır veya Ctrl+P kullanın. Yazıcıda ${width} mm kağıt seçin; ölçek %100, üstbilgi/altbilgi kapalı. Bu bir deneme çıktısıdır.</div>${markup}</main></html>`;
    const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url; anchor.target = "_blank"; anchor.rel = "noopener noreferrer"; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setPrintInfo("Deneme belgesi yeni sekmede açılacak. Açılmazsa tarayıcının yeni sekme iznini kontrol edin. Yazdırma için belge içindeki talimatları izleyin.");
  }

  return <section className="space-y-4" aria-labelledby="hardware-title">
    <div><h2 id="hardware-title" className="text-xl font-semibold">Kasa donanımı kurulumu</h2><p className="mt-1 text-sm text-muted-foreground">Bu araçlar yalnız cihaz hazırlığı içindir. Satış, ödeme, stok veya muhasebe kaydı oluşturmaz.</p></div>
    <div className="grid gap-3 lg:grid-cols-2">
      <article className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h3 className="font-semibold">Barkod okuyucu</h3>
        <p className="text-sm text-muted-foreground">USB veya Bluetooth okuyucunuzu klavye/HID modunda eşleştirin. Aşağıdaki alana odaklanıp örnek barkodu okutun. Enter son eki olan okuyucu sonucu otomatik gösterir.</p>
        <div className="flex flex-col items-center rounded-lg border border-border bg-white p-3 text-black">
          <svg width="234" height="60" viewBox="0 0 119 30" role="img" aria-label="Örnek EAN-13 barkod">
            <rect width="119" height="30" fill="white"/>
            {[...MODULES].map((bit, i) => bit === "1" ? <rect key={i} x={i+12} y={0} width="1" height="28" fill="black"/> : null)}
          </svg>
          <span className="font-mono text-sm">{SAMPLE}</span>
          <span className="text-xs">Örnek kod — ürün olarak kaydedilmez</span>
        </div>
        <label className="block text-sm font-medium">Okuyucu girdi alanı
          <input value={barcode} maxLength={100} onChange={event => { setBarcode(event.target.value); setResult(null); }} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); receive(); } }} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 font-mono" autoComplete="off" placeholder="Barkodu okutun" />
        </label>
        <div className="flex flex-wrap gap-2"><button type="button" className={control} disabled={!barcode.trim()} onClick={receive}>Girdiyi kontrol et</button><button type="button" className={control} onClick={() => { setBarcode(""); setResult(null); }}>Temizle</button></div>
        {result && <p role="status" className="rounded-lg bg-muted p-3 text-sm">{result}</p>}
      </article>
      <article className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h3 className="font-semibold">Termal fiş yazıcısı</h3>
        <p className="text-sm text-muted-foreground">Yazıcıyı işletim sistemine ekleyin. Kağıt genişliğini seçip örnek fişle Türkçe karakter ve çıktı genişliğini kontrol edin.</p>
        <fieldset><legend className="mb-1 text-sm font-medium">Kağıt genişliği</legend><div className="flex gap-2">
          {(["58","80"] as const).map(size => <label key={size} className="flex flex-1 items-center gap-2 rounded-lg border border-border p-3 text-sm"><input type="radio" name="roll" checked={paper === size} onChange={() => setPaper(size)}/>{size} mm</label>)}
        </div></fieldset>
        <button type="button" className={control+" w-full"} onClick={() => printPreview("receipt")}>Deneme fişini aç ({paper} mm)</button>
        <p className="text-xs text-muted-foreground">Tarayıcı yazıcısı üzerinden hazırlar. Otomatik ESC/POS bağlantısı veya cihaz tespiti değildir.</p>
      </article>
      <article className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h3 className="font-semibold">Raf etiketi yazıcısı</h3>
        <p className="text-sm text-muted-foreground">Örnek barkod etiketini yazdırıp okuyucuyla kontrol edin. Ardından gerçek ürün etiketlerini mevcut etiket merkezinden hazırlayın.</p>
        <div className="flex flex-wrap gap-2"><button type="button" className={control} onClick={() => printPreview("label")}>Deneme etiketi aç</button><Link className={control+" inline-flex items-center"} href="/products/labels">Ürün etiketlerine git</Link></div>
      </article>
      <article className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h3 className="font-semibold">Terazi ve harici banka POS</h3>
        <p className="text-sm text-muted-foreground">Mevcut manuel harici kart ödeme ayarı yukarıdaki formdan yapılır. Tartılı ürünlerde mevcut miktar girişi kullanılır.</p>
        <p className="rounded-lg bg-muted p-3 text-sm">Otomatik tartı verisi ve kart tahsilatı için cihazın resmi bağlantı protokolü gerekir. Bu bölüm cihazın bağlandığını veya ödeme aldığını iddia etmez.</p>
        <Link href="/sales" className={control+" inline-flex items-center"}>Satış noktasına git</Link>
      </article>
    </div>
    {printInfo && <p role="status" className="rounded-lg border border-border bg-muted/30 p-3 text-sm">{printInfo}</p>}
  </section>;
}
