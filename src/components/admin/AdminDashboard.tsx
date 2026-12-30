import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  ScrollText,
  Settings,
  ShieldAlert,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, ApiError, downloadAuthenticatedFile } from '../../lib/api';
import { formatActionLabel, formatBytes, formatDateShort, formatDateTime, truncateHash } from '../../lib/format';
import { BrandLogo } from '../BrandLogo';
import { StatusLabel } from '../StatusLabel';
import { ConfirmDialog } from '../ConfirmDialog';
import type {
  AdminAuditEvent,
  AdminUserRow,
  ChainIntegrityResult,
  UserProfile,
} from '../../types';

type AdminSection = 'overview' | 'users' | 'evidence' | 'settings' | 'system' | 'audit';

interface AdminOverviewData {
  counts: {
    totalInvestigators: number;
    activeInvestigators: number;
    suspendedInvestigators: number;
    totalAdmins: number;
    totalEvidence: number;
    totalVerifications: number;
    matches: number;
    mismatches: number;
    reportsGenerated: number;
    systemErrors: number;
  };
  categoryBreakdown: Array<{ category: string; count: number }>;
  recentActivity: AdminAuditEvent[];
  integrity: {
    chainOfCustody: ChainIntegrityResult;
    adminAudit: ChainIntegrityResult;
  };
}

interface EvidenceActivityRow {
  evidence_id: string;
  category: string;
  format_label: string;
  file_size_bytes: number;
  latest_status: string;
  registered_at: string;
  owner_name: string;
  owner_email: string;
  verification_count: number;
  report_count: number;
  has_content_grant: number;
}

interface SystemErrorRow {
  id: string;
  route: string;
  method: string;
  status_code: number;
  message: string;
  user_id: string | null;
  occurred_at: string;
}

interface AdminDashboardProps {
  user: UserProfile;
  onSettingsUpdated: () => void;
  onLogout: () => void;
}

export function AdminDashboard({ user, onSettingsUpdated, onLogout }: AdminDashboardProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('');
  const [evidenceActivity, setEvidenceActivity] = useState<EvidenceActivityRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<{
    logs: AdminAuditEvent[];
    integrity: ChainIntegrityResult;
  } | null>(null);
  const [systemErrors, setSystemErrors] = useState<SystemErrorRow[]>([]);
  const [settings, setSettings] = useState({
    max_file_size_mb: 50,
    session_ttl_hours: 24,
    allow_investigator_registration: true,
    ela_default_quality: 90,
    ela_default_scale: 15,
  });

  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Confirm status toggle modal
  const [pendingStatusUser, setPendingStatusUser] = useState<AdminUserRow | null>(null);
  const [busy, setBusy] = useState(false);

  // New Admin form
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');

  const loadOverview = useCallback(async () => {
    try {
      const data = await apiRequest<AdminOverviewData>('/api/admin/overview');
      setOverview(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load admin overview.');
    }
  }, []);

  const loadUsers = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (userSearch.trim()) params.set('q', userSearch.trim());
      if (userRoleFilter) params.set('role', userRoleFilter);
      const data = await apiRequest<{ users: AdminUserRow[] }>(
        `/api/admin/users?${params.toString()}`,
      );
      setUsers(data.users);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load accounts.');
    }
  }, [userSearch, userRoleFilter]);

  const loadEvidenceActivity = useCallback(async () => {
    try {
      const data = await apiRequest<{ items: EvidenceActivityRow[] }>(
        '/api/admin/evidence-activity',
      );
      setEvidenceActivity(data.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load evidence activity.');
    }
  }, []);

  const loadAuditLogs = useCallback(async () => {
    try {
      const data = await apiRequest<{ logs: AdminAuditEvent[]; integrity: ChainIntegrityResult }>(
        '/api/admin/audit-logs',
      );
      setAuditLogs(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load audit logs.');
    }
  }, []);

  const loadSystemErrors = useCallback(async () => {
    try {
      const data = await apiRequest<{ errors: SystemErrorRow[] }>('/api/admin/system-errors');
      setSystemErrors(data.errors);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load system errors.');
    }
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const data = await apiRequest<{ settings: Record<string, unknown> }>('/api/admin/settings');
      setSettings((prev) => ({
        max_file_size_mb: Number(data.settings.max_file_size_mb) || prev.max_file_size_mb,
        session_ttl_hours: Number(data.settings.session_ttl_hours) || prev.session_ttl_hours,
        allow_investigator_registration:
          typeof data.settings.allow_investigator_registration === 'boolean'
            ? data.settings.allow_investigator_registration
            : prev.allow_investigator_registration,
        ela_default_quality: Number(data.settings.ela_default_quality) || prev.ela_default_quality,
        ela_default_scale: Number(data.settings.ela_default_scale) || prev.ela_default_scale,
      }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load platform settings.');
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (section === 'users') void loadUsers();
    if (section === 'evidence') void loadEvidenceActivity();
    if (section === 'audit') void loadAuditLogs();
    if (section === 'system') void loadSystemErrors();
    if (section === 'settings') void loadSettings();
  }, [section, loadUsers, loadEvidenceActivity, loadAuditLogs, loadSystemErrors, loadSettings]);

  const handleConfirmToggleStatus = async () => {
    if (!pendingStatusUser) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    const nextStatus = pendingStatusUser.status === 'active' ? 'suspended' : 'active';
    try {
      await apiRequest(`/api/admin/users/${pendingStatusUser.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setFeedback(`Account ${pendingStatusUser.email} updated to ${nextStatus}.`);
      setPendingStatusUser(null);
      await loadUsers();
      await loadOverview();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update account status.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await apiRequest('/api/admin/users/admin', {
        method: 'POST',
        body: JSON.stringify({
          fullName: newAdminName,
          email: newAdminEmail,
          password: newAdminPassword,
        }),
      });
      setNewAdminName('');
      setNewAdminEmail('');
      setNewAdminPassword('');
      setFeedback('New authorized administrator account created and logged.');
      await loadUsers();
      await loadOverview();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create admin account.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(settings),
      });
      setFeedback('Platform settings saved and logged to administrative audit trail.');
      onSettingsUpdated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save platform settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminDownloadEvidence = async (evidenceId: string) => {
    setError(null);
    try {
      await downloadAuthenticatedFile(
        `/api/admin/evidence/${encodeURIComponent(evidenceId)}/download`,
        `${evidenceId}_evidence`,
      );
      setFeedback(`Authorized download recorded for ${evidenceId}.`);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Explicit investigator grant required to download private evidence.',
      );
    }
  };

  const navItems: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Platform Overview', icon: LayoutDashboard },
    { id: 'users', label: 'Account Management', icon: Users },
    { id: 'evidence', label: 'Evidence Activity', icon: Activity },
    { id: 'audit', label: 'Audit Logs', icon: ScrollText },
    { id: 'system', label: 'System & Errors', icon: ShieldAlert },
    { id: 'settings', label: 'Platform Settings', icon: Settings },
  ];

  return (
    <div className="flex min-h-screen bg-[#080B09] text-[#E6EDE8]">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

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
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setError(null);
                  setFeedback(null);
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
            <p className="mt-1 font-mono text-[11px] text-[#22E574]">Creator / Administrator</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-[#2B3A30] px-3 py-2 text-xs font-medium text-[#C7D6CC] hover:border-[#F43F5E]/50 hover:text-[#FDA4AF]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#1E2821] bg-[#080B09]/95 px-5 backdrop-blur-md lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              className="text-[#8A9B90] lg:hidden"
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </button>
            <p className="truncate text-sm font-medium text-[#C7D6CC]">
              Administration Console /{' '}
              <span className="text-[#F4FAF6]">
                {navItems.find((n) => n.id === section)?.label}
              </span>
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[#22E574] whitespace-nowrap shrink-0">
            <Lock className="h-3.5 w-3.5" />
            Restricted
          </span>
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 p-5 lg:p-8">
          {error && (
            <div className="mb-5 rounded-md border border-[#F43F5E]/40 bg-[#F43F5E]/10 px-4 py-3 text-sm text-[#FDA4AF]">
              {error}
            </div>
          )}
          {feedback && (
            <div className="mb-5 rounded-md border border-[#22E574]/40 bg-[#22E574]/10 px-4 py-3 text-sm text-[#86EFAC]">
              {feedback}
            </div>
          )}

          {/* OVERVIEW */}
          {section === 'overview' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-[#F4FAF6]">
                  Platform Operations Overview
                </h1>
                <p className="mt-1 text-sm text-[#8A9B90]">
                  Aggregated metrics from live database records. Private evidence file contents
                  remain restricted unless explicitly authorized by their owning investigator.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                  <p className="text-xs text-[#8A9B90]">Investigators</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-[#F4FAF6] tabular-nums">
                    {overview ? overview.counts.totalInvestigators : '—'}
                  </p>
                  <p className="mt-1 text-[11px] text-[#8A9B90] tabular-nums">
                    {overview
                      ? `${overview.counts.activeInvestigators} active · ${overview.counts.suspendedInvestigators} suspended`
                      : ''}
                  </p>
                </div>
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                  <p className="text-xs text-[#8A9B90]">Evidence Records</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-[#F4FAF6] tabular-nums">
                    {overview ? overview.counts.totalEvidence : '—'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                  <p className="text-xs text-[#8A9B90]">Matches</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-[#22E574] tabular-nums">
                    {overview ? overview.counts.matches : '—'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                  <p className="text-xs text-[#8A9B90]">Mismatches</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-[#F43F5E] tabular-nums">
                    {overview ? overview.counts.mismatches : '—'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                  <p className="text-xs text-[#8A9B90]">Recorded Errors</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-[#F4FAF6] tabular-nums">
                    {overview ? overview.counts.systemErrors : '—'}
                  </p>
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                  <div className="flex items-start gap-3">
                    {overview?.integrity.chainOfCustody.intact ? (
                      <CheckCircle2 className="mt-0.5 h-5 w-5 text-[#22E574]" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-5 w-5 text-[#F43F5E]" />
                    )}
                    <div>
                      <h2 className="text-sm font-semibold text-[#F4FAF6]">
                        Evidence Chain of Custody Ledger
                      </h2>
                      <p className="mt-1 text-xs text-[#8A9B90]">
                        {overview
                          ? `${overview.integrity.chainOfCustody.totalEvents} linked event(s) · Status: ${
                              overview.integrity.chainOfCustody.intact ? 'Intact' : 'Alert'
                            }`
                          : 'Checking…'}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-5">
                  <div className="flex items-start gap-3">
                    {overview?.integrity.adminAudit.intact ? (
                      <CheckCircle2 className="mt-0.5 h-5 w-5 text-[#22E574]" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-5 w-5 text-[#F43F5E]" />
                    )}
                    <div>
                      <h2 className="text-sm font-semibold text-[#F4FAF6]">
                        Administrative Audit Ledger
                      </h2>
                      <p className="mt-1 text-xs text-[#8A9B90]">
                        {overview
                          ? `${overview.integrity.adminAudit.totalEvents} linked event(s) · Status: ${
                              overview.integrity.adminAudit.intact ? 'Intact' : 'Alert'
                            }`
                          : 'Checking…'}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-6">
                <h2 className="text-base font-semibold text-[#F4FAF6]">Recent Platform Activity</h2>
                {!overview || overview.recentActivity.length === 0 ? (
                  <p className="mt-4 text-sm text-[#8A9B90]">No platform activity recorded yet.</p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead className="border-b border-[#1E2821] text-[#8A9B90]">
                        <tr>
                          <th className="py-2.5 pr-4 font-medium">Audit ID</th>
                          <th className="py-2.5 pr-4 font-medium">Action</th>
                          <th className="py-2.5 pr-4 font-medium">Actor</th>
                          <th className="py-2.5 pr-4 font-medium">Target</th>
                          <th className="py-2.5 text-right font-medium">Timestamp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E2821]">
                        {overview.recentActivity.map((ev) => (
                          <tr key={ev.audit_id}>
                            <td className="py-2.5 pr-4 font-mono text-[#22E574]">{ev.audit_id}</td>
                            <td className="py-2.5 pr-4 text-[#E6EDE8]">
                              {formatActionLabel(ev.action)}
                            </td>
                            <td className="py-2.5 pr-4 text-[#C7D6CC]">{ev.actor_email}</td>
                            <td className="py-2.5 pr-4 font-mono text-[#8A9B90]">
                              {ev.target_type}
                              {ev.target_id ? `:${ev.target_id.slice(0, 14)}` : ''}
                            </td>
                            <td className="py-2.5 text-right font-mono text-[#8A9B90]">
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

          {/* USERS */}
          {section === 'users' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-[#F4FAF6]">
                  Investigator &amp; Administrator Management
                </h2>
                <p className="mt-1 text-sm text-[#8A9B90]">
                  Activate or suspend accounts, monitor registration activity, and provision
                  additional authorized administrators.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search name, email, or organization…"
                  className="w-full max-w-xs rounded-md border border-[#2B3A30] bg-[#0F1411] px-3.5 py-2 text-sm text-[#F4FAF6]"
                />
                <select
                  value={userRoleFilter}
                  onChange={(e) => setUserRoleFilter(e.target.value)}
                  className="rounded-md border border-[#2B3A30] bg-[#0F1411] px-3 py-2 text-sm text-[#F4FAF6]"
                >
                  <option value="">All Roles</option>
                  <option value="investigator">Investigators</option>
                  <option value="admin">Administrators</option>
                </select>
              </div>

              <div className="rounded-lg border border-[#1E2821] bg-[#0F1411]">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead className="border-b border-[#1E2821] bg-[#141B17] text-[#8A9B90]">
                      <tr>
                        <th className="px-4 py-3 font-medium">User</th>
                        <th className="px-4 py-3 font-medium">Role</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium">Evidence</th>
                        <th className="px-4 py-3 font-medium">Verifications</th>
                        <th className="px-4 py-3 font-medium">Created</th>
                        <th className="px-4 py-3 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2821]">
                      {users.map((u) => (
                        <tr key={u.id} className="hover:bg-[#141B17]/60">
                          <td className="px-4 py-3">
                            <p className="font-medium text-[#E6EDE8]">{u.full_name}</p>
                            <p className="text-[11px] text-[#8A9B90]">{u.email}</p>
                          </td>
                          <td className="px-4 py-3 font-mono text-[#C7D6CC]">{u.role}</td>
                          <td className="px-4 py-3">
                            <StatusLabel status={u.status} />
                          </td>
                          <td className="px-4 py-3 font-mono text-[#E6EDE8] tabular-nums">
                            {u.evidence_count}
                          </td>
                          <td className="px-4 py-3 font-mono text-[#E6EDE8] tabular-nums">
                            {u.verification_count}
                          </td>
                          <td className="px-4 py-3 font-mono text-[#8A9B90]">
                            {formatDateShort(u.created_at)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {u.id !== user.id ? (
                              <button
                                type="button"
                                onClick={() => setPendingStatusUser(u)}
                                className={`rounded border px-3 py-1 font-medium whitespace-nowrap ${
                                  u.status === 'active'
                                    ? 'border-[#F43F5E]/40 text-[#FDA4AF] hover:bg-[#F43F5E]/10'
                                    : 'border-[#22E574]/40 text-[#22E574] hover:bg-[#22E574]/10'
                                }`}
                              >
                                {u.status === 'active' ? 'Suspend' : 'Activate'}
                              </button>
                            ) : (
                              <span className="text-[#8A9B90]">Current</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Add authorized admin */}
              <form
                onSubmit={handleCreateAdmin}
                className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-6"
              >
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F4FAF6]">
                  <UserPlus className="h-4 w-4 text-[#22E574]" />
                  Add Authorized Administrator
                </h3>
                <p className="mt-1 text-xs text-[#8A9B90]">
                  Only existing administrators can provision additional admin accounts. Public admin
                  registration is disabled.
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-4">
                  <input
                    type="text"
                    required
                    value={newAdminName}
                    onChange={(e) => setNewAdminName(e.target.value)}
                    placeholder="Full name"
                    className="rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6]"
                  />
                  <input
                    type="email"
                    required
                    value={newAdminEmail}
                    onChange={(e) => setNewAdminEmail(e.target.value)}
                    placeholder="admin@org.com"
                    className="rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6]"
                  />
                  <input
                    type="password"
                    required
                    minLength={10}
                    value={newAdminPassword}
                    onChange={(e) => setNewAdminPassword(e.target.value)}
                    placeholder="Password (10+ chars)"
                    className="rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6]"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-md bg-[#22E574] px-4 py-2 text-xs font-semibold text-[#050A07] hover:bg-[#1BD167]"
                  >
                    Create Admin
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* EVIDENCE ACTIVITY (Metadata-only unless explicitly granted) */}
          {section === 'evidence' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-[#F4FAF6]">
                  Platform Evidence Activity (Metadata Only)
                </h2>
                <p className="mt-1 text-sm text-[#8A9B90]">
                  Administrators can monitor exhibit counts, categories, and verification statuses.
                  Downloading private file contents requires an active grant from the owning
                  investigator.
                </p>
              </div>
              <div className="rounded-lg border border-[#1E2821] bg-[#0F1411]">
                {evidenceActivity.length === 0 ? (
                  <div className="p-10 text-center text-sm text-[#8A9B90]">
                    No evidence records exist on the platform yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left text-xs">
                      <thead className="border-b border-[#1E2821] bg-[#141B17] text-[#8A9B90]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Evidence ID</th>
                          <th className="px-4 py-3 font-medium">Owner</th>
                          <th className="px-4 py-3 font-medium">Format / Size</th>
                          <th className="px-4 py-3 font-medium">Status</th>
                          <th className="px-4 py-3 font-medium">Checks</th>
                          <th className="px-4 py-3 font-medium">Content Grant</th>
                          <th className="px-4 py-3 text-right font-medium">Access</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E2821]">
                        {evidenceActivity.map((item) => (
                          <tr key={item.evidence_id} className="hover:bg-[#141B17]/60">
                            <td className="px-4 py-3 font-mono text-[#22E574]">
                              {item.evidence_id}
                            </td>
                            <td className="px-4 py-3">
                              <p className="text-[#E6EDE8]">{item.owner_name}</p>
                              <p className="text-[11px] text-[#8A9B90]">{item.owner_email}</p>
                            </td>
                            <td className="px-4 py-3 text-[#C7D6CC]">
                              {item.format_label} · {formatBytes(item.file_size_bytes)}
                            </td>
                            <td className="px-4 py-3">
                              <StatusLabel status={item.latest_status} />
                            </td>
                            <td className="px-4 py-3 font-mono text-[#E6EDE8] tabular-nums">
                              {item.verification_count}
                            </td>
                            <td className="px-4 py-3 text-xs">
                              {item.has_content_grant ? (
                                <span className="text-[#22E574]">Granted</span>
                              ) : (
                                <span className="text-[#8A9B90]">Restricted</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => void handleAdminDownloadEvidence(item.evidence_id)}
                                className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 whitespace-nowrap ${
                                  item.has_content_grant
                                    ? 'border-[#22E574]/40 text-[#22E574] hover:bg-[#22E574]/10'
                                    : 'border-[#2B3A30] text-[#8A9B90] hover:text-[#E6EDE8]'
                                }`}
                              >
                                <Download className="h-3 w-3" />
                                {item.has_content_grant ? 'Download' : 'Locked'}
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

          {/* AUDIT LOGS */}
          {section === 'audit' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-[#F4FAF6]">
                    Administrative Audit Logs
                  </h2>
                  <p className="mt-1 text-sm text-[#8A9B90]">
                    Append-only, SHA-256 hash-chained record of administrative and security events.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadAuditLogs()}
                  className="rounded-md border border-[#2B3A30] bg-[#0F1411] px-4 py-2 text-xs font-medium text-[#E6EDE8] hover:bg-[#141B17]"
                >
                  Re-Verify Audit Chain
                </button>
              </div>

              {auditLogs && (
                <div className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-4 text-xs">
                  <span
                    className={
                      auditLogs.integrity.intact ? 'font-semibold text-[#22E574]' : 'font-semibold text-[#F43F5E]'
                    }
                  >
                    Audit Chain Integrity: {auditLogs.integrity.intact ? 'Verified Intact' : 'Alert'}
                  </span>
                  <span className="ml-3 text-[#8A9B90]">
                    ({auditLogs.integrity.totalEvents} linked entries checked at{' '}
                    {formatDateTime(auditLogs.integrity.checkedAt)})
                  </span>
                </div>
              )}

              <div className="rounded-lg border border-[#1E2821] bg-[#0F1411]">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead className="border-b border-[#1E2821] bg-[#141B17] text-[#8A9B90]">
                      <tr>
                        <th className="px-4 py-3 font-medium">Seq</th>
                        <th className="px-4 py-3 font-medium">Action</th>
                        <th className="px-4 py-3 font-medium">Actor</th>
                        <th className="px-4 py-3 font-medium">Target</th>
                        <th className="px-4 py-3 font-medium">Event Hash</th>
                        <th className="px-4 py-3 text-right font-medium">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2821]">
                      {(auditLogs?.logs || []).map((log) => (
                        <tr key={log.audit_id} className="hover:bg-[#141B17]/60">
                          <td className="px-4 py-3 font-mono text-[#22E574]">
                            #{log.sequence_number}
                          </td>
                          <td className="px-4 py-3 font-medium text-[#E6EDE8]">
                            {formatActionLabel(log.action)}
                          </td>
                          <td className="px-4 py-3 text-[#C7D6CC]">{log.actor_email}</td>
                          <td className="px-4 py-3 font-mono text-[#8A9B90]">
                            {log.target_type}
                            {log.target_id ? `:${log.target_id.slice(0, 14)}` : ''}
                          </td>
                          <td className="px-4 py-3 font-mono text-[#8A9B90]">
                            {truncateHash(log.event_hash, 10, 8)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-[#8A9B90]">
                            {formatDateTime(log.occurred_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SYSTEM ERRORS */}
          {section === 'system' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-[#F4FAF6]">
                  System Status &amp; Error Monitoring
                </h2>
                <p className="mt-1 text-sm text-[#8A9B90]">
                  Captured server-side exceptions recorded during runtime operations.
                </p>
              </div>
              <div className="rounded-lg border border-[#1E2821] bg-[#0F1411]">
                {systemErrors.length === 0 ? (
                  <div className="p-10 text-center text-sm text-[#22E574]">
                    No recorded runtime errors.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[720px] text-left text-xs">
                      <thead className="border-b border-[#1E2821] bg-[#141B17] text-[#8A9B90]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Method / Route</th>
                          <th className="px-4 py-3 font-medium">Status</th>
                          <th className="px-4 py-3 font-medium">Message</th>
                          <th className="px-4 py-3 text-right font-medium">Occurred</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E2821]">
                        {systemErrors.map((err) => (
                          <tr key={err.id}>
                            <td className="px-4 py-3 font-mono text-[#E6EDE8]">
                              {err.method} {err.route}
                            </td>
                            <td className="px-4 py-3 font-mono text-[#F43F5E]">
                              {err.status_code}
                            </td>
                            <td className="px-4 py-3 text-[#C7D6CC]">{err.message}</td>
                            <td className="px-4 py-3 text-right font-mono text-[#8A9B90]">
                              {formatDateTime(err.occurred_at)}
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

          {/* SETTINGS */}
          {section === 'settings' && (
            <form
              onSubmit={handleSaveSettings}
              className="max-w-2xl space-y-5 rounded-lg border border-[#1E2821] bg-[#0F1411] p-6"
            >
              <div>
                <h2 className="text-xl font-bold tracking-tight text-[#F4FAF6]">
                  Platform Settings
                </h2>
                <p className="mt-1 text-sm text-[#8A9B90]">
                  Updates apply immediately across uploads, registrations, and session issuance.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs text-[#C7D6CC]">
                    Max Evidence Upload Size (MB)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={settings.max_file_size_mb}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, max_file_size_mb: Number(e.target.value) }))
                    }
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 font-mono text-sm text-[#F4FAF6]"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs text-[#C7D6CC]">
                    Session Lifetime (Hours)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={168}
                    value={settings.session_ttl_hours}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, session_ttl_hours: Number(e.target.value) }))
                    }
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 font-mono text-sm text-[#F4FAF6]"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs text-[#C7D6CC]">
                    Default ELA Recompression Quality
                  </label>
                  <input
                    type="number"
                    min={50}
                    max={98}
                    value={settings.ela_default_quality}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, ela_default_quality: Number(e.target.value) }))
                    }
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 font-mono text-sm text-[#F4FAF6]"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs text-[#C7D6CC]">
                    Default ELA Scale Factor
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={40}
                    value={settings.ela_default_scale}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, ela_default_scale: Number(e.target.value) }))
                    }
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 font-mono text-sm text-[#F4FAF6]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-3 border-t border-[#1E2821] pt-4 text-sm text-[#E6EDE8]">
                <input
                  type="checkbox"
                  checked={settings.allow_investigator_registration}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      allow_investigator_registration: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 accent-[#22E574]"
                />
                Allow new investigator account registrations
              </label>

              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-[#22E574] px-5 py-2.5 text-sm font-semibold text-[#050A07] hover:bg-[#1BD167]"
              >
                Save Platform Settings
              </button>
            </form>
          )}
        </main>
      </div>

      <ConfirmDialog
        open={Boolean(pendingStatusUser)}
        title={
          pendingStatusUser?.status === 'active' ? 'Suspend User Account?' : 'Activate User Account?'
        }
        description={
          pendingStatusUser?.status === 'active'
            ? `Suspending ${pendingStatusUser.email} will immediately revoke all active sessions and block future sign-ins until reactivated.`
            : `Activating ${pendingStatusUser?.email} will allow the account to sign in again.`
        }
        confirmLabel={pendingStatusUser?.status === 'active' ? 'Suspend Account' : 'Activate Account'}
        destructive={pendingStatusUser?.status === 'active'}
        loading={busy}
        onConfirm={() => void handleConfirmToggleStatus()}
        onCancel={() => setPendingStatusUser(null)}
      />
    </div>
  );
}
