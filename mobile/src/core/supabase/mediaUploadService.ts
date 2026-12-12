import { supabase, isSupabaseConfigured } from './supabaseClient';
import { getProductionLimits } from '../utils/rateLimiter';
import { optimizeImageForUpload } from '../utils/imageQualityService';

const BUCKET_NAME = 'booth-assets';
const MAX_VIDEO_BYTES = 35 * 1024 * 1024; // 35MB cho video 15s

/**
 * Chuyển đổi URI cục bộ (file://, content://, blob:, data:image/...) thành ArrayBuffer
 * để tải lên Supabase Storage ổn định trên cả iOS, Android và Web.
 */
async function uriToArrayBuffer(uri: string): Promise<{ buffer: ArrayBuffer; contentType: string; ext: string }> {
  const response = await fetch(uri);
  const arrayBuffer = await response.arrayBuffer();
  const headerType = response.headers.get('content-type') || '';

  let contentType = 'image/jpeg';
  let ext = 'jpg';

  if (uri.startsWith('data:image/png') || headerType.includes('png')) {
    contentType = 'image/png';
    ext = 'png';
  } else if (uri.startsWith('data:image/webp') || headerType.includes('webp')) {
    contentType = 'image/webp';
    ext = 'webp';
  } else if (headerType.includes('mp4') || uri.endsWith('.mp4')) {
    contentType = 'video/mp4';
    ext = 'mp4';
  }

  return { buffer: arrayBuffer, contentType, ext };
}

/**
 * Tải 1 ảnh cục bộ lên Supabase Storage bucket `booth-assets` (tự động retry 1 lần).
 * - Nếu URI đã là https:// (ảnh sẵn trên mạng) hoặc chưa cấu hình Supabase -> trả nguyên URI.
 */
export async function uploadLocalImage(localUri: string, storagePathPrefix: string): Promise<string> {
  if (!localUri) return localUri;
  if (!isSupabaseConfigured()) return localUri;
  if (localUri.startsWith('http://') || localUri.startsWith('https://')) {
    return localUri;
  }

  const attemptUpload = async (): Promise<string> => {
    // Chuẩn hóa ảnh tối đa 2048px sắc nét, giữ nguyên tỷ lệ (không upscale), đúng EXIF trước khi upload
    const preparedUri = await optimizeImageForUpload(localUri, 2048, 0.9);
    const { buffer, contentType, ext } = await uriToArrayBuffer(preparedUri);
    const maxAllowedBytes =
      contentType.startsWith('video/')
        ? MAX_VIDEO_BYTES
        : getProductionLimits().max_image_upload_bytes;

    if (buffer.byteLength > maxAllowedBytes) {
      throw new Error('FILE_TOO_LARGE');
    }

    const cleanPath = `${storagePathPrefix}_${Date.now()}.${ext}`.replace(/^\/+/, '');

    const { error } = await supabase.storage.from(BUCKET_NAME).upload(cleanPath, buffer, {
      contentType,
      cacheControl: '31536000',
      upsert: true,
    });

    if (error) {
      throw new Error(error.message);
    }

    const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(cleanPath);
    return data?.publicUrl || localUri;
  };

  try {
    return await attemptUpload();
  } catch {
    // Tự động retry 1 lần nếu mạng chập chờn
    try {
      await new Promise((r) => setTimeout(r, 350));
      return await attemptUpload();
    } catch {
      return localUri;
    }
  }
}

/**
 * Upload song song toàn bộ ảnh của dải Photobooth (tối đa 4 tấm) lên Supabase Storage.
 */
export async function uploadStripPhotos(
  userId: string,
  momentId: string,
  uris: string[]
): Promise<string[]> {
  if (!uris || uris.length === 0) return [];
  if (!isSupabaseConfigured()) return uris;

  const safeUid = (userId || 'guest').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeMid = (momentId || `m_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_');

  return Promise.all(
    uris.map((uri, idx) =>
      uploadLocalImage(uri, `moments/${safeUid}/${safeMid}/slot_${idx}`)
    )
  );
}

/**
 * Upload 1 ảnh ô Co-op Photobooth 2+2 lên thư mục riêng của phòng.
 */
export async function uploadCoopSlotPhoto(
  roomId: string,
  slotIndex: number,
  localUri: string
): Promise<string> {
  if (!localUri || !isSupabaseConfigured()) return localUri;
  const safeRoom = roomId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return uploadLocalImage(localUri, `coop/${safeRoom}/slot_${slotIndex}`);
}
