import { db } from '@/lib/Supabase/supabaseClient'

export const feedStockInVoidPermission = '/inv/gr/void'

export const draftCancellationPermissions = {
  harvest: '/brd/dr/void',
  cleanup: '/brd/cu/void',
  goods_issue: '/inv/gi/edit',
  goods_receipt: feedStockInVoidPermission,
  inventory_transfer: '/inv/it/edit',
  doc_placement: '/inv/doc-receiving/void',
  vaccination_meds: '/vnm/void',
  feed_farm_transfer: '/brd/feed-farm-transfer/edit',
} as const

export type DraftDocumentKind = keyof typeof draftCancellationPermissions

export async function voidFeedStockIn(id: number, action: 'cancel' | 'void' = 'void') {
  const { error } = await db.rpc('void_feed_stock_in', { p_id: id, p_action: action })
  if (error) throw error
}

export async function cancelDraftDocument(kind: DraftDocumentKind, id: number) {
  if (kind === 'goods_receipt') return voidFeedStockIn(id, 'cancel')

  const managed = kind === 'doc_placement' || kind === 'vaccination_meds' || kind === 'feed_farm_transfer'
  const { error } = await db.rpc(managed ? 'cancel_managed_draft' : 'cancel_inventory_draft', {
    p_kind: kind,
    p_id: id,
  })
  if (error) throw error
}
