import 'react-native-get-random-values';

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as aesjs from 'aes-js';
import * as SecureStore from 'expo-secure-store';

/**
 * Phiên đăng nhập (access/refresh token) trước đây lưu thẳng, không mã hoá, trong AsyncStorage —
 * ai đọc được file đó trên máy (vd mất máy, cài mã độc) là lấy được token, đăng nhập giả làm
 * mình luôn. SecureStore mã hoá tốt nhưng giới hạn dung lượng ~2KB/khoá, không chứa nổi cả session
 * (JWT + refresh token + user info) — nên theo đúng cách Supabase khuyến nghị cho Expo: SecureStore
 * chỉ giữ 1 khoá mã hoá (nhỏ, gọn), còn dữ liệu session thật mã hoá bằng khoá đó rồi mới lưu vào
 * AsyncStorage (không giới hạn dung lượng nhưng không đọc được nếu thiếu khoá).
 */
async function getEncryptionKey(): Promise<Uint8Array> {
  const keyName = 'supabase-session-key';
  let key = await SecureStore.getItemAsync(keyName);
  if (!key) {
    key = aesjs.utils.hex.fromBytes(crypto.getRandomValues(new Uint8Array(32)));
    await SecureStore.setItemAsync(keyName, key);
  }
  return aesjs.utils.hex.toBytes(key);
}

export const secureSessionStorage = {
  async getItem(key: string): Promise<string | null> {
    const stored = await AsyncStorage.getItem(key);
    if (!stored) return null;
    try {
      const encryptionKey = await getEncryptionKey();
      const encryptedBytes = aesjs.utils.hex.toBytes(stored);
      const aesCtr = new aesjs.ModeOfOperation.ctr(encryptionKey, new aesjs.Counter(1));
      const decryptedBytes = aesCtr.decrypt(encryptedBytes);
      return aesjs.utils.utf8.fromBytes(decryptedBytes);
    } catch {
      // Session cũ (bản trước khi đổi sang mã hoá) lưu thẳng JSON, không phải hex đã mã hoá —
      // coi như chưa đăng nhập thay vì crash, bắt đăng nhập lại đúng 1 lần là xong.
      await AsyncStorage.removeItem(key);
      return null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    const encryptionKey = await getEncryptionKey();
    const aesCtr = new aesjs.ModeOfOperation.ctr(encryptionKey, new aesjs.Counter(1));
    const encryptedBytes = aesCtr.encrypt(aesjs.utils.utf8.toBytes(value));
    await AsyncStorage.setItem(key, aesjs.utils.hex.fromBytes(encryptedBytes));
  },

  async removeItem(key: string): Promise<void> {
    await AsyncStorage.removeItem(key);
  },
};
