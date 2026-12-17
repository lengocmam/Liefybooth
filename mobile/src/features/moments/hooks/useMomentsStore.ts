import { create } from 'zustand';
import { Alert } from 'react-native';
import { leafyStorage } from '../../../core/utils/leafyStorage';
import { isSupabaseConfigured } from '../../../core/supabase/supabaseClient';
import { supabaseService, CloudMomentRecord } from '../../../core/supabase/supabaseService';
import { uploadLocalImage, uploadStripPhotos } from '../../../core/supabase/mediaUploadService';
import { widgetBridge } from '../../../core/widget/widgetBridge';
import { checkCanPostMoment, recordMomentPosted } from '../../../core/utils/rateLimiter';

function formatRelativeTime(isoDate?: string): string {
  if (!isoDate) return 'Vừa xong';
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Vừa xong';
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ngày trước`;
  const d = new Date(isoDate);
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

function mapCloudMomentToLocal(row: CloudMomentRecord, currentUserId: string): MomentItem {
  const reactionsMap: Record<string, number> = {};
  const userReactionsMap: Record<string, string> = {};
  let myReaction: string | undefined;

  (row.moment_reactions || []).forEach((r) => {
    reactionsMap[r.emoji] = (reactionsMap[r.emoji] || 0) + 1;
    userReactionsMap[r.user_id] = r.emoji;
    if (r.user_id === currentUserId) myReaction = r.emoji;
  });

  const stripArr = Array.isArray(row.strip_photos) && row.strip_photos.length > 0
    ? row.strip_photos
    : undefined;

  return {
    id: row.id,
    senderId: row.user_id,
    senderName: row.profiles?.name || (row.user_id === currentUserId ? 'Bạn' : 'Bạn bè'),
    senderColor: row.profiles?.avatar_color || '#C8F135',
    senderLetter: row.profiles?.avatar_letter || row.profiles?.name?.[0]?.toUpperCase() || 'L',
    timestamp: row.created_at || new Date().toISOString(),
    timeAgo: formatRelativeTime(row.created_at),
    caption: row.caption || '',
    photoUrl: row.image_url,
    stripPhotos: stripArr,
    frameColor: row.frame_color || undefined,
    frameName: row.frame_name || undefined,
    layout: row.layout || undefined,
    filter: row.filter || 'original',
    edgeStyle: row.edge_style || undefined,
    stickers: Array.isArray(row.stickers) ? row.stickers : undefined,
    customText: row.custom_text || undefined,
    textItems: Array.isArray(row.text_items) ? row.text_items : undefined,
    pattern: row.pattern || undefined,
    sealStamp: row.seal_stamp || undefined,
    washiTapeStyle: row.washi_tape_style || undefined,
    gradientTheme: row.gradient_theme || undefined,
    recipientIds: row.recipient_ids || [],
    reactions: reactionsMap,
    myReaction,
    userReactions: userReactionsMap,
    isSeen: row.user_id === currentUserId,
    isMirrored: Boolean(row.is_mirrored),
    syncStatus: 'synced',
  };
}

export interface FriendItem {
  id: string;
  name: string;
  username: string;
  avatarLetter: string;
  avatarColor: string;
}

export interface UserAccount {
  id: string; // 'me' | 'u1' | 'u2' | 'u3' | 'u4' | 'u5'
  name: string;
  username: string;
  avatarLetter: string;
  avatarColor: string;
  roleDescription: string;
}

export const TEST_ACCOUNTS: UserAccount[] = [
  { id: 'me', name: 'Bạn (Tôi)', username: 'ten_ban', avatarLetter: 'T', avatarColor: '#C8F135', roleDescription: 'Tài khoản chính của bạn' },
  { id: 'u1', name: 'An', username: 'an_leafy', avatarLetter: 'A', avatarColor: '#FF8FC7', roleDescription: 'Bạn thân Photobooth Kpop' },
  { id: 'u2', name: 'Bình', username: 'binh_leafy', avatarLetter: 'B', avatarColor: '#FFD93D', roleDescription: 'Bạn thân Cafe sáng' },
  { id: 'u3', name: 'Chi', username: 'chi_leafy', avatarLetter: 'C', avatarColor: '#6EC6FF', roleDescription: 'Bạn thân Y2K & Mưa' },
  { id: 'u4', name: 'Hà', username: 'ha_nguyen', avatarLetter: 'H', avatarColor: '#7EE8B8', roleDescription: 'Bạn thân Ăn trưa' },
  { id: 'u5', name: 'Em', username: 'em_leafy', avatarLetter: 'E', avatarColor: '#FF7A3D', roleDescription: 'Bạn thân Trà sữa' },
];

export interface MomentItem {
  id: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  senderLetter: string;
  timestamp: string;
  timeAgo: string;
  caption: string;
  photoUrl: string;
  stripPhotos?: string[];
  frameColor?: string;
  frameName?: string;
  layout?: 'vertical' | 'grid' | 'strip_4' | 'grid_4' | 'duo_note' | 'polaroid_1' | string;
  filter?: 'original' | 'bw' | 'warm' | 'cool' | 'vintage' | 'pastel' | string;
  edgeStyle?: string;
  stickers?: Array<{ id?: string; emoji: string; x: number; y: number; size?: number; rotation?: number }>;
  customText?: string;
  textItems?: Array<{ id: string; text: string; x: number; y: number; fontSize?: number; rotation?: number; color?: string; bgColor?: string }>;
  pattern?: string;
  sealStamp?: string;
  washiTapeStyle?: string;
  gradientTheme?: string;
  recipientIds?: string[];
  reactions: Record<string, number>;
  myReaction?: string;
  userReactions?: Record<string, string>;
  isSeen: boolean;
  isMirrored?: boolean;
  syncStatus?: 'uploading' | 'synced' | 'local' | 'failed';
}

interface MomentsState {
  // Tài khoản đang đăng nhập & tính năng chuyển đổi nhiều account cho tester
  currentUser: UserAccount;
  switchAccount: (accountId: string) => void;
  updateCurrentUserProfile: (patch: {
    name?: string;
    username?: string;
    avatarColor?: string;
  }) => void;

  // Chế độ xem: 'plant' (Camera chụp gửi) hoặc 'pick' (Xem hộp ảnh)
  viewMode: 'plant' | 'pick';
  setViewMode: (mode: 'plant' | 'pick') => void;

  // Danh sách bạn bè (đồng bộ từ useFriendsStore / Supabase)
  friends: FriendItem[];
  maxFriends: number;
  setFriends: (friends: FriendItem[]) => void;

  // Đồng bộ Cloud Supabase & Realtime
  isSyncingCloud: boolean;
  hydrateFromCloud: () => Promise<void>;
  retrySyncMoment: (momentId: string) => Promise<void>;

  // Chọn người nhận khi gửi khoảnh khắc
  selectedRecipientIds: string[]; // Rỗng nghĩa là 'Tất cả'
  isAllSelected: boolean;
  toggleSelectAll: () => void;
  toggleSelectFriend: (friendId: string) => void;

  // Hộp ảnh Pick
  moments: MomentItem[];
  activeMomentIndex: number;
  setActiveMomentIndex: (index: number) => void;
  activeSenderFilter: string; // 'all' | 'me' | friendId
  setActiveSenderFilter: (filter: string) => void;
  deleteMoment: (momentId: string) => void;
  pinToWidget: (momentId: string) => void;
  markSeen: (momentId: string) => void;
  addReaction: (momentId: string, emoji: string) => void;
  sendMoment: (
    photoUrl: string,
    caption: string,
    extra?: {
      stripPhotos?: string[];
      frameColor?: string;
      frameName?: string;
      layout?: string;
      filter?: string;
      edgeStyle?: string;
      stickers?: Array<{ id?: string; emoji: string; x: number; y: number; size?: number; rotation?: number }>;
      customText?: string;
      textItems?: Array<{ id: string; text: string; x: number; y: number; fontSize?: number; rotation?: number; color?: string; bgColor?: string }>;
      pattern?: string;
      sealStamp?: string;
      washiTapeStyle?: string;
      gradientTheme?: string;
      recipientIds?: string[];
      isMirrored?: boolean;
    }
  ) => boolean;
}

const INITIAL_FRIENDS: FriendItem[] = [
  { id: 'u1', name: 'An', username: 'an_leafy', avatarLetter: 'A', avatarColor: '#FF8FC7' },
  { id: 'u2', name: 'Bình', username: 'binh_leafy', avatarLetter: 'B', avatarColor: '#FFD93D' },
  { id: 'u3', name: 'Chi', username: 'chi_leafy', avatarLetter: 'C', avatarColor: '#6EC6FF' },
  { id: 'u4', name: 'Hà', username: 'ha_nguyen', avatarLetter: 'H', avatarColor: '#7EE8B8' },
  { id: 'u5', name: 'Em', username: 'em_leafy', avatarLetter: 'E', avatarColor: '#FF7A3D' },
];

const INITIAL_MOMENTS: MomentItem[] = [
  {
    id: 'm0',
    senderId: 'u1',
    senderName: 'An',
    senderColor: '#FF8FC7',
    senderLetter: 'A',
    timestamp: '2026-10-26T16:20:00Z',
    timeAgo: 'Vừa xong',
    caption: 'Dải ảnh 4 ô chúng mình chụp ở Hongdae 📸',
    photoUrl: 'https://picsum.photos/seed/kpop_an/500/500',
    stripPhotos: [
      'https://picsum.photos/seed/cut1_an/300/300',
      'https://picsum.photos/seed/cut2_an/300/300',
      'https://picsum.photos/seed/cut3_an/300/300',
      'https://picsum.photos/seed/cut4_an/300/300',
    ],
    frameColor: '#FF8FC7',
    frameName: 'Pink Pastel 4-Cut',
    reactions: { '❤️': 8, '🔥': 4, '⭐': 3 },
    myReaction: '❤️',
    isSeen: false,
  },
  {
    id: 'm1',
    senderId: 'u2',
    senderName: 'Bình',
    senderColor: '#FFD93D',
    senderLetter: 'B',
    timestamp: '2026-10-26T16:00:00Z',
    timeAgo: '2 phút trước',
    caption: 'Cà phê sáng',
    photoUrl: 'https://picsum.photos/seed/coffee_binh/500/500',
    reactions: { '❤️': 3, '😊': 1 },
    myReaction: undefined,
    isSeen: false,
  },
  {
    id: 'm2',
    senderId: 'u3',
    senderName: 'Chi',
    senderColor: '#6EC6FF',
    senderLetter: 'C',
    timestamp: '2026-10-26T15:30:00Z',
    timeAgo: '30 phút trước',
    caption: 'Mưa rồi nè mọi người ☔️',
    photoUrl: 'https://picsum.photos/seed/rain_chi/500/500',
    reactions: { '😮': 2, '❤️': 4 },
    myReaction: '❤️',
    isSeen: true,
  },
  {
    id: 'm3',
    senderId: 'u1',
    senderName: 'An',
    senderColor: '#FF8FC7',
    senderLetter: 'A',
    timestamp: '2026-10-26T14:15:00Z',
    timeAgo: '2 giờ trước',
    caption: 'Góc học tập hôm nay ✨',
    photoUrl: 'https://picsum.photos/seed/study_an/500/500',
    reactions: { '🔥': 5, '⭐': 2 },
    myReaction: undefined,
    isSeen: true,
  },
  {
    id: 'm4',
    senderId: 'u4',
    senderName: 'Hà',
    senderColor: '#7EE8B8',
    senderLetter: 'H',
    timestamp: '2026-10-26T12:00:00Z',
    timeAgo: '4 giờ trước',
    caption: 'Ăn trưa thôi!',
    photoUrl: 'https://picsum.photos/seed/lunch_ha/500/500',
    reactions: { '😊': 4 },
    myReaction: undefined,
    isSeen: true,
  },
  {
    id: 'm_me_1',
    senderId: 'me',
    senderName: 'Bạn',
    senderColor: '#C8F135',
    senderLetter: 'T',
    timestamp: '2026-10-26T10:30:00Z',
    timeAgo: '5 giờ trước',
    caption: 'Dải photobooth 4 ô hoa cúc mình tự thiết kế 🌼',
    photoUrl: 'https://picsum.photos/seed/cut_me_main/500/500',
    stripPhotos: [
      'https://picsum.photos/seed/cut_me_1/300/300',
      'https://picsum.photos/seed/cut_me_2/300/300',
      'https://picsum.photos/seed/cut_me_3/300/300',
      'https://picsum.photos/seed/cut_me_4/300/300',
    ],
    frameColor: '#FEF08A',
    frameName: 'Daisy Blossom 4-Cut',
    reactions: { '❤️': 6, '🔥': 2 },
    myReaction: '❤️',
    isSeen: true,
  },
  {
    id: 'm_me_2',
    senderId: 'me',
    senderName: 'Bạn',
    senderColor: '#C8F135',
    senderLetter: 'T',
    timestamp: '2026-10-25T17:30:00Z',
    timeAgo: 'Hôm qua',
    caption: 'Chiều hoàng hôn hồ Tây 🌅',
    photoUrl: 'https://picsum.photos/seed/sunset_me/500/500',
    reactions: { '❤️': 9, '⭐': 5 },
    myReaction: undefined,
    isSeen: true,
  },
  {
    id: 'm5',
    senderId: 'u5',
    senderName: 'Em',
    senderColor: '#FF7A3D',
    senderLetter: 'E',
    timestamp: '2026-10-25T14:00:00Z',
    timeAgo: 'Hôm qua',
    caption: 'Trà sữa chiều tan làm 🧋',
    photoUrl: 'https://picsum.photos/seed/boba_em/500/500',
    reactions: { '🔥': 3, '😊': 4 },
    myReaction: '😊',
    isSeen: true,
  },
];

export const useMomentsStore = create<MomentsState>((set, get) => ({
  currentUser: TEST_ACCOUNTS[0],

  switchAccount: (accountId) => {
    const target = TEST_ACCOUNTS.find((a) => a.id === accountId);
    if (!target) return;
    const otherFriends: FriendItem[] = TEST_ACCOUNTS.filter((a) => a.id !== accountId).map((a) => ({
      id: a.id,
      name: a.name,
      username: a.username,
      avatarLetter: a.avatarLetter,
      avatarColor: a.avatarColor,
    }));
    set({
      currentUser: target,
      friends: otherFriends,
      activeSenderFilter: 'all',
      activeMomentIndex: 0,
      selectedRecipientIds: [],
      isAllSelected: true,
    });
  },

  updateCurrentUserProfile: (patch) =>
    set((state) => {
      const nextName = patch.name?.trim() || state.currentUser.name;
      const nextUsername = (patch.username?.trim().replace(/^@/, '') || state.currentUser.username).toLowerCase();
      const nextColor = patch.avatarColor || state.currentUser.avatarColor;
      const nextLetter = nextName[0]?.toUpperCase() || state.currentUser.avatarLetter;
      return {
        currentUser: {
          ...state.currentUser,
          name: nextName,
          username: nextUsername,
          avatarColor: nextColor,
          avatarLetter: nextLetter,
        },
      };
    }),

  viewMode: 'plant',
  // Bỏ qua nếu giá trị không đổi để không phát thông báo re-render thừa
  setViewMode: (mode) => set((s) => (s.viewMode === mode ? s : { viewMode: mode })),

  friends: INITIAL_FRIENDS,
  maxFriends: 20,
  setFriends: (friends) => set({ friends }),

  isSyncingCloud: false,

  hydrateFromCloud: async () => {
    if (!isSupabaseConfigured()) return;
    set({ isSyncingCloud: true });
    try {
      const currentUserId = get().currentUser?.id || 'me';
      const cloudRows = await supabaseService.fetchFeedMoments(50);
      if (cloudRows.length > 0) {
        const mapped = cloudRows.map((row) => mapCloudMomentToLocal(row, currentUserId));
        // Giữ lại các moment đang upload dở cục bộ để không bị mất khi đang sync
        const pendingLocal = get().moments.filter(
          (m) => m.syncStatus === 'uploading' && !mapped.some((c) => c.id === m.id)
        );
        const merged = [...pendingLocal, ...mapped];
        leafyStorage.setObject('leafy_moments_list', merged);
        set({ moments: merged });

        const top = merged[0];
        if (top) {
          widgetBridge.syncMomentToWidget({
            momentId: top.id,
            senderName: top.senderName,
            senderLetter: top.senderLetter,
            senderColor: top.senderColor,
            caption: top.caption,
            photoUrl: top.photoUrl,
            stripPhotos: top.stripPhotos,
            frameColor: top.frameColor,
            pattern: top.pattern,
            layout: top.layout,
            updatedAt: top.timestamp,
            deepLink: `leafybooth://moment/${top.id}`,
          });
        }
      }
    } finally {
      set({ isSyncingCloud: false });
    }
  },

  retrySyncMoment: async (momentId) => {
    if (!isSupabaseConfigured()) return;
    const target = get().moments.find((m) => m.id === momentId);
    if (!target) return;

    set((state) => ({
      moments: state.moments.map((m) =>
        m.id === momentId ? { ...m, syncStatus: 'uploading' } : m
      ),
    }));

    const uploadedStrip =
      target.stripPhotos && target.stripPhotos.length > 0
        ? await uploadStripPhotos(target.senderId, target.id, target.stripPhotos)
        : undefined;
    const uploadedMain =
      uploadedStrip && uploadedStrip[0]
        ? uploadedStrip[0]
        : await uploadLocalImage(target.photoUrl, `moments/${target.senderId}/${target.id}/main`);

    const res = await supabaseService.saveUserMoment({
      id: target.id,
      user_id: target.senderId,
      image_url: uploadedMain,
      type: uploadedStrip && uploadedStrip.length > 1 ? 'strip' : 'locket',
      caption: target.caption,
      strip_photos: uploadedStrip || [],
      frame_color: target.frameColor,
      frame_name: target.frameName,
      layout: target.layout,
      filter: target.filter,
      pattern: target.pattern,
      edge_style: target.edgeStyle,
      seal_stamp: target.sealStamp,
      washi_tape_style: target.washiTapeStyle,
      gradient_theme: target.gradientTheme,
      custom_text: target.customText,
      stickers: target.stickers,
      text_items: target.textItems,
      recipient_ids: target.recipientIds || [],
      is_mirrored: target.isMirrored,
      created_at: target.timestamp,
    });

    set((state) => {
      const nextMoments = state.moments.map((m) =>
        m.id === momentId
          ? {
              ...m,
              photoUrl: uploadedMain,
              stripPhotos: uploadedStrip || m.stripPhotos,
              syncStatus: res.success ? ('synced' as const) : ('failed' as const),
            }
          : m
      );
      leafyStorage.setObject('leafy_moments_list', nextMoments);
      return { moments: nextMoments };
    });
  },

  selectedRecipientIds: [],
  isAllSelected: true,

  toggleSelectAll: () =>
    set({
      isAllSelected: true,
      selectedRecipientIds: [],
    }),

  toggleSelectFriend: (friendId) =>
    set((state) => {
      let newSelected: string[];
      if (state.isAllSelected) {
        newSelected = [friendId];
      } else if (state.selectedRecipientIds.includes(friendId)) {
        newSelected = state.selectedRecipientIds.filter((id) => id !== friendId);
        if (newSelected.length === 0) {
          return { isAllSelected: true, selectedRecipientIds: [] };
        }
      } else {
        newSelected = [...state.selectedRecipientIds, friendId];
      }

      return {
        isAllSelected: false,
        selectedRecipientIds: newSelected,
      };
    }),

  moments: leafyStorage.getObject<MomentItem[]>('leafy_moments_list', INITIAL_MOMENTS),
  activeMomentIndex: 0,
  setActiveMomentIndex: (index) => set({ activeMomentIndex: index }),

  activeSenderFilter: 'all',
  setActiveSenderFilter: (filter) =>
    set({
      activeSenderFilter: filter,
      activeMomentIndex: 0,
    }),

  deleteMoment: (momentId) => {
    set((state) => {
      const nextMoments = state.moments.filter((m) => m.id !== momentId);
      leafyStorage.setObject('leafy_moments_list', nextMoments);
      return {
        moments: nextMoments,
        activeMomentIndex: 0,
      };
    });
    if (isSupabaseConfigured()) {
      supabaseService.deleteCloudMoment(momentId).catch(() => {});
    }
  },

  pinToWidget: (momentId) =>
    set((state) => {
      const target = state.moments.find((m) => m.id === momentId);
      if (!target) return state;
      const rest = state.moments.filter((m) => m.id !== momentId);
      const reordered = [target, ...rest];
      leafyStorage.setObject('leafy_moments_list', reordered);

      widgetBridge.syncMomentToWidget({
        momentId: target.id,
        senderName: target.senderName,
        senderLetter: target.senderLetter,
        senderColor: target.senderColor,
        caption: target.caption,
        photoUrl: target.photoUrl,
        stripPhotos: target.stripPhotos,
        frameColor: target.frameColor,
        pattern: target.pattern,
        layout: target.layout,
        updatedAt: target.timestamp,
        deepLink: `leafybooth://moment/${target.id}`,
      });

      return {
        moments: reordered,
        activeMomentIndex: 0,
      };
    }),

  markSeen: (momentId) =>
    set((state) => ({
      moments: state.moments.map((m) =>
        m.id === momentId ? { ...m, isSeen: true } : m
      ),
    })),

  addReaction: (momentId, emoji) => {
    let nextEmojiForCloud: string | null = emoji;
    const currentUserId = get().currentUser?.id || 'me';

    set((state) => {
      const nextMoments = state.moments.map((m) => {
        if (m.id !== momentId) return m;

        const currentReactions = { ...m.reactions };
        const userReactions = { ...(m.userReactions || {}) };
        const prevReaction =
          userReactions[currentUserId] || (currentUserId === 'me' ? m.myReaction : undefined);

        // Nếu đã thả emoji này rồi thì thu hồi
        if (prevReaction === emoji) {
          nextEmojiForCloud = null;
          currentReactions[emoji] = Math.max(0, (currentReactions[emoji] || 1) - 1);
          delete userReactions[currentUserId];
          return {
            ...m,
            reactions: currentReactions,
            userReactions,
            myReaction: currentUserId === 'me' ? undefined : m.myReaction,
          };
        }

        // Bỏ reaction cũ nếu có
        if (prevReaction && currentReactions[prevReaction]) {
          currentReactions[prevReaction] = Math.max(0, currentReactions[prevReaction] - 1);
        }

        // Thêm reaction mới
        currentReactions[emoji] = (currentReactions[emoji] || 0) + 1;
        userReactions[currentUserId] = emoji;

        return {
          ...m,
          reactions: currentReactions,
          userReactions,
          myReaction: currentUserId === 'me' ? emoji : m.myReaction,
        };
      });

      leafyStorage.setObject('leafy_moments_list', nextMoments);
      return { moments: nextMoments };
    });

    if (isSupabaseConfigured()) {
      supabaseService.syncMomentReaction(momentId, currentUserId, nextEmojiForCloud).catch(() => {});
    }
  },

  sendMoment: (photoUrl, caption, extra) => {
    const state = get();
    const user = state.currentUser;

    // Kiểm tra chống spam (cooldown 10s, giới hạn 30 bài/ngày, chế độ bảo trì)
    const quota = checkCanPostMoment(user.id);
    if (!quota.allowed) {
      Alert.alert('Chậm lại chút nhé 🌿', quota.reason || 'Bạn đang gửi quá nhanh, vui lòng thử lại sau.');
      return false;
    }

    recordMomentPosted(user.id);
    const cloudEnabled = isSupabaseConfigured();
    const momentId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();

    const newMoment: MomentItem = {
      id: momentId,
      senderId: user.id,
      senderName: user.name,
      senderColor: user.avatarColor,
      senderLetter: user.avatarLetter,
      timestamp: nowIso,
      timeAgo: 'Vừa xong',
      caption: caption.trim() || 'Dải ảnh Photobooth mới ✨',
      photoUrl,
      stripPhotos: extra?.stripPhotos,
      frameColor: extra?.frameColor,
      frameName: extra?.frameName,
      layout: extra?.layout || (extra?.stripPhotos && extra.stripPhotos.length > 1 ? 'vertical' : undefined),
      filter: extra?.filter || 'original',
      edgeStyle: extra?.edgeStyle,
      stickers: extra?.stickers,
      customText: extra?.customText,
      textItems: extra?.textItems,
      pattern: extra?.pattern,
      sealStamp: extra?.sealStamp,
      washiTapeStyle: extra?.washiTapeStyle,
      gradientTheme: extra?.gradientTheme,
      recipientIds: extra?.recipientIds || state.selectedRecipientIds,
      reactions: {},
      userReactions: {},
      isSeen: true,
      isMirrored: extra?.isMirrored,
      syncStatus: cloudEnabled ? 'uploading' : 'local',
    };

    const nextMoments = [newMoment, ...state.moments];
    leafyStorage.setObject('leafy_moments_list', nextMoments);

    set({
      moments: nextMoments,
      activeMomentIndex: 0,
    });

    // Cập nhật ngay cho Home Screen Widget (iOS / Android)
    widgetBridge.syncMomentToWidget({
      momentId: newMoment.id,
      senderName: newMoment.senderName,
      senderLetter: newMoment.senderLetter,
      senderColor: newMoment.senderColor,
      caption: newMoment.caption,
      photoUrl: newMoment.photoUrl,
      stripPhotos: newMoment.stripPhotos,
      frameColor: newMoment.frameColor,
      pattern: newMoment.pattern,
      layout: newMoment.layout,
      updatedAt: nowIso,
      deepLink: `leafybooth://moment/${newMoment.id}`,
    });

    // Đồng bộ nền lên Supabase Storage + PostgreSQL (Optimistic UI)
    if (cloudEnabled) {
      get().retrySyncMoment(momentId).catch(() => {});
    }
    return true;
  },
}));
