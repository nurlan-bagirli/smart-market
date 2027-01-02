export type ParsedLine = { raw_name: string; quantity: number; unit_price: number | null; line_total: number | null };

export function parseReceiptLines(text: string): ParsedLine[] {
  const parsed: ParsedLine[] = [];
  for (const source of text.split(/\r?\n/)) {
    const line = source.replace(/\s+/g, " ").trim();
    if (!line || /^[-*_=]{3,}$/.test(line) || /^(məhsulun adı|say|qiymət|cəmi|yekun|\*?ə?dv|toplam vergi|ödəniş növü|nağd|nağdsız|bonus|avans)/i.test(line)) continue;
    const match = line.match(/^(.*?)\s+(?:\((?:ədəd|kq|qram|litr)\)\s*)?(\d{1,7}(?:[.,]\d{1,3})?)\s+(\d+[.,]\d{2})\s+(\d+[.,]\d{2})$/i);
    if (!match) continue;
    const raw_name = match[1].trim();
    const [quantity, unit_price, line_total] = match.slice(2).map(x => Number(x.replace(",", ".")));
    if (raw_name.length < 2 || !Number.isFinite(quantity) || quantity <= 0) continue;
    parsed.push({ raw_name, quantity, unit_price, line_total });
  }
  return parsed;
}
export function monthBounds(month: string) {
  const [year, m] = month.split("-").map(Number);
  const next = new Date(Date.UTC(year, m, 1)).toISOString().slice(0, 10);
  const start = month + "-01";
  // Azerbaijan's UTC+04:00 accounting period; use half-open intervals.
  return { start, next, timestampStart: start + "T00:00:00+04:00", timestampNext: next + "T00:00:00+04:00" };
}
export function csvCell(value: unknown) {
  let text = String(value ?? "");
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
export function validReceiptLine(line: ParsedLine) {
  return line.raw_name.trim().length > 0 && line.raw_name.trim().length <= 200 &&
    Number.isFinite(line.quantity) && line.quantity >= 0.001 && line.quantity < 10000000 &&
    [line.unit_price, line.line_total].every(n => n === null || Number.isFinite(n) && n >= 0 && n < 10000000000);
}

export function bakuDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Baku",year:"numeric",month:"2-digit",day:"2-digit"}).format(date);
}

/** Analyze natural shopping input without changing product names containing numbers. */
export const shoppingUnits = ["ədəd","kq","qram","litr","ml","paket","qab"] as const;
const unitAliases: Record<string, typeof shoppingUnits[number]> = {
  "ədəd":"ədəd","edəd":"ədəd","eded":"ədəd","əd":"ədəd","ad":"ədəd","pcs":"ədəd","pc":"ədəd","piece":"ədəd",
  "kq":"kq","kg":"kq","kilo":"kq","kqram":"kq","kiloqram":"kq","qram":"qram","gr":"qram","g":"qram","q":"qram",
  "litr":"litr","lt":"litr","l":"litr","liter":"litr","litre":"litr","ml":"ml","millilitr":"ml",
  "paket":"paket","pack":"paket","qab":"qab","qutu":"qab"
};
const unitPattern = Object.keys(unitAliases).sort((a,b)=>b.length-a.length).join("|");
const numericPattern = "[+-]?(?:\\d+(?:[.,]\\d+)?|[.,]\\d+)";
const quantityAtEnd = new RegExp("^(.+?)\\s+("+numericPattern+")\\s*("+unitPattern+")\\.?$","iu");
const quantityAtStart = new RegExp("^("+numericPattern+")\\s*("+unitPattern+")\\.?\\s+(.+)$","iu");
export function parseShoppingEntry(input: string) {
  const normalized=input.trim().replace(/\s+/g," ");
  if (!normalized) return {name:"",quantity:1,unit:"ədəd",detected:false,valid:false};
  const end=normalized.match(quantityAtEnd), start=end?null:normalized.match(quantityAtStart);
  if (!end&&!start) return {name:normalized,quantity:1,unit:"ədəd",detected:false,valid:normalized.length<=160};
  const name=(end?end[1]:start![3]).trim();
  const rawQuantity=end?end[2]:start![1];
  const quantity=Number(rawQuantity.replace(",","."));
  const unit=unitAliases[(end?end[3]:start![2]).toLowerCase()];
  const valid=Boolean(name)&&name.length<=160&&Number.isFinite(quantity)&&quantity>=0.001&&quantity<10000000&&((rawQuantity.split(/[.,]/)[1]??"").length<=3);
  return {name,quantity,unit,detected:true,valid};
}

type PriceCandidate = { value:number; label:string };
/** Prices from local labels are suggestions, not authoritative market data. */
export function parsePriceCandidates(text:string):PriceCandidate[] {
  const candidates=new Map<number,PriceCandidate>();
  function add(raw:string,label:string) {
    const value=Number(raw.replace(",","."));
    if(Number.isFinite(value)&&value>=0&&value<10000000000&&Math.abs(value*100-Math.round(value*100))<0.000001&&!candidates.has(value)) candidates.set(value,{value,label});
  }
  const normalized=text.replace(/\u00a0/g," ").replace(/\r/g,"")
    .replace(/([0-9]+)([⁰¹²³⁴⁵⁶⁷⁸⁹]{2})(?![⁰¹²³⁴⁵⁶⁷⁸⁹])/gu,(_m,whole,cents)=>whole+"."+Array.from(cents as string).map(ch=>"⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(ch)).join(""))
    .replace(/(\d{1,7})\s*manat\s+(\d{1,2})\s*q[əe]pik/giu,(_m,whole,cents)=>whole+"."+cents.padStart(2,"0")+" AZN")
    .replace(/(?:^|\n)\s*(\d{1,6})\s*\n\s*([.,]\d{2})\s*(AZN|₼|manat)(?=\s|$)/giu,(_m,whole,cents,mark)=>"\n"+whole+cents+" "+mark);
  const currency=/(?:AZN|₼|MANAT)/iu;
  for(const line of normalized.split("\n")) {
    // A shelf price may be printed as large manat digits and two smaller qəpik digits.
    const joined=line.replace(/(?:^|\s)(\d{1,6})\s+(\d{2})\s*(AZN|₼|manat)/giu,(_all,whole,cents,mark)=>" "+whole+"."+cents+" "+mark);
    for(const match of joined.matchAll(/(?:AZN|₼|manat)\s*(\d{1,7}(?:[.,]\d{1,2})?)(?![\d.,])|(?<![\d.,])(\d{1,7}(?:[.,]\d{1,2})?)(?![\d.,])\s*(?:AZN|₼|manat)/giu)) add(match[1]??match[2],"Valyuta ilə");
    for(const match of joined.matchAll(/(?:^|[^\d.,])(\d{1,7}[.,]\d{2})(?![\d.,])/g)) {
      const suffix=joined.slice((match.index??0)+match[0].length);
      if(/^\s*(?:kg|kq|qram|gr|ml|litr|ədəd|%)/iu.test(suffix))continue;
      add(match[1],currency.test(line)?"Valyuta olan sətir":"Mümkün qiymət");
    }
  }
  return [...candidates.values()].sort((a,b)=>Number(b.label==="Valyuta ilə")-Number(a.label==="Valyuta ilə")).slice(0,12);
}
/** Do not interpret arbitrary barcode digits or URL IDs as prices. */
export function parseQrPrice(code:string):number|null {
  const value=code.trim();
  function explicitPrice(raw:unknown,currency:unknown) {
    if(typeof currency!=="string"||!["AZN","₼","MANAT"].includes(currency.trim().toUpperCase()))return null;
    if(typeof raw!=="number"&&typeof raw!=="string")return null;
    if(!/^\d+(?:[.,]\d{1,2})?$/.test(String(raw).trim()))return null;
    const n=Number(String(raw).trim().replace(",","."));
    return Number.isFinite(n)&&n>=0&&n<10000000000?n:null;
  }
  try {const json=JSON.parse(value);if(json&&typeof json==="object"&&!Array.isArray(json)){const n=explicitPrice(json.unit_price??json.price,json.currency);if(n!==null)return n;}}catch{/* not structured JSON */}
  try {const url=new URL(value);const n=explicitPrice(url.searchParams.get("unit_price")??url.searchParams.get("price"),url.searchParams.get("currency"));if(n!==null)return n;}catch{/* not a URL */}
  const match=value.match(/^(?:qiym[əe]t|price|unit_price)\s*[:=]?\s*(\d+(?:[.,]\d{1,2})?)\s*(AZN|₼|manat)$/iu);
  return match?explicitPrice(match[1],match[2]):null;
}

export type PriceBasis = "unit" | "standard" | "total";
export function standardPriceUnit(unit:string):"kq"|"litr"|null {
  return unit==="qram"?"kq":unit==="ml"?"litr":null;
}
/** Round each line to qəpik before summing; quantity has three decimal places. */
export function shoppingLineTotal(quantity:number,unitPrice:number) {
  return Math.round(Math.round(unitPrice*100)*Math.round(quantity*1000)/1000)/100;
}
/** Preserve physical quantity when a gram/ml product is quoted per kilogram/litre. */
export function shoppingPriceQuote(quantity:number,unit:string,entered:number,basis:PriceBasis) {
  const standard=standardPriceUnit(unit);
  const convert=Boolean(standard)&&(basis==="standard"||basis==="total");
  const nextQuantity=convert?quantity/1000:quantity;
  const nextUnit=convert?standard!:unit;
  const unitPrice=basis==="total"?Math.round(entered/nextQuantity*100)/100:entered;
  const precisionOk=Math.abs(nextQuantity*1000-Math.round(nextQuantity*1000))<0.000001;
  const valid=Number.isFinite(entered)&&entered>=0&&Math.abs(entered*100-Math.round(entered*100))<0.000001&&
    Number.isFinite(nextQuantity)&&nextQuantity>=0.001&&nextQuantity<10000000&&precisionOk&&
    Number.isFinite(unitPrice)&&unitPrice>=0&&unitPrice<10000000000&&Math.abs(unitPrice*100-Math.round(unitPrice*100))<0.000001&&
    (basis!=="standard"||Boolean(standard));
  return {quantity:nextQuantity,unit:nextUnit,unitPrice,total:valid?shoppingLineTotal(nextQuantity,unitPrice):NaN,valid};
}


/** A shelf label is a suggestion. Never turn a barcode number, date, or weight into a name or price. */
export function parseProductLabel(text:string) {
  const lines=text.replace(/\r/g,"").split("\n").map(line=>line.replace(/\s+/g," ").trim()).filter(Boolean);
  const unit=/(?:\/\s*|per\s+)(?:kq|kg|кг)(?!\p{L})|(?:kq|kg|кг)\s*(?:üçün|ucun)/iu.test(text)?"kq":
    /(?:\/\s*|per\s+)(?:litr|litre|liter|lt|l|л)(?!\p{L})|(?:litr|litre|liter)\s*(?:üçün|ucun)/iu.test(text)?"litr":"ədəd";
  // Exclude obvious date, stock-code, and percentage rows before extracting decimal amounts.
  const pricingLines=lines.filter(line=>!/(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2})/.test(line)&&
    !/^(?:barkod|barcode|ean|sku|kod|artikul|артикул|штрихкод|tarix|date|istehsal|son istifadə|valid|expiry)\b/iu.test(line));
  const prices=parsePriceCandidates(pricingLines.join("\n").replace(/(?<![\d.,])\d+(?:[.,]\d+)?\s*(?:kq|kg|qram|gr|g|litr|litre|liter|lt|l|ml|ədəd|pcs|кг|г|л|мл)(?!\p{L})/giu," "));
  const names:string[]=[];
  for(const line of pricingLines){
    let name=line
      .replace(/\b\d{8,18}\b/g," ")
      // Strip currency amounts without altering a pack size (e.g. 1.5 L).
      .replace(/(?:AZN|₼|manat)\s*\d+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?\s*(?:AZN|₼|manat)(?:\s*\/\s*[\p{L}]+)?/giu," ")
      .replace(/\s+/g," ").replace(/^[\s:|*_=–—-]+|[\s:|*_=–—-]+$/g,"").trim();
    if(/^\d{1,7}[.,]\d{2}$/.test(name)||!/\p{L}{2}/u.test(name)||name.length>160)continue;
    if(/^(?:qiym[əe]t|price|цена|endirim|aksiya|kampaniya|discount|sale|köhnə|yeni qiym[əe]t|əvvəlki|qəpik|manat|azn|cəmi|total|ə?dv|bonus|kartla|nağd|diskaunt|məhsulun adı|barkod|barcode|ean|sku|kod|tarix|date|artikul|штрихкод|çəki|miqdar|weight|net weight|made in|istehsal|son istifadə)(?:\b|[\s:])/iu.test(name+" "))continue;
    if(/^(?:\d+(?:[.,]\d+)?\s*)?(?:kq|kg|qram|gr|g|litr|litre|lt|l|ml|ədəd|pcs|кг|г|л|мл)(?:\s*\/\s*\p{L}+)?$/iu.test(name))continue;
    // A line that contains only a pricing unit, not a product, is not a name.
    if(/^(?:1\s*)?(?:kq|kg|litr|lt|l|ədəd)\s+(?:üçün|ucun)$/iu.test(name))continue;
    // On the same line, an unmarked trailing decimal may be the price, not a pack size.
    name=name.replace(/\s+\d{1,7}[.,]\d{2}$/,"").trim();
    if(/\p{L}{2}/u.test(name)&&!names.includes(name))names.push(name);
  }
  const ranked=names.filter(n=>!/^["'\s]*(?:m[əa]hdud\s+sayda|limited stock|\d{1,2}[-–]\d{1,2}\s+\p{L}+|\p{L}{1,4})$/iu.test(n)).sort((a,b)=>{
    const score=(n:string)=>Math.min(40,(n.match(/\p{L}/gu)||[]).length)+Math.min(3,n.split(/\s+/).length)*4;
    return score(b)-score(a);
  });
  return {name:ranked[0]??"",names:ranked.slice(0,6),prices,unit};
}
