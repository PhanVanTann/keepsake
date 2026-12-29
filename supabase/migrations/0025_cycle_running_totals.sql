-- Toi uu: tong thu/chi cua 1 chu ky dang mo truoc gio tinh lai tu dau (SUM qua toan bo
-- expense_transactions/incomes cua chu ky) moi lan dashboard tai hoac luc dong chu ky. Voi vai
-- chuc giao dich/chu ky thi khong nang, nhung van la lam lai tu dau thay vi cong don tang dan.
-- Them 2 cot tong tren financial_cycles, giu tang dan bang trigger (cung triet ly voi
-- carried_over_amount da co san o 0007/0010/0014 - chi cong/tru phan thay doi, khong quet lai).

alter table public.financial_cycles
  add column total_expense bigint not null default 0,
  add column total_income bigint not null default 0;

-- Backfill dung so that cho cac chu ky da co san tu truoc khi co 2 cot nay.
update public.financial_cycles fc
set total_expense = coalesce((
  select sum(et.amount) from public.expense_transactions et
  where et.financial_cycle_id = fc.id and et.deleted_at is null
), 0),
total_income = coalesce((
  select sum(i.amount) from public.incomes i
  where i.financial_cycle_id = fc.id and i.status = 'RECEIVED' and i.deleted_at is null
), 0);

-- ───────────────────────── trigger giu total_expense ─────────────────────────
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

  if v_new_amount <> v_old_amount then
    update public.financial_cycles
    set total_expense = total_expense + (v_new_amount - v_old_amount)
    where id = coalesce(new.financial_cycle_id, old.financial_cycle_id);
  end if;

  return coalesce(new, old);
end;
$$;

create trigger trg_sync_cycle_total_expense
  after insert or update or delete on public.expense_transactions
  for each row execute function public.sync_cycle_total_expense();

-- ───────────────────────── trigger giu total_income (chi tinh status = RECEIVED) ─────────────────────────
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

  if v_new_amount <> v_old_amount then
    update public.financial_cycles
    set total_income = total_income + (v_new_amount - v_old_amount)
    where id = coalesce(new.financial_cycle_id, old.financial_cycle_id);
  end if;

  return coalesce(new, old);
end;
$$;

create trigger trg_sync_cycle_total_income
  after insert or update or delete on public.incomes
  for each row execute function public.sync_cycle_total_income();

-- ───────────────────────── don lai cac ham dang tu SUM, doc thang cot da giu san ─────────────────────────
create or replace function public.add_income(
  p_cycle_id uuid,
  p_name text,
  p_amount bigint,
  p_source text,
  p_opens_new_cycle boolean
)
returns public.incomes
language plpgsql
security definer set search_path = public
as $$
declare
  v_cycle public.financial_cycles;
  v_target_cycle_id uuid := p_cycle_id;
  v_income public.incomes;
  v_leftover bigint;
  v_profile public.user_profiles;
  v_new_mode text;
  v_new_day smallint;
  v_next_end date;
begin
  select * into v_cycle from public.financial_cycles where id = p_cycle_id and user_id = auth.uid();
  if not found then
    raise exception 'Không tìm thấy chu kỳ';
  end if;

  if p_opens_new_cycle and v_cycle.status = 'CURRENT' then
    v_leftover := greatest(0, v_cycle.carried_over_amount + v_cycle.total_income - v_cycle.total_expense);

    update public.financial_cycles
    set status = 'CLOSED', end_date = current_date, closed_at = now()
    where id = v_cycle.id;

    select * into v_profile from public.user_profiles where user_id = auth.uid();
    v_new_mode := coalesce(v_profile.next_money_mode, v_cycle.money_mode);
    v_new_day := coalesce(v_profile.next_cycle_start_day, v_profile.cycle_start_day);

    if v_new_mode = 'PAYDAY' then
      v_next_end := public.clamp_day_to_month(
        extract(year from current_date + interval '1 month')::int,
        extract(month from current_date + interval '1 month')::int,
        v_new_day
      ) - 1;
    else
      v_next_end := null;
    end if;

    insert into public.financial_cycles (user_id, money_mode, start_date, end_date, status, carried_over_amount)
    values (auth.uid(), v_new_mode, current_date, v_next_end, 'CURRENT', v_leftover)
    returning id into v_target_cycle_id;

    update public.user_profiles
    set money_mode = v_new_mode, cycle_start_day = v_new_day, next_money_mode = null, next_cycle_start_day = null
    where user_id = auth.uid();
  end if;

  insert into public.incomes (user_id, financial_cycle_id, name, amount, source, status, opens_new_cycle)
  values (auth.uid(), v_target_cycle_id, p_name, greatest(0, p_amount), p_source, 'RECEIVED', p_opens_new_cycle)
  returning * into v_income;

  return v_income;
end;
$$;

create or replace function public.run_payday_cycle_rollover()
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_row record;
  v_cycle public.financial_cycles;
  v_leftover bigint;
  v_new_mode text;
  v_new_day smallint;
  v_next_end date;
begin
  for v_row in
    select up.user_id, up.cycle_start_day, up.next_cycle_start_day, up.next_money_mode, fc.id as cycle_id
    from public.user_profiles up
    join public.financial_cycles fc on fc.user_id = up.user_id and fc.status = 'CURRENT'
    where up.money_mode = 'PAYDAY' and fc.end_date is not null and fc.end_date < current_date
  loop
    begin
      select * into v_cycle from public.financial_cycles where id = v_row.cycle_id;

      v_leftover := greatest(0, v_cycle.carried_over_amount + v_cycle.total_income - v_cycle.total_expense);

      update public.financial_cycles set status = 'CLOSED', closed_at = now() where id = v_cycle.id;

      v_new_mode := coalesce(v_row.next_money_mode, 'PAYDAY');
      v_new_day := coalesce(v_row.next_cycle_start_day, v_row.cycle_start_day);

      if v_new_mode = 'PAYDAY' then
        v_next_end := public.clamp_day_to_month(
          extract(year from current_date + interval '1 month')::int,
          extract(month from current_date + interval '1 month')::int,
          v_new_day
        ) - 1;
      else
        v_next_end := null;
      end if;

      insert into public.financial_cycles (user_id, money_mode, start_date, end_date, status, carried_over_amount)
      values (v_row.user_id, v_new_mode, current_date, v_next_end, 'CURRENT', v_leftover);

      update public.user_profiles
      set money_mode = v_new_mode, cycle_start_day = v_new_day, next_money_mode = null, next_cycle_start_day = null
      where user_id = v_row.user_id;
    exception when others then
      raise warning 'run_payday_cycle_rollover: lỗi với user %: %', v_row.user_id, sqlerrm;
    end;
  end loop;
end;
$$;

create or replace function public.run_budget_alerts()
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  c record;
  v_target bigint;
  v_spendable bigint;
  v_used_ratio numeric;
  v_total_days int;
  v_days_elapsed int;
  v_avg_daily numeric;
  v_projected bigint;
  v_alert_type text;
  v_tone text;
  v_title text;
  v_body text;
begin
  for c in
    select fc.id, fc.user_id, fc.start_date, fc.end_date, fc.carried_over_amount, fc.total_income, fc.total_expense,
      up.notification_tone
    from public.financial_cycles fc
    join public.user_profiles up on up.user_id = fc.user_id
    where fc.status = 'CURRENT' and fc.money_mode = 'PAYDAY' and fc.end_date is not null
  loop
    begin
      select coalesce(sum(target_remaining_amount), 0) into v_target from public.saving_goals where financial_cycle_id = c.id;

      v_spendable := greatest(0, c.total_income - v_target);
      v_used_ratio := case when v_spendable > 0 then c.total_expense::numeric / v_spendable else 0 end;

      v_total_days := greatest(1, (c.end_date - c.start_date) + 1);
      v_days_elapsed := greatest(1, least(v_total_days, (current_date - c.start_date) + 1));
      v_avg_daily := c.total_expense::numeric / v_days_elapsed;
      v_projected := round(c.total_income - v_avg_daily * v_total_days);

      v_alert_type := null;
      if c.total_expense > v_spendable then
        v_alert_type := 'BUDGET_EXCEEDED';
      elsif v_used_ratio >= 1.0 then
        v_alert_type := 'BUDGET_100_PERCENT';
      elsif v_used_ratio >= 0.8 then
        v_alert_type := 'BUDGET_80_PERCENT';
      end if;

      if v_alert_type is not null then
        v_tone := coalesce(c.notification_tone, 'PLAYFUL');
        if v_alert_type = 'BUDGET_EXCEEDED' then
          v_title := 'Vượt ngân sách';
          v_body := case when v_tone = 'PLAYFUL' then 'Hết tiền rồi nha. Từ giờ là mì gói arc 🍜' else 'Bạn đã chi vượt ngân sách chu kỳ này.' end;
        elsif v_alert_type = 'BUDGET_100_PERCENT' then
          v_title := 'Đã dùng hết ngân sách';
          v_body := case when v_tone = 'PLAYFUL' then 'Trân châu sắp thành cổ đông của bạn 🧋' else 'Bạn đã dùng 100% ngân sách chu kỳ này.' end;
        else
          v_title := 'Gần hết ngân sách';
          v_body := case when v_tone = 'PLAYFUL' then 'Ví đang thở oxy rồi đó 😮‍💨' else 'Bạn đã dùng khoảng 80% ngân sách chu kỳ này.' end;
        end if;

        insert into public.budget_alerts (user_id, financial_cycle_id, alert_type, triggered_at)
        values (c.user_id, c.id, v_alert_type, now())
        on conflict (user_id, financial_cycle_id, alert_type) do nothing;

        if found then
          insert into public.notifications (user_id, kind, title, body) values (c.user_id, v_alert_type, v_title, v_body);
        end if;
      end if;

      if v_target > 0 and (v_target - v_projected) > 0 then
        insert into public.budget_alerts (user_id, financial_cycle_id, alert_type, triggered_at)
        values (c.user_id, c.id, 'GOAL_AT_RISK', now())
        on conflict (user_id, financial_cycle_id, alert_type) do nothing;

        if found then
          insert into public.notifications (user_id, kind, title, body)
          values (c.user_id, 'GOAL_AT_RISK', 'Mục tiêu có thể không đạt', 'Giữ nhịp chi này, cuối kỳ sẽ thiếu so với mục tiêu giữ lại.');
        end if;
      end if;
    exception when others then
      raise warning 'run_budget_alerts: lỗi với cycle %: %', c.id, sqlerrm;
    end;
  end loop;
end;
$$;
