// ai.basicQA 真实接入测试：App ID、请求配置、统一 Service/AiRunner 链路与未配置时行为。
//
// 审阅回归点：
// - 新 App（6a8b15de75358b65b86d3f7e）通过独立 configKey 登记，不覆盖 FASTGPT_CONFIG 既有 App；
// - API Key 保持代理边界（apiKey='proxy'，前端不持有真实密钥）；
// - stream/non-stream 默认与切换保留；
// - 统一链路只透传 chat 文本，无结构化 parser/schema（绝不映射 card/field/report/opinion）；
// - 调用方未显式传 configKey 时不劫持既有 App（service 沿用默认 FASTGPT_CONFIG）。

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runAiComponent } from '../ai/ai-runner';
import { requireAiComponent } from './ai-component-registry';
import { registerService } from './service-registry';
import {
  loadFastGPTConfig,
  resolveFastGPTConfig
} from '../services/fastgpt/config-loader';
import { FASTGPT_CONFIG_KEYS } from '../config/fastgpt';

const BASIC_APP_ID = '6a8b15de75358b65b86d3f7e';

describe('ai.basicQA 真实接入', () => {
  const chatExecute = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    // 用 mock 替换 fastgpt.chat 的 execute，避免测试触碰真实网络；payload 结构由本测试断言。
    registerService('fastgpt.chat', {
      provider: 'fastgpt',
      protocol: 'chat-completions',
      execute: chatExecute
    });
  });

  it('App ID：独立 configKey 指向真实 App，且不与 FASTGPT_CONFIG 既有 App 混用', () => {
    expect(FASTGPT_CONFIG_KEYS.basicQA).toBe('FASTGPT_BASIC_QA_CONFIG');
    expect(loadFastGPTConfig('FASTGPT_BASIC_QA_CONFIG').appId).toBe(BASIC_APP_ID);
    expect(loadFastGPTConfig('FASTGPT_CONFIG').appId).not.toBe(BASIC_APP_ID);

    const component = requireAiComponent('ai.basicQA');
    expect(component.configKey).toBe('FASTGPT_BASIC_QA_CONFIG');
    expect(component.serviceKey).toBe('fastgpt.chat');
    expect(component.status).toBe('ai');
  });

  it('请求配置：默认走代理边界且 stream/detail 可切换（保留流式选择）', () => {
    const config = resolveFastGPTConfig('FASTGPT_BASIC_QA_CONFIG');

    // API Key 代理安全边界：前端配置只有 'proxy' 占位，真实密钥由服务端持有。
    expect(config.apiKey).toBe('proxy');
    // baseUrl 指向应用自身（代理路径），path 为统一 FastGPT 代理入口。
    expect(config.baseUrl).toBe(window.location.origin);
    expect(config.path).toBe('/api/fastgpt/chat/completions');
    // 默认非流式、detail=false（与探测一致）；调用方可通过 overrides 切换。
    expect(config.stream).toBe(false);
    expect(config.detail).toBe(false);

    expect(resolveFastGPTConfig('FASTGPT_BASIC_QA_CONFIG', { stream: true }).stream).toBe(true);
    expect(resolveFastGPTConfig('FASTGPT_BASIC_QA_CONFIG', { detail: true }).detail).toBe(true);
    expect(resolveFastGPTConfig('FASTGPT_BASIC_QA_CONFIG', { stream: false }).stream).toBe(false);
  });

  it('统一链路：payload 显式传 configKey 命中真实 App，输出仅作为 chat 文本', async () => {
    chatExecute.mockResolvedValue({ answer: 'FASTGPT_BASIC_OK', raw: { choices: [] } });

    const result = await runAiComponent({
      componentKey: 'ai.basicQA',
      payload: {
        content: '请用一句话介绍资金预测。',
        configKey: 'FASTGPT_BASIC_QA_CONFIG'
      }
    });

    const sentPayload = chatExecute.mock.calls[0][0] as Record<string, unknown>;
    expect(sentPayload.configKey).toBe('FASTGPT_BASIC_QA_CONFIG');
    expect(sentPayload.content).toBe('请用一句话介绍资金预测。');

    // 编排元数据透出：组件来源为 ai，服务走统一 fastgpt.chat。
    expect(result.component.componentKey).toBe('ai.basicQA');
    expect(result.component.status).toBe('ai');
    // 无结构化映射：raw 原样保留，output 不携带 variant/card/field/report/opinion 外壳。
    expect(result.output).toEqual({ answer: 'FASTGPT_BASIC_OK', raw: { choices: [] } });
    expect((result.output as { answer: string }).answer).toBe('FASTGPT_BASIC_OK');
  });

  it('未配置时行为：调用方不传 configKey 时注入组件登记的默认真实 App 配置', async () => {
    chatExecute.mockResolvedValue({ answer: 'FASTGPT_BASIC_OK', raw: null });

    await runAiComponent({
      componentKey: 'ai.basicQA',
      payload: { content: '你好' }
    });

    const sentPayload = chatExecute.mock.calls[0][0] as Record<string, unknown>;
    // 组件登记的 configKey 作为默认配置入口注入，统一链路无需调用方重复传参即可命中真实 App；
    // 同时 FASTGPT_CONFIG 的既有 App 配置（config 模块层面）保持不变。
    expect(sentPayload.configKey).toBe('FASTGPT_BASIC_QA_CONFIG');
    expect(sentPayload.content).toBe('你好');
  });

  it('调用方显式 payload.configKey 优先于组件默认，但不改动既有 FASTGPT_CONFIG 定义', async () => {
    chatExecute.mockResolvedValue({ answer: 'ok', raw: null });

    await runAiComponent({
      componentKey: 'ai.basicQA',
      payload: { content: 'x', configKey: 'FASTGPT_CONFIG' }
    });
    const sentPayload = chatExecute.mock.calls[0][0] as Record<string, unknown>;
    expect(sentPayload.configKey).toBe('FASTGPT_CONFIG');

    // 显式选择不影响 FASTGPT_CONFIG 既有 App 的配置定义（未被覆盖）。
    expect(loadFastGPTConfig('FASTGPT_CONFIG').appId).not.toBe(BASIC_APP_ID);
    expect(loadFastGPTConfig('FASTGPT_CONFIG').appId).toBeTruthy();
  });
});
