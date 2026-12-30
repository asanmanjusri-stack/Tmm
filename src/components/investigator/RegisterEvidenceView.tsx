import { useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  FileUp,
  Fingerprint,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest, ApiError } from '../../lib/api';
import { formatBytes, formatDateTime } from '../../lib/format';
import type { ExtractedMetadata } from '../../types';

interface RegisterResult {
  evidence_id: string;
  title: string;
  case_reference: string;
  original_filename: string;
  category: string;
  format_label: string;
  detected_mime: string;
  file_size_bytes: number;
  registered_at: string;
  sha256_hash: string;
  metadata: ExtractedMetadata;
}

interface RegisterEvidenceViewProps {
  maxFileSizeMb: number;
  onRegistered: (evidenceId: string) => void;
  onOpenFootprint: (evidenceId: string) => void;
}

export function RegisterEvidenceView({
  maxFileSizeMb,
  onRegistered,
  onOpenFootprint,
}: RegisterEvidenceViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [caseReference, setCaseReference] = useState('');
  const [description, setDescription] = useState('');
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ message: string; spoof?: boolean } | null>(null);
  const [receipt, setReceipt] = useState<RegisterResult | null>(null);
  const [copied, setCopied] = useState(false);

  const handleFilePick = (file: File | null) => {
    setError(null);
    setReceipt(null);
    if (!file) return;
    setSelectedFile(file);
    if (!title) {
      setTitle(file.name);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError({ message: 'Please select a digital evidence file before registering.' });
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('title', title.trim() || selectedFile.name);
      formData.append('caseReference', caseReference.trim());
      formData.append('description', description.trim());

      const data = await apiRequest<{ evidence: RegisterResult }>('/api/evidence/register', {
        method: 'POST',
        body: formData,
      });

      setReceipt(data.evidence);
      setSelectedFile(null);
      setTitle('');
      setCaseReference('');
      setDescription('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      onRegistered(data.evidence.evidence_id);
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ message: err.message, spoof: err.spoofDetected });
      } else {
        setError({ message: 'Upload failed. Please verify the file and try again.' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyHash = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-[#F4FAF6]">Register New Evidence</h2>
        <p className="mt-1 text-sm text-[#8A9B90]">
          Upload the original exhibit to validate its binary signature, calculate a locked SHA-256
          digital fingerprint, extract metadata, and initialize its chain-of-custody record.
        </p>
      </div>

      {receipt && (
        <div className="rounded-lg border border-[#22E574]/40 bg-[#0F1411] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#22E574]" />
              <div>
                <h3 className="text-base font-semibold text-[#F4FAF6]">
                  Evidence Registered &amp; Fingerprinted
                </h3>
                <p className="mt-0.5 text-sm text-[#8A9B90]">
                  Original bytes preserved in private vault with initial custody event recorded.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenFootprint(receipt.evidence_id)}
              className="rounded-md bg-[#22E574] px-4 py-2 text-xs font-semibold text-[#050A07] hover:bg-[#1BD167] whitespace-nowrap"
            >
              Open Evidence Footprint
            </button>
          </div>

          <div className="mt-5 grid gap-4 border-t border-[#1E2821] pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-xs text-[#8A9B90]">Evidence ID</p>
              <p className="mt-1 font-mono text-sm font-semibold text-[#22E574]">
                {receipt.evidence_id}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#8A9B90]">Format Detected</p>
              <p className="mt-1 text-sm text-[#E6EDE8]">{receipt.format_label}</p>
            </div>
            <div>
              <p className="text-xs text-[#8A9B90]">Exact File Size</p>
              <p className="mt-1 font-mono text-sm text-[#E6EDE8] tabular-nums">
                {formatBytes(receipt.file_size_bytes)}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#8A9B90]">Registered At</p>
              <p className="mt-1 font-mono text-xs text-[#E6EDE8]">
                {formatDateTime(receipt.registered_at)}
              </p>
            </div>
          </div>

          <div className="mt-4 rounded-md border border-[#1E2821] bg-[#080B09] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-[#8A9B90]">Protected SHA-256 Digital Fingerprint</p>
              <button
                type="button"
                onClick={() => handleCopyHash(receipt.sha256_hash)}
                className="inline-flex items-center gap-1 text-xs text-[#22E574] hover:underline"
              >
                <Copy className="h-3.5 w-3.5" />
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="mt-1.5 break-all font-mono text-xs text-[#E6EDE8]">
              {receipt.sha256_hash}
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-3 rounded-lg border border-[#F43F5E]/40 bg-[#F43F5E]/10 p-4 text-sm text-[#FDA4AF]">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#F43F5E]" />
          <div>
            <p className="font-semibold text-[#F43F5E]">
              {error.spoof ? 'File Signature Validation Rejected' : 'Registration Error'}
            </p>
            <p className="mt-0.5">{error.message}</p>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleSubmit}
          className="space-y-5 rounded-lg border border-[#1E2821] bg-[#0F1411] p-6 lg:col-span-8"
        >
          <div>
            <label className="mb-2 block text-xs font-medium text-[#C7D6CC]">
              Evidence File (max {maxFileSizeMb} MB)
            </label>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                handleFilePick(e.dataTransfer.files?.[0] || null);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed px-6 py-10 text-center transition-colors ${
                dragging
                  ? 'border-[#22E574] bg-[#22E574]/5'
                  : 'border-[#2B3A30] bg-[#080B09] hover:border-[#22E574]/60'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={(e) => handleFilePick(e.target.files?.[0] || null)}
              />
              <FileUp className="h-8 w-8 text-[#22E574]" />
              {selectedFile ? (
                <div className="mt-3">
                  <p className="text-sm font-semibold text-[#F4FAF6]">{selectedFile.name}</p>
                  <p className="mt-1 font-mono text-xs text-[#8A9B90] tabular-nums">
                    {formatBytes(selectedFile.size)} · Click to replace
                  </p>
                </div>
              ) : (
                <div className="mt-3">
                  <p className="text-sm font-medium text-[#E6EDE8]">
                    Drop original evidence file here or click to browse
                  </p>
                  <p className="mt-1 text-xs text-[#8A9B90]">
                    Original bytes are hashed before any analysis or metadata extraction
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#C7D6CC]">
                Evidence Title
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Dashcam Frame — Intersection A"
                className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2.5 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#C7D6CC]">
                Case Reference (Optional)
              </label>
              <input
                type="text"
                value={caseReference}
                onChange={(e) => setCaseReference(e.target.value)}
                placeholder="e.g., CASE-2026-0419"
                className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2.5 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#C7D6CC]">
              Handling Notes &amp; Acquisition Context (Optional)
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Document how and where this evidence item was collected…"
              className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2.5 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || !selectedFile}
            className="inline-flex items-center gap-2 rounded-md bg-[#22E574] px-5 py-2.5 text-sm font-semibold text-[#050A07] transition-colors hover:bg-[#1BD167] disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Validating &amp; Registering…
              </>
            ) : (
              <>
                <Fingerprint className="h-4 w-4" />
                Register &amp; Compute SHA-256
              </>
            )}
          </button>
        </form>

        <div className="space-y-4 lg:col-span-4">
          <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F4FAF6]">
              <ShieldCheck className="h-4 w-4 text-[#22E574]" />
              Supported Evidence Formats
            </h3>
            <dl className="mt-4 space-y-3 text-xs">
              <div className="border-t border-[#1E2821] pt-3">
                <dt className="font-semibold text-[#E6EDE8]">Images</dt>
                <dd className="mt-0.5 text-[#8A9B90]">JPG, JPEG, PNG, TIFF, WebP, GIF, BMP</dd>
              </div>
              <div className="border-t border-[#1E2821] pt-3">
                <dt className="font-semibold text-[#E6EDE8]">Video</dt>
                <dd className="mt-0.5 text-[#8A9B90]">MP4, MOV, AVI, MKV, WebM</dd>
              </div>
              <div className="border-t border-[#1E2821] pt-3">
                <dt className="font-semibold text-[#E6EDE8]">Audio</dt>
                <dd className="mt-0.5 text-[#8A9B90]">MP3, WAV, M4A, FLAC, OGG</dd>
              </div>
              <div className="border-t border-[#1E2821] pt-3">
                <dt className="font-semibold text-[#E6EDE8]">Documents</dt>
                <dd className="mt-0.5 text-[#8A9B90]">PDF, DOCX (verified OpenXML container)</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5 text-xs leading-relaxed text-[#8A9B90]">
            <p className="font-semibold text-[#E6EDE8]">Binary Signature Enforcement</p>
            <p className="mt-1.5">
              EVIDENCE GUARD inspects authentic binary headers and internal archive structures.
              Files with spoofed extensions (such as a PNG renamed to .pdf) are automatically
              rejected before entering the vault.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
