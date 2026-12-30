import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  FileCheck2,
  FileUp,
  FolderSearch,
  GitBranch,
  History,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Search,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { apiRequest, ApiError, downloadAuthenticatedFile, setAuthToken } from '../../lib/api';
import { formatActionLabel, formatBytes, formatDateShort, formatDateTime, truncateHash } from '../../lib/format';
import { BrandLogo } from '../BrandLogo';
import { StatusLabel } from '../StatusLabel';
import { RegisterEvidenceView } from './RegisterEvidenceView';
import { VerifyEvidenceView } from './VerifyEvidenceView';
import { EvidenceFootprintView } from './EvidenceFootprintView';
import type {
  ChainIntegrityResult,
  CustodyEvent,
  EvidenceListItem,
  PdfReportRecord,
  UserProfile,
  VerificationAttemptRecord,
} from '../../types';

type InvSection =
  | 'overview'
  | 'register'
  | 'registry'
  | 'verify'
  | 'custody'
  | 'history'
  | 'reports'
  | 'profile'
  | 'footprint';

interface DashboardStats {
  counts: {
    totalEvidence: number;
    matches: number;
    mismatches: number;
    totalVerifications: number;
    reportsGenerated: number;
  };
  categoryBreakdown: Array<{ category: string; count: number }>;
  recentEvidence: Array<{
    evidence_id: string;
    title: string;
    original_filename: string;
    category: string;
    format_label: string;
    file_size_bytes: number;
    latest_status: string;
    registered_at: string;
    sha256_hash: string;
  }>;
  recentActivity: Array<{
    event_id: string;
    evidence_id: string;
    action: string;
    actor_name: string;
    actor_role: string;
    occurred_at: string;
    sequence_number: number;
  }>;
  chainIntegrity: {
    intact: boolean;
    checkedAt: string;
  };
}

interface InvestigatorDashboardProps {
  user: UserProfile;
  maxFileSizeMb: number;
  onUserUpdated: (user: UserProfile) => void;
  onLogout: () => void;
}

export function InvestigatorDashboard({
  user,
  maxFileSizeMb,
  onUserUpdated,
  onLogout,
}: InvestigatorDashboardProps) {
  const [section, setSection] = useState<InvSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeEvidenceId, setActiveEvidenceId] = useState<string>('');
  const [footprintInitialTab, setFootprintInitialTab] = useState<
    'footprint' | 'metadata' | 'ela' | 'custody' | 'verifications'
  >('footprint');
  const [verifyPresetId, setVerifyPresetId] = useState<string>('');

  // Data states
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [evidenceList, setEvidenceList] = useState<EvidenceListItem[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 12, total: 0, totalPages: 1 });
  const [verifications, setVerifications] = useState<VerificationAttemptRecord[]>([]);
  const [reports, setReports] = useState<PdfReportRecord[]>([]);
  const [custodyData, setCustodyData] = useState<{
    events: CustodyEvent[];
    chainIntegrity: ChainIntegrityResult;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Search & filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [page, setPage] = useState(1);

  // Profile form
  const [fullName, setFullName] = useState(user.full_name);
  const [organization, setOrganization] = useState(user.organization || '');
  const [badgeId, setBadgeId] = useState(user.badge_id || '');
  const [profileActivity, setProfileActivity] = useState({
    ownedEvidence: 0,
    verificationsPerformed: 0,
    reportsGenerated: 0,
  });
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);

  const loadStats = useCallback(async () => {
    try {
      const data = await apiRequest<DashboardStats>('/api/dashboard/stats');
      setStats(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load dashboard analytics.');
    }
  }, []);

  const loadEvidence = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (categoryFilter) params.set('category', categoryFilter);
      if (statusFilter) params.set('status', statusFilter);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      params.set('sort', sortOrder);
      params.set('page', String(page));
      params.set('limit', '12');

      const data = await apiRequest<{
        items: EvidenceListItem[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }>(`/api/evidence?${params.toString()}`);
      setEvidenceList(data.items);
      setPagination(data.pagination);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load evidence records.');
    } finally {
      setLoading(false);
    }
  }, [searchQuery, categoryFilter, statusFilter, dateFrom, dateTo, sortOrder, page]);

  const loadVerifications = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ items: VerificationAttemptRecord[] }>('/api/verifications');
      setVerifications(data.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load verification history.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ items: PdfReportRecord[] }>('/api/reports');
      setReports(data.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load PDF reports.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCustody = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{
        events: CustodyEvent[];
        chainIntegrity: ChainIntegrityResult;
      }>('/api/custody');
      setCustodyData(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load chain of custody.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadProfileActivity = useCallback(async () => {
    try {
      const data = await apiRequest<{
        ownedEvidence: number;
        verificationsPerformed: number;
        reportsGenerated: number;
      }>('/api/profile/activity');
      setProfileActivity(data);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadStats();
    void loadEvidence();
  }, [loadStats, loadEvidence]);

  useEffect(() => {
    if (section === 'history') void loadVerifications();
    if (section === 'reports') void loadReports();
    if (section === 'custody') void loadCustody();
    if (section === 'profile') void loadProfileActivity();
  }, [section, loadVerifications, loadReports, loadCustody, loadProfileActivity]);

  const openFootprint = (
    evidenceId: string,
    tab: 'footprint' | 'metadata' | 'ela' | 'custody' | 'verifications' = 'footprint',
  ) => {
    setActiveEvidenceId(evidenceId);
    setFootprintInitialTab(tab);
    setSection('footprint');
    setMobileMenuOpen(false);
  };

  const openVerify = (evidenceId = '') => {
    setVerifyPresetId(evidenceId);
    setSection('verify');
    setMobileMenuOpen(false);
  };

  const clearFilters = () => {
    setSearchQuery('');
    setCategoryFilter('');
    setStatusFilter('');
    setDateFrom('');
    setDateTo('');
    setSortOrder('newest');
    setPage(1);
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setProfileErr(null);
    setProfileBusy(true);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName, organization, badgeId }),
      });
      onUserUpdated(res.user);
      setProfileMsg('Profile details updated.');
    } catch (err) {
      setProfileErr(err instanceof ApiError ? err.message : 'Profile update failed.');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setProfileErr(null);
    if (newPassword !== confirmNewPassword) {
      setProfileErr('New passwords do not match.');
      return;
    }
    setProfileBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; token: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setAuthToken(res.token);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setProfileMsg('Password changed and previous sessions revoked.');
    } catch (err) {
      setProfileErr(err instanceof ApiError ? err.message : 'Password change failed.');
    } finally {
      setProfileBusy(false);
    }
  };

  const navItems: Array<{ id: InvSection; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'register', label: 'Register Evidence', icon: FileUp },
    { id: 'registry', label: 'Evidence Registry', icon: FolderSearch },
    { id: 'verify', label: 'Verify Evidence', icon: ShieldCheck },
    { id: 'custody', label: 'Chain of Custody', icon: GitBranch },
    { id: 'history', label: 'Verification History', icon: History },
    { id: 'reports', label: 'PDF Reports', icon: FileCheck2 },
    { id: 'profile', label: 'Profile & Settings', icon: User },
  ];

  const categoryMap = new Map(stats?.categoryBreakdown.map((c) => [c.category, c.count]) || []);
  const maxCategoryCount = Math.max(1, ...(stats?.categoryBreakdown.map((c) => c.count) || [1]));

  return (
    <div className="flex min-h-screen bg-[#080B09] text-[#E6EDE8]">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-[#1E2821] bg-[#0B0F0C] transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[#1E2821] px-5">
          <div className="flex items-center gap-2.5">
            <BrandLogo size="sm" />
            <span className="font-display text-sm font-bold tracking-tight text-[#F4FAF6] whitespace-nowrap">
              EVIDENCE GUARD
            </span>
          </div>
          <button
            type="button"
            className="text-[#8A9B90] lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              section === item.id || (section === 'footprint' && item.id === 'registry');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setError(null);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#141B17] text-[#22E574]'
                    : 'text-[#8A9B90] hover:bg-[#111713] hover:text-[#E6EDE8]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#1E2821] p-4">
          <div className="mb-3">
            <p className="truncate text-sm font-medium text-[#F4FAF6]">{user.full_name}</p>
            <p className="truncate text-xs text-[#8A9B90]">{user.email}</p>
            <p className="mt-1 font-mono text-[11px] text-[#22E574]">Investigator</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-[#2B3A30] px-3 py-2 text-xs font-medium text-[#C7D6CC] transition-colors hover:border-[#F43F5E]/50 hover:text-[#FDA4AF]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#1E2821] bg-[#080B09]/95 px-5 backdrop-blur-md lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              className="text-[#8A9B90] lg:hidden"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <p className="truncate text-sm font-medium text-[#C7D6CC]">
              Investigator Workspace /{' '}
              <span className="text-[#F4FAF6]">
                {section === 'footprint'
                  ? activeEvidenceId
                  : navItems.find((n) => n.id === section)?.label}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setSection('register')}
              className="rounded-md bg-[#22E574] px-3.5 py-2 text-xs font-semibold text-[#050A07] hover:bg-[#1BD167] whitespace-nowrap shrink-0"
            >
              Register Evidence
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 p-5 lg:p-8">
          {error && section !== 'footprint' && (
            <div className="mb-5 rounded-md border border-[#F43F5E]/40 bg-[#F43F5E]/10 px-4 py-3 text-sm text-[#FDA4AF]">
              {error}
            </div>
          )}

          {/* OVERVIEW */}
          {section === 'overview' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-[#F4FAF6]">
                  Welcome back, {user.full_name}
                </h1>
                <p className="mt-1 text-sm text-[#8A9B90]">
                  Live metrics from your authorized evidence records and verification history.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                  <p className="text-xs text-[#8A9B90]">Registered Evidence</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-[#F4FAF6] tabular-nums">
                    {stats ? stats.counts.totalEvidence : '—'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                  <p className="text-xs text-[#8A9B90]">Successful Matches</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-[#22E574] tabular-nums">
                    {stats ? stats.counts.matches : '—'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                  <p className="text-xs text-[#8A9B90]">Detected Mismatches</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-[#F43F5E] tabular-nums">
                    {stats ? stats.counts.mismatches : '—'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                  <p className="text-xs text-[#8A9B90]">PDF Reports Generated</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-[#F4FAF6] tabular-nums">
                    {stats ? stats.counts.reportsGenerated : '—'}
                  </p>
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-12">
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-6 lg:col-span-8">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-[#F4FAF6]">Recent Evidence Records</h2>
                    <button
                      type="button"
                      onClick={() => setSection('registry')}
                      className="text-xs text-[#22E574] hover:underline"
                    >
                      View all
                    </button>
                  </div>

                  {!stats || stats.recentEvidence.length === 0 ? (
                    <div className="mt-6 rounded-md border border-dashed border-[#2B3A30] p-8 text-center">
                      <p className="text-sm text-[#E6EDE8]">No evidence registered yet</p>
                      <p className="mt-1 text-xs text-[#8A9B90]">
                        Register your first image, video, audio, or document exhibit to establish its
                        protected SHA-256 fingerprint.
                      </p>
                      <button
                        type="button"
                        onClick={() => setSection('register')}
                        className="mt-4 rounded-md bg-[#22E574] px-4 py-2 text-xs font-semibold text-[#050A07] hover:bg-[#1BD167]"
                      >
                        Register First Evidence
                      </button>
                    </div>
                  ) : (
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full min-w-[540px] text-left text-xs">
                        <thead className="border-b border-[#1E2821] text-[#8A9B90]">
                          <tr>
                            <th className="py-2.5 pr-4 font-medium">Evidence ID</th>
                            <th className="py-2.5 pr-4 font-medium">Title / Format</th>
                            <th className="py-2.5 pr-4 font-medium">Status</th>
                            <th className="py-2.5 text-right font-medium">Registered</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1E2821]">
                          {stats.recentEvidence.map((item) => (
                            <tr
                              key={item.evidence_id}
                              className="cursor-pointer hover:bg-[#141B17]"
                              onClick={() => openFootprint(item.evidence_id)}
                            >
                              <td className="py-3 pr-4 font-mono text-[#22E574]">
                                {item.evidence_id}
                              </td>
                              <td className="py-3 pr-4">
                                <p className="font-medium text-[#E6EDE8]">{item.title}</p>
                                <p className="text-[11px] text-[#8A9B90]">
                                  {item.format_label} · {formatBytes(item.file_size_bytes)}
                                </p>
                              </td>
                              <td className="py-3 pr-4">
                                <StatusLabel status={item.latest_status} />
                              </td>
                              <td className="py-3 text-right font-mono text-[#8A9B90]">
                                {formatDateShort(item.registered_at)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="space-y-5 lg:col-span-4">
                  <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                    <h2 className="text-sm font-semibold text-[#F4FAF6]">Evidence by Category</h2>
                    <div className="mt-4 space-y-3">
                      {(['image', 'video', 'audio', 'document'] as const).map((cat) => {
                        const count = categoryMap.get(cat) || 0;
                        const pct = stats?.counts.totalEvidence
                          ? Math.round((count / maxCategoryCount) * 100)
                          : 0;
                        return (
                          <div key={cat}>
                            <div className="flex justify-between text-xs">
                              <span className="capitalize text-[#C7D6CC]">{cat}</span>
                              <span className="font-mono text-[#E6EDE8] tabular-nums">{count}</span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-sm bg-[#141B17]">
                              <div
                                className="h-full bg-[#22E574]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                    <h2 className="text-sm font-semibold text-[#F4FAF6]">Recent Custody Activity</h2>
                    {!stats || stats.recentActivity.length === 0 ? (
                      <p className="mt-3 text-xs text-[#8A9B90]">No custody events logged yet.</p>
                    ) : (
                      <ul className="mt-3 divide-y divide-[#1E2821] text-xs">
                        {stats.recentActivity.slice(0, 5).map((ev) => (
                          <li key={ev.event_id} className="py-2.5">
                            <p className="font-medium text-[#E6EDE8]">
                              {formatActionLabel(ev.action)}
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-[#8A9B90]">
                              {ev.evidence_id} · {formatDateTime(ev.occurred_at)}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* REGISTER */}
          {section === 'register' && (
            <RegisterEvidenceView
              maxFileSizeMb={maxFileSizeMb}
              onRegistered={() => {
                void loadStats();
                void loadEvidence();
              }}
              onOpenFootprint={(id) => openFootprint(id)}
            />
          )}

          {/* REGISTRY / SEARCH */}
          {section === 'registry' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-[#F4FAF6]">
                  Evidence Registry &amp; Search
                </h2>
                <p className="mt-1 text-sm text-[#8A9B90]">
                  Query live database records by Evidence ID, filename, category, verification
                  status, or registration date.
                </p>
              </div>

              <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-4">
                <div className="grid gap-3 md:grid-cols-12">
                  <div className="relative md:col-span-4">
                    <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#8A9B90]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setPage(1);
                      }}
                      placeholder="Search Evidence ID, title, or filename…"
                      className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] py-2 pr-3 pl-9 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
                    />
                  </div>
                  <select
                    value={categoryFilter}
                    onChange={(e) => {
                      setCategoryFilter(e.target.value);
                      setPage(1);
                    }}
                    className="rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6] md:col-span-2"
                  >
                    <option value="">All Types</option>
                    <option value="image">Image</option>
                    <option value="video">Video</option>
                    <option value="audio">Audio</option>
                    <option value="document">Document</option>
                  </select>
                  <select
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value);
                      setPage(1);
                    }}
                    className="rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6] md:col-span-2"
                  >
                    <option value="">All Statuses</option>
                    <option value="unverified">Unverified</option>
                    <option value="MATCH">Match</option>
                    <option value="MISMATCH">Mismatch</option>
                  </select>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => {
                      setDateFrom(e.target.value);
                      setPage(1);
                    }}
                    aria-label="Registered from date"
                    className="rounded-md border border-[#2B3A30] bg-[#080B09] px-2.5 py-2 text-xs text-[#F4FAF6] md:col-span-2"
                  />
                  <select
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value as 'newest' | 'oldest')}
                    className="rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6] md:col-span-2"
                  >
                    <option value="newest">Newest First</option>
                    <option value="oldest">Oldest First</option>
                  </select>
                </div>
                <div className="mt-3 flex items-center justify-between text-xs text-[#8A9B90]">
                  <span className="tabular-nums">
                    Showing {evidenceList.length} of {pagination.total} records
                  </span>
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="text-[#22E574] hover:underline"
                  >
                    Clear filters
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-[#1E2821] bg-[#0F1411]">
                {loading ? (
                  <div className="flex items-center justify-center p-12 text-sm text-[#8A9B90]">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#22E574]" />
                    Querying registry…
                  </div>
                ) : evidenceList.length === 0 ? (
                  <div className="p-12 text-center">
                    <p className="text-sm text-[#E6EDE8]">No matching evidence records found</p>
                    <p className="mt-1 text-xs text-[#8A9B90]">
                      Try clearing filters or register a new evidence item.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left text-xs">
                      <thead className="border-b border-[#1E2821] bg-[#141B17] text-[#8A9B90]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Evidence ID</th>
                          <th className="px-4 py-3 font-medium">Title &amp; File</th>
                          <th className="px-4 py-3 font-medium">Format</th>
                          <th className="px-4 py-3 font-medium">Reference Hash</th>
                          <th className="px-4 py-3 font-medium">Status</th>
                          <th className="px-4 py-3 font-medium">Registered</th>
                          <th className="px-4 py-3 text-right font-medium">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E2821]">
                        {evidenceList.map((item) => (
                          <tr key={item.id} className="hover:bg-[#141B17]/60">
                            <td className="px-4 py-3 font-mono font-semibold text-[#22E574]">
                              {item.evidence_id}
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-[#E6EDE8]">{item.title}</p>
                              <p className="text-[11px] text-[#8A9B90]">{item.original_filename}</p>
                            </td>
                            <td className="px-4 py-3 text-[#C7D6CC]">
                              {item.format_label}
                              <div className="font-mono text-[11px] text-[#8A9B90] tabular-nums">
                                {formatBytes(item.file_size_bytes)}
                              </div>
                            </td>
                            <td className="px-4 py-3 font-mono text-[#8A9B90]">
                              {truncateHash(item.sha256_hash, 8, 6)}
                            </td>
                            <td className="px-4 py-3">
                              <StatusLabel status={item.latest_status} />
                            </td>
                            <td className="px-4 py-3 font-mono text-[#8A9B90]">
                              {formatDateShort(item.registered_at)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="flex items-center justify-end gap-3">
                                <button
                                  type="button"
                                  onClick={() => openFootprint(item.evidence_id)}
                                  className="font-medium text-[#22E574] hover:underline whitespace-nowrap"
                                >
                                  Open
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openVerify(item.evidence_id)}
                                  className="text-[#C7D6CC] hover:text-[#F4FAF6] hover:underline whitespace-nowrap"
                                >
                                  Verify
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {pagination.totalPages > 1 && (
                  <div className="flex items-center justify-between border-t border-[#1E2821] px-4 py-3 text-xs text-[#8A9B90]">
                    <span>
                      Page {pagination.page} of {pagination.totalPages}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="rounded border border-[#2B3A30] px-3 py-1 disabled:opacity-40"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={page >= pagination.totalPages}
                        onClick={() => setPage((p) => p + 1)}
                        className="rounded border border-[#2B3A30] px-3 py-1 disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* FOOTPRINT DETAIL */}
          {section === 'footprint' && activeEvidenceId && (
            <EvidenceFootprintView
              evidenceId={activeEvidenceId}
              initialTab={footprintInitialTab}
              onBack={() => setSection('registry')}
              onGoVerify={(id) => openVerify(id)}
            />
          )}

          {/* VERIFY */}
          {section === 'verify' && (
            <VerifyEvidenceView
              evidenceOptions={evidenceList}
              initialEvidenceId={verifyPresetId}
              onVerified={() => {
                void loadStats();
                void loadEvidence();
              }}
              onOpenFootprint={(id) => openFootprint(id)}
            />
          )}

          {/* CHAIN OF CUSTODY */}
          {section === 'custody' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-[#F4FAF6]">
                    Chain of Custody Timeline
                  </h2>
                  <p className="mt-1 text-sm text-[#8A9B90]">
                    Append-only chronological audit trail protected by SHA-256 hash chaining.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadCustody()}
                  className="rounded-md border border-[#2B3A30] bg-[#0F1411] px-4 py-2 text-xs font-medium text-[#E6EDE8] hover:bg-[#141B17]"
                >
                  Verify Chain Integrity
                </button>
              </div>

              {custodyData && (
                <div className="flex items-start gap-3 rounded-lg border border-[#1E2821] bg-[#0F1411] p-4 text-xs">
                  <CheckCircle2
                    className={`mt-0.5 h-4.5 w-4.5 shrink-0 ${
                      custodyData.chainIntegrity.intact ? 'text-[#22E574]' : 'text-[#F43F5E]'
                    }`}
                  />
                  <div>
                    <p className="font-semibold text-[#F4FAF6]">
                      Tamper-Evident Status:{' '}
                      <span
                        className={
                          custodyData.chainIntegrity.intact ? 'text-[#22E574]' : 'text-[#F43F5E]'
                        }
                      >
                        {custodyData.chainIntegrity.intact ? 'Intact' : 'Inconsistency Flagged'}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[#8A9B90]">
                      Checked {custodyData.chainIntegrity.totalEvents} linked event(s) at{' '}
                      {formatDateTime(custodyData.chainIntegrity.checkedAt)}. Hash chaining is
                      tamper-evident within this system; independent external anchoring is required
                      for third-party verified immutability.
                    </p>
                  </div>
                </div>
              )}

              <div className="rounded-lg border border-[#1E2821] bg-[#0F1411]">
                {!custodyData || custodyData.events.length === 0 ? (
                  <div className="p-10 text-center text-sm text-[#8A9B90]">
                    No chain-of-custody events recorded yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] text-left text-xs">
                      <thead className="border-b border-[#1E2821] bg-[#141B17] text-[#8A9B90]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Seq</th>
                          <th className="px-4 py-3 font-medium">Action</th>
                          <th className="px-4 py-3 font-medium">Evidence</th>
                          <th className="px-4 py-3 font-medium">Actor</th>
                          <th className="px-4 py-3 font-medium">Event Hash</th>
                          <th className="px-4 py-3 text-right font-medium">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E2821]">
                        {custodyData.events.map((ev) => (
                          <tr key={ev.event_id} className="hover:bg-[#141B17]/60">
                            <td className="px-4 py-3 font-mono text-[#22E574]">
                              #{ev.sequence_number}
                            </td>
                            <td className="px-4 py-3 font-medium text-[#E6EDE8]">
                              {formatActionLabel(ev.action)}
                              <div className="font-mono text-[11px] text-[#8A9B90]">
                                {ev.event_id}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <button
                                type="button"
                                onClick={() => ev.evidence_id && openFootprint(ev.evidence_id, 'custody')}
                                className="font-mono text-[#22E574] hover:underline"
                              >
                                {ev.evidence_id}
                              </button>
                            </td>
                            <td className="px-4 py-3 text-[#C7D6CC]">
                              {ev.actor_name}
                              <div className="text-[11px] text-[#8A9B90]">{ev.actor_role}</div>
                            </td>
                            <td className="px-4 py-3 font-mono text-[#8A9B90]">
                              {truncateHash(ev.event_hash, 10, 8)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-[#8A9B90]">
                              {formatDateTime(ev.occurred_at)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* VERIFICATION HISTORY */}
          {section === 'history' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-[#F4FAF6]">
                  Verification History
                </h2>
                <p className="mt-1 text-sm text-[#8A9B90]">
                  Complete log of every cryptographic SHA-256 verification performed across your
                  authorized evidence.
                </p>
              </div>
              <div className="rounded-lg border border-[#1E2821] bg-[#0F1411]">
                {verifications.length === 0 ? (
                  <div className="p-10 text-center text-sm text-[#8A9B90]">
                    No verification attempts recorded yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left text-xs">
                      <thead className="border-b border-[#1E2821] bg-[#141B17] text-[#8A9B90]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Verification ID</th>
                          <th className="px-4 py-3 font-medium">Evidence ID</th>
                          <th className="px-4 py-3 font-medium">Submitted Copy</th>
                          <th className="px-4 py-3 font-medium">Result</th>
                          <th className="px-4 py-3 font-medium">Timestamp</th>
                          <th className="px-4 py-3 text-right font-medium">PDF</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E2821]">
                        {verifications.map((v) => (
                          <tr key={v.id} className="hover:bg-[#141B17]/60">
                            <td className="px-4 py-3 font-mono text-[#E6EDE8]">
                              {v.verification_id}
                            </td>
                            <td className="px-4 py-3">
                              <button
                                type="button"
                                onClick={() => openFootprint(v.evidence_id)}
                                className="font-mono text-[#22E574] hover:underline"
                              >
                                {v.evidence_id}
                              </button>
                            </td>
                            <td className="px-4 py-3 text-[#C7D6CC]">{v.submitted_filename}</td>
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
                                  className="inline-flex items-center gap-1 text-[#22E574] hover:underline"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                  Download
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
            </div>
          )}

          {/* PDF REPORTS */}
          {section === 'reports' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-[#F4FAF6]">
                  Verification PDF Reports
                </h2>
                <p className="mt-1 text-sm text-[#8A9B90]">
                  Download branded forensic PDF reports generated from real verification attempts.
                </p>
              </div>
              <div className="rounded-lg border border-[#1E2821] bg-[#0F1411]">
                {reports.length === 0 ? (
                  <div className="p-10 text-center text-sm text-[#8A9B90]">
                    No PDF reports generated yet. Run a verification check to create your first
                    report.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left text-xs">
                      <thead className="border-b border-[#1E2821] bg-[#141B17] text-[#8A9B90]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Report ID</th>
                          <th className="px-4 py-3 font-medium">Evidence</th>
                          <th className="px-4 py-3 font-medium">Verdict</th>
                          <th className="px-4 py-3 font-medium">Size</th>
                          <th className="px-4 py-3 font-medium">Generated</th>
                          <th className="px-4 py-3 text-right font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E2821]">
                        {reports.map((r) => (
                          <tr key={r.id} className="hover:bg-[#141B17]/60">
                            <td className="px-4 py-3 font-mono font-semibold text-[#E6EDE8]">
                              {r.report_id}
                            </td>
                            <td className="px-4 py-3">
                              <button
                                type="button"
                                onClick={() => openFootprint(r.evidence_id)}
                                className="font-mono text-[#22E574] hover:underline"
                              >
                                {r.evidence_id}
                              </button>
                              <div className="text-[11px] text-[#8A9B90]">{r.evidence_title}</div>
                            </td>
                            <td className="px-4 py-3">
                              <StatusLabel status={r.result} />
                            </td>
                            <td className="px-4 py-3 font-mono text-[#C7D6CC] tabular-nums">
                              {formatBytes(r.file_size_bytes)}
                            </td>
                            <td className="px-4 py-3 font-mono text-[#8A9B90]">
                              {formatDateTime(r.generated_at)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  downloadAuthenticatedFile(
                                    `/api/reports/${r.report_id}/download`,
                                    `${r.report_id}.pdf`,
                                  )
                                }
                                className="inline-flex items-center gap-1.5 rounded border border-[#2B3A30] px-3 py-1.5 font-medium text-[#22E574] hover:bg-[#141B17] whitespace-nowrap"
                              >
                                <Download className="h-3.5 w-3.5" />
                                Download PDF
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PROFILE & SETTINGS */}
          {section === 'profile' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-[#F4FAF6]">
                  Investigator Profile &amp; Account Settings
                </h2>
                <p className="mt-1 text-sm text-[#8A9B90]">
                  Role and account status are enforced strictly by the server and cannot be edited
                  here.
                </p>
              </div>

              {profileErr && (
                <div className="rounded-md border border-[#F43F5E]/40 bg-[#F43F5E]/10 px-4 py-3 text-sm text-[#FDA4AF]">
                  {profileErr}
                </div>
              )}
              {profileMsg && (
                <div className="rounded-md border border-[#22E574]/40 bg-[#22E574]/10 px-4 py-3 text-sm text-[#86EFAC]">
                  {profileMsg}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                  <p className="text-xs text-[#8A9B90]">Owned Evidence Records</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-[#F4FAF6] tabular-nums">
                    {profileActivity.ownedEvidence}
                  </p>
                </div>
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                  <p className="text-xs text-[#8A9B90]">Verifications Performed</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-[#22E574] tabular-nums">
                    {profileActivity.verificationsPerformed}
                  </p>
                </div>
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                  <p className="text-xs text-[#8A9B90]">PDF Reports Issued</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-[#F4FAF6] tabular-nums">
                    {profileActivity.reportsGenerated}
                  </p>
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <form
                  onSubmit={handleSaveProfile}
                  className="space-y-4 rounded-lg border border-[#1E2821] bg-[#0F1411] p-6"
                >
                  <h3 className="text-sm font-semibold text-[#F4FAF6]">Account Details</h3>
                  <div className="grid grid-cols-2 gap-3 border-b border-[#1E2821] pb-4 text-xs">
                    <div>
                      <p className="text-[#8A9B90]">Email</p>
                      <p className="mt-0.5 text-[#E6EDE8]">{user.email}</p>
                    </div>
                    <div>
                      <p className="text-[#8A9B90]">Account Status</p>
                      <div className="mt-0.5">
                        <StatusLabel status={user.status} />
                      </div>
                    </div>
                    <div>
                      <p className="text-[#8A9B90]">Role</p>
                      <p className="mt-0.5 font-mono text-[#22E574]">{user.role}</p>
                    </div>
                    <div>
                      <p className="text-[#8A9B90]">Created</p>
                      <p className="mt-0.5 font-mono text-[#C7D6CC]">
                        {formatDateShort(user.created_at)}
                      </p>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-[#C7D6CC]">Full Name</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs text-[#C7D6CC]">Organization</label>
                      <input
                        type="text"
                        value={organization}
                        onChange={(e) => setOrganization(e.target.value)}
                        className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[#C7D6CC]">Badge / ID</label>
                      <input
                        type="text"
                        value={badgeId}
                        onChange={(e) => setBadgeId(e.target.value)}
                        className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6]"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={profileBusy}
                    className="rounded-md bg-[#22E574] px-4 py-2 text-xs font-semibold text-[#050A07] hover:bg-[#1BD167]"
                  >
                    Save Profile
                  </button>
                </form>

                <form
                  onSubmit={handleChangePassword}
                  className="space-y-4 rounded-lg border border-[#1E2821] bg-[#0F1411] p-6"
                >
                  <h3 className="text-sm font-semibold text-[#F4FAF6]">Change Password</h3>
                  <div>
                    <label className="mb-1 block text-xs text-[#C7D6CC]">Current Password</label>
                    <input
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#C7D6CC]">
                      New Password (min 8 chars, letters &amp; numbers)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#C7D6CC]">
                      Confirm New Password
                    </label>
                    <input
                      type="password"
                      required
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={profileBusy}
                    className="rounded-md border border-[#2B3A30] bg-[#141B17] px-4 py-2 text-xs font-medium text-[#E6EDE8] hover:border-[#22E574]/50 hover:text-[#22E574]"
                  >
                    Update Password
                  </button>
                </form>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
