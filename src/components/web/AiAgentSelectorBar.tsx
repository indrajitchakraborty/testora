import React, { useState } from 'react';
import { Bot, PlugZap, RefreshCw } from 'lucide-react';
import { AiAgentId, AiAgentInfo, LlmConfig } from '../../types';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/StatusBadge';
import { selectClass } from '../ui/FormControls';

interface AiAgentSelectorBarProps {
  aiAgentId: AiAgentId;
  aiAgents: AiAgentInfo[];
  agentsLoading?: boolean;
  llmConfig: LlmConfig;
  onSelectAiAgent: (agentId: AiAgentId) => void;
  onRefreshAgents: () => Promise<void>;
  onTestAgent: (agentId: AiAgentId) => Promise<void>;
}

export const AiAgentSelectorBar: React.FC<AiAgentSelectorBarProps> = ({
  aiAgentId,
  aiAgents,
  agentsLoading = false,
  llmConfig,
  onSelectAiAgent,
  onRefreshAgents,
  onTestAgent,
}) => {
  const [testingAgent, setTestingAgent] = useState(false);
  const activeAgent = aiAgents.find((a) => a.id === aiAgentId) || aiAgents[0] || null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 p-2.5 rounded-[10px] bg-[#F8FAFC] border border-[#E5E7EB]">
      <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#111827] shrink-0">
          <Bot className="h-3.5 w-3.5 text-[#635BFF]" />
          AI Agent:
        </span>
        <select
          aria-label="AI Agent"
          className={`${selectClass} h-8 text-xs flex-1 max-w-xs bg-white`}
          value={aiAgentId}
          onChange={(e) => onSelectAiAgent(e.target.value as AiAgentId)}
        >
          {aiAgents.length === 0 ? (
            <option value="builtin-llm">Built-in Planner / LLM</option>
          ) : (
            aiAgents.map((agent) => (
              <option
                key={agent.id}
                value={agent.id}
                disabled={agent.kind === 'cli' && !agent.installed}
              >
                {agent.name}
                {agent.version ? ` (${agent.version})` : ''}
                {agent.kind === 'cli' && !agent.installed ? ' — Not Installed' : ''}
              </option>
            ))
          )}
        </select>
        {activeAgent && (
          <StatusBadge status={activeAgent.installed ? 'Installed' : 'Not Installed'} />
        )}
        {llmConfig.model && (
          <span className="text-[11px] text-[#64748B] truncate">
            App LLM:{' '}
            <strong className="text-[#111827]">
              {llmConfig.providerId}/{llmConfig.model}
            </strong>
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <Button
          size="sm"
          variant="ghost"
          loading={testingAgent}
          disabled={!activeAgent?.installed}
          onClick={async () => {
            setTestingAgent(true);
            try {
              await onTestAgent(aiAgentId);
            } finally {
              setTestingAgent(false);
            }
          }}
        >
          <PlugZap className="h-3.5 w-3.5" />
          Test Agent
        </Button>
        <Button
          size="sm"
          variant="ghost"
          loading={agentsLoading}
          onClick={onRefreshAgents}
          title="Refresh detected AI agents"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
};
