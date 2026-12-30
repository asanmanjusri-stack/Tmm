import fs from 'node:fs';
import sharp from 'sharp';
import { ELA_DIR, ensureStorageDirectories, resolveSafePath } from './config.ts';
import { generateId } from './security.ts';

export interface ElaComputationResult {
  storageKey: string;
  width: number;
  height: number;
  quality: number;
  scaleFactor: number;
  meanError: number;
  maxError: number;
  disclaimer: string;
}

export async function runErrorLevelAnalysis(
  originalBuffer: Buffer,
  options?: { quality?: number; scaleFactor?: number },
): Promise<ElaComputationResult> {
  ensureStorageDirectories();

  const quality = Math.max(50, Math.min(98, Math.round(options?.quality ?? 90)));
  const scaleFactor = Math.max(5, Math.min(40, Math.round(options?.scaleFactor ?? 15)));

  // Normalize max dimension to 1600px purely for the derived analysis artifact (never modifies original!)
  const baseImage = sharp(originalBuffer)
    .rotate()
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .removeAlpha()
    .toColourspace('srgb');

  const { data: origRaw, info: origInfo } = await baseImage
    .clone()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const recompressedJpeg = await baseImage
    .clone()
    .jpeg({ quality, chromaSubsampling: '4:4:4' })
    .toBuffer();

  const { data: compRaw } = await sharp(recompressedJpeg)
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });

  const width = origInfo.width;
  const height = origInfo.height;
  const channels = origInfo.channels;
  const pixelCount = width * height;
  const diffBuffer = Buffer.alloc(pixelCount * 3);

  let errorSum = 0;
  let maxErr = 0;

  for (let i = 0; i < pixelCount; i++) {
    const srcIdx = i * channels;
    const dstIdx = i * 3;

    const dr = Math.abs((origRaw[srcIdx] ?? 0) - (compRaw[srcIdx] ?? 0));
    const dg = Math.abs((origRaw[srcIdx + 1] ?? 0) - (compRaw[srcIdx + 1] ?? 0));
    const db = Math.abs((origRaw[srcIdx + 2] ?? 0) - (compRaw[srcIdx + 2] ?? 0));

    const pixelErr = (dr + dg + db) / 3;
    errorSum += pixelErr;
    if (pixelErr > maxErr) maxErr = pixelErr;

    diffBuffer[dstIdx] = Math.min(255, Math.round(dr * scaleFactor));
    diffBuffer[dstIdx + 1] = Math.min(255, Math.round(dg * scaleFactor));
    diffBuffer[dstIdx + 2] = Math.min(255, Math.round(db * scaleFactor));
  }

  const storageKey = `${generateId('ela')}.png`;
  const targetPath = resolveSafePath(ELA_DIR, storageKey);

  await sharp(diffBuffer, {
    raw: { width, height, channels: 3 },
  })
    .png()
    .toFile(targetPath);

  // Verify write succeeded
  if (!fs.existsSync(targetPath)) {
    throw new Error('ELA visualization artifact failed to persist');
  }

  return {
    storageKey,
    width,
    height,
    quality,
    scaleFactor,
    meanError: Number((errorSum / Math.max(1, pixelCount)).toFixed(3)),
    maxError: Number(maxErr.toFixed(3)),
    disclaimer:
      'Error Level Analysis (ELA) compares JPEG recompression residuals and is an investigative aid only. High-contrast regions, edges, text overlays, and prior re-saving can naturally elevate error levels. ELA alone does not conclusively prove manipulation and requires qualified expert interpretation.',
  };
}
