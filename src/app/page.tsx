"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import Link from "next/link";
import { Check, CircleHelp, LogOut, Plus, Search, ShoppingBasket, Sparkles, Trash2, X } from "lucide-react";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import BarcodeScanner from "@/components/barcode-scanner";
import PriceReceiptTools from "@/components/price-receipt-tools";
import HouseholdTools from "@/components/household-tools";
import AdvancedInsights from "@/components/advanced-insights";

type User = { id: string; email?: string };
type Household = { id: string; name: string };
type ShoppingList = { id: string; household_id: string; title: string; list_date: string; is_active: boolean };
type ShoppingItem = { id: string; name: string; quantity: number; unit: string; unit_price: number | null; is_purchased: boolean; created_at: string };

const configured = isSupabaseConfigured();

export default function Home() {
  const supabase = useMemo(() => configured ? createClient() : null, []);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const processedInvite = useRef(false);
  const [household, setHousehold] = useState<Household | null>(null);
  const [householdName, setHouseholdName] = useState("Bizim ailə");
  const [list, setList] = useState<ShoppingList | null>(null);
  const [listHistory, setListHistory] = useState<ShoppingList[]>([]);
  const [editingListTitle, setEditingListTitle] = useState(false);
  const [listTitleDraft, setListTitleDraft] = useState("");
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [draft, setDraft] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [itemPrice, setItemPrice] = useState("");
  const [unit, setUnit] = useState("ədəd");
  const [filter, setFilter] = useState<"all" | "active" | "done">("all");
  const [search, setSearch] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);

  const loadWorkspace = useCallback(async (userId: string) => {
    if (!supabase) return;
    setBusy(true);
    const { data: membership, error: memberError } = await supabase.from("household_members").select("household_id, households(id, name)").eq("user_id", userId).limit(1).maybeSingle();
    if (memberError) { setNotice(memberError.message); setBusy(false); return; }
    const home = membership?.households as unknown as Household | null;
    if (!home) { setHousehold(null); setList(null); setItems([]); setBusy(false); return; }
    setHousehold(home);
    const now = new Date();
    const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
    const { data: allLists, error: listError } = await supabase.from("shopping_lists").select("id, household_id, title, list_date, is_active").eq("household_id", home.id).order("list_date", { ascending: false });
    if (listError) { setNotice(listError.message); setBusy(false); return; }
    let currentList = ((allLists ?? []) as ShoppingList[]).find((row) => row.list_date === today) ?? null;
    if (!currentList) {
      await supabase.from("shopping_lists").update({ is_active: false }).eq("household_id", home.id).eq("is_active", true);
      const label = now.toLocaleDateString("az-AZ", { day: "2-digit", month: "2-digit", year: "numeric" });
      const { data, error } = await supabase.from("shopping_lists").insert({ household_id: home.id, title: "Alış-veriş · " + label, list_date: today, created_by: userId }).select("id, household_id, title, list_date, is_active").single();
      if (error?.code === "23505") {
        const { data: raced } = await supabase.from("shopping_lists").select("id, household_id, title, list_date, is_active").eq("household_id", home.id).eq("list_date", today).maybeSingle();
        if (!raced) { setNotice(error.message); setBusy(false); return; }
        currentList = raced as ShoppingList;
      } else if (error) { setNotice(error.message); setBusy(false); return; }
      else currentList = data as ShoppingList;
    }
    if (currentList.title === "Alış-veriş siyahısı") {
      const label = now.toLocaleDateString("az-AZ", { day: "2-digit", month: "2-digit", year: "numeric" });
      const { data: renamed } = await supabase.from("shopping_lists").update({ title: "Alış-veriş · " + label }).eq("id", currentList.id).select("id, household_id, title, list_date, is_active").single();
      if (renamed) currentList = renamed as ShoppingList;
    }
    setListHistory([currentList, ...((allLists ?? []) as ShoppingList[]).filter((row) => row.id !== currentList?.id)]);
    setList(currentList);
    const { data: rows, error: itemError } = await supabase.from("shopping_list_items").select("id, name, quantity, unit, unit_price, is_purchased, created_at").eq("list_id", currentList.id).order("created_at", { ascending: false });
    if (itemError) setNotice(itemError.message);
    else setItems((rows ?? []) as ShoppingItem[]);
    setBusy(false);
  }, [supabase]);

  const handleSignedInUser = useCallback(async (signedInUser: User) => {
    if (!supabase) return;
    const inviteToken = new URLSearchParams(window.location.search).get("invite");
    if (inviteToken && !processedInvite.current) {
      processedInvite.current = true;
      const { error } = await supabase.rpc("accept_household_invite", { p_token: inviteToken });
      window.history.replaceState({}, "", window.location.pathname);
      if (error) setNotice("Dəvət qəbul edilmədi: " + error.message);
      else setNotice("Ailə dəvəti qəbul edildi. Ortaq siyahıya xoş gəldin!");
    }
    await loadWorkspace(signedInUser.id);
  }, [supabase, loadWorkspace]);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    supabase.auth.getUser().then((result: { data: { user: { id: string; email?: string | null } | null } }) => {
      if (!alive) return;
      const authUser = result.data.user;
      const u = authUser ? { id: authUser.id, email: authUser.email ?? undefined } : null;
      setUser(u);
      if (u) void handleSignedInUser(u).finally(() => { if (alive) setLoading(false); });
      else setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event: AuthChangeEvent, session: Session | null) => {
      const u = session?.user ? { id: session.user.id, email: session.user.email ?? undefined } : null;
      setUser(u);
      if (u) { setLoading(true); window.setTimeout(() => void handleSignedInUser(u).finally(() => setLoading(false)), 0); }
      else { setLoading(false); setHousehold(null); setList(null); setItems([]); }
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, [supabase, loadWorkspace, handleSignedInUser]);

  useEffect(() => {
    if (!supabase || !list?.id) return;
    const channel = supabase.channel("shopping-list-" + list.id).on("postgres_changes", { event: "*", schema: "smart_market", table: "shopping_list_items", filter: "list_id=eq." + list.id }, () => {
      void supabase.from("shopping_list_items").select("id, name, quantity, unit, unit_price, is_purchased, created_at").eq("list_id", list.id).order("created_at", { ascending: false })
        .then((result: { data: ShoppingItem[] | null }) => setItems((result.data ?? []) as ShoppingItem[]));
    }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [supabase, list?.id]);

  async function renameList() {
    if (!supabase || !list || !listTitleDraft.trim()) return;
    const title = listTitleDraft.trim().slice(0, 100);
    const { data, error } = await supabase.from("shopping_lists").update({ title }).eq("id", list.id).select("id, household_id, title, list_date, is_active").single();
    if (error) setNotice(error.message);
    else {
      const renamed = data as ShoppingList;
      setList(renamed);
      setListHistory(rows => rows.map(row => row.id === renamed.id ? renamed : row));
      setEditingListTitle(false);
      setNotice("Siyahının adı yeniləndi.");
    }
  }

  async function deleteList(selected: ShoppingList) {
    if (!supabase || !household || !user) return;
    const isCurrent = selected.id === list?.id;
    if (!window.confirm(isCurrent ? "Bugünkü siyahını və içindəki məhsulları silmək istəyirsən? Boş yeni siyahı yaradılacaq." : "Bu siyahını və bütün məhsullarını silmək istəyirsən?")) return;
    setBusy(true); setNotice("");
    const { error: itemDeleteError } = await supabase.from("shopping_list_items").delete().eq("list_id", selected.id);
    if (itemDeleteError) { setNotice(itemDeleteError.message); setBusy(false); return; }
    const { error: listDeleteError } = await supabase.from("shopping_lists").delete().eq("id", selected.id);
    if (listDeleteError) { setNotice(listDeleteError.message); setBusy(false); return; }
    const remaining = listHistory.filter(row => row.id !== selected.id);
    setListHistory(remaining);
    if (isCurrent) {
      const { data: replacement, error: createError } = await supabase.from("shopping_lists").insert({
        household_id: household.id, title: "Alış-veriş · " + new Date().toLocaleDateString("az-AZ"),
        list_date: selected.list_date, created_by: user.id, is_active: true
      }).select("id, household_id, title, list_date, is_active").single();
      if (createError) { setList(null); setItems([]); setNotice("Siyahı silindi, yeni boş siyahı yaradılmadı: " + createError.message); }
      else {
        const fresh = replacement as ShoppingList;
        setList(fresh); setItems([]); setListHistory(rows => [fresh, ...rows]); setNotice("Siyahı silindi və boş siyahı yaradıldı.");
      }
    } else setNotice("Tarixi siyahı silindi.");
    setBusy(false);
  }

  async function openList(selected: ShoppingList) {
    if (!supabase || selected.id === list?.id) return;
    setBusy(true);
    const { data, error } = await supabase.from("shopping_list_items").select("id, name, quantity, unit, unit_price, is_purchased, created_at").eq("list_id", selected.id).order("created_at", { ascending: false });
    if (error) setNotice(error.message);
    else { setList(selected); setItems((data ?? []) as ShoppingItem[]); setFilter("all"); setSearch(""); }
    setBusy(false);
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !email.trim()) return;
    setBusy(true); setNotice("");
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: window.location.origin + window.location.pathname + window.location.search } });
    setNotice(error ? error.message : "Giriş linki e-poçtuna göndərildi. Məktubdakı linkə toxun.");
    setBusy(false);
  }

  async function createHousehold(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !user || !householdName.trim()) return;
    setBusy(true); setNotice("");
    const { error } = await supabase.rpc("create_household", { p_name: householdName.trim() });
    if (error) setNotice(error.message); else await loadWorkspace(user.id);
    setBusy(false);
  }

  async function addItem(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !user || !household || !list || !draft.trim()) return;
    if (!isTodayList) { setNotice("Tarixi siyahı yalnız baxış üçündür. Bugünkü siyahını seç."); return; }
    const amount = Number(quantity);
    if (!Number.isFinite(amount) || amount <= 0) { setNotice("Miqdar sıfırdan böyük olmalıdır."); return; }
    setBusy(true);
    const { error } = await supabase.from("shopping_list_items").insert({ household_id: household.id, list_id: list.id, name: draft.trim(), quantity: amount, unit, unit_price: itemPrice.trim() === "" ? null : Number(itemPrice), created_by: user.id });
    if (error) setNotice(error.message); else { setDraft(""); setQuantity("1"); setItemPrice(""); setNotice(""); }
    setBusy(false);
  }

  function handleBarcode(barcode: string) {
    setDraft(barcode);
    setNotice("Barkod oxundu: " + barcode + ". Məhsulun adını daxil edib siyahıya əlavə edə bilərsən.");
    setScannerOpen(false);
  }

  async function updateItemPrice(item: ShoppingItem, value: string) {
    if (!supabase) return;
    const nextPrice = value.trim() === "" ? null : Number(value);
    if (nextPrice !== null && (!Number.isFinite(nextPrice) || nextPrice < 0)) { setNotice("Qiymət 0 və ya daha böyük olmalıdır."); return; }
    if (nextPrice === item.unit_price) return;
    const { error } = await supabase.from("shopping_list_items").update({ unit_price: nextPrice, updated_at: new Date().toISOString() }).eq("id", item.id);
    if (error) setNotice(error.message);
    else setItems(rows => rows.map(row => row.id === item.id ? { ...row, unit_price: nextPrice } : row));
  }

  async function toggleItem(item: ShoppingItem) {
    if (!supabase) return;
    const { error } = await supabase.from("shopping_list_items").update({ is_purchased: !item.is_purchased, updated_at: new Date().toISOString() }).eq("id", item.id);
    if (error) setNotice(error.message); else setItems((rows) => rows.map((row) => row.id === item.id ? { ...row, is_purchased: !row.is_purchased } : row));
  }

  async function removeItem(id: string) {
    if (!supabase) return;
    const { error } = await supabase.from("shopping_list_items").delete().eq("id", id);
    if (error) setNotice(error.message); else setItems((rows) => rows.filter((row) => row.id !== id));
  }

  async function createInvite() {
    if (!supabase || !household) return;
    setBusy(true); setNotice("");
    const inviteResult: { data: unknown; error: { message: string } | null } = await supabase.rpc("create_household_invite", { p_household_id: household.id });
    const { data, error } = inviteResult;
    if (error) setNotice(error.message);
    else {
      const link = window.location.origin + "/?invite=" + encodeURIComponent(String(data));
      setInviteLink(link);
      try { await navigator.clipboard.writeText(link); setNotice("Dəvət linki yaradıldı və kopyalandı. Yalnız bir dəfə istifadə oluna bilər; 7 gün ərzində göndər."); }
      catch { setNotice("Dəvət linki yaradıldı. Linki kopyalayıb ailə üzvünə göndər."); }
    }
    setBusy(false);
  }

  async function signOut() { if (supabase) await supabase.auth.signOut(); setUser(null); }

  const activeCount = items.filter((item) => !item.is_purchased).length;
  const doneCount = items.length - activeCount;
  const pricedItems = items.filter(item => item.unit_price !== null);
  const estimatedTotal = pricedItems.reduce((sum, item) => sum + (item.unit_price ?? 0) * item.quantity, 0);
  const currentDate = new Date();
  const todayKey = [currentDate.getFullYear(), String(currentDate.getMonth() + 1).padStart(2, "0"), String(currentDate.getDate()).padStart(2, "0")].join("-");
  const isTodayList = list?.list_date === todayKey;
  const visibleItems = items.filter((item) => {
    const matches = filter === "all" || (filter === "active" && !item.is_purchased) || (filter === "done" && item.is_purchased);
    return matches && item.name.toLocaleLowerCase("az").includes(search.toLocaleLowerCase("az"));
  });

  if (!configured) return <main className="setup-screen"><section className="setup-card"><div className="brand-mark"><ShoppingBasket size={27} /></div><p className="eyebrow">SMART MARKET · MVP</p><h1>Əvvəlcə bağlantını quraq.</h1><p className="muted">Supabase layihəsinin URL və publishable key məlumatlarını <code>.env.local</code> faylına əlavə et.</p><pre>NEXT_PUBLIC_SUPABASE_URL=...{"\n"}NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...</pre><p className="small-muted">Sonra <code>supabase/schema.sql</code> skriptini Supabase SQL Editor-də icra et.</p></section></main>;

  if (loading) return <main className="loading-screen"><div className="spinner" />Smart Market açılır...</main>;

  if (!user) return <main className="auth-screen"><section className="auth-card"><div className="brand-mark"><ShoppingBasket size={28} /></div><p className="eyebrow">AİLƏNİZİN AĞILLI MARKETİ</p><h1>Alış-veriş daha<br /><span>nizamlı olsun.</span></h1><p className="muted">Ortaq siyahı. Birlikdə idarəetmə. Qiymətlərə nəzarət.</p><form onSubmit={signIn} className="auth-form"><label htmlFor="email">E-poçt ünvanı</label><input id="email" type="email" autoComplete="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required /><button className="primary-button" disabled={busy}>{busy ? "Göndərilir..." : "Giriş linki göndər"} <span>→</span></button></form>{notice && <p className="notice">{notice}</p>}<p className="small-muted">Şifrə yadda saxlamağa ehtiyac yoxdur — e-poçt linki ilə daxil ol.</p></section><div className="auth-footer">Sadə alış-verişdən ağıllı qərarlara.</div></main>;

  if (!household) return <main className="setup-screen"><section className="setup-card"><div className="brand-mark"><ShoppingBasket size={27} /></div><p className="eyebrow">İLK ADDIM</p><h1>Ailən üçün məkan yarat.</h1><p className="muted">Bu məkan ortaq alış-veriş siyahınızın əsasını təşkil edəcək.</p><form onSubmit={createHousehold} className="auth-form"><label htmlFor="household">Ailə adı</label><input id="household" value={householdName} onChange={(e) => setHouseholdName(e.target.value)} maxLength={80} required /><button className="primary-button" disabled={busy}>{busy ? "Yaradılır..." : "Ailə məkanı yarat"} <span>→</span></button></form>{notice && <p className="notice">{notice}</p>}<button className="text-button" onClick={signOut}>Hesabdan çıx</button></section></main>;

  return <main className="app-shell">
    <header className="topbar"><Link className="brand" href="/"><span className="brand-mark small"><ShoppingBasket size={20} /></span><span>smart<span className="brand-light">market</span></span></Link><div className="topbar-right"><span className="household-pill"><span className="online-dot" />{household.name}</span><button className="invite-button" onClick={() => void createInvite()} disabled={busy}>+ Ailə üzvü dəvət et</button><button className="icon-button" onClick={signOut} title="Hesabdan çıx" aria-label="Hesabdan çıx"><LogOut size={18} /></button></div></header>
    <section className="welcome"><div><p className="eyebrow">ORTAQ ALIŞ-VERİŞ SİYAHISI</p><h1>Salam! <span>Bu gün nə lazımdır?</span></h1><p className="muted">Siyahını ailənizlə birlikdə yeniləyin.</p></div><div className="welcome-icon"><ShoppingBasket size={34} /></div></section>
    <section className="stats-grid"><div className="stat-card"><span className="stat-label">Alınacaq</span><strong>{activeCount}</strong><span className="stat-foot">məhsul</span></div><div className="stat-card"><span className="stat-label">Alınıb</span><strong>{doneCount}</strong><span className="stat-foot">məhsul</span></div><div className="stat-card accent-stat"><span className="stat-label">Ümumi</span><strong>{items.length}</strong><span className="stat-foot">siyahıda</span></div></section>
    <section className="list-panel"><div className="panel-heading"><div><div className="title-row">{editingListTitle ? <form className="list-rename-form" onSubmit={event => { event.preventDefault(); void renameList(); }}><input aria-label="Siyahının adı" value={listTitleDraft} onChange={event => setListTitleDraft(event.target.value)} maxLength={100} autoFocus /><button type="submit" disabled={!listTitleDraft.trim()}>Yadda saxla</button><button type="button" onClick={() => setEditingListTitle(false)}>Ləğv et</button></form> : <><h2>{list?.title ?? "Alış-veriş siyahısı"}</h2><button className="list-action-button" disabled={!isTodayList || busy} onClick={() => { setListTitleDraft(list?.title ?? ""); setEditingListTitle(true); }} aria-label="Siyahının adını dəyiş">Adı dəyiş</button><button className="list-action-button danger" disabled={busy} onClick={() => list && void deleteList(list)} aria-label="Siyahını sil">Siyahını sil</button></>}<span className="live-badge"><span /> canlı</span></div><p className="muted small-muted">Dəyişikliklər ailə üzvlərinə real vaxtda ötürülür.</p></div><button className="help-button" title="MVP haqqında" onClick={() => setNotice("İlkin versiyada ortaq siyahı və canlı sinxronizasiya var. Barkod, çek OCR və qiymət analitikası növbəti mərhələlərdə əlavə ediləcək.")}><CircleHelp size={19} /></button></div>
      <div className="list-date-row"><label>Alış-veriş tarixçəsi ({listHistory.length}) <select value={list?.id ?? ""} onChange={(e) => { const selected = listHistory.find((row) => row.id === e.target.value); if (selected) void openList(selected); }}>{listHistory.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}</select></label><span>{list?.list_date ?? ""}</span></div>
      {!isTodayList && <p className="history-readonly">Tarixi siyahıya baxırsan. Dəyişiklik etmək üçün bugünkü siyahını seç.</p>}
      <form className="add-form" onSubmit={addItem}><button type="button" className="scan-button" disabled={!isTodayList} onClick={() => setScannerOpen(true)} title="Barkod skan et">▦</button><div className="add-input-wrap"><Plus size={19} /><input aria-label="Məhsulun adı" placeholder="Məsələn, süd, pomidor, yumurta..." value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={160} /></div><input className="quantity-input" aria-label="Miqdar" type="number" min="0.001" step="0.001" value={quantity} onChange={(e) => setQuantity(e.target.value)} /><select className="unit-select" aria-label="Ölçü vahidi" value={unit} onChange={(e) => setUnit(e.target.value)}><option>ədəd</option><option>kq</option><option>qram</option><option>litr</option><option>paket</option><option>qab</option></select><input className="item-price-input" aria-label="Vahid qiyməti (AZN)" type="number" min="0" step="0.01" inputMode="decimal" placeholder="₼" value={itemPrice} onChange={(e) => setItemPrice(e.target.value)} /><button className="add-button" disabled={busy || !draft.trim() || !isTodayList}><Plus size={20} /><span>Əlavə et</span></button></form>
      <div className="list-toolbar"><div className="filter-tabs"><button className={filter === "all" ? "filter-tab active" : "filter-tab"} onClick={() => setFilter("all")}>Hamısı <span>{items.length}</span></button><button className={filter === "active" ? "filter-tab active" : "filter-tab"} onClick={() => setFilter("active")}>Alınacaq <span>{activeCount}</span></button><button className={filter === "done" ? "filter-tab active" : "filter-tab"} onClick={() => setFilter("done")}>Alınıb <span>{doneCount}</span></button></div><label className="search-box"><Search size={16} /><input aria-label="Siyahıda axtar" placeholder="Axtar..." value={search} onChange={(e) => setSearch(e.target.value)} /><X size={14} className={search ? "clear-search visible" : "clear-search"} onClick={() => setSearch("")} /></label></div>
      <div className="items-list">{busy && items.length === 0 ? <div className="empty-state">Siyahı yüklənir...</div> : visibleItems.length === 0 ? <div className="empty-state"><div className="empty-icon"><ShoppingBasket size={25} /></div><strong>{search ? "Uyğun məhsul tapılmadı" : filter === "done" ? "Hələ alınmış məhsul yoxdur" : "Siyahı hələ boşdur"}</strong><p>{search ? "Axtarış sözünü dəyiş." : "İlk məhsulu yuxarıdakı xanadan əlavə et."}</p></div> : visibleItems.map((item) => <div className={item.is_purchased ? "item-row purchased" : "item-row"} key={item.id}><button className="check-button" onClick={() => void toggleItem(item)} aria-label={item.is_purchased ? "Alınmayıb kimi işarələ" : "Alınıb kimi işarələ"}>{item.is_purchased && <Check size={15} strokeWidth={3} />}</button><div className="item-main"><span className="item-name">{item.name}</span></div><span className="item-quantity">{item.quantity} <small>{item.unit}</small></span><div className="item-price-cell"><input aria-label={item.name + " vahid qiyməti"} type="number" min="0" step="0.01" inputMode="decimal" placeholder="₼" defaultValue={item.unit_price ?? ""} key={item.id + "-" + String(item.unit_price)} onBlur={(e) => void updateItemPrice(item, e.target.value)} /><small>{item.unit_price === null ? "qiymət yoxdur" : (item.unit_price * item.quantity).toFixed(2) + " ₼"}</small></div><button className="delete-button" onClick={() => void removeItem(item.id)} aria-label={item.name + " məhsulunu sil"}><Trash2 size={17} /></button></div>)}</div>
      {notice && <div className="notice inline-notice"><Sparkles size={16} /><span>{notice}</span><button onClick={() => setNotice("")} aria-label="Bildirişi bağla"><X size={15} /></button></div>}
      {inviteLink && <div className="invite-link-row"><span>Dəvət linki</span><input readOnly value={inviteLink} onFocus={(e) => e.currentTarget.select()} /><button onClick={() => void navigator.clipboard.writeText(inviteLink)}>Kopyala</button></div>}
      <div className="shopping-total"><div><span>Siyahının cəmi</span><strong>{estimatedTotal.toFixed(2)} ₼</strong></div><small>{pricedItems.length}/{items.length} məhsulun qiyməti daxil edilib. Qiyməti olmayan məhsullar cəmə daxil deyil.</small></div>
      <div className="list-footer"><span><span className="online-dot" /> Sinxronizasiya aktivdir</span><span>{user.email}</span></div></section>
    <PriceReceiptTools householdId={household.id} userId={user.id} onReceiptSaved={() => { if (list) void loadWorkspace(user.id); }} />
    <HouseholdTools householdId={household.id} userId={user.id} />
    <AdvancedInsights householdId={household.id} userId={user.id} />
    {scannerOpen && <BarcodeScanner onDetected={handleBarcode} onClose={() => setScannerOpen(false)} />}
    <footer className="app-footer"><div><Sparkles size={15} /><span>Kiçik addımlar, ağıllı alış-veriş.</span></div><span>SMART MARKET · 0.1.0</span></footer>
  </main>;
}
