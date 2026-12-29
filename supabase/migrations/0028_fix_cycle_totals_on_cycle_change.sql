-- Va lo hong logic trong trigger cua 0025: delta chi duoc ap cho DUNG 1 chu ky
-- (coalesce(new.financial_cycle_id, old.financial_cycle_id) -> luon la chu ky MOI), nen khi 1 giao
-- dich doi sang chu ky khac:
--   - Neu so tien khong doi: v_new_amount = v_old_amount -> bo qua luon ca UPDATE. Chu ky cu VAN
--     giu so tien do, chu ky moi KHONG duoc cong -> ca hai sai vinh vien, khong co loi bao.
--   - Neu so tien co doi: chu ky cu khong bao gio duoc tru ra.
--
-- Chua ai gap vi hien KHONG co duong nao doi financial_cycle_id cua 1 dong da ton tai (updatePost
-- chi gui amount/category_id, confirmIncome chi gui status/amount, add_income thi INSERT dong moi,
-- khong cron nao doi). Nhung bat ky tinh nang "chuyen khoan chi sang chu ky khac" trong tuong lai
-- se lam lech so am tham. Trigger cua 0027 da xu ly dung ca nay roi, 0025 thi sot.
--
-- Them luon greatest(0, ...) khi tru (0027 co, 0025 thieu) de neu co lech thi khong am.

create or replace function public.sync_cycle_total_expense()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_old_amount bigint := 0;
  v_new_amount bigint := 0;
begin
  if tg_op in ('UPDATE', 'DELETE') and old.deleted_at is null then
    v_old_amount := old.amount;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.deleted_at is null then
    v_new_amount := new.amount;
  end if;

  -- Doi chu ky: tru o chu ky cu, cong o chu ky moi (2 dong khac nhau nen khong gop delta duoc).
  if tg_op = 'UPDATE' and old.financial_cycle_id <> new.financial_cycle_id then
    if v_old_amount <> 0 then
      update public.financial_cycles
      set total_expense = greatest(0, total_expense - v_old_amount)
      where id = old.financial_cycle_id;
    end if;
    if v_new_amount <> 0 then
      update public.financial_cycles
      set total_expense = total_expense + v_new_amount
      where id = new.financial_cycle_id;
    end if;
    return new;
  end if;

  if v_new_amount <> v_old_amount then
    update public.financial_cycles
    set total_expense = greatest(0, total_expense + (v_new_amount - v_old_amount))
    where id = coalesce(new.financial_cycle_id, old.financial_cycle_id);
  end if;

  return coalesce(new, old);
end;
$$;

create or replace function public.sync_cycle_total_income()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_old_amount bigint := 0;
  v_new_amount bigint := 0;
begin
  if tg_op in ('UPDATE', 'DELETE') and old.status = 'RECEIVED' and old.deleted_at is null then
    v_old_amount := old.amount;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.status = 'RECEIVED' and new.deleted_at is null then
    v_new_amount := new.amount;
  end if;

  if tg_op = 'UPDATE' and old.financial_cycle_id <> new.financial_cycle_id then
    if v_old_amount <> 0 then
      update public.financial_cycles
      set total_income = greatest(0, total_income - v_old_amount)
      where id = old.financial_cycle_id;
    end if;
    if v_new_amount <> 0 then
      update public.financial_cycles
      set total_income = total_income + v_new_amount
      where id = new.financial_cycle_id;
    end if;
    return new;
  end if;

  if v_new_amount <> v_old_amount then
    update public.financial_cycles
    set total_income = greatest(0, total_income + (v_new_amount - v_old_amount))
    where id = coalesce(new.financial_cycle_id, old.financial_cycle_id);
  end if;

  return coalesce(new, old);
end;
$$;
