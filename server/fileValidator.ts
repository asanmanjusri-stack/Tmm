import path from 'node:path';
import JSZip from 'jszip';

export type EvidenceCategory = 'image' | 'video' | 'audio' | 'document';

export interface FileValidationResult {
  valid: boolean;
  category?: EvidenceCategory;
  detectedMime?: string;
  formatLabel?: string;
  extension?: string;
  spoofDetected?: boolean;
  error?: string;
}

const EXTENSION_CATEGORY_MAP: Record<string, { category: EvidenceCategory; expectedMimes: string[] }> = {
  '.jpg': { category: 'image', expectedMimes: ['image/jpeg'] },
  '.jpeg': { category: 'image', expectedMimes: ['image/jpeg'] },
  '.png': { category: 'image', expectedMimes: ['image/png'] },
  '.tif': { category: 'image', expectedMimes: ['image/tiff'] },
  '.tiff': { category: 'image', expectedMimes: ['image/tiff'] },
  '.webp': { category: 'image', expectedMimes: ['image/webp'] },
  '.gif': { category: 'image', expectedMimes: ['image/gif'] },
  '.bmp': { category: 'image', expectedMimes: ['image/bmp'] },
  '.mp4': { category: 'video', expectedMimes: ['video/mp4'] },
  '.m4v': { category: 'video', expectedMimes: ['video/mp4'] },
  '.mov': { category: 'video', expectedMimes: ['video/quicktime', 'video/mp4'] },
  '.avi': { category: 'video', expectedMimes: ['video/x-msvideo'] },
  '.mkv': { category: 'video', expectedMimes: ['video/x-matroska'] },
  '.webm': { category: 'video', expectedMimes: ['video/webm', 'audio/webm'] },
  '.mp3': { category: 'audio', expectedMimes: ['audio/mpeg'] },
  '.wav': { category: 'audio', expectedMimes: ['audio/wav'] },
  '.m4a': { category: 'audio', expectedMimes: ['audio/mp4', 'video/mp4'] },
  '.flac': { category: 'audio', expectedMimes: ['audio/flac'] },
  '.ogg': { category: 'audio', expectedMimes: ['audio/ogg'] },
  '.pdf': { category: 'document', expectedMimes: ['application/pdf'] },
  '.docx': {
    category: 'document',
    expectedMimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  },
};

function matchesBytes(buf: Buffer, offset: number, sig: number[]): boolean {
  if (buf.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (buf[offset + i] !== sig[i]) return false;
  }
  return true;
}

function readAscii(buf: Buffer, start: number, end: number): string {
  if (buf.length < end) return '';
  return buf.subarray(start, end).toString('ascii');
}

export async function validateEvidenceFile(
  buffer: Buffer,
  originalFilename: string,
): Promise<FileValidationResult> {
  if (!buffer || buffer.length === 0) {
    return {
      valid: false,
      error: 'The uploaded file is empty (0 bytes) and cannot be registered as evidence.',
    };
  }

  const ext = path.extname(originalFilename || '').toLowerCase();
  const extInfo = EXTENSION_CATEGORY_MAP[ext];

  let detected: { category: EvidenceCategory; mime: string; label: string } | null = null;

  // JPEG: FF D8 FF
  if (matchesBytes(buffer, 0, [0xff, 0xd8, 0xff])) {
    detected = { category: 'image', mime: 'image/jpeg', label: 'JPEG Image' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  else if (matchesBytes(buffer, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    detected = { category: 'image', mime: 'image/png', label: 'PNG Image' };
  }
  // TIFF (little-endian II*. or big-endian MM.*)
  else if (
    matchesBytes(buffer, 0, [0x49, 0x49, 0x2a, 0x00]) ||
    matchesBytes(buffer, 0, [0x4d, 0x4d, 0x00, 0x2a])
  ) {
    detected = { category: 'image', mime: 'image/tiff', label: 'TIFF Image' };
  }
  // GIF: GIF87a or GIF89a
  else if (
    readAscii(buffer, 0, 6) === 'GIF87a' ||
    readAscii(buffer, 0, 6) === 'GIF89a'
  ) {
    detected = { category: 'image', mime: 'image/gif', label: 'GIF Image' };
  }
  // BMP: BM
  else if (matchesBytes(buffer, 0, [0x42, 0x4d]) && buffer.length >= 26) {
    detected = { category: 'image', mime: 'image/bmp', label: 'BMP Image' };
  }
  // RIFF container: WEBP / AVI / WAV
  else if (readAscii(buffer, 0, 4) === 'RIFF' && buffer.length >= 12) {
    const subType = readAscii(buffer, 8, 12);
    if (subType === 'WEBP') {
      detected = { category: 'image', mime: 'image/webp', label: 'WebP Image' };
    } else if (subType === 'AVI ') {
      detected = { category: 'video', mime: 'video/x-msvideo', label: 'AVI Video' };
    } else if (subType === 'WAVE') {
      detected = { category: 'audio', mime: 'audio/wav', label: 'WAV Audio' };
    }
  }
  // PDF: %PDF-
  else if (readAscii(buffer, 0, 5) === '%PDF-') {
    detected = { category: 'document', mime: 'application/pdf', label: 'PDF Document' };
  }
  // ISO BMFF (ftyp box at offset 4): MP4 / MOV / M4A
  else if (buffer.length >= 12 && readAscii(buffer, 4, 8) === 'ftyp') {
    const brand = readAscii(buffer, 8, 12).trim();
    if (brand === 'qt') {
      detected = { category: 'video', mime: 'video/quicktime', label: 'MOV Video' };
    } else if (brand === 'M4A' || brand === 'M4B' || brand === 'M4P') {
      detected = { category: 'audio', mime: 'audio/mp4', label: 'M4A Audio' };
    } else if (ext === '.m4a') {
      // Some M4A files carry isom/mp42 major brand
      detected = { category: 'audio', mime: 'audio/mp4', label: 'M4A Audio' };
    } else if (ext === '.mov') {
      detected = { category: 'video', mime: 'video/quicktime', label: 'MOV Video' };
    } else {
      detected = { category: 'video', mime: 'video/mp4', label: 'MP4 Video' };
    }
  }
  // EBML (MKV / WebM)
  else if (matchesBytes(buffer, 0, [0x1a, 0x45, 0xdf, 0xa3])) {
    const headerSlice = buffer.subarray(0, Math.min(buffer.length, 64)).toString('ascii').toLowerCase();
    if (headerSlice.includes('webm')) {
      if (ext === '.webm' && headerSlice.includes('audio')) {
        detected = { category: 'audio', mime: 'audio/webm', label: 'WebM Audio' };
      } else {
        detected = { category: 'video', mime: 'video/webm', label: 'WebM Video' };
      }
    } else {
      detected = { category: 'video', mime: 'video/x-matroska', label: 'MKV Video' };
    }
  }
  // FLAC: fLaC
  else if (readAscii(buffer, 0, 4) === 'fLaC') {
    detected = { category: 'audio', mime: 'audio/flac', label: 'FLAC Audio' };
  }
  // OGG: OggS
  else if (readAscii(buffer, 0, 4) === 'OggS') {
    detected = { category: 'audio', mime: 'audio/ogg', label: 'OGG Audio' };
  }
  // MP3: ID3 tag OR MPEG frame sync (FF FB / FF F3 / FF F2 / FF FA / FF E0..FF)
  else if (
    readAscii(buffer, 0, 3) === 'ID3' ||
    (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
  ) {
    detected = { category: 'audio', mime: 'audio/mpeg', label: 'MP3 Audio' };
  }
  // ZIP-based Office Open XML -> verify it's genuinely a DOCX
  else if (matchesBytes(buffer, 0, [0x50, 0x4b, 0x03, 0x04])) {
    try {
      const zip = await JSZip.loadAsync(buffer);
      const hasDocXml = Boolean(zip.file('word/document.xml'));
      const hasContentTypes = Boolean(zip.file('[Content_Types].xml'));
      if (hasDocXml && hasContentTypes) {
        detected = {
          category: 'document',
          mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          label: 'DOCX Document',
        };
      } else {
        return {
          valid: false,
          spoofDetected: ext === '.docx',
          error:
            ext === '.docx'
              ? 'File signature check failed: this file has a .docx extension, but its ZIP archive does not contain required Word document structures (word/document.xml).'
              : 'Generic ZIP archives are not accepted. Supported document formats are PDF and DOCX.',
        };
      }
    } catch {
      return {
        valid: false,
        spoofDetected: ext === '.docx',
        error: 'The uploaded ZIP/DOCX container is corrupted or malformed and could not be verified.',
      };
    }
  }

  if (!detected) {
    const extHint = ext ? ` (extension "${ext}")` : '';
    return {
      valid: false,
      spoofDetected: Boolean(extInfo),
      error: extInfo
        ? `File signature mismatch detected${extHint}. The binary header does not match a valid ${extInfo.category} format. Renamed or unsupported files are rejected.`
        : `Unsupported file format${extHint}. Supported formats: JPG, JPEG, PNG, TIFF, WebP, GIF, BMP, MP4, MOV, AVI, MKV, WebM, MP3, WAV, M4A, FLAC, OGG, PDF, and DOCX.`,
    };
  }

  // Catch renamed extension spoofing (e.g., PNG saved as .pdf, JPEG saved as .mp4)
  if (extInfo && !extInfo.expectedMimes.includes(detected.mime)) {
    return {
      valid: false,
      spoofDetected: true,
      error: `Extension spoofing detected: file is named "${path.basename(originalFilename)}" (${ext}), but its actual binary signature identifies it as ${detected.label} (${detected.mime}). Please supply the authentic unmodified file.`,
    };
  }

  return {
    valid: true,
    category: detected.category,
    detectedMime: detected.mime,
    formatLabel: detected.label,
    extension: ext || `.${detected.mime.split('/')[1] || 'bin'}`,
    spoofDetected: false,
  };
}

export function isElaSupportedMime(mime: string): boolean {
  return ['image/jpeg', 'image/png', 'image/webp', 'image/tiff', 'image/bmp'].includes(mime);
}
