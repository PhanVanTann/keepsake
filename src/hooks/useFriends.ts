import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { friendRepo } from '@/data';

export function useFriends() {
  return useQuery({ queryKey: ['friends'], queryFn: friendRepo.getFriends });
}

export function useIncomingFriendRequests() {
  return useQuery({ queryKey: ['friendRequests'], queryFn: friendRepo.getIncomingRequests });
}

export function useRespondToFriendRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ requestId, accept }: { requestId: string; accept: boolean }) =>
      friendRepo.respondToRequest(requestId, accept),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['friendRequests'] });
      queryClient.invalidateQueries({ queryKey: ['friends'] });
    },
  });
}

export function useSendFriendRequest() {
  return useMutation({
    mutationFn: (userId: string) => friendRepo.sendFriendRequest(userId),
  });
}

export function useMyQrCode() {
  return useQuery({ queryKey: ['myQrCode'], queryFn: friendRepo.getMyQrCode, staleTime: 5 * 60_000 });
}

/** Xem trước người mời từ 1 mã mời — dùng chung cho màn /invite/[code] và màn quét QR. */
export function useInvitePreview(code?: string) {
  return useQuery({
    queryKey: ['invitePreview', code],
    queryFn: async () => (await friendRepo.getInvitePreview(code as string)) ?? null,
    enabled: !!code,
  });
}

/**
 * Tìm bạn theo SĐT/email — khớp đúng đủ, nên chỉ bắn request khi đã gõ đủ dài (SĐT/email ngắn nhất
 * cũng ~6 ký tự), tránh gọi server mỗi lần gõ 1 chữ.
 */
export function useSearchByContact(query: string) {
  return useQuery({
    queryKey: ['friendSearch', query],
    queryFn: async () => (await friendRepo.searchByContact(query)) ?? null,
    enabled: query.trim().length >= 6,
  });
}

export function useRedeemInviteCode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => friendRepo.redeemInviteCode(code),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['friends'] });
    },
  });
}

export function useCreateInviteLink() {
  return useMutation({
    mutationFn: () => friendRepo.createInviteLink(),
  });
}
