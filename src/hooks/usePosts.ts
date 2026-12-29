import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { postRepo, type CreatePostInput } from '@/data';
import type { Post, ReactionEmoji } from '@/types';

import { useAuth } from './useAuth';

export function useFeed() {
  return useQuery({ queryKey: ['feed'], queryFn: postRepo.getFeed });
}

export function useMyPosts() {
  return useQuery({ queryKey: ['myPosts'], queryFn: postRepo.getMyPosts });
}

export function useFriendPosts(friendId: string) {
  return useQuery({
    queryKey: ['friendPosts', friendId],
    queryFn: () => postRepo.getPostsByFriend(friendId),
    enabled: !!friendId,
  });
}

export function usePost(postId: string) {
  return useQuery({
    queryKey: ['post', postId],
    queryFn: async () => (await postRepo.getPost(postId)) ?? null,
    enabled: !!postId,
  });
}

export function useCreatePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreatePostInput) => postRepo.createPost(input),
    onSuccess: (post) => {
      queryClient.invalidateQueries({ queryKey: ['myPosts'] });
      // Bài EXPENSE tạo luôn 1 khoản chi đi kèm (create_post RPC) — không báo cho các query này
      // biết là cũ rồi, màn Chi tiêu vẫn hiện tổng tiền từ TRƯỚC khi đăng, có thể sai tới 30s
      // (bằng đúng staleTime mặc định) cho tới lần tải lại tự nhiên kế tiếp.
      if (post.postType === 'EXPENSE') {
        queryClient.invalidateQueries({ queryKey: ['transactions'] });
        queryClient.invalidateQueries({ queryKey: ['currentCycle'] });
        queryClient.invalidateQueries({ queryKey: ['categoryUsageCounts'] });
      }
    },
  });
}

type UpdatePostPatch = Partial<Pick<Post, 'amount' | 'content' | 'privacy' | 'selectedFriendIds'>> & {
  categoryId?: string;
};

export function useUpdatePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ postId, patch }: { postId: string; patch: UpdatePostPatch }) =>
      postRepo.updatePost(postId, patch),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['post', variables.postId] });
      queryClient.invalidateQueries({ queryKey: ['myPosts'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['transaction'] });
      queryClient.invalidateQueries({ queryKey: ['currentCycle'] });
    },
  });
}

export function useDeletePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (postId: string) => postRepo.deletePost(postId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['myPosts'] });
      queryClient.invalidateQueries({ queryKey: ['feed'] });
      // Xoá bài kéo theo khoản chi đi kèm (expenseRepo lọc theo post.deletedAt).
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['transaction'] });
      queryClient.invalidateQueries({ queryKey: ['currentCycle'] });
    },
  });
}

export function useMarkPostViewed() {
  return useMutation({
    mutationFn: (postId: string) => postRepo.markViewed(postId),
  });
}

type ReactMutationContext = { feed?: Post[]; myPosts?: Post[]; post?: Post } | undefined;

export function useReactToPost() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const myUserId = session?.user.id;

  function patchPost(post: Post, postId: string, emoji: ReactionEmoji): Post {
    if (post.id !== postId || !myUserId) return post;
    const isUnreacting = post.myReaction === emoji;
    const reactions = post.reactions.filter((r) => r.userId !== myUserId);
    if (!isUnreacting) {
      reactions.push({ userId: myUserId, userName: 'Bạn', emoji, createdAt: new Date().toISOString() });
    }
    return { ...post, myReaction: isUnreacting ? undefined : emoji, reactions };
  }

  return useMutation({
    mutationFn: ({ postId, emoji }: { postId: string; emoji: ReactionEmoji }) =>
      postRepo.reactToPost(postId, emoji),
    // Vá ngay trên cache lúc bấm (không chờ server) để nút phản hồi tức thì — reactToPost vẫn
    // chạy ngầm, onSuccess thay bằng dữ liệu thật, onError hoàn lại nếu thất bại.
    onMutate: async ({ postId, emoji }) => {
      if (!myUserId) return undefined;
      // Huỷ các lần tải đang chạy dở, không thì kết quả cũ về sau sẽ ghi đè mất bản vá lạc quan.
      await Promise.all([
        queryClient.cancelQueries({ queryKey: ['feed'] }),
        queryClient.cancelQueries({ queryKey: ['myPosts'] }),
        queryClient.cancelQueries({ queryKey: ['post', postId] }),
      ]);
      const previous: ReactMutationContext = {
        feed: queryClient.getQueryData<Post[]>(['feed']),
        myPosts: queryClient.getQueryData<Post[]>(['myPosts']),
        post: queryClient.getQueryData<Post>(['post', postId]),
      };

      queryClient.setQueryData<Post[]>(['feed'], (old) => old?.map((p) => patchPost(p, postId, emoji)));
      queryClient.setQueryData<Post[]>(['myPosts'], (old) => old?.map((p) => patchPost(p, postId, emoji)));
      queryClient.setQueryData<Post>(['post', postId], (old) => (old ? patchPost(old, postId, emoji) : old));

      return previous;
    },
    onError: (_err, variables, context) => {
      if (!context) return;
      queryClient.setQueryData(['feed'], context.feed);
      queryClient.setQueryData(['myPosts'], context.myPosts);
      queryClient.setQueryData(['post', variables.postId], context.post);
    },
    // reactToPost đã trả về bài đã cập nhật — vá đúng 1 bài trong cache thay vì tải lại cả feed
    // (feed có thể cả chục bài, mỗi bài kèm 1 ảnh phải xin signed URL lại).
    onSuccess: (updatedPost) => {
      queryClient.setQueryData<Post[]>(['feed'], (old) =>
        old?.map((p) => (p.id === updatedPost.id ? updatedPost : p))
      );
      queryClient.setQueryData<Post[]>(['myPosts'], (old) =>
        old?.map((p) => (p.id === updatedPost.id ? updatedPost : p))
      );
      queryClient.setQueryData(['post', updatedPost.id], updatedPost);
    },
  });
}
