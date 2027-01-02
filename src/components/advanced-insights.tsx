"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Expense = { id: string; amount: number | string; category: string; note: string | null; spent_on: string };
type Receipt = { total: number | string | null; purchase_date: string | null };

const localDate = (d: Date) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
const monthStart = () => { const d = new Date(); return localDate(new Date(d.getFullYear(), d.getMonth(), 1)); };
const money = (value: number) => new Intl.NumberFormat("az-AZ", { style: "currency", currency: "AZN" }).format(value);

export default function AdvancedInsights({ householdId, userId }: { householdId: string; userId: string }) {
  const db = useMemo(() => createClient(), []);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [receiptSpend, setReceiptSpend] = useState(0);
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
    const start = monthStart();
    const [e, r] = await Promise.all([
      db.from("expense_entries").select("id,amount,category,note,spent_on").eq("household_id", householdId).gte("spent_on", start).order("spent_on", { ascending: false }),
      db.from("receipts").select("total,purchase_date").eq("household_id", householdId).gte("purchase_date", start + "T00:00:00")
    ]);
    if (e.error || r.error) setNotice(e.error?.message ?? r.error?.message ?? "Analitika yüklənmədi.");
    setExpenses((e.data ?? []) as Expense[]);
    setReceiptSpend(((r.data ?? []) as Receipt[]).reduce((sum, row) => sum + Number(row.total ?? 0), 0));
  }, [db, householdId]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const manualSpend = expenses.reduce((sum, row) => sum + Number(row.amount), 0);
  const categoryTotals = expenses.reduce<Record<string, number>>((acc, row) => {
    acc[row.category] = (acc[row.category] ?? 0) + Number(row.amount);
    return acc;
  }, {});

  async function addExpense(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) { setNotice("Məbləğ sıfırdan böyük olmalıdır."); return; }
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
    }).eq("id", id);
    if (error) setNotice(error.message);
    else { setEditingId(null); setNotice("Xərc yeniləndi."); await load(); }
    setBusy(false);
  }

  async function removeExpense(id: string) {
    const { error } = await db.from("expense_entries").delete().eq("id", id);
    if (error) setNotice(error.message);
    else { setExpenses(rows => rows.filter(row => row.id !== id)); setNotice("Xərc silindi."); }
  }

  return <section className="tools-panel advanced-panel">
    <div className="tools-section-heading"><h2>Pro analitika</h2><p className="small-muted">Aylıq xərc nəzarəti, kateqoriyalar və əl ilə daxil edilən xərclər</p></div>
    <div className="advanced-metrics">
      <div><span>Çeklər üzrə</span><strong>{money(receiptSpend)}</strong></div>
      <div><span>Əlavə xərclər</span><strong>{money(manualSpend)}</strong></div>
      <div><span>Ümumi xərc</span><strong>{money(receiptSpend + manualSpend)}</strong></div>
    </div>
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
    <div className="advanced-columns">
      <div><h3 className="advanced-subtitle">Kateqoriyalar</h3>{Object.keys(categoryTotals).length ? Object.entries(categoryTotals).sort((a,b)=>b[1]-a[1]).map(([key,value])=><div className="advanced-category" key={key}><span>{key}</span><strong>{money(value)}</strong></div>) : <p className="small-muted">Bu ay əl ilə xərc daxil edilməyib.</p>}</div>
      <div><h3 className="advanced-subtitle">Son xərclər</h3>{expenses.length ? expenses.slice(0,8).map(row=><div className="advanced-expense-row" key={row.id}>{editingId === row.id ? <div className="advanced-edit-form"><input aria-label="Məbləğ" type="number" min="0.01" step="0.01" value={editAmount} onChange={event=>setEditAmount(event.target.value)} /><select aria-label="Kateqoriya" value={editCategory} onChange={event=>setEditCategory(event.target.value)}><option>Ərzaq</option><option>Məişət</option><option>Nəqliyyat</option><option>Sağlamlıq</option><option>Digər</option></select><input aria-label="Tarix" type="date" value={editDate} onChange={event=>setEditDate(event.target.value)} /><input aria-label="Qeyd" value={editNote} onChange={event=>setEditNote(event.target.value)} placeholder="Qeyd" maxLength={240}/><div><button className="expense-action" disabled={busy} onClick={()=>void saveEdit(row.id)}>Yadda saxla</button><button className="expense-action muted-action" onClick={()=>setEditingId(null)}>Ləğv et</button></div></div> : <><span><strong>{row.category}</strong><small>{row.spent_on}{row.note ? " · "+row.note : ""}</small></span><strong>{money(Number(row.amount))}<button className="advanced-edit" onClick={()=>startEdit(row)} aria-label="Xərci redaktə et">✎</button><button className="advanced-delete" onClick={()=>{if(window.confirm("Bu xərci silmək istəyirsən?")) void removeExpense(row.id);}} aria-label="Xərci sil">×</button></strong></>}</div>) : <p className="small-muted">Xərc tarixçəsi boşdur.</p>}</div>
    </div>
    {notice && <p className="tool-notice">{notice}</p>}
    <p className="small-muted">Qeyd: çek xərcləri yalnız saxlanmış çeklərdən, əlavə xərclər isə bu bölməyə əl ilə daxil etdiyin qeydlərdən hesablanır. Eyni xərci hər iki yerdə daxil etmə.</p>
  </section>;
}
