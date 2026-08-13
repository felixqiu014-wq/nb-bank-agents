# FastGPT 工作流资产目录

本目录保存当前工作区提供的 FastGPT 导出物、工具和分析副本。原始导出 JSON 不修改，仅按业务归属归档；各场景子目录下的 `analysis/` 中 `*.cleaned.json` 是使用工作流清洗脚本生成的阅读副本，不作为导入文件。

## 目录约定

```text
workflows/
├── upload-review/
│   ├── composite/           # 历史复合 Workflow：表格 + 文档双协议
│   ├── field-annotation/    # 表格字段映射 Workflow / Tool
│   ├── document-metadata/   # 文档 Section 元数据 Workflow / Tool
│   └── shared/              # 迁移期双协议 Tool
├── audit/
│   └── application-review/  # 申请辅助审核 / 合同材料审核 Workflow
└── workflow-registry.md     # 跨场景资源、Service、Config、Action 登记
```

## 资产分类

| 资产 | 归属 | 前端 Service / 入口 | 当前结论 |
|---|---|---|---|
| `upload-review/composite/workflows/Ai辅助字段标注.json` | 上传审阅 · 表格与文档复合标注 | `fastgpt.fieldAnnotation`、`fastgpt.documentMetadata` | 历史复合 Workflow；可作为迁移参考，不建议继续作为两个协议共用的生产 App |
| `upload-review/document-metadata/workflows/画布辅助字段标注.json` | 上传审阅 · 单 Section 文档元数据 | `fastgpt.documentMetadata` | 更接近当前前端的单 Section 调用模型 |
| `upload-review/shared/tools/字段归一化.json` | 上传审阅 · 双协议结果拼接 | `fastgpt.fieldAnnotation` 过渡 Tool | 当前兼容 Tool；建议最终拆为字段映射 Tool 和文档元数据 Tool |
| `upload-review/field-annotation/tools/excel归一.json` | 上传审阅 · 表格 Schema 拼接 | `fastgpt.fieldAnnotation` | 输出 `field_mapping_collection`，与当前字段标注回填逻辑最匹配 |
| `upload-review/document-metadata/tools/docx归一.json` | 上传审阅 · 文档 Section 结果拼接 | `fastgpt.documentMetadata` | 输出 `document_metadata_collection`，但未保留 evidence，需以新版 Tool 为准 |
| `upload-review/document-metadata/tools/画布抽取.json` | 上传审阅 · 画布单 Section 结果拼接 | `fastgpt.documentMetadata` | 旧版 `result` 外壳，当前服务需要 `document_metadata_collection` 外壳 |
| `audit/application-review/workflows/AI辅助合同审核.json` | 申请辅助审核 / 合同材料审核 | 当前不应直接绑定 `audit.review` | 需要独立 `audit_review_collection` 输出和正式 Tool 契约 |

## 重要边界

1. `workflow` 是场景编排；`tool` 是被 Agent / Workflow 调用的结构化结果适配器，不直接写前端 Store。
2. `pluginId` 是 FastGPT 资源标识，不等于前端 `serviceKey`。前端只通过配置 Key 和 Service Registry 绑定。
3. `sectionId` 必须由前端文档模型产生并原样回传。当前 v3 文档模型使用 `section-<documentId>-<序号>`，而部分旧 Tool 只接受 `1 / 1.1 / 1.1.2`，两者存在契约冲突，不能直接宣称兼容。
4. 所有 Workflow 输出都必须在浏览器侧执行 `unknown → normalize / validate → domain type`，再进入页面回填或确认流程。
5. 清洗副本仅用于审查。若要修复或生成可导入 Workflow，必须另走 `fastgpt-workflow-builder` 的 Mermaid → Manifest → build 流程。

下一步设计入口见：

- `upload-review/action-config.md`
- `audit/application-review/action-config.md`
- `workflow-registry.md`
- `action-design-queue.md`
