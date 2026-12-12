import { Platform, Image as RNImage } from 'react-native';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

function getImageDimensions(uri: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    RNImage.getSize(
      uri,
      (width, height) => resolve({ width, height }),
      () => resolve(null)
    );
  });
}

interface ParsedSize {
  raw: string;
  width: number;
  height: number;
  longSide: number;
  ratio: number;
}

/**
 * Tự động chọn độ phân giải cảm biến (`pictureSize`) tối ưu nhất từ danh sách phần cứng hỗ trợ:
 * - Ưu tiên tỷ lệ gần chuẩn nhất (4:3 cho Photobooth, 1:1 hoặc 4:3 cho PlantView).
 * - Ưu tiên dải vàng sắc nét 1920px – 3264px (2K–3K): giữ độ chi tiết cực cao (tóc, mắt, da)
 *   nhưng tránh tạo file 48MP gây trễ màn trập & tốn RAM.
 */
export function selectOptimalPictureSize(
  availableSizes: string[],
  targetAspect: '4:3' | '1:1' = '4:3'
): string | undefined {
  if (!availableSizes || availableSizes.length === 0) return undefined;

  const targetRatio = targetAspect === '1:1' ? 1.0 : 4 / 3;

  const parsed: ParsedSize[] = availableSizes
    .map((raw) => {
      const match = raw.match(/(\d+)\s*[xX×]\s*(\d+)/);
      if (!match) return null;
      const w = Number(match[1]);
      const h = Number(match[2]);
      if (!w || !h) return null;
      const longSide = Math.max(w, h);
      const shortSide = Math.min(w, h);
      return {
        raw,
        width: w,
        height: h,
        longSide,
        ratio: longSide / shortSide,
      };
    })
    .filter((item): item is ParsedSize => item !== null);

  if (parsed.length === 0) return undefined;

  // Lọc các kích thước nằm trong dải sắc nét tối ưu (1440px – 3400px)
  const sweetSpot = parsed.filter((s) => s.longSide >= 1440 && s.longSide <= 3400);
  const candidates = sweetSpot.length > 0 ? sweetSpot : parsed.filter((s) => s.longSide <= 4200);
  const pool = candidates.length > 0 ? candidates : parsed;

  // Chấm điểm: ưu tiên đúng tỷ lệ + gần mốc 2560px (2.5K chuẩn Studio sắc nét)
  const scored = pool.sort((a, b) => {
    const ratioDiffA = Math.abs(a.ratio - targetRatio);
    const ratioDiffB = Math.abs(b.ratio - targetRatio);
    const scoreA = ratioDiffA * 1000 + Math.abs(a.longSide - 2560) * 0.25;
    const scoreB = ratioDiffB * 1000 + Math.abs(b.longSide - 2560) * 0.25;
    return scoreA - scoreB;
  });

  return scored[0]?.raw;
}

/**
 * Chuẩn hóa hình ảnh trước khi upload Cloud bằng `expo-image-manipulator`:
 * - Đảm bảo cạnh lớn nhất <= maxDimension (mặc định 2048px — siêu nét trên mọi màn hình Retina 4K)
 * - Nén JPEG chất lượng cao `compress: 0.9` giữ nguyên màu sắc sRGB & tự xoay đúng hướng EXIF
 * - Luôn nhẹ (< 1.5MB) để vượt qua giới hạn 3MB của Supabase Storage và tải tức thì trên Feed/Widget
 */
export async function optimizeImageForUpload(
  localUri: string,
  maxDimension = 2048,
  compress = 0.9
): Promise<string> {
  if (!localUri) return localUri;
  if (localUri.startsWith('http://') || localUri.startsWith('https://')) {
    return localUri;
  }
  // Không can thiệp video .mp4
  if (localUri.toLowerCase().endsWith('.mp4')) {
    return localUri;
  }

  try {
    const context = ImageManipulator.manipulate(localUri);
    // Chỉ downscale khi ảnh vượt quá maxDimension (KHÔNG bao giờ upscale ảnh nhỏ làm mềm nét)
    if (Platform.OS !== 'web') {
      const dims = await getImageDimensions(localUri);
      if (dims && Math.max(dims.width, dims.height) > maxDimension) {
        if (dims.width >= dims.height) {
          context.resize({ width: maxDimension });
        } else {
          context.resize({ height: maxDimension });
        }
      }
    }
    const rendered = await context.renderAsync();
    const saved = await rendered.saveAsync({
      format: SaveFormat.JPEG,
      compress,
    });
    return saved?.uri || localUri;
  } catch {
    return localUri;
  }
}
