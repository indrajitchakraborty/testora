import React from 'react';
import { Globe, Braces, Check, ArrowRight } from 'lucide-react';
import { TestingApproach } from '../types';
import { Logo } from './ui/Logo';
import { Button } from './ui/Button';

interface ApproachSelectionProps {
  onSelect: (approach: TestingApproach) => void;
}

const WEB_FEATURES = [
  'Browser automation.',
  'UI testing.',
  'End-to-end testing.',
  'Cross-browser testing.',
  'Screenshots and reports.',
];

const API_FEATURES = [
  'REST API testing.',
  'HTTP methods.',
  'Headers and authentication.',
  'Request and response validation.',
  'API execution reports.',
];

export const ApproachSelection: React.FC<ApproachSelectionProps> = ({ onSelect }) => {
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="w-full max-w-5xl mx-auto px-6 py-6 flex items-center justify-between animate-fade-in">
        <Logo size="md" />
        <span className="text-xs font-medium text-[#64748B] tracking-tight">
          Test smarter. Automate faster. Ship confidently.
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 pb-16 pt-4">
        <div className="w-full max-w-4xl animate-fade-in">
          <div className="text-center mb-10">
            <h1 className="text-2xl sm:text-[32px] font-semibold tracking-tight text-[#111827]">
              What would you like to test?
            </h1>
            <p className="mt-2.5 text-sm sm:text-[15px] text-[#64748B]">
              Choose your testing approach to get started.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Web Application Testing */}
            <div
              className="group bg-white border border-[#E5E7EB] rounded-[12px] p-6 shadow-2xs hover:border-[#635BFF]/50 hover:shadow-md transition-all duration-200 flex flex-col justify-between cursor-pointer"
              onClick={() => onSelect('web')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect('web');
                }
              }}
            >
              <div>
                <div className="h-10 w-10 rounded-[10px] bg-[#635BFF]/10 text-[#635BFF] flex items-center justify-center mb-4 transition-transform duration-200 group-hover:scale-105">
                  <Globe className="h-5 w-5" strokeWidth={1.75} />
                </div>
                <h2 className="text-[17px] font-semibold text-[#111827]">
                  Web Application Testing
                </h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[#64748B]">
                  Automate websites, browser interactions and end-to-end user journeys.
                </p>

                <ul className="mt-5 space-y-2.5">
                  {WEB_FEATURES.map((feature) => (
                    <li key={feature} className="flex items-center gap-2.5 text-[13px] text-[#111827]">
                      <span className="h-4 w-4 rounded-full bg-[#635BFF]/10 text-[#635BFF] flex items-center justify-center shrink-0">
                        <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                      </span>
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-7 pt-4 border-t border-[#E5E7EB]/80">
                <Button
                  className="w-full justify-between"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect('web');
                  }}
                >
                  <span>Continue with Web</span>
                  <ArrowRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                </Button>
              </div>
            </div>

            {/* API Testing */}
            <div
              className="group bg-white border border-[#E5E7EB] rounded-[12px] p-6 shadow-2xs hover:border-[#3B82F6]/50 hover:shadow-md transition-all duration-200 flex flex-col justify-between cursor-pointer"
              onClick={() => onSelect('api')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect('api');
                }
              }}
            >
              <div>
                <div className="h-10 w-10 rounded-[10px] bg-[#3B82F6]/10 text-[#3B82F6] flex items-center justify-center mb-4 transition-transform duration-200 group-hover:scale-105">
                  <Braces className="h-5 w-5" strokeWidth={1.75} />
                </div>
                <h2 className="text-[17px] font-semibold text-[#111827]">API Testing</h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[#64748B]">
                  Create, execute and validate API requests using AI-powered automation.
                </p>

                <ul className="mt-5 space-y-2.5">
                  {API_FEATURES.map((feature) => (
                    <li key={feature} className="flex items-center gap-2.5 text-[13px] text-[#111827]">
                      <span className="h-4 w-4 rounded-full bg-[#3B82F6]/10 text-[#3B82F6] flex items-center justify-center shrink-0">
                        <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                      </span>
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-7 pt-4 border-t border-[#E5E7EB]/80">
                <Button
                  variant="secondary"
                  className="w-full justify-between group-hover:border-[#3B82F6]/40 group-hover:text-[#111827]"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect('api');
                  }}
                >
                  <span>Continue with API</span>
                  <ArrowRight className="h-4 w-4 text-[#3B82F6] transition-transform duration-150 group-hover:translate-x-0.5" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
