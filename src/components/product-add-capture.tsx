"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, ScanBarcode, X } from "lucide-react";
import { BrowserMultiFormatReader } from "@zxing/browser";
import BarcodeScanner from "./barcode-scanner";
import { createLocalOcrWorker } from "@/lib/ocr";
import { createClient } from "@/lib/supabase/client";
import { parseProductLabel, parseQrPrice, shoppingUnits } from "@/lib/market";

type Candidate = {value:number;label:string};
type ProductDraft = {name:string;price:string;unit:string};
type Props = {householdId:string;initialFile:File|null;onApply:(draft:ProductDraft)=>void;onClose:()=>void};

async function lookupCode(householdId:string,code:string) {
  const empty={name:"",unit:"ədəd",history:[] as Candidate[],message:""};
  if(!/^\d{8,14}$/.test(code))return empty;
  const client=createClient();
  const lookup=await client.from("product_barcodes").select("product_id,products(name,default_unit)").eq("household_id",householdId).eq("barcode",code).maybeSingle();
  if(lookup.error)return {...empty,message:"Kataloq axtarışı alınmadı."};
  if(!lookup.data)return {...empty,message:"Bu barkod ailə kataloqunda yoxdur. Etiketi oxu və ya adı yaz."};
  const product=lookup.data.products as unknown as {name:string;default_unit:string}|null;
  const history=await client.from("price_observations").select("price,observed_at,stores(name)").eq("household_id",householdId).eq("product_id",lookup.data.product_id).order("observed_at",{ascending:false}).limit(3);
  return {name:product?.name??"",unit:product?.default_unit??"ədəd",message:product?"Məhsul kataloqdan tapıldı.":"",
    history:((history.data??[]) as unknown as {price:number;observed_at:string;stores:{name:string}|null}[]).map(row=>({value:Number(row.price),label:"Əvvəlki qeyd · "+(row.stores?.name??"Mağaza qeyd edilməyib")+" · "+new Date(row.observed_at).toLocaleDateString("az-AZ",{timeZone:"Asia/Baku"})}))};
}

async function preparePhoto(file:File) {
  if((file.type&&!file.type.startsWith("image/"))||file.size>20*1024*1024)throw Error("20 MB-dan kiçik şəkil seç.");
  const url=URL.createObjectURL(file);
  try{
    const image=await new Promise<HTMLImageElement>((resolve,reject)=>{
      const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error("Şəkil açıla bilmədi. JPG və ya PNG seç."));img.src=url;
    });
    const canvas=document.createElement("canvas");
    const scale=Math.min(4,2400/Math.max(image.naturalWidth,image.naturalHeight));
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const ctx=canvas.getContext("2d");
    if(!ctx)throw Error("Şəkil hazırlana bilmədi.");
    ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
    return canvas;
  }finally{URL.revokeObjectURL(url);}
}

export default function ProductAddCapture({householdId,initialFile,onApply,onClose}:Props){
  const [file,setFile]=useState<File|null>(initialFile);
  const [scan,setScan]=useState(!initialFile);
  const [busy,setBusy]=useState(Boolean(initialFile));
  const [name,setName]=useState("");
  const [unit,setUnit]=useState("ədəd");
  const [price,setPrice]=useState("");
  const [nameCandidates,setNameCandidates]=useState<string[]>([]);
  const [prices,setPrices]=useState<Candidate[]>([]);
  const [history,setHistory]=useState<Candidate[]>([]);
  const [code,setCode]=useState("");
  const [ocrText,setOcrText]=useState("");
  const [message,setMessage]=useState("");
  const camera=useRef<HTMLInputElement>(null);
  const gallery=useRef<HTMLInputElement>(null);
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);

  function reset(){
    setName("");setUnit("ədəd");setPrice("");setNameCandidates([]);setPrices([]);setHistory([]);setCode("");setOcrText("");setMessage("");
  }
  function selectPhoto(selected?:File){
    if(!selected)return;
    reset();setBusy(true);setFile(selected);setScan(false);
  }

  const onCode=useCallback(async(raw:string)=>{
    setScan(false);setFile(null);setBusy(true);
    const scanned=raw.trim().slice(0,4096);
    setName("");setUnit("ədəd");setPrice("");setNameCandidates([]);setPrices([]);setHistory([]);setOcrText("");setCode(scanned);setMessage("");
    try{
      const found=await lookupCode(householdId,scanned);
      if(!alive.current)return;
      setName(found.name);setUnit(found.unit);setHistory(found.history);
      const explicit=parseQrPrice(scanned);
      if(explicit!==null){setPrices([{value:explicit,label:"QR-də açıq AZN qiyməti"}]);setPrice(String(explicit));}
      setMessage((found.message||"Kod oxundu. Məhsul adını yoxla və ya etiketi çək.")+" "+(explicit!==null?"QR qiymətini yoxla.":"Barkod cari rəf qiymətini göstərmir."));
    }catch{if(alive.current)setMessage("Kod axtarışı alınmadı. Etiketi oxu və ya əl ilə yaz.");}
    finally{if(alive.current)setBusy(false);}
  },[householdId]);

  useEffect(()=>{
    if(!file)return;
    let active=true;
    let worker:Awaited<ReturnType<typeof createLocalOcrWorker>>|null=null;
    let deadline:ReturnType<typeof setTimeout>|undefined;
    const start=window.setTimeout(()=>{void (async()=>{
      try{
        const canvas=await preparePhoto(file);
        if(!active)return;
        let scanned="";
        try{scanned=new BrowserMultiFormatReader().decodeFromCanvas(canvas).getText().trim().slice(0,4096);}catch{/* Photo need not contain a barcode */}
        let text="";
        let ocrFailed=false;
        try{
          worker=await createLocalOcrWorker("aze+rus+eng");
          if(!active)return;
          const {PSM}=await import("tesseract.js");
          const read=async(image:HTMLCanvasElement,mode:typeof PSM.SPARSE_TEXT|typeof PSM.SINGLE_BLOCK)=>{
            await worker!.setParameters({tessedit_pageseg_mode:mode});
            const result=await worker!.recognize(image);
            return result.data.text.trim();
          };
          const enhance=(top:number)=>{
            const out=document.createElement("canvas");
            const y=Math.round(canvas.height*top);
            out.width=canvas.width;out.height=canvas.height-y;
            const ctx=out.getContext("2d")!;
            ctx.drawImage(canvas,0,y,out.width,out.height,0,0,out.width,out.height);
            const pixels=ctx.getImageData(0,0,out.width,out.height);
            for(let i=0;i<pixels.data.length;i+=4){
              const v=Math.max(pixels.data[i],pixels.data[i+1],pixels.data[i+2]);
              const gray=Math.max(0,Math.min(255,(v-55)*1.5));
              pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=gray;
            }
            ctx.putImageData(pixels,0,0);return out;
          };
          const passes=async()=>{
            text=await read(canvas,PSM.SPARSE_TEXT);
            if(!active)return;
            const first=parseProductLabel(text);
            if(!first.name||!first.prices.length){
              const extra=await read(enhance(0),PSM.SPARSE_TEXT);
              text=[text,extra].filter(Boolean).join("\n");
            }
            if(!active)return;
            const second=parseProductLabel(text);
            if(!second.name||!second.prices.length){
              const extra=await read(enhance(0.28),PSM.SINGLE_BLOCK);
              text=[text,extra].filter(Boolean).join("\n");
            }
            if(!active)return;
            if(!parseProductLabel(text).prices.length){
              await worker!.setParameters({tessedit_char_whitelist:"0123456789.,",tessedit_pageseg_mode:PSM.SINGLE_LINE});
              // Tight crops, grayscale contrast and white padding preserve condensed price glyphs.
              for(const [x,y,w,h] of [[0.51,0.58,0.36,0.30],[0.52,0.59,0.34,0.30],[0.30,0.72,0.21,0.18],[0.48,0.52,0.49,0.40],[0.28,0.65,0.27,0.30],[0,0.50,1,0.50]]){
                if(!active)return;
                const crop=document.createElement("canvas");
                const cw=Math.max(1,Math.round(canvas.width*w)),ch=Math.max(1,Math.round(canvas.height*h));
                const scale=Math.max(1,Math.min(3,600/cw));
                const iw=Math.round(cw*scale),ih=Math.round(ch*scale),pad=30;
                crop.width=iw+pad*2;crop.height=ih+pad*2;
                const ctx=crop.getContext("2d")!;
                ctx.fillStyle="#fff";ctx.fillRect(0,0,crop.width,crop.height);
                ctx.drawImage(canvas,Math.round(canvas.width*x),Math.round(canvas.height*y),cw,ch,pad,pad,iw,ih);
                const p=ctx.getImageData(pad,pad,iw,ih);
                let lo=255,hi=0;
                for(let i=0;i<p.data.length;i+=4){
                  const v=Math.round(.299*p.data[i]+.587*p.data[i+1]+.114*p.data[i+2]);
                  p.data[i]=p.data[i+1]=p.data[i+2]=v;lo=Math.min(lo,v);hi=Math.max(hi,v);
                }
                for(let i=0;i<p.data.length;i+=4){
                  const v=Math.round(255*(p.data[i]-lo)/Math.max(1,hi-lo));
                  p.data[i]=p.data[i+1]=p.data[i+2]=v;
                }
                ctx.putImageData(p,pad,pad);
                const result=await worker!.recognize(crop);
                const value=result.data.text.trim();
                if(result.data.confidence>=35&&/^\d{1,6}[.,]\d{2}$/.test(value))text+="\n"+value;
              }
            }
          };
          await Promise.race([passes(),new Promise<never>((_,reject)=>{deadline=setTimeout(()=>reject(Error("OCR vaxtı bitdi.")),120000);})]);
        }catch{ocrFailed=true;}
        finally{if(deadline)clearTimeout(deadline);if(worker){await worker.terminate().catch(()=>{});worker=null;}}
        if(!active)return;
        if(!scanned){
          // OCR may read the human-readable code under a barcode when the bars are blurry.
          const digits=text.split(/\r?\n/).map(line=>line.trim().replace(/\s/g,"")).find(line=>/^\d{8,14}$/.test(line));
          if(digits)scanned=digits;
        }
        const parsed=parseProductLabel(text);
        const found=await lookupCode(householdId,scanned).catch(()=>({name:"",unit:"ədəd",history:[] as Candidate[],message:"Kataloq axtarışı alınmadı."}));
        if(!active)return;
        const explicit=parseQrPrice(scanned);
        const options=parsed.prices.length?parsed.prices:explicit===null?[]:[{value:explicit,label:"QR-də açıq AZN qiyməti"}];
        setCode(scanned);setOcrText(text);setName(found.name||parsed.name);
        setUnit(parsed.unit!=="ədəd"?parsed.unit:options.length?"ədəd":found.unit);
        setNameCandidates([...new Set([found.name,...parsed.names].filter(Boolean))]);setPrices(options);setHistory(found.history);
        const repeated=options.map(option=>({option,count:text.split(/\r?\n/).filter(line=>line.trim().replace(",",".")===option.value.toFixed(2)).length})).sort((a,b)=>b.count-a.count);
        const preferred=options.length===1?options[0]:repeated[0]?.count>=2&&repeated[0].count>(repeated[1]?.count??0)?repeated[0].option:null;
        if(preferred)setPrice(String(preferred.value));
        setMessage([found.message,ocrFailed?"Etiketin OCR oxunuşu alınmadı. Yenidən çək və ya əl ilə yaz.":!parsed.name&&!found.name?"Məhsulun adı aydın oxunmadı. Əl ilə yaz.":"Məhsulun adını yoxla.",options.length>1?(preferred?"Təkrar oxunan qiymət seçildi; etiketlə müqayisə et.":"Bir neçə mümkün qiymət var; uyğun olanı seç."):options.length===1?"Oxunan qiyməti etiketlə müqayisə et.":"Cari qiymət tapılmadı; qiyməti əl ilə yaza bilərsən."].filter(Boolean).join(" "));
      }catch(error){if(active)setMessage(error instanceof Error?error.message:"Şəkil oxunmadı.");}
      finally{if(active)setBusy(false);}
    })();},0);
    return()=>{active=false;window.clearTimeout(start);if(deadline)clearTimeout(deadline);if(worker)void worker.terminate().catch(()=>{});};
  },[file,householdId]);

  const parsedPrice=price.trim()===""?null:Number(price.trim().replace(",","."));
  const validPrice=parsedPrice===null||Number.isFinite(parsedPrice)&&parsedPrice>=0&&parsedPrice<10000000000&&Math.abs(parsedPrice*100-Math.round(parsedPrice*100))<0.000001;
  const canApply=name.trim().length>0&&name.trim().length<=160&&validPrice&&!busy;
  if(scan)return <BarcodeScanner allowQr onDetected={onCode} onClose={onClose}/>;
  return <div className="scanner-backdrop"><section className="scanner-card capture-card" role="dialog" aria-modal="true" aria-label="Yeni məhsul oxuyucusu">
    <div className="scanner-heading"><div><small>Məhsul oxuyucusu</small><h2>Ad və qiymət</h2></div><button type="button" aria-label="Bağla" onClick={onClose}><X size={20}/></button></div>
    <div className="capture-actions">
      <button type="button" disabled={busy} onClick={()=>setScan(true)}><ScanBarcode size={20}/>Barkod / QR</button>
      <button type="button" disabled={busy} onClick={()=>camera.current?.click()}><Camera size={20}/>Etiketi çək</button>
      <button type="button" disabled={busy} onClick={()=>gallery.current?.click()}><ImagePlus size={20}/>Qalereya</button>
    </div>
    <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={e=>{selectPhoto(e.target.files?.[0]);e.currentTarget.value="";}}/>
    <input ref={gallery} type="file" accept="image/*" hidden onChange={e=>{selectPhoto(e.target.files?.[0]);e.currentTarget.value="";}}/>
    {busy?<p role="status" className="notice">Məhsul oxunur… Bir az gözlə.</p>:<>
      {code&&<p className="small-muted capture-code">Oxunan kod: {code.slice(0,80)}{code.length>80?"…":""}</p>}
      {message&&<p role="status" className="notice">{message}</p>}
      <label className="capture-field">Məhsulun adı<input value={name} onChange={e=>setName(e.target.value)} maxLength={160} placeholder="Məsələn, Azərsüd 1 L"/></label>
      {nameCandidates.length>1&&<div className="product-name-candidates">{nameCandidates.map(candidate=><button type="button" key={candidate} aria-pressed={name===candidate} onClick={()=>setName(candidate)}>{candidate}</button>)}</div>}
      {prices.length>0&&<div className="capture-candidates">{prices.map((candidate,i)=><button type="button" key={i} onClick={()=>setPrice(String(candidate.value))} aria-pressed={parsedPrice===candidate.value}><strong>{candidate.value.toFixed(2)} ₼</strong><small>{candidate.label}</small></button>)}</div>}
      {!prices.length&&history.length>0&&<><p className="small-muted">Əvvəlki qiymətlər — cari qiymət kimi yalnız yoxladıqdan sonra seç.</p><div className="capture-candidates">{history.map((candidate,i)=><button type="button" key={i} onClick={()=>setPrice(String(candidate.value))} aria-pressed={parsedPrice===candidate.value}><strong>{candidate.value.toFixed(2)} ₼</strong><small>{candidate.label}</small></button>)}</div></>}
      <div className="product-capture-fields"><label className="capture-field">Vahid qiyməti (₼)<input inputMode="decimal" value={price} onChange={e=>setPrice(e.target.value)} placeholder="1,49"/></label><label className="capture-field">Qiymət vahidi<select value={unit} onChange={e=>setUnit(e.target.value)}>{Array.from(new Set([...shoppingUnits,unit])).map(u=><option key={u}>{u}</option>)}</select></label></div>
      {ocrText&&<details><summary>Oxunan etiket mətni</summary><pre>{ocrText.slice(0,2000)}</pre></details>}
      <button type="button" className="primary-button capture-save" disabled={!canApply} onClick={()=>onApply({name:name.trim(),price:parsedPrice===null?"":String(parsedPrice),unit})}>Formaya yaz</button>
      <p className="small-muted">Miqdarı və qiyməti siyahıya əlavə etməzdən əvvəl dəyişə bilərsən.</p>
    </>}
  </section></div>;
}
