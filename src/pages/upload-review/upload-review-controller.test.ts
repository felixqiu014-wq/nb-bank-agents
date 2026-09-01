import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountUploadReviewController } from './upload-review-controller';

const mocks = vi.hoisted(() => {
  const destroy = vi.fn();
  return {
    destroy,
    mountBot: vi.fn(() => ({ destroy }))
  };
});

vi.mock('../../bot/index', () => ({
  mountBot: mocks.mountBot
}));

function createScope(): HTMLElement {
  const scope = document.createElement('section');
  scope.innerHTML = `
    <button id="uploadBox"></button>
    <input id="fileInput" />
    <button id="sideAddFile"></button>
    <input id="tagInput" />
    <input id="tagGroupInput" />
    <button id="addTagGroupBtn"></button>
    <button id="confirmReviewBtn"></button>
    <button id="nextStepBtn"></button>
    <div id="reviewContent"></div>
    <div id="reviewSide"></div>
    <div id="documentOutline"></div>
    <div id="documentRemarkPanel"></div>
    <div id="guideRoot" data-bot-key="upload-review"></div>
  `;
  document.body.appendChild(scope);
  return scope;
}

describe('upload-review-controller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete window.uploadReviewPageApi;
  });

  it('只绑定 scope 内的节点，避免多个上传宿主重复响应', () => {
    const outside = createScope();
    const scope = createScope();
    const openFileDialog = vi.fn();
    window.uploadReviewPageApi = { openFileDialog };

    const dispose = mountUploadReviewController({ scope });
    (outside.querySelector('#uploadBox') as HTMLElement).click();
    expect(openFileDialog).not.toHaveBeenCalled();

    (scope.querySelector('#uploadBox') as HTMLElement).click();
    expect(openFileDialog).toHaveBeenCalledTimes(1);
    expect(mocks.mountBot).toHaveBeenCalledWith(
      'upload-review',
      scope.querySelector('#guideRoot'),
      expect.any(Object)
    );

    dispose();
    dispose();
    expect(mocks.destroy).toHaveBeenCalledTimes(1);
  });
});
