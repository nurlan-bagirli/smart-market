"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import Link from "next/link";
import { Check, LogOut, Plus, Search, ShoppingBasket, Sparkles, Trash2, X, ChartNoAxesColumnIncreasing, Tags, UsersRound, Share2, Camera, ScanBarcode, ImagePlus } from "lucide-react";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { bakuDate, parseShoppingEntry, shoppingUnits, shoppingLineTotal } from "@/lib/market";
import ItemPriceCapture from "@/components/item-price-capture";
import ProductAddCapture from "@/components/product-add-capture";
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
  const [showDetails,setShowDetails] = useState(false);
  const [manualQuantity,setManualQuantity] = useState(false);
  const [literalName, setLiteralName] = useState(false);
  const parsedDraft = literalName ? {name:draft.trim(),valid:draft.trim().length>0&&draft.trim().length<=160,detected:false} : parseShoppingEntry(draft);
  function changeDraft(value:string) {
    if(literalName){setDraft(value);if(!value.trim()){setLiteralName(false);setManualQuantity(false);setQuantity("1");setUnit("ədəd");setItemPrice("");}return;}
    const parsed=parseShoppingEntry(value);
    const before=parseShoppingEntry(draft);
    if(parsed.detected) {
      setQuantity(String(parsed.quantity));
      setUnit(parsed.unit);
      setManualQuantity(false);
    } else if(before.detected || !manualQuantity) {
      setQuantity("1");setUnit("ədəd");setManualQuantity(false);
    }
    setDraft(value);
  }
  const [filter, setFilter] = useState<"all" | "active" | "done">("all");
  const [search, setSearch] = useState("");
  const [addCapture, setAddCapture] = useState<{file:File|null}|null>(null);
  const addCamera = useRef<HTMLInputElement>(null);
  const addGallery = useRef<HTMLInputElement>(null);
  const [section, setSection] = useState<"shopping" | "prices" | "household" | "insights">("shopping");
  const [visited,setVisited]=useState<Set<string>>(()=>new Set(["shopping"]));
  function selectSection(id: typeof section) {setSection(id);setVisited(prev=>new Set([...prev,id]));}
  const [syncStatus, setSyncStatus] = useState("Bağlanır");
  const [editItem, setEditItem] = useState<ShoppingItem | null>(null);
  const [captureItem,setCaptureItem]=useState<ShoppingItem|null>(null);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [isOwner,setIsOwner]=useState(false);
  const [workspaceError, setWorkspaceError] = useState(false);
  const authUserRef = useRef<string | null>(null);
  const requestId = useRef(0);

  const loadWorkspace = useCallback(async (userId: string) => {
    if (!supabase) return;
    const request = ++requestId.current;
    setBusy(true); setWorkspaceError(false);
    const { data: membership, error: memberError } = await supabase.from("household_members").select("household_id, role, households(id, name)").eq("user_id", userId).order("created_at");
    if (request !== requestId.current) return;
    if (memberError) { setNotice(memberError.message); setWorkspaceError(true); setBusy(false); return; }
    const homes = ((membership ?? []) as {households: Household|null}[]).map(row => row.households).filter((row):row is Household => Boolean(row));
    setHouseholds(homes);
    const preferred = window.localStorage.getItem("sm-household-" + userId);
    const home = homes.find(row => row.id === preferred) ?? homes[0] ?? null;
    if (!home) { setHousehold(null); setList(null); setItems([]); setBusy(false); return; }
    setHousehold(home);
    setIsOwner(((membership??[]) as {household_id:string;role:string}[]).some(row=>row.household_id===home.id&&row.role==="owner"));
    window.localStorage.setItem("sm-household-" + userId, home.id);
    const now = new Date();
    const today = bakuDate(now);
    const { data: allLists, error: listError } = await supabase.from("shopping_lists").select("id, household_id, title, list_date, is_active").eq("household_id", home.id).order("list_date", { ascending: false });
    if (request !== requestId.current) return;
    if (listError) { setNotice(listError.message); setBusy(false); return; }
    let currentList = ((allLists ?? []) as ShoppingList[]).find((row) => row.list_date === today) ?? null;
    if (!currentList) {
      const label = now.toLocaleDateString("az-AZ", { timeZone:"Asia/Baku", day: "2-digit", month: "2-digit", year: "numeric" });
      const { data, error } = await supabase.from("shopping_lists").insert({ household_id: home.id, title: "Alış-veriş · " + label, list_date: today, created_by: userId }).select("id, household_id, title, list_date, is_active").single();
      if (error?.code === "23505") {
        const { data: raced } = await supabase.from("shopping_lists").select("id, household_id, title, list_date, is_active").eq("household_id", home.id).eq("list_date", today).maybeSingle();
        if (!raced) { setNotice(error.message); setBusy(false); return; }
        currentList = raced as ShoppingList;
      } else if (error) { setNotice(error.message); setBusy(false); return; }
      else currentList = data as ShoppingList;
    }
    if (currentList.title === "Alış-veriş siyahısı") {
      const label = now.toLocaleDateString("az-AZ", { timeZone:"Asia/Baku", day: "2-digit", month: "2-digit", year: "numeric" });
      const { data: renamed } = await supabase.from("shopping_lists").update({ title: "Alış-veriş · " + label }).eq("id", currentList.id).select("id, household_id, title, list_date, is_active").single();
      if (renamed) currentList = renamed as ShoppingList;
    }
    if (request !== requestId.current) return;
    setListHistory([currentList, ...((allLists ?? []) as ShoppingList[]).filter((row) => row.id !== currentList?.id)]);
    setList(currentList);
    const { data: rows, error: itemError } = await supabase.from("shopping_list_items").select("id, name, quantity, unit, unit_price, is_purchased, created_at").eq("list_id", currentList.id).order("created_at", { ascending: false });
    if (request !== requestId.current) return;
    if (itemError) setNotice(itemError.message);
    else setItems((rows ?? []) as ShoppingItem[]);
    setBusy(false);
  }, [supabase]);

  const handleSignedInUser = useCallback(async (signedInUser: User) => {
    if (!supabase) return;
    const inviteToken = new URLSearchParams(window.location.search).get("invite");
    if (inviteToken && !processedInvite.current) {
      processedInvite.current = true;
      const { data, error } = await supabase.rpc("accept_household_invite", { p_token: inviteToken });
      if (!error && data) window.localStorage.setItem("sm-household-" + signedInUser.id, String(data));
      window.history.replaceState({}, "", window.location.pathname);
      if (error) setNotice("Dəvət qəbul edilmədi: " + error.message);
      else setNotice("Ailə dəvəti qəbul edildi. Ortaq siyahıya xoş gəldin!");
    }
    await loadWorkspace(signedInUser.id);
  }, [supabase, loadWorkspace]);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    let timer: number | undefined;
    const applyUser = (authUser: { id: string; email?: string | null } | null) => {
      if (!alive) return;
      const u = authUser ? { id: authUser.id, email: authUser.email ?? undefined } : null;
      if (u && u.id === authUserRef.current) return;
      authUserRef.current = u?.id ?? null;
      setUser(u);
      if (u) {
        setLoading(true);
        window.clearTimeout(timer);
        timer = window.setTimeout(() => void handleSignedInUser(u).finally(() => { if (alive) setLoading(false); }), 0);
      } else {
        ++requestId.current;
        setLoading(false); setBusy(false); setHousehold(null); setList(null); setItems([]); setListHistory([]); setInviteLink(""); setHouseholds([]); setVisited(new Set(["shopping"])); setSection("shopping");
        processedInvite.current = false;
      }
    };
    supabase.auth.getUser().then(({ data }: {data:{user:{id:string;email?:string|null}|null}}) => applyUser(data.user));
    const { data: listener } = supabase.auth.onAuthStateChange((_event: AuthChangeEvent, session: Session | null) => applyUser(session?.user ?? null));
    return () => { alive = false; window.clearTimeout(timer); listener.subscription.unsubscribe(); authUserRef.current = null; };
  }, [supabase, handleSignedInUser]);

  useEffect(() => {
    if (!supabase || !list?.id) return;
    const id = list.id;
    let alive = true;
    const refresh = async () => {
      const { data, error } = await supabase.from("shopping_list_items").select("id, name, quantity, unit, unit_price, is_purchased, created_at").eq("list_id", id).order("created_at", { ascending: false });
      if (alive && !error) setItems((data ?? []) as ShoppingItem[]);
    };
    const channel = supabase.channel("shopping-list-" + id).on("postgres_changes", { event: "*", schema: "smart_market", table: "shopping_list_items", filter: "list_id=eq." + id }, () => void refresh()).subscribe((status:string) => {
      if (alive) setSyncStatus(status === "SUBSCRIBED" ? "Canlı" : "Yenilənir");
    });
    const poll = window.setInterval(() => void refresh(), 20000);
    window.addEventListener("focus", refresh);
    return () => { alive = false; window.clearInterval(poll); window.removeEventListener("focus", refresh); void supabase.removeChannel(channel); };
  }, [supabase, list?.id]);

  async function renameList() {
    if (!supabase || !list || !isTodayList || !listTitleDraft.trim()) return;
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
    if (!window.confirm(isCurrent ? "Bugünkü siyahıdakı bütün məhsulları silmək istəyirsən? Siyahının adı saxlanılacaq." : "Bu siyahını və bütün məhsullarını silmək istəyirsən?")) return;
    setBusy(true); setNotice("");
    // Both operations are single statements. A historical list cascades to its items.
    const result = isCurrent
      ? await supabase.from("shopping_list_items").delete().eq("list_id", selected.id).eq("household_id", household.id).select("id")
      : await supabase.from("shopping_lists").delete().eq("id", selected.id).eq("household_id", household.id).select("id").single();
    if (result.error) setNotice(result.error.message);
    else if (isCurrent) { setItems([]); setNotice("Bugünkü siyahı təmizləndi."); }
    else {
      setListHistory(rows => rows.filter(row => row.id !== selected.id));
      setNotice("Tarixi siyahı silindi.");
      if(list?.id===selected.id) await loadWorkspace(user.id);
    }
    setBusy(false);
  }

  async function openList(selected: ShoppingList) {
    if (!supabase || selected.id === list?.id) return;
    setBusy(true);
    const { data, error } = await supabase.from("shopping_list_items").select("id, name, quantity, unit, unit_price, is_purchased, created_at").eq("list_id", selected.id).order("created_at", { ascending: false });
    if (error) setNotice(error.message);
    else { setList(selected); setEditingListTitle(false); setEditItem(null); setCaptureItem(null); setItems((data ?? []) as ShoppingItem[]); setFilter("all"); setSearch(""); }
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
    const parsed = parsedDraft;
    const amount = Number(quantity.trim().replace(",","."));
    if (!parsed.name || parsed.name.length > 160 || (!manualQuantity && !parsed.valid) || !Number.isFinite(amount) || amount < 0.001 || amount >= 10000000 || ((quantity.trim().split(/[.,]/)[1]??"").length > 3)) { setNotice("Məhsul adını və miqdarı yoxla (ən çox 3 onluq rəqəm)."); return; }
    const price = itemPrice.trim() === "" ? null : Number(itemPrice.trim().replace(",", "."));
    if (price !== null && (!Number.isFinite(price) || price < 0 || price >= 10000000000 || Math.abs(price*100-Math.round(price*100))>0.000001)) { setNotice("Vahid qiyməti düzgün daxil et (ən çox iki onluq rəqəm)."); return; }
    setBusy(true);
    const { data, error } = await supabase.from("shopping_list_items").insert({ household_id: household.id, list_id: list.id, name: parsed.name, quantity: amount, unit, unit_price: price, created_by: user.id }).select("id,name,quantity,unit,unit_price,is_purchased,created_at").single();
    if (error) setNotice(error.message); else { setItems(rows => [data as ShoppingItem, ...rows.filter(row => row.id !== data.id)]); setDraft(""); setLiteralName(false); setQuantity("1"); setUnit("ədəd"); setItemPrice(""); setManualQuantity(false); setShowDetails(false); setNotice(""); }
    setBusy(false);
  }

  function applyCapturedProduct(product: {name:string;price:string;unit:string}) {
    setDraft(product.name);setLiteralName(true);setQuantity("1");setUnit(product.unit);setItemPrice(product.price);setManualQuantity(true);setShowDetails(true);setAddCapture(null);
    setNotice("Oxunan məlumatlar formaya yazıldı. Miqdarı və qiyməti yoxla, sonra məhsulu əlavə et.");
  }

  async function updateItemPrice(item: ShoppingItem, value: string, nextQuantity=Number(item.quantity), nextUnit=item.unit):Promise<boolean> {
    if (!supabase || !list || !isTodayList) return false;
    const nextPrice = value.trim() === "" ? null : Number(value.trim().replace(",","."));
    if (nextPrice !== null && (!Number.isFinite(nextPrice) || nextPrice < 0 || nextPrice>=10000000000 || Math.abs(nextPrice*100-Math.round(nextPrice*100))>0.000001)) { setNotice("Qiyməti düzgün daxil et (maksimum iki onluq rəqəm)."); return false; }
    if (!Number.isFinite(nextQuantity)||nextQuantity<0.001||nextQuantity>=10000000||Math.abs(nextQuantity*1000-Math.round(nextQuantity*1000))>0.000001) {setNotice("Miqdar düzgün deyil.");return false;}
    const quantityChanged=nextQuantity!==Number(item.quantity)||nextUnit!==item.unit;
    if (nextPrice === item.unit_price&&!quantityChanged) return true;
    const { error } = await supabase.from("shopping_list_items").update({ unit_price: nextPrice, ...(quantityChanged?{quantity:nextQuantity,unit:nextUnit}:{}), updated_at:new Date().toISOString() }).eq("id",item.id).eq("list_id",list.id).eq("household_id",household!.id).eq("quantity",item.quantity).eq("unit",item.unit).select("id").single();
    if (error) {setNotice(error.message);return false;}
    setItems(rows=>rows.map(row=>row.id===item.id?{...row,unit_price:nextPrice,...(quantityChanged?{quantity:nextQuantity,unit:nextUnit}:{})}:row));return true;
  }

  async function toggleItem(item: ShoppingItem) {
    if (!supabase || !list || !isTodayList) return;
    const { error } = await supabase.from("shopping_list_items").update({ is_purchased: !item.is_purchased, updated_at: new Date().toISOString() }).eq("id", item.id).eq("list_id",list!.id).select("id").single();
    if (error) setNotice(error.message); else setItems((rows) => rows.map((row) => row.id === item.id ? { ...row, is_purchased: !row.is_purchased } : row));
  }

  async function removeItem(id: string) {
    if (!supabase || !list || !isTodayList) return;
    const { error } = await supabase.from("shopping_list_items").delete().eq("id", id).eq("list_id",list!.id).select("id").single();
    if (error) setNotice(error.message); else setItems((rows) => rows.filter((row) => row.id !== id));
  }

  async function createInvite() {
    if (!supabase || !household) return;
    setBusy(true); setNotice("");
    const inviteResult: { data: unknown; error: { message: string } | null } = await supabase.rpc("create_household_invite", { p_household_id: household.id });
    const { data, error } = inviteResult;
    if (error) setNotice(error.message);
    else {
      const link = window.location.origin + window.location.pathname + "?invite=" + encodeURIComponent(String(data));
      setInviteLink(link);
      try { await navigator.clipboard.writeText(link); setNotice("Dəvət linki yaradıldı və kopyalandı. Yalnız bir dəfə istifadə oluna bilər; 7 gün ərzində göndər."); }
      catch { setNotice("Dəvət linki yaradıldı. Linki kopyalayıb ailə üzvünə göndər."); }
    }
    setBusy(false);
  }

  async function copyList() {
    const text=[list?.title??"Alış-veriş",...items.map(item=>(item.is_purchased?"✓ ":"☐ ")+item.name+" — "+item.quantity+" "+item.unit)].join("\n");
    try {await navigator.clipboard.writeText(text);setNotice("Siyahı kopyalandı.");}catch{setNotice("Kopyalama mümkün olmadı. Brauzer icazəsini yoxla.");}
  }

  async function signOut() { if (supabase) { const { error } = await supabase.auth.signOut(); if (error) setNotice(error.message); } }

  async function saveItemEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !editItem || !isTodayList || !editItem.name.trim() || !Number.isFinite(editItem.quantity) || editItem.quantity <= 0) return;
    setBusy(true);
    const { error } = await supabase.from("shopping_list_items").update({name:editItem.name.trim(),quantity:editItem.quantity,unit:editItem.unit,updated_at:new Date().toISOString()}).eq("id",editItem.id).eq("list_id",list!.id).select("id").single();
    if (error) setNotice(error.message); else { setItems(rows=>rows.map(row=>row.id===editItem.id?{...row,name:editItem.name.trim(),quantity:editItem.quantity,unit:editItem.unit}:row)); setEditItem(null); }
    setBusy(false);
  }

  const activeCount = items.filter((item) => !item.is_purchased).length;
  const doneCount = items.length - activeCount;
  const pricedItems = items.filter(item => item.unit_price !== null);
  const estimatedTotal = pricedItems.reduce((sum, item) => sum + shoppingLineTotal(Number(item.quantity),Number(item.unit_price ?? 0)), 0);
  const currentDate = new Date();
  const todayKey = bakuDate(currentDate);
  const isTodayList = list?.list_date === todayKey;
  const visibleItems = items.filter((item) => {
    const matches = filter === "all" || (filter === "active" && !item.is_purchased) || (filter === "done" && item.is_purchased);
    return matches && item.name.toLocaleLowerCase("az").includes(search.toLocaleLowerCase("az"));
  });

  if (!configured) return <main className="setup-screen"><section className="setup-card"><div className="brand-mark"><ShoppingBasket size={27} /></div><p className="eyebrow">SMART MARKET · PRO</p><h1>Əvvəlcə bağlantını quraq.</h1><p className="muted">Supabase layihəsinin URL və publishable key məlumatlarını <code>.env.local</code> faylına əlavə et.</p><pre>NEXT_PUBLIC_SUPABASE_URL=...{"\n"}NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...</pre><p className="small-muted">Sonra <code>supabase/schema.sql</code> skriptini Supabase SQL Editor-də icra et.</p></section></main>;

  if (loading) return <main className="loading-screen"><div className="spinner" />Smart Market açılır...</main>;

  if (!user) return <main className="auth-screen"><section className="auth-card"><div className="brand-mark"><ShoppingBasket size={28} /></div><p className="eyebrow">AİLƏNİZİN AĞILLI MARKETİ</p><h1>Alış-veriş daha<br /><span>nizamlı olsun.</span></h1><p className="muted">Ortaq siyahı. Birlikdə idarəetmə. Qiymətlərə nəzarət.</p><form onSubmit={signIn} className="auth-form"><label htmlFor="email">E-poçt ünvanı</label><input id="email" type="email" autoComplete="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required /><button className="primary-button" disabled={busy}>{busy ? "Göndərilir..." : "Giriş linki göndər"} <span>→</span></button></form>{notice && <p className="notice">{notice}</p>}<p className="small-muted">Şifrə yadda saxlamağa ehtiyac yoxdur — e-poçt linki ilə daxil ol.</p></section><div className="auth-footer">Sadə alış-verişdən ağıllı qərarlara.</div></main>;

  if (workspaceError) return <main className="setup-screen"><section className="setup-card"><h1>Bağlantı xətası</h1><p role="alert">{notice}</p><button className="primary-button" onClick={() => void loadWorkspace(user.id)}>Yenidən yoxla</button><button className="text-button" onClick={signOut}>Hesabdan çıx</button></section></main>;

  if (!household) return <main className="setup-screen"><section className="setup-card"><div className="brand-mark"><ShoppingBasket size={27} /></div><p className="eyebrow">İLK ADDIM</p><h1>Ailən üçün məkan yarat.</h1><p className="muted">Bu məkan ortaq alış-veriş siyahınızın əsasını təşkil edəcək.</p><form onSubmit={createHousehold} className="auth-form"><label htmlFor="household">Ailə adı</label><input id="household" value={householdName} onChange={(e) => setHouseholdName(e.target.value)} maxLength={80} required /><button className="primary-button" disabled={busy}>{busy ? "Yaradılır..." : "Ailə məkanı yarat"} <span>→</span></button></form>{notice && <p className="notice">{notice}</p>}<button className="text-button" onClick={signOut}>Hesabdan çıx</button></section></main>;

  return <main className="app-shell">
    <header className="topbar"><Link className="brand" href="/"><span className="brand-mark small"><ShoppingBasket size={20} /></span><span>smart<span className="brand-light">market</span></span></Link><div className="topbar-right"><select aria-label="Ailə məkanı" className="household-pill" value={household.id} onChange={e=>{window.localStorage.setItem("sm-household-"+user.id,e.target.value); setInviteLink(""); setItems([]); setList(null); selectSection("shopping"); setVisited(new Set(["shopping"])); setLoading(true); void loadWorkspace(user.id).finally(()=>setLoading(false));}}>{households.map(h=><option value={h.id} key={h.id}>{h.name}</option>)}</select>{isOwner&&<button className="invite-button" aria-label="Ailə üzvü dəvət et" onClick={() => void createInvite()} disabled={busy}>+ Dəvət et</button>}<button className="icon-button" onClick={signOut} title="Hesabdan çıx" aria-label="Hesabdan çıx"><LogOut size={18} /></button></div></header>
    <nav className="pro-navigation" aria-label="Əsas bölmələr">{([["shopping","Alış-veriş",ShoppingBasket],["prices","Qiymət və çek",Tags],["household","Ailə",UsersRound],["insights","Analitika",ChartNoAxesColumnIncreasing]] as const).map(([id,label,Icon])=><button key={id} aria-current={section===id?"page":undefined} onClick={()=>selectSection(id)} className={section===id?"active":""}><Icon size={19} aria-hidden="true"/>{label}</button>)}</nav>
    {section!=="shopping" && notice && <p className="notice" role="status">{notice}<button onClick={()=>setNotice("")}>Bağla</button></p>}
    {section==="shopping" && <><section className="welcome"><div><h1>Alış-veriş</h1><p className="muted">{list?.list_date??bakuDate()}</p></div></section>
    <section className="shopping-overview"><div><strong>{activeCount}</strong><span>alınacaq</span></div><div><strong>{doneCount}/{items.length}</strong><span>alınıb</span></div><div><strong>{estimatedTotal.toFixed(2)} ₼</strong><span>qiyməti məlum olanlar</span></div><progress max={items.length||1} value={doneCount} aria-label="Alış-verişin tamamlanması"/></section>
    <section className="list-panel"><div className="panel-heading"><div><div className="title-row">{editingListTitle ? <form className="list-rename-form" onSubmit={event => { event.preventDefault(); void renameList(); }}><input aria-label="Siyahının adı" value={listTitleDraft} onChange={event => setListTitleDraft(event.target.value)} maxLength={100} autoFocus /><button type="submit" disabled={!listTitleDraft.trim()}>Yadda saxla</button><button type="button" onClick={() => setEditingListTitle(false)}>Ləğv et</button></form> : <><h2>{list?.title ?? "Alış-veriş siyahısı"}</h2><button className="list-action-button" disabled={!isTodayList || busy} onClick={() => { setListTitleDraft(list?.title ?? ""); setEditingListTitle(true); }} aria-label="Siyahının adını dəyiş">Adı dəyiş</button><button className="list-action-button danger" disabled={busy || !list} onClick={() => list && void deleteList(list)} aria-label="Siyahını sil">{isTodayList?"Təmizlə":"Sil"}</button></>}<span className="live-badge"><span /> {syncStatus}</span></div></div><button className="help-button" aria-label="Siyahını kopyala" title="Siyahını kopyala" onClick={()=>void copyList()}><Share2 size={18}/></button></div>
      <div className="list-date-row"><label>Tarixçə <select aria-label="Alış-veriş tarixçəsi" value={list?.id ?? ""} onChange={(e) => { const selected = listHistory.find((row) => row.id === e.target.value); if (selected) void openList(selected); }}>{listHistory.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}</select></label></div>
      {!isTodayList && <p className="history-readonly">Tarixi siyahıya baxırsan. Dəyişiklik etmək üçün bugünkü siyahını seç.</p>}
      <form className="smart-add-form" onSubmit={addItem}>
        <div className="smart-add-main">
          <div className="product-add-sources" role="group" aria-label="Məhsulu şəkildən oxu">
            <button type="button" className="scan-button" disabled={!isTodayList||busy} onClick={()=>setAddCapture({file:null})} title="Barkod skan et" aria-label="Barkod skan et"><ScanBarcode size={21}/></button>
            <button type="button" className="scan-button" disabled={!isTodayList||busy} onClick={()=>addCamera.current?.click()} title="Qiymət etiketini çək" aria-label="Qiymət etiketini çək"><Camera size={21}/></button>
            <button type="button" className="scan-button" disabled={!isTodayList||busy} onClick={()=>addGallery.current?.click()} title="Qalereyadan şəkil seç" aria-label="Qalereyadan şəkil seç"><ImagePlus size={21}/></button>
          </div>
          <input type="file" ref={addCamera} accept="image/*" capture="environment" hidden onChange={e=>{const file=e.target.files?.[0];if(file)setAddCapture({file});e.currentTarget.value="";}}/>
          <input type="file" ref={addGallery} accept="image/*" hidden onChange={e=>{const file=e.target.files?.[0];if(file)setAddCapture({file});e.currentTarget.value="";}}/>
          <div className="add-input-wrap"><input aria-label="Məhsulun adı, miqdarı və vahidi" placeholder="Məhsulun adı" value={draft} onChange={e=>changeDraft(e.target.value)} maxLength={literalName?160:200} autoComplete="off" /></div>
          <button className="add-button" aria-label="Məhsul əlavə et" disabled={busy || !draft.trim() || !isTodayList}><Plus size={20}/><span>Əlavə et</span></button>
        </div>
        <div className="smart-add-summary"><span aria-live="polite">{draft.trim() ? <><strong>{parsedDraft.name}</strong> · {quantity.replace(".",",")} {unit}{itemPrice.trim()&&" · "+itemPrice+" ₼"}</> : "Adı yaz, miqdar və vahidi özü tanısın."}</span><button type="button" className="smart-details-toggle" aria-expanded={showDetails} onClick={()=>setShowDetails(v=>!v)}>{showDetails?"Bağla":"Miqdar / qiymət"}</button></div>
        {showDetails&&<div className="smart-add-details">
          <label>Miqdar<input aria-label="Miqdar" inputMode="decimal" value={quantity} onChange={e=>{setQuantity(e.target.value);setManualQuantity(true)}} /></label>
          <label>Vahid<select aria-label="Ölçü vahidi" value={unit} onChange={e=>{setUnit(e.target.value);setManualQuantity(true)}}>{Array.from(new Set([...shoppingUnits,unit])).map(u=><option key={u}>{u}</option>)}</select></label>
          <label>Qiymət (₼)<input aria-label="Vahid qiyməti (AZN)" type="number" min="0" step="0.01" inputMode="decimal" value={itemPrice} onChange={e=>setItemPrice(e.target.value)} placeholder="İstəyə bağlı"/></label>
        </div>}
      </form>
      <div className="list-toolbar"><div className="filter-tabs"><button className={filter === "all" ? "filter-tab active" : "filter-tab"} onClick={() => setFilter("all")}>Hamısı <span>{items.length}</span></button><button className={filter === "active" ? "filter-tab active" : "filter-tab"} onClick={() => setFilter("active")}>Alınacaq <span>{activeCount}</span></button><button className={filter === "done" ? "filter-tab active" : "filter-tab"} onClick={() => setFilter("done")}>Alınıb <span>{doneCount}</span></button></div><label className="search-box"><Search size={16} /><input aria-label="Siyahıda axtar" placeholder="Axtar..." value={search} onChange={(e) => setSearch(e.target.value)} /><X size={14} className={search ? "clear-search visible" : "clear-search"} onClick={() => setSearch("")} /></label></div>
      <div className="items-list">{busy && items.length === 0 ? <div className="empty-state">Siyahı yüklənir...</div> : visibleItems.length === 0 ? <div className="empty-state"><div className="empty-icon"><ShoppingBasket size={25} /></div><strong>{search ? "Uyğun məhsul tapılmadı" : filter === "done" ? "Hələ alınmış məhsul yoxdur" : "Siyahı hələ boşdur"}</strong><p>{search ? "Axtarış sözünü dəyiş." : "İlk məhsulu yuxarıdakı xanadan əlavə et."}</p></div> : visibleItems.map((item) => <div className={item.is_purchased ? "item-row purchased" : "item-row"} key={item.id}><button className="check-button" disabled={!isTodayList || busy} onClick={() => void toggleItem(item)} aria-label={item.is_purchased ? "Alınmayıb kimi işarələ" : "Alınıb kimi işarələ"}>{item.is_purchased && <Check size={15} strokeWidth={3} />}</button><div className="item-main"><span className="item-name">{item.name}</span></div><span className="item-quantity">{item.quantity} <small>{item.unit}</small></span><div className="item-price-cell"><div className="item-price-input-wrap"><input aria-label={item.name + " vahid qiyməti"} type="number" min="0" step="0.01" inputMode="decimal" placeholder="₼" defaultValue={item.unit_price ?? ""} key={item.id + "-" + String(item.unit_price)} disabled={!isTodayList || busy} onBlur={(e) => void updateItemPrice(item, e.target.value)} /><button className="item-camera-button" disabled={!isTodayList||busy} title="Qiyməti skan et" aria-label={item.name+" qiymətini skan et"} onClick={()=>setCaptureItem(item)}><Camera size={18}/></button></div><small>{item.unit_price === null ? "qiymət yoxdur" : shoppingLineTotal(Number(item.quantity),Number(item.unit_price)).toFixed(2) + " ₼"}</small></div><button className="list-action-button" disabled={!isTodayList || busy} onClick={()=>setEditItem(item)} aria-label={item.name+" redaktə et"}>✎</button><button className="delete-button" disabled={!isTodayList || busy} onClick={() => void removeItem(item.id)} aria-label={item.name + " məhsulunu sil"}><Trash2 size={17} /></button></div>)}</div>
      {notice && <div className="notice inline-notice"><Sparkles size={16} /><span>{notice}</span><button onClick={() => setNotice("")} aria-label="Bildirişi bağla"><X size={15} /></button></div>}
      {inviteLink && <div className="invite-link-row"><span>Dəvət linki</span><input readOnly value={inviteLink} onFocus={(e) => e.currentTarget.select()} /><button onClick={() => void navigator.clipboard.writeText(inviteLink)}>Kopyala</button></div>}
      <p className="small-muted price-coverage">{pricedItems.length}/{items.length} məhsulun qiyməti məlumdur. Qiymətsiz məhsullar cəmə daxil deyil.</p>
      </section>
    {editItem && <div className="scanner-backdrop"><form className="scanner-card tool-form" onSubmit={saveItemEdit}><h2>Məhsulu redaktə et</h2><input aria-label="Məhsul adı" required maxLength={160} value={editItem.name} onChange={e=>setEditItem({...editItem,name:e.target.value})}/><input aria-label="Miqdar" type="number" min=".001" step=".001" required value={editItem.quantity} onChange={e=>setEditItem({...editItem,quantity:Number(e.target.value)})}/><select aria-label="Ölçü vahidi" value={editItem.unit} onChange={e=>setEditItem({...editItem,unit:e.target.value})}>{Array.from(new Set([...shoppingUnits,editItem.unit])).map(unit=><option key={unit}>{unit}</option>)}</select><button disabled={busy}>Yadda saxla</button><button type="button" onClick={()=>setEditItem(null)}>Ləğv et</button></form></div>}
    </>}
    {visited.has("prices") && <div hidden={section!=="prices"}><PriceReceiptTools key={household.id} householdId={household.id} userId={user.id} onReceiptSaved={()=>{}} /></div>}
    {visited.has("household") && <div hidden={section!=="household"}><HouseholdTools key={household.id} householdId={household.id} userId={user.id} active={section==="household"}/></div>}
    {visited.has("insights") && <div hidden={section!=="insights"}><AdvancedInsights key={household.id} householdId={household.id} userId={user.id} active={section==="insights"}/></div>}
    {captureItem&&isTodayList&&<ItemPriceCapture item={captureItem} householdId={household.id} onSave={(price,quantity,unit)=>updateItemPrice(captureItem,String(price),quantity,unit)} onClose={()=>setCaptureItem(null)}/>}
    {addCapture&&section==="shopping"&&isTodayList&&<ProductAddCapture key={household.id} householdId={household.id} initialFile={addCapture.file} onApply={applyCapturedProduct} onClose={()=>setAddCapture(null)}/>}
    <footer className="app-footer"><span>SMART MARKET · PRO</span></footer>
  </main>;
}
