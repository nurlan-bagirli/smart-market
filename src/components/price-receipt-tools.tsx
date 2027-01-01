"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createWorker } from "tesseract.js";
import { createClient } from "@/lib/supabase/client";

type Store = { id: string; name: string };
type ParsedLine = { raw_name: string; quantity: number; unit_price: number | null; line_total: number | null };

function parseReceiptLines(text: string): ParsedLine[] {
  const parsed: ParsedLine[] = [];
  for (const source of text.split(/\r?\n/)) {
    const line = source.replace(/\s+/g, " ").trim();
    if (!line || /^[-*_=]{3,}$/.test(line) || /^(məhsulun adı|say|qiymət|cəmi|\*?ə?dv|toplam vergi|ödəniş növü|nağd|nağdsız|bonus|avans)/i.test(line)) continue;
    const match = line.match(/^(.*?)\s+(?:\(ədəd\)\s*)?(\d{1,4})\s+(\d+[.,]\d{2})\s+(\d+[.,]\d{2})$/i);
    if (!match) continue;
    const name = match[1].trim();
    const quantity = Number(match[2]);
    const unitPrice = Number(match[3].replace(",", "."));
    const lineTotal = Number(match[4].replace(",", "."));
    if (name.length < 2 || !Number.isFinite(quantity) || quantity <= 0) continue;
    parsed.push({ raw_name: name, quantity, unit_price: unitPrice, line_total: lineTotal });
  }
  return parsed;
}

export default function PriceReceiptTools({ householdId, userId, onReceiptSaved }: { householdId: string; userId: string; onReceiptSaved: () => void }) {
  const client = useMemo(() => createClient(), []);
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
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
  const [receiptDate, setReceiptDate] = useState(() => { const d = new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-"); });
  const [fileName, setFileName] = useState("");
  const [ocrLanguage, setOcrLanguage] = useState<"aze+rus+eng" | "aze_cyrl+rus+eng" | "rus+eng">("aze+rus+eng");
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);

  useEffect(() => {
    void client.from("stores").select("id,name").order("name").then(({ data }: { data: Store[] | null }) => setStores(data ?? []));
  }, [client]);

  async function savePrice() {
    const amount = Number(price);
    if (!productName.trim() || !Number.isFinite(amount) || amount <= 0) return;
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
    if (!file.type.startsWith("image/")) { setNotice("Zəhmət olmasa şəkil faylı seç."); return; }
    setBusy(true); setNotice("Çek oxunur… şəkildən asılı olaraq bir az çəkə bilər."); setFileName(file.name);
    let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
    try {
      worker = await createWorker(ocrLanguage);
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const scale = Math.min(3, Math.max(1.5, 2400 / Math.max(bitmap.width, bitmap.height)));
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Şəkil emalı baş tutmadı.");
      context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const image = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Şəkil hazırlanmadı.")), "image/png"));
      const result = await worker.recognize(image);
      const text = result.data.text.trim();
      setOcrConfidence(Math.round(result.data.confidence));
      setOcrText(text);
      const lines = parseReceiptLines(text);
      setReceiptLines(lines);
      const amounts = lines.reduce((sum, line) => sum + (line.line_total ?? 0), 0);
      setReceiptTotal(amounts ? amounts.toFixed(2) : "");
      setNotice("OCR tamamlandı · dəqiqlik göstəricisi " + Math.round(result.data.confidence) + "%. Məhsul adları və yekun məbləği mütləq yoxla.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Çek oxunarkən xəta baş verdi.");
    } finally { if (worker) await worker.terminate(); setBusy(false); }
  }

  async function saveReceipt() {
    if (!ocrText.trim() || receiptLines.length === 0) return;
    setBusy(true); setNotice("");
    const { data: receipt, error } = await client.from("receipts").insert({ household_id: householdId, store_id: storeId || null, purchase_date: new Date(receiptDate + "T12:00:00").toISOString(), total: receiptTotal ? Number(receiptTotal) : null, ocr_status: "review", ocr_text: ocrText, created_by: userId }).select("id").single();
    if (error || !receipt) { setNotice(error?.message ?? "Çek yadda saxlanmadı."); setBusy(false); return; }
    const rows = receiptLines.map((line) => ({ household_id: householdId, receipt_id: receipt.id, raw_name: line.raw_name.slice(0, 200), quantity: line.quantity, line_total: line.line_total }));
    const { error: lineError } = await client.from("receipt_items").insert(rows);
    if (lineError) setNotice("Çek yaradıldı, amma sətirlər yazılmadı: " + lineError.message);
    else { setNotice("Çek və " + rows.length + " sətir yadda saxlanıldı. Məbləğlər yoxlanmamış qiymət kimi qəbul edilmir."); setOcrText(""); setReceiptLines([]); setFileName(""); setOcrConfidence(null); onReceiptSaved(); }
    setBusy(false);
  }

  return <section className="tools-panel">
    <div className="tools-tabs"><button className={tab === "price" ? "tool-tab active" : "tool-tab"} onClick={() => setTab("price")}>Qiymət qeydi</button><button className={tab === "receipt" ? "tool-tab active" : "tool-tab"} onClick={() => setTab("receipt")}>Çek OCR</button></div>
    {tab === "price" ? <div className="tool-form"><h3>Mağaza qiymətini qeydə al</h3><p className="small-muted">Qiymətlər ailə daxilində saxlanılır və sonradan müqayisə edilə bilər.</p><input value={productName} onChange={(e) => setProductName(e.target.value)} placeholder="Məhsulun adı" maxLength={160}/><input value={price} onChange={(e) => setPrice(e.target.value)} type="number" min="0.01" step="0.01" placeholder="Qiymət (₼)"/><select value={storeId} onChange={(e) => setStoreId(e.target.value)}><option value="">Mağaza seç (istəyə bağlı)</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select><button disabled={busy || !productName.trim() || !price} onClick={() => void savePrice()}>{busy ? "Saxlanılır…" : "Qiyməti yadda saxla"}</button></div> : <div className="tool-form"><h3>Çeki şəkildən oxu</h3><p className="small-muted">Qalereyadan şəkil seç və ya kameranı aç. OCR cihazda işləyir; yadda saxlamazdan əvvəl nəticəni yoxla.</p>
      <input ref={galleryRef} className="file-hidden" type="file" accept="image/*" onChange={(e) => { void runOcr(e.target.files?.[0]); e.currentTarget.value = ""; }}/>
      <input ref={cameraRef} className="file-hidden" type="file" accept="image/*" capture="environment" onChange={(e) => { void runOcr(e.target.files?.[0]); e.currentTarget.value = ""; }}/>
      <div className="receipt-source-actions"><button type="button" className="secondary-tool-button" disabled={busy} onClick={() => galleryRef.current?.click()}>Şəkli qalereyadan seç</button><button type="button" className="secondary-tool-button" disabled={busy} onClick={() => cameraRef.current?.click()}>Kamera ilə çək</button></div>
      {fileName && <p className="small-muted">{fileName}{ocrConfidence !== null ? " · OCR: " + ocrConfidence + "%" : ""}</p>}<label className="small-muted">Çek dili<select value={ocrLanguage} onChange={(e) => setOcrLanguage(e.target.value as typeof ocrLanguage)}><option value="aze+rus+eng">Azərbaycan + rus + ingilis</option><option value="aze_cyrl+rus+eng">Kiril Azərbaycan + rus + ingilis</option><option value="rus+eng">Rus + ingilis</option></select></label><select value={storeId} onChange={(e) => setStoreId(e.target.value)}><option value="">Mağaza seç (istəyə bağlı)</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select><div className="receipt-meta"><input type="date" value={receiptDate} onChange={(e) => setReceiptDate(e.target.value)}/><input value={receiptTotal} onChange={(e) => setReceiptTotal(e.target.value)} type="number" min="0" step="0.01" placeholder="Çekin cəmi ₼"/></div><textarea value={ocrText} onChange={(e) => { setOcrText(e.target.value); setReceiptLines(parseReceiptLines(e.target.value))}} placeholder="OCR mətni burada görünəcək…" rows={5}/><p className="small-muted">{receiptLines.length} məhsul sətri tanınıb. Hər sətri yoxla; lazım olmayanı silə, adını, sayını və qiymətini düzəldə bilərsən.</p>
      {receiptLines.length > 0 && <div className="receipt-lines-editor">
        <div className="receipt-line-head"><span>Məhsul</span><span>Say</span><span>Qiymət</span><span>Cəmi</span><span></span></div>
        {receiptLines.map((line, index) => <div className="receipt-line-edit" key={index}>
          <input aria-label="Məhsulun adı" value={line.raw_name} placeholder="Məhsulun adı" onChange={(e) => setReceiptLines(current => current.map((item, i) => i === index ? { ...item, raw_name: e.target.value } : item))}/>
          <input aria-label="Say və ya çəki" type="number" min="0.001" step="0.001" value={line.quantity} onChange={(e) => setReceiptLines(current => current.map((item, i) => { if (i !== index) return item; const quantity = Math.max(0.001, Number(e.target.value) || 0.001); return { ...item, quantity, line_total: item.unit_price === null ? item.line_total : Number((item.unit_price * quantity).toFixed(2)) }; }))}/>
          <input aria-label="Vahid qiyməti" type="number" min="0" step="0.01" value={line.unit_price ?? ""} onChange={(e) => setReceiptLines(current => current.map((item, i) => { if (i !== index) return item; const unit_price = e.target.value === "" ? null : Number(e.target.value); return { ...item, unit_price, line_total: unit_price === null ? item.line_total : Number((unit_price * item.quantity).toFixed(2)) }; }))}/>
          <input aria-label="Sətir cəmi" type="number" min="0" step="0.01" value={line.line_total ?? ""} onChange={(e) => setReceiptLines(current => current.map((item, i) => i === index ? { ...item, line_total: e.target.value === "" ? null : Number(e.target.value) } : item))}/>
          <button type="button" className="receipt-line-delete" aria-label="Məhsulu sil" title="Məhsulu sil" onClick={() => setReceiptLines(current => current.filter((_, i) => i !== index))}>×</button>
        </div>)}
        <button type="button" className="secondary-tool-button" onClick={() => setReceiptLines(current => [...current, { raw_name: "", quantity: 1, unit_price: null, line_total: null }])}>+ Məhsul əlavə et</button>
        <p className="small-muted">Məhsul cəmi: {receiptLines.reduce((sum, line) => sum + (line.line_total ?? 0), 0).toFixed(2)} ₼</p>
      </div>}
      <button disabled={busy || !ocrText.trim() || receiptLines.length === 0} onClick={() => void saveReceipt()}>{busy ? "Emal edilir…" : "Çeki yadda saxla"}</button></div>}
    {notice && <p className="tool-notice">{notice}</p>}
  </section>;
}
