import { Platform } from 'react-native';
import { safeStorage } from '../utils/safeStorage';

export const WIDGET_SHARED_KEY = '@leafybooth_widget_payload_v1';
export const IOS_APP_GROUP_ID = 'group.com.leafybooth.app';

export interface LeafyWidgetPayload {
  momentId: string;
  senderName: string;
  senderLetter: string;
  senderColor: string;
  caption: string;
  photoUrl: string;
  stripPhotos?: string[];
  frameColor?: string;
  pattern?: string;
  layout?: string;
  updatedAt: string;
  deepLink: string;
}

/**
 * Cầu nối dữ liệu cho Home Screen Widget (iOS WidgetKit / Android AppWidget).
 * - Lưu snapshot khoảnh khắc/dải photobooth mới nhất vào storage dùng chung.
 * - Khi build native có kèm AppGroup / SharedPreferences module, tự động gọi reload timeline.
 */
export const widgetBridge = {
  async syncMomentToWidget(payload: LeafyWidgetPayload): Promise<void> {
    try {
      const serialized = JSON.stringify(payload);
      await safeStorage.setItem(WIDGET_SHARED_KEY, serialized);

      // Hook sẵn cho Native Widget Module (khi chạy bản EAS Development/Production Build)
      const nativeBridge = (globalThis as any)?.LeafyWidgetNative;
      if (nativeBridge && typeof nativeBridge.updateWidgetData === 'function') {
        await nativeBridge.updateWidgetData(
          Platform.OS === 'ios' ? IOS_APP_GROUP_ID : WIDGET_SHARED_KEY,
          serialized
        );
      }
    } catch {
      // Giữ an toàn không bao giờ làm crash luồng gửi/ghim ảnh
    }
  },

  async getCurrentWidgetPayload(): Promise<LeafyWidgetPayload | null> {
    try {
      const raw = await safeStorage.getItem(WIDGET_SHARED_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as LeafyWidgetPayload;
    } catch {
      return null;
    }
  },
};
