import { mountTour, type TourController, type TourStep } from '../tour/tour';

const uploadSteps: TourStep[] = [
  { target: '#packageTitle', title: '识别目标资料包', text: '页面会根据 target 自动切换对应资料包。', placement: 'bottom' },
  { target: '#uploadSlots', title: '多个资料入口', text: '资料入口按后续分析需要分类；上传任意资料即可开始解析。', placement: 'bottom' },
  { target: '#uploadSlots .upload-slot', title: '单个资料卡怎么用', text: '点击资料卡选择文件，也可以将文件拖拽到上传区域。', placement: 'right' },
  { target: '#startReviewBtn', title: '开始解析', text: '上传任意 1 份文件后，点击此按钮进入 Review 审阅。', placement: 'top' },
  { target: '.rail-nav', title: '全局功能入口', text: '左侧保留首页、上传资料、任务队列和 AI 配置入口。', placement: 'right' }
];

const reviewSteps: TourStep[] = [
  { target: '#fileTabs', title: '文件与 Sheet 页签', text: '多文件或多 Sheet 会生成顶部页签，可在不同内容间切换。', placement: 'bottom' },
  { target: '#tagPanel', title: '标签集与拖拽', text: '左侧标签面板提供按业务分组的标准字段标签。', placement: 'right' },
  { target: '#reviewContent', title: '字段槽与表格检视', text: '右侧展示解析结果，低置信度字段需要人工确认。', placement: 'left' },
  { target: '#oneClickConfirmBtn', title: '确认与进入', text: '先确认并保存审阅结果，再由您主动进入分析页。', placement: 'top' }
];

export function mountUploadReviewTour({ autoStart = true }: { autoStart?: boolean } = {}): () => void {
  const controller: TourController = mountTour({
    key: 'upload-review',
    steps: uploadSteps,
    delay: 1000,
    // 内嵌审核页 / 融资抽屉模式下不自动弹出引导卡：避免打断宿主页面主流程，
    // 需要引导时由用户主动触发（独立上传页保持自动引导）。
    autoStart
  });
  const canvas = document.getElementById('reviewCanvas');
  const observer = canvas
    ? new MutationObserver(() => {
        if (canvas.classList.contains('show')) controller.setSteps(reviewSteps);
      })
    : null;
  observer?.observe(canvas as Node, { attributes: true, attributeFilter: ['class'] });

  return () => {
    observer?.disconnect();
    controller.destroy();
  };
}
