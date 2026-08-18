import { afterEach, describe, expect, it } from 'vitest';
import {
  AGENT_KNOWLEDGE_STORAGE_KEY, createUploadedKnowledgeDocument, getAgentKnowledgeProfile,
  loadAgentKnowledgeDocuments, saveAgentKnowledgeDocuments
} from './agent-knowledge-base';

afterEach(() => localStorage.removeItem(AGENT_KNOWLEDGE_STORAGE_KEY));

describe('agent knowledge base', () => {
  it('returns an Agent-specific preview profile with a custom fallback', () => {
    expect(getAgentKnowledgeProfile('financing').previewTitle).toBe('融资业务知识库预览');
    expect(getAgentKnowledgeProfile('custom-cashflow', '现金流洞察').libraryName).toBe('现金流洞察业务知识库');
  });

  it('creates and persists an uploaded document for the current Agent', () => {
    const document = createUploadedKnowledgeDocument(
      'financing',
      new File(['利率风险口径\n\n浮动利率按合同约定识别。'], '融资风险口径.md', { type: 'text/markdown' }),
      '融资利率风险识别口径',
      '利率风险口径\n\n浮动利率按合同约定识别。'
    );
    saveAgentKnowledgeDocuments([document]);
    const loaded = loadAgentKnowledgeDocuments();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toMatchObject({ agentKey: 'financing', name: '融资风险口径.md', status: 'local', chunks: 2 });
  });
});
