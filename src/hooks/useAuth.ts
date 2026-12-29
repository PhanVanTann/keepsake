import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';

import { authRepo } from '@/data';

export function useAuth() {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    authRepo.getSession().then((current) => {
      setSession(current);
      setIsLoading(false);
    });

    return authRepo.onAuthStateChange(setSession);
  }, []);

  return { session, isLoading };
}

export function useSignInWithGoogle() {
  return useMutation({ mutationFn: () => authRepo.signInWithGoogle() });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => authRepo.signOut(),
    // Dọn sạch cache của người vừa đăng xuất, không thì người đăng nhập kế tiếp trên cùng máy có
    // thể thấy thoáng qua dữ liệu của người trước.
    onSuccess: () => queryClient.clear(),
  });
}
