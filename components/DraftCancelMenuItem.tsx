'use client'

import { Ban } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import type { useCancelDraft } from '@/hooks/useCancelDraft'

export function DraftCancelMenuItem({ id, documentNo, status, action }: {
  id: number | null
  documentNo: string
  status: string
  action: ReturnType<typeof useCancelDraft>
}) {
  if (status !== 'Draft') return null

  return (
    <DropdownMenuItem variant="destructive" disabled={id === null || action.denied || action.busy}
      onSelect={() => void action.cancel(id, documentNo)}>
      <Ban className="size-4" />
      Cancel
    </DropdownMenuItem>
  )
}
