import dayjs from 'dayjs';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Skeleton } from '@/components/loading';
import { BackButton, MonoLabel } from '@/components/receipt';
import { useCycles, useDelayedLoading } from '@/hooks';
import { formatVnd, sumAmounts } from '@/lib/money';
import type { FinancialCycle } from '@/types';

export default function HistoryScreen() {
  const cycles = useCycles();
  const items = cycles.data ?? [];
  const showLoading = useDelayedLoading(cycles.isLoading);

  // Nhóm theo năm (dựa vào năm bắt đầu chu kỳ) để trả lời "tổng chi cả năm" mà không cần thêm
  // truy vấn nào — total_expense/total_income mỗi chu kỳ DB đã giữ sẵn (trigger cộng dồn).
  const byYear = useMemo(() => {
    const groups = new Map<number, FinancialCycle[]>();
    for (const c of items) {
      const year = dayjs(c.startDate).year();
      if (!groups.has(year)) groups.set(year, []);
      groups.get(year)!.push(c);
    }
    return Array.from(groups.entries()).sort((a, b) => b[0] - a[0]);
  }, [items]);

  return (
    <View className="flex-1 bg-bg">
      <SafeAreaView className="flex-1" edges={['top']}>
        <View className="h-12 flex-row items-center gap-2 px-3">
          <BackButton />
          <Text className="font-display-extrabold text-[20px] text-ink">Lịch sử</Text>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
          {showLoading && (
            <View className="mx-4 mt-4 gap-3 bg-paper p-3.5">
              <Skeleton width="100%" height={56} />
              <Skeleton width="100%" height={56} />
            </View>
          )}
          {!showLoading && items.length === 0 && (
            <Text className="mt-10 text-center text-[13px] text-muted">Chưa có chu kỳ nào</Text>
          )}
          {!showLoading &&
            byYear.map(([year, yearCycles]) => {
              const yearExpense = sumAmounts(yearCycles.map((c) => c.totalExpense));
              const yearIncome = sumAmounts(yearCycles.map((c) => c.totalIncome));
              return (
                <View key={year}>
                  <View className="mx-4 mb-1.5 mt-5 flex-row items-baseline justify-between">
                    <MonoLabel>NĂM {year}</MonoLabel>
                    <Text className="font-mono-bold text-[12px] text-ink">
                      -{formatVnd(yearExpense)} · <Text className="text-green">+{formatVnd(yearIncome)}</Text>
                    </Text>
                  </View>
                  <View className="mx-4 bg-paper">
                    {yearCycles.map((c, i) => {
                      const isCurrent = c.status === 'CURRENT';
                      const dateLabel = isCurrent
                        ? `${dayjs(c.startDate).format('DD.MM.YY')} – nay`
                        : `${dayjs(c.startDate).format('DD.MM.YY')} – ${dayjs(c.endDate ?? c.closedAt ?? c.startDate).format('DD.MM.YY')}`;
                      return (
                        <Pressable
                          key={c.id}
                          onPress={() => router.push(`/expenses/report?cycleId=${c.id}`)}
                          className={`flex-row items-center gap-3 p-3.5 ${i < yearCycles.length - 1 ? 'border-b border-dashed border-line' : ''}`}>
                          <View className="flex-1">
                            <View className="flex-row items-center gap-1.5">
                              <Text className="font-display-bold text-[15px] text-ink">{dateLabel}</Text>
                              {isCurrent && (
                                <View className="rounded-input bg-chip px-1.5 py-0.5">
                                  <Text className="font-mono-bold text-[9px] text-muted">ĐANG MỞ</Text>
                                </View>
                              )}
                            </View>
                            <Text className="text-[12px] text-muted">
                              {c.moneyMode === 'PAYDAY' ? '💼 Đều đặn' : '🎒 Lúc có lúc không'}
                            </Text>
                          </View>
                          <View className="items-end">
                            <Text className="font-mono-extrabold text-[14px] text-ink">-{formatVnd(c.totalExpense)}</Text>
                            <Text className="font-mono text-[12px] text-green">+{formatVnd(c.totalIncome)}</Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              );
            })}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
