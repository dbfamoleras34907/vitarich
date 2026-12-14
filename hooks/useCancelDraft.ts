'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { usePermission } from '@/hooks/usePermission'
import { getErrorMessage } from '@/lib/errorMessage'
import {
  cancelDraftDocument,
  draftCancellationPermissions,
  type DraftDocumentKind,
} from '@/lib/data/mutations/cancelDraftDocument'

export function useCancelDraft(kind: DraftDocumentKind, refresh: () => Promise<void>) {
  const denied = usePermission(draftCancellationPermissions[kind])
  const save = useCallback((id: number) => cancelDraftDocument(kind, id), [kind])
  return useDraftCancellation(save, refresh, denied)
}

export function useDraftCancellation(
  save: (id: number) => Promise<unknown>,
  refresh: (cancelled: boolean) => void | Promise<void>,
  denied: boolean,
  action: 'cancel' | 'void' = 'cancel',
) {
  const active = useRef(false)
  const [busy, setBusy] = useState(false)

  const cancel = useCallback(async (id: number | null, documentNo: string) => {
    if (id === null || denied || active.current) return false

    active.current = true
    setBusy(true)
    let cancelled = false
    try {
      await save(id)
      cancelled = true
      toast.success(`${documentNo} ${action === 'void' ? 'voided' : 'cancelled'}.`)
    } catch (error) {
      toast.error(getErrorMessage(error, action === 'void' ? 'Unable to void this document.' : 'Unable to cancel this draft.'))
    } finally {
      try {
        await refresh(cancelled)
      } catch (error) {
        toast.error(getErrorMessage(error, 'Unable to refresh documents.'))
      } finally {
        active.current = false
        setBusy(false)
      }
    }
    return cancelled
  }, [action, denied, refresh, save])

  return useMemo(() => ({ cancel, denied, busy }), [cancel, denied, busy])
}
