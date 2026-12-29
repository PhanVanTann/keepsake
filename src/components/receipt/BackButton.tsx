import { router } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { Pressable } from 'react-native';

import { colors } from '@/theme/tokens';

/**
 * Nút quay lại ở góc trái header — trước đây copy-paste y hệt ở 18 màn. Gom lại 1 chỗ để vùng chạm
 * 44px (CLAUDE.md: "Vùng chạm ≥ 44px") và kích thước icon được đảm bảo ở đúng một nơi.
 */
export function BackButton({ onPress }: { onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress ?? (() => router.back())}
      accessibilityRole="button"
      accessibilityLabel="Quay lại"
      className="h-11 w-11 items-center justify-center rounded-input bg-paper">
      <ChevronLeft size={22} color={colors.ink} />
    </Pressable>
  );
}
