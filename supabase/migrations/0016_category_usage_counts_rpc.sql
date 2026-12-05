-- getCategoryUsageCounts đang select('category_id') không limit trên expense_transactions rồi đếm
-- bằng JS — kéo cả lịch sử giao dịch của user về máy chỉ để xếp hạng danh mục hay dùng. Đổi qua
-- RPC đếm ngay trong Postgres, trả về đúng số dòng = số danh mục đã dùng.

create or replace function public.get_category_usage_counts()
returns table(category_id uuid, usage_count bigint)
language sql
security definer set search_path = public
as $$
  select category_id, count(*) as usage_count
  from public.expense_transactions
  where user_id = auth.uid() and deleted_at is null
  group by category_id;
$$;

revoke execute on function public.get_category_usage_counts() from public;
grant execute on function public.get_category_usage_counts() to authenticated;
