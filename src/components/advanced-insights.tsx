"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { monthBounds, csvCell, bakuDate } from "@/lib/market";
import { createClient } from "@/lib/supabase/client";

type Expense = { id: string; amount: number | string; category: string; note: string | null; spent_on: string };
type Receipt = { id: string; total: number | string | null; purchase_date: string | null };

const localDate = bakuDate;

const money = (value: number) => new Intl.NumberFormat("az-AZ", { minimumFractionDigits:2, maximumFractionDigits:2 }).format(value)+" ₼";

export default function AdvancedInsights({ householdId, userId, active=true }: { householdId: string; userId: string; active?:boolean }) {
  const db = useMemo(() => createClient(), []);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [month,setMonth] = useState(()=>localDate(new Date()).slice(0,7));
  const [budget,setBudget] = useState<number|null>(null);
  const [loadError,setLoadError] = useState(false);
  const [loadedMonth,setLoadedMonth] = useState("");
  const [showAll,setShowAll] = useState(false);
  const [editingReceiptId, setEditingReceiptId] = useState<string | null>(null);
  const [editReceiptTotal, setEditReceiptTotal] = useState("");
  const [editReceiptDate, setEditReceiptDate] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("Ərzaq");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(() => localDate(new Date()));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editCategory, setEditCategory] = useState("Ərzaq");
  const [editNote, setEditNote] = useState("");
  const [editDate, setEditDate] = useState("");

  const load = useCallback(async () => {
    const {start,next,timestampStart,timestampNext}=monthBounds(month);
    setLoadError(false);
    const [e, r, b] = await Promise.all([
      db.from("expense_entries").select("id,amount,category,note,spent_on").eq("household_id", householdId).gte("spent_on", start).lt("spent_on",next).order("spent_on", { ascending: false }),
      db.from("receipts").select("id,total,purchase_date").eq("household_id", householdId).gte("purchase_date",timestampStart).lt("purchase_date",timestampNext).order("purchase_date", { ascending: false }),
      db.from("household_budgets").select("amount").eq("household_id",householdId).eq("month_start",start).maybeSingle()
    ]);
    if (e.error || r.error || b.error) {setLoadError(true);setNotice(e.error?.message ?? r.error?.message ?? b.error?.message ?? "Analitika yüklənmədi.");return;}
    setBudget(b.data?Number(b.data.amount):null);
    setExpenses((e.data ?? []) as Expense[]);
    const receiptRows = (r.data ?? []) as Receipt[];
    setReceipts(receiptRows);
    setLoadedMonth(month);

  }, [db, householdId, month]);

  useEffect(() => {
    if(!active)return;
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load,active]);

  const receiptSpend=receipts.reduce((sum,row)=>sum+Number(row.total??0),0);
  const manualSpend = expenses.reduce((sum, row) => sum + Number(row.amount), 0);
  const categoryTotals = expenses.reduce<Record<string, number>>((acc, row) => {
    acc[row.category] = (acc[row.category] ?? 0) + Number(row.amount);
    return acc;
  }, {});

  async function addExpense(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0 || !date) { setNotice("Məbləğ sıfırdan böyük olmalıdır."); return; }
    setBusy(true); setNotice("");
    const { error } = await db.from("expense_entries").insert({
      household_id: householdId, amount: value, category, note: note.trim() || null,
      spent_on: date, created_by: userId
    });
    if (error) setNotice(error.message);
    else { setAmount(""); setNote(""); setNotice("Xərc qeydə alındı."); await load(); }
    setBusy(false);
  }

  function startEdit(row: Expense) {
    setEditingId(row.id);
    setEditAmount(String(row.amount));
    setEditCategory(row.category);
    setEditNote(row.note ?? "");
    setEditDate(row.spent_on);
  }

  async function saveEdit(id: string) {
    const value = Number(editAmount);
    if (!Number.isFinite(value) || value <= 0 || !editDate || !editCategory.trim()) {
      setNotice("Məbləğ, kateqoriya və tarix düzgün daxil edilməlidir.");
      return;
    }
    setBusy(true); setNotice("");
    const { error } = await db.from("expense_entries").update({
      amount: value, category: editCategory, note: editNote.trim() || null, spent_on: editDate
    }).eq("id", id).eq("household_id",householdId).select("id").single();
    if (error) setNotice(error.message);
    else { setEditingId(null); setNotice("Xərc yeniləndi."); await load(); }
    setBusy(false);
  }

  function startReceiptEdit(row: Receipt) {
    setEditingReceiptId(row.id);
    setEditReceiptTotal(String(row.total ?? ""));
    setEditReceiptDate(row.purchase_date ? localDate(new Date(row.purchase_date)) : localDate(new Date()));
  }

  async function saveReceiptEdit(id: string) {
    const value = Number(editReceiptTotal);
    if (!editReceiptTotal.trim() || !Number.isFinite(value) || value < 0 || !editReceiptDate) {
      setNotice("Çekin məbləği və tarixi düzgün daxil edilməlidir.");
      return;
    }
    setBusy(true); setNotice("");
    const { error } = await db.from("receipts").update({
      total: value,
      purchase_date: new Date(editReceiptDate + "T12:00:00+04:00").toISOString()
    }).eq("id", id).eq("household_id", householdId).select("id").single();
    if (error) setNotice(error.message);
    else { setEditingReceiptId(null); setNotice("Çek yeniləndi."); await load(); }
    setBusy(false);
  }

  async function removeReceipt(id: string) {
    setBusy(true); setNotice("");
    // Database foreign key ON DELETE CASCADE makes this one atomic statement.
    const { error } = await db.from("receipts").delete().eq("id",id).eq("household_id",householdId).select("id").single();
    if(error) setNotice(error.message);
    else {setNotice("Çek və məhsul sətirləri silindi.");await load();}
    setBusy(false);
  }

  async function removeExpense(id: string) {
    const { error } = await db.from("expense_entries").delete().eq("id", id).eq("household_id",householdId).select("id").single();
    if (error) setNotice(error.message);
    else { setExpenses(rows => rows.filter(row => row.id !== id)); setNotice("Xərc silindi."); }
  }

  function exportCsv() {
    const rows=[["Növ","Tarix","Kateqoriya","Qeyd","Məbləğ (AZN)"],...receipts.map(r=>["Çek",r.purchase_date?localDate(new Date(r.purchase_date)):"","Çek","",r.total]),...expenses.map(e=>["Əl ilə",e.spent_on,e.category,e.note,e.amount])];
    const blob=new Blob(["\uFEFF"+rows.map(row=>row.map(csvCell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="smart-market-"+month+".csv";a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const totalSpend=receiptSpend+manualSpend;
  return <section className="tools-panel advanced-panel">
    <div className="tools-section-heading"><h2>Pro analitika</h2><p className="small-muted">Aylıq xərc nəzarəti, kateqoriyalar və əl ilə daxil edilən xərclər</p></div>
    <div className="pro-filter"><label>Hesabat ayı <input type="month" value={month} onChange={e=>{if(e.target.value){setMonth(e.target.value);setEditingId(null);setEditingReceiptId(null);}}}/></label><button className="expense-action" disabled={loadError||loadedMonth!==month} onClick={exportCsv}>CSV ixrac et</button></div>
    {loadError && <p role="alert">Məlumat tam yüklənmədi. <button onClick={()=>void load()}>Yenidən yoxla</button></p>}
    <div className="advanced-metrics">
      <div><span>Çeklər üzrə</span><strong>{loadError||loadedMonth!==month?"—":money(receiptSpend)}</strong></div>
      <div><span>Əlavə xərclər</span><strong>{loadError||loadedMonth!==month?"—":money(manualSpend)}</strong></div>
      <div><span>Ümumi xərc</span><strong>{loadError||loadedMonth!==month?"—":money(totalSpend)}</strong></div>
    </div>
    {budget!==null&&!loadError&&<div className="pro-budget"><div><strong>Aylıq büdcə: {money(budget)}</strong><span>{money(budget-totalSpend)} {budget>=totalSpend?"qalır":"artıq xərc"}</span></div><progress max={budget} value={Math.min(budget,totalSpend)}/></div>}
    <h3 className="advanced-subtitle">Xərc əlavə et</h3>
    <form className="household-form advanced-expense-form" onSubmit={addExpense}>
      <input type="number" min="0.01" step="0.01" value={amount} onChange={event => setAmount(event.target.value)} placeholder="Məbləğ (₼)" required />
      <select value={category} onChange={event => setCategory(event.target.value)}>
        <option>Ərzaq</option><option>Məişət</option><option>Nəqliyyat</option><option>Sağlamlıq</option><option>Digər</option>
      </select>
      <input type="date" value={date} onChange={event => setDate(event.target.value)} required />
      <input value={note} onChange={event => setNote(event.target.value)} placeholder="Qeyd (istəyə bağlı)" maxLength={240} />
      <button disabled={busy || !amount}>{busy ? "Saxlanılır…" : "Xərci əlavə et"}</button>
    </form>
    <h3 className="advanced-subtitle">Saxlanmış çeklər</h3>
    {receipts.length ? receipts.slice(0, showAll?receipts.length:12).map(row => <div className="advanced-expense-row" key={row.id}>
      {editingReceiptId === row.id ? <div className="advanced-edit-form">
        <input aria-label="Çekin məbləği" type="number" min="0" step="0.01" value={editReceiptTotal} onChange={event => setEditReceiptTotal(event.target.value)} />
        <input aria-label="Çekin tarixi" type="date" value={editReceiptDate} onChange={event => setEditReceiptDate(event.target.value)} />
        <div><button className="expense-action" disabled={busy} onClick={() => void saveReceiptEdit(row.id)}>Yadda saxla</button><button className="expense-action muted-action" disabled={busy} onClick={() => setEditingReceiptId(null)}>Ləğv et</button></div>
      </div> : <>
        <span><strong>Çek</strong><small>{row.purchase_date ? localDate(new Date(row.purchase_date)) : "Tarix yoxdur"}</small></span>
        <strong>{money(Number(row.total ?? 0))}<button className="advanced-edit" disabled={busy} onClick={() => startReceiptEdit(row)} aria-label="Çeki redaktə et">✎</button><button className="advanced-delete" disabled={busy} onClick={() => { if (window.confirm("Bu çeki və ona aid bütün məhsul sətirlərini silmək istəyirsən?")) void removeReceipt(row.id); }} aria-label="Çeki sil">×</button></strong>
      </>}
    </div>) : <p className="small-muted">Bu ay saxlanmış çek yoxdur.</p>}
    <div className="advanced-columns">
      <div><h3 className="advanced-subtitle">Kateqoriyalar</h3>{Object.keys(categoryTotals).length ? Object.entries(categoryTotals).sort((a,b)=>b[1]-a[1]).map(([key,value])=><div className="advanced-category" key={key}><span>{key}</span><strong>{money(value)}</strong><progress max={manualSpend||1} value={value}/></div>) : <p className="small-muted">Bu ay əl ilə xərc daxil edilməyib.</p>}</div>
      <div><h3 className="advanced-subtitle">Son xərclər</h3>{expenses.length ? expenses.slice(0,showAll?expenses.length:8).map(row=><div className="advanced-expense-row" key={row.id}>{editingId === row.id ? <div className="advanced-edit-form"><input aria-label="Məbləğ" type="number" min="0.01" step="0.01" value={editAmount} onChange={event=>setEditAmount(event.target.value)} /><select aria-label="Kateqoriya" value={editCategory} onChange={event=>setEditCategory(event.target.value)}><option>Ərzaq</option><option>Məişət</option><option>Nəqliyyat</option><option>Sağlamlıq</option><option>Digər</option></select><input aria-label="Tarix" type="date" value={editDate} onChange={event=>setEditDate(event.target.value)} /><input aria-label="Qeyd" value={editNote} onChange={event=>setEditNote(event.target.value)} placeholder="Qeyd" maxLength={240}/><div><button className="expense-action" disabled={busy} onClick={()=>void saveEdit(row.id)}>Yadda saxla</button><button className="expense-action muted-action" onClick={()=>setEditingId(null)}>Ləğv et</button></div></div> : <><span><strong>{row.category}</strong><small>{row.spent_on}{row.note ? " · "+row.note : ""}</small></span><strong>{money(Number(row.amount))}<button className="advanced-edit" onClick={()=>startEdit(row)} aria-label="Xərci redaktə et">✎</button><button className="advanced-delete" onClick={()=>{if(window.confirm("Bu xərci silmək istəyirsən?")) void removeExpense(row.id);}} aria-label="Xərci sil">×</button></strong></>}</div>) : <p className="small-muted">Xərc tarixçəsi boşdur.</p>}</div>
    </div>
    {(receipts.length>12||expenses.length>8)&&<button className="expense-action" onClick={()=>setShowAll(!showAll)}>{showAll?"Daha az göstər":"Hamısını göstər"}</button>}
    {notice && <p role="status" className="tool-notice">{notice}</p>}
    <p className="small-muted">Qeyd: çek xərcləri yalnız saxlanmış çeklərdən, əlavə xərclər isə bu bölməyə əl ilə daxil etdiyin qeydlərdən hesablanır. Eyni xərci hər iki yerdə daxil etmə.</p>
  </section>;
}
