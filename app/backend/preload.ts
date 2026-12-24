import { contextBridge, ipcRenderer, webFrame } from 'electron'

// Debug log → main process terminal
contextBridge.exposeInMainWorld('__debugLog', (...args: unknown[]) => {
  ipcRenderer.send('debug:log', ...args)
})

// 清理渲染进程内部缓存（图片解码缓存等）+ 主进程缩略图缓存
contextBridge.exposeInMainWorld('__clearRendererCache', () => {
  webFrame.clearCache()
  ipcRenderer.invoke('cache:clear')
})

// 暴露给渲染进程的 API（类型安全）
contextBridge.exposeInMainWorld('api', {
  // 资源 CRUD
  resources: {
    getAll: (type?: string) => ipcRenderer.invoke('resources:getAll', type),
    getPage: (cursor?: { addedAt: number; rowId: number }) => ipcRenderer.invoke('resources:getPage', cursor),
    getById: (id: string) => ipcRenderer.invoke('resources:getById', id),
    update: (id: string, data: object) => ipcRenderer.invoke('resources:update', id, data),
    remove: (id: string) => ipcRenderer.invoke('resources:remove', id),
    restore: (resource: object) => ipcRenderer.invoke('resources:restore', resource),
    ignore: (filePath: string, resourceId?: string) => ipcRenderer.invoke('resources:ignore', filePath, resourceId),
    add: (data: object) => ipcRenderer.invoke('resources:add', data),
    batchRemove: (ids: string[]): Promise<number> => ipcRenderer.invoke('resources:batchRemove', ids),
    cleanup: (mode: 'all' | 'missing' | 'ignoredMissing'): Promise<{ resources: number; ignored: number }> =>
      ipcRenderer.invoke('resources:cleanup', mode),
    batchUpdate: (ids: string[], data: object): Promise<any[]> => ipcRenderer.invoke('resources:batchUpdate', ids, data),
    batchReplacePath: (oldPrefix: string, newPrefix: string): Promise<{ count: number; resources: any[] }> =>
      ipcRenderer.invoke('resources:batchReplacePath', oldPrefix, newPrefix),
    batchIgnore: (filePaths: string[]): Promise<number> => ipcRenderer.invoke('resources:batchIgnore', filePaths),
    batchAdd: (items: Array<{ type: string; title: string; file_path: string; meta?: string }>): Promise<{ added: any[]; existing: any[] }> =>
      ipcRenderer.invoke('resources:batchAdd', items),
    getPresetApps: (): Promise<Array<{ type: string; title: string; file_path: string; tags: string[] }>> =>
      ipcRenderer.invoke('resources:getPresetApps'),
    checkHealth: (): Promise<{ checked: number; missing: number; restored: number; relocated: number }> =>
      ipcRenderer.invoke('resources:checkHealth'),
  },

  // 标签
  documents: {
    create: (request: { kind: 'note' | 'txt' | 'md' | 'csv' | 'docx' | 'xlsx' | 'pptx'; title: string }): Promise<{ resource: any; existed: boolean }> =>
      ipcRenderer.invoke('documents:create', request),
    readText: (filePath: string): Promise<string> => ipcRenderer.invoke('documents:readText', filePath),
    readNote: (resourceId: string): Promise<{ resource: any; note: any }> => ipcRenderer.invoke('documents:readNote', resourceId),
    writeNote: (resourceId: string, note: any): Promise<any | null> =>
      ipcRenderer.invoke('documents:writeNote', resourceId, note),
    writeText: (filePath: string, content: string): Promise<any | null> =>
      ipcRenderer.invoke('documents:writeText', filePath, content),
    touch: (resourceId: string, searchQuery?: string): Promise<any | null> => ipcRenderer.invoke('documents:touch', resourceId, searchQuery),
  },

  tags: {
    getAll: () => ipcRenderer.invoke('tags:getAll'),
    getForType: (type?: string, sort?: string) => ipcRenderer.invoke('tags:getForType', type, sort),
    create: (name: string) => ipcRenderer.invoke('tags:create', name),
    remove: (id: number) => ipcRenderer.invoke('tags:remove', id),
    touch: (id: number) => ipcRenderer.invoke('tags:touch', id),
    addToResource: (resourceId: string, tagId: number, source?: string) =>
      ipcRenderer.invoke('tags:addToResource', resourceId, tagId, source),
    batchAssign: (assignments: Array<{ resourceId: string; tagNames: string[] }>, source?: string): Promise<boolean> =>
      ipcRenderer.invoke('tags:batchAssign', assignments, source),
    removeFromResource: (resourceId: string, tagId: number) =>
      ipcRenderer.invoke('tags:removeFromResource', resourceId, tagId),
    getAllForManage: (): Promise<Array<{ id: number; name: string; pinned: number }>> =>
      ipcRenderer.invoke('tags:getAllForManage'),
    update: (id: number, name: string): Promise<boolean> =>
      ipcRenderer.invoke('tags:update', id, name),
    pin: (id: number, pinned: number): Promise<boolean> =>
      ipcRenderer.invoke('tags:pin', id, pinned),
  },

  // 隐私模式
  privacy: {
    getMode: (): Promise<boolean> => ipcRenderer.invoke('privacy:getMode'),
    setMode: (enabled: boolean): Promise<boolean> => ipcRenderer.invoke('privacy:setMode', enabled),
    onChange: (callback: (enabled: boolean) => void) => {
      const handler = (_e: any, enabled: boolean) => callback(enabled)
      ipcRenderer.on('privacy:modeChanged', handler)
      return () => ipcRenderer.removeListener('privacy:modeChanged', handler)
    },
    setResourcePrivate: (id: string, isPrivate: boolean): Promise<any> =>
      ipcRenderer.invoke('resources:setPrivate', id, isPrivate),
    batchSetPrivate: (ids: string[], isPrivate: boolean): Promise<boolean> =>
      ipcRenderer.invoke('resources:batchSetPrivate', ids, isPrivate),
  },

  // 音乐元数据
  music: {
    autoTag: (resourceId: string, filePath: string): Promise<Array<{ id: number; name: string }>> =>
      ipcRenderer.invoke('music:autoTag', resourceId, filePath),
  },

  // 搜索
  search: {
    query: (q: string, type?: string) => ipcRenderer.invoke('search:query', q, type),
    learned: (q: string, type?: string): Promise<Array<{ resourceId: string; score: number }>> => ipcRenderer.invoke('search:learned', q, type),
    close: (q?: string): Promise<boolean> => ipcRenderer.invoke('search:close', q),
    learningStatus: (): Promise<{ available: boolean; enabled: boolean; count: number; pendingCount: number }> => ipcRenderer.invoke('search:learningStatus'),
    setLearningEnabled: (enabled: boolean): Promise<{ available: boolean; enabled: boolean; count: number; pendingCount: number }> => ipcRenderer.invoke('search:setLearningEnabled', enabled),
    clearLearning: (): Promise<{ available: boolean; enabled: boolean; count: number; pendingCount: number }> => ipcRenderer.invoke('search:clearLearning'),
    incSearch: () => ipcRenderer.invoke('search:incSearch'),
  },

  account: {
    status: (force?: boolean): Promise<{ authenticated: boolean; email: string; tier: string; betaAccess: boolean; checkedAt: number }> => ipcRenderer.invoke('account:status', force),
    startLogin: (lang?: string): Promise<{ authorizationUrl: string; expiresAt: string }> => ipcRenderer.invoke('account:startLogin', lang),
    pollLogin: (): Promise<{ pending: boolean; status: { authenticated: boolean; email: string; tier: string; betaAccess: boolean; checkedAt: number } }> => ipcRenderer.invoke('account:pollLogin'),
    logout: (): Promise<{ authenticated: boolean; email: string; tier: string; betaAccess: boolean; checkedAt: number }> => ipcRenderer.invoke('account:logout'),
  },

  // 设置
  agent: {
    editing: (ids: string[]) => ipcRenderer.send('agent:editing', ids),
    trash: (offset: number) => ipcRenderer.invoke('agent:trash', offset),
    restore: (trashIds: string[]) => ipcRenderer.invoke('agent:restore', trashIds),
    onRemoved: (callback: (ids: string[]) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, ids: string[]) => callback(ids)
      ipcRenderer.on('agent:removed', listener)
      return () => ipcRenderer.removeListener('agent:removed', listener)
    },
    onTrashChanged: (callback: () => void) => {
      ipcRenderer.on('agent:trash-changed', callback)
      return () => ipcRenderer.removeListener('agent:trash-changed', callback)
    },
    settings: (action?: import('../shared/agent').AgentAction) => ipcRenderer.invoke('agent:settings', action)
  },
  settings: {
    get: (key: string) => ipcRenderer.invoke('settings:get', key),
    set: (key: string, value: string) => ipcRenderer.invoke('settings:set', key, value),
    reFetchDirTags: () => ipcRenderer.invoke('settings:reFetchDirTags')
  },

  // 文件操作
  files: {
    openPath: (filePath: string, meta?: string, resourceId?: string, searchQuery?: string) => ipcRenderer.invoke('files:openPath', filePath, meta, resourceId, searchQuery),
    openAsAdmin: (filePath: string, resourceId?: string, searchQuery?: string) => ipcRenderer.invoke('files:openAsAdmin', filePath, resourceId, searchQuery),
    openInExplorer: (filePath: string) => ipcRenderer.invoke('files:openInExplorer', filePath),
    resolveDropped: (paths: string[]): Promise<Array<{ type: string; title: string; file_path: string; meta?: string }>> =>
      ipcRenderer.invoke('files:resolveDropped', paths),
    readImage: (filePath: string, size?: number): Promise<string | null> => ipcRenderer.invoke('files:readImage', filePath, size),
    readFullImage: (filePath: string): Promise<string | null> => ipcRenderer.invoke('files:readFullImage', filePath),
    getAppIcon: (filePath: string, force?: boolean): Promise<string | null> => ipcRenderer.invoke('files:getAppIcon', filePath, force),
    saveCover: (resourceId: string, dataUrl: string, userPicked?: boolean): Promise<string | null> => ipcRenderer.invoke('files:saveCover', resourceId, dataUrl, userPicked),
    pickFile: (): Promise<string | null> => ipcRenderer.invoke('files:pickFile'),
    pickImage: (): Promise<string | null> => ipcRenderer.invoke('files:pickImage'),
    pickFolder: (): Promise<string | null> => ipcRenderer.invoke('files:pickFolder'),
    pickMultipleFiles: (): Promise<string[] | null> => ipcRenderer.invoke('files:pickMultipleFiles'),
    scanDirectory: (dirPath: string): Promise<Array<{ path: string; name: string; type: string }>> =>
      ipcRenderer.invoke('files:scanDirectory', dirPath),
    listDrives: (): Promise<string[]> => ipcRenderer.invoke('files:listDrives'),
    getKnownFolders: (): Promise<{ desktop: string; downloads: string; documents: string }> =>
      ipcRenderer.invoke('files:getKnownFolders'),
    diskScan: (roots: string[], types: string[]): Promise<Array<{ type: string; title: string; file_path: string }>> =>
      ipcRenderer.invoke('files:diskScan', roots, types),
    diskScanCancel: (): Promise<void> => ipcRenderer.invoke('files:diskScanCancel'),
    onDiskScanProgress: (callback: (count: number, latest: string) => void) => {
      const handler = (_e: any, count: number, latest: string) => callback(count, latest)
      ipcRenderer.on('files:diskScanProgress', handler)
      return () => ipcRenderer.removeListener('files:diskScanProgress', handler)
    },
    filterGuiExes: (paths: string[]): Promise<string[]> => ipcRenderer.invoke('files:filterGuiExes', paths),
    onFilterGuiExesProgress: (callback: (done: number, total: number) => void) => {
      const handler = (_e: any, done: number, total: number) => callback(done, total)
      ipcRenderer.on('files:filterGuiExesProgress', handler)
      return () => ipcRenderer.removeListener('files:filterGuiExesProgress', handler)
    },
    onFilterGuiExesRemove: (callback: (path: string) => void) => {
      const handler = (_e: any, path: string) => callback(path)
      ipcRenderer.on('files:filterGuiExesRemove', handler)
      return () => ipcRenderer.removeListener('files:filterGuiExesRemove', handler)
    },
  },

  // 监听主进程推送的新资源
  onNewResource: (callback: (entry: object) => void) => {
    ipcRenderer.on('resource:new', (_event, entry) => callback(entry))
    return () => ipcRenderer.removeAllListeners('resource:new')
  },
  onResourceBatch: (callback: (entries: object[]) => void) => {
    const handler = (_event: unknown, entries: object[]) => callback(entries)
    ipcRenderer.on('resource:batch', handler)
    return () => ipcRenderer.removeListener('resource:batch', handler)
  },

  // 通知前端重新加载全量资源（如标签可见性设置变更时）
  onReload: (callback: () => void) => {
    ipcRenderer.on('resources:reload', () => callback())
    return () => ipcRenderer.removeAllListeners('resources:reload')
  },

  // 快捷键唤起窗口 → 聚焦搜索框
  onWake: (callback: () => void) => {
    ipcRenderer.on('window:wake', () => callback())
    return () => ipcRenderer.removeAllListeners('window:wake')
  },

  // 托盘点击唤起窗口
  onTrayWake: (callback: () => void) => {
    ipcRenderer.on('window:trayWake', () => callback())
    return () => ipcRenderer.removeAllListeners('window:trayWake')
  },

  // 快捷面板快捷键触发
  onOpenPinboard: (callback: () => void) => {
    ipcRenderer.on('window:openPinboard', () => callback())
    return () => ipcRenderer.removeAllListeners('window:openPinboard')
  },

  // 监听进程运行状态变化
  onRunningChange: (callback: (event: { resourceId: string; running: boolean; startTime?: number }) => void) => {
    ipcRenderer.on('resource:running', (_event, data) => callback(data))
    return () => ipcRenderer.removeAllListeners('resource:running')
  },

  // 悬浮小抽屉拖入文件
  onDrawerImport: (callback: (items: Array<{ type: string; title: string; file_path: string; meta?: string }>) => void) => {
    ipcRenderer.on('drawer:import', (_event, items) => callback(items))
    return () => ipcRenderer.removeAllListeners('drawer:import')
  },

  // 独立导入窗口
  onDropWindowItems: (callback: (items: Array<{ type: string; title: string; file_path: string; meta?: string }>) => void) => {
    ipcRenderer.on('dropWindow:items', (_event, items) => callback(items))
    return () => ipcRenderer.removeAllListeners('dropWindow:items')
  },
  dropImport: {
    getItems: (): Promise<Array<{ type: string; title: string; file_path: string; meta?: string }>> =>
      ipcRenderer.invoke('dropImport:getItems'),
    confirm: (items: Array<{ type: string; title: string; file_path: string; meta?: string }>) =>
      ipcRenderer.invoke('dropImport:confirm', items),
    close: () => ipcRenderer.invoke('dropImport:close'),
  },

  // 监听控制
  monitor: {
    listInstalledApps: () => ipcRenderer.invoke('monitor:listInstalledApps'),
    importInstalledApps: (keys: string[]) => ipcRenderer.invoke('monitor:importInstalledApps', keys),
    scanNow:  () => ipcRenderer.invoke('monitor:scanNow'),
    pause:    () => ipcRenderer.invoke('monitor:pause'),
    resume:   () => ipcRenderer.invoke('monitor:resume'),
    running:  (): Promise<Array<{ resourceId: string; startTime: number }>> => ipcRenderer.invoke('monitor:running'),
    kill:     (resourceId: string): Promise<void> => ipcRenderer.invoke('monitor:kill', resourceId),
  },

  // 忽略列表
  ignoredPaths: {
    getAll: (): Promise<string[]> => ipcRenderer.invoke('ignoredPaths:getAll'),
    remove: (filePath: string): Promise<void> => ipcRenderer.invoke('ignoredPaths:remove', filePath)
  },

  // 黑名单目录
  blockedDirs: {
    getAll: (): Promise<string[]> => ipcRenderer.invoke('blockedDirs:getAll'),
    add: (dirPath: string): Promise<void> => ipcRenderer.invoke('blockedDirs:add', dirPath),
    remove: (dirPath: string): Promise<void> => ipcRenderer.invoke('blockedDirs:remove', dirPath),
  },

  // 开机自启
  loginItem: {
    get: (): Promise<boolean> => ipcRenderer.invoke('loginItem:get'),
    set: (enable: boolean): Promise<void> => ipcRenderer.invoke('loginItem:set', enable)
  },

  // 唤醒快捷键
  hotkey: {
    get: (): Promise<string> => ipcRenderer.invoke('hotkey:get'),
    set: (accelerator: string, takeover?: boolean): Promise<boolean> => ipcRenderer.invoke('hotkey:set', accelerator, takeover),
    status: () => ipcRenderer.invoke('hotkey:status'),
  },

  // 剪贴板快捷键
  clipboardHotkey: {
    get: (): Promise<string> => ipcRenderer.invoke('clipboard:getHotkey'),
    set: (accelerator: string, takeover?: boolean): Promise<boolean> => ipcRenderer.invoke('clipboard:setHotkey', accelerator, takeover),
  },

  // 快捷面板快捷键
  pinboardHotkey: {
    get: (): Promise<string> => ipcRenderer.invoke('pinboard:getHotkey'),
    set: (accelerator: string, takeover?: boolean): Promise<boolean> => ipcRenderer.invoke('pinboard:setHotkey', accelerator, takeover),
  },

  // 窗口控制（自定义标题栏）
  win: {
    minimize:    (): Promise<void> => ipcRenderer.invoke('window:minimize'),
    maximize:    (): Promise<boolean> => ipcRenderer.invoke('window:maximize'),
    close:       (): Promise<void> => ipcRenderer.invoke('window:close'),
    isMaximized: (): Promise<boolean> => ipcRenderer.invoke('window:isMaximized'),
    toggleAlwaysOnTop: (): Promise<boolean> => ipcRenderer.invoke('window:toggleAlwaysOnTop'),
    isAlwaysOnTop: (): Promise<boolean> => ipcRenderer.invoke('window:isAlwaysOnTop'),
    onMaximizeChange: (callback: (maximized: boolean) => void) => {
      ipcRenderer.on('window:maximizeChange', (_e, val) => callback(val))
      return () => ipcRenderer.removeAllListeners('window:maximizeChange')
    }
  },

  // 应用控制 + 缩放（webFrame 在 preload 上下文中直接可用）
  app: {
    quit: (): Promise<void> => ipcRenderer.invoke('app:quit'),
    setZoom: (factor: number): void => webFrame.setZoomFactor(factor),
    getZoom: (): number => webFrame.getZoomFactor(),
    getDbPath: (): Promise<string> => ipcRenderer.invoke('app:getDbPath'),
    getDataLocation: (): Promise<{
      rootDir: string
      portableDir: string
      profileDir: string
      dbPath: string
      manifestPath: string
      storageMode: 'portable' | 'userData'
      migratedFromPortable: boolean
    }> => ipcRenderer.invoke('app:getDataLocation'),
    getVersion: (): Promise<string> => ipcRenderer.invoke('app:getVersion'),
    openUrl: (url: string): Promise<void> => ipcRenderer.invoke('app:openUrl', url),
    setTitle: (title: string): Promise<void> => ipcRenderer.invoke('app:setTitle', title),
    openDebugConsole: (): Promise<void> => ipcRenderer.invoke('app:openDebugConsole'),
    getCustomIcon: (): Promise<string | null> => ipcRenderer.invoke('app:getCustomIcon'),
    pickIcon: (): Promise<void> => ipcRenderer.invoke('app:pickIcon'),
    clearIcon: (): Promise<void> => ipcRenderer.invoke('app:clearIcon'),
    onIconChanged: (callback: (dataUrl: string | null) => void) => {
      ipcRenderer.on('app:iconChanged', (_e, dataUrl) => callback(dataUrl))
      return () => ipcRenderer.removeAllListeners('app:iconChanged')
    },
  },

  // Quick Panel
  pinboard: {
    getAll: (): Promise<any[]> => ipcRenderer.invoke('pinboard:getAll'),
    add: (id: string): Promise<void> => ipcRenderer.invoke('pinboard:add', id),
    remove: (id: string): Promise<void> => ipcRenderer.invoke('pinboard:remove', id),
    batchAdd: (ids: string[]): Promise<void> => ipcRenderer.invoke('pinboard:batchAdd', ids),
    batchRemove: (ids: string[]): Promise<void> => ipcRenderer.invoke('pinboard:batchRemove', ids),
    setOrder: (items: Array<{ id: string; order: number }>): Promise<void> => ipcRenderer.invoke('pinboard:setOrder', items),
    getGroups: (): Promise<any[]> => ipcRenderer.invoke('pinboard:getGroups'),
    createGroup: (id: string, name: string, sortOrder: number): Promise<any> => ipcRenderer.invoke('pinboard:createGroup', id, name, sortOrder),
    renameGroup: (id: string, name: string): Promise<void> => ipcRenderer.invoke('pinboard:renameGroup', id, name),
    removeGroup: (id: string): Promise<void> => ipcRenderer.invoke('pinboard:removeGroup', id),
    setGroupFor: (resourceId: string, groupId: string | null): Promise<void> => ipcRenderer.invoke('pinboard:setGroupFor', resourceId, groupId),
    setGroupOrder: (id: string, order: number): Promise<void> => ipcRenderer.invoke('pinboard:setGroupOrder', id, order),
    setGroupCollapsed: (id: string, collapsed: boolean): Promise<void> => ipcRenderer.invoke('pinboard:setGroupCollapsed', id, collapsed),
  },
  // 主进程代理 HTTP（避免渲染进程 CORS/CSP 限制）
  net: {
    fetchJson: (url: string): Promise<any> => ipcRenderer.invoke('net:fetchJson', url),
  },
  // 自动更新
  updater: {
    check:       (channel?: 'stable' | 'beta'): Promise<any> => ipcRenderer.invoke('updater:check', channel),
    getPending:  (): Promise<any> => ipcRenderer.invoke('updater:getPending'),
    download:    (): Promise<any> => ipcRenderer.invoke('updater:download'),
    apply:       (): Promise<void> => ipcRenderer.invoke('updater:apply'),
    skip:        (): Promise<void> => ipcRenderer.invoke('updater:skip'),
    forceUpdate: (channel?: 'stable' | 'beta'): Promise<void> => ipcRenderer.invoke('updater:forceUpdate', channel),
    getChangelog: (): Promise<Array<{ tag: string; name: string; body: string; publishedAt: string }>> =>
      ipcRenderer.invoke('updater:changelog'),
  },
  onUpdateAvailable: (callback: (info: any) => void) => {
    const handler = (_e: any, info: any) => callback(info)
    ipcRenderer.on('updater:update-available', handler)
    return () => ipcRenderer.removeListener('updater:update-available', handler)
  },
  onUpdateProgress: (callback: (percent: number) => void) => {
    const handler = (_e: any, percent: number) => callback(percent)
    ipcRenderer.on('updater:progress', handler)
    return () => ipcRenderer.removeListener('updater:progress', handler)
  },
  onDownloadDone: (callback: () => void) => {
    const handler = () => callback()
    ipcRenderer.on('updater:download-done', handler)
    return () => ipcRenderer.removeListener('updater:download-done', handler)
  },
  onDownloadError: (callback: (msg: string) => void) => {
    const handler = (_e: any, msg: string) => callback(msg)
    ipcRenderer.on('updater:download-error', handler)
    return () => ipcRenderer.removeListener('updater:download-error', handler)
  },

  // 网页资源
  webpage: {
    fetchFavicon: (url: string): Promise<string | null> => ipcRenderer.invoke('webpage:fetchFavicon', url),
    fetchTitle: (url: string): Promise<string | null> => ipcRenderer.invoke('webpage:fetchTitle', url),
    importChromeBookmarks: (): Promise<Array<{ name: string; url: string; folder: string }>> =>
      ipcRenderer.invoke('webpage:importChromeBookmarks'),
    importBrowserBookmarks: (): Promise<Array<{ name: string; url: string; folder: string }>> =>
      ipcRenderer.invoke('webpage:importBrowserBookmarks'),
    syncBrowserBookmarks: (): Promise<{ added: number; existing: number; skipped: number }> =>
      ipcRenderer.invoke('webpage:syncBrowserBookmarks'),
    importBookmarksHtml: (): Promise<Array<{ name: string; url: string; folder: string }>> =>
      ipcRenderer.invoke('webpage:importBookmarksHtml'),
    parseBookmarksHtml: (filePath: string): Promise<Array<{ name: string; url: string; folder: string }>> =>
      ipcRenderer.invoke('webpage:parseBookmarksHtml', filePath),
  },

  // 瀑布流窗口
  masonry: {
    open: (items: Array<{ path: string; title: string }>): Promise<void> => ipcRenderer.invoke('masonry:open', items),
    getPaths: (): Promise<Array<{ path: string; title: string }>> => ipcRenderer.invoke('masonry:getPaths'),
    minimize: (): Promise<void> => ipcRenderer.invoke('masonry:minimize'),
    close: (): Promise<void> => ipcRenderer.invoke('masonry:close'),
    onUpdate: (callback: (items: Array<{ path: string; title: string }>) => void) => {
      ipcRenderer.on('masonry:update', (_e, items) => callback(items))
      return () => ipcRenderer.removeAllListeners('masonry:update')
    },
  },

  // 主题
  theme: {
    getSmartData: (): Promise<{ accentColor: string }> =>
      ipcRenderer.invoke('theme:smart:getData'),
    onAccentChanged: (callback: (data: { accentColor: string }) => void) => {
      const handler = (_e: any, data: { accentColor: string }) => callback(data)
      ipcRenderer.on('theme:accent-changed', handler)
      return () => ipcRenderer.removeListener('theme:accent-changed', handler)
    },
  },

  // 配置文件（多数据库）
  profiles: {
    list: (): Promise<{ active: string; profiles: Array<{ id: string; name: string }> }> =>
      ipcRenderer.invoke('profiles:list'),
    create: (name: string): Promise<{ id: string; name: string }> =>
      ipcRenderer.invoke('profiles:create', name),
    delete: (id: string): Promise<void> =>
      ipcRenderer.invoke('profiles:delete', id),
    switch: (id: string): Promise<void> =>
      ipcRenderer.invoke('profiles:switch', id),
  },

  // AI 语义搜索
  ai: {
    getStatus: (): Promise<string> =>
      ipcRenderer.invoke('ai:getStatus'),
    enable: (): Promise<void> =>
      ipcRenderer.invoke('ai:enable'),
    disable: (): Promise<void> =>
      ipcRenderer.invoke('ai:disable'),
    search: (query: string, topK?: number): Promise<Array<{ resourceId: string; score: number; chunkText: string }>> =>
      ipcRenderer.invoke('ai:search', query, topK),
    getContentStatus: (resourceId: string): Promise<{ status: string; isTruncated: boolean } | null> =>
      ipcRenderer.invoke('ai:getContentStatus', resourceId),
    isModelInstalled: (): Promise<boolean> => ipcRenderer.invoke('ai:isModelInstalled'),
    reindex: (): Promise<void> => ipcRenderer.invoke('ai:reindex'),
    pauseIndex: (): Promise<void> => ipcRenderer.invoke('ai:pauseIndex'),
    resumeIndex: (): Promise<void> => ipcRenderer.invoke('ai:resumeIndex'),
    isIndexPaused: (): Promise<boolean> => ipcRenderer.invoke('ai:isIndexPaused'),
    getIndexInfo: (resourceId: string): Promise<{
      metadataText: string | null
      hasMetadataEmbedding: boolean
      contentStatus: string
      contentPreview: string | null
      contentTruncated: boolean
      wordCount: number
      contentChunks: number
    }> => ipcRenderer.invoke('ai:getIndexInfo', resourceId),
    onStatusChange: (callback: (status: string) => void) => {
      const handler = (_e: any, s: string) => callback(s)
      ipcRenderer.on('ai:statusChange', handler)
      return () => ipcRenderer.removeListener('ai:statusChange', handler)
    },
    onProgress: (callback: (p: { stage: string; percent: number }) => void) => {
      const handler = (_e: any, p: { stage: string; percent: number }) => callback(p)
      ipcRenderer.on('ai:progress', handler)
      return () => ipcRenderer.removeListener('ai:progress', handler)
    },
  },
})
