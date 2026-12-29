import { resolveSignedUrls } from '@/lib/signedUrlCache';
import { supabase } from '@/lib/supabase';
import type { Conversation, Message } from '@/types';
import type { MessageInsert, MessageRow, MyConversationRow } from '@/types/database';

const BUCKET = 'post-images';
const SIGNED_URL_TTL_SECONDS = 3600;
export const MESSAGES_PAGE_SIZE = 50;

async function requireUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw error ?? new Error('Chưa đăng nhập.');
  return data.user.id;
}

function mapConversation(row: MyConversationRow): Conversation {
  return {
    id: row.conversation_id,
    friend: {
      id: row.friend_id,
      displayName: row.friend_display_name,
      username: row.friend_username,
      avatarUrl: row.friend_avatar_url ?? undefined,
    },
    lastMessageAt: row.last_message_at,
    lastMessagePreview: row.last_message_preview ?? undefined,
    unreadCount: Number(row.unread_count),
  };
}

type ReferencedPostEmbed = {
  image_url: string;
  image_thumbnail_url: string | null;
  amount: number;
  content: string | null;
} | null;
type MessageQueryRow = MessageRow & { referenced_post: ReferencedPostEmbed };

const MESSAGE_SELECT =
  'id, conversation_id, sender_id, message_type, content, referenced_post_id, sent_at, delivered_at, seen_at, deleted_at, referenced_post:posts(image_url, image_thumbnail_url, amount, content)';

function mapMessage(row: MessageQueryRow, imageUrlByPath: Map<string, string>): Message {
  let referencedPost: Message['referencedPost'];
  if (row.referenced_post_id) {
    referencedPost = row.referenced_post
      ? {
          imageUrl: imageUrlByPath.get(row.referenced_post.image_url) ?? row.referenced_post.image_url,
          imageThumbnailUrl: row.referenced_post.image_thumbnail_url
            ? imageUrlByPath.get(row.referenced_post.image_thumbnail_url)
            : undefined,
          imagePath: row.referenced_post.image_url,
          imageThumbnailPath: row.referenced_post.image_thumbnail_url ?? undefined,
          amount: row.referenced_post.amount,
          content: row.referenced_post.content ?? undefined,
        }
      : null;
  }

  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    messageType: row.message_type,
    content: row.content ?? undefined,
    referencedPost,
    sentAt: row.sent_at,
    status: row.seen_at ? 'SEEN' : row.delivered_at ? 'DELIVERED' : 'SENT',
  };
}

/** 1 request cho cả loạt ảnh đính kèm (gốc + thumbnail), thay vì 1 request riêng mỗi tin nhắn. */
async function mapMessages(rows: MessageQueryRow[]): Promise<Message[]> {
  const paths = rows.flatMap((r) =>
    r.referenced_post ? [r.referenced_post.image_url, ...(r.referenced_post.image_thumbnail_url ? [r.referenced_post.image_thumbnail_url] : [])] : []
  );
  const imageUrlByPath = await resolveSignedUrls(BUCKET, paths, SIGNED_URL_TTL_SECONDS);
  return rows.map((row) => mapMessage(row, imageUrlByPath));
}

export type SendMessageInput = {
  conversationId: string;
  content: string;
  referencedPostId?: string;
};

export const messageRepo = {
  async getConversations(): Promise<Conversation[]> {
    const { data, error } = await supabase.rpc('get_my_conversations');
    if (error) throw error;
    return data.map(mapConversation);
  },

  /** Trả về hội thoại với bạn này — tạo mới nếu đây là lần đầu nhắn. Chỉ nhắn được cho bạn bè. */
  async getOrCreateConversationWithFriend(friendId: string): Promise<Conversation> {
    const { data: conversationId, error } = await supabase.rpc('get_or_create_conversation_with_friend', {
      p_friend_id: friendId,
    });
    if (error) throw error;

    const { data: profiles, error: profileError } = await supabase.rpc('get_public_profile', { p_user_id: friendId });
    if (profileError) throw profileError;
    const profile = profiles[0];

    return {
      id: conversationId,
      friend: profile
        ? {
            id: profile.user_id,
            displayName: profile.display_name,
            username: profile.username,
            avatarUrl: profile.avatar_url ?? undefined,
          }
        : { id: friendId, displayName: 'Người dùng', username: 'nguoi_dung' },
      lastMessageAt: new Date().toISOString(),
      unreadCount: 0,
    };
  },

  /**
   * Tải tối đa `MESSAGES_PAGE_SIZE` tin nhắn gần nhất (hoặc cũ hơn mốc `before`, dùng để tải thêm
   * tin cũ) — trước đây tải hết toàn bộ lịch sử 1 lần, hội thoại càng dài càng chậm mở. Chỉ đánh
   * dấu đã đọc ở lần tải đầu (không có `before`) — tải thêm tin cũ không tính là "vừa xem tin mới".
   *
   * Trả về MỚI NHẤT TRƯỚC (giống thứ tự DB trả) để khớp FlatList `inverted` ở màn chat: phần tử
   * đầu mảng vẽ ở dưới cùng, nên mở chat là thấy ngay tin mới nhất, khỏi cần tự cuộn.
   */
  async getMessages(conversationId: string, before?: string): Promise<Message[]> {
    const myUserId = await requireUserId();

    let query = supabase
      .from('messages')
      .select(MESSAGE_SELECT)
      .eq('conversation_id', conversationId)
      .is('deleted_at', null)
      .order('sent_at', { ascending: false })
      .limit(MESSAGES_PAGE_SIZE);
    if (before) query = query.lt('sent_at', before);

    const { data, error } = await query.overrideTypes<MessageQueryRow[], { merge: false }>();
    if (error) throw error;

    if (!before) {
      void supabase
        .from('conversation_members')
        .update({ last_read_at: new Date().toISOString() })
        .eq('conversation_id', conversationId)
        .eq('user_id', myUserId);
    }

    return mapMessages(data);
  },

  /** 1 tin nhắn duy nhất (đã join đủ thông tin bài đính kèm) — dùng để thêm tin mới vào cache mà không phải tải lại cả danh sách. */
  async getMessageById(messageId: string): Promise<Message> {
    const { data, error } = await supabase
      .from('messages')
      .select(MESSAGE_SELECT)
      .eq('id', messageId)
      .single()
      .overrideTypes<MessageQueryRow, { merge: false }>();
    if (error) throw error;
    return (await mapMessages([data]))[0];
  },

  async sendMessage(input: SendMessageInput): Promise<Message> {
    const myUserId = await requireUserId();
    const insert: MessageInsert = {
      conversation_id: input.conversationId,
      sender_id: myUserId,
      content: input.content,
      message_type: input.referencedPostId ? 'POST_REPLY' : 'TEXT',
      referenced_post_id: input.referencedPostId,
    };

    const { data, error } = await supabase
      .from('messages')
      .insert(insert)
      .select(MESSAGE_SELECT)
      .single()
      .overrideTypes<MessageQueryRow, { merge: false }>();
    if (error) throw error;

    return (await mapMessages([data]))[0];
  },
};
