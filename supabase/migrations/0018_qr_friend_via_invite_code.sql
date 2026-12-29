-- Vá add_friend_direct(uuid): trước đây được grant thẳng cho authenticated, chỉ cần biết user_id
-- của ai đó (lộ qua post_reactions, conversation_members, v.v.) là ép kết bạn được ngay, không
-- cần người kia có đồng ý hay có bằng chứng đã thật sự quét mã QR của họ. Giờ bắt client đi qua
-- redeem_invite_link — cơ chế link mời đã có sẵn (hết hạn, 1 lần dùng, không lộ qua bảng từ
-- 0017) — áp dụng luôn cho màn QR: "Mã của tôi" phát hành 1 invite code riêng thay vì nhúng
-- thẳng user_id, "Quét mã" đọc code đó rồi redeem như link mời bình thường.

-- Lấy/tạo code QR cho chính mình. Tái dùng 1 code còn hạn + chưa ai dùng thay vì tạo hàng mới mỗi
-- lần mở màn hình (màn "Mã của tôi" có thể mở lại nhiều lần).
create or replace function public.get_or_create_my_qr_code()
returns text
language plpgsql
security definer set search_path = public
as $$
declare
  v_code text;
begin
  select code into v_code from public.invite_links
  where inviter_id = auth.uid() and used_by is null and expires_at > now()
  order by expires_at desc
  limit 1;

  if found then
    return v_code;
  end if;

  insert into public.invite_links (inviter_id) values (auth.uid()) returning code into v_code;
  return v_code;
end;
$$;
revoke execute on function public.get_or_create_my_qr_code() from public;
grant execute on function public.get_or_create_my_qr_code() to authenticated;

-- Khoá hẳn add_friend_direct khỏi client — chỉ còn gọi được từ BÊN TRONG redeem_invite_link
-- (chạy với quyền của hàm definer nên lệnh revoke này không chặn lời gọi nội bộ đó).
revoke execute on function public.add_friend_direct(uuid) from authenticated;
