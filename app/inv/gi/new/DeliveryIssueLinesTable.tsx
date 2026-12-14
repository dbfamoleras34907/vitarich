import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { ListPlus, Loader2, PackageCheck, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { formatBroilerCycleNumbers } from '@/lib/data/repositories/broilerIssueCycles'

import SearchableDropdown from '@/lib/SearchableDropdown'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Items, WarehouseData } from '@/lib/types'
import { GoodsIssue, GoodsIssueLine, GoodsIssueOnHandBatch } from '../api'
import { GoodsIssueFlockCardInfo } from './api'
import { UomConversionOption, UomGroupOption } from '@/app/inv/gr/new/api'
import styles from './DeliveryIssueLinesTable.module.css'
import { DELIVERY_COLUMNS, calculateHarvestAlw, parseDeliveryPaste, type DeliveryPasteRow } from './deliverySpreadsheet'
import { useTableCopyDown } from '@/hooks/useTableCopyDown'
import type { DeliveryPasteKey } from './deliverySpreadsheet'
import { TableCopyDownCell } from '@/components/ui/TableCopyDownCell'
import { calculateBirdAgeFromPlacementDate } from '@/app/brd/fc/age'
import CleanupTypeAllocationSheet from './CleanupTypeAllocationSheet'
import { cleanupAllocationMatchesLine, cleanupLineGroupQuantity } from '@/lib/functions/cleanupTypeAllocations'

const COPY_COLUMNS = DELIVERY_COLUMNS.flatMap(([, key]) => key ? [key] : [])

const getGrowingBodyWeightForAge = (
  info: GoodsIssueFlockCardInfo | null | undefined,
  age: number | null | undefined,
) => age == null ? null : info?.bodyWeightsByAge[String(age)] ?? null

const getAutomaticHarvestAge = (
  info: GoodsIssueFlockCardInfo | null | undefined,
  deliveredDate: string | null | undefined,
) => calculateBirdAgeFromPlacementDate(info?.placementDate ?? '', deliveredDate ?? '')

type LineFlockCardState = {
  loading: boolean
  info: GoodsIssueFlockCardInfo | null
}

export type CleanupTypeAllocationRequest = {
  id: number
  groupKey: string
  message: string
}

type DeliveryIssueLinesTableProps = {
  issue: GoodsIssue
  warehouseLabel: string
  farmWarehouses: WarehouseData[]
  buildingNameReferences?: WarehouseData[]
  loadingBuildings?: boolean
  loadingBatchOptions: Record<string, boolean>
  batchOptions: Record<string, GoodsIssueOnHandBatch[]>
  lineFlockCardInfo: Record<string, LineFlockCardState>
  loadingLinePlacementBatches: Record<string, boolean>
  activeDocumentIsPosted: boolean
  allowBuildingSelection?: boolean
  lockCycleCloseout?: boolean
  allowLockedRowDelete?: boolean
  showLineRemarks?: boolean
  quantityLabel?: string
  bodyWeightLabel?: string
  showTsDrNumber?: boolean
  excelAppearance?: boolean
  showQuantityAllocationWarnings?: boolean
  showOnHandQuantity?: boolean
  showRemainingOnHand?: boolean
  showVariance?: boolean
  lockedQuantityEditable?: boolean
  allowDuplicateBuildings?: boolean
  enableMobileLineModal?: boolean
  enableCleanupTypeAllocations?: boolean
  cleanupTypeAllocationRequest?: CleanupTypeAllocationRequest | null
  onCleanupTypeAllocationRequestHandled?: () => void
  canEdit?: boolean
  showTransportFields?: boolean
  reallocatingQuantities?: boolean
  onReallocateQuantities?: () => Promise<void>
  onPasteRows?: (rows: DeliveryPasteRow[], startRow: number) => Promise<void>
  enableCopyDown?: boolean
  getAllocationGroupKey: (line: GoodsIssueLine) => string
  getItemsForLine: (line: GoodsIssueLine) => Items[]
  itemNeedsBatch: (line: GoodsIssueLine) => boolean
  lineHasPlacementBatchOptions: (line: GoodsIssueLine) => boolean
  batchOptionKey: (line: Pick<GoodsIssueLine, 'itemCode' | 'fromWarehouseCode'>) => string
  getBatchOptionsForLine: (line: GoodsIssueLine) => GoodsIssueOnHandBatch[]
  getTotalBatchOnHandForLine: (line: GoodsIssueLine) => number
  getRemainingOnHandForLine: (line: GoodsIssueLine) => number
  canOpenBatchSelector: (line: Pick<GoodsIssueLine, 'id' | 'itemCode' | 'fromWarehouseCode'>) => boolean
  selectLineWarehouse: (line: GoodsIssueLine, value: string) => Promise<void>
  selectItem: (line: GoodsIssueLine, value: string) => Promise<void>
  openBatchSelector: (line: GoodsIssueLine) => void
  updateLine: (id: GoodsIssueLine['id'], changes: Partial<GoodsIssueLine>) => void
  onTransferQuantityChange: (line: GoodsIssueLine, requestedAltQty: number) => void
  setIssue: Dispatch<SetStateAction<GoodsIssue | null>>
  newLine: () => GoodsIssueLine
  calculateBaseQty: (altQty: number, altUom: string, groupCode: string) => number
  getGroupUoms: (groupCode: string) => UomConversionOption[]
  getSelectedGroup: (groupCode: string) => UomGroupOption | undefined
  numberValue: (value: string) => number
  formatQuantity: (value: number) => string
}

export default function DeliveryIssueLinesTable({
  issue,
  warehouseLabel,
  farmWarehouses,
  buildingNameReferences,
  loadingBuildings = false,
  loadingBatchOptions,
  batchOptions,
  lineFlockCardInfo,
  loadingLinePlacementBatches,
  activeDocumentIsPosted,
  lockCycleCloseout = false,
  allowBuildingSelection = false,
  allowLockedRowDelete = false,
  showLineRemarks = false,
  quantityLabel = 'To Transfer',
  bodyWeightLabel = 'Weight g',
  showTsDrNumber = false,
  excelAppearance = false,
  showQuantityAllocationWarnings = true,
  showOnHandQuantity = true,
  showRemainingOnHand = false,
  showVariance = false,
  lockedQuantityEditable = false,
  allowDuplicateBuildings = false,
  enableMobileLineModal = false,
  enableCleanupTypeAllocations = false,
  cleanupTypeAllocationRequest = null,
  onCleanupTypeAllocationRequestHandled,
  canEdit = true,
  showTransportFields = false,
  reallocatingQuantities = false,
  onReallocateQuantities,
  onPasteRows,
  enableCopyDown = false,
  getAllocationGroupKey,
  getItemsForLine,
  itemNeedsBatch,
  lineHasPlacementBatchOptions,
  batchOptionKey,
  getBatchOptionsForLine,
  getTotalBatchOnHandForLine,
  getRemainingOnHandForLine,
  canOpenBatchSelector,
  selectLineWarehouse,
  selectItem,
  openBatchSelector,
  updateLine,
  onTransferQuantityChange,
  setIssue,
  newLine,
  calculateBaseQty,
  getGroupUoms,
  getSelectedGroup,
  numberValue,
  formatQuantity,
}: DeliveryIssueLinesTableProps) {
  const [quantityDrafts, setQuantityDrafts] = useState<Record<string, string>>({})
  const [pasting, setPasting] = useState(false)
  const [mobileLineGroupKey, setMobileLineGroupKey] = useState<string | null>(null)
  const [mobileLineSnapshot, setMobileLineSnapshot] = useState<GoodsIssueLine[] | null>(null)
  const [mobileLineIsNew, setMobileLineIsNew] = useState(false)
  const [cleanupTypeGroupKey, setCleanupTypeGroupKey] = useState<string | null>(null)
  const [cleanupTypeValidationMessage, setCleanupTypeValidationMessage] = useState('')
  const spreadsheetEnabled = excelAppearance && showTransportFields && Boolean(onPasteRows)
  const allocationGroups = useMemo(() => {
    const groups = new Map<string, GoodsIssueLine[]>()
    issue.lines.forEach(line => {
      const key = getAllocationGroupKey(line)
      const group = groups.get(key) ?? []
      group.push(line)
      groups.set(key, group)
    })
    return Array.from(groups.values())
  }, [issue.lines, getAllocationGroupKey])
  const cleanupTypeGroup = cleanupTypeGroupKey == null
    ? null
    : allocationGroups.find(group => getAllocationGroupKey(group[0]) === cleanupTypeGroupKey) ?? null
  const cleanupTypeLine = cleanupTypeGroup?.[0] ?? null
  const cleanupTypeTargetQuantity = cleanupTypeGroup ? cleanupLineGroupQuantity(cleanupTypeGroup) : 0
  const cleanupTypeAllocations = cleanupTypeLine
    ? (issue.cleanupTypeAllocations ?? []).filter(allocation => cleanupAllocationMatchesLine(allocation, cleanupTypeLine))
    : []

  useEffect(() => {
    if (!cleanupTypeAllocationRequest) return
    const matchingGroup = allocationGroups.find(group =>
      getAllocationGroupKey(group[0]) === cleanupTypeAllocationRequest.groupKey,
    )
    if (!matchingGroup) return

    setCleanupTypeValidationMessage(cleanupTypeAllocationRequest.message)
    setCleanupTypeGroupKey(cleanupTypeAllocationRequest.groupKey)
    onCleanupTypeAllocationRequestHandled?.()
  }, [
    allocationGroups,
    cleanupTypeAllocationRequest,
    getAllocationGroupKey,
    onCleanupTypeAllocationRequestHandled,
  ])
  const copyDisabled = !spreadsheetEnabled || !enableCopyDown || pasting
    || activeDocumentIsPosted || issue.status !== 'Draft'
  const canCopyCell = (key: DeliveryPasteKey, group: GoodsIssueLine[]) => {
    if (copyDisabled) return false
    const line = group[0]
    if (key === 'fromWarehouseCode') return !lockCycleCloseout
    if (key === 'itemCode') return !lockCycleCloseout
      && !lineFlockCardInfo[String(line.id)]?.loading && !loadingLinePlacementBatches[String(line.id)]
    if (key === 'requestedAltQty') return !lockCycleCloseout || lockedQuantityEditable
    if (key === 'altUom') return !lockCycleCloseout && Boolean(line.baseUom) && group.length === 1
    if (key === 'batchNumber') return !lockCycleCloseout && canOpenBatchSelector(line)
      && (itemNeedsBatch(line) || lineHasPlacementBatchOptions(line))
    return true
  }
  const copyDown = useTableCopyDown({
    rows: allocationGroups,
    columns: COPY_COLUMNS,
    disabled: copyDisabled,
    isEditable: canCopyCell,
    getValue: (key, group) => {
      if (key === 'requestedAltQty') return group[0].requestedAltQty ?? group.reduce((sum, line) => sum + line.altQty, 0)
      if (key === 'batchNumber') return group.filter(line => line.batchNumber)
        .map(line => `${line.batchNumber} (${line.altQty})`).join('; ')
      return group[0][key] ?? ''
    },
    onCopy: async (key, targets, value) => {
      if (!onPasteRows) return
      const startRow = allocationGroups.indexOf(targets[0])
      const endRow = allocationGroups.indexOf(targets[targets.length - 1])
      const selected = new Set(targets)
      const rows = allocationGroups.slice(startRow, endRow + 1)
        .map(group => selected.has(group) ? { [key]: String(value ?? '') } : {})
      try {
        setPasting(true)
        await onPasteRows(rows, startRow)
        setQuantityDrafts({})
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Unable to copy down delivery cells.')
      } finally { setPasting(false) }
    },
  })
  const copyCellProps = (row: number, key: DeliveryPasteKey) => ({
    canCopyDown: row < allocationGroups.length - 1 && canCopyCell(key, allocationGroups[row]),
    onCopyDown: (sourceValue?: unknown) => copyDown.copyToBottom(row, COPY_COLUMNS.indexOf(key), sourceValue),
  })
  const showHarvestWeight = issue.triggeredBy === 'BR-DR'
  const requiredMark = showTransportFields ? <span className="text-red-600">*</span> : null
  const excelColumnWidths = [
    38, ...(spreadsheetEnabled ? [130] : []), 180, 140, 84, 60, 80, 220, 110,
    ...(showHarvestWeight ? [130, 90] : []),
    ...(showVariance ? [110] : []),
    220, 80,
    ...(showTsDrNumber ? [120] : []),
    ...(showOnHandQuantity ? [120] : []),
    ...(showTransportFields ? [180, 130, 150, 190, 100] : []),
    ...(showLineRemarks ? [180] : []),
    ...(enableCleanupTypeAllocations ? [126] : [38]),
  ]

  const updateAllocationGroup = (allocationGroupKey: string, changes: Partial<GoodsIssueLine>) => {
    setIssue(current => current ? {
      ...current,
      lines: current.lines.map(candidate =>
        getAllocationGroupKey(candidate) === allocationGroupKey
          ? { ...candidate, ...changes }
          : candidate,
      ),
    } : current)
  }

  const openMobileLineEditor = (line: GoodsIssueLine, isNew = false) => {
    setMobileLineSnapshot(issue.lines.map(candidate => ({ ...candidate })))
    setMobileLineGroupKey(getAllocationGroupKey(line))
    setMobileLineIsNew(isNew)
  }

  const addMobileLine = () => {
    const line = newLine()
    setIssue(current => current ? { ...current, lines: [...current.lines, line] } : current)
    setMobileLineSnapshot(issue.lines.map(candidate => ({ ...candidate })))
    setMobileLineGroupKey(getAllocationGroupKey(line))
    setMobileLineIsNew(true)
  }

  const closeMobileLineEditor = (save: boolean) => {
    if (!save && mobileLineSnapshot) {
      setIssue(current => current ? { ...current, lines: mobileLineSnapshot } : current)
    }
    setMobileLineGroupKey(null)
    setMobileLineSnapshot(null)
    setMobileLineIsNew(false)
  }

  const saveMobileLineEditor = () => {
    if (!mobileLine) return
    if (!mobileLine.fromWarehouseCode) {
      toast.error(`Select a ${warehouseLabel.toLowerCase()}.`)
      return
    }
    if (!mobileLine.itemCode) {
      toast.error('Select an item.')
      return
    }
    if (!showVariance && mobileQuantity < 1) {
      toast.error(`${quantityLabel} must be at least 1.`)
      return
    }
    if (!mobileLine.altUom) {
      toast.error('Select a UOM.')
      return
    }
    if ((itemNeedsBatch(mobileLine) || lineHasPlacementBatchOptions(mobileLine)) && !mobileBatchSummary) {
      toast.error('Select a batch.')
      return
    }
    if (showTransportFields && (!mobileLine.deliveredDate || !mobileLine.haulerName?.trim()
      || !mobileLine.plateNumber?.trim() || !mobileLine.destination?.trim()
      || !mobileLine.liveSalesCustomerName?.trim() || mobileLine.truckSeal === null || mobileLine.truckSeal === undefined)) {
      toast.error('Complete the required delivery and transport details.')
      return
    }
    closeMobileLineEditor(true)
  }

  const mobileLine = mobileLineGroupKey
    ? issue.lines.find(line => getAllocationGroupKey(line) === mobileLineGroupKey) ?? null
    : null
  const mobileFlockState = mobileLine ? lineFlockCardInfo[String(mobileLine.id)] : undefined
  const mobileItems = mobileLine ? getItemsForLine(mobileLine) : []
  const mobileQuantity = mobileLine
    ? mobileLine.requestedAltQty ?? issue.lines
      .filter(line => getAllocationGroupKey(line) === mobileLineGroupKey)
      .reduce((sum, line) => sum + Number(line.altQty || 0), 0)
    : 0
  const mobileBatchSummary = mobileLine
    ? issue.lines.filter(line => getAllocationGroupKey(line) === mobileLineGroupKey && line.batchNumber)
      .map(line => `${line.batchNumber} (${formatQuantity(line.altQty)})`).join(', ')
    : ''

  return (
    <>
    {enableMobileLineModal && issue.status === 'Draft' && (
      <div className="flex justify-end border-b bg-muted/20 p-2 md:hidden">
        <Button type="button" size="sm" onClick={addMobileLine}>
          <Plus className="size-4" /> Add Line
        </Button>
      </div>
    )}
    {spreadsheetEnabled && <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
      <p className="text-xs text-muted-foreground">Right-click an editable cell and choose Copy down, or press Ctrl+Down, to fill the rows below. Paste Excel cells to add extra rows automatically. Dates: YYYY-MM-DD or M/D/YYYY.</p>
      <div className="flex flex-wrap items-center gap-2">
        {onReallocateQuantities && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!canEdit || issue.status !== 'Draft' || pasting || reallocatingQuantities}
            onClick={() => void onReallocateQuantities()}
          >
            {reallocatingQuantities
              ? <Loader2 className="size-4 animate-spin" />
              : <RefreshCw className="size-4" />}
            Re-Allocate Quantity
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" disabled={reallocatingQuantities} onClick={async () => {
        try {
          const { default: writeXlsxFile } = await import('write-excel-file/browser')
          const groups = new Map<string, GoodsIssueLine[]>()
          issue.lines.forEach(line => groups.set(getAllocationGroupKey(line), [...(groups.get(getAllocationGroupKey(line)) ?? []), line]))
          const rows = Array.from(groups.values()).map((lines, index) => {
            const line = lines[0]
            const info = lineFlockCardInfo[String(line.id)]?.info
            const harvestAge = issue.status === 'Draft'
              ? getAutomaticHarvestAge(info, line.deliveredDate)
              : line.harvestAge
            return [index + 1, line.deliveredDate ?? '', line.fromWarehouseCode, line.flockCardNo ?? info?.cardNo ?? '', formatBroilerCycleNumbers(line.cycleMask ? line : info ?? {}), harvestAge ?? '', line.averageLiveWeight ?? getGrowingBodyWeightForAge(info, harvestAge) ?? '', line.itemCode,
              line.requestedAltQty ?? lines.reduce((sum, entry) => sum + entry.altQty, 0),
              line.netLiveWeight ?? '', calculateHarvestAlw(line.netLiveWeight, line.requestedAltQty ?? lines.reduce((sum, entry) => sum + entry.altQty, 0))?.toFixed(3) ?? '',
              lines.filter(entry => entry.batchNumber).map(entry => `${entry.batchNumber} (${entry.altQty})`).join('; '),
              line.altUom, line.tsDrNo ?? '', getRemainingOnHandForLine(line), line.haulerName ?? '', line.plateNumber ?? '', line.destination ?? '', line.liveSalesCustomerName ?? '', line.truckSeal ?? '']
              .map(value => ({ value: String(value) }))
          })
          await writeXlsxFile([{
            sheet: 'Delivery Lines',
            data: [DELIVERY_COLUMNS.map(([value, key]) => ({ value, fontWeight: 'bold' as const, backgroundColor: key ? '#1C1917' : '#57534E', textColor: '#FFFFFF' })), ...rows],
            columns: DELIVERY_COLUMNS.map(([label]) => ({ width: Math.max(14, label.length + 4) })),
            stickyRowsCount: 1,
          }, {
            sheet: 'Instructions',
            data: [
              ['Paste the Delivery Lines worksheet into the table, including headers to map columns by name.'],
              ['Without headers, paste starting at the matching table cell. Extra rows are created automatically.'],
              ['Gray headers are calculated/read-only; pasted values in these columns are ignored.'],
              ['Dates: YYYY-MM-DD or M/D/YYYY. Building and Item: exact code, name, or Code - Name.'],
              ['Batch: one exact batch number, or Batch (Quantity); Batch (Quantity) for multiple allocations. Leave blank to use the configured batch selection behavior.'],
              ['Destination: Dressing Plant or Live Sales. Put the plant/customer name in Destination Details.'],
            ].map(row => row.map(value => ({ value, wrap: true }))),
            columns: [{ width: 110 }],
          }], { fontFamily: 'Arial', fontSize: 10 }).toFile(`${issue.giNo || 'delivery'}-lines.xlsx`)
        } catch (error) {
          toast.error(error instanceof Error ? error.message : 'Unable to export delivery lines.')
        }
        }}>Export Table</Button>
      </div>
    </div>}
    <fieldset disabled={pasting} className="min-w-0 border-0 p-0">
    <div className={excelAppearance ? styles.sheet : 'overflow-x-auto'} aria-busy={pasting}>
      <table
        onPaste={spreadsheetEnabled ? async event => {
          if (issue.status !== 'Draft' || pasting) { event.preventDefault(); return }
          const cell = (event.target as HTMLElement).closest('td')
          const row = cell?.parentElement as HTMLTableRowElement | null
          if (!cell || !row || !onPasteRows) return
          const text = event.clipboardData.getData('text/plain')
          event.preventDefault()
          try {
            setPasting(true)
            await onPasteRows(parseDeliveryPaste(text, cell.cellIndex), row.sectionRowIndex)
            setQuantityDrafts({})
          } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Unable to paste delivery rows.')
          } finally { setPasting(false) }
        } : undefined}
        onKeyDown={spreadsheetEnabled ? event => {
          if (event.key !== 'Enter' && !event.key.startsWith('Arrow')) return
          const target = event.target as HTMLElement
          if (target.tagName !== 'INPUT' || (target as HTMLInputElement).type === 'date') return
          const input = target as HTMLInputElement
          if (event.key === 'ArrowLeft' && input.selectionStart !== 0) return
          if (event.key === 'ArrowRight' && input.selectionEnd !== input.value.length) return
          const cell = target.closest('td')
          const row = cell?.parentElement as HTMLTableRowElement | null
          if (!cell || !row) return
          const vertical = ['Enter', 'ArrowUp', 'ArrowDown'].includes(event.key)
          const step = event.key === 'ArrowUp' || event.key === 'ArrowLeft' || (event.key === 'Enter' && event.shiftKey) ? -1 : 1
          const nextRow = vertical ? row.parentElement?.children[row.sectionRowIndex + step] as HTMLTableRowElement | undefined : row
          const next = nextRow?.cells[cell.cellIndex + (vertical ? 0 : step)]?.querySelector<HTMLElement>('input:not(:disabled), button:not(:disabled), select:not(:disabled)')
          if (next) { event.preventDefault(); next.focus() }
        } : undefined}
        aria-label="Issue Lines"
        className={`${showTransportFields ? (showTsDrNumber ? 'min-w-[2660px]' : 'min-w-[2500px]') : showLineRemarks ? (showOnHandQuantity ? 'min-w-[1740px]' : showVariance ? 'min-w-[1700px]' : 'min-w-[1580px]') : 'min-w-[1520px]'} w-full table-fixed border-collapse text-sm`}
        style={excelAppearance ? { minWidth: excelColumnWidths.reduce((sum, width) => sum + width, 0) } : undefined}
      >
        {excelAppearance && <colgroup>
          {excelColumnWidths.map((width, index) => <col key={index} style={{ width }} />)}
        </colgroup>}
        <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="w-[92px] border-r px-2 py-2 text-center md:w-[44px]"><span className="md:hidden">Actions</span><span className="hidden md:inline">#</span></th>
            {spreadsheetEnabled && <th className="border-r px-3 py-2">Delivered Date {requiredMark}</th>}
            <th className="w-[240px] border-r px-3 py-2">{warehouseLabel} {requiredMark}</th>
            <th className="w-[13%] border-r px-3 py-2">Flock Card</th>
            <th className="w-[10%] border-r px-3 py-2">Cycle #</th>
            <th className="w-[7%] border-r px-3 py-2">Age</th>
            <th className="w-[8%] border-r px-3 py-2">{bodyWeightLabel}</th>
            <th className="w-[16%] border-r px-3 py-2">Item {requiredMark}</th>
            <th className="w-[11%] border-r px-3 py-2">{quantityLabel} {requiredMark}</th>
            {showHarvestWeight && <>
              <th className="border-r px-3 py-2">Net Live Weight</th>
              <th className="border-r px-3 py-2">ALW</th>
            </>}
            {showVariance && <th className="w-[11%] border-r px-3 py-2">Variance</th>}
            <th className="w-[16%] border-r px-3 py-2">Batch {requiredMark}</th>
            <th className="w-[10%] border-r px-3 py-2">UOM {requiredMark}</th>
            {showTsDrNumber && <th className="w-[160px] border-r px-3 py-2">TS/DR #</th>}
            {showOnHandQuantity && (
              <th className="w-[11%] border-r px-3 py-2">
                {activeDocumentIsPosted ? 'Used Qty' : showRemainingOnHand ? 'Remaining On Hand' : 'On Hand Qty'}
              </th>
            )}
            {showTransportFields && <>
              <th className="w-[190px] border-r px-3 py-2">Hauler Name {requiredMark}</th>
              <th className="w-[150px] border-r px-3 py-2">Plate Number {requiredMark}</th>
              <th className="w-[360px] border-r px-3 py-2">Destination {requiredMark}</th>
              <th className="border-r px-3 py-2">Destination Details {requiredMark}</th>
              <th className="w-[140px] border-r px-3 py-2">Truck Seal {requiredMark}</th>
            </>}
            {showLineRemarks && <th className="w-[16%] border-r px-3 py-2">Remarks</th>}
            <th className={`${enableCleanupTypeAllocations ? 'w-[126px]' : 'w-[54px]'} px-2 py-2`} />
          </tr>
        </thead>
        <tbody>
          {allocationGroups.map((allocationLines, index) => {
            const line = allocationLines[0]
            const allocationGroupKey = getAllocationGroupKey(line)
            const selectedBuildingCodes = new Set(
              issue.lines
                .filter(candidate => getAllocationGroupKey(candidate) !== allocationGroupKey && candidate.fromWarehouseCode)
                .map(candidate => candidate.fromWarehouseCode),
            )
            const availableBuildings = farmWarehouses.filter(warehouse => {
              const warehouseCode = warehouse.whse_code ?? ''
              return allowDuplicateBuildings || warehouseCode === line.fromWarehouseCode || !selectedBuildingCodes.has(warehouseCode)
            })
            const buildingLabel = buildingNameReferences && line.fromWarehouseCode
              ? buildingNameReferences.find(warehouse => warehouse.whse_code === line.fromWarehouseCode)?.whse_name?.trim()
                || line.fromWarehouseName.trim()
                || line.fromWarehouseCode
              : undefined
            const needsBatch = itemNeedsBatch(line) || lineHasPlacementBatchOptions(line)
            const batchKey = batchOptionKey(line)
            const batches = getBatchOptionsForLine(line)
            const isLoadingBatches = Boolean(loadingBatchOptions[batchKey])
            const hasSearchedBatches = Object.prototype.hasOwnProperty.call(batchOptions, batchKey)
            const canSearchBatches = canOpenBatchSelector(line)
            const flockState = lineFlockCardInfo[String(line.id)]
            const harvestAge = issue.status === 'Draft'
              ? getAutomaticHarvestAge(flockState?.info, line.deliveredDate)
              : line.harvestAge
            const automaticAverageLiveWeight = getGrowingBodyWeightForAge(flockState?.info, harvestAge)
            const averageLiveWeight = line.averageLiveWeight === undefined
              ? automaticAverageLiveWeight
              : line.averageLiveWeight
            const loadingPlacementItems = Boolean(flockState?.loading || loadingLinePlacementBatches[String(line.id)])
            const lineItems = getItemsForLine(line)
            const allocatedTransferQty = allocationLines
              .filter(allocation => allocation.batchNumber)
              .reduce((total, allocation) => total + Number(allocation.altQty || 0), 0)
            const totalTransferQty = line.requestedAltQty ?? allocationLines.reduce((total, allocation) => total + Number(allocation.altQty || 0), 0)
            const harvestAlw = calculateHarvestAlw(line.netLiveWeight, totalTransferQty)
            const allocationDifference = totalTransferQty - allocatedTransferQty
            const hasAllocationMismatch = Boolean(line.batchNumber && Math.abs(allocationDifference) > 0.000001)
            const totalAvailableQty = activeDocumentIsPosted && Number(line.batchTotalQty ?? 0) > 0
              ? Number(line.batchTotalQty)
              : getTotalBatchOnHandForLine(line)
            const remainingOnHandQty = getRemainingOnHandForLine(line)
            const baseQtyPerAltQty = calculateBaseQty(1, line.altUom, line.baseUom)
            const cleanUpBaseQty = totalTransferQty * baseQtyPerAltQty
            const varianceQty = activeDocumentIsPosted
              ? Number(line.varianceQty ?? Math.max(totalAvailableQty - cleanUpBaseQty, 0))
              : Math.max(totalAvailableQty - cleanUpBaseQty, 0)
            const quantityDraftKey = String(line.id)
            const quantityInputValue = showVariance
              ? quantityDrafts[quantityDraftKey] ?? String(totalTransferQty)
              : totalTransferQty
            const batchSummary = allocationLines
              .filter(allocation => allocation.batchNumber)
              .map(allocation => `${allocation.batchNumber} (${formatQuantity(allocation.altQty)})`)
              .join(', ')
            return (
              <tr key={line.id} data-copy-down-row={index} className="border-t odd:bg-white even:bg-stone-50/70 hover:bg-stone-50">
                <td className="border-r p-1 text-center align-middle text-stone-500">
                  <div className="flex items-center justify-center gap-1">
                    <span className="hidden min-w-5 md:inline">{index + 1}</span>
                    {enableMobileLineModal && (
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        className="text-primary md:hidden"
                        onClick={() => openMobileLineEditor(line)}
                        disabled={!canEdit || activeDocumentIsPosted}
                        aria-label={`Edit row ${index + 1}`}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                    )}
                  </div>
                </td>
                {spreadsheetEnabled && <TableCopyDownCell className="border-r p-1 align-middle" {...copyCellProps(index, 'deliveredDate')}>
                  <Input type="date" value={line.deliveredDate ?? ''} required readOnly={activeDocumentIsPosted}
                    aria-label={`Delivered Date row ${index + 1}`}
                    onChange={event => {
                      const deliveredDate = event.target.value
                      const harvestAge = getAutomaticHarvestAge(flockState?.info, deliveredDate)
                      updateAllocationGroup(allocationGroupKey, {
                        deliveredDate,
                        harvestAge,
                        averageLiveWeight: getGrowingBodyWeightForAge(flockState?.info, harvestAge),
                      })
                    }}
                    className="h-8 rounded-sm shadow-none focus-visible:ring-1" />
                </TableCopyDownCell>}
                <TableCopyDownCell className="border-r p-1 align-middle" {...copyCellProps(index, 'fromWarehouseCode')}>
                  <div className="relative">
                    <SearchableDropdown
                      list={availableBuildings}
                      codeLabel="whse_code"
                      nameLabel="whse_name"
                      value={line.fromWarehouseCode}
                      selectedLabel={buildingLabel}
                      placeholder={loadingBuildings ? `Loading ${warehouseLabel.toLowerCase()}s...` : issue.farmId ? `Select ${warehouseLabel.toLowerCase()}...` : 'Select farm first'}
                      width={300}
                      onChange={(value) => {
                        selectLineWarehouse(line, value).catch(console.error)
                      }}
                      disabled={issue.status !== 'Draft' || (lockCycleCloseout && !allowBuildingSelection)}
                    />
                    {loadingBuildings && (
                      <Loader2
                        aria-hidden="true"
                        className="pointer-events-none absolute right-8 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground"
                      />
                    )}
                  </div>
                </TableCopyDownCell>
                <td className="border-r p-1 align-middle">
                  <Input
                    value={
                      line.flockCardNo || (flockState?.loading
                        ? 'Loading...'
                        : flockState?.info
                          ? flockState.info.cardNo || '-'
                          : line.fromWarehouseCode
                            ? issue.status === 'Draft' ? 'No saved flock card' : 'Cycle unavailable'
                            : '')
                    }
                    readOnly
                    className="h-8 rounded-sm border-0 bg-transparent shadow-none focus-visible:ring-1"
                  />
                </td>
                <td className="border-r p-1 align-middle">
                  <Input
                    value={formatBroilerCycleNumbers(line.cycleMask ? line : flockState?.info ?? {})}
                    title={formatBroilerCycleNumbers(line.cycleMask ? line : flockState?.info ?? {})}
                    readOnly
                    className="h-8 rounded-sm border-0 bg-transparent shadow-none focus-visible:ring-1"
                  />
                </td>
                <td className="border-r p-1 align-middle">
                  <Input
                    type={showHarvestWeight ? 'number' : 'text'}
                    min={showHarvestWeight ? 0 : undefined}
                    step={showHarvestWeight ? 1 : undefined}
                    value={showHarvestWeight
                      ? harvestAge ?? ''
                      : flockState?.info?.age != null ? String(flockState.info.age) : ''}
                    readOnly
                    aria-label={`Age row ${index + 1}`}
                    className="h-8 rounded-sm border-0 bg-muted/40 text-right shadow-none focus-visible:ring-1"
                  />
                </td>
                <TableCopyDownCell className="border-r p-1 align-middle" {...copyCellProps(index, 'averageLiveWeight')}>
                  <Input
                    type="number"
                    min={0}
                    step="any"
                    value={averageLiveWeight ?? ''}
                    readOnly={activeDocumentIsPosted}
                    aria-label={`${bodyWeightLabel} row ${index + 1}`}
                    onChange={event => updateAllocationGroup(allocationGroupKey, {
                      averageLiveWeight: event.target.value === '' ? null : Math.max(0, numberValue(event.target.value)),
                    })}
                    className="h-8 rounded-sm border-0 bg-transparent text-right shadow-none focus-visible:ring-1"
                  />
                </TableCopyDownCell>
                <TableCopyDownCell className="border-r p-1 align-middle" {...copyCellProps(index, 'itemCode')}>
                  <SearchableDropdown
                    list={lineItems}
                    codeLabel="item_code"
                    nameLabel="item_name"
                    value={line.itemCode}
                    placeholder={
                      !line.fromWarehouseCode
                        ? `Select ${warehouseLabel.toLowerCase()} first`
                        : loadingPlacementItems
                          ? 'Loading placement items...'
                          : lineItems.length > 0
                            ? 'Select placement item...'
                            : 'No placement items'
                    }
                    width={300}
                    onChange={(value) => selectItem(line, value)}
                    disabled={lockCycleCloseout}
                  />
                </TableCopyDownCell>
                <TableCopyDownCell className="border-r p-1 align-middle" {...copyCellProps(index, 'requestedAltQty')}>
                  <Input
                    type={showVariance ? 'text' : 'number'}
                    inputMode={showVariance ? 'decimal' : undefined}
                    min={0}
                    step="any"
                    value={quantityInputValue}
                    readOnly={activeDocumentIsPosted || (lockCycleCloseout && !lockedQuantityEditable)}
                    onChange={event => {
                      if (showVariance) {
                        const rawValue = event.target.value
                        setQuantityDrafts(current => ({ ...current, [quantityDraftKey]: rawValue }))
                        const requestedTotal = Number(rawValue.trim())
                        if (rawValue.trim() && Number.isFinite(requestedTotal) && requestedTotal >= 0) {
                          updateLine(line.id, {
                            requestedAltQty: requestedTotal,
                            ...(!line.batchNumber ? {
                              altQty: requestedTotal,
                              baseQty: calculateBaseQty(requestedTotal, line.altUom, line.baseUom),
                            } : {}),
                          })
                        }
                        return
                      }
                      const requestedTotal = Math.max(numberValue(event.target.value), 0)
                      updateLine(line.id, {
                        requestedAltQty: requestedTotal,
                        ...(!line.batchNumber ? {
                          altQty: requestedTotal,
                          baseQty: calculateBaseQty(requestedTotal, line.altUom, line.baseUom),
                        } : {}),
                      })
                    }}
                    onBlur={() => {
                      if (!showVariance) {
                        onTransferQuantityChange(line, totalTransferQty)
                        return
                      }

                      const rawValue = quantityDrafts[quantityDraftKey] ?? String(totalTransferQty)
                      const requestedTotal = Number(rawValue.trim())
                      const clearDraft = () => setQuantityDrafts(current => {
                        const next = { ...current }
                        delete next[quantityDraftKey]
                        return next
                      })

                      if (!rawValue.trim() || !Number.isFinite(requestedTotal)) {
                        toast('Clean up Quantity must be a valid number.')
                        clearDraft()
                        return
                      }
                      updateLine(line.id, {
                        requestedAltQty: requestedTotal,
                        ...(!line.batchNumber ? {
                          altQty: requestedTotal,
                          baseQty: calculateBaseQty(requestedTotal, line.altUom, line.baseUom),
                        } : {}),
                      })
                      clearDraft()
                      onTransferQuantityChange(line, requestedTotal)
                    }}
                    className={`h-8 rounded-sm text-right shadow-none focus-visible:ring-1 ${showQuantityAllocationWarnings && hasAllocationMismatch ? 'border-red-300 bg-red-50/70 font-semibold text-red-700 focus-visible:border-red-400 focus-visible:ring-red-200' : 'border-0 bg-transparent'}`}
                    title={showQuantityAllocationWarnings && line.batchNumber ? `${formatQuantity(allocatedTransferQty)} allocated` : undefined}
                  />
                  {showQuantityAllocationWarnings && hasAllocationMismatch && (
                    <div className="mt-0.5 truncate px-2 text-right text-[11px] font-medium text-red-600">
                      {allocationDifference > 0
                        ? `${formatQuantity(allocationDifference)} remaining to allocate`
                        : `${formatQuantity(Math.abs(allocationDifference))} over-allocated`}
                    </div>
                  )}
                </TableCopyDownCell>
                {showHarvestWeight && <>
                  <TableCopyDownCell className="border-r p-1 align-middle" {...copyCellProps(index, 'netLiveWeight')}>
                    <Input type="number" min={0} step="any" value={line.netLiveWeight ?? ''}
                      readOnly={activeDocumentIsPosted}
                      aria-label={`Net Live Weight row ${index + 1}`}
                      onChange={event => updateAllocationGroup(allocationGroupKey, {
                        netLiveWeight: event.target.value === '' ? null : Math.max(0, numberValue(event.target.value)),
                      })}
                      className="h-8 rounded-sm border-0 bg-transparent text-right shadow-none focus-visible:ring-1" />
                  </TableCopyDownCell>
                  <td className="border-r p-1 align-middle">
                    <Input value={harvestAlw == null ? '' : harvestAlw.toFixed(3)}
                      readOnly aria-label={`ALW row ${index + 1}`}
                      className="h-8 rounded-sm border-0 bg-transparent text-right shadow-none focus-visible:ring-1" />
                  </td>
                </>}
                {showVariance && (
                  <td className="border-r p-1 align-middle">
                    <Input
                      value={formatQuantity(varianceQty)}
                      readOnly
                      className="h-8 rounded-sm border-0 bg-transparent text-right font-medium shadow-none focus-visible:ring-1"
                    />
                  </td>
                )}
                <TableCopyDownCell className="border-r p-1 align-middle" {...copyCellProps(index, 'batchNumber')}>
                  {needsBatch ? (
                    <div className="space-y-1">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!canSearchBatches}
                        onClick={() => openBatchSelector(line)}
                        className={`h-8 w-full justify-between rounded-sm px-2 font-normal ${batchSummary ? 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100' : 'bg-white text-stone-800'}`}
                      >
                        <span className={batchSummary ? 'truncate font-medium' : 'truncate text-muted-foreground'}>
                          {batchSummary || (canSearchBatches ? 'Select batches' : 'Select item/building')}
                        </span>
                        <PackageCheck className="ml-2 size-3.5 shrink-0 text-muted-foreground" />
                      </Button>
                      {!isLoadingBatches && hasSearchedBatches && canSearchBatches && batches.length === 0 && (
                        <div className="truncate text-[11px] text-amber-700">No on-hand batches found.</div>
                      )}
                    </div>
                  ) : (
                    <Input value="Not required" readOnly className="h-8 rounded-sm border-0 bg-transparent text-muted-foreground shadow-none focus-visible:ring-1" />
                  )}
                </TableCopyDownCell>
                <TableCopyDownCell className="border-r p-1 align-middle" {...copyCellProps(index, 'altUom')}>
                  <select
                    value={line.altUom}
                    disabled={lockCycleCloseout || !line.baseUom || allocationLines.length > 1}
                    onChange={event => {
                      const altUom = event.target.value
                      updateLine(line.id, { altUom, baseQty: calculateBaseQty(line.altQty, altUom, line.baseUom) })
                    }}
                    className="h-8 w-full rounded-sm border-0 bg-transparent px-2 text-sm outline-none transition focus:ring-1 focus:ring-ring/30 disabled:cursor-not-allowed disabled:text-muted-foreground"
                  >
                    <option value="">{line.baseUom ? 'Select UOM' : 'Select item first'}</option>
                    {getGroupUoms(line.baseUom).map(conversion => (
                      <option key={`${conversion.groupId}-${conversion.uomCode}`} value={conversion.uomCode}>{conversion.uomCode}</option>
                    ))}
                  </select>
                </TableCopyDownCell>
                {showTsDrNumber && (
                  <TableCopyDownCell className="border-r p-1 align-middle" {...copyCellProps(index, 'tsDrNo')}>
                    <Input
                      value={line.tsDrNo ?? ''}
                      placeholder="Enter TS/DR #"
                      readOnly={activeDocumentIsPosted}
                      onChange={event => updateAllocationGroup(allocationGroupKey, { tsDrNo: event.target.value })}
                      className="h-8 rounded-sm shadow-none focus-visible:ring-1"
                    />
                  </TableCopyDownCell>
                )}
                {showOnHandQuantity && <td className="border-r p-1 align-middle">
                  <Input
                    value={`${formatQuantity(
                      activeDocumentIsPosted
                        ? allocationLines.reduce((total, allocation) => total + allocation.baseQty, 0)
                        : showRemainingOnHand
                          ? remainingOnHandQty
                          : totalAvailableQty,
                    )} ${getSelectedGroup(line.baseUom)?.baseUomCode ?? ''}`.trim()}
                    readOnly
                    className="h-8 rounded-sm border-0 bg-transparent text-right text-stone-800 shadow-none focus-visible:ring-1"
                  />
                </td>}
                {showTransportFields && <>
                  <TableCopyDownCell className="border-r p-1 align-middle" {...copyCellProps(index, 'haulerName')}>
                    <Input
                      value={line.haulerName ?? ''}
                      placeholder="Enter hauler name"
                      required
                      readOnly={activeDocumentIsPosted}
                      onChange={event => updateAllocationGroup(allocationGroupKey, { haulerName: event.target.value })}
                      className="h-8 rounded-sm shadow-none focus-visible:ring-1"
                    />
                  </TableCopyDownCell>
                  <TableCopyDownCell className="border-r p-1 align-middle" {...copyCellProps(index, 'plateNumber')}>
                    <Input
                      value={line.plateNumber ?? ''}
                      placeholder="Enter plate number"
                      required
                      readOnly={activeDocumentIsPosted}
                      onChange={event => updateAllocationGroup(allocationGroupKey, { plateNumber: event.target.value })}
                      className="h-8 rounded-sm shadow-none focus-visible:ring-1"
                    />
                  </TableCopyDownCell>
                  <TableCopyDownCell className="border-r p-1 align-middle" {...copyCellProps(index, 'destination')}>
                    <div className="flex items-center gap-1">
                      <Select
                        value={line.destination ?? ''}
                        disabled={activeDocumentIsPosted}
                        onValueChange={destination => updateAllocationGroup(allocationGroupKey, { destination })}
                      >
                        <SelectTrigger className="h-8 w-[135px] shrink-0 rounded-sm" aria-required="true">
                          <SelectValue placeholder="Select destination" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Dressing Plant">Dressing Plant</SelectItem>
                          <SelectItem value="Live Sales">Live Sales</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </TableCopyDownCell>
                  <TableCopyDownCell className="border-r p-1 align-middle" {...copyCellProps(index, 'liveSalesCustomerName')}>
                      <Input
                        value={line.liveSalesCustomerName ?? ''}
                        placeholder={line.destination === 'Live Sales'
                          ? 'Live Sales Customer Name *'
                          : line.destination === 'Dressing Plant'
                            ? 'Dressing Plant Name *'
                            : 'Destination Details *'}
                        required
                        readOnly={activeDocumentIsPosted}
                        onChange={event => updateAllocationGroup(allocationGroupKey, { liveSalesCustomerName: event.target.value })}
                        className="h-8 min-w-0 rounded-sm shadow-none focus-visible:ring-1"
                      />
                  </TableCopyDownCell>
                  <TableCopyDownCell className="border-r p-1 align-middle" {...copyCellProps(index, 'truckSeal')}>
                    <Input
                      type="number"
                      value={line.truckSeal ?? ''}
                      placeholder="Enter truck seal"
                      required
                      readOnly={activeDocumentIsPosted}
                      onChange={event => updateAllocationGroup(allocationGroupKey, {
                        truckSeal: event.target.value === '' ? null : Number(event.target.value),
                      })}
                      className="h-8 rounded-sm text-right shadow-none focus-visible:ring-1"
                    />
                  </TableCopyDownCell>
                </>}
                {showLineRemarks && (
                  <td className="border-r p-1 align-middle">
                    <Input
                      value={line.lineRemarks ?? ''}
                      readOnly={activeDocumentIsPosted}
                      placeholder="Optional remarks"
                      onChange={event => {
                        const lineRemarks = event.target.value
                        setIssue(current => current ? {
                          ...current,
                          lines: current.lines.map(candidate =>
                            getAllocationGroupKey(candidate) === allocationGroupKey
                              ? { ...candidate, lineRemarks }
                              : candidate,
                          ),
                        } : current)
                      }}
                      className="h-8 rounded-sm border-0 bg-transparent shadow-none focus-visible:ring-1"
                    />
                  </td>
                )}
                <td className="p-1 text-center align-middle">
                  <div className="flex items-center justify-center gap-0.5">
                    {enableCleanupTypeAllocations && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 px-2 text-xs text-primary"
                        title="Cleanup Types"
                        aria-label={`Cleanup Types for row ${index + 1}`}
                        disabled={!line.itemCode || !line.fromWarehouseCode}
                        onClick={() => {
                          setCleanupTypeValidationMessage('')
                          setCleanupTypeGroupKey(allocationGroupKey)
                        }}
                      >
                        <ListPlus className="size-4" /> Types
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-8 text-red-600 hover:bg-red-50 hover:text-red-700"
                      onClick={() => setIssue(current => {
                        if (!current) return current
                        const ids = new Set(allocationLines.map(allocation => allocation.id))
                        const nextLines = current.lines.filter(candidate => !ids.has(candidate.id))
                        const remainingAllocations = (current.cleanupTypeAllocations ?? [])
                          .filter(allocation => !cleanupAllocationMatchesLine(allocation, line))
                        return {
                          ...current,
                          lines: nextLines.length > 0 ? nextLines : [newLine()],
                          cleanupTypeAllocations: remainingAllocations,
                        }
                      })}
                      aria-label={`Delete row ${index + 1}`}
                      disabled={lockCycleCloseout && (!allowLockedRowDelete || activeDocumentIsPosted)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
    </fieldset>

    <Dialog open={Boolean(mobileLine)} onOpenChange={open => !open && closeMobileLineEditor(false)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto md:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{mobileLineIsNew ? 'Add' : 'Edit'} {showHarvestWeight ? 'Harvest & Delivery' : 'Clean up'} Line</DialogTitle>
          <DialogDescription>Complete the line details, then save your changes.</DialogDescription>
        </DialogHeader>
        {mobileLine && (
          <div className="grid gap-3 md:grid-cols-2">
            {showTransportFields && (
              <div className="space-y-1.5">
                <Label required>Delivered Date</Label>
                <Input type="date" value={mobileLine.deliveredDate ?? ''} onChange={event => {
                  const deliveredDate = event.target.value
                  const harvestAge = getAutomaticHarvestAge(mobileFlockState?.info, deliveredDate)
                  updateAllocationGroup(mobileLineGroupKey!, {
                    deliveredDate,
                    harvestAge,
                    averageLiveWeight: getGrowingBodyWeightForAge(mobileFlockState?.info, harvestAge),
                  })
                }} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label required>{warehouseLabel}</Label>
              <select
                value={mobileLine.fromWarehouseCode}
                disabled={lockCycleCloseout && !allowBuildingSelection}
                onChange={event => void selectLineWarehouse(mobileLine, event.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm md:h-8"
              >
                <option value="">{loadingBuildings ? `Loading ${warehouseLabel.toLowerCase()}s...` : `Select ${warehouseLabel.toLowerCase()}...`}</option>
                {farmWarehouses.map(warehouse => <option key={warehouse.id} value={warehouse.whse_code ?? ''}>{warehouse.whse_code} - {warehouse.whse_name}</option>)}
              </select>
              {loadingBuildings && (
                <span role="status" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                  Loading {warehouseLabel.toLowerCase()} list...
                </span>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Flock Card</Label>
              <Input readOnly value={mobileLine.flockCardNo || mobileFlockState?.info?.cardNo || ''} />
            </div>
            <div className="space-y-1.5">
              <Label>Cycle #</Label>
              <Input readOnly value={formatBroilerCycleNumbers(mobileLine.cycleMask ? mobileLine : mobileFlockState?.info ?? {})} />
            </div>
            <div className="space-y-1.5">
              <Label required>Item</Label>
              <select
                value={mobileLine.itemCode}
                disabled={lockCycleCloseout}
                onChange={event => void selectItem(mobileLine, event.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm md:h-8"
              >
                <option value="">Select item...</option>
                {mobileItems.map(item => <option key={item.id} value={item.item_code ?? ''}>{item.item_code} - {item.item_name}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label required>{quantityLabel}</Label>
              <Input
                type="number"
                min={0}
                step="any"
                value={mobileQuantity}
                readOnly={lockCycleCloseout && !lockedQuantityEditable}
                onChange={event => {
                  const requestedAltQty = Math.max(numberValue(event.target.value), 0)
                  updateLine(mobileLine.id, {
                    requestedAltQty,
                    ...(!mobileLine.batchNumber ? {
                      altQty: requestedAltQty,
                      baseQty: calculateBaseQty(requestedAltQty, mobileLine.altUom, mobileLine.baseUom),
                    } : {}),
                  })
                }}
                onBlur={() => onTransferQuantityChange(mobileLine, mobileQuantity)}
              />
            </div>
            <div className="space-y-1.5">
              <Label required>Batch</Label>
              <Button type="button" variant="outline" className="w-full justify-start" disabled={!canOpenBatchSelector(mobileLine)} onClick={() => openBatchSelector(mobileLine)}>
                <PackageCheck className="size-4" />
                <span className="truncate">{mobileBatchSummary || 'Select batches'}</span>
              </Button>
            </div>
            <div className="space-y-1.5">
              <Label required>UOM</Label>
              <select
                value={mobileLine.altUom}
                disabled={lockCycleCloseout || !mobileLine.baseUom}
                onChange={event => updateAllocationGroup(mobileLineGroupKey!, {
                  altUom: event.target.value,
                  baseQty: calculateBaseQty(mobileQuantity, event.target.value, mobileLine.baseUom),
                })}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm md:h-8"
              >
                <option value="">Select UOM...</option>
                {getGroupUoms(mobileLine.baseUom).map(option => <option key={`${option.groupId}-${option.uomCode}`} value={option.uomCode}>{option.uomCode}</option>)}
              </select>
            </div>
            {showHarvestWeight && <>
              <div className="space-y-1.5"><Label>Age</Label><Input type="number" min="1" value={issue.status === 'Draft' ? getAutomaticHarvestAge(mobileFlockState?.info, mobileLine.deliveredDate) ?? '' : mobileLine.harvestAge ?? ''} readOnly className="bg-muted/40" /></div>
              <div className="space-y-1.5"><Label>{bodyWeightLabel}</Label><Input type="number" min="0" step="any" value={mobileLine.averageLiveWeight ?? ''} onChange={event => updateAllocationGroup(mobileLineGroupKey!, { averageLiveWeight: event.target.value === '' ? null : numberValue(event.target.value) })} /></div>
              <div className="space-y-1.5"><Label>Net Live Weight</Label><Input type="number" min="0" step="any" value={mobileLine.netLiveWeight ?? ''} onChange={event => updateAllocationGroup(mobileLineGroupKey!, { netLiveWeight: event.target.value === '' ? null : numberValue(event.target.value) })} /></div>
              {showTsDrNumber && <div className="space-y-1.5"><Label>TS/DR #</Label><Input value={mobileLine.tsDrNo ?? ''} onChange={event => updateAllocationGroup(mobileLineGroupKey!, { tsDrNo: event.target.value })} /></div>}
            </>}
            {showTransportFields && <>
              <div className="space-y-1.5"><Label required>Hauler Name</Label><Input value={mobileLine.haulerName ?? ''} onChange={event => updateAllocationGroup(mobileLineGroupKey!, { haulerName: event.target.value })} /></div>
              <div className="space-y-1.5"><Label required>Plate Number</Label><Input value={mobileLine.plateNumber ?? ''} onChange={event => updateAllocationGroup(mobileLineGroupKey!, { plateNumber: event.target.value })} /></div>
              <div className="space-y-1.5">
                <Label required>Destination</Label>
                <RadioGroup
                  value={mobileLine.destination ?? ''}
                  onValueChange={destination => updateAllocationGroup(mobileLineGroupKey!, {
                    destination,
                    liveSalesCustomerName: '',
                  })}
                  className="grid grid-cols-2 gap-2"
                >
                  {['Dressing Plant', 'Live Sales'].map(destination => (
                    <Label
                      key={destination}
                      className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-3 py-2 font-normal hover:bg-muted/50"
                    >
                      <RadioGroupItem value={destination} />
                      <span>{destination}</span>
                    </Label>
                  ))}
                </RadioGroup>
              </div>
              <div className="space-y-1.5"><Label required>Destination Details</Label><Input value={mobileLine.liveSalesCustomerName ?? ''} onChange={event => updateAllocationGroup(mobileLineGroupKey!, { liveSalesCustomerName: event.target.value })} /></div>
              <div className="space-y-1.5"><Label required>Truck Seal</Label><Input type="number" value={mobileLine.truckSeal ?? ''} onChange={event => updateAllocationGroup(mobileLineGroupKey!, { truckSeal: event.target.value === '' ? null : Number(event.target.value) })} /></div>
            </>}
            {showLineRemarks && <div className="space-y-1.5 md:col-span-2"><Label>Remarks</Label><Input value={mobileLine.lineRemarks ?? ''} onChange={event => updateAllocationGroup(mobileLineGroupKey!, { lineRemarks: event.target.value })} /></div>}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => closeMobileLineEditor(false)}>Cancel</Button>
          <Button type="button" onClick={saveMobileLineEditor}>{mobileLineIsNew ? <Plus className="size-4" /> : <Pencil className="size-4" />}{mobileLineIsNew ? 'Add Line' : 'Save Changes'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {cleanupTypeLine && (
      <CleanupTypeAllocationSheet
        open={cleanupTypeGroupKey != null}
        editable={canEdit && issue.status === 'Draft'}
        validationMessage={cleanupTypeValidationMessage}
        lineLabel={`${cleanupTypeLine.fromWarehouseCode} · ${cleanupTypeLine.itemCode}`}
        targetQuantity={cleanupTypeTargetQuantity}
        quantityUom={cleanupTypeLine.altUom}
        scope={{
          fromWarehouseId: cleanupTypeLine.fromWarehouseId,
          fromWarehouseCode: cleanupTypeLine.fromWarehouseCode,
          itemId: cleanupTypeLine.itemId,
          itemCode: cleanupTypeLine.itemCode,
        }}
        allocations={cleanupTypeAllocations}
        onOpenChange={open => {
          if (!open) {
            setCleanupTypeGroupKey(null)
            setCleanupTypeValidationMessage('')
          }
        }}
        onConfirm={nextAllocations => setIssue(current => current ? {
          ...current,
          cleanupTypeAllocations: [
            ...(current.cleanupTypeAllocations ?? []).filter(allocation => !cleanupAllocationMatchesLine(allocation, cleanupTypeLine)),
            ...nextAllocations,
          ],
        } : current)}
      />
    )}
    </>
  )
}
