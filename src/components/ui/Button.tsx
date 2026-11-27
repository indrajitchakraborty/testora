import React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  className = '',
  children,
  disabled,
  type = 'button',
  ...rest
}) => {
  const base =
    'inline-flex items-center justify-center gap-1.5 font-medium transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]/40 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none cursor-pointer select-none whitespace-nowrap';

  const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary: 'bg-[#635BFF] text-white hover:bg-[#5249F5] shadow-xs active:translate-y-[0.5px]',
    secondary: 'bg-white text-[#111827] border border-[#E5E7EB] hover:bg-[#F8FAFC] hover:border-[#D1D5DB] shadow-2xs',
    ghost: 'text-[#64748B] hover:text-[#111827] hover:bg-[#F1F5F9]',
    danger: 'bg-[#EF4444] text-white hover:bg-[#DC2626] shadow-xs',
  };

  const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'h-8 px-2.5 text-xs rounded-[8px]',
    md: 'h-9 px-3.5 text-[13px] rounded-[10px]',
    lg: 'h-10 px-4 text-sm rounded-[10px]',
  };

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
      {...rest}
    >
      {loading && (
        <span className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" />
      )}
      {children}
    </button>
  );
};
