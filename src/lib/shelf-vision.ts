/** Spatial price detection on a bounded raster. No retailer-specific coordinates. */
export type Box={x:number;y:number;w:number;h:number};
type Glyph=Box&{ink:number};
export type PriceRegion={main:Box;cents?:Box;polarity:1|-1;size:number};
export type NumericReading={text:string;confidence:number};
export type VisualPrice={value:number;size:number;confidence:number;split:boolean};
const right=(b:Box)=>b.x+b.w;
const bottom=(b:Box)=>b.y+b.h;
const union=(a:Box,b:Box):Box=>({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.max(right(a),right(b))-Math.min(a.x,b.x),h:Math.max(bottom(a),bottom(b))-Math.min(a.y,b.y)});
const overlap=(a:Box,b:Box)=>Math.max(0,Math.min(right(a),right(b))-Math.max(a.x,b.x))*Math.max(0,Math.min(bottom(a),bottom(b))-Math.max(a.y,b.y));
function threshold(pixels:Uint8Array) {
  const hist=new Uint32Array(256);
  let total=0;for(const v of pixels){hist[v]++;total+=v;}
  let count=0,sum=0,best=-1,cut=128;
  for(let i=0;i<256;i++){count+=hist[i];sum+=hist[i]*i;if(!count||count===pixels.length)continue;
    const score=(total*count-sum*pixels.length)**2/(count*(pixels.length-count));
    if(score>best){best=score;cut=i;}
  }
  return cut;
}
function glyphs(pixels:Uint8Array,w:number,h:number,cut:number,polarity:1|-1):Glyph[]{
  const seen=new Uint8Array(pixels.length),queue=new Int32Array(pixels.length),out:Glyph[]=[];
  const ink=(i:number)=>polarity===1?pixels[i]<=cut:pixels[i]>=cut;
  for(let i=0;i<pixels.length;i++){
    if(seen[i]||!ink(i))continue;
    let head=0,tail=1,x0=i%w,x1=x0,y0=Math.floor(i/w),y1=y0;seen[i]=1;queue[0]=i;
    while(head<tail){
      const j=queue[head++],x=j%w,y=Math.floor(j/w);x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        if((!dx&&!dy)||x+dx<0||x+dx>=w||y+dy<0||y+dy>=h)continue;
        const k=j+dy*w+dx;if(!seen[k]&&ink(k)){seen[k]=1;queue[tail++]=k;}
      }
    }
    const bw=x1-x0+1,bh=y1-y0+1;
    if(bh>=Math.max(5,h*.035)&&bh<=h*.65&&bw>=2&&bw<=w*.8&&bw/bh>=.12&&bw/bh<=5&&tail/(bw*bh)>=.14)
      out.push({x:x0,y:y0,w:bw,h:bh,ink:tail});
  }
  return out;
}
export function findPriceRegions(pixels:Uint8Array,w:number,h:number):PriceRegion[]{
  if(w*h!==pixels.length||w<12||h<12)return [];
  const cut=threshold(pixels),regions:PriceRegion[]=[];
  // Contrast alternatives matter on yellow/red promotional labels and backlit displays.
  for(const [t,polarity] of [[cut,1],[Math.max(45,cut-25),1],[Math.min(200,cut+25),1],[cut,-1]] as const){
    const parts=glyphs(pixels,w,h,t,polarity).sort((a,b)=>a.x-b.x);
    const groups:{box:Box;count:number;size:number}[]=[];
    for(const g of parts){
      const group=groups.find(s=>{
        const b=s.box,gap=g.x-right(b),ratio=g.h/s.size;
        return ratio>=.68&&ratio<=1.45&&gap>=-g.w*.5&&gap<=s.size*.30&&Math.abs((g.y+g.h/2)-(b.y+b.h/2))<=s.size*.27;
      });
      if(group){group.box=union(group.box,g);group.count++;group.size=Math.max(group.size,g.h);}
      else groups.push({box:g,count:1,size:g.h});
    }
    for(const g of groups){
      const b=g.box;if(g.size<h*.065||b.w/b.h>5.2||b.w/b.h<.22)continue;
      if(g.count>=2||b.w/b.h>=.55)regions.push({main:b,polarity,size:g.size});
      for(const c of groups){
        const cb=c.box,ratio=c.size/g.size,gap=cb.x-right(b);
        // Superscript or smaller cents must be immediately to the right, not a nearby date/weight.
        if(c===g||ratio<.26||ratio>.78||gap<-.08*g.size||gap>.55*g.size||
           cb.y<b.y-g.size*.4||bottom(cb)>b.y+g.size*.82||cb.w/cb.h<.52||cb.w/cb.h>2.4)continue;
        regions.push({main:b,cents:cb,polarity,size:g.size});
      }
    }
  }
  const unique:PriceRegion[]=[];
  for(const r of regions.sort((a,b)=>b.size-a.size||Number(Boolean(b.cents))-Number(Boolean(a.cents)))){
    if(unique.some(u=>u.polarity===r.polarity&&Boolean(u.cents)===Boolean(r.cents)&&overlap(u.main,r.main)/Math.max(u.main.w*u.main.h,r.main.w*r.main.h)>.78&&(!r.cents||!u.cents||overlap(u.cents,r.cents)/Math.max(u.cents.w*u.cents.h,r.cents.w*r.cents.h)>.72)))continue;
    unique.push(r);
  }
  return unique.slice(0,14);
}
export async function readVisualPrices(regions:PriceRegion[],read:(box:Box,polarity:1|-1,mode:7|13)=>Promise<NumericReading>,active=()=>true):Promise<VisualPrice[]>{
  const found:VisualPrice[]=[];
  const cache=new Map<string,NumericReading>();
  const get=async(b:Box,p:1|-1,m:7|13)=>{
    const key=[b.x,b.y,b.w,b.h,p,m].join(':');let result=cache.get(key);
    if(!result){result=await read(b,p,m);cache.set(key,result);}
    return {text:result.text.trim().replace(/\s/g,'').replace(',','.'),confidence:result.confidence};
  };
  for(const r of regions){
    if(!active())break;
    // Once a large price is found, tiny text is not considered another current-price reading.
    if(found.length&&r.size<Math.max(...found.map(v=>v.size))*.58)break;
    const a=await get(r.main,r.polarity,7);
    let raw=a.text,confidence=a.confidence;
    if(r.cents){
      if(!/^\d{1,5}$/.test(raw)||confidence<35)continue;
      let b=await get(r.cents,r.polarity,13);
      if(!/^\d{2}$/.test(b.text)||b.confidence<35)b=await get(r.cents,r.polarity,7);
      if(!/^\d{2}$/.test(b.text)||b.confidence<35)continue;
      raw+='.'+b.text;confidence=Math.min(confidence,b.confidence);
    }
    if(!/^\d{1,5}\.\d{2}$/.test(raw)||confidence<40)continue;
    const value=Number(raw);
    if(value>=0&&value<100000)found.push({value,size:r.size,confidence,split:Boolean(r.cents)});
  }
  return found.sort((a,b)=>b.size-a.size||b.confidence-a.confidence);
}
/** Auto-fill only when a single strong visual price dominates; alternatives remain editable. */
export function preferredVisualPrice(readings:VisualPrice[]):number|null{
  const ranked=[...readings].sort((a,b)=>b.size-a.size||b.confidence-a.confidence);
  const first=ranked[0];if(!first||first.confidence<55)return null;
  if(ranked.some(r=>r.value!==first.value&&r.size>=first.size*.78&&r.confidence>=50))return null;
  return first.value;
}

/** Re-render only the detected glyph group with normalized contrast and a clean white border. */
export function cropPriceRaster(pixels:Uint8Array,w:number,h:number,b:Box,polarity:1|-1){
  const scale=Math.max(1,Math.min(5,Math.round(180/b.h))),pad=24;
  const width=b.w*scale+pad*2,height=b.h*scale+pad*2;
  const data=new Uint8Array(width*height).fill(255);
  let lo=255,hi=0;
  for(let y=b.y;y<bottom(b);y++)for(let x=b.x;x<right(b);x++){
    const v=pixels[y*w+x];lo=Math.min(lo,v);hi=Math.max(hi,v);
  }
  for(let y=0;y<b.h*scale;y++)for(let x=0;x<b.w*scale;x++){
    const sx=b.x+x/scale,sy=b.y+y/scale,ix=Math.floor(sx),iy=Math.floor(sy);
    const dx=sx-ix,dy=sy-iy,x1=Math.min(w-1,right(b)-1,ix+1),y1=Math.min(h-1,bottom(b)-1,iy+1);
    const v=(pixels[iy*w+ix]*(1-dx)+pixels[iy*w+x1]*dx)*(1-dy)+(pixels[y1*w+ix]*(1-dx)+pixels[y1*w+x1]*dx)*dy;
    const gray=Math.max(0,Math.min(255,(v-lo)*255/Math.max(1,hi-lo)));
    data[(y+pad)*width+x+pad]=Math.round(polarity===1?gray:255-gray);
  }
  return {data,width,height};
}

/** Text lines of the label, independent of whether the product is above or below the price. */
export function findLabelRows(pixels:Uint8Array,w:number,h:number):Box[]{
  const t=threshold(pixels);
  const chars=glyphs(pixels,w,h,t,1).filter(g=>g.h<h*.15&&g.w<g.h*5);
  const groups:{box:Box;size:number;count:number}[]=[];
  for(const g of chars.sort((a,b)=>a.x-b.x)){
    const row=groups.find(s=>g.x-right(s.box)<=s.size*1.3&&g.x>=s.box.x&&
      Math.abs(g.y+g.h/2-(s.box.y+s.box.h/2))<=s.size*.48&&g.h/s.size>=.48&&g.h/s.size<=1.9);
    if(row){row.box=union(row.box,g);row.count++;row.size=Math.max(row.size,g.h);}
    else groups.push({box:g,size:g.h,count:1});
  }
  return groups.filter(g=>g.count>=2&&g.box.w>=g.box.h*1.45&&g.box.h<h*.18)
    .sort((a,b)=>b.box.w-a.box.w).slice(0,10).map(g=>g.box).sort((a,b)=>a.y-b.y);
}
