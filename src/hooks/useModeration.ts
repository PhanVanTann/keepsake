import { useMutation, useQueryClient } from '@tanstack/react-query';

import { moderationRepo } from '@/data';
import type { ReportReason } from '@/types';

export function useReportPost() {
  return useMutation({
    mutationFn: ({ postId, reason }: { postId: string; reason: ReportReason }) =>
      moderationRepo.reportPost(postId, reason),
  });
}

export function useBlockUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => moderationRepo.blockUser(userId),
    onSuccess: (_data, userId) => {
      queryClient.invalidateQueries({ queryKey: ['feed'] });
      queryClient.invalidateQueries({ queryKey: ['friends'] });
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
      // Lưới bài trong hồ sơ bạn bè nay dùng query riêng (không còn lọc từ ['feed']) — bỏ sót chỗ
      // này thì mở lại đúng hồ sơ vừa chặn vẫn thấy bài của họ hiện ra từ cache rồi mới biến mất.
      queryClient.removeQueries({ queryKey: ['friendPosts', userId] });
    },
  });
}
