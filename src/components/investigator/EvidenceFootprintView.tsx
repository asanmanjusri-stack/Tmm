import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Download,
  FileCheck2,
  GitBranch,
  Image as ImageIcon,
  Loader2,
  ScanSearch,
  Share2,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { apiRequest, ApiError, downloadAuthenticatedFile, fetchAuthenticatedBlob } from '../../lib/api';
import { formatActionLabel, formatBytes, formatDateTime, truncateHash } from '../../lib/format';
import { StatusLabel } from '../StatusLabel';
import type {
  ChainIntegrityResult,
  CustodyEvent,
  ElaAnalysisRecord,
  EvidenceFootprint,
  VerificationAttemptRecord,
} from '../../types';

interface AdminGrantRow {
  id: string;
  reason: string;
  granted_at: string;
  expires_at: string;
  revoked_at: string | null;
  admin_name: string;
  admin_email: string;
}

interface ShareRow {
  id: string;
  permission: string;
  granted_at: string;
  full_name: string;
  email: string;
}

interface FootprintPayload {
  footprint: EvidenceFootprint;
  verifications: VerificationAttemptRecord[];
  custodyEvents: CustodyEvent[];
  elaAnalyses: ElaAnalysisRecord[];
  shares: ShareRow[];
  adminGrants: AdminGrantRow[];
  chainIntegrity: ChainIntegrityResult;
}

type DetailTab = 'footprint' | 'metadata' | 'ela' | 'custody' | 'verifications';

interface EvidenceFootprintViewProps {
  evidenceId: string;
  initialTab?: DetailTab;
  onBack: () => void;
  onGoVerify: (evidenceId: string) => void;
}

export function EvidenceFootprintView({
  evidenceId,
  initialTab = 'footprint',
  onBack,
  onGoVerify,
}: EvidenceFootprintViewProps) {
  const [data, setData] = useState<FootprintPayload | null>(null);
  const [tab, setTab] = useState<DetailTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);

  // ELA state
  const [elaQuality, setElaQuality] = useState(90);
  const [elaScale, setElaScale] = useState(15);
  const [runningEla, setRunningEla] = useState(false);
  const [originalPreviewUrl, setOriginalPreviewUrl] = useState<string | null>(null);
  const [elaPreviewUrl, setElaPreviewUrl] = useState<string | null>(null);
  const [activeElaId, setActiveElaId] = useState<string | null>(null);

  // Share & Admin Grant state
  const [shareEmail, setShareEmail] = useState('');
  const [sharePermission, setSharePermission] = useState<'view' | 'verify'>('view');
  const [grantEmail, setGrantEmail] = useState('');
  const [grantReason, setGrantReason] = useState('');
  const [grantHours, setGrantHours] = useState(24);
  const [actionBusy, setActionBusy] = useState(false);

  const loadFootprint = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const payload = await apiRequest<FootprintPayload>(
        `/api/evidence/${encodeURIComponent(evidenceId)}`,
      );
      setData(payload);
      if (payload.elaAnalyses.length > 0 && !activeElaId) {
        setActiveElaId(payload.elaAnalyses[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load Evidence Footprint.');
    } finally {
      setLoading(false);
    }
  }, [evidenceId, activeElaId]);

  useEffect(() => {
    void loadFootprint();
  }, [loadFootprint]);

  // Load authenticated image previews when ELA tab is open
  useEffect(() => {
    if (tab !== 'ela' || !data?.footprint.ela_supported) return;
    let cancelled = false;
    const urlsToRevoke: string[] = [];

    (async () => {
      try {
        const origBlob = await fetchAuthenticatedBlob(
          `/api/evidence/${encodeURIComponent(data.footprint.evidence_id)}/preview`,
        );
        if (!cancelled) {
          const url = URL.createObjectURL(origBlob);
          urlsToRevoke.push(url);
          setOriginalPreviewUrl(url);
        }
      } catch {
        // leave empty
      }

      if (activeElaId) {
        try {
          const elaBlob = await fetchAuthenticatedBlob(
            `/api/evidence/${encodeURIComponent(data.footprint.evidence_id)}/ela/${encodeURIComponent(activeElaId)}/image`,
          );
          if (!cancelled) {
            const url = URL.createObjectURL(elaBlob);
            urlsToRevoke.push(url);
            setElaPreviewUrl(url);
          }
        } catch {
          // leave empty
        }
      }
    })();

    return () => {
      cancelled = true;
      for (const u of urlsToRevoke) URL.revokeObjectURL(u);
    };
  }, [tab, data?.footprint.evidence_id, data?.footprint.ela_supported, activeElaId]);

  const handleRunEla = async () => {
    if (!data) return;
    setRunningEla(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiRequest<{ analysis: ElaAnalysisRecord }>(
        `/api/evidence/${encodeURIComponent(data.footprint.evidence_id)}/ela`,
        {
          method: 'POST',
          body: JSON.stringify({ quality: elaQuality, scaleFactor: elaScale }),
        },
      );
      setActiveElaId(res.analysis.id);
      setFeedback('Error Level Analysis completed and appended to the Chain of Custody.');
      await loadFootprint();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'ELA analysis failed.');
    } finally {
      setRunningEla(false);
    }
  };

  const handleDownloadOriginal = async () => {
    if (!data) return;
    setActionBusy(true);
    try {
      await downloadAuthenticatedFile(
        `/api/evidence/${encodeURIComponent(data.footprint.evidence_id)}/download`,
        data.footprint.original_filename,
      );
      await loadFootprint();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Download failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleShare = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setActionBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/evidence/${encodeURIComponent(data.footprint.evidence_id)}/share`, {
        method: 'POST',
        body: JSON.stringify({ email: shareEmail, permission: sharePermission }),
      });
      setShareEmail('');
      setFeedback('Evidence shared successfully and logged to Chain of Custody.');
      await loadFootprint();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sharing failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleAdminGrant = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setActionBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(
        `/api/evidence/${encodeURIComponent(data.footprint.evidence_id)}/grant-admin`,
        {
          method: 'POST',
          body: JSON.stringify({
            adminEmail: grantEmail,
            reason: grantReason,
            durationHours: grantHours,
          }),
        },
      );
      setGrantEmail('');
      setGrantReason('');
      setFeedback('Time-bound administrator access grant issued and audited.');
      await loadFootprint();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not grant admin access.');
    } finally {
      setActionBusy(false);
    }
  };

  const copyHash = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 1800);
    } catch {
      // ignore
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-[#1E2821] bg-[#0F1411] p-16 text-sm text-[#8A9B90]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#22E574]" />
        Loading Digital Evidence Footprint…
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-lg border border-[#F43F5E]/40 bg-[#0F1411] p-8">
        <p className="text-sm text-[#FDA4AF]">{error || 'Evidence record unavailable.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 inline-flex items-center gap-2 text-sm text-[#22E574] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Evidence Registry
        </button>
      </div>
    );
  }

  const fp = data.footprint;
  const activeEla = data.elaAnalyses.find((a) => a.id === activeElaId) || data.elaAnalyses[0];

  const tabs: Array<{ id: DetailTab; label: string; icon: typeof ShieldCheck }> = [
    { id: 'footprint', label: 'Footprint & Access', icon: ShieldCheck },
    { id: 'metadata', label: 'Metadata Analysis', icon: ScanSearch },
    { id: 'ela', label: 'Error Level Analysis', icon: ImageIcon },
    { id: 'custody', label: 'Chain of Custody', icon: GitBranch },
    { id: 'verifications', label: 'Verifications & PDFs', icon: FileCheck2 },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="mb-2 inline-flex items-center gap-1.5 text-xs text-[#8A9B90] hover:text-[#F4FAF6]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Evidence Registry
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-xl font-bold tracking-tight text-[#F4FAF6]">{fp.title}</h2>
            <StatusLabel status={fp.latest_status} />
          </div>
          <p className="mt-1 font-mono text-xs text-[#8A9B90]">
            {fp.evidence_id} · {fp.format_label} · {formatBytes(fp.file_size_bytes)}
            {fp.case_reference ? ` · Case: ${fp.case_reference}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleDownloadOriginal}
            disabled={actionBusy}
            className="inline-flex items-center gap-2 rounded-md border border-[#2B3A30] bg-[#0F1411] px-4 py-2 text-xs font-medium text-[#E6EDE8] hover:bg-[#141B17] disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Download Original
          </button>
          {fp.permission !== 'view' && (
            <button
              type="button"
              onClick={() => onGoVerify(fp.evidence_id)}
              className="inline-flex items-center gap-2 rounded-md bg-[#22E574] px-4 py-2 text-xs font-semibold text-[#050A07] hover:bg-[#1BD167] whitespace-nowrap"
            >
              Verify Copy
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-[#F43F5E]/40 bg-[#F43F5E]/10 px-4 py-3 text-sm text-[#FDA4AF]">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-md border border-[#22E574]/40 bg-[#22E574]/10 px-4 py-3 text-sm text-[#86EFAC]">
          {feedback}
        </div>
      )}

      {/* Segmented Tabs */}
      <div className="flex flex-wrap gap-1 rounded-lg border border-[#1E2821] bg-[#0B0F0C] p-1">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#141B17] text-[#22E574]'
                  : 'text-[#8A9B90] hover:text-[#E6EDE8]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Footprint & Access Tab */}
      {tab === 'footprint' && (
        <div className="space-y-6">
          <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-6">
            <h3 className="text-sm font-semibold text-[#F4FAF6]">
              Digital Fingerprint ({fp.algorithm})
            </h3>
            <p className="mt-1 text-xs text-[#8A9B90]">
              Protected reference hash calculated from raw unmodified bytes at registration. Blocked
              from updates or deletion by database-level triggers.
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#1E2821] bg-[#080B09] p-3.5">
              <code className="break-all font-mono text-xs text-[#22E574]">{fp.sha256_hash}</code>
              <button
                type="button"
                onClick={() => copyHash(fp.sha256_hash)}
                className="inline-flex items-center gap-1.5 text-xs text-[#C7D6CC] hover:text-[#22E574] whitespace-nowrap"
              >
                <Copy className="h-3.5 w-3.5" />
                {copiedHash ? 'Copied' : 'Copy Hash'}
              </button>
            </div>

            <div className="mt-6 grid gap-5 border-t border-[#1E2821] pt-5 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <p className="text-xs text-[#8A9B90]">Original Filename</p>
                <p className="mt-1 break-all text-sm text-[#E6EDE8]">{fp.original_filename}</p>
              </div>
              <div>
                <p className="text-xs text-[#8A9B90]">Category / MIME Signature</p>
                <p className="mt-1 text-sm text-[#E6EDE8]">
                  {fp.category.toUpperCase()} · {fp.detected_mime}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#8A9B90]">Exact Byte Length</p>
                <p className="mt-1 font-mono text-sm text-[#E6EDE8] tabular-nums">
                  {fp.file_size_bytes.toLocaleString('en-US')} bytes
                </p>
              </div>
              <div>
                <p className="text-xs text-[#8A9B90]">Registered By</p>
                <p className="mt-1 text-sm text-[#E6EDE8]">{fp.owner_name}</p>
                <p className="text-xs text-[#8A9B90]">{fp.owner_email}</p>
              </div>
              <div>
                <p className="text-xs text-[#8A9B90]">Registration Timestamp</p>
                <p className="mt-1 font-mono text-xs text-[#E6EDE8]">
                  {formatDateTime(fp.registered_at)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#8A9B90]">Private Vault Reference</p>
                <p className="mt-1 break-all font-mono text-xs text-[#8A9B90]">
                  {fp.storage_reference}
                </p>
              </div>
            </div>

            {fp.description && (
              <div className="mt-5 border-t border-[#1E2821] pt-4">
                <p className="text-xs text-[#8A9B90]">Acquisition Notes</p>
                <p className="mt-1 text-sm leading-relaxed text-[#C7D6CC]">{fp.description}</p>
              </div>
            )}
          </div>

          {fp.is_owner && (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-6">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F4FAF6]">
                  <Share2 className="h-4 w-4 text-[#22E574]" />
                  Share With Fellow Investigator
                </h3>
                <form onSubmit={handleShare} className="mt-4 space-y-3">
                  <input
                    type="email"
                    required
                    value={shareEmail}
                    onChange={(e) => setShareEmail(e.target.value)}
                    placeholder="colleague@forensics.org"
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6] focus:border-[#22E574] focus:outline-none"
                  />
                  <div className="flex items-center gap-3">
                    <select
                      value={sharePermission}
                      onChange={(e) => setSharePermission(e.target.value as 'view' | 'verify')}
                      className="rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6] focus:border-[#22E574] focus:outline-none"
                    >
                      <option value="view">View Only</option>
                      <option value="verify">View &amp; Verify</option>
                    </select>
                    <button
                      type="submit"
                      disabled={actionBusy}
                      className="rounded-md border border-[#2B3A30] bg-[#141B17] px-4 py-2 text-xs font-medium text-[#E6EDE8] hover:border-[#22E574]/50 hover:text-[#22E574]"
                    >
                      Grant Access
                    </button>
                  </div>
                </form>
                {data.shares.length > 0 && (
                  <ul className="mt-4 divide-y divide-[#1E2821] border-t border-[#1E2821] text-xs">
                    {data.shares.map((s) => (
                      <li key={s.id} className="flex items-center justify-between py-2">
                        <span className="text-[#E6EDE8]">
                          {s.full_name} <span className="text-[#8A9B90]">({s.email})</span>
                        </span>
                        <span className="font-mono text-[#22E574]">{s.permission}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-6">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F4FAF6]">
                  <UserCheck className="h-4 w-4 text-[#22E574]" />
                  Authorize Administrator Content Access
                </h3>
                <p className="mt-1 text-xs text-[#8A9B90]">
                  Administrators cannot download your private evidence unless you explicitly grant
                  temporary, audited access below.
                </p>
                <form onSubmit={handleAdminGrant} className="mt-4 space-y-3">
                  <input
                    type="email"
                    required
                    value={grantEmail}
                    onChange={(e) => setGrantEmail(e.target.value)}
                    placeholder="admin@tmm-security.org"
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6] focus:border-[#22E574] focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    minLength={5}
                    value={grantReason}
                    onChange={(e) => setGrantReason(e.target.value)}
                    placeholder="Reason for temporary review (min 5 chars)"
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6] focus:border-[#22E574] focus:outline-none"
                  />
                  <div className="flex items-center gap-3">
                    <select
                      value={grantHours}
                      onChange={(e) => setGrantHours(Number(e.target.value))}
                      className="rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6] focus:border-[#22E574] focus:outline-none"
                    >
                      <option value={1}>1 hour</option>
                      <option value={24}>24 hours</option>
                      <option value={72}>72 hours</option>
                    </select>
                    <button
                      type="submit"
                      disabled={actionBusy}
                      className="rounded-md border border-[#2B3A30] bg-[#141B17] px-4 py-2 text-xs font-medium text-[#E6EDE8] hover:border-[#22E574]/50 hover:text-[#22E574]"
                    >
                      Authorize Grant
                    </button>
                  </div>
                </form>
                {data.adminGrants.length > 0 && (
                  <ul className="mt-4 divide-y divide-[#1E2821] border-t border-[#1E2821] text-xs">
                    {data.adminGrants.map((g) => (
                      <li key={g.id} className="py-2">
                        <div className="flex items-center justify-between text-[#E6EDE8]">
                          <span>{g.admin_email}</span>
                          <span className="font-mono text-[#8A9B90]">
                            Exp: {formatDateTime(g.expires_at)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[#8A9B90]">{g.reason}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Metadata Analysis Tab */}
      {tab === 'metadata' && (
        <div className="space-y-5">
          <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-[#F4FAF6]">
                Extracted File Metadata
              </h3>
              <span className="font-mono text-xs text-[#8A9B90]">
                Status: {fp.metadata.status.toUpperCase()} · Extracted {formatDateTime(fp.metadata.extractedAt)}
              </span>
            </div>
            <p className="mt-1 text-xs text-[#8A9B90]">
              Metadata alone is not conclusive proof of authenticity or tampering, as legitimate
              devices and platforms often strip or rewrite embedded fields.
            </p>

            <div className="mt-5 overflow-x-auto rounded-md border border-[#1E2821]">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead className="border-b border-[#1E2821] bg-[#141B17] text-[#8A9B90]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Group</th>
                    <th className="px-4 py-2.5 font-medium">Property</th>
                    <th className="px-4 py-2.5 font-medium">Extracted Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2821]">
                  {fp.metadata.fields.map((field, idx) => (
                    <tr key={`${field.key}-${idx}`} className="bg-[#0B0F0C]">
                      <td className="px-4 py-2.5 font-mono text-[#8A9B90] capitalize">
                        {field.group}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-[#E6EDE8]">{field.label}</td>
                      <td className="px-4 py-2.5 break-all font-mono text-[#C7D6CC]">
                        {field.value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {fp.metadata.missingFields.length > 0 && (
            <div className="rounded-lg border border-[#F59E0B]/30 bg-[#0F1411] p-5">
              <h4 className="text-sm font-semibold text-[#FCD34D]">Missing Metadata Indicators</h4>
              <ul className="mt-2.5 space-y-1.5 text-xs text-[#C7D6CC]">
                {fp.metadata.missingFields.map((m, i) => (
                  <li key={i}>· {m}</li>
                ))}
              </ul>
            </div>
          )}

          {fp.metadata.unsupportedNotes.length > 0 && (
            <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
              <h4 className="text-sm font-semibold text-[#E6EDE8]">Parser Scope &amp; Limitations</h4>
              <ul className="mt-2.5 space-y-1.5 text-xs text-[#8A9B90]">
                {fp.metadata.unsupportedNotes.map((n, i) => (
                  <li key={i}>· {n}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Error Level Analysis Tab */}
      {tab === 'ela' && (
        <div className="space-y-5">
          {!fp.ela_supported ? (
            <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-8 text-center">
              <ImageIcon className="mx-auto h-8 w-8 text-[#8A9B90]" />
              <h3 className="mt-3 text-base font-semibold text-[#F4FAF6]">
                Error Level Analysis Unavailable for This Format
              </h3>
              <p className="mx-auto mt-2 max-w-lg text-sm text-[#8A9B90]">
                ELA operates on raster image compression residuals (JPEG, PNG, WebP, TIFF, BMP).
                This exhibit is a {fp.format_label} ({fp.detected_mime}) and cannot be processed by
                ELA.
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-6">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div className="flex flex-wrap items-end gap-4">
                    <div>
                      <label className="mb-1 block text-xs text-[#8A9B90]">
                        JPEG Recompression Quality ({elaQuality})
                      </label>
                      <input
                        type="range"
                        min={50}
                        max={98}
                        value={elaQuality}
                        onChange={(e) => setElaQuality(Number(e.target.value))}
                        className="w-44 accent-[#22E574]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[#8A9B90]">
                        Error Scale Factor ({elaScale}×)
                      </label>
                      <input
                        type="range"
                        min={5}
                        max={40}
                        value={elaScale}
                        onChange={(e) => setElaScale(Number(e.target.value))}
                        className="w-44 accent-[#22E574]"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      disabled={runningEla}
                      onClick={handleRunEla}
                      className="inline-flex items-center gap-2 rounded-md bg-[#22E574] px-4 py-2 text-xs font-semibold text-[#050A07] hover:bg-[#1BD167] disabled:opacity-60 whitespace-nowrap"
                    >
                      {runningEla ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ImageIcon className="h-3.5 w-3.5" />
                      )}
                      {runningEla ? 'Computing Residuals…' : 'Run Error Level Analysis'}
                    </button>
                    {activeEla && (
                      <button
                        type="button"
                        onClick={() =>
                          downloadAuthenticatedFile(
                            `/api/evidence/${encodeURIComponent(fp.evidence_id)}/ela/${encodeURIComponent(activeEla.id)}/image?download=1`,
                            `${fp.evidence_id}_ELA.png`,
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#2B3A30] px-3.5 py-2 text-xs font-medium text-[#E6EDE8] hover:bg-[#141B17] whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download PNG
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-5 rounded-md border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-3.5 text-xs leading-relaxed text-[#FCD34D]">
                  ELA is an investigative aid only—it does not conclusively detect manipulation.
                  Sharp edges, text overlays, and prior recompression cycles naturally elevate
                  residual brightness. Qualified human interpretation is required.
                </div>

                <div className="mt-6 grid gap-5 lg:grid-cols-2">
                  <div>
                    <p className="mb-2 text-xs font-medium text-[#8A9B90]">
                      Registered Original Image (Unmodified)
                    </p>
                    <div className="flex min-h-[260px] items-center justify-center overflow-hidden rounded-lg border border-[#1E2821] bg-[#080B09]">
                      {originalPreviewUrl ? (
                        <img
                          src={originalPreviewUrl}
                          alt="Original registered evidence"
                          className="max-h-[420px] w-full object-contain"
                        />
                      ) : (
                        <span className="text-xs text-[#8A9B90]">Loading preview…</span>
                      )}
                    </div>
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-medium text-[#8A9B90]">
                      ELA Residual Map{' '}
                      {activeEla ? `(Q=${activeEla.quality}, Scale=${activeEla.scale_factor}×)` : ''}
                    </p>
                    <div className="flex min-h-[260px] items-center justify-center overflow-hidden rounded-lg border border-[#1E2821] bg-[#080B09]">
                      {elaPreviewUrl ? (
                        <img
                          src={elaPreviewUrl}
                          alt="Error Level Analysis residual output"
                          className="max-h-[420px] w-full object-contain"
                        />
                      ) : (
                        <span className="px-6 text-center text-xs text-[#8A9B90]">
                          Click &ldquo;Run Error Level Analysis&rdquo; to compute real pixel
                          recompression residuals.
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {activeEla && (
                  <div className="mt-5 grid gap-4 border-t border-[#1E2821] pt-4 sm:grid-cols-4">
                    <div>
                      <p className="text-xs text-[#8A9B90]">Mean Residual Error</p>
                      <p className="mt-1 font-mono text-sm text-[#E6EDE8] tabular-nums">
                        {activeEla.mean_error}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#8A9B90]">Peak Residual Error</p>
                      <p className="mt-1 font-mono text-sm text-[#E6EDE8] tabular-nums">
                        {activeEla.max_error}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#8A9B90]">Parameters</p>
                      <p className="mt-1 font-mono text-sm text-[#E6EDE8] tabular-nums">
                        Q{activeEla.quality} / {activeEla.scale_factor}×
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#8A9B90]">Run Timestamp</p>
                      <p className="mt-1 font-mono text-xs text-[#E6EDE8]">
                        {formatDateTime(activeEla.created_at)}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Chain of Custody Tab */}
      {tab === 'custody' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
            <div className="flex items-start gap-3">
              {data.chainIntegrity.intact ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 text-[#22E574]" />
              ) : (
                <AlertTriangle className="mt-0.5 h-5 w-5 text-[#F43F5E]" />
              )}
              <div>
                <h3 className="text-sm font-semibold text-[#F4FAF6]">
                  Hash-Chain Integrity:{' '}
                  <span
                    className={data.chainIntegrity.intact ? 'text-[#22E574]' : 'text-[#F43F5E]'}
                  >
                    {data.chainIntegrity.intact ? 'Verified Intact' : 'Inconsistency Detected'}
                  </span>
                </h3>
                <p className="mt-0.5 text-xs text-[#8A9B90]">
                  Database logs are append-only with SHA-256 link chaining (tamper-evident). For
                  externally verified immutability, anchor digests to an independent timestamping
                  authority.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={loadFootprint}
              className="rounded-md border border-[#2B3A30] px-3.5 py-2 text-xs font-medium text-[#E6EDE8] hover:bg-[#141B17] whitespace-nowrap"
            >
              Re-Verify Chain
            </button>
          </div>

          <div className="space-y-3">
            {data.custodyEvents.map((ev) => (
              <div
                key={ev.event_id}
                className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-xs font-semibold text-[#22E574]">
                      #{ev.sequence_number}
                    </span>
                    <span className="text-sm font-semibold text-[#F4FAF6]">
                      {formatActionLabel(ev.action)}
                    </span>
                    <span className="font-mono text-xs text-[#8A9B90]">{ev.event_id}</span>
                  </div>
                  <span className="font-mono text-xs text-[#8A9B90]">
                    {formatDateTime(ev.occurred_at)}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-[#C7D6CC]">
                  {ev.actor_name} ({ev.actor_email}) · Role: {ev.actor_role}
                </p>
                <div className="mt-3 grid gap-2 border-t border-[#1E2821] pt-3 text-[11px] font-mono text-[#8A9B90] sm:grid-cols-2">
                  <div>Prev Hash: {truncateHash(ev.prev_event_hash, 14, 12)}</div>
                  <div>Event Hash: {truncateHash(ev.event_hash, 14, 12)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Verifications & PDFs Tab */}
      {tab === 'verifications' && (
        <div className="rounded-lg border border-[#1E2821] bg-[#0F1411]">
          {data.verifications.length === 0 ? (
            <div className="p-10 text-center">
              <FileCheck2 className="mx-auto h-7 w-7 text-[#8A9B90]" />
              <p className="mt-2 text-sm text-[#E6EDE8]">No verification attempts yet</p>
              <p className="mt-1 text-xs text-[#8A9B90]">
                Submit a questioned copy to verify against this reference fingerprint and generate a
                PDF report.
              </p>
              {fp.permission !== 'view' && (
                <button
                  type="button"
                  onClick={() => onGoVerify(fp.evidence_id)}
                  className="mt-4 rounded-md bg-[#22E574] px-4 py-2 text-xs font-semibold text-[#050A07] hover:bg-[#1BD167]"
                >
                  Verify First Copy
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead className="border-b border-[#1E2821] bg-[#141B17] text-[#8A9B90]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Verification ID</th>
                    <th className="px-4 py-3 font-medium">Submitted File</th>
                    <th className="px-4 py-3 font-medium">Computed SHA-256</th>
                    <th className="px-4 py-3 font-medium">Result</th>
                    <th className="px-4 py-3 font-medium">Timestamp</th>
                    <th className="px-4 py-3 text-right font-medium">Report</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2821]">
                  {data.verifications.map((v) => (
                    <tr key={v.id} className="hover:bg-[#141B17]/60">
                      <td className="px-4 py-3 font-mono text-[#E6EDE8]">{v.verification_id}</td>
                      <td className="px-4 py-3 text-[#C7D6CC]">{v.submitted_filename}</td>
                      <td className="px-4 py-3 font-mono text-[#8A9B90]">
                        {truncateHash(v.computed_sha256, 10, 8)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusLabel status={v.result} />
                      </td>
                      <td className="px-4 py-3 font-mono text-[#8A9B90]">
                        {formatDateTime(v.verified_at)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {v.report_id ? (
                          <button
                            type="button"
                            onClick={() =>
                              downloadAuthenticatedFile(
                                `/api/reports/${v.report_id}/download`,
                                `${v.report_id}.pdf`,
                              )
                            }
                            className="inline-flex items-center gap-1 text-[#22E574] hover:underline whitespace-nowrap"
                          >
                            <Download className="h-3.5 w-3.5" />
                            PDF
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
