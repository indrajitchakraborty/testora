import React from 'react';

export interface FormFieldProps {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}

export const FormField: React.FC<FormFieldProps> = ({ label, required, hint, children }) => (
  <label className="block space-y-1.5">
    <span className="flex items-center justify-between text-xs font-medium text-[#111827]">
      <span>
        {label}
        {required && <span className="text-[#EF4444] ml-0.5">*</span>}
      </span>
      {hint && <span className="text-[11px] font-normal text-[#64748B]">{hint}</span>}
    </span>
    {children}
  </label>
);

export const inputClass =
  'w-full h-9 px-3 text-[13px] bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#635BFF] focus:ring-2 focus:ring-[#635BFF]/15 transition-all duration-150';

export const selectClass =
  'w-full h-9 px-2.5 text-[13px] bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] focus:outline-none focus:border-[#635BFF] focus:ring-2 focus:ring-[#635BFF]/15 transition-all duration-150 cursor-pointer';

export const textareaClass =
  'w-full p-3 text-[13px] bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#635BFF] focus:ring-2 focus:ring-[#635BFF]/15 transition-all duration-150 resize-y';
