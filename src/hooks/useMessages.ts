import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useEffect } from 'react';

import { messageRepo, MESSAGES_PAGE_SIZE, type SendMessageInput } from '@/data';
import { supabase } from '@/lib/supabase';
import type { Message } from '@/types';

export function useConversations() {
  return useQuery({ queryKey: ['conversations'], queryFn: messageRepo.getConversations });
}

type MessagePages = InfiniteData<Message[], string | undefined>;

/**
 * Chèn 1 tin mới vào trang MỚI NHẤT (pages[0], sắp xếp mới nhất trước). Bỏ qua nếu đã có — tin
 * mình tự gửi về theo cả 2 đường (kết quả mutation + sự kiện realtime), không chặn thì sẽ lặp.
 */
function prependMessage(old: MessagePages | undefined, message: Message): MessagePages | undefined {
  if (!old) return old;
  if (old.pages.some((page) => page.some((m) => m.id === message.id))) return old;
  const [newest = [], ...rest] = old.pages;
  return { ...old, pages: [[message, ...newest], ...rest] };
}

/**
 * Tin nhắn, phân trang từ mới tới cũ + Realtime.
 *
 * Dùng useInfiniteQuery chứ không phải useQuery + tự ghép mảng: useInfiniteQuery tải lại TOÀN BỘ
 * các trang đã tải khi dữ liệu hết hạn, còn cách tự ghép thì mỗi lần tải lại chỉ trả về trang mới
 * nhất — mất sạch phần "tin cũ" người dùng vừa bấm tải thêm.
 */
export function useMessages(conversationId: string) {
  const queryClient = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: ['messages', conversationId],
    queryFn: ({ pageParam }) => messageRepo.getMessages(conversationId, pageParam),
    initialPageParam: undefined as string | undefined,
    // Trang trả về mới-nhất-trước nên phần tử cuối là tin cũ nhất của trang → mốc cho trang kế.
    // Trang chưa đầy nghĩa là đã chạm đáy lịch sử.
    getNextPageParam: (lastPage) =>
      lastPage.length < MESSAGES_PAGE_SIZE ? undefined : lastPage[lastPage.length - 1]?.sentAt,
    enabled: !!conversationId,
  });

  useEffect(() => {
    if (!conversationId) return;
    const channel = supabase
      .channel(`messages:${conversationId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}` },
        async (payload) => {
          try {
            const message = await messageRepo.getMessageById((payload.new as { id: string }).id);
            queryClient.setQueryData<MessagePages>(['messages', conversationId], (old) => prependMessage(old, message));
          } catch {
            queryClient.invalidateQueries({ queryKey: ['messages', conversationId] });
          }
          queryClient.invalidateQueries({ queryKey: ['conversations'] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [conversationId, queryClient]);

  return query;
}

export function useSendMessage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SendMessageInput) => messageRepo.sendMessage(input),
    onSuccess: (sentMessage, variables) => {
      queryClient.setQueryData<MessagePages>(['messages', variables.conversationId], (old) =>
        prependMessage(old, sentMessage)
      );
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    },
  });
}

/** Mở hội thoại với 1 bạn — tự tạo nếu đây là lần đầu nhắn, dùng khi bấm "Nhắn" từ danh sách bạn bè. */
export function useOpenConversationWithFriend() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (friendId: string) => messageRepo.getOrCreateConversationWithFriend(friendId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    },
  });
}

/** Trả lời 1 bài từ bảng tin — tự tìm/tạo hội thoại với tác giả rồi gửi tin kèm tham chiếu bài. */
export function useReplyToPost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      friendId,
      content,
      referencedPostId,
    }: {
      friendId: string;
      content: string;
      referencedPostId?: string;
    }) => {
      const conversation = await messageRepo.getOrCreateConversationWithFriend(friendId);
      return messageRepo.sendMessage({ conversationId: conversation.id, content, referencedPostId });
    },
    // Cũng phải chèn vào cache tin nhắn như useSendMessage — màn chat lúc này chưa mở nên Realtime
    // không giúp được, không chèn thì mở chat trong 30s sau sẽ không thấy tin mình vừa trả lời.
    onSuccess: (sentMessage) => {
      queryClient.setQueryData<MessagePages>(['messages', sentMessage.conversationId], (old) =>
        prependMessage(old, sentMessage)
      );
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    },
  });
}
