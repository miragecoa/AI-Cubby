<template>
  <div class="library">
    <!-- 顶部工具栏 -->
    <div v-if="!batchMode" class="toolbar-wrap" @keydown.esc.stop="selectedId = null">
      <div class="toolbar-row">
        <button v-if="!showPrivacy" class="add-btn" @click="showAddModal = true" :title="t('library.addTitle')">
          <span class="btn-icon" v-html="addSvg" />
          <span class="btn-text">{{ t('library.add') }}</span>
        </button>

        <button v-if="!showPrivacy" class="add-btn batch-enter-btn" @click="enterBatchMode" :title="t('library.batchTitle')">
          <span class="btn-icon" v-html="batchSvg" />
          <span class="btn-text">{{ t('library.batch') }}</span>
        </button>

        <div class="search-wrap combined" v-if="!showPrivacy">
          <span class="search-icon" v-html="searchSvg" />
          <SearchInput
            ref="searchInputRef"
            v-model="store.searchQuery"
            class="search combine-left"
            :placeholder="t('library.searchPlaceholder')"
            :aria-label="t('library.searchPlaceholder')"
            type="search"
            :spellcheck="false"
            autocomplete="off"
            @focus="showSearchTagSuggestions = true"
            @blur="hideSearchTagSuggestions"
            @update:model-value="showSearchTagSuggestions = true"
            @submit="aiStore.searchNow($event)"
          />
          <button class="search-clear" @click="clearSearchAndTags" :title="t('library.clearSearch')">
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M1 1l8 8M9 1L1 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          </button>
          <button
            class="ai-btn combine-right"
            :class="{
              'ai-btn--ready': aiStore.status === 'ready',
              'ai-btn--loading': aiStore.status === 'downloading' || aiStore.status === 'indexing',
              'ai-btn--shimmer': !aiDiscovered,
            }"
            @click="onAiPanelToggle"
            :title="t('library.aiPanel.btnTitle')"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" style="flex-shrink:0">
              <path d="M12 3l1.3 3.9L17 8.5l-3.7 1.6L12 14l-1.3-3.9L7 8.5l3.7-1.6L12 3z" fill="currentColor"/><path d="M19 13l.7 2L22 15.7l-2.3.7L19 18.7l-.7-2.3L16 15.7l2.3-.7L19 13z" fill="currentColor" opacity=".6"/>
            </svg>
            <span v-if="aiStore.status === 'downloading'" class="btn-text">{{ aiStore.progress?.percent ?? 0 }}%</span>
            <span v-else-if="aiStore.status === 'indexing'" class="btn-text">{{ aiStore.progress?.done ?? 0 }}/{{ aiStore.progress?.total ?? '?' }}</span>
            <span v-else class="btn-text">{{ t('library.aiPanel.btnLabel') }}</span>
            <svg width="8" height="8" viewBox="0 0 8 8" fill="currentColor" style="flex-shrink:0;opacity:0.5"><path d="M1 2.5l3 3 3-3"/></svg>
          </button>
          <div v-if="showSearchTagSuggestions && searchTagSuggestions.length" class="search-tag-suggestions">
            <div class="search-tag-suggestion-list">
              <button
                v-for="tag in searchTagSuggestions"
                :key="tag.id"
                type="button"
                class="search-tag-suggestion"
                @mousedown.prevent="activateSearchTag(tag)"
              >
                <span class="search-tag-suggestion-icon" v-html="tagSvg" />
                <span class="search-tag-suggestion-name">{{ tag.name }}</span>
                <span class="search-tag-suggestion-count">{{ tag.count }}</span>
              </button>
            </div>
          </div>
          <!-- AI 设置面板 + 遮罩 -->
          <Teleport to="body">
            <Transition name="fade-in">
              <div v-if="showAiPanel" class="ai-panel-overlay" @mousedown.self="showAiPanel = false" />
            </Transition>
          </Teleport>
          <Transition name="fade-in">
            <div v-if="showAiPanel" class="ai-settings-panel" @mousedown.stop>
              <div class="ai-panel-header">
                <span class="ai-panel-title">{{ t('library.aiPanel.title') }}</span>
                <button class="ai-panel-close" @click="showAiPanel = false">
                  <svg width="12" height="12" viewBox="0 0 12 12"><path d="M2 2l8 8M10 2L2 10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
                </button>
              </div>

              <!-- 引擎选择 -->
              <div class="ai-panel-section">
                <div class="ai-panel-label">{{ t('library.aiPanel.engine') }}</div>
                <div class="ai-engine-options">
                  <label class="ai-engine-opt" :class="{ active: aiEngine === 'local' }">
                    <input type="radio" v-model="aiEngine" value="local" @change="onAiEngineChange" />
                    <div class="ai-engine-info">
                      <span class="ai-engine-name">{{ t('library.aiPanel.localName') }}</span>
                      <span class="ai-engine-desc">{{ t('library.aiPanel.localDesc') }}</span>
                    </div>
                    <span v-if="aiStore.status === 'ready'" class="ai-engine-badge ai-badge-on">{{ t('library.aiPanel.enabled') }}</span>
                    <span v-else-if="aiStore.status === 'downloading' || aiStore.status === 'indexing'" class="ai-engine-badge ai-badge-loading">{{ aiStore.progress?.percent ?? 0 }}%</span>
                    <span v-else-if="aiModelInstalled" class="ai-engine-badge">{{ t('library.aiPanel.installed') }}</span>
                    <span v-else class="ai-engine-badge">{{ t('library.aiPanel.notInstalled') }}</span>
                  </label>
                  <label class="ai-engine-opt disabled">
                    <input type="radio" disabled />
                    <div class="ai-engine-info">
                      <span class="ai-engine-name">{{ t('library.aiPanel.ollamaName') }}</span>
                      <span class="ai-engine-desc">{{ t('library.aiPanel.ollamaDesc') }}</span>
                    </div>
                    <span class="ai-engine-badge">{{ t('library.aiPanel.comingSoon') }}</span>
                  </label>
                  <label class="ai-engine-opt disabled">
                    <input type="radio" disabled />
                    <div class="ai-engine-info">
                      <span class="ai-engine-name">{{ t('library.aiPanel.proName') }}</span>
                      <span class="ai-engine-desc">{{ t('library.aiPanel.proDesc') }}</span>
                    </div>
                    <span class="ai-engine-badge ai-badge-pro">Pro</span>
                  </label>
                </div>
              </div>

              <!-- 触发方式 -->
              <div class="ai-panel-section">
                <div class="ai-panel-label">{{ t('library.aiPanel.trigger') }}</div>
                <div class="ai-trigger-options">
                  <label class="ai-trigger-opt" :class="{ active: aiTrigger === 'auto' }">
                    <input type="radio" v-model="aiTrigger" value="auto" @change="onAiSettingChange" />
                    <span>{{ t('library.aiPanel.triggerAuto') }}</span>
                  </label>
                  <label class="ai-trigger-opt" :class="{ active: aiTrigger === 'enter' }">
                    <input type="radio" v-model="aiTrigger" value="enter" @change="onAiSettingChange" />
                    <span>{{ t('library.aiPanel.triggerEnter') }}</span>
                  </label>
                </div>
              </div>

              <!-- 结果数量 -->
              <div class="ai-panel-section">
                <div class="ai-panel-label">{{ t('library.aiPanel.maxResults') }}</div>
                <div class="ai-max-row">
                  <input
                    type="number"
                    class="ai-max-input"
                    v-model.number="aiMaxResults"
                    min="1"
                    max="50"
                    @blur="clampMaxResults"
                    @keydown.enter="($event.target as HTMLInputElement).blur()"
                  />
                  <button v-for="n in [5, 10, 20, 50]" :key="n" class="ai-max-preset" :class="{ active: aiMaxResults === n }" @click="aiMaxResults = n">{{ n }}</button>
                </div>
              </div>

              <!-- 操作按钮 -->
              <div class="ai-panel-actions">
                <button v-if="aiStore.status === 'ready'" class="ai-panel-btn-icon" @click="doReindex" title="重新索引所有资源">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="M1 4v6h6M23 20v-6h-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M20.49 9A9 9 0 005.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 013.51 15" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </button>
                <button v-if="aiStore.status === 'ready'" class="ai-panel-btn danger" @click="doDisableAi">
                  {{ t('library.aiPanel.disable') }}
                </button>
                <button v-else-if="aiModelInstalled" class="ai-panel-btn primary" @click="confirmEnableAi">
                  {{ t('library.aiPanel.enable') }}
                </button>
                <button v-else-if="aiStore.status === 'disabled' || aiStore.status === 'no_model'" class="ai-panel-btn primary" @click="onInstallLocal">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
                  {{ t('library.aiPanel.install') }}
                </button>
              </div>
            </div>
          </Transition>
        </div>

        <div class="toolbar-right">
          <div class="zoom-slider-wrap" v-if="!showPrivacy" :title="t('library.adjustCard')">
            <span class="zoom-icon" v-html="gridSvg" />
            <input
              type="range"
              class="zoom-slider"
              :value="cardZoom"
              min="0.25"
              max="1.5"
              step="0.05"
              @input="onCardZoomChange"
            />
            <input
              type="number"
              class="zoom-number"
              :value="Math.round(cardZoom * 100)"
              min="25"
              max="150"
              step="5"
              @change="onCardZoomInput"
            />
            <span class="zoom-unit">%</span>
          </div>

          <button
            class="ignored-toggle"
            :class="{ active: showPrivacy, 'privacy-mode-on': privacyMode }"
            @click="togglePrivacyPanel"
          >
            <svg class="btn-icon" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z"/></svg>
            <span class="btn-text">{{ t('library.privacy') }}</span>
          </button>
        </div>
      </div>

      <div class="toolbar-row" v-if="!showPrivacy">
        <button class="ai-btn ai-btn--dimmed" @click="showAiComingSoon = true" :title="t('library.aiSettings')">
          <span class="btn-icon" v-html="aiSvg" />
          <span class="btn-text">{{ t('library.aiSettings') }}</span>
        </button>
        <div class="toolbar-right">
          <div class="view-toggle">
            <button class="view-toggle-btn" :class="{ active: viewMode === 'pinboard' }" @click="settingsStore.setViewMode(store.activeType, 'pinboard')" :title="t('library.viewPinboard')">
              <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><circle cx="5" cy="5" r="2"/><circle cx="12" cy="5" r="2"/><circle cx="19" cy="5" r="2"/><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="12" cy="19" r="2"/><circle cx="19" cy="19" r="2"/></svg>
            </button>
            <button class="view-toggle-btn" :class="{ active: viewMode === 'grid' }" @click="settingsStore.setViewMode(store.activeType, 'grid')" :title="t('library.viewGrid')">
              <span v-html="gridViewSvg" />
            </button>
            <button class="view-toggle-btn" :class="{ active: viewMode === 'list' }" @click="settingsStore.setViewMode(store.activeType, 'list')" :title="t('library.viewList')">
              <span v-html="listViewSvg" />
            </button>
          </div>
          <button class="stats-toggle-btn" :class="{ active: !!statsPanel }" @click="toggleStatsPanel" :title="t('library.viewStats')">
            <span v-html="statsViewSvg" />
          </button>
          <button class="scan-sys-toolbar-btn" @click="openScanModal" :title="t('library.scanHistoryTitle')">
            <span class="btn-icon" v-html="scanSysSvg" />
            <span class="btn-text">{{ t('library.scanHistory') }}</span>
          </button>
          <div class="cleanup-wrap">
            <button class="scan-sys-toolbar-btn cleanup-trigger" @click="showCleanupMenu = !showCleanupMenu" :title="t('library.cleanupTitle')">
              <span class="btn-icon" v-html="cleanupSvg" />
            </button>
            <div v-if="showCleanupMenu" class="cleanup-menu">
              <button class="cleanup-menu-item cleanup-menu-item--danger" :disabled="cleanupBusy" @click="runCleanup('all')">
                <span>{{ t('library.cleanupAll') }}</span>
                <small>{{ t('library.cleanupAllDesc') }}</small>
              </button>
              <button class="cleanup-menu-item" :disabled="cleanupBusy" @click="runCleanup('missing')">
                <span>{{ t('library.cleanupMissing') }}</span>
                <small>{{ t('library.cleanupMissingDesc') }}</small>
              </button>
              <button class="cleanup-menu-item" :disabled="cleanupBusy" @click="runCleanup('ignoredMissing')">
                <span>{{ t('library.cleanupIgnoredMissing') }}</span>
                <small>{{ t('library.cleanupIgnoredMissingDesc') }}</small>
              </button>
              <div v-if="cleanupNotice" class="cleanup-notice">{{ cleanupNotice }}</div>
            </div>
          </div>
        </div>
      </div>

      <!-- AI 索引进度条 -->
      <Transition name="fade-in">
        <div v-if="aiStore.progress && aiStore.status === 'ready'" class="ai-index-bar">
          <div class="ai-index-fill" :style="{ width: aiStore.progress.percent + '%' }" />
          <span class="ai-index-label">{{ aiStore.progress.stage }} {{ aiStore.progress.done ?? '' }}{{ aiStore.progress.total ? '/' + aiStore.progress.total : '' }}{{ aiIndexPaused ? ' (已暂停)' : '' }}</span>
          <button class="ai-index-pause" @click="toggleIndexPause" :title="aiIndexPaused ? '继续索引' : '暂停索引'">
            <svg v-if="!aiIndexPaused" width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>
            <svg v-else width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
          </button>
        </div>
      </Transition>

      <!-- 托盘呼出快捷键提示 -->
      <Transition name="tray-hint">
        <div v-if="trayHintVisible" class="tray-hint-bar" @click="trayHintVisible = false" v-html="trayHintText" />
      </Transition>
      <Transition name="tray-hint">
        <div v-if="iconWarmupVisible" class="icon-warmup-bar">
          <div class="icon-warmup-text">
            <strong>{{ t('library.iconWarmup.title') }}</strong>
            <span>{{ t('library.iconWarmup.desc') }}</span>
          </div>
          <div class="icon-warmup-progress" :aria-label="`${iconWarmupDone} / ${iconWarmupTotal}`">
            <span :style="{ width: iconWarmupPercent + '%' }" />
          </div>
          <div class="icon-warmup-count">{{ iconWarmupDone }} / {{ iconWarmupTotal }}</div>
        </div>
      </Transition>

    </div>

    <!-- 批量操作工具栏 -->
    <div v-else class="toolbar batch-toolbar">
      <div class="batch-row-1">
        <button class="batch-select-all" @click="toggleSelectAll">
          {{ selectedIds.size === batchTotalCount ? t('library.batchDeselectAll') : t('library.batchSelectAll') }}
        </button>
        <span class="batch-count">{{ t('library.batchSelected', { n: selectedIds.size }) }}</span>
        <span class="batch-spacer" />
        <button class="batch-cancel-btn" @click="exitBatchMode">{{ t('library.batchCancel') }}</button>
      </div>
      <div class="batch-row-2">
        <template v-if="viewMode === 'pinboard'">
          <button class="batch-action-btn batch-warn" :disabled="selectedIds.size === 0" @click="batchRemoveFromQuickPanel">
            <span class="btn-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></span>{{ t('pinboard.batchRemove') }}
          </button>
        </template>
        <template v-else>
          <button class="batch-action-btn" :disabled="selectedIds.size === 0" @click="showBatchType = true">
            <span class="btn-icon" v-html="typeSvg" />{{ t('library.batchChangeType') }}
          </button>
          <button class="batch-action-btn" :disabled="selectedIds.size === 0" @click="openBatchTag">
            <span class="btn-icon" v-html="tagBatchSvg" />{{ t('library.batchAddTag') }}
          </button>
          <button class="batch-action-btn" :disabled="selectedIds.size === 0" @click="showBatchPath = true">
            <span class="btn-icon" v-html="pathSvg" />{{ t('library.batchChangePath') }}
          </button>
          <button class="batch-action-btn" :disabled="selectedIds.size === 0" @click="batchAddToQuickPanel">
            <span class="btn-icon">
              <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14"><circle cx="5" cy="5" r="2"/><circle cx="12" cy="5" r="2"/><circle cx="19" cy="5" r="2"/><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="12" cy="19" r="2"/><circle cx="19" cy="19" r="2"/></svg>
            </span>{{ t('library.batchAddToQuickPanel') }}
          </button>
          <button class="batch-action-btn" :disabled="selectedIds.size === 0" @click="batchSetPrivate(true)">
            <svg class="btn-icon" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z"/></svg>{{ t('library.batchSetPrivate') }}
          </button>
          <button class="batch-action-btn batch-warn" :disabled="selectedIds.size === 0" @click="showBatchIgnore = true">
            <span class="btn-icon" v-html="ignoreSvg" />{{ t('library.batchIgnore') }}
          </button>
          <button class="batch-action-btn batch-danger" :disabled="selectedIds.size === 0" @click="showBatchDelete = true">
            <span class="btn-icon" v-html="deleteSvg" />{{ t('library.batchDelete') }}
          </button>
        </template>
      </div>
    </div>

    <AddResourceModal
      v-model="showAddModal"
      :default-type="store.activeType !== 'all' ? store.activeType : undefined"
      @added="onManualAdd"
      @document-created="onDocumentCreated"
    />

    <DropImportModal
      v-model="showDropModal"
      :resolved="dropResolved"
      @confirm="onDropConfirm"
    />

    <!-- 书签导入弹窗 -->
    <Teleport to="body">
      <div v-if="showBookmarkModal" class="bm-overlay" @mousedown.self="showBookmarkModal = false">
        <div class="bm-dialog">
          <div class="bm-title">{{ t('library.bookmarkModalTitle') }}</div>

          <button class="bm-option" @click="showBookmarkModal = false; importBrowserBookmarks()" :disabled="browserImporting">
            <div class="bm-option-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="24" height="24"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><path d="M21.17 8H12"/><path d="M3.95 6.06L8.54 14"/><path d="M10.88 21.94L15.46 14"/></svg>
            </div>
            <div class="bm-option-info">
              <div class="bm-option-label">{{ t('library.bookmarkAuto') }}</div>
              <div class="bm-option-desc">{{ t('library.bookmarkAutoDesc') }}</div>
            </div>
          </button>

          <div
            class="bm-option bm-drop-zone"
            :class="{ 'bm-drag-over': bmDragOver }"
            @click="importBookmarksHtml(); showBookmarkModal = false"
            @dragover.prevent.stop="bmDragOver = true"
            @dragleave.prevent.stop="bmDragOver = false"
            @drop.prevent.stop="onBmDrop($event)"
          >
            <div class="bm-option-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="24" height="24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
            </div>
            <div class="bm-option-info">
              <div class="bm-option-label">{{ t('library.bookmarkHtml') }}</div>
              <div class="bm-option-desc">{{ t('library.bookmarkHtmlDesc') }}</div>
            </div>
          </div>

          <button class="bm-cancel" @click="showBookmarkModal = false">{{ t('library.bookmarkCancel') }}</button>
        </div>
      </div>
    </Teleport>

    <!-- 主内容区域：库视图 + 标签面板 -->
    <div class="content-area">
      <div ref="viewAreaRef" class="view-area" :style="aiRecommendationStyle" @dragover.prevent="onDragOver" @dragleave.prevent="onDragLeave" @drop.prevent="onDrop">
        <!-- 拖放覆盖层 -->
        <div v-if="dropOver" class="drop-overlay">
          <span class="drop-icon" v-html="dropSvg" />
          <div class="drop-text">{{ t('library.dropOverlay') }}</div>
        </div>
        <!-- 已忽略文件视图 -->
        <template v-if="showPrivacy">
          <!-- 隐私设置面板 Tab 切换 -->
          <div class="ignored-tabs">
            <button class="ignored-tab" :class="{ active: privacyTab === 'privacy' }" @click="privacyTab = 'privacy'">{{ t('library.privacyTab.privacy') }}</button>
            <button class="ignored-tab" :class="{ active: privacyTab === 'ignored' }" @click="openIgnoredTab">{{ t('library.privacyTab.ignored') }}</button>
            <button class="ignored-tab" :class="{ active: privacyTab === 'blocked' }" @click="openBlockedTab">{{ t('library.privacyTab.blocked') }}</button>
          </div>
          <div v-if="privacyTab !== 'blocked'" class="privacy-search-row">
            <span class="privacy-search-icon" v-html="searchSvg" />
            <input
              v-model.trim="privacySearch"
              class="privacy-search"
              type="search"
              :placeholder="t('library.privacySearchPlaceholder')"
            />
            <button
              v-if="privacySearch"
              class="privacy-search-clear"
              type="button"
              :title="t('library.clearSearch')"
              @click="privacySearch = ''"
            >&times;</button>
          </div>

          <!-- 隐私文件 tab -->
          <template v-if="privacyTab === 'privacy'">
            <!-- 隐私模式开关 -->
            <div class="privacy-toggle-row">
              <div class="privacy-toggle-info">
                <div class="privacy-toggle-label">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z"/></svg>
                  {{ t('library.privacyMode') }}
                </div>
                <div class="privacy-toggle-desc">{{ t('library.privacyModeDesc') }}</div>
              </div>
              <button class="privacy-switch" :class="{ on: privacyMode }" @click="togglePrivacyMode">
                <span class="privacy-switch-knob" />
              </button>
            </div>

            <!-- 隐私文件列表 -->
            <div class="privacy-files-header">
              {{ t('library.privateFiles') }} ({{ privacySearch ? filteredPrivateItems.length + '/' + privateItems.length : privateItems.length }})
            </div>
            <div v-if="privateItems.length === 0" class="blocked-empty-hint">{{ t('library.privateEmpty') }}</div>
            <div v-else-if="filteredPrivateItems.length === 0" class="blocked-empty-hint">{{ t('library.privacySearchEmpty') }}</div>
            <div v-else class="ignored-list">
              <div v-for="item in filteredPrivateItems" :key="item.id" class="ignored-row">
                <span class="ignored-name" :title="item.file_path">{{ item.title }}</span>
                <span class="ignored-path" :title="item.file_path">{{ item.file_path }}</span>
                <button class="unignore-btn" @click="setResourcePrivate(item, false)">{{ t('library.unsetPrivate') }}</button>
              </div>
            </div>
          </template>

          <!-- 已忽略 tab -->
          <template v-else-if="privacyTab === 'ignored'">
            <div v-if="ignoredPaths.length === 0" class="empty-state">
              <span class="empty-icon" v-html="ignoreListSvg" />
              <div class="empty-text">{{ t('library.ignoredEmpty') }}</div>
              <div class="empty-hint">{{ t('library.ignoredEmptyHint') }}</div>
            </div>
            <div v-else-if="ignoredFiltered.length === 0" class="blocked-empty-hint">{{ t('library.privacySearchEmpty') }}</div>
            <div v-else class="ignored-list">
              <div class="ignored-bulk-bar">
                <div class="ignored-bulk-btns">
                  <button class="bulk-unignore-btn" @click="unignoreAll">{{ t('library.unignoreAll') }}</button>
                  <button class="bulk-delete-btn" @click="deleteAllIgnored">{{ t('library.deleteAll') }}</button>
                </div>
                <span class="ignored-delete-hint">{{ t('library.deleteHint') }}</span>
              </div>
              <div v-for="p in ignoredFiltered" :key="p" class="ignored-row">
                <span class="ignored-name" :title="p">{{ getBasename(p) }}</span>
                <span class="ignored-path" :title="p">{{ p }}</span>
                <button class="unignore-btn" @click="unignore(p)">{{ t('library.unignore') }}</button>
                <button class="delete-ignored-btn" @click="deleteIgnored(p)">{{ t('library.delete') }}</button>
              </div>
            </div>
          </template>

          <!-- 屏蔽目录 tab -->
          <template v-else>
            <div class="ignored-list">
              <div v-if="blockedDirs.length === 0" class="blocked-empty-hint">
                {{ t('library.blockedEmpty') }}
              </div>
              <div v-else class="blocked-desc">{{ t('library.blockedDesc') }}</div>
              <div v-for="dir in blockedDirs" :key="dir" class="ignored-row">
                <span class="ignored-path" style="flex:1" :title="dir">{{ dir }}</span>
                <button class="delete-ignored-btn" @click="removeBlockedDir(dir)">{{ t('library.removeDir') }}</button>
              </div>
              <button class="blocked-add-btn" @click="addBlockedDir">{{ t('library.addDir') }}</button>
            </div>
          </template>
        </template>

        <!-- 普通库视图 -->
        <template v-else>
          <!-- 排序栏 -->
          <div v-if="!store.loading && store.filtered.length > 0 && viewMode !== 'pinboard'" class="sort-bar">
            <span class="sort-bar-count">{{ t('library.count', { n: listSortedFiltered.length }) }}</span>

            <!-- 分页 -->
            <div v-if="totalPages > 1" class="pagination-controls">
              <button class="page-btn" :disabled="currentPage <= 1" @click="goToPage(currentPage - 1)">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M8 2L4 6l4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
              <span class="page-indicator">
                <input
                  class="page-input"
                  type="text"
                  inputmode="numeric"
                  :value="currentPage"
                  @keydown.enter="($event.target as HTMLInputElement).blur()"
                  @blur="onPageInputBlur($event)"
                  @focus="($event.target as HTMLInputElement).select()"
                /> / {{ totalPages }}
              </span>
              <button class="page-btn" :disabled="currentPage >= totalPages" @click="goToPage(currentPage + 1)">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M4 2l4 4-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
            </div>

            <div class="sort-bar-spacer" />
            <div class="sort-bar-right">
              <!-- 瀑布流按钮（仅图片分类） -->
              <button v-if="store.activeType === 'image'" class="masonry-popup-btn" @click="openMasonryWindow" :title="t('library.masonryTitle')">
                <span v-html="masonryViewSvg" />
                {{ t('library.masonry') }}
              </button>
              <!-- 显示设置下拉 -->
              <div class="qf-wrap">
                <button class="qf-trigger" :class="{ active: displayHasHidden }" @click.stop="showDisplayDropdown = !showDisplayDropdown">
                  <span v-html="displayEyeSvg" />
                  {{ t('library.displayBtn') }}
                  <span class="type-filter-caret" v-html="chevronDownSvg" :class="{ open: showDisplayDropdown }" />
                </button>
                <div v-if="showDisplayDropdown" class="qf-dropdown" @click.stop>
                  <!-- 网格视图显示设置 -->
                  <template v-if="viewMode === 'grid'">
                    <label class="type-filter-item">
                      <input type="checkbox" :checked="settingsStore.cardDisplay.duration" @change="onDisplayToggle('duration')" />
                      <span class="tfi-label">{{ t('library.displayDuration') }}</span>
                    </label>
                    <label class="type-filter-item">
                      <input type="checkbox" :checked="settingsStore.cardDisplay.count" @change="onDisplayToggle('count')" />
                      <span class="tfi-label">{{ t('library.displayCount') }}</span>
                    </label>
                    <label class="type-filter-item">
                      <input type="checkbox" :checked="settingsStore.cardDisplay.lastUsed" @change="onDisplayToggle('lastUsed')" />
                      <span class="tfi-label">{{ t('library.displayLastUsed') }}</span>
                    </label>
                    <label class="type-filter-item">
                      <input type="checkbox" :checked="settingsStore.cardDisplay.tags" @change="onDisplayToggle('tags')" />
                      <span class="tfi-label">{{ t('library.displayTags') }}</span>
                    </label>
                    <label class="type-filter-item">
                      <input type="checkbox" :checked="settingsStore.cardDisplay.fileSize" @change="onDisplayToggle('fileSize')" />
                      <span class="tfi-label">{{ t('library.displayFileSize') }}</span>
                    </label>
                    <div class="display-separator" />
                    <label class="type-filter-item">
                      <input type="checkbox" :checked="settingsStore.cardDisplay.cardBg" @change="onDisplayToggle('cardBg')" />
                      <span class="tfi-label">{{ t('library.displayCardBg') }}</span>
                    </label>
                    <label class="type-filter-item">
                      <input type="checkbox" :checked="settingsStore.cardDisplay.pinRunning" @change="onDisplayToggle('pinRunning')" />
                      <span class="tfi-label">{{ t('library.displayPinRunning') }}</span>
                    </label>
                  </template>
                  <!-- 列表视图显示设置 -->
                  <template v-else>
                    <label class="type-filter-item">
                      <input type="checkbox" :checked="settingsStore.listDisplay.size" @change="onListDisplayToggle('size')" />
                      <span class="tfi-label">{{ t('library.displayFileSize') }}</span>
                    </label>
                    <label class="type-filter-item">
                      <input type="checkbox" :checked="settingsStore.listDisplay.type" @change="onListDisplayToggle('type')" />
                      <span class="tfi-label">{{ t('library.listCols.type') }}</span>
                    </label>
                    <label class="type-filter-item">
                      <input type="checkbox" :checked="settingsStore.listDisplay.date" @change="onListDisplayToggle('date')" />
                      <span class="tfi-label">{{ t('library.listCols.date') }}</span>
                    </label>
                    <label class="type-filter-item">
                      <input type="checkbox" :checked="settingsStore.listDisplay.count" @change="onListDisplayToggle('count')" />
                      <span class="tfi-label">{{ t('library.listCols.count') }}</span>
                    </label>
                    <label class="type-filter-item">
                      <input type="checkbox" :checked="settingsStore.listDisplay.tags" @change="onListDisplayToggle('tags')" />
                      <span class="tfi-label">{{ t('library.displayTags') }}</span>
                    </label>
                    <div class="display-separator" />
                    <label class="type-filter-item">
                      <input type="checkbox" :checked="settingsStore.cardDisplay.pinRunning" @change="onDisplayToggle('pinRunning')" />
                      <span class="tfi-label">{{ t('library.displayPinRunning') }}</span>
                    </label>
                  </template>
                  <div class="display-separator" />
                  <div class="page-size-row">
                    <span class="tfi-label">{{ t('library.pageSize') }}</span>
                    <select class="page-size-select" :value="settingsStore.pageSize" @change="onPageSizeChange">
                      <option :value="50">50</option>
                      <option :value="100">100</option>
                      <option :value="200">200</option>
                      <option :value="500">500</option>
                    </select>
                  </div>
                  <div class="page-size-row">
                    <span class="tfi-label">{{ t('library.thumbnailSize') }}</span>
                    <div class="thumb-quality-wrap">
                      <button class="thumb-quality-trigger" @click.stop="showThumbQualityDropdown = !showThumbQualityDropdown">
                        {{ thumbnailQualityLabel }}
                        <span class="type-filter-caret" v-html="chevronDownSvg" :class="{ open: showThumbQualityDropdown }" />
                      </button>
                      <div v-if="showThumbQualityDropdown" class="thumb-quality-menu" @click.stop>
                        <button
                          v-for="option in thumbQualityOptions"
                          :key="option.key"
                          class="thumb-quality-option"
                          :class="{ active: activeThumbnailQuality === option.key }"
                          @click="setThumbnailQuality(option.size)"
                        >
                          <span>{{ option.label }}</span>
                          <span class="thumb-quality-size">{{ option.size }}px</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <!-- 高级筛选下拉 -->
              <div class="qf-wrap">
                <button class="qf-trigger" :class="{ active: quickFilters.length > 0 }" @click.stop="showQfDropdown = !showQfDropdown">
                  <span class="sort-icon" v-html="sortSvg" />
                  {{ t('library.filter') }}
                  <span class="qf-badge" v-if="quickFilters.length > 0">{{ quickFilters.length }}</span>
                  <span class="type-filter-caret" v-html="chevronDownSvg" :class="{ open: showQfDropdown }" />
                </button>
                <div v-if="showQfDropdown" class="qf-dropdown" @click.stop>
                  <label v-for="qf in quickFilterDefs" :key="qf.key" class="type-filter-item">
                    <input type="checkbox" :value="qf.key" v-model="quickFilters" />
                    <span class="tfi-label">{{ qf.label }}</span>
                  </label>
                  <div v-if="quickFilters.length > 0" class="type-filter-footer">
                    <button class="tfi-clear-btn" @click="quickFilters = []">{{ t('library.filterClear') }}</button>
                  </div>
                </div>
              </div>
              <span class="sort-icon" v-html="sortSvg" />
              <select class="sort-select-inline" :value="settingsStore.resourceSort" @change="onSortChange">
                <option value="lastUsed">{{ t('library.sortLastUsed') }}</option>
                <option value="recentlyAdded">{{ t('library.sortRecentlyAdded') }}</option>
                <option value="openCount">{{ t('library.sortOpenCount') }}</option>
                <option value="totalTime">{{ t('library.sortTotalTime') }}</option>
                <option value="fileSize">{{ t('library.sortFileSize') }}</option>
                <option value="modifiedAt">{{ t('library.sortModifiedAt') }}</option>
              </select>
            </div>
          </div>

          <div v-if="store.loading || (store.filtering && store.filtered.length === 0) || (listSorting && sortedListItems.length === 0)" class="empty-state" aria-busy="true">
            <div class="spinner" />
          </div>

          <div v-else-if="store.filtered.length === 0 && !showDocumentCreateEntry && !showAiRecommendations" class="empty-state">
            <span class="empty-icon" v-html="emptyIcon" />
            <div class="empty-text">{{ t('library.empty') }}</div>
            <div v-if="store.activeType === 'webpage'" class="empty-hint">
              {{ t('library.emptyWebpageHint') }}
              <button class="import-footer-btn" @click="showBookmarkModal = true" :disabled="browserImporting">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="16" height="16"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><path d="M21.17 8H12"/><path d="M3.95 6.06L8.54 14"/><path d="M10.88 21.94L15.46 14"/></svg>
                {{ browserImporting ? t('library.importingBookmarks') : t('library.importBookmarks') }}
              </button>
            </div>
            <div v-else-if="store.activeType === 'app'" class="empty-hint">
              {{ t('library.emptyAppHint') }}
              <button class="import-footer-btn" @click="addPresetApps" :disabled="presetAdding">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="16" height="16"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
                {{ presetAdding ? t('library.addingPresetApps') : t('library.addPresetApps') }}
              </button>
            </div>
            <div v-else class="empty-hint">{{ t('library.emptyDefaultHint') }}</div>
          </div>

          <div v-else ref="gridScrollRef" class="grid-scroll" :aria-busy="store.filtering || listSorting || visibleItems.length < pageItems.length" :class="{ 'has-ai-recommendations': showAiRecommendations }" @mousedown="onGridMousedown" @scroll="onContentScroll" @wheel="onContentWheel">
            <!-- 网格视图 / 热力模式（共用同一网格，热力模式给卡片叠加颜色） -->
            <!-- Pin Board -->
            <PinBoard
              ref="pinBoardRef"
              v-if="viewMode === 'pinboard'"
              :zoom="cardZoom"
              :batch-mode="batchMode"
              :selected-ids="selectedIds"
              @open="openResource"
              @open-many="openResourcesSequentially"
              @select="onCardSelect"
              @remove="removeResource"
              @ignore="ignoreResource"
              @refresh="() => {}"
            />

            <div v-else-if="viewMode !== 'list'" class="grid" :style="{ '--card-min-width': cardMinWidth + 'px' }">
                <button
                  v-if="showDocumentCreateEntry"
                  class="doc-create-card"
                  type="button"
                  :style="{ '--zoom': cardZoom }"
                  @click.stop="openDocumentCreateModal()"
                  @mousedown.stop
                >
                  <span class="doc-create-plus">+</span>
                  <span class="doc-create-title">{{ t('library.documents.createCard') }}</span>
                  <span class="doc-create-sub">{{ t('library.documents.createCardHint') }}</span>
                </button>
                <ResourceCard
                  v-for="(item, idx) in visibleItems"
                  :key="item.id"
                  v-memo="[item, idx, batchMode, selectedIds.has(item.id), cardZoom, store.activeType, statsPanel, statsPanel === 'heat' ? heatMax : 0, settingsStore.cardDisplay]"
                  :resource="item"
                  :item-index="idx"
                  :selectable="batchMode"
                  :selected="selectedIds.has(item.id)"
                  :card-zoom="cardZoom"
                  :show-micro-label="store.activeType === 'folder' || store.activeType === 'document'"
                  :heat-level="statsPanel === 'heat' ? heatLevel(item) : undefined"
                  :display="settingsStore.cardDisplay"
                  @toggle-select="toggleSelect(item)"
                  @shift-select="onCardShiftSelect(item)"
                  @select="onCardSelect"
                  @select-hint="onCardSelectHint"
                  @open="openResource"
                  @remove="removeResource"
                  @ignore="ignoreResource"
                  @set-private="setResourcePrivate"
                />
            </div>
            <!-- 列表视图 -->
            <div v-else-if="viewMode === 'list'" class="list-view" :style="{ '--list-zoom': cardZoom }">
              <div class="list-header" :style="colStyle">
                <span class="lh-thumb"></span>
                <span class="lh-name sortable-col" :class="{ active: listSortCol === 'name' }" @click="onColSort('name')" :title="t('library.listSortTitle')">
                  {{ t('library.listCols.name') }}<span class="sort-arrow" v-show="listSortCol === 'name'" v-html="listSortDesc ? arrowDownSvg : arrowUpSvg" />
                  <div class="col-resizer" @mousedown.stop="startColResize('name', $event)" />
                </span>
                <span v-if="settingsStore.listDisplay.size" class="lh-size sortable-col" :class="{ active: listSortCol === 'size' }" @click="onColSort('size')" :title="t('library.listSortTitle')">
                  {{ t('library.listCols.size') }}<span class="sort-arrow" v-show="listSortCol === 'size'" v-html="listSortDesc ? arrowDownSvg : arrowUpSvg" />
                  <div class="col-resizer" @mousedown.stop="startColResize('size', $event)" />
                </span>
                <span v-if="settingsStore.listDisplay.type" class="lh-type type-filter-col" :class="{ 'filter-active': activeFilterCount > 0 }" @click.stop="toggleTypeFilter($event)" :title="t('library.listFilterTitle')">
                  {{ t('library.listCols.type') }}
                  <span class="type-filter-badge" v-if="activeFilterCount > 0">{{ activeFilterCount }}</span>
                  <span class="type-filter-caret" v-html="chevronDownSvg" :class="{ open: showTypeFilter }" />
                  <div class="col-resizer" @mousedown.stop="startColResize('type', $event)" />
                </span>
                <!-- 类型 + 后缀 过滤下拉 -->
                <div v-if="showTypeFilter" class="type-filter-dropdown" :style="{ top: typeFilterPos.top + 'px', left: typeFilterPos.left + 'px' }" @click.stop>
                  <div class="tfi-sort-row">
                    <span class="tfi-sort-label">{{ t('library.listSort.title') }}</span>
                    <button class="tfi-sort-btn" :class="{ active: typeSortDir === 'asc' }" @click="typeSortDir = typeSortDir === 'asc' ? null : 'asc'">
                      <span v-html="arrowUpSvg" />{{ t('library.listSort.asc') }}
                    </button>
                    <button class="tfi-sort-btn" :class="{ active: typeSortDir === 'desc' }" @click="typeSortDir = typeSortDir === 'desc' ? null : 'desc'">
                      <span v-html="arrowDownSvg" />{{ t('library.listSort.desc') }}
                    </button>
                    <button v-if="activeFilterCount > 0" class="tfi-clear-btn tfi-clear-inline" @click="typeFilterArr = []; extFilterArr = []; typeSortDir = null">{{ t('library.filterClear') }}</button>
                  </div>
                  <div class="tfi-section-label tfi-section-sep">{{ t('library.listCols.type') }}</div>
                  <label v-for="typeItem in availableTypes" :key="typeItem.value" class="type-filter-item">
                    <input type="checkbox" :value="typeItem.value" v-model="typeFilterArr" />
                    <span class="tfi-label">{{ typeItem.label }}</span>
                    <span class="tfi-count">{{ typeItem.count }}</span>
                  </label>
                  <template v-if="availableExts.length > 0">
                    <div class="tfi-section-label tfi-section-sep">{{ t('library.listExt') }}</div>
                    <label v-for="e in availableExts" :key="e.ext" class="type-filter-item">
                      <input type="checkbox" :value="e.ext" v-model="extFilterArr" />
                      <span class="tfi-label tfi-ext">{{ e.ext }}</span>
                      <span class="tfi-count">{{ e.count }}</span>
                    </label>
                  </template>
                </div>
                <span v-if="settingsStore.listDisplay.date" class="lh-date sortable-col" :class="{ active: listSortCol === 'date' }" @click="onColSort('date')" :title="t('library.listSortTitle')">
                  {{ t('library.listCols.date') }}<span class="sort-arrow" v-show="listSortCol === 'date'" v-html="listSortDesc ? arrowDownSvg : arrowUpSvg" />
                  <div class="col-resizer" @mousedown.stop="startColResize('date', $event)" />
                </span>
                <span v-if="settingsStore.listDisplay.count" class="lh-count sortable-col" :class="{ active: listSortCol === 'count' }" @click="onColSort('count')" :title="t('library.listSortTitle')">
                  {{ t('library.listCols.count') }}<span class="sort-arrow" v-show="listSortCol === 'count'" v-html="listSortDesc ? arrowDownSvg : arrowUpSvg" />
                  <div class="col-resizer" @mousedown.stop="startColResize('count', $event)" />
                </span>
                <span v-if="settingsStore.listDisplay.tags" class="lh-tags">{{ t('library.listCols.tags') }}</span>
              </div>
              <ListRow
                v-for="(item, idx) in visibleItems"
                :key="item.id"
                v-memo="[item, idx, colStyle, selectedId === item.id, batchMode, selectedIds.has(item.id), store.runningMap.has(item.id), settingsStore.listDisplay.size, settingsStore.listDisplay.type, settingsStore.listDisplay.date, settingsStore.listDisplay.count, settingsStore.listDisplay.tags, locale]"
                :resource="item"
                :item-index="idx"
                :col-style="colStyle"
                :selected="selectedId === item.id"
                :batch-selected="batchMode && selectedIds.has(item.id)"
                :batch-mode="batchMode"
                :is-running="store.runningMap.has(item.id)"
                :play-title="store.runningMap.has(item.id) ? t('resource.killConfirm') : t('detail.open')"
                :show-size="settingsStore.listDisplay.size"
                :show-type="settingsStore.listDisplay.type"
                :show-date="settingsStore.listDisplay.date"
                :show-count="settingsStore.listDisplay.count"
                :show-tags="settingsStore.listDisplay.tags"
                @click="onListRowClick($event, item)"
                @dblclick="openResource(item)"
                @contextmenu="openListMenu($event, item)"
                @mouseenter="onListRowEnter($event, item)"
                @mouseleave="onListRowLeave"
                @play-click="store.runningMap.has(item.id) ? (listMenuKillTarget = item) : openResource(item)"
                @tag-click="onCardSelectHint(item)"
                @toggle-pin="toggleListPin(item)"
              />
            </div>
            <!-- 列表视图右键菜单 -->
            <Teleport to="body">
              <div v-if="listMenu.show" class="ctx-backdrop" @mousedown="listMenu.show = false" />
              <div v-if="listMenu.show" ref="listMenuRef" class="context-menu" :style="{ left: listMenu.x + 'px', top: listMenu.y + 'px' }">
                <button @click="onCardSelect(listMenu.item!); listMenu.show = false">
                  <span v-html="ctxIcons.detail" />{{ t('resource.detail') }}
                </button>
                <button @click="openResource(listMenu.item!); listMenu.show = false">
                  <span v-html="ctxIcons.open" />{{ t('resource.open') }}
                </button>
                <button v-if="isExeFile(listMenu.item!)" @click="listMenuAdminRun">
                  <span v-html="ctxIcons.shield" />{{ t('resource.admin') }}
                </button>
                <button v-if="listMenu.item!.type !== 'webpage'" @click="listMenuShowInFolder">
                  <span v-html="ctxIcons.folder" />{{ t('resource.showInFolder') }}
                </button>
                <button v-if="store.runningMap.has(listMenu.item!.id)" @click="listMenuKillTarget = listMenu.item!; listMenu.show = false" class="danger">
                  <span v-html="ctxIcons.kill" />{{ t('resource.kill') }}
                </button>
                <button @click="addToQuickPanel(listMenu.item!); listMenu.show = false">
                  <span v-html="ctxIcons.play" />{{ t('resource.addToQuickPanel') }}
                </button>
                <button @click="setResourcePrivate(listMenu.item!, !listMenu.item!.is_private); listMenu.show = false">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z"/></svg>{{ listMenu.item!.is_private ? t('resource.unsetPrivate') : t('resource.setPrivate') }}
                </button>
                <hr />
                <button @click="ignoreResource(listMenu.item!); listMenu.show = false" class="danger">
                  <span v-html="ctxIcons.ignore" />{{ t('resource.ignore') }}
                </button>
              </div>
              <!-- 强制结束确认对话框 -->
              <div v-if="listMenuKillTarget" class="kill-overlay" @mousedown.self="listMenuKillTarget = null">
                <div class="kill-dialog">
                  <div class="kill-title">{{ t('resource.killTitle') }}</div>
                  <div class="kill-msg">{{ t('resource.killMsg', { title: listMenuKillTarget.title }) }}</div>
                  <div class="kill-actions">
                    <button class="kill-cancel" @click="listMenuKillTarget = null">{{ t('resource.killCancel') }}</button>
                    <button class="kill-confirm" @click="doListKill">{{ t('resource.killConfirm') }}</button>
                  </div>
                </div>
              </div>
            </Teleport>
            <!-- 列表行悬浮提示 -->
            <Teleport to="body">
              <div v-if="listTooltip.show && listTooltip.item" class="lt-tooltip-popup" :style="{ left: listTooltip.x + 'px', top: listTooltip.y + 'px' }">
                <div class="lt-tt-header">
                  <span class="lt-tt-title">{{ listTooltip.item.title }}</span>
                  <span class="lt-tt-type">{{ listTypeLabel(listTooltip.item.type) }}</span>
                </div>
                <div v-if="store.runningMap.has(listTooltip.item.id)" class="lt-tt-running-row">
                  <span class="lt-tt-dot" />
                  <span class="lt-tt-running">{{ t('resource.running') }} · {{ t('resource.stats.session') }} {{ ltFmtDuration(Math.floor((store.clockTick - (store.runningMap.get(listTooltip.item.id) ?? store.clockTick)) / 1000)) }}</span>
                </div>
                <div class="lt-tt-stats">
                  <span v-if="listTooltip.item.total_run_time > 0"><span class="lt-tt-label">{{ t('resource.stats.duration') }}</span>{{ ltFmtDuration(listTooltip.item.total_run_time) }}</span>
                  <span v-if="listTooltip.item.open_count > 0"><span class="lt-tt-label">{{ t('library.listCols.count') }}</span>{{ t('resource.stats.count', { n: listTooltip.item.open_count }) }}</span>
                  <span v-if="listTooltip.item.last_run_at && !store.runningMap.has(listTooltip.item.id)"><span class="lt-tt-label">{{ t('resource.stats.last') }}</span>{{ ltFmtRelDate(listTooltip.item.last_run_at) }}</span>
                  <span v-if="listTooltip.item.file_size"><span class="lt-tt-label">{{ t('library.displayFileSize') }}</span>{{ fmtFileSize(listTooltip.item.file_size) }}</span>
                </div>
                <div v-if="listTooltip.item.tags?.length" class="lt-tt-tags">
                  <span v-for="tag in listTooltip.item.tags.slice(0, 4)" :key="tag.id" class="lt-tt-tag">{{ tag.name }}</span>
                  <span v-if="listTooltip.item.tags.length > 4" class="lt-tt-tag-more">+{{ listTooltip.item.tags.length - 4 }}</span>
                </div>
                <div v-if="listTooltip.item.note" class="lt-tt-note">{{ listTooltip.item.note }}</div>
                <div v-if="aiMatchMap.get(listTooltip.item.id)" class="lt-tt-ai">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="var(--accent)"><path d="M12 2l1.5 4.5L18 8l-4.5 1.5L12 14l-1.5-4.5L6 8l4.5-1.5L12 2z"/><path d="M19 13l.75 2.25L22 16l-2.25.75L19 19l-.75-2.25L16 16l2.25-.75L19 13z" opacity=".6"/></svg>
                  <span v-html="highlightAiSnippet(aiMatchMap.get(listTooltip.item.id)!, 100)" />
                </div>
              </div>
            </Teleport>
            <!-- 滚动到最底部才显示的导入按钮 -->
            <div
              v-if="store.activeType === 'webpage' || store.activeType === 'app'"
              class="import-footer"
              :class="{ visible: footerVisible }"
            >
              <button v-if="store.activeType === 'webpage'" class="import-footer-btn" @click="showBookmarkModal = true" :disabled="browserImporting">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="16" height="16"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><path d="M21.17 8H12"/><path d="M3.95 6.06L8.54 14"/><path d="M10.88 21.94L15.46 14"/></svg>
                {{ browserImporting ? t('library.importingBookmarks') : t('library.importBookmarks') }}
              </button>
              <button v-if="store.activeType === 'app'" class="import-footer-btn" @click="addPresetApps" :disabled="presetAdding">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="16" height="16"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
                {{ presetAdding ? t('library.addingPresetApps') : t('library.addPresetApps') }}
              </button>
            </div>
          </div>
          <section
            v-if="showAiRecommendations"
            class="ai-recommendations"
            :aria-busy="aiStore.semanticLoading"
          >
            <div class="ai-recommendations-header">
              <span class="ai-recommendations-icon" aria-hidden="true">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                  <path d="M12 3l1.3 3.9L17 8.5l-3.7 1.6L12 14l-1.3-3.9L7 8.5l3.7-1.6L12 3z" fill="currentColor"/>
                  <path d="M19 13l.7 2 2.3.7-2.3.7-.7 2.3-.7-2.3-2.3-.7 2.3-.7.7-2z" fill="currentColor" opacity=".6"/>
                </svg>
              </span>
              <span class="ai-recommendations-title">{{ t('library.aiRecommendations') }}</span>
              <span v-if="!aiStore.semanticLoading" class="ai-recommendations-count">{{ aiRecommendedItems.length }}</span>
              <span v-else class="ai-recommendations-loading">
                <span class="ai-recommendations-spinner" />
                {{ t('library.aiRecommendationsLoading') }}
              </span>
            </div>
            <div
              v-if="aiRecommendedItems.length > 0"
              ref="aiRecommendationsTrackRef"
              class="ai-recommendations-track"
              @wheel.prevent="onAiRecommendationsWheel"
              @pointerdown="startAiRecommendationsDrag"
              @pointermove="moveAiRecommendationsDrag"
              @pointerup="stopAiRecommendationsDrag"
              @pointercancel="stopAiRecommendationsDrag"
            >
              <div
                v-for="(item, idx) in aiRecommendedItems"
                :key="`ai-${item.id}`"
                class="ai-recommendation-item"
                @click.capture="onAiRecommendationItemClick($event, item)"
              >
                <ResourceCard
                  :resource="item"
                  :item-index="idx"
                  :card-zoom="aiRecommendationZoom"
                  :show-micro-label="store.activeType === 'folder' || store.activeType === 'document'"
                  :display="settingsStore.cardDisplay"
                  :ai-match="aiMatchMap.get(item.id)"
                  @select="onCardSelect"
                  @select-hint="onCardSelectHint"
                  @remove="removeResource"
                  @ignore="ignoreResource"
                  @set-private="setResourcePrivate"
                />
              </div>
            </div>
          </section>
        </template>
      </div>

      <!-- 右侧标签过滤面板（始终渲染，可折叠；统计面板开启时隐藏） -->
      <div v-show="!statsPanel" class="tag-panel" :class="{ collapsed: tagPanelCollapsed, 'no-transition': tagPanelResizing }" :style="tagPanelCollapsed ? {} : { width: tagPanelWidth + 'px' }">
        <!-- 折叠/展开切换条 -->
        <button
          class="panel-toggle"
          @click="tagPanelCollapsed = !tagPanelCollapsed"
          :title="tagPanelCollapsed ? t('sidebar.expand') : t('sidebar.collapse')"
        >
          <span v-html="tagPanelCollapsed ? chevronLeftSvg : chevronRightSvg" />
        </button>

        <!-- 调整宽度手柄（收起栏右边） -->
        <div v-if="!tagPanelCollapsed" class="tag-panel-resize-handle" @mousedown.prevent.stop="onTagPanelResizeStart" />

        <!-- 面板内容 -->
        <div class="tag-panel-inner">
          <!-- 普通筛选视图 -->
          <template v-if="!tagManageMode">
            <div class="tag-panel-header">
              <span class="tag-panel-title">{{ t('library.tagPanel.title') }}</span>
              <div class="tag-header-right">
                <select class="tag-sort-select" :value="settingsStore.tagSort" @change="onTagSortChange">
                  <option value="lastUsed">{{ t('library.tagPanel.sort.lastUsed') }}</option>
                  <option value="count">{{ t('library.tagPanel.sort.count') }}</option>
                  <option value="name">{{ t('library.tagPanel.sort.name') }}</option>
                </select>
                <button v-if="store.activeTags.length || store.excludedTags.length" class="clear-tags-btn" @click="store.activeTags.splice(0); store.excludedTags.splice(0)">
                  {{ t('library.filterClear') }}
                </button>
                <button class="tag-manage-btn" @click="openTagManage" :title="t('library.tagPanel.manage')">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                </button>
              </div>
            </div>
            <input v-model="tagSearch" class="tag-search-input" :placeholder="t('library.tagPanel.title')" />
            <div v-if="availableTags.length" class="tag-list">
              <button
                v-for="tag in availableTags"
                :key="tag.id"
                class="tag-chip"
                :class="{ active: store.activeTags.includes(tag.id), excluded: store.excludedTags.includes(tag.id), pinned: tag.pinned }"
                @click="toggleTag(tag.id)"
                @contextmenu.prevent="toggleExcludeTag(tag.id)"
                :title="t('library.tagChipTitle')"
              >
                <svg v-if="tag.pinned" width="9" height="9" viewBox="0 0 24 24" fill="currentColor" style="opacity:.6;flex-shrink:0"><path d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z"/></svg>
                <span class="tag-chip-name">{{ tag.name }}</span>
                <span class="tag-chip-count">{{ tag.count }}</span>
              </button>
            </div>
            <div v-else class="no-tags">{{ t('library.noTags') }}</div>
          </template>

          <!-- 标签管理视图 -->
          <template v-else>
            <div class="tag-panel-header">
              <button class="tag-manage-back" @click="closeTagManage">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M15 18l-6-6 6-6"/></svg>
              </button>
              <span class="tag-panel-title">{{ t('library.tagPanel.manageTitle') }}</span>
            </div>
            <input v-model="manageTagSearch" class="tag-search-input tag-manage-search" :placeholder="t('library.tagPanel.search')" />
            <div class="tag-manage-list">
              <div v-if="!filteredManageTags.length" class="no-tags">{{ t('library.noTags') }}</div>
              <div v-for="tag in filteredManageTags" :key="tag.id" class="tag-manage-row">
                <template v-if="editingTagId === tag.id">
                  <input
                    class="tag-manage-edit-input"
                    v-model="editingTagName"
                    @keydown.enter="saveTagEdit"
                    @keydown.escape="cancelTagEdit"
                    @blur="saveTagEdit"
                    :ref="el => { if (el) (el as HTMLInputElement).focus() }"
                  />
                </template>
                <template v-else>
                  <span class="tag-manage-name">{{ tag.name }}</span>
                </template>
                <div class="tag-manage-actions">
                  <button class="tag-manage-action" :class="{ active: tag.pinned }" @click="toggleTagPin(tag)" :title="tag.pinned ? t('library.tagPanel.unpin') : t('library.tagPanel.pin')">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z"/></svg>
                  </button>
                  <button class="tag-manage-action" :class="{ active: editingTagId === tag.id }" @mousedown.prevent @click="editingTagId === tag.id ? saveTagEdit() : startTagEdit(tag)" :title="t('library.tagPanel.edit')">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                  </button>
                  <button class="tag-manage-action danger" @click="deleteManageTag(tag)" :title="t('library.tagPanel.delete')">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                  </button>
                </div>
              </div>
            </div>
          </template>
        </div>
      </div>

      <!-- 统计面板 -->
      <div v-if="statsPanel" class="stats-panel" :class="{ 'no-transition': statsPanelResizing }" :style="{ width: statsPanelWidth + 'px' }">
        <div class="stats-panel-resize-handle" @mousedown.prevent.stop="onStatsPanelResizeStart" />
        <div class="stats-panel-header">
          <div class="stats-tabs">
            <button class="stats-tab" :class="{ active: statsPanel === 'heat' }" @click="statsPanel = 'heat'">
              <span v-html="heatTabSvg" />{{ t('library.statsPanel.heat') }}
            </button>
            <button class="stats-tab" :class="{ active: statsPanel === 'timeline' }" @click="statsPanel = 'timeline'">
              <span v-html="timelineTabSvg" />{{ t('library.statsPanel.timeline') }}
            </button>
          </div>
          <button class="stats-close-btn" @click="closeStatsPanel" :title="t('library.statsPanel.close')">
            <span v-html="closeSvg" />
          </button>
        </div>

        <!-- 热力图 tab -->
        <div v-if="statsPanel === 'heat'" class="stats-content">
          <div class="heat-legend">
            <span class="heat-legend-label">{{ t('library.statsPanel.heatLegend') }}</span>
            <div class="heat-legend-bar">
              <span v-for="lv in 8" :key="lv" class="heat-swatch" :class="`heat-${lv - 1}`" />
            </div>
            <div class="heat-legend-labels">
              <span>{{ t('library.statsPanel.heatLow') }}</span>
              <span>{{ t('library.statsPanel.heatHigh') }}</span>
            </div>
          </div>
          <div class="heat-top-title">{{ t('library.statsPanel.topResources') }}</div>
          <div class="heat-top-list">
            <div v-for="item in topHeatResources" :key="item.id" class="heat-top-row" @click="openResource(item)" @contextmenu.prevent="openHeatMenu($event, item)">
              <div class="heat-top-bar-wrap">
                <div class="heat-top-bar" :class="`heat-${heatLevel(item)}`" :style="{ width: (item.open_count / heatMax * 100) + '%' }" />
              </div>
              <span class="heat-top-name" :title="item.title || item.file_path">{{ item.title || item.file_path.replace(/^.*[\\/]/, '') }}</span>
              <span class="heat-top-count">{{ item.open_count }}</span>
            </div>
            <div v-if="topHeatResources.length === 0" class="stats-empty">{{ t('library.noResources') }}</div>
          </div>
          <!-- 热力图右键菜单 -->
          <Teleport to="body">
            <div v-if="heatMenu.show" class="ctx-backdrop" @mousedown="heatMenu.show = false" />
            <div v-if="heatMenu.show" ref="heatMenuRef" class="context-menu" :style="{ left: heatMenu.x + 'px', top: heatMenu.y + 'px' }">
              <button @click="onCardSelect(heatMenu.item!); heatMenu.show = false">
                <span v-html="ctxIcons.detail" />{{ t('resource.detail') }}
              </button>
              <button @click="openResource(heatMenu.item!); heatMenu.show = false">
                <span v-html="ctxIcons.open" />{{ t('resource.open') }}
              </button>
              <button v-if="isExeFile(heatMenu.item!)" @click="heatMenuAdminRun">
                <span v-html="ctxIcons.shield" />{{ t('resource.admin') }}
              </button>
              <button v-if="heatMenu.item!.type !== 'webpage'" @click="heatMenuShowInFolder">
                <span v-html="ctxIcons.folder" />{{ t('resource.showInFolder') }}
              </button>
              <hr />
              <button @click="ignoreResource(heatMenu.item!); heatMenu.show = false" class="danger">
                <span v-html="ctxIcons.ignore" />{{ t('resource.ignore') }}
              </button>
            </div>
          </Teleport>
        </div>

        <!-- 时间线 tab -->
        <div v-if="statsPanel === 'timeline'" class="stats-content tl-scroll">
          <div class="tl-date-range">
            <div class="tl-date-field">
              <label class="tl-date-label">{{ t('library.statsPanel.from') }}</label>
              <input type="date" class="tl-date-input" v-model="timelineStart" :max="timelineEnd" />
            </div>
            <span class="tl-date-sep">—</span>
            <div class="tl-date-field">
              <label class="tl-date-label">{{ t('library.statsPanel.to') }}</label>
              <input type="date" class="tl-date-input" v-model="timelineEnd" :min="timelineStart" :max="isoToday()" />
            </div>
          </div>
          <div v-if="timelineData.length === 0" class="stats-empty">{{ timelineStart }} ~ {{ timelineEnd }} 无使用记录</div>
          <div v-else class="tl-feed">
            <template v-for="(day, di) in timelineData" :key="day.isoDate">
              <!-- 日期分隔线 -->
              <div class="tl-sep">
                <span class="tl-sep-line" />
                <span class="tl-sep-label">{{ day.label }}</span>
                <span class="tl-sep-line" />
              </div>
              <!-- 每个资源 -->
              <div
                v-for="(r, ri) in day.resources"
                :key="r.id"
                class="tl-entry"
                :class="{ 'no-line': di === timelineData.length - 1 && ri === day.resources.length - 1 }"
                @click="onCardSelect(r)"
                :title="r.title || r.file_path"
              >
                <div class="tl-spine">
                  <div class="tl-dot" />
                  <div class="tl-line" />
                </div>
                <div class="tl-body">
                  <span class="tl-name">{{ r.title || r.file_path.replace(/^.*[\\/]/, '') }}</span>
                  <span class="tl-time">{{ formatTime(r.last_run_at) }}</span>
                </div>
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>

    <!-- 详情弹窗（Teleport to body） -->
    <ResourceDetailPanel
      v-if="selectedResource"
      :resource="selectedResource"
      :show-hint="detailShowHint"
      @open="openResource"
      @close="selectedId = null; detailShowHint = false"
    />

    <Teleport to="body">
      <div v-if="showDocumentCreateModal" class="modal-overlay" @mousedown.self="showDocumentCreateModal = false">
        <div class="doc-create-modal">
          <div class="batch-modal-title">{{ t('library.documents.modalTitle') }}</div>
          <div class="doc-create-types">
            <button
              v-for="opt in documentCreateOptions"
              :key="opt.kind"
              class="doc-type-opt"
              :class="{ active: documentCreateKind === opt.kind }"
              @click="documentCreateKind = opt.kind"
            >
              <span class="doc-type-icon" v-html="opt.icon" />
              <span class="doc-type-main">{{ opt.label }}</span>
              <span class="doc-type-sub">{{ opt.desc }}</span>
            </button>
          </div>
          <input
            v-model="documentCreateTitle"
            class="doc-create-input"
            :placeholder="t('library.documents.titlePlaceholder')"
            @keydown.enter.prevent="createDocumentResource"
          />
          <div class="batch-modal-actions">
            <button class="bm-cancel" @click="showDocumentCreateModal = false">{{ t('library.cancelBtn') }}</button>
            <button class="bm-confirm" :disabled="documentCreating" @click="createDocumentResource">
              {{ documentCreating ? t('library.documents.creating') : t('library.confirmBtn') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div v-if="noteEditor.show" class="modal-overlay note-editor-overlay" @mousedown.self="closeNoteEditor">
        <div class="note-editor-modal">
          <div class="note-editor-head">
            <div class="note-editor-title">{{ noteEditor.title }}</div>
            <div class="note-editor-actions">
              <div class="note-insert-image-wrap">
                <button class="bm-cancel" type="button" :aria-describedby="'note-insert-image-tip'" @click="insertNoteImage">
                  {{ t('library.documents.insertImage') }}
                </button>
                <div id="note-insert-image-tip" class="note-insert-image-tip" role="tooltip">
                  {{ t('library.documents.insertImageHint') }}
                </div>
              </div>
              <div v-if="noteEditor.selectedImageId" class="note-image-toolbar">
                <button type="button" :class="{ active: noteEditor.selectedImageAlign === 'left' }" @mousedown.prevent @click="setSelectedImageAlign('left')">{{ t('library.documents.wrapLeft') }}</button>
                <button type="button" :class="{ active: noteEditor.selectedImageAlign === 'inline' }" @mousedown.prevent @click="setSelectedImageAlign('inline')">{{ t('library.documents.wrapInline') }}</button>
                <button type="button" :class="{ active: noteEditor.selectedImageAlign === 'right' }" @mousedown.prevent @click="setSelectedImageAlign('right')">{{ t('library.documents.wrapRight') }}</button>
              </div>
              <button
                v-if="noteEditor.dirty"
                class="note-editor-dirty"
                type="button"
                :disabled="noteEditor.saving"
                @click="saveLocalNote"
              >{{ t('library.documents.unsaved') }}</button>
              <button class="bm-cancel" @click="closeNoteEditor">{{ t('library.cancelBtn') }}</button>
              <button class="bm-confirm" :disabled="noteEditor.saving" @click="saveAndCloseLocalNote">
                {{ noteEditor.saving ? t('library.documents.saving') : t('library.documents.saveAndClose') }}
              </button>
            </div>
          </div>
          <div class="note-editor-subbar">
            <div class="note-subbar-left">
              <button
                type="button"
                class="note-outline-toggle"
                :class="{ active: noteOutlineOpen }"
                :title="t('library.documents.outlineToggle')"
                :aria-expanded="noteOutlineOpen"
                data-testid="note-outline-toggle"
                @click="toggleNoteOutline"
              >
                <ListTree :size="15" />
                <span>{{ t('library.documents.outline') }}</span>
                <span v-if="noteOutlineItems.length > 0" class="note-outline-count">{{ noteOutlineItems.length }}</span>
              </button>
              <span class="note-subbar-sep" aria-hidden="true" />
              <div class="note-heading-group" role="group" :aria-label="t('library.documents.outline')">
                <button
                  type="button"
                  class="note-heading-btn"
                  :class="{ active: noteActiveHeadingLevel === 1 }"
                  :title="t('library.documents.heading1Hint')"
                  data-testid="note-heading-h1"
                  @mousedown.prevent
                  @click="applyNoteHeading(1)"
                >H1</button>
                <button
                  type="button"
                  class="note-heading-btn"
                  :class="{ active: noteActiveHeadingLevel === 2 }"
                  :title="t('library.documents.heading2Hint')"
                  data-testid="note-heading-h2"
                  @mousedown.prevent
                  @click="applyNoteHeading(2)"
                >H2</button>
                <button
                  type="button"
                  class="note-heading-btn"
                  :class="{ active: noteActiveHeadingLevel === 3 }"
                  :title="t('library.documents.heading3Hint')"
                  data-testid="note-heading-h3"
                  @mousedown.prevent
                  @click="applyNoteHeading(3)"
                >H3</button>
              </div>
            </div>
            <div class="note-search-box" :class="{ 'has-query': !!noteSearchQuery, 'no-match': !!noteSearchQuery.trim() && noteSearchMatches.length === 0 }">
              <Search :size="14" class="note-search-icon" />
              <input
                ref="noteSearchInputRef"
                v-model="noteSearchQuery"
                type="text"
                class="note-search-input"
                :placeholder="t('library.documents.searchPlaceholder')"
                :aria-label="t('library.documents.searchPlaceholder')"
                data-testid="note-search-input"
                @keydown="handleNoteSearchKeydown"
              />
              <span
                v-if="noteSearchQuery.trim()"
                class="note-search-count"
                data-testid="note-search-count"
              >
                {{ noteSearchMatches.length > 0 ? `${noteSearchIndex + 1} / ${noteSearchMatches.length}` : t('library.documents.searchNoMatch') }}
              </span>
              <button
                v-if="noteSearchQuery.trim()"
                type="button"
                class="note-search-nav-btn"
                :disabled="noteSearchMatches.length === 0"
                :title="t('library.documents.searchPrev')"
                :aria-label="t('library.documents.searchPrev')"
                data-testid="note-search-prev"
                @click="stepNoteSearch(-1)"
              ><ChevronUp :size="14" /></button>
              <button
                v-if="noteSearchQuery.trim()"
                type="button"
                class="note-search-nav-btn"
                :disabled="noteSearchMatches.length === 0"
                :title="t('library.documents.searchNext')"
                :aria-label="t('library.documents.searchNext')"
                data-testid="note-search-next"
                @click="stepNoteSearch(1)"
              ><ChevronDown :size="14" /></button>
              <button
                v-if="noteSearchQuery"
                type="button"
                class="note-search-nav-btn"
                :title="t('library.documents.searchClear')"
                :aria-label="t('library.documents.searchClear')"
                data-testid="note-search-clear"
                @click="clearNoteSearch(true)"
              ><X :size="13" /></button>
            </div>
          </div>
          <div class="note-editor-workspace">
            <aside v-if="noteOutlineOpen" class="note-outline-sidebar" data-testid="note-outline-sidebar" :aria-label="t('library.documents.outlineTitle')">
              <div class="note-outline-head">
                <span class="note-outline-head-title">{{ t('library.documents.outlineTitle') }}</span>
                <button
                  type="button"
                  class="note-outline-collapse-btn"
                  :title="t('library.documents.outlineCollapse')"
                  :aria-label="t('library.documents.outlineCollapse')"
                  @click="toggleNoteOutline"
                ><PanelLeftClose :size="15" /></button>
              </div>
              <div class="note-outline-list">
                <template v-if="noteOutlineItems.length > 0">
                  <div
                    v-for="{ item, hasChildren, collapsed, hits } in noteOutlineView.rows"
                    :key="item.id"
                    class="note-outline-item"
                    :class="[`level-${item.level}`, { active: visibleNoteOutlineId === item.id, 'has-hit': hits > 0 }]"
                    data-testid="note-outline-item"
                  >
                    <button
                      v-if="hasChildren"
                      type="button"
                      class="note-outline-branch"
                      data-testid="note-outline-branch"
                      :aria-expanded="!collapsed"
                      :aria-label="t(collapsed ? 'library.documents.expandSection' : 'library.documents.collapseSection', { title: item.title })"
                      :title="t(collapsed ? 'library.documents.expandSection' : 'library.documents.collapseSection', { title: item.title })"
                      @mousedown.prevent
                      @click="toggleNoteSection(item.id)"
                    >
                      <ChevronRight v-if="collapsed" :size="15" />
                      <ChevronDown v-else :size="15" />
                    </button>
                    <button
                      type="button"
                      class="note-outline-jump"
                      :title="item.title"
                      :aria-current="visibleNoteOutlineId === item.id ? 'location' : undefined"
                      @click="jumpToNoteOutline(item)"
                    >
                      <span class="note-outline-item-text">{{ item.title }}</span>
                      <span v-if="hits" class="note-outline-hit-badge">{{ hits }}</span>
                    </button>
                  </div>
                </template>
                <div v-else class="note-outline-empty">
                  <div class="note-outline-empty-title">{{ t('library.documents.outlineEmpty') }}</div>
                  <p class="note-outline-empty-hint">{{ t('library.documents.outlineEmptyHint') }}</p>
                </div>
              </div>
              <div class="note-outline-footer">
                <button
                  type="button"
                  class="note-outline-add-btn"
                  data-testid="note-outline-add"
                  @click="addNewNoteChapter"
                >
                  <Plus :size="14" />
                  <span>{{ t('library.documents.addChapter') }}</span>
                </button>
              </div>
            </aside>
            <div ref="noteBodyRef" class="note-editor-body" @scroll="handleNoteBodyScroll" @wheel.passive="clearPinnedOutlineJump" @pointerdown="clearPinnedOutlineJump">
              <div
                ref="noteSurfaceRef"
                class="note-editor-surface"
                contenteditable="true"
                spellcheck="false"
                @beforeinput="captureNoteUndoSnapshot"
                @input="handleNoteInput"
                @keydown="handleNoteKeydown"
                @keyup="syncNoteCursorContext"
                @mouseup="syncNoteCursorContext"
                @paste="handleNotePaste"
                @drop.prevent="handleNoteDrop"
                @dragover.prevent
                @click="handleNoteSurfaceClick"
                @dblclick.capture.prevent.stop="handleNoteSurfaceDoubleClick"
                @dragstart="handleNoteDragStart"
                @mousedown="handleNoteSurfaceMouseDown"
              />
            </div>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div v-if="noteEditor.previewImage" class="note-image-preview" role="dialog" aria-modal="true" @click="noteEditor.previewImage = ''">
        <img :src="noteEditor.previewImage" alt="" @click.stop />
        <button type="button" class="note-image-preview-close" aria-label="Close" @click.stop="noteEditor.previewImage = ''">&times;</button>
      </div>
    </Teleport>

    <!-- 框选矩形 -->
    <Teleport to="body">
      <div v-if="boxSel.active" class="box-sel-rect" :style="{
        left: Math.min(boxSel.x0, boxSel.x1) + 'px',
        top:  Math.min(boxSel.y0, boxSel.y1) + 'px',
        width:  Math.abs(boxSel.x1 - boxSel.x0) + 'px',
        height: Math.abs(boxSel.y1 - boxSel.y0) + 'px',
      }" />
    </Teleport>

    <!-- 拖入提示 Toast -->
    <Teleport to="body">
      <Transition name="toast-slide">
        <div v-if="dropHintVisible" class="toast-wrap">
          <div class="toast-card">
            <div class="toast-body">
              <span class="toast-label" style="color:#f59e0b">{{ t('library.dropHintLabel') }}</span>
              <span class="toast-filename">{{ t('library.dropHintMsg') }}</span>
            </div>
            <button class="toast-close-btn" @click="dropHintVisible = false" v-html="closeSvg" />
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 导入结果 Toast -->
    <Teleport to="body">
      <Transition name="toast-slide">
        <div v-if="importToastVisible" class="toast-wrap">
          <div class="toast-card">
            <div class="toast-body">
              <span class="toast-label" style="color:var(--accent)">{{ t('addModal.scan.import') }}</span>
              <span class="toast-filename">{{ importToastMsg }}</span>
            </div>
            <button class="toast-close-btn" @click="importToastVisible = false" v-html="closeSvg" />
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- 忽略撤销 Toast -->
    <Teleport to="body">
      <Transition name="toast-slide">
        <div v-if="toastResource" class="toast-wrap">
          <div class="toast-card">
            <div class="toast-body">
              <span class="toast-label">{{ t('library.toastIgnored') }}</span>
              <span class="toast-filename" :title="toastResource.file_path">{{ getBasename(toastResource.file_path) }}</span>
            </div>
            <button class="toast-undo-btn" @click="undoIgnore">{{ t('library.toastUndo') }}</button>
            <button class="toast-close-btn" @click="dismissToast" v-html="closeSvg" />
            <div class="toast-progress-bar">
              <div :key="toastKey" class="toast-progress-fill" />
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>


    <!-- 批量改分类弹窗 -->
    <Teleport to="body">
      <div v-if="showBatchType" class="modal-overlay" @mousedown.self="showBatchType = false">
        <div class="batch-modal">
          <div class="batch-modal-title">{{ t('library.batchTypeTitle') }}</div>
          <div class="batch-modal-hint">{{ t('library.batchTypeHint', { n: selectedIds.size }) }}</div>
          <div class="type-grid">
            <button
              v-for="typeOpt in typeOptions"
              :key="typeOpt.value"
              class="type-opt"
              :class="{ active: batchTargetType === typeOpt.value }"
              @click="batchTargetType = typeOpt.value"
            >{{ typeOpt.label }}</button>
          </div>
          <div class="batch-modal-actions">
            <button class="bm-cancel" @click="showBatchType = false">{{ t('library.cancelBtn') }}</button>
            <button class="bm-confirm" :disabled="!batchTargetType" @click="doBatchType">{{ t('library.confirmBtn') }}</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 批量加标签弹窗 -->
    <Teleport to="body">
      <div v-if="showBatchTag" class="modal-overlay" @mousedown.self="showBatchTag = false">
        <div class="batch-modal">
          <div class="batch-modal-title">{{ t('library.batchTagTitle') }}</div>
          <div class="batch-modal-hint">{{ t('library.batchTagHint', { n: selectedIds.size }) }}</div>
          <div class="batch-tag-area">
            <span v-for="bt in batchTags" :key="bt.id" class="tag-chip">
              {{ bt.name }}
              <button class="tag-remove" @click="batchTags = batchTags.filter(x => x.id !== bt.id)">
                <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4l8 8M12 4l-8 8"/></svg>
              </button>
            </span>
            <div class="batch-tag-input-wrap">
              <input
                v-model="batchTagInput"
                class="tag-input"
                :placeholder="t('library.batchTagPlaceholder')"
                @keydown.enter.prevent="addBatchTag"
                @keydown.188.prevent="addBatchTag"
              />
              <Transition name="fade-in">
                <div v-if="batchTagInput.trim()" class="batch-tag-enter-badge">
                  {{ t('library.tagEnterTip') }}
                </div>
              </Transition>
            </div>
          </div>
          <div v-if="batchTagSuggestions.length" class="tag-suggestions">
            <button
              v-for="tag in batchTagSuggestions"
              :key="tag.id"
              class="sug-btn"
              @mousedown.prevent="pickBatchTag(tag)"
            >{{ tag.name }}<span class="sug-count">{{ tag.count }}</span></button>
          </div>
          <div class="batch-modal-actions">
            <button class="bm-cancel" @click="showBatchTag = false">{{ t('library.cancelBtn') }}</button>
            <button class="bm-confirm" :disabled="batchTags.length === 0" @click="doBatchTag">{{ t('library.confirmBtn') }}</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 批量换路径弹窗 -->
    <Teleport to="body">
      <div v-if="showBatchPath" class="modal-overlay" @mousedown.self="showBatchPath = false">
        <div class="batch-modal">
          <div class="batch-modal-title">{{ t('library.batchPath.title') }}</div>
          <!-- 模式切换 -->
          <div class="path-mode-tabs">
            <button class="path-mode-tab" :class="{ active: pathMode === 'drive' }" @click="pathMode = 'drive'">{{ t('library.batchPath.modeDrive') }}</button>
            <button class="path-mode-tab" :class="{ active: pathMode === 'prefix' }" @click="pathMode = 'prefix'">{{ t('library.batchPath.modePrefix') }}</button>
          </div>
          <!-- 换盘符模式 -->
          <template v-if="pathMode === 'drive'">
            <div class="batch-modal-hint">{{ t('library.batchPath.driveHint') }}</div>
            <div class="drive-row">
              <select v-model="driveFrom" class="drive-select">
                <option value="" disabled>{{ t('library.batchPath.driveFrom') }}</option>
                <option v-for="d in driveLetters" :key="d" :value="d">{{ d }}:</option>
              </select>
              <span class="drive-arrow" v-html="arrowSvg" />
              <select v-model="driveTo" class="drive-select">
                <option value="" disabled>{{ t('library.batchPath.driveTo') }}</option>
                <option v-for="d in driveLetters" :key="d" :value="d">{{ d }}:</option>
              </select>
            </div>
          </template>
          <!-- 换前缀模式 -->
          <template v-else>
            <div class="batch-modal-hint">{{ t('library.batchPath.prefixHint') }}</div>
            <div class="path-inputs">
              <label>
                <span class="path-label">{{ t('library.batchPath.oldPrefix') }}</span>
                <input v-model="batchOldPath" class="path-input" placeholder="D:\Games" />
              </label>
              <label>
                <span class="path-label">{{ t('library.batchPath.newPrefix') }}</span>
                <input v-model="batchNewPath" class="path-input" placeholder="E:\Games" />
              </label>
            </div>
          </template>
          <div class="batch-modal-actions">
            <button class="bm-cancel" @click="showBatchPath = false">{{ t('library.cancelBtn') }}</button>
            <button class="bm-confirm" :disabled="!canConfirmPath" @click="doBatchPath">{{ t('library.confirmBtn') }}</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 批量忽略确认弹窗 -->
    <Teleport to="body">
      <div v-if="showBatchIgnore" class="modal-overlay" @mousedown.self="showBatchIgnore = false">
        <div class="batch-modal">
          <div class="batch-modal-title batch-warn-title">{{ t('library.batchIgnoreTitle') }}</div>
          <div class="batch-modal-hint">{{ t('library.batchIgnoreHint', { n: selectedIds.size }) }}</div>
          <div class="batch-modal-actions">
            <button class="bm-cancel" @click="showBatchIgnore = false">{{ t('library.cancelBtn') }}</button>
            <button class="bm-confirm bm-warn" @click="doBatchIgnore">{{ t('library.batchIgnoreConfirm') }}</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 批量删除确认弹窗 -->
    <Teleport to="body">
      <div v-if="showBatchDelete" class="modal-overlay" @mousedown.self="showBatchDelete = false">
        <div class="batch-modal">
          <div class="batch-modal-title batch-danger-title">{{ t('library.batchDeleteTitle') }}</div>
          <div class="batch-modal-hint">{{ t('library.batchDeleteHint', { n: selectedIds.size }) }}</div>
          <div class="batch-modal-actions">
            <button class="bm-cancel" @click="showBatchDelete = false">{{ t('library.cancelBtn') }}</button>
            <button class="bm-confirm bm-danger" @click="doBatchDelete">{{ t('library.batchDeleteConfirm') }}</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 批量加入快捷面板确认弹窗 -->
    <Teleport to="body">
      <div v-if="showBatchQuickPanel" class="modal-overlay" @mousedown.self="showBatchQuickPanel = false">
        <div class="batch-modal">
          <div class="batch-modal-title">{{ t('pinboard.batchAddTitle') }}</div>
          <div class="batch-modal-hint">{{ t('pinboard.confirmBulkAdd', { n: selectedIds.size }) }}</div>
          <div class="batch-modal-actions">
            <button class="bm-cancel" @click="showBatchQuickPanel = false">{{ t('library.cancelBtn') }}</button>
            <button class="bm-confirm" @click="doBatchAddToQuickPanel">{{ t('library.confirmBtn') }}</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 拖入快捷面板 100+ 项目确认 -->
    <Teleport to="body">
      <div v-if="showDropBulkConfirm" class="modal-overlay" @mousedown.self="resolveDropBulk(false)">
        <div class="batch-modal">
          <div class="batch-modal-title">{{ t('pinboard.batchAddTitle') }}</div>
          <div class="batch-modal-hint">{{ t('pinboard.confirmBulkAdd', { n: dropBulkCount }) }}</div>
          <div class="batch-modal-actions">
            <button class="bm-cancel" @click="resolveDropBulk(false)">{{ t('library.cancelBtn') }}</button>
            <button class="bm-confirm" @click="resolveDropBulk(true)">{{ t('library.confirmBtn') }}</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- AI 智能设置 — 敬请期待 -->
    <Teleport to="body">
      <div v-if="showAiComingSoon" class="modal-overlay" @mousedown.self="showAiComingSoon = false">
        <div class="ai-coming-modal">
          <span class="ai-coming-icon" v-html="aiLargeSvg" />
          <div class="ai-coming-title">{{ t('library.aiModal.title') }}</div>
          <div class="ai-coming-desc" style="white-space: pre-line">{{ t('library.aiModal.desc') }}</div>
          <div class="ai-coming-badge">{{ t('library.aiModal.badge') }}</div>
          <button class="ai-coming-close" @click="showAiComingSoon = false">{{ t('library.aiModal.close') }}</button>
        </div>
      </div>
    </Teleport>

    <!-- AI 搜索 — 敬请期待 -->
    <Teleport to="body">
      <!-- AI 安装引导 modal -->
      <div v-if="showAiInstallModal" class="modal-overlay" @mousedown.self="showAiInstallModal = false">
        <div class="ai-coming-modal" style="width: 440px;">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" style="margin-bottom:12px;opacity:0.9"><path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" fill="var(--accent)"/></svg>
          <div class="ai-coming-title">开启本地 AI 语义搜索</div>
          <div class="ai-coming-desc" style="text-align:left; padding:0 10px; line-height:1.7">
            安装一个 <strong style="color:var(--accent)">约 130MB</strong> 的本地小模型，即可用自然语言搜索你的资源。<br><br>
            <span class="ai-check-row"><svg width="14" height="14" viewBox="0 0 24 24" fill="none"><rect width="24" height="24" rx="4" fill="var(--accent)"/><path d="M7 12.5l3.5 3.5 6.5-7" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>&nbsp;完全离线运行，不联网</span><br>
            <span class="ai-check-row"><svg width="14" height="14" viewBox="0 0 24 24" fill="none"><rect width="24" height="24" rx="4" fill="var(--accent)"/><path d="M7 12.5l3.5 3.5 6.5-7" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>&nbsp;中英文双语支持</span><br>
            <span class="ai-check-row"><svg width="14" height="14" viewBox="0 0 24 24" fill="none"><rect width="24" height="24" rx="4" fill="var(--accent)"/><path d="M7 12.5l3.5 3.5 6.5-7" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>&nbsp;模型仅下载一次，永久可用</span><br><br>
            <span style="opacity:0.5;font-size:12px">模型将存储在应用数据目录，随时可关闭或卸载。</span>
          </div>
          <div style="display:flex;gap:10px;margin-top:4px">
            <button class="ai-modal-cancel" @click="showAiInstallModal = false">取消</button>
            <button class="ai-modal-confirm" @click="confirmEnableAi">安装并开启</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 系统扫描弹窗 -->
    <Teleport to="body">
      <div v-if="showScanModal" class="modal-overlay" @mousedown.self="cancelScan">
        <div class="scan-modal scan-modal-wide">
          <!-- Tab bar -->
          <div class="scan-tabs">
            <button class="scan-tab" :class="{ active: scanTab === 'history' }" @click="scanTab = 'history'">
              {{ t('library.scanModal.tabHistory') }}
            </button>
            <button class="scan-tab" :class="{ active: scanTab === 'disk' }" @click="scanTab = 'disk'">
              {{ t('library.scanModal.tabDisk') }}
            </button>
            <button class="scan-modal-x" @click="cancelScan">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M18 6L6 18M6 6l12 12"/></svg>
            </button>
          </div>

          <!-- ── Tab 1: 使用历史 ── -->
          <div v-if="scanTab === 'history'" class="scan-tab-body">
            <template v-if="!sysScanning && sysScanResult === null">
              <span class="scan-modal-icon" v-html="scanSysSvg" />
              <p class="scan-modal-desc">{{ t('library.scanModal.desc') }}</p>
              <p class="scan-modal-hint">
                从 <button class="hint-path-btn" @click="openRecentFolder">%AppData%\Microsoft\Windows\Recent</button> 读取快捷方式，不会扫描磁盘
              </p>
              <button class="scan-modal-btn" @click="doSystemScan">{{ t('library.scanModal.start') }}</button>
            </template>
            <template v-else-if="sysScanning">
              <div class="spinner lg" />
              <p class="scan-modal-desc">{{ t('library.scanModal.scanning') }}</p>
              <p class="scan-modal-hint">
                从 <button class="hint-path-btn" @click="openRecentFolder">%AppData%\Microsoft\Windows\Recent</button> 读取快捷方式，不会扫描磁盘
              </p>
              <button class="scan-modal-btn secondary" @click="cancelScan">{{ t('library.scanModal.cancel') }}</button>
            </template>
            <template v-else>
              <span class="scan-modal-done" v-html="checkSvg" />
              <p class="scan-modal-desc">
                {{ sysScanResult! > 0 ? t('library.scanModal.foundNew', { n: sysScanResult }) : t('library.scanModal.noNew') }}
              </p>
              <div class="scan-modal-actions">
                <button class="scan-modal-btn secondary" @click="doSystemScan">{{ t('library.scanModal.rescan') }}</button>
                <button class="scan-modal-btn" @click="showScanModal = false">{{ t('library.scanModal.done') }}</button>
              </div>
            </template>
          </div>

          <!-- ── Tab 2: 添加文件 ── -->
          <div v-else class="scan-tab-body scan-disk-body" :class="{ 'has-results': diskScanResults !== null && !diskScanning }">
            <!-- 初始配置界面 -->
            <template v-if="!diskScanning && diskScanResults === null">
              <p class="disk-privacy-hint">{{ t('library.scanModal.diskPrivacyHint') }}</p>

              <!-- 位置选择 -->
              <div class="disk-section">
                <span class="disk-section-label">{{ t('library.scanModal.diskFoldersLabel') }}</span>
                <div class="disk-folder-list">
                  <!-- 预设文件夹 -->
                  <label v-for="preset in diskFolderPresets" :key="preset.key" class="disk-folder-row" :class="{ checked: preset.checked }">
                    <input type="checkbox" v-model="preset.checked" />
                    <span class="disk-folder-name">{{ preset.label }}</span>
                    <span class="disk-folder-path">{{ preset.path }}</span>
                  </label>
                  <!-- 自定义文件夹 -->
                  <label v-for="(dir, i) in diskCustomFolders" :key="'custom-' + i" class="disk-folder-row checked">
                    <input type="checkbox" checked disabled />
                    <span class="disk-folder-name" style="opacity:0.6">{{ dir.split('\\').pop() || dir }}</span>
                    <span class="disk-folder-path">{{ dir }}</span>
                    <button class="disk-folder-remove" @click.prevent="diskCustomFolders.splice(i, 1)">
                      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" width="12" height="12"><path d="M12 4L4 12M4 4l8 8"/></svg>
                    </button>
                  </label>
                  <!-- 扩展范围：全盘 / 指定盘 -->
                  <div class="disk-folder-divider" />
                  <label class="disk-folder-row" :class="{ checked: diskScopeAll }">
                    <input type="checkbox" v-model="diskScopeAll" @change="diskScopeAll && (diskScopeDrive = false)" />
                    <span class="disk-folder-name">{{ t('library.scanModal.diskScopeAll') }}</span>
                    <span class="disk-folder-path">{{ availableDrives.join('  ') }}</span>
                  </label>
                  <label class="disk-folder-row" :class="{ checked: diskScopeDrive }">
                    <input type="checkbox" v-model="diskScopeDrive" @change="diskScopeDrive && (diskScopeAll = false)" />
                    <span class="disk-folder-name">{{ t('library.scanModal.diskScopeDrive') }}</span>
                    <select v-if="diskScopeDrive" v-model="diskScopeDriveValue" class="disk-drive-select" @click.stop>
                      <option v-for="d in availableDrives" :key="d" :value="d">{{ d }}</option>
                    </select>
                    <span v-else class="disk-folder-path">{{ diskScopeDriveValue }}</span>
                  </label>
                  <button class="disk-add-folder-btn" @click="pickDiskScanDir">{{ t('library.scanModal.diskAddFolder') }}</button>
                </div>
              </div>

              <!-- 文件类型 -->
              <div class="disk-section">
                <span class="disk-section-label">{{ t('library.scanModal.diskTypesLabel') }}</span>
                <div class="disk-type-group">
                  <label v-for="tp in diskTypeOptions" :key="tp.value" class="disk-type-check">
                    <input type="checkbox" :value="tp.value" v-model="diskScanTypes" />
                    <svg v-if="diskScanTypes.includes(tp.value)" viewBox="0 0 12 12" fill="none" width="11" height="11" style="flex-shrink:0"><path d="M2 6l3 3 5-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
                    <span>{{ tp.label }}</span>
                  </label>
                </div>
              </div>

              <button
                class="scan-modal-btn disk-start-btn"
                :disabled="diskScanTypes.length === 0 || diskScanRoots.length === 0"
                @click="doDiskScan"
              >{{ t('library.scanModal.diskStart') }}</button>
            </template>

            <!-- 扫描中 -->
            <template v-else-if="diskScanning">
              <div class="disk-scan-anim">
                <div class="disk-scan-bar">
                  <div class="disk-scan-bar-fill" />
                </div>
                <p class="disk-scan-count">{{ t('library.scanModal.diskScanning', { n: diskScanProgress }) }}</p>
                <div class="disk-scan-files">
                  <TransitionGroup name="file-flash" tag="div" class="disk-scan-file-list">
                    <span v-for="f in diskScanRecentFiles" :key="f" class="disk-scan-file">{{ f }}</span>
                  </TransitionGroup>
                </div>
                <div class="disk-privacy-badge">
                  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" width="13" height="13"><path d="M8 1L2 4v4c0 3.3 2.5 5.7 6 7 3.5-1.3 6-3.7 6-7V4L8 1z"/></svg>
                  {{ t('library.scanModal.diskPrivacyBadge') }}
                </div>
              </div>
              <button class="scan-modal-btn secondary" @click="cancelDiskScan">{{ t('library.scanModal.cancel') }}</button>
            </template>

            <!-- 结果 -->
            <template v-else>
              <!-- 错误提示 -->
              <div v-if="diskScanError" class="disk-error-box">
                <strong>扫描出错：</strong> {{ diskScanError }}
              </div>

              <!-- 智能过滤进度条 -->
              <div v-if="diskFiltering" class="disk-filter-banner">
                <div class="disk-filter-banner-inner">
                  <svg class="disk-filter-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
                  <span>正在智能过滤（不消耗 AI token）… {{ diskFilterDone }}&thinsp;/&thinsp;{{ diskFilterTotal }}</span>
                </div>
                <div class="disk-filter-bar"><div class="disk-filter-bar-fill" :style="{ width: diskFilterTotal ? (diskFilterDone / diskFilterTotal * 100) + '%' : '0%' }" /></div>
              </div>

              <!-- 统计 -->
              <div class="disk-result-stats">
                <span class="disk-stat-new">{{ t('library.scanModal.diskFoundNew', { n: diskNewResults.length }) }}</span>
                <span v-if="diskKnownCount > 0" class="disk-stat-known">{{ t('library.scanModal.diskAlreadyKnown', { n: diskKnownCount }) }}</span>
              </div>

              <!-- 分类 chips -->
              <div v-if="diskResultBreakdown.length" class="disk-result-breakdown">
                <button
                  v-for="entry in diskResultBreakdown"
                  :key="entry.type"
                  class="disk-result-chip"
                  :class="{ active: entry.allSelected, partial: entry.someSelected }"
                  @click="diskToggleType(entry.type)"
                  :title="entry.allSelected ? '点击取消全选' : '点击全选此类别'"
                >
                  <svg v-if="entry.allSelected" viewBox="0 0 12 12" fill="none" width="11" height="11" style="flex-shrink:0"><path d="M2 6l3 3 5-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  <svg v-else-if="entry.someSelected" viewBox="0 0 12 12" fill="currentColor" width="11" height="11" style="flex-shrink:0"><rect x="2" y="5.5" width="8" height="1.5" rx=".75"/></svg>
                  {{ entry.label }}&nbsp;{{ entry.count }}
                </button>
              </div>

              <!-- 文件预览列表 -->
              <div v-if="diskNewResults.length > 0" class="disk-preview-panel">
                <div class="disk-preview-header">
                  <label class="disk-preview-checkall">
                    <input type="checkbox"
                      :checked="diskSelectedCount === diskNewResults.length"
                      :indeterminate="diskSelectedCount > 0 && diskSelectedCount < diskNewResults.length"
                      @change="diskToggleAll(($event.target as HTMLInputElement).checked)"
                    />
                    {{ t('library.scanModal.diskSelectAll') }}
                  </label>
                  <span class="disk-preview-hint">
                    <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4" width="12" height="12"><circle cx="7" cy="7" r="5.5"/><path d="M7 6.5v3M7 4.5v.5" stroke-linecap="round"/></svg>
                    右键有更多选项
                  </span>
                  <span class="disk-preview-count">{{ diskSelectedCount }} / {{ diskNewResults.length }}</span>
                </div>
                <div class="disk-preview-list" @click="diskCtxMenu = null" @mouseleave="diskDragStop" @mouseup="diskDragStop">
                  <div v-for="r in diskNewResults" :key="r.file_path" class="disk-preview-item"
                    :class="{ selected: diskScanSelected.has(r.file_path) }"
                    @contextmenu.prevent="showDiskCtxMenu($event, r)"
                    @mousedown="diskItemMousedown($event, r.file_path)"
                    @mouseenter="diskItemMouseenter(r.file_path)">
                    <span class="disk-preview-checkbox" :class="{ checked: diskScanSelected.has(r.file_path) }">
                      <svg v-if="diskScanSelected.has(r.file_path)" viewBox="0 0 12 12" fill="none" width="9" height="9"><path d="M2 6l3 3 5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
                    </span>
                    <span class="disk-preview-type-dot" :data-type="r.type" />
                    <span class="disk-preview-name">{{ r.title }}</span>
                    <span class="disk-preview-path">{{ r.file_path }}</span>
                  </div>
                </div>
                <!-- 右键菜单 -->
                <Teleport to="body">
                  <div v-if="diskCtxMenu" class="disk-ctx-menu"
                    :style="{ left: diskCtxMenu.x + 'px', top: diskCtxMenu.y + 'px' }"
                    @mouseleave="diskCtxMenu = null">
                    <button class="disk-ctx-item" @click="openInExplorerCtx(diskCtxMenu!.path)">
                      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" width="13" height="13"><path d="M2 4h12v9H2z"/><path d="M2 4l3-2h3l2 2"/></svg>
                      在文件夹中显示
                    </button>
                    <button class="disk-ctx-item" @click="diskCtxSelectOnly(diskCtxMenu!.path)">
                      <svg viewBox="0 0 16 16" fill="currentColor" width="13" height="13"><rect x="2" y="2" width="12" height="12" rx="2" opacity=".15"/><path d="M5 8l2.5 2.5L11 5.5" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>
                      仅选择此项
                    </button>
                    <div class="disk-ctx-separator" />
                    <button class="disk-ctx-item" @click="diskCtxCopyDir(diskCtxMenu!.path)">
                      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" width="13" height="13"><rect x="5" y="5" width="9" height="9" rx="1.5"/><path d="M2 11V2h9"/></svg>
                      复制目录路径
                    </button>
                  </div>
                </Teleport>
              </div>

              <!-- 按路径前缀移除 -->
              <div v-if="diskNewResults.length > 0" class="disk-remove-prefix-row">
                <button class="disk-remove-toggle" @click="diskShowRemove = !diskShowRemove">
                  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" width="12" height="12"><path d="M12 4L4 12M4 4l8 8"/></svg>
                  按路径移除
                </button>
                <template v-if="diskShowRemove">
                  <input v-model="diskRemovePrefix" class="disk-remove-input" placeholder="C:\某某目录" @keydown.enter="diskRemoveByPrefix()" />
                  <button class="scan-modal-btn secondary small" @click="diskRemoveByPrefix()">移除</button>
                </template>
              </div>

              <!-- 导入进度条 -->
              <div v-if="diskImporting" class="disk-import-progress">
                <div class="disk-import-progress-inner">
                  <svg class="disk-filter-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
                  <span>正在导入… {{ diskImportProgress }}&thinsp;/&thinsp;{{ diskImportTotal }}</span>
                </div>
                <div class="disk-filter-bar"><div class="disk-filter-bar-fill" :style="{ width: (diskImportTotal ? diskImportProgress / diskImportTotal * 100 : 0) + '%' }" /></div>
              </div>

              <div v-else class="scan-modal-actions">
                <button class="scan-modal-btn secondary" @click="resetDiskScan">{{ t('library.scanModal.diskRescan') }}</button>
                <button v-if="diskNewResults.length > 0" class="scan-modal-btn" :disabled="diskSelectedCount === 0" @click="tryImportDiskScanResults">
                  {{ t('library.scanModal.diskImport') }} ({{ diskSelectedCount }})
                </button>
                <button v-else class="scan-modal-btn" @click="showScanModal = false">{{ t('library.scanModal.done') }}</button>
              </div>

              <!-- 大批量导入警告 -->
              <Teleport to="body">
                <div v-if="diskImportWarning" class="modal-overlay" @mousedown.self="diskImportWarning = false">
                  <div class="disk-warn-modal">
                    <svg viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="1.8" width="32" height="32"><path d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/></svg>
                    <p class="disk-warn-title">即将导入 {{ diskSelectedCount }} 个文件</p>
                    <p class="disk-warn-desc">当前数量较多，其中可能存在大量游戏资产、缓存图片等无用项。<br>建议先通过右键菜单或"按路径移除"过滤后再导入。</p>
                    <div class="scan-modal-actions">
                      <button class="scan-modal-btn secondary" @click="diskImportWarning = false">再看看</button>
                      <button class="scan-modal-btn" @click="diskImportWarning = false; importDiskScanResults()">确认导入</button>
                    </div>
                  </div>
                </div>
              </Teleport>
            </template>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 更新提示弹窗（仅发现更新 / 错误时显示） -->
    <Teleport to="body">
      <div v-if="showUpdateModal" class="modal-overlay" @mousedown.self="dismissUpdate">
        <div class="update-modal">
          <template v-if="updatePhase === 'available'">
            <span class="update-modal-icon" v-html="updateSvg" />
            <div class="update-modal-title">
              {{ pendingUpdate?.isNewVersion ? t('library.updateModal.newVersion', { v: pendingUpdate.remoteVersion }) : t('library.updateModal.update', { v: pendingUpdate?.remoteVersion }) }}
            </div>
            <div class="update-modal-size">{{ ((pendingUpdate?.assetSize || 0) / 1024 / 1024).toFixed(1) }} MB</div>
            <div class="update-modal-actions">
              <button class="update-modal-btn secondary" @click="doSkipUpdate">{{ t('library.updateModal.skip') }}</button>
              <button class="update-modal-btn" @click="doDownloadUpdate">{{ t('library.updateModal.download') }}</button>
            </div>
          </template>
          <template v-else-if="updatePhase === 'error'">
            <div class="update-modal-title">{{ t('library.updateModal.error') }}</div>
            <div class="update-modal-size" style="color: #ef4444;">{{ t('library.updateModal.errorHint') }}</div>
            <button class="update-modal-btn secondary" @click="showUpdateModal = false">{{ t('library.updateModal.close') }}</button>
          </template>
        </div>
      </div>
    </Teleport>

    <!-- 后台下载进度（右下角悬浮） -->
    <Teleport to="body">
      <Transition name="update-float">
        <div v-if="updatePhase === 'downloading' || updatePhase === 'ready'" class="update-float">
          <div class="update-float-info">
            <span>{{ updatePhase === 'ready' ? t('library.updateFloat.ready') : t('library.updateFloat.downloading') }}</span>
            <span v-if="updatePhase === 'downloading'" class="update-float-pct">{{ updatePercent }}%</span>
            <button v-if="updatePhase === 'ready'" class="update-float-btn" @click="doApplyUpdate">{{ t('library.updateFloat.install') }}</button>
          </div>
          <div v-if="updatePhase === 'downloading'" class="update-progress-bar" style="height:4px;margin-top:2px">
            <div class="update-progress-fill" :style="{ width: updatePercent + '%' }" />
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, reactive, nextTick, shallowRef } from 'vue'
import { runInSlices, sortInSlices } from '../utils/work-slices'
import { ListTree, PanelLeftClose, Search, ChevronUp, ChevronDown, ChevronRight, X, Plus } from '@lucide/vue'
import {
  buildNoteOutlineRows,
  countSectionMatches,
  parseHeadingLine,
  type NoteOutlineItem,
  type NoteSearchMatch,
} from '../utils/note-outline'
import {
  applyHeadingLevelToCurrentLine,
  applyNoteSearchHighlights,
  clearNoteHighlights,
  createRangeFromOffsets,
  flashNoteJumpHighlight,
  getActiveLineAtCaret,
  getRangeClientTop,
  insertNewSectionHeading,
  scanNoteSurface,
  scrollRangeIntoBody,
  searchNoteSurface,
  type NoteSurfaceScan,
} from '../utils/note-dom'
import { useI18n } from 'vue-i18n'
import { useResourceStore } from '../stores/resources'
import type { Resource, ResourceType } from '../stores/resources'
import { useSettingsStore } from '../stores/settings'
import { useAiStore } from '../stores/ai'
import { NAV_ITEM_DEFS } from '../config/navItems'
import type { ResourceSortField, TagSortField } from '../stores/settings'
import ResourceCard from '../components/ResourceCard.vue'
import SearchInput from '../components/SearchInput.vue'
import ListRow from '../components/ListRow.vue'
import PinBoard from '../components/PinBoard.vue'
import AddResourceModal from '../components/AddResourceModal.vue'
import DropImportModal from '../components/DropImportModal.vue'
import type { DropItem } from '../components/DropImportModal.vue'
import ResourceDetailPanel from '../components/ResourceDetailPanel.vue'
import { match as pinyinMatch } from 'pinyin-pro'
import { showConfirm } from '../utils/confirm-dialog'

const { t, locale } = useI18n()
const store = useResourceStore()
const settingsStore = useSettingsStore()
const aiStore = useAiStore()
/** AI matches are rendered only in the independent recommendation section. */
const aiMatchMap = computed(() => {
  const m = new Map<string, string>()
  const q = store.searchQuery.trim()
  if (!q || aiStore.semanticQuery !== q) return m
  for (const r of aiStore.semanticResults) {
    m.set(r.resourceId, r.chunkText)
  }
  return m
})
const aiRecommendedItems = computed(() => {
  const query = store.searchQuery.trim()
  if (!query || aiStore.semanticQuery !== query) return []
  return aiStore.semanticResults
    .map(result => store.resourceById.get(result.resourceId))
    .filter((item): item is Resource => !!item && (store.activeType === 'all' || item.type === store.activeType))
})
const showAiRecommendations = computed(() => {
  if (viewMode.value === 'pinboard' || !store.searchQuery.trim()) return false
  return aiStore.semanticLoading || aiRecommendedItems.value.length > 0
})
const aiRecommendationZoom = computed(() => cardZoom.value)
const aiRecommendationStyle = computed(() => {
  const cardWidth = Math.max(64, cardMinWidth.value)
  const height = Math.max(132, Math.min(310, Math.round(cardWidth * 1.4 + 44)))
  return {
    '--ai-rec-height': `${height}px`,
    '--ai-rec-card-width': `${cardWidth}px`,
  }
})
const aiRecommendationsTrackRef = ref<HTMLElement | null>(null)
const aiRecommendationDrag = reactive({ pointerId: -1, startX: 0, startScrollLeft: 0, moved: false })
let suppressAiRecommendationClick = false

function onAiRecommendationsWheel(event: WheelEvent) {
  const track = aiRecommendationsTrackRef.value
  if (!track) return
  track.scrollLeft += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
}

function startAiRecommendationsDrag(event: PointerEvent) {
  if (event.button !== 0) return
  const track = aiRecommendationsTrackRef.value
  if (!track) return
  aiRecommendationDrag.pointerId = event.pointerId
  aiRecommendationDrag.startX = event.clientX
  aiRecommendationDrag.startScrollLeft = track.scrollLeft
  aiRecommendationDrag.moved = false
  suppressAiRecommendationClick = false
}

function moveAiRecommendationsDrag(event: PointerEvent) {
  if (event.pointerId !== aiRecommendationDrag.pointerId) return
  const track = aiRecommendationsTrackRef.value
  if (!track) return
  const distance = event.clientX - aiRecommendationDrag.startX
  if (!aiRecommendationDrag.moved && Math.abs(distance) > 4) {
    aiRecommendationDrag.moved = true
    track.setPointerCapture(event.pointerId)
  }
  if (aiRecommendationDrag.moved) track.scrollLeft = aiRecommendationDrag.startScrollLeft - distance
}

function stopAiRecommendationsDrag(event: PointerEvent) {
  if (event.pointerId !== aiRecommendationDrag.pointerId) return
  suppressAiRecommendationClick = aiRecommendationDrag.moved
  aiRecommendationDrag.pointerId = -1
  aiRecommendationDrag.moved = false
}

function onAiRecommendationItemClick(event: MouseEvent, item: Resource) {
  event.preventDefault()
  event.stopPropagation()
  if (!suppressAiRecommendationClick) openResource(item)
  suppressAiRecommendationClick = false
}
const searchInputRef = ref<InstanceType<typeof SearchInput> | null>(null)
const showAddModal = ref(false)
const showAiComingSoon = ref(false)
const showAiSearchComingSoon = ref(false)
const showAiInstallModal = ref(false)
const showAiPanel = ref(false)
const showCleanupMenu = ref(false)
const cleanupBusy = ref(false)
const cleanupNotice = ref('')
const aiDiscovered = ref(localStorage.getItem('ai_discovered') === '1')
type DocumentCreateKind = 'note' | 'txt' | 'md' | 'csv' | 'docx' | 'xlsx' | 'pptx'
type NoteBlock =
  | { id: string; type: 'text'; text: string }
  | { id: string; type: 'image'; src: string; alt?: string; width?: number; align?: 'left' | 'right' | 'inline' }
type ManagedNote = {
  version: 1
  type: 'ai-cubby-note'
  title: string
  blocks: NoteBlock[]
  createdAt: number
  updatedAt: number
}
const showDocumentCreateModal = ref(false)
const documentCreateKind = ref<DocumentCreateKind>('note')
const documentCreateTitle = ref('')
const documentCreating = ref(false)
const docIconSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h6"/></svg>'
const noteIconSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 4h16v16H4z"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>'
const sheetIconSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 3h16v18H4z"/><path d="M4 9h16M4 15h16M10 3v18M16 3v18"/></svg>'
const slideIconSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 5h16v12H4z"/><path d="M9 21h6M12 17v4"/><path d="M8 9h8M8 12h5"/></svg>'
const documentCreateOptions = computed(() => [
  { kind: 'note' as const, label: t('library.documents.localNote'), desc: t('library.documents.localNoteDesc'), icon: noteIconSvg },
  { kind: 'txt' as const, label: '.txt', desc: t('library.documents.textDesc'), icon: docIconSvg },
  { kind: 'docx' as const, label: '.docx', desc: t('library.documents.wordDesc'), icon: docIconSvg },
  { kind: 'xlsx' as const, label: '.xlsx', desc: t('library.documents.excelDesc'), icon: sheetIconSvg },
  { kind: 'pptx' as const, label: '.pptx', desc: t('library.documents.pptDesc'), icon: slideIconSvg },
  { kind: 'csv' as const, label: '.csv', desc: t('library.documents.csvDesc'), icon: sheetIconSvg },
])
const noteEditor = reactive({
  show: false,
  resource: null as Resource | null,
  title: '',
  blocks: [] as NoteBlock[],
  createdAt: 0,
  dirty: false,
  saving: false,
  previewImage: '',
  selectedImageId: '',
  selectedImageAlign: 'left' as 'left' | 'right' | 'inline',
})
const noteSurfaceRef = ref<HTMLElement | null>(null)
const noteBodyRef = ref<HTMLElement | null>(null)
const noteSearchInputRef = ref<HTMLInputElement | null>(null)
const NOTE_OUTLINE_PREF_KEY = 'noteOutlineExpandedV1'
const noteOutlineOpen = ref(false)
const noteOutlineItems = ref<NoteOutlineItem[]>([])
const collapsedNoteSections = reactive(new Set<string>())
const noteActiveOutlineId = ref('')
const noteActiveHeadingLevel = ref<0 | 1 | 2 | 3>(0)
const noteSearchQuery = ref('')
const noteSearchMatches = ref<NoteSearchMatch[]>([])
const noteSearchIndex = ref(-1)
const noteSectionMatchCounts = computed(() => countSectionMatches(noteOutlineItems.value, noteSearchMatches.value))
const noteOutlineView = computed(() =>
  buildNoteOutlineRows(noteOutlineItems.value, collapsedNoteSections, noteSectionMatchCounts.value)
)
const visibleNoteOutlineId = computed(() =>
  noteOutlineView.value.hiddenParents.get(noteActiveOutlineId.value) ?? noteActiveOutlineId.value
)
let noteStructureTimer: ReturnType<typeof setTimeout> | null = null
let noteJumpHighlightTimer: ReturnType<typeof setTimeout> | null = null
let noteScrollSpyRaf: number | null = null
let noteScrollSpyLockUntil = 0
let notePinnedOutlineId = ''
let lastNoteScan: NoteSurfaceScan | null = null
let noteDragImageId = ''
let noteResizeState: { id: string; startX: number; startWidth: number; corner: 'nw' | 'ne' | 'sw' | 'se' } | null = null
const NOTE_UNDO_LIMIT = 80
let noteUndoStack: string[] = []
const iconWarmupVisible = ref(false)
const iconWarmupDone = ref(0)
const iconWarmupTotal = ref(0)
const iconWarmupPercent = computed(() => iconWarmupTotal.value > 0 ? Math.round((iconWarmupDone.value / iconWarmupTotal.value) * 100) : 0)
const iconWarmupAttempted = new Set<string>()
let iconWarmupRunning = false
let iconWarmupTimer: ReturnType<typeof setTimeout> | null = null
const ICON_WARMUP_FAILURES_KEY = 'iconWarmupFailuresV1'
const ICON_WARMUP_FAILURE_COOLDOWN = 7 * 24 * 60 * 60 * 1000
const iconWarmupFailures = new Map<string, number>()

try {
  const saved = JSON.parse(localStorage.getItem(ICON_WARMUP_FAILURES_KEY) || '{}') as Record<string, number>
  for (const [id, failedAt] of Object.entries(saved)) {
    if (Date.now() - failedAt < ICON_WARMUP_FAILURE_COOLDOWN) iconWarmupFailures.set(id, failedAt)
  }
} catch { /* a malformed legacy value simply starts a fresh cooldown list */ }

function persistIconWarmupFailures() {
  localStorage.setItem(ICON_WARMUP_FAILURES_KEY, JSON.stringify(Object.fromEntries(iconWarmupFailures)))
}

function hasRecentIconWarmupFailure(resourceId: string): boolean {
  const failedAt = iconWarmupFailures.get(resourceId)
  if (!failedAt) return false
  if (Date.now() - failedAt < ICON_WARMUP_FAILURE_COOLDOWN) return true
  iconWarmupFailures.delete(resourceId)
  persistIconWarmupFailures()
  return false
}

function recordIconWarmupFailure(resourceId: string) {
  iconWarmupFailures.set(resourceId, Date.now())
  persistIconWarmupFailures()
}

function onAiPanelToggle() {
  showAiPanel.value = !showAiPanel.value
  if (!aiDiscovered.value) {
    aiDiscovered.value = true
    localStorage.setItem('ai_discovered', '1')
  }
}
const aiEngine = ref('local')
const aiTrigger = ref('auto') // 'auto' | 'enter'
const aiMaxResults = computed({
  get: () => aiStore.maxResults,
  set: (v: number) => { aiStore.maxResults = v }
})
const aiModelInstalled = ref(false)

// Check model status when panel opens
watch(showAiPanel, async (v) => {
  if (v) {
    try { aiModelInstalled.value = await window.api.ai.isModelInstalled() } catch {}
  }
})

function onInstallLocal() {
  showAiPanel.value = false
  showAiInstallModal.value = true
}

function doDisableAi() {
  showAiPanel.value = false
  aiStore.disable()
}

async function doReindex() {
  showAiPanel.value = false
  await window.api.ai.reindex()
}

function onAiEngineChange() {
  if (aiEngine.value === 'local' && (aiStore.status === 'disabled' || aiStore.status === 'no_model')) {
    onInstallLocal()
  }
}

function onAiSettingChange() {
  // Settings are reactive, consumed directly by the search watcher
}

function highlightAiSnippet(text: string, maxLen: number): string {
  const truncated = text.length > maxLen ? text.substring(0, maxLen) + '...' : text
  const q = store.searchQuery.trim()
  if (!q) return escHtml(truncated)
  const tokens: string[] = []
  let i = 0
  while (i < q.length) {
    const cjk = q.slice(i).match(/^[\u4e00-\u9fff\u3400-\u4dbf]+/)
    if (cjk) { for (const ch of cjk[0]) tokens.push(ch); i += cjk[0].length; continue }
    const lat = q.slice(i).match(/^[a-z]{2,}/i)
    if (lat) { tokens.push(lat[0]); i += lat[0].length; continue }
    i++
  }
  if (!tokens.length) return escHtml(truncated)
  const pattern = tokens.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  return escHtml(truncated).replace(new RegExp(`(${pattern})`, 'gi'), '<mark class="ai-hl">$1</mark>')
}
function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function clampMaxResults() {
  if (!aiMaxResults.value || aiMaxResults.value < 1) aiMaxResults.value = 1
  if (aiMaxResults.value > 50) aiMaxResults.value = 50
  aiMaxResults.value = Math.round(aiMaxResults.value)
}

const aiIndexPaused = ref(false)
async function toggleIndexPause() {
  if (aiIndexPaused.value) {
    await window.api.ai.resumeIndex()
    aiIndexPaused.value = false
  } else {
    await window.api.ai.pauseIndex()
    aiIndexPaused.value = true
  }
}

function confirmEnableAi() {
  showAiInstallModal.value = false
  showAiPanel.value = false
  aiStore.enable()
}

// Close panel on outside click
function onDocClick(e: MouseEvent) {
  if (showAiPanel.value) {
    const panel = document.querySelector('.ai-settings-panel')
    const btn = document.querySelector('.ai-btn.combine-right')
    if (panel && !panel.contains(e.target as Node) && btn && !btn.contains(e.target as Node)) {
      showAiPanel.value = false
    }
  }
}
onMounted(() => document.addEventListener('mousedown', onDocClick))
onUnmounted(() => document.removeEventListener('mousedown', onDocClick))
const showScanModal = ref(false)
const sysScanning = ref(false)
const sysScanResult = ref<number | null>(null)
let scanGeneration = 0  // used to discard stale results on cancel

// ── 扫盘 ─────────────────────────────────────────────────
const scanTab = ref<'history' | 'disk'>('history')

interface FolderPreset { key: string; label: string; path: string; checked: boolean }
const diskFolderPresets = ref<FolderPreset[]>([])
const recentFolderPath = ref('')
const diskCustomFolders = ref<string[]>([])
const availableDrives = ref<string[]>([])
const diskScopeAll = ref(false)
const diskScopeDrive = ref(false)
const diskScopeDriveValue = ref('C:\\')
const diskScanTypes = ref<string[]>(['app', 'image', 'video', 'music', 'document'])
const diskScanning = ref(false)
const diskScanProgress = ref(0)
const diskScanRecentFiles = ref<string[]>([])
const diskScanResults = ref<Array<{ type: string; title: string; file_path: string }> | null>(null)
const diskFiltering = ref(false)
const diskFilterDone = ref(0)
const diskFilterTotal = ref(0)
let _unsubDiskScanProgress: (() => void) | null = null
let _unsubFilterProgress: (() => void) | null = null
let _unsubFilterRemove: (() => void) | null = null

const diskScanRoots = computed(() => {
  const roots: string[] = [
    ...diskFolderPresets.value.filter(p => p.checked).map(p => p.path),
    ...diskCustomFolders.value,
  ]
  if (diskScopeAll.value) roots.push(...availableDrives.value)
  else if (diskScopeDrive.value) roots.push(diskScopeDriveValue.value)
  return [...new Set(roots)]
})

const diskTypeOptions = computed(() => [
  { value: 'app',      label: t('library.scanModal.diskTypeApp') },
  { value: 'image',    label: t('library.scanModal.diskTypeImage') },
  { value: 'video',    label: t('library.scanModal.diskTypeVideo') },
  { value: 'music',    label: t('library.scanModal.diskTypeMusic') },
  { value: 'document', label: t('library.scanModal.diskTypeDoc') },
])

// diskScanResults = ALL found (new + known), diskScanSelected = paths the user wants to import
const diskScanSelected = ref<Set<string>>(new Set())
const diskScanError = ref<string | null>(null)
const diskCtxMenu = ref<{ x: number; y: number; path: string } | null>(null)

// ── 拖拽批量勾选 ──────────────────────────────────────────
let _dragSelecting = false
let _dragTargetState = false  // true = 勾选, false = 取消

function diskItemMousedown(e: MouseEvent, path: string) {
  if (e.button !== 0) return
  e.preventDefault()
  _dragSelecting = true
  _dragTargetState = !diskScanSelected.value.has(path)
  const s = new Set(diskScanSelected.value)
  _dragTargetState ? s.add(path) : s.delete(path)
  diskScanSelected.value = s
}
function diskItemMouseenter(path: string) {
  if (!_dragSelecting) return
  const s = new Set(diskScanSelected.value)
  _dragTargetState ? s.add(path) : s.delete(path)
  diskScanSelected.value = s
}
function diskDragStop() { _dragSelecting = false }

function showDiskCtxMenu(e: MouseEvent, r: { file_path: string }) {
  diskCtxMenu.value = { x: e.clientX, y: e.clientY, path: r.file_path }
}
function openInExplorerCtx(path: string) {
  window.api.files.openInExplorer(path)
  diskCtxMenu.value = null
}
function diskCtxSelectOnly(path: string) {
  diskScanSelected.value = new Set([path])
  diskCtxMenu.value = null
}
function diskCtxCopyDir(filePath: string) {
  const parts = filePath.split('\\')
  parts.pop()
  navigator.clipboard.writeText(parts.join('\\'))
  diskCtxMenu.value = null
}
function diskCtxRemoveUnder(filePath: string) {
  // Use parent directory of the clicked file as the removal prefix
  const parts = filePath.split('\\')
  parts.pop()
  diskRemoveByPrefix(parts.join('\\'))
  diskCtxMenu.value = null
}

// ── 按路径前缀移除 ────────────────────────────────────────
const diskRemovePrefix = ref('')
const diskShowRemove = ref(false)
function diskRemoveByPrefix(prefix?: string) {
  const p = (prefix ?? diskRemovePrefix.value).trim().replace(/\\+$/, '').toLowerCase()
  if (!p || !diskScanResults.value) return
  diskScanResults.value = diskScanResults.value.filter(r => !r.file_path.toLowerCase().startsWith(p))
  diskScanSelected.value = new Set([...diskScanSelected.value].filter(fp => !fp.toLowerCase().startsWith(p)))
  diskRemovePrefix.value = ''
}

const diskImportWarning = ref(false)
const diskImporting = ref(false)
const diskImportProgress = ref(0)
const diskImportTotal = ref(0)
function tryImportDiskScanResults() {
  if (diskSelectedCount.value > 1000) { diskImportWarning.value = true; return }
  importDiskScanResults()
}

const diskNewResults = computed(() => {
  if (!diskScanResults.value) return []
  const knownPaths = new Set(store.items.map(r => r.file_path.toLowerCase()))
  return diskScanResults.value.filter(r => !knownPaths.has(r.file_path.toLowerCase()))
})
const diskKnownCount = computed(() => {
  if (!diskScanResults.value) return 0
  return diskScanResults.value.length - diskNewResults.value.length
})

const diskResultBreakdown = computed(() => {
  const results = diskNewResults.value
  const counts: Record<string, number> = {}
  for (const r of results) counts[r.type] = (counts[r.type] || 0) + 1
  return diskTypeOptions.value
    .filter(tp => counts[tp.value])
    .map(tp => {
      const paths = results.filter(r => r.type === tp.value).map(r => r.file_path)
      const selectedCount = paths.filter(p => diskScanSelected.value.has(p)).length
      const allSelected = selectedCount === paths.length
      const someSelected = selectedCount > 0 && !allSelected
      return { type: tp.value, label: tp.label, count: counts[tp.value], allSelected, someSelected }
    })
})

const diskSelectedCount = computed(() =>
  diskNewResults.value.filter(r => diskScanSelected.value.has(r.file_path)).length
)

function diskToggleAll(checked: boolean) {
  if (checked) diskScanSelected.value = new Set(diskNewResults.value.map(r => r.file_path))
  else diskScanSelected.value = new Set()
}
function diskToggleType(type: string) {
  const paths = diskNewResults.value.filter(r => r.type === type).map(r => r.file_path)
  const allSelected = paths.every(p => diskScanSelected.value.has(p))
  const newSet = new Set(diskScanSelected.value)
  if (allSelected) paths.forEach(p => newSet.delete(p))
  else paths.forEach(p => newSet.add(p))
  diskScanSelected.value = newSet
}

async function doDiskScan() {
  if (diskScanning.value) return
  const roots = diskScanRoots.value
  if (!roots.length) return
  diskScanning.value = true
  diskScanProgress.value = 0
  diskScanRecentFiles.value = []
  diskScanResults.value = null
  diskScanError.value = null

  _unsubDiskScanProgress = window.api.files.onDiskScanProgress((count, latest) => {
    diskScanProgress.value = count
    if (latest) {
      const name = latest.split('\\').pop() || latest
      diskScanRecentFiles.value = [name, ...diskScanRecentFiles.value].slice(0, 6)
    }
  })

  try {
    // Spread to plain arrays — Vue reactive Proxies can't be serialized by Electron IPC
    const raw = await window.api.files.diskScan([...roots], [...diskScanTypes.value])
    diskScanResults.value = raw
    // pre-select only new (non-library) files
    const knownPaths = new Set(store.items.map(r => r.file_path.toLowerCase()))
    diskScanSelected.value = new Set(
      raw.filter(r => !knownPaths.has(r.file_path.toLowerCase())).map(r => r.file_path)
    )
    // kick off background GUI-exe filtering (deferred from scan for speed)
    const appPaths = raw.filter(r => r.type === 'app').map(r => r.file_path)
    if (appPaths.length) {
      diskFiltering.value = true
      diskFilterDone.value = 0
      diskFilterTotal.value = appPaths.length
      _unsubFilterProgress = window.api.files.onFilterGuiExesProgress((done, total) => {
        diskFilterDone.value = done
        diskFilterTotal.value = total
      })
      _unsubFilterRemove = window.api.files.onFilterGuiExesRemove((path) => {
        // Remove rejected CLI exe from results + selection in real-time
        if (diskScanResults.value) {
          const lower = path.toLowerCase()
          diskScanResults.value = diskScanResults.value.filter(r => r.file_path.toLowerCase() !== lower)
          if (diskScanSelected.value.has(path)) {
            const s = new Set(diskScanSelected.value)
            s.delete(path)
            diskScanSelected.value = s
          }
        }
      })
      window.api.files.filterGuiExes([...appPaths]).finally(() => {
        diskFiltering.value = false
        _unsubFilterProgress?.()
        _unsubFilterRemove?.()
        _unsubFilterProgress = null
        _unsubFilterRemove = null
      })
    }
  } catch (e: any) {
    console.error('diskScan error', e)
    diskScanError.value = e?.message ?? String(e)
    diskScanResults.value = []
  } finally {
    diskScanning.value = false
    _unsubDiskScanProgress?.()
    _unsubDiskScanProgress = null
  }
}

function cancelDiskScan() {
  window.api.files.diskScanCancel()
  diskScanning.value = false
  _unsubDiskScanProgress?.()
  _unsubDiskScanProgress = null
}

function resetDiskScan() {
  cancelDiskScan()
  diskFiltering.value = false
  _unsubFilterProgress?.()
  _unsubFilterRemove?.()
  _unsubFilterProgress = null
  _unsubFilterRemove = null
  diskScanProgress.value = 0
  diskScanRecentFiles.value = []
  diskScanResults.value = null
  diskScanError.value = null
  diskScanSelected.value = new Set()
}

async function importDiskScanResults() {
  const toImport = diskNewResults.value.filter(r => diskScanSelected.value.has(r.file_path))
  if (!toImport.length) return
  const items = toImport.map(r => ({ type: r.type, title: r.title, file_path: r.file_path }))
  const CHUNK = 50
  diskImporting.value = true
  diskImportProgress.value = 0
  diskImportTotal.value = items.length
  try {
    for (let i = 0; i < items.length; i += CHUNK) {
      const chunk = items.slice(i, i + CHUNK)
      const { added } = await window.api.resources.batchAdd(chunk)
      for (const r of added) store.addOrUpdate(r as any)
      diskImportProgress.value = Math.min(i + CHUNK, items.length)
    }
    // 重置渲染窗口
    currentPage.value = 1
    showScanModal.value = false
  } finally {
    diskImporting.value = false
  }
}

async function pickDiskScanDir() {
  const dir = await window.api.files.pickFolder()
  if (dir && !diskCustomFolders.value.includes(dir)) diskCustomFolders.value.push(dir)
}

// ── 底部导入按钮（滚动到底部才显示） ──────────────────────
const gridScrollRef = ref<HTMLElement | null>(null)
const pinBoardRef = ref<{ reload: () => Promise<void>; boardItemIds: string[] } | null>(null)
const footerVisible = ref(false)

function onGridScroll(e: Event) {
  const el = e.target as HTMLElement
  // 距离底部 ≤ 2px 视为到底
  footerVisible.value = el.scrollHeight - el.scrollTop - el.clientHeight <= 2
}

watch(gridScrollRef, (el, oldEl) => {
  oldEl?.removeEventListener('scroll', onGridScroll)
  footerVisible.value = false
  if (el) {
    el.addEventListener('scroll', onGridScroll, { passive: true })
    // 内容不足以滚动时也要检查一次
    nextTick(() => {
      footerVisible.value = el.scrollHeight <= el.clientHeight
    })
  }
})
const browserImporting = ref(false)
const showBookmarkModal = ref(false)
const bmDragOver = ref(false)

async function onBmDrop(e: DragEvent) {
  bmDragOver.value = false
  showBookmarkModal.value = false
  const file = e.dataTransfer?.files?.[0]
  if (!file) return
  const ext = file.name.split('.').pop()?.toLowerCase()
  if (ext !== 'html' && ext !== 'htm') {
    alert(t('library.bookmarkHtmlOnly'))
    return
  }
  browserImporting.value = true
  try {
    const bookmarks = await window.api.webpage.parseBookmarksHtml(file.path)
    await importBookmarksFromList(bookmarks)
  } catch (e: any) {
    alert(t('library.bookmarkFailed', { msg: e?.message ?? '' }))
  } finally {
    browserImporting.value = false
  }
}

async function importBookmarksFromList(bookmarks: Array<{ name: string; url: string; folder: string }>) {
  if (!bookmarks.length) {
    alert(t('library.bookmarkNotFound'))
    return
  }
  const items = bookmarks.map(b => ({
    type: 'webpage',
    title: b.name || new URL(b.url).hostname,
    file_path: b.url,
  }))
  const { added, existing } = await window.api.resources.batchAdd(items)
  const allResources = [...added, ...existing]
  const urlToFolder = new Map<string, string>()
  for (const b of bookmarks) {
    if (b.folder) urlToFolder.set(b.url, b.folder)
  }
  const assignments: Array<{ resourceId: string; tagNames: string[] }> = []
  for (const resource of allResources) {
    const folder = urlToFolder.get(resource.file_path)
    if (!folder) continue
    const tagNames = folder.split('/').filter(s => s)
    if (tagNames.length) assignments.push({ resourceId: resource.id, tagNames })
  }
  if (assignments.length) {
    await window.api.tags.batchAssign(assignments, 'browser-import')
  }
  await store.loadAll()
  alert(existing.length > 0 ? t('library.bookmarkImported', { n: added.length, e: existing.length }) : t('library.bookmarkImportedOnly', { n: added.length }))
  for (const resource of added) {
    window.api.webpage.fetchFavicon(resource.file_path).then(async icon => {
      if (!icon) return
      const coverPath = await window.api.files.saveCover(resource.id, icon)
      if (!coverPath) return
      store.applyGeneratedCover(resource.id, coverPath)
    }).catch(() => {})
  }
}

async function importBookmarksHtml() {
  browserImporting.value = true
  try {
    const bookmarks = await window.api.webpage.importBookmarksHtml()
    await importBookmarksFromList(bookmarks)
  } catch (e: any) {
    alert(t('library.bookmarkFailed', { msg: e?.message ?? '' }))
  } finally {
    browserImporting.value = false
  }
}

async function importBrowserBookmarks() {
  browserImporting.value = true
  try {
    const result = await window.api.webpage.syncBrowserBookmarks()
    if (!result.added && !result.existing && !result.skipped) alert(t('library.bookmarkNotFound'))
    else alert(result.existing
      ? t('library.bookmarkImported', { n: result.added, e: result.existing })
      : t('library.bookmarkImportedOnly', { n: result.added }))
  } catch (e: any) {
    alert(t('library.bookmarkFailed', { msg: e?.message ?? '' }))
  } finally {
    browserImporting.value = false
  }
}

const presetAdding = ref(false)
async function addPresetApps() {
  presetAdding.value = true
  try {
    const presets = await window.api.resources.getPresetApps()
    if (!presets.length) { alert(t('library.presetNotFound')); return }
    const { added, existing } = await window.api.resources.batchAdd(
      presets.map(p => ({ type: p.type, title: p.title, file_path: p.file_path }))
    )
    const allResources = [...added, ...existing]
    // 标签关联
    const pathToTags = new Map(presets.map(p => [p.file_path, p.tags]))
    const assignments = allResources
      .filter(r => pathToTags.has(r.file_path))
      .map(r => ({ resourceId: r.id, tagNames: pathToTags.get(r.file_path)! }))
    if (assignments.length) await window.api.tags.batchAssign(assignments, 'preset')
    await store.loadAll()
    importToastMsg.value = existing.length ? t('library.presetAdded', { n: added.length, e: existing.length }) : t('library.presetAddedOnly', { n: added.length })
    importToastVisible.value = true
    scheduleInitialIconWarmup(300)
  } catch (e: any) {
    alert(t('library.presetFailed', { msg: e?.message ?? '' }))
  } finally {
    presetAdding.value = false
  }
}

// ── 分页（状态定义在 listSortedFiltered 之后）───────────────────
const currentPage = ref(1)

// ── 列表视图：本地列点击排序 ───────────────────
const listSortCol = ref<'name'|'type'|'date'|'count'|'size'|null>(null)
const listSortDesc = ref(false)

// ── 列表视图：类型 + 后缀过滤 ───────────────────────
const typeFilterArr = ref<string[]>([])
const extFilterArr  = ref<string[]>([])
const typeSortDir   = ref<'asc' | 'desc' | null>(null)
const showTypeFilter = ref(false)
const typeFilterPos = ref({ top: 0, left: 0 })

const activeFilterCount = computed(() =>
  typeFilterArr.value.length + extFilterArr.value.length + (typeSortDir.value ? 1 : 0)
)

function getFileExt(filePath: string): string {
  if (!filePath || filePath.startsWith('http')) return ''
  const name = filePath.replace(/^.*[\\/]/, '')
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return ''
  return name.slice(dot).toLowerCase()
}

const availableTypes = computed(() => {
  const counts: Record<string, number> = {}
  for (const item of store.filtered) {
    counts[item.type] = (counts[item.type] || 0) + 1
  }
  return Object.entries(counts)
    .map(([value, count]) => ({ value, label: listTypeLabel(value), count }))
    .sort((a, b) => b.count - a.count)
})

const availableExts = computed(() => {
  const counts: Record<string, number> = {}
  for (const item of store.filtered) {
    const ext = getFileExt(item.file_path)
    if (ext) counts[ext] = (counts[ext] || 0) + 1
  }
  return Object.entries(counts)
    .map(([ext, count]) => ({ ext, count }))
    .sort((a, b) => b.count - a.count)
})

function toggleTypeFilter(e: MouseEvent) {
  if (showTypeFilter.value) { showTypeFilter.value = false; return }
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  typeFilterPos.value = { top: rect.bottom + 4, left: rect.left }
  showTypeFilter.value = true
}

function onDocCloseTypeFilter() { showTypeFilter.value = false; showQfDropdown.value = false; showDisplayDropdown.value = false; showThumbQualityDropdown.value = false }
function onVisibilityChange() { setPaused(document.hidden) }

// 滚动时更新可见 index 范围（用于卡片图片释放/加载）
// 用滚动百分比推算中心 index，不依赖行高估算
let _scrollRaf = 0
let _atBottom = false
let _overscroll = 0
let _overscrollTimer: ReturnType<typeof setTimeout> | null = null

function onContentWheel(e: WheelEvent) {
  if (!_atBottom || e.deltaY <= 0 || currentPage.value >= totalPages.value) {
    _overscroll = 0
    return
  }
  // 已在底部且继续向下滚 → 累积 overscroll
  _overscroll += e.deltaY
  const threshold = (gridScrollRef.value?.clientHeight ?? 600) * 0.5
  if (_overscroll >= threshold) {
    _overscroll = 0
    goToPage(currentPage.value + 1)
  }
  // 停止滚动 800ms 后重置累积量
  if (_overscrollTimer) clearTimeout(_overscrollTimer)
  _overscrollTimer = setTimeout(() => { _overscroll = 0 }, 800)
}

function onContentScroll() {
  // Keep scroll frames free of non-essential icon extraction and cover writes.
  deferIdleWork()
  if (_scrollRaf) return
  _scrollRaf = requestAnimationFrame(() => {
    _scrollRaf = 0
    const el = gridScrollRef.value
    if (!el) return
    const scrollable = el.scrollHeight - el.clientHeight
    // 检测是否在底部（用于 overscroll 翻页）
    _atBottom = scrollable > 0 && el.scrollTop >= scrollable - 2
  })
}

const showDisplayDropdown = ref(false)
const showThumbQualityDropdown = ref(false)
const THUMB_QUALITY_OPTIONS = [
  { key: 'smooth', size: 64, labelKey: 'library.thumbnailSmooth' },
  { key: 'sharp', size: 256, labelKey: 'library.thumbnailSharp' }
] as const
const thumbQualityOptions = computed(() => THUMB_QUALITY_OPTIONS.map(option => ({
  ...option,
  label: t(option.labelKey)
})))
const activeThumbnailQuality = computed(() => settingsStore.thumbnailSize >= 160 ? 'sharp' : 'smooth')
const thumbnailQualityLabel = computed(() => {
  return thumbQualityOptions.value.find(option => option.key === activeThumbnailQuality.value)?.label || t('library.thumbnailSmooth')
})
const displayHasHidden = computed(() => {
  const d = settingsStore.cardDisplay
  return !d.duration || !d.count || !d.lastUsed || !d.tags || d.fileSize || !d.cardBg
})
function onDisplayToggle(key: 'duration' | 'count' | 'lastUsed' | 'tags' | 'fileSize' | 'cardBg' | 'pinRunning') {
  settingsStore.setCardDisplay({ [key]: !settingsStore.cardDisplay[key] })
}
function onListDisplayToggle(key: 'size' | 'type' | 'date' | 'count' | 'tags') {
  settingsStore.setListDisplay({ [key]: !settingsStore.listDisplay[key] })
}
const displayEyeSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="13" height="13"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>'

const arrowUpSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>'
const arrowDownSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg>'
const chevronDownSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>'

function onColSort(col: 'name'|'type'|'date'|'count'|'size') {
  if (listSortCol.value !== col) {
    listSortCol.value = col
    listSortDesc.value = (col === 'date' || col === 'count' || col === 'size')
    return
  }
  // 同一列：在默认方向 → 反向 → 重置 之间循环
  const defaultDesc = (col === 'date' || col === 'count' || col === 'size')
  if (listSortDesc.value === defaultDesc) {
    listSortDesc.value = !defaultDesc // 切换到反向
  } else {
    listSortCol.value = null          // 重置
    listSortDesc.value = false
  }
}

// 快速筛选（前置声明，listSortedFiltered 依赖它）
const QUICK_FILTER_KEYS = ['neverOpened', 'untagged', 'hasTag', 'missing'] as const
type QuickFilterKey = typeof QUICK_FILTER_KEYS[number]
const quickFilters = ref<QuickFilterKey[]>([])

const listFilterBase = computed(() => {
  // 快速筛选（全视图通用）
  let base = store.filtered
  if (quickFilters.value.length > 0) {
    base = base.filter(item => quickFilters.value.every(key => {
      if (key === 'neverOpened') return item.open_count === 0
      if (key === 'untagged')    return !item.tags || item.tags.length === 0
      if (key === 'hasTag')      return item.tags && item.tags.length > 0
      if (key === 'missing')     return !!item.missing_at
      return true
    }))
  }

  // 类型 + 后缀 过滤（列表视图专用）
  if (viewMode.value === 'list') {
    const typeSet = new Set(typeFilterArr.value)
    const extSet  = new Set(extFilterArr.value)
    if (typeSet.size > 0 || extSet.size > 0) {
      base = base.filter(item =>
        (typeSet.size === 0 || typeSet.has(item.type)) &&
        (extSet.size  === 0 || extSet.has(getFileExt(item.file_path)))
      )
    }
  }

  return base
})

const sortedListItems = shallowRef<Resource[]>([])
const listSorting = ref(false)
const listSortedFiltered = computed(() =>
  viewMode.value === 'list' && (typeSortDir.value || listSortCol.value) ? sortedListItems.value : listFilterBase.value
)

function compareListResources(a: Resource, b: Resource): number {
  const typeDir = typeSortDir.value === 'asc' ? 1 : typeSortDir.value === 'desc' ? -1 : 0

  // 置顶始终最前；列头排序时 running 不干扰数值排序
  const runW = (listSortCol.value || typeSortDir.value) ? 0 : 1
  const aScore = (a.pinned ? 2 : 0) + (store.runningMap.has(a.id) ? runW : 0)
  const bScore = (b.pinned ? 2 : 0) + (store.runningMap.has(b.id) ? runW : 0)
  if (aScore !== bScore) return bScore - aScore

  // 主键：类型升降序（面板设置）
  if (typeDir !== 0) {
    const typeCmp = typeDir * listTypeLabel(a.type).localeCompare(listTypeLabel(b.type), 'zh-CN')
    if (typeCmp !== 0) return typeCmp
    // 同类型 / 同后缀内按名称 A→Z（升序）或 Z→A（降序）
    return typeDir * a.title.localeCompare(b.title, 'zh-CN')
  }

  // 次键：列头点击排序
  if (listSortCol.value) {
    let cmp = 0
    if (listSortCol.value === 'name')  cmp = a.title.localeCompare(b.title, 'zh-CN')
    else if (listSortCol.value === 'type')  cmp = listTypeLabel(a.type).localeCompare(listTypeLabel(b.type), 'zh-CN')
    else if (listSortCol.value === 'date')  cmp = a.updated_at - b.updated_at
    else if (listSortCol.value === 'count') cmp = a.open_count - b.open_count
    else if (listSortCol.value === 'size')  cmp = (a.file_size ?? 0) - (b.file_size ?? 0)
    return listSortDesc.value ? -cmp : cmp
  }

  return 0
}

const renderedItemCount = ref(0)
const pageItems = computed(() => {
  const size = settingsStore.pageSize
  const start = (currentPage.value - 1) * size
  return listSortedFiltered.value.slice(start, start + size)
})
const visibleItems = computed(() => pageItems.value.slice(0, renderedItemCount.value))

// 过滤条件变化时重置到第一页
watch(() => [store.activeType, store.searchQuery, store.activeTags, quickFilters.value], () => {
  currentPage.value = 1
})


// 搜索计数：从有内容到清空算 1 次完整搜索
let _hadSearchContent = false
let _contentSearchTimer: ReturnType<typeof setTimeout> | null = null
let _contentSearchSeq = 0
let _settledLearnedQuery = ''
watch(() => [store.searchQuery, store.activeType] as const, ([q]) => {
  // Icon extraction yields while the user is typing.
  deferIdleWork()
  const hasContent = !!q.trim()
  if (hasContent) {
    _hadSearchContent = true
  } else if (_hadSearchContent) {
    // 刚从有内容变成空 → 一次搜索结束
    _hadSearchContent = false
    window.api.search.incSearch()
  }
  // 并行触发语义搜索（AI 开启时）
  aiStore.scheduleSearch(q)
  if (_contentSearchTimer) clearTimeout(_contentSearchTimer)
  const seq = ++_contentSearchSeq
  const query = q.trim()
  const type = store.activeType === 'all' ? undefined : store.activeType
  if (!query) {
    store.setContentSearchResults('', type ?? '', [])
    store.setLearnedSearchResults('', type ?? '', [])
    if (_settledLearnedQuery) window.api.search.close(_settledLearnedQuery)
    _settledLearnedQuery = ''
    return
  }
  _contentSearchTimer = setTimeout(async () => {
    try {
      const [results, learned] = await Promise.all([
        window.api.search.query(query, type),
        window.api.search.learned(query, type),
      ])
      if (seq === _contentSearchSeq && store.searchQuery.trim() === query) {
        store.setContentSearchResults(query, type ?? '', results)
        store.setLearnedSearchResults(query, type ?? '', learned)
        _settledLearnedQuery = query
      }
    } catch {
      if (seq === _contentSearchSeq) {
        store.setContentSearchResults(query, type ?? '', [])
        store.setLearnedSearchResults(query, type ?? '', [])
      }
    }
  }, 180)
})

// 拖放导入
const dropOver = ref(false)
let _isPinboardDrag = false
const showDropModal = ref(false)
const dropResolved = ref<DropItem[]>([])
let dragLeaveTimer: ReturnType<typeof setTimeout> | null = null
let dropReceived = false
let fallbackTimer: ReturnType<typeof setTimeout> | null = null

function clearFallback() {
  if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null }
}

function onDragOver(e: DragEvent) {
  if (showPrivacy.value || batchMode.value) return
  _isPinboardDrag = !!e.dataTransfer?.types.includes('text/x-pinboard')
  if (_isPinboardDrag) return
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
  if (!dropOver.value) dropReceived = false
  dropOver.value = true
  if (dragLeaveTimer) { clearTimeout(dragLeaveTimer); dragLeaveTimer = null }
  clearFallback()
}

function onDragLeave() {
  if (_isPinboardDrag) return
  dragLeaveTimer = setTimeout(() => { dropOver.value = false }, 50)
  // 如果 300ms 内没有新的 dragover（说明拖拽已结束而非移到子元素），
  // 且 drop 事件从未触发（浏览器拒绝了放置），则自动弹出文件选择器
  clearFallback()
  fallbackTimer = setTimeout(() => {
    if (!dropReceived) {
      dropHintVisible.value = true
      setTimeout(() => { dropHintVisible.value = false }, 4000)
    }
  }, 300)
}

const dropHintVisible = ref(false)

async function onDrop(e: DragEvent) {
  // PinBoard 内部拖拽不走导入流程
  if (e.dataTransfer?.types.includes('text/x-pinboard')) return
  dropReceived = true
  dropOver.value = false
  if (dragLeaveTimer) { clearTimeout(dragLeaveTimer); dragLeaveTimer = null }
  clearFallback()

  const dt = e.dataTransfer
  const paths: string[] = Array.from(dt?.files ?? []).map(f => (f as any).path).filter(Boolean)

  // Fallback: text/uri-list for .lnk shortcuts dragged via Shell IDList (Chromium can't parse them → files[] empty)
  if (!paths.length && dt) {
    const uriList = dt.getData('text/uri-list') || ''
    for (const line of uriList.split(/\r?\n/)) {
      const uri = line.trim()
      if (!uri || uri.startsWith('#')) continue
      try {
        const url = new URL(uri)
        if (url.protocol === 'file:') {
          const p = decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:)/, '$1').replace(/\//g, '\\')
          if (p) paths.push(p)
        }
      } catch { /* ignore */ }
    }
  }
  if (!paths.length) return

  const items = await window.api.files.resolveDropped(paths)
  if (!items.length) return
  if (store.activeType === 'game') {
    items.forEach(item => { if (item.type === 'app') item.type = 'game' })
  }
  dropResolved.value = items
  showDropModal.value = true
}

const importToastMsg = ref('')
const importToastVisible = ref(false)
let importToastTimer: ReturnType<typeof setTimeout> | null = null

function showImportToast(msg: string, duration = 4000) {
  importToastMsg.value = msg
  importToastVisible.value = true
  if (importToastTimer) clearTimeout(importToastTimer)
  importToastTimer = setTimeout(() => { importToastVisible.value = false }, duration)
}

async function onDropConfirm(dropItems: DropItem[]) {
  if (!dropItems.length) return
  try {
    // 去除 Vue reactive proxy，IPC structured clone 不支持 Proxy
    const plain = dropItems.map(({ type, title, file_path, meta }) => ({ type, title, file_path, meta }))
    const { added, existing, skipped } = await window.api.resources.batchAdd(plain)
    for (const r of added) store.addOrUpdate(r)
    // 在快捷面板模式下拖入 → 自动加入快捷面板（新增 + 已存在的都加）
    if (viewMode.value === 'pinboard') {
      const allIds = [...added.map((r: any) => r.id), ...(existing || []).map((r: any) => r.id)]
      if (allIds.length >= 100) {
        const confirmed = await awaitDropBulkConfirm(allIds.length)
        if (!confirmed) return
      }
      if (allIds.length > 0) {
        await window.api.pinboard.batchAdd(allIds)
        pinBoardRef.value?.reload()
      }
    }
    if (added.length > 0 && skipped > 0) {
      showImportToast(t('library.dropImportedSkipped', { n: added.length, s: skipped }))
    } else if (added.length > 0) {
      showImportToast(t('library.dropImported', { n: added.length }))
    } else if (skipped > 0) {
      showImportToast(t('library.dropSkipped', { n: skipped }))
    }
  } catch (e: any) {
    const msg = e?.message || String(e)
    console.error('Import failed:', msg, e)
    showImportToast(t('library.dropFailed', { msg }), 8000)
  }
}

// Toast (ignore undo)
// Undo sends this snapshot through Electron IPC, which cannot clone a Vue proxy.
const toastResource = shallowRef<Resource | null>(null)
const toastKey = ref(0)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let toastTimer: any = null

// Detail panel state
const selectedId = ref<string | null>(null)
const selectedResource = computed(() =>
  selectedId.value ? (store.items.find(r => r.id === selectedId.value) ?? null) : null
)

const detailShowHint = ref(false)

function onCardSelect(resource: Resource) {
  detailShowHint.value = false
  selectedId.value = selectedId.value === resource.id ? null : resource.id
}

function onCardSelectHint(resource: Resource) {
  detailShowHint.value = true
  selectedId.value = resource.id
}

// 列表视图右键菜单
const listMenu = reactive({ show: false, x: 0, y: 0, item: null as Resource | null })
const listMenuRef = ref<HTMLElement | null>(null)
const listMenuKillTarget = ref<Resource | null>(null)

// 热力图右键菜单
const heatMenu = reactive({ show: false, x: 0, y: 0, item: null as Resource | null })
const heatMenuRef = ref<HTMLElement | null>(null)

// ── 列表行悬浮提示 ─────────────────────────────────────────────────
const listTooltip = reactive({ show: false, x: 0, y: 0, item: null as Resource | null })
function onListRowEnter(e: MouseEvent, item: Resource) {
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  listTooltip.item = item
  listTooltip.x = rect.left + rect.width / 2
  listTooltip.y = rect.top - 8
  listTooltip.show = true
}
function onListRowLeave() { listTooltip.show = false }
function ltFmtDuration(secs: number): string {
  if (!secs || secs < 0) return t('resource.time.minutes', { n: 0 })
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60
  if (h > 0) return t('resource.time.hours', { n: h })
  if (m > 0) return t('resource.time.minutes', { n: m })
  return t('resource.time.seconds', { n: s })
}
function ltFmtRelDate(ts: number): string {
  const days = Math.floor((Date.now() - ts) / 86400000)
  if (days === 0) return t('resource.stats.today')
  if (days === 1) return t('resource.stats.yesterday')
  if (days < 7) return t('resource.stats.daysAgo', { n: days })
  const dateLocale = locale.value === 'en' ? 'en-US' : 'zh-CN'
  return new Date(ts).toLocaleDateString(dateLocale, { month: 'short' })
}
const ctxIcons = {
  play:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="5 3 19 12 5 21 5 3"/></svg>`,
  open:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`,
  detail: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
  folder: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`,
  ignore: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>`,
  kill:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/></svg>`,
  shield: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
}

function isExeFile(r: Resource) {
  const fp = r.file_path.toLowerCase()
  return fp.endsWith('.exe') || fp.endsWith('.lnk')
}

function openListMenu(e: MouseEvent, item: Resource) {
  if (batchMode.value) { toggleSelect(item); return }
  listMenu.item = item
  listMenu.x = e.clientX
  listMenu.y = e.clientY
  listMenu.show = true
  nextTick(() => {
    if (!listMenuRef.value) return
    const rect = listMenuRef.value.getBoundingClientRect()
    if (listMenu.x + rect.width > window.innerWidth) listMenu.x = e.clientX - rect.width
    if (listMenu.y + rect.height > window.innerHeight) listMenu.y = e.clientY - rect.height
  })
}

async function listMenuAdminRun() {
  if (!listMenu.item) return
  listMenu.show = false
  const updated = await window.api.files.openAsAdmin(listMenu.item.file_path, listMenu.item.id, store.searchQuery.trim() || undefined)
  if (updated) store.addOrUpdate(updated)
}

function listMenuShowInFolder() {
  if (!listMenu.item) return
  window.api.files.openInExplorer(listMenu.item.file_path)
  listMenu.show = false
}

async function doListKill() {
  if (!listMenuKillTarget.value) return
  await window.api.monitor.kill(listMenuKillTarget.value.id)
  listMenuKillTarget.value = null
}

function openHeatMenu(e: MouseEvent, item: Resource) {
  heatMenu.item = item
  heatMenu.x = e.clientX
  heatMenu.y = e.clientY
  heatMenu.show = true
  nextTick(() => {
    if (!heatMenuRef.value) return
    const rect = heatMenuRef.value.getBoundingClientRect()
    if (heatMenu.x + rect.width > window.innerWidth) heatMenu.x = e.clientX - rect.width
    if (heatMenu.y + rect.height > window.innerHeight) heatMenu.y = e.clientY - rect.height
  })
}

async function heatMenuAdminRun() {
  if (!heatMenu.item) return
  heatMenu.show = false
  const updated = await window.api.files.openAsAdmin(heatMenu.item.file_path, heatMenu.item.id, store.searchQuery.trim() || undefined)
  if (updated) store.addOrUpdate(updated)
}

function heatMenuShowInFolder() {
  if (!heatMenu.item) return
  window.api.files.openInExplorer(heatMenu.item.file_path)
  heatMenu.show = false
}

function onKeyDown(e: KeyboardEvent) {
  if (noteEditor.show) {
    const key = e.key.toLowerCase()
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && key === 'f') {
      e.preventDefault()
      focusNoteSearch()
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && key === 'o') {
      e.preventDefault()
      toggleNoteOutline()
      return
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && key === 's') {
      e.preventDefault()
      void saveLocalNote()
      return
    }
    if (e.key === 'Escape') {
      if (noteEditor.previewImage) {
        noteEditor.previewImage = ''
        return
      }
      if (noteSearchQuery.value) {
        clearNoteSearch(true)
        return
      }
    }
    return
  }
  if (e.key === 'Escape') {
    if (batchMode.value) { exitBatchMode(); return }
    selectedId.value = null
  }
}

// ── 批量操作 ─────────────────────────────────────────────
const batchMode = ref(false)
const selectedIds = reactive(new Set<string>())

// 弹窗控制
const showBatchType = ref(false)
const showBatchTag = ref(false)
const showBatchPath = ref(false)
const showBatchIgnore = ref(false)
const showBatchDelete = ref(false)
const showBatchQuickPanel = ref(false)
// 拖入快捷面板时 100+ 项目确认
const showDropBulkConfirm = ref(false)
const dropBulkCount = ref(0)
let dropBulkResolve: ((v: boolean) => void) | null = null
function awaitDropBulkConfirm(n: number): Promise<boolean> {
  dropBulkCount.value = n
  showDropBulkConfirm.value = true
  return new Promise(resolve => { dropBulkResolve = resolve })
}
function resolveDropBulk(yes: boolean) {
  showDropBulkConfirm.value = false
  dropBulkResolve?.(yes)
  dropBulkResolve = null
}
const batchTagInput = ref('')
const batchTags = ref<Array<{ id: number; name: string }>>([])
const batchTagAllSuggestions = ref<Array<{ id: number; name: string; count: number }>>([])

const batchTagSuggestions = computed(() => {
  const addedIds = new Set(batchTags.value.map(bt => bt.id))
  const q = batchTagInput.value.trim().toLowerCase()
  const available = batchTagAllSuggestions.value.filter(bt => !addedIds.has(bt.id))
  return q ? available.filter(bt => bt.name.toLowerCase().includes(q)) : available
})
const batchTargetType = ref<string>('')
const pathMode = ref<'drive' | 'prefix'>('drive')
const driveFrom = ref('')
const driveTo = ref('')
const batchOldPath = ref('')
const batchNewPath = ref('')
const driveLetters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')

const canConfirmPath = computed(() => {
  if (pathMode.value === 'drive') return driveFrom.value && driveTo.value && driveFrom.value !== driveTo.value
  return batchOldPath.value.trim() && batchNewPath.value.trim()
})

const typeOptions = computed<Array<{ label: string; value: string }>>(() => [
  { label: t('resource.types.game'),     value: 'game' },
  { label: t('resource.types.app'),      value: 'app' },
  { label: t('resource.types.image'),    value: 'image' },
  { label: t('resource.types.video'),    value: 'video' },
  { label: t('resource.types.comic'),    value: 'comic' },
  { label: t('resource.types.music'),    value: 'music' },
  { label: t('resource.types.novel'),    value: 'novel' },
  { label: t('resource.types.document'), value: 'document' },
  { label: t('resource.types.folder'),   value: 'folder' },
  { label: t('resource.types.other'),    value: 'other' },
  ...settingsStore.customCategories.map(c => ({ label: c.name, value: c.id })),
])

// ── Shift+Click 进入批量选择 ──────────────────────────────────────
function onCardShiftSelect(item: Resource) {
  if (!batchMode.value) enterBatchMode()
  toggleSelect(item)
}

function batchAddToQuickPanel() {
  if (!selectedIds.size) return
  showBatchQuickPanel.value = true
}

async function doBatchAddToQuickPanel() {
  const ids = [...selectedIds]
  showBatchQuickPanel.value = false
  await window.api.pinboard.batchAdd(ids)
  pinBoardRef.value?.reload()
  showImportToast(t('library.batchAddedToQuickPanel', { n: ids.length }))
}

async function addToQuickPanel(item: Resource) {
  await window.api.pinboard.add(item.id)
  store.addOrUpdate({ ...item, in_quickpanel: 1 })
}

async function toggleListPin(item: Resource) {
  const newPinned = item.pinned ? 0 : 1
  await window.api.resources.update(item.id, { pinned: newPinned })
  store.addOrUpdate({ ...item, pinned: newPinned })
}

function onListRowClick(e: MouseEvent, item: Resource) {
  if (e.shiftKey) { onCardShiftSelect(item); return }
  if (batchMode.value) toggleSelect(item)
}

// ── 拖拽框选 ─────────────────────────────────────────────────────
const boxSel = reactive({ active: false, x0: 0, y0: 0, x1: 0, y1: 0 })

function onGridMousedown(e: MouseEvent) {
  if (e.button !== 0 || showPrivacy.value) return
  const target = e.target as HTMLElement
  if (target.closest('.card') || target.closest('.list-row')) return   // 点在卡片上，不触发框选
  if (viewMode.value === 'pinboard' && target.closest('.pb-cell')) return  // 快捷面板图标上不框选（留给拖拽）
  e.preventDefault()

  const enteredNow = !batchMode.value
  if (enteredNow) enterBatchMode()
  const prevSelected = new Set(selectedIds)

  boxSel.x0 = e.clientX; boxSel.y0 = e.clientY
  boxSel.x1 = e.clientX; boxSel.y1 = e.clientY
  boxSel.active = true

  function onMove(ev: MouseEvent) {
    boxSel.x1 = ev.clientX; boxSel.y1 = ev.clientY
    const rx1 = Math.min(boxSel.x0, boxSel.x1), ry1 = Math.min(boxSel.y0, boxSel.y1)
    const rx2 = Math.max(boxSel.x0, boxSel.x1), ry2 = Math.max(boxSel.y0, boxSel.y1)
    selectedIds.clear()
    for (const id of prevSelected) selectedIds.add(id)
    const isPinboard = viewMode.value === 'pinboard'
    const isListView = viewMode.value === 'list'
    const isGrid = !isPinboard && !isListView
    const selector = isPinboard ? '.pb-cell' : isListView ? '.list-row' : '.card'
    const els = Array.from(gridScrollRef.value?.querySelectorAll<HTMLElement>(selector) ?? [])
    const source = visibleItems.value
    els.forEach((el, idx) => {
      const r = el.getBoundingClientRect()
      if (!(r.right > rx1 && r.left < rx2 && r.bottom > ry1 && r.top < ry2)) return
      if (isGrid) {
        // ResourceCard has no data-rid (Vue fragment); use index against visibleItems
        if (idx < source.length) selectedIds.add(source[idx].id)
      } else {
        const rid = el.getAttribute('data-rid')
        if (rid) selectedIds.add(rid)
      }
    })
  }

  function onUp() {
    boxSel.active = false
    if (enteredNow && selectedIds.size === 0) exitBatchMode()
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
  }

  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

function enterBatchMode() {
  batchMode.value = true
  selectedIds.clear()
}

function exitBatchMode() {
  batchMode.value = false
  selectedIds.clear()
  showBatchType.value = false
  showBatchTag.value = false
  showBatchPath.value = false
  showBatchIgnore.value = false
  showBatchDelete.value = false
}

function toggleSelect(resource: Resource) {
  if (selectedIds.has(resource.id)) {
    selectedIds.delete(resource.id)
  } else {
    selectedIds.add(resource.id)
  }
}

// 全选数量：快捷面板模式用 pinboard 的实际条目数，否则用 store.filtered
const batchTotalCount = computed(() =>
  viewMode.value === 'pinboard' ? (pinBoardRef.value?.boardItemIds.length ?? 0) : store.filtered.length
)

function toggleSelectAll() {
  if (viewMode.value === 'pinboard') {
    const ids = pinBoardRef.value?.boardItemIds ?? []
    if (selectedIds.size === ids.length && ids.every(id => selectedIds.has(id))) {
      selectedIds.clear()
    } else {
      selectedIds.clear()
      for (const id of ids) selectedIds.add(id)
    }
    return
  }
  if (selectedIds.size === store.filtered.length) {
    selectedIds.clear()
  } else {
    selectedIds.clear()
    for (const r of store.filtered) selectedIds.add(r.id)
  }
}

async function batchRemoveFromQuickPanel() {
  const ids = [...selectedIds]
  if (!ids.length) return
  await window.api.pinboard.batchRemove(ids)
  await pinBoardRef.value?.reload()
  exitBatchMode()
}

async function doBatchType() {
  if (!batchTargetType.value || selectedIds.size === 0) return
  await store.batchUpdate([...selectedIds], { type: batchTargetType.value as any })
  showBatchType.value = false
  batchTargetType.value = ''
  exitBatchMode()
  loadTags()
}

async function openBatchTag() {
  batchTags.value = []
  batchTagInput.value = ''
  batchTagAllSuggestions.value = await window.api.tags.getForType(undefined, 'lastUsed')
  showBatchTag.value = true
}

async function addBatchTag() {
  const name = batchTagInput.value.trim()
  batchTagInput.value = ''
  if (!name) return
  const allTags = await window.api.tags.getAll()
  let tag = allTags.find(t => t.name.toLowerCase() === name.toLowerCase())
  if (!tag) tag = await window.api.tags.create(name)
  if (batchTags.value.some(t => t.id === tag!.id)) return
  batchTags.value.push({ id: tag.id, name: tag.name })
}

function pickBatchTag(tag: { id: number; name: string }) {
  if (batchTags.value.some(t => t.id === tag.id)) return
  batchTags.value.push({ id: tag.id, name: tag.name })
}

async function doBatchTag() {
  if (batchTags.value.length === 0 || selectedIds.size === 0) return
  const ids = [...selectedIds]
  for (const resourceId of ids) {
    for (const tag of batchTags.value) {
      await window.api.tags.addToResource(resourceId, tag.id)
    }
  }
  // 刷新 store 中选中资源的 tags
  for (const resourceId of ids) {
    const updated = await window.api.resources.getById(resourceId)
    if (updated) store.addOrUpdate(updated)
  }
  showBatchTag.value = false
  exitBatchMode()
  loadTags()
}

async function doBatchPath() {
  let oldP: string, newP: string
  if (pathMode.value === 'drive') {
    if (!driveFrom.value || !driveTo.value || driveFrom.value === driveTo.value) return
    oldP = driveFrom.value + ':'
    newP = driveTo.value + ':'
  } else {
    if (!batchOldPath.value.trim() || !batchNewPath.value.trim()) return
    oldP = batchOldPath.value.trim()
    newP = batchNewPath.value.trim()
  }
  await store.batchReplacePath(oldP, newP)
  showBatchPath.value = false
  driveFrom.value = ''
  driveTo.value = ''
  batchOldPath.value = ''
  batchNewPath.value = ''
  exitBatchMode()
}

async function doBatchIgnore() {
  if (selectedIds.size === 0) return
  const resources = store.filtered.filter(r => selectedIds.has(r.id))
  const filePaths = resources.map(r => r.file_path)
  const ids = resources.map(r => r.id)
  await store.batchIgnore(filePaths, ids)
  ignoredPaths.value = [...filePaths].reverse().concat(ignoredPaths.value)
  showBatchIgnore.value = false
  exitBatchMode()
}

async function doBatchDelete() {
  if (selectedIds.size === 0) return
  await store.batchRemove([...selectedIds])
  showBatchDelete.value = false
  exitBatchMode()
  loadTags()
}

// 统计面板
const statsPanel = ref<'' | 'heat' | 'timeline'>(
  (localStorage.getItem('statsPanel') || '') as '' | 'heat' | 'timeline'
)
const statsPanelWidth = ref(parseInt(localStorage.getItem('statsPanelWidth') || '280'))
const statsPanelResizing = ref(false)
// 从 localStorage 初始化：即使启动时统计面板已打开，也能在关闭时正确恢复标签状态
let savedTagCollapsed = localStorage.getItem('tagPanelCollapsed') === '1'

watch(statsPanel, (val) => {
  localStorage.setItem('statsPanel', val)
})

function onStatsPanelResizeStart(e: MouseEvent) {
  statsPanelResizing.value = true
  const startX = e.screenX
  const startW = statsPanelWidth.value
  const onMove = (ev: MouseEvent) => {
    statsPanelWidth.value = Math.max(220, Math.min(520, startW + startX - ev.screenX))
  }
  const onUp = () => {
    statsPanelResizing.value = false
    localStorage.setItem('statsPanelWidth', String(statsPanelWidth.value))
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

function closeStatsPanel() {
  statsPanel.value = ''
  tagPanelCollapsed.value = savedTagCollapsed
}

function toggleStatsPanel() {
  if (statsPanel.value) {
    closeStatsPanel()
  } else {
    savedTagCollapsed = tagPanelCollapsed.value
    statsPanel.value = 'heat'
    tagPanelCollapsed.value = true
  }
}

// 时间线日期范围筛选
function isoToday() {
  return new Date().toISOString().slice(0, 10)
}
function isoDateBefore(days: number) {
  const d = new Date()
  d.setDate(d.getDate() - days)
  return d.toISOString().slice(0, 10)
}
const timelineStart = ref(isoDateBefore(30))
const timelineEnd   = ref(isoToday())

const topHeatResources = computed(() =>
  [...store.filtered].sort((a, b) => b.open_count - a.open_count).slice(0, 15)
)

const timelineData = computed(() => {
  const dayMap = new Map<string, Resource[]>()
  const cutoff  = timelineStart.value ? new Date(timelineStart.value + 'T00:00:00').getTime() : 0
  const ceiling = timelineEnd.value   ? new Date(timelineEnd.value   + 'T23:59:59').getTime() : Infinity
  for (const r of store.filtered) {
    if (!r.last_run_at) continue
    if (cutoff  && r.last_run_at < cutoff)  continue
    if (ceiling && r.last_run_at > ceiling) continue
    const key = new Date(r.last_run_at).toISOString().slice(0, 10)
    if (!dayMap.has(key)) dayMap.set(key, [])
    dayMap.get(key)!.push(r)
  }
  return [...dayMap.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([isoDate, resources]) => ({
      isoDate,
      label: new Date(isoDate + 'T12:00:00').toLocaleDateString(locale.value === 'en' ? 'en-US' : 'zh-CN', { month: 'numeric', day: 'numeric', weekday: 'short' }),
      resources: resources.sort((a, b) => (b.last_run_at ?? 0) - (a.last_run_at ?? 0))
    }))
})

function formatTime(ts: number | null): string {
  if (!ts) return ''
  return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
}

// 标签筛选面板
const tagPanelCollapsed = ref(localStorage.getItem('tagPanelCollapsed') === '1')
const tagPanelWidth = ref(212)
const tagPanelResizing = ref(false)
const dbTags = ref<Array<{ id: number; name: string; count: number; pinned: number }>>([])
const tagSearch = ref('')
const showSearchTagSuggestions = ref(false)

const searchSuggestionTags = computed(() => {
  const tagMap = new Map(dbTags.value.map(tag => [tag.id, { ...tag }]))
  for (const tag of store.searchTags) {
    if (!tagMap.has(tag.id)) tagMap.set(tag.id, { id: tag.id, name: tag.name, count: 0, pinned: 0 })
  }
  return [...tagMap.values()]
})

const searchTagSuggestions = computed(() => {
  const query = store.filteredQuery.trim().toLowerCase()
  if (!query || store.filtering || store.filteredQuery !== store.searchQuery) return []
  return searchSuggestionTags.value
    .map((tag) => {
      const name = tag.name.toLowerCase()
      const exact = name === query
      const startsAt = name.indexOf(query)
      const pinyinIndices = query.length > 1 ? pinyinMatch(tag.name, query) : null
      const score = exact ? 0 : startsAt === 0 ? 1 : startsAt > 0 ? 2 : pinyinIndices?.[0] === 0 ? 3 : 4
      return { ...tag, score, matches: exact || startsAt >= 0 || pinyinIndices !== null }
    })
    .filter((tag) => tag.matches)
    .sort((a, b) => a.score - b.score || b.pinned - a.pinned || b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 4)
})

function hideSearchTagSuggestions() {
  window.setTimeout(() => { showSearchTagSuggestions.value = false }, 120)
}

function activateSearchTag(tag: { id: number; name: string; count: number; pinned: number }) {
  const excludedIndex = store.excludedTags.indexOf(tag.id)
  if (excludedIndex >= 0) store.excludedTags.splice(excludedIndex, 1)
  if (!store.activeTags.includes(tag.id)) store.activeTags.push(tag.id)
  showSearchTagSuggestions.value = false
  window.api.tags.touch(tag.id).then(() => loadTags()).catch(() => {})
}

function clearMainSearch() {
  searchInputRef.value?.clear()
  store.searchQuery = ''
  showSearchTagSuggestions.value = false
}

function clearSearchAndTags() {
  clearMainSearch()
  store.activeTags.splice(0)
  store.excludedTags.splice(0)
}

watch(() => store.searchQuery, (query) => {
  if (!query.trim()) showSearchTagSuggestions.value = false
}, { immediate: true })
watch(() => store.filteredQuery, (query) => { tagSearch.value = query }, { immediate: true })

// ── 标签管理 ──
const tagManageMode = ref(false)
const manageTags = ref<Array<{ id: number; name: string; pinned: number }>>([])
const manageTagSearch = ref('')
const filteredManageTags = computed(() => {
  const q = manageTagSearch.value.trim().toLowerCase()
  if (!q) return manageTags.value
  return manageTags.value.filter(t => t.name.toLowerCase().includes(q) || pinyinMatch(t.name, q) !== null)
})
const editingTagId = ref<number | null>(null)
const editingTagName = ref('')

async function openTagManage() {
  manageTags.value = await window.api.tags.getAllForManage()
  tagManageMode.value = true
}

function closeTagManage() {
  tagManageMode.value = false
  editingTagId.value = null
  manageTagSearch.value = ''
  loadTags()
}

function startTagEdit(tag: { id: number; name: string; pinned: number }) {
  editingTagId.value = tag.id
  editingTagName.value = tag.name
}

function cancelTagEdit() {
  editingTagId.value = null
  editingTagName.value = ''
}

async function saveTagEdit() {
  if (editingTagId.value === null) return
  const name = editingTagName.value.trim()
  if (!name) { cancelTagEdit(); return }
  await window.api.tags.update(editingTagId.value, name)
  const tag = manageTags.value.find(t => t.id === editingTagId.value)
  if (tag) tag.name = name
  // 同步更新 store 中所有资源的标签名
  const id = editingTagId.value
  store.items.forEach(r => {
    if (r.tags) r.tags.forEach(t => { if (t.id === id) t.name = name })
  })
  store.refreshFiltered()
  cancelTagEdit()
}

async function toggleTagPin(tag: { id: number; name: string; pinned: number }) {
  const newPinned = tag.pinned ? 0 : 1
  await window.api.tags.pin(tag.id, newPinned)
  tag.pinned = newPinned
  manageTags.value.sort((a, b) => b.pinned - a.pinned || a.name.localeCompare(b.name))
}

async function deleteManageTag(tag: { id: number; name: string; pinned: number }) {
  await window.api.tags.remove(tag.id)
  manageTags.value = manageTags.value.filter(t => t.id !== tag.id)
  // 从 store 里移除
  store.items.forEach(r => {
    if (r.tags) r.tags = r.tags.filter(t => t.id !== tag.id)
  })
  store.refreshFiltered()
  store.activeTags.splice(store.activeTags.indexOf(tag.id), 1)
  store.excludedTags.splice(store.excludedTags.indexOf(tag.id), 1)
}

// 音乐封面 & 自动标签：每次进程会话只处理一次（后端 Set 去重）
const _audioTaggedLocal = new Set<string>()
watch(() => store.items, async (items) => {
  for (const item of items) {
    if (item.type !== 'music' || !item.file_path || _audioTaggedLocal.has(item.id)) continue
    _audioTaggedLocal.add(item.id)
    try {
      const added = await window.api.music.autoTag(item.id, item.file_path)
      if (added?.length) {
        const existing = item.tags ?? []
        const merged = [...existing]
        for (const t of added) {
          if (!merged.find(e => e.id === t.id)) merged.push(t)
        }
        store.addOrUpdate({ ...item, tags: merged })
        loadTags()
      }
    } catch { /* 静默 */ }
  }
}, { immediate: true, deep: false })

watch(tagPanelCollapsed, (val) => {
  // 统计面板打开时强制折叠标签，此时不保存，避免污染用户设置
  if (!statsPanel.value) {
    localStorage.setItem('tagPanelCollapsed', val ? '1' : '0')
  }
  if (!val) statsPanel.value = ''  // 展开标签面板时关闭统计面板
})

async function loadTags() {
  const type = store.activeType === 'all' ? undefined : store.activeType
  dbTags.value = await window.api.tags.getForType(type, settingsStore.tagSort)
}
watch(() => store.resourceBatchRevision, () => loadTags())

function onTagPanelResizeStart(e: MouseEvent) {
  tagPanelResizing.value = true
  const startX = e.screenX
  const startW = tagPanelWidth.value
  const onMove = (ev: MouseEvent) => {
    tagPanelWidth.value = Math.max(140, Math.min(500, startW + startX - ev.screenX))
  }
  const onUp = () => {
    tagPanelResizing.value = false
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
    window.api.settings.set('tag_panel_width', String(tagPanelWidth.value))
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

function onTagSortChange(e: Event) {
  settingsStore.setTagSort((e.target as HTMLSelectElement).value as TagSortField)
  loadTags()
}

watch(() => store.activeType, () => {
  store.activeTags.splice(0)
  store.excludedTags.splice(0)
  loadTags()
})

// 实时统计当前展示资源列表（store.filtered）中各标签的数量
const tagCounts = computed(() => store.filteredTagCounts)

// 实时计算当前过滤结果下无标签的资源数
const untaggedCount = computed(() => store.filteredUntaggedCount)

const availableTags = computed(() => {
  let tags = dbTags.value

  // 1. 根据当前筛选出来的列表（store.filtered），实时更新各标签的剩余数量
  tags = tags.map(tg => ({
    ...tg,
    count: tagCounts.value.get(tg.id) || 0
  }))

  // 2. 如果处于筛选状态（有选择标签，或者输入了搜索词），隐藏无关标签（即 count = 0 且未被选中的）
  // 达到”层层递进”的体验
  if (store.activeTags.length > 0 || store.excludedTags.length > 0 || store.searchQuery.trim().length > 0) {
    tags = tags.filter(tg => tg.count > 0 || store.activeTags.includes(tg.id) || store.excludedTags.includes(tg.id))
  }

  // 3. 标签面板顶部的输入框过滤（按名字全拼或拼音首字母匹配）
  if (tagSearch.value) {
    const q = tagSearch.value.trim().toLowerCase()
    tags = tags.filter(tg => tg.name.toLowerCase().includes(q) || pinyinMatch(tg.name, q) !== null)
  }

  // 4. 追加“未分类”虚拟项（如果有符合条件的项，或它已被勾选）
  if (!tagSearch.value && (untaggedCount.value > 0 || store.activeTags.includes(0) || store.excludedTags.includes(0))) {
    return [{ id: 0, name: t('library.untagged'), count: untaggedCount.value }, ...tags]
  }

  return tags
})

function toggleTag(id: number) {
  const exIdx = store.excludedTags.indexOf(id)
  if (exIdx >= 0) {
    store.excludedTags.splice(exIdx, 1)
    return
  }

  const idx = store.activeTags.indexOf(id)
  if (idx >= 0) {
    store.activeTags.splice(idx, 1)
    return
  }

  // 无选择状态下，左键正选
  store.activeTags.push(id)
  if (id !== 0) window.api.tags.touch(id).then(() => loadTags()).catch(() => {})
}

function toggleExcludeTag(id: number) {
  const acIdx = store.activeTags.indexOf(id)
  if (acIdx >= 0) {
    store.activeTags.splice(acIdx, 1)
    return
  }

  const idx = store.excludedTags.indexOf(id)
  if (idx >= 0) {
    store.excludedTags.splice(idx, 1)
    return
  }

  // 无选择状态下，右键反选
  store.excludedTags.push(id)
  if (id !== 0) window.api.tags.touch(id).then(() => loadTags()).catch(() => {})
}

// 全局 dragover 监听：当光标移出 view-area 但仍在窗口内时，取消 fallback 计时器
const viewAreaRef = ref<HTMLElement | null>(null)
function onDocDragOver(e: Event) {
  const target = e.target as Node
  if (viewAreaRef.value && !viewAreaRef.value.contains(target)) {
    clearFallback()
  }
}

// ── 快速筛选（sort bar）───────────────────────
const quickFilterDefs = computed(() => [
  { key: 'neverOpened' as QuickFilterKey, label: t('library.quickFilter.neverOpened') },
  { key: 'untagged'    as QuickFilterKey, label: t('library.quickFilter.untagged') },
  { key: 'hasTag'      as QuickFilterKey, label: t('library.quickFilter.hasTag') },
  { key: 'missing'     as QuickFilterKey, label: t('library.quickFilter.missing') },
])
const showQfDropdown = ref(false)
function toggleQuickFilter(key: QuickFilterKey) {
  const idx = quickFilters.value.indexOf(key)
  if (idx >= 0) quickFilters.value.splice(idx, 1)
  else quickFilters.value.push(key)
}

// ── 列表视图状态持久化 ───────────────────────
const LIST_STATE_KEY = 'listViewState'
async function saveListViewState() {
  await window.api.settings.set(LIST_STATE_KEY, JSON.stringify({
    typeFilter:   typeFilterArr.value,
    extFilter:    extFilterArr.value,
    typeSortDir:  typeSortDir.value,
    listSortCol:  listSortCol.value,
    listSortDesc: listSortDesc.value,
    quickFilters: quickFilters.value,
  }))
}
watch([typeFilterArr, extFilterArr, typeSortDir, listSortCol, listSortDesc, quickFilters], saveListViewState, { deep: true })

let unsubDrawerImport: (() => void) | null = null

function scheduleInitialIconWarmup(delay = 1200) {
  if (iconWarmupRunning || iconWarmupTimer) return
  iconWarmupTimer = setTimeout(() => {
    iconWarmupTimer = null
    runInitialIconWarmup()
  }, delay)
}

async function runInitialIconWarmup() {
  if (iconWarmupRunning) return
  const candidates = store.items.filter(r =>
    (r.type === 'app' || r.type === 'game') &&
    !r.cover_path &&
    !r.user_modified &&
    !iconWarmupAttempted.has(r.id) &&
    !hasRecentIconWarmupFailure(r.id)
  )
  if (!candidates.length) return

  iconWarmupRunning = true
  iconWarmupVisible.value = true
  iconWarmupDone.value = 0
  iconWarmupTotal.value = candidates.length

  try {
    for (const resource of candidates) {
      iconWarmupAttempted.add(resource.id)
      try {
        const icon = await loadIcon(resource.file_path)
        if (icon) {
          const coverPath = await saveGeneratedCover(resource.id, icon)
          if (coverPath) store.applyGeneratedCover(resource.id, coverPath)
        } else {
          recordIconWarmupFailure(resource.id)
        }
      } catch { /* keep warming the rest */ }
      iconWarmupDone.value++
      await new Promise(resolve => setTimeout(resolve, 120))
    }
  } finally {
    iconWarmupRunning = false
    setTimeout(() => { iconWarmupVisible.value = false }, 1600)
  }
}

watch(() => store.items.length, () => scheduleInitialIconWarmup(1800))

// 每次启动只跑一次的标志（LibraryPage 生命周期内）
let _autoFaviconDone = false

onMounted(async () => {
  settingsStore.load()
  scheduleInitialIconWarmup()
  // 首次加载：数据加载完成、组件渲染后 reverse 队列（从上往下加载）
  const stopLoadWatch = watch(() => store.loading, (loading) => {
    if (!loading) {
      nextTick(() => reverseQueue())
      stopLoadWatch()
    }
  })
  resizeImageCache(settingsStore.pageSize)
  // settings 异步加载完后 pageSize 可能变化，自动 resize
  watch(() => settingsStore.pageSize, (size) => resizeImageCache(size))
  setGridThumbSize(settingsStore.thumbnailSize)
  watch(() => settingsStore.thumbnailSize, (size) => {
    setGridThumbSize(size)
    clearImageCache()
  })
  document.addEventListener('keydown', onKeyDown)
  document.addEventListener('dragover', onDocDragOver)
  document.addEventListener('click', onDocCloseTypeFilter)
  document.addEventListener('mouseup', diskDragStop)
  document.addEventListener('visibilitychange', onVisibilityChange)

  // 悬浮小抽屉拖入
  unsubDrawerImport = window.api.onDrawerImport((items) => {
    dropResolved.value = [...items]
    showDropModal.value = true
  })
  // 恢复列表视图状态
  const raw = await window.api.settings.get(LIST_STATE_KEY)
  if (raw) {
    try {
      const s = JSON.parse(raw)
      if (Array.isArray(s.typeFilter))  typeFilterArr.value  = s.typeFilter
      if (Array.isArray(s.extFilter))   extFilterArr.value   = s.extFilter
      if (s.typeSortDir)                typeSortDir.value    = s.typeSortDir
      if (s.listSortCol)                listSortCol.value    = s.listSortCol
      if (typeof s.listSortDesc === 'boolean') listSortDesc.value = s.listSortDesc
      if (Array.isArray(s.quickFilters)) quickFilters.value = s.quickFilters
    } catch { /* ignore */ }
  }
  loadTags()
  ignoredPaths.value = await window.api.ignoredPaths.getAll()

  const savedTagW = await window.api.settings.get('tag_panel_width')
  if (savedTagW) tagPanelWidth.value = Math.max(140, Math.min(500, parseInt(savedTagW) || 212))

  // 加载隐私模式状态
  privacyMode.value = await window.api.privacy.getMode()
  // 监听隐私模式变更（其他窗口同步）
  window.api.privacy.onChange(async (enabled: boolean) => {
    privacyMode.value = enabled
    await Promise.all([store.loadAll(), pinBoardRef.value?.reload()])
  })

  // Browser bookmarks are synchronized by the background daily task.
  const pending = await window.api.settings.get('pending_first_scan')
  if (pending === '1') {
    await window.api.settings.set('pending_first_scan', '')
    // 系统扫描
    showScanModal.value = true
    doSystemScan()
    // 常用工具
    addPresetApps()
  }

  // 启动后静默补齐所有没有封面的网页图标
  // 第一次 15s 后尝试（网络可能未就绪），第二次 90s 后重试剩余失败项
  // _autoFaviconDone 防止同一会话内重复整轮
  async function tryAutoFavicons() {
    const missing = store.items.filter(r => r.type === 'webpage' && !r.cover_path)
    for (const resource of missing) {
      try {
        const icon = await window.api.webpage.fetchFavicon(resource.file_path)
        if (!icon) continue
        const coverPath = await window.api.files.saveCover(resource.id, icon)
        if (!coverPath) continue
        store.applyGeneratedCover(resource.id, coverPath)
      } catch { /* ignore */ }
      await new Promise(r => setTimeout(r, 300))
    }
  }
  setTimeout(async () => {
    if (_autoFaviconDone) return
    _autoFaviconDone = true
    await tryAutoFavicons()
    // 第二次：等待 75s 后重试仍然缺失的（应对首次网络未就绪）
    setTimeout(tryAutoFavicons, 75_000)
  }, 15_000)

  // App/game icons are warmed slowly with a visible first-use notice.
})

const unsubWake = window.api.onWake(() => {
  clearMainSearch()
  nextTick(() => {
    searchInputRef.value?.focus()
  })
})

// ── 托盘呼出提示：每天最多显示一次，仅提示快捷键 ──────────────────────
const trayHintVisible = ref(false)
const trayHintText = ref('')
let _trayHintTimer: ReturnType<typeof setTimeout> | null = null
const TRAY_HINT_KEY = 'trayHintLastDate'

const unsubTrayWake = window.api.onTrayWake(() => {
  clearMainSearch()
  const today = new Date().toDateString()
  if (localStorage.getItem(TRAY_HINT_KEY) === today) return
  localStorage.setItem(TRAY_HINT_KEY, today)
  trayHintText.value = t('tips.altSpace' as any)
  trayHintVisible.value = true
  if (_trayHintTimer) clearTimeout(_trayHintTimer)
  _trayHintTimer = setTimeout(() => { trayHintVisible.value = false }, 8000)
})

onUnmounted(() => {
  document.removeEventListener('keydown', onKeyDown)
  document.removeEventListener('dragover', onDocDragOver)
  document.removeEventListener('click', onDocCloseTypeFilter)
  document.removeEventListener('mouseup', diskDragStop)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  unsubDrawerImport?.()
  unsubWake?.()
  unsubTrayWake?.()
  if (_trayHintTimer) clearTimeout(_trayHintTimer)
  if (iconWarmupTimer) clearTimeout(iconWarmupTimer)
  if (_contentSearchTimer) clearTimeout(_contentSearchTimer)
  resetNoteNavState()
  _contentSearchSeq++
})

// Per-type view mode and card zoom (derived from active category)
const viewMode = computed(() => settingsStore.getViewMode(store.activeType))
const showDocumentCreateEntry = computed(() => store.activeType === 'document' && viewMode.value !== 'list' && viewMode.value !== 'pinboard')

watch([listFilterBase, viewMode, typeSortDir, listSortCol, listSortDesc, locale], async ([items], previous, onCleanup) => {
  let cancelled = false
  onCleanup(() => { cancelled = true })
  if (viewMode.value !== 'list' || (!typeSortDir.value && !listSortCol.value)) {
    listSorting.value = false
    return
  }
  listSorting.value = true
  if (!previous || previous[0] !== items) {
    const ids = new Set(items.map(item => item.id))
    sortedListItems.value = sortedListItems.value.filter(item => ids.has(item.id))
  }
  const sorted = await runInSlices(sortInSlices(items.slice(), compareListResources), () => cancelled, isInteractionPending)
  if (!cancelled && sorted) {
    sortedListItems.value = sorted
    listSorting.value = false
  }
}, { immediate: true })

watch(pageItems, (items, previous, onCleanup) => {
  let timer: ReturnType<typeof setTimeout>
  let cancelled = false
  onCleanup(() => { cancelled = true; clearTimeout(timer) })
  const mounted = new Set(previous?.slice(0, renderedItemCount.value).map(item => item.id))
  let retained = 0
  while (retained < items.length && mounted.has(items[retained].id)) retained++
  renderedItemCount.value = retained
  const reveal = () => {
    if (cancelled || renderedItemCount.value >= items.length) return
    if (isInteractionPending()) {
      timer = setTimeout(reveal, 32)
      return
    }
    renderedItemCount.value = Math.min(items.length, renderedItemCount.value + 1)
    timer = setTimeout(reveal, 32)
  }
  timer = setTimeout(reveal, 0)
}, { immediate: true })

// ── 分页（必须在 viewMode / listSortedFiltered 之后）───────────────────
const totalPages = computed(() => Math.max(1, Math.ceil(listSortedFiltered.value.length / settingsStore.pageSize)))

function goToPage(page: number) {
  const clamped = Math.max(1, Math.min(page, totalPages.value))
  if (clamped === currentPage.value) return
  currentPage.value = clamped
  // 只清队列不清缓存 — 保留当前视图 + 预加载的缩略图
  cancelPendingLoads()
  ;(window as any).__clearRendererCache?.()
  if (gridScrollRef.value) gridScrollRef.value.scrollTop = 0

  // 当前页加载完成后，预加载另一个视图的缩略图
  onQueueIdle(() => preloadOtherView())
}

/** 预加载另一个视图的全页缩略图，切换时无感 */
function preloadOtherView() {
  const items = visibleItems.value.slice(0, settingsStore.pageSize)
  const isGrid = viewMode.value !== 'list'
  for (const r of items) {
    if (isGrid) {
      // 当前网格(400px) → 预加载列表的 64px 版本
      if (!r.cover_path) {
        const p = (r.type === 'image' || r.type === 'video') ? r.file_path : ''
        if (p) loadImageSmall(p)
      }
    } else {
      // 当前列表(64px) → 预加载网格的默认缩略图版本
      const p = r.cover_path || ((r.type === 'image' || r.type === 'video') ? r.file_path : '')
      if (p) loadImage(p)
    }
  }
}

function onPageSizeChange(e: Event) {
  const val = parseInt((e.target as HTMLSelectElement).value)
  settingsStore.setPageSize(val)
  resizeImageCache(val)
  currentPage.value = 1
  clearImageCache()
  if (gridScrollRef.value) gridScrollRef.value.scrollTop = 0
}

function setThumbnailQuality(size: number) {
  settingsStore.setThumbnailSize(size)
  setGridThumbSize(size)
  currentPage.value = 1
  clearImageCache()
  if (gridScrollRef.value) gridScrollRef.value.scrollTop = 0
  showThumbQualityDropdown.value = false
}

function onPageInputBlur(e: Event) {
  const val = parseInt((e.target as HTMLInputElement).value)
  if (!isNaN(val) && val >= 1 && val <= totalPages.value) {
    goToPage(val)
  }
  // 还原显示值（如果输入了无效值）
  ;(e.target as HTMLInputElement).value = String(currentPage.value)
}

watch([totalPages, () => store.filtering, listSorting], ([tp, filtering, sorting]) => {
  if (!filtering && !sorting && currentPage.value > tp) currentPage.value = tp
})
const cardZoom = computed(() => settingsStore.getCardZoom(`__view:${viewMode.value}`))

const cardMinWidth = computed(() => Math.round(150 * cardZoom.value))

function onCardZoomChange(e: Event) {
  const val = parseFloat((e.target as HTMLInputElement).value)
  settingsStore.setCardZoom(`__view:${viewMode.value}`, val)
}

function onCardZoomInput(e: Event) {
  const raw = parseInt((e.target as HTMLInputElement).value, 10)
  const clamped = Math.min(150, Math.max(25, isNaN(raw) ? 75 : raw))
  settingsStore.setCardZoom(`${store.activeType}:${viewMode.value}`, clamped / 100)
}

function onSortChange(e: Event) {
  settingsStore.setResourceSort((e.target as HTMLSelectElement).value as ResourceSortField)
}

const showPrivacy = ref(false)
const privacyTab = ref<'privacy' | 'ignored' | 'blocked'>('privacy')
const privacyMode = ref(false)
const ignoredTab = ref<'files' | 'dirs'>('files')
const ignoredPaths = ref<string[]>([])
const blockedDirs = ref<string[]>([])
const privacySearch = ref('')

const privateItems = computed(() => store.items
  .filter(r => r.is_private)
  .slice()
  .sort((a, b) => (b.private_at || b.added_at || 0) - (a.private_at || a.added_at || 0)))

function matchesPrivacySearch(value: string): boolean {
  const query = privacySearch.value.trim().toLowerCase()
  if (!query) return true
  if (value.toLowerCase().includes(query)) return true

  // pinyin-pro also performs sparse character matching for Latin paths.
  // Only accept its fallback when at least one matched character is Chinese.
  const pinyinIndices = pinyinMatch(value, query)
  return pinyinIndices !== null && pinyinIndices.some(index => /[\u3400-\u4dbf\u4e00-\u9fff]/.test(value[index] ?? ''))
}

const filteredPrivateItems = computed(() => privateItems.value.filter(item => (
  matchesPrivacySearch(item.title) || matchesPrivacySearch(item.file_path)
)))

async function togglePrivacyPanel() {
  showPrivacy.value = !showPrivacy.value
  if (showPrivacy.value) {
    privacyTab.value = 'privacy'
  }
}

async function togglePrivacyMode() {
  privacyMode.value = !privacyMode.value
  await window.api.privacy.setMode(privacyMode.value)
  await Promise.all([store.loadAll(), pinBoardRef.value?.reload()])
}

async function setResourcePrivate(resource: Resource, isPrivate: boolean) {
  const updated = await window.api.privacy.setResourcePrivate(resource.id, isPrivate)
  if (updated) store.addOrUpdate({ ...resource, is_private: isPrivate ? 1 : 0 })
}

async function batchSetPrivate(isPrivate: boolean) {
  const ids = [...selectedIds]
  await window.api.privacy.batchSetPrivate(ids, isPrivate)
  for (const id of ids) {
    const r = store.items.find(x => x.id === id)
    if (r) store.addOrUpdate({ ...r, is_private: isPrivate ? 1 : 0 })
  }
  exitBatchMode()
}

async function openIgnoredTab() {
  privacyTab.value = 'ignored'
  ignoredPaths.value = await window.api.ignoredPaths.getAll()
}

async function openBlockedTab() {
  privacyTab.value = 'blocked'
  blockedDirs.value = await window.api.blockedDirs.getAll()
}


const TYPE_BY_EXT: Record<string, ResourceType> = {
  '.jpg': 'image', '.jpeg': 'image', '.png': 'image',
  '.gif': 'image', '.webp': 'image', '.bmp': 'image',
  '.tiff': 'image', '.avif': 'image',
  '.mp4': 'video', '.mkv': 'video', '.avi': 'video',
  '.mov': 'video', '.wmv': 'video', '.flv': 'video',
  '.webm': 'video', '.m4v': 'video',
  '.exe': 'app'
}

function inferType(filePath: string): ResourceType {
  const ext = filePath.slice(filePath.lastIndexOf('.')).toLowerCase()
  return TYPE_BY_EXT[ext] ?? 'app'
}

function getBasename(filePath: string): string {
  return filePath.replace(/^.*[\\/]/, '')
}

function listTypeLabel(type: string) { return t(`resource.types.${type}` as any) || type }

const LIST_TYPE_ICONS: Record<string, string> = {
  image: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>`,
  game:  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M6 12h4M8 10v4"/><circle cx="15.5" cy="11.5" r=".6" fill="currentColor"/><circle cx="17.5" cy="13.5" r=".6" fill="currentColor"/><path d="M21 12c0 5-2.5 8-9 8S3 17 3 12 5.5 4 12 4s9 3 9 8z"/></svg>`,
  app:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18"/><circle cx="7" cy="7" r=".8" fill="currentColor"/><circle cx="10" cy="7" r=".8" fill="currentColor"/></svg>`,
  video: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3V10z"/></svg>`,
  document: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>`,
  webpage: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`,
}
function listTypeIcon(type: string) { return LIST_TYPE_ICONS[type] ?? LIST_TYPE_ICONS.app }

// 热力图
const NAV_ICON_MAP: Record<string, string> = Object.fromEntries(NAV_ITEM_DEFS.map(d => [d.type, d.svg]))
function navTypeIcon(type: string) { return NAV_ICON_MAP[type] ?? NAV_ICON_MAP['other'] }

// 热力图最大打开次数（基于全部筛选结果，滚动时档位不漂移）
const heatMax = computed(() => {
  if (store.filtered.length === 0) return 1
  return Math.max(1, ...store.filtered.map(r => r.open_count))
})

function heatLevel(r: Resource): 0|1|2|3|4|5|6|7 {
  if (r.open_count === 0) return 0
  const ratio = r.open_count / heatMax.value
  return Math.min(7, Math.ceil(ratio * 7)) as 1|2|3|4|5|6|7
}


// 列表视图列宽
const colStyle = computed(() => {
  const c = settingsStore.listColumns
  return {
    '--col-name': c.name + 'px',
    '--col-size': (c.size ?? 80) + 'px',
    '--col-type': c.type + 'px',
    '--col-date': c.date + 'px',
    '--col-count': c.count + 'px',
    '--col-tags': c.tags + 'px',
  }
})

let _resizeCol = ''
let _resizeStartX = 0
let _resizeStartW = 0

function startColResize(col: string, e: MouseEvent) {
  _resizeCol = col
  _resizeStartX = e.clientX
  _resizeStartW = settingsStore.listColumns[col]
  document.addEventListener('mousemove', onColResizeMove)
  document.addEventListener('mouseup', onColResizeEnd)
  e.preventDefault()
}

function onColResizeMove(e: MouseEvent) {
  const delta = e.clientX - _resizeStartX
  const newWidth = Math.max(40, _resizeStartW + delta)
  settingsStore.listColumns[_resizeCol] = newWidth
}

function onColResizeEnd() {
  document.removeEventListener('mousemove', onColResizeMove)
  document.removeEventListener('mouseup', onColResizeEnd)
  settingsStore.setListColumns(settingsStore.listColumns)
}

// ListRow 组件自行管理缩略图（同 ResourceCard），此处只需 preload/clearImageCache
import { getCached, loadImage, loadImageSmall, loadIcon, preload, clearImageCache, cancelPendingLoads, cancelQueued, reverseQueue, onQueueIdle, resizeImageCache, setGridThumbSize, setPaused, deferIdleWork, isInteractionPending, saveGeneratedCover } from '../utils/image-cache'

// 切换视图时：回到顶部、重置渲染窗口、清理上一模式资源
watch(() => viewMode.value, (mode) => {
  if (gridScrollRef.value) gridScrollRef.value.scrollTop = 0

  // 切换视图：取消排队但保留已缓存的缩略图（预加载的数据不丢）
  cancelPendingLoads()
  nextTick(() => reverseQueue())

  // 当前视图加载完成后，预加载另一个视图的顶部缩略图
  onQueueIdle(() => preloadOtherView())
})
function fmtFileSize(bytes?: number): string {
  if (!bytes) return '—'
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB'
}
function formatListDate(ts: number) {
  if (!ts) return '—'
  const d = new Date(ts)
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const ignoredFiltered = computed(() => {
  const byType = store.activeType === 'all'
    ? ignoredPaths.value
    : ignoredPaths.value.filter(p => inferType(p) === store.activeType)
  return byType.filter(matchesPrivacySearch)
})

async function addBlockedDir() {
  const dir = await window.api.files.pickFolder()
  if (!dir) return
  await window.api.blockedDirs.add(dir)
  blockedDirs.value = await window.api.blockedDirs.getAll()
}

async function removeBlockedDir(dir: string) {
  await window.api.blockedDirs.remove(dir)
  blockedDirs.value = blockedDirs.value.filter(d => d !== dir)
}

async function unignore(filePath: string) {
  await window.api.ignoredPaths.remove(filePath)
  ignoredPaths.value = ignoredPaths.value.filter(p => p !== filePath)
  // Restore resource back into the view
  const isUrl = filePath.startsWith('http://') || filePath.startsWith('https://')
  const type = isUrl ? 'webpage' : inferType(filePath)
  const title = isUrl
    ? filePath.replace(/^https?:\/\//, '').replace(/\/$/, '')
    : getBasename(filePath).replace(/\.[^/.]+$/, '') || getBasename(filePath)
  const result = await window.api.resources.add({ type, title, file_path: filePath })
  if (result?.resource) store.addOrUpdate(result.resource as Resource)
}

async function unignoreAll() {
  const paths = [...ignoredFiltered.value]
  for (const p of paths) await unignore(p)
}

async function deleteAllIgnored() {
  const paths = [...ignoredFiltered.value]
  for (const p of paths) await window.api.ignoredPaths.remove(p)
  const pathSet = new Set(paths)
  ignoredPaths.value = ignoredPaths.value.filter(p => !pathSet.has(p))
}

function onManualAdd(resource: object) {
  store.addOrUpdate(resource as Resource)
}

async function onDocumentCreated(payload: { resource: object; kind: DocumentCreateKind }) {
  const resource = payload.resource as Resource
  store.addOrUpdate(resource)
  if (payload.kind === 'note') await openLocalNote(resource, false)
  else await openResource(resource)
}

const dropSvg        = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`
const searchSvg      = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`
const tagSvg         = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><circle cx="7" cy="7" r="1"/></svg>`
const addSvg         = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`
const sortSvg        = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M3 12h12M3 18h6"/></svg>`
const gridSvg        = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>`
const emptyIcon      = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`
const ignoreListSvg  = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>`
const chevronRightSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"/></svg>`
const chevronLeftSvg  = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="15 18 9 12 15 6"/></svg>`
const closeSvg        = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`
const batchSvg        = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`
const tagBatchSvg     = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>`
const typeSvg         = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/></svg>`
const pathSvg         = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>`
const ignoreSvg       = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>`
const deleteSvg       = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`
const cleanupSvg      = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M10 2h4v2h-1v7h-2V4h-1V2Zm-4 10h12l2 9H4l2-9Zm2.2 2-.9 5h1.4l.4-5H8.2Zm3.1 0-.1 5h1.6l-.1-5h-1.4Zm3.7 0 .4 5h1.4l-.9-5h-.9Z"/></svg>`
const arrowSvg        = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>`
const aiSvg           = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2l2.4 7.2H22l-6 4.8 2.4 7.2L12 16.4l-6.4 4.8 2.4-7.2-6-4.8h7.6z"/></svg>`
const scanSysSvg      = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`
const gridViewSvg     = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>`
const listViewSvg     = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>`
const heatViewSvg     = `<svg viewBox="0 0 16 16" fill="currentColor" width="16" height="16"><rect x="1" y="1" width="3.5" height="3.5" rx=".6"/><rect x="6.25" y="1" width="3.5" height="3.5" rx=".6"/><rect x="11.5" y="1" width="3.5" height="3.5" rx=".6"/><rect x="1" y="6.25" width="3.5" height="3.5" rx=".6"/><rect x="6.25" y="6.25" width="3.5" height="3.5" rx=".6"/><rect x="11.5" y="6.25" width="3.5" height="3.5" rx=".6"/><rect x="1" y="11.5" width="3.5" height="3.5" rx=".6"/><rect x="6.25" y="11.5" width="3.5" height="3.5" rx=".6"/><rect x="11.5" y="11.5" width="3.5" height="3.5" rx=".6"/></svg>`
const statsViewSvg    = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="16" height="16"><rect x="2" y="12" width="4" height="9" rx="1"/><rect x="9" y="7" width="4" height="14" rx="1"/><rect x="16" y="3" width="4" height="18" rx="1"/></svg>`
const heatTabSvg      = `<svg viewBox="0 0 16 16" fill="currentColor" width="14" height="14"><rect x="1" y="1" width="3.5" height="3.5" rx=".6" opacity=".3"/><rect x="6.25" y="1" width="3.5" height="3.5" rx=".6" opacity=".6"/><rect x="11.5" y="1" width="3.5" height="3.5" rx=".6"/><rect x="1" y="6.25" width="3.5" height="3.5" rx=".6" opacity=".5"/><rect x="6.25" y="6.25" width="3.5" height="3.5" rx=".6" opacity=".8"/><rect x="11.5" y="6.25" width="3.5" height="3.5" rx=".6"/><rect x="1" y="11.5" width="3.5" height="3.5" rx=".6" opacity=".2"/><rect x="6.25" y="11.5" width="3.5" height="3.5" rx=".6" opacity=".5"/><rect x="11.5" y="11.5" width="3.5" height="3.5" rx=".6" opacity=".9"/></svg>`
const timelineTabSvg  = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="14" height="14"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/><circle cx="8" cy="6" r="2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="2" fill="currentColor" stroke="none"/><circle cx="10" cy="18" r="2" fill="currentColor" stroke="none"/></svg>`
const masonryViewSvg  = `<svg viewBox="0 0 16 16" fill="currentColor" width="16" height="16"><rect x="1" y="1" width="5" height="9" rx=".6"/><rect x="8" y="1" width="5" height="5" rx=".6"/><rect x="1" y="12" width="5" height="3" rx=".6"/><rect x="8" y="8" width="5" height="7" rx=".6"/></svg>`
const checkSvg        = `<svg viewBox="0 0 24 24" fill="none" stroke="#4ade80" stroke-width="2"><path d="M20 6L9 17l-5-5"/></svg>`
const updateSvg       = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`
const aiLargeSvg      = `<svg viewBox="0 0 48 48" width="48" height="48" fill="none" stroke="var(--accent)" stroke-width="1.5"><path d="M24 4l4.8 14.4H44l-12 9.6 4.8 14.4L24 32.8l-12.8 9.6 4.8-14.4-12-9.6h15.2z"/><circle cx="24" cy="20" r="3" fill="var(--accent)" opacity="0.3"/></svg>`

type CleanupMode = 'all' | 'missing' | 'ignoredMissing'

async function runCleanup(mode: CleanupMode) {
  const confirmKey: Record<CleanupMode, string> = {
    all: 'library.cleanupConfirmAll',
    missing: 'library.cleanupConfirmMissing',
    ignoredMissing: 'library.cleanupConfirmIgnoredMissing',
  }
  showCleanupMenu.value = false
  if (!await showConfirm({
    title: t('library.confirmTitle'),
    message: t(confirmKey[mode]),
    confirmText: t('library.confirmBtn'),
    cancelText: t('library.cancelBtn'),
    danger: true,
  })) return

  cleanupBusy.value = true
  cleanupNotice.value = ''
  try {
    const result = await window.api.resources.cleanup(mode)
    const count = result.resources + result.ignored
    cleanupNotice.value = count > 0 ? t('library.cleanupDone', { n: count }) : t('library.cleanupNone')
    if (result.resources > 0) {
      selectedId.value = null
      await Promise.all([store.loadAll(), pinBoardRef.value?.reload()])
    }
  } catch (error) {
    console.error('cleanup resources failed', error)
    cleanupNotice.value = String(error)
  } finally {
    cleanupBusy.value = false
  }
}

async function openScanModal() {
  sysScanResult.value = null
  sysScanning.value = false
  scanTab.value = 'history'
  diskScanResults.value = null
  diskScanning.value = false
  diskScanProgress.value = 0
  diskScanRecentFiles.value = []
  showScanModal.value = true
  if (!diskFolderPresets.value.length) {
    const [kf, drives] = await Promise.all([
      window.api.files.getKnownFolders(),
      window.api.files.listDrives(),
    ])
    recentFolderPath.value = kf.recent
    diskFolderPresets.value = [
      { key: 'desktop',   label: t('library.scanModal.diskFolderDesktop'),   path: kf.desktop,   checked: true },
      { key: 'downloads', label: t('library.scanModal.diskFolderDownloads'), path: kf.downloads, checked: false },
      { key: 'documents', label: t('library.scanModal.diskFolderDocuments'), path: kf.documents, checked: false },
      { key: 'videos',    label: t('library.scanModal.diskFolderVideos'),    path: kf.videos,    checked: false },
      { key: 'pictures',  label: t('library.scanModal.diskFolderPictures'),  path: kf.pictures,  checked: false },
    ]
    availableDrives.value = drives
    if (drives.length) diskScopeDriveValue.value = drives[0]
  }
}

function openMasonryWindow() {
  const items = store.filtered
    .filter(r => r.type === 'image')
    .map(r => ({ path: r.cover_path || r.file_path, title: r.title }))
  window.api.masonry.open(items)
}

async function doSystemScan() {
  if (sysScanning.value) return
  sysScanning.value = true
  sysScanResult.value = null
  const gen = ++scanGeneration
  try {
    const found = await window.api.monitor.scanNow()
    if (gen !== scanGeneration) return          // cancelled — discard
    for (const r of found) store.addOrUpdate(r as any)
    sysScanResult.value = found.length
  } finally {
    if (gen === scanGeneration) sysScanning.value = false
  }
}

async function openRecentFolder() {
  if (!recentFolderPath.value) {
    const kf = await window.api.files.getKnownFolders()
    recentFolderPath.value = kf.recent
  }
  window.api.files.openInExplorer(recentFolderPath.value)
}

function cancelScan() {
  scanGeneration++      // invalidate in-flight result
  sysScanning.value = false
  if (diskScanning.value) cancelDiskScan()
  showScanModal.value = false
}

// ── 自动更新 ─────────────────────────────────────────────
const showUpdateModal = ref(false)
const updatePhase = ref<'available' | 'downloading' | 'ready' | 'error'>('available')
const updatePercent = ref(0)
const pendingUpdate = ref<any>(null)

// Listen for auto-check notifications from main process
const unsubUpdateAvailable = window.api.onUpdateAvailable((info) => {
  pendingUpdate.value = info
  updatePhase.value = 'available'
  showUpdateModal.value = true
})
const unsubUpdateProgress = window.api.onUpdateProgress((percent) => {
  updatePercent.value = percent
})
const unsubDownloadDone = window.api.onDownloadDone(() => {
  updatePhase.value = 'ready'
})
const unsubDownloadError = window.api.onDownloadError(() => {
  updatePhase.value = 'error'
  showUpdateModal.value = true
})
onUnmounted(() => { unsubUpdateAvailable(); unsubUpdateProgress(); unsubDownloadDone(); unsubDownloadError() })

function doDownloadUpdate() {
  updatePhase.value = 'downloading'
  updatePercent.value = 0
  showUpdateModal.value = false  // 关闭弹窗，转入后台
  // Fire-and-forget: download runs in main process; done/error arrive as events
  window.api.updater.download()
}

function doSkipUpdate() {
  window.api.updater.skip()
  showUpdateModal.value = false
}

async function doApplyUpdate() {
  try {
    await window.api.updater.apply()
  } catch {
    updatePhase.value = 'error'
    showUpdateModal.value = true
  }
}

function dismissUpdate() {
  showUpdateModal.value = false
}

function openDocumentCreateModal(kind: DocumentCreateKind = 'note') {
  documentCreateKind.value = kind
  documentCreateTitle.value = ''
  showDocumentCreateModal.value = true
}

function isManagedLocalNote(resource: Resource): boolean {
  if (!resource.meta) return false
  try {
    const meta = JSON.parse(resource.meta)
    return meta?.created_by === 'ai-cubby' && meta?.managed_note === true
  } catch {
    return false
  }
}

async function createDocumentResource() {
  if (documentCreating.value) return
  documentCreating.value = true
  try {
    const result = await window.api.documents.create({
      kind: documentCreateKind.value,
      title: documentCreateTitle.value,
    })
    if (result?.resource) {
      store.addOrUpdate(result.resource)
      showDocumentCreateModal.value = false
      if (documentCreateKind.value === 'note') {
        await openLocalNote(result.resource, false)
      } else {
        await openResource(result.resource)
      }
    }
  } catch (e: any) {
    alert(t('library.documents.createFailed', { msg: e?.message ?? '' }))
  } finally {
    documentCreating.value = false
  }
}

function noteBlockId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `block-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function createTextBlock(text = ''): NoteBlock {
  return { id: noteBlockId(), type: 'text', text }
}

function normalizeNoteBlocks(blocks: NoteBlock[]): NoteBlock[] {
  const normalized = blocks
    .map((block) => {
      if (block.type === 'image') {
        const align = block.align === 'right' || block.align === 'inline' ? block.align : 'left'
        return { ...block, align, width: Math.min(100, Math.max(18, Number(block.width ?? 42))) }
      }
      return { ...block, text: block.text ?? '' }
    })
  if (normalized.length === 0 || normalized[normalized.length - 1].type !== 'text') {
    normalized.push(createTextBlock())
  }
  return normalized
}

function serializeNote(): ManagedNote {
  const now = Date.now()
  const blocks = noteSurfaceToBlocks()
  return {
    version: 1,
    type: 'ai-cubby-note',
    title: noteEditor.title,
    blocks,
    createdAt: noteEditor.createdAt || now,
    updatedAt: now,
  }
}

function markNoteDirty() {
  noteEditor.dirty = true
}

function resetNoteNavState() {
  if (noteStructureTimer) { clearTimeout(noteStructureTimer); noteStructureTimer = null }
  if (noteJumpHighlightTimer) { clearTimeout(noteJumpHighlightTimer); noteJumpHighlightTimer = null }
  if (noteScrollSpyRaf != null) { cancelAnimationFrame(noteScrollSpyRaf); noteScrollSpyRaf = null }
  noteScrollSpyLockUntil = 0
  notePinnedOutlineId = ''
  lastNoteScan = null
  noteOutlineItems.value = []
  collapsedNoteSections.clear()
  noteActiveOutlineId.value = ''
  noteActiveHeadingLevel.value = 0
  noteSearchQuery.value = ''
  noteSearchMatches.value = []
  noteSearchIndex.value = -1
  clearNoteHighlights()
}

function clearPinnedOutlineJump() {
  notePinnedOutlineId = ''
}

function syncNoteActiveOutlineFromScroll(scan?: NoteSurfaceScan) {
  const surface = noteSurfaceRef.value
  const body = noteBodyRef.value
  if (!surface || !body || noteOutlineItems.value.length === 0) {
    noteActiveOutlineId.value = ''
    return
  }
  if (notePinnedOutlineId && noteOutlineItems.value.some(item => item.id === notePinnedOutlineId)) {
    noteActiveOutlineId.value = notePinnedOutlineId
    return
  }
  const resolved = scan ?? lastNoteScan ?? scanNoteSurface(surface)
  const bodyRect = body.getBoundingClientRect()
  const threshold = bodyRect.top + 44
  let activeId = noteOutlineItems.value[0]?.id ?? ''
  for (const item of noteOutlineItems.value) {
    const range = createRangeFromOffsets(document, resolved.segments, item.startOffset, item.endOffset)
    if (!range) continue
    const top = getRangeClientTop(range)
    if (top != null && top <= threshold) activeId = item.id
    else if (top != null && top > threshold) break
  }
  const atBottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 4
  if (atBottom) {
    const last = noteOutlineItems.value[noteOutlineItems.value.length - 1]
    if (last) {
      const lastRange = createRangeFromOffsets(document, resolved.segments, last.startOffset, last.endOffset)
      const lastTop = lastRange ? getRangeClientTop(lastRange) : null
      if (lastTop != null && lastTop <= bodyRect.bottom) activeId = last.id
    }
  }
  noteActiveOutlineId.value = activeId
}

function syncNoteCursorContext() {
  const surface = noteSurfaceRef.value
  if (!noteEditor.show || !surface) {
    noteActiveHeadingLevel.value = 0
    return
  }
  const scan = lastNoteScan ?? scanNoteSurface(surface)
  const line = getActiveLineAtCaret(surface, scan)
  const parsed = line ? parseHeadingLine(line.text) : null
  noteActiveHeadingLevel.value = parsed?.explicit ? parsed.level : 0
  if (line && noteOutlineItems.value.length > 0) {
    let activeId = ''
    for (const item of noteOutlineItems.value) {
      if (item.lineIndex <= line.lineIndex) activeId = item.id
      else break
    }
    if (activeId) noteActiveOutlineId.value = activeId
  }
}

function refreshNoteStructure(scrollToActiveMatch = false) {
  const surface = noteSurfaceRef.value
  if (!noteEditor.show || !surface) return
  const scan = scanNoteSurface(surface)
  lastNoteScan = scan
  noteOutlineItems.value = scan.outline

  const query = noteSearchQuery.value
  if (query.trim()) {
    const { matches } = searchNoteSurface(surface, query, scan)
    noteSearchMatches.value = matches
    if (matches.length === 0) {
      noteSearchIndex.value = -1
      clearNoteHighlights(['note-search-match', 'note-search-active'])
    } else {
      if (noteSearchIndex.value < 0 || noteSearchIndex.value >= matches.length) {
        noteSearchIndex.value = 0
      }
      const activeRange = applyNoteSearchHighlights(document, scan.segments, matches, noteSearchIndex.value)
      if (scrollToActiveMatch && activeRange && noteBodyRef.value) {
        scrollRangeIntoBody(noteBodyRef.value, activeRange, 'center')
      }
    }
  } else {
    noteSearchMatches.value = []
    noteSearchIndex.value = -1
    clearNoteHighlights(['note-search-match', 'note-search-active'])
  }

  if (noteOutlineItems.value.length === 0) {
    noteActiveOutlineId.value = ''
  } else if (!noteOutlineItems.value.some(item => item.id === noteActiveOutlineId.value)) {
    syncNoteActiveOutlineFromScroll(scan)
  }
  syncNoteCursorContext()
}

function scheduleNoteStructureRefresh() {
  if (noteStructureTimer) clearTimeout(noteStructureTimer)
  noteStructureTimer = setTimeout(() => {
    noteStructureTimer = null
    refreshNoteStructure(false)
  }, 50)
}

function handleNoteInput() {
  clearPinnedOutlineJump()
  markNoteDirty()
  scheduleNoteStructureRefresh()
}

function handleNoteBodyScroll() {
  if (Date.now() < noteScrollSpyLockUntil) return
  if (noteScrollSpyRaf != null) return
  noteScrollSpyRaf = requestAnimationFrame(() => {
    noteScrollSpyRaf = null
    syncNoteActiveOutlineFromScroll()
  })
}

function toggleNoteOutline() {
  noteOutlineOpen.value = !noteOutlineOpen.value
  try {
    localStorage.setItem(NOTE_OUTLINE_PREF_KEY, noteOutlineOpen.value ? '1' : '0')
  } catch { /* ignore storage restrictions */ }
}

function toggleNoteSection(id: string) {
  if (collapsedNoteSections.has(id)) collapsedNoteSections.delete(id)
  else collapsedNoteSections.add(id)
}

function jumpToNoteOutline(item: NoteOutlineItem) {
  const surface = noteSurfaceRef.value
  const body = noteBodyRef.value
  if (!surface || !body) return
  const scan = scanNoteSurface(surface)
  lastNoteScan = scan
  const target = scan.outline.find(entry => entry.id === item.id) ?? item
  const range = createRangeFromOffsets(document, scan.segments, target.startOffset, target.endOffset)
  notePinnedOutlineId = target.id
  noteActiveOutlineId.value = target.id
  if (!range) return
  noteScrollSpyLockUntil = Date.now() + 750
  scrollRangeIntoBody(body, range, 'top')
  flashNoteJumpHighlight(range)
  if (noteJumpHighlightTimer) clearTimeout(noteJumpHighlightTimer)
  noteJumpHighlightTimer = setTimeout(() => {
    noteJumpHighlightTimer = null
    flashNoteJumpHighlight(null)
  }, 1200)
}

function applyNoteHeading(level: 1 | 2 | 3) {
  const surface = noteSurfaceRef.value
  if (!surface) return
  pushNoteUndoSnapshot()
  if (applyHeadingLevelToCurrentLine(surface, level)) {
    markNoteDirty()
    refreshNoteStructure(false)
  }
}

function addNewNoteChapter() {
  const surface = noteSurfaceRef.value
  const body = noteBodyRef.value
  if (!surface) return
  pushNoteUndoSnapshot()
  const range = insertNewSectionHeading(surface, t('library.documents.newChapterPlaceholder'), 2)
  markNoteDirty()
  refreshNoteStructure(false)
  if (range && body) {
    noteScrollSpyLockUntil = Date.now() + 400
    scrollRangeIntoBody(body, range, 'center')
  }
  const latest = noteOutlineItems.value[noteOutlineItems.value.length - 1]
  if (latest) noteActiveOutlineId.value = latest.id
}

function focusNoteSearch() {
  nextTick(() => {
    noteSearchInputRef.value?.focus()
    noteSearchInputRef.value?.select()
  })
}

function clearNoteSearch(focusEditor = false) {
  noteSearchQuery.value = ''
  noteSearchMatches.value = []
  noteSearchIndex.value = -1
  clearNoteHighlights(['note-search-match', 'note-search-active'])
  if (focusEditor) noteSurfaceRef.value?.focus()
}

function stepNoteSearch(delta: 1 | -1) {
  const surface = noteSurfaceRef.value
  if (!surface || noteSearchMatches.value.length === 0) return
  const total = noteSearchMatches.value.length
  const nextIdx = (noteSearchIndex.value + delta + total) % total
  noteSearchIndex.value = nextIdx
  const scan = lastNoteScan ?? scanNoteSurface(surface)
  const activeRange = applyNoteSearchHighlights(document, scan.segments, noteSearchMatches.value, nextIdx)
  if (activeRange && noteBodyRef.value) {
    scrollRangeIntoBody(noteBodyRef.value, activeRange, 'center')
  }
}

function handleNoteSearchKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault()
    stepNoteSearch(event.shiftKey ? -1 : 1)
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    clearNoteSearch(true)
  }
}

watch(noteSearchQuery, () => {
  if (!noteEditor.show) return
  noteSearchIndex.value = 0
  refreshNoteStructure(true)
})

function escapeNoteHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function escapeNoteAttr(text: string): string {
  return escapeNoteHtml(text).replace(/"/g, '&quot;')
}

function renderNoteBlocks(blocks: NoteBlock[]): string {
  return normalizeNoteBlocks(blocks).map((block) => {
    if (block.type === 'image') return renderNoteImage(block)
    const text = escapeNoteHtml(block.text || '').replace(/\n/g, '<br>')
    return text || '<br>'
  }).join('')
}

function renderNoteImage(block: Extract<NoteBlock, { type: 'image' }>): string {
  const width = Math.min(100, Math.max(20, Number(block.width ?? 42)))
  const align = block.align === 'right' || block.align === 'inline' ? block.align : 'left'
  const src = escapeNoteAttr(block.src)
  const alt = escapeNoteAttr(block.alt || '')
  return `<span class="note-flow-image align-${align}" contenteditable="false" draggable="true" data-note-image-id="${escapeNoteAttr(block.id)}" data-src="${src}" data-alt="${alt}" data-width="${width}" data-align="${align}" style="width:${width}%"><img src="${src}" alt="${alt}" draggable="false"><span class="note-image-resize resize-nw" data-resize-handle="nw"></span><span class="note-image-resize resize-ne" data-resize-handle="ne"></span><span class="note-image-resize resize-sw" data-resize-handle="sw"></span><span class="note-image-resize resize-se" data-resize-handle="se"></span></span>`
}

function resetNoteUndoHistory() {
  noteUndoStack = []
}

function currentNoteHtml() {
  return noteSurfaceRef.value?.innerHTML ?? ''
}

function pushNoteUndoSnapshot(snapshot = currentNoteHtml()) {
  if (!noteEditor.show || !noteSurfaceRef.value) return
  if (noteUndoStack[noteUndoStack.length - 1] === snapshot) return
  noteUndoStack.push(snapshot)
  if (noteUndoStack.length > NOTE_UNDO_LIMIT) noteUndoStack.shift()
}

function captureNoteUndoSnapshot() {
  pushNoteUndoSnapshot()
}

function moveNoteCaretToEnd(surface: HTMLElement) {
  const range = document.createRange()
  range.selectNodeContents(surface)
  range.collapse(false)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

function undoNoteEdit() {
  const surface = noteSurfaceRef.value
  const snapshot = noteUndoStack.pop()
  if (!surface || snapshot == null) return false
  surface.innerHTML = snapshot
  selectNoteImage(null)
  markNoteDirty()
  refreshNoteStructure(false)
  surface.focus()
  moveNoteCaretToEnd(surface)
  return true
}

function noteSurfaceToBlocks(): NoteBlock[] {
  const surface = noteSurfaceRef.value
  if (!surface) return normalizeNoteBlocks(noteEditor.blocks)
  const blocks: NoteBlock[] = []
  let text = ''
  const flushText = () => {
    if (text) {
      blocks.push(createTextBlock(text))
      text = ''
    }
  }
  const appendTextLineBreak = () => {
    if (text && !text.endsWith('\n')) text += '\n'
  }
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent ?? ''
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    if (el.classList.contains('note-flow-image')) {
      flushText()
      blocks.push({
        id: el.dataset.noteImageId || noteBlockId(),
        type: 'image',
        src: el.dataset.src || el.querySelector('img')?.getAttribute('src') || '',
        alt: el.dataset.alt || '',
        width: Number(el.dataset.width || parseFloat(el.style.width) || 42),
        align: (el.dataset.align as any) || 'left',
      })
      return
    }
    if (el.tagName === 'BR') {
      text += '\n'
      return
    }
    // Chromium can turn a return after inline text into `text<div>next line</div>`.
    // Preserve the boundary on both sides of block elements before flattening them.
    const isBlockElement = el.tagName === 'DIV' || el.tagName === 'P'
    if (isBlockElement) appendTextLineBreak()
    Array.from(el.childNodes).forEach(walk)
    if (isBlockElement) appendTextLineBreak()
  }
  Array.from(surface.childNodes).forEach(walk)
  flushText()
  // A text block containing only line breaks is still document structure. This
  // occurs around inline images and between empty paragraphs, so do not discard it.
  return normalizeNoteBlocks(blocks)
}

function selectedImageEl(): HTMLElement | null {
  if (!noteEditor.selectedImageId) return null
  return noteSurfaceRef.value?.querySelector<HTMLElement>(`.note-flow-image[data-note-image-id="${noteEditor.selectedImageId}"]`) ?? null
}

function selectNoteImage(el: HTMLElement | null) {
  noteSurfaceRef.value?.querySelectorAll('.note-flow-image.selected').forEach(node => node.classList.remove('selected'))
  noteEditor.selectedImageId = el?.dataset.noteImageId ?? ''
  noteEditor.selectedImageAlign = (el?.dataset.align as 'left' | 'right' | 'inline') || 'left'
  if (el) {
    el.classList.add('selected')
    const selection = window.getSelection()
    selection?.removeAllRanges()
    noteSurfaceRef.value?.focus()
  }
}

function deleteSelectedNoteImage() {
  const el = selectedImageEl()
  if (!el) return false
  pushNoteUndoSnapshot()
  el.remove()
  noteEditor.selectedImageId = ''
  markNoteDirty()
  noteSurfaceRef.value?.focus()
  return true
}

function insertHtmlAtSelection(html: string) {
  const surface = noteSurfaceRef.value
  if (!surface) return
  surface.focus()
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0 || !surface.contains(selection.anchorNode)) {
    surface.insertAdjacentHTML('beforeend', html)
    return
  }
  const range = selection.getRangeAt(0)
  range.deleteContents()
  const template = document.createElement('template')
  template.innerHTML = html
  const frag = template.content
  const last = frag.lastChild
  range.insertNode(frag)
  if (last) {
    range.setStartAfter(last)
    range.collapse(true)
    selection.removeAllRanges()
    selection.addRange(range)
  }
}

async function addImageToNote(dataUrl: string) {
  const imageBlock: Extract<NoteBlock, { type: 'image' }> = { id: noteBlockId(), type: 'image', src: dataUrl, alt: '', width: 42, align: 'left' }
  pushNoteUndoSnapshot()
  insertHtmlAtSelection(renderNoteImage(imageBlock))
  markNoteDirty()
}

function setSelectedImageAlign(align: 'left' | 'right' | 'inline') {
  const el = selectedImageEl()
  if (!el) return
  pushNoteUndoSnapshot()
  el.dataset.align = align
  el.classList.toggle('align-left', align === 'left')
  el.classList.toggle('align-right', align === 'right')
  el.classList.toggle('align-inline', align === 'inline')
  noteEditor.selectedImageAlign = align
  markNoteDirty()
}

function indentSelectedNoteLines(surface: HTMLElement, selection: Selection): boolean {
  if (!selection.rangeCount || selection.isCollapsed) return false
  const range = selection.getRangeAt(0).cloneRange()
  if (!surface.contains(range.startContainer) || !surface.contains(range.endContainer)) return false
  const document = surface.ownerDocument
  type Point = { node: Node; offset: number }
  const origin = { node: surface as Node, offset: 0 }
  const lines: Array<{ start: Point; insert: Point }> = [{ start: origin, insert: origin }]
  let hasContent = false
  const current = () => lines[lines.length - 1]
  const nextLine = (point: Point) => {
    lines.push({ start: point, insert: point })
    hasContent = false
  }
  const walk = (node: Node, index: number) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent || ''
      let offset = 0
      for (;;) {
        if (!hasContent) current().insert = { node, offset }
        const newline = text.indexOf('\n', offset)
        if (newline < 0) { if (offset < text.length) hasContent = true; break }
        nextLine({ node, offset: newline + 1 })
        offset = newline + 1
      }
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const element = node as HTMLElement
    if (element.contentEditable === 'false' || element.tagName === 'IMG') {
      hasContent = true
      return
    }
    const after = { node: node.parentNode!, offset: index + 1 }
    if (element.tagName === 'BR') { nextLine(after); return }
    const isBlock = element.tagName === 'DIV' || element.tagName === 'P'
    if (isBlock) {
      if (hasContent) nextLine({ node: node.parentNode!, offset: index })
      current().insert = { node, offset: 0 }
    }
    Array.from(node.childNodes).forEach(walk)
    if (isBlock) {
      if (hasContent) nextLine(after)
      else current().insert = after
    }
  }
  Array.from(surface.childNodes).forEach(walk)
  const start = range.cloneRange()
  const end = range.cloneRange()
  start.collapse(true)
  end.collapse(false)
  let first = 0
  for (let i = 1; i < lines.length; i++) {
    if (start.comparePoint(lines[i].start.node, lines[i].start.offset) > 0) break
    first = i
  }
  let last = first
  for (let i = first + 1; i < lines.length; i++) {
    if (end.comparePoint(lines[i].start.node, lines[i].start.offset) >= 0) break
    last = i
  }
  // DOM boundaries before a text node and offset zero inside it are the same line start.
  while (last > first) {
    const prefix = document.createRange()
    prefix.setStart(lines[last].start.node, lines[last].start.offset)
    prefix.setEnd(range.endContainer, range.endOffset)
    if (prefix.toString() || prefix.cloneContents().querySelector('br, img, [contenteditable="false"]')) break
    last--
  }
  const backward = selection.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset
  // Insert in reverse document order so saved offsets remain valid; never replace selected content.
  for (let i = last; i >= first; i--) {
    const point = lines[i].insert
    if (point.node.nodeType === Node.TEXT_NODE) (point.node as Text).insertData(point.offset, '    ')
    else {
      const insertion = document.createRange()
      insertion.setStart(point.node, point.offset)
      insertion.collapse(true)
      insertion.insertNode(document.createTextNode('    '))
    }
  }
  selection.setBaseAndExtent(
    backward ? range.endContainer : range.startContainer, backward ? range.endOffset : range.startOffset,
    backward ? range.startContainer : range.endContainer, backward ? range.startOffset : range.endOffset,
  )
  return true
}

function handleNoteKeydown(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
    event.preventDefault()
    undoNoteEdit()
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    void saveLocalNote()
    return
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && noteEditor.selectedImageId) {
    event.preventDefault()
    deleteSelectedNoteImage()
    return
  }
  if (event.key === 'Tab' && !event.isComposing) {
    event.preventDefault()
    const surface = noteSurfaceRef.value
    if (!surface) return
    pushNoteUndoSnapshot()
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed) {
      if (!indentSelectedNoteLines(surface, selection)) return
    } else document.execCommand('insertText', false, '    ')
    markNoteDirty()
    scheduleNoteStructureRefresh()
  }
}

async function insertNoteImage() {
  const imagePath = await window.api.files.pickImage()
  if (!imagePath) return
  const dataUrl = await window.api.files.readFullImage(imagePath)
  if (dataUrl) await addImageToNote(dataUrl)
}

function handleNotePaste(event: ClipboardEvent) {
  const item = Array.from(event.clipboardData?.items ?? []).find(i => i.type.startsWith('image/'))
  if (!item) return
  const file = item.getAsFile()
  if (!file) return
  event.preventDefault()
  const reader = new FileReader()
  reader.onload = () => {
    if (typeof reader.result === 'string') void addImageToNote(reader.result)
  }
  reader.readAsDataURL(file)
}

function handleNoteDrop(event: DragEvent) {
  if (noteDragImageId) {
    const surface = noteSurfaceRef.value
    const image = surface?.querySelector<HTMLElement>(`.note-flow-image[data-note-image-id="${noteDragImageId}"]`)
    if (surface && image) {
      const range = getNoteDropRange(event.clientX, event.clientY)
      pushNoteUndoSnapshot()
      if (range && surface.contains(range.startContainer)) {
        range.insertNode(image)
        range.collapse(false)
        const selection = window.getSelection()
        selection?.removeAllRanges()
        selection?.addRange(range)
      } else {
        surface.appendChild(image)
      }
      selectNoteImage(image)
      markNoteDirty()
    }
    noteDragImageId = ''
    return
  }
  const file = Array.from(event.dataTransfer?.files ?? []).find(f => f.type.startsWith('image/'))
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => {
    if (typeof reader.result === 'string') void addImageToNote(reader.result)
  }
  reader.readAsDataURL(file)
}

function getNoteDropRange(x: number, y: number): Range | null {
  const legacy = document.caretRangeFromPoint?.(x, y)
  if (legacy) return legacy
  const position = (document as any).caretPositionFromPoint?.(x, y)
  if (!position) return null
  const range = document.createRange()
  range.setStart(position.offsetNode, position.offset)
  range.collapse(true)
  return range
}

function handleNoteSurfaceClick(event: MouseEvent) {
  const image = (event.target as HTMLElement).closest<HTMLElement>('.note-flow-image')
  selectNoteImage(image)
  syncNoteCursorContext()
}

function handleNoteSurfaceDoubleClick(event: MouseEvent) {
  const image = (event.target as HTMLElement).closest<HTMLElement>('.note-flow-image')
  if (!image) return
  event.preventDefault()
  event.stopPropagation()
  noteEditor.previewImage = image.dataset.src || image.querySelector('img')?.getAttribute('src') || ''
}

function handleNoteDragStart(event: DragEvent) {
  const image = (event.target as HTMLElement).closest<HTMLElement>('.note-flow-image')
  if (!image) return
  noteDragImageId = image.dataset.noteImageId || ''
  event.dataTransfer?.setData('text/plain', noteDragImageId)
  event.dataTransfer?.setDragImage(image, Math.min(40, image.offsetWidth / 2), 20)
}

function handleNoteSurfaceMouseDown(event: MouseEvent) {
  const handle = (event.target as HTMLElement).closest<HTMLElement>('[data-resize-handle]')
  if (!handle) return
  const image = handle.closest<HTMLElement>('.note-flow-image')
  const surface = noteSurfaceRef.value
  if (!image || !surface) return
  event.preventDefault()
  selectNoteImage(image)
  pushNoteUndoSnapshot()
  noteResizeState = {
    id: image.dataset.noteImageId || '',
    startX: event.clientX,
    startWidth: Number(image.dataset.width || parseFloat(image.style.width) || 42),
    corner: (handle.dataset.resizeHandle as 'nw' | 'ne' | 'sw' | 'se') || 'se',
  }
  window.addEventListener('mousemove', onNoteImageResizeMove)
  window.addEventListener('mouseup', stopNoteImageResize, { once: true })
}

function onNoteImageResizeMove(event: MouseEvent) {
  if (!noteResizeState) return
  const el = selectedImageEl()
  const surface = noteSurfaceRef.value
  if (!el || !surface) return
  const direction = noteResizeState.corner.endsWith('w') ? -1 : 1
  const deltaPercent = ((event.clientX - noteResizeState.startX) / Math.max(1, surface.clientWidth)) * 100 * direction
  const width = Math.min(90, Math.max(18, noteResizeState.startWidth + deltaPercent))
  el.dataset.width = String(Math.round(width))
  el.style.width = `${width}%`
  markNoteDirty()
}

function stopNoteImageResize() {
  noteResizeState = null
  window.removeEventListener('mousemove', onNoteImageResizeMove)
}

async function openLocalNote(resource: Resource, touchUsage = true) {
  let current = resource
  if (touchUsage) {
    const touched = await window.api.documents.touch(resource.id, store.searchQuery.trim() || undefined)
    if (touched) {
      current = touched
      store.addOrUpdate(touched)
    }
  }
  noteEditor.show = true
  noteEditor.resource = current
  noteEditor.title = current.title
  noteEditor.saving = false
  const result = await window.api.documents.readNote(current.id)
  if (result.resource) {
    current = result.resource
    store.addOrUpdate(result.resource)
    noteEditor.resource = result.resource
  }
  noteEditor.blocks = normalizeNoteBlocks(result.note.blocks as NoteBlock[])
  noteEditor.createdAt = result.note.createdAt
  noteEditor.selectedImageId = ''
  noteEditor.dirty = false
  resetNoteUndoHistory()
  resetNoteNavState()
  await nextTick()
  if (noteSurfaceRef.value) noteSurfaceRef.value.innerHTML = renderNoteBlocks(noteEditor.blocks)
  refreshNoteStructure(false)
  try {
    const savedPref = localStorage.getItem(NOTE_OUTLINE_PREF_KEY)
    noteOutlineOpen.value = savedPref === '1' ? true : savedPref === '0' ? false : noteOutlineItems.value.length > 0
  } catch {
    noteOutlineOpen.value = noteOutlineItems.value.length > 0
  }
  noteSurfaceRef.value?.focus()
}

async function closeNoteEditor() {
  if (noteEditor.dirty && !await showConfirm({
    title: t('library.confirmTitle'),
    message: t('library.documents.discardConfirm'),
    confirmText: t('library.confirmBtn'),
    cancelText: t('library.cancelBtn'),
    danger: true,
  })) return
  noteEditor.show = false
  noteEditor.resource = null
  noteEditor.blocks = []
  noteEditor.previewImage = ''
  noteEditor.selectedImageId = ''
  noteEditor.dirty = false
  resetNoteUndoHistory()
  resetNoteNavState()
}

async function saveLocalNote() {
  if (!noteEditor.resource || noteEditor.saving) return
  noteEditor.saving = true
  try {
    const updated = await window.api.documents.writeNote(noteEditor.resource.id, serializeNote())
    if (updated) {
      store.addOrUpdate(updated)
      noteEditor.resource = updated
    }
    noteEditor.dirty = false
  } finally {
    noteEditor.saving = false
  }
}

async function saveAndCloseLocalNote() {
  await saveLocalNote()
  if (!noteEditor.saving && !noteEditor.dirty) {
    noteEditor.show = false
    noteEditor.resource = null
    noteEditor.blocks = []
    noteEditor.previewImage = ''
    noteEditor.selectedImageId = ''
    resetNoteUndoHistory()
    resetNoteNavState()
  }
}

async function openResource(resource: Resource) {
  if (isManagedLocalNote(resource)) {
    await openLocalNote(resource)
    return
  }
  const updated = await window.api.files.openPath(resource.file_path, resource.meta, resource.id, store.searchQuery.trim() || undefined)
  if (updated) store.addOrUpdate(updated)
}

async function openResourcesSequentially(resources: Resource[]) {
  for (const resource of resources) {
    await openResource(resource)
    await new Promise(resolve => setTimeout(resolve, 250))
  }
}

function removeResource(resource: Resource) {
  store.remove(resource.id)
}

async function ignoreResource(resource: Resource) {
  const snapshot: Resource = JSON.parse(JSON.stringify(resource))
  await store.ignore(resource.file_path, resource.id)
  ignoredPaths.value = [resource.file_path, ...ignoredPaths.value]
  // Show undo toast
  if (toastTimer !== null) { clearTimeout(toastTimer); toastTimer = null }
  toastKey.value++
  toastResource.value = snapshot
  toastTimer = setTimeout(() => {
    toastResource.value = null
    toastTimer = null
  }, 5000)
}

function dismissToast() {
  if (toastTimer !== null) { clearTimeout(toastTimer); toastTimer = null }
  toastResource.value = null
}

async function undoIgnore() {
  if (!toastResource.value) return
  const res = toastResource.value
  if (toastTimer !== null) { clearTimeout(toastTimer); toastTimer = null }
  toastResource.value = null
  const restored = await window.api.resources.restore(res)
  if (!restored) return
  await window.api.ignoredPaths.remove(res.file_path)
  ignoredPaths.value = ignoredPaths.value.filter(p => p.toLowerCase() !== res.file_path.toLowerCase())
  store.addOrUpdate(restored)
}

async function deleteIgnored(filePath: string) {
  await window.api.ignoredPaths.remove(filePath)
  ignoredPaths.value = ignoredPaths.value.filter(p => p !== filePath)
}
</script>

<style scoped>
.library {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.toolbar-wrap {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  background: var(--bg);
  flex-shrink: 0;
}

/* 托盘呼出提示 */
.tray-hint-bar {
  flex-shrink: 0;
  padding: 7px 16px;
  font-size: 12px;
  color: var(--text-3);
  text-align: center;
  background: color-mix(in srgb, var(--accent) 6%, transparent);
  border-bottom: 1px solid color-mix(in srgb, var(--accent) 12%, transparent);
  cursor: pointer;
  animation: tray-hint-pulse 2s ease-in-out 3;
}
.tray-hint-bar kbd {
  display: inline-block;
  padding: 1px 5px;
  font-size: 11px;
  font-family: inherit;
  background: color-mix(in srgb, var(--accent) 15%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 25%, transparent);
  border-radius: 4px;
  color: var(--accent-2);
}
.icon-warmup-bar {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 160px auto;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
  padding: 8px 16px;
  font-size: 12px;
  color: var(--text-2);
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  border-bottom: 1px solid color-mix(in srgb, var(--accent) 12%, transparent);
}
.icon-warmup-text {
  min-width: 0;
  display: flex;
  gap: 10px;
  align-items: baseline;
}
.icon-warmup-text strong {
  color: var(--text-1);
  white-space: nowrap;
}
.icon-warmup-text span {
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.icon-warmup-progress {
  height: 5px;
  overflow: hidden;
  border-radius: 999px;
  background: color-mix(in srgb, var(--accent) 14%, transparent);
}
.icon-warmup-progress span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  transition: width 0.2s ease;
}
.icon-warmup-count {
  min-width: 48px;
  text-align: right;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
@media (max-width: 720px) {
  .icon-warmup-bar { grid-template-columns: 1fr; gap: 6px; }
  .icon-warmup-text { flex-direction: column; gap: 2px; }
  .icon-warmup-count { text-align: left; }
}
@keyframes tray-hint-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}
.tray-hint-enter-active { transition: all 0.3s ease; }
.tray-hint-leave-active { transition: all 0.3s ease; }
.tray-hint-enter-from { opacity: 0; max-height: 0; padding: 0 16px; }
.tray-hint-enter-to { opacity: 1; max-height: 40px; }
.tray-hint-leave-from { opacity: 1; max-height: 40px; }
.tray-hint-leave-to { opacity: 0; max-height: 0; padding: 0 16px; }

.toolbar-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.search-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
}

.search-icon {
  position: absolute;
  left: 10px;
  top: 50%;
  transform: translateY(-50%);
  width: 14px;
  height: 14px;
  color: var(--text-3);
  display: flex;
  pointer-events: none;
}

.search-icon :deep(svg) { width: 14px; height: 14px; }

.search {
  width: 100%;
  padding: 6px 12px 6px 32px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text);
  font-size: 14px;
  font-family: inherit;
  outline: none;
  transition: border-color 0.15s;
}

.search::placeholder { color: var(--text-3); }
.search:focus { border-color: var(--accent); }
.search::-webkit-search-cancel-button { display: none; }

.search-clear {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-left: none;
  border-right: none;
  color: var(--text-3);
  cursor: pointer;
  transition: color 0.15s;
}
.search-clear:hover { color: var(--text); }
.search:placeholder-shown + .search-clear { visibility: hidden; pointer-events: none; }

.search-wrap.combined {
  position: relative;
  display: flex;
  align-items: stretch;
  min-width: 140px;
}

.search-tag-suggestions {
  position: absolute;
  z-index: 220;
  top: calc(100% + 5px);
  left: 0;
  right: 0;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.24);
}
.search-tag-suggestion-list {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
  padding: 0 6px 6px;
}
.search-tag-suggestion {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 5px;
  padding: 6px 7px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-2);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.search-tag-suggestion:hover { background: var(--surface-2); color: var(--text); }
.search-tag-suggestion-icon { display: flex; color: var(--accent-2); }
.search-tag-suggestion-icon { flex-shrink: 0; }
.search-tag-suggestion-icon :deep(svg) { width: 14px; height: 14px; }
.search-tag-suggestion-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.search-tag-suggestion-count { flex-shrink: 0; color: var(--text-3); font-size: 11px; font-variant-numeric: tabular-nums; }

.search.combine-left {
  flex: 1; /* 让输入框占用剩余空间 */
  min-width: 0; /* 允许输入框在空间不足时压缩 */
  border-top-right-radius: 0;
  border-bottom-right-radius: 0;
}
.search.combine-left:not(:focus) {
  border-right-color: transparent;
}

/* AI indexing progress bar */
.ai-index-bar {
  position: relative;
  height: 22px;
  background: var(--surface-2);
  border-radius: 4px;
  margin: 0 16px 6px;
  overflow: hidden;
}
.ai-index-fill {
  position: absolute;
  left: 0; top: 0; bottom: 0;
  background: linear-gradient(90deg, color-mix(in srgb, var(--accent) 40%, transparent), var(--accent));
  border-radius: 4px;
  transition: width 0.3s ease;
}
.ai-index-label {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  font-size: 11px;
  color: var(--text-2);
  font-weight: 500;
  flex: 1;
}
.ai-index-pause {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  background: none;
  border: none;
  color: var(--text-3);
  cursor: pointer;
  flex-shrink: 0;
  border-radius: 4px;
  transition: color 0.15s, background 0.15s;
}
.ai-index-pause:hover { color: var(--text-1); background: rgba(255,255,255,0.08); }

/* AI right-click context menu */
.ai-context-menu {
  position: absolute;
  top: 100%;
  right: 0;
  margin-top: 4px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 4px;
  z-index: 100;
  min-width: 140px;
  box-shadow: 0 4px 16px rgba(0,0,0,0.3);
}
.ai-context-item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 7px 10px;
  background: none;
  border: none;
  border-radius: 6px;
  color: var(--text-2);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s;
}
.ai-context-item:hover {
  background: var(--surface-2);
  color: var(--text-1);
}

/* ── AI 设置面板 ── */
.ai-panel-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.6);
  z-index: 199;
}
.ai-settings-panel {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  width: 300px;
  /* Solid bg: black base + theme color on top → kills glass-mode transparency */
  background: #000;
  background: linear-gradient(var(--bg), var(--bg)), #000;
  background-blend-mode: normal;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px;
  z-index: 200;
  box-shadow: 0 12px 48px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 255, 255, 0.04);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ai-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.ai-panel-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-1);
}
.ai-panel-close {
  background: none; border: none; color: var(--text-3); cursor: pointer;
  padding: 4px; border-radius: 4px; display: flex;
  transition: color 0.15s, background 0.15s;
}
.ai-panel-close:hover { color: var(--text-1); background: var(--surface-2); }
.ai-panel-section { display: flex; flex-direction: column; gap: 6px; }
.ai-panel-label { font-size: 11px; color: var(--text-3); font-weight: 500; text-transform: uppercase; letter-spacing: 0.5px; }

/* Engine options */
.ai-engine-options { display: flex; flex-direction: column; gap: 4px; }
.ai-engine-opt {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 10px; border-radius: 8px;
  border: 1px solid var(--border); cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}
.ai-engine-opt input { display: none; }
.ai-engine-opt:hover { background: var(--surface-2); }
.ai-engine-opt.active { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 8%, transparent); }
.ai-engine-opt.disabled { opacity: 0.45; cursor: not-allowed; }
.ai-engine-info { flex: 1; display: flex; flex-direction: column; }
.ai-engine-name { font-size: 12px; font-weight: 500; color: var(--text-1); }
.ai-engine-desc { font-size: 10px; color: var(--text-3); }
.ai-engine-badge {
  font-size: 10px; padding: 2px 6px; border-radius: 4px;
  background: var(--surface-2); color: var(--text-3); white-space: nowrap;
}
.ai-badge-on { background: color-mix(in srgb, var(--accent) 20%, transparent); color: var(--accent); }
.ai-badge-loading { background: color-mix(in srgb, var(--accent) 15%, transparent); color: var(--accent); }
.ai-badge-pro {
  background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 25%, transparent), color-mix(in srgb, var(--accent-2, var(--accent)) 25%, transparent));
  color: var(--accent);
  font-weight: 600;
}

/* Trigger / count options */
.ai-trigger-options { display: flex; gap: 4px; }
.ai-trigger-opt {
  flex: 1; display: flex; align-items: center; justify-content: center;
  padding: 5px 0; border-radius: 6px;
  border: 1px solid var(--border); cursor: pointer;
  font-size: 11px; color: var(--text-2);
  transition: border-color 0.15s, background 0.15s;
}
.ai-trigger-opt input { display: none; }
.ai-trigger-opt:hover { background: var(--surface-2); }
.ai-trigger-opt.active { border-color: var(--accent); color: var(--accent); background: color-mix(in srgb, var(--accent) 8%, transparent); }

.ai-max-row {
  display: flex;
  gap: 4px;
  align-items: center;
}
.ai-max-input {
  width: 52px;
  padding: 5px 6px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--text-1);
  font-size: 12px;
  font-family: inherit;
  outline: none;
  text-align: center;
  transition: border-color 0.15s;
  -moz-appearance: textfield;
}
.ai-max-input:focus { border-color: var(--accent); }
.ai-max-input::-webkit-inner-spin-button { display: none; }
.ai-max-preset {
  padding: 5px 8px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: none;
  color: var(--text-3);
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
  transition: border-color 0.15s, color 0.15s, background 0.15s;
}
.ai-max-preset:hover { background: var(--surface-2); color: var(--text-1); }
.ai-max-preset.active { border-color: var(--accent); color: var(--accent); background: color-mix(in srgb, var(--accent) 8%, transparent); }

/* Action buttons */
.ai-panel-actions { display: flex; gap: 8px; }
.ai-panel-btn {
  flex: 1; display: flex; align-items: center; justify-content: center; gap: 4px;
  padding: 7px 0; border-radius: 8px; border: 1px solid var(--border);
  font-size: 12px; font-family: inherit; cursor: pointer;
  color: var(--text-2); background: var(--surface-2);
  transition: background 0.15s, color 0.15s;
}
.ai-panel-btn:hover { background: var(--surface-3, #252540); }
.ai-panel-btn-icon {
  display: flex; align-items: center; justify-content: center;
  width: 32px; height: 32px; flex-shrink: 0;
  border-radius: 8px; border: 1px solid var(--border);
  background: var(--surface-2); color: var(--text-3); cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.ai-panel-btn-icon:hover { background: var(--surface-3, #252540); color: var(--text-1); }
.ai-panel-btn.primary { background: var(--accent); color: #fff; border: none; }
.ai-panel-btn.primary:hover { opacity: 0.85; }
.ai-panel-btn.danger { color: #f87171; border-color: rgba(239,68,68,0.3); }
.ai-panel-btn.danger:hover { background: rgba(239,68,68,0.1); }

.ai-btn.combine-right {
  flex-shrink: 0; /* 确保右侧按钮不会被意外挤压变形 */
  border-top-left-radius: 0;
  border-bottom-left-radius: 0;
  margin-left: 0;
}

.result-count {
  font-size: 13px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

.toolbar-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
}

@media (max-width: 900px) {
  .btn-text {
    display: none;
  }
  .add-btn, .ai-btn, .scan-sys-toolbar-btn, .ignored-toggle {
    padding-left: 8px;
    padding-right: 8px;
  }
}

.btn-icon { width: 13px; height: 13px; display: flex; flex-shrink: 0; align-items: center; justify-content: center; line-height: 1; }
.btn-icon :deep(svg) { display: block; width: 13px; height: 13px; }

.add-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 12px;
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  border: 1px solid var(--accent);
  border-radius: 6px;
  color: var(--accent-2);
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.15s;
  white-space: nowrap;
}

.add-btn:hover { background: color-mix(in srgb, var(--accent) 20%, transparent); }

.ai-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 12px;
  background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 20%, transparent), color-mix(in srgb, var(--accent-2) 20%, transparent));
  border: 1px solid color-mix(in srgb, var(--accent-2) 65%, transparent);
  border-radius: 6px;
  color: var(--accent-2);
  font-size: 13px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.15s;
  white-space: nowrap;
}
.ai-btn:hover { background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 30%, transparent), color-mix(in srgb, var(--accent-2) 30%, transparent)); }
.ai-btn--ready { background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 25%, transparent), color-mix(in srgb, var(--accent-2) 20%, transparent)) !important; color: var(--accent) !important; }
.ai-btn--loading { opacity: 0.7; cursor: default; }
.ai-btn--dimmed { opacity: 0.35; }

/* Shimmer sweep + breathing pulse glow */
.ai-btn--shimmer {
  position: relative;
  overflow: hidden;
  animation: ai-pulse 2.5s ease-in-out infinite;
}
.ai-btn--shimmer::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(
    105deg,
    transparent 35%,
    color-mix(in srgb, var(--accent) 25%, transparent) 45%,
    color-mix(in srgb, var(--accent) 40%, transparent) 50%,
    color-mix(in srgb, var(--accent) 25%, transparent) 55%,
    transparent 65%
  );
  animation: ai-shimmer 3s ease-in-out infinite;
  pointer-events: none;
}
@keyframes ai-shimmer {
  0%, 70%, 100% { transform: translateX(-120%); }
  85% { transform: translateX(120%); }
}
@keyframes ai-pulse {
  0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent) 0%, transparent); }
  50% { box-shadow: 0 0 12px 3px color-mix(in srgb, var(--accent) 30%, transparent); }
}

/* AI 语义搜索结果区域 */
.ai-results-section {
  padding: 16px 16px 8px;
  border-bottom: 1px solid rgba(255,255,255,0.06);
  margin-bottom: 8px;
}
.ai-results-header {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 600;
  color: var(--accent);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  margin-bottom: 12px;
  opacity: 0.85;
}
.ai-results-count {
  background: color-mix(in srgb, var(--accent) 15%, transparent);
  border-radius: 8px;
  padding: 1px 7px;
  font-size: 10px;
  font-weight: 500;
}

.scan-sys-toolbar-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 30px;
  padding: 5px 12px;
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-dim);
  font-size: 13px;
  line-height: 1;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
  white-space: nowrap;
}
.scan-sys-toolbar-btn:hover { background: color-mix(in srgb, var(--accent) 15%, transparent); color: var(--text); }
.scan-sys-toolbar-btn .btn-icon { width: 16px; height: 16px; }
.scan-sys-toolbar-btn .btn-icon :deep(svg) { display: block; width: 16px; height: 16px; }

.cleanup-wrap { position: relative; }
.cleanup-trigger { flex: 0 0 30px; width: 30px; padding: 5px; }
.cleanup-menu {
  position: absolute;
  z-index: 120;
  right: 0;
  top: calc(100% + 6px);
  width: 264px;
  padding: 5px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 7px;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.24);
}
.cleanup-menu-item {
  display: flex;
  flex-direction: column;
  width: 100%;
  padding: 8px 9px;
  background: transparent;
  border: 0;
  border-radius: 5px;
  color: var(--text-2);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.cleanup-menu-item span { font-size: 13px; font-weight: 600; }
.cleanup-menu-item small { margin-top: 2px; color: var(--text-3); font-size: 11px; line-height: 1.35; }
.cleanup-menu-item:hover:not(:disabled) { background: var(--surface-3); color: var(--text); }
.cleanup-menu-item--danger { color: var(--danger, #ef5350); }
.cleanup-menu-item:disabled { cursor: wait; opacity: 0.55; }
.cleanup-notice { padding: 7px 9px 3px; color: var(--text-3); font-size: 12px; }

/* 系统扫描弹窗 */
.scan-modal {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  min-width: 320px;
}
.scan-modal-icon {
  width: 56px; height: 56px;
  color: var(--text-3);
  opacity: 0.5;
  display: flex;
}
.scan-modal-icon :deep(svg) { width: 56px; height: 56px; }
.scan-modal-desc {
  font-size: 14px;
  color: var(--text-2);
  text-align: center;
  max-width: 320px;
  line-height: 1.5;
}
.scan-modal-btn {
  padding: 10px 28px;
  background: var(--accent);
  border: 1px solid var(--accent);
  border-radius: 8px;
  color: #fff;
  font-size: 14px;
  font-weight: 500;
  font-family: inherit;
  cursor: pointer;
  transition: opacity 0.15s;
}
.scan-modal-btn:hover { opacity: 0.85; }
.scan-modal-btn.secondary {
  background: var(--surface-3);
  border-color: var(--border);
  color: var(--text-2);
}
.scan-modal-btn.secondary:hover { background: var(--border); color: var(--text); }
.scan-modal-done {
  width: 48px; height: 48px;
  display: flex;
}
.scan-modal-done :deep(svg) { width: 48px; height: 48px; }
.scan-modal-actions {
  display: flex;
  gap: 10px;
  margin-top: 6px;
}
.scan-modal .spinner.lg { width: 40px; height: 40px; }

/* 扫盘宽弹窗 & tabs */
.scan-modal-wide {
  min-width: 480px;
  max-width: 560px;
  max-height: min(90vh, 780px);
  padding: 0;
  gap: 0;
  align-items: stretch;
  display: flex;
  flex-direction: column;
}
.scan-tabs {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  border-bottom: 1px solid var(--border);
  padding: 0 8px;
  gap: 2px;
  position: relative;
}
.scan-tab {
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  color: var(--text-2);
  font-family: inherit;
  font-size: 13px;
  padding: 12px 14px 10px;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s;
  margin-bottom: -1px;
}
.scan-tab:hover { color: var(--text); }
.scan-tab.active { color: var(--accent); border-bottom-color: var(--accent); font-weight: 500; }
.scan-modal-x {
  margin-left: auto;
  background: none;
  border: none;
  color: var(--text-3);
  cursor: pointer;
  padding: 6px;
  display: flex;
  align-items: center;
  border-radius: 6px;
  transition: color 0.15s, background 0.15s;
}
.scan-modal-x:hover { color: var(--text); background: rgba(255,255,255,0.06); }
.scan-tab-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding: 32px 40px;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.scan-disk-body { align-items: stretch; gap: 14px; }
.scan-modal-hint {
  font-size: 12px;
  color: var(--text-3);
  text-align: center;
  max-width: 320px;
  line-height: 1.5;
}
.hint-path-btn {
  display: inline;
  background: none;
  border: none;
  padding: 0;
  font-size: inherit;
  font-family: inherit;
  color: var(--accent-2);
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 2px;
  text-decoration-color: color-mix(in srgb, var(--accent-2) 40%, transparent);
  transition: color 0.15s, text-decoration-color 0.15s;
}
.hint-path-btn:hover {
  color: var(--text);
  text-decoration-color: var(--text-3);
}

/* 扫盘配置区 */
.disk-privacy-hint {
  font-size: 12.5px;
  color: var(--text-3);
  line-height: 1.6;
  background: rgba(99,102,241,0.06);
  border: 1px solid rgba(99,102,241,0.15);
  border-radius: 8px;
  padding: 10px 14px;
  margin-bottom: 2px;
}
.disk-section { display: flex; flex-direction: column; gap: 8px; }
.disk-section-label { font-size: 11px; color: var(--text-3); font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; }
.disk-folder-list { display: flex; flex-direction: column; gap: 4px; }
.disk-folder-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}
.disk-folder-row input[type=checkbox] { accent-color: var(--accent); cursor: pointer; flex-shrink: 0; }
.disk-folder-row.checked { border-color: rgba(99,102,241,0.3); background: rgba(99,102,241,0.07); }
.disk-folder-name { font-size: 13px; color: var(--text); font-weight: 500; flex-shrink: 0; }
.disk-folder-path { font-size: 11px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }
.disk-folder-remove {
  flex-shrink: 0;
  background: none;
  border: none;
  color: var(--text-3);
  cursor: pointer;
  padding: 2px;
  display: flex;
  align-items: center;
  border-radius: 4px;
  transition: color 0.15s, background 0.15s;
}
.disk-folder-remove:hover { color: #ef4444; background: rgba(239,68,68,0.1); }
.disk-add-folder-btn {
  background: none;
  border: 1px dashed var(--border);
  border-radius: 8px;
  color: var(--accent);
  font-family: inherit;
  font-size: 13px;
  padding: 7px 10px;
  cursor: pointer;
  text-align: left;
  transition: border-color 0.15s, background 0.15s;
}
.disk-add-folder-btn:hover { border-color: var(--accent); background: rgba(99,102,241,0.06); }
.disk-folder-divider { height: 1px; background: var(--border); margin: 4px 0; opacity: 0.5; }
.disk-drive-select {
  background: var(--surface-3);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text);
  font-family: inherit;
  font-size: 12px;
  padding: 2px 8px;
  cursor: pointer;
  margin-left: 4px;
  flex-shrink: 0;
}
.disk-type-group { display: flex; flex-wrap: wrap; gap: 8px; }
.disk-type-check {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--text-2);
  cursor: pointer;
  padding: 5px 12px;
  border-radius: 16px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  transition: border-color 0.15s, color 0.15s, background 0.15s;
}
.disk-type-check:has(input:checked) { border-color: var(--accent); color: var(--accent); background: rgba(99,102,241,0.1); }
.disk-type-check input[type=checkbox] { display: none; }
.disk-start-btn { width: 100%; margin-top: 4px; }

/* 扫描动画 */
.disk-scan-anim { width: 100%; display: flex; flex-direction: column; align-items: center; gap: 12px; }
.disk-scan-bar {
  width: 100%;
  height: 4px;
  background: var(--surface-3);
  border-radius: 2px;
  overflow: hidden;
}
.disk-scan-bar-fill {
  height: 100%;
  width: 40%;
  background: linear-gradient(90deg, transparent, var(--accent), transparent);
  border-radius: 2px;
  animation: scan-bar-slide 1.4s ease-in-out infinite;
}
@keyframes scan-bar-slide {
  0%   { transform: translateX(-150%); }
  100% { transform: translateX(350%); }
}
.disk-scan-count { font-size: 14px; color: var(--text-2); }
.disk-scan-files {
  width: 100%;
  height: 96px;
  overflow: hidden;
  position: relative;
  border-radius: 6px;
  background: rgba(0,0,0,0.2);
  padding: 6px 12px;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
}
.disk-scan-file-list { display: flex; flex-direction: column; gap: 3px; }
.disk-scan-file {
  font-size: 11px;
  color: var(--text-3);
  font-family: monospace;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.file-flash-enter-active { transition: opacity 0.3s, transform 0.3s; }
.file-flash-enter-from  { opacity: 0; transform: translateY(-8px); }
.file-flash-leave-active { transition: opacity 0.2s; position: absolute; }
.file-flash-leave-to    { opacity: 0; }
.disk-privacy-badge {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: #4ade80;
  background: rgba(74,222,128,0.08);
  border: 1px solid rgba(74,222,128,0.2);
  border-radius: 16px;
  padding: 4px 12px;
}

/* 结果 */
.disk-error-box {
  width: 100%;
  background: rgba(239,68,68,0.1);
  border: 1px solid rgba(239,68,68,0.3);
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 12px;
  color: #fca5a5;
  word-break: break-all;
}
.disk-filter-banner, .disk-import-progress { background: rgba(99,102,241,.08); border: 1px solid rgba(99,102,241,.2); border-radius: 8px; padding: 8px 12px; display: flex; flex-direction: column; gap: 6px; }
.disk-import-progress-inner { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #a5b4fc; }
.disk-filter-banner-inner { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #a5b4fc; }
.disk-filter-spin { animation: disk-spin 1.2s linear infinite; flex-shrink: 0; }
@keyframes disk-spin { to { transform: rotate(360deg); } }
.disk-filter-bar { height: 2px; border-radius: 1px; background: rgba(99,102,241,.15); overflow: hidden; }
.disk-filter-bar-fill { height: 100%; background: #6366f1; border-radius: 1px; transition: width .2s; }
.disk-result-stats { display: flex; gap: 12px; align-items: center; }
.disk-stat-new { font-size: 14px; color: var(--text); font-weight: 500; }
.disk-stat-known { font-size: 12px; color: var(--text-3); }
.disk-result-breakdown { display: flex; flex-wrap: wrap; gap: 6px; }
.disk-result-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 4px 10px;
  cursor: pointer;
  transition: color .15s, background .15s, border-color .15s;
  user-select: none;
}
.disk-result-chip:hover {
  color: var(--text);
  border-color: rgba(99,102,241,.5);
  background: rgba(99,102,241,.08);
}
.disk-result-chip.partial {
  color: #a5b4fc;
  border-color: rgba(99,102,241,.4);
  background: rgba(99,102,241,.1);
}
.disk-result-chip.active {
  color: #fff;
  background: #6366f1;
  border-color: #6366f1;
}
.disk-result-chip.active:hover {
  background: #4f46e5;
  border-color: #4f46e5;
}

/* 文件预览列表 */
.disk-preview-panel {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 10px;
  overflow: hidden;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.disk-preview-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  background: var(--surface-2);
  border-bottom: 1px solid var(--border);
}
.disk-preview-checkall {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-2);
  cursor: pointer;
  user-select: none;
}
.disk-preview-checkall input { accent-color: var(--accent); cursor: pointer; }
.disk-preview-hint { display: flex; align-items: center; gap: 4px; font-size: 11px; color: var(--text-3); margin-left: auto; }
.disk-preview-count { font-size: 12px; color: var(--text-3); }
.disk-preview-list {
  overflow-y: auto;
  max-height: 220px;
  display: flex;
  flex-direction: column;
}
.disk-preview-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  cursor: pointer;
  border-bottom: 1px solid rgba(255,255,255,0.04);
  transition: background 0.1s;
  user-select: none;
  -webkit-user-select: none;
}
.disk-preview-item:last-child { border-bottom: none; }
.disk-preview-item:hover { background: rgba(255,255,255,0.04); }
.disk-preview-item.selected { background: color-mix(in srgb, var(--accent) 8%, transparent); }
.disk-preview-checkbox {
  width: 14px; height: 14px;
  border-radius: 3px;
  border: 1.5px solid var(--border);
  flex-shrink: 0;
  display: flex; align-items: center; justify-content: center;
  transition: background 0.1s, border-color 0.1s;
  color: #fff;
}
.disk-preview-item.selected .disk-preview-checkbox {
  background: var(--accent);
  border-color: var(--accent);
}
.disk-preview-type-dot {
  width: 7px; height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--text-3);
}
.disk-preview-type-dot[data-type=app]      { background: #818cf8; }
.disk-preview-type-dot[data-type=image]    { background: #34d399; }
.disk-preview-type-dot[data-type=video]    { background: #f472b6; }
.disk-preview-type-dot[data-type=music]    { background: #fb923c; }
.disk-preview-type-dot[data-type=document] { background: #60a5fa; }
.disk-preview-name { font-size: 12px; color: var(--text); flex-shrink: 0; max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.disk-preview-path { font-size: 11px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }

/* 按路径移除 */
.disk-remove-prefix-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}
.disk-remove-toggle {
  display: flex;
  align-items: center;
  gap: 5px;
  background: none;
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-3);
  font-family: inherit;
  font-size: 12px;
  padding: 4px 10px;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.15s, border-color 0.15s;
}
.disk-remove-toggle:hover { color: #ef4444; border-color: rgba(239,68,68,0.4); }
.disk-remove-input {
  flex: 1;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text);
  font-family: monospace;
  font-size: 12px;
  padding: 4px 10px;
}
.disk-remove-input:focus { outline: none; border-color: var(--accent); }

/* 大批量警告弹窗 */
.disk-warn-modal {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 32px 36px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  max-width: 380px;
  text-align: center;
}
.disk-warn-title { font-size: 15px; font-weight: 600; color: var(--text); }
.disk-warn-desc { font-size: 13px; color: var(--text-2); line-height: 1.6; }

/* 右键菜单 */
.disk-ctx-menu {
  position: fixed;
  z-index: 99999;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 4px;
  box-shadow: 0 8px 24px rgba(0,0,0,0.5);
  min-width: 160px;
}
.disk-ctx-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  background: none;
  border: none;
  color: var(--text-2);
  font-family: inherit;
  font-size: 13px;
  padding: 7px 10px;
  border-radius: 5px;
  cursor: pointer;
  text-align: left;
  transition: background 0.1s, color 0.1s;
}
.disk-ctx-item:hover { background: rgba(255,255,255,0.07); color: var(--text); }
.disk-ctx-item.danger:hover { color: #ef4444; background: rgba(239,68,68,0.08); }
.disk-ctx-separator { height: 1px; background: var(--border); margin: 3px 6px; }
.scan-modal-btn.small { padding: 5px 12px; font-size: 12px; }
.scan-modal-btn:disabled { opacity: 0.4; cursor: not-allowed; }

/* 更新弹窗 */
/* 右下角后台下载悬浮条 */
.update-float {
  position: fixed;
  bottom: 24px;
  right: 24px;
  z-index: 9999;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px 16px;
  min-width: 240px;
  max-width: 300px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  box-shadow: 0 4px 20px rgba(0,0,0,0.4);
}
.update-float-info {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  color: var(--text);
  gap: 10px;
}
.update-float-pct {
  color: var(--text-3);
  font-size: 12px;
  flex-shrink: 0;
}
.update-float-btn {
  padding: 4px 12px;
  background: var(--accent);
  border: none;
  border-radius: 6px;
  color: #fff;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  font-family: inherit;
  flex-shrink: 0;
}
.update-float-btn:hover { opacity: 0.85; }
.update-float-enter-active, .update-float-leave-active { transition: all 0.25s ease; }
.update-float-enter-from, .update-float-leave-to { opacity: 0; transform: translateY(10px); }

.update-modal {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 36px 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  min-width: 340px;
}
.update-modal-icon {
  width: 48px; height: 48px;
  color: var(--accent);
  display: flex;
}
.update-modal-icon :deep(svg) { width: 48px; height: 48px; }
.update-modal-icon.done { color: #4ade80; }
.update-modal-icon.done :deep(svg) { width: 48px; height: 48px; }
.update-modal-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--text);
}
.update-modal-size {
  font-size: 13px;
  color: var(--text-3);
}
.update-modal-actions {
  display: flex;
  gap: 10px;
  margin-top: 8px;
}
.update-modal-btn {
  padding: 10px 28px;
  background: var(--accent);
  border: 1px solid var(--accent);
  border-radius: 8px;
  color: #fff;
  font-size: 14px;
  font-weight: 500;
  font-family: inherit;
  cursor: pointer;
  transition: opacity 0.15s;
}
.update-modal-btn:hover { opacity: 0.85; }
.update-modal-btn.secondary {
  background: var(--surface-3);
  border-color: var(--border);
  color: var(--text-2);
}
.update-modal-btn.secondary:hover { background: var(--border); color: var(--text); }
.update-progress-wrap {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 4px;
}
.update-progress-bar {
  flex: 1;
  height: 6px;
  background: var(--surface-3);
  border-radius: 3px;
  overflow: hidden;
}
.update-progress-fill {
  height: 100%;
  background: var(--accent);
  border-radius: 3px;
  transition: width 0.3s ease;
}
.update-progress-text {
  font-size: 13px;
  color: var(--text-2);
  min-width: 36px;
  text-align: right;
}
.update-modal .spinner.lg { width: 40px; height: 40px; }

.ai-coming-modal {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 36px 32px 28px;
  width: 380px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.ai-coming-icon { width: 48px; height: 48px; display: flex; }
.ai-coming-icon :deep(svg) { width: 48px; height: 48px; }
.ai-coming-title { font-size: 18px; font-weight: 600; color: var(--text-1); }
.ai-coming-desc { font-size: 13px; color: var(--text-3); line-height: 1.6; }
.ai-coming-badge {
  display: inline-block;
  padding: 3px 14px;
  background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 25%, transparent), color-mix(in srgb, var(--accent-2) 25%, transparent));
  border: 1px solid color-mix(in srgb, var(--accent-2) 70%, transparent);
  border-radius: 20px;
  font-size: 12px;
  color: var(--accent-2);
  font-weight: 600;
}
.ai-coming-close {
  margin-top: 8px;
  padding: 7px 28px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text-2);
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.15s;
}
.ai-coming-close:hover { background: var(--surface-3, #252540); }
.ai-check-row { display: inline-flex; align-items: center; gap: 2px; }
.ai-modal-cancel {
  margin-top: 8px; padding: 7px 28px;
  background: var(--surface-2); border: 1px solid var(--border);
  border-radius: 8px; color: var(--text-2);
  font-size: 13px; font-family: inherit; cursor: pointer; transition: background 0.15s;
}
.ai-modal-cancel:hover { background: var(--surface-3, #252540); }
.ai-modal-confirm {
  margin-top: 8px; padding: 7px 28px;
  background: var(--accent); border: 1px solid transparent;
  border-radius: 8px; color: #fff;
  font-size: 13px; font-family: inherit; cursor: pointer; font-weight: 500;
  transition: opacity 0.15s;
}
.ai-modal-confirm:hover { opacity: 0.85; }

.ignored-toggle {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-3);
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
  transition: border-color 0.15s, color 0.15s, background 0.15s;
  white-space: nowrap;
}

.ignored-toggle:hover { border-color: var(--text-3); color: var(--text-2); }
.ignored-toggle.active { border-color: var(--accent); color: var(--accent); background: rgba(99, 102, 241, 0.08); }
.ignored-toggle.privacy-mode-on { color: var(--accent); }

/* 隐私模式开关 */
.privacy-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px;
  border-bottom: 1px solid var(--border);
  gap: 12px;
  flex-shrink: 0;
}
.privacy-toggle-info { flex: 1; min-width: 0; }
.privacy-toggle-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  margin-bottom: 4px;
}
.privacy-toggle-desc { font-size: 11px; color: var(--text-3); line-height: 1.4; }
.privacy-switch {
  position: relative;
  width: 40px;
  height: 22px;
  background: var(--surface-3);
  border: 1px solid var(--border);
  border-radius: 11px;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.2s, border-color 0.2s;
  padding: 0;
}
.privacy-switch.on { background: var(--accent); border-color: var(--accent); }
.privacy-switch-knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  background: var(--text-3);
  border-radius: 50%;
  transition: left 0.2s, background 0.2s;
}
.privacy-switch.on .privacy-switch-knob { left: 20px; background: var(--bg); }

.privacy-files-header {
  padding: 10px 16px 6px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-3);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  flex-shrink: 0;
}

@keyframes spin { to { transform: rotate(360deg); } }

/* ── 内容区域 ── */
.content-area {
  flex: 1;
  display: flex;
  overflow: hidden;
}

.view-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-width: 0;
  position: relative;
  z-index: 0;
}

.drop-overlay {
  position: absolute;
  inset: 0;
  z-index: 100;
  background: color-mix(in srgb, var(--accent) 6%, transparent);
  border: 2px dashed var(--accent);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  pointer-events: none;
}

.drop-icon {
  width: 36px;
  height: 36px;
  color: var(--accent);
  display: flex;
}
.drop-icon :deep(svg) { width: 36px; height: 36px; }

.drop-text {
  color: var(--accent);
  font-size: 15px;
  font-weight: 500;
}

.empty-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
}

.empty-icon { width: 48px; height: 48px; display: flex; color: var(--text-3); opacity: 0.4; }
.empty-icon :deep(svg) { width: 48px; height: 48px; }
.empty-text { font-size: 15px; font-weight: 500; color: var(--text-2); }
.empty-hint { font-size: 13px; color: var(--text-3); max-width: 280px; text-align: center; line-height: 1.5; }

.spinner {
  width: 28px; height: 28px;
  border: 2px solid var(--border);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}

.grid-scroll {
  flex: 1;
  overflow-x: hidden;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  user-select: none;
}
.grid-scroll.has-ai-recommendations {
  padding-bottom: var(--ai-rec-height, 190px);
}
:global(.box-sel-rect) {
  position: fixed;
  pointer-events: none;
  border: 1px solid var(--accent, #6366F1);
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  border-radius: 3px;
  z-index: 9999;
}
.grid {
  padding: clamp(6px, calc(var(--card-min-width, 225px) * 0.06), 20px);
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(var(--card-min-width, 225px), 1fr));
  gap: clamp(3px, calc(var(--card-min-width, 225px) * 0.05), 16px);
  align-content: start;
}

.ai-recommendations {
  position: absolute;
  z-index: 12;
  left: 0;
  right: 0;
  bottom: 0;
  height: var(--ai-rec-height, 190px);
  padding: 9px 10px 10px;
  display: flex;
  align-items: stretch;
  gap: 9px;
  border-top: 2px solid color-mix(in srgb, var(--accent) 42%, var(--border));
  background: var(--surface);
  box-shadow: 0 -10px 28px color-mix(in srgb, #000 28%, transparent);
  overflow: hidden;
}
.ai-recommendations-header {
  flex: 0 0 34px;
  min-width: 34px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: 7px;
  padding: 5px 5px 3px 0;
  border-right: 1px solid var(--border);
  color: var(--text-2);
  font-size: 12px;
  font-weight: 600;
}
.ai-recommendations-title {
  writing-mode: vertical-rl;
  text-orientation: mixed;
  white-space: nowrap;
  line-height: 1.1;
  letter-spacing: 0;
}
.ai-recommendations-icon {
  display: flex;
  color: var(--accent-2);
}
.ai-recommendations-count {
  min-width: 18px;
  padding: 1px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  color: var(--accent-2);
  text-align: center;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.ai-recommendations-loading {
  display: flex;
  align-items: center;
  flex-direction: column;
  gap: 5px;
  color: var(--text-3);
  font-weight: 400;
  font-size: 0;
}
.ai-recommendations-spinner {
  width: 10px;
  height: 10px;
  border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--border));
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}
.ai-recommendations-track {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 1px 2px 10px;
  cursor: grab;
  touch-action: pan-y;
  overscroll-behavior-x: contain;
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--accent) 45%, var(--border)) transparent;
  scrollbar-gutter: stable;
}
.ai-recommendations-track:active {
  cursor: grabbing;
}
.ai-recommendations-track::-webkit-scrollbar {
  height: 6px;
}
.ai-recommendations-track::-webkit-scrollbar-track {
  background: color-mix(in srgb, var(--text) 5%, transparent);
  border-radius: 3px;
}
.ai-recommendations-track::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--accent) 45%, var(--border));
  border-radius: 3px;
}
.ai-recommendations-track::-webkit-scrollbar-thumb:hover {
  background: color-mix(in srgb, var(--accent) 70%, var(--border));
}
.ai-recommendation-item {
  flex: 0 0 var(--ai-rec-card-width, 104px);
  min-width: 0;
  user-select: none;
}
.ai-recommendation-item :deep(.card) {
  width: 100%;
}

.doc-create-card {
  min-height: clamp(78px, calc(var(--card-min-width, 225px) * 1.08), 260px);
  border: 1px dashed color-mix(in srgb, var(--accent) 45%, var(--border));
  border-radius: 8px;
  background: color-mix(in srgb, var(--accent) 6%, var(--surface));
  color: var(--text);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: clamp(3px, calc(var(--zoom, 0.75) * 8px), 8px);
  padding: clamp(6px, calc(var(--zoom, 0.75) * 14px), 14px);
  cursor: pointer;
  font-family: inherit;
  overflow: hidden;
  transition: border-color 0.15s ease, background 0.15s ease, transform 0.15s ease;
}
.doc-create-card:hover {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, var(--surface));
  transform: translateY(-1px);
}
.doc-create-plus {
  width: clamp(24px, calc(var(--zoom, 0.75) * 46px), 44px);
  height: clamp(24px, calc(var(--zoom, 0.75) * 46px), 44px);
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--accent-2);
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 34%, transparent);
  font-size: clamp(18px, calc(var(--zoom, 0.75) * 32px), 30px);
  line-height: 1;
  flex-shrink: 0;
}
.doc-create-title {
  font-size: clamp(11px, calc(var(--zoom, 0.75) * 16px), 14px);
  font-weight: 700;
  line-height: 1.2;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.doc-create-sub {
  max-width: min(150px, 100%);
  font-size: clamp(9px, calc(var(--zoom, 0.75) * 13px), 12px);
  color: var(--text-3);
  line-height: 1.35;
  text-align: center;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.doc-create-modal {
  width: min(560px, calc(100vw - 32px));
  padding: 18px;
  border-radius: 8px;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: 0 18px 60px rgba(0,0,0,0.35);
}
.doc-create-types {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin: 14px 0;
}
.doc-type-opt {
  min-height: 76px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-2);
  color: var(--text);
  display: grid;
  grid-template-columns: 28px 1fr;
  grid-template-rows: auto auto;
  column-gap: 9px;
  row-gap: 2px;
  align-items: center;
  padding: 10px;
  text-align: left;
  min-width: 0;
  cursor: pointer;
  font-family: inherit;
}
.doc-type-opt.active {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, var(--surface-2));
}
.doc-type-icon {
  grid-row: 1 / 3;
  width: 26px;
  height: 26px;
  color: var(--accent-2);
  display: flex;
}
.doc-type-icon :deep(svg) {
  width: 26px;
  height: 26px;
}
.doc-type-main {
  font-size: 13px;
  font-weight: 700;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.doc-type-sub {
  font-size: 12px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.doc-create-input {
  width: 100%;
  height: 34px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface-2);
  color: var(--text);
  padding: 0 10px;
  font-family: inherit;
  outline: none;
}
.doc-create-input:focus {
  border-color: var(--accent);
}
.note-editor-overlay {
  align-items: stretch;
}
.note-editor-modal {
  width: min(1060px, calc(100vw - 48px));
  height: min(760px, calc(100vh - 48px));
  margin: auto;
  display: flex;
  flex-direction: column;
  border-radius: 8px;
  overflow: hidden;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: 0 18px 60px rgba(0,0,0,0.38);
}
.note-editor-head {
  min-height: 52px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px 10px 16px;
  border-bottom: 1px solid var(--border);
}
.note-editor-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  font-weight: 700;
}
.note-editor-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  min-width: max-content;
}
.note-image-toolbar {
  display: flex;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface-2);
}
.note-image-toolbar button {
  min-width: 34px;
  height: 26px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
  cursor: pointer;
}
.note-image-toolbar button:hover {
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--text);
}
.note-image-toolbar button.active {
  background: var(--accent);
  color: #fff;
}
.note-editor-dirty {
  appearance: none;
  border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--border));
  border-radius: 6px;
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  padding: 6px 10px;
  font-size: 12px;
  color: var(--accent-2);
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
}
.note-editor-dirty:hover {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 14%, transparent);
}
.note-editor-dirty:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.note-editor-actions .bm-cancel,
.note-editor-actions .bm-confirm {
  width: auto;
  min-width: 92px;
  white-space: nowrap;
  flex-shrink: 0;
}
.note-insert-image-wrap {
  position: relative;
  display: inline-flex;
  flex-shrink: 0;
}
.note-insert-image-tip {
  position: absolute;
  top: calc(100% + 8px);
  left: 50%;
  z-index: 4;
  width: max-content;
  max-width: 220px;
  padding: 7px 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface-2);
  color: var(--text);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.18);
  font-size: 12px;
  line-height: 1.35;
  opacity: 0;
  pointer-events: none;
  transform: translate(-50%, -2px);
  transition: opacity 0.08s ease, transform 0.08s ease;
}
.note-insert-image-wrap:hover .note-insert-image-tip,
.note-insert-image-wrap:focus-within .note-insert-image-tip {
  opacity: 1;
  transform: translate(-50%, 0);
}
.note-editor-subbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 40px;
  padding: 5px 12px;
  border-bottom: 1px solid var(--border);
  background: color-mix(in srgb, var(--surface-2) 65%, var(--surface));
  flex-shrink: 0;
}
.note-subbar-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.note-outline-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
  font-weight: 500;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}
.note-outline-toggle:hover {
  background: var(--surface-3);
  color: var(--text);
}
.note-outline-toggle.active {
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  border-color: color-mix(in srgb, var(--accent) 34%, transparent);
  color: var(--accent-2);
}
.note-outline-count {
  min-width: 18px;
  height: 16px;
  padding: 0 5px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--text-3) 26%, transparent);
  color: inherit;
  font-size: 11px;
  line-height: 16px;
  text-align: center;
}
.note-subbar-sep {
  width: 1px;
  height: 16px;
  background: var(--border);
  flex-shrink: 0;
}
.note-heading-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
}
.note-heading-btn {
  min-width: 28px;
  height: 22px;
  padding: 0 6px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-2);
  font-size: 11px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
.note-heading-btn:hover {
  background: var(--surface-3);
  color: var(--text);
}
.note-heading-btn.active {
  background: var(--accent);
  color: #fff;
}
.note-search-box {
  display: flex;
  align-items: center;
  gap: 4px;
  width: min(310px, 44%);
  min-width: 190px;
  height: 28px;
  padding: 0 6px 0 9px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}
.note-search-box:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 18%, transparent);
}
.note-search-box.no-match {
  border-color: color-mix(in srgb, var(--danger) 55%, var(--border));
}
.note-search-icon {
  color: var(--text-3);
  flex-shrink: 0;
}
.note-search-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font-size: 12px;
  font-family: inherit;
}
.note-search-input::placeholder {
  color: var(--text-3);
}
.note-search-count {
  font-size: 11px;
  color: var(--text-2);
  white-space: nowrap;
  padding: 0 3px;
  font-variant-numeric: tabular-nums;
}
.note-search-box.no-match .note-search-count {
  color: var(--danger);
}
.note-search-nav-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  flex-shrink: 0;
}
.note-search-nav-btn:hover:not(:disabled) {
  background: var(--surface-3);
  color: var(--text);
}
.note-search-nav-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.note-editor-workspace {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.note-outline-sidebar {
  width: 236px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--border);
  background: color-mix(in srgb, var(--surface-2) 48%, var(--surface));
  overflow: hidden;
}
.note-outline-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 10px 8px 14px;
  flex-shrink: 0;
}
.note-outline-head-title {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-3);
}
.note-outline-collapse-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--text-3);
  cursor: pointer;
}
.note-outline-collapse-btn:hover {
  background: var(--surface-3);
  color: var(--text);
}
.note-outline-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.note-outline-item {
  position: relative;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  padding-left: 5px;
  border-radius: 6px;
  color: var(--text-2);
  font-size: 13px;
  line-height: 1.35;
  transition: background 0.12s ease, color 0.12s ease;
}
.note-outline-item.level-1 {
  font-weight: 600;
  color: var(--text);
}
.note-outline-item.level-2 {
  font-size: 12.5px;
  padding-left: 19px;
}
.note-outline-item.level-3 {
  font-size: 12px;
  padding-left: 33px;
  color: color-mix(in srgb, var(--text-2) 82%, var(--text-3));
}
.note-outline-item:hover {
  background: var(--surface-3);
  color: var(--text);
}
.note-outline-item.active {
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--accent-2);
}
.note-outline-item.active::before {
  content: '';
  position: absolute;
  left: 2px;
  top: 6px;
  bottom: 6px;
  width: 3px;
  border-radius: 2px;
  background: var(--accent);
}
.note-outline-branch,
.note-outline-jump {
  display: flex;
  align-items: center;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  border-radius: 4px;
}
.note-outline-branch {
  flex: 0 0 24px;
  height: 24px;
  padding: 0;
  justify-content: center;
}
.note-outline-branch:hover {
  background: color-mix(in srgb, currentColor 12%, transparent);
}
.note-outline-branch:focus-visible,
.note-outline-jump:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.note-outline-jump {
  flex: 1;
  min-width: 0;
  min-height: 30px;
  padding: 5px 8px 5px 1px;
  justify-content: space-between;
  gap: 6px;
  text-align: left;
}
.note-outline-jump:first-child {
  padding-left: 25px;
}
.note-outline-item-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.note-outline-hit-badge {
  flex-shrink: 0;
  min-width: 18px;
  height: 16px;
  padding: 0 5px;
  border-radius: 999px;
  background: color-mix(in srgb, #f59e0b 22%, transparent);
  color: color-mix(in srgb, #f59e0b 82%, var(--text));
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
  text-align: center;
}
.note-outline-empty {
  padding: 18px 8px;
  color: var(--text-3);
  font-size: 12px;
  line-height: 1.55;
}
.note-outline-empty-title {
  font-weight: 600;
  color: var(--text-2);
  margin-bottom: 6px;
}
.note-outline-empty-hint {
  margin: 0;
}
.note-outline-footer {
  padding: 8px;
  border-top: 1px solid var(--border);
  flex-shrink: 0;
}
.note-outline-add-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  height: 30px;
  border: 1px dashed var(--border);
  border-radius: 6px;
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  transition: border-color 0.12s ease, background 0.12s ease, color 0.12s ease;
}
.note-outline-add-btn:hover {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  color: var(--accent-2);
}
.note-editor-body {
  flex: 1;
  overflow: auto;
  padding: 28px 24px;
  background: var(--surface);
}
.note-editor-surface {
  box-sizing: border-box;
  width: 100%;
  min-height: 100%;
  margin: 0;
  padding: 16px 0 160px;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: 15px/1.75 Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  white-space: pre-wrap;
  word-break: break-word;
  caret-color: var(--accent-2);
}
.note-editor-surface :deep(.note-flow-image) {
  box-sizing: border-box;
  position: relative;
  display: inline-block;
  max-width: 90%;
  margin: 6px 14px 10px 0;
  vertical-align: top;
  cursor: move;
  user-select: none;
  clear: none;
}
.note-editor-surface :deep(.note-flow-image.align-left) {
  float: left;
}
.note-editor-surface :deep(.note-flow-image.align-right) {
  float: right;
  margin: 6px 0 10px 14px;
}
.note-editor-surface :deep(.note-flow-image.align-inline) {
  float: none;
  display: inline-block;
  margin: 4px 8px;
}
.note-editor-surface :deep(.note-flow-image img) {
  display: block;
  width: 100%;
  height: auto;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg);
}
.note-editor-surface :deep(.note-flow-image.selected) {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.note-editor-surface :deep(.note-image-resize) {
  position: absolute;
  width: 12px;
  height: 12px;
  border: 2px solid var(--accent);
  border-radius: 2px;
  background: var(--surface);
  opacity: 0;
  pointer-events: none;
  z-index: 2;
}
.note-editor-surface :deep(.note-flow-image.selected .note-image-resize) {
  display: block;
  opacity: 1;
  pointer-events: auto;
}
.note-editor-surface :deep(.resize-nw) { left: -7px; top: -7px; cursor: nwse-resize; }
.note-editor-surface :deep(.resize-ne) { right: -7px; top: -7px; cursor: nesw-resize; }
.note-editor-surface :deep(.resize-sw) { left: -7px; bottom: -7px; cursor: nesw-resize; }
.note-editor-surface :deep(.resize-se) { right: -7px; bottom: -7px; cursor: nwse-resize; }
.note-image-preview {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px;
  background: rgba(0, 0, 0, 0.78);
  cursor: zoom-out;
}
.note-image-preview img {
  width: 100%;
  height: 100%;
  max-width: 100vw;
  max-height: 100vh;
  object-fit: contain;
  border-radius: 0;
}
.note-image-preview-close {
  position: fixed;
  top: 18px;
  right: 22px;
  width: 40px;
  height: 40px;
  border: 0;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-size: 30px;
  line-height: 36px;
  cursor: pointer;
}

.grid-sentinel {
  height: 1px;
  grid-column: 1 / -1;
}

/* ── 视图切换按钮 ── */
.view-toggle {
  display: flex;
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
}
.view-toggle-btn {
  padding: 5px 8px;
  background: transparent;
  border: none;
  color: var(--text-3);
  cursor: pointer;
  display: flex;
  align-items: center;
  transition: background 0.15s, color 0.15s;
}
.view-toggle-btn.active {
  background: color-mix(in srgb, var(--accent) 15%, transparent);
  color: var(--accent-2);
}
.view-toggle-btn:hover:not(.active) { color: var(--text); }
.view-toggle-btn :deep(svg) { width: 16px; height: 16px; }

/* ── 列表视图 ── */
.list-view {
  padding: 0 16px 16px;
}
.list-header {
  display: flex;
  align-items: center;
  padding: 8px 14px;
  font-size: calc(10px + 1px * var(--list-zoom, 1));
  color: var(--text-3);
  border-bottom: 1px solid var(--border);
  position: sticky;
  top: 0;
  background: var(--bg);
  z-index: 20;
  user-select: none;
}
/* ListRow 子组件样式穿透 */
.list-view :deep(.list-row) {
  display: flex;
  align-items: center;
  padding: calc(5px + 2px * var(--list-zoom, 1)) 14px;
  font-size: calc(11px + 2px * var(--list-zoom, 1));
  color: var(--text-2);
  border-bottom: 1px solid rgba(255, 255, 255, 0.03);
  cursor: pointer;
  content-visibility: auto;
  contain-intrinsic-size: auto 40px;
}
.list-view :deep(.list-row:hover) { transition: background 0.1s; background: var(--surface-2); }
.list-view :deep(.list-row.selected) { background: color-mix(in srgb, var(--accent) 10%, transparent); }
.list-view :deep(.list-row.batch-selected) { background: color-mix(in srgb, var(--accent) 15%, transparent); }

/* ListRow 子组件内部样式穿透 */
.list-view :deep(.lr-play-btn) {
  position: absolute;
  left: 2px; top: 50%; transform: translateY(-50%);
  width: 22px; height: 22px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: var(--text-3);
  display: flex; align-items: center; justify-content: center;
  cursor: pointer;
  transition: background 0.15s, color 0.15s, opacity 0.15s;
  padding: 0;
  z-index: 1;
}
.list-view :deep(.lr-play-btn:hover) { background: rgba(99,102,241,0.15); color: var(--accent); }
.list-view :deep(.lr-play-btn.is-running) { color: #ef4444; }
.list-view :deep(.lr-play-btn.is-running:hover) { background: rgba(239,68,68,0.12); }
.list-view :deep(.lr-play-btn span) { display: flex; align-items: center; justify-content: center; line-height: 0; }
.list-view :deep(.lr-play-btn svg) { width: 13px; height: 13px; display: block; }
.list-view :deep(.list-row:not(:hover) .lr-play-btn:not(.is-running)) { opacity: 0; }

.list-view :deep(.lr-running-dot) {
  position: absolute;
  left: 18px; bottom: 2px;
  width: 6px; height: 6px; border-radius: 50%;
  background: #22c55e;
}
.list-view :deep(.lr-thumb) { width: calc(48px + 10px * var(--list-zoom, 1)); flex-shrink: 0; display: flex; align-items: center; justify-content: flex-end; position: relative; padding-right: 4px; }
.lh-thumb { width: calc(48px + 10px * var(--list-zoom, 1)); flex-shrink: 0; }
.list-view :deep(.lr-thumb-img) { width: calc(20px + 8px * var(--list-zoom, 1)); height: calc(20px + 8px * var(--list-zoom, 1)); object-fit: cover; border-radius: 4px; }
.list-view :deep(.lr-thumb-placeholder) { width: calc(20px + 8px * var(--list-zoom, 1)); height: calc(20px + 8px * var(--list-zoom, 1)); display: flex; align-items: center; justify-content: center; color: var(--text-3); }
.list-view :deep(.lr-thumb-placeholder svg) { width: calc(14px + 4px * var(--list-zoom, 1)); height: calc(14px + 4px * var(--list-zoom, 1)); }
.list-view :deep(.lr-type-icon) { display: flex; flex-shrink: 0; }
.list-view :deep(.lr-type-icon svg) { width: 13px; height: 13px; stroke: currentColor; }

/* 列表列：统一左对齐 + 列间距由 gap 控制 */
.list-header { gap: 8px; }
.list-view :deep(.list-row) { gap: 8px; }
.lh-name { width: var(--col-name, 300px); flex-shrink: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.list-view :deep(.lr-name) { width: var(--col-name, 300px); flex-shrink: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lh-size { width: var(--col-size, 80px); flex-shrink: 0; font-size: 12px; color: var(--text-3); }
.list-view :deep(.lr-size) { width: var(--col-size, 80px); flex-shrink: 0; font-size: 12px; color: var(--text-3); }
.lh-type { width: var(--col-type, 70px); flex-shrink: 0; }
.list-view :deep(.lr-type) { width: var(--col-type, 70px); flex-shrink: 0; }
.lh-date { width: var(--col-date, 130px); flex-shrink: 0; font-size: 12px; color: var(--text-3); }
.list-view :deep(.lr-date) { width: var(--col-date, 130px); flex-shrink: 0; font-size: 12px; color: var(--text-3); }
.lh-count { width: var(--col-count, 70px); flex-shrink: 0; font-size: 12px; }
.list-view :deep(.lr-count) { width: var(--col-count, 70px); flex-shrink: 0; font-size: 12px; }
.lh-tags { width: var(--col-tags, 200px); flex-shrink: 1; min-width: 0; display: flex; gap: 4px; overflow: hidden; }
.list-view :deep(.lr-tags) { width: var(--col-tags, 200px); flex-shrink: 1; min-width: 0; display: flex; gap: 4px; overflow: hidden; }

.sortable-col {
  cursor: pointer;
  display: flex !important;
  align-items: center;
  transition: color 0.15s;
}
.sortable-col:hover { color: var(--text); }
.sortable-col.active {
  color: var(--accent-2);
  font-weight: 600;
  text-decoration: underline;
  text-decoration-color: color-mix(in srgb, var(--accent) 60%, transparent);
  text-underline-offset: 4px;
  text-decoration-thickness: 2px;
}
.sort-arrow { display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; margin-left: 2px; flex-shrink: 0; }
.sort-arrow :deep(svg) { width: 14px; height: 14px; stroke: currentColor; }

/* ── 类型列过滤 ── */
.type-filter-col {
  cursor: pointer;
  display: flex !important;
  align-items: center;
  gap: 3px;
  user-select: none;
  transition: color 0.15s;
  position: relative;
}
.type-filter-col:hover { color: var(--text); }
.type-filter-col.filter-active { color: var(--accent-2); font-weight: 600; }
.type-filter-badge {
  font-size: 10px;
  background: var(--accent);
  color: #fff;
  border-radius: 8px;
  padding: 0 5px;
  line-height: 16px;
  flex-shrink: 0;
}
.type-filter-caret { display: inline-flex; align-items: center; flex-shrink: 0; transition: transform 0.15s; }
.type-filter-caret.open { transform: rotate(180deg); }
.type-filter-caret :deep(svg) { width: 12px; height: 12px; }

.type-filter-dropdown {
  position: fixed;
  z-index: 300;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0,0,0,.4);
  min-width: 160px;
  max-height: 280px;
  overflow-y: auto;
  padding: 6px 0;
}
.type-filter-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 14px;
  cursor: pointer;
  font-size: 13px;
  color: var(--text-2);
  transition: background 0.1s;
  white-space: nowrap;
}
.type-filter-item:hover { background: var(--surface-2); }
.type-filter-item input[type="checkbox"] { accent-color: var(--accent); flex-shrink: 0; }
.tfi-label {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  word-break: keep-all;
}
.tfi-count { font-size: 11px; color: var(--text-3); }
.display-separator { height: 1px; background: var(--border); margin: 4px 14px; }
.type-filter-footer {
  border-top: 1px solid var(--border);
  padding: 6px 14px 4px;
  margin-top: 4px;
}
.tfi-clear-btn {
  font-size: 11px;
  color: var(--accent-2);
  background: none;
  border: none;
  cursor: pointer;
  padding: 0;
}
.tfi-clear-btn:hover { color: var(--text); }
.tfi-clear-inline { margin-left: auto; }
/* 排序行 */
.tfi-sort-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 14px 4px;
}
.tfi-sort-label {
  font-size: 11px;
  color: var(--text-3);
  flex-shrink: 0;
}
.tfi-sort-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 8px;
  border-radius: 4px;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text-3);
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
  transition: all 0.15s;
}
.tfi-sort-btn :deep(svg) { width: 11px; height: 11px; }
.tfi-sort-btn:hover { background: var(--surface-2); color: var(--text); }
.tfi-sort-btn.active { background: var(--accent); border-color: var(--accent); color: #fff; }

.tfi-section-label {
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-3);
  padding: 4px 14px 2px;
}
.tfi-section-sep { border-top: 1px solid var(--border); padding-top: 8px; margin-top: 4px; }
.tfi-ext { font-family: monospace; font-size: 12px; }

.list-view :deep(.lr-name) { display: flex; align-items: center; gap: 6px; }
.list-view :deep(.lr-private-icon) { flex-shrink: 0; color: var(--accent); opacity: 0.8; }
.list-view :deep(.lr-checkbox) { accent-color: var(--accent); }
.list-view :deep(.lr-type) { font-size: 12px; color: var(--text-3); display: flex; align-items: center; gap: 4px; overflow: hidden; }
.list-view :deep(.lr-type-ext) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.list-view :deep(.lr-tag) {
  font-size: 11px;
  padding: 1px 6px;
  background: color-mix(in srgb, var(--text) 8%, var(--surface-2));
  color: var(--text-2);
  border: 1px solid color-mix(in srgb, var(--text) 14%, transparent);
  border-radius: 3px;
  white-space: nowrap;
}
.list-view :deep(.lr-tag-clickable) {
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.list-view :deep(.lr-tag-clickable:hover) {
  background: color-mix(in srgb, var(--text) 18%, var(--surface-2));
  color: var(--text);
}
.list-view :deep(.lr-pin-btn) {
  flex-shrink: 0;
  background: none;
  border: none;
  color: rgba(255,255,255,0.12);
  cursor: pointer;
  padding: 4px;
  line-height: 0;
  transition: color 0.15s;
  opacity: 0;
}
.list-view :deep(.list-row:hover .lr-pin-btn) { opacity: 1; }
.list-view :deep(.lr-pin-btn:hover) { color: #f59e0b; }
.list-view :deep(.lr-pin-btn.pinned) { color: #f59e0b; opacity: 1; }
.list-view :deep(.lr-pin-btn.pinned svg) { fill: #f59e0b; }

.sortable-col, .lh-type, .lh-tags { position: relative; }
.col-resizer {
  position: absolute;
  top: 0; bottom: 0; right: -4px;
  width: 8px;
  cursor: col-resize;
  z-index: 2;
}
.col-resizer::after {
  content: '';
  position: absolute;
  top: 20%; bottom: 20%;
  left: 50%;
  width: 1px;
  transform: translateX(-0.5px);
  background: var(--border);
  transition: background 0.15s;
}
.col-resizer:hover::after { background: var(--accent); }
.col-resizer:hover::after { background: var(--accent); }

.sort-wrap {
  display: flex;
  align-items: center;
  gap: 5px;
}

.sort-icon { width: 14px; height: 14px; color: var(--text-3); display: flex; flex-shrink: 0; }
.sort-icon :deep(svg) { width: 14px; height: 14px; }

.sort-select {
  padding: 4px 6px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 5px;
  color: var(--text-2);
  font-size: 12px;
  font-family: inherit;
  outline: none;
  cursor: pointer;
  appearance: auto;
  transition: border-color .15s;
}
.sort-select:focus { border-color: var(--accent); }

/* ── 排序栏（内容区顶部）── */
.sort-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 16px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}
.sort-bar-count {
  font-size: 11px;
  color: var(--text-3);
  flex-shrink: 0;
}
.pagination-controls { display: flex; align-items: center; gap: 2px; margin-left: 12px; }
.page-btn { display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.08); background: transparent; color: var(--text-2); cursor: pointer; padding: 0; transition: background 0.15s; }
.page-btn:hover:not(:disabled) { background: var(--surface-2); color: var(--text); }
.page-btn:disabled { opacity: 0.25; cursor: default; }
.page-indicator { font-size: 11px; color: var(--text-2); padding: 0 6px; user-select: none; font-variant-numeric: tabular-nums; display: flex; align-items: center; gap: 3px; }
.page-input { width: 28px; text-align: center; background: transparent; border: 1px solid rgba(255,255,255,0.1); border-radius: 3px; color: var(--text); font-size: 11px; padding: 1px 2px; font-variant-numeric: tabular-nums; outline: none; }
.page-input:focus { border-color: var(--accent); }
.page-size-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 6px 14px; white-space: nowrap; }
.page-size-row .tfi-label { flex: 0 0 auto; min-width: 58px; }
.page-size-select { min-width: 74px; background: var(--surface); color: var(--text); border: 1px solid rgba(255,255,255,0.1); border-radius: 4px; padding: 2px 4px; font-size: 11px; }
.page-size-select { cursor: pointer; }
.thumb-quality-wrap { position: relative; display: flex; justify-content: flex-end; flex-shrink: 0; }
.thumb-quality-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 64px;
  height: 24px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid rgba(255,255,255,0.12);
  background: var(--surface-2);
  color: var(--text-2);
  font-size: 11px;
  font-family: inherit;
  white-space: nowrap;
  cursor: pointer;
}
.thumb-quality-trigger:hover { border-color: var(--accent); color: var(--text); }
.thumb-quality-menu {
  position: absolute;
  right: 0;
  top: calc(100% + 4px);
  z-index: 320;
  min-width: 118px;
  padding: 4px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--surface);
  box-shadow: 0 8px 20px rgba(0,0,0,.35);
}
.thumb-quality-option {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 8px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-2);
  font-size: 11px;
  font-family: inherit;
  line-height: 1.2;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}
.thumb-quality-option:hover,
.thumb-quality-option.active { background: var(--surface-2); color: var(--text); }
.thumb-quality-size { color: var(--text-3); font-variant-numeric: tabular-nums; }
.sort-bar-spacer { flex: 1; }
.sort-bar-right {
  display: flex;
  align-items: center;
  gap: 5px;
}
/* 高级筛选下拉 */
.qf-wrap { position: relative; }
.qf-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px 2px 6px;
  border-radius: 5px;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text-3);
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
}
.qf-trigger:hover { background: var(--surface-2); color: var(--text); }
.qf-trigger.active { border-color: var(--accent); color: var(--accent); }
.qf-badge {
  font-size: 10px;
  background: var(--accent);
  color: #fff;
  border-radius: 8px;
  padding: 0 4px;
  line-height: 15px;
}
.qf-dropdown {
  position: absolute;
  right: 0;
  top: calc(100% + 4px);
  z-index: 300;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0,0,0,.4);
  min-width: 168px;
  padding: 6px 0;
}
.sort-select-inline {
  padding: 2px 4px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text-2);
  font-size: 11px;
  font-family: inherit;
  outline: none;
  cursor: pointer;
  appearance: auto;
  transition: border-color .15s;
}
.sort-select-inline:focus { border-color: var(--accent); }

.zoom-slider-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 4px;
}

.zoom-icon { width: 14px; height: 14px; color: var(--text-3); display: flex; flex-shrink: 0; }
.zoom-icon :deep(svg) { width: 14px; height: 14px; }

.zoom-slider {
  -webkit-appearance: none;
  appearance: none;
  width: 88px;
  height: 3px;
  background: var(--border);
  border-radius: 2px;
  outline: none;
  cursor: pointer;
}

.zoom-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 13px; height: 13px;
  border-radius: 50%;
  background: var(--accent);
  cursor: pointer;
  transition: background 0.15s, transform 0.15s;
}

.zoom-slider::-webkit-slider-thumb:hover {
  background: var(--accent-2);
  transform: scale(1.2);
}

.zoom-number {
  width: 42px;
  padding: 2px 4px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text);
  font-size: 12px;
  font-family: inherit;
  text-align: center;
  outline: none;
  -moz-appearance: textfield;
}
.zoom-number::-webkit-inner-spin-button,
.zoom-number::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.zoom-number:focus { border-color: var(--accent); }

.zoom-unit {
  font-size: 11px;
  color: var(--text-3);
  margin-left: -2px;
}

/* ── 已忽略 tabs ── */
.ignored-tabs {
  display: flex;
  gap: 2px;
  padding: 12px 16px 0;
  flex-shrink: 0;
}

.privacy-search-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 10px 16px 0;
  padding: 0 10px;
  height: 34px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 6px;
  flex-shrink: 0;
}
.privacy-search-icon {
  width: 15px;
  height: 15px;
  color: var(--text-3);
  display: inline-flex;
  flex-shrink: 0;
}
.privacy-search-icon :deep(svg) { width: 15px; height: 15px; }
.privacy-search {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 13px;
}
.privacy-search::placeholder { color: var(--text-3); }
.privacy-search-clear {
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-3);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}
.privacy-search-clear:hover { color: var(--text); }
.privacy-search-row:focus-within { border-color: var(--accent); }

.ignored-tab {
  padding: 6px 16px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 6px 6px 0 0;
  border-bottom: none;
  color: var(--text-3);
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
  transition: color 0.15s, background 0.15s;
}

.ignored-tab:hover { color: var(--text-2); }

.ignored-tab.active {
  background: var(--surface-3);
  color: var(--text);
  font-weight: 500;
  border-color: var(--border);
}

.blocked-empty-hint {
  font-size: 13px;
  color: var(--text-3);
  padding: 4px 0 8px;
  line-height: 1.5;
}

.blocked-desc {
  font-size: 12px;
  color: var(--text-3);
  padding-bottom: 6px;
}

.blocked-add-btn {
  align-self: flex-start;
  margin-top: 6px;
  padding: 6px 14px;
  background: var(--surface-2);
  border: 1px dashed var(--border);
  border-radius: 6px;
  color: var(--text-3);
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
  transition: border-color 0.15s, color 0.15s;
}
.blocked-add-btn:hover { border-color: var(--accent); color: var(--accent); }

/* ── 已忽略文件列表 ── */
.ignored-list {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ignored-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 8px;
  transition: border-color 0.1s;
}

.ignored-row:hover { border-color: var(--text-3); }

.ignored-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-2);
  white-space: nowrap;
  flex-shrink: 0;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ignored-path {
  flex: 1;
  font-size: 11px;
  font-family: 'Consolas', 'Courier New', monospace;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.unignore-btn {
  flex-shrink: 0;
  padding: 4px 10px;
  background: none;
  border: 1px solid var(--border);
  border-radius: 5px;
  color: var(--accent-2);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.1s, border-color 0.1s;
}

.unignore-btn:hover { background: color-mix(in srgb, var(--accent) 10%, transparent); border-color: var(--accent); }

.delete-ignored-btn {
  flex-shrink: 0;
  padding: 4px 10px;
  background: none;
  border: 1px solid var(--border);
  border-radius: 5px;
  color: var(--danger);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.1s, border-color 0.1s;
}

.delete-ignored-btn:hover { background: rgba(239, 68, 68, 0.08); border-color: var(--danger); }

.ignored-bulk-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 2px 10px;
  flex-shrink: 0;
}

.ignored-bulk-btns {
  display: flex;
  gap: 8px;
}

.bulk-unignore-btn,
.bulk-delete-btn {
  padding: 4px 12px;
  border-radius: 5px;
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  border: 1px solid var(--border);
  background: none;
  transition: background 0.1s, border-color 0.1s, color 0.1s;
}

.bulk-unignore-btn {
  color: var(--accent-2);
}
.bulk-unignore-btn:hover { background: color-mix(in srgb, var(--accent) 10%, transparent); border-color: var(--accent); }

.bulk-delete-btn {
  color: var(--danger);
}
.bulk-delete-btn:hover { background: rgba(239, 68, 68, 0.08); border-color: var(--danger); }

.ignored-delete-hint {
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
}

/* ── 标签面板宽度调整手柄 ── */
.tag-panel-resize-handle {
  width: 4px;
  flex-shrink: 0;
  cursor: col-resize;
  background: transparent;
  transition: background 0.15s;
}

.tag-panel-resize-handle:hover {
  background: color-mix(in srgb, var(--accent) 50%, transparent);
}

/* ── 标签过滤面板 ── */
.tag-panel {
  display: flex;
  flex-direction: row;
  flex-shrink: 0;
  position: relative;
  z-index: 5;
  width: 212px;      /* 22px toggle + 190px content */
  border-left: 1px solid var(--border);
  background: var(--surface);
  box-shadow: -1px 0 0 rgba(255,255,255,0.04);
  transition: width 0.22s ease;
  overflow: hidden;
}

.tag-panel.collapsed {
  width: 22px;
}

.tag-panel.no-transition {
  transition: none;
}

/* 折叠切换条 */
.panel-toggle {
  width: 22px;
  flex-shrink: 0;
  background: none;
  border: none;
  border-right: 1px solid var(--border);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-3);
  padding: 0;
  transition: background 0.12s, color 0.12s;
}

.panel-toggle:hover {
  background: var(--surface-2);
  color: var(--text);
}

.panel-toggle :deep(svg) {
  width: 13px;
  height: 13px;
}

/* 面板内容区 */
.tag-panel-inner {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--surface);
  overflow: hidden;
}

.tag-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 11px 8px 9px;
  gap: 4px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.tag-panel-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-3);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.tag-header-right {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.tag-sort-select {
  padding: 2px 3px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text-3);
  font-size: 10px;
  font-family: inherit;
  outline: none;
  cursor: pointer;
  appearance: auto;
  transition: border-color .15s;
}
.tag-sort-select:focus { border-color: var(--accent); }

.clear-tags-btn {
  font-size: 11px;
  color: var(--accent-2);
  background: none;
  border: none;
  cursor: pointer;
  font-family: inherit;
  padding: 2px 5px;
  border-radius: 3px;
  white-space: nowrap;
  transition: background 0.1s;
}

.clear-tags-btn:hover { background: color-mix(in srgb, var(--accent) 12%, transparent); }

.tag-manage-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  background: none;
  border: none;
  border-radius: 4px;
  color: var(--text-3);
  cursor: pointer;
  padding: 0;
  transition: background 0.1s, color 0.1s;
  flex-shrink: 0;
}
.tag-manage-btn:hover { background: var(--surface-2); color: var(--text); }

.tag-manage-back {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  background: none;
  border: none;
  border-radius: 4px;
  color: var(--text-3);
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition: background 0.1s, color 0.1s;
}
.tag-manage-back:hover { background: var(--surface-2); color: var(--text); }

.tag-manage-list {
  flex: 1;
  overflow-y: auto;
  padding: 4px 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.tag-manage-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px 6px;
  border-radius: 6px;
  transition: background 0.1s;
}
.tag-manage-row:hover { background: var(--surface-2); }

.tag-manage-name {
  flex: 1;
  font-size: 12px;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag-manage-edit-input {
  flex: 1;
  font-size: 12px;
  font-family: inherit;
  background: var(--surface);
  border: 1px solid var(--accent);
  border-radius: 4px;
  color: var(--text);
  padding: 2px 5px;
  outline: none;
  min-width: 0;
}

.tag-manage-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.tag-manage-action {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  background: none;
  border: none;
  border-radius: 4px;
  color: var(--text-3);
  cursor: pointer;
  padding: 0;
  transition: background 0.1s, color 0.1s;
}
.tag-manage-action:hover { background: var(--surface-3); color: var(--text); }
.tag-manage-action.active { color: var(--accent-2); }
.tag-manage-action.danger:hover { color: #f87171; }

.tag-manage-search { margin-top: 6px; }

.tag-search-input {
  width: calc(100% - 16px);
  margin: 0 8px 4px;
  padding: 5px 8px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text);
  font-size: 12px;
  font-family: inherit;
  outline: none;
}
.tag-search-input:focus { border-color: var(--accent); }
.tag-search-input::placeholder { color: var(--text-3); }

.tag-list {
  flex: 1;
  overflow-y: auto;
  padding: 6px 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.tag-chip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  background: none;
  border: 1px solid transparent;
  border-radius: 6px;
  cursor: pointer;
  font-family: inherit;
  width: 100%;
  text-align: left;
  transition: background 0.1s, border-color 0.1s;
}

.tag-chip:hover { background: var(--surface-2); }

.tag-chip.active {
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  border-color: color-mix(in srgb, var(--accent) 35%, transparent);
}

.tag-chip-name {
  font-size: 13px;
  color: var(--text-2);
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag-chip.active .tag-chip-name { color: var(--accent-2); }

.tag-chip-count {
  font-size: 11px;
  color: var(--text-3);
  background: var(--surface-3);
  padding: 1px 5px;
  border-radius: 10px;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.tag-chip.active .tag-chip-count {
  background: color-mix(in srgb, var(--accent) 18%, transparent);
  color: var(--accent-2);
}

.tag-chip.excluded {
  background: rgba(239, 68, 68, 0.1);
  border-color: rgba(239, 68, 68, 0.35);
}

.tag-chip.excluded .tag-chip-name {
  color: #ef4444;
  text-decoration: line-through;
}

.tag-chip.excluded .tag-chip-count {
  background: rgba(239, 68, 68, 0.18);
  color: #ef4444;
}

.no-tags {
  padding: 24px 12px;
  text-align: center;
  font-size: 13px;
  color: var(--text-3);
}

/* ── stats-toggle-btn ── */
.stats-toggle-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  background: none;
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-3);
  cursor: pointer;
  margin-left: 4px;
  transition: background 0.1s, color 0.1s, border-color 0.1s;
}
.stats-toggle-btn:hover { background: var(--surface-2); color: var(--text-2); }
.stats-toggle-btn.active {
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  border-color: var(--accent);
  color: var(--accent);
}

/* ── 统计面板 ── */
.stats-panel {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  position: relative;
  border-left: 1px solid var(--border);
  background: var(--surface);
  overflow: hidden;
}
.stats-panel.no-transition { transition: none; }
.stats-panel-resize-handle {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 4px;
  cursor: col-resize;
  z-index: 10;
}
.stats-panel-resize-handle:hover,
.stats-panel.no-transition .stats-panel-resize-handle {
  background: color-mix(in srgb, var(--accent) 35%, transparent);
}

.stats-panel-header {
  display: flex;
  align-items: center;
  padding: 8px 10px 0;
  gap: 6px;
  flex-shrink: 0;
}

.stats-tabs {
  display: flex;
  flex: 1;
  gap: 4px;
}

.stats-tab {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  font-size: 12px;
  font-family: inherit;
  background: none;
  border: 1px solid transparent;
  border-radius: 6px;
  color: var(--text-3);
  cursor: pointer;
  transition: background 0.1s, color 0.1s, border-color 0.1s;
}
.stats-tab:hover { background: var(--surface-2); color: var(--text-2); }
.stats-tab.active {
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  border-color: var(--accent);
  color: var(--accent-2);
}
.stats-tab :deep(svg) { flex-shrink: 0; }

.stats-close-btn {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: none;
  border: none;
  border-radius: 5px;
  color: var(--text-3);
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.1s, color 0.1s;
}
.stats-close-btn:hover { background: var(--surface-2); color: var(--text); }
.stats-close-btn :deep(svg) { width: 14px; height: 14px; }

.stats-content {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
}

.stats-empty {
  padding: 32px 0;
  text-align: center;
  font-size: 13px;
  color: var(--text-3);
}

/* ── 热力图 tab ── */
.heat-legend {
  margin-bottom: 16px;
}
.heat-legend-label {
  display: block;
  font-size: 11px;
  color: var(--text-3);
  margin-bottom: 6px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.heat-legend-bar {
  display: flex;
  gap: 3px;
  height: 12px;
  margin-bottom: 4px;
}
.heat-swatch {
  flex: 1;
  border-radius: 2px;
}
.heat-legend-labels {
  display: flex;
  justify-content: space-between;
  font-size: 10px;
  color: var(--text-3);
}

.heat-top-title {
  font-size: 11px;
  color: var(--text-3);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  margin-bottom: 8px;
}

.heat-top-list { display: flex; flex-direction: column; gap: 6px; }

.heat-top-row {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  padding: 3px 4px;
  border-radius: 5px;
  transition: background 0.1s;
}
.heat-top-row:hover { background: var(--surface-2); }

.heat-top-bar-wrap {
  width: 40px;
  height: 8px;
  background: var(--surface-2);
  border-radius: 3px;
  overflow: hidden;
  flex-shrink: 0;
}
.heat-top-bar {
  height: 100%;
  border-radius: 3px;
  min-width: 4px;
}

/* heat color palette (shared between swatch + bar) */
.heat-0 { background: rgba(255,255,255,0.10); }
.heat-1 { background: rgba(99,102,241,0.50); }
.heat-2 { background: rgba(99,102,241,0.65); }
.heat-3 { background: rgba(99,102,241,0.85); }
.heat-4 { background: rgba(168,85,247,0.75); }
.heat-5 { background: rgba(245,158,11,0.65); }
.heat-6 { background: rgba(245,158,11,0.85); }
.heat-7 { background: rgba(239,68,68,0.80); }
.heat-top-name {
  flex: 1;
  font-size: 12px;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.heat-top-count {
  font-size: 11px;
  color: var(--text-3);
  flex-shrink: 0;
}

/* ── 时间线 tab ── */
.tl-scroll { padding: 4px 12px 12px; }

.tl-date-range {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
  padding: 6px 8px;
  background: var(--surface-2);
  border-radius: 7px;
}
.tl-date-field {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 1;
}
.tl-date-label {
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
}
.tl-date-sep {
  font-size: 11px;
  color: var(--text-3);
  flex-shrink: 0;
}
.tl-date-input {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  font-family: inherit;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 5px;
  padding: 2px 4px;
  cursor: pointer;
  outline: none;
  color-scheme: dark;
}
.tl-date-input:focus { border-color: rgba(99,102,241,0.5); }

.tl-feed { display: flex; flex-direction: column; }

/* 日期分隔线 */
.tl-sep {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 10px 0 2px;
}
.tl-sep:first-child { margin-top: 2px; }
.tl-sep-line {
  flex: 1;
  height: 1px;
  background: var(--border);
}
.tl-sep-label {
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
  letter-spacing: 0.03em;
}

/* 每条时间线记录 */
.tl-entry {
  display: flex;
  gap: 10px;
  cursor: pointer;
}
.tl-entry:hover .tl-body { color: var(--text); }
.tl-entry:hover .tl-name { color: var(--text); }
.tl-entry:hover .tl-dot { background: var(--accent-2, #818cf8); }

/* 左侧竖轴：圆点 + 连接线 */
.tl-spine {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex-shrink: 0;
  width: 10px;
  padding-top: 11px; /* align dot with first line of text */
}
.tl-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent);
  flex-shrink: 0;
  box-shadow: 0 0 0 2px var(--surface);
  transition: background 0.12s;
}
.tl-line {
  flex: 1;
  width: 2px;
  min-height: 10px;
  margin-top: 4px;
  background: linear-gradient(to bottom,
    rgba(99,102,241,0.5) 0%,
    rgba(99,102,241,0.12) 100%
  );
}
.tl-entry.no-line .tl-line { display: none; }

/* 右侧内容 */
.tl-body {
  flex: 1;
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 7px 6px 10px 0;
  border-radius: 5px;
  min-width: 0;
  transition: background 0.1s;
}
.tl-entry:hover .tl-body { background: var(--surface-2); padding-left: 6px; margin-left: -6px; }
.tl-name {
  flex: 1;
  font-size: 12.5px;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color 0.1s;
}
.tl-time {
  font-size: 11px;
  color: var(--text-3);
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

/* ── 撤销 Toast ── */
.toast-wrap {
  position: fixed;
  bottom: 24px;
  right: 24px;
  z-index: 9999;
  pointer-events: none;
}

.toast-card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 12px 14px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 10px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.45);
  pointer-events: all;
  min-width: 280px;
  max-width: 380px;
  overflow: hidden;
}

.toast-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.toast-label {
  font-size: 11px;
  color: var(--text-3);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}


.toast-filename {
  font-size: 13px;
  font-weight: 500;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.toast-undo-btn {
  flex-shrink: 0;
  padding: 5px 11px;
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  border: 1px solid var(--accent);
  border-radius: 6px;
  color: var(--accent-2);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  font-weight: 500;
  transition: background 0.12s;
}

.toast-undo-btn:hover { background: color-mix(in srgb, var(--accent) 22%, transparent); }

.toast-close-btn {
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: none;
  border: none;
  color: var(--text-3);
  cursor: pointer;
  border-radius: 4px;
  padding: 0;
  transition: color 0.1s, background 0.1s;
}

.toast-close-btn:hover { color: var(--text); background: var(--surface); }
.toast-close-btn :deep(svg) { width: 13px; height: 13px; }

.toast-progress-bar {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 2px;
  background: var(--border);
  border-radius: 0 0 10px 10px;
  overflow: hidden;
}

.toast-progress-fill {
  height: 100%;
  width: 100%;
  background: var(--accent);
  transform-origin: left;
  animation: toast-shrink 5s linear forwards;
}

@keyframes toast-shrink {
  from { width: 100%; }
  to   { width: 0%; }
}

/* toast 出入动画 */
.toast-slide-enter-active { animation: toast-in 0.22s ease; }
.toast-slide-leave-active { animation: toast-in 0.18s ease reverse; }

@keyframes toast-in {
  from { opacity: 0; transform: translateY(12px) scale(0.97); }
  to   { opacity: 1; transform: translateY(0) scale(1); }
}

/* ── 批量操作工具栏 ── */
.batch-enter-btn { margin-left: -4px; }

.batch-toolbar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 16px;
  flex-shrink: 0;
  background: var(--surface-2);
  border-bottom: 2px solid var(--accent);
}

.batch-row-1 {
  display: flex;
  align-items: center;
  gap: 12px;
}
.batch-spacer { flex: 1; }

.batch-row-2 {
  display: flex;
  align-items: center;
  gap: 8px;
}

.batch-select-all {
  padding: 5px 12px;
  border-radius: 6px;
  font-size: 13px;
  font-family: inherit;
  border: 1px solid var(--border);
  background: var(--surface-3);
  color: var(--text);
  cursor: pointer;
  transition: background .12s;
}
.batch-select-all:hover { background: var(--border); }

.batch-count {
  font-size: 13px;
  color: var(--accent-2);
  font-weight: 500;
}

.batch-action-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 12px;
  border-radius: 6px;
  font-size: 13px;
  font-family: inherit;
  border: 1px solid var(--border);
  background: var(--surface-3);
  color: var(--text);
  cursor: pointer;
  transition: background .12s, opacity .12s;
}
.batch-action-btn .btn-icon { width: 14px; height: 14px; display: flex; }
.batch-action-btn:hover:not(:disabled) { background: var(--border); }
.batch-action-btn:disabled { opacity: 0.4; cursor: not-allowed; }

.batch-warn {
  border-color: #f59e0b;
  color: #f59e0b;
}
.batch-warn:hover:not(:disabled) { background: rgba(245, 158, 11, 0.15); }

.batch-danger {
  border-color: var(--danger);
  color: var(--danger);
}
.batch-danger:hover:not(:disabled) { background: rgba(239, 68, 68, 0.15); }

.batch-cancel-btn {
  padding: 5px 14px;
  border-radius: 6px;
  font-size: 13px;
  font-family: inherit;
  border: none;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  transition: color .12s;
}
.batch-cancel-btn:hover { color: var(--text); }

/* ── 批量操作弹窗 ── */
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 9000;
  background: rgba(0, 0, 0, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
}

.batch-modal {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 24px;
  width: 420px;
  max-width: 90vw;
}

.batch-modal-title {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 8px;
}

.batch-warn-title { color: #f59e0b; }
.batch-danger-title { color: var(--danger); }

.batch-modal-hint {
  font-size: 13px;
  color: var(--text-2);
  margin-bottom: 18px;
  line-height: 1.5;
}

.type-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 20px;
}

.type-opt {
  padding: 6px 16px;
  border-radius: 6px;
  font-size: 13px;
  font-family: inherit;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--text-2);
  cursor: pointer;
  transition: all .12s;
}
.type-opt:hover { border-color: var(--accent); color: var(--text); }
.type-opt.active { background: var(--accent); border-color: var(--accent); color: #fff; }

.path-mode-tabs {
  display: flex;
  gap: 4px;
  margin-bottom: 14px;
  background: var(--surface-2);
  border-radius: 8px;
  padding: 3px;
}

.path-mode-tab {
  flex: 1;
  padding: 6px 0;
  border: none;
  border-radius: 6px;
  font-size: 13px;
  font-family: inherit;
  font-weight: 500;
  background: transparent;
  color: var(--text-3);
  cursor: pointer;
  transition: all .15s;
}
.path-mode-tab:hover { color: var(--text-2); }
.path-mode-tab.active { background: var(--surface-3); color: var(--text); }

.drive-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 20px;
}

.drive-select {
  flex: 1;
  padding: 9px 12px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--text);
  font-size: 15px;
  font-family: inherit;
  font-weight: 500;
  outline: none;
  cursor: pointer;
  appearance: auto;
  transition: border-color .15s;
}
.drive-select:focus { border-color: var(--accent); }

.drive-arrow {
  color: var(--text-3);
  display: flex;
  flex-shrink: 0;
}

.path-inputs {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 20px;
}

.path-label {
  font-size: 12px;
  color: var(--text-3);
  margin-bottom: 4px;
  display: block;
}

.path-input {
  width: 100%;
  padding: 8px 12px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--text);
  font-size: 13px;
  font-family: inherit;
  outline: none;
  transition: border-color .15s;
}
.path-input:focus { border-color: var(--accent); }

.batch-modal-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}

.batch-modal-actions .bm-cancel,
.batch-modal-actions .bm-confirm {
  width: auto;
  min-width: 88px;
  white-space: nowrap;
  flex-shrink: 0;
}

.bm-cancel,
.bm-confirm {
  padding: 7px 18px;
  border-radius: 7px;
  font-size: 13px;
  font-family: inherit;
  font-weight: 500;
  cursor: pointer;
  border: none;
  transition: background .15s, opacity .15s;
}

.bm-cancel { background: var(--surface-3); color: var(--text-2); }
.bm-cancel:hover { background: var(--border); color: var(--text); }

.bm-confirm { background: var(--accent); color: #fff; }
.bm-confirm:hover { background: var(--accent-2); }
.bm-confirm:disabled { opacity: 0.4; cursor: not-allowed; }

.bm-warn { background: #f59e0b; }
.bm-warn:hover { background: #d97706; }

.bm-danger { background: var(--danger); }
.bm-danger:hover { background: #dc2626; }

/* ── 批量加标签弹窗 ── */
.batch-tag-area {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  padding: 8px 10px; border-radius: 8px;
  border: 1px solid var(--border); background: var(--surface);
  min-height: 38px;
}
.batch-tag-area:focus-within { border-color: var(--accent); }

.batch-modal .tag-chip {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 2px 8px; border-radius: 6px;
  background: var(--surface-2); color: var(--text-2); font-size: 12px;
}
.batch-modal .tag-remove {
  background: none; border: none; color: var(--text-3); cursor: pointer;
  padding: 0; display: flex; align-items: center;
}
.batch-modal .tag-remove:hover { color: var(--danger); }

.batch-tag-input-wrap {
  flex: 1; min-width: 100px; position: relative; display: flex; align-items: center;
}
.batch-modal .tag-input {
  flex: 1; width: 100%; border: none; outline: none;
  background: transparent; color: var(--text); font-size: 13px;
}
.batch-modal .tag-input::placeholder { color: var(--text-3); }
.batch-tag-enter-badge {
  position: absolute; right: 0; top: 50%; transform: translateY(-50%);
  font-size: 11px; color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent);
  padding: 2px 7px; border-radius: 5px; white-space: nowrap; pointer-events: none;
}

.batch-modal .tag-suggestions {
  display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px;
  max-height: 160px; overflow-y: auto;
}
.batch-modal .sug-btn {
  padding: 3px 10px; border-radius: 6px; font-size: 12px;
  border: 1px solid var(--border); background: var(--surface); color: var(--text-2);
  cursor: pointer;
}
.batch-modal .sug-btn:hover { border-color: var(--accent); color: var(--text); }
.batch-modal .sug-count {
  margin-left: 4px; font-size: 10px; opacity: 0.5;
}

/* ── 底部导入按钮 ──────────────────────────────────────── */
.import-footer-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  margin-top: 12px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text-2);
  font-size: 13px;
  cursor: pointer;
  transition: all .15s;
  pointer-events: auto;
}
.import-footer-btn:hover { border-color: var(--accent); color: var(--accent-2); }
.import-footer-btn:disabled { opacity: .5; cursor: not-allowed; }
.import-footer-btn svg { flex-shrink: 0; }
.import-footer {
  display: flex;
  justify-content: center;
  padding: 24px 0 12px;
  opacity: 0;
  transition: opacity .3s ease;
}
.import-footer.visible { opacity: 1; }

/* 列表视图右键菜单 */
.ctx-backdrop {
  position: fixed; inset: 0; z-index: 999;
}
.context-menu {
  position: fixed; z-index: 1000;
  min-width: 170px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 6px 0;
  box-shadow: 0 8px 24px rgba(0,0,0,.35);
}
.context-menu button {
  display: flex; align-items: center; gap: 8px;
  width: 100%; padding: 7px 14px;
  background: none; border: none; color: var(--text); font-size: 13px; font-family: inherit;
  cursor: pointer; text-align: left;
}
.context-menu button span {
  display: flex; align-items: center; justify-content: center;
  width: 18px; height: 18px; flex-shrink: 0; line-height: 0;
}
.context-menu button span :deep(svg) { width: 16px; height: 16px; }
.context-menu button:hover { background: var(--surface); }
.context-menu button.danger { color: var(--danger); }
.context-menu button.danger:hover { background: rgba(239,68,68,.1); }
.context-menu hr {
  border: none; border-top: 1px solid var(--border); margin: 4px 0;
}
/* 书签导入弹窗 */
.bm-overlay {
  position: fixed; inset: 0; z-index: 1001;
  display: flex; align-items: center; justify-content: center;
  background: rgba(0,0,0,.55);
}
.bm-dialog {
  background: var(--surface-2); border: 1px solid var(--border);
  border-radius: 14px; padding: 24px; width: 400px; max-width: 90vw;
  box-shadow: 0 12px 40px rgba(0,0,0,.4);
}
.bm-title {
  font-size: 16px; font-weight: 600; color: var(--text); margin-bottom: 16px;
}
.bm-option {
  width: 100%; display: flex; align-items: center; gap: 14px;
  padding: 14px 16px; background: var(--surface-3); border: 1px solid var(--border);
  border-radius: 10px; cursor: pointer; transition: border-color 0.15s, background 0.15s;
  margin-bottom: 10px; text-align: left; font-family: inherit; color: var(--text);
}
.bm-option:hover { border-color: var(--accent); background: rgba(99, 102, 241, 0.06); }
.bm-option:disabled { opacity: 0.5; pointer-events: none; }
.bm-drop-zone { border-style: dashed; }
.bm-drop-zone.bm-drag-over { border-color: var(--accent); background: rgba(99, 102, 241, 0.12); }
.bm-option-icon { flex-shrink: 0; color: var(--accent); }
.bm-option-info { min-width: 0; }
.bm-option-label { font-size: 14px; font-weight: 600; margin-bottom: 4px; }
.bm-option-desc { font-size: 11px; color: var(--text-3); line-height: 1.4; }
.bm-cancel {
  width: 100%; padding: 8px; background: none; border: none;
  color: var(--text-3); font-size: 13px; font-family: inherit;
  cursor: pointer; margin-top: 4px; border-radius: 6px;
}
.bm-cancel:hover { color: var(--text-2); background: var(--surface-3); }

.kill-overlay {
  position: fixed; inset: 0; z-index: 1001;
  display: flex; align-items: center; justify-content: center;
  background: rgba(0,0,0,.5);
}
.kill-dialog {
  background: var(--surface-2); border: 1px solid var(--border);
  border-radius: 12px; padding: 24px 28px; min-width: 320px;
  box-shadow: 0 12px 40px rgba(0,0,0,.4);
}
.kill-title {
  font-size: 16px; font-weight: 600; color: var(--text); margin-bottom: 12px;
}
.kill-msg {
  font-size: 13px; color: var(--text-2); margin-bottom: 20px; line-height: 1.5;
}
.kill-actions {
  display: flex; justify-content: flex-end; gap: 10px;
}
.kill-cancel, .kill-confirm {
  padding: 7px 18px; border-radius: 6px; font-size: 13px;
  border: none; cursor: pointer; font-family: inherit;
}
.kill-cancel {
  background: var(--surface); color: var(--text-2); border: 1px solid var(--border);
}
.kill-cancel:hover { background: var(--surface-2); }
.kill-confirm {
  background: var(--danger); color: #fff;
}
.kill-confirm:hover { background: #dc2626; }


/* 瀑布流按钮（排序栏） */
.masonry-popup-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-2);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  transition: background .12s, color .12s, border-color .12s;
  white-space: nowrap;
}
.masonry-popup-btn:hover {
  background: var(--surface-2);
  color: var(--text);
  border-color: var(--accent);
}
.masonry-popup-btn :deep(svg) { width: 14px; height: 14px; }

/* ── 列表行悬浮提示 ── */
.lt-tooltip-popup {
  position: fixed;
  transform: translate(-50%, -100%);
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 11px;
  min-width: 160px;
  max-width: 280px;
  z-index: 8500;
  pointer-events: none;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.55);
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.lt-tt-header { display: flex; align-items: flex-start; gap: 6px; justify-content: space-between; }
.lt-tt-title { font-size: 12px; font-weight: 600; color: var(--text); line-height: 1.4; word-break: break-word; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.lt-tt-type { font-size: 10px; font-weight: 500; color: var(--accent-2); background: rgba(99,102,241,0.12); border: 1px solid rgba(99,102,241,0.2); border-radius: 3px; padding: 1px 5px; flex-shrink: 0; margin-top: 1px; white-space: nowrap; }
.lt-tt-running-row { display: flex; align-items: center; gap: 5px; }
.lt-tt-dot { width: 6px; height: 6px; border-radius: 50%; background: #4ade80; flex-shrink: 0; }
.lt-tt-running { font-size: 11px; color: #4ade80; }
.lt-tt-stats { display: flex; gap: 10px; flex-wrap: wrap; }
.lt-tt-stats span { font-size: 11px; color: var(--text-2); }
.lt-tt-label { font-size: 10px; color: var(--text-3); margin-right: 3px; }
.lt-tt-tags { display: flex; flex-wrap: wrap; gap: 3px; }
.lt-tt-tag { font-size: 10px; background: var(--surface-3); color: var(--accent-2); padding: 1px 5px; border-radius: 3px; border: 1px solid rgba(99,102,241,0.15); }
.lt-tt-tag-more { font-size: 10px; color: var(--text-3); padding: 1px 3px; }
.lt-tt-note { font-size: 11px; color: var(--text-3); line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; border-top: 1px solid var(--border); padding-top: 4px; margin-top: 1px; }
.lt-tt-ai {
  display: flex; align-items: flex-start; gap: 4px;
  font-size: 10px; color: color-mix(in srgb, var(--accent) 70%, var(--text-3));
  line-height: 1.4; border-top: 1px solid var(--border); padding-top: 4px; margin-top: 1px;
}
.lt-tt-ai svg { flex-shrink: 0; margin-top: 1px; }
.lt-tt-ai span { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.lt-tt-ai .ai-hl, .ai-hl {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 15%, transparent);
  border-radius: 2px;
  padding: 0 1px;
  font-weight: 600;
}
</style>
