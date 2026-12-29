import type { Session } from '@supabase/supabase-js';
import { makeRedirectUri } from 'expo-auth-session';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { supabase } from '@/lib/supabase';

/**
 * Mảng xác thực trước đây không có repo nên 2 màn (login, settings) gọi thẳng `supabase.auth`,
 * phá quy ước "chỉ src/data đụng tới Supabase". Gom vào đây — đặc biệt là luồng Google OAuth: màn
 * hình không cần biết tới PKCE / đổi mã lấy phiên, chỉ cần gọi 1 hàm.
 */
export const authRepo = {
  /**
   * Mở trình duyệt cho Google OAuth rồi đổi mã trả về lấy phiên đăng nhập.
   * Trả về `false` khi người dùng tự đóng trình duyệt (không phải lỗi, không cần báo gì).
   */
  async signInWithGoogle(): Promise<boolean> {
    const redirectTo = makeRedirectUri({ scheme: 'chitieunha', path: '/' });
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, skipBrowserRedirect: true },
    });
    if (error) throw error;
    if (!data?.url) throw new Error('Không lấy được đường dẫn đăng nhập từ Supabase.');

    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type !== 'success' || !result.url) return false;

    const { queryParams } = Linking.parse(result.url);
    const code = queryParams?.code;
    if (typeof code !== 'string') throw new Error('Thiếu mã xác thực trong đường dẫn trả về.');

    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
    if (exchangeError) throw exchangeError;
    return true;
  },

  async signOut(): Promise<void> {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  },

  async getSession(): Promise<Session | null> {
    const { data } = await supabase.auth.getSession();
    return data.session;
  },

  /** Trả về hàm huỷ đăng ký — useAuth gọi trong cleanup của useEffect. */
  onAuthStateChange(callback: (session: Session | null) => void): () => void {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => callback(session));
    return () => data.subscription.unsubscribe();
  },
};
