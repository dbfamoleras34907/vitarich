'use client'

import { DraftCancelMenuItem } from '@/components/DraftCancelMenuItem'
import { useCancelDraft } from '@/hooks/useCancelDraft'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { addDays, format } from 'date-fns'
import {
  Copy,
  Eye,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Undo2,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import BroilerCycleHistoryFilter from '@/components/broiler/BroilerCycleHistoryFilter'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import Breadcrumb from '@/lib/Breadcrumb'
import { usePermission } from '@/hooks/usePermission'
import { useSidebar } from '@/lib/sidebar/SidebarProvider'
import { getInventoryStatusBadgeClass } from '@/app/inv/statusStyles'
import { formatNumber } from '@/lib/utils/numberFormat'
import {
  GoodsReceipt,
  getGoodsReceipts,
  reverseGoodsReceipt,
} from './api'
import type { GoodsReceiptDateField } from './api'
import type { CombinedTransactionHistoryProps } from '@/lib/types/combinedTransaction'

type GoodsReceiptTableRow = Record<string, unknown> & {
  id: number | null
  grNo: string
  vendor: string
  farmName: string
  receiveDate: string
  createdDate: string
  totalReceived: number
  goodReceived: number
  doaReceived: number
  rejectReceived: number
  shortCount: number
  status: string
  createdBy: string
  assignedTa: string
  cycleReference: string
  receipt: GoodsReceipt
}

export default function GoodsReceiveHistory({
  embedded = false,
  autoLoad = true,
  dateFrom: controlledDateFrom,
  dateTo: controlledDateTo,
  onDateFromChange,
  onDateToChange,
  refreshToken,
  historyHeader,
}: CombinedTransactionHistoryProps = {}) {
  const router = useRouter()
  const { setCollapsed } = useSidebar()
  const canView = usePermission('/inv/doc-receiving/view')
  const canInsert = usePermission('/inv/doc-receiving/insert')
  const canVoid = !usePermission('/inv/doc-receiving/void')
  const [receipts, setReceipts] = useState<GoodsReceipt[]>([])
  const [loading, setLoading] = useState(autoLoad)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [farmId, setFarmId] = useState<string | number>('')
  const [internalDateFrom, setInternalDateFrom] = useState(() => format(addDays(new Date(), -30), 'yyyy-MM-dd'))
  const [internalDateTo, setInternalDateTo] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const dateFrom = controlledDateFrom ?? internalDateFrom
  const dateTo = controlledDateTo ?? internalDateTo
  const setDateFrom = onDateFromChange ?? setInternalDateFrom
  const setDateTo = onDateToChange ?? setInternalDateTo
  const [dateField, setDateField] = useState<GoodsReceiptDateField>(embedded ? 'receiveDate' : 'createdDate')
  const [cycleNumber, setCycleNumber] = useState('')
  const [reverseTarget, setReverseTarget] = useState<GoodsReceipt | null>(null)
  const [reversing, setReversing] = useState(false)
  const handledRefreshToken = useRef(refreshToken)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      setReceipts(await getGoodsReceipts({
        limit: 100,
        farmId: farmId || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        dateField,
        cycleNumber,
      }))
    } catch (error) {
      toast.error(error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
        ? error.message : 'Unable to load DOC Placement records. Please try again.')
    } finally {
      setHasLoaded(true)
      setLoading(false)
    }
  }, [cycleNumber, dateField, dateFrom, dateTo, farmId])

  const handleReverse = async () => {
    if (!reverseTarget?.id || reverseTarget.status !== 'Posted' || !canVoid) return

    setReversing(true)
    try {
      await reverseGoodsReceipt(reverseTarget.id)
      toast('DOC Placement reversed successfully.')
      setReverseTarget(null)
      await refresh()
    } catch (error) {
      toast.error(error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
        ? error.message : 'Unable to reverse DOC Placement.')
    } finally {
      setReversing(false)
    }
  }

  useEffect(() => {
    router.prefetch('/inv/doc-receiving/new')
    if (!autoLoad) return
    const timer = window.setTimeout(() => {
      refresh()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [autoLoad, refresh, router])

  useEffect(() => {
    if (refreshToken === undefined || refreshToken === handledRefreshToken.current) return
    handledRefreshToken.current = refreshToken
    void refresh()
  }, [refresh, refreshToken])

  const rows = useMemo<GoodsReceiptTableRow[]>(
    () =>
      receipts.map(receipt => {
        const summary = receipt.receivingSummary ?? { total: 0, good: 0, doa: 0, reject: 0, shortCount: 0 }

        return {
          id: receipt.id,
          grNo: receipt.grNo,
          vendor: receipt.vendor || '-',
          farmName: receipt.farmName || '-',
          receiveDate: receipt.receiveDate,
          createdDate: receipt.createdAt ? format(new Date(receipt.createdAt), 'yyyy-MM-dd') : '-',
          totalReceived: summary.total,
          goodReceived: summary.good,
          doaReceived: summary.doa,
          rejectReceived: summary.reject,
          shortCount: summary.shortCount,
          status: receipt.status,
          createdBy: receipt.createdByName || '—',
          assignedTa: receipt.assignedTaLabel || 'Farm unavailable',
          cycleReference: receipt.cycleReferences?.join(', ') || '—',
          receipt,
        }
      }),
    [receipts],
  )

  const draftAction = useCancelDraft('doc_placement', refresh)
  const columns = useMemo<Column<GoodsReceiptTableRow>[]>(
    () => [
      {
        key: 'grNo', label: 'DOC Placement No.', render: row => (
          <>
            <span className='bg-sidebar-accent p-1 px-2 font-semibold rounded-md'>{row.grNo}</span>
          </>
        )

      },
      { key: 'createdDate', label: 'Created Date' },
      { key: 'receiveDate', label: 'Date Received' },
      { key: 'vendor', label: 'Vendor' },
      { key: 'farmName', label: 'Farm' },
      { key: 'totalReceived', label: 'Total', align: 'right', render: row => formatNumber(row.totalReceived) },
      { key: 'goodReceived', label: 'Good', align: 'right', render: row => formatNumber(row.goodReceived) },
      { key: 'doaReceived', label: 'DAO', align: 'right', render: row => formatNumber(row.doaReceived) },
      { key: 'rejectReceived', label: 'Reject', align: 'right', render: row => formatNumber(row.rejectReceived) },
      { key: 'shortCount', label: 'Short Count', align: 'right', render: row => formatNumber(row.shortCount) },
      {
        key: 'status',
        label: 'Status',
        render: row => (
          <span className={getInventoryStatusBadgeClass(row.status) + 'h-3' }>
            {row.status}
          </span>
        ),
        align: "center"
      },
      { key: 'createdBy', label: 'Created by', width: 150, render: row => <span className="block max-w-36 truncate" title={row.createdBy}>{row.createdBy}</span> },
      { key: 'assignedTa', label: 'Assigned TA', width: 180, render: row => <span className="block max-w-44 truncate" title={row.assignedTa}>{row.assignedTa}</span> },
      { key: 'cycleReference', label: 'Cycle #', render: row => <span className="text-xs">{row.cycleReference}</span> },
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
                size="xs"
                className="h-5"
                type="button"
                variant="outline"
                disabled={row.id === null || (canView && canInsert && (row.status !== 'Draft' || draftAction.denied))}
                aria-label={`Open actions for ${row.grNo}`}
                onClick={event => event.stopPropagation()}
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40" onClick={event => event.stopPropagation()}>
              <DropdownMenuItem
                disabled={canView}
                onClick={event => {
                  event.stopPropagation()
                  if (row.id === null || canView) return
                  router.push(`/inv/doc-receiving/post?id=${row.id}`)
                }}
              >
                <Eye className="size-4" />
                View
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={!canVoid || row.receipt.status !== 'Posted' || reversing}
                onClick={event => {
                  event.stopPropagation()
                  if (!canVoid || row.receipt.status !== 'Posted' || reversing) return
                  setReverseTarget(row.receipt)
                }}
              >
                <Undo2 className="size-4" />
                Reverse
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={canInsert}
                onClick={event => {
                  event.stopPropagation()
                  if (row.id === null || canInsert) return
                  router.push(`/inv/doc-receiving/new?duplicateId=${row.id}`)
                }}
              >
                <Copy className="size-4" />
                Duplicate
              </DropdownMenuItem>
              <DraftCancelMenuItem id={row.id} documentNo={row.grNo} status={row.status} action={draftAction} />
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [canInsert, canView, canVoid, draftAction, reversing, router],
  )

  const openNewGoodsReceipt = () => {
    setCollapsed(true)
    router.push('/inv/doc-receiving/new')
  }

  const Shell = embedded ? 'div' : PageShell

  return (
    <Shell className={embedded ? 'min-w-0 space-y-3' : undefined}>
      {!embedded && <PageHeader>
        <Breadcrumb
          FirstPreviewsPageName="Inventory"
          CurrentPageName="DOC Placement"
        />

        <PageHeaderActions>
            <Button variant="outline" size="sm" onClick={refresh} disabled={loading}>
              <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Loading...' : 'Refresh'}
            </Button>
          <Button type="button" size="sm" onClick={openNewGoodsReceipt} disabled={canInsert}>
            <Plus className="size-4" />
            New DOC Placement
          </Button>
        </PageHeaderActions>
      </PageHeader>}

      <div className="space-y-3 ">
        <div className={embedded ? 'rounded-md border bg-white dark:bg-black' : undefined}>
          {embedded && historyHeader}
          <div className={`grid gap-2 p-3 ${embedded
            ? 'grid-cols-2 border-t md:grid-cols-[repeat(5,minmax(0,320px))_auto]'
            : 'rounded-md border bg-white md:grid-cols-[minmax(220px,320px)_180px_180px_180px_180px] dark:bg-black'}`}>
          <div className={embedded ? 'col-start-1 row-start-1 w-full max-w-[320px] md:col-auto md:row-auto' : undefined}>
            <DefaultFarmComboBox
              label="Farm"
              value={farmId}
              valueKey="id"
              setValue={setFarmId}
            />
          </div>

          <div className={`space-y-2 ${embedded ? 'col-start-1 row-start-2 w-full max-w-[320px] md:col-auto md:row-auto' : ''}`}>
            <Label htmlFor="doc-receiving-date-from">From Date</Label>
            <Input
              id="doc-receiving-date-from"
              type="date"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={event => setDateFrom(event.target.value)}
            />
          </div>

          <div className={`space-y-2 ${embedded ? 'col-start-2 row-start-2 w-full max-w-[320px] justify-self-end md:col-auto md:row-auto md:justify-self-stretch' : ''}`}>
            <Label htmlFor="doc-receiving-date-to">To Date</Label>
            <Input
              id="doc-receiving-date-to"
              type="date"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={event => setDateTo(event.target.value)}
            />
          </div>

          <div className={`space-y-2 ${embedded ? 'col-start-2 row-start-1 w-full max-w-[320px] justify-self-end md:col-auto md:row-auto md:justify-self-stretch' : ''}`}>
            <Label htmlFor="doc-receiving-date-field">Search Date By</Label>
            <Select value={dateField} onValueChange={value => setDateField(value as GoodsReceiptDateField)}>
              <SelectTrigger id="doc-receiving-date-field" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="receiveDate">Received Date</SelectItem>
                <SelectItem value="createdDate">Created Date</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className={embedded ? 'col-start-1 row-start-3 w-full max-w-[320px] md:col-auto md:row-auto' : undefined}>
            <BroilerCycleHistoryFilter
              id="doc-receiving-cycle-number"
              farmIdentifier={farmId || null}
              value={cycleNumber}
              onValueChange={setCycleNumber}
            />
          </div>

          {embedded && (
            <div className="col-start-2 row-start-3 flex w-full max-w-[320px] items-end justify-end justify-self-end md:col-auto md:row-auto">
              <Button className="w-full md:w-auto" variant="outline" size="sm" onClick={refresh} disabled={loading}>
                <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
                {loading ? 'Loading...' : 'Refresh'}
              </Button>
            </div>
          )}
          </div>
        </div>

        <DynamicTable
          actionsFirst
          loading={loading}
          initialFilters={[]}
          title="DOC Placement"
          description={`${rows.length} DOC placement document(s)`}
          columns={columns}
          data={rows}
          rowKey={row => row.id ?? row.grNo}
          searchPlaceholder="Search DOC placement documents..."
          emptyMessage={embedded && !hasLoaded ? 'Click Refresh to load historical data' : 'No DOC placement documents found'}
          noResultsMessage="No matching DOC placement documents found"
          onRowClick={row => {
            if (row.id !== null && !canView) router.push(`/inv/doc-receiving/post?id=${row.id}`)
          }}
        />
      </div>

      <Dialog open={reverseTarget !== null} onOpenChange={open => !reversing && !open && setReverseTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reverse this DOC Placement?</DialogTitle>
            <DialogDescription>
              This will create reversal inventory postings and mark {reverseTarget?.grNo ?? 'this document'} as Reversed. The action is blocked only if removing this placement would make its consolidated inventory negative.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={reversing}>Cancel</Button>
            </DialogClose>
            <Button type="button" variant="destructive" onClick={handleReverse} disabled={reversing || !canVoid}>
              <Undo2 className="size-4" />
              {reversing ? 'Reversing...' : 'Confirm Reverse'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Shell>
  )
}
