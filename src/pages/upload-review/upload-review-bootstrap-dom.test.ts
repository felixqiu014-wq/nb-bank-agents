import { describe, expect, it } from 'vitest';
import { createUploadReviewBootstrapDom } from './upload-review-bootstrap-dom';

function appendRequiredDom(parent: HTMLElement): void {
  parent.innerHTML = `
    <main class="upload-stage">
      <input id="fileInput" />
      <div id="uploadBox"></div>
      <div id="taskQueue"></div>
      <div id="rollerWindow"></div>
      <div id="rollerTrack"></div>
      <div id="uploadMain"></div>
      <div id="uploadSub"></div>
      <div id="fileName"></div>
      <div id="reviewCanvas"></div>
      <button id="sideAddFile"></button>
      <div id="reviewSubtitle"></div>
      <div id="fileTabs"></div>
      <div id="fileInfoTitle"></div>
      <div id="fileInfoSummary"></div>
      <div id="warningList"></div>
      <div id="reviewContent"></div>
      <div id="reviewBody"></div>
      <div id="reviewSide"></div>
      <button id="reviewSideToggle"></button>
      <div id="tagPanel"></div>
      <div id="documentOutlinePanel"></div>
      <div id="documentOutline"></div>
      <div id="documentRemarkPanel"></div>
      <button id="confirmReviewBtn"></button>
      <button id="nextStepBtn"></button>
      <div id="sheetTabs"></div>
      <input id="templateNameInput" />
      <select id="templateSelect"></select>
      <input id="templateFileInput" />
      <div id="templateMessage"></div>
      <input id="tagInput" />
      <div id="tagList"></div>
      <div id="tagGroupList"></div>
      <input id="tagGroupInput" />
      <button id="addTagGroupBtn"></button>
    </main>
  `;
}

describe('upload-review-bootstrap-dom', () => {
  it('只在传入 scope 内解析节点，避免多个宿主取错同名元素', () => {
    const outside = document.createElement('div');
    appendRequiredDom(outside);
    document.body.appendChild(outside);

    const scope = document.createElement('section');
    appendRequiredDom(scope);
    document.body.appendChild(scope);

    const dom = createUploadReviewBootstrapDom(scope);

    expect(dom.root).toBe(scope);
    expect(dom.uploadBox).toBe(scope.querySelector('#uploadBox'));
    expect(dom.uploadBox).not.toBe(outside.querySelector('#uploadBox'));
    expect(dom.fileInput).toBeInstanceOf(HTMLInputElement);
    expect(dom.templateSelect).toBeInstanceOf(HTMLSelectElement);
  });

  it('缺少节点或节点类型错误时，立即报告 Bootstrap 契约错误', () => {
    const scope = document.createElement('section');
    appendRequiredDom(scope);
    const wrongTagInput = document.createElement('div');
    wrongTagInput.id = 'tagInput';
    scope.querySelector('#tagInput')?.replaceWith(wrongTagInput);

    expect(() => createUploadReviewBootstrapDom(scope)).toThrow('标签搜索框 必须是 input');

    const incomplete = document.createElement('section');
    incomplete.innerHTML = '<div id="uploadBox"></div>';
    expect(() => createUploadReviewBootstrapDom(incomplete)).toThrow('上传阶段');
  });
});
