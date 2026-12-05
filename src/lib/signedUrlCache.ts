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
 * Signed URL đổi token mỗi lần xin mới dù path không đổi, làm cache ảnh của expo-image (khoá
 * theo URL) bị miss liên tục. Nhớ lại URL còn hạn theo path để trả nguyên URL cũ khi có thể,
 * tối đa ~300 path gần nhất (RAM, mất khi tắt app).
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
