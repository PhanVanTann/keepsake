/// <reference types="jest" />

import dayjs from 'dayjs';

import { buildChatDayLabels, formatRelativeTime } from './date';

describe('formatRelativeTime', () => {
  const now = dayjs('2026-10-18T13:00:00+07:00');

  it('dưới 1 phút', () => {
    expect(formatRelativeTime('2026-10-18T12:59:30+07:00', now)).toBe('Vừa xong');
  });

  it('theo phút', () => {
    expect(formatRelativeTime('2026-10-18T12:48:00+07:00', now)).toBe('12 phút trước');
  });

  it('theo giờ', () => {
    expect(formatRelativeTime('2026-10-18T10:00:00+07:00', now)).toBe('3 giờ trước');
  });

  it('hôm qua', () => {
    expect(formatRelativeTime('2026-10-17T13:00:00+07:00', now)).toBe('Hôm qua');
  });

  it('quá 1 tuần thì hiện ngày', () => {
    expect(formatRelativeTime('2026-10-01T13:00:00+07:00', now)).toBe('01.10.2026');
  });
});

describe('buildChatDayLabels', () => {
  const now = dayjs('2026-10-18T20:00:00+07:00');

  // Màn chat xếp MỚI NHẤT TRƯỚC (FlatList inverted).
  const msg = (id: string, sentAt: string) => ({ id, sentAt });

  it('gắn nhãn vào tin ĐẦU TIÊN (cũ nhất) của mỗi ngày, không phải tin mới nhất', () => {
    const labels = buildChatDayLabels(
      [
        msg('m4', '2026-10-18T19:08:00+07:00'),
        msg('m3', '2026-10-18T19:05:00+07:00'),
        msg('m2', '2026-10-17T08:30:00+07:00'),
        msg('m1', '2026-10-17T08:00:00+07:00'),
      ],
      now
    );
    expect([...labels.keys()]).toEqual(['m3', 'm1']);
    expect(labels.get('m3')).toBe('HÔM NAY · 19:05');
    expect(labels.get('m1')).toBe('17.10 · 08:00');
  });

  it('tin cũ nhất đang tải được luôn có nhãn (chưa biết còn tin cũ hơn hay không)', () => {
    const labels = buildChatDayLabels([msg('m2', '2026-10-18T19:05:00+07:00'), msg('m1', '2026-10-18T19:00:00+07:00')], now);
    expect([...labels.keys()]).toEqual(['m1']);
  });

  it('danh sách rỗng', () => {
    expect(buildChatDayLabels([], now).size).toBe(0);
  });

  it('mỗi ngày đúng 1 nhãn dù có nhiều tin', () => {
    const labels = buildChatDayLabels(
      [
        msg('c', '2026-10-18T10:00:00+07:00'),
        msg('b', '2026-10-18T09:00:00+07:00'),
        msg('a', '2026-10-18T08:00:00+07:00'),
      ],
      now
    );
    expect(labels.size).toBe(1);
    expect(labels.get('a')).toBe('HÔM NAY · 08:00');
  });
});
