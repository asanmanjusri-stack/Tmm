import { AlertTriangle, CheckCircle2, Clock, ShieldOff } from 'lucide-react';

interface StatusLabelProps {
  status: string;
}

export function StatusLabel({ status }: StatusLabelProps) {
  const normalized = status.toUpperCase();

  if (normalized === 'MATCH' || normalized === 'ACTIVE' || normalized === 'INTACT') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22E574] whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        {normalized === 'MATCH' ? 'Match' : normalized === 'ACTIVE' ? 'Active' : 'Intact'}
      </span>
    );
  }

  if (normalized === 'MISMATCH' || normalized === 'COMPROMISED' || normalized === 'TAMPERED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F43F5E] whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        {normalized === 'MISMATCH' ? 'Mismatch' : 'Integrity Alert'}
      </span>
    );
  }

  if (normalized === 'SUSPENDED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F43F5E] whitespace-nowrap">
        <ShieldOff className="h-3.5 w-3.5 shrink-0" />
        Suspended
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F59E0B] whitespace-nowrap">
      <Clock className="h-3.5 w-3.5 shrink-0" />
      Unverified
    </span>
  );
}
