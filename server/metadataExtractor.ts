import sharp from 'sharp';
import exifr from 'exifr';
import * as mm from 'music-metadata';
import JSZip from 'jszip';
import type { EvidenceCategory } from './fileValidator.ts';

export interface MetadataField {
  key: string;
  label: string;
  value: string;
  group: 'file' | 'timestamps' | 'device' | 'media' | 'document' | 'exif';
}

export interface ExtractedMetadata {
  status: 'available' | 'partial' | 'unavailable';
  summary: Record<string, string>;
  fields: MetadataField[];
  missingFields: string[];
  unsupportedNotes: string[];
  extractedAt: string;
}

export interface MetadataDiffItem {
  label: string;
  originalValue: string;
  submittedValue: string;
  status: 'identical' | 'modified' | 'missing_in_copy' | 'added_in_copy';
}

function cleanStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) return isNaN(val.getTime()) ? '' : val.toISOString();
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (Array.isArray(val)) return val.map((v) => String(v)).join(', ');
  const s = String(val).trim();
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, 300);
}

function decodePdfString(raw: string): string {
  return raw
    .replace(/\\n/g, ' ')
    .replace(/\\r/g, ' ')
    .replace(/\\t/g, ' ')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parsePdfDate(raw: string): string {
  const m = raw.match(/D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/);
  if (!m) return raw;
  const [, y, mo = '01', d = '01', h = '00', mi = '00', s = '00'] = m;
  return `${y}-${mo}-${d}T${h}:${mi}:${s}Z`;
}

function extractXmlTag(xml: string, tag: string): string {
  const regex = new RegExp(`<(?:[\\w-]+:)?${tag}[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${tag}>`, 'i');
  const m = xml.match(regex);
  if (!m) return '';
  return m[1]
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim();
}

export async function extractEvidenceMetadata(
  buffer: Buffer,
  options: {
    originalFilename: string;
    category: EvidenceCategory;
    mime: string;
    formatLabel: string;
    fileSizeBytes: number;
  },
): Promise<ExtractedMetadata> {
  const fields: MetadataField[] = [
    { key: 'originalFilename', label: 'Original Filename', value: options.originalFilename, group: 'file' },
    { key: 'formatLabel', label: 'Detected Format', value: options.formatLabel, group: 'file' },
    { key: 'detectedMime', label: 'MIME Signature', value: options.mime, group: 'file' },
    { key: 'fileSizeBytes', label: 'Exact Byte Size', value: `${options.fileSizeBytes.toLocaleString('en-US')} bytes`, group: 'file' },
  ];

  const missingFields: string[] = [];
  const unsupportedNotes: string[] = [];
  const summary: Record<string, string> = {
    format: options.formatLabel,
    mime: options.mime,
  };

  try {
    if (options.category === 'image') {
      try {
        const imgMeta = await sharp(buffer).metadata();
        if (imgMeta.width && imgMeta.height) {
          const dims = `${imgMeta.width} × ${imgMeta.height} px`;
          fields.push({ key: 'dimensions', label: 'Dimensions', value: dims, group: 'media' });
          summary.dimensions = dims;
        }
        if (imgMeta.space) {
          fields.push({ key: 'colorSpace', label: 'Color Space', value: imgMeta.space.toUpperCase(), group: 'media' });
        }
        if (imgMeta.channels) {
          fields.push({ key: 'channels', label: 'Color Channels', value: String(imgMeta.channels), group: 'media' });
        }
        if (imgMeta.depth) {
          fields.push({ key: 'bitDepth', label: 'Bit Depth', value: imgMeta.depth, group: 'media' });
        }
        if (imgMeta.density) {
          fields.push({ key: 'dpi', label: 'Pixel Density', value: `${imgMeta.density} DPI`, group: 'media' });
        }
        fields.push({
          key: 'hasAlpha',
          label: 'Alpha Channel',
          value: imgMeta.hasAlpha ? 'Present' : 'None',
          group: 'media',
        });
      } catch {
        unsupportedNotes.push('Unable to decode low-level raster properties for this image container.');
      }

      try {
        const exif = await exifr.parse(buffer, {
          tiff: true,
          exif: true,
          gps: true,
          icc: false,
          iptc: true,
        });

        if (exif && typeof exif === 'object') {
          const make = cleanStr(exif.Make);
          const model = cleanStr(exif.Model);
          if (make) {
            fields.push({ key: 'cameraMake', label: 'Camera / Device Make', value: make, group: 'device' });
            summary.device = make;
          }
          if (model) {
            fields.push({ key: 'cameraModel', label: 'Camera / Device Model', value: model, group: 'device' });
            summary.device = make ? `${make} ${model}` : model;
          }
          const software = cleanStr(exif.Software);
          if (software) {
            fields.push({ key: 'software', label: 'Processing Software', value: software, group: 'device' });
          }
          const dateOrig = cleanStr(exif.DateTimeOriginal);
          if (dateOrig) {
            fields.push({ key: 'dateTimeOriginal', label: 'Captured Timestamp (EXIF)', value: dateOrig, group: 'timestamps' });
            summary.capturedAt = dateOrig;
          }
          const dateMod = cleanStr(exif.ModifyDate);
          if (dateMod) {
            fields.push({ key: 'modifyDate', label: 'Modified Timestamp (EXIF)', value: dateMod, group: 'timestamps' });
          }
          const dateCreate = cleanStr(exif.CreateDate);
          if (dateCreate && dateCreate !== dateOrig) {
            fields.push({ key: 'createDate', label: 'Created Timestamp (EXIF)', value: dateCreate, group: 'timestamps' });
          }
          if (exif.latitude !== undefined && exif.longitude !== undefined) {
            const gps = `${Number(exif.latitude).toFixed(6)}, ${Number(exif.longitude).toFixed(6)}`;
            fields.push({ key: 'gps', label: 'GPS Coordinates', value: gps, group: 'exif' });
          }
          if (exif.ExposureTime) {
            fields.push({ key: 'exposureTime', label: 'Exposure Time', value: `${exif.ExposureTime}s`, group: 'exif' });
          }
          if (exif.FNumber) {
            fields.push({ key: 'aperture', label: 'Aperture (f-stop)', value: `f/${exif.FNumber}`, group: 'exif' });
          }
          if (exif.ISO) {
            fields.push({ key: 'iso', label: 'ISO Sensitivity', value: String(exif.ISO), group: 'exif' });
          }
          if (exif.Orientation) {
            fields.push({ key: 'orientation', label: 'Orientation', value: String(exif.Orientation), group: 'exif' });
          }
          if (exif.FocalLength) {
            fields.push({ key: 'focalLength', label: 'Focal Length', value: `${exif.FocalLength} mm`, group: 'exif' });
          }

          if (!make && !model) missingFields.push('Camera / Device Make & Model (EXIF absent or stripped)');
          if (!dateOrig && !dateCreate) missingFields.push('Original Capture Timestamp (EXIF DateTimeOriginal absent)');
          if (exif.latitude === undefined) missingFields.push('GPS Location Coordinates');
          if (!software) missingFields.push('Editing / Encoding Software Tag');
        } else {
          missingFields.push('EXIF metadata header (not present or stripped by platform/camera)');
          missingFields.push('Camera / Device Make & Model');
          missingFields.push('Original Capture Timestamp');
          missingFields.push('GPS Location Coordinates');
        }
      } catch {
        missingFields.push('EXIF metadata block (not present or unsupported in this image variant)');
      }

      if (options.mime === 'image/png' || options.mime === 'image/bmp' || options.mime === 'image/gif') {
        unsupportedNotes.push(
          `${options.formatLabel} containers typically do not store full camera EXIF blocks; absence of EXIF is normal for screenshots or web exports.`,
        );
      }
    } else if (options.category === 'audio' || options.category === 'video') {
      try {
        const parsed = await mm.parseBuffer(buffer, { mimeType: options.mime });
        const fmt = parsed.format;
        const common = parsed.common;

        if (fmt.container) {
          fields.push({ key: 'container', label: 'Media Container', value: cleanStr(fmt.container), group: 'media' });
          summary.container = cleanStr(fmt.container);
        }
        if (fmt.codec) {
          fields.push({ key: 'codec', label: 'Codec', value: cleanStr(fmt.codec), group: 'media' });
          summary.codec = cleanStr(fmt.codec);
        }
        if (fmt.duration !== undefined && Number.isFinite(fmt.duration)) {
          const mins = Math.floor(fmt.duration / 60);
          const secs = (fmt.duration % 60).toFixed(2).padStart(5, '0');
          const durStr = `${mins}:${secs} (${fmt.duration.toFixed(2)}s)`;
          fields.push({ key: 'duration', label: 'Duration', value: durStr, group: 'media' });
          summary.duration = `${fmt.duration.toFixed(2)}s`;
        } else {
          missingFields.push('Media Duration');
        }
        if (fmt.bitrate) {
          fields.push({ key: 'bitrate', label: 'Bitrate', value: `${Math.round(fmt.bitrate / 1000)} kbps`, group: 'media' });
        }
        if (fmt.sampleRate) {
          fields.push({ key: 'sampleRate', label: 'Sample Rate', value: `${fmt.sampleRate} Hz`, group: 'media' });
        }
        if (fmt.numberOfChannels) {
          fields.push({ key: 'channels', label: 'Audio Channels', value: String(fmt.numberOfChannels), group: 'media' });
        }
        if (fmt.lossless !== undefined) {
          fields.push({ key: 'lossless', label: 'Lossless Encoding', value: fmt.lossless ? 'Yes' : 'No', group: 'media' });
        }
        if (common.title) {
          fields.push({ key: 'title', label: 'Embedded Title', value: cleanStr(common.title), group: 'document' });
        }
        if (common.artist) {
          fields.push({ key: 'artist', label: 'Artist / Recorder', value: cleanStr(common.artist), group: 'device' });
        }
        if (common.encodedBy) {
          fields.push({ key: 'encodedBy', label: 'Encoder Software', value: cleanStr(common.encodedBy), group: 'device' });
        }
        if (common.date || common.year) {
          fields.push({ key: 'mediaDate', label: 'Embedded Date / Year', value: cleanStr(common.date || common.year), group: 'timestamps' });
        } else {
          missingFields.push('Embedded Recording / Creation Date');
        }
        if (common.comments && common.comments.length > 0) {
          const text = common.comments.map((c) => (typeof c === 'string' ? c : c.text || '')).filter(Boolean).join(' ');
          if (text) {
            fields.push({ key: 'comment', label: 'Embedded Comment', value: cleanStr(text), group: 'document' });
          }
        }

        if (options.category === 'video') {
          unsupportedNotes.push(
            'Frame-level video resolution, exact frame rate (FPS), and GOP inspection require ffprobe/FFmpeg on the host server; container and audio-track properties above are parsed directly from the file bytes.',
          );
        }
      } catch {
        missingFields.push('Embedded media container tags (could not be extracted)');
        unsupportedNotes.push('Container metadata parsing encountered an unsupported or minimal stream header.');
      }
    } else if (options.category === 'document') {
      if (options.mime === 'application/pdf') {
        const textLatin = buffer.toString('latin1');
        const versionMatch = textLatin.match(/^%PDF-(\d+\.\d+)/);
        if (versionMatch) {
          fields.push({ key: 'pdfVersion', label: 'PDF Specification', value: `PDF ${versionMatch[1]}`, group: 'document' });
          summary.pdfVersion = `PDF ${versionMatch[1]}`;
        }

        const pageMatches = textLatin.match(/\/Type\s*\/Page\b(?!s)/g);
        if (pageMatches && pageMatches.length > 0) {
          fields.push({ key: 'pageCount', label: 'Estimated Page Count', value: String(pageMatches.length), group: 'document' });
          summary.pages = String(pageMatches.length);
        }

        const encrypted = /\/Encrypt\b/.test(textLatin);
        fields.push({ key: 'encrypted', label: 'Encryption Flag', value: encrypted ? 'Encrypted' : 'Unencrypted', group: 'document' });

        const infoFields: Array<{ pdfKey: string; key: string; label: string; group: MetadataField['group']; isDate?: boolean }> = [
          { pdfKey: 'Title', key: 'title', label: 'Document Title', group: 'document' },
          { pdfKey: 'Author', key: 'author', label: 'Author', group: 'document' },
          { pdfKey: 'Subject', key: 'subject', label: 'Subject', group: 'document' },
          { pdfKey: 'Creator', key: 'creator', label: 'Creator Application', group: 'device' },
          { pdfKey: 'Producer', key: 'producer', label: 'PDF Producer', group: 'device' },
          { pdfKey: 'CreationDate', key: 'creationDate', label: 'Creation Timestamp', group: 'timestamps', isDate: true },
          { pdfKey: 'ModDate', key: 'modDate', label: 'Modification Timestamp', group: 'timestamps', isDate: true },
        ];

        for (const spec of infoFields) {
          const rx = new RegExp(`\\/${spec.pdfKey}\\s*\\(([^)]{1,240})\\)`);
          const m = textLatin.match(rx);
          if (m && m[1]) {
            const val = decodePdfString(m[1]);
            const formatted = spec.isDate ? parsePdfDate(val) : val;
            if (formatted) {
              fields.push({ key: spec.key, label: spec.label, value: formatted, group: spec.group });
              if (spec.key === 'author') summary.author = formatted;
              if (spec.key === 'creationDate') summary.createdAt = formatted;
            }
          } else {
            missingFields.push(`${spec.label} (absent in PDF Info dictionary)`);
          }
        }

        unsupportedNotes.push(
          'Compressed PDF object streams (XRef/ObjStm) may conceal some metadata fields from lightweight header inspection; SHA-256 verification covers the entire unmodified file.',
        );
      } else if (options.mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
        try {
          const zip = await JSZip.loadAsync(buffer);
          const coreXml = await zip.file('docProps/core.xml')?.async('string');
          const appXml = await zip.file('docProps/app.xml')?.async('string');

          if (coreXml) {
            const pairs: Array<[string, string, string, MetadataField['group']]> = [
              ['title', 'title', 'Document Title', 'document'],
              ['creator', 'author', 'Author', 'document'],
              ['lastModifiedBy', 'lastModifiedBy', 'Last Modified By', 'document'],
              ['revision', 'revision', 'Revision Number', 'document'],
              ['created', 'creationDate', 'Created Timestamp', 'timestamps'],
              ['modified', 'modDate', 'Modified Timestamp', 'timestamps'],
              ['subject', 'subject', 'Subject', 'document'],
            ];
            for (const [tag, key, label, group] of pairs) {
              const val = extractXmlTag(coreXml, tag);
              if (val) {
                fields.push({ key, label, value: val, group });
                if (key === 'author') summary.author = val;
                if (key === 'creationDate') summary.createdAt = val;
              } else {
                missingFields.push(`${label} (not set in core.xml)`);
              }
            }
          } else {
            missingFields.push('DOCX core properties (docProps/core.xml missing)');
          }

          if (appXml) {
            const app = extractXmlTag(appXml, 'Application');
            const pages = extractXmlTag(appXml, 'Pages');
            const words = extractXmlTag(appXml, 'Words');
            if (app) fields.push({ key: 'application', label: 'Application', value: app, group: 'device' });
            if (pages) fields.push({ key: 'pages', label: 'Page Count', value: pages, group: 'document' });
            if (words) fields.push({ key: 'words', label: 'Word Count', value: words, group: 'document' });
          }
        } catch {
          unsupportedNotes.push('Failed to inspect internal DOCX XML property files.');
        }
      }
    }
  } catch {
    unsupportedNotes.push('Unexpected parser error while extracting embedded metadata.');
  }

  const nonFileFields = fields.filter((f) => f.group !== 'file');
  const status: ExtractedMetadata['status'] =
    nonFileFields.length >= 4 ? 'available' : nonFileFields.length > 0 ? 'partial' : 'unavailable';

  return {
    status,
    summary,
    fields,
    missingFields,
    unsupportedNotes,
    extractedAt: new Date().toISOString(),
  };
}

export function compareMetadataFields(
  original: ExtractedMetadata,
  submitted: ExtractedMetadata,
): MetadataDiffItem[] {
  const origMap = new Map<string, MetadataField>();
  const subMap = new Map<string, MetadataField>();

  for (const f of original.fields) origMap.set(f.key, f);
  for (const f of submitted.fields) subMap.set(f.key, f);

  const allKeys = new Set([...origMap.keys(), ...subMap.keys()]);
  const diffs: MetadataDiffItem[] = [];

  for (const key of allKeys) {
    const o = origMap.get(key);
    const s = subMap.get(key);
    if (o && s) {
      diffs.push({
        label: o.label,
        originalValue: o.value,
        submittedValue: s.value,
        status: o.value === s.value ? 'identical' : 'modified',
      });
    } else if (o && !s) {
      diffs.push({
        label: o.label,
        originalValue: o.value,
        submittedValue: '—',
        status: 'missing_in_copy',
      });
    } else if (!o && s) {
      diffs.push({
        label: s.label,
        originalValue: '—',
        submittedValue: s.value,
        status: 'added_in_copy',
      });
    }
  }

  return diffs;
}
