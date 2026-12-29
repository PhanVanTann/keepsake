-- Vá hiệu năng: bảng tin tải thẳng ảnh gốc (vài MB/tấm) cho MỌI bài khi vuốt xem, dù
-- posts.image_thumbnail_url đã có sẵn từ 0001_init.sql — chưa ai ghi/đọc cột này.
-- create_post giờ nhận thêm đường dẫn ảnh thu nhỏ (app tự resize/nén trước khi upload) và lưu
-- vào cột đó. Phải drop chữ ký cũ trước — thêm tham số vào "create or replace" sẽ tạo ra 1 hàm
-- overload mới, để sót lại hàm 9-tham số cũ vẫn còn được grant cho authenticated.
drop function if exists public.create_post(text, text, bigint, text, uuid, text, boolean, text, uuid[]);

create or replace function public.create_post(
  p_post_type text,
  p_image_path text,
  p_amount bigint,
  p_content text,
  p_category_id uuid,
  p_location_name text,
  p_show_location boolean,
  p_privacy_type text,
  p_selected_friend_ids uuid[],
  p_image_thumbnail_path text default null
)
returns public.posts
language plpgsql
security definer set search_path = public
as $$
declare
  v_post public.posts;
  v_cycle public.financial_cycles;
  v_friend_id uuid;
begin
  if p_post_type not in ('MOMENT', 'EXPENSE') then
    raise exception 'post_type không hợp lệ: %', p_post_type;
  end if;
  if p_post_type = 'EXPENSE' and p_category_id is null then
    raise exception 'Khoản chi cần chọn danh mục';
  end if;

  insert into public.posts (
    user_id, post_type, image_url, image_thumbnail_url, amount, content, category_id,
    location_name, show_location, privacy_type
  ) values (
    auth.uid(),
    p_post_type,
    p_image_path,
    p_image_thumbnail_path,
    case when p_post_type = 'MOMENT' then 0 else greatest(0, p_amount) end,
    p_content,
    case when p_post_type = 'EXPENSE' then p_category_id else null end,
    p_location_name,
    p_show_location,
    coalesce(p_privacy_type, 'FRIENDS')
  )
  returning * into v_post;

  if p_privacy_type = 'SELECTED_FRIENDS' and p_selected_friend_ids is not null then
    foreach v_friend_id in array p_selected_friend_ids loop
      insert into public.post_visibility (post_id, user_id) values (v_post.id, v_friend_id)
      on conflict do nothing;
    end loop;
  end if;

  if p_post_type = 'EXPENSE' then
    v_cycle := public.get_or_create_current_cycle(auth.uid());
    insert into public.expense_transactions (
      user_id, financial_cycle_id, category_id, amount, transaction_type, post_id, transaction_date
    ) values (
      auth.uid(), v_cycle.id, p_category_id, v_post.amount, 'PHOTO_EXPENSE', v_post.id, v_post.created_at
    );
  end if;

  return v_post;
end;
$$;

revoke execute on function public.create_post(text, text, bigint, text, uuid, text, boolean, text, uuid[], text) from public;
grant execute on function public.create_post(text, text, bigint, text, uuid, text, boolean, text, uuid[], text) to authenticated;
