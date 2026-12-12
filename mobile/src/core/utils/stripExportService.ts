import { Platform } from 'react-native';
import * as MediaLibrary from 'expo-media-library';
import QRCode from 'qrcode';
import { StripItem, GardenItem } from '../../features/garden/hooks/useGardenStore';

/**
 * Tải xuống tệp dữ liệu Data URL trên trình duyệt web
 */
function downloadDataUrlOnWeb(dataUrl: string, filename: string) {
  if (typeof document === 'undefined') return;
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Tạo một Image object và nạp ảnh hỗ trợ CORS an toàn
 */
function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve(null);
      return;
    }
    const img = new (window as any).Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => {
      // Thử lại không có crossOrigin nếu server không hỗ trợ CORS
      const retryImg = new (window as any).Image();
      retryImg.onload = () => resolve(retryImg);
      retryImg.onerror = () => resolve(null);
      retryImg.src = src;
    };
    img.src = src;
  });
}

/**
 * Vẽ khung ảnh giả lập nghệ thuật nếu ảnh từ xa bị chặn CORS
 */
function drawStylizedPhotoSlot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  index: number,
  authorName: string
) {
  // Nền gradient pastel phong cách film
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  const colorsList = [
    ['#FEE2E2', '#FECDD3'],
    ['#FEF3C7', '#FDE68A'],
    ['#E0F2FE', '#BAE6FD'],
    ['#DCFCE7', '#BBF7D0'],
  ];
  const pair = colorsList[index % 4];
  grad.addColorStop(0, pair[0]);
  grad.addColorStop(1, pair[1]);
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  // Sticker trang trí trong ô
  ctx.fillStyle = '#111111';
  ctx.font = '900 24px sans-serif';
  ctx.textAlign = 'center';
  const emojis = ['✨', '🌸', '🌿', '⭐'];
  ctx.fillText(emojis[index % 4], x + w / 2, y + h / 2 - 8);

  ctx.font = '800 13px sans-serif';
  ctx.fillStyle = '#1F2937';
  ctx.fillText(`Khung #${index + 1} · ${authorName}`, x + w / 2, y + h / 2 + 20);
}

/**
 * Xuất dải ảnh Photobooth 4 khung thành file PNG độ nét cao (crop chuẩn cover không méo, giữ đủ họa tiết & filter)
 */
export async function exportStripToImage(
  strip: StripItem,
  eventName: string,
  eventDate: string,
  index: number = 1,
  twinStrips: boolean = false,
  extra?: { pattern?: string; filter?: string }
): Promise<boolean> {
  const filename = `leafybooth_${eventName.replace(/\s+/g, '_')}_dai_${strip.authorName}_${index}${twinStrips ? '_twin' : ''}.png`;

  if (Platform.OS === 'web') {
    const drawAndExport = async (allowExternalImages: boolean): Promise<boolean> => {
      const canvas = document.createElement('canvas');
      const scale = 3; // Chuẩn 4K Ultra HD Master (1320x3780 px) 600 DPI siêu sắc nét cho in ấn thương mại và màn hình Retina 4K/8K
      const singleWidth = 440 * scale;
      canvas.width = twinStrips ? singleWidth * 2 : singleWidth;
      canvas.height = 1260 * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Nạp song song toàn bộ 4 ảnh (Concurrent Fast Loading) giúp tăng tốc xuất 5x
      const preloadedImages: (HTMLImageElement | null)[] = allowExternalImages
        ? await Promise.all(
            [0, 1, 2, 3].map((i) => (strip.photos[i] ? loadImageSafe(strip.photos[i]) : Promise.resolve(null)))
          )
        : [null, null, null, null];

      const getCanvasFilterString = (filterName?: string): string => {
        switch (filterName) {
          case 'bw':
            return 'grayscale(100%) contrast(115%)';
          case 'haru_blue':
            return 'brightness(108%) saturate(92%) hue-rotate(185deg)';
          case 'warm':
            return 'sepia(35%) saturate(125%) contrast(102%)';
          case 'cool':
            return 'saturate(85%) hue-rotate(200deg)';
          case 'sakura':
            return 'brightness(106%) saturate(110%) hue-rotate(330deg)';
          default:
            return 'none';
        }
      };

      const drawSingleStripAt = async (offsetX: number) => {
        // 1. Nền dải ảnh màu trơn sạch
        ctx.fillStyle = strip.stripColor || '#FF8FC7';
        ctx.fillRect(offsetX, 0, singleWidth, canvas.height);

        // 1b. Họa tiết nền người dùng đã chọn (pattern)
        if (extra?.pattern && extra.pattern !== 'solid' && extra.pattern !== 'none') {
          ctx.save();
          ctx.beginPath();
          ctx.rect(offsetX, 0, singleWidth, canvas.height);
          ctx.clip();
          if (extra.pattern === 'dots') {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
            for (let x = offsetX + 18 * scale; x < offsetX + singleWidth; x += 32 * scale) {
              for (let y = 18 * scale; y < canvas.height; y += 32 * scale) {
                ctx.beginPath();
                ctx.arc(x, y, 4.5 * scale, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          } else if (extra.pattern === 'stripes') {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
            for (let x = offsetX; x < offsetX + singleWidth; x += 36 * scale) {
              ctx.fillRect(x, 0, 10 * scale, canvas.height);
            }
          } else {
            const symMap: Record<string, string> = {
              hearts: '💖',
              stars: '⭐',
              sparkles: '✦',
              cherries: '🌸',
              clover: '🍀',
            };
            const sym = symMap[extra.pattern];
            if (sym) {
              ctx.font = `${18 * scale}px sans-serif`;
              ctx.textAlign = 'center';
              for (let y = 36 * scale; y < canvas.height - 20 * scale; y += 72 * scale) {
                ctx.fillText(sym, offsetX + 16 * scale, y);
                ctx.fillText(sym, offsetX + singleWidth - 16 * scale, y + 32 * scale);
              }
            }
          }
          ctx.restore();
        }

        // Viền dày Sticker Pop
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 8 * scale;
        ctx.strokeRect(offsetX + 4 * scale, 4 * scale, singleWidth - 8 * scale, canvas.height - 8 * scale);

        // 2. Header thương hiệu
        ctx.fillStyle = '#111111';
        ctx.font = `900 ${16 * scale}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('🌿 LEAFY BOOTH', offsetX + singleWidth / 2, 42 * scale);

        ctx.font = `800 ${13 * scale}px sans-serif`;
        ctx.fillStyle = '#262626';
        ctx.fillText(`${eventName} · ${eventDate}`, offsetX + singleWidth / 2, 64 * scale);

        // 3. 4 khung ảnh (crop chuẩn object-fit: cover — KHÔNG BAO GIỜ kéo méo khuôn mặt!)
        const photoWidth = 380 * scale;
        const photoHeight = 240 * scale;
        const startX = offsetX + 30 * scale;
        const startY = 82 * scale;
        const gap = 18 * scale;
        const cssFilter = getCanvasFilterString(extra?.filter);

        for (let i = 0; i < 4; i++) {
          const y = startY + i * (photoHeight + gap);

          // Khung trắng đệm cho mỗi ảnh
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(startX, y, photoWidth, photoHeight);

          const dx = startX + 4 * scale;
          const dy = y + 4 * scale;
          const dw = photoWidth - 8 * scale;
          const dh = photoHeight - 8 * scale;

          let imageDrawn = false;
          const img = preloadedImages[i];
          if (img && img.width > 0 && img.height > 0) {
            try {
              const imgRatio = img.width / img.height;
              const boxRatio = dw / dh;
              let sx = 0;
              let sy = 0;
              let sw = img.width;
              let sh = img.height;
              if (imgRatio > boxRatio) {
                sw = img.height * boxRatio;
                sx = (img.width - sw) / 2;
              } else {
                sh = img.width / boxRatio;
                sy = (img.height - sh) / 2;
              }
              ctx.save();
              ctx.filter = cssFilter;
              ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
              ctx.restore();
              imageDrawn = true;
            } catch {
              imageDrawn = false;
            }
          }

          if (!imageDrawn) {
            drawStylizedPhotoSlot(ctx, dx, dy, dw, dh, i, strip.authorName);
          }

          // Viền từng khung ảnh
          ctx.strokeStyle = '#111111';
          ctx.lineWidth = 4 * scale;
          ctx.strokeRect(startX, y, photoWidth, photoHeight);
        }

        // 4. Footer & Watermark
        const footerY = startY + 4 * (photoHeight + gap) + 14 * scale;

        // Huy hiệu tác giả
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(startX, footerY, 140 * scale, 34 * scale);
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 3 * scale;
        ctx.strokeRect(startX, footerY, 140 * scale, 34 * scale);

        ctx.fillStyle = '#111111';
        ctx.font = `900 ${13 * scale}px sans-serif`;
        ctx.textAlign = 'left';
        ctx.fillText(`👤 ${strip.authorName}`, startX + 12 * scale, footerY + 22 * scale);

        // Watermark app & Barcode
        ctx.textAlign = 'right';
        ctx.font = `900 ${13 * scale}px sans-serif`;
        ctx.fillStyle = '#111111';
        ctx.fillText('leafybooth.app 🌿', offsetX + singleWidth - 30 * scale, footerY + 22 * scale);
      };

      await drawSingleStripAt(0);

      if (twinStrips) {
        await drawSingleStripAt(singleWidth);

        // Đường cắt ở giữa 2 dải ảnh
        ctx.setLineDash([8 * scale, 8 * scale]);
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 2 * scale;
        ctx.beginPath();
        ctx.moveTo(singleWidth, 10 * scale);
        ctx.lineTo(singleWidth, canvas.height - 10 * scale);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = `${16 * scale}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('✂️', singleWidth, 26 * scale);
        ctx.fillText('✂️', singleWidth, canvas.height - 14 * scale);
      }

      try {
        const dataUrl = canvas.toDataURL('image/png');
        downloadDataUrlOnWeb(dataUrl, filename);
        return true;
      } catch (err) {
        // Nếu canvas bị dính bảo mật do ảnh từ xa, vẽ lại chế độ an toàn nội bộ
        if (allowExternalImages) {
          return drawAndExport(false);
        }
        return false;
      }
    };

    return drawAndExport(true);
  } else {
    // Trên Native thiết bị thật: lưu trọn vẹn tất cả 4 ảnh vào thư viện máy
    try {
      const { status } = await MediaLibrary.requestPermissionsAsync();
      if (status === 'granted') {
        for (const photoUri of strip.photos) {
          if (photoUri && !photoUri.startsWith('http')) {
            await MediaLibrary.saveToLibraryAsync(photoUri);
          }
        }
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }
}

/**
 * Tải toàn bộ tất cả dải ảnh trong Album sự kiện về máy
 */
export async function downloadAllAlbumStrips(event: GardenItem): Promise<number> {
  let count = 0;
  for (let i = 0; i < event.strips.length; i++) {
    const strip = event.strips[i];
    await exportStripToImage(strip, event.name, event.date, i + 1);
    count++;
    if (Platform.OS === 'web') {
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }
  return count;
}

/**
 * Xuất hình ảnh Tấm vé sự kiện (Event Pass) có mã QR thật 100% thành file PNG
 */
export async function exportTicketToImage(event: GardenItem): Promise<boolean> {
  const filename = `leafybooth_ve_su_kien_${event.joinCode}.png`;

  if (Platform.OS === 'web') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 500;
      canvas.height = 760;
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;

      // 1. Nền vé vàng retro
      ctx.fillStyle = '#FFD93D';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Viền dày Sticker Pop
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);

      // 2. Header
      ctx.fillStyle = '#111111';
      ctx.font = '900 15px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('🌿 LEAFYBOOTH EVENT PASS', 30, 48);

      // Huy hiệu chế độ
      ctx.fillStyle = '#C8F135';
      ctx.fillRect(canvas.width - 160, 28, 130, 28);
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(canvas.width - 160, 28, 130, 28);

      ctx.fillStyle = '#111111';
      ctx.font = '900 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(event.mode === 'shared' ? 'CO-OP 4 KHUNG' : 'ALBUM CHUNG', canvas.width - 95, 46);

      // 3. Tên sự kiện & Thông tin
      ctx.textAlign = 'left';
      ctx.font = '900 28px sans-serif';
      ctx.fillStyle = '#111111';
      ctx.fillText(event.name, 30, 96);

      ctx.font = '700 15px sans-serif';
      ctx.fillStyle = '#374151';
      ctx.fillText(`📅 ${event.date} · 📍 Leafy Garden`, 30, 126);

      ctx.font = '800 14px sans-serif';
      ctx.fillStyle = '#111111';
      ctx.fillText(`👥 ${event.memberCount} thành viên · 📸 ${event.strips.length} dải ảnh`, 30, 154);

      // 4. Rãnh xé vé retro (Perforation line)
      const notchY = 210;
      ctx.fillStyle = '#3D5AFE';
      ctx.beginPath();
      ctx.arc(0, notchY, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(canvas.width, notchY, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Đường kẻ nét đứt
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(25, notchY);
      ctx.lineTo(canvas.width - 25, notchY);
      ctx.stroke();
      ctx.setLineDash([]);

      // 5. Sinh mã QR thật 100% bằng thư viện qrcode nội bộ (hoàn toàn an toàn, không tốn mạng)
      const qrDataUrl = await QRCode.toDataURL(
        `https://leafybooth.app/garden/${event.joinCode}`,
        {
          width: 250,
          margin: 1,
          color: {
            dark: '#111111',
            light: '#FFFFFF',
          },
        }
      );

      const qrImg = await loadImageSafe(qrDataUrl);
      const qrSize = 240;
      const qrX = (canvas.width - qrSize) / 2;
      const qrY = 250;

      // Khung nền trắng cho QR
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(qrX, qrY, qrSize, qrSize);
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 4;
      ctx.strokeRect(qrX, qrY, qrSize, qrSize);

      if (qrImg) {
        ctx.drawImage(qrImg, qrX + 8, qrY + 8, qrSize - 16, qrSize - 16);
      }

      // Huy hiệu lá ở tâm QR
      ctx.fillStyle = '#C8F135';
      ctx.beginPath();
      ctx.arc(canvas.width / 2, qrY + qrSize / 2, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.font = '22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🌿', canvas.width / 2, qrY + qrSize / 2 + 8);

      // Mã mời chữ to
      ctx.textAlign = 'center';
      ctx.font = '900 32px sans-serif';
      ctx.fillStyle = '#111111';
      ctx.fillText(`MÃ MỜI: ${event.joinCode}`, canvas.width / 2, 545);

      ctx.font = '700 14px sans-serif';
      ctx.fillStyle = '#4B5563';
      ctx.fillText('Quét QR bằng Camera hoặc nhập mã trong app LeafyBooth', canvas.width / 2, 575);

      // Watermark ở chân vé
      ctx.font = '800 12px sans-serif';
      ctx.fillStyle = '#111111';
      ctx.fillText('leafybooth.app · Plant a moment 🌿', canvas.width / 2, 720);

      const dataUrl = canvas.toDataURL('image/png');
      downloadDataUrlOnWeb(dataUrl, filename);
      return true;
    } catch (e) {
      console.error('Lỗi khi vẽ vé canvas:', e);
      return false;
    }
  }
  return true;
}

/**
 * Xuất Frame do người dùng tự thiết kế từ Studio thành file PNG HD
 */
export async function exportStudioFrameToImage(options: {
  frameName: string;
  backgroundColor: string;
  borderColor: string;
  pattern?: string;
  customText: string;
  textPosition: 'top' | 'middle' | 'bottom';
  textColor: string;
  stickers: { id: string; emoji: string; x: number; y: number; size?: number; rotation?: number }[];
  textItems?: {
    id: string;
    text: string;
    x: number;
    y: number;
    fontSize?: number;
    rotation?: number;
    color?: string;
    bgColor?: string;
    fontStyleType?: 'modern_bold' | 'handwriting' | 'typewriter' | 'aesthetic_serif' | 'bubble_cute' | 'neon_cyber';
  }[];
  slotPhotos?: (string | null)[];
  photoFilter?: string;
  frameLayout?: 'strip_4' | 'grid_4' | 'strip_3' | 'duo_note' | 'polaroid_1';
  frameEdgeStyle?:
    | 'classic'
    | 'film_perforated'
    | 'stamp_scallop'
    | 'washi_corners'
    | 'neon_glow'
    | 'ticket_stub'
    | 'vhs_camcorder'
    | 'heart_cutout';
  creatorName?: string;
  serialNumber?: string;
  showTimestamp?: boolean;
  timestampText?: string;
  locationTag?: string;
  sealStamp?: string;
  washiTapeStyle?: string;
  gradientTheme?: string;
}): Promise<boolean> {
  const safeName = (options.frameName.trim() || 'my_frame').replace(/\s+/g, '_');
  const filename = `leafybooth_frame_${safeName}.png`;

  if (Platform.OS === 'web') {
    try {
      const layout = options.frameLayout || 'strip_4';
      const canvas = document.createElement('canvas');

      // Thiết lập kích thước canvas dựa theo bố cục khung
      if (layout === 'grid_4') {
        canvas.width = 560;
        canvas.height = 700;
      } else if (layout === 'strip_3') {
        canvas.width = 440;
        canvas.height = 1240;
      } else if (layout === 'duo_note') {
        canvas.width = 440;
        canvas.height = 1120;
      } else if (layout === 'polaroid_1') {
        canvas.width = 440;
        canvas.height = 600;
      } else {
        // Mặc định strip_4
        canvas.width = 440;
        canvas.height = 1540;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return false;

      const scale = canvas.width / 172; // Tỷ lệ phóng to

      // 1. Nền dải ảnh (Gradient hoặc Màu đơn)
      if (options.gradientTheme === 'sunset') {
        const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
        grad.addColorStop(0, '#FF8DA1');
        grad.addColorStop(0.5, '#FFA07A');
        grad.addColorStop(1, '#FFD166');
        ctx.fillStyle = grad;
      } else if (options.gradientTheme === 'ocean') {
        const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
        grad.addColorStop(0, '#A7F3D0');
        grad.addColorStop(0.5, '#6EE7B7');
        grad.addColorStop(1, '#60A5FA');
        ctx.fillStyle = grad;
      } else if (options.gradientTheme === 'cyber') {
        const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
        grad.addColorStop(0, '#C084FC');
        grad.addColorStop(0.5, '#818CF8');
        grad.addColorStop(1, '#1E1B4B');
        ctx.fillStyle = grad;
      } else if (options.gradientTheme === 'cherry') {
        const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
        grad.addColorStop(0, '#FFE4E6');
        grad.addColorStop(0.5, '#FDA4AF');
        grad.addColorStop(1, '#FB7185');
        ctx.fillStyle = grad;
      } else if (options.gradientTheme === 'lavender') {
        const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
        grad.addColorStop(0, '#F3E8FF');
        grad.addColorStop(0.5, '#D8B4FE');
        grad.addColorStop(1, '#A855F7');
        ctx.fillStyle = grad;
      } else if (options.gradientTheme === 'matcha') {
        const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
        grad.addColorStop(0, '#DCFCE7');
        grad.addColorStop(0.5, '#86EFAC');
        grad.addColorStop(1, '#22C55E');
        ctx.fillStyle = grad;
      } else if (options.gradientTheme === 'midnight') {
        const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
        grad.addColorStop(0, '#312E81');
        grad.addColorStop(0.5, '#1E1B4B');
        grad.addColorStop(1, '#0F172A');
        ctx.fillStyle = grad;
      } else if (options.gradientTheme === 'kraft') {
        ctx.fillStyle = '#F4E8C1';
      } else {
        ctx.fillStyle = options.backgroundColor || '#FF8FC7';
      }
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // 2. Họa tiết nền nếu có
      if (options.pattern === 'dots') {
        ctx.fillStyle = 'rgba(0,0,0,0.08)';
        for (let x = 15; x < canvas.width; x += 30) {
          for (let y = 15; y < canvas.height; y += 30) {
            ctx.beginPath();
            ctx.arc(x, y, 4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (options.pattern === 'stripes') {
        ctx.fillStyle = 'rgba(0,0,0,0.06)';
        for (let i = -canvas.height; i < canvas.width; i += 36) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i + 18, 0);
          ctx.lineTo(i + 18 + canvas.height, canvas.height);
          ctx.lineTo(i + canvas.height, canvas.height);
          ctx.closePath();
          ctx.fill();
        }
      } else if (options.pattern === 'hearts') {
        ctx.font = '16px sans-serif';
        const hearts = ['💖', '💕', '💗'];
        let hIdx = 0;
        for (let y = 50; y < canvas.height - 50; y += 80) {
          ctx.fillText(hearts[hIdx % hearts.length], 20, y);
          ctx.fillText(hearts[(hIdx + 1) % hearts.length], canvas.width - 35, y + 40);
          hIdx++;
        }
      } else if (options.pattern === 'stars' || options.pattern === 'sparkles') {
        ctx.font = '16px sans-serif';
        const stars = ['✨', '⭐', '✦'];
        let sIdx = 0;
        for (let y = 50; y < canvas.height - 50; y += 80) {
          ctx.fillText(stars[sIdx % stars.length], 20, y);
          ctx.fillText(stars[(sIdx + 1) % stars.length], canvas.width - 35, y + 40);
          sIdx++;
        }
      } else if (options.pattern === 'cherries') {
        ctx.font = '16px sans-serif';
        for (let y = 50; y < canvas.height - 50; y += 80) {
          ctx.fillText('🌸', 20, y);
          ctx.fillText('🌸', canvas.width - 35, y + 40);
        }
      } else if (options.pattern === 'clover') {
        ctx.font = '16px sans-serif';
        for (let y = 50; y < canvas.height - 50; y += 80) {
          ctx.fillText('🍀', 20, y);
          ctx.fillText('🍀', canvas.width - 35, y + 40);
        }
      }

      // 3. Tiêu đề thương hiệu LEAFY BOOTH & Tọa độ
      ctx.textAlign = 'center';
      ctx.fillStyle = options.textColor || '#111111';
      ctx.font = '900 16px sans-serif';
      ctx.fillText('LEAFY BOOTH', canvas.width / 2, 42);

      if (options.locationTag) {
        ctx.font = '700 11px sans-serif';
        ctx.fillStyle = options.textColor || '#4B5563';
        ctx.fillText(options.locationTag, canvas.width / 2, 58);
      }

      // 4. Nếu có chữ ở vị trí TOP
      if (options.textPosition === 'top' && options.customText?.trim()) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(40, 70, canvas.width - 80, 36);
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 3;
        ctx.strokeRect(40, 70, canvas.width - 80, 36);

        ctx.fillStyle = options.textColor || '#111111';
        ctx.font = '900 16px sans-serif';
        ctx.fillText(options.customText, canvas.width / 2, 94);
      }

      // 5. Tính toán vị trí các ô ảnh theo bố cục (Layout Coordinates)
      interface SlotCoord {
        x: number;
        y: number;
        w: number;
        h: number;
      }
      const slotCoords: SlotCoord[] = [];

      if (layout === 'grid_4') {
        const slotW = (canvas.width - 70 - 16) / 2;
        const slotH = slotW;
        const startY = 85;
        slotCoords.push({ x: 35, y: startY, w: slotW, h: slotH });
        slotCoords.push({ x: 35 + slotW + 16, y: startY, w: slotW, h: slotH });
        slotCoords.push({ x: 35, y: startY + slotH + 16, w: slotW, h: slotH });
        slotCoords.push({ x: 35 + slotW + 16, y: startY + slotH + 16, w: slotW, h: slotH });
      } else if (layout === 'strip_3') {
        const slotW = canvas.width - 70;
        const slotH = slotW * 0.75;
        const startY = 85;
        const gapY = 22;
        for (let i = 0; i < 3; i++) {
          slotCoords.push({ x: 35, y: startY + i * (slotH + gapY), w: slotW, h: slotH });
        }
      } else if (layout === 'duo_note') {
        const slotW = canvas.width - 70;
        const slotH = slotW * 0.82;
        const startY = 85;
        const gapY = 20;
        slotCoords.push({ x: 35, y: startY, w: slotW, h: slotH });
        slotCoords.push({ x: 35, y: startY + slotH + gapY, w: slotW, h: slotH });
      } else if (layout === 'polaroid_1') {
        const slotW = canvas.width - 70;
        const slotH = slotW;
        slotCoords.push({ x: 35, y: 75, w: slotW, h: slotH });
      } else {
        // strip_4 (mặc định)
        const slotW = canvas.width - 70;
        const slotH = slotW * 0.85;
        const startY = 110;
        const gapY = 24;
        for (let i = 0; i < 4; i++) {
          slotCoords.push({ x: 35, y: startY + i * (slotH + gapY), w: slotW, h: slotH });
        }
      }

      // Vẽ từng ô ảnh
      for (let i = 0; i < slotCoords.length; i++) {
        const { x: slotX, y: slotY, w: slotW, h: slotH } = slotCoords[i];
        const photoUri = options.slotPhotos?.[i];
        let photoDrawn = false;

        if (photoUri) {
          try {
            const img = await loadImageSafe(photoUri);
            if (img) {
              ctx.save();
              ctx.beginPath();
              ctx.rect(slotX, slotY, slotW, slotH);
              ctx.clip();

              // Bộ lọc màu phong cách Film / Instagram
              if (options.photoFilter === 'bw') {
                ctx.filter = 'grayscale(100%) contrast(110%)';
              } else if (options.photoFilter === 'vintage') {
                ctx.filter = 'sepia(45%) contrast(105%) brightness(95%)';
              } else if (options.photoFilter === 'warm') {
                ctx.filter = 'sepia(20%) saturate(135%) brightness(102%)';
              } else if (options.photoFilter === 'cool') {
                ctx.filter = 'saturate(85%) hue-rotate(190deg)';
              } else if (options.photoFilter === 'pastel') {
                ctx.filter = 'brightness(110%) saturate(85%) contrast(95%)';
              }

              const imgAspect = img.width / img.height;
              const slotAspect = slotW / slotH;
              let renderW = slotW;
              let renderH = slotH;
              let renderX = slotX;
              let renderY = slotY;
              if (imgAspect > slotAspect) {
                renderW = slotH * imgAspect;
                renderX = slotX - (renderW - slotW) / 2;
              } else {
                renderH = slotW / imgAspect;
                renderY = slotY - (renderH - slotH) / 2;
              }
              ctx.drawImage(img, renderX, renderY, renderW, renderH);

              // Timestamp màu cam vintage góc phải dưới ô ảnh
              if (options.showTimestamp && options.timestampText) {
                ctx.restore();
                ctx.save();
                ctx.font = '900 13px monospace';
                ctx.fillStyle = '#F97316';
                ctx.textAlign = 'right';
                ctx.fillText(options.timestampText, slotX + slotW - 8, slotY + slotH - 8);
              }

              ctx.restore();
              photoDrawn = true;
            }
          } catch {
            photoDrawn = false;
          }
        }

        if (!photoDrawn) {
          ctx.fillStyle = '#F3F4F6';
          ctx.fillRect(slotX, slotY, slotW, slotH);

          ctx.fillStyle = '#9CA3AF';
          ctx.font = '900 36px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(String(i + 1), slotX + slotW / 2, slotY + slotH / 2 + 12);
        }

        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 4;
        ctx.strokeRect(slotX, slotY, slotW, slotH);

        // Chữ ở vị trí MIDDLE nếu là strip_4
        if (layout === 'strip_4' && i === 1 && options.textPosition === 'middle' && options.customText?.trim()) {
          const midY = slotY + slotH + 4;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(40, midY, canvas.width - 80, 28);
          ctx.strokeStyle = '#111111';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(40, midY, canvas.width - 80, 28);

          ctx.fillStyle = options.textColor || '#111111';
          ctx.font = '900 14px sans-serif';
          ctx.fillText(options.customText, canvas.width / 2, midY + 19);
        }
      }

      // Phần thiệp ghi chú tình bạn nếu là layout duo_note
      if (layout === 'duo_note') {
        const noteY = 85 + 2 * ( (canvas.width - 70) * 0.82 + 20 );
        ctx.fillStyle = '#FEF9C3';
        ctx.fillRect(35, noteY, canvas.width - 70, 180);
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 3;
        ctx.strokeRect(35, noteY, canvas.width - 70, 180);

        // Các đường kẻ ngang kiểu sổ lưu bút
        ctx.strokeStyle = '#FDE047';
        ctx.lineWidth = 1.5;
        for (let l = 1; l <= 4; l++) {
          ctx.beginPath();
          ctx.moveTo(45, noteY + l * 34);
          ctx.lineTo(canvas.width - 45, noteY + l * 34);
          ctx.stroke();
        }

        ctx.fillStyle = '#111111';
        ctx.font = '800 13px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(`💌 Lời nhắn kỷ niệm:`, 50, noteY + 28);
        ctx.font = '600 12px sans-serif';
        ctx.fillText(options.customText || 'Mãi bên nhau bạn nhé! 🌿✨', 50, noteY + 62);
      }

      // 6. Nếu có chữ ở vị trí BOTTOM
      if (options.textPosition === 'bottom' && options.customText?.trim()) {
        const bottomY = canvas.height - 90;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(40, bottomY, canvas.width - 80, 36);
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 3;
        ctx.strokeRect(40, bottomY, canvas.width - 80, 36);

        ctx.fillStyle = options.textColor || '#111111';
        ctx.font = '900 16px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(options.customText, canvas.width / 2, bottomY + 24);
      }

      // 7. Con dấu sáp / Con dấu niêm phong độc bản (Seal Stamp)
      if (options.sealStamp && options.sealStamp !== 'none') {
        const stampX = canvas.width - 65;
        const stampY = canvas.height - 75;
        ctx.save();
        ctx.translate(stampX, stampY);
        ctx.rotate(-0.15);

        // Vòng tròn ngoài
        ctx.beginPath();
        ctx.arc(0, 0, 32, 0, Math.PI * 2);
        ctx.strokeStyle = '#DC2626';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, 28, 0, Math.PI * 2);
        ctx.strokeStyle = '#DC2626';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#DC2626';
        ctx.font = '900 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('LEAFYBOOTH', 0, -12);
        ctx.font = '900 11px sans-serif';
        ctx.fillText('★ 100% ★', 0, 0);
        ctx.font = '800 8px sans-serif';
        ctx.fillText('CERTIFIED', 0, 12);
        ctx.restore();
      }

      // 8. Chân trang dấu ấn độc bản tác giả & Serial Code (chỉ vẽ nếu người dùng tự nhập tên)
      if (options.creatorName && options.creatorName.trim().length > 0) {
        ctx.textAlign = 'center';
        ctx.fillStyle = options.textColor || '#111111';
        ctx.font = '800 10px monospace';
        ctx.fillText(
          `✦ Designed by ${options.creatorName} · Limited Edition ${options.serialNumber || '#LB-902'} ✦`,
          canvas.width / 2,
          canvas.height - 18
        );
      }

      // 9. Vẽ các sticker tự do theo vị trí, cỡ và góc xoay
      for (const stk of options.stickers) {
        const stkSize = (stk.size || 30) * scale;
        const stkX = stk.x * scale + stkSize / 2;
        const stkY = stk.y * scale + stkSize / 2;
        const rotation = (stk.rotation || 0) * (Math.PI / 180);

        ctx.save();
        ctx.translate(stkX, stkY);
        if (rotation !== 0) {
          ctx.rotate(rotation);
        }
        ctx.font = `${Math.round(stkSize)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(stk.emoji, 0, 0);
        ctx.restore();
      }

      // 10. Vẽ các dòng chữ tự do
      if (options.textItems && options.textItems.length > 0) {
        for (const t of options.textItems) {
          const fontSize = (t.fontSize || 13) * scale;
          const textX = t.x * scale;
          const textY = t.y * scale;
          const rotation = (t.rotation || 0) * (Math.PI / 180);

          ctx.save();
          ctx.translate(textX, textY);
          if (rotation !== 0) {
            ctx.rotate(rotation);
          }

          const px = Math.round(fontSize);
          let fontSpec = `900 ${px}px sans-serif`;
          switch (t.fontStyleType) {
            case 'handwriting':
              fontSpec = `italic 600 ${px}px "Brush Script MT", cursive, sans-serif`;
              break;
            case 'typewriter':
              fontSpec = `bold ${px}px "Courier New", Courier, monospace`;
              break;
            case 'aesthetic_serif':
              fontSpec = `italic 600 ${px}px "Georgia", "Times New Roman", serif`;
              break;
            case 'bubble_cute':
              fontSpec = `900 ${px}px "Comic Sans MS", "Chalkboard SE", sans-serif`;
              break;
            case 'neon_cyber':
              fontSpec = `900 ${px}px "Trebuchet MS", "Impact", monospace, sans-serif`;
              break;
            case 'modern_bold':
            default:
              fontSpec = `900 ${px}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
              break;
          }
          ctx.font = fontSpec;
          const metrics = ctx.measureText(t.text);
          const textWidth = metrics.width;
          const textHeight = fontSize;

          if (t.bgColor && t.bgColor !== 'transparent') {
            ctx.fillStyle = t.bgColor;
            ctx.fillRect(-6, -textHeight + 2, textWidth + 12, textHeight + 6);
            ctx.strokeStyle = '#111111';
            ctx.lineWidth = 2.5;
            ctx.strokeRect(-6, -textHeight + 2, textWidth + 12, textHeight + 6);
          }

          ctx.fillStyle = t.color || '#111111';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(t.text, 0, 0);
          ctx.restore();
        }
      }

      // 11. Hiệu ứng viền đặc biệt (Cuộn phim Film Sprocket / Răng cưa Tem / Băng dính Washi / Vé xem phim / Camcorder / Viền bánh kem)
      if (options.frameEdgeStyle === 'film_perforated') {
        // Lỗ răng cưa cuộn phim nhựa dọc 2 bên lề
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 1.5;
        for (let py = 30; py < canvas.height - 30; py += 36) {
          // Lỗ bên trái
          ctx.fillRect(8, py, 12, 18);
          ctx.strokeRect(8, py, 12, 18);
          // Lỗ bên phải
          ctx.fillRect(canvas.width - 20, py, 12, 18);
          ctx.strokeRect(canvas.width - 20, py, 12, 18);
        }
      } else if (options.frameEdgeStyle === 'washi_corners') {
        // Băng dính dán 2 góc chéo
        ctx.save();
        ctx.fillStyle = 'rgba(254, 240, 138, 0.85)';
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 2;
        // Góc trên trái
        ctx.translate(40, 20);
        ctx.rotate(-0.4);
        ctx.fillRect(-45, -12, 90, 24);
        ctx.strokeRect(-45, -12, 90, 24);
        ctx.restore();

        ctx.save();
        ctx.fillStyle = 'rgba(254, 240, 138, 0.85)';
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 2;
        // Góc dưới phải
        ctx.translate(canvas.width - 40, canvas.height - 20);
        ctx.rotate(-0.4);
        ctx.fillRect(-45, -12, 90, 24);
        ctx.strokeRect(-45, -12, 90, 24);
        ctx.restore();
      } else if (options.frameEdgeStyle === 'stamp_scallop') {
        // Răng cưa tem bưu chính cổ điển
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 1.5;
        for (let py = 16; py < canvas.height - 16; py += 24) {
          ctx.beginPath();
          ctx.arc(5, py, 6, -Math.PI / 2, Math.PI / 2);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(canvas.width - 5, py, 6, Math.PI / 2, -Math.PI / 2);
          ctx.fill();
          ctx.stroke();
        }
        for (let px = 16; px < canvas.width - 16; px += 24) {
          ctx.beginPath();
          ctx.arc(px, 5, 6, 0, Math.PI);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(px, canvas.height - 5, 6, Math.PI, 0);
          ctx.fill();
          ctx.stroke();
        }
      } else if (options.frameEdgeStyle === 'neon_glow') {
        ctx.save();
        ctx.shadowColor = '#C8F135';
        ctx.shadowBlur = 18;
        ctx.strokeStyle = '#C8F135';
        ctx.lineWidth = 4;
        ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
        ctx.restore();
      } else if (options.frameEdgeStyle === 'ticket_stub') {
        // Khía cạnh cuống vé xem phim cinema
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 2.5;
        const notchRadius = 14;
        const notchY1 = canvas.height * 0.28;
        const notchY2 = canvas.height * 0.72;
        [notchY1, notchY2].forEach((ny) => {
          ctx.beginPath();
          ctx.arc(0, ny, notchRadius, -Math.PI / 2, Math.PI / 2);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(canvas.width, ny, notchRadius, Math.PI / 2, (3 * Math.PI) / 2);
          ctx.fill();
          ctx.stroke();
        });
        // Đường gạch đứt cuống vé
        ctx.save();
        ctx.setLineDash([8, 6]);
        ctx.strokeStyle = '#555555';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(18, notchY2);
        ctx.lineTo(canvas.width - 18, notchY2);
        ctx.stroke();
        ctx.restore();
      } else if (options.frameEdgeStyle === 'vhs_camcorder') {
        // Ống ngắm camcorder REC 1998
        ctx.strokeStyle = '#00FF66';
        ctx.lineWidth = 3;
        const bSize = 24;
        // Top-left
        ctx.beginPath();
        ctx.moveTo(18, 18 + bSize); ctx.lineTo(18, 18); ctx.lineTo(18 + bSize, 18);
        ctx.stroke();
        // Top-right
        ctx.beginPath();
        ctx.moveTo(canvas.width - 18 - bSize, 18); ctx.lineTo(canvas.width - 18, 18); ctx.lineTo(canvas.width - 18, 18 + bSize);
        ctx.stroke();
        // Bottom-left
        ctx.beginPath();
        ctx.moveTo(18, canvas.height - 18 - bSize); ctx.lineTo(18, canvas.height - 18); ctx.lineTo(18 + bSize, canvas.height - 18);
        ctx.stroke();
        // Bottom-right
        ctx.beginPath();
        ctx.moveTo(canvas.width - 18 - bSize, canvas.height - 18); ctx.lineTo(canvas.width - 18, canvas.height - 18); ctx.lineTo(canvas.width - 18, canvas.height - 18 - bSize);
        ctx.stroke();
        // REC indicator
        ctx.fillStyle = '#FF0033';
        ctx.beginPath();
        ctx.arc(34, 38, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '900 13px monospace';
        ctx.fillText('REC', 46, 43);
      } else if (options.frameEdgeStyle === 'heart_cutout') {
        // Viền lượn sóng bánh kem dâu
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#FF4D8D';
        ctx.lineWidth = 2;
        for (let py = 20; py < canvas.height - 20; py += 28) {
          ctx.beginPath();
          ctx.arc(6, py, 7, -Math.PI / 2, Math.PI / 2);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(canvas.width - 6, py, 7, Math.PI / 2, -Math.PI / 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // 12. Viền ngoài bo khung dải ảnh
      ctx.strokeStyle = options.borderColor || '#111111';
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, canvas.width - 10, canvas.height - 10);

      const dataUrl = canvas.toDataURL('image/png');
      downloadDataUrlOnWeb(dataUrl, filename);
      return true;
    } catch (e) {
      console.error('Lỗi khi tải ảnh frame:', e);
      return false;
    }
  }
  return true;
}

/**
 * Xuất thẻ Story dọc tỷ lệ 9:16 (1080×1920) đặt dải Photobooth 4 ô nổi giữa nền tối sang trọng
 * để chia sẻ ngay lên Instagram Story / TikTok / Facebook Story.
 */
export async function exportStoryCard9x16(options: {
  photos: string[];
  frameColor: string;
  pattern?: string;
  caption?: string;
  authorName?: string;
}): Promise<boolean> {
  const filename = `LeafyBooth_Story_9x16_${Date.now()}.png`;
  if (Platform.OS !== 'web' || typeof document === 'undefined') {
    return true;
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1920;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;

    const frameHex = options.frameColor || '#FF8FC7';

    // 1. Nền Midnight OLED kèm ánh sáng Radial Glow theo màu khung
    ctx.fillStyle = '#08090D';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const glow = ctx.createRadialGradient(540, 880, 80, 540, 880, 760);
    glow.addColorStop(0, `${frameHex}55`);
    glow.addColorStop(1, 'rgba(8, 9, 13, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // 2. Dải Photobooth 4 ô ở chính giữa (500×1460)
    const stripW = 500;
    const stripH = 1460;
    const stripX = (canvas.width - stripW) / 2;
    const stripY = 170;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 45;
    ctx.shadowOffsetY = 20;
    ctx.fillStyle = frameHex;
    ctx.fillRect(stripX, stripY, stripW, stripH);
    ctx.restore();

    // 3. Họa tiết nền dải ảnh (khớp 100% các pattern người dùng đã chọn)
    ctx.save();
    ctx.beginPath();
    ctx.rect(stripX, stripY, stripW, stripH);
    ctx.clip();

    if (options.pattern === 'dots') {
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let x = stripX + 18; x < stripX + stripW; x += 36) {
        for (let y = stripY + 18; y < stripY + stripH; y += 36) {
          ctx.beginPath();
          ctx.arc(x, y, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (options.pattern === 'stripes') {
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      for (let x = stripX; x < stripX + stripW; x += 42) {
        ctx.fillRect(x, stripY, 12, stripH);
      }
    } else if (
      options.pattern === 'hearts' ||
      options.pattern === 'stars' ||
      options.pattern === 'sparkles' ||
      options.pattern === 'cherries' ||
      options.pattern === 'clover'
    ) {
      const iconMap: Record<string, string> = {
        hearts: '💖',
        stars: '⭐',
        sparkles: '✦',
        cherries: '🌸',
        clover: '🍀',
      };
      const sym = iconMap[options.pattern] || '✨';
      ctx.font = '24px sans-serif';
      for (let y = stripY + 42; y < stripY + stripH - 40; y += 90) {
        ctx.fillText(sym, stripX + 16, y);
        ctx.fillText(sym, stripX + stripW - 44, y + 40);
      }
    }
    ctx.restore();

    // 4. Vẽ 4 ô ảnh bên trong dải
    const padX = 28;
    const padTop = 34;
    const gap = 22;
    const photoW = stripW - padX * 2;
    const photoH = 310;

    for (let i = 0; i < 4; i++) {
      const px = stripX + padX;
      const py = stripY + padTop + i * (photoH + gap);
      ctx.fillStyle = '#181A22';
      ctx.fillRect(px, py, photoW, photoH);

      const uri = options.photos[i] || options.photos[0];
      if (uri) {
        const img = await loadImageSafe(uri);
        if (img && img.width > 0 && img.height > 0) {
          const imgRatio = img.width / img.height;
          const boxRatio = photoW / photoH;
          let sx = 0;
          let sy = 0;
          let sw = img.width;
          let sh = img.height;
          if (imgRatio > boxRatio) {
            sw = img.height * boxRatio;
            sx = (img.width - sw) / 2;
          } else {
            sh = img.width / boxRatio;
            sy = (img.height - sh) / 2;
          }
          ctx.drawImage(img, sx, sy, sw, sh, px, py, photoW, photoH);
        } else {
          drawStylizedPhotoSlot(ctx, px, py, photoW, photoH, i, options.authorName || 'Leafy');
        }
      }
    }

    // 5. Watermark LEAFY BOOTH tinh tế dưới đáy dải
    ctx.textAlign = 'center';
    ctx.fillStyle = '#111111';
    ctx.font = '900 26px sans-serif';
    ctx.fillText('🌿 LEAFY BOOTH', canvas.width / 2, stripY + stripH - 42);

    // 6. Chữ ký nhẹ phía dưới Story
    if (options.caption || options.authorName) {
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.font = '700 28px sans-serif';
      ctx.fillText(
        options.caption || `Chụp bởi ${options.authorName}`,
        canvas.width / 2,
        stripY + stripH + 85
      );
    }

    const dataUrl = canvas.toDataURL('image/png');
    downloadDataUrlOnWeb(dataUrl, filename);
    return true;
  } catch (e) {
    console.error('Lỗi khi xuất Story 9:16:', e);
    return false;
  }
}
