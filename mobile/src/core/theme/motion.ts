import type { WithSpringConfig } from 'react-native-reanimated';

/**
 * Hệ thống chuyển động vật lý (Spring Physics) lấy chuẩn từ Motion v15 (motiondivision/motion)
 * áp dụng cho UI thread 60/120fps của React Native Reanimated v4 trên Mobile.
 *
 * Công thức chuyển đổi SwiftUI / Motion `visualDuration` + `bounce` sang (stiffness, damping, mass):
 * - bounce = 0    -> Critically damped (êm, không rung lắc)
 * - bounce = 0.25 -> Nảy nhẹ tinh tế (snappy / tactile)
 * - bounce = 0.42 -> Nảy sống động (Sticker Pop / countdown / heart pop)
 */
export function createMotionSpring(visualDuration = 0.3, bounce = 0.2): WithSpringConfig {
  const safeDuration = Math.max(0.1, Math.min(visualDuration, 1.5));
  const safeBounce = Math.max(-0.5, Math.min(bounce, 0.75));
  const angularFreq = (2 * Math.PI) / safeDuration;
  const stiffness = Math.round(angularFreq * angularFreq);
  const dampingRatio = safeBounce < 0 ? 1 / Math.max(1 + safeBounce, 0.05) : Math.max(1 - safeBounce, 0.05);
  const damping = Math.round(2 * dampingRatio * angularFreq * 10) / 10;

  return {
    mass: 1,
    stiffness,
    damping,
  };
}

export const MOTION_SPRINGS = {
  /** Phản hồi chạm tức thì cho nút bấm, tab, chip chọn khung/họa tiết */
  snappy: createMotionSpring(0.24, 0.2),
  /** Nảy vui mắt cho số đếm ngược 3-2-1, thả tim, huy hiệu pop-in */
  bouncy: createMotionSpring(0.32, 0.38),
  /** Êm mượt không rung thừa cho kéo mở Feed Sheet, in dải ảnh từ khe */
  smooth: createMotionSpring(0.38, 0.08),
  /** Dịu nhẹ sang trọng cho thẻ xuất hiện tuần tự khi vào màn hình */
  gentle: createMotionSpring(0.45, 0.12),
} as const;

/** Cấu hình tương thích React Native Animated.spring (cho PanResponder / native driver cũ) */
export const RN_MOTION_SPRINGS = {
  smooth: {
    stiffness: 270,
    damping: 30,
    mass: 1,
    useNativeDriver: true,
  },
  bouncy: {
    stiffness: 340,
    damping: 18,
    mass: 0.9,
    useNativeDriver: true,
  },
  snappy: {
    stiffness: 420,
    damping: 26,
    mass: 0.85,
    useNativeDriver: true,
  },
} as const;
