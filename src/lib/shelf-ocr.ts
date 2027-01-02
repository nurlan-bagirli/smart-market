"use client";

import type {Worker,PSM as PageMode} from "tesseract.js";
import {parseProductLabel} from "./market";
import {cropPriceRaster,findLabelRows,findPriceRegions,preferredVisualPrice,readVisualPrices,type Box} from "./shelf-vision";

export async function prepareShelfPhoto(file:File){
  if((file.type&&!file.type.startsWith("image/"))||file.size>20*1024*1024)throw Error("20 MB-dan kiçik şəkil seç.");
  const url=URL.createObjectURL(file);
  try{
    const img=await new Promise<HTMLImageElement>((resolve,reject)=>{
      const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error("Şəkil açıla bilmədi. JPG və ya PNG seç."));image.src=url;
    });
    const scale=Math.min(1,2400/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const ctx=canvas.getContext("2d");if(!ctx)throw Error("Şəkil hazırlana bilmədi.");
    ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    return canvas;
  }finally{URL.revokeObjectURL(url);}
}
function resize(canvas:HTMLCanvasElement,scale:number){
  const out=document.createElement("canvas");out.width=Math.max(1,Math.round(canvas.width*scale));out.height=Math.max(1,Math.round(canvas.height*scale));
  const ctx=out.getContext("2d")!;ctx.imageSmoothingQuality="high";ctx.drawImage(canvas,0,0,out.width,out.height);return out;
}
function pixels(canvas:HTMLCanvasElement){
  const w=canvas.width,h=canvas.height,rgba=canvas.getContext("2d")!.getImageData(0,0,w,h).data;
  const gray=new Uint8Array(w*h),lum=new Uint8Array(w*h);
  for(let i=0;i<gray.length;i++){gray[i]=Math.max(rgba[i*4],rgba[i*4+1],rgba[i*4+2]);lum[i]=Math.round(.299*rgba[i*4]+.587*rgba[i*4+1]+.114*rgba[i*4+2]);}
  return {w,h,gray,lum};
}
function contrast(canvas:HTMLCanvasElement){
  const out=resize(canvas,1),ctx=out.getContext("2d")!,im=ctx.getImageData(0,0,out.width,out.height);
  for(let i=0;i<im.data.length;i+=4){const v=Math.max(im.data[i],im.data[i+1],im.data[i+2]);im.data[i]=im.data[i+1]=im.data[i+2]=Math.max(0,Math.min(255,(v-55)*1.5));}
  ctx.putImageData(im,0,0);return out;
}
function rasterCanvas(raster:ReturnType<typeof cropPriceRaster>){
  const out=document.createElement("canvas");out.width=raster.width;out.height=raster.height;
  const ctx=out.getContext("2d")!,im=ctx.createImageData(out.width,out.height);
  for(let i=0;i<raster.data.length;i++){im.data[i*4]=im.data[i*4+1]=im.data[i*4+2]=raster.data[i];im.data[i*4+3]=255;}
  ctx.putImageData(im,0,0);return out;
}
const clean=(s:string)=>s.replace(/\s+/g," ").trim().replace(/^[\s"'|:;=–—]+|[\s"'|:;=–—]+$/g,"").trim();
const pack=/^\d+(?:[.,]\d+)?\s*(?:kq|kg|qram|gr|g|ml|litr|lt|l|ədəd|кг|г|мл|л)$/iu;
function normalizeName(s:string){
  // Common label orthography, not a product or retailer lookup.
  return clean(s).replace(/\b(?:kərə|kere|kara)\s+(?:yağı|yagi|yagı|yaği|yam|yain|vain|yallı|yağ!)(?=\s|$)/giu,"Kərə yağı")
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:kg|kq|кг)(?!\p{L})/giu,"$1 kq")
    .replace(/^(\d+(?:[.,]\d+)?)\s*(?:ка|ka)$/iu,"$1 kq");
}
function nameFromRows(rows:{box:Box;text:string;confidence:number}[],passes:string[]){
  const good=rows.map(r=>({...r,text:normalizeName(r.text)})).filter(r=>r.confidence>=55&&parseProductLabel(r.text).name&&
    !/^(?:[eə]nd[iıİ]r[iıİ]m|[eə]nd[iıİ]y[iıİ]|m[əa]hdud|\d{1,2}[-:–]\d{1,2}\s)/iu.test(r.text));
  const anchor=[...good].sort((a,b)=>b.box.w-a.box.w)[0];
  const texts=passes.map(t=>t.split(/\r?\n/).map(normalizeName).filter(Boolean));
  if(!anchor)return {name:"",alternatives:[] as string[]};
  let base=anchor.text;
  // A clean full-page read can correct an isolated crop's split capital letters.
  const fold=(s:string)=>s.toLocaleLowerCase("az").normalize("NFD").replace(/\p{M}/gu,"").replace(/ı/g,"i").replace(/[^\p{L}\d]/gu,"").replace(/vv/g,"w");
  const same=texts.flat().filter(n=>fold(n)===fold(anchor.text));
  if(same.length)base=same[0];
  const next=good.filter(r=>r!==anchor&&r.box.y>=anchor.box.y+anchor.box.h*.6&&r.box.y-anchor.box.y<=anchor.box.h*2.6&&
    r.box.x<=anchor.box.x+anchor.box.w*.65&&r.box.x+r.box.w>=anchor.box.x&&r.text.length<=80).sort((a,b)=>a.box.y-b.box.y)[0];
  const alternatives=[base,anchor.text];
  if(next){
    // Prefer a whole-label reading with the same nearby description when available.
    const description=texts.flat().find(n=>fold(n)===fold(next.text));
    base=base+" "+(description??next.text);alternatives.unshift(base);
  }
  const nearby=rows.filter(r=>r.box.y>=anchor.box.y&&r.box.y-anchor.box.y<=anchor.box.h*4&&r.confidence>=55).map(r=>normalizeName(r.text)).find(t=>pack.test(t));
  const packageText=nearby??texts.flat().find(t=>pack.test(t));
  if(packageText&&!/\d\s*(?:kq|kg|ml|litr|qram)$/iu.test(base)){base+=" "+packageText;alternatives.unshift(base);}
  return {name:base,alternatives:[...new Set(alternatives)]};
}

/** Common OCR path for adding a new product and updating an existing item's price. */
export async function readShelfLabel(canvas:HTMLCanvasElement,worker:Worker,withName:boolean,active=()=>true){
  const {PSM}=await import("tesseract.js");
  const full=resize(canvas,Math.min(4,2200/Math.max(canvas.width,canvas.height)));
  const small=resize(canvas,Math.min(1,600/Math.max(canvas.width,canvas.height)));
  const {w,h,gray,lum}=pixels(small);
  const passes:string[]=[];
  const rows:{box:Box;text:string;confidence:number}[]=[];
  const readText=async(image:HTMLCanvasElement,mode:PageMode)=>{
    await worker.setParameters({tessedit_char_whitelist:"",tessedit_pageseg_mode:mode});
    const result=await worker.recognize(image);
    return result.data;
  };
  if(withName&&active()){
    // Preserve line breaks and choose spatial rows, not the longest noisy OCR paragraph.
    for(const box of findLabelRows(gray,w,h)){
      if(!active())break;
      const pad=Math.max(1,Math.round(box.h*.12)),x=Math.max(0,box.x-pad),y=Math.max(0,box.y-pad);
      const expanded={x,y,w:Math.min(w,box.x+box.w+pad)-x,h:Math.min(h,box.y+box.h+pad)-y};
      const result=await readText(rasterCanvas(cropPriceRaster(lum,w,h,expanded,1)),PSM.SINGLE_LINE);
      rows.push({box,text:result.text.trim(),confidence:result.confidence});
    }
    if(active())passes.push((await readText(contrast(full),PSM.AUTO)).text.trim());
    if(active())passes.push((await readText(contrast(full),PSM.SINGLE_BLOCK)).text.trim());
    if(active())passes.push((await readText(full,PSM.AUTO)).text.trim());
  }else if(active()){
    passes.push((await readText(full,PSM.SPARSE_TEXT)).text.trim());
  }
  const text=[...passes,...rows.map(r=>r.text)].filter(Boolean).join("\n");
  const parsed=parseProductLabel(text);
  const selected=nameFromRows(rows,passes);
  if(selected.name){parsed.name=selected.name;parsed.names=[...new Set([selected.name,...selected.alternatives,...parsed.names])].slice(0,6);}
  let visual:Awaited<ReturnType<typeof readVisualPrices>>=[];
  if(active()){
    try{
      if(withName)await worker.reinitialize("eng");
      await worker.setParameters({tessedit_char_whitelist:"0123456789.,"});
      visual=await readVisualPrices(findPriceRegions(gray,w,h),async(box,polarity,mode)=>{
        await worker.setParameters({tessedit_pageseg_mode:mode===7?PSM.SINGLE_LINE:PSM.RAW_LINE});
        const result=await worker.recognize(rasterCanvas(cropPriceRaster(gray,w,h,box,polarity)));
        return {text:result.data.text,confidence:result.data.confidence};
      },active);
    }catch{/* Text-based currency extraction remains available if a numeric pass fails. */}
  }
  const preferred=preferredVisualPrice(visual);
  const choices=new Map<number,{value:number;label:string}>();
  for(const v of visual)if(!choices.has(v.value))choices.set(v.value,{value:v.value,label:v.split?"Şəkildən: manat və qəpik":"Şəkildən oxunan qiymət"});
  for(const p of parsed.prices){
    if(choices.has(p.value))continue;
    // Struck-out numerals often produce a convincing but false decimal. Do not elevate
    // an isolated unmarked text reading when a strong visual price is already available.
    const support=passes.filter(t=>parseProductLabel(t).prices.some(v=>v.value===p.value)).length;
    if(preferred!==null&&p.label!=="Valyuta ilə"&&p.label!=="Valyuta olan sətir"&&support<2)continue;
    choices.set(p.value,p);
  }
  parsed.prices=[...choices.values()].slice(0,12);
  return {text:[text,...[...new Set(visual.map(v=>v.value))].map(v=>v.toFixed(2))].filter(Boolean).join("\n"),parsed,preferred:preferred??(parsed.prices.length===1?parsed.prices[0].value:null)};
}
