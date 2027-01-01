"use client";

import { useEffect, useState } from "react";
import { createWorker } from "tesseract.js";

type Store = { id: string; name: string };
type ParsedLine = { raw_name: string; line_total: number | null };

export default function PriceReceiptTools({ householdId, userId, onReceiptSaved }: { householdId: string; userId: string; onReceiptSaved: () => void }) {
  const [tab, setTab] = useState<"price" | "receipt">("price");
  const [stores, setStores] = useState<Store[]>([]);
  const [storeId, setStoreId] = useState("");
  const [productName, setProductName] = useState("");
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [ocrText, setOcrText] = useState("");
  const [receiptLines, setReceiptLines] = useState<ParsedLine[]>([]);
  const [receiptTotal, setReceiptTotal] = useState("");
  const [receiptDate, setReceiptDate] = useState(new Date().toISOString().slice(0, 10));
  const [fileName, setFileName] = useState("");

  useEffect(() => {
    const client = (window as Window & { __smartMarketClient?: any }).__smartMarketClient;
    if (!client) return;
    void client.from("stores").select("id,name").order("name").then(({ data }: { data: Store[] | null }) => setStores(data ?? []));
  }, []);

  async function savePrice() {
    const client = (window as Window & { __smartMarketClient?: any }).__smartMarketClient;
    const amount = Number(price);
    if (!client || !productName.trim() || !Number.isFinite(amount) || amount <= 0) return;
    setBusy(true); setNotice("");
    let product = await client.from("products").select("id").eq("household_id", householdId).ilike("name", productName.trim()).limit(1).maybeSingle();
    if (!product.data) product = await client.from("products").insert({ household_id: householdId, name: productName.trim(), default_unit: "ədəd", created_by: userId }).select("id").single();
    if (product.error || !product.data) { setNotice(product.error?.message ?? "Məhsul yaradıla bilmədi."); setBusy(false); return; }
    const { error } = await client.from("price_observations").insert({ household_id: householdId, product_id: product.data.id, store_id: storeId || null, price: amount, price_type: "manual", source: "manual", created_by: userId });
    setNotice(error ? error.message : "Qiymət qeydə alındı.");
    if (!error) { setProductName(""); setPrice(""); }
    setBusy(false);
  }

  async function runOcr(file?: File) {
    if (!file) return;
    setBusy(true); setNotice("Çek oxunur… bu, şəkildən asılı olaraq bir az çəkə bilər."); setFileName(file.name);
    try {
      const worker = await createWorker("eng");
      const result = await worker.recognize(file);
      await worker.terminate();
      const text = result.data.text.trim();
      setOcrText(text);
      const lines = text.split(/\\r?\\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
        const match = line.match(/(?:^|\\s)(\\d+[.,]\\d{2})\\s*₼?\\s*$/);
        return { raw_name: match ? line.slice(0, match.index).trim() : line, line_total: match ? Number(match[1].replace(",", ".")) : null };
      }).filter((line) => line.raw_name.length > 1);
      setReceiptLines(lines);
      const amounts = lines.reduce((sum, line) => sum + (line.line_total ?? 0), 0);
      setReceiptTotal(amounts ? amounts.toFixed(2) : "");
      setNotice("OCR tamamlandı. Tanınan sətirləri və məbləğləri yoxla, sonra yadda saxla.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Çek oxunarkən xəta baş verdi.");
    } finally { setBusy(false); }
  }

  async function saveReceipt() {
    const client = (window as Window & { __smartMarketClient?: any }).__smartMarketClient;
    if (!client || !ocrText.trim() || receiptLines.length === 0) return;
    setBusy(true); setNotice("");
    const { data: receipt, error } = await client.from("receipts").insert({ household_id: householdId, store_id: storeId || null, purchase_date: new Date(receiptDate + "T12:00:00").toISOString(), total: receiptTotal ? Number(receiptTotal) : null, ocr_status: "review", ocr_text: ocrText, created_by: userId }).select("id").single();
    if (error || !receipt) { setNotice(error?.message ?? "Çek yadda saxlanmadı."); setBusy(false); return; }
    const rows = receiptLines.map((line) => ({ household_id: householdId, receipt_id: receipt.id, raw_name: line.raw_name.slice(0, 200), quantity: 1, line_total: line.line_total }));
    const { error: lineError } = await client.from("receipt_items").insert(rows);
    if (lineError) setNotice("Çek yaradıldı, amma sətirlər yazılmadı: " + lineError.message);
    else { setNotice("Çek və " + rows.length + " sətir yadda saxlanıldı. Məbləğləri yoxlanmamış qiymət kimi qəbul etmirik."); setOcrText(""); setReceiptLines([]); onReceiptSaved(); }
    setBusy(false);
  }

  return <section className="tools-panel">
    <div className="tools-tabs"><button className={tab === "price" ? "tool-tab active" : "tool-tab"} onClick={() => setTab("price")}>Qiymət qeydi</button><button className={tab === "receipt" ? "tool-tab active" : "tool-tab"} onClick={() => setTab("receipt")}>Çek OCR</button></div>
    {tab === "price" ? <div className="tool-form"><h3>Mağaza qiymətini qeydə al</h3><p className="small-muted">Qiymətlər ailə daxilində saxlanılır və sonradan müqayisə edilə bilər.</p><input value={productName} onChange={(e) => setProductName(e.target.value)} placeholder="Məhsulun adı" maxLength={160}/><input value={price} onChange={(e) => setPrice(e.target.value)} type="number" min="0.01" step="0.01" placeholder="Qiymət (₼)"/><select value={storeId} onChange={(e) => setStoreId(e.target.value)}><option value="">Mağaza seç (istəyə bağlı)</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select><button disabled={busy || !productName.trim() || !price} onClick={() => void savePrice()}>{busy ? "Saxlanılır…" : "Qiyməti yadda saxla"}</button></div> : <div className="tool-form"><h3>Çeki şəkildən oxu</h3><p className="small-muted">Şəkil cihazda OCR edilir. Nəticə yadda saxlanmazdan əvvəl redaktə və yoxlama mümkündür.</p><input type="file" accept="image/*" capture="environment" onChange={(e) => void runOcr(e.target.files?.[0])}/>{fileName && <p className="small-muted">{fileName}</p>}<div className="receipt-meta"><input type="date" value={receiptDate} onChange={(e) => setReceiptDate(e.target.value)}/><input value={receiptTotal} onChange={(e) => setReceiptTotal(e.target.value)} type="number" min="0" step="0.01" placeholder="Çekin cəmi ₼"/></div><textarea value={ocrText} onChange={(e) => { setOcrText(e.target.value); setReceiptLines(e.target.value.split(/\\r?\\n/).map((s) => s.trim()).filter(Boolean).map((s) => ({ raw_name: s, line_total: null }))); }} placeholder="OCR mətni burada görünəcək…" rows={5}/><p className="small-muted">{receiptLines.length} sətir tanınıb. Sətirləri düzəltmək üçün OCR mətnini redaktə et.</p><button disabled={busy || !ocrText.trim() || receiptLines.length === 0} onClick={() => void saveReceipt()}>{busy ? "Emal edilir…" : "Çeki yadda saxla"}</button></div>}
    {notice && <p className="tool-notice">{notice}</p>}
  </section>;
}
