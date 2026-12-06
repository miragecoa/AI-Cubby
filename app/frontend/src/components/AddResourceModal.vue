<template>
  <Teleport to="body">
    <div v-if="modelValue" class="overlay" @mousedown.self="!submitting && close()">
      <div class="modal" @dragover.prevent @drop.prevent="onDrop">

        <!-- 标题栏 -->
        <div class="modal-header">
          <span class="modal-title">{{ t('addModal.title') }}</span>
          <button class="close-btn" :disabled="submitting" @click="close" v-html="closeIcon" />
        </div>

        <!-- 模式切换标签 -->
        <div class="mode-tabs">
          <button
            v-for="tab in modeTabs" :key="tab.key"
            class="mode-tab" :class="{ active: mode === tab.key }"
            :disabled="submitting"
            @click="mode = tab.key"
          >
            <AppWindow v-if="tab.key === 'installed-apps'" class="mode-tab-icon" aria-hidden="true" />
            <span v-else class="mode-tab-icon" v-html="tab.icon" />{{ tab.label }}
          </button>
        </div>

        <!-- ====== 新建文档模式 ====== -->
        <template v-if="mode === 'document'">
          <div class="document-create-body">
            <div class="document-create-intro">
              <span class="document-create-icon" v-html="documentIcon" />
              <div>
                <strong>{{ t('library.documents.modalTitle') }}</strong>
                <p>{{ t('library.documents.createCardHint') }}</p>
              </div>
            </div>
            <div class="document-create-types">
              <button
                v-for="opt in documentCreateOptions"
                :key="opt.kind"
                type="button"
                class="document-type-option"
                :class="{ active: documentKind === opt.kind }"
                @click="documentKind = opt.kind"
              >
                <span class="document-type-icon" v-html="opt.icon" />
                <span class="document-type-copy"><strong>{{ opt.label }}</strong><small>{{ opt.desc }}</small></span>
              </button>
            </div>
            <input
              v-model="documentTitle"
              class="document-title-input"
              :placeholder="t('library.documents.titlePlaceholder')"
              @keydown.enter.prevent="createDocument"
            />
          </div>
          <div class="modal-footer">
            <span v-if="errorMsg" class="error-msg">{{ errorMsg }}</span>
            <div class="footer-actions">
              <button class="btn-cancel" @click="close">{{ t('common.cancel') }}</button>
              <button class="btn-add" :disabled="submitting" @click="createDocument">
                {{ submitting ? t('library.documents.creating') : t('library.confirmBtn') }}
              </button>
            </div>
          </div>
        </template>

        <!-- ====== 网页模式 ====== -->
        <template v-if="mode === 'webpage'">
          <div class="modal-body">
            <div class="left-col">
              <div class="web-favicon-preview">
                <img v-if="webFavicon" :src="webFavicon" class="web-favicon-img" />
                <div v-else-if="webFaviconLoading" class="web-favicon-placeholder">
                  <span style="opacity:.5">{{ t('addModal.webpage.fetching') }}</span>
                </div>
                <div v-else class="web-favicon-placeholder">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="48" height="48"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
                  <span style="margin-top:8px;font-size:12px;opacity:.4">{{ t('addModal.webpage.autoIconHint') }}</span>
                </div>
              </div>
            </div>
            <div class="right-col">
              <div class="field-row">
                <label class="field-label">URL</label>
                <input v-model="webForm.url" class="field-input" placeholder="https://example.com" />
              </div>
              <div class="field-row">
                <label class="field-label">{{ t('addModal.webpage.titleLabel') }}</label>
                <input v-model="webForm.title" class="field-input" :placeholder="t('addModal.webpage.titlePlaceholder')" />
              </div>

              <div class="field-row align-start">
                <label class="field-label">{{ t('detail.tags') }}</label>
                <div class="tags-area">
                  <div v-if="filteredTags.length" class="tag-chips">
                    <button
                      v-for="tag in filteredTags"
                      :key="tag.id"
                      class="tag-chip"
                      :class="{ selected: selectedTagIds.includes(tag.id) }"
                      @mousedown.prevent="toggleTag(tag.id)"
                    >
                      {{ tag.name }}<span v-if="tag.count" class="tag-count">{{ tag.count }}</span>
                    </button>
                  </div>
                  <div v-else-if="allTags.length && newTagInput.trim()" class="tag-chips-empty">{{ t('addModal.tags.noMatch') }}</div>
                  <div class="new-tag-row">
                    <input
                      :value="newTagInput"
                      class="new-tag-input"
                      :placeholder="t('addModal.tags.placeholder')"
                      @input="newTagInput = ($event.target as HTMLInputElement).value"
                      @keydown.enter.prevent="createAndAddTag"
                      @blur="createAndAddTag"
                    />
                    <Transition name="fade-in">
                      <div v-if="newTagInput.trim()" class="tag-enter-badge">
                        {{ t('detail.tagEnterTip') }}
                      </div>
                    </Transition>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="modal-footer">
            <span v-if="errorMsg" class="error-msg">{{ errorMsg }}</span>
            <div class="footer-actions">
              <button v-if="pendingOverwrite" class="btn-add" style="background:#f59e0b" @click="confirmOverwrite" :disabled="submitting">{{ t('addModal.btnOverwrite') }}</button>
              <button class="btn-cancel" @click="close">{{ t('common.cancel') }}</button>
              <button
                class="btn-add"
                :disabled="!canSubmitCurrent || submitting"
                @click="submitCurrent"
              >{{ submitting ? t('addModal.webpage.fetching') : t('addModal.webpage.add') }}</button>
            </div>
          </div>
        </template>

        <!-- ====== 文件 / 文件夹 ====== -->
        <template v-if="mode === 'file'">
          <div class="modal-body">

            <!-- 左栏 -->
            <div class="left-col">
              <div
                class="drop-zone"
                :class="{ 'has-file': !!form.file_path, 'drag-over': isDragOver }"
                @click="pickFile"
                @dragover.prevent="isDragOver = true"
                @dragleave.prevent="isDragOver = false"
                @drop.prevent="onDrop"
              >
                <template v-if="form.file_path">
                  <img
                    v-if="previewSrc"
                    class="dz-img"
                    :class="{ 'is-icon': form.type === 'app' }"
                    :src="previewSrc"
                  />
                  <div v-else-if="previewLoading" class="dz-center">
                    <div class="spinner" />
                  </div>
                  <div v-else class="dz-center">
                    <span class="dz-type-icon" v-html="currentTypeIcon" />
                  </div>
                </template>
                <template v-else>
                  <span class="dz-upload-icon" v-html="uploadIcon" />
                  <span class="dz-text">{{ t('addModal.file.dragHint') }}</span>
                  <span class="dz-hint">{{ t('addModal.file.orBrowse') }}</span>
                  <div class="file-choice-actions" @click.stop>
                    <button type="button" class="file-choice-btn" @click="pickFile">
                      <span v-html="uploadIcon" />{{ t('addModal.file.chooseFile') }}
                    </button>
                    <button type="button" class="file-choice-btn" @click="pickFolder">
                      <span v-html="folderIcon" />{{ t('addModal.file.chooseFolder') }}
                    </button>
                  </div>
                </template>
              </div>
              <div class="path-row">
                <input
                  v-model="form.file_path"
                  class="path-input"
                  :placeholder="t('addModal.file.placeholder')"
                  @change="onPathChange"
                />
                <button class="browse-btn" @click.stop="pickFile" v-html="folderIcon" :title="t('addModal.file.browse')" />
              </div>
            </div>

            <!-- 右栏：表单字段（共用） -->
            <div class="right-col">
              <div class="field-row">
                <label class="field-label">{{ t('detail.name') }}</label>
                <input v-model="currentForm.title" class="field-input" :placeholder="t('addModal.file.titlePlaceholder')" />
              </div>

              <div class="field-row">
                <label class="field-label">{{ t('detail.type') }}</label>
                <select v-model="currentForm.type" class="field-select">
                  <option v-for="ty in TYPES" :key="ty.value" :value="ty.value">{{ ty.label }}</option>
                </select>
              </div>

              <div class="field-row align-start">
                <label class="field-label">{{ t('addModal.file.descLabel') }}</label>
                <textarea
                  v-model="currentForm.note"
                  class="field-textarea"
                  :placeholder="t('addModal.file.notePlaceholder')"
                  rows="2"
                />
              </div>

              <div class="field-row align-start">
                <label class="field-label">{{ t('detail.tags') }}</label>
                <div class="tags-area">
                  <div v-if="filteredTags.length" class="tag-chips">
                    <button
                      v-for="tag in filteredTags"
                      :key="tag.id"
                      class="tag-chip"
                      :class="{ selected: selectedTagIds.includes(tag.id) }"
                      @mousedown.prevent="toggleTag(tag.id)"
                    >
                      {{ tag.name }}<span v-if="tag.count" class="tag-count">{{ tag.count }}</span>
                    </button>
                  </div>
                  <div v-else-if="allTags.length && newTagInput.trim()" class="tag-chips-empty">{{ t('addModal.tags.noMatch') }}</div>
                  <div class="new-tag-row">
                    <input
                      :value="newTagInput"
                      class="new-tag-input"
                      :placeholder="t('addModal.tags.placeholder')"
                      @input="newTagInput = ($event.target as HTMLInputElement).value"
                      @keydown.enter.prevent="createAndAddTag"
                      @blur="createAndAddTag"
                    />
                    <Transition name="fade-in">
                      <div v-if="newTagInput.trim()" class="tag-enter-badge">
                        {{ t('detail.tagEnterTip') }}
                      </div>
                    </Transition>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- 底部操作栏 -->
          <div class="modal-footer">
            <span v-if="errorMsg" class="error-msg">{{ errorMsg }}</span>
            <div class="footer-actions">
              <button v-if="pendingOverwrite" class="btn-add" style="background:#f59e0b" @click="confirmOverwrite" :disabled="submitting">{{ t('addModal.btnOverwrite') }}</button>
              <button class="btn-cancel" @click="close">{{ t('common.cancel') }}</button>
              <button
                class="btn-add"
                :disabled="!canSubmitCurrent || submitting"
                @click="submitCurrent"
              >{{ submitting ? t('addModal.file.adding') : t('addModal.file.add') }}</button>
            </div>
          </div>
        </template>

        <template v-if="mode === 'installed-apps'">
          <div class="modal-body-full installed-app-body" :aria-busy="installedLoading || submitting">
            <div class="scan-header">
              <div class="scan-path-row">
                <input v-model="installedQuery" type="search" class="scan-path-input installed-app-search"
                  :placeholder="t('addModal.installed.search')" :aria-label="t('addModal.installed.search')" />
                <button class="scan-pick-btn installed-app-refresh" type="button" @click="loadInstalledApps"
                  :disabled="installedLoading || submitting" :title="t('addModal.installed.refresh')"
                  :aria-label="t('addModal.installed.refresh')"><RefreshCw :size="15" /></button>
              </div>
            </div>
            <div v-if="installedLoading" class="scan-center" role="status">
              <div class="spinner" />
              <span class="scan-center-text">{{ t('addModal.installed.loading') }}</span>
            </div>
            <div v-else-if="filteredInstalledApps.length" class="scan-file-list">
              <label v-for="app in filteredInstalledApps" :key="app.key" class="scan-file-row">
                <input v-model="installedSelected" :value="app.key" type="checkbox" class="scan-checkbox" :disabled="submitting" />
                <span class="scan-file-name installed-app-name" :title="app.title">{{ app.title }}</span>
                <span v-if="app.appId" class="scan-file-path" :title="app.appId">{{ app.appId.split('_')[0] }}</span>
              </label>
            </div>
            <div v-else-if="!installedError" class="scan-center" role="status">
              <span class="scan-center-text">{{ t(installedApps.length ? 'addModal.installed.noMatch' : 'addModal.installed.empty') }}</span>
            </div>
          </div>
          <div class="modal-footer">
            <span v-if="installedError" class="error-msg" role="alert">{{ installedError }}</span>
            <div class="footer-actions">
              <button class="btn-cancel" :disabled="submitting" @click="close">{{ t('common.cancel') }}</button>
              <button class="btn-add" :disabled="!installedSelected.length || installedLoading || submitting" @click="importInstalledApps">
                {{ submitting ? t('addModal.scan.importing') : `${t('addModal.scan.import')} (${installedSelected.length})` }}
              </button>
            </div>
          </div>
        </template>

        <!-- ====== 扫描目录模式 ====== -->
        <template v-if="mode === 'scan-dir'">
          <div class="modal-body-full">
            <div class="scan-header">
              <div class="scan-path-row">
                <input
                  :value="scanDirPath"
                  class="scan-path-input"
                  :placeholder="t('addModal.scan.dirPlaceholder')"
                  readonly
                />
                <button class="scan-pick-btn" @click="pickScanDir" :disabled="scanDirLoading">
                  {{ scanDirLoading ? t('addModal.scan.scanning') : t('addModal.scan.dirLabel') }}
                </button>
              </div>
              <div v-if="scanResults.length" class="scan-stats">
                <div class="scan-type-tabs">
                  <button
                    class="scan-type-tab" :class="{ active: scanTypeFilter === 'all' }"
                    @click="clickTypeTab('all')"
                  >
                    <span class="tab-check" :class="typeSelectionState('all')" />
                    {{ t('addModal.scan.all') }} {{ scanResults.length }}
                  </button>
                  <button
                    v-for="typeTab in scanTypeTabs" :key="typeTab"
                    class="scan-type-tab" :class="{ active: scanTypeFilter === typeTab }"
                    @click="clickTypeTab(typeTab)"
                  >
                    <span class="tab-check" :class="typeSelectionState(typeTab)" />
                    {{ typeLabel(typeTab) }} {{ scanTypeCounts[typeTab] }}
                  </button>
                </div>
                <button class="scan-toggle-all" @click="toggleScanSelectAll">
                  {{ scanAllSelected ? t('addModal.scan.deselectAll') : t('addModal.scan.selectAll') }}
                </button>
              </div>
            </div>

            <div v-if="scanDirLoading" class="scan-center">
              <div class="spinner" />
              <span class="scan-center-text">{{ t('addModal.scan.scanning') }}</span>
            </div>
            <div v-else-if="filteredScanResults.length" class="scan-file-list">
              <label
                v-for="file in filteredScanResults" :key="file.path"
                class="scan-file-row" :class="{ selected: file.selected }"
              >
                <input type="checkbox" v-model="file.selected" class="scan-checkbox" />
                <span class="scan-type-badge" :class="'type-' + file.type">{{ typeLabel(file.type) }}</span>
                <span class="scan-file-name" :title="file.name">{{ file.name }}</span>
                <span class="scan-file-path" :title="file.path">{{ relativePath(file.path) }}</span>
              </label>
            </div>
            <div v-else-if="scanDirPath && !scanDirLoading" class="scan-center">
              <span class="scan-center-text">{{ scanResults.length ? t('addModal.scan.emptyType') : t('addModal.scan.noFiles') }}</span>
            </div>
            <div v-else class="scan-center" :class="{ 'drag-over': isDragOver }"
              @dragover.prevent="isDragOver = true"
              @dragleave.prevent="isDragOver = false"
            >
              <span class="dz-upload-icon" v-html="scanDirIcon" />
              <span class="scan-center-text">{{ t('addModal.scan.dirDragHint') }}</span>
            </div>
          </div>

          <div class="modal-footer">
            <span v-if="scanSelectedCount > 0" class="footer-hint">{{ t('addModal.scan.found', { n: scanSelectedCount }) }}</span>
            <div class="footer-actions">
              <button class="btn-cancel" @click="close">{{ t('addModal.scan.cancel') }}</button>
              <button
                class="btn-add"
                :disabled="scanSelectedCount === 0 || submitting"
                @click="importScanned"
              >{{ submitting ? t('addModal.scan.importing') : `${t('addModal.scan.import')} (${scanSelectedCount})` }}</button>
            </div>
          </div>
        </template>

      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { AppWindow, RefreshCw } from '@lucide/vue'
import { match as pinyinMatch } from 'pinyin-pro'
import type { ResourceType } from '../stores/resources'
import { useResourceStore } from '../stores/resources'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps<{
  modelValue: boolean
  defaultType?: ResourceType
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  added: [resource: object]
  'document-created': [payload: { resource: object; kind: DocumentCreateKind }]
}>()

const store = useResourceStore()

// ── 模式 ─────────────────────────────────────────────────
type DocumentCreateKind = 'note' | 'txt' | 'csv' | 'docx' | 'xlsx' | 'pptx'
const mode = ref<'document' | 'file' | 'installed-apps' | 'scan-dir' | 'webpage'>('file')

const modeTabs = computed(() => [
  { key: 'document' as const, label: t('addModal.tabs.document'), icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M8 13h8M8 17h6"/></svg>` },
  { key: 'file' as const,     label: t('addModal.tabs.fileOrFolder'), icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M4 18.5V20a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.5"/></svg>` },
  { key: 'scan-dir' as const, label: t('addModal.tabs.scanDir'),    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="9" y1="14" x2="15" y2="14"/><line x1="12" y1="11" x2="12" y2="17"/></svg>` },
  { key: 'webpage' as const,  label: t('addModal.tabs.webpage'),    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>` },
  { key: 'installed-apps' as const, label: t('addModal.installed.title'), icon: '' },
])

// ── 类型映射 ────────────────────────────────────────────
const EXT_TYPE_MAP: Record<string, ResourceType> = {
  '.mp4': 'video', '.mkv': 'video', '.avi': 'video', '.mov': 'video',
  '.wmv': 'video', '.flv': 'video', '.webm': 'video', '.m4v': 'video',
  '.jpg': 'image', '.jpeg': 'image', '.png': 'image', '.gif': 'image',
  '.webp': 'image', '.bmp': 'image', '.tiff': 'image', '.avif': 'image',
  '.mp3': 'music', '.wav': 'music', '.flac': 'music', '.aac': 'music',
  '.ogg': 'music', '.m4a': 'music', '.wma': 'music', '.ape': 'music',
  '.exe': 'app', '.lnk': 'app', '.msi': 'app',
  '.cbz': 'comic', '.cbr': 'comic', '.cb7': 'comic',
  '.epub': 'novel', '.mobi': 'novel',
  '.doc': 'document', '.docx': 'document', '.xls': 'document', '.xlsx': 'document',
  '.ppt': 'document', '.pptx': 'document', '.pdf': 'document', '.txt': 'document',
  '.csv': 'document', '.rtf': 'document',
}

const TYPE_ICONS: Record<string, string> = {
  image: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>`,
  game:  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M6 12h4M8 10v4"/><circle cx="15.5" cy="11.5" r=".6" fill="currentColor"/><circle cx="17.5" cy="13.5" r=".6" fill="currentColor"/><path d="M21 12c0 5-2.5 8-9 8S3 17 3 12 5.5 4 12 4s9 3 9 8z"/></svg>`,
  app:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18"/><circle cx="7" cy="7" r=".8" fill="currentColor"/><circle cx="10" cy="7" r=".8" fill="currentColor"/></svg>`,
  folder: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`,
  video: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3V10z"/></svg>`,
  comic: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="3" y="3" width="8" height="11" rx="1"/><rect x="13" y="3" width="8" height="11" rx="1"/><rect x="3" y="16" width="8" height="5" rx="1"/><rect x="13" y="16" width="8" height="5" rx="1"/></svg>`,
  music: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
  novel: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
  document: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>`,
}

const TYPES = computed(() => [
  { value: 'game',     label: t('resource.types.game') },
  { value: 'app',      label: t('resource.types.app') },
  { value: 'image',    label: t('resource.types.image') },
  { value: 'video',    label: t('resource.types.video') },
  { value: 'music',    label: t('resource.types.music') },
  { value: 'comic',    label: t('resource.types.comic') },
  { value: 'novel',    label: t('resource.types.novel') },
  { value: 'document', label: t('resource.types.document') },
  { value: 'folder',   label: t('resource.types.folder') },
])

const documentKind = ref<DocumentCreateKind>('note')
const documentTitle = ref('')
const documentIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h6"/></svg>`
const noteIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 4h16v16H4z"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>`
const sheetIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 3h16v18H4z"/><path d="M4 9h16M4 15h16M10 3v18M16 3v18"/></svg>`
const slideIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 5h16v12H4z"/><path d="M9 21h6M12 17v4"/><path d="M8 9h8M8 12h5"/></svg>`
const documentCreateOptions = computed(() => [
  { kind: 'note' as const, label: t('library.documents.localNote'), desc: t('library.documents.localNoteDesc'), icon: noteIcon },
  { kind: 'txt' as const, label: '.txt', desc: t('library.documents.textDesc'), icon: documentIcon },
  { kind: 'docx' as const, label: '.docx', desc: t('library.documents.wordDesc'), icon: documentIcon },
  { kind: 'xlsx' as const, label: '.xlsx', desc: t('library.documents.excelDesc'), icon: sheetIcon },
  { kind: 'pptx' as const, label: '.pptx', desc: t('library.documents.pptDesc'), icon: slideIcon },
  { kind: 'csv' as const, label: '.csv', desc: t('library.documents.csvDesc'), icon: sheetIcon },
])

// ── 单个文件模式状态 ────────────────────────────────────
const form = ref({ file_path: '', title: '', type: 'app' as ResourceType, note: '' })
const selectedTagIds = ref<number[]>([])
const newTagInput = ref('')
const allTags = ref<{ id: number; name: string; count: number }[]>([])
const filteredTags = computed(() => {
  const q = newTagInput.value.trim().toLowerCase()
  if (!q) return allTags.value
  return allTags.value.filter(t =>
    t.name.toLowerCase().includes(q) || pinyinMatch(t.name, q) !== null
  )
})
const errorMsg = ref('')
const pendingOverwrite = ref<{ resource: any; mode: 'file' | 'webpage' } | null>(null)
const submitting = ref(false)
const isDragOver = ref(false)

const installedApps = ref<Awaited<ReturnType<typeof window.api.monitor.listInstalledApps>>>([])
const installedSelected = ref<string[]>([])
const installedQuery = ref('')
const installedLoading = ref(false)
const installedError = ref('')
const filteredInstalledApps = computed(() => {
  const query = installedQuery.value.trim().toLowerCase()
  return installedApps.value.filter(app => app.title.toLowerCase().includes(query) || app.appId?.toLowerCase().includes(query))
})
watch(mode, value => { if (value === 'installed-apps') void loadInstalledApps() })

async function loadInstalledApps() {
  if (installedLoading.value) return
  installedLoading.value = true
  installedError.value = ''
  try {
    installedApps.value = await window.api.monitor.listInstalledApps()
    const keys = new Set(installedApps.value.map(app => app.key))
    installedSelected.value = installedSelected.value.filter(key => keys.has(key))
  } catch {
    installedError.value = t('addModal.installed.loadFailed')
    installedApps.value = []
    installedSelected.value = []
  } finally { installedLoading.value = false }
}

async function importInstalledApps() {
  if (submitting.value || !installedSelected.value.length) return
  submitting.value = true
  installedError.value = ''
  try {
    const resources = await window.api.monitor.importInstalledApps([...installedSelected.value])
    for (const resource of resources) emit('added', resource)
    close()
  } catch { installedError.value = t('addModal.installed.importFailed') }
  finally { submitting.value = false }
}

// ── 预览 ─────────────────────────────────────────────────
const previewSrc = ref<string | null>(null)
const previewLoading = ref(false)

const currentTypeIcon = computed(() => TYPE_ICONS[form.value.type] ?? TYPE_ICONS.app)

watch(() => form.value.file_path, async (path) => {
  previewSrc.value = null
  if (!path) return
  previewLoading.value = true
  try {
    const type = form.value.type
    if (type === 'image' || type === 'video') {
      previewSrc.value = await window.api.files.readImage(path)
    } else if (type === 'app') {
      previewSrc.value = await window.api.files.getAppIcon(path)
    }
  } finally {
    previewLoading.value = false
  }
})

// ── 共用表单计算属性 ────────────────────────────────────
const currentForm = computed(() => form.value)

const activeFormType = computed(() => {
  if (mode.value === 'webpage') return 'webpage'
  return form.value.type
})

const canSubmit = computed(() => form.value.file_path.trim() !== '' && form.value.title.trim() !== '')

// ── 网页模式状态 ─────────────────────────────────────────
const webForm = ref({ url: '', title: '' })
const webFavicon = ref<string | null>(null)
const webFaviconLoading = ref(false)
const webAutoTitle = ref('')
let webFaviconTimer: ReturnType<typeof setTimeout> | null = null

watch(() => webForm.value.url, (url) => {
  if (webFaviconTimer) clearTimeout(webFaviconTimer)
  webFavicon.value = null
  if (!url.trim()) return
  webFaviconTimer = setTimeout(async () => {
    let u = url.trim()
    if (!u.startsWith('http://') && !u.startsWith('https://')) u = 'https://' + u
    try { new URL(u) } catch { return }
    webFaviconLoading.value = true
    try {
      const canAutofillTitle = !webForm.value.title.trim() || webForm.value.title === webAutoTitle.value
      const [favicon, pageTitle] = await Promise.all([
        window.api.webpage.fetchFavicon(u),
        window.api.webpage.fetchTitle(u),
      ])
      if (webForm.value.url.trim() !== url.trim()) return
      webFavicon.value = favicon
      if (canAutofillTitle && (!webForm.value.title.trim() || webForm.value.title === webAutoTitle.value)) {
        try {
          webForm.value.title = pageTitle || new URL(u).hostname.replace(/^www\./, '')
          webAutoTitle.value = webForm.value.title
        } catch { /* ignore */ }
      }
    } finally { webFaviconLoading.value = false }
  }, 500)
})

const canSubmitWebpage = computed(() => {
  const u = webForm.value.url.trim()
  return u.startsWith('http://') || u.startsWith('https://') || u.includes('.')
})

const canSubmitCurrent = computed(() => {
  if (mode.value === 'webpage') return canSubmitWebpage.value
  return canSubmit.value
})

function submitCurrent() {
  if (mode.value === 'webpage') submitWebpage()
  else submitFile()
}

// ── 扫描目录模式状态 ────────────────────────────────────
const scanDirPath = ref('')
const scanResults = ref<Array<{ path: string; name: string; type: string; selected: boolean }>>([])
const scanDirLoading = ref(false)

const scanTypeFilter = ref('all')

const scanTypeCounts = computed(() => {
  const counts: Record<string, number> = { all: scanResults.value.length }
  for (const r of scanResults.value) counts[r.type] = (counts[r.type] ?? 0) + 1
  return counts
})

const scanTypeTabs = computed(() => {
  const typeOrder = ['image', 'video', 'document', 'app', 'game', 'music', 'comic', 'novel', 'folder']
  const present = typeOrder.filter(t => (scanTypeCounts.value[t] ?? 0) > 0)
  return present
})

const filteredScanResults = computed(() =>
  scanTypeFilter.value === 'all'
    ? scanResults.value
    : scanResults.value.filter(r => r.type === scanTypeFilter.value)
)

const scanSelectedCount = computed(() => scanResults.value.filter(r => r.selected).length)
const scanAllSelected = computed(() =>
  filteredScanResults.value.length > 0 && filteredScanResults.value.every(r => r.selected)
)

// ── 标签 ────────────────────────────────────────────────
async function loadTagsForCurrentType() {
  allTags.value = await window.api.tags.getForType(activeFormType.value, 'lastAssigned')
}

onMounted(loadTagsForCurrentType)

watch(activeFormType, loadTagsForCurrentType)

watch(() => props.modelValue, (val) => {
  if (val) {
    resetAll()
    window.api.monitor.pause()
    loadTagsForCurrentType()
  } else {
    window.api.monitor.resume()
  }
})

function resetAll() {
  mode.value = 'file'
  form.value = { file_path: '', title: '', type: props.defaultType ?? 'app', note: '' }
  selectedTagIds.value = []
  newTagInput.value = ''
  errorMsg.value = ''
  isDragOver.value = false
  previewSrc.value = null
  previewLoading.value = false
  scanDirPath.value = ''
  scanResults.value = []
  scanDirLoading.value = false
  scanTypeFilter.value = 'all'
  installedQuery.value = ''
  installedSelected.value = []
  submitting.value = false
  pendingOverwrite.value = null
  webForm.value = { url: '', title: '' }
  webFavicon.value = null
  webFaviconLoading.value = false
  webAutoTitle.value = ''
  documentKind.value = 'note'
  documentTitle.value = ''
}

async function createDocument() {
  if (submitting.value) return
  submitting.value = true
  errorMsg.value = ''
  try {
    const result = await window.api.documents.create({ kind: documentKind.value, title: documentTitle.value })
    if (result?.resource) {
      store.addOrUpdate(result.resource)
      emit('document-created', { resource: result.resource, kind: documentKind.value })
      close()
    }
  } catch (error: any) {
    errorMsg.value = t('library.documents.createFailed', { msg: error?.message ?? '' })
  } finally {
    submitting.value = false
  }
}

// ── 单个文件操作 ────────────────────────────────────────
async function pickFile() {
  const path = await window.api.files.pickFile()
  if (path) applyPathSelection(path, false)
}

async function pickFolder() {
  const path = await window.api.files.pickFolder()
  if (path) applyPathSelection(path, true)
}

function onDrop(e: DragEvent) {
  isDragOver.value = false
  const files = e.dataTransfer?.files
  if (!files?.length) return
  const path = (files[0] as any).path as string
  if (!path) return

  switch (mode.value) {
    case 'file': {
      const item = e.dataTransfer?.items?.[0]
      const entry = (item as any)?.webkitGetAsEntry?.()
      applyPathSelection(path, Boolean(entry?.isDirectory))
      break
    }
    case 'scan-dir':
      scanDirPath.value = path
      scanDirLoading.value = true
      scanResults.value = []
      window.api.files.scanDirectory(path)
        .then(files => { scanResults.value = files.map(f => ({ ...f, selected: true })) })
        .finally(() => { scanDirLoading.value = false })
      break
  }
}

function onPathChange() {
  const p = form.value.file_path.trim()
  if (p) applyPathSelection(p, form.value.type === 'folder')
}

function applyPathSelection(path: string, isDirectory: boolean) {
  form.value.file_path = path
  if (!form.value.title) form.value.title = isDirectory ? baseName(path) : stemName(path)
  if (isDirectory) {
    form.value.type = 'folder'
    errorMsg.value = ''
    return
  }
  const inferred = inferType(path)
  form.value.type = (inferred === 'app' && props.defaultType === 'game') ? 'game' : inferred
  errorMsg.value = ''
}

async function submitFile() {
  if (newTagInput.value.trim()) await createAndAddTag()
  if (!canSubmit.value || submitting.value) return
  submitting.value = true
  errorMsg.value = ''
  try {
    const { resource, existed } = await window.api.resources.add({
      type: form.value.type,
      title: form.value.title.trim(),
      file_path: form.value.file_path.trim(),
      note: form.value.note.trim() || undefined,
    })
    if (existed) {
      pendingOverwrite.value = { resource, mode: 'file' }
      errorMsg.value = t('addModal.existsOverwrite')
      submitting.value = false
      return
    }
    await applyTagsAndFinish(resource)
  } catch (e: any) {
    errorMsg.value = e?.message ?? t('addModal.errorAddFailed')
  } finally {
    submitting.value = false
  }
}

async function submitWebpage() {
  if (newTagInput.value.trim()) await createAndAddTag()
  if (!canSubmitWebpage.value || submitting.value) return
  submitting.value = true
  errorMsg.value = ''
  try {
    let url = webForm.value.url.trim()
    if (!url.startsWith('http://') && !url.startsWith('https://')) url = 'https://' + url
    const title = webForm.value.title.trim() || new URL(url).hostname.replace(/^www\./, '')
    const { resource, existed } = await window.api.resources.add({
      type: 'webpage',
      title,
      file_path: url,
    })
    if (existed) {
      pendingOverwrite.value = { resource, mode: 'webpage' }
      errorMsg.value = t('addModal.existsOverwrite')
      submitting.value = false
      return
    }
    // Save favicon as cover
    if (webFavicon.value) {
      const coverPath = await window.api.files.saveCover(resource.id, webFavicon.value)
      if (coverPath) (resource as any).cover_path = coverPath
    }
    await applyTagsAndFinish(resource)
  } catch (e: any) {
    errorMsg.value = e?.message ?? t('addModal.errorAddFailed')
  } finally {
    submitting.value = false
  }
}

// ── 扫描目录操作 ────────────────────────────────────────
async function pickScanDir() {
  const path = await window.api.files.pickFolder()
  if (path) {
    scanDirPath.value = path
    scanDirLoading.value = true
    scanResults.value = []
    try {
      const files = await window.api.files.scanDirectory(path)
      scanResults.value = files.map(f => ({ ...f, selected: true }))
    } finally {
      scanDirLoading.value = false
    }
  }
}

function toggleScanSelectAll() {
  const newVal = !scanAllSelected.value
  for (const r of filteredScanResults.value) r.selected = newVal
}

function typeSelectionState(type: string): 'all' | 'partial' | 'none' {
  const items = type === 'all' ? scanResults.value : scanResults.value.filter(r => r.type === type)
  if (items.length === 0) return 'none'
  const n = items.filter(r => r.selected).length
  if (n === 0) return 'none'
  if (n === items.length) return 'all'
  return 'partial'
}

function clickTypeTab(type: string) {
  scanTypeFilter.value = type
  const items = type === 'all' ? scanResults.value : scanResults.value.filter(r => r.type === type)
  const newVal = typeSelectionState(type) !== 'all'
  for (const r of items) r.selected = newVal
}

async function importScanned() {
  const items = scanResults.value
    .filter(r => r.selected)
    .map(r => ({ type: r.type, title: r.name, file_path: r.path }))
  if (items.length === 0) return
  submitting.value = true
  try {
    const result = await window.api.resources.batchAdd(items)
    for (const res of result.added) store.addOrUpdate(res as any)
    close()
  } finally {
    submitting.value = false
  }
}

function relativePath(fullPath: string): string {
  if (scanDirPath.value && fullPath.startsWith(scanDirPath.value)) {
    return fullPath.slice(scanDirPath.value.length).replace(/^[\\/]/, '')
  }
  return fullPath
}

function typeLabel(type: string): string {
  const key = `resource.types.${type}`
  const label = t(key)
  return label !== key ? label : type
}

// ── 标签操作 ────────────────────────────────────────────
function toggleTag(id: number) {
  const idx = selectedTagIds.value.indexOf(id)
  if (idx >= 0) selectedTagIds.value.splice(idx, 1)
  else selectedTagIds.value.push(id)
  // 清空输入框，防止 blur 触发 createAndAddTag 意外创建标签
  newTagInput.value = ''
}

async function applyTagsAndFinish(resource: any) {
  for (const tagId of selectedTagIds.value) {
    await window.api.tags.addToResource(resource.id, tagId)
  }
  const full = selectedTagIds.value.length ? await window.api.resources.getById(resource.id) : null
  store.addOrUpdate((full ?? resource) as any)
  emit('added', full ?? resource)
  close()
}

async function confirmOverwrite() {
  if (!pendingOverwrite.value) return
  const { resource } = pendingOverwrite.value
  submitting.value = true
  errorMsg.value = ''
  pendingOverwrite.value = null
  try {
    // 更新现有资源的标题等信息
    const title = mode.value === 'webpage' ? (webForm.value.title.trim() || resource.title) : form.value.title.trim()
    await window.api.resources.update(resource.id, { title })
    // Save favicon for webpage
    if (mode.value === 'webpage' && webFavicon.value) {
      const coverPath = await window.api.files.saveCover(resource.id, webFavicon.value)
      if (coverPath) resource.cover_path = coverPath
    }
    await applyTagsAndFinish(resource)
  } catch (e: any) {
    errorMsg.value = e?.message ?? t('addModal.errorAddFailed')
  } finally {
    submitting.value = false
  }
}

async function createAndAddTag() {
  const name = newTagInput.value.trim()
  if (!name) return
  const tag = await window.api.tags.create(name)
  if (!allTags.value.find(t => t.id === tag.id)) {
    allTags.value.push({ ...tag, count: 0 })
  }
  if (!selectedTagIds.value.includes(tag.id)) selectedTagIds.value.push(tag.id)
  newTagInput.value = ''
}

// ── 辅助函数 ────────────────────────────────────────────
function inferType(path: string): ResourceType {
  const ext = path.slice(path.lastIndexOf('.')).toLowerCase()
  return EXT_TYPE_MAP[ext] ?? 'app'
}

function stemName(path: string) {
  const base = path.replace(/^.*[\\/]/, '')
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(0, dot) : base
}

function baseName(path: string) {
  return path.replace(/[\\/]$/, '').replace(/^.*[\\/]/, '')
}

function close() {
  pendingOverwrite.value = null
  errorMsg.value = ''
  emit('update:modelValue', false)
}

// ── Icons ────────────────────────────────────────────────
const closeIcon     = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`
const uploadIcon    = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`
const folderIcon    = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`
const scanDirIcon   = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="9" y1="14" x2="15" y2="14"/><line x1="12" y1="11" x2="12" y2="17"/></svg>`
</script>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.65);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  backdrop-filter: blur(3px);
}

.modal {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  width: 820px;
  max-width: calc(100vw - 40px);
  max-height: calc(100vh - 60px);
  display: flex;
  flex-direction: column;
  box-shadow: 0 32px 80px rgba(0, 0, 0, 0.7);
  overflow: hidden;
}

/* ── 标题栏 ─────────────────────────────────────────── */
.modal-header {
  display: flex;
  align-items: center;
  padding: 16px 18px 0;
  flex-shrink: 0;
}

.modal-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--text);
  flex: 1;
}

.close-btn {
  width: 28px;
  height: 28px;
  background: none;
  border: none;
  border-radius: 6px;
  color: var(--text-3);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.1s, color 0.1s;
  padding: 0;
}
.close-btn:hover { background: var(--surface-2); color: var(--text); }
.close-btn :deep(svg) { width: 16px; height: 16px; }

/* ── 模式标签 ───────────────────────────────────────── */
.mode-tabs {
  display: flex;
  gap: 2px;
  padding: 12px 18px 0;
  flex-shrink: 0;
  border-bottom: 1px solid var(--border);
  overflow-x: auto;
  scrollbar-width: none;
}
.mode-tabs::-webkit-scrollbar { display: none; }

.mode-tab {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 8px 14px;
  border: none;
  background: none;
  color: var(--text-3);
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  transition: color 0.12s, border-color 0.12s;
  flex: 0 0 auto;
}
.mode-tab:hover { color: var(--text-2); }
.mode-tab.active {
  color: var(--accent-2);
  border-bottom-color: var(--accent);
}

.mode-tab-icon {
  width: 14px;
  height: 14px;
  display: flex;
  flex-shrink: 0;
}
.mode-tab-icon :deep(svg) { width: 14px; height: 14px; }

/* ── 新建文档 ───────────────────────────────────────── */
.document-create-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 22px;
}
.document-create-intro { display: flex; align-items: center; gap: 10px; margin-bottom: 16px; }
.document-create-intro strong { display: block; color: var(--text); font-size: 15px; }
.document-create-intro p { margin: 3px 0 0; color: var(--text-3); font-size: 12px; }
.document-create-icon { display: grid; width: 34px; height: 34px; place-items: center; border: 1px solid var(--border); border-radius: 6px; color: var(--accent-2); background: color-mix(in srgb, var(--accent) 9%, transparent); }
.document-create-icon :deep(svg) { width: 19px; height: 19px; }
.document-create-types { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.document-type-option { display: flex; align-items: center; gap: 10px; min-height: 68px; padding: 10px; border: 1px solid var(--border); border-radius: 6px; background: var(--surface-2); color: var(--text-2); font: inherit; text-align: left; cursor: pointer; }
.document-type-option:hover { border-color: color-mix(in srgb, var(--accent) 60%, var(--border)); color: var(--text); }
.document-type-option.active { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, var(--surface-2)); color: var(--text); }
.document-type-icon { display: flex; flex: 0 0 26px; color: var(--accent-2); }
.document-type-icon :deep(svg) { width: 26px; height: 26px; }
.document-type-copy { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.document-type-copy strong { font-size: 13px; font-weight: 600; }
.document-type-copy small { overflow: hidden; color: var(--text-3); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.document-title-input { width: 100%; box-sizing: border-box; margin-top: 14px; padding: 9px 10px; border: 1px solid var(--border); border-radius: 6px; outline: none; background: var(--surface-2); color: var(--text); font: inherit; font-size: 13px; }
.document-title-input:focus { border-color: var(--accent); }

/* ── 主体双栏 ───────────────────────────────────────── */
.modal-body {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

/* ── 左栏 ───────────────────────────────────────────── */
.left-col {
  width: 260px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  padding: 14px;
  gap: 8px;
  border-right: 1px solid var(--border);
}

/* ── 网页 favicon 预览 ──────────────────────────────── */
.web-favicon-preview {
  flex: 1;
  min-height: 0;
  border: 1.5px dashed var(--border);
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.web-favicon-img {
  width: 96px;
  height: 96px;
  object-fit: contain;
  border-radius: 8px;
}
.web-favicon-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  color: var(--text-3);
}

/* ── 拖放区 ─────────────────────────────────────────── */
.drop-zone {
  flex: 1;
  min-height: 0;
  border: 1.5px dashed var(--border);
  border-radius: 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  overflow: hidden;
  transition: border-color 0.15s, background 0.15s;
}

.drop-zone:hover,
.drop-zone.drag-over {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 6%, transparent);
}

.drop-zone.has-file {
  border-style: solid;
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 4%, transparent);
  padding: 0;
}

.dz-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.dz-img.is-icon {
  object-fit: contain;
  padding: 18%;
}

.dz-center {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
}

.dz-type-icon {
  width: 56px;
  height: 56px;
  color: var(--text-3);
  opacity: 0.4;
  display: flex;
}
.dz-type-icon :deep(svg) { width: 56px; height: 56px; }

.dz-upload-icon {
  width: 32px;
  height: 32px;
  color: var(--text-3);
  display: flex;
}
.dz-upload-icon :deep(svg) { width: 32px; height: 32px; }

.dz-text {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-2);
}

.dz-hint {
  font-size: 11px;
  color: var(--text-3);
}

.file-choice-actions { display: flex; gap: 8px; margin-top: 4px; }
.file-choice-btn { display: inline-flex; align-items: center; gap: 5px; padding: 6px 9px; border: 1px solid var(--border); border-radius: 5px; background: var(--surface-2); color: var(--text-2); font: inherit; font-size: 12px; cursor: pointer; }
.file-choice-btn:hover { border-color: var(--accent); color: var(--text); }
.file-choice-btn :deep(svg) { width: 14px; height: 14px; }

.spinner {
  width: 24px;
  height: 24px;
  border: 2px solid var(--border);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}
.spinner.lg { width: 32px; height: 32px; border-width: 3px; }

/* ── 路径输入行 ──────────────────────────────────────── */
.path-row {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}

.path-input {
  flex: 1;
  padding: 6px 10px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 7px;
  color: var(--text);
  font-size: 11px;
  font-family: 'Consolas', monospace;
  outline: none;
  transition: border-color 0.15s;
  min-width: 0;
}
.path-input::placeholder { color: var(--text-3); }
.path-input:focus { border-color: var(--accent); }

.browse-btn {
  width: 30px;
  height: 30px;
  flex-shrink: 0;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 7px;
  color: var(--text-3);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: border-color 0.15s, color 0.15s;
  padding: 0;
}
.browse-btn:hover { border-color: var(--accent); color: var(--accent-2); }
.browse-btn :deep(svg) { width: 13px; height: 13px; }

/* ── 右栏 ───────────────────────────────────────────── */
.right-col {
  flex: 1;
  min-width: 0;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow-y: auto;
}

/* ── 表单行 ─────────────────────────────────────────── */
.field-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.field-row.align-start { align-items: flex-start; }

.field-label {
  font-size: 12px;
  color: var(--text-3);
  flex-shrink: 0;
  width: 36px;
  text-align: right;
  padding-top: 1px;
}

.field-input,
.field-select,
.field-textarea {
  flex: 1;
  padding: 7px 10px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 7px;
  color: var(--text);
  font-size: 13px;
  font-family: inherit;
  outline: none;
  transition: border-color 0.15s;
}
.field-input::placeholder,
.field-textarea::placeholder { color: var(--text-3); }
.field-input:focus,
.field-select:focus,
.field-textarea:focus { border-color: var(--accent); }

.field-select {
  cursor: pointer;
  appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23666' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 8px center;
  background-size: 14px;
  padding-right: 28px;
}
.field-select option { background: var(--surface-2); }
.field-textarea { resize: none; line-height: 1.5; }

/* ── 标签区域 ────────────────────────────────────────── */
.tags-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.tag-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.tag-chips-empty {
  font-size: 12px;
  color: var(--text-3);
  padding: 4px 0;
}

.tag-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 8px;
  background: var(--surface-3);
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text-3);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.1s, color 0.1s, border-color 0.1s;
}
.tag-chip:hover { border-color: var(--text-3); color: var(--text-2); }
.tag-chip.selected {
  background: color-mix(in srgb, var(--accent) 15%, transparent);
  border-color: var(--accent);
  color: var(--accent-2);
}

.tag-count {
  display: inline-block;
  margin-left: 3px;
  font-size: 10px;
  opacity: 0.6;
  font-variant-numeric: tabular-nums;
}

.new-tag-row { display: flex; position: relative; }

.new-tag-input {
  flex: 1;
  padding: 6px 70px 6px 10px; /* 右侧留空间给 Badge */
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 7px;
  color: var(--text);
  font-size: 12px;
  font-family: inherit;
  outline: none;
  transition: border-color 0.15s;
}

.tag-enter-badge {
  position: absolute;
  right: 6px;
  top: 50%;
  transform: translateY(-50%);
  background: var(--accent);
  color: #fff;
  font-size: 10px;
  padding: 2px 7px;
  border-radius: 4px;
  white-space: nowrap;
  pointer-events: none;
  z-index: 10;
  opacity: 0.9;
  box-shadow: 0 2px 6px rgba(0,0,0,0.2);
}

.fade-in-enter-active, .fade-in-leave-active {
  transition: opacity 0.15s, transform 0.15s;
}
.fade-in-enter-from, .fade-in-leave-to {
  opacity: 0;
  transform: translateY(-50%) translateX(5px);
}

/* ── 底部操作栏 ──────────────────────────────────────── */
.modal-footer {
  display: flex;
  align-items: center;
  padding: 12px 18px;
  border-top: 1px solid var(--border);
  gap: 8px;
  flex-shrink: 0;
}

.error-msg {
  flex: 1;
  font-size: 12px;
  color: var(--danger);
}

.footer-hint {
  flex: 1;
  font-size: 12px;
  color: var(--text-3);
}

.footer-actions {
  display: flex;
  gap: 8px;
  margin-left: auto;
}

.btn-cancel {
  padding: 7px 16px;
  background: none;
  border: 1px solid var(--border);
  border-radius: 7px;
  color: var(--text-3);
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
  transition: border-color 0.1s, color 0.1s;
}
.btn-cancel:hover { border-color: var(--text-3); color: var(--text-2); }

.btn-add {
  padding: 7px 18px;
  background: var(--accent);
  border: 1px solid var(--accent);
  border-radius: 7px;
  color: #fff;
  font-size: 13px;
  font-weight: 500;
  font-family: inherit;
  cursor: pointer;
  transition: opacity 0.15s;
}
.btn-add:hover:not(:disabled) { opacity: 0.85; }
.btn-add:disabled { opacity: 0.4; cursor: default; }

/* ── 全宽模式（扫描目录 / 系统扫描） ────────────────── */
.modal-body-full {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.installed-app-body { height: 360px; flex: 0 1 360px; }
.installed-app-search { font-family: inherit; }
.installed-app-search:focus-visible { border-color: var(--accent); }
.installed-app-refresh { display: grid; place-items: center; padding-inline: 11px; }
.installed-app-name { min-width: 0; flex: 0 1 auto; }

/* ── 扫描目录 ────────────────────────────────────────── */
.scan-header {
  padding: 14px 18px 0;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.scan-path-row {
  display: flex;
  gap: 8px;
}

.scan-path-input {
  flex: 1;
  padding: 8px 12px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 7px;
  color: var(--text);
  font-size: 12px;
  font-family: 'Consolas', monospace;
  outline: none;
  min-width: 0;
}
.scan-path-input::placeholder { color: var(--text-3); }

.scan-pick-btn {
  padding: 8px 16px;
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  border: 1px solid var(--accent);
  border-radius: 7px;
  color: var(--accent-2);
  font-size: 13px;
  font-family: inherit;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s;
}
.scan-pick-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 20%, transparent); }
.scan-pick-btn:disabled { opacity: 0.5; cursor: default; }

.scan-stats {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
}

.scan-stats-text {
  font-size: 12px;
  color: var(--text-3);
}

.scan-type-tabs {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}

.scan-type-tab {
  font-size: 12px;
  font-family: inherit;
  padding: 3px 10px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: none;
  color: var(--text-2);
  cursor: pointer;
  transition: all 0.1s;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.scan-type-tab:hover { background: var(--surface-3); }
.scan-type-tab.active {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}

.tab-check {
  width: 12px;
  height: 12px;
  border-radius: 3px;
  border: 1.5px solid currentColor;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  opacity: 0.7;
  position: relative;
}
.tab-check.all {
  background: currentColor;
  opacity: 1;
}
.tab-check.all::after {
  content: '';
  position: absolute;
  width: 6px;
  height: 3.5px;
  border-left: 1.5px solid var(--bg);
  border-bottom: 1.5px solid var(--bg);
  transform: rotate(-45deg) translate(0.5px, -0.5px);
}
.tab-check.partial {
  opacity: 1;
}
.tab-check.partial::after {
  content: '';
  position: absolute;
  width: 6px;
  height: 1.5px;
  background: currentColor;
  border-radius: 1px;
}
.scan-type-tab.active .tab-check {
  border-color: rgba(255,255,255,0.8);
}
.scan-type-tab.active .tab-check.all {
  background: rgba(255,255,255,0.9);
}
.scan-type-tab.active .tab-check.all::after {
  border-color: var(--accent);
}
.scan-type-tab.active .tab-check.partial::after {
  background: rgba(255,255,255,0.9);
}

.scan-toggle-all {
  font-size: 12px;
  color: var(--accent-2);
  background: none;
  border: none;
  cursor: pointer;
  font-family: inherit;
  padding: 2px 6px;
  border-radius: 4px;
  transition: background 0.1s;
}
.scan-toggle-all:hover { background: color-mix(in srgb, var(--accent) 12%, transparent); }

.scan-center {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 32px;
  border-radius: 8px;
  transition: border-color 0.2s, background 0.2s;
}

.scan-center.drag-over {
  border: 2px dashed var(--accent);
  background: color-mix(in srgb, var(--accent) 6%, transparent);
}

.scan-center-text {
  font-size: 13px;
  color: var(--text-3);
}

.scan-file-list {
  flex: 1;
  overflow-y: auto;
  padding: 4px 12px 12px;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.scan-file-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.08s;
}
.scan-file-row:hover { background: var(--surface-2); }
.scan-file-row.selected { background: color-mix(in srgb, var(--accent) 5%, transparent); }

.scan-checkbox {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  accent-color: var(--accent);
  cursor: pointer;
}

.scan-type-badge {
  padding: 1px 6px;
  border-radius: 3px;
  font-size: 10px;
  font-weight: 500;
  flex-shrink: 0;
  min-width: 32px;
  text-align: center;
  background: var(--surface-3);
  color: var(--text-3);
}
.scan-type-badge.type-image { color: #10b981; background: rgba(16, 185, 129, 0.1); }
.scan-type-badge.type-video { color: #8b5cf6; background: rgba(139, 92, 246, 0.1); }
.scan-type-badge.type-music { color: #ec4899; background: rgba(236, 72, 153, 0.1); }
.scan-type-badge.type-game  { color: var(--accent-2); background: color-mix(in srgb, var(--accent) 10%, transparent); }
.scan-type-badge.type-app   { color: var(--text-2); background: var(--surface-3); }
.scan-type-badge.type-comic { color: #f97316; background: rgba(249, 115, 22, 0.1); }
.scan-type-badge.type-novel { color: #f59e0b; background: rgba(245, 158, 11, 0.1); }

.scan-file-name {
  font-size: 13px;
  color: var(--text);
  flex-shrink: 0;
  max-width: 260px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.scan-file-path {
  flex: 1;
  font-size: 11px;
  font-family: 'Consolas', monospace;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

@keyframes spin { to { transform: rotate(360deg); } }
</style>
