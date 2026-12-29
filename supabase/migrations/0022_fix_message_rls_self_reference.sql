-- Lỗ hổng nghiêm trọng nhất tìm được: 0002_rls.sql viết "m.conversation_id = conversation_id"
-- (không ghi rõ tên bảng) bên trong 1 EXISTS subquery mà subquery đó CŨNG CÓ cột tên
-- conversation_id. Theo luật phạm vi (scoping) của SQL, định danh không ghi rõ bảng sẽ ưu tiên
-- khớp với bảng GẦN NHẤT (bảng trong subquery), không phải bảng ngoài cùng đang được áp policy.
-- Kết quả: điều kiện thực tế biến thành "m.conversation_id = m.conversation_id" — LUÔN ĐÚNG, vô
-- hiệu hoá hoàn toàn phần kiểm tra "đúng cuộc trò chuyện". Hậu quả: bất kỳ ai đã từng tham gia
-- 1 cuộc trò chuyện nào đó (dù chỉ 1) là đọc/ghi được tin nhắn của MỌI cuộc trò chuyện trong cả
-- app, và thấy được danh sách thành viên của mọi cuộc trò chuyện (lộ ai đang nhắn với ai).
-- Vá bằng cách ghi rõ tên bảng ngoài ở mọi chỗ so sánh.

drop policy "messages_select_member" on public.messages;
create policy "messages_select_member" on public.messages
  for select using (exists (
    select 1 from public.conversation_members m
    where m.conversation_id = messages.conversation_id and m.user_id = auth.uid()
  ));

drop policy "messages_insert_member" on public.messages;
create policy "messages_insert_member" on public.messages
  for insert with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.conversation_members m
      where m.conversation_id = messages.conversation_id and m.user_id = auth.uid()
    )
  );

drop policy "messages_update_member" on public.messages;
create policy "messages_update_member" on public.messages
  for update using (exists (
    select 1 from public.conversation_members m
    where m.conversation_id = messages.conversation_id and m.user_id = auth.uid()
  ));

drop policy "conversation_members_select" on public.conversation_members;
create policy "conversation_members_select" on public.conversation_members
  for select using (
    user_id = auth.uid()
    or exists (
      select 1 from public.conversation_members m2
      where m2.conversation_id = conversation_members.conversation_id and m2.user_id = auth.uid()
    )
  );

-- Chiều ngược lại của cùng lỗi: "m.conversation_id = id" khớp nhầm vào cột id của chính
-- conversation_members (không phải conversations.id) — gần như không bao giờ đúng, nên policy
-- này luôn chặn, không mở. App không bị lộ gì qua lỗi này (get_my_conversations là RPC riêng,
-- bỏ qua RLS), nhưng vẫn vá cho đúng để SELECT trực tiếp bảng conversations hoạt động được.
drop policy "conversations_select_member" on public.conversations;
create policy "conversations_select_member" on public.conversations
  for select using (exists (
    select 1 from public.conversation_members m
    where m.conversation_id = conversations.id and m.user_id = auth.uid()
  ));
