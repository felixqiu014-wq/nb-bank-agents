import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { STORAGE_KEY, composePrompt, loadConfig } from './ai-config-data';

describe('AI 配置提示词', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('将旧格式中的 Attention 分段拆为可变提示词', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 2,
      bots: {
        financing: {
          prompt: {
            system: 'Role\n融资管理助手\nBackground\n只依据已确认事实回答。\nAttention\n先给结论，再列出依据。',
            userExample: '请说明未来三个月的还款压力。'
          }
        }
      }
    }));

    const prompt = loadConfig().bots.financing.prompt;

    expect(prompt.system).toBe('Role\n融资管理助手\nBackground\n只依据已确认事实回答。');
    expect(prompt.variable).toBe('先给结论，再列出依据。');
  });

  it('按系统提示词和可变提示词顺序合成完整提示词', () => {
    expect(composePrompt({ system: '角色与背景', variable: '回答要求', userExample: '' })).toBe('角色与背景\n\n回答要求');
  });
});
