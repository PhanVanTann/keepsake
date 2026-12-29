-- Toi uu: mot so truy van chay hang ngay dang quet TOAN BO bang (Seq Scan) vi thieu index.
-- Da kiem chung bang EXPLAIN tren production truoc khi them, khong phai doan:
--
--   incomes      -> "Seq Scan on incomes, Filter: financial_cycle_id = ..."
--                   (getIncomes goi moi lan mo man Chi tieu / Tien vao; 0001 chi tao pkey(id))
--   invite_links -> "Seq Scan on invite_links, Filter: inviter_id = ..."
--                   (get_or_create_my_qr_code goi moi lan mo man QR; pkey la code, khong phai inviter_id)
--
-- Hien bang con nho nen chua cam nhan duoc, nhung Seq Scan tang tuyen tinh theo so dong: cang
-- dung lau cang cham, trong khi index giu nguyen toc do. Index re va an toan nen them som.

create index incomes_cycle_idx on public.incomes (financial_cycle_id);
create index invite_links_inviter_idx on public.invite_links (inviter_id);

-- expense_transactions da co expense_user_cycle_idx (user_id, financial_cycle_id) nhung
-- getTransactions chi loc theo financial_cycle_id (khong kem user_id - RLS tu lo phan do), ma
-- financial_cycle_id khong phai cot dau cua index do nen Postgres phai quet ca index (Bitmap Heap
-- Scan). Them index dung thu tu cot cho truy van nay.
create index expense_cycle_idx on public.expense_transactions (financial_cycle_id);

-- friendships: getFriends loc ".or(user_id_1.eq.X, user_id_2.eq.X)" nhung chi co unique
-- (user_id_1, user_id_2) - nhanh cho ve user_id_1, khong co index rieng cho ve user_id_2.
create index friendships_user_2_idx on public.friendships (user_id_2);
