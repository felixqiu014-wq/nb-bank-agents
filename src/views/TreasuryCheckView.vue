<template>
  <div class="tc-page">
    <AgentRail active="treasury-check" />

    <main class="stage">
      <header class="stage-top tc-reveal-top" data-reveal :class="{ in: revealed }">
        <div class="agent-title-heading">
          <AgentBackButton v-if="view === 'list'" label="返回 Agent 列表" />
          <UiButton v-else class="tc-back-btn" type="button" @click="backToList">
            <svg viewBox="0 0 20 20" focusable="false" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5M7.5 10H17" /></svg>
            <span>返回审核记录</span>
          </UiButton>
          <h1 class="display">{{ pageTitle }}</h1>
        </div>
        <div class="title-actions">
          <span class="stage-pill">规范版本 V2.0</span>
          <UiButton v-if="view === 'list'" variant="primary" type="button" @click="startNewAudit">新增审核</UiButton>
        </div>
      </header>

      <div class="tc-body tc-reveal-body" data-reveal :class="{ in: revealed }">
        <!-- ============ 视图 1：审核记录列表 ============ -->
        <template v-if="view === 'list'">
          <div class="ledger-tabs" role="tablist" aria-label="审核类型">
            <button type="button" role="tab" :class="{ active: tab === 'contract' }" :aria-selected="tab === 'contract'" @click="switchTab('contract')">
              合同审核（{{ contractCount }}）
            </button>
            <button type="button" role="tab" :class="{ active: tab === 'vat' }" :aria-selected="tab === 'vat'" @click="switchTab('vat')">
              增值税发票审核（{{ vatCount }}）
            </button>
          </div>

          <div class="tc-kpi-grid">
            <div class="tc-kpi-card is-brand">
              <span class="tc-kpi-label">审核总数</span>
              <span class="tc-kpi-value">{{ tabRecords.length }}<i>条</i></span>
              <span class="tc-kpi-sub">当前类型累计报送</span>
            </div>
            <div class="tc-kpi-card is-pass">
              <span class="tc-kpi-label">已完成审核</span>
              <span class="tc-kpi-value">{{ completedCount }}<i>条</i></span>
              <span class="tc-kpi-sub">审核完成可查看结果</span>
            </div>
            <div class="tc-kpi-card is-warn">
              <span class="tc-kpi-label">审核中</span>
              <span class="tc-kpi-value">{{ processingCount }}<i>条</i></span>
              <span class="tc-kpi-sub">后台规则引擎处理中</span>
            </div>
            <div class="tc-kpi-card" :class="avgScoreClass">
              <span class="tc-kpi-label">平均得分</span>
              <span class="tc-kpi-value">{{ avgScore }}<i>分</i></span>
              <span class="tc-kpi-sub">按已完成审核计算</span>
            </div>
          </div>

          <section class="panel">
            <div class="section-head">
              <div>
                <h2>历史审核记录</h2>
                <p>共 {{ filteredRecords.length }} 条记录 · 点击查看审核结果明细</p>
              </div>
            </div>
            <div class="panel-pad">
              <div class="tc-toolbar">
                <div class="tc-search">
                  <UiInput v-model="searchKw" placeholder="搜索文件名 / 央企名称…" aria-label="搜索文件名或央企名称" />
                </div>
                <UiSelect v-model="filterStatus" :options="statusFilterOptions" :width="126" label="审核状态" aria-label="审核状态" />
                <UiDatePicker v-model="filterDate" :width="158" label="报送日期" aria-label="报送日期" />
                <div class="tc-toolbar-actions">
                  <UiButton type="button" @click="exportHistory">导出</UiButton>
                  <UiButton variant="primary" type="button" @click="startNewAudit">新增审核</UiButton>
                </div>
              </div>

              <div class="ledger-wrap tc-history-table">
                <table class="ledger-table">
                  <thead>
                    <tr>
                      <th>序号</th>
                      <th>文件名</th>
                      <th>央企名称</th>
                      <th>报送日期</th>
                      <th class="th-num">数据行数</th>
                      <th class="th-num">通过</th>
                      <th class="th-num">未通过</th>
                      <th class="th-num">得分</th>
                      <th>审核状态</th>
                      <th>操作人</th>
                      <th>操作时间</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(record, index) in filteredRecords" :key="record.id">
                      <td class="cell-center tc-cell-index">{{ index + 1 }}</td>
                      <td class="tc-cell-file" :title="record.fileName">{{ record.fileName }}</td>
                      <td>{{ record.corpName }}</td>
                      <td class="tc-cell-date">{{ record.submitDate }}</td>
                      <td class="cell-num">{{ record.totalRows }}</td>
                      <td class="cell-num tc-cell-pass">{{ record.status === '已完成' ? record.passRows : '--' }}</td>
                      <td class="cell-num" :class="record.failRows > 0 && record.status === '已完成' ? 'tc-cell-fail' : 'tc-cell-muted'">{{ record.status === '已完成' ? record.failRows : '--' }}</td>
                      <td class="cell-num tc-cell-score" :class="scoreToneClass(record.score)">{{ record.score === null ? '--' : record.score }}</td>
                      <td>
                        <StatusTag :status="record.status === '已完成' ? 'completed' : 'processing'" :status-map="statusTagMap" />
                      </td>
                      <td>{{ record.operator }}</td>
                      <td class="tc-cell-date tc-cell-time">{{ record.uploadTime }}</td>
                      <td>
                        <span class="tc-row-actions">
                          <UiButton size="sm" type="button" @click="viewRecord(record)">{{ record.status === '已完成' ? '查看' : '查看详情' }}</UiButton>
                        </span>
                      </td>
                    </tr>
                    <tr v-if="!filteredRecords.length">
                      <td colspan="12">
                        <div class="tc-empty">
                          <div class="tc-empty-icon">🗂️</div>
                          <p>{{ tab === 'vat' ? '增值税发票审核暂未开放' : '暂无符合条件的审核记录' }}</p>
                          <span>{{ tab === 'vat' ? '发票数据审核能力建设完成后在此查看' : '点击右上角「新增审核」上传合同数据开始审核' }}</span>
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </template>

        <!-- ============ 视图 2：新增审核 · 资料上传 ============ -->
        <template v-else-if="view === 'create'">
          <div class="tc-steps" role="list" aria-label="审核步骤">
            <div class="tc-step is-active" role="listitem">
              <span class="tc-step-icon">1</span>
              <span class="tc-step-label">资料上传</span>
            </div>
            <div class="tc-step-line"></div>
            <div class="tc-step" role="listitem">
              <span class="tc-step-icon">2</span>
              <span class="tc-step-label">文档解析审阅</span>
            </div>
          </div>

          <section class="panel">
            <div class="section-head">
              <div>
                <h2>合同数据报送资料包</h2>
                <p>上传合同数据（CSV 格式，单文件最大 50MB），文件命名需遵循 <code class="tc-inline-code">央企序号_企业全称_表名_序号_日期.csv</code></p>
              </div>
              <StatusTag :status="uploadedFile ? (uploadedFile.nameCheck ? 'ready' : 'invalid') : 'pending'" :status-map="statusTagMap" />
            </div>
            <div class="panel-pad">
              <div class="tc-upload-grid">
                <div class="tc-upload-meta">
                  <span class="tc-upload-no">01 · CSV</span>
                  <h3>合同数据</h3>
                  <p>CSV 格式，按报送规范命名；单次支持 1 个文件，最大 50MB。上传后系统自动解析，确认无误后进入「文档解析审阅」。</p>
                  <ul>
                    <li>UTF-8 编码</li>
                    <li>符合报送规范命名</li>
                    <li>包含标准表头字段</li>
                  </ul>
                </div>

                <div
                  class="tc-dropzone"
                  :class="{ 'is-dragover': dragOver, 'is-ready': Boolean(uploadedFile && uploadedFile.nameCheck) }"
                  role="button"
                  tabindex="0"
                  aria-label="上传合同数据文件"
                  @click="fileInput?.click()"
                  @keydown.enter.prevent="fileInput?.click()"
                  @dragover.prevent="dragOver = true"
                  @dragleave="dragOver = false"
                  @drop.prevent="onDrop"
                >
                  <span class="tc-drop-plus" aria-hidden="true">{{ uploadedFile && uploadedFile.nameCheck ? '✓' : '+' }}</span>
                  <span class="tc-drop-title">{{ uploadedFile ? `已上传 ${uploadedFile.name}` : '点击选择文件上传' }}</span>
                  <span class="tc-drop-hint">{{ uploadedFile ? '点击可重新选择文件' : '支持 CSV 格式，或将文件拖拽至此处' }}</span>
                  <input ref="fileInput" class="sr-only" type="file" accept=".csv" @change="onFileSelect" />
                </div>
              </div>

              <template v-if="uploadedFile">
                <div class="ledger-wrap tc-upload-table">
                  <table class="ledger-table tc-upload-ledger-table">
                    <thead>
                      <tr>
                        <th>文件名</th>
                        <th>分类</th>
                        <th>大小</th>
                        <th>命名校验</th>
                        <th class="th-num">数据行数</th>
                        <th>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td class="tc-cell-file" :title="uploadedFile.name">{{ uploadedFile.name }}</td>
                        <td><StatusTag status="contract" :status-map="statusTagMap" /></td>
                        <td class="tc-cell-date">{{ uploadedFile.size }}</td>
                        <td>
                          <span class="tc-validation-state" :class="uploadedFile.nameCheck ? 'is-pass' : 'is-fail'">
                            {{ uploadedFile.nameCheck ? '✓ 通过' : '✗ 未通过' }}
                          </span>
                        </td>
                        <td class="cell-num">{{ uploadedFile.rows }}</td>
                        <td><UiButton size="sm" type="button" @click="removeFile">移除</UiButton></td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div v-if="auditData" class="tc-upload-validation">
                  <div class="tc-validate-grid">
                    <div class="tc-validate-item is-pass">
                      <div class="tc-v-num">{{ auditData.validation.passRows }}</div>
                      <div class="tc-v-label">通过行数</div>
                    </div>
                    <div class="tc-validate-item is-fail">
                      <div class="tc-v-num">{{ auditData.validation.failRows }}</div>
                      <div class="tc-v-label">未通过行数</div>
                    </div>
                    <div class="tc-validate-item is-warn">
                      <div class="tc-v-num">{{ auditData.validation.warnCount }}</div>
                      <div class="tc-v-label">警告数量</div>
                    </div>
                  </div>
                  <div v-if="auditData.validation.issues.length" class="tc-issue-box">
                    <h4>校验详情（共 {{ auditData.validation.issues.length }} 条问题）</h4>
                    <div v-for="(issue, i) in visibleIssues" :key="i" class="tc-issue" :class="`is-${issue.type}`">
                      <span class="tc-issue-line">{{ issue.line > 0 ? `第${issue.line}行` : '文件级' }}</span>
                      <span class="tc-issue-dot">●</span>
                      <span class="tc-issue-msg">{{ issue.msg }}</span>
                    </div>
                    <div v-if="auditData.validation.issues.length > ISSUE_PREVIEW_LIMIT" class="tc-issue-more">
                      … 还有 {{ auditData.validation.issues.length - ISSUE_PREVIEW_LIMIT }} 条问题
                    </div>
                  </div>
                </div>

                <div class="tc-upload-banner" :class="allNameCheckPassed ? 'is-pass' : 'is-fail'">
                  {{ allNameCheckPassed ? '✓ 文件校验通过，可进入下一步「文档解析审阅」进行字段匹配' : '⚠ 文件命名校验未通过，请检查文件命名格式后方可进入下一步' }}
                </div>
              </template>

              <div v-else class="tc-upload-tip">
                <strong>提示：</strong>
                <span>上传 1 份合同数据 CSV 文件即可开始解析，校验通过后可进入下一步</span>
                <UiButton size="sm" variant="secondary" type="button" @click.stop="loadSample">加载示例数据</UiButton>
              </div>
            </div>
          </section>

          <div class="tc-footer-actions">
            <UiButton type="button" @click="backToList">取消</UiButton>
            <UiButton variant="primary" type="button" :disabled="!canGoReview" @click="goReview">下一步</UiButton>
          </div>
        </template>

        <!-- ============ 视图 3：新增审核 · 文档解析审阅 ============ -->
        <template v-else-if="view === 'review' && auditData && fieldMatch">
          <div class="tc-steps" role="list" aria-label="审核步骤">
            <div class="tc-step is-done" role="listitem">
              <span class="tc-step-icon">✓</span>
              <span class="tc-step-label">资料上传</span>
            </div>
            <div class="tc-step-line is-done"></div>
            <div class="tc-step is-active" role="listitem">
              <span class="tc-step-icon">2</span>
              <span class="tc-step-label">文档解析审阅</span>
            </div>
          </div>

          <section class="panel">
            <div class="section-head">
              <div>
                <h2>文档解析审阅</h2>
                <p>已解析 1 个文件，系统已自动完成导入表头与合同标准字段的匹配</p>
              </div>
              <StatusTag :status="fieldMatch.allRequiredMatched ? 'matched' : 'unmatched'" :status-map="statusTagMap" />
            </div>
            <div class="panel-pad tc-panel-flow">
              <div class="tc-match-banner" :class="fieldMatch.allRequiredMatched ? 'is-pass' : 'is-fail'">
                <span class="tc-match-badge">{{ fieldMatch.allRequiredMatched ? '✓' : '✗' }}</span>
                <div>
                  <h3>{{ fieldMatch.allRequiredMatched ? '字段匹配成功' : '字段匹配失败' }}</h3>
                  <p>
                    合同标准字段 {{ fieldMatch.totalCount }} 个 · 已匹配 <strong :class="fieldMatch.allRequiredMatched ? 'tc-text-pass' : 'tc-text-fail'">{{ fieldMatch.matchedCount }}</strong> ·
                    未匹配 <strong :class="fieldMatch.unmatchedCount > 0 ? 'tc-text-fail' : 'tc-text-pass'">{{ fieldMatch.unmatchedCount }}</strong>
                    <template v-if="!fieldMatch.allRequiredMatched"> · 必填字段缺失 <strong class="tc-text-fail">{{ fieldMatch.unmatchedRequired.length }}</strong> 个</template>
                  </p>
                </div>
                <div class="tc-match-side">
                  <template v-if="!fieldMatch.allRequiredMatched">
                    以下必填字段未匹配到导入表头，无法提交审核：<br />
                    <strong>{{ fieldMatch.unmatchedRequired.map(r => r.field.name).join('、') }}</strong>
                  </template>
                  <template v-else>所有必填字段均已匹配，可提交审核</template>
                </div>
              </div>

              <div class="tc-match-layout">
                <!-- 左：字段匹配结果 -->
                <div class="tc-match-list">
                  <div class="tc-match-list-head">
                    <h3>字段匹配结果</h3>
                    <p>合同标准字段与导入表头自动匹配</p>
                  </div>
                  <div class="tc-match-list-body">
                    <div
                      v-for="item in fieldMatch.results"
                      :key="item.field.code"
                      class="tc-match-item"
                      :class="item.matched ? 'is-hit' : 'is-miss'"
                    >
                      <span class="tc-match-dot">{{ item.matched ? '✓' : '✗' }}</span>
                      <span class="tc-match-name">
                        <strong>{{ item.field.name }}</strong>
                        <span>{{ item.field.code }}{{ item.matched ? ` ← ${item.sourceHeader}` : ' · 未匹配到导入表头' }}</span>
                      </span>
                      <span class="tc-match-req" :class="item.field.required ? 'is-req' : 'is-opt'">{{ item.field.required ? '必填' : '可选' }}</span>
                    </div>
                  </div>
                  <div class="tc-match-list-foot">
                    <span>已匹配 <strong class="tc-text-pass">{{ fieldMatch.matchedCount }}</strong></span>
                    <span>未匹配 <strong :class="fieldMatch.unmatchedCount > 0 ? 'tc-text-fail' : 'tc-text-pass'">{{ fieldMatch.unmatchedCount }}</strong></span>
                  </div>
                </div>

                <!-- 右：数据预览 -->
                <div class="tc-preview-panel">
                  <div class="tc-preview-head">
                    <h3>Sheet1</h3>
                    <span>共 {{ auditData.totalRows }} 行 · 显示前 {{ previewRows.length }} 行</span>
                  </div>
                  <div class="tc-preview-body">
                    <table class="tc-preview-table">
                      <thead>
                        <tr>
                          <th class="tc-col-index">#</th>
                          <th v-for="item in fieldMatch.results" :key="item.field.code" :class="{ 'is-miss': !item.matched }">
                            {{ item.field.name }} {{ item.matched ? '✓' : '✗' }}
                            <span class="tc-th-code">{{ item.field.code }}</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="(row, ri) in previewRows" :key="row.lineNo">
                          <td class="tc-row-no">{{ ri + 1 }}</td>
                          <td
                            v-for="item in fieldMatch.results"
                            :key="item.field.code"
                            :class="{ 'is-miss': !item.matched }"
                            :title="item.matched ? row.data[item.sourceIdx] || '' : ''"
                          >
                            <template v-if="item.matched && row.data[item.sourceIdx]">{{ stripAnnotation(row.data[item.sourceIdx]) }}</template>
                            <span v-else class="tc-empty-val">--</span>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div class="tc-preview-foot">
                    <span :class="fieldMatch.allRequiredMatched ? 'is-pass' : 'is-fail'">
                      {{ fieldMatch.allRequiredMatched ? '✓ 字段匹配成功，数据就绪，可点击「提交审核」开始审核' : `✗ 字段匹配失败，${fieldMatch.unmatchedRequired.length} 个必填字段未匹配到导入表头，无法提交审核` }}
                    </span>
                    <span class="tc-preview-rate">匹配率 {{ matchRate }}%</span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <div class="tc-footer-actions">
            <UiButton type="button" @click="view = 'create'">上一步</UiButton>
            <UiButton variant="primary" type="button" :disabled="!fieldMatch.allRequiredMatched" @click="submitAudit">提交审核</UiButton>
          </div>
        </template>

        <!-- ============ 视图 4：审核结果详情 ============ -->
        <template v-else-if="view === 'detail' && currentRecord">
          <section v-if="currentRecord.status !== '已完成'" class="panel">
            <div class="tc-processing">
              <div class="tc-spin" aria-hidden="true"></div>
              <h3>数据处理中，请稍等</h3>
              <p>后台正在审核 <strong>{{ currentRecord.fileName }}</strong>，审核完成后可查看详情</p>
            </div>
          </section>

          <template v-else>
            <section class="panel">
              <div class="section-head">
                <div>
                  <h2>审核结果概览</h2>
                  <p>审核完成 · 明细数据支持搜索、分页与导出</p>
                </div>
                <StatusTag :status="scoreTagStatus(currentRecord.score)" :status-map="statusTagMap" />
              </div>
              <div class="panel-pad tc-panel-flow">
                <div class="tc-file-meta">
                  <div class="tc-file-name" :title="currentRecord.fileName"><span class="tc-file-meta-key">文件</span>{{ currentRecord.fileName }}</div>
                  <div><span class="tc-file-meta-key">企业</span>{{ currentRecord.corpName }}</div>
                  <div><span class="tc-file-meta-key">报送日期</span>{{ currentRecord.submitDate }}</div>
                  <div><span class="tc-file-meta-key">操作人</span>{{ currentRecord.operator }}</div>
                </div>
                <div class="tc-summary-grid">
                  <div class="tc-summary-cell is-brand">
                    <div class="tc-s-num">{{ currentRecord.totalRows }}</div>
                    <div class="tc-s-label">总行数</div>
                  </div>
                  <div class="tc-summary-cell is-pass">
                    <div class="tc-s-num">{{ currentRecord.passRows }}</div>
                    <div class="tc-s-label">通过</div>
                  </div>
                  <div class="tc-summary-cell" :class="currentRecord.failRows > 0 ? 'is-fail' : 'is-pass'">
                    <div class="tc-s-num">{{ currentRecord.failRows }}</div>
                    <div class="tc-s-label">未通过</div>
                  </div>
                  <div class="tc-summary-cell">
                    <div class="tc-s-num" :class="scoreToneClass(passRate)">{{ passRate }}%</div>
                    <div class="tc-s-label">通过率</div>
                  </div>
                  <div class="tc-summary-cell is-warn">
                    <div class="tc-s-num" :class="scoreToneClass(currentRecord.score)">{{ currentRecord.score === null ? '--' : currentRecord.score }}</div>
                    <div class="tc-s-label">得分</div>
                  </div>
                </div>
              </div>
            </section>

            <section class="panel">
              <div class="section-head">
                <div>
                  <h2>数据明细</h2>
                  <p>{{ detailData.rows.length }} 行数据 · {{ currentRecord.passRows }} 通过 · {{ currentRecord.failRows }} 未通过</p>
                </div>
                <UiButton variant="secondary" type="button" @click="exportDetail">导出审核结果</UiButton>
              </div>
              <div class="panel-pad">
                <div class="tc-toolbar tc-detail-toolbar">
                  <div class="tc-search">
                    <UiInput v-model="detailSearch" placeholder="搜索任意字段内容…" aria-label="搜索明细数据" @input="detailPage = 1" />
                  </div>
                  <span class="tc-detail-toolbar-note">每行附加：整体审核结果 / 未通过原因 / 整改建议</span>
                </div>

                <div class="tc-detail-wrap">
                  <table class="tc-detail-table">
                    <thead>
                      <tr>
                        <th class="tc-col-index">#</th>
                        <th
                          v-for="header in detailData.headers"
                          :key="header"
                          :class="headerClass(header)"
                        >
                          <span class="tc-th-name">{{ fieldNameOf(header) }}</span>
                          <span class="tc-th-code">{{ header }}</span>
                        </th>
                        <th class="is-result tc-col-result"><span class="tc-th-name">整体审核结果</span></th>
                        <th class="is-result tc-col-reason"><span class="tc-th-name">未通过原因</span></th>
                        <th class="is-result tc-col-suggestion"><span class="tc-th-name">整改建议</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="item in pagedDetailRows" :key="item.index">
                        <td class="tc-row-no">{{ item.index + 1 }}</td>
                        <td
                          v-for="(cell, ci) in item.row.data"
                          :key="ci"
                          :title="cell"
                        >
                          <span v-if="cell">{{ stripAnnotation(cell) }}</span>
                          <span v-else class="tc-empty-val">-</span>
                        </td>
                        <td :class="item.result.hasFail ? 'is-cell-fail' : 'is-cell-pass'">
                          <StatusTag :status="item.result.hasFail ? 'unmatched' : 'matched'" :status-map="statusTagMap" />
                        </td>
                        <td class="tc-reason" :title="item.result.reasons">{{ item.result.reasons || '-' }}</td>
                        <td class="tc-sug" :title="item.result.sug">{{ item.result.sug }}</td>
                      </tr>
                      <tr v-if="!pagedDetailRows.length">
                        <td class="tc-table-empty" :colspan="detailData.headers.length + 4">暂无匹配数据</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div class="tc-pagination">
                  <span class="tc-page-info">共 {{ filteredDetailRows.length }} 条，第 {{ detailPage }} / {{ detailPageCount }} 页</span>
                  <div class="tc-page-controls">
                    <UiButton size="sm" type="button" :disabled="detailPage <= 1" @click="detailPage--">上一页</UiButton>
                    <UiButton
                      v-for="page in detailPageButtons"
                      :key="page"
                      class="tc-page-btn"
                      :class="{ 'is-active': page === detailPage }"
                      type="button"
                      @click="detailPage = page"
                    >{{ page }}</UiButton>
                    <UiButton size="sm" type="button" :disabled="detailPage >= detailPageCount" @click="detailPage++">下一页</UiButton>
                    <span class="tc-page-size">
                      每页
                      <UiSelect :model-value="detailPageSizeValue" :options="pageSizeOptions" :width="76" aria-label="每页条数" @update:model-value="onPageSizeChange" />
                      条
                    </span>
                  </div>
                </div>
              </div>
            </section>
          </template>
        </template>
      </div>
    </main>

    <!-- 异步审核进度浮卡 -->
    <div v-if="processing" class="tc-progress-card" role="status" aria-live="polite">
      <div class="tc-progress-title">{{ processing.stage }}</div>
      <div class="tc-progress-file" :title="processing.fileName">{{ processing.fileName }}</div>
      <div class="tc-progress-bar"><i :style="{ width: `${processing.pct}%` }"></i></div>
      <div class="tc-progress-meta"><span>后台审核中</span><span class="tc-progress-pct">{{ processing.pct }}%</span></div>
    </div>

    <!-- 机器人挂载点（本地规则回答，不耗 FastGPT 额度） -->
    <div ref="botRoot" data-bot-key="treasury-check"></div>

    <ToastNotice :visible="toastVisible" :text="toastText" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import AgentRail from '../components/AgentRail.vue';
import AgentBackButton from '../components/AgentBackButton.vue';
import StatusTag from '../components/common/StatusTag.vue';
import ToastNotice from '../components/ToastNotice.vue';
import UiButton from '../components/ui/UiButton.vue';
import UiDatePicker from '../components/ui/UiDatePicker.vue';
import UiInput from '../components/ui/UiInput.vue';
import UiSelect from '../components/ui/UiSelect.vue';
import { useAgentBot } from '../composables/useAgentBot';
import { useAgentPlatform } from '../composables/useAgentPlatform';
import { useToast } from '../composables/useToast';
import { v2BotConfigs } from '../bot/v2-bot-configs';
import {
  buildDetailCsv,
  buildSampleAuditData,
  CONTRACT_FIELDS,
  createAuditRecord,
  detailDataOf,
  FILE_NAMING_RULE,
  finalizeAuditRecord,
  loadAuditRecords,
  MAX_FILE_SIZE,
  parseCsvContent,
  performFieldMatching,
  saveAuditRecords,
  validateFile,
  validateFileName,
  type AuditData,
  type AuditRecord,
  type FieldMatchResult,
  type RowResult
} from '../services/treasury/treasury-audit';
import { answerTreasuryQuestion } from '../services/treasury/treasury-check-ai';
import '../styles/base.css';
import '../styles/treasury-check.css';

/* ---------- 工具 ---------- */
const toastController = useToast();
const toastVisible = computed<boolean>(() => Boolean(toastController.visible.value));
const toastText = computed<string>(() => String(toastController.text.value || ''));
const toast = toastController.show;
const { user } = useAgentPlatform();

const ISSUE_PREVIEW_LIMIT = 20;
const PREVIEW_ROW_LIMIT = 8;

const revealed = ref(false);
const botRoot = ref<HTMLElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);

/* ---------- 视图状态机 ---------- */
type AuditView = 'list' | 'create' | 'review' | 'detail';
const view = ref<AuditView>('list');
const pageTitle = computed(() => ({
  list: '司库核对',
  create: '司库核对 · 新增数据审核',
  review: '司库核对 · 文档解析审阅',
  detail: '司库核对 · 审核结果'
}[view.value]));

/* ---------- 审核记录 ---------- */
const records = ref<AuditRecord[]>(loadAuditRecords());
const tab = ref<'contract' | 'vat'>('contract');
const searchKw = ref('');
const filterStatus = ref('');
const filterDate = ref('');
const statusFilterOptions = [
  { value: '', label: '全部' },
  { value: '已完成', label: '已完成' },
  { value: '审核中', label: '审核中' }
];
const pageSizeOptions = [
  { value: '10', label: '10' },
  { value: '20', label: '20' },
  { value: '50', label: '50' }
];
const statusTagMap = {
  completed: { label: '已完成', color: '#039855' },
  processing: { label: '审核中', color: '#DC6803' },
  ready: { label: '已就绪', color: '#039855' },
  invalid: { label: '命名未通过', color: '#D92D20' },
  pending: { label: '待上传', color: '#667085' },
  contract: { label: '合同数据', color: '#3370FF' },
  matched: { label: '通过', color: '#039855' },
  unmatched: { label: '未通过', color: '#D92D20' },
  needsFix: { label: '需整改', color: '#DC6803' }
};

const contractCount = computed(() => records.value.filter(r => r.tableName === '合同').length);
const vatCount = computed(() => records.value.filter(r => r.tableName === '增值税发票').length);
const tabRecords = computed(() => records.value.filter(r => (tab.value === 'contract' ? r.tableName === '合同' : r.tableName === '增值税发票')));
const completedCount = computed(() => tabRecords.value.filter(r => r.status === '已完成').length);
const processingCount = computed(() => tabRecords.value.filter(r => r.status === '审核中').length);
const avgScore = computed(() => {
  const scored = tabRecords.value.filter(r => r.score !== null);
  if (!scored.length) return '--';
  return (scored.reduce((sum, r) => sum + (r.score || 0), 0) / scored.length).toFixed(1);
});
const avgScoreClass = computed(() => {
  if (avgScore.value === '--') return '';
  const score = Number(avgScore.value);
  return score >= 90 ? 'is-pass' : score >= 70 ? 'is-warn' : 'is-risk';
});

const filteredRecords = computed(() => {
  const kw = searchKw.value.trim().toLowerCase();
  return tabRecords.value.filter(r => {
    if (kw && !r.fileName.toLowerCase().includes(kw) && !r.corpName.toLowerCase().includes(kw)) return false;
    if (filterStatus.value && r.status !== filterStatus.value) return false;
    if (filterDate.value && r.submitDate !== filterDate.value) return false;
    return true;
  });
});

function switchTab(next: 'contract' | 'vat') {
  tab.value = next;
  searchKw.value = '';
  filterStatus.value = '';
  filterDate.value = '';
}

function scoreTagStatus(score: number | null): keyof typeof statusTagMap {
  if (score === null) return 'processing';
  return score >= 90 ? 'matched' : score >= 70 ? 'needsFix' : 'unmatched';
}

function scoreToneClass(score: number | null): string {
  if (score === null) return 'tc-tone-muted';
  return score >= 90 ? 'tc-tone-pass' : score >= 70 ? 'tc-tone-warn' : 'tc-tone-fail';
}

/* ---------- 上传（步骤 1） ---------- */
interface UploadedFile {
  name: string;
  size: string;
  nameCheck: boolean;
  rows: number;
}
const uploadedFile = ref<UploadedFile | null>(null);
const auditData = ref<AuditData | null>(null);
const fieldMatch = ref<FieldMatchResult | null>(null);
const dragOver = ref(false);

const canGoReview = computed(() => Boolean(uploadedFile.value?.nameCheck && auditData.value));
const allNameCheckPassed = computed(() => Boolean(uploadedFile.value?.nameCheck));
const visibleIssues = computed(() => (auditData.value?.validation.issues || []).slice(0, ISSUE_PREVIEW_LIMIT));

function startNewAudit() {
  uploadedFile.value = null;
  auditData.value = null;
  fieldMatch.value = null;
  view.value = 'create';
}

function backToList() {
  view.value = 'list';
}

function removeFile() {
  uploadedFile.value = null;
  auditData.value = null;
  fieldMatch.value = null;
}

function onDrop(event: DragEvent) {
  dragOver.value = false;
  const file = event.dataTransfer?.files?.[0];
  if (file) readFile(file);
}

function onFileSelect(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) readFile(file);
}

function readFile(file: File) {
  if (!file.name.toLowerCase().endsWith('.csv')) {
    toast('仅支持 CSV 格式文件');
    return;
  }
  if (file.size > MAX_FILE_SIZE) {
    toast('文件大小不能超过 50MB');
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result !== 'string') return;
    const { headers, rows } = parseCsvContent(reader.result);
    if (!headers.length || !rows.length) {
      toast('文件内容为空或缺少数据行');
      return;
    }
    const validation = validateFile(file.name, headers, rows);
    auditData.value = { fileName: file.name, headers, rows, totalRows: rows.length, validation };
    uploadedFile.value = {
      name: file.name,
      size: `${(file.size / 1024).toFixed(1)} KB`,
      nameCheck: validateFileName(file.name).pass,
      rows: rows.length
    };
    fieldMatch.value = null;
    if (!uploadedFile.value.nameCheck) toast(`文件命名不符合「${FILE_NAMING_RULE}」规范`);
  };
  reader.readAsText(file, 'UTF-8');
}

function loadSample() {
  const sample = buildSampleAuditData();
  auditData.value = sample;
  uploadedFile.value = {
    name: sample.fileName,
    size: '2.5 KB',
    nameCheck: true,
    rows: sample.totalRows
  };
  fieldMatch.value = null;
  toast('示例数据加载成功，可进入下一步');
}

/* ---------- 字段匹配（步骤 2） ---------- */
const previewRows = computed(() => (auditData.value?.rows || []).slice(0, PREVIEW_ROW_LIMIT));
const matchRate = computed(() => {
  const mr = fieldMatch.value;
  return mr && mr.totalCount > 0 ? Math.round((mr.matchedCount / mr.totalCount) * 100) : 0;
});

function stripAnnotation(value: string): string {
  return String(value).replace(/\(.*\)/, '') || value;
}

function goReview() {
  if (!canGoReview.value || !auditData.value) {
    toast('请先完成资料上传并通过命名校验');
    return;
  }
  if (!fieldMatch.value) fieldMatch.value = performFieldMatching(auditData.value.headers);
  view.value = 'review';
}

/* ---------- 提交审核与异步进度 ---------- */
const currentRecord = ref<AuditRecord | null>(null);
const processing = ref<{ recordId: string; fileName: string; pct: number; stage: string } | null>(null);
const progressTimers: number[] = [];

const AUDIT_STAGES = [
  { pct: 20, stage: '数据解析中', delay: 800 },
  { pct: 45, stage: '字段映射校验', delay: 1000 },
  { pct: 70, stage: '规则引擎审核', delay: 1200 },
  { pct: 90, stage: '生成审核报告', delay: 800 },
  { pct: 100, stage: '完成', delay: 400 }
];

function submitAudit() {
  if (!auditData.value || !fieldMatch.value?.allRequiredMatched) return;
  const record = createAuditRecord(auditData.value, user.value.displayName || '管理员');
  records.value = [record, ...records.value];
  saveAuditRecords(records.value);
  currentRecord.value = record;
  detailSearch.value = '';
  detailPage.value = 1;
  detailPageSize.value = 10;
  view.value = 'detail';
  toast('提交审核成功，后台审核中');
  simulateAsyncAudit(record.id, record.fileName);
}

function simulateAsyncAudit(recordId: string, fileName: string) {
  clearProgressTimers();
  let elapsed = 0;
  AUDIT_STAGES.forEach(stage => {
    elapsed += stage.delay;
    const timer = window.setTimeout(() => {
      processing.value = { recordId, fileName, pct: stage.pct, stage: stage.stage };
      if (stage.pct === 100) completeAudit(recordId, fileName);
    }, elapsed);
    progressTimers.push(timer);
  });
}

function completeAudit(recordId: string, fileName: string) {
  const target = records.value.find(r => r.id === recordId);
  if (target) {
    const done = finalizeAuditRecord(target);
    records.value = records.value.map(r => (r.id === recordId ? done : r));
    saveAuditRecords(records.value);
    if (currentRecord.value?.id === recordId) currentRecord.value = done;
    toast(`审核完成：${fileName} · 得分 ${done.score}`);
  }
  const timer = window.setTimeout(() => {
    if (processing.value?.recordId === recordId) processing.value = null;
  }, 600);
  progressTimers.push(timer);
}

function clearProgressTimers() {
  progressTimers.splice(0).forEach(timer => window.clearTimeout(timer));
}

/* ---------- 详情（视图 4） ---------- */
const detailSearch = ref('');
const detailPage = ref(1);
const detailPageSize = ref(10);
const detailPageSizeValue = computed(() => String(detailPageSize.value));

function onPageSizeChange(value: string): void {
  detailPageSize.value = Number(value);
  detailPage.value = 1;
}

const detailData = computed(() => (currentRecord.value ? detailDataOf(currentRecord.value) : { headers: [], rows: [], results: [] as RowResult[] }));
const passRate = computed(() => {
  const record = currentRecord.value;
  if (!record || !record.totalRows) return 0;
  return Math.round((record.passRows / record.totalRows) * 1000) / 10;
});

function fieldNameOf(header: string): string {
  return CONTRACT_FIELDS.find(f => f.code === header)?.name || '未知字段';
}
function headerClass(header: string): string {
  const field = CONTRACT_FIELDS.find(f => f.code === header);
  if (!field) return '';
  return field.strong ? 'is-strong' : 'is-weak';
}

interface DetailRowItem {
  index: number;
  row: { lineNo: number; data: string[] };
  result: RowResult;
}

const filteredDetailRows = computed<DetailRowItem[]>(() => {
  const kw = detailSearch.value.trim().toLowerCase();
  const { rows, results } = detailData.value;
  const items = rows.map((row, index) => ({ index, row, result: results[index] || { hasFail: false, reasons: '', sug: '数据符合规范要求' } }));
  if (!kw) return items;
  return items.filter(item => {
    const text = `${item.row.data.join(' ')} ${item.result.reasons} ${item.result.sug} ${item.index + 1}`.toLowerCase();
    return text.includes(kw);
  });
});

const detailPageCount = computed(() => Math.max(1, Math.ceil(filteredDetailRows.value.length / detailPageSize.value)));
const pagedDetailRows = computed<DetailRowItem[]>(() => {
  const start = (detailPage.value - 1) * detailPageSize.value;
  return filteredDetailRows.value.slice(start, start + detailPageSize.value);
});
const detailPageButtons = computed(() => {
  const total = detailPageCount.value;
  const current = detailPage.value;
  let start = Math.max(1, current - 2);
  const end = Math.min(total, start + 4);
  start = Math.max(1, end - 4);
  const pages: number[] = [];
  for (let p = start; p <= end; p++) pages.push(p);
  return pages;
});

function viewRecord(record: AuditRecord) {
  currentRecord.value = record;
  detailSearch.value = '';
  detailPage.value = 1;
  detailPageSize.value = 10;
  view.value = 'detail';
}

/* ---------- 导出 ---------- */
function downloadCsv(fileName: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function exportDetail() {
  if (!currentRecord.value) return;
  const csv = buildDetailCsv(detailData.value);
  downloadCsv(`审核结果_${currentRecord.value.fileName.replace('.csv', '')}_${Date.now()}.csv`, csv);
  toast('审核结果已导出');
}

function exportHistory() {
  const escapeCell = (value: string | number | null) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const lines = filteredRecords.value.map((r, i) => [
    i + 1, escapeCell(r.fileName), escapeCell(r.corpName), r.submitDate, r.totalRows,
    r.status === '已完成' ? r.passRows : '--', r.status === '已完成' ? r.failRows : '--',
    r.score === null ? '--' : r.score, r.status, escapeCell(r.operator), escapeCell(r.uploadTime)
  ].join(','));
  const csv = '﻿' + ['序号,文件名,央企名称,报送日期,数据行数,通过,未通过,得分,审核状态,操作人,操作时间', ...lines].join('\n');
  downloadCsv(`审核记录_${Date.now()}.csv`, csv);
  toast('审核记录已导出');
}

/* ---------- 机器人（本地规则应答） ---------- */
const treasuryBot = useAgentBot({
  botKey: 'treasury-check',
  root: botRoot,
  autoMount: false,
  getConfig: () => v2BotConfigs['treasury-check'],
  buildConfig: baseConfig => ({
    ...baseConfig,
    quickActions: [
      { label: '合同类型代码有哪些合法值？', type: 'prompt' },
      { label: '文件命名有什么要求？', type: 'prompt' },
      { label: '哪些字段是必填的？', type: 'prompt' },
      { label: '审核得分怎么计算？', type: 'prompt' }
    ]
  }),
  send: (text, { runtime }) => {
    const loading = runtime.appendMessage('正在查询审核规则…', 'bot');
    window.setTimeout(() => {
      loading.remove();
      runtime.appendMessage(answerTreasuryQuestion(text), 'bot');
    }, 300);
  },
  onError: error => console.error('[TreasuryCheckView] 机器人挂载失败：', error)
});

onMounted(() => {
  requestAnimationFrame(() => { revealed.value = true; });
  treasuryBot.mount();
});

onBeforeUnmount(() => {
  clearProgressTimers();
  treasuryBot.destroy();
});
</script>

<style scoped>
.tc-inline-code {
  font-family: var(--mono);
  font-size: 10px;
  color: var(--brand-deep);
  background: var(--brand-faint);
  border-radius: var(--r-ctrl);
  padding: 1px 5px;
}
</style>
