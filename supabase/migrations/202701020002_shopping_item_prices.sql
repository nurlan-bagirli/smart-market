-- Additive migration: preserve existing shopping list data and policies.
alter table smart_market.shopping_list_items
  add column if not exists unit_price numeric(12, 2)
  check (unit_price is null or unit_price >= 0);

comment on column smart_market.shopping_list_items.unit_price
  is 'Optional per-unit price in AZN entered during shopping; NULL means not priced yet.';
