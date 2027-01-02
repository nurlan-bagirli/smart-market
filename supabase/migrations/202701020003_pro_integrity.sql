-- Additive, idempotent reconciliation of schema features already used by the UI.
-- No existing rows are deleted. Apply before deploying the new frontend.
begin;
create schema if not exists smart_market;
alter table smart_market.shopping_lists add column if not exists list_date date;
update smart_market.shopping_lists set list_date = (created_at at time zone 'Asia/Baku')::date where list_date is null;
alter table smart_market.shopping_lists alter column list_date set default ((now() at time zone 'Asia/Baku')::date);
alter table smart_market.shopping_lists alter column list_date set not null;
-- Fail clearly on legacy duplicate days rather than dropping customers' lists.
create unique index if not exists sm_lists_household_day_unique on smart_market.shopping_lists(household_id,list_date);
alter table smart_market.receipts add column if not exists ocr_text text;
create table if not exists smart_market.inventory_items (
 id uuid primary key default gen_random_uuid(), household_id uuid not null references smart_market.households(id) on delete cascade,
 product_id uuid, name text not null check (char_length(trim(name)) between 1 and 160),
 quantity numeric(10,3) not null default 1 check(quantity>=0), unit text not null default 'ədəd',
 expiry_date date, note text, updated_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 foreign key(product_id,household_id) references smart_market.products(id,household_id)
);
create table if not exists smart_market.household_budgets (
 id uuid primary key default gen_random_uuid(), household_id uuid not null references smart_market.households(id) on delete cascade,
 month_start date not null, amount numeric(12,2) not null check(amount>0), currency text not null default 'AZN' check(currency='AZN'),
 created_by uuid not null references auth.users(id) on delete restrict, created_at timestamptz not null default now(), unique(household_id,month_start)
);
create table if not exists smart_market.meal_plans (
 id uuid primary key default gen_random_uuid(), household_id uuid not null references smart_market.households(id) on delete cascade,
 plan_date date not null, meal_type text not null default 'şam' check(meal_type in ('səhər','nahar','şam','qəlyanaltı')),
 title text not null check(char_length(trim(title)) between 1 and 160), notes text,
 created_by uuid not null references auth.users(id) on delete restrict, created_at timestamptz not null default now()
);
create table if not exists smart_market.household_alerts (
 id uuid primary key default gen_random_uuid(), household_id uuid not null references smart_market.households(id) on delete cascade,
 title text not null check(char_length(trim(title)) between 1 and 160), body text,
 alert_type text not null default 'general' check(alert_type in ('general','expiry','budget','meal')), due_at timestamptz, is_read boolean not null default false,
 created_by uuid not null references auth.users(id) on delete restrict, created_at timestamptz not null default now()
);
do $$
declare t text;
begin
 foreach t in array array['inventory_items','household_budgets','meal_plans','household_alerts'] loop
   execute format('alter table smart_market.%I enable row level security',t);
   execute format('grant select,insert,update,delete on smart_market.%I to authenticated',t);
   execute format('drop policy if exists pro_select_member on smart_market.%I',t);
   execute format('create policy pro_select_member on smart_market.%I for select to authenticated using (smart_market_private.is_household_member(household_id))',t);
   execute format('drop policy if exists pro_insert_member on smart_market.%I',t);
   execute format('create policy pro_insert_member on smart_market.%I for insert to authenticated with check (smart_market_private.is_household_member(household_id) and %I = (select auth.uid()))',t,case when t='inventory_items' then 'updated_by' else 'created_by' end);
   execute format('drop policy if exists pro_update_member on smart_market.%I',t);
   execute format('create policy pro_update_member on smart_market.%I for update to authenticated using (smart_market_private.is_household_member(household_id)) with check (smart_market_private.is_household_member(household_id))',t);
   execute format('drop policy if exists pro_delete_member on smart_market.%I',t);
   execute format('create policy pro_delete_member on smart_market.%I for delete to authenticated using (smart_market_private.is_household_member(household_id))',t);
 end loop;
end $$;
create index if not exists sm_inventory_expiry on smart_market.inventory_items(household_id,expiry_date);
create index if not exists sm_meals_date on smart_market.meal_plans(household_id,plan_date);
create index if not exists sm_alert_due on smart_market.household_alerts(household_id,due_at);
create index if not exists sm_receipt_items_parent on smart_market.receipt_items(receipt_id,household_id);
create index if not exists sm_price_household_date on smart_market.price_observations(household_id,observed_at desc);

-- Receipt and all detail rows commit together; RLS still applies to every statement.
create or replace function smart_market.save_receipt(
 p_household_id uuid, p_store_id uuid, p_purchase_date timestamptz, p_total numeric, p_ocr_text text, p_items jsonb
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare receipt_id uuid; line jsonb;
begin
 if (select auth.uid()) is null or not smart_market_private.is_household_member(p_household_id) then
   raise exception 'Not authorized' using errcode='42501';
 end if;
 if p_purchase_date is null or p_total is null or p_total < 0 or p_total >= 10000000000
   or char_length(coalesce(p_ocr_text,'')) > 100000 or jsonb_typeof(p_items) is distinct from 'array'
 then raise exception 'Invalid receipt'; end if;
 if jsonb_array_length(p_items) not between 1 and 500 then raise exception 'Invalid receipt line count'; end if;
 insert into smart_market.receipts(household_id,store_id,purchase_date,total,ocr_status,ocr_text,created_by)
 values(p_household_id,p_store_id,p_purchase_date,p_total,'review',nullif(p_ocr_text,''),(select auth.uid()))
 returning id into receipt_id;
 for line in select * from jsonb_array_elements(p_items) loop
   if char_length(trim(coalesce(line->>'raw_name',''))) not between 1 and 200 then raise exception 'Invalid receipt item name'; end if;
   insert into smart_market.receipt_items(household_id,receipt_id,raw_name,quantity,unit_price,line_total)
   values(p_household_id,receipt_id,trim(line->>'raw_name'),(line->>'quantity')::numeric,(line->>'unit_price')::numeric,(line->>'line_total')::numeric);
 end loop;
 return receipt_id;
end $$;
revoke all on function smart_market.save_receipt(uuid,uuid,timestamptz,numeric,text,jsonb) from public,anon;
grant execute on function smart_market.save_receipt(uuid,uuid,timestamptz,numeric,text,jsonb) to authenticated;
commit;
