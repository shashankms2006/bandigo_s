import sharp from 'sharp';
import type { Firestore } from 'firebase-admin/firestore';

const MAX_WEBP_BYTES = 300 * 1024;

export async function compressAndStoreDishImage(params: {
  db: Firestore;
  truckId: string;
  ownerId: string;
  inputBuffer: Buffer;
  aiGenerated: boolean;
}): Promise<{
  imageId: string;
  imageUrl: string;
  byteLength: number;
  aiGenerated: boolean;
}> {
  const { db, truckId, ownerId, inputBuffer, aiGenerated } = params;

  const widths = [800, 640, 480];
  const qualities = [82, 72, 60, 48, 36];

  let compressed: Buffer | null = null;

  for (const width of widths) {
    for (const quality of qualities) {
      const candidate = await sharp(inputBuffer)
        .rotate()
        .resize({
          width,
          height: Math.round(width * 0.75),
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality })
        .toBuffer();

      if (candidate.byteLength <= MAX_WEBP_BYTES) {
        compressed = candidate;
        break;
      }
    }
    if (compressed) break;
  }

  if (!compressed) {
    throw new Error('Image could not be compressed under 300 KB.');
  }

  const ref = db.collection('menuImages').doc();
  await ref.set({
    truckId,
    ownerId,
    mimeType: 'image/webp',
    dataBase64: compressed.toString('base64'),
    byteLength: compressed.byteLength,
    aiGenerated,
    createdAt: Date.now(),
  });

  return {
    imageId: ref.id,
    imageUrl: `/api/menu-images/${ref.id}`,
    byteLength: compressed.byteLength,
    aiGenerated,
  };
}
