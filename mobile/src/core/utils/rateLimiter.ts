import { supabase, isSupabaseConfigured } from '../supabase/supabaseClient';
import { leafyStorage } from './leafyStorage';

export interface ProductionLimitsConfig {
  max_friends: number;
  daily_moment_limit: number;
  post_cooldown_seconds: number;
  max_active_coop_rooms: number;
  max_image_upload_bytes: number;
  invite_only_mode: boolean;
  maintenance_mode: boolean;
  maintenance_message: string;
}

export const DEFAULT_PRODUCTION_LIMITS: ProductionLimitsConfig = {
  max_friends: 20,
  daily_moment_limit: 30,
  post_cooldown_seconds: 10,
  max_active_coop_rooms: 3,
  max_image_upload_bytes: 3 * 1024 * 1024, // 3MB / ảnh
  invite_only_mode: false,
  maintenance_mode: false,
  maintenance_message: 'LeafyBooth đang bảo trì nâng cấp máy chủ, bạn vui lòng quay lại sau ít phút nhé 🌿',
};

interface DailyUsageRecord {
  dateKey: string;
  count: number;
  lastPostAt: number;
}

let cachedLimits: ProductionLimitsConfig = { ...DEFAULT_PRODUCTION_LIMITS };
let lastConfigFetchedAt = 0;
const CONFIG_TTL_MS = 5 * 60 * 1000; // Cache 5 phút

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getUsageStorageKey(userId: string): string {
  return `leafy_quota_moments_${userId || 'me'}`;
}

/**
 * Lấy cấu hình giới hạn hiện hành (đã cache)
 */
export function getProductionLimits(): ProductionLimitsConfig {
  return cachedLimits;
}

/**
 * Đồng bộ bảng `app_config` (key = 'production_limits') từ Supabase Dashboard.
 * Cho phép thay đổi hạn mức, bật Beta Gate hoặc chế độ Bảo trì từ xa không cần update app.
 */
export async function hydrateRemoteLimits(force = false): Promise<ProductionLimitsConfig> {
  if (!isSupabaseConfigured()) return cachedLimits;
  if (!force && Date.now() - lastConfigFetchedAt < CONFIG_TTL_MS) {
    return cachedLimits;
  }

  try {
    const { data, error } = await supabase
      .from('app_config')
      .select('value')
      .eq('key', 'production_limits')
      .maybeSingle();

    if (!error && data?.value && typeof data.value === 'object') {
      cachedLimits = {
        ...DEFAULT_PRODUCTION_LIMITS,
        ...(data.value as Partial<ProductionLimitsConfig>),
      };
      lastConfigFetchedAt = Date.now();
    }
  } catch {
    // Giữ cấu hình mặc định an toàn nếu thiết bị đang offline
  }

  return cachedLimits;
}

export interface QuotaCheckResult {
  allowed: boolean;
  reason?: string;
  retryAfterSec?: number;
  remainingToday?: number;
}

/**
 * Kiểm tra người dùng có được phép đăng khoảnh khắc / dải ảnh mới không
 * (Chống spam cooldown 10s + giới hạn 30 bài/ngày + chế độ bảo trì)
 */
export function checkCanPostMoment(userId: string): QuotaCheckResult {
  const limits = getProductionLimits();

  if (limits.maintenance_mode) {
    return {
      allowed: false,
      reason: limits.maintenance_message,
    };
  }

  const today = getTodayKey();
  const usage = leafyStorage.getObject<DailyUsageRecord>(getUsageStorageKey(userId), {
    dateKey: today,
    count: 0,
    lastPostAt: 0,
  });

  const normalizedUsage: DailyUsageRecord =
    usage.dateKey === today ? usage : { dateKey: today, count: 0, lastPostAt: 0 };

  const elapsedSec = Math.floor((Date.now() - normalizedUsage.lastPostAt) / 1000);
  if (normalizedUsage.lastPostAt > 0 && elapsedSec < limits.post_cooldown_seconds) {
    const waitSec = Math.max(1, limits.post_cooldown_seconds - elapsedSec);
    return {
      allowed: false,
      retryAfterSec: waitSec,
      reason: `Bạn đang đăng hơi nhanh! Chờ thêm ${waitSec} giây rồi gửi tiếp nhé 🌿`,
    };
  }

  if (normalizedUsage.count >= limits.daily_moment_limit) {
    return {
      allowed: false,
      remainingToday: 0,
      reason: `Bạn đã gửi đủ ${limits.daily_moment_limit} khoảnh khắc hôm nay. Bạn vẫn có thể chụp & lưu ảnh về máy thoải mái, và tiếp tục đăng lên tường vào ngày mai nhé ✨`,
    };
  }

  return {
    allowed: true,
    remainingToday: Math.max(0, limits.daily_moment_limit - normalizedUsage.count),
  };
}

/**
 * Ghi nhận 1 lần đăng khoảnh khắc thành công vào bộ đếm ngày
 */
export function recordMomentPosted(userId: string): void {
  const today = getTodayKey();
  const key = getUsageStorageKey(userId);
  const current = leafyStorage.getObject<DailyUsageRecord>(key, {
    dateKey: today,
    count: 0,
    lastPostAt: 0,
  });

  const next: DailyUsageRecord =
    current.dateKey === today
      ? { dateKey: today, count: current.count + 1, lastPostAt: Date.now() }
      : { dateKey: today, count: 1, lastPostAt: Date.now() };

  leafyStorage.setObject(key, next);
}

/**
 * Kiểm tra giới hạn số phòng Co-op đang hoạt động của người dùng (mặc định 3 phòng)
 */
export function checkCanCreateCoopRoom(activeRoomsByUser: number): QuotaCheckResult {
  const limits = getProductionLimits();
  if (limits.maintenance_mode) {
    return { allowed: false, reason: limits.maintenance_message };
  }
  if (activeRoomsByUser >= limits.max_active_coop_rooms) {
    return {
      allowed: false,
      reason: `Bạn đang mở tối đa ${limits.max_active_coop_rooms} phòng Co-op cùng lúc. Hãy hoàn tất hoặc đợi phòng cũ kết thúc để mở phòng mới nhé 🤝`,
    };
  }
  return { allowed: true };
}

/**
 * Kiểm tra trần bạn thân (mặc định 20 bạn)
 */
export function checkCanAddFriend(currentFriendsCount: number): QuotaCheckResult {
  const limits = getProductionLimits();
  if (currentFriendsCount >= limits.max_friends) {
    return {
      allowed: false,
      reason: `LeafyBooth giới hạn tối đa ${limits.max_friends} bạn thân để giữ Bức tường ảnh luôn gần gũi và mượt mà 🌿`,
    };
  }
  return { allowed: true };
}
