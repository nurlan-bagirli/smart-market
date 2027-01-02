"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createLocalOcrWorker } from "@/lib/ocr";
import { createClient } from "@/lib/supabase/client";

type Store = { id: string; name: string };
import { parseReceiptLines, validReceiptLine, bakuDate, type ParsedLine } from "@/lib/market";
type PriceRecord = {id:string;product_id:string;store_id:string|null;price:number;observed_at:string;products:{name:string}|null;stores:{name:string}|null};
export default function PriceReceiptTools({ householdId, userId, onReceiptSaved }: { householdId: string; userId: string; onReceiptSaved: () => void }) {
  const client = useMemo(() => createClient(), []);
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<"price" | "receipt">("price");
  const [history,setHistory] = useState<PriceRecord[]>([]);
  const [historySearch,setHistorySearch] = useState("");
  const [catalog,setCatalog] = useState<{id:string;name:string}[]>([]);
  const [rules,setRules] = useState<{id:string;product_id:string;target_price:number}[]>([]);
  const [ruleProduct,setRuleProduct] = useState("");
  const [targetPrice,setTargetPrice] = useState("");
  const [stores, setStores] = useState<Store[]>([]);
  const [storeId, setStoreId] = useState("");
  const [productName, setProductName] = useState("");
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [ocrText, setOcrText] = useState("");
  const [receiptLines, setReceiptLines] = useState<ParsedLine[]>([]);
  const [receiptTotal, setReceiptTotal] = useState("");
  const [receiptDate, setReceiptDate] = useState(bakuDate);
  const [fileName, setFileName] = useState("");
  const [ocrLanguage, setOcrLanguage] = useState<"aze+rus+eng" | "aze_cyrl+rus+eng" | "rus+eng">("aze+rus+eng");
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);

  const loadHistory=useCallback(async()=>{
    const [history,products,alerts]=await Promise.all([
      client.from("price_observations").select("id,product_id,store_id,price,observed_at,products(name),stores(name)").eq("household_id",householdId).order("observed_at",{ascending:false}).limit(100),
      client.from("products").select("id,name").eq("household_id",householdId).order("name"),
      client.from("price_alert_rules").select("id,product_id,target_price").eq("household_id",householdId).eq("is_active",true)
    ]);
    const error=history.error??products.error??alerts.error;
    if(error)setNotice(error.message);
    if(!history.error)setHistory((history.data??[]) as unknown as PriceRecord[]);
    if(!products.error)setCatalog(products.data??[]);
    if(!alerts.error)setRules(alerts.data??[]);
  },[client,householdId]);
  async function saveRule() {
    const target=Number(targetPrice);
    if(!ruleProduct||!Number.isFinite(target)||target<=0){setNotice("Məhsulu və hədəf qiymətini seç.");return;}
    setBusy(true);
    const {error}=await client.from("price_alert_rules").upsert({household_id:householdId,product_id:ruleProduct,target_price:target,is_active:true,created_by:userId},{onConflict:"household_id,product_id"});
    if(error)setNotice(error.message);else{setNotice("Qiymət hədəfi saxlanıldı.");setTargetPrice("");await loadHistory();}
    setBusy(false);
  }
  async function removeRule(id:string) {
    const {error}=await client.from("price_alert_rules").delete().eq("id",id).eq("household_id",householdId).select("id").single();
    if(error)setNotice(error.message);else await loadHistory();
  }
  useEffect(() => {
    void client.from("stores").select("id,name").order("name").then(({ data }: { data: Store[] | null }) => setStores(data ?? []));
  }, [client]);
  useEffect(()=>{ const timer=window.setTimeout(()=>void loadHistory(),0); return ()=>window.clearTimeout(timer); },[loadHistory]);

  async function savePrice() {
    const amount = Number(price);
    if (!productName.trim() || !Number.isFinite(amount) || amount <= 0) return;
    setBusy(true); setNotice("");
    let product = await client.from("products").select("id").eq("household_id", householdId).eq("name", productName.trim()).limit(1).maybeSingle();
    if (product.error) { setNotice(product.error.message); setBusy(false); return; }
    if (!product.data) product = await client.from("products").insert({ household_id: householdId, name: productName.trim(), default_unit: "ədəd", created_by: userId }).select("id").single();
    if (product.error || !product.data) { setNotice(product.error?.message ?? "Məhsul yaradıla bilmədi."); setBusy(false); return; }
    const { error } = await client.from("price_observations").insert({ household_id: householdId, product_id: product.data.id, store_id: storeId || null, price: amount, price_type: "manual", source: "manual", created_by: userId });
    setNotice(error ? error.message : "Qiymət qeydə alındı.");
    if (!error) { setProductName(""); setPrice(""); await loadHistory(); }
    setBusy(false);
  }

  async function runOcr(file?: File) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { setNotice("Şəkil 20 MB-dan kiçik olmalıdır."); return; }
    if (!file.type.startsWith("image/")) { setNotice("Zəhmət olmasa şəkil faylı seç."); return; }
    setBusy(true); setNotice("Çek oxunur… şəkildən asılı olaraq bir az çəkə bilər."); setFileName(file.name);
    let worker: Awaited<ReturnType<typeof createLocalOcrWorker>> | null = null;
    try {
      worker = await createLocalOcrWorker(ocrLanguage);
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const scale = Math.min(2, 2400 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const context = canvas.getContext("2d");
      if (!context) { bitmap.close(); throw new Error("Şəkil emalı baş tutmadı."); }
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
    } finally { if (worker) await worker.terminate().catch(() => {}); setBusy(false); }
  }

  async function saveReceipt() {
    const total = receiptTotal.trim() === "" ? NaN : Number(receiptTotal);
    if (!receiptDate || !Number.isFinite(total) || total < 0 || total >= 10000000000 || !receiptLines.length || !receiptLines.every(validReceiptLine)) {
      setNotice("Çekin məbləğini, tarixini və bütün məhsul sətirlərini yoxla."); return;
    }
    setBusy(true); setNotice("");
    const { error } = await client.rpc("save_receipt", {p_household_id:householdId,p_store_id:storeId||null,p_purchase_date:new Date(receiptDate+"T12:00:00+04:00").toISOString(),p_total:total,p_ocr_text:ocrText,p_items:receiptLines});
    if (error) setNotice("Çek saxlanılmadı. Heç bir sətir yazılmadı: "+error.message);
    else { setNotice("Çek və "+receiptLines.length+" məhsul yadda saxlanıldı.");setOcrText("");setReceiptLines([]);setReceiptTotal("");setFileName("");setOcrConfidence(null);onReceiptSaved(); }
    setBusy(false);
  }

  const compared=history.filter(row=>row.store_id&&row.product_id).filter((row,index,rows)=>rows.findIndex(other=>other.product_id===row.product_id&&other.store_id===row.store_id)===index);
  const selectedProduct=catalog.find(row=>row.id===ruleProduct);
  return <section className="tools-panel">
    <div className="tools-tabs"><button className={tab === "price" ? "tool-tab active" : "tool-tab"} onClick={() => setTab("price")}>Qiymət qeydi</button><button className={tab === "receipt" ? "tool-tab active" : "tool-tab"} onClick={() => setTab("receipt")}>Çek OCR</button></div>
    {tab === "price" ? <div className="tool-form"><h3>Mağaza qiymətini qeydə al</h3><p className="small-muted">Qiymətlər ailə daxilində saxlanılır və sonradan müqayisə edilə bilər.</p><input value={productName} onChange={(e) => setProductName(e.target.value)} placeholder="Məhsulun adı" maxLength={160}/><input value={price} onChange={(e) => setPrice(e.target.value)} type="number" min="0.01" step="0.01" placeholder="Qiymət (₼)"/><select value={storeId} onChange={(e) => setStoreId(e.target.value)}><option value="">Mağaza seç (istəyə bağlı)</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select><button disabled={busy || !productName.trim() || !price} onClick={() => void savePrice()}>{busy ? "Saxlanılır…" : "Qiyməti yadda saxla"}</button></div> : <div className="tool-form"><h3>Çeki şəkildən oxu</h3><p className="small-muted">Qalereyadan şəkil seç və ya kameranı aç. OCR cihazda işləyir; yadda saxlamazdan əvvəl nəticəni yoxla.</p>
      <input ref={galleryRef} className="file-hidden" type="file" accept="image/*" onChange={(e) => { void runOcr(e.target.files?.[0]); e.currentTarget.value = ""; }}/>
      <input ref={cameraRef} className="file-hidden" type="file" accept="image/*" capture="environment" onChange={(e) => { void runOcr(e.target.files?.[0]); e.currentTarget.value = ""; }}/>
      <div className="receipt-source-actions"><button type="button" className="secondary-tool-button" disabled={busy} onClick={() => galleryRef.current?.click()}>Şəkli qalereyadan seç</button><button type="button" className="secondary-tool-button" disabled={busy} onClick={() => cameraRef.current?.click()}>Kamera ilə çək</button></div>
      {fileName && <p className="small-muted">{fileName}{ocrConfidence !== null ? " · OCR: " + ocrConfidence + "%" : ""}</p>}<label className="small-muted">Çek dili<select value={ocrLanguage} onChange={(e) => setOcrLanguage(e.target.value as typeof ocrLanguage)}><option value="aze+rus+eng">Azərbaycan + rus + ingilis</option><option value="aze_cyrl+rus+eng">Kiril Azərbaycan + rus + ingilis</option><option value="rus+eng">Rus + ingilis</option></select></label><select value={storeId} onChange={(e) => setStoreId(e.target.value)}><option value="">Mağaza seç (istəyə bağlı)</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select><div className="receipt-meta"><input type="date" value={receiptDate} onChange={(e) => setReceiptDate(e.target.value)}/><input value={receiptTotal} onChange={(e) => setReceiptTotal(e.target.value)} type="number" min="0" step="0.01" placeholder="Çekin cəmi ₼"/></div><textarea value={ocrText} onChange={(e) => { setOcrText(e.target.value); setReceiptLines(parseReceiptLines(e.target.value))}} placeholder="OCR mətni burada görünəcək…" rows={5}/><p className="small-muted">{receiptLines.length} məhsul sətri tanınıb. Hər sətri yoxla; lazım olmayanı silə, adını, sayını və qiymətini düzəldə bilərsən.</p>
      <div className="receipt-lines-editor">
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
      </div>
      <button disabled={busy || receiptLines.length === 0} onClick={() => void saveReceipt()}>{busy ? "Emal edilir…" : "Çeki yadda saxla"}</button></div>}
    {tab==="price"&&<div className="tool-form"><h3>Qiymət müqayisəsi və hədəflər</h3><p className="small-muted">Yalnız ailənin qeydə aldığı son qiymətlər. Canlı mağaza qiyməti deyil.</p><select aria-label="Müqayisə ediləcək məhsul" value={ruleProduct} onChange={e=>setRuleProduct(e.target.value)}><option value="">Məhsulu seç</option>{catalog.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>{selectedProduct&&compared.filter(row=>row.product_id===ruleProduct).sort((a,b)=>Number(a.price)-Number(b.price)).map((row,i)=><div className="advanced-expense-row" key={row.id}><span><strong>{row.stores?.name}</strong><small>{i===0?"Ən aşağı · ":""}{new Date(row.observed_at).toLocaleDateString("az-AZ")}</small></span><strong>{Number(row.price).toFixed(2)} ₼</strong></div>)}<input aria-label="Hədəf qiyməti" type="number" min=".01" step=".01" placeholder="Hədəf qiyməti (₼)" value={targetPrice} onChange={e=>setTargetPrice(e.target.value)}/><button disabled={busy||!ruleProduct||!targetPrice} onClick={()=>void saveRule()}>Hədəfi yadda saxla</button>{rules.map(rule=>{const row=history.find(h=>h.product_id===rule.product_id);const reached=row&&Number(row.price)<=Number(rule.target_price);return <div key={rule.id} className="advanced-expense-row"><span><strong>{catalog.find(p=>p.id===rule.product_id)?.name??"Məhsul"} · {Number(rule.target_price).toFixed(2)} ₼</strong><small>{reached?"✓ Son qeyd hədəfə uyğundur":row?"Son qeyd: "+Number(row.price).toFixed(2)+" ₼":"Qiymət qeydi yoxdur"}</small></span><button className="advanced-delete" aria-label="Hədəfi sil" onClick={()=>void removeRule(rule.id)}>×</button></div>;})}</div>}
    {tab==="price" && <div className="tool-form"><h3>Qiymət tarixçəsi · son 100 qeyd</h3><input aria-label="Məhsula görə qiymət axtar" placeholder="Məhsul üzrə axtar" value={historySearch} onChange={e=>setHistorySearch(e.target.value)}/>{history.filter(row=>(row.products?.name??"").toLocaleLowerCase("az").includes(historySearch.toLocaleLowerCase("az"))).map(row=><div className="advanced-expense-row" key={row.id}><span><strong>{row.products?.name??"Məhsul"}</strong><small>{row.stores?.name??"Mağaza qeyd edilməyib"} · {new Date(row.observed_at).toLocaleDateString("az-AZ")}</small></span><strong>{Number(row.price).toFixed(2)} ₼</strong></div>)}{!history.length&&<p className="small-muted">Qiymət tarixçəsi hələ boşdur.</p>}</div>}
    {notice && <p role="status" className="tool-notice">{notice}</p>}
  </section>;
}
