type StorageImage = {
  imageUrl: string;
  imagePath: string;
  imageThumbnailUrl?: string;
  imageThumbnailPath?: string;
};

type ImageSource = { uri: string; cacheKey: string };

/**
 * Ghép `uri` + `cacheKey` cho ảnh trong Storage, đảm bảo 2 thứ LUÔN cùng một bản ảnh.
 *
 * Phải đi theo cặp: nếu tự ghép rời (`thumbUrl ?? url` cho uri, `thumbPath ?? path` cho cacheKey)
 * thì khi có path thumbnail nhưng thiếu signed URL của nó (file thumbnail không tồn tại trong
 * Storage dù cột đã ghi), uri rơi về ảnh GỐC trong khi cacheKey vẫn là path THUMBNAIL — ảnh gốc
 * bị lưu nhầm dưới khoá của thumbnail, mất luôn tác dụng tiết kiệm băng thông.
 */
export function thumbnailImageSource(image: StorageImage): ImageSource {
  if (image.imageThumbnailUrl && image.imageThumbnailPath) {
    return { uri: image.imageThumbnailUrl, cacheKey: image.imageThumbnailPath };
  }
  return { uri: image.imageUrl, cacheKey: image.imagePath };
}

/** Ảnh gốc (màn xem chi tiết) — cacheKey luôn là path gốc. */
export function fullImageSource(image: Pick<StorageImage, 'imageUrl' | 'imagePath'>): ImageSource {
  return { uri: image.imageUrl, cacheKey: image.imagePath };
}
