import { useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSearch,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest, ApiError, downloadAuthenticatedFile } from '../../lib/api';
import { formatBytes, formatDateTime } from '../../lib/format';
import type { EvidenceListItem, MetadataDiffItem } from '../../types';

interface VerificationResponse {
  verification_id: string;
  evidence_id: string;
  reference_sha256: string;
  computed_sha256: string;
  result: 'MATCH' | 'MISMATCH';
  submitted_filename: string;
  submitted_size_bytes: number;
  submitted_mime: string;
  verified_at: string;
  verifier_name: string;
  verifier_email: string;
  explanation: string;
  metadata_diff: MetadataDiffItem[];
  report_id: string;
  report_size_bytes: number;
  report_sha256: string;
}

interface VerifyEvidenceViewProps {
  evidenceOptions: EvidenceListItem[];
  initialEvidenceId?: string;
  onVerified: () => void;
  onOpenFootprint: (evidenceId: string) => void;
}

export function VerifyEvidenceView({
  evidenceOptions,
  initialEvidenceId = '',
  onVerified,
  onOpenFootprint,
}: VerifyEvidenceViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedId, setSelectedId] = useState(initialEvidenceId);
  const [manualId, setManualId] = useState(initialEvidenceId);
  const [file, setFile] = useState<File | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VerificationResponse | null>(null);

  const effectiveEvidenceId = (manualId.trim() || selectedId.trim()).toUpperCase();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectiveEvidenceId) {
      setError('Please select a registered evidence record or enter its Evidence ID.');
      return;
    }
    if (!file) {
      setError('Please upload the evidence copy you want to verify.');
      return;
    }

    setError(null);
    setResult(null);
    setVerifying(true);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const data = await apiRequest<{ verification: VerificationResponse }>(
        `/api/evidence/${encodeURIComponent(effectiveEvidenceId)}/verify`,
        {
          method: 'POST',
          body: formData,
        },
      );
      setResult(data.verification);
      onVerified();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const handleDownloadPdf = async (reportId: string) => {
    setDownloadingPdf(true);
    try {
      await downloadAuthenticatedFile(`/api/reports/${reportId}/download`, `${reportId}.pdf`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to download PDF report.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-[#F4FAF6]">Verify Evidence</h2>
        <p className="mt-1 text-sm text-[#8A9B90]">
          Compute a fresh SHA-256 fingerprint for a submitted copy and compare it against the
          locked reference record. Reference hashes are never overwritten on mismatch.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-lg border border-[#F43F5E]/40 bg-[#F43F5E]/10 p-4 text-sm text-[#FDA4AF]">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#F43F5E]" />
          <span>{error}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-lg border border-[#1E2821] bg-[#0F1411] p-6"
      >
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#C7D6CC]">
              Select Registered Evidence
            </label>
            <select
              value={selectedId}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setManualId(e.target.value);
              }}
              className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2.5 text-sm text-[#F4FAF6] focus:border-[#22E574] focus:outline-none"
            >
              <option value="">Choose an evidence item…</option>
              {evidenceOptions.map((item) => (
                <option key={item.evidence_id} value={item.evidence_id}>
                  {item.evidence_id} — {item.title} ({item.format_label})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#C7D6CC]">
              Or Enter Evidence ID Directly
            </label>
            <input
              type="text"
              value={manualId}
              onChange={(e) => setManualId(e.target.value.toUpperCase())}
              placeholder="EG-2026-XXXXXXXX"
              className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2.5 font-mono text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#C7D6CC]">
            Upload Copy to Verify
          </label>
          <div
            onClick={() => fileInputRef.current?.click()}
            className="flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-[#2B3A30] bg-[#080B09] px-6 py-8 text-center transition-colors hover:border-[#22E574]/60"
          >
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setError(null);
              }}
            />
            <FileSearch className="h-7 w-7 text-[#22E574]" />
            {file ? (
              <div className="mt-2.5">
                <p className="text-sm font-semibold text-[#F4FAF6]">{file.name}</p>
                <p className="mt-0.5 font-mono text-xs text-[#8A9B90] tabular-nums">
                  {formatBytes(file.size)} · Click to change file
                </p>
              </div>
            ) : (
              <div className="mt-2.5">
                <p className="text-sm text-[#E6EDE8]">Select the copy to compare against reference</p>
                <p className="mt-0.5 text-xs text-[#8A9B90]">
                  A real PDF verification report will be generated automatically for both MATCH and MISMATCH results
                </p>
              </div>
            )}
          </div>
        </div>

        <button
          type="submit"
          disabled={verifying || !file || !effectiveEvidenceId}
          className="inline-flex items-center gap-2 rounded-md bg-[#22E574] px-5 py-2.5 text-sm font-semibold text-[#050A07] transition-colors hover:bg-[#1BD167] disabled:opacity-50"
        >
          {verifying ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Calculating SHA-256 &amp; Generating Report…
            </>
          ) : (
            <>
              <ShieldCheck className="h-4 w-4" />
              Run Cryptographic Verification
            </>
          )}
        </button>
      </form>

      {result && (
        <div
          className={`rounded-lg border p-6 ${
            result.result === 'MATCH'
              ? 'border-[#22E574]/50 bg-[#0F1411]'
              : 'border-[#F43F5E]/50 bg-[#0F1411]'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              {result.result === 'MATCH' ? (
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[#22E574]" />
              ) : (
                <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-[#F43F5E]" />
              )}
              <div>
                <h3
                  className={`text-lg font-bold ${
                    result.result === 'MATCH' ? 'text-[#22E574]' : 'text-[#F43F5E]'
                  }`}
                >
                  Verification Result: {result.result}
                </h3>
                <p className="mt-0.5 font-mono text-xs text-[#8A9B90]">
                  {result.verification_id} · {result.evidence_id} · {formatDateTime(result.verified_at)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => handleDownloadPdf(result.report_id)}
                disabled={downloadingPdf}
                className="inline-flex items-center gap-2 rounded-md bg-[#22E574] px-4 py-2 text-xs font-semibold text-[#050A07] hover:bg-[#1BD167] disabled:opacity-60 whitespace-nowrap"
              >
                {downloadingPdf ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                Download PDF Report
              </button>
              <button
                type="button"
                onClick={() => onOpenFootprint(result.evidence_id)}
                className="rounded-md border border-[#2B3A30] px-4 py-2 text-xs font-medium text-[#E6EDE8] hover:bg-[#141B17] whitespace-nowrap"
              >
                Open Footprint
              </button>
            </div>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-[#C7D6CC]">{result.explanation}</p>

          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <div className="rounded-md border border-[#1E2821] bg-[#080B09] p-4">
              <p className="text-xs text-[#8A9B90]">Protected Reference SHA-256</p>
              <p className="mt-1.5 break-all font-mono text-xs text-[#E6EDE8]">
                {result.reference_sha256}
              </p>
            </div>
            <div className="rounded-md border border-[#1E2821] bg-[#080B09] p-4">
              <p className="text-xs text-[#8A9B90]">Newly Calculated SHA-256</p>
              <p
                className={`mt-1.5 break-all font-mono text-xs ${
                  result.result === 'MATCH' ? 'text-[#22E574]' : 'text-[#F43F5E]'
                }`}
              >
                {result.computed_sha256}
              </p>
            </div>
          </div>

          {result.metadata_diff && result.metadata_diff.length > 0 && (
            <div className="mt-6">
              <h4 className="text-sm font-semibold text-[#F4FAF6]">
                Metadata Comparison (Original vs. Submitted Copy)
              </h4>
              <div className="mt-3 overflow-x-auto rounded-md border border-[#1E2821]">
                <table className="w-full min-w-[600px] text-left text-xs">
                  <thead className="border-b border-[#1E2821] bg-[#141B17] text-[#8A9B90]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Property</th>
                      <th className="px-4 py-2.5 font-medium">Registered Original</th>
                      <th className="px-4 py-2.5 font-medium">Submitted Copy</th>
                      <th className="px-4 py-2.5 font-medium">Comparison</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E2821]">
                    {result.metadata_diff.map((row, idx) => (
                      <tr key={`${row.label}-${idx}`} className="bg-[#0B0F0C]">
                        <td className="px-4 py-2.5 font-medium text-[#E6EDE8]">{row.label}</td>
                        <td className="px-4 py-2.5 font-mono text-[#C7D6CC]">{row.originalValue}</td>
                        <td className="px-4 py-2.5 font-mono text-[#C7D6CC]">{row.submittedValue}</td>
                        <td className="px-4 py-2.5">
                          <span
                            className={
                              row.status === 'identical'
                                ? 'text-[#22E574]'
                                : row.status === 'modified'
                                  ? 'text-[#F43F5E]'
                                  : 'text-[#F59E0B]'
                            }
                          >
                            {row.status === 'identical'
                              ? 'Identical'
                              : row.status === 'modified'
                                ? 'Modified'
                                : row.status === 'missing_in_copy'
                                  ? 'Missing in Copy'
                                  : 'Added in Copy'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
