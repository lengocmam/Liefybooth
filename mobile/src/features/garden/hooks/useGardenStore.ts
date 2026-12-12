import { create } from 'zustand';
import { colors } from '../../../core/theme/colors';
import { isSupabaseConfigured } from '../../../core/supabase/supabaseClient';
import { supabaseService, CloudCoopRoomRecord } from '../../../core/supabase/supabaseService';
import { uploadCoopSlotPhoto } from '../../../core/supabase/mediaUploadService';
import { useMomentsStore } from '../../moments/hooks/useMomentsStore';

export type GardenMode = 'album' | 'shared';

export interface StripItem {
  id: string;
  authorName: string;
  authorColor: string;
  authorLetter: string;
  stripColor: string;
  photos: string[];
  createdAt: string;
}

export interface SheetSlotItem {
  index: number;
  userId?: string;
  userName?: string;
  userColor?: string;
  userLetter?: string;
  photoUrl?: string;
  filledAt?: string;
}

export interface GardenItem {
  id: string;
  name: string;
  date: string;
  mode: GardenMode;
  backdropColor: string;
  joinCode: string;
  memberCount: number;
  maxMembers: number;
  status: 'active' | 'archived';
  members: { id: string; name: string; letter: string; color: string }[];
  strips: StripItem[];
  sheetSlots: SheetSlotItem[]; // Dành cho Chế độ B (4 ô)
}

interface GardenState {
  events: GardenItem[];
  activeEventId: string;
  setActiveEventId: (id: string) => void;
  createEvent: (data: {
    name: string;
    date: string;
    mode: GardenMode;
    backdropColor: string;
    maxMembers: number;
  }) => string;
  joinEventByCode: (code: string) => GardenItem | null;
  joinEventByCodeAsync: (code: string) => Promise<GardenItem | null>;
  fillSheetSlot: (eventId: string, slotIndex: number, photoUrl: string) => void;
  fillMultipleSheetSlots: (eventId: string, slotsMap: Record<number, string>) => Promise<void>;
  publishCompletedCoopToWall: (eventId: string) => boolean;
  addStripToAlbum: (eventId: string, photos: string[], stripColor?: string) => void;
  hydrateCoopRoomsFromCloud: () => Promise<void>;
  applyRealtimeCoopRoom: (room: CloudCoopRoomRecord) => void;
}

const INITIAL_EVENTS: GardenItem[] = [
  {
    id: 'garden-1',
    name: 'Sinh nhật Mai',
    date: '20/10',
    mode: 'album',
    backdropColor: colors.pink,
    joinCode: 'ABC234',
    memberCount: 3,
    maxMembers: 30,
    status: 'active',
    members: [
      { id: 'u1', name: 'Mai', letter: 'M', color: colors.pink },
      { id: 'u2', name: 'Bình', letter: 'B', color: colors.yellow },
      { id: 'u3', name: 'Chi', letter: 'C', color: colors.sky },
    ],
    strips: [
      {
        id: 's1',
        authorName: 'Bình',
        authorColor: colors.yellow,
        authorLetter: 'B',
        stripColor: colors.orange,
        photos: [
          'https://picsum.photos/seed/binh_s1/300/300',
          'https://picsum.photos/seed/binh_s2/300/300',
          'https://picsum.photos/seed/binh_s3/300/300',
          'https://picsum.photos/seed/binh_s4/300/300',
        ],
        createdAt: '10 phút trước',
      },
      {
        id: 's2',
        authorName: 'Chi',
        authorColor: colors.sky,
        authorLetter: 'C',
        stripColor: colors.mint,
        photos: [
          'https://picsum.photos/seed/chi_s1/300/300',
          'https://picsum.photos/seed/chi_s2/300/300',
          'https://picsum.photos/seed/chi_s3/300/300',
          'https://picsum.photos/seed/chi_s4/300/300',
        ],
        createdAt: '30 phút trước',
      },
      {
        id: 's3',
        authorName: 'An',
        authorColor: colors.pink,
        authorLetter: 'A',
        stripColor: colors.sky,
        photos: [
          'https://picsum.photos/seed/an_s1/300/300',
          'https://picsum.photos/seed/an_s2/300/300',
          'https://picsum.photos/seed/an_s3/300/300',
          'https://picsum.photos/seed/an_s4/300/300',
        ],
        createdAt: '1 giờ trước',
      },
      {
        id: 's4',
        authorName: 'Bình',
        authorColor: colors.yellow,
        authorLetter: 'B',
        stripColor: colors.yellow,
        photos: [
          'https://picsum.photos/seed/binh2_s1/300/300',
          'https://picsum.photos/seed/binh2_s2/300/300',
          'https://picsum.photos/seed/binh2_s3/300/300',
          'https://picsum.photos/seed/binh2_s4/300/300',
        ],
        createdAt: '2 giờ trước',
      },
    ],
    sheetSlots: [],
  },
  {
    id: 'garden-2',
    name: 'Đi Đà Lạt',
    date: 'Hôm nay',
    mode: 'shared',
    backdropColor: colors.yellow,
    joinCode: 'DLAT88',
    memberCount: 2,
    maxMembers: 4,
    status: 'active',
    members: [
      { id: 'u2', name: 'Bình', letter: 'B', color: colors.yellow },
      { id: 'u1', name: 'An', letter: 'A', color: colors.pink },
    ],
    strips: [],
    sheetSlots: [
      {
        index: 0,
        userId: 'u2',
        userName: 'Bình',
        userColor: colors.yellow,
        userLetter: 'B',
        photoUrl: 'https://picsum.photos/seed/dalat_binh/400/400',
        filledAt: '1 giờ trước',
      },
      {
        index: 1,
        userId: 'u1',
        userName: 'An',
        userColor: colors.pink,
        userLetter: 'A',
        photoUrl: 'https://picsum.photos/seed/dalat_an/400/400',
        filledAt: '30 phút trước',
      },
      {
        index: 2,
      },
      {
        index: 3,
      },
    ],
  },
  {
    id: 'garden-3',
    name: 'Tốt nghiệp K21',
    date: '15/06',
    mode: 'album',
    backdropColor: colors.sky,
    joinCode: 'K21VIP',
    memberCount: 12,
    maxMembers: 50,
    status: 'archived',
    members: [
      { id: 'u1', name: 'An', letter: 'A', color: colors.pink },
      { id: 'u2', name: 'Bình', letter: 'B', color: colors.yellow },
    ],
    strips: [],
    sheetSlots: [],
  },
];

export const useGardenStore = create<GardenState>((set, get) => ({
  events: INITIAL_EVENTS,
  activeEventId: 'garden-1',
  setActiveEventId: (id) => set({ activeEventId: id }),

  createEvent: (data) => {
    const id = `garden_${Date.now()}`;
    const code = Math.random().toString(36).substring(2, 8).toUpperCase();
    const user = useMomentsStore.getState().currentUser;

    const newEvent: GardenItem = {
      id,
      name: data.name,
      date: data.date,
      mode: data.mode,
      backdropColor: data.backdropColor,
      joinCode: code,
      memberCount: 1,
      maxMembers: data.maxMembers,
      status: 'active',
      members: [
        {
          id: user?.id || 'me',
          name: user?.name || 'Bạn',
          letter: user?.avatarLetter || 'B',
          color: user?.avatarColor || colors.lime,
        },
      ],
      strips: [],
      sheetSlots:
        data.mode === 'shared'
          ? [{ index: 0 }, { index: 1 }, { index: 2 }, { index: 3 }]
          : [],
    };

    set((state) => ({
      events: [newEvent, ...state.events],
      activeEventId: id,
    }));

    if (isSupabaseConfigured()) {
      supabaseService
        .upsertCoopRoom({
          id: newEvent.id,
          join_code: newEvent.joinCode,
          name: newEvent.name,
          mode: newEvent.mode,
          backdrop_color: newEvent.backdropColor,
          creator_id: user?.id || 'me',
          max_members: newEvent.maxMembers,
          members: newEvent.members,
          sheet_slots: newEvent.sheetSlots,
          strips: [],
          status: 'active',
        })
        .catch(() => {});
    }

    return id;
  },

  joinEventByCode: (code) => {
    const clean = code.trim().toUpperCase();
    const event = get().events.find((e) => e.joinCode.toUpperCase() === clean);
    if (event) {
      set({ activeEventId: event.id });
      return event;
    }
    return null;
  },

  joinEventByCodeAsync: async (code) => {
    const localFound = get().joinEventByCode(code);
    if (localFound) return localFound;
    if (!isSupabaseConfigured()) return null;

    const cloudRoom = await supabaseService.fetchCoopRoomByCode(code);
    if (!cloudRoom) return null;

    get().applyRealtimeCoopRoom(cloudRoom);
    set({ activeEventId: cloudRoom.id });
    return get().events.find((e) => e.id === cloudRoom.id) || null;
  },

  fillSheetSlot: (eventId, slotIndex, photoUrl) => {
    get().fillMultipleSheetSlots(eventId, { [slotIndex]: photoUrl }).catch(() => {});
  },

  fillMultipleSheetSlots: async (eventId, slotsMap) => {
    const user = useMomentsStore.getState().currentUser;
    const uId = user?.id || 'me';
    const uName = user?.name || 'Bạn';
    const uLetter = user?.avatarLetter || 'B';
    const uColor = user?.avatarColor || colors.lime;

    // 1. Optimistic update ngay lập tức để UI hiển thị không chờ
    set((state) => ({
      events: state.events.map((e) => {
        if (e.id !== eventId) return e;
        const updatedSlots = [...e.sheetSlots];
        Object.entries(slotsMap).forEach(([idxStr, uri]) => {
          const idx = Number(idxStr);
          if (idx >= 0 && idx < 4) {
            updatedSlots[idx] = {
              index: idx,
              userId: uId,
              userName: uName,
              userColor: uColor,
              userLetter: uLetter,
              photoUrl: uri,
              filledAt: 'Vừa xong',
            };
          }
        });

        const hasMember = e.members.some((m) => m.id === uId);
        const nextMembers = hasMember
          ? e.members
          : [...e.members, { id: uId, name: uName, letter: uLetter, color: uColor }];

        return {
          ...e,
          members: nextMembers,
          memberCount: nextMembers.length,
          sheetSlots: updatedSlots,
        };
      }),
    }));

    // 2. Upload ảnh thật lên Supabase Storage & đồng bộ Realtime cho các thành viên khác
    if (isSupabaseConfigured()) {
      const uploadedEntries = await Promise.all(
        Object.entries(slotsMap).map(async ([idxStr, uri]) => {
          const idx = Number(idxStr);
          const cloudUrl = await uploadCoopSlotPhoto(eventId, idx, uri);
          return [idx, cloudUrl] as const;
        })
      );

      let syncedRoom: GardenItem | undefined;
      set((state) => ({
        events: state.events.map((e) => {
          if (e.id !== eventId) return e;
          const updatedSlots = [...e.sheetSlots];
          uploadedEntries.forEach(([idx, cloudUrl]) => {
            if (updatedSlots[idx]) {
              updatedSlots[idx] = { ...updatedSlots[idx], photoUrl: cloudUrl };
            }
          });
          syncedRoom = { ...e, sheetSlots: updatedSlots };
          return syncedRoom;
        }),
      }));

      if (syncedRoom) {
        await supabaseService.upsertCoopRoom({
          id: syncedRoom.id,
          join_code: syncedRoom.joinCode,
          name: syncedRoom.name,
          mode: syncedRoom.mode,
          backdrop_color: syncedRoom.backdropColor,
          creator_id: syncedRoom.members[0]?.id || uId,
          max_members: syncedRoom.maxMembers,
          members: syncedRoom.members,
          sheet_slots: syncedRoom.sheetSlots,
          strips: syncedRoom.strips,
          status: syncedRoom.status,
        });
      }
    }
  },

  publishCompletedCoopToWall: (eventId) => {
    const room = get().events.find((e) => e.id === eventId);
    if (!room) return false;
    const filledPhotos = room.sheetSlots
      .map((s) => s.photoUrl)
      .filter((u): u is string => Boolean(u));
    if (filledPhotos.length === 0) return false;

    const participants = Array.from(
      new Set(room.sheetSlots.map((s) => s.userName).filter(Boolean))
    ).join(' × ');

    return useMomentsStore.getState().sendMoment(
      filledPhotos[0],
      `🤝 Co-op ${room.name}${participants ? ` (${participants})` : ''}`,
      {
        stripPhotos: filledPhotos.length >= 2 ? filledPhotos : undefined,
        frameColor: room.backdropColor || colors.yellow,
        frameName: 'LEAFY BOOTH',
        layout: 'vertical',
        filter: 'original',
      }
    );
  },

  addStripToAlbum: (eventId, photos, stripColor = colors.pink) => {
    const user = useMomentsStore.getState().currentUser;
    set((state) => ({
      events: state.events.map((e) => {
        if (e.id !== eventId) return e;

        const newStrip: StripItem = {
          id: `strip_${Date.now()}`,
          authorName: user?.name || 'Bạn',
          authorColor: user?.avatarColor || colors.lime,
          authorLetter: user?.avatarLetter || 'B',
          stripColor,
          photos,
          createdAt: 'Vừa xong',
        };

        return {
          ...e,
          strips: [newStrip, ...e.strips],
        };
      }),
    }));
  },

  hydrateCoopRoomsFromCloud: async () => {
    if (!isSupabaseConfigured()) return;
    const rooms = await supabaseService.fetchActiveCoopRooms(20);
    rooms.forEach((r) => get().applyRealtimeCoopRoom(r));
  },

  applyRealtimeCoopRoom: (room) => {
    const mapped: GardenItem = {
      id: room.id,
      name: room.name,
      date: room.created_at
        ? `${new Date(room.created_at).getDate()}/${new Date(room.created_at).getMonth() + 1}`
        : 'Hôm nay',
      mode: room.mode,
      backdropColor: room.backdrop_color || colors.yellow,
      joinCode: room.join_code,
      memberCount: Array.isArray(room.members) ? room.members.length : 1,
      maxMembers: room.max_members || 4,
      status: room.status || 'active',
      members: Array.isArray(room.members) ? room.members : [],
      strips: Array.isArray(room.strips) ? room.strips : [],
      sheetSlots:
        Array.isArray(room.sheet_slots) && room.sheet_slots.length === 4
          ? room.sheet_slots
          : [{ index: 0 }, { index: 1 }, { index: 2 }, { index: 3 }],
    };

    set((state) => {
      const exists = state.events.some((e) => e.id === mapped.id);
      return {
        events: exists
          ? state.events.map((e) => (e.id === mapped.id ? mapped : e))
          : [mapped, ...state.events],
      };
    });
  },
}));
