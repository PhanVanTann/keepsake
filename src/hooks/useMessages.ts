import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { messageRepo, type SendMessageInput } from '@/data';
import { supabase } from '@/lib/supabase';
import type { Message } from '@/types';

export function useConversations() {
  return useQuery({ queryKey: ['conversations'], queryFn: messageRepo.getConversations });
}

function appendMessage(old: Message[] | undefined, message: Message): Message[] {
  if (!old) return [message];
  if (old.some((m) => m.id === message.id)) return old;
  return [...old, message];
}

/** Tin nhắn (tối đa 1 trang gần nhất) + Realtime: bên kia gửi là tự thêm vào, không tải lại cả danh sách. */
export function useMessages(conversationId: string) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['messages', conversationId],
    queryFn: () => messageRepo.getMessages(conversationId),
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
            queryClient.setQueryData<Message[]>(['messages', conversationId], (old) => appendMessage(old, message));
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

/** Tải thêm tin nhắn cũ hơn (vuốt lên đầu đoạn chat) — chỉ chèn thêm, không tải lại trang đang có. */
export function useLoadOlderMessages(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const current = queryClient.getQueryData<Message[]>(['messages', conversationId]) ?? [];
      const oldest = current[0];
      if (!oldest) return [];
      return messageRepo.getMessages(conversationId, oldest.sentAt);
    },
    onSuccess: (olderMessages) => {
      if (olderMessages.length === 0) return;
      queryClient.setQueryData<Message[]>(['messages', conversationId], (old) => [...olderMessages, ...(old ?? [])]);
    },
  });
}

export function useSendMessage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SendMessageInput) => messageRepo.sendMessage(input),
    onSuccess: (sentMessage, variables) => {
      queryClient.setQueryData<Message[]>(['messages', variables.conversationId], (old) => appendMessage(old, sentMessage));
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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
    },
  });
}
