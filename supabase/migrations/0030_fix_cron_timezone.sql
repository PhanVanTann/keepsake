-- Cac ham pg_cron/RPC dung `current_date` truc tiep - no doc theo TimeZone cua Postgres session,
-- tren Supabase la UTC. Cron chay luc 17:05 UTC (= 00:05 gio VN hom sau) de "dung nua dem VN", nhung
-- luc do current_date (UTC) van con la NGAY HOM TRUOC toi tan 07:00 sang gio VN - nen cac khoan chi
-- dinh ky/dong chu ky dang cho dung "hom nay" theo gio VN bi tru 1 ngay, chi chay dung vao dem hom
-- sau (tre 1 ngay). Thay bang `(now() at time zone 'Asia/Ho_Chi_Minh')::date` tinh 1 lan dau ham.

create or replace function public.get_or_create_current_cycle(p_user_id uuid)
returns public.financial_cycles
language plpgsql
security definer set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_cycle public.financial_cycles;
  v_mode text;
  v_cycle_start_day smallint;
  v_end_date date;
begin
  select * into v_cycle from public.financial_cycles
  where user_id = p_user_id and status = 'CURRENT'
  limit 1;

  if found then
    return v_cycle;
  end if;

  select money_mode, cycle_start_day into v_mode, v_cycle_start_day from public.user_profiles where user_id = p_user_id;
  v_mode := coalesce(v_mode, 'PAYDAY');

  if v_mode = 'PAYDAY' then
    v_end_date := public.clamp_day_to_month(
      extract(year from v_today + interval '1 month')::int,
      extract(month from v_today + interval '1 month')::int,
      coalesce(v_cycle_start_day, 25)
    ) - 1;
  else
    v_end_date := null;
  end if;

  insert into public.financial_cycles (user_id, money_mode, start_date, end_date, status, carried_over_amount)
  values (p_user_id, v_mode, v_today, v_end_date, 'CURRENT', 0)
  returning * into v_cycle;

  return v_cycle;
end;
$$;

create or replace function public.run_payday_cycle_rollover()
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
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
    where up.money_mode = 'PAYDAY' and fc.end_date is not null and fc.end_date < v_today
  loop
    begin
      select * into v_cycle from public.financial_cycles where id = v_row.cycle_id;

      v_leftover := greatest(0, v_cycle.carried_over_amount + v_cycle.total_income - v_cycle.total_expense);

      update public.financial_cycles set status = 'CLOSED', closed_at = now() where id = v_cycle.id;

      v_new_mode := coalesce(v_row.next_money_mode, 'PAYDAY');
      v_new_day := coalesce(v_row.next_cycle_start_day, v_row.cycle_start_day);

      if v_new_mode = 'PAYDAY' then
        v_next_end := public.clamp_day_to_month(
          extract(year from v_today + interval '1 month')::int,
          extract(month from v_today + interval '1 month')::int,
          v_new_day
        ) - 1;
      else
        v_next_end := null;
      end if;

      insert into public.financial_cycles (user_id, money_mode, start_date, end_date, status, carried_over_amount)
      values (v_row.user_id, v_new_mode, v_today, v_next_end, 'CURRENT', v_leftover);

      update public.user_profiles
      set money_mode = v_new_mode, cycle_start_day = v_new_day, next_money_mode = null, next_cycle_start_day = null
      where user_id = v_row.user_id;
    exception when others then
      raise warning 'run_payday_cycle_rollover: lỗi với user %: %', v_row.user_id, sqlerrm;
    end;
  end loop;
end;
$$;

create or replace function public.run_recurring_transactions()
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  r record;
  v_cycle public.financial_cycles;
  v_next date;
begin
  for r in
    select * from public.recurring_transactions
    where is_active = true and deleted_at is null and next_execution_date <= v_today
  loop
    begin
      v_cycle := public.get_or_create_current_cycle(r.user_id);

      if r.transaction_kind = 'EXPENSE' then
        insert into public.expense_transactions (
          user_id, financial_cycle_id, category_id, amount, transaction_type, recurring_transaction_id, transaction_date
        ) values (
          r.user_id, v_cycle.id, r.category_id, r.amount, 'RECURRING_EXPENSE', r.id, now()
        );
      else
        insert into public.incomes (
          user_id, financial_cycle_id, name, amount, source, status, expected_date, opens_new_cycle, recurring_transaction_id
        ) values (
          r.user_id, v_cycle.id, r.name, r.amount, 'OTHER', 'EXPECTED', v_today, false, r.id
        );
      end if;

      v_next := public.clamp_day_to_month(
        extract(year from r.next_execution_date + interval '1 month')::int,
        extract(month from r.next_execution_date + interval '1 month')::int,
        r.execution_day
      );

      update public.recurring_transactions
      set last_executed_at = now(), next_execution_date = v_next
      where id = r.id;
    exception when others then
      raise warning 'run_recurring_transactions: lỗi với recurring_transaction %: %', r.id, sqlerrm;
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
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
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
      v_days_elapsed := greatest(1, least(v_total_days, (v_today - c.start_date) + 1));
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
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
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
    set status = 'CLOSED', end_date = v_today, closed_at = now()
    where id = v_cycle.id;

    select * into v_profile from public.user_profiles where user_id = auth.uid();
    v_new_mode := coalesce(v_profile.next_money_mode, v_cycle.money_mode);
    v_new_day := coalesce(v_profile.next_cycle_start_day, v_profile.cycle_start_day);

    if v_new_mode = 'PAYDAY' then
      v_next_end := public.clamp_day_to_month(
        extract(year from v_today + interval '1 month')::int,
        extract(month from v_today + interval '1 month')::int,
        v_new_day
      ) - 1;
    else
      v_next_end := null;
    end if;

    insert into public.financial_cycles (user_id, money_mode, start_date, end_date, status, carried_over_amount)
    values (auth.uid(), v_new_mode, v_today, v_next_end, 'CURRENT', v_leftover)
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
