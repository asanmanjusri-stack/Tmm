import { useState } from 'react';
import { Shield } from 'lucide-react';
import { LOGO_URL } from '../lib/format';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'h-8 w-8',
  md: 'h-10 w-10',
  lg: 'h-14 w-14',
  xl: 'h-48 w-48 sm:h-56 sm:w-56',
};

export function BrandLogo({ size = 'md', className = '' }: BrandLogoProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`${SIZE_CLASSES[size]} flex items-center justify-center rounded-lg border border-[#1E2821] bg-[#0F1411] text-[#22E574] ${className}`}
        aria-label="EVIDENCE GUARD logo"
      >
        <Shield className="h-1/2 w-1/2" />
      </div>
    );
  }

  return (
    <img
      src={LOGO_URL}
      alt="TMM EVIDENCE GUARD Official Logo"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${SIZE_CLASSES[size]} object-contain shrink-0 rounded-md ${className}`}
    />
  );
}
