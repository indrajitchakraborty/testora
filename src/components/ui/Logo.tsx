import React from 'react';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
}

export const Logo: React.FC<LogoProps> = ({ size = 'md', showWordmark = true }) => {
  const boxClass =
    size === 'sm' ? 'h-6 w-6 rounded-md' : size === 'lg' ? 'h-9 w-9 rounded-[10px]' : 'h-7 w-7 rounded-lg';
  const textClass = size === 'sm' ? 'text-sm' : size === 'lg' ? 'text-lg' : 'text-[15px]';

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div
        className={`${boxClass} flex items-center justify-center bg-gradient-to-br from-[#635BFF] to-[#3B82F6] text-white shadow-xs transition-transform duration-200`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 7h14" />
          <path d="M12 7v11" />
          <path d="m8.5 14.5 3.5 3.5 5-5" />
        </svg>
      </div>
      {showWordmark && (
        <span className={`${textClass} font-semibold tracking-tight text-[#111827]`}>Testora</span>
      )}
    </div>
  );
};
