import React, { useEffect } from 'react';
import { Pressable, PressableProps, StyleProp, ViewStyle } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useReducedMotion,
  withSpring,
  withDelay,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { MOTION_SPRINGS } from '../theme/motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface MotionPressableProps extends Omit<PressableProps, 'style'> {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Độ lún khi nhấn giữ (mặc định 0.95) */
  pressScale?: number;
  /** Bật độ nảy mượt hơn (dùng cho nút chụp chính, icon reaction) */
  bouncy?: boolean;
}

/**
 * Nút bấm vật lý chuẩn Motion v15 chạy 120fps trực tiếp trên UI Thread (Reanimated v4).
 * Nhấn vào lún êm, nhả ra nảy đàn hồi tự nhiên thay vì nhảy frame cứng nhắc.
 */
export const MotionPressable: React.FC<MotionPressableProps> = ({
  children,
  style,
  pressScale = 0.95,
  bouncy = false,
  onPressIn,
  onPressOut,
  disabled,
  ...rest
}) => {
  const scale = useSharedValue(1);
  const reducedMotion = useReducedMotion();
  const springConfig = bouncy ? MOTION_SPRINGS.bouncy : MOTION_SPRINGS.snappy;

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={(e) => {
        if (!disabled) {
          scale.value = reducedMotion
            ? pressScale
            : withSpring(pressScale, MOTION_SPRINGS.snappy);
        }
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.value = reducedMotion ? 1 : withSpring(1, springConfig);
        onPressOut?.(e);
      }}
      style={[style, animatedStyle]}
    >
      {children}
    </AnimatedPressable>
  );
};

interface MotionFadeInProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  delay?: number;
  offsetY?: number;
}

/**
 * Hiệu ứng xuất hiện mượt chuẩn Motion (`initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}`)
 */
export const MotionFadeIn: React.FC<MotionFadeInProps> = ({
  children,
  style,
  delay = 0,
  offsetY = 14,
}) => {
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(reducedMotion ? 1 : 0);
  const translateY = useSharedValue(reducedMotion ? 0 : offsetY);

  useEffect(() => {
    if (reducedMotion) {
      opacity.value = 1;
      translateY.value = 0;
      return;
    }
    opacity.value = withDelay(
      delay,
      withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic) })
    );
    translateY.value = withDelay(delay, withSpring(0, MOTION_SPRINGS.smooth));
  }, [delay, opacity, reducedMotion, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
};

interface MotionPopProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Thay đổi triggerKey để kích hoạt lại nhịp nảy spring pop-in */
  triggerKey?: string | number;
  fromScale?: number;
}

/**
 * Hiệu ứng pop-in đàn hồi (cực hợp cho số đếm ngược 3-2-1, preview ảnh mới chụp, đổi khung/họa tiết)
 */
export const MotionPop: React.FC<MotionPopProps> = ({
  children,
  style,
  triggerKey,
  fromScale = 0.86,
}) => {
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(reducedMotion ? 1 : fromScale);
  const opacity = useSharedValue(reducedMotion ? 1 : 0.65);

  useEffect(() => {
    if (reducedMotion) {
      scale.value = 1;
      opacity.value = 1;
      return;
    }
    scale.value = fromScale;
    opacity.value = 0.65;
    scale.value = withSpring(1, MOTION_SPRINGS.bouncy);
    opacity.value = withTiming(1, { duration: 160 });
  }, [triggerKey, fromScale, opacity, reducedMotion, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
};
