-- Smart Market bootstrap schema
-- All application objects are isolated in the smart_market schema.
-- Add smart_market to Supabase Dashboard > API > Exposed schemas before using the app.
-- Review this script before running it in a Supabase project's SQL Editor.
-- Safe to re-run for the initial MVP: tables, indexes and policies use IF NOT EXISTS / DROP POLICY guards.

create schema if not exists smart_market;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists smart_market_private;
revoke all on schema smart_market_private from public;
grant usage on schema smart_market_private to authenticated;

create table if not exists smart_market.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (id, created_by)
);

create table if not exists smart_market.household_members (
  household_id uuid not null references smart_market.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table if not exists smart_market.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references smart_market.households(id) on delete cascade,
  token_hash text not null unique,
  created_by uuid not null references auth.users(id) on delete restrict,
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists smart_market.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  icon text not null default '🛒',
  sort_order integer not null default 0
);

create table if not exists smart_market.stores (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  chain text,
  created_at timestamptz not null default now()
);

create table if not exists smart_market.products (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references smart_market.households(id) on delete cascade,
  category_id uuid references smart_market.categories(id) on delete set null,
  name text not null check (char_length(trim(name)) between 1 and 160),
  default_unit text not null default 'ədəd',
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (id, household_id)
);

create table if not exists smart_market.product_barcodes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  product_id uuid not null,
  barcode text not null check (barcode ~ '^[0-9]{8,14}$'),
  symbology text not null default 'EAN/UPC',
  created_at timestamptz not null default now(),
  unique (household_id, barcode),
  foreign key (product_id, household_id)
    references smart_market.products(id, household_id) on delete cascade
);

create table if not exists smart_market.shopping_lists (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references smart_market.households(id) on delete cascade,
  title text not null default 'Alış-veriş siyahısı',
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (id, household_id)
);

create table if not exists smart_market.shopping_list_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  list_id uuid not null,
  product_id uuid,
  name text not null check (char_length(trim(name)) between 1 and 160),
  quantity numeric(10, 3) not null default 1 check (quantity > 0),
  unit text not null default 'ədəd',
  note text,
  is_purchased boolean not null default false,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (list_id, household_id)
    references smart_market.shopping_lists(id, household_id) on delete cascade,
  foreign key (product_id, household_id)
    references smart_market.products(id, household_id)
);

create table if not exists smart_market.price_observations (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  product_id uuid not null,
  store_id uuid references smart_market.stores(id) on delete set null,
  price numeric(12, 2) not null check (price >= 0),
  currency text not null default 'AZN' check (currency = 'AZN'),
  price_type text not null check (price_type in ('shelf', 'receipt', 'manual', 'online')),
  source text not null default 'manual' check (source in ('manual', 'receipt_ocr', 'api', 'barcode')),
  observed_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (product_id, household_id)
    references smart_market.products(id, household_id) on delete cascade
);

create table if not exists smart_market.receipts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references smart_market.households(id) on delete cascade,
  store_id uuid references smart_market.stores(id) on delete set null,
  image_path text,
  purchase_date timestamptz,
  total numeric(12, 2) check (total is null or total >= 0),
  currency text not null default 'AZN' check (currency = 'AZN'),
  ocr_status text not null default 'pending'
    check (ocr_status in ('pending', 'processing', 'review', 'confirmed', 'failed')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (id, household_id)
);

create table if not exists smart_market.receipt_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  receipt_id uuid not null,
  product_id uuid,
  raw_name text not null,
  quantity numeric(10, 3) not null default 1 check (quantity > 0),
  unit_price numeric(12, 2) check (unit_price is null or unit_price >= 0),
  line_total numeric(12, 2) check (line_total is null or line_total >= 0),
  foreign key (receipt_id, household_id)
    references smart_market.receipts(id, household_id) on delete cascade,
  foreign key (product_id, household_id)
    references smart_market.products(id, household_id)
);

create index if not exists idx_household_members_user on smart_market.household_members(user_id);
create index if not exists idx_products_household_name on smart_market.products(household_id, name);
create index if not exists idx_lists_household_active on smart_market.shopping_lists(household_id, is_active);
create index if not exists idx_items_list_created on smart_market.shopping_list_items(list_id, created_at desc);
create index if not exists idx_items_household on smart_market.shopping_list_items(household_id);
create index if not exists idx_price_product_date on smart_market.price_observations(product_id, observed_at desc);
create index if not exists idx_receipts_household_date on smart_market.receipts(household_id, purchase_date desc);

create or replace function smart_market_private.is_household_member(target_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from smart_market.household_members hm
    where hm.household_id = target_household_id
      and hm.user_id = (select auth.uid())
  );
$$;

create or replace function smart_market_private.is_household_creator(target_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from smart_market.households h
    where h.id = target_household_id
      and h.created_by = (select auth.uid())
  );
$$;

revoke all on function smart_market_private.is_household_member(uuid) from public;
revoke all on function smart_market_private.is_household_creator(uuid) from public;
grant execute on function smart_market_private.is_household_member(uuid) to authenticated;
grant execute on function smart_market_private.is_household_creator(uuid) to authenticated;

alter table smart_market.households enable row level security;
alter table smart_market.household_members enable row level security;
alter table smart_market.household_invites enable row level security;
alter table smart_market.categories enable row level security;
alter table smart_market.stores enable row level security;
alter table smart_market.products enable row level security;
alter table smart_market.product_barcodes enable row level security;
alter table smart_market.shopping_lists enable row level security;
alter table smart_market.shopping_list_items enable row level security;
alter table smart_market.price_observations enable row level security;
alter table smart_market.receipts enable row level security;
alter table smart_market.receipt_items enable row level security;

drop policy if exists "households_select_member" on smart_market.households;
create policy "households_select_member" on smart_market.households
for select to authenticated
using (smart_market_private.is_household_member(id));

drop policy if exists "households_insert_creator" on smart_market.households;
create policy "households_insert_creator" on smart_market.households
for insert to authenticated
with check (created_by = (select auth.uid()));

drop policy if exists "households_update_owner" on smart_market.households;
create policy "households_update_owner" on smart_market.households
for update to authenticated
using (
  exists (
    select 1 from smart_market.household_members hm
    where hm.household_id = id
      and hm.user_id = (select auth.uid())
      and hm.role = 'owner'
  )
)
with check (smart_market_private.is_household_member(id));

drop policy if exists "members_select_household" on smart_market.household_members;
create policy "members_select_household" on smart_market.household_members
for select to authenticated
using (smart_market_private.is_household_member(household_id));

drop policy if exists "members_insert_self_as_owner" on smart_market.household_members;
create policy "members_insert_self_as_owner" on smart_market.household_members
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and role = 'owner'
  and smart_market_private.is_household_creator(household_id)
);

drop policy if exists "invites_select_owner" on smart_market.household_invites;
create policy "invites_select_owner" on smart_market.household_invites
for select to authenticated
using (
  exists (
    select 1 from smart_market.household_members hm
    where hm.household_id = household_invites.household_id
      and hm.user_id = (select auth.uid())
      and hm.role = 'owner'
  )
);

drop policy if exists "categories_read_authenticated" on smart_market.categories;
create policy "categories_read_authenticated" on smart_market.categories
for select to authenticated using (true);

drop policy if exists "stores_read_authenticated" on smart_market.stores;
create policy "stores_read_authenticated" on smart_market.stores
for select to authenticated using (true);

drop policy if exists "products_select_household" on smart_market.products;
create policy "products_select_household" on smart_market.products
for select to authenticated using (smart_market_private.is_household_member(household_id));
drop policy if exists "products_insert_household" on smart_market.products;
create policy "products_insert_household" on smart_market.products
for insert to authenticated with check (
  smart_market_private.is_household_member(household_id) and created_by = (select auth.uid())
);
drop policy if exists "products_update_household" on smart_market.products;
create policy "products_update_household" on smart_market.products
for update to authenticated
using (smart_market_private.is_household_member(household_id))
with check (smart_market_private.is_household_member(household_id));
drop policy if exists "products_delete_household" on smart_market.products;
create policy "products_delete_household" on smart_market.products
for delete to authenticated using (smart_market_private.is_household_member(household_id));

drop policy if exists "barcodes_select_household" on smart_market.product_barcodes;
create policy "barcodes_select_household" on smart_market.product_barcodes
for select to authenticated using (smart_market_private.is_household_member(household_id));
drop policy if exists "barcodes_insert_household" on smart_market.product_barcodes;
create policy "barcodes_insert_household" on smart_market.product_barcodes
for insert to authenticated with check (smart_market_private.is_household_member(household_id));
drop policy if exists "barcodes_update_household" on smart_market.product_barcodes;
create policy "barcodes_update_household" on smart_market.product_barcodes
for update to authenticated using (smart_market_private.is_household_member(household_id))
with check (smart_market_private.is_household_member(household_id));
drop policy if exists "barcodes_delete_household" on smart_market.product_barcodes;
create policy "barcodes_delete_household" on smart_market.product_barcodes
for delete to authenticated using (smart_market_private.is_household_member(household_id));

drop policy if exists "lists_select_household" on smart_market.shopping_lists;
create policy "lists_select_household" on smart_market.shopping_lists
for select to authenticated using (smart_market_private.is_household_member(household_id));
drop policy if exists "lists_insert_household" on smart_market.shopping_lists;
create policy "lists_insert_household" on smart_market.shopping_lists
for insert to authenticated with check (
  smart_market_private.is_household_member(household_id) and created_by = (select auth.uid())
);
drop policy if exists "lists_update_household" on smart_market.shopping_lists;
create policy "lists_update_household" on smart_market.shopping_lists
for update to authenticated using (smart_market_private.is_household_member(household_id))
with check (smart_market_private.is_household_member(household_id));
drop policy if exists "lists_delete_household" on smart_market.shopping_lists;
create policy "lists_delete_household" on smart_market.shopping_lists
for delete to authenticated using (smart_market_private.is_household_member(household_id));

drop policy if exists "items_select_household" on smart_market.shopping_list_items;
create policy "items_select_household" on smart_market.shopping_list_items
for select to authenticated using (smart_market_private.is_household_member(household_id));
drop policy if exists "items_insert_household" on smart_market.shopping_list_items;
create policy "items_insert_household" on smart_market.shopping_list_items
for insert to authenticated with check (
  smart_market_private.is_household_member(household_id) and created_by = (select auth.uid())
);
drop policy if exists "items_update_household" on smart_market.shopping_list_items;
create policy "items_update_household" on smart_market.shopping_list_items
for update to authenticated using (smart_market_private.is_household_member(household_id))
with check (smart_market_private.is_household_member(household_id));
drop policy if exists "items_delete_household" on smart_market.shopping_list_items;
create policy "items_delete_household" on smart_market.shopping_list_items
for delete to authenticated using (smart_market_private.is_household_member(household_id));

drop policy if exists "prices_select_household" on smart_market.price_observations;
create policy "prices_select_household" on smart_market.price_observations
for select to authenticated using (smart_market_private.is_household_member(household_id));
drop policy if exists "prices_insert_household" on smart_market.price_observations;
create policy "prices_insert_household" on smart_market.price_observations
for insert to authenticated with check (
  smart_market_private.is_household_member(household_id) and created_by = (select auth.uid())
);
drop policy if exists "prices_update_household" on smart_market.price_observations;
create policy "prices_update_household" on smart_market.price_observations
for update to authenticated using (smart_market_private.is_household_member(household_id))
with check (smart_market_private.is_household_member(household_id));
drop policy if exists "prices_delete_household" on smart_market.price_observations;
create policy "prices_delete_household" on smart_market.price_observations
for delete to authenticated using (smart_market_private.is_household_member(household_id));

drop policy if exists "receipts_select_household" on smart_market.receipts;
create policy "receipts_select_household" on smart_market.receipts
for select to authenticated using (smart_market_private.is_household_member(household_id));
drop policy if exists "receipts_insert_household" on smart_market.receipts;
create policy "receipts_insert_household" on smart_market.receipts
for insert to authenticated with check (
  smart_market_private.is_household_member(household_id) and created_by = (select auth.uid())
);
drop policy if exists "receipts_update_household" on smart_market.receipts;
create policy "receipts_update_household" on smart_market.receipts
for update to authenticated using (smart_market_private.is_household_member(household_id))
with check (smart_market_private.is_household_member(household_id));
drop policy if exists "receipts_delete_household" on smart_market.receipts;
create policy "receipts_delete_household" on smart_market.receipts
for delete to authenticated using (smart_market_private.is_household_member(household_id));

drop policy if exists "receipt_items_select_household" on smart_market.receipt_items;
create policy "receipt_items_select_household" on smart_market.receipt_items
for select to authenticated using (smart_market_private.is_household_member(household_id));
drop policy if exists "receipt_items_insert_household" on smart_market.receipt_items;
create policy "receipt_items_insert_household" on smart_market.receipt_items
for insert to authenticated with check (smart_market_private.is_household_member(household_id));
drop policy if exists "receipt_items_update_household" on smart_market.receipt_items;
create policy "receipt_items_update_household" on smart_market.receipt_items
for update to authenticated using (smart_market_private.is_household_member(household_id))
with check (smart_market_private.is_household_member(household_id));
drop policy if exists "receipt_items_delete_household" on smart_market.receipt_items;
create policy "receipt_items_delete_household" on smart_market.receipt_items
for delete to authenticated using (smart_market_private.is_household_member(household_id));

-- Definer-rights onboarding: identity and input are validated before atomic inserts.
create or replace function smart_market.create_household(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_household_id uuid;
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  if p_name is null or char_length(trim(p_name)) not between 1 and 80 then
    raise exception 'Household name must be between 1 and 80 characters';
  end if;

  insert into smart_market.households (name, created_by)
  values (trim(p_name), current_user_id)
  returning id into new_household_id;

  insert into smart_market.household_members (household_id, user_id, role)
  values (new_household_id, current_user_id, 'owner');

  insert into smart_market.shopping_lists (household_id, title, created_by)
  values (new_household_id, 'Alış-veriş siyahısı', current_user_id);

  return new_household_id;
end;
$$;

revoke all on function smart_market.create_household(text) from public, anon;
grant execute on function smart_market.create_household(text) to authenticated;

-- Owner-generated, single-use invitation links. Only the token hash is stored.
create or replace function smart_market.create_household_invite(p_household_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  invite_token text;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  if not exists (
    select 1 from smart_market.household_members hm
    where hm.household_id = p_household_id
      and hm.user_id = current_user_id
      and hm.role = 'owner'
  ) then
    raise exception 'Only the household owner can create an invitation';
  end if;

  invite_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into smart_market.household_invites (household_id, token_hash, created_by)
  values (p_household_id, encode(extensions.digest(invite_token, 'sha256'), 'hex'), current_user_id);

  return invite_token;
end;
$$;

create or replace function smart_market.accept_household_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  invite_row smart_market.household_invites%rowtype;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_token is null or char_length(p_token) <> 48 then
    raise exception 'Invalid invitation';
  end if;

  select * into invite_row
  from smart_market.household_invites hi
  where hi.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and hi.accepted_at is null
    and hi.expires_at > now()
  for update;

  if invite_row.id is null then
    raise exception 'Invitation is invalid, expired, or already used';
  end if;

  insert into smart_market.household_members (household_id, user_id, role)
  values (invite_row.household_id, current_user_id, 'member')
  on conflict (household_id, user_id) do nothing;

  update smart_market.household_invites
  set accepted_at = now()
  where id = invite_row.id;

  return invite_row.household_id;
end;
$$;

revoke all on function smart_market.create_household_invite(uuid) from public;
revoke all on function smart_market.accept_household_invite(text) from public;
grant execute on function smart_market.create_household_invite(uuid) to authenticated;
grant execute on function smart_market.accept_household_invite(text) to authenticated;

-- Data API table grants do not bypass RLS. Expose public schema in the Supabase
-- Dashboard if this project has the newer opt-in Data API exposure setting.
grant usage on schema smart_market to authenticated;
grant usage on schema smart_market to service_role;
grant select, insert, update, delete on
  smart_market.households,
  smart_market.household_members,
  smart_market.household_invites,
  smart_market.categories,
  smart_market.stores,
  smart_market.products,
  smart_market.product_barcodes,
  smart_market.shopping_lists,
  smart_market.shopping_list_items,
  smart_market.price_observations,
  smart_market.receipts,
  smart_market.receipt_items
to authenticated;

insert into smart_market.categories (name, icon, sort_order) values
  ('Meyvə və tərəvəz', '🥬', 10),
  ('Ət və balıq', '🥩', 20),
  ('Süd məhsulları', '🥛', 30),
  ('Çörək və un məmulatları', '🥖', 40),
  ('İçkilər', '🥤', 50),
  ('Şirniyyat və qəlyanaltı', '🍫', 60),
  ('Məişət', '🧽', 70),
  ('Digər', '🛒', 100)
on conflict (name) do nothing;

-- Enable realtime for the shared list. Existing membership is still enforced
-- by RLS on SELECT; only subscribe after authentication.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'smart_market'
         and tablename = 'shopping_list_items'
     ) then
    execute 'alter publication supabase_realtime add table smart_market.shopping_list_items';
  end if;
end
$$;
