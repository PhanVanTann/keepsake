-- Vá nốt: create_post nhan thang p_category_id, khong kiem tra danh muc do co phai danh muc
-- mac dinh HOAC danh muc rieng cua chinh nguoi goi hay khong. Vi ham la security definer (bo qua
-- RLS cua bang categories), truyen uuid danh muc rieng cua NGUOI KHAC van duoc chap nhan - lo ten/
-- icon danh muc rieng cua ho qua bai dang cua minh. Cung mot lo ho o duong sua bai (postRepo.
-- updatePost update thang bang posts, "posts_update_own" chi kiem tra user_id, khong kiem tra
-- category_id) - them with check cho policy nay de dong luon duong do.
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
  v_my_prefix text := auth.uid()::text || '/';
begin
  if p_post_type not in ('MOMENT', 'EXPENSE') then
    raise exception 'post_type không hợp lệ: %', p_post_type;
  end if;
  if p_post_type = 'EXPENSE' and p_category_id is null then
    raise exception 'Khoản chi cần chọn danh mục';
  end if;
  if p_post_type = 'EXPENSE' and not exists (
    select 1 from public.categories c
    where c.id = p_category_id and (c.is_default = true or c.user_id = auth.uid())
  ) then
    raise exception 'Danh mục không hợp lệ';
  end if;
  if left(p_image_path, length(v_my_prefix)) <> v_my_prefix then
    raise exception 'Ảnh không hợp lệ';
  end if;
  if p_image_thumbnail_path is not null and left(p_image_thumbnail_path, length(v_my_prefix)) <> v_my_prefix then
    raise exception 'Ảnh không hợp lệ';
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

drop policy "posts_update_own" on public.posts;
create policy "posts_update_own" on public.posts
  for update using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (
      category_id is null
      or exists (
        select 1 from public.categories c
        where c.id = category_id and (c.is_default = true or c.user_id = auth.uid())
      )
    )
  );
