'use client'

import { DraftCancelMenuItem } from '@/components/DraftCancelMenuItem'
import { useCancelDraft, useDraftCancellation } from '@/hooks/useCancelDraft'
import { voidFeedStockIn } from '@/lib/data/mutations/cancelDraftDocument'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { addDays, format } from 'date-fns'
import {
  Ban,
  Copy,
  Eye,
  MoreHorizontal,
  Plus,
  RefreshCw,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import DynamicTable, { Column } from '@/components/ui/DataTableV2'
import { PageHeader, PageHeaderActions, PageShell } from '@/components/ui/page-layout'
import DefaultFarmComboBox from '@/app/components/DefaultFarmComboBox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Breadcrumb from '@/lib/Breadcrumb'
import { useSidebar } from '@/lib/sidebar/SidebarProvider'
import { getInventoryStatusBadgeClass } from '@/app/inv/statusStyles'
import type { GoodsReceipt } from './api'
import { getGoodsReceipts, getReceiptItemSummary } from './listApi'

type GoodsReceiptTableRow = Record<string, unknown> & {
  id: number | null
  grNo: string
  itemDescription: string
  vendor: string
  farmName: string
  receiveDate: string
  createdDate: string
  returnedQty: number
  balanceQty: number
  status: string
  receipt: GoodsReceipt
}

export default function GoodsReceiveHistory() {
  const router = useRouter()
  const { setCollapsed } = useSidebar()
  const [receipts, setReceipts] = useState<GoodsReceipt[]>([])
  const [loading, setLoading] = useState(true)
  const [farmId, setFarmId] = useState<string | number>('')
  const [dateFrom, setDateFrom] = useState(() => format(addDays(new Date(), -30), 'yyyy-MM-dd'))
  const [dateTo, setDateTo] = useState(() => format(new Date(), 'yyyy-MM-dd'))

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      setReceipts(await getGoodsReceipts({
        limit: 100,
        farmId: farmId || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      }))
    } catch (error) {
      toast.error(error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
        ? error.message : 'Unable to load Goods Receipt records. Please try again.')
    } finally {
      setLoading(false)
    }
  }, [dateFrom, dateTo, farmId])

  useEffect(() => {
    router.prefetch('/inv/gr/new')
    const timer = window.setTimeout(() => {
      refresh()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [refresh, router])

  const rows = useMemo<GoodsReceiptTableRow[]>(
    () =>
      receipts.map(receipt => {
        const receivedQty = receipt.lines.reduce((sum, line) => sum + Number(line.baseQty || 0), 0)
        const returnedQty = receipt.lines.reduce((sum, line) => sum + Number(line.returnedQty || 0), 0)

        return {
          id: receipt.id,
          grNo: receipt.grNo,
          itemDescription: getReceiptItemSummary(receipt),
          vendor: receipt.vendor || '-',
          farmName: receipt.farmName || '-',
          receiveDate: receipt.receiveDate,
          createdDate: receipt.createdAt ? format(new Date(receipt.createdAt), 'yyyy-MM-dd') : '-',
          returnedQty,
          balanceQty: receipt.status === 'Reversed' || receipt.status === 'Cancelled' ? 0 : receivedQty - returnedQty,
          status: receipt.status,
          receipt,
        }
      }),
    [receipts],
  )

  const draftAction = useCancelDraft('goods_receipt', refresh)
  const voidAction = useDraftCancellation(voidFeedStockIn, refresh, draftAction.denied, 'void')
  const columns = useMemo<Column<GoodsReceiptTableRow>[]>(
    () => [
      {
        key: 'grNo', label: 'GR No.', render: row => (
          <>
            <span className='bg-sidebar-accent p-1 px-2 font-semibold rounded-md'>{row.grNo}</span>
          </>
        )

      },
      { key: 'itemDescription', label: 'Item Description' },
      { key: 'vendor', label: 'Vendor' },
      { key: 'farmName', label: 'Farm' },
      { key: 'receiveDate', label: 'Date Received' },
      { key: 'createdDate', label: 'Created Date' },
      // { key: 'returnedQty', label: 'Returned Qty', align: 'right' },
      { key: 'balanceQty', label: 'Balance Qty', align: 'center' },
      {
        key: 'status',
        label: 'Status',
        render: row => (
          <span className={getInventoryStatusBadgeClass(row.status)}>
            {row.status}
          </span>
        ),
        align: "center"
      },
      {
        key: 'action',
        label: 'Action',
        type: 'button',
        sortable: false,
        searchable: false,
        render: row => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="icon"
                variant="outline"
                disabled={row.id === null}
                aria-label={`Open actions for ${row.grNo}`}
                onClick={event => event.stopPropagation()}
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40" onClick={event => event.stopPropagation()}>
              <DropdownMenuItem
                onClick={event => {
                  event.stopPropagation()
                  if (row.id === null) return
                  router.push(`/inv/gr/post?id=${row.id}`)
                }}
              >
                <Eye className="size-4" />
                View
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={event => {
                  event.stopPropagation()
                  if (row.id === null) return
                  router.push(`/inv/gr/new?duplicateId=${row.id}`)
                }}
              >
                <Copy className="size-4" />
                Duplicate
              </DropdownMenuItem>
              {!draftAction.denied && (
                <DraftCancelMenuItem id={row.id} documentNo={row.grNo} status={row.status} action={draftAction} />
              )}
              {!voidAction.denied && row.status === 'Posted' && (
                <DropdownMenuItem
                  variant="destructive"
                  disabled={voidAction.busy}
                  onSelect={() => void voidAction.cancel(row.id, row.grNo)}
                >
                  <Ban className="size-4" />
                  Void
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [draftAction, router, voidAction],
  )

  const openNewGoodsReceipt = () => {
    setCollapsed(true)
    router.push('/inv/gr/new')
  }

  return (
    <PageShell>
      <PageHeader>
        <Breadcrumb
          FirstPreviewsPageName="Inventory"
          CurrentPageName="Feed Stock In"
        />

        <PageHeaderActions>
            <Button variant="outline" size="sm" onClick={refresh} disabled={loading}>
              <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Loading...' : 'Refresh'}
            </Button>
          <Button type="button" size="sm" onClick={openNewGoodsReceipt}>
            <Plus className="size-4" />
            Add Feeds Inventory
          </Button>
        </PageHeaderActions>
      </PageHeader>

      <div className="space-y-3">
        <div className="grid gap-2 rounded-md border bg-muted/30 p-3 md:grid-cols-[minmax(220px,320px)_180px_180px]">
          <DefaultFarmComboBox
            label="Farm"
            value={farmId}
            valueKey="id"
            setValue={setFarmId}
          />

          <div className="space-y-2">
            <Label htmlFor="gr-date-from">Created Date From</Label>
            <Input
              id="gr-date-from"
              type="date"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={event => setDateFrom(event.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="gr-date-to">Created Date To</Label>
            <Input
              id="gr-date-to"
              type="date"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={event => setDateTo(event.target.value)}
            />
          </div>
        </div>

        <DynamicTable
          actionsFirst
          loading={loading}
          initialFilters={[]}
          title="Feed Stock In"
          description={`${rows.length} goods receipt(s)`}
          columns={columns}
          data={rows}
          rowKey={row => row.id ?? row.grNo}
          searchPlaceholder="Search goods receipts..."
          emptyMessage="No goods receipts found"
          noResultsMessage="No matching goods receipts found"
          onRowClick={row => {
            if (row.id !== null) router.push(`/inv/gr/post?id=${row.id}`)
          }}
        />
      </div>
    </PageShell>
  )
}
