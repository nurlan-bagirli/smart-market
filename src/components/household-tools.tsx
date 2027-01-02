"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { monthBounds, bakuDate } from "@/lib/market";
import { createClient } from "@/lib/supabase/client";

type InventoryRow = { id: string; name: string; quantity: number; unit: string; expiry_date: string | null };
type MealRow = { id: string; plan_date: string; meal_type: string; title: string; notes: string | null };
type AlertRow = { id: string; title: string; body: string | null; due_at: string | null; is_read: boolean };
const today = bakuDate;
const monthStart = () => today().slice(0,7)+"-01";
const expiryLabel = (value: string | null) => { if (!value) return ""; const days = Math.ceil((new Date(value+"T12:00:00").getTime()-new Date(today()+"T12:00:00").getTime())/86400000); return days < 0 ? " · Vaxtı keçib" : days === 0 ? " · Bu gün bitir" : days <= 3 ? " · "+days+" gün qalıb" : ""; };

export default function HouseholdTools({ householdId, userId, active=true }: { householdId: string; userId: string; active?:boolean }) {
  const db = useMemo(() => createClient(), []);
  const [tab,setTab] = useState<"inventory"|"budget"|"meals"|"alerts">("inventory");
  const [inventory,setInventory] = useState<InventoryRow[]>([]);
  const [meals,setMeals] = useState<MealRow[]>([]);
  const [alerts,setAlerts] = useState<AlertRow[]>([]);
  const [budget,setBudget] = useState("");
  const [spent,setSpent] = useState<number|null>(null);
  const [savedBudget,setSavedBudget] = useState<number|null>(null);
  const [name,setName] = useState("");
  const [qty,setQty] = useState("1");
  const [unit,setUnit] = useState("ədəd");
  const [expiry,setExpiry] = useState("");
  const [mealTitle,setMealTitle] = useState("");
  const [mealDate,setMealDate] = useState(today());
  const [mealType,setMealType] = useState("şam");
  const [alertTitle,setAlertTitle] = useState("");
  const [alertBody,setAlertBody] = useState("");
  const [notice,setNotice] = useState("");
  const [busy,setBusy] = useState(false);

  const load = useCallback(async () => {
    const bounds=monthBounds(today().slice(0,7));
    const [i,m,a,b,r,x] = await Promise.all([
      db.from("inventory_items").select("id,name,quantity,unit,expiry_date").eq("household_id",householdId).order("expiry_date",{ascending:true}),
      db.from("meal_plans").select("id,plan_date,meal_type,title,notes").eq("household_id",householdId).gte("plan_date",today()).order("plan_date"),
      db.from("household_alerts").select("id,title,body,due_at,is_read").eq("household_id",householdId).order("created_at",{ascending:false}).limit(30),
      db.from("household_budgets").select("amount").eq("household_id",householdId).eq("month_start",monthStart()).maybeSingle(),
      db.from("receipts").select("total").eq("household_id",householdId).gte("purchase_date",bounds.timestampStart).lt("purchase_date",bounds.timestampNext),
      db.from("expense_entries").select("amount").eq("household_id",householdId).gte("spent_on",bounds.start).lt("spent_on",bounds.next)
    ]);
    if(i.error||m.error||a.error||b.error||r.error||x.error) setNotice(i.error?.message||m.error?.message||a.error?.message||b.error?.message||r.error?.message||x.error?.message||"Məlumat yüklənmədi.");
    setInventory((i.data??[]) as InventoryRow[]); setMeals((m.data??[]) as MealRow[]); setAlerts((a.data??[]) as AlertRow[]);
    setBudget(b.data?.amount ? String(b.data.amount) : "");setSavedBudget(b.data?.amount?Number(b.data.amount):null);
    const receiptRows = (r.data ?? []) as Array<{ total: number | string | null }>;
    const expenseRows = (x.data ?? []) as Array<{ amount: number | string | null }>;
    setSpent(r.error||x.error?null:receiptRows.reduce((sum: number, row) => sum + Number(row.total ?? 0), 0) + expenseRows.reduce((sum: number, row) => sum + Number(row.amount ?? 0), 0));
  },[db,householdId]);

  useEffect(()=>{ if(!active)return; const timer = window.setTimeout(()=>{ void load(); },0); return ()=>window.clearTimeout(timer); },[load,active]);

  async function addInventory(e: React.FormEvent) {
    e.preventDefault(); if(!name.trim() || !qty.trim() || !Number.isFinite(Number(qty)) || Number(qty)<0) {setNotice("Məhsul və miqdarı düzgün daxil et.");return;}
    setBusy(true); const {error}=await db.from("inventory_items").insert({household_id:householdId,name:name.trim(),quantity:Number(qty),unit,expiry_date:expiry||null,updated_by:userId});
    setNotice(error?.message??"Məhsul inventara əlavə edildi."); if(!error){setName("");setQty("1");setExpiry("");await load();} setBusy(false);
  }
  async function removeInventory(id:string) { const {error}=await db.from("inventory_items").delete().eq("id",id); setNotice(error?.message??"İnventardan silindi."); if(!error) setInventory(rows=>rows.filter(x=>x.id!==id)); }
  async function saveBudget(e:React.FormEvent) {
    e.preventDefault(); const amount=Number(budget); if(!Number.isFinite(amount)||amount<=0)return;
    setBusy(true); const {error}=await db.from("household_budgets").upsert({household_id:householdId,month_start:monthStart(),amount,created_by:userId},{onConflict:"household_id,month_start"});
    setNotice(error?.message??"Aylıq büdcə saxlanıldı."); if(!error)setSavedBudget(amount); setBusy(false);
  }
  async function addMeal(e:React.FormEvent) {
    e.preventDefault(); if(!mealTitle.trim())return; setBusy(true);
    const {error}=await db.from("meal_plans").insert({household_id:householdId,plan_date:mealDate,meal_type:mealType,title:mealTitle.trim(),created_by:userId});
    setNotice(error?.message??"Yemək planına əlavə edildi."); if(!error){setMealTitle("");await load();} setBusy(false);
  }
  async function removeMeal(id:string) { const {error}=await db.from("meal_plans").delete().eq("id",id); setNotice(error?.message??"Plan silindi."); if(!error)setMeals(rows=>rows.filter(x=>x.id!==id)); }
  async function addAlert(e:React.FormEvent) {
    e.preventDefault(); if(!alertTitle.trim())return; setBusy(true);
    const {error}=await db.from("household_alerts").insert({household_id:householdId,title:alertTitle.trim(),body:alertBody.trim()||null,alert_type:"general",created_by:userId});
    setNotice(error?.message??"Bildiriş qeydə alındı."); if(!error){setAlertTitle("");setAlertBody("");await load();} setBusy(false);
  }
  async function markRead(row:AlertRow) { const {error}=await db.from("household_alerts").update({is_read:!row.is_read}).eq("id",row.id); if(error)setNotice(error.message); else setAlerts(rows=>rows.map(x=>x.id===row.id?{...x,is_read:!x.is_read}:x)); }

  return <section className="tools-panel household-tools">
    <div className="tools-section-heading"><h2>Ailə idarəetməsi</h2><p className="small-muted">İnventar, aylıq büdcə, yemək planı və xatırlatmalar</p></div>
    <div className="tools-tabs wrap-tabs">
      <button className={tab==="inventory"?"tool-tab active":"tool-tab"} onClick={()=>setTab("inventory")}>İnventar</button>
      <button className={tab==="budget"?"tool-tab active":"tool-tab"} onClick={()=>setTab("budget")}>Büdcə</button>
      <button className={tab==="meals"?"tool-tab active":"tool-tab"} onClick={()=>setTab("meals")}>Yemək planı</button>
      <button className={tab==="alerts"?"tool-tab active":"tool-tab"} onClick={()=>setTab("alerts")}>Bildirişlər</button>
    </div>
    {tab==="inventory"&&<><form className="household-form" onSubmit={addInventory}><input value={name} onChange={e=>setName(e.target.value)} placeholder="Məhsul adı" maxLength={160}/><input type="number" min="0" step="0.1" value={qty} onChange={e=>setQty(e.target.value)} aria-label="Miqdar"/><select value={unit} onChange={e=>setUnit(e.target.value)}><option>ədəd</option><option>kq</option><option>qram</option><option>litr</option><option>paket</option></select><input type="date" value={expiry} onChange={e=>setExpiry(e.target.value)} aria-label="Son istifadə tarixi"/><button disabled={busy||!name.trim()}>İnventara əlavə et</button></form><div className="household-records">{inventory.length?inventory.map(row=><div className="household-record" key={row.id}><span><strong>{row.name}</strong><small>{row.quantity} {row.unit}{row.expiry_date?" · Son tarix: "+row.expiry_date+expiryLabel(row.expiry_date):""}</small></span><button onClick={()=>{if(window.confirm("Bu məhsulu inventardan silmək istəyirsən?"))void removeInventory(row.id);}}>Sil</button></div>):<p className="small-muted">İnventar hələ boşdur.</p>}</div></>}
    {tab==="budget"&&<><form className="household-form" onSubmit={saveBudget}><label>Aylıq büdcə (₼)<input type="number" min="0.01" step="0.01" value={budget} onChange={e=>setBudget(e.target.value)} placeholder="Məsələn, 600"/></label><button disabled={busy||!budget}>Büdcəni saxla</button></form><div className="budget-summary"><div><span>Bu ay ümumi xərclənib (çek + əl ilə)</span><strong>{spent===null?"—":spent.toFixed(2)+" ₼"}</strong></div><div><span>Büdcədən qalan</span><strong>{savedBudget!==null&&spent!==null?(savedBudget-spent).toFixed(2)+" ₼":savedBudget===null?"Büdcə təyin edilməyib":"—"}</strong></div></div><p className="small-muted">Ümumi xərc saxlanmış çeklər və “Pro analitika” bölməsində əl ilə daxil etdiyin xərclərin cəmidir. Eyni alış-verişi hər iki yerdə qeyd etmə.</p></>}
    {tab==="meals"&&<><form className="household-form" onSubmit={addMeal}><input type="date" value={mealDate} onChange={e=>setMealDate(e.target.value)}/><select value={mealType} onChange={e=>setMealType(e.target.value)}><option value="səhər">Səhər</option><option value="nahar">Nahar</option><option value="şam">Şam</option><option value="qəlyanaltı">Qəlyanaltı</option></select><input value={mealTitle} onChange={e=>setMealTitle(e.target.value)} placeholder="Yeməyin adı" maxLength={160}/><button disabled={busy||!mealTitle.trim()}>Plana əlavə et</button></form><div className="household-records">{meals.length?meals.map(row=><div className="household-record" key={row.id}><span><strong>{row.title}</strong><small>{row.plan_date} · {row.meal_type}</small></span><button onClick={()=>{if(window.confirm("Bu planı silmək istəyirsən?"))void removeMeal(row.id);}}>Sil</button></div>):<p className="small-muted">Qarşıdakı günlər üçün yemək planı yoxdur.</p>}</div></>}
    {tab==="alerts"&&<><form className="household-form" onSubmit={addAlert}><input value={alertTitle} onChange={e=>setAlertTitle(e.target.value)} placeholder="Xatırlatma başlığı" maxLength={160}/><input value={alertBody} onChange={e=>setAlertBody(e.target.value)} placeholder="Qeyd (istəyə bağlı)"/><button disabled={busy||!alertTitle.trim()}>Xatırlatma yarat</button></form><div className="household-records">{alerts.length?alerts.map(row=><div className={row.is_read?"household-record read":"household-record"} key={row.id}><span><strong>{row.title}</strong><small>{row.body||"Əlavə qeyd yoxdur"}</small></span><button onClick={()=>void markRead(row)}>{row.is_read?"Oxunmayıb":"Oxundu"}</button></div>):<p className="small-muted">Hələ xatırlatma yoxdur.</p>}</div><p className="small-muted">Bu mərhələdə xatırlatmalar tətbiq daxilində saxlanılır; push bildirişləri və avtomatik son-istifadə xəbərdarlıqları ayrıca inteqrasiya tələb edir.</p></>}
    {notice&&<p className="tool-notice">{notice}</p>}
  </section>;
}
