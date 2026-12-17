import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  TextInput,
  Animated,
  ScrollView,
  Image,
  PanResponder,
  Platform,
  Alert,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRouter } from 'expo-router';
import { colors } from '../../../core/theme/colors';
import { theme } from '../../../core/theme/theme';
import { MotionPop, MotionPressable } from '../../../core/components/MotionPrimitives';
import { useMomentsStore } from '../hooks/useMomentsStore';
import { playShutterSound } from '../../booth/services/soundService';
import { selectOptimalPictureSize } from '../../../core/utils/imageQualityService';

const CAPTURE_QUALITY = 0.92;
const CAPTURE_RETRY_QUALITY = 0.82;
const CAPTURE_TIMEOUT_MS = 4500;

interface PlantViewProps {
  onOpenFeed?: () => void;
  pullUpPanResponder?: any;
  isCameraActive?: boolean;
}

export const PlantView: React.FC<PlantViewProps> = ({
  onOpenFeed,
  pullUpPanResponder,
  isCameraActive = true,
}) => {
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);
  const isCameraReadyRef = useRef(false);
  const isCapturingRef = useRef(false);
  const isMountedRef = useRef(true);
  const sendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Dùng selectors riêng biệt để tránh re-render CameraView khi state khác thay đổi
  const latestMoment = useMomentsStore((s) => s.moments[0]);
  const momentsCount = useMomentsStore((s) => s.moments.length);
  const friends = useMomentsStore((s) => s.friends);
  const selectedRecipientIds = useMomentsStore((s) => s.selectedRecipientIds);
  const isAllSelected = useMomentsStore((s) => s.isAllSelected);
  const toggleSelectAll = useMomentsStore((s) => s.toggleSelectAll);
  const toggleSelectFriend = useMomentsStore((s) => s.toggleSelectFriend);
  const sendMoment = useMomentsStore((s) => s.sendMoment);
  const setViewMode = useMomentsStore((s) => s.setViewMode);

  const [caption, setCaption] = useState('');
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [flash, setFlash] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<0 | 0.2>(0);
  const [optimalPictureSize, setOptimalPictureSize] = useState<string | undefined>(undefined);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [sentToast, setSentToast] = useState(false);

  // Review & Approval states before posting to Locket widget
  const [capturedPhotoUri, setCapturedPhotoUri] = useState<string | null>(null);
  const [isPhotoMirrored, setIsPhotoMirrored] = useState(false);

  const flashAnim = useRef(new Animated.Value(0)).current;
  const bounceAnim = useRef(new Animated.Value(0)).current;

  const shouldRenderCamera = Boolean(permission?.granted && isCameraActive && !capturedPhotoUri);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      isCapturingRef.current = false;
      isCameraReadyRef.current = false;
      if (sendTimerRef.current) {
        clearTimeout(sendTimerRef.current);
        sendTimerRef.current = null;
      }
    };
  }, []);

  // Reset camera ready khi tắt camera hoặc đổi cam trước/sau
  useEffect(() => {
    if (!shouldRenderCamera) {
      isCameraReadyRef.current = false;
    }
    setOptimalPictureSize(undefined);
  }, [shouldRenderCamera, facing]);

  // Hiệu ứng nhấp nhô nhẹ cho icon kéo lên ▲ (chỉ chạy khi đang active màn hình camera)
  useEffect(() => {
    if (!isCameraActive || capturedPhotoUri) {
      bounceAnim.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bounceAnim, {
          toValue: -4,
          duration: 650,
          useNativeDriver: true,
        }),
        Animated.timing(bounceAnim, {
          toValue: 0,
          duration: 650,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [bounceAnim, isCameraActive, capturedPhotoUri]);

  // Cử chỉ vuốt lên trên màn hình chụp để kéo hộp ảnh lên
  const swipeUpResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, g) => {
        return g.dy < -20 && Math.abs(g.dy) > Math.abs(g.dx);
      },
      onPanResponderRelease: (_, g) => {
        if (g.dy < -40) {
          if (onOpenFeed) onOpenFeed();
          else setViewMode('pick');
        }
      },
    })
  ).current;

  useEffect(() => {
    if (!permission?.granted) {
      requestPermission();
    }
  }, []);

  const handleCameraReady = useCallback(() => {
    isCameraReadyRef.current = true;
    if (Platform.OS !== 'web' && cameraRef.current?.getAvailablePictureSizesAsync) {
      cameraRef.current
        .getAvailablePictureSizesAsync()
        .then((sizes) => {
          const best = selectOptimalPictureSize(sizes, '4:3');
          if (best && isMountedRef.current) {
            setOptimalPictureSize(best);
          }
        })
        .catch(() => {});
    }
  }, []);

  const handleCameraMountError = useCallback(() => {
    isCameraReadyRef.current = false;
  }, []);

  const triggerScreenFlash = useCallback(() => {
    flashAnim.setValue(1);
    Animated.timing(flashAnim, {
      toValue: 0,
      duration: 140,
      useNativeDriver: true,
    }).start();
  }, [flashAnim]);

  const captureWithTimeout = useCallback(async (quality: number): Promise<string> => {
    if (!cameraRef.current) return '';
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    try {
      const photo = await Promise.race([
        cameraRef.current.takePictureAsync({
          quality,
          skipProcessing: false,
          shutterSound: false,
          exif: false,
          base64: false,
        }),
        new Promise<null>((_, reject) => {
          timeoutId = setTimeout(() => reject(new Error('capture_timeout')), CAPTURE_TIMEOUT_MS);
        }),
      ]);
      return photo?.uri || '';
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }, []);

  // Bước 1: Chụp ảnh dừng lại xem trước (Zero Shutter Lag + Capture Lock + Auto Retry)
  const handleCapturePhoto = useCallback(async () => {
    if (isSending || isCapturingRef.current) return;
    isCapturingRef.current = true;
    setIsCapturing(true);
    triggerScreenFlash();
    playShutterSound();

    let photoUri = '';
    const hasHardwareCamera = Boolean(permission?.granted && cameraRef.current);

    try {
      if (hasHardwareCamera) {
        // Chờ tối đa 1200ms nếu camera vừa khởi động lại sau khi chuyển tab
        if (!isCameraReadyRef.current) {
          const start = Date.now();
          while (!isCameraReadyRef.current && Date.now() - start < 1200) {
            await new Promise((r) => setTimeout(r, 60));
          }
        }
        try {
          photoUri = await captureWithTimeout(CAPTURE_QUALITY);
        } catch {
          if (isMountedRef.current && cameraRef.current) {
            await new Promise((r) => setTimeout(r, 120));
            try {
              photoUri = await captureWithTimeout(CAPTURE_RETRY_QUALITY);
            } catch {
              photoUri = '';
            }
          }
        }
      }
    } finally {
      isCapturingRef.current = false;
      if (isMountedRef.current) setIsCapturing(false);
    }

    if (!isMountedRef.current) return;

    if (!photoUri) {
      if (Platform.OS === 'web' || !permission?.granted) {
        photoUri = `https://picsum.photos/seed/moment_${Date.now()}/1080/1080`;
      } else {
        Alert.alert('Chụp chưa thành công', 'Camera đang lấy nét, bạn vui lòng bấm chụp lại nhé.');
        return;
      }
    }

    // Native đã áp dụng mirror={facing === 'front'} lên ảnh chụp; Web cần lật hiển thị
    setCapturedPhotoUri(photoUri);
    setIsPhotoMirrored(Platform.OS === 'web' && facing === 'front');
  }, [captureWithTimeout, facing, isSending, permission?.granted, triggerScreenFlash]);

  // Nút đổi hướng lật gương thủ công 🪞
  const togglePhotoMirror = () => {
    playShutterSound();
    setIsPhotoMirrored((prev) => !prev);
  };

  // Nút Chụp lại ↺
  const handleRetake = () => {
    playShutterSound();
    setCapturedPhotoUri(null);
    setIsPhotoMirrored(false);
  };

  // Bước 2: Duyệt ảnh và Đăng lên Widget Locket
  const handleApproveAndSend = async () => {
    if (!capturedPhotoUri || isSending) return;
    setIsSending(true);
    playShutterSound();

    const sent = sendMoment(capturedPhotoUri, caption, { isMirrored: isPhotoMirrored });
    if (!sent) {
      setIsSending(false);
      return;
    }
    setCaption('');
    setCapturedPhotoUri(null);
    setIsPhotoMirrored(false);
    setSentToast(true);

    if (sendTimerRef.current) clearTimeout(sendTimerRef.current);
    sendTimerRef.current = setTimeout(() => {
      if (!isMountedRef.current) return;
      setSentToast(false);
      setIsSending(false);
      if (onOpenFeed) onOpenFeed();
      else setViewMode('pick');
    }, 1100);
  };

  const handlePickFromGallery = () => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.onchange = (e: any) => {
        const file = e.target.files?.[0];
        if (file) {
          const reader = new FileReader();
          reader.onload = (ev) => {
            const dataUrl = ev.target?.result as string;
            if (dataUrl) {
              playShutterSound();
              setCapturedPhotoUri(dataUrl);
              setIsPhotoMirrored(false);
            }
          };
          reader.readAsDataURL(file);
        }
      };
      input.click();
    } else {
      // Fallback ảnh mẫu từ thư viện
      playShutterSound();
      setCapturedPhotoUri(`https://picsum.photos/seed/gallery_${Date.now()}/600/600`);
      setIsPhotoMirrored(false);
    }
  };

  const toggleFacing = () => {
    setFacing(prev => (prev === 'front' ? 'back' : 'front'));
  };

  const toggleFlashState = () => {
    setFlash(prev => !prev);
  };

  return (
    <View style={styles.container}>
      {/* Top Header */}
      <View style={styles.topBar}>
        <Text style={styles.topTitle}>Khoảnh khắc</Text>
        <View style={styles.topRightRow}>
          {/* Nút Chuyển sang Tạo Khung Studio */}
          <Pressable
            onPress={() => {
              playShutterSound();
              router.push('/studio' as any);
            }}
            style={({ pressed }) => [
              styles.topStudioBtn,
              { transform: [{ scale: pressed ? 0.94 : 1 }] },
            ]}
          >
            <Text style={styles.topStudioBtnText}>🎨 Tạo khung</Text>
          </Pressable>

          {/* Nút Bạn bè */}
          <Pressable
            onPress={() => {
              playShutterSound();
              router.push('/friends' as any);
            }}
            style={({ pressed }) => [
              styles.friendsPill,
              { transform: [{ scale: pressed ? 0.95 : 1 }] },
            ]}
          >
            <Text style={styles.friendsPillText}>👥 {friends.length}</Text>
          </Pressable>

          <Pressable
            onPress={onOpenFeed || (() => setViewMode('pick'))}
            style={({ pressed }) => [
              styles.switchViewPill,
              { transform: [{ scale: pressed ? 0.95 : 1 }] },
            ]}
          >
            <Text style={styles.switchViewPillText}>📬</Text>
          </Pressable>
        </View>
      </View>

      {/* 1:1 Camera Viewfinder có hỗ trợ cử chỉ vuốt kéo lên */}
      <View
        {...swipeUpResponder.panHandlers}
        style={styles.viewfinderContainer}
      >
        <View style={styles.viewfinder}>
          {capturedPhotoUri ? (
            <MotionPop triggerKey={capturedPhotoUri} fromScale={0.95} style={{ flex: 1 }}>
              {/* Ảnh vừa chụp hiển thị tĩnh để người dùng xem trước và duyệt */}
              <ExpoImage
                source={{ uri: capturedPhotoUri }}
                style={[
                  styles.cameraView,
                  isPhotoMirrored && { transform: [{ scaleX: -1 }] },
                ]}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={0}
              />

              {/* Nút lật gương ảnh thủ công 🪞 */}
              <Pressable
                onPress={togglePhotoMirror}
                style={({ pressed }) => [
                  styles.reviewMirrorBtn,
                  { transform: [{ scale: pressed ? 0.92 : 1 }] },
                ]}
              >
                <Text style={styles.reviewMirrorText}>🪞</Text>
              </Pressable>

              {/* Huy hiệu chế độ xem trước */}
              <View style={styles.reviewStatusBadge} pointerEvents="none">
                <Text style={styles.reviewStatusBadgeText}>👀 Xem trước</Text>
              </View>

              {/* Ô nhập chú thích nổi ở đáy ảnh xem trước */}
              <View style={styles.captionInputWrapper}>
                <TextInput
                  style={styles.captionInput}
                  placeholder="Viết chú thích cho ảnh..."
                  placeholderTextColor="#8E8E93"
                  value={caption}
                  onChangeText={setCaption}
                  maxLength={80}
                />
              </View>
            </MotionPop>
          ) : (
            <>
              {shouldRenderCamera ? (
                <CameraView
                  ref={cameraRef}
                  style={[
                    styles.cameraView,
                    Platform.OS === 'web' && facing === 'front' && { transform: [{ scaleX: -1 }] },
                  ]}
                  active={shouldRenderCamera}
                  facing={facing}
                  flash={flash ? (facing === 'front' ? 'screen' : 'on') : 'off'}
                  zoom={zoomLevel}
                  mirror={facing === 'front'}
                  animateShutter={false}
                  mode="picture"
                  ratio="4:3"
                  pictureSize={optimalPictureSize}
                  autofocus="off"
                  onCameraReady={handleCameraReady}
                  onMountError={handleCameraMountError}
                />
              ) : permission?.granted ? (
                <View style={styles.simulatedCamera} />
              ) : (
                <Pressable
                  style={styles.simulatedCamera}
                  onPress={() => {
                    if (permission?.canAskAgain) requestPermission();
                  }}
                >
                  <Text style={styles.cameraIcon}>🌿</Text>
                  <Text style={styles.simulatedNotice}>
                    {permission?.canAskAgain ? 'Chạm để cấp quyền camera' : 'Camera Plant vuông 1:1'}
                  </Text>
                </Pressable>
              )}

              {/* Flash chớp sáng */}
              <Animated.View
                pointerEvents="none"
                style={[styles.flashOverlay, { opacity: flashAnim }]}
              />

              {/* Icon Flash trên góc trái */}
              <Pressable
                onPress={toggleFlashState}
                style={[styles.cameraTopButton, styles.flashButton, flash && styles.flashButtonActive]}
              >
                <Text style={styles.cameraTopButtonText}>{flash ? '⚡' : '🌩'}</Text>
              </Pressable>

              {/* Huy hiệu HD Pro */}
              <View pointerEvents="none" style={styles.locket4kBadge}>
                <Text style={styles.locket4kBadgeText}>✨ HD PRO</Text>
              </View>

              {/* Zoom 1x / 2x góc phải */}
              <Pressable
                onPress={() => {
                  playShutterSound();
                  setZoomLevel((prev) => (prev === 0 ? 0.2 : 0));
                }}
                style={({ pressed }) => [
                  styles.cameraTopButton,
                  styles.zoomPill,
                  { transform: [{ scale: pressed ? 0.92 : 1 }] },
                ]}
              >
                <Text style={styles.zoomText}>{zoomLevel === 0 ? '1×' : '2×'}</Text>
              </Pressable>

              {/* Ô nhập chú thích nổi ở đáy khung ngắm */}
              <View style={styles.captionInputWrapper}>
                <TextInput
                  style={styles.captionInput}
                  placeholder="Thêm vài chữ..."
                  placeholderTextColor="#6B7280"
                  value={caption}
                  onChangeText={setCaption}
                  maxLength={80}
                />
              </View>
            </>
          )}
        </View>

        {/* Thông báo gửi thành công */}
        {sentToast && (
          <View style={styles.toastCard}>
            <Text style={styles.toastText}>
              ✓ Đã gửi cho {isAllSelected ? 'Tất cả bạn bè' : `${selectedRecipientIds.length} bạn`}!
            </Text>
          </View>
        )}
      </View>

      {/* Điều khiển Chụp & Duyệt ảnh: Nếu đã chụp thì dừng lại để xem và duyệt, ngược lại hiển thị nút chụp */}
      {capturedPhotoUri ? (
        <View style={styles.reviewActionRow}>
          {/* Nút Chụp lại ↺ */}
          <Pressable
            onPress={handleRetake}
            style={({ pressed }) => [
              styles.reviewRetakeBtn,
              { transform: [{ scale: pressed ? 0.95 : 1 }] },
            ]}
          >
            <Text style={styles.reviewRetakeIcon}>↺</Text>
          </Pressable>

          {/* Nút Duyệt & Đăng lên Widget Locket ✓ (Spring 120fps) */}
          <MotionPressable
            onPress={handleApproveAndSend}
            disabled={isSending}
            pressScale={0.94}
            bouncy
            style={styles.reviewApproveBtn}
          >
            <Text style={styles.reviewApproveIcon}>✓</Text>
            <Text style={styles.reviewApproveText}>Đăng</Text>
          </MotionPressable>
        </View>
      ) : (
        <View style={styles.shutterRow}>
          {/* Nút Thư viện */}
          <Pressable
            onPress={handlePickFromGallery}
            style={({ pressed }) => [
              styles.sideActionButton,
              { transform: [{ scale: pressed ? 0.95 : 1 }] },
            ]}
          >
            <View style={styles.galleryIcon}>
              <View style={styles.miniSun} />
              <View style={styles.miniWave} />
            </View>
          </Pressable>

          {/* Nút chụp to tròn chính giữa (Spring 120fps chuẩn Motion) */}
          <MotionPressable
            onPress={handleCapturePhoto}
            disabled={isSending || isCapturing}
            pressScale={0.89}
            bouncy
            style={[
              styles.shutterOuterRing,
              isCapturing && { opacity: 0.7 },
            ]}
          >
            <View style={styles.shutterInnerButton} />
          </MotionPressable>

          {/* Nút Đổi camera */}
          <Pressable
            onPress={toggleFacing}
            style={({ pressed }) => [
              styles.sideActionButton,
              { transform: [{ scale: pressed ? 0.95 : 1 }] },
            ]}
          >
            <Text style={styles.flipCameraIcon}>🔄</Text>
          </Pressable>
        </View>
      )}

      {/* Gửi cho (Recipients Row) */}
      <View style={styles.recipientsSection}>
        <Text style={styles.recipientsLabel}>Gửi cho</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.recipientsScroll}
        >
          {/* Tất cả */}
          <Pressable
            onPress={toggleSelectAll}
            style={styles.recipientItem}
          >
            <View
              style={[
                styles.recipientCircle,
                isAllSelected ? styles.recipientSelected : styles.recipientUnselected,
              ]}
            >
              <Text style={styles.checkmarkIcon}>✓</Text>
            </View>
            <Text style={[styles.recipientName, isAllSelected && styles.recipientNameActive]}>
              Tất cả
            </Text>
          </Pressable>

          {/* Từng bạn bè */}
          {friends.map(friend => {
            const isSelected = !isAllSelected && selectedRecipientIds.includes(friend.id);
            return (
              <Pressable
                key={friend.id}
                onPress={() => toggleSelectFriend(friend.id)}
                style={styles.recipientItem}
              >
                <View
                  style={[
                    styles.recipientCircle,
                    { backgroundColor: friend.avatarColor },
                    isSelected && styles.recipientCircleActive,
                  ]}
                >
                  <Text style={styles.friendLetter}>{friend.avatarLetter}</Text>
                  {isSelected && (
                    <View style={styles.smallBadgeCheck}>
                      <Text style={styles.miniCheck}>✓</Text>
                    </View>
                  )}
                </View>
                <Text
                  style={[
                    styles.recipientName,
                    isSelected && styles.recipientNameActive,
                  ]}
                  numberOfLines={1}
                >
                  {friend.name}
                </Text>
              </Pressable>
            );
          })}

          {/* Nút Thêm bạn */}
          <Pressable
            onPress={() => {
              playShutterSound();
              router.push('/friends' as any);
            }}
            style={({ pressed }) => [
              styles.recipientItem,
              { transform: [{ scale: pressed ? 0.94 : 1 }] },
            ]}
          >
            <View style={styles.addFriendCircle}>
              <Text style={styles.addFriendPlus}>+</Text>
            </View>
            <Text style={styles.recipientName}>Thêm</Text>
          </Pressable>
        </ScrollView>
      </View>

      {/* Thanh kéo lên Bức tường ảnh Leafy (Leafy Pull-Up Drawer Bar) */}
      <Pressable
        {...(pullUpPanResponder ? pullUpPanResponder.panHandlers : {})}
        onPress={onOpenFeed || (() => setViewMode('pick'))}
        style={({ pressed }) => [
          styles.leafyPullUpBar,
          { transform: [{ scale: pressed ? 0.98 : 1 }] },
        ]}
      >
        <View style={styles.pullUpThumbWrapper}>
          {latestMoment?.stripPhotos && latestMoment.stripPhotos.length > 1 ? (
            <View
              style={[
                styles.pullUpStripThumb,
                { backgroundColor: latestMoment.frameColor || '#FF8FC7' },
              ]}
            >
              <View style={styles.pullUpMiniGrid}>
                {latestMoment.stripPhotos.slice(0, 4).map((pUrl, idx) => (
                  <Image
                    key={idx}
                    source={{ uri: pUrl }}
                    style={styles.pullUpMiniCell}
                    resizeMode="cover"
                  />
                ))}
              </View>
            </View>
          ) : latestMoment?.photoUrl ? (
            <View
              style={[
                styles.pullUpThumb,
                Boolean(latestMoment.frameColor) && {
                  backgroundColor: latestMoment.frameColor,
                  padding: 2,
                  borderRadius: 12,
                  overflow: 'hidden',
                },
              ]}
            >
              <Image
                source={{ uri: latestMoment.photoUrl }}
                style={{
                  width: '100%',
                  height: '100%',
                  borderRadius: Boolean(latestMoment.frameColor) ? 10 : 12,
                }}
              />
            </View>
          ) : (
            <View style={styles.pullUpThumbPlaceholder}>
              <Text style={{ fontSize: 16 }}>💛</Text>
            </View>
          )}
          {latestMoment && !latestMoment.isSeen && (
            <View style={styles.unreadDot} />
          )}
        </View>

        <View style={styles.pullUpTextCol}>
          <View style={styles.pullUpTitleRow}>
            <Text style={styles.pullUpTitle}>▲ Kéo lên xem Hộp ảnh</Text>
            <View style={styles.pullUpCountBadge}>
              <Text style={styles.pullUpCountText}>{momentsCount}</Text>
            </View>
          </View>
          <Text style={styles.pullUpSubtitle} numberOfLines={1}>
            {latestMoment ? `Ảnh mới nhất từ ${latestMoment.senderName} · ${latestMoment.timeAgo}` : 'Xem kỷ niệm bạn bè'}
          </Text>
        </View>

        <Animated.View style={[styles.pullUpArrowBtn, { transform: [{ translateY: bounceAnim }] }]}>
          <Text style={styles.pullUpArrowIcon}>▲</Text>
        </Animated.View>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.darkBg, // Midnight OLED pure dark
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.lg,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  topTitle: {
    fontSize: 28,
    fontWeight: '900',
    color: colors.white,
    letterSpacing: -0.5,
  },
  topRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  topStudioBtn: {
    backgroundColor: 'rgba(200, 241, 53, 0.15)',
    borderWidth: 1.5,
    borderColor: colors.accentYellow,
    borderRadius: 20,
    paddingHorizontal: 11,
    paddingVertical: 5,
    ...theme.shadows.darkSoft,
  },
  topStudioBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.accentYellow,
  },
  friendsPill: {
    backgroundColor: colors.darkSurfaceElevated,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.darkBorder,
    paddingHorizontal: 12,
    paddingVertical: 5,
    ...theme.shadows.darkSoft,
  },
  friendsPillText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  switchViewPill: {
    backgroundColor: colors.accentYellow,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.darkBorder,
    paddingHorizontal: 12,
    paddingVertical: 5,
    ...theme.shadows.darkSoft,
  },
  switchViewPillText: {
    fontSize: 13,
    fontWeight: '900',
    color: colors.ink,
  },
  topLatestMomentPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.darkSurface,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.darkBorder,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 8,
    gap: 8,
    ...theme.shadows.darkSoft,
  },
  topMomentAvatarCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.darkBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topMomentAvatarLetter: {
    fontSize: 12,
    fontWeight: '900',
    color: colors.ink,
  },
  topMomentContentCol: {
    flex: 1,
  },
  topMomentSenderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  topMomentSenderName: {
    fontSize: 12,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  topMomentTimeBadge: {
    backgroundColor: colors.accentYellow,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.darkBorder,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  topMomentTimeText: {
    fontSize: 9,
    fontWeight: '900',
    color: colors.ink,
  },
  topMomentCaption: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: 1,
  },
  topMomentThumbBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.darkBorder,
    overflow: 'hidden',
    backgroundColor: colors.darkSurfaceElevated,
  },
  topMomentThumb: {
    width: '100%',
    height: '100%',
  },
  topMomentStripThumb: {
    width: '100%',
    height: '100%',
    padding: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topMomentMiniGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 1.5,
    width: 27,
    height: 27,
    justifyContent: 'center',
    alignItems: 'center',
  },
  topMomentMiniCell: {
    width: 12,
    height: 12,
    borderRadius: 2,
  },
  viewfinderContainer: {
    alignItems: 'center',
    position: 'relative',
  },
  viewfinder: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 26,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#000000',
    ...theme.shadows.darkSoft,
  },
  cameraView: {
    flex: 1,
  },
  simulatedCamera: {
    flex: 1,
    backgroundColor: '#111319',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraIcon: {
    fontSize: 56,
    marginBottom: 8,
  },
  simulatedNotice: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.lime,
  },
  flashOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#FFFFFF',
    zIndex: 10,
  },
  cameraTopButton: {
    position: 'absolute',
    top: 14,
    zIndex: 5,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.darkBorder,
    backgroundColor: 'rgba(18, 20, 26, 0.8)',
    alignItems: 'center',
    justifyContent: 'center',
    ...theme.shadows.darkSoft,
  },
  flashButton: {
    left: 14,
    width: 36,
    height: 36,
  },
  flashButtonActive: {
    backgroundColor: colors.accentYellow,
    borderColor: colors.accentYellow,
  },
  cameraTopButtonText: {
    fontSize: 16,
  },
  zoomPill: {
    right: 14,
    width: 44,
    height: 32,
  },
  locket4kBadge: {
    position: 'absolute',
    top: 14,
    alignSelf: 'center',
    backgroundColor: 'rgba(20, 22, 29, 0.75)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 217, 61, 0.35)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    zIndex: 10,
  },
  locket4kBadgeText: {
    fontSize: 9,
    fontWeight: '900',
    color: colors.accentYellow,
    letterSpacing: 0.5,
  },
  zoomText: {
    fontSize: 13,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  captionInputWrapper: {
    position: 'absolute',
    bottom: 14,
    left: 14,
    right: 14,
    zIndex: 5,
  },
  captionInput: {
    backgroundColor: 'rgba(18, 20, 26, 0.88)',
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: colors.darkBorder,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    ...theme.shadows.darkSoft,
  },
  toastCard: {
    position: 'absolute',
    top: 20,
    backgroundColor: colors.lime,
    borderRadius: 20,
    borderWidth: 2.5,
    borderColor: colors.ink,
    paddingHorizontal: 18,
    paddingVertical: 8,
    zIndex: 20,
    ...theme.shadows.hard,
  },
  toastText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.ink,
  },
  // Review & Mirror Preview styles
  reviewMirrorBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 10,
    backgroundColor: 'rgba(10, 10, 12, 0.82)',
    borderWidth: 1.5,
    borderColor: colors.accentYellow,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    ...theme.shadows.darkSoft,
  },
  reviewMirrorText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.accentYellow,
  },
  reviewStatusBadge: {
    position: 'absolute',
    top: 14,
    left: 14,
    zIndex: 10,
    backgroundColor: 'rgba(10, 10, 12, 0.8)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  reviewStatusBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#F3F4F6',
  },
  reviewActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 6,
    marginVertical: 10,
  },
  reviewRetakeBtn: {
    flex: 1,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#1E2028',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    ...theme.shadows.darkSoft,
  },
  reviewRetakeIcon: {
    fontSize: 18,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  reviewRetakeText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  reviewApproveBtn: {
    flex: 1.5,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.accentYellow,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    ...theme.shadows.hard,
  },
  reviewApproveIcon: {
    fontSize: 18,
    fontWeight: '900',
    color: colors.ink,
  },
  reviewApproveText: {
    fontSize: 15,
    fontWeight: '900',
    color: colors.ink,
  },
  shutterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    marginVertical: 4,
  },
  sideActionButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.darkSurfaceElevated,
    borderWidth: 1.5,
    borderColor: colors.darkBorder,
    alignItems: 'center',
    justifyContent: 'center',
    ...theme.shadows.darkSoft,
  },
  galleryIcon: {
    width: 28,
    height: 28,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.darkBorder,
    backgroundColor: '#FFCC80',
    overflow: 'hidden',
    position: 'relative',
  },
  miniSun: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FB8C00',
    position: 'absolute',
    top: 3,
    right: 4,
  },
  miniWave: {
    height: 12,
    backgroundColor: '#F57C00',
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 6,
  },
  shutterOuterRing: {
    width: 86,
    height: 86,
    borderRadius: 43,
    borderWidth: 4,
    borderColor: 'rgba(255, 255, 255, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  shutterInnerButton: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: colors.accentYellow,
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    ...theme.shadows.darkSoft,
  },
  flipCameraIcon: {
    fontSize: 22,
  },
  recipientsSection: {
    marginBottom: 8,
  },
  recipientsLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.white,
    marginBottom: 8,
  },
  recipientsScroll: {
    flexDirection: 'row',
    gap: 14,
    paddingBottom: 4,
  },
  recipientItem: {
    alignItems: 'center',
    width: 54,
  },
  recipientCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: colors.darkBorder,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    ...theme.shadows.darkSoft,
  },
  recipientSelected: {
    backgroundColor: colors.accentYellow,
  },
  recipientUnselected: {
    backgroundColor: colors.darkSurfaceElevated,
  },
  recipientCircleActive: {
    borderWidth: 2.5,
    borderColor: '#FFE600',
  },
  checkmarkIcon: {
    fontSize: 22,
    fontWeight: '900',
    color: colors.ink,
  },
  friendLetter: {
    fontSize: 18,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  smallBadgeCheck: {
    position: 'absolute',
    bottom: -3,
    right: -3,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.accentYellow,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniCheck: {
    fontSize: 10,
    fontWeight: '900',
    color: colors.ink,
  },
  addFriendCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.4)',
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  addFriendPlus: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.white,
  },
  recipientName: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: 4,
    textAlign: 'center',
  },
  recipientNameActive: {
    color: '#FFE600',
    fontWeight: '900',
  },
  leafyPullUpBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.darkSurface,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: colors.darkBorder,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 6,
    marginBottom: 2,
    gap: 12,
    ...theme.shadows.darkSoft,
  },
  pullUpThumbWrapper: {
    position: 'relative',
  },
  pullUpThumb: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.darkBorder,
  },
  pullUpStripThumb: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.darkBorder,
    padding: 2.5,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  pullUpMiniGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 2,
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pullUpMiniCell: {
    width: 16,
    height: 16,
    borderRadius: 3,
  },
  pullUpThumbPlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.accentYellow,
    borderWidth: 1.5,
    borderColor: colors.darkBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#FF4F8B',
    borderWidth: 2,
    borderColor: colors.darkBg,
  },
  pullUpTextCol: {
    flex: 1,
  },
  pullUpTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pullUpTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  pullUpCountBadge: {
    backgroundColor: colors.accentYellow,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.darkBorder,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  pullUpCountText: {
    fontSize: 10,
    fontWeight: '900',
    color: colors.ink,
  },
  pullUpSubtitle: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: 2,
  },
  pullUpArrowBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.darkSurfaceElevated,
    borderWidth: 1.5,
    borderColor: colors.darkBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pullUpArrowIcon: {
    fontSize: 13,
    fontWeight: '900',
    color: colors.textPrimary,
  },
});
