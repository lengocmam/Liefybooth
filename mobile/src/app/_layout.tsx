import React, { useEffect } from 'react';
import { Alert } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Linking from 'expo-linking';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useAuthStore } from '../features/auth/hooks/useAuthStore';
import { useMomentsStore } from '../features/moments/hooks/useMomentsStore';
import { useFriendsStore } from '../features/friends/hooks/useFriendsStore';
import { useGardenStore } from '../features/garden/hooks/useGardenStore';
import { supabaseService } from '../core/supabase/supabaseService';
import { isSupabaseConfigured } from '../core/supabase/supabaseClient';
import { hydrateRemoteLimits } from '../core/utils/rateLimiter';

export default function RootLayout() {
  const router = useRouter();
  const currentUser = useAuthStore((s) => s.currentUser);

  // 0. Tải cấu hình giới hạn & bảo trì từ xa (app_config) ngay khi mở app
  useEffect(() => {
    hydrateRemoteLimits().catch(() => {});
  }, []);

  // 1. Khởi chạy đồng bộ Cloud & Supabase Realtime toàn ứng dụng khi đã đăng nhập
  useEffect(() => {
    if (!currentUser?.id || !isSupabaseConfigured()) return;

    useMomentsStore.getState().hydrateFromCloud().catch(() => {});
    useFriendsStore.getState().hydrateFriendshipsFromCloud(currentUser.id).catch(() => {});
    useGardenStore.getState().hydrateCoopRoomsFromCloud().catch(() => {});

    const unsubscribe = supabaseService.subscribeToSocialUpdates({
      onMomentsChanged: () => {
        useMomentsStore.getState().hydrateFromCloud().catch(() => {});
      },
      onFriendshipsChanged: () => {
        useFriendsStore.getState().hydrateFriendshipsFromCloud(currentUser.id).catch(() => {});
      },
      onCoopRoomUpdated: (room) => {
        useGardenStore.getState().applyRealtimeCoopRoom(room);
      },
    });

    return () => {
      unsubscribe();
    };
  }, [currentUser?.id]);

  // 2. Xử lý Deep Link (Mời kết bạn QR, Mở từ Widget, Tham gia phòng Co-op)
  useEffect(() => {
    const handleDeepLink = async (url: string | null) => {
      if (!url) return;
      try {
        const parsed = Linking.parse(url);
        const path = (parsed.path || '').replace(/^\/+/, '');
        const queryParams = parsed.queryParams || {};

        // leafybooth://add?u=an_leafy
        if (path === 'add' && typeof queryParams.u === 'string') {
          const targetUsername = queryParams.u.trim();
          if (targetUsername) {
            const ok = useFriendsStore.getState().sendRequest(targetUsername);
            Alert.alert(
              ok ? 'Đã gửi lời mời kết bạn 🌱' : 'Đã là bạn bè',
              ok
                ? `Đã gửi lời mời kết bạn tới @${targetUsername}.`
                : `@${targetUsername} đã có trong danh sách bạn thân của bạn.`
            );
            router.push('/friends' as any);
          }
          return;
        }

        // leafybooth://moment/{id} (chạm từ Home Screen Widget)
        if (path.startsWith('moment/')) {
          const momentId = path.replace('moment/', '');
          const list = useMomentsStore.getState().moments;
          const idx = list.findIndex((m) => m.id === momentId);
          if (idx >= 0) {
            useMomentsStore.getState().setActiveMomentIndex(idx);
          }
          useMomentsStore.getState().setViewMode('pick');
          router.navigate('/(tabs)/moments' as any);
          return;
        }

        // leafybooth://coop/{joinCode}
        if (path.startsWith('coop/')) {
          const code = path.replace('coop/', '');
          const room = await useGardenStore.getState().joinEventByCodeAsync(code);
          if (room) {
            router.push(`/garden/${room.id}` as any);
          }
        }
      } catch {
        // Bỏ qua URL không hợp lệ
      }
    };

    Linking.getInitialURL().then(handleDeepLink).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => {
      handleDeepLink(url);
    });
    return () => sub.remove();
  }, [router]);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: '#FAF9F6' },
          animation: 'fade',
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="login" />
        <Stack.Screen name="(tabs)" options={{ animation: 'default' }} />
        <Stack.Screen
          name="booth/camera"
          options={{
            presentation: 'fullScreenModal',
            animation: 'fade',
          }}
        />
        <Stack.Screen
          name="booth/result"
          options={{
            presentation: 'fullScreenModal',
            animation: 'slide_from_bottom',
          }}
        />
        <Stack.Screen
          name="booth/customize"
          options={{
            presentation: 'modal',
            animation: 'slide_from_bottom',
          }}
        />
        <Stack.Screen
          name="garden/create"
          options={{
            presentation: 'modal',
            animation: 'slide_from_bottom',
          }}
        />
        <Stack.Screen
          name="garden/[id]"
          options={{
            presentation: 'card',
            animation: 'slide_from_right',
          }}
        />
        <Stack.Screen
          name="friends/index"
          options={{
            presentation: 'card',
            animation: 'slide_from_right',
          }}
        />
        <Stack.Screen
          name="widget-guide"
          options={{
            presentation: 'card',
            animation: 'slide_from_right',
          }}
        />
        <Stack.Screen
          name="studio/index"
          options={{
            presentation: 'modal',
            animation: 'slide_from_bottom',
          }}
        />
        <Stack.Screen
          name="trending/index"
          options={{
            presentation: 'card',
            animation: 'slide_from_right',
          }}
        />
      </Stack>
    </SafeAreaProvider>
  );
}
