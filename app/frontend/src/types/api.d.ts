export {}

type ManagedNoteBlock =
  | { id: string; type: 'text'; text: string }
  | { id: string; type: 'image'; src: string; alt?: string; width?: number; align?: 'left' | 'right' | 'inline' }

interface ManagedNoteDocument {
  version: 1
  type: 'ai-cubby-note'
  title: string
  blocks: ManagedNoteBlock[]
  createdAt: number
  updatedAt: number
}

declare global {
  interface Window {
    api: {
      hotkey: {
        get: () => Promise<string>
        set: (accelerator: string, takeover?: boolean) => Promise<boolean>
        status: () => Promise<{ supported: boolean } & Record<'wake' | 'clipboard' | 'pinboard', { accelerator: string; takeover: boolean; mode: 'native' | 'hook' | 'inactive' }>>
      }
      clipboardHotkey: {
        get: () => Promise<string>
        set: (accelerator: string, takeover?: boolean) => Promise<boolean>
      }
      pinboardHotkey: {
        get: () => Promise<string>
        set: (accelerator: string, takeover?: boolean) => Promise<boolean>
      }
      resources: {
        getAll: (type?: string) => Promise<import('../stores/resources').Resource[]>
        getPage: (cursor?: { addedAt: number; rowId: number }) => Promise<{
          resources: import('../stores/resources').Resource[]
          nextCursor: { addedAt: number; rowId: number } | null
        }>
        getById: (id: string) => Promise<import('../stores/resources').Resource | null>
        update: (id: string, data: Partial<import('../stores/resources').Resource>) => Promise<import('../stores/resources').Resource | null>
        remove: (id: string) => Promise<void>
        restore: (resource: import('../stores/resources').Resource) => Promise<import('../stores/resources').Resource | null>
        ignore: (filePath: string, resourceId?: string) => Promise<void>
        add: (data: { type: string; title: string; file_path: string; note?: string }) => Promise<{ resource: import('../stores/resources').Resource; existed: boolean }>
        batchRemove: (ids: string[]) => Promise<number>
        cleanup: (mode: 'all' | 'missing' | 'ignoredMissing') => Promise<{ resources: number; ignored: number }>
        batchUpdate: (ids: string[], data: Partial<import('../stores/resources').Resource>) => Promise<import('../stores/resources').Resource[]>
        batchReplacePath: (oldPrefix: string, newPrefix: string) => Promise<{ count: number; resources: import('../stores/resources').Resource[] }>
        batchIgnore: (filePaths: string[]) => Promise<number>
        batchAdd: (items: Array<{ type: string; title: string; file_path: string; meta?: string }>) => Promise<{ added: import('../stores/resources').Resource[]; existing: import('../stores/resources').Resource[] }>
        getPresetApps: () => Promise<Array<{ type: string; title: string; file_path: string; tags: string[] }>>
        checkHealth: () => Promise<{ checked: number; missing: number; restored: number; relocated: number }>
      }
      documents: {
        create: (request: { kind: 'note' | 'txt' | 'md' | 'csv' | 'docx' | 'xlsx' | 'pptx'; title: string }) => Promise<{ resource: import('../stores/resources').Resource; existed: boolean }>
        readText: (filePath: string) => Promise<string>
        readNote: (resourceId: string) => Promise<{ resource: import('../stores/resources').Resource; note: ManagedNoteDocument }>
        writeNote: (resourceId: string, note: ManagedNoteDocument) => Promise<import('../stores/resources').Resource | null>
        writeText: (filePath: string, content: string) => Promise<import('../stores/resources').Resource | null>
        touch: (resourceId: string, searchQuery?: string) => Promise<import('../stores/resources').Resource | null>
      }
      tags: {
        getAll: () => Promise<Array<{ id: number; name: string }>>
        getForType: (type?: string, sort?: string) => Promise<Array<{ id: number; name: string; count: number }>>
        create: (name: string) => Promise<{ id: number; name: string }>
        remove: (id: number) => Promise<void>
        addToResource: (resourceId: string, tagId: number, source?: string) => Promise<void>
        removeFromResource: (resourceId: string, tagId: number) => Promise<void>
      }
      search: {
        query: (q: string, type?: string) => Promise<import('../stores/resources').Resource[]>
        learned: (q: string, type?: string) => Promise<Array<{ resourceId: string; score: number }>>
        close: (q?: string) => Promise<boolean>
        learningStatus: () => Promise<{ available: boolean; enabled: boolean; count: number; pendingCount: number }>
        setLearningEnabled: (enabled: boolean) => Promise<{ available: boolean; enabled: boolean; count: number; pendingCount: number }>
        clearLearning: () => Promise<{ available: boolean; enabled: boolean; count: number; pendingCount: number }>
        incSearch: () => Promise<void>
      }
      account: {
        status: (force?: boolean) => Promise<{ authenticated: boolean; email: string; tier: string; betaAccess: boolean; checkedAt: number }>
        startLogin: (lang?: string) => Promise<{ authorizationUrl: string; expiresAt: string }>
        pollLogin: () => Promise<{ pending: boolean; status: { authenticated: boolean; email: string; tier: string; betaAccess: boolean; checkedAt: number } }>
        logout: () => Promise<{ authenticated: boolean; email: string; tier: string; betaAccess: boolean; checkedAt: number }>
      }
      agent: {
        editing: (ids: string[]) => void
        trash: (offset: number) => Promise<import('../../../shared/agent').TrashPage>
        restore: (trashIds: string[]) => Promise<boolean>
        onRemoved: (callback: (ids: string[]) => void) => () => void
        onTrashChanged: (callback: () => void) => () => void
        settings: (action?: import('../../../shared/agent').AgentAction) => Promise<import('../../../shared/agent').AgentStatus>
      }
      settings: {
        get: (key: string) => Promise<string | null>
        set: (key: string, value: string) => Promise<void>
        reFetchDirTags: () => Promise<void>
      }
      files: {
        openPath: (filePath: string, meta?: string, resourceId?: string, searchQuery?: string) => Promise<import('../stores/resources').Resource | null>
        openAsAdmin: (filePath: string, resourceId?: string, searchQuery?: string) => Promise<import('../stores/resources').Resource | null>
        openInExplorer: (filePath: string) => Promise<void>
        readImage: (filePath: string, size?: number) => Promise<string | null>
        readFullImage: (filePath: string) => Promise<string | null>
        getAppIcon: (filePath: string) => Promise<string | null>
        saveCover: (resourceId: string, dataUrl: string, userPicked?: boolean) => Promise<string | null>
        pickFile: () => Promise<string | null>
        pickImage: () => Promise<string | null>
        pickFolder: () => Promise<string | null>
        pickMultipleFiles: () => Promise<string[] | null>
        scanDirectory: (dirPath: string) => Promise<Array<{ path: string; name: string; type: string }>>
        listDrives: () => Promise<string[]>
        getKnownFolders: () => Promise<{ desktop: string; downloads: string; documents: string; videos: string; pictures: string; recent: string }>
        diskScan: (roots: string[], types: string[]) => Promise<Array<{ type: string; title: string; file_path: string }>>
        diskScanCancel: () => Promise<void>
        onDiskScanProgress: (callback: (count: number, latest: string) => void) => () => void
        filterGuiExes: (paths: string[]) => Promise<string[]>
        onFilterGuiExesProgress: (callback: (done: number, total: number) => void) => () => void
        onFilterGuiExesRemove: (callback: (path: string) => void) => () => void
      }
      onNewResource: (callback: (entry: object) => void) => () => void
      onResourceBatch: (callback: (entries: object[]) => void) => () => void
      onRunningChange: (callback: (event: { resourceId: string; running: boolean; startTime?: number }) => void) => () => void
      onReload: (callback: () => void) => () => void
      onWake: (callback: () => void) => () => void
      onTrayWake: (callback: () => void) => () => void
      onDrawerImport: (callback: (items: Array<{ type: string; title: string; file_path: string; meta?: string }>) => void) => () => void
      onDropWindowItems: (callback: (items: Array<{ type: string; title: string; file_path: string; meta?: string }>) => void) => () => void
      dropImport: {
        getItems: () => Promise<Array<{ type: string; title: string; file_path: string; meta?: string }>>
        confirm: (items: Array<{ type: string; title: string; file_path: string; meta?: string }>) => Promise<void>
        close: () => Promise<void>
      }
      monitor: {
        listInstalledApps: () => Promise<Array<{ key: string; title: string; appId?: string }>>
        importInstalledApps: (keys: string[]) => Promise<import('../stores/resources').Resource[]>
        scanNow:  () => Promise<import('../stores/resources').Resource[]>
        pause:    () => Promise<void>
        resume:   () => Promise<void>
        running:  () => Promise<Array<{ resourceId: string; startTime: number }>>
        kill:     (resourceId: string) => Promise<void>
      }
      ignoredPaths: {
        getAll: () => Promise<string[]>
        remove: (filePath: string) => Promise<void>
      }
      blockedDirs: {
        getAll: () => Promise<string[]>
        add: (dirPath: string) => Promise<void>
        remove: (dirPath: string) => Promise<void>
      }
      loginItem: {
        get: () => Promise<boolean>
        set: (enable: boolean) => Promise<void>
      }
      app: {
        quit: () => Promise<void>
        setZoom: (factor: number) => void
        getZoom: () => number
        getDbPath: () => Promise<string>
        getDataLocation: () => Promise<{
          rootDir: string
          portableDir: string
          profileDir: string
          dbPath: string
          manifestPath: string
          storageMode: 'portable' | 'userData'
          migratedFromPortable: boolean
        }>
        getVersion: () => Promise<string>
        openUrl: (url: string) => Promise<void>
      }
      pinboard: {
        getAll: () => Promise<any[]>
        add: (id: string) => Promise<void>
        remove: (id: string) => Promise<void>
        batchAdd: (ids: string[]) => Promise<void>
        setOrder: (items: Array<{ id: string; order: number }>) => Promise<void>
        getGroups: () => Promise<any[]>
        createGroup: (id: string, name: string, sortOrder: number) => Promise<any>
        renameGroup: (id: string, name: string) => Promise<void>
        removeGroup: (id: string) => Promise<void>
        setGroupFor: (resourceId: string, groupId: string | null) => Promise<void>
        setGroupOrder: (id: string, order: number) => Promise<void>
        setGroupCollapsed: (id: string, collapsed: boolean) => Promise<void>
      }
      net: {
        fetchJson: (url: string) => Promise<any>
      }
      updater: {
        check: () => Promise<{
          hasUpdate: boolean
          currentVersion: string
          remoteVersion: string
          isNewVersion: boolean
          downloadUrl: string
          assetSize: number
          assetUpdatedAt: string
        }>
        getPending: () => Promise<{
          hasUpdate: boolean
          currentVersion: string
          remoteVersion: string
          isNewVersion: boolean
          downloadUrl: string
          assetSize: number
          assetUpdatedAt: string
        } | null>
        download: () => Promise<void>
        apply: () => Promise<void>
        skip: () => Promise<void>
      }
      onUpdateAvailable: (callback: (info: any) => void) => () => void
      onUpdateProgress: (callback: (percent: number) => void) => () => void
      onDownloadDone: (callback: () => void) => () => void
      onDownloadError: (callback: (msg: string) => void) => () => void
      webpage: {
        fetchFavicon: (url: string) => Promise<string | null>
        fetchTitle: (url: string) => Promise<string | null>
        importChromeBookmarks: () => Promise<Array<{ name: string; url: string; folder: string }>>
        importBrowserBookmarks: () => Promise<Array<{ name: string; url: string; folder: string }>>
        syncBrowserBookmarks: () => Promise<{ added: number; existing: number; skipped: number }>
      }
      masonry: {
        open: (items: Array<{ path: string; title: string }>) => Promise<void>
        getPaths: () => Promise<Array<{ path: string; title: string }>>
        minimize: () => Promise<void>
        close: () => Promise<void>
        onUpdate: (callback: (items: Array<{ path: string; title: string }>) => void) => () => void
      }
      profiles: {
        list: () => Promise<{ active: string; profiles: Array<{ id: string; name: string }> }>
        create: (name: string) => Promise<{ id: string; name: string }>
        delete: (id: string) => Promise<void>
        switch: (id: string) => Promise<void>
      }
      theme: {
        getSmartData: () => Promise<{ accentColor: string }>
        onAccentChanged: (callback: (data: { accentColor: string }) => void) => () => void
      }
    }
  }
}
