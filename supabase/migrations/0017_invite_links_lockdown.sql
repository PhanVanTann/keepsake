-- Vá: "invite_links_select_any" (0002_rls.sql) cho SELECT using(true) — bất kỳ ai đăng nhập gọi
-- thẳng REST (không qua app) là liệt kê được inviter_id/code của TOÀN BỘ link mời trong hệ thống,
-- ghép với add_friend_direct thành ép kết bạn hàng loạt với người lạ không hề đồng ý.
-- Giờ chỉ người tạo link hoặc người đã dùng link đọc được đúng hàng của mình.
drop policy "invite_links_select_any" on public.invite_links;

create policy "invite_links_select_own" on public.invite_links
  for select using (inviter_id = auth.uid() or used_by = auth.uid());

-- Màn /invite/[code] phải xem trước tên người mời TRƯỚC KHI đăng nhập (anon) — không còn đọc
-- thẳng bảng được nữa nên chuyển qua RPC, chỉ trả đúng 5 cột màn hình cần (không có used_by,
-- không có inviter_id gộp cả hàng invite_links) và tự chặn luôn link hết hạn/người đã bị ẩn.
create or replace function public.get_invite_preview(p_code text)
returns table (user_id uuid, display_name text, username text, avatar_url text, expires_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select up.user_id, up.display_name, up.username, up.avatar_url, il.expires_at
  from public.invite_links il
  join public.user_profiles up on up.user_id = il.inviter_id
  where il.code = p_code
    and il.expires_at > now()
    and up.deletion_requested_at is null;
$$;
revoke execute on function public.get_invite_preview(text) from public;
grant execute on function public.get_invite_preview(text) to authenticated, anon;
