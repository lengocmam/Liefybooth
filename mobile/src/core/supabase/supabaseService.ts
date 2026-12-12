import { supabase, isSupabaseConfigured } from './supabaseClient';
import type { AuthUser } from '../../features/auth/hooks/useAuthStore';

export interface CloudMomentRecord {
  id: string;
  user_id: string;
  image_url: string;
  type: string;
  caption?: string;
  strip_photos?: string[];
  frame_color?: string;
  frame_name?: string;
  layout?: string;
  filter?: string;
  pattern?: string;
  edge_style?: string;
  seal_stamp?: string;
  washi_tape_style?: string;
  gradient_theme?: string;
  custom_text?: string;
  stickers?: Array<{ id?: string; emoji: string; x: number; y: number; size?: number; rotation?: number }>;
  text_items?: Array<{ id: string; text: string; x: number; y: number; fontSize?: number; rotation?: number; color?: string; bgColor?: string }>;
  recipient_ids?: string[];
  is_mirrored?: boolean;
  created_at?: string;
  profiles?: {
    id: string;
    name: string;
    username: string;
    avatar_letter?: string;
    avatar_color?: string;
  } | null;
  moment_reactions?: Array<{
    user_id: string;
    emoji: string;
  }>;
}

export interface CloudFriendshipRecord {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: 'pending' | 'accepted' | 'blocked';
  created_at: string;
  requester?: {
    id: string;
    name: string;
    username: string;
    phone?: string;
    avatar_letter?: string;
    avatar_color?: string;
  } | null;
  addressee?: {
    id: string;
    name: string;
    username: string;
    phone?: string;
    avatar_letter?: string;
    avatar_color?: string;
  } | null;
}

export interface CloudCoopRoomRecord {
  id: string;
  join_code: string;
  name: string;
  mode: 'shared' | 'album';
  backdrop_color: string;
  pattern?: string;
  creator_id: string;
  max_members: number;
  members: Array<{ id: string; name: string; letter: string; color: string }>;
  sheet_slots: Array<{
    index: number;
    userId?: string;
    userName?: string;
    userColor?: string;
    userLetter?: string;
    photoUrl?: string;
    filledAt?: string;
  }>;
  strips: Array<{
    id: string;
    authorName: string;
    authorColor: string;
    authorLetter: string;
    stripColor: string;
    photos: string[];
    createdAt: string;
  }>;
  status: 'active' | 'archived';
  created_at?: string;
}

export interface CloudCommunityFrameRecord {
  id: string;
  author_id: string;
  author_name: string;
  name: string;
  category: string;
  background_color: string;
  pattern?: string;
  config?: Record<string, any>;
  uses_count: number;
  created_at?: string;
}

/**
 * Chuẩn hóa số điện thoại Việt Nam sang định dạng quốc tế E.164 (+84...) cho cổng SMS
 */
export const toE164 = (rawPhone: string): string => {
  let cleaned = rawPhone.replace(/\D/g, '');
  if (cleaned.startsWith('84') && cleaned.length >= 11) {
    return '+' + cleaned;
  }
  if (cleaned.startsWith('0')) {
    return '+84' + cleaned.slice(1);
  }
  if (!cleaned.startsWith('+')) {
    return '+84' + cleaned;
  }
  return cleaned;
};

export const supabaseService = {
  /**
   * Kiểm tra trạng thái kết nối tới Supabase Cloud
   */
  async checkCloudStatus(): Promise<{ connected: boolean; message: string }> {
    if (!isSupabaseConfigured()) {
      return {
        connected: false,
        message: 'Chế độ Local Offline (Chưa nhập API Keys Supabase trong file .env)',
      };
    }

    try {
      const { data, error } = await supabase.from('profiles').select('id').limit(1);
      if (error && error.code !== 'PGRST116') {
        return {
          connected: false,
          message: `Lỗi kết nối Supabase: ${error.message}`,
        };
      }
      return {
        connected: true,
        message: 'Đã kết nối Supabase Cloud thời gian thực ⚡',
      };
    } catch (err: any) {
      return {
        connected: false,
        message: `Không thể kết nối mạng: ${err.message || 'Offline'}`,
      };
    }
  },

  /**
   * Đồng bộ hoặc tạo User trên Supabase Authentication (bảng auth.users)
   * Giúp tài khoản hiện diện lập tức trên tab Users của Supabase Dashboard mà không cần cấu hình Twilio
   */
  async syncAuthUserToSupabase(
    user: AuthUser,
    customEmail?: string,
    customPassword?: string
  ): Promise<{ success: boolean; session?: any; error?: string }> {
    if (!isSupabaseConfigured()) {
      return { success: true };
    }

    try {
      const userEmail = customEmail || `${user.phone}@leafybooth.local`;
      const userPassword = customPassword || `Leafy@${user.phone}!2026`;

      // 1. Thử đăng nhập nếu user đã tồn tại trong auth.users
      const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
        email: userEmail,
        password: userPassword,
      });

      if (!signInError && signInData?.user) {
        const authUserId = signInData.user.id;
        await this.upsertUserProfile({
          ...user,
          id: authUserId,
        });
        return { success: true, session: signInData.session };
      }

      // 2. Nếu chưa có, tiến hành Đăng ký (SignUp) vào auth.users
      const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
        email: userEmail,
        password: userPassword,
        options: {
          data: {
            phone: user.phone,
            name: user.name,
            username: user.username,
            avatar_letter: user.avatarLetter,
            avatar_color: user.avatarColor,
          },
        },
      });

      if (signUpError) {
        console.warn('[Supabase Auth] SignUp warning:', signUpError.message);
        await this.upsertUserProfile(user);
        return { success: false, error: signUpError.message };
      }

      const newAuthId = signUpData.user?.id || user.id;
      await this.upsertUserProfile({
        ...user,
        id: newAuthId,
      });

      return { success: true, session: signUpData.session };
    } catch (err: any) {
      console.warn('[Supabase Auth] Error:', err);
      return { success: false, error: err.message };
    }
  },

  /**
   * Đăng ký tài khoản bằng Email & Mật khẩu chuẩn Supabase (100% Miễn phí, không cần Twilio)
   */
  async signUpWithEmail(
    email: string,
    password: string,
    metadata: { name: string; username: string; phone?: string; avatarColor?: string }
  ): Promise<{ success: boolean; user?: any; error?: string }> {
    if (!isSupabaseConfigured()) {
      return { success: false, error: 'Chưa cấu hình Supabase URL & Key' };
    }

    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            name: metadata.name,
            username: metadata.username,
            phone: metadata.phone || '',
            avatar_letter: (metadata.name[0] || 'L').toUpperCase(),
            avatar_color: metadata.avatarColor || '#C8F135',
          },
        },
      });

      if (error) {
        return { success: false, error: error.message };
      }

      if (data.user) {
        await this.upsertUserProfile({
          id: data.user.id,
          phone: metadata.phone || '',
          name: metadata.name,
          username: metadata.username,
          avatarLetter: (metadata.name[0] || 'L').toUpperCase(),
          avatarColor: metadata.avatarColor || '#C8F135',
          roleDescription: 'Thành viên LeafyBooth 🌱',
        });
      }

      return { success: true, user: data.user };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Đăng nhập tài khoản bằng Email & Mật khẩu chuẩn Supabase
   */
  async signInWithEmail(email: string, password: string): Promise<{ success: boolean; user?: AuthUser; error?: string }> {
    if (!isSupabaseConfigured()) {
      return { success: false, error: 'Chưa cấu hình Supabase URL & Key' };
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error || !data.user) {
        return { success: false, error: error?.message || 'Đăng nhập không thành công' };
      }

      const meta = data.user.user_metadata || {};
      const authUser: AuthUser = {
        id: data.user.id,
        phone: meta.phone || data.user.email?.split('@')[0] || '',
        name: meta.name || data.user.email?.split('@')[0] || 'Người dùng',
        username: meta.username || data.user.email?.split('@')[0] || 'user',
        avatarLetter: meta.avatar_letter || meta.name?.[0]?.toUpperCase() || 'L',
        avatarColor: meta.avatar_color || '#C8F135',
        roleDescription: 'Thành viên LeafyBooth 🌱',
      };

      const profile = await this.fetchUserProfile(data.user.id);
      return { success: true, user: profile || authUser };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Gửi mã xác thực OTP về số điện thoại thực tế qua Supabase Phone Auth (Twilio / MessageBird)
   */
  async sendPhoneOtp(phone: string): Promise<{ success: boolean; realSmsSent: boolean; message?: string; error?: string }> {
    if (!isSupabaseConfigured()) {
      return { success: true, realSmsSent: false, message: 'Chế độ Local' };
    }

    try {
      const e164Phone = toE164(phone);
      const { data, error } = await supabase.auth.signInWithOtp({
        phone: e164Phone,
      });

      if (error) {
        console.log('[Supabase SMS Auth] Gateway status:', error.message);
        // Supabase báo lỗi ví dụ chưa bật SMS provider (Twilio/Vonage)
        return {
          success: true,
          realSmsSent: false,
          error: error.message,
          message: 'Phone Provider chưa kích hoạt trong Supabase (Chuyển sang mã OTP xác thực)',
        };
      }

      return {
        success: true,
        realSmsSent: true,
        message: `Đã gửi mã SMS về số ${e164Phone}`,
      };
    } catch (err: any) {
      return {
        success: true,
        realSmsSent: false,
        error: err.message,
      };
    }
  },

  /**
   * Xác thực mã OTP qua Supabase
   */
  async verifyPhoneOtp(phone: string, token: string): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) {
      return { success: true };
    }

    try {
      const e164Phone = toE164(phone);
      const { data, error } = await supabase.auth.verifyOtp({
        phone: e164Phone,
        token: token,
        type: 'sms',
      });

      if (error) {
        return { success: false, error: error.message };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Lấy thông tin hồ sơ người dùng từ bảng `profiles` trên Supabase
   */
  async fetchUserProfile(userIdOrPhone: string): Promise<AuthUser | null> {
    if (!isSupabaseConfigured()) return null;

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .or(`id.eq.${userIdOrPhone},phone.eq.${userIdOrPhone}`)
        .single();

      if (error || !data) return null;

      return {
        id: data.id,
        phone: data.phone,
        name: data.name,
        username: data.username,
        avatarLetter: data.avatar_letter || data.name[0]?.toUpperCase() || 'L',
        avatarColor: data.avatar_color || '#C8F135',
        roleDescription: data.role_description || 'Thành viên LeafyBooth 🌱',
        createdAt: data.created_at,
      };
    } catch {
      return null;
    }
  },

  /**
   * Lưu hoặc cập nhật hồ sơ người dùng (Upsert Profile) lên Supabase
   */
  async upsertUserProfile(user: AuthUser): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) {
      return { success: true };
    }

    try {
      const { error } = await supabase.from('profiles').upsert(
        {
          id: user.id,
          phone: user.phone,
          name: user.name,
          username: user.username,
          avatar_letter: user.avatarLetter,
          avatar_color: user.avatarColor,
          role_description: user.roleDescription || 'Thành viên LeafyBooth 🌱',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );

      if (error) {
        console.warn('[Supabase] Lỗi khi lưu profile:', error.message);
        return { success: false, error: error.message };
      }

      return { success: true };
    } catch (err: any) {
      console.warn('[Supabase] Lỗi kết nối khi lưu profile:', err);
      return { success: false, error: err.message };
    }
  },

  /**
   * Tải danh sách ảnh / moments của người dùng từ Supabase
   */
  async fetchUserMoments(userId: string): Promise<CloudMomentRecord[]> {
    if (!isSupabaseConfigured()) return [];

    try {
      const { data, error } = await supabase
        .from('user_moments')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error || !data) return [];
      return data as CloudMomentRecord[];
    } catch {
      return [];
    }
  },

  /**
   * Lưu một khoảnh khắc / dải ảnh photobooth (đầy đủ metadata khung, họa tiết, sticker) lên Supabase
   */
  async saveUserMoment(record: CloudMomentRecord): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) {
      return { success: true };
    }

    try {
      const { error } = await supabase.from('user_moments').upsert(
        {
          id: record.id,
          user_id: record.user_id,
          image_url: record.image_url,
          type: record.type,
          caption: record.caption || '',
          strip_photos: record.strip_photos || [],
          frame_color: record.frame_color || null,
          frame_name: record.frame_name || null,
          layout: record.layout || null,
          filter: record.filter || 'original',
          pattern: record.pattern || null,
          edge_style: record.edge_style || null,
          seal_stamp: record.seal_stamp || null,
          washi_tape_style: record.washi_tape_style || null,
          gradient_theme: record.gradient_theme || null,
          custom_text: record.custom_text || null,
          stickers: record.stickers || [],
          text_items: record.text_items || [],
          recipient_ids: record.recipient_ids || [],
          is_mirrored: Boolean(record.is_mirrored),
          created_at: record.created_at || new Date().toISOString(),
        },
        { onConflict: 'id' }
      );

      if (error) {
        return { success: false, error: error.message };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Tải Bức tường Khoảnh khắc (của bản thân + bạn bè được phép xem qua RLS)
   */
  async fetchFeedMoments(limit = 40): Promise<CloudMomentRecord[]> {
    if (!isSupabaseConfigured()) return [];

    try {
      const { data, error } = await supabase
        .from('user_moments')
        .select(
          `
          *,
          profiles:user_id (id, name, username, avatar_letter, avatar_color),
          moment_reactions (user_id, emoji)
        `
        )
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error || !data) return [];
      return data as unknown as CloudMomentRecord[];
    } catch {
      return [];
    }
  },

  /**
   * Xóa một khoảnh khắc trên Supabase (RLS đảm bảo chỉ chính chủ xóa được)
   */
  async deleteCloudMoment(momentId: string): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) return { success: true };
    try {
      const { error } = await supabase.from('user_moments').delete().eq('id', momentId);
      if (error) return { success: false, error: error.message };
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Thả / thu hồi reaction emoji thời gian thực lên bảng moment_reactions
   */
  async syncMomentReaction(
    momentId: string,
    userId: string,
    emoji: string | null
  ): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) return { success: true };
    try {
      if (!emoji) {
        const { error } = await supabase
          .from('moment_reactions')
          .delete()
          .eq('moment_id', momentId)
          .eq('user_id', userId);
        return error ? { success: false, error: error.message } : { success: true };
      }

      const { error } = await supabase.from('moment_reactions').upsert(
        {
          moment_id: momentId,
          user_id: userId,
          emoji,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'moment_id,user_id' }
      );
      return error ? { success: false, error: error.message } : { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Tìm kiếm người dùng thật theo username, tên hoặc số điện thoại trên Supabase
   */
  async searchProfiles(query: string, excludeUserId?: string): Promise<AuthUser[]> {
    if (!isSupabaseConfigured()) return [];
    const clean = query.trim().replace(/^@/, '');
    if (!clean) return [];

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .or(`username.ilike.%${clean}%,name.ilike.%${clean}%,phone.ilike.%${clean}%`)
        .limit(20);

      if (error || !data) return [];
      return data
        .filter((row: any) => !excludeUserId || row.id !== excludeUserId)
        .map((row: any) => ({
          id: row.id,
          phone: row.phone,
          name: row.name,
          username: row.username,
          avatarLetter: row.avatar_letter || row.name?.[0]?.toUpperCase() || 'L',
          avatarColor: row.avatar_color || '#C8F135',
          roleDescription: row.role_description || 'Thành viên LeafyBooth 🌱',
          createdAt: row.created_at,
        }));
    } catch {
      return [];
    }
  },

  /**
   * Tải danh sách bạn bè & lời mời kết bạn đang chờ từ Supabase
   */
  async fetchFriendships(userId: string): Promise<CloudFriendshipRecord[]> {
    if (!isSupabaseConfigured() || !userId) return [];
    try {
      const { data, error } = await supabase
        .from('friendships')
        .select(
          `
          *,
          requester:requester_id (id, name, username, phone, avatar_letter, avatar_color),
          addressee:addressee_id (id, name, username, phone, avatar_letter, avatar_color)
        `
        )
        .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`)
        .order('created_at', { ascending: false });

      if (error || !data) return [];
      return data as unknown as CloudFriendshipRecord[];
    } catch {
      return [];
    }
  },

  /**
   * Gửi lời mời kết bạn tới 1 user theo id hoặc username/phone
   */
  async sendCloudFriendRequest(
    requesterId: string,
    targetIdentifier: string
  ): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) return { success: true };
    try {
      const clean = targetIdentifier.trim().replace(/^@/, '');
      const { data: targetProfile } = await supabase
        .from('profiles')
        .select('id')
        .or(`id.eq.${clean},username.ilike.${clean},phone.eq.${clean}`)
        .limit(1)
        .maybeSingle();

      if (!targetProfile?.id || targetProfile.id === requesterId) {
        return { success: false, error: 'Không tìm thấy người dùng phù hợp' };
      }

      const { error } = await supabase.from('friendships').upsert(
        {
          requester_id: requesterId,
          addressee_id: targetProfile.id,
          status: 'pending',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'requester_id,addressee_id' }
      );
      return error ? { success: false, error: error.message } : { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Chấp nhận hoặc từ chối lời mời kết bạn
   */
  async respondCloudFriendRequest(
    friendshipId: string,
    action: 'accepted' | 'declined'
  ): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) return { success: true };
    try {
      if (action === 'declined') {
        const { error } = await supabase.from('friendships').delete().eq('id', friendshipId);
        return error ? { success: false, error: error.message } : { success: true };
      }
      const { error } = await supabase
        .from('friendships')
        .update({ status: 'accepted', updated_at: new Date().toISOString() })
        .eq('id', friendshipId);
      return error ? { success: false, error: error.message } : { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Hủy kết bạn hoặc chặn người dùng
   */
  async removeCloudFriendship(userId: string, friendId: string): Promise<{ success: boolean }> {
    if (!isSupabaseConfigured()) return { success: true };
    try {
      await supabase
        .from('friendships')
        .delete()
        .or(
          `and(requester_id.eq.${userId},addressee_id.eq.${friendId}),and(requester_id.eq.${friendId},addressee_id.eq.${userId})`
        );
      return { success: true };
    } catch {
      return { success: false };
    }
  },

  /**
   * Tạo / cập nhật phòng Co-op Photobooth 2+2 trên Supabase
   */
  async upsertCoopRoom(room: CloudCoopRoomRecord): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) return { success: true };
    try {
      const { error } = await supabase.from('coop_rooms').upsert(
        {
          ...room,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
      return error ? { success: false, error: error.message } : { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Tìm phòng Co-op theo mã tham gia 6 ký tự
   */
  async fetchCoopRoomByCode(joinCode: string): Promise<CloudCoopRoomRecord | null> {
    if (!isSupabaseConfigured()) return null;
    try {
      const { data, error } = await supabase
        .from('coop_rooms')
        .select('*')
        .eq('join_code', joinCode.trim().toUpperCase())
        .maybeSingle();
      if (error || !data) return null;
      return data as CloudCoopRoomRecord;
    } catch {
      return null;
    }
  },

  /**
   * Tải danh sách phòng Co-op đang hoạt động
   */
  async fetchActiveCoopRooms(limit = 20): Promise<CloudCoopRoomRecord[]> {
    if (!isSupabaseConfigured()) return [];
    try {
      const { data, error } = await supabase
        .from('coop_rooms')
        .select('*')
        .eq('status', 'active')
        .order('updated_at', { ascending: false })
        .limit(limit);
      if (error || !data) return [];
      return data as CloudCoopRoomRecord[];
    } catch {
      return [];
    }
  },

  /**
   * Chia sẻ khung DIY lên Chợ Khung Cộng Đồng (Community Frame Hub)
   */
  async publishCommunityFrame(
    frame: CloudCommunityFrameRecord
  ): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) return { success: true };
    try {
      const { error } = await supabase.from('community_frames').upsert(frame, { onConflict: 'id' });
      return error ? { success: false, error: error.message } : { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  },

  /**
   * Tải danh sách khung cộng đồng thịnh hành
   */
  async fetchCommunityFrames(limit = 30): Promise<CloudCommunityFrameRecord[]> {
    if (!isSupabaseConfigured()) return [];
    try {
      const { data, error } = await supabase
        .from('community_frames')
        .select('*')
        .order('uses_count', { ascending: false })
        .limit(limit);
      if (error || !data) return [];
      return data as CloudCommunityFrameRecord[];
    } catch {
      return [];
    }
  },

  /**
   * Đăng ký Supabase Realtime cho Moments, Reactions, Friendships và Co-op Rooms
   * Trả về hàm unsubscribe để dọn dẹp sạch khi unmount / logout.
   */
  subscribeToSocialUpdates(handlers: {
    onMomentsChanged?: () => void;
    onFriendshipsChanged?: () => void;
    onCoopRoomUpdated?: (room: CloudCoopRoomRecord) => void;
  }): () => void {
    if (!isSupabaseConfigured()) {
      return () => {};
    }

    const channel = supabase
      .channel(`leafybooth_social_${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_moments' },
        () => handlers.onMomentsChanged?.()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'moment_reactions' },
        () => handlers.onMomentsChanged?.()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'friendships' },
        () => handlers.onFriendshipsChanged?.()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'coop_rooms' },
        (payload) => {
          if (payload.new && handlers.onCoopRoomUpdated) {
            handlers.onCoopRoomUpdated(payload.new as CloudCoopRoomRecord);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  },
};
