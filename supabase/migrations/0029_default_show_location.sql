-- Man Cai dat co cong tac "Hien vi tri khi dang" nhung chi la useState tam trong man hinh, khong
-- co cot nao trong DB de luu - thoat ra vao lai la mat. Them cot that de dung dung y nghia: mac
-- dinh cua cong tac "Hien vi tri" luc dang bai moi (postDraftStore.showLocation) duoc nap tu day,
-- dung 1 lan luc mo app, giong cach postType/privacy da lam qua syncDefaultsFromProfile.
alter table public.user_profiles
  add column default_show_location boolean not null default false;
