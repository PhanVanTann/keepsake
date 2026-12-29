-- Toi uu: get_category_usage_counts (0016) dem bang cach quet TOAN BO lich su giao dich cua user
-- (moi chu ky tu truoc toi gio) moi lan mo man Danh muc - cang dung lau cang cham, trong khi so
-- dem hau nhu khong doi. Chuyen sang giu san so dem, cong don tang dan bang trigger (cung cach
-- da lam cho financial_cycles.total_expense/total_income o 0025).
--
-- Phai dung BANG RIENG chu khong phai 1 cot tren categories: danh muc mac dinh (is_default) dung
-- CHUNG cho moi user, neu dem vao 1 cot thi so dem cua moi nguoi se cong lan vao nhau.

create table public.category_usage_counts (
  user_id uuid not null references auth.users (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete cascade,
  usage_count bigint not null default 0,
  primary key (user_id, category_id)
);

alter table public.category_usage_counts enable row level security;

create policy "category_usage_counts_select_own" on public.category_usage_counts
  for select using (user_id = auth.uid());
-- Khong mo insert/update/delete cho client: chi trigger (security definer) duoc ghi.

-- Backfill dung so that tu lich su hien co.
insert into public.category_usage_counts (user_id, category_id, usage_count)
select user_id, category_id, count(*)
from public.expense_transactions
where deleted_at is null
group by user_id, category_id;

-- ───────────────────────── trigger giu so dem ─────────────────────────
create or replace function public.sync_category_usage_count()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_old_counted boolean := false;
  v_new_counted boolean := false;
begin
  if tg_op in ('UPDATE', 'DELETE') and old.deleted_at is null then
    v_old_counted := true;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.deleted_at is null then
    v_new_counted := true;
  end if;

  -- Khong co gi doi (vd update mot cot khong lien quan, hoac sua 1 dong da xoa mem) -> bo qua.
  if v_old_counted and v_new_counted
     and old.user_id = new.user_id and old.category_id = new.category_id then
    return coalesce(new, old);
  end if;

  if v_old_counted then
    update public.category_usage_counts
    set usage_count = greatest(0, usage_count - 1)
    where user_id = old.user_id and category_id = old.category_id;
  end if;

  if v_new_counted then
    insert into public.category_usage_counts (user_id, category_id, usage_count)
    values (new.user_id, new.category_id, 1)
    on conflict (user_id, category_id) do update set usage_count = public.category_usage_counts.usage_count + 1;
  end if;

  return coalesce(new, old);
end;
$$;

create trigger trg_sync_category_usage_count
  after insert or update or delete on public.expense_transactions
  for each row execute function public.sync_category_usage_count();

-- ───────────────────────── doc thang bang da giu san ─────────────────────────
create or replace function public.get_category_usage_counts()
returns table(category_id uuid, usage_count bigint)
language sql
stable security definer set search_path = public
as $$
  select cuc.category_id, cuc.usage_count
  from public.category_usage_counts cuc
  where cuc.user_id = auth.uid() and cuc.usage_count > 0;
$$;

revoke execute on function public.get_category_usage_counts() from public;
grant execute on function public.get_category_usage_counts() to authenticated;
