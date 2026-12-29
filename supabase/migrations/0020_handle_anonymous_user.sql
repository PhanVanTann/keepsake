-- Vá: handle_new_user() giả định user luôn có email để đặt display_name/username — user ẩn danh
-- (auth.users.email NULL) làm display_name ra NULL, vỡ constraint "not null" của user_profiles,
-- insert lỗi 500 "Database error creating anonymous user". Tính năng ẩn danh đang tắt
-- (enable_anonymous_sign_ins = false mặc định) nên chưa ai gặp lỗi này, nhưng vẫn là lỗi thật.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.user_profiles (user_id, display_name, username, avatar_url, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1), 'Người dùng'),
    lower(regexp_replace(
      coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1), 'user'),
      '[^a-zA-Z0-9]+', '_', 'g'
    )) || '_' || substr(new.id::text, 1, 6),
    new.raw_user_meta_data ->> 'avatar_url',
    new.email
  );
  return new;
end;
$$;
