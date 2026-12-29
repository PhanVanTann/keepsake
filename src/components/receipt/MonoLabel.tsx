import { Text, type TextProps } from 'react-native';

import { cn } from '@/lib/cn';

type MonoLabelProps = TextProps & {
  weight?: 'medium' | 'bold' | 'extrabold';
  tone?: 'muted' | 'ink' | 'white' | 'red' | 'green' | 'dot';
  /**
   * Tắt khi nội dung có chữ thường cần giữ nguyên — ví dụ nhãn kèm số tiền (`formatVnd` trả về
   * "50.000đ", ép hoa sẽ thành "50.000Đ"). Không dùng className="normal-case" được vì `cn` chỉ nối
   * chuỗi, không hoá giải xung đột class như tailwind-merge.
   */
  uppercase?: boolean;
  className?: string;
};

const WEIGHT_CLASS = {
  medium: 'font-mono',
  bold: 'font-mono-bold',
  extrabold: 'font-mono-extrabold',
} as const;

const TONE_CLASS = {
  muted: 'text-muted',
  ink: 'text-ink',
  white: 'text-white',
  red: 'text-red',
  green: 'text-green',
  dot: 'text-dot',
} as const;

/** Nhãn IN HOA kiểu hoá đơn: JetBrains Mono, 11px, letter-spacing 1px. */
export function MonoLabel({
  weight = 'bold',
  tone = 'muted',
  uppercase = true,
  className,
  children,
  ...rest
}: MonoLabelProps) {
  return (
    <Text
      className={cn(
        'text-[11px] tracking-[1px]',
        uppercase && 'uppercase',
        WEIGHT_CLASS[weight],
        TONE_CLASS[tone],
        className
      )}
      {...rest}>
      {children}
    </Text>
  );
}
