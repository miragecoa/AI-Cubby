export type AgentAction = 'enable' | 'disable' | 'allow' | 'restrict' | 'repair' | 'allow-write' | 'allow-delete'
export interface AgentStatus {
  enabled: boolean
  readLibrary: boolean
  writeLibrary: boolean
  deleteLibrary: boolean
  problem?: 'conflict' | 'unavailable'
  mcpConfig?: string
}
export interface TrashItem {
  trashId: string
  id: string
  title: string
  type: string
  deletedAt: number
}
export interface TrashPage {
  items: TrashItem[]
  nextOffset: number | null
}
