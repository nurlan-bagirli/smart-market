"use client";

import { useCallback, useRef, useState } from "react";
import { Camera, ScanBarcode, ImagePlus, X } from "lucide-react";
import { createLocalOcrWorker } from "@/lib/ocr";
import { createClient } from "@/lib/supabase/client";
import BarcodeScanner from "./barcode-scanner";
import { parsePriceCandidates, parseQrPrice, shoppingPriceQuote, standardPriceUnit, type PriceBasis } from "@/lib/market";

type Candidate={value:number;label:string};
type Item={id:string;name:string;quantity:number;unit:string;unit_price:number|null};

export default function ItemPriceCapture({item,householdId,onSave,onClose}:{item:Item;householdId:string;onSave:(price:number,quantity:number,unit:string)=>Promise<boolean>;onClose:()=>void}) {
  const [scan,setScan]=useState(false);
  const [busy,setBusy]=useState(false);
  const [saving,setSaving]=useState(false);
  const [price,setPrice]=useState(item.unit_price===null?"":String(item.unit_price));
  const [candidates,setCandidates]=useState<Candidate[]>([]);
  const [notice,setNotice]=useState("");
  const [ocrText,setOcrText]=useState("");
  const [code,setCode]=useState("");
  const standardUnit=standardPriceUnit(item.unit);
  const defaultBasis:PriceBasis=standardUnit?"standard":"unit";
  const [basis,setBasis]=useState<PriceBasis>(item.unit_price===null?defaultBasis:"unit");
  const gallery=useRef<HTMLInputElement>(null);
  const camera=useRef<HTMLInputElement>(null);
  const client=createClient();

  const onCode=useCallback(async(raw:string)=>{
    setScan(false);setBusy(true);setNotice("");setCandidates([]);setOcrText("");setPrice("");setBasis(defaultBasis);
    const scanned=raw.trim().slice(0,4096);setCode(scanned);
    try {
      const explicit=parseQrPrice(scanned);
      if(explicit!==null){
        setCandidates([{value:explicit,label:"QR-də açıq göstərilən AZN qiyməti"}]);setPrice(String(explicit));setNotice("QR qiyməti tapıldı. Etiketlə müqayisə edib təsdiqlə.");return;
      }
      if(!/^\d{8,14}$/.test(scanned)){
        setNotice("QR-də açıq AZN vahid qiyməti yoxdur. Qiymət etiketini şəkillə oxu.");return;
      }
      const lookup=await client.from("product_barcodes").select("product_id,products(name)").eq("household_id",householdId).eq("barcode",scanned).maybeSingle();
      if(lookup.error){setNotice("Barkod axtarışı alınmadı. Qiyməti etiketdən oxuya bilərsən.");return;}
      if(!lookup.data){setNotice("Barkod məhsulun kodudur, özündə mütləq qiymət olmur. Qiymət etiketini çək.");return;}
      const productName=(lookup.data.products as unknown as {name:string}|null)?.name??"Tanış məhsul";
      const history=await client.from("price_observations").select("price,observed_at,stores(name)").eq("household_id",householdId).eq("product_id",lookup.data.product_id).order("observed_at",{ascending:false}).limit(3);
      if(history.error||!history.data?.length){setNotice(productName+" tapıldı, amma ailənin qiymət qeydi yoxdur. Etiketi çək.");return;}
      const options=(history.data as unknown as {price:number;observed_at:string;stores:{name:string}|null}[]).map(row=>({value:Number(row.price),label:(row.stores?.name??"Mağaza qeyd edilməyib")+" · "+new Date(row.observed_at).toLocaleDateString("az-AZ",{timeZone:"Asia/Baku"})+" · əvvəlki qeyd"}));
      setCandidates(options);
      setNotice(productName+" üçün əvvəlki qiymətlər tapıldı. Bunlar cari rəf qiyməti deyil; uyğun olanı seç və yoxla.");
    } finally {setBusy(false);}
  },[client,householdId,defaultBasis]);

  async function recognize(file?:File) {
    if(!file)return;
    if(!file.type.startsWith("image/")||file.size>20*1024*1024){setNotice("20 MB-dan kiçik şəkil seç.");return;}
    setBusy(true);setNotice("Qiymət etiketi oxunur…");setCandidates([]);setPrice("");setOcrText("");setBasis(defaultBasis);
    let worker:Awaited<ReturnType<typeof createLocalOcrWorker>>|null=null;
    try{
      const bitmap=await createImageBitmap(file);
      const canvas=document.createElement("canvas");
      const scale=Math.min(2,2400/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
      const ctx=canvas.getContext("2d");
      if(!ctx){bitmap.close();throw Error("Şəkil açıla bilmədi.");}
      ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
      const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error("Şəkil hazırlana bilmədi.")),"image/png"));
      worker=await createLocalOcrWorker("eng");
      const result=await worker.recognize(blob);
      setOcrText(result.data.text.trim());
      const found=parsePriceCandidates(result.data.text);
      setCandidates(found);if(found.length===1)setPrice(String(found[0].value));
      setNotice(found.length?"Mümkün qiymətləri etiketlə yoxla. Düzgün məbləği seç və təsdiqlə.":"Qiymət aydın oxunmadı. Yenidən yaxın çək və ya əl ilə daxil et.");
    }catch(error){setNotice(error instanceof Error?error.message:"OCR xətası. Qiyməti əl ilə daxil et.");}
    finally{if(worker)await worker.terminate().catch(()=>{});setBusy(false);}
  }

  const entered=price.trim()?Number(price.trim().replace(",",".")):NaN;
  const quantity=Number(item.quantity);
  const quote=shoppingPriceQuote(quantity,item.unit,entered,basis);
  const {unitPrice,valid}=quote;
  async function save(){
    if(!valid)return;
    setSaving(true);
    try{if(await onSave(unitPrice,quote.quantity,quote.unit))onClose();else setNotice("Qiymət saxlanılmadı. Yenidən cəhd et.");}
    finally{setSaving(false);}
  }
  if(scan)return <BarcodeScanner allowQr onDetected={onCode} onClose={()=>setScan(false)}/>;
  return <div className="scanner-backdrop"><section className="scanner-card capture-card" role="dialog" aria-modal="true" aria-label={item.name+" qiymət oxuyucusu"}>
    <div className="scanner-heading"><div><small>Qiymət oxuyucusu</small><h2>{item.name}</h2></div><button aria-label="Bağla" onClick={onClose} disabled={busy||saving}><X size={20}/></button></div>
    <p className="small-muted">Barkod/QR-ni skan et və ya rəf etiketini yaxın plandan çək. Barkod həmişə cari qiyməti göstərmir.</p>
    <div className="capture-actions">
      <button disabled={busy||saving} onClick={()=>setScan(true)}><ScanBarcode size={20}/>Barkod / QR</button>
      <button disabled={busy||saving} onClick={()=>camera.current?.click()}><Camera size={20}/>Etiketi çək</button>
      <button disabled={busy||saving} onClick={()=>gallery.current?.click()}><ImagePlus size={20}/>Şəkil seç</button>
    </div>
    <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={e=>{void recognize(e.target.files?.[0]);e.currentTarget.value="";}}/>
    <input ref={gallery} type="file" accept="image/*" hidden onChange={e=>{void recognize(e.target.files?.[0]);e.currentTarget.value="";}}/>
    {code&&<p className="small-muted capture-code">Oxunan kod: {code.slice(0,80)}{code.length>80?"…":""}</p>}
    {busy&&<p role="status" className="notice">Emal edilir…</p>}
    {candidates.length>0&&<div className="capture-candidates">{candidates.map((c,i)=><button key={i} onClick={()=>setPrice(String(c.value))} aria-pressed={Number(price.replace(",","."))===c.value}><strong>{c.value.toFixed(2)} ₼</strong><small>{c.label}</small></button>)}</div>}
    {ocrText&&<details><summary>OCR mətni</summary><pre>{ocrText.slice(0,2000)}</pre></details>}
    <label className="capture-field">Məbləğ (₼)<input aria-label="Oxunan qiymət" inputMode="decimal" value={price} onChange={e=>setPrice(e.target.value)} placeholder="Məsələn, 1,49" disabled={busy||saving}/></label>
    {(quantity!==1||standardUnit)&&<label className="capture-field">Etiketdəki məbləğ<select aria-label="Qiymətin ölçü vahidi" value={basis} onChange={e=>setBasis(e.target.value as PriceBasis)}>{standardUnit&&<option value="standard">1 {standardUnit} üçün (₼/{standardUnit})</option>}<option value="unit">1 {item.unit} üçün (₼/{item.unit})</option><option value="total">Bu məhsulun ümumi qiyməti</option></select></label>}
    {valid&&<div className="capture-preview"><strong>{unitPrice.toFixed(2)} ₼/{quote.unit}</strong><span>Cəmi: {quote.total.toFixed(2)} ₼</span></div>}
    {valid&&quote.unit!==item.unit&&<p className="small-muted">{quantity} {item.unit} = {quote.quantity} {quote.unit}. Qiymət və ekvivalent miqdar birlikdə saxlanılacaq.</p>}
    {basis==="total"&&valid&&Math.abs(quote.total-entered)>0.005&&<p className="small-muted">Vahid qiymət qəpiyə yuvarlaqlaşdırılır, cəmdə fərq yarana bilər.</p>}
    {!valid&&price.trim()&&quote.unit!==item.unit&&quote.quantity<0.001&&<p className="small-muted">Miqdar çevirmə üçün çox kiçikdir. Cari ölçü vahidini seç.</p>}
    {notice&&<p role="status" className="notice">{notice}</p>}
    <button className="primary-button capture-save" disabled={!valid||busy||saving} onClick={()=>void save()}>{saving?"Saxlanılır…":"Qiyməti təsdiqlə və yaz"}</button>
  </section></div>;
}
