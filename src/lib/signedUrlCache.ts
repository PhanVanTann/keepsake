import { supabase } from '@/lib/supabase';

const MAX_ENTRIES = 300;

type CacheEntry = { url: string; expiresAt: number };

const cache = new Map<string, CacheEntry>();

function remember(path: string, url: string, ttlSeconds: number) {
  if (cache.size >= MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(path, { url, expiresAt: Date.now() + ttlSeconds * 1000 });
}

/**
 * Nhớ lại signed URL còn hạn theo path để không phải xin lại token cho cùng 1 ảnh, tối đa ~300
 * path gần nhất (RAM, mất khi tắt app).
 *
 * Phần cache ẢNH do expo-image lo và KHÔNG phụ thuộc cache này: mọi chỗ hiển thị ảnh Storage đều
 * truyền `cacheKey` = path cố định, nên ảnh đã tải vẫn nằm trong cache đĩa kể cả khi signed URL
 * đổi token (hết hạn 1h) hoặc khi mở lại app. Không có cacheKey thì expo-image khoá theo URL và
 * sẽ tải lại toàn bộ ảnh mỗi lần URL đổi.
 */
export async function resolveSignedUrls(
  bucket: string,
  paths: string[],
  ttlSeconds: number
): Promise<Map<string, string>> {
  const uniquePaths = [...new Set(paths)];
  const result = new Map<string, string>();
  const now = Date.now();
  const missing: string[] = [];

  for (const path of uniquePaths) {
    const hit = cache.get(path);
    if (hit && hit.expiresAt > now) result.set(path, hit.url);
    else missing.push(path);
  }
  if (missing.length === 0) return result;

  const { data, error } = await supabase.storage.from(bucket).createSignedUrls(missing, ttlSeconds);
  if (error) throw error;
  for (const item of data) {
    if (item.path && item.signedUrl) {
      result.set(item.path, item.signedUrl);
      remember(item.path, item.signedUrl, ttlSeconds);
    }
  }
  return result;
}

/** Như resolveSignedUrls nhưng cho 1 path — vẫn đi qua cùng cache, không bắn request riêng nếu còn hạn. */
export async function resolveSignedUrl(bucket: string, path: string, ttlSeconds: number): Promise<string> {
  const urls = await resolveSignedUrls(bucket, [path], ttlSeconds);
  const url = urls.get(path);
  if (!url) throw new Error(`Không lấy được signed URL cho path: ${path}`);
  return url;
}
