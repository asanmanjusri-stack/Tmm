import {
  ArrowRight,
  FileCheck2,
  Fingerprint,
  GitBranch,
  Image as ImageIcon,
  Lock,
  ScanSearch,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';

export type LandingTarget =
  | 'investigator-login'
  | 'investigator-register'
  | 'admin-login';

interface LandingPageProps {
  onNavigate: (target: LandingTarget) => void;
}

const WORKFLOW_STEPS = [
  {
    index: '01',
    title: 'Register Original Evidence',
    description:
      'Upload images, videos, audio recordings, or documents. Binary magic-byte inspection rejects renamed or spoofed file extensions before intake.',
  },
  {
    index: '02',
    title: 'Compute SHA-256 Fingerprint',
    description:
      'An immutable SHA-256 digest is calculated from the raw unmodified bytes and locked into the protected reference table before any analysis runs.',
  },
  {
    index: '03',
    title: 'Verify Submitted Copies',
    description:
      'Submit any questioned copy against its Evidence ID to produce a real MATCH or MISMATCH verdict and a field-by-field metadata comparison.',
  },
  {
    index: '04',
    title: 'Audit & Export PDF Report',
    description:
      'Every registration, access, verification, and export appends to a hash-chained custody timeline and generates a branded PDF verification report.',
  },
];

const CAPABILITIES = [
  {
    icon: Fingerprint,
    title: 'SHA-256 Verification Engine',
    summary:
      'Server-side cryptographic hashing compares raw file bytes against locked reference fingerprints without ever overwriting historical records.',
    span: 'lg:col-span-2',
  },
  {
    icon: ShieldCheck,
    title: 'Digital Evidence Footprint',
    summary:
      'Each exhibit retains a permanent identity record linking its Evidence ID, SHA-256 fingerprint, vault reference, metadata, verifications, and custody log.',
    span: 'lg:col-span-1',
  },
  {
    icon: ScanSearch,
    title: 'Metadata Forensics',
    summary:
      'Real extraction across EXIF, media container tags, PDF dictionaries, and DOCX XML properties, distinguishing available, missing, and unsupported fields.',
    span: 'lg:col-span-1',
  },
  {
    icon: ImageIcon,
    title: 'Error Level Analysis (ELA)',
    summary:
      'Real pixel-level JPEG recompression residual analysis with side-by-side comparison and explicit guidance for expert interpretation.',
    span: 'lg:col-span-1',
  },
  {
    icon: GitBranch,
    title: 'Tamper-Evident Chain of Custody',
    summary:
      'Append-only event logging chained via SHA-256 links with live integrity verification that flags any sequence or hash inconsistency.',
    span: 'lg:col-span-1',
  },
  {
    icon: FileCheck2,
    title: 'Branded PDF Reports',
    summary:
      'Downloadable forensic reports generated automatically after every MATCH or MISMATCH check, stamped with the official logo, hashes, and custody snapshot.',
    span: 'lg:col-span-2',
  },
  {
    icon: Lock,
    title: 'Role Separation & Content Privacy',
    summary:
      'Investigators access only their own or explicitly shared exhibits. Administrators monitor platform activity without unrestricted access to private file contents.',
    span: 'lg:col-span-1',
  },
];

export function LandingPage({ onNavigate }: LandingPageProps) {
  return (
    <div className="min-h-screen bg-[#080B09] text-[#E6EDE8]">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-[#1E2821] bg-[#080B09]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-8 px-6">
          <a
            href="#top"
            className="font-display flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#F4FAF6] whitespace-nowrap shrink-0"
          >
            <BrandLogo size="sm" />
            <span>EVIDENCE GUARD</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#8A9B90]">
            <a href="#problem" className="transition-colors hover:text-[#F4FAF6] whitespace-nowrap shrink-0">
              Overview
            </a>
            <a href="#workflow" className="transition-colors hover:text-[#F4FAF6] whitespace-nowrap shrink-0">
              Workflow
            </a>
            <a href="#capabilities" className="transition-colors hover:text-[#F4FAF6] whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#security" className="transition-colors hover:text-[#F4FAF6] whitespace-nowrap shrink-0">
              Security
            </a>
          </nav>

          <button
            type="button"
            onClick={() => onNavigate('investigator-login')}
            className="rounded-md bg-[#22E574] px-4 py-2 text-sm font-semibold text-[#050A07] transition-colors hover:bg-[#1BD167] whitespace-nowrap shrink-0"
          >
            Investigator Login
          </button>
        </div>
      </header>

      {/* Hero Section */}
      <section id="top" className="eg-grid-bg border-b border-[#1E2821]">
        <div className="mx-auto grid max-w-[1200px] items-center gap-12 px-6 py-20 lg:grid-cols-12 lg:py-28">
          <div className="lg:col-span-7">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-[#8A9B90]">
              Team TMM
            </p>
            <div className="font-display mt-3 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[clamp(1.45rem,2.9vw,2.2rem)] font-extrabold uppercase leading-[1.12] tracking-[0.06em]">
              <span className="whitespace-nowrap text-[#F4FAF6]">
                PRESERVE<span className="text-[#22E574]">.</span>
              </span>
              <span className="whitespace-nowrap text-[#22E574]">
                VERIFY<span className="text-[#F4FAF6]">.</span>
              </span>
              <span className="whitespace-nowrap text-[#F4FAF6]">
                PROTECT<span className="text-[#22E574]">.</span>
              </span>
            </div>
            <p className="mt-2.5 border-l-2 border-[#22E574] pl-3 text-sm font-medium tracking-wide text-[#C7D6CC] sm:text-base">
              Securing Digital Evidence. Preserving Digital Trust.
            </p>
            <h1
              className="mt-6 text-[clamp(2.05rem,4vw,3.2rem)] font-bold leading-[1.1] tracking-tight text-[#F4FAF6]"
              style={{ textWrap: 'balance' }}
            >
              Digital evidence integrity you can verify byte for byte.
            </h1>
            <p className="mt-6 max-w-2xl text-base leading-relaxed text-[#9DB0A3] sm:text-lg">
              EVIDENCE GUARD is a Digital Evidence Authenticity Verification Framework built for
              investigators and forensic teams. Register original exhibits, lock SHA-256 reference
              fingerprints, run metadata and Error Level Analysis, preserve a tamper-evident chain
              of custody, and issue verifiable PDF reports.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => onNavigate('investigator-register')}
                className="inline-flex items-center gap-2 rounded-md bg-[#22E574] px-6 py-3 text-sm font-semibold text-[#050A07] transition-colors hover:bg-[#1BD167] whitespace-nowrap shrink-0"
              >
                Register Investigator Account
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('investigator-login')}
                className="rounded-md border border-[#2B3A30] bg-[#0F1411] px-6 py-3 text-sm font-medium text-[#E6EDE8] transition-colors hover:border-[#22E574]/50 hover:bg-[#141B17] whitespace-nowrap shrink-0"
              >
                Sign In to Workspace
              </button>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#8A9B90]">
              <span>Supports Images, Video, Audio &amp; Documents</span>
              <span aria-hidden="true">·</span>
              <span>SHA-256 Protected Reference Vault</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('admin-login')}
                className="inline-flex items-center gap-1.5 text-[#C7D6CC] underline decoration-[#2B3A30] underline-offset-4 transition-colors hover:text-[#22E574] hover:decoration-[#22E574]"
              >
                <UserCheck className="h-3.5 w-3.5" />
                Administrator Login
              </button>
            </div>
          </div>

          <div className="flex flex-col items-center justify-center lg:col-span-5">
            <div className="w-full max-w-sm rounded-xl border border-[#1E2821] bg-[#0F1411] p-8 text-center">
              <div className="mx-auto flex items-center justify-center">
                <BrandLogo size="xl" />
              </div>
              <div className="mt-6 border-t border-[#1E2821] pt-5">
                <p className="font-display text-sm font-semibold tracking-wide text-[#F4FAF6]">
                  EVIDENCE GUARD
                </p>
                <p className="mt-1.5 font-mono text-[11px] font-semibold tracking-[0.12em] text-[#F4FAF6]">
                  PRESERVE<span className="text-[#22E574]">.</span>{' '}
                  <span className="text-[#22E574]">VERIFY</span>.{' '}
                  PROTECT<span className="text-[#22E574]">.</span>
                </p>
                <p className="mt-1 text-xs text-[#8A9B90]">
                  Securing Digital Evidence. Preserving Digital Trust.
                </p>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[#1E2821] pt-5 text-left">
                <div>
                  <p className="text-xs text-[#8A9B90]">Digital Fingerprint</p>
                  <p className="mt-0.5 font-mono text-xs text-[#22E574]">SHA-256 Digest</p>
                </div>
                <div>
                  <p className="text-xs text-[#8A9B90]">Evidence Footprint</p>
                  <p className="mt-0.5 font-mono text-xs text-[#E6EDE8]">Full Custody Record</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Problem & Terminology Clarity */}
      <section id="problem" className="border-b border-[#1E2821]">
        <div className="mx-auto max-w-[1200px] px-6 py-20">
          <div className="grid gap-12 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <h2 className="text-2xl font-bold tracking-tight text-[#F4FAF6] sm:text-3xl">
                Why digital evidence requires verifiable handling from the first upload.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-[#9DB0A3] sm:text-base">
                Files passed across email, messaging apps, or shared drives can be recompressed,
                renamed, edited, or stripped of metadata silently. Without a locked reference hash
                and a traceable custody trail, investigators cannot show whether a copy matches the
                exhibit originally collected.
              </p>
            </div>

            <div className="grid gap-8 sm:grid-cols-2 lg:col-span-7">
              <div className="border-t border-[#1E2821] pt-5">
                <h3 className="text-base font-semibold text-[#F4FAF6]">
                  Digital Fingerprint (SHA-256)
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#8A9B90]">
                  The exact 64-character cryptographic SHA-256 hash computed from the unmodified
                  bytes of the original file. Changing even a single bit produces a completely
                  different fingerprint.
                </p>
              </div>
              <div className="border-t border-[#1E2821] pt-5">
                <h3 className="text-base font-semibold text-[#F4FAF6]">
                  Digital Evidence Footprint
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#8A9B90]">
                  The broader persistent record surrounding an exhibit: unique Evidence ID, file
                  identity, protected fingerprint, extracted metadata, verification attempts, PDF
                  reports, and complete chain of custody.
                </p>
              </div>
              <div className="border-t border-[#1E2821] pt-5">
                <h3 className="text-base font-semibold text-[#F4FAF6]">
                  Magic-Byte Validation
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#8A9B90]">
                  Extensions alone are never trusted. Uploads are inspected against authentic binary
                  headers and DOCX container structures to reject renamed or spoofed files.
                </p>
              </div>
              <div className="border-t border-[#1E2821] pt-5">
                <h3 className="text-base font-semibold text-[#F4FAF6]">
                  Evidence Scope Transparency
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#8A9B90]">
                  A MATCH confirms content consistency with the registered reference—not origin
                  authenticity prior to intake. ELA and metadata indicators serve strictly as
                  investigative aids.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Workflow */}
      <section id="workflow" className="border-b border-[#1E2821] bg-[#0B0F0C]">
        <div className="mx-auto max-w-[1200px] px-6 py-20">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight text-[#F4FAF6] sm:text-3xl">
              Four-step evidence preservation and verification workflow.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#8A9B90] sm:text-base">
              Original uploaded files remain untouched inside private server storage while every
              downstream check operates against immutable reference records.
            </p>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {WORKFLOW_STEPS.map((step) => (
              <div
                key={step.index}
                className="rounded-lg border border-[#1E2821] bg-[#0F1411] p-6"
              >
                <p className="font-mono text-sm font-semibold text-[#22E574]">{step.index}.</p>
                <h3 className="mt-3 text-base font-semibold text-[#F4FAF6]">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#8A9B90]">{step.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Capabilities Asymmetric Grid */}
      <section id="capabilities" className="border-b border-[#1E2821]">
        <div className="mx-auto max-w-[1200px] px-6 py-20">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight text-[#F4FAF6] sm:text-3xl">
              Built for real digital forensic examination—no simulated outputs.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#8A9B90] sm:text-base">
              Every module executes server-side against stored database records and authentic
              uploaded files.
            </p>
          </div>

          <div className="mt-12 grid gap-5 lg:grid-cols-3">
            {CAPABILITIES.map((cap) => {
              const Icon = cap.icon;
              return (
                <div
                  key={cap.title}
                  className={`${cap.span} rounded-lg border border-[#1E2821] bg-[#0F1411] p-6`}
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-md border border-[#1E2821] bg-[#141B17] text-[#22E574]">
                    <Icon className="h-4.5 w-4.5" />
                  </div>
                  <h3 className="mt-4 text-base font-semibold text-[#F4FAF6]">{cap.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#8A9B90]">{cap.summary}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Security & Role Separation */}
      <section id="security" className="border-b border-[#1E2821] bg-[#0B0F0C]">
        <div className="mx-auto grid max-w-[1200px] gap-10 px-6 py-20 lg:grid-cols-2">
          <div className="rounded-xl border border-[#1E2821] bg-[#0F1411] p-8">
            <h3 className="text-xl font-bold text-[#F4FAF6]">Investigator Workspace</h3>
            <p className="mt-3 text-sm leading-relaxed text-[#8A9B90]">
              Dedicated environment for registering exhibits, computing SHA-256 fingerprints,
              verifying questioned copies, inspecting metadata and ELA residuals, tracing chain of
              custody, sharing exhibits with authorized peers, and downloading PDF reports.
            </p>
            <ul className="mt-5 space-y-2.5 text-sm text-[#C7D6CC]">
              <li className="border-t border-[#1E2821] pt-2.5">Isolated access to owned and shared evidence only</li>
              <li className="border-t border-[#1E2821] pt-2.5">Protected reference hashes blocked from overwrite or deletion</li>
              <li className="border-t border-[#1E2821] pt-2.5">Optional time-bound content access grants for platform admins</li>
            </ul>
            <div className="mt-7 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onNavigate('investigator-login')}
                className="rounded-md bg-[#22E574] px-5 py-2.5 text-sm font-semibold text-[#050A07] transition-colors hover:bg-[#1BD167]"
              >
                Investigator Login
              </button>
              <button
                type="button"
                onClick={() => onNavigate('investigator-register')}
                className="rounded-md border border-[#2B3A30] px-5 py-2.5 text-sm font-medium text-[#E6EDE8] transition-colors hover:bg-[#141B17]"
              >
                Create Account
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[#1E2821] bg-[#0F1411] p-8">
            <h3 className="text-xl font-bold text-[#F4FAF6]">Creator &amp; Administrator Console</h3>
            <p className="mt-3 text-sm leading-relaxed text-[#8A9B90]">
              Separate protected portal for platform operators to manage investigator accounts,
              monitor platform-wide verification statistics, inspect tamper-evident audit chains,
              review error logs, and configure upload and session policies.
            </p>
            <ul className="mt-5 space-y-2.5 text-sm text-[#C7D6CC]">
              <li className="border-t border-[#1E2821] pt-2.5">No public administrator signup; backend-enforced role gating</li>
              <li className="border-t border-[#1E2821] pt-2.5">Metadata-only activity overview unless explicit owner grant exists</li>
              <li className="border-t border-[#1E2821] pt-2.5">Independent SHA-256 hash-chained administrative audit ledger</li>
            </ul>
            <div className="mt-7">
              <button
                type="button"
                onClick={() => onNavigate('admin-login')}
                className="rounded-md border border-[#2B3A30] bg-[#141B17] px-5 py-2.5 text-sm font-medium text-[#E6EDE8] transition-colors hover:border-[#22E574]/50 hover:text-[#22E574]"
              >
                Open Administrator Login
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-[#080B09]">
        <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-6 px-6 py-12 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" />
            <div>
              <p className="font-display text-sm font-bold text-[#F4FAF6]">EVIDENCE GUARD</p>
              <p className="font-mono text-xs font-semibold tracking-[0.08em] text-[#F4FAF6]">
                PRESERVE<span className="text-[#22E574]">.</span>{' '}
                <span className="text-[#22E574]">VERIFY</span>.{' '}
                PROTECT<span className="text-[#22E574]">.</span>
              </p>
              <p className="mt-0.5 text-xs text-[#8A9B90]">
                Securing Digital Evidence. Preserving Digital Trust.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-[#8A9B90]">
            <button
              type="button"
              onClick={() => onNavigate('investigator-login')}
              className="transition-colors hover:text-[#E6EDE8]"
            >
              Investigator Login
            </button>
            <button
              type="button"
              onClick={() => onNavigate('investigator-register')}
              className="transition-colors hover:text-[#E6EDE8]"
            >
              Register
            </button>
            <button
              type="button"
              onClick={() => onNavigate('admin-login')}
              className="transition-colors hover:text-[#E6EDE8]"
            >
              Administrator Login
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
