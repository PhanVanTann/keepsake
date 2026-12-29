-- Vá: 2 bucket "post-images" va "avatars" khong gioi han loai file hay dung luong (file_size_limit/
-- allowed_mime_types deu NULL tu luc tao, 0003/0015) - chi bi gioi han chung cua ca du an (mac
-- dinh 50MB, moi loai file). "avatars" lai la bucket CONG KHAI nen de ai do loi dung lam noi
-- luu tru file tuy y (tai 1 file bat ky len roi chia se link cong khai tren chinh ten mien cua
-- minh) - kieu loi "Unrestricted File Upload" kinh dien. Gio chi nhan dung anh, gioi han dung
-- luong hop ly cho tung loai.
update storage.buckets
set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'],
    file_size_limit = 20 * 1024 * 1024
where id = 'post-images';

update storage.buckets
set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'],
    file_size_limit = 5 * 1024 * 1024
where id = 'avatars';
