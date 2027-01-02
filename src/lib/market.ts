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
