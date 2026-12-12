import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  ScrollView,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { colors } from '../../../core/theme/colors';
import { MomentItem } from '../hooks/useMomentsStore';
import { playShutterSound } from '../../booth/services/soundService';

interface MemoryCalendarModalProps {
  visible: boolean;
  moments: MomentItem[];
  onClose: () => void;
  onSelectMoment: (momentId: string) => void;
}

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function toDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const MemoryCalendarModal: React.FC<MemoryCalendarModalProps> = ({
  visible,
  moments,
  onClose,
  onSelectMoment,
}) => {
  const [viewDate, setViewDate] = useState(() => {
    // Khởi tạo ở tháng của khoảnh khắc mới nhất để người dùng thấy ngay kỷ niệm
    if (moments[0]?.timestamp) {
      const latest = new Date(moments[0].timestamp);
      if (!Number.isNaN(latest.getTime())) {
        return new Date(latest.getFullYear(), latest.getMonth(), 1);
      }
    }
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();

  // Gom nhóm moments theo ngày YYYY-MM-DD
  const momentsByDay = useMemo(() => {
    const map: Record<string, MomentItem[]> = {};
    moments.forEach((m) => {
      const d = new Date(m.timestamp);
      if (Number.isNaN(d.getTime())) return;
      const key = toDayKey(d);
      if (!map[key]) map[key] = [];
      map[key].push(m);
    });
    return map;
  }, [moments]);

  // Xây dựng lưới ngày cho tháng hiện tại (bắt đầu từ Thứ 2)
  const calendarCells = useMemo(() => {
    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    // JS getDay(): 0 = CN, 1 = T2 ... 6 = T7 -> đổi sang 0 = T2 ... 6 = CN
    const startOffset = (firstDay.getDay() + 6) % 7;

    const cells: Array<{ day: number | null; key: string; dayMoments: MomentItem[] }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ day: null, key: `empty_${i}`, dayMoments: [] });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const key = toDayKey(new Date(year, month, d));
      cells.push({ day: d, key, dayMoments: momentsByDay[key] || [] });
    }
    return cells;
  }, [year, month, momentsByDay]);

  const monthTotalCount = useMemo(() => {
    return calendarCells.reduce((acc, c) => acc + c.dayMoments.length, 0);
  }, [calendarCells]);

  const handleChangeMonth = (delta: number) => {
    playShutterSound();
    setViewDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>📅 Lịch Kỷ Niệm</Text>
              <Text style={styles.subtitle}>
                {monthTotalCount} khoảnh khắc trong Tháng {month + 1}/{year}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>

          {/* Thanh đổi tháng */}
          <View style={styles.monthBar}>
            <Pressable onPress={() => handleChangeMonth(-1)} style={styles.navBtn}>
              <Text style={styles.navBtnText}>‹</Text>
            </Pressable>
            <Text style={styles.monthTitle}>
              Tháng {month + 1} · {year}
            </Text>
            <Pressable onPress={() => handleChangeMonth(1)} style={styles.navBtn}>
              <Text style={styles.navBtnText}>›</Text>
            </Pressable>
          </View>

          {/* Hàng Thứ trong tuần */}
          <View style={styles.weekdayRow}>
            {WEEKDAYS.map((w) => (
              <Text key={w} style={styles.weekdayText}>
                {w}
              </Text>
            ))}
          </View>

          {/* Lưới ngày */}
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.grid}>
            {calendarCells.map((cell) => {
              if (cell.day === null) {
                return <View key={cell.key} style={styles.dayCellWrapper} />;
              }

              const latest = cell.dayMoments[0];
              const count = cell.dayMoments.length;
              const isStrip = Boolean(latest?.stripPhotos && latest.stripPhotos.length > 1);

              return (
                <View key={cell.key} style={styles.dayCellWrapper}>
                  <Pressable
                    disabled={!latest}
                    onPress={() => {
                      if (!latest) return;
                      playShutterSound();
                      onSelectMoment(latest.id);
                      onClose();
                    }}
                    style={[
                      styles.dayCell,
                      latest && styles.dayCellFilled,
                      latest?.frameColor
                        ? { borderColor: latest.frameColor, borderWidth: 2 }
                        : null,
                    ]}
                  >
                    {latest ? (
                      <>
                        <ExpoImage
                          source={{ uri: latest.photoUrl }}
                          style={styles.dayThumb}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                          transition={0}
                        />
                        <View style={styles.dayOverlayBadge}>
                          <Text style={styles.dayNumberFilled}>{cell.day}</Text>
                        </View>
                        {(count > 1 || isStrip) && (
                          <View style={styles.countDot}>
                            <Text style={styles.countDotText}>
                              {count > 1 ? count : '🎞️'}
                            </Text>
                          </View>
                        )}
                      </>
                    ) : (
                      <Text style={styles.dayNumberEmpty}>{cell.day}</Text>
                    )}
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#12141B',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1.5,
    borderColor: '#262A36',
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 28,
    maxHeight: '82%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  title: {
    fontSize: 18,
    fontWeight: '900',
    color: colors.white,
  },
  subtitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#94A3B8',
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#1E222D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '900',
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#1A1D27',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 12,
  },
  navBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#262B3A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navBtnText: {
    color: colors.white,
    fontSize: 20,
    fontWeight: '900',
    lineHeight: 22,
  },
  monthTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: colors.yellow,
  },
  weekdayRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  weekdayText: {
    width: '14.285%',
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '800',
    color: '#64748B',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingBottom: 12,
  },
  dayCellWrapper: {
    width: '14.285%',
    aspectRatio: 1,
    padding: 3,
  },
  dayCell: {
    flex: 1,
    borderRadius: 10,
    backgroundColor: '#1B1E28',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  dayCellFilled: {
    backgroundColor: '#000',
  },
  dayThumb: {
    ...StyleSheet.absoluteFill,
  },
  dayOverlayBadge: {
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  dayNumberFilled: {
    color: colors.white,
    fontSize: 11,
    fontWeight: '900',
  },
  dayNumberEmpty: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '700',
  },
  countDot: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: colors.accentYellow,
    borderRadius: 7,
    minWidth: 14,
    height: 14,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countDotText: {
    fontSize: 8,
    fontWeight: '900',
    color: colors.ink,
  },
});
