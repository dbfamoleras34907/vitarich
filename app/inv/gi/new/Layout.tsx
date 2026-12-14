'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { AlertTriangle, ArrowRightCircle, CalendarDays, ChevronDown, List, Loader2, PackageCheck, Plus, Save, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'

import SearchableCombobox from '@/components/SearchableCombobox'
import BatchTransactionTimeline from '@/components/inventory/BatchTransactionTimeline'
import BatchWarehouseReportButton from '@/components/inventory/BatchWarehouseReportButton'
import BroilerCycleSelect from '@/components/broiler/BroilerCycleSelect'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageActionBar, PageHeader, PageHeaderActions, PageSection, PageShell } from '@/components/ui/page-layout'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import Breadcrumb from '@/lib/Breadcrumb'
import SearchableDropdown from '@/lib/SearchableDropdown'
import DeliveryIssueLinesTable, { type CleanupTypeAllocationRequest } from './DeliveryIssueLinesTable'
import { calculateBirdAgeFromPlacementDate } from '@/app/brd/fc/age'
import { deliveryDateValue, prepareDeliveryPaste, type DeliveryPasteRow } from './deliverySpreadsheet'
import GoodsIssueHeaderSection, { type GoodsIssueHeaderField } from './GoodsIssueHeaderSection'
import { useGlobalContext } from '@/lib/context/GlobalContext'
import { resolveFarmId, useSyncDefaultFarm } from '@/lib/farms/useDefaultFarmSelection'
import { useSidebar } from '@/lib/sidebar/SidebarProvider'
import { usePermission } from '@/hooks/usePermission'
import { Items, WarehouseData } from '@/lib/types'
import { getInventoryStatusBadgeClass } from '@/app/inv/statusStyles'
import {
  createGoodsIssueNumber,
  getGoodsIssueById,
  getGoodsIssueOnHandShortages,
  getItemWarehouseOnHand,
  getOnHandBatches,
  GoodsIssue,
  CleanupTypeAllocation,
  GoodsIssueLine,
  GoodsIssueOnHandBatch,
  GoodsIssueStatus,
  saveGoodsIssue,
} from '../api'
import {
  getDeliveryFlockCardInfo,
  getDeliveryFlockCardPlacementBatches,
  getBrDeliveryAgeShortage,
  getBrCleanupAgeShortage,
  getCleanupCycleSummaries,
  getAvailableDeliveryFlockCards,
  getAssociatedWarehouseCode,
  getGoodsIssueReferences,
  GoodsIssueFlockCardInfo,
  type CleanupCycleSummary,
} from './api'
import {
  GoodsReceiptBatchRule,
  GoodsReceiptFarm,
  GoodsReceiptItemGroup,
  UomConversionOption,
  UomGroupOption,
} from '@/app/inv/gr/new/api'
import { getBrDeliverySettings } from '@/app/brd/dr/settings/api'
import { getBrCleanupSettings } from '@/app/brd/cu/settings/api'
import CleanupReversalButton from '@/app/brd/cu/CleanupReversalButton'
import type { CombinedTransactionFormProps } from '@/lib/types/combinedTransaction'
import { getCleanupCycleInventoryBatches } from '@/lib/data/repositories/brCleanup'
import { getPostgresErrorMessage } from '@/lib/data/errors/postgres'
import {
  getBatchTransactionTrail,
  type BatchTransactionTrail,
} from '@/lib/data/repositories/batchTransactionTrail'
import { createUuid } from '@/lib/utils/createUuid'
import { formatNumberRanges } from '@/lib/utils/formatNumberRanges'
import { quantityExceeds, QUANTITY_TOLERANCE } from '@/lib/utils/quantityComparison'
import {
  planBatchQuantityReallocation,
  type BatchReallocationAllocation,
} from '@/lib/functions/reallocateBatchQuantities'
import {
  cleanupAllocationMatchesLine,
  cleanupAllocationScopeKey,
  cleanupLineGroupQuantity,
} from '@/lib/functions/cleanupTypeAllocations'

const INITIAL_LINE_COUNT = 5
const MIN_LINES_TO_ADD = 1
const MAX_LINES_TO_ADD = 50
const QUANTITY_LOCALE = 'en-PH'
const QUANTITY_FORMAT_OPTIONS: Intl.NumberFormatOptions = { maximumFractionDigits: 6 }

type DeliveryPlacementBatch = GoodsIssueOnHandBatch & {
  cleanupZeroBalance?: boolean
  itemName?: string
}

type DeliveryReallocationCandidate = DeliveryPlacementBatch & {
  key: string
  warehouseId: number | null
  warehouseName: string
  flockCard: GoodsIssueFlockCardInfo | null
}

type BatchTrailTarget = {
  line: GoodsIssueLine
  quantityLabel: string
  quantityValue: number
}

type PostBatchSummary = {
  key: string
  batchNumber: string
  itemCode: string
  warehouseCode: string
  lineNumbers: number[]
  requiredQty: number
  onHandQty: number
  remainingQty: number
  isLoading: boolean
  balanceError: string
  hasStockError: boolean
  hasAllocationError: boolean
  hasError: boolean
}

type CleanupTypeAllocationValidationError = {
  group: GoodsIssueLine[]
  message: string
}

type PostBatchBalance = {
  loading: boolean
  onHandQty: number | null
  error: string
}

const today = () => {
  const date = new Date()
  const offset = date.getTimezoneOffset()
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 10)
}

const newLine = (): GoodsIssueLine => {
  const id = createUuid()
  return {
    id,
    allocationGroupKey: id,
    tsDrNo: '',
    deliveredDate: today(),
    haulerName: '',
    plateNumber: '',
    destination: '',
    liveSalesCustomerName: '',
    truckSeal: null,
    itemId: null,
    itemCode: '',
    description: '',
    lineRemarks: '',
    batchRuleId: null,
    batchNumber: '',
    manufacturingDate: '',
    expiryDate: '',
    altQty: 1,
    altUom: '',
    baseQty: 1,
    baseUom: '',
    fromWarehouseId: null,
    fromWarehouseCode: '',
    fromWarehouseName: '',
    onHandQty: 0,
    requestedAltQty: 1,
    batchTotalQty: 0,
    varianceQty: 0,
  }
}

const emptyIssue = (giNo: string): GoodsIssue => ({
  id: null,
  giNo,
  triggeredBy: 'GI',
  issueDate: today(),
  farmId: null,
  farmCycleId: null,
  farmCycleMask: '',
  farmCode: '',
  farmName: '',
  fromWarehouseId: null,
  fromWarehouseCode: '',
  fromWarehouseName: '',
  remarks: '',
  haulerName: '',
  plateNumber: null,
  truckSeal: null,
  destination: '',
  liveSalesCustomerName: '',
  status: 'Draft',
  lines: Array.from({ length: INITIAL_LINE_COUNT }, newLine),
  cleanupTypeAllocations: [],
  createdAt: new Date().toISOString(),
  createdBy: null,
})

const numberValue = (value: string) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

const asArray = <T,>(value: unknown): T[] =>
  Array.isArray(value) ? value as T[] : []

const getCachedWarehouses = (value: unknown): WarehouseData[] => {
  if (Array.isArray(value)) return value as WarehouseData[]
  if (value && typeof value === 'object' && Array.isArray((value as { data?: unknown }).data)) {
    return (value as { data: WarehouseData[] }).data
  }

  return []
}

const getErrorMessage = (error: unknown) => {
  return getPostgresErrorMessage(error, 'An unexpected error occurred. Please retry.')
}

const formatQuantity = (value: number) =>
  value.toLocaleString(QUANTITY_LOCALE, QUANTITY_FORMAT_OPTIONS)

const formatShortageMessage = (shortage: {
  itemCode: string
  warehouseCode: string
  batchNumber: string
  onHandQty: number
}) => {
  const batchText = shortage.batchNumber ? ` batch ${shortage.batchNumber}` : ''
  return `${shortage.itemCode}${batchText} has only ${formatQuantity(shortage.onHandQty)} on hand in ${shortage.warehouseCode}.`
}

const batchOptionKey = (line: Pick<GoodsIssueLine, 'itemCode' | 'fromWarehouseCode'>) =>
  `${line.itemCode.trim().toUpperCase()}|${line.fromWarehouseCode.trim().toUpperCase()}`

const allocatedBatchKey = (line: Pick<GoodsIssueLine, 'itemCode' | 'fromWarehouseCode' | 'batchNumber'>) =>
  [
    line.itemCode.trim().toUpperCase(),
    line.fromWarehouseCode.trim().toUpperCase(),
    line.batchNumber.trim().toUpperCase(),
  ].join('|')

const canSearchLineInventory = (line: Pick<GoodsIssueLine, 'itemCode' | 'fromWarehouseCode'>) =>
  Boolean(line.itemCode.trim() && line.fromWarehouseCode.trim())

const getLineFlockCardLookupKey = (
  farmId: number | null | undefined,
  farmCycleId: number | null | undefined,
  line: Pick<GoodsIssueLine, 'fromWarehouseId' | 'fromWarehouseCode' | 'flockCardId'>,
) => {
  const normalizedFarmId = Number(farmId ?? 0)
  const buildingCode = line.fromWarehouseCode.trim().toUpperCase()
  if (!Number.isFinite(normalizedFarmId) || normalizedFarmId <= 0 || !buildingCode) return ''

  return `${normalizedFarmId}|${farmCycleId ?? ''}|${line.fromWarehouseId ?? ''}|${buildingCode}|${line.flockCardId ?? ''}`
}

const getFarmWarehouseCodes = (farm?: GoodsReceiptFarm | null) => {
  const associations = farm?.associated_warehouses
  if (!Array.isArray(associations)) return new Set<string>()

  return new Set(associations.map(getAssociatedWarehouseCode).filter(Boolean))
}

const getWarehousesForFarm = (
  farm: GoodsReceiptFarm | null | undefined,
  warehouses: WarehouseData[],
  warehouseTypeFilter?: string,
) => {
  const warehouseCodes = getFarmWarehouseCodes(farm)
  const farmId = farm?.id == null ? '' : String(farm.id)
  const farmCode = String(farm?.code ?? '').trim()
  if (!warehouseCodes.size && (!warehouseTypeFilter || (!farmId && !farmCode))) return []

  const normalizedTypeFilter = warehouseTypeFilter?.trim().toLowerCase()

  return warehouses.filter(warehouse => {
    const warehouseCode = String(warehouse.whse_code ?? '').trim()
    const matchesAssociation = warehouseCodes.has(warehouseCode)
    const matchesDirectFarm =
      Boolean(normalizedTypeFilter) &&
      ((farmId && String(warehouse.farm_id ?? '') === farmId) ||
        (farmCode && String(warehouse.farm_code ?? '').trim() === farmCode))
    const matchesType = !normalizedTypeFilter ||
      String(warehouse.warehouse_type ?? '').trim().toLowerCase() === normalizedTypeFilter

    return (matchesAssociation || matchesDirectFarm) && matchesType
  })
}

const formatDateValue = (value: string) => value || '-'

const itemUsesBatchManagement = (item?: Items | null) =>
  Boolean(
    item?.manage_batch_numbers ||
    (item?.batch_management_method && item.batch_management_method !== 'NONE'),
  )

const batchRulePriority = (rule: GoodsReceiptBatchRule) =>
  Number(Boolean(rule.item_id)) +
  Number(Boolean(rule.warehouse_id)) +
  Number(Boolean(rule.branch_id)) +
  Number(Boolean(rule.item_group_id))

const clearWarehouseSensitiveLineData = (
  line: GoodsIssueLine,
  warehouse: Pick<WarehouseData, 'id' | 'whse_code' | 'whse_name'> | null,
): GoodsIssueLine => ({
  ...line,
  flockCardId: undefined,
  flockCardNo: undefined,
  cycleNumber: undefined,
  cycleMask: undefined,
  harvestAge: undefined,
  averageLiveWeight: undefined,
  fromWarehouseId: warehouse?.id ?? null,
  fromWarehouseCode: warehouse?.whse_code ?? '',
  fromWarehouseName: warehouse?.whse_name ?? '',
  batchNumber: '',
  manufacturingDate: '',
  expiryDate: '',
  onHandQty: 0,
})

const normalizeLineCount = (value: string) =>
  Math.max(MIN_LINES_TO_ADD, numberValue(value))

type GoodsIssueFormMode = 'draft' | 'post'

type NewGoodsIssueProps = CombinedTransactionFormProps & {
  mode?: GoodsIssueFormMode
  triggeredBy?: string
  documentPrefix?: string
  documentNumberLabel?: string
  issueDateLabel?: string
  basePath?: string
  permissionPath?: string
  parentLabel?: string
  parentLink?: string
  listLabel?: string
  formLabel?: string
  useDefaultFarm?: boolean
  warehouseLabel?: string
  warehouseTypeFilter?: string
  showFlockCardInformation?: boolean
  warehouseScope?: 'header' | 'line'
  allowImmediatePost?: boolean
  allowLockedRowDelete?: boolean
  showLineRemarks?: boolean
  lineQuantityLabel?: string
  bodyWeightLabel?: string
  showLineTsDrNumber?: boolean
  excelIssueLines?: boolean
  showLineQuantityAllocationWarnings?: boolean
  showLineOnHandQuantity?: boolean
  showLineVariance?: boolean
  lockedLineQuantityEditable?: boolean
  showRemarksInActionRow?: boolean
}

function GoodsIssueLoadingShell({ embedded = false }: { embedded?: boolean }) {
  const Shell = embedded ? 'div' : PageShell

  return (
    <Shell className={embedded ? 'min-w-0 space-y-3' : undefined}>
      <div className="flex items-center justify-between gap-3">
        <div className="h-6 w-56 rounded bg-muted" />
        <div className="h-8 w-24 rounded-md bg-muted" />
      </div>
      <PageSection>
        <div className="grid gap-x-8 gap-y-2 p-3 lg:grid-cols-2">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="grid items-center gap-1.5 sm:grid-cols-[88px_minmax(0,300px)]">
              <div className="h-3 w-20 rounded bg-muted" />
              <div className="h-8 rounded-md bg-muted" />
            </div>
          ))}
        </div>
      </PageSection>
    </Shell>
  )
}

export default function NewGoodsIssue({
  mode = 'draft',
  triggeredBy = 'GI',
  documentPrefix = 'GI',
  documentNumberLabel,
  issueDateLabel = 'Issue Date',
  basePath = '/inv/gi',
  permissionPath = '/inv/gi',
  parentLabel = 'Inventory',
  parentLink = '/inv',
  listLabel = 'Item Stock Out',
  formLabel,
  useDefaultFarm = false,
  warehouseLabel = 'Warehouse',
  warehouseTypeFilter,
  showFlockCardInformation = false,
  warehouseScope = 'header',
  allowImmediatePost = false,
  allowLockedRowDelete = false,
  showLineRemarks = false,
  lineQuantityLabel = 'To Transfer',
  bodyWeightLabel = 'Weight g',
  showLineTsDrNumber = false,
  excelIssueLines = false,
  showLineQuantityAllocationWarnings = true,
  showLineOnHandQuantity = true,
  showLineVariance = false,
  lockedLineQuantityEditable = false,
  showRemarksInActionRow = false,
  embedded = false,
  onSaved,
  onTransactionDateChange,
}: NewGoodsIssueProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { getValue } = useGlobalContext()
  const { setCollapsed } = useSidebar()
  const issueId = searchParams.get('id')
  const duplicateId = searchParams.get('duplicateId')
  const isPostMode = mode === 'post'
  const cannotInsert = usePermission(`${permissionPath}/insert`)
  const cannotEdit = usePermission(`${permissionPath}/edit`)
  const [issue, setIssue] = useState<GoodsIssue | null>(null)
  useSyncDefaultFarm(issue?.farmId)
  const issueSnapshotRef = useRef(issue)
  issueSnapshotRef.current = issue
  const [items, setItems] = useState<Items[]>([])
  const [warehouses, setWarehouses] = useState<WarehouseData[]>([])
  const [farms, setFarms] = useState<GoodsReceiptFarm[]>([])
  const [uomGroups, setUomGroups] = useState<UomGroupOption[]>([])
  const [conversions, setConversions] = useState<UomConversionOption[]>([])
  const [itemGroups, setItemGroups] = useState<GoodsReceiptItemGroup[]>([])
  const [batchRules, setBatchRules] = useState<GoodsReceiptBatchRule[]>([])
  const [batchOptions, setBatchOptions] = useState<Record<string, GoodsIssueOnHandBatch[]>>({})
  const [loadingBatchOptions, setLoadingBatchOptions] = useState<Record<string, boolean>>({})
  const [batchAllocationDrafts, setBatchAllocationDrafts] = useState<Record<string, number>>({})
  const [flockCardInfo, setFlockCardInfo] = useState<GoodsIssueFlockCardInfo | null>(null)
  const [loadingFlockCardInfo, setLoadingFlockCardInfo] = useState(false)
  const [lineFlockCardInfo, setLineFlockCardInfo] = useState<Record<string, {
    loading: boolean
    info: GoodsIssueFlockCardInfo | null
  }>>({})
  const [linePlacementBatches, setLinePlacementBatches] = useState<Record<string, DeliveryPlacementBatch[]>>({})
  const [loadingLinePlacementBatches, setLoadingLinePlacementBatches] = useState<Record<string, boolean>>({})
  const lineFlockCardCacheRef = useRef<Record<string, {
    info: GoodsIssueFlockCardInfo | null
    placementBatches: DeliveryPlacementBatch[]
  }>>({})
  const batchSelectionActionsRef = useRef<{
    getBatchOptionsForLine?: (line: GoodsIssueLine) => GoodsIssueOnHandBatch[]
    selectBatch?: (line: GoodsIssueLine, batchNumber: string) => Promise<void>
    autoSelectDeliveryBatches?: (line: GoodsIssueLine) => void
  }>({})
  const itemSelectionActionsRef = useRef<{
    getItemsForLine?: (line: GoodsIssueLine) => Items[]
    selectItem?: (line: GoodsIssueLine, value: string) => Promise<void>
  }>({})
  const handledAutoBatchSelectionRef = useRef<Record<string, string>>({})
  const initializedDeliveryFarmRef = useRef<string>('')
  const [activeBatchLineId, setActiveBatchLineId] = useState<GoodsIssueLine['id'] | null>(null)
  const [batchTrailTarget, setBatchTrailTarget] = useState<BatchTrailTarget | null>(null)
  const [batchTrailCache, setBatchTrailCache] = useState<Record<string, BatchTransactionTrail[]>>({})
  const [loadingBatchTrailKey, setLoadingBatchTrailKey] = useState('')
  const [batchTrailErrors, setBatchTrailErrors] = useState<Record<string, string>>({})
  const [deliveryBatchAutoSelection, setDeliveryBatchAutoSelection] = useState(false)
  const [eligibleDeliveryBuildingCodes, setEligibleDeliveryBuildingCodes] = useState<Set<string> | null>(null)
  const [loadingEligibleBuildings, setLoadingEligibleBuildings] = useState(false)
  const [noAvailableDeliveryBuildings, setNoAvailableDeliveryBuildings] = useState(false)
  const [deliverySettingsError, setDeliverySettingsError] = useState('')
  const [deliverySettingsRetry, setDeliverySettingsRetry] = useState(0)
  const [postConfirmOpen, setPostConfirmOpen] = useState(false)
  const [postBatchBalances, setPostBatchBalances] = useState<Record<string, PostBatchBalance>>({})
  const [lineCount, setLineCount] = useState(1)
  const [loadingReferences, setLoadingReferences] = useState(true)
  const [saving, setSaving] = useState(false)
  const [pastingDelivery, setPastingDelivery] = useState(false)
  const [reallocatingQuantities, setReallocatingQuantities] = useState(false)
  const [cleanupSummaries, setCleanupSummaries] = useState<CleanupCycleSummary[]>([])
  const [loadingCleanupSummaries, setLoadingCleanupSummaries] = useState(false)
  const [cleanupSummaryError, setCleanupSummaryError] = useState('')
  const [activeIssueTab, setActiveIssueTab] = useState('lines')
  const cleanupTypeAllocationRequestIdRef = useRef(0)
  const [cleanupTypeAllocationRequest, setCleanupTypeAllocationRequest] = useState<CleanupTypeAllocationRequest | null>(null)
  const usesLineWarehouse = warehouseScope === 'line'
  const isBroilerCycleIssue = triggeredBy === 'BR-DR' || triggeredBy === 'BR-CU'
  const usesDatabaseAssignedDocumentNumber = triggeredBy === 'BR-DR'
  const usesBroilerLineLayout = usesLineWarehouse && isBroilerCycleIssue
  const getAllocationGroupKey = useCallback((line: GoodsIssueLine) => triggeredBy === 'BR-CU'
    ? `${line.fromWarehouseCode.trim().toUpperCase()}::${line.itemCode.trim().toUpperCase()}`
    : line.allocationGroupKey || String(line.id), [triggeredBy])
  const isSameAllocationGroup = (left: GoodsIssueLine, right: GoodsIssueLine) =>
    getAllocationGroupKey(left) === getAllocationGroupKey(right)
  const isCleanup = triggeredBy === 'BR-CU'

  useEffect(() => {
    setCollapsed(true)
  }, [setCollapsed])

  useEffect(() => {
    let cancelled = false

    async function loadPageData() {
      try {
        if (isPostMode && !issueId) {
          toast(`Select a draft ${listLabel.toLowerCase()} transaction to post.`)
          router.push(basePath)
          return
        }

        const cachedItems = asArray<Items>(getValue('itemmaster'))
          .filter(item => item.void === 1 || item.void == null)
        const cachedWarehouses = getCachedWarehouses(getValue('warehouses'))
          .filter(warehouse => !('is_active' in warehouse) || warehouse.is_active !== false)
        const canUseCachedWarehouses = !warehouseTypeFilter ||
          cachedWarehouses.some(warehouse => 'warehouse_type' in warehouse)

        const referencesPromise = cachedItems.length > 0 && cachedWarehouses.length > 0 && canUseCachedWarehouses
          ? getGoodsIssueReferences().then(references => ({
            ...references,
            items: cachedItems,
            warehouses: cachedWarehouses,
          }))
          : getGoodsIssueReferences()

        const sourceIssueId = issueId ?? duplicateId
        const isDuplicating = !issueId && Boolean(duplicateId)
        const [references, savedIssue, giNo] = await Promise.all([
          referencesPromise,
          sourceIssueId ? getGoodsIssueById(Number(sourceIssueId), triggeredBy) : Promise.resolve(null),
          issueId || !isBroilerCycleIssue || usesDatabaseAssignedDocumentNumber
            ? Promise.resolve('')
            : createGoodsIssueNumber(documentPrefix),
        ])

        if (cancelled) return

        if (savedIssue && savedIssue.triggeredBy !== triggeredBy) {
          toast(`This document belongs to ${savedIssue.triggeredBy}.`)
          router.push(basePath)
          return
        }

        const requestedQtyByGroup = new Map<string, number>()
        if (isDuplicating && savedIssue) {
          savedIssue.lines.forEach(line => {
            const groupKey = triggeredBy === 'BR-CU'
              ? `${line.fromWarehouseId ?? line.fromWarehouseCode}|${line.itemId ?? line.itemCode}`
              : line.allocationGroupKey || String(line.id)
            requestedQtyByGroup.set(
              groupKey,
              (requestedQtyByGroup.get(groupKey) ?? 0) + Number(line.altQty || 0),
            )
          })
        }

        const nextIssue: GoodsIssue = isDuplicating && savedIssue
          ? {
              ...savedIssue,
              id: null,
              giNo,
              issueDate: today(),
              status: 'Draft',
              createdAt: new Date().toISOString(),
              triggeredBy,
              lines: savedIssue.lines.map(line => {
                const groupKey = triggeredBy === 'BR-CU'
                  ? `${line.fromWarehouseId ?? line.fromWarehouseCode}|${line.itemId ?? line.itemCode}`
                  : line.allocationGroupKey || String(line.id)
                return {
                  ...line,
                  id: createUuid(),
                  requestedAltQty: requestedQtyByGroup.get(groupKey) ?? Number(line.altQty || 0),
                }
              }),
            }
          : savedIssue
            ? { ...savedIssue, triggeredBy: savedIssue.triggeredBy || triggeredBy }
            : { ...emptyIssue(giNo), triggeredBy }

        if (!savedIssue && useDefaultFarm) {
          const defaultFarmReference = getValue('DefaultFarmId')
            ?? getValue('UserInfoAuthSession')?.[0]?.default_farm
          const defaultFarmId = resolveFarmId(references.farms, defaultFarmReference)
          const defaultFarm = references.farms.find(farm => farm.id === defaultFarmId)
          const farmToAutoSelect = defaultFarm ?? null

          if (farmToAutoSelect) {
            const availableWarehouses = getWarehousesForFarm(farmToAutoSelect, references.warehouses, warehouseTypeFilter)
            const autoSelectedWarehouse = !usesLineWarehouse && availableWarehouses.length === 1
              ? availableWarehouses[0]
              : null

            nextIssue.farmId = farmToAutoSelect.id
            nextIssue.farmCode = farmToAutoSelect.code ?? ''
            nextIssue.farmName = farmToAutoSelect.name ?? ''
            nextIssue.fromWarehouseId = autoSelectedWarehouse?.id ?? null
            nextIssue.fromWarehouseCode = autoSelectedWarehouse?.whse_code ?? ''
            nextIssue.fromWarehouseName = autoSelectedWarehouse?.whse_name ?? ''
            nextIssue.lines = nextIssue.lines.map(line => clearWarehouseSensitiveLineData(line, autoSelectedWarehouse))
          }
        }

        setIssue(nextIssue)
        setItems(references.items)
        setWarehouses(references.warehouses)
        setFarms(references.farms)
        setUomGroups(references.uomGroups)
        setConversions(references.conversions)
        setItemGroups(references.itemGroups)
        setBatchRules(references.batchRules)
      } catch (error) {
        const message = getErrorMessage(error)
        console.error('Goods issue load failed:', message, error)
        toast(message || 'Reference data could not be loaded.')
      } finally {
        if (!cancelled) setLoadingReferences(false)
      }
    }

    loadPageData()

    return () => {
      cancelled = true
    }
  }, [basePath, documentPrefix, duplicateId, getValue, isBroilerCycleIssue, isPostMode, issueId, listLabel, router, triggeredBy, useDefaultFarm, usesDatabaseAssignedDocumentNumber, usesLineWarehouse, warehouseTypeFilter])

  const selectedFarm = useMemo(
    () => farms.find(farm => farm.id === issue?.farmId),
    [farms, issue?.farmId],
  )

  const farmWarehouses = useMemo(
    () => getWarehousesForFarm(selectedFarm, warehouses, warehouseTypeFilter),
    [selectedFarm, warehouses, warehouseTypeFilter],
  )
  const deliveryFarmWarehouses = useMemo(
    () => !isBroilerCycleIssue
      ? farmWarehouses
      : farmWarehouses.filter(warehouse =>
          eligibleDeliveryBuildingCodes?.has(String(warehouse.whse_code ?? '').trim().toUpperCase()),
        ),
    [eligibleDeliveryBuildingCodes, farmWarehouses, isBroilerCycleIssue],
  )

  useEffect(() => {
    let cancelled = false

    async function loadDeliverySettings() {
      setDeliverySettingsError('')
      if (!isBroilerCycleIssue || !issue?.farmId) {
        setLoadingEligibleBuildings(false)
        setDeliveryBatchAutoSelection(false)
        setEligibleDeliveryBuildingCodes(null)
        setNoAvailableDeliveryBuildings(false)
        initializedDeliveryFarmRef.current = ''
        return
      }

      setLoadingEligibleBuildings(true)
      setEligibleDeliveryBuildingCodes(new Set())
      try {
        const cleanupSettings = triggeredBy === 'BR-CU'
          ? await getBrCleanupSettings(Number(issue.farmId))
          : null
        const deliverySettings = triggeredBy === 'BR-DR'
          ? await getBrDeliverySettings(Number(issue.farmId))
          : null
        if (cancelled) return

        setDeliveryBatchAutoSelection(
          triggeredBy === 'BR-CU' || Boolean(deliverySettings?.batch_auto_selection),
        )

        const farmKey = `${issue.farmId}:${issue.farmCycleId ?? ''}`
        const shouldInitializeBuildings =
          !loadingReferences &&
          !issue.id &&
          !duplicateId &&
          issue.status === 'Draft' &&
          initializedDeliveryFarmRef.current !== farmKey

        const availableCards = await getAvailableDeliveryFlockCards({
          farmId: Number(issue.farmId),
          farmCycleId: issue.farmCycleId,
          targetAge: Number(cleanupSettings?.target_cleanup_age ?? deliverySettings?.target_delivery_age ?? 0),
          cleanupCycleInventory: triggeredBy === 'BR-CU',
        })
        if (cancelled) return

        const warehouseById = new Map(
          farmWarehouses.map(warehouse => [Number(warehouse.id), warehouse]),
        )
        const warehouseByCode = new Map(
          farmWarehouses.map(warehouse => [
            String(warehouse.whse_code ?? '').trim().toUpperCase(),
            warehouse,
          ]),
        )
        const availableBuildings = availableCards.flatMap(card => {
          const warehouse =
            warehouseById.get(Number(card.buildingWarehouseId ?? 0)) ??
            warehouseByCode.get(card.buildingCode.trim().toUpperCase())
          return warehouse ? [warehouse] : []
        })

        setEligibleDeliveryBuildingCodes(new Set(
          availableBuildings.map(warehouse => String(warehouse.whse_code ?? '').trim().toUpperCase()),
        ))
        setNoAvailableDeliveryBuildings(availableBuildings.length === 0)
        if (!shouldInitializeBuildings) return

        initializedDeliveryFarmRef.current = farmKey
        setIssue(current => {
          if (!current || String(current.farmId) !== farmKey || current.id) return current
          return {
            ...current,
            lines: availableBuildings.length > 0
              ? availableBuildings.map(warehouse =>
                  clearWarehouseSensitiveLineData(newLine(), warehouse),
                )
              : [newLine()],
          }
        })
      } catch (error) {
        if (!cancelled) {
          const message = error instanceof Error ? error.message
            : error && typeof error === 'object' && 'message' in error ? String(error.message)
              : 'Unable to load eligible buildings. Please retry.'
          setDeliverySettingsError(message)
          setNoAvailableDeliveryBuildings(false)
          setDeliveryBatchAutoSelection(false)
          setEligibleDeliveryBuildingCodes(new Set())
          initializedDeliveryFarmRef.current = ''
        }
      } finally {
        if (!cancelled) setLoadingEligibleBuildings(false)
      }
    }

    handledAutoBatchSelectionRef.current = {}
    loadDeliverySettings()

    return () => {
      cancelled = true
    }
  }, [
    duplicateId,
    farmWarehouses,
    issue?.farmId,
    issue?.farmCycleId,
    issue?.id,
    issue?.status,
    loadingReferences,
    triggeredBy,
    isBroilerCycleIssue,
    deliverySettingsRetry,
  ])

  const lineWarehouseSignature = useMemo(
    () => JSON.stringify(issue?.lines.map(line => ({ id: String(line.id), fromWarehouseId: line.fromWarehouseId,
      fromWarehouseCode: line.fromWarehouseCode, flockCardId: line.flockCardId })) ?? []),
    [issue?.lines],
  )

  const lineWarehouseLookups = useMemo(
    () => JSON.parse(lineWarehouseSignature) as Array<Pick<GoodsIssueLine, 'id' | 'fromWarehouseId' | 'fromWarehouseCode' | 'flockCardId'>>,
    [lineWarehouseSignature],
  )

  useEffect(() => {
    let cancelled = false

    async function loadCleanupSummaries() {
      if (!isCleanup || !issue?.farmId) {
        setCleanupSummaries([])
        setCleanupSummaryError('')
        return
      }

      const buildings = Array.from(new Map(
        lineWarehouseLookups
          .filter(line => line.fromWarehouseCode)
          .map(line => [
            `${line.fromWarehouseId ?? ''}|${line.fromWarehouseCode.trim().toUpperCase()}`,
            { warehouseId: line.fromWarehouseId, warehouseCode: line.fromWarehouseCode },
          ]),
      ).values())

      if (buildings.length === 0) {
        setCleanupSummaries([])
        setCleanupSummaryError('')
        return
      }

      setLoadingCleanupSummaries(true)
      setCleanupSummaryError('')
      try {
        const summaries = await getCleanupCycleSummaries({
          farmId: Number(issue.farmId),
          farmCycleId: issue.farmCycleId,
          cleanupDocumentId: issue.id,
          buildings,
        })
        if (!cancelled) setCleanupSummaries(summaries)
      } catch (error) {
        console.error(error)
        if (!cancelled) {
          setCleanupSummaries([])
          setCleanupSummaryError(error instanceof Error ? error.message : 'Unable to load Clean up summary.')
        }
      } finally {
        if (!cancelled) setLoadingCleanupSummaries(false)
      }
    }

    void loadCleanupSummaries()
    return () => { cancelled = true }
  }, [isCleanup, issue?.farmCycleId, issue?.farmId, issue?.id, lineWarehouseLookups])

  useEffect(() => {
    let cancelled = false

    async function loadFlockCardInfo() {
      if (usesLineWarehouse || !showFlockCardInformation || !issue?.farmId || !issue.fromWarehouseCode) {
        setFlockCardInfo(null)
        return
      }

      setLoadingFlockCardInfo(true)
      try {
        const info = await getDeliveryFlockCardInfo({
          farmId: issue.farmId,
          farmCycleId: issue.farmCycleId,
          buildingWarehouseId: issue.fromWarehouseId,
          buildingCode: issue.fromWarehouseCode,
        })

        if (!cancelled) setFlockCardInfo(info)
      } catch (error) {
        console.error(error)
        if (!cancelled) {
          setFlockCardInfo(null)
          toast('Flock card information could not be loaded.')
        }
      } finally {
        if (!cancelled) setLoadingFlockCardInfo(false)
      }
    }

    loadFlockCardInfo()

    return () => {
      cancelled = true
    }
  }, [issue?.farmCycleId, issue?.farmId, issue?.fromWarehouseCode, issue?.fromWarehouseId, showFlockCardInformation, usesLineWarehouse])

  useEffect(() => {
    if (isBroilerCycleIssue) lineFlockCardCacheRef.current = {}
  }, [isBroilerCycleIssue, issue?.id, issue?.status])

  useEffect(() => {
    let cancelled = false

    async function loadLineFlockCardInfo() {
      if (!usesLineWarehouse || !showFlockCardInformation || !issue?.farmId) {
        setLineFlockCardInfo({})
        setLinePlacementBatches({})
        setLoadingLinePlacementBatches({})
        lineFlockCardCacheRef.current = {}
        return
      }

      const linesWithBuildings = lineWarehouseLookups.filter(line => line.fromWarehouseCode)
      const activeLineIds = new Set(lineWarehouseLookups.map(line => String(line.id)))
      const missingLookups = new Map<string, {
        farmId: number
        farmCycleId: number | null
        buildingWarehouseId: number | null
        buildingCode: string
        flockCardId?: number | null
      }>()

      const applyHarvestDefaults = () => {
        if (triggeredBy !== 'BR-DR') return
        setIssue(current => current ? {
          ...current,
          lines: current.lines.map(line => {
            const lookupKey = getLineFlockCardLookupKey(current.farmId, current.farmCycleId, line)
            const info = lookupKey ? lineFlockCardCacheRef.current[lookupKey]?.info : null
            if (current.status !== 'Draft') return line
            const age = calculateBirdAgeFromPlacementDate(
              info?.placementDate ?? '',
              line.deliveredDate ?? '',
            )
            const averageLiveWeight = line.averageLiveWeight === undefined && age != null
              ? info?.bodyWeightsByAge[String(age)] ?? null
              : line.averageLiveWeight
            return age == null
              ? line
              : { ...line, harvestAge: age, averageLiveWeight }
          }),
        } : current)
      }

      lineWarehouseLookups.forEach(line => {
        const lookupKey = getLineFlockCardLookupKey(issue.farmId, issue.farmCycleId, line)
        const cached = lookupKey ? lineFlockCardCacheRef.current[lookupKey] : null

        if (lookupKey && !cached) {
          missingLookups.set(lookupKey, {
            farmId: Number(issue.farmId),
            farmCycleId: issue.farmCycleId,
            buildingWarehouseId: line.fromWarehouseId,
            buildingCode: line.fromWarehouseCode,
            flockCardId: line.flockCardId ?? (issue.status === 'Draft' ? undefined : null),
          })
        }
      })

      setLineFlockCardInfo(current => {
        const nextState: Record<string, { loading: boolean; info: GoodsIssueFlockCardInfo | null }> = {}

        lineWarehouseLookups.forEach(line => {
          const id = String(line.id)
          const lookupKey = getLineFlockCardLookupKey(issue.farmId, issue.farmCycleId, line)
          const cached = lookupKey ? lineFlockCardCacheRef.current[lookupKey] : null

          nextState[id] = cached
            ? { loading: false, info: cached.info }
            : {
                loading: Boolean(lookupKey),
                info: current[id]?.info ?? null,
              }
        })

        return nextState
      })

      setLinePlacementBatches(current => {
        const nextBatches: Record<string, DeliveryPlacementBatch[]> = {}

        lineWarehouseLookups.forEach(line => {
          const id = String(line.id)
          const lookupKey = getLineFlockCardLookupKey(issue.farmId, issue.farmCycleId, line)
          const cached = lookupKey ? lineFlockCardCacheRef.current[lookupKey] : null
          nextBatches[id] = cached?.placementBatches ?? current[id] ?? []
        })

        Object.keys(nextBatches).forEach(id => {
          if (!activeLineIds.has(id)) delete nextBatches[id]
        })

        return nextBatches
      })
      setLoadingLinePlacementBatches(() => {
        const nextLoading: Record<string, boolean> = {}

        lineWarehouseLookups.forEach(line => {
          const id = String(line.id)
          const lookupKey = getLineFlockCardLookupKey(issue.farmId, issue.farmCycleId, line)
          const cached = lookupKey ? lineFlockCardCacheRef.current[lookupKey] : null
          nextLoading[id] = Boolean(lookupKey && !cached)
        })

        Object.keys(nextLoading).forEach(id => {
          if (!activeLineIds.has(id)) delete nextLoading[id]
        })

        return nextLoading
      })

      if (missingLookups.size === 0) {
        applyHarvestDefaults()
        return
      }

      const infoResults = await Promise.all(
        Array.from(missingLookups.entries()).map(async ([lookupKey, params]) => {
          try {
            const info = await getDeliveryFlockCardInfo({
              farmId: params.farmId,
              farmCycleId: params.farmCycleId,
              buildingWarehouseId: params.buildingWarehouseId,
              buildingCode: params.buildingCode,
              cleanupDocumentId: isCleanup ? issue.id : null,
              flockCardId: params.flockCardId,
            })
            return { lookupKey, info }
          } catch (error) {
            console.error(error)
            return { lookupKey, info: null }
          }
        }),
      )

      if (cancelled) return

      infoResults.forEach(result => {
        lineFlockCardCacheRef.current[result.lookupKey] = {
          info: result.info,
          placementBatches: lineFlockCardCacheRef.current[result.lookupKey]?.placementBatches ?? [],
        }
      })

      applyHarvestDefaults()

      setLineFlockCardInfo(() => {
        const updated: Record<string, { loading: boolean; info: GoodsIssueFlockCardInfo | null }> = {}
        lineWarehouseLookups.forEach(line => {
          const id = String(line.id)
          const lookupKey = getLineFlockCardLookupKey(issue.farmId, issue.farmCycleId, line)
          const cached = lookupKey ? lineFlockCardCacheRef.current[lookupKey] : null
          updated[id] = { loading: false, info: cached?.info ?? null }
        })
        infoResults.forEach(result => {
          const matchingLines = linesWithBuildings.filter(line =>
            getLineFlockCardLookupKey(issue.farmId, issue.farmCycleId, line) === result.lookupKey,
          )
          matchingLines.forEach(line => {
            updated[String(line.id)] = { loading: false, info: result.info }
          })
        })
        return updated
      })

      const cleanupCycleBatches = isCleanup && issue.farmId && issue.farmCycleId
        ? await getCleanupCycleInventoryBatches(Number(issue.farmId), Number(issue.farmCycleId))
        : undefined
      if (cancelled) return

      const placementResults = await Promise.all(
        infoResults.map(async result => {
          try {
            const placementBatches = result.info?.cardNo
              ? await getDeliveryFlockCardPlacementBatches({
                  flockCardId: result.info.id,
                  farmId: result.info.farmId,
                  buildingWarehouseId: result.info.buildingWarehouseId,
                  buildingCode: result.info.buildingCode,
                  cycleNumber: result.info.cycleNumber,
                  farmCycleId: result.info.farmCycleId,
                  cleanupCycleInventory: isCleanup,
                  cleanupCycleBatches,
                })
              : []
            return { lookupKey: result.lookupKey, placementBatches }
          } catch (error) {
            console.error(error)
            return { lookupKey: result.lookupKey, placementBatches: [] }
          }
        }),
      )

      if (cancelled) return

      placementResults.forEach(result => {
        const cached = lineFlockCardCacheRef.current[result.lookupKey]
        lineFlockCardCacheRef.current[result.lookupKey] = {
          info: cached?.info ?? null,
          placementBatches: result.placementBatches,
        }
      })

      setLinePlacementBatches(() => {
        const updated: Record<string, DeliveryPlacementBatch[]> = {}
        lineWarehouseLookups.forEach(line => {
          const lookupKey = getLineFlockCardLookupKey(issue.farmId, issue.farmCycleId, line)
          const cached = lookupKey ? lineFlockCardCacheRef.current[lookupKey] : null
          updated[String(line.id)] = cached?.placementBatches ?? []
        })
        return updated
      })
      setLoadingLinePlacementBatches(current => {
        const updated = { ...current }
        placementResults.forEach(result => {
          const matchingLines = linesWithBuildings.filter(line =>
            getLineFlockCardLookupKey(issue.farmId, issue.farmCycleId, line) === result.lookupKey,
          )
          matchingLines.forEach(line => {
            updated[String(line.id)] = false
          })
        })
        return updated
      })
    }

    loadLineFlockCardInfo()

    return () => {
      cancelled = true
    }
  }, [isCleanup, issue?.farmCycleId, issue?.farmId, issue?.id, issue?.status, lineWarehouseLookups, showFlockCardInformation, triggeredBy, usesLineWarehouse])

  const farmOptions = useMemo(
    () => farms.map(farm => ({
      code: String(farm.id),
      name: farm.code ? `${farm.code} - ${farm.name}` : farm.name || String(farm.id),
    })),
    [farms],
  )

  const itemGroupIdByCode = useMemo(() => {
    const map = new Map<string, number>()
    itemGroups.forEach(group => {
      const code = String(group.code ?? '').trim().toUpperCase()
      if (code) map.set(code, group.id)
    })
    return map
  }, [itemGroups])

  const updateLine = (id: GoodsIssueLine['id'], changes: Partial<GoodsIssueLine>) => {
    setIssue(current => current
      ? { ...current, lines: current.lines.map(line => line.id === id ? { ...line, ...changes } : line) }
      : current,
    )
  }

  const getAllocationLines = (line: GoodsIssueLine) =>
    issue?.lines.filter(candidate => isSameAllocationGroup(candidate, line)) ?? [line]

  const replaceAllocationGroup = (line: GoodsIssueLine, replacement: GoodsIssueLine) => {
    const groupKey = getAllocationGroupKey(line)
    setIssue(current => {
      if (!current) return current
      let replaced = false
      return {
        ...current,
        lines: current.lines.flatMap(candidate => {
          if (getAllocationGroupKey(candidate) !== groupKey) return [candidate]
          if (replaced) return []
          replaced = true
          return [{ ...replacement, allocationGroupKey: line.allocationGroupKey || String(line.id) }]
        }),
      }
    })
  }

  const updateRequestedLineQuantity = (line: GoodsIssueLine, requestedAltQty: number) => {
    const groupKey = getAllocationGroupKey(line)
    const group = getAllocationLines(line)
    const hasBatchAllocation = group.some(candidate => Boolean(candidate.batchNumber))
    setIssue(current => current ? {
      ...current,
      lines: current.lines.map(candidate => {
        if (getAllocationGroupKey(candidate) !== groupKey) return candidate
        return {
          ...candidate,
          requestedAltQty,
          ...(!hasBatchAllocation ? {
            altQty: requestedAltQty,
            baseQty: calculateBaseQty(requestedAltQty, candidate.altUom, candidate.baseUom),
          } : {}),
        }
      }),
    } : current)
  }

  const getSelectedItem = useCallback((line: GoodsIssueLine) =>
    items.find(item => item.id === line.itemId), [items])

  const getItemGroupId = (item: Items) => {
    const rawGroup = String(item.item_group ?? '').trim()
    const numericGroup = Number(rawGroup)
    if (Number.isFinite(numericGroup) && numericGroup > 0) return numericGroup
    return itemGroupIdByCode.get(rawGroup.toUpperCase()) ?? null
  }

  const getBatchRuleForLine = (line: GoodsIssueLine) => {
    const item = getSelectedItem(line)
    if (!item || !issue) return null

    if (!itemUsesBatchManagement(item)) return null

    const itemGroupId = getItemGroupId(item)
    const matchedRules = batchRules.filter(rule => {
      if (rule.item_id && rule.item_id !== item.id) return false
      if (rule.warehouse_id && rule.warehouse_id !== line.fromWarehouseId) return false
      if (rule.branch_id && rule.branch_id !== issue.farmId) return false
      if (rule.item_group_id && rule.item_group_id !== itemGroupId) return false
      return true
    })

    return matchedRules.sort((left, right) => {
      return batchRulePriority(right) - batchRulePriority(left)
    })[0] ?? null
  }

  const itemNeedsBatch = (line: GoodsIssueLine) => {
    const item = getSelectedItem(line)
    return itemUsesBatchManagement(item)
  }

  const calculateBaseQty = useCallback((altQty: number, altUom: string, groupCode: string) => {
    if (!altUom || !groupCode) return 0

    const conversion = conversions.find(
      option =>
        option.groupCode.toUpperCase() === groupCode.trim().toUpperCase() &&
        option.uomCode.toUpperCase() === altUom.trim().toUpperCase(),
    )

    return conversion ? altQty * conversion.baseQty : 0
  }, [conversions])

  const getRequestedLineQuantity = (line: GoodsIssueLine) =>
    line.requestedAltQty ?? getAllocationLines(line).reduce(
      (total, candidate) => total + Number(candidate.altQty || 0),
      0,
    )

  const getLineWithRecalculatedQuantity = (line: GoodsIssueLine): GoodsIssueLine => {
    const altQty = Number(line.altQty || 0)

    return {
      ...line,
      altQty,
      baseQty: calculateBaseQty(altQty, line.altUom, line.baseUom),
      batchRuleId: getBatchRuleForLine(line)?.id ?? null,
    }
  }

  const lineHasEnteredItem = (line: GoodsIssueLine) =>
    Boolean(line.itemCode.trim() || line.description.trim() || line.itemId)

  const lineHasInvalidQuantity = (line: GoodsIssueLine) =>
    !line.baseUom || !line.altUom || !Number.isFinite(line.altQty) || !Number.isFinite(line.baseQty) ||
    (isCleanup
      ? line.altQty < 0 || line.baseQty < 0
      : line.altQty <= 0 || line.baseQty <= 0)

  const getGroupUoms = useCallback((groupCode: string) => {
    const seen = new Set<string>()
    return conversions
      .filter(conversion => conversion.groupCode === groupCode)
      .filter(conversion => {
        const code = conversion.uomCode.toUpperCase()
        if (seen.has(code)) return false
        seen.add(code)
        return true
      })
  }, [conversions])

  const getSelectedGroup = (groupCode: string) =>
    uomGroups.find(group => group.code === groupCode)

  const getSelectedConversion = (groupCode: string, uomCode: string) =>
    conversions.find(
      conversion =>
        conversion.groupCode === groupCode &&
        conversion.uomCode.toUpperCase() === uomCode.toUpperCase(),
    )

  const getDefaultAltUom = useCallback((groupCode: string) =>
    uomGroups.find(group => group.code === groupCode)?.defaultUomCode ??
    getGroupUoms(groupCode)[0]?.uomCode ?? '', [getGroupUoms, uomGroups])

  const refreshLineOnHand = async (line: GoodsIssueLine) => {
    if (!canSearchLineInventory(line)) return

    const needsBatch = itemNeedsBatch(line)
    const key = batchOptionKey(line)

    if (needsBatch) {
      setLoadingBatchOptions(current => ({ ...current, [key]: true }))
    }

    try {
      const [onHandQty, batches] = await Promise.all([
        getItemWarehouseOnHand(line.itemCode, line.fromWarehouseCode, needsBatch ? line.batchNumber : undefined),
        needsBatch ? getOnHandBatches(line.itemCode, line.fromWarehouseCode) : Promise.resolve([]),
      ])

      setBatchOptions(current => ({
        ...current,
        [key]: batches,
      }))

      updateLine(line.id, { onHandQty })
    } finally {
      if (needsBatch) {
        setLoadingBatchOptions(current => ({ ...current, [key]: false }))
      }
    }
  }

  const selectFarm = (value: string) => {
    const farm = farms.find(candidate => String(candidate.id) === value)
    const autoSelectedWarehouse = (() => {
      const availableWarehouses = getWarehousesForFarm(farm, warehouses, warehouseTypeFilter)
      return !usesLineWarehouse && availableWarehouses.length === 1 ? availableWarehouses[0] : null
    })()
    const updatedLines = issue?.lines.map(line =>
      clearWarehouseSensitiveLineData(line, autoSelectedWarehouse),
    ) ?? []

    setIssue(current => current ? {
      ...current,
      farmId: farm?.id ?? null,
      farmCode: farm?.code ?? '',
      farmName: farm?.name ?? '',
      farmCycleId: null,
      farmCycleMask: '',
      fromWarehouseId: autoSelectedWarehouse?.id ?? null,
      fromWarehouseCode: autoSelectedWarehouse?.whse_code ?? '',
      fromWarehouseName: autoSelectedWarehouse?.whse_name ?? '',
      lines: current.lines.map(line => clearWarehouseSensitiveLineData(line, autoSelectedWarehouse)),
    } : current)

    updatedLines
      .filter(canSearchLineInventory)
      .forEach(line => {
        refreshLineOnHand(line).catch(console.error)
      })
  }

  const selectHeaderWarehouse = (value: string) => {
    const warehouse = farmWarehouses.find(candidate => candidate.whse_code === value) ?? null
    const updatedLines = issue?.lines.map(line => clearWarehouseSensitiveLineData(line, warehouse)) ?? []

    setIssue(current => {
      if (!current) return current

      return {
        ...current,
        fromWarehouseId: warehouse?.id ?? null,
        fromWarehouseCode: warehouse?.whse_code ?? '',
        fromWarehouseName: warehouse?.whse_name ?? '',
        lines: current.lines.map(line => clearWarehouseSensitiveLineData(line, warehouse)),
      }
    })

    updatedLines
      .filter(canSearchLineInventory)
      .forEach(line => {
        refreshLineOnHand(line).catch(console.error)
      })
  }

  const selectLineWarehouse = async (line: GoodsIssueLine, value: string) => {
    const warehouse = farmWarehouses.find(candidate => candidate.whse_code === value) ?? null
    const requestedAltQty = getRequestedLineQuantity(line)
    const updatedLine = {
      ...clearWarehouseSensitiveLineData(line, warehouse),
      requestedAltQty,
      altQty: requestedAltQty,
      baseQty: calculateBaseQty(requestedAltQty, line.altUom, line.baseUom),
    }

    replaceAllocationGroup(line, updatedLine)

    if (canSearchLineInventory(updatedLine)) {
      await refreshLineOnHand(updatedLine)
    }
  }

  const selectItem = async (line: GoodsIssueLine, value: string) => {
    const item = items.find(candidate => candidate.item_code === value)
    const baseUom = item?.inventory_uom || item?.unit_measure || ''
    const altUom = getDefaultAltUom(baseUom)
    const requestedAltQty = getRequestedLineQuantity(line) || 1
    const updatedLine = {
      ...line,
      itemId: item?.id ?? null,
      itemCode: item?.item_code ?? '',
      description: item?.item_name || item?.description || '',
      batchRuleId: null,
      batchNumber: '',
      manufacturingDate: '',
      expiryDate: '',
      altQty: requestedAltQty,
      altUom,
      baseQty: calculateBaseQty(requestedAltQty, altUom, baseUom),
      baseUom,
      fromWarehouseId: usesLineWarehouse ? line.fromWarehouseId : issue?.fromWarehouseId ?? line.fromWarehouseId,
      fromWarehouseCode: usesLineWarehouse ? line.fromWarehouseCode : issue?.fromWarehouseCode ?? line.fromWarehouseCode,
      fromWarehouseName: usesLineWarehouse ? line.fromWarehouseName : issue?.fromWarehouseName ?? line.fromWarehouseName,
      onHandQty: 0,
      requestedAltQty,
    }

    const batchRule = item ? getBatchRuleForLine(updatedLine) : null
    replaceAllocationGroup(line, {
      ...updatedLine,
      batchRuleId: batchRule?.id ?? null,
    })

    const lineForRefresh = {
      ...updatedLine,
      batchRuleId: batchRule?.id ?? null,
    }

    if (!lineHasPlacementBatchOptions(lineForRefresh)) {
      await refreshLineOnHand(lineForRefresh)
    }
  }

  const getRawBatchOptionsForLine = (line: GoodsIssueLine): DeliveryPlacementBatch[] => {
    const placementBatches = linePlacementBatches[String(line.id)] ?? []
    if (usesLineWarehouse && placementBatches.length > 0) {
      const selectedItemCode = line.itemCode.trim().toUpperCase()
      const matchingBatches = selectedItemCode
        ? placementBatches.filter(batch => batch.itemCode.trim().toUpperCase() === selectedItemCode)
        : placementBatches
      return matchingBatches.filter(batch => batch.onHandQty > 0 || batch.cleanupZeroBalance || batch.batchNumber === line.batchNumber)
    }

    return batchOptions[batchOptionKey(line)] ?? []
  }

  const getAllocatedBaseQtyForBatch = (line: GoodsIssueLine) => {
    if (!issue || !line.itemCode || !line.fromWarehouseCode || !line.batchNumber) return 0

    const key = allocatedBatchKey(line)

    return issue.lines.reduce((total, candidate) => {
      if (candidate.id === line.id || allocatedBatchKey(candidate) !== key) return total
      return total + Number(candidate.baseQty || 0)
    }, 0)
  }

  const getAvailableOnHandForLine = (line: GoodsIssueLine) => {
    if (!line.batchNumber) return line.onHandQty

    const rawBatch = getRawBatchOptionsForLine(line)
      .find(option => option.batchNumber.trim().toUpperCase() === line.batchNumber.trim().toUpperCase())
    const originalOnHandQty = rawBatch?.onHandQty ?? line.onHandQty

    return Math.max(0, originalOnHandQty - getAllocatedBaseQtyForBatch(line))
  }

  const getTotalBatchOnHandForLine = (line: GoodsIssueLine) =>
    getRawBatchOptionsForLine(line).reduce((total, batch) => total + Number(batch.onHandQty || 0), 0)

  const getCurrentDocumentRemainingOnHandForLine = (line: GoodsIssueLine) => {
    const totalOnHandQty = getTotalBatchOnHandForLine(line)
    if (!issue || !line.fromWarehouseCode.trim() || !line.itemCode.trim()) return totalOnHandQty

    const warehouseCode = line.fromWarehouseCode.trim().toUpperCase()
    const itemCode = line.itemCode.trim().toUpperCase()
    const currentDocumentQty = issue.lines.reduce((total, candidate) => {
      const matchesWarehouse = candidate.fromWarehouseCode.trim().toUpperCase() === warehouseCode
      const matchesItem = candidate.itemCode.trim().toUpperCase() === itemCode
      return matchesWarehouse && matchesItem
        ? total + Number(candidate.baseQty || 0)
        : total
    }, 0)

    return Math.max(totalOnHandQty - currentDocumentQty, 0)
  }

  const getBatchOptionsForLine = (line: GoodsIssueLine) =>
    getRawBatchOptionsForLine(line)
      .map(batch => {
        const optionLine = {
          ...line,
          itemCode: batch.itemCode || line.itemCode,
          fromWarehouseCode: batch.warehouseCode || line.fromWarehouseCode,
          batchNumber: batch.batchNumber,
        }
        const remainingOnHandQty = Math.max(0, batch.onHandQty - getAllocatedBaseQtyForBatch(optionLine))

        return {
          ...batch,
          onHandQty: remainingOnHandQty,
        }
      })
      .filter(batch => batch.onHandQty > 0 || batch.cleanupZeroBalance || batch.batchNumber === line.batchNumber)

  const lineHasPlacementBatchOptions = (line: GoodsIssueLine) =>
    usesLineWarehouse && (linePlacementBatches[String(line.id)]?.length ?? 0) > 0

  const getItemsForLine = (line: GoodsIssueLine) => {
    if (!usesLineWarehouse) return items

    const placementItemCodes = new Set(
      (linePlacementBatches[String(line.id)] ?? [])
        .map(batch => batch.itemCode.trim().toUpperCase())
        .filter(Boolean),
    )

    return items.filter(item => placementItemCodes.has(String(item.item_code ?? '').trim().toUpperCase()))
  }

  const canOpenBatchSelector = (line: Pick<GoodsIssueLine, 'id' | 'itemCode' | 'fromWarehouseCode'>) =>
    lineHasPlacementBatchOptions(line as GoodsIssueLine) || canSearchLineInventory(line)

  const selectBatch = async (line: GoodsIssueLine, batchNumber: string, requestedAllocationQty?: number) => {
    if (issue?.status !== 'Draft') return

    const options = getBatchOptionsForLine(line)
    const batch = options.find(option => option.batchNumber === batchNumber)
    const batchItem = batch?.itemCode
      ? items.find(item => item.item_code === batch.itemCode) ?? null
      : null
    const batchItemName = batch && 'itemName' in batch ? String(batch.itemName ?? '') : ''
    const selectedItem = batchItem ?? getSelectedItem(line)
    const baseUom = selectedItem?.inventory_uom || selectedItem?.unit_measure || line.baseUom || ''
    const availableAltUoms = getGroupUoms(baseUom)
    const lineAltUomIsAvailable = availableAltUoms.some(option => option.uomCode === line.altUom)
    const altUom = lineAltUomIsAvailable ? line.altUom : getDefaultAltUom(baseUom)
    const allocationGroup = issue.lines.filter(candidate => isSameAllocationGroup(candidate, line))
    const requiredAltQty = getRequestedLineQuantity(line)
    const alreadyAllocatedAltQty = allocationGroup
      .filter(candidate => candidate.batchNumber)
      .reduce((total, candidate) => total + Number(candidate.altQty || 0), 0)
    const remainingAltQty = Math.max(requiredAltQty - alreadyAllocatedAltQty, 0)
    const baseQtyPerAltQty = calculateBaseQty(1, altUom, baseUom)
    const availableAltQty = baseQtyPerAltQty > 0 ? Number(batch?.onHandQty || 0) / baseQtyPerAltQty : 0
    const defaultAllocationQty = line.batchNumber ? remainingAltQty : requiredAltQty
    const altQty = Math.min(requestedAllocationQty ?? defaultAllocationQty, remainingAltQty || requiredAltQty, availableAltQty)
    const zeroCleanup = isCleanup && Boolean(batch?.cleanupZeroBalance) && altQty === 0
    if (altQty <= 0 && !zeroCleanup) {
      toast(remainingAltQty <= 0 ? `${lineQuantityLabel} is already fully allocated.` : 'This batch has no available quantity.')
      return
    }
    const updatedLine = {
      ...line,
      itemId: selectedItem?.id ?? line.itemId,
      itemCode: selectedItem?.item_code ?? batch?.itemCode ?? line.itemCode,
      description: selectedItem?.item_name || selectedItem?.description || batchItemName || line.description,
      batchRuleId: null,
      batchNumber: batch?.batchNumber ?? '',
      manufacturingDate: batch?.manufacturingDate ?? '',
      expiryDate: batch?.expiryDate ?? '',
      ...(zeroCleanup ? { requestedAltQty: 0 } : {}),
      ...(!zeroCleanup ? { requestedAltQty: requiredAltQty } : {}),
      altQty,
      altUom,
      baseQty: calculateBaseQty(altQty, altUom, baseUom),
      baseUom,
      onHandQty: batch?.onHandQty ?? 0,
    }
    const batchRule = selectedItem ? getBatchRuleForLine(updatedLine) : null

    const duplicateBatchLine = usesLineWarehouse && triggeredBy !== 'BR-DR' && issue.lines.some(candidate =>
      candidate.id !== line.id &&
      candidate.fromWarehouseCode === updatedLine.fromWarehouseCode &&
      candidate.itemCode === updatedLine.itemCode &&
      candidate.batchNumber === updatedLine.batchNumber,
    )
    if (duplicateBatchLine) {
      toast(`Batch ${updatedLine.batchNumber} is already selected for this ${warehouseLabel.toLowerCase()}.`)
      return
    }

    if (usesLineWarehouse && line.batchNumber && line.batchNumber !== updatedLine.batchNumber) {
      setIssue(current => current ? {
        ...current,
        lines: current.lines.flatMap(candidate => candidate.id === line.id
          ? [
              candidate,
              {
                ...updatedLine,
                id: createUuid(),
                batchRuleId: batchRule?.id ?? null,
              },
            ]
          : [candidate]),
      } : current)
      return
    }

    updateLine(line.id, {
      ...updatedLine,
      batchRuleId: batchRule?.id ?? null,
    })
    if (!usesLineWarehouse) setActiveBatchLineId(null)
  }

  const autoSelectDeliveryBatches = (line: GoodsIssueLine) => {
    if (!issue || issue.status !== 'Draft') return

    const groupLines = issue.lines.filter(candidate => isSameAllocationGroup(candidate, line))
    const requestedAltQty = line.requestedAltQty ?? groupLines.reduce(
      (total, candidate) => total + Number(candidate.altQty || 0),
      0,
    )
    if (requestedAltQty <= 0) return

    const rawOptions = [...getRawBatchOptionsForLine(line)].sort((left, right) => {
      const leftDate = left.manufacturingDate || left.expiryDate || '9999-12-31'
      const rightDate = right.manufacturingDate || right.expiryDate || '9999-12-31'
      return leftDate.localeCompare(rightDate) || left.batchNumber.localeCompare(right.batchNumber)
    })
    let remainingAltQty = requestedAltQty
    const allocations: GoodsIssueLine[] = []

    rawOptions.forEach(batch => {
      if (remainingAltQty <= 0) return

      const selectedItem = batch.itemCode
        ? items.find(item => item.item_code === batch.itemCode) ?? getSelectedItem(line)
        : getSelectedItem(line)
      const baseUom = selectedItem?.inventory_uom || selectedItem?.unit_measure || line.baseUom || ''
      const availableAltUoms = getGroupUoms(baseUom)
      const altUom = availableAltUoms.some(option => option.uomCode === line.altUom)
        ? line.altUom
        : getDefaultAltUom(baseUom)
      const baseQtyPerAltQty = calculateBaseQty(1, altUom, baseUom)
      const availableAltQty = baseQtyPerAltQty > 0 ? batch.onHandQty / baseQtyPerAltQty : 0
      const altQty = Math.min(remainingAltQty, availableAltQty)
      if (altQty <= 0) return

      const allocation: GoodsIssueLine = {
        ...line,
        id: allocations.length === 0 ? line.id : createUuid(),
        itemId: selectedItem?.id ?? line.itemId,
        itemCode: selectedItem?.item_code ?? batch.itemCode ?? line.itemCode,
        description: selectedItem?.item_name || selectedItem?.description || line.description,
        batchNumber: batch.batchNumber,
        manufacturingDate: batch.manufacturingDate,
        expiryDate: batch.expiryDate,
        altQty,
        altUom,
        baseQty: calculateBaseQty(altQty, altUom, baseUom),
        baseUom,
        onHandQty: batch.onHandQty,
        requestedAltQty,
      }
      const batchRule = selectedItem ? getBatchRuleForLine(allocation) : null
      allocations.push({ ...allocation, batchRuleId: batchRule?.id ?? null })
      remainingAltQty -= altQty
    })

    if (allocations.length === 0) {
      toast(`No available batches can fulfill ${lineQuantityLabel}.`)
      return
    }
    if (remainingAltQty > 0) {
      toast(`Auto Select could not allocate the remaining ${formatQuantity(remainingAltQty)} ${line.altUom || ''}.`.trim())
      return
    }

    const groupIds = new Set(groupLines.map(candidate => candidate.id))
    setIssue(current => {
      if (!current) return current
      const firstGroupIndex = current.lines.findIndex(candidate => groupIds.has(candidate.id))
      const remainingLines = current.lines.filter(candidate => !groupIds.has(candidate.id))
      remainingLines.splice(Math.max(firstGroupIndex, 0), 0, ...allocations)
      return { ...current, lines: remainingLines }
    })
  }

  const reallocateDeliveryQuantities = async () => {
    const snapshot = issueSnapshotRef.current
    if (!snapshot || triggeredBy !== 'BR-DR' || snapshot.status !== 'Draft' || !snapshot.farmId) return

    const enteredLines = snapshot.lines
      .filter(lineHasEnteredItem)
      .map(getLineWithRecalculatedQuantity)
    if (enteredLines.length === 0) {
      toast('Enter at least one delivery quantity before re-allocating.')
      return
    }

    setReallocatingQuantities(true)
    try {
      const settings = await getBrDeliverySettings(Number(snapshot.farmId))
      const availableCards = await getAvailableDeliveryFlockCards({
        farmId: Number(snapshot.farmId),
        farmCycleId: snapshot.farmCycleId,
        targetAge: Number(settings?.target_delivery_age ?? 0),
      })

      const warehousesByCode = new Map(
        deliveryFarmWarehouses.map(warehouse => [
          String(warehouse.whse_code ?? '').trim().toUpperCase(),
          warehouse,
        ]),
      )
      const candidateByKey = new Map<string, DeliveryReallocationCandidate>()
      availableCards.forEach(card => {
        ;(card.placementBatches ?? []).forEach(batch => {
          const warehouseCode = batch.warehouseCode || card.buildingCode
          const warehouse = warehousesByCode.get(warehouseCode.trim().toUpperCase())
          const candidateLine = {
            itemCode: batch.itemCode,
            fromWarehouseCode: warehouseCode,
            batchNumber: batch.batchNumber,
          }
          const key = allocatedBatchKey(candidateLine)
          candidateByKey.set(key, {
            ...batch,
            key,
            warehouseCode,
            warehouseId: card.buildingWarehouseId ?? warehouse?.id ?? null,
            warehouseName: card.buildingName || warehouse?.whse_name || warehouseCode,
            flockCard: card,
          })
        })
      })

      const selectedBatchLines = Array.from(new Map(
        enteredLines
          .filter(line => line.itemCode.trim() && line.fromWarehouseCode.trim() && line.batchNumber.trim())
          .map(line => [allocatedBatchKey(line), line]),
      ).entries())
      const selectedBalances = await Promise.all(selectedBatchLines.map(async ([key, line]) => ({
        key,
        line,
        onHandQty: await getItemWarehouseOnHand(line.itemCode, line.fromWarehouseCode, line.batchNumber),
      })))

      selectedBalances.forEach(({ key, line, onHandQty }) => {
        const existing = candidateByKey.get(key)
        const warehouse = warehousesByCode.get(line.fromWarehouseCode.trim().toUpperCase())
        const flockCard = lineFlockCardInfo[String(line.id)]?.info ?? null
        candidateByKey.set(key, {
          itemCode: line.itemCode,
          itemName: existing?.itemName ?? line.description,
          batchNumber: line.batchNumber,
          manufacturingDate: existing?.manufacturingDate ?? line.manufacturingDate,
          expiryDate: existing?.expiryDate ?? line.expiryDate,
          warehouseCode: line.fromWarehouseCode,
          onHandQty,
          key,
          warehouseId: line.fromWarehouseId ?? warehouse?.id ?? null,
          warehouseName: line.fromWarehouseName || warehouse?.whse_name || line.fromWarehouseCode,
          flockCard: existing?.flockCard ?? flockCard,
        })
      })

      if (issueSnapshotRef.current !== snapshot) {
        throw new Error('The document changed while batch balances were loading. Please run Re-Allocate Quantity again.')
      }

      const linesByGroup = enteredLines.reduce((groups, line) => {
        const key = getAllocationGroupKey(line)
        groups.set(key, [...(groups.get(key) ?? []), line])
        return groups
      }, new Map<string, GoodsIssueLine[]>())
      const requestedBaseQtyByGroup = new Map<string, number>()
      linesByGroup.forEach((group, key) => {
        const firstLine = group[0]
        const requestedAltQty = group.find(line => line.requestedAltQty !== undefined)?.requestedAltQty
          ?? group.reduce((total, line) => total + Number(line.altQty || 0), 0)
        const calculatedBaseQty = calculateBaseQty(requestedAltQty, firstLine.altUom, firstLine.baseUom)
        requestedBaseQtyByGroup.set(
          key,
          calculatedBaseQty > 0
            ? calculatedBaseQty
            : group.reduce((total, line) => total + Number(line.baseQty || 0), 0),
        )
      })

      const plan = planBatchQuantityReallocation(
        enteredLines.map(line => ({
          id: String(line.id),
          groupKey: getAllocationGroupKey(line),
          itemCode: line.itemCode,
          batchKey: line.batchNumber.trim() ? allocatedBatchKey(line) : '',
          allocatedBaseQty: Number(line.baseQty || 0),
          requestedBaseQty: requestedBaseQtyByGroup.get(getAllocationGroupKey(line)) ?? 0,
        })),
        Array.from(candidateByKey.values()).map(candidate => ({
          key: candidate.key,
          itemCode: candidate.itemCode,
          warehouseCode: candidate.warehouseCode,
          batchNumber: candidate.batchNumber,
          onHandBaseQty: candidate.onHandQty,
          oldestDate: candidate.manufacturingDate || candidate.expiryDate,
        })),
        QUANTITY_TOLERANCE,
      )

      if (plan.reallocatedBaseQty <= QUANTITY_TOLERANCE) {
        if (plan.shortageBaseQty > QUANTITY_TOLERANCE) {
          toast.error(`No additional same-item batch stock is available. ${formatQuantity(plan.shortageBaseQty)} remains short.`)
        } else {
          toast('All delivery quantities are already covered by their selected batches.')
        }
        return
      }

      const originalLineById = new Map(enteredLines.map(line => [String(line.id), line]))
      const allocationsByGroup = plan.allocations.reduce((groups, allocation) => {
        groups.set(allocation.groupKey, [...(groups.get(allocation.groupKey) ?? []), allocation])
        return groups
      }, new Map<string, BatchReallocationAllocation[]>())
      const replacementLinesByGroup = new Map<string, GoodsIssueLine[]>()

      linesByGroup.forEach((group, groupKey) => {
        const allocations = allocationsByGroup.get(groupKey)
        if (!allocations || allocations.length === 0) return

        const combinedAllocations = new Map<string, BatchReallocationAllocation>()
        allocations.forEach(allocation => {
          const existing = combinedAllocations.get(allocation.candidateKey)
          if (existing) {
            existing.baseQty += allocation.baseQty
            if (allocation.status === 'shortage') {
              existing.status = 'shortage'
              existing.sourceLineId = allocation.sourceLineId
            }
          } else {
            combinedAllocations.set(allocation.candidateKey, { ...allocation })
          }
        })

        const allocationsByWarehouse = new Map<string, BatchReallocationAllocation[]>()
        Array.from(combinedAllocations.values()).forEach(allocation => {
          const sourceLine = originalLineById.get(allocation.sourceLineId) ?? group[0]
          const candidate = candidateByKey.get(allocation.candidateKey)
          const warehouseCode = candidate?.warehouseCode || sourceLine.fromWarehouseCode
          const warehouseKey = warehouseCode.trim().toUpperCase()
          allocationsByWarehouse.set(warehouseKey, [
            ...(allocationsByWarehouse.get(warehouseKey) ?? []),
            allocation,
          ])
        })

        const usedLineIds = new Set<string>()
        const replacementLines: GoodsIssueLine[] = []
        Array.from(allocationsByWarehouse.values()).forEach((warehouseAllocations, warehouseIndex) => {
          const allocationGroupKey = warehouseIndex === 0 ? groupKey : createUuid()
          const requestedBaseQty = warehouseAllocations.reduce((total, allocation) => total + allocation.baseQty, 0)
          const firstSourceLine = originalLineById.get(warehouseAllocations[0].sourceLineId) ?? group[0]
          const baseQtyPerAltQty = calculateBaseQty(1, firstSourceLine.altUom, firstSourceLine.baseUom)
          const requestedAltQty = baseQtyPerAltQty > 0
            ? requestedBaseQty / baseQtyPerAltQty
            : requestedBaseQty

          warehouseAllocations.forEach(allocation => {
            const sourceLine = originalLineById.get(allocation.sourceLineId) ?? firstSourceLine
            const candidate = candidateByKey.get(allocation.candidateKey)
            const flockCard = candidate?.flockCard
            const warehouse = candidate
              ? warehousesByCode.get(candidate.warehouseCode.trim().toUpperCase())
              : warehousesByCode.get(sourceLine.fromWarehouseCode.trim().toUpperCase())
            const preferredId = String(sourceLine.id)
            const id = usedLineIds.has(preferredId) ? createUuid() : sourceLine.id
            usedLineIds.add(String(id))
            const altQty = baseQtyPerAltQty > 0 ? allocation.baseQty / baseQtyPerAltQty : allocation.baseQty
            const harvestAge = flockCard
              ? calculateBirdAgeFromPlacementDate(flockCard.placementDate, sourceLine.deliveredDate ?? '')
              : sourceLine.harvestAge

            replacementLines.push({
              ...sourceLine,
              id,
              allocationGroupKey,
              requestedAltQty,
              altQty,
              baseQty: allocation.baseQty,
              fromWarehouseId: candidate?.warehouseId ?? sourceLine.fromWarehouseId ?? warehouse?.id ?? null,
              fromWarehouseCode: candidate?.warehouseCode ?? sourceLine.fromWarehouseCode,
              fromWarehouseName: candidate?.warehouseName ?? (sourceLine.fromWarehouseName || warehouse?.whse_name || ''),
              flockCardId: flockCard?.id ?? sourceLine.flockCardId,
              flockCardNo: flockCard?.cardNo ?? sourceLine.flockCardNo,
              cycleNumber: flockCard?.cycleNumber ?? sourceLine.cycleNumber,
              cycleMask: flockCard?.cycleMask ?? sourceLine.cycleMask,
              harvestAge,
              averageLiveWeight: harvestAge == null
                ? sourceLine.averageLiveWeight
                : flockCard?.bodyWeightsByAge[String(harvestAge)] ?? sourceLine.averageLiveWeight,
              batchNumber: candidate?.batchNumber ?? sourceLine.batchNumber,
              manufacturingDate: candidate?.manufacturingDate ?? sourceLine.manufacturingDate,
              expiryDate: candidate?.expiryDate ?? sourceLine.expiryDate,
              onHandQty: candidate?.onHandQty ?? sourceLine.onHandQty,
            })
          })
        })

        replacementLinesByGroup.set(groupKey, replacementLines)
      })

      const emittedGroups = new Set<string>()
      const nextLines = snapshot.lines.flatMap(line => {
        const groupKey = getAllocationGroupKey(line)
        const replacementLines = replacementLinesByGroup.get(groupKey)
        if (!replacementLines) return [line]
        if (emittedGroups.has(groupKey)) return []
        emittedGroups.add(groupKey)
        return replacementLines
      })
      setIssue(current => current === snapshot ? { ...current, lines: nextLines } : current)

      if (plan.shortageBaseQty > QUANTITY_TOLERANCE) {
        toast.warning(`Available quantities were re-allocated. ${formatQuantity(plan.shortageBaseQty)} remains short.`)
      } else {
        toast.success('Delivery quantities were re-allocated to the oldest available same-item batches.')
      }
    } catch (error) {
      console.error(error)
      toast.error(error instanceof Error ? error.message : 'Unable to re-allocate delivery quantities.')
    } finally {
      setReallocatingQuantities(false)
    }
  }

  const openBatchSelector = (line: GoodsIssueLine) => {
    if (!canOpenBatchSelector(line)) return

    setBatchTrailTarget(null)
    setBatchTrailCache({})
    setBatchTrailErrors({})
    setActiveBatchLineId(line.id)
    if (issue?.status !== 'Posted' && canSearchLineInventory(line) && !lineHasPlacementBatchOptions(line)) {
      refreshLineOnHand(line).catch(console.error)
    }
  }

  const batchTrailKey = (line: Pick<GoodsIssueLine, 'itemCode' | 'batchNumber'>) =>
    `${line.itemCode.trim().toUpperCase()}|${line.batchNumber.trim().toUpperCase()}`

  const openBatchTrail = async (
    line: GoodsIssueLine,
    force = false,
    quantityLabel = 'Selected Quantity',
    quantityValue = line.baseQty,
  ) => {
    if (!line.itemCode.trim() || !line.batchNumber.trim()) return

    const key = batchTrailKey(line)
    setBatchTrailTarget({ line, quantityLabel, quantityValue })
    if (!force && Object.prototype.hasOwnProperty.call(batchTrailCache, key)) return

    setLoadingBatchTrailKey(key)
    setBatchTrailErrors(current => ({ ...current, [key]: '' }))
    try {
      const rows = await getBatchTransactionTrail(line.itemCode, line.batchNumber)
      setBatchTrailCache(current => ({ ...current, [key]: rows }))
    } catch (error) {
      console.error(error)
      setBatchTrailErrors(current => ({ ...current, [key]: 'Unable to load batch trail.' }))
    } finally {
      setLoadingBatchTrailKey(current => current === key ? '' : current)
    }
  }

  const handleTransferQuantityChange = (line: GoodsIssueLine, requestedAltQty: number) => {
    if (issue?.status !== 'Draft') return
    if (isCleanup && requestedAltQty === 0) {
      const groupKey = getAllocationGroupKey(line)
      setIssue(current => {
        if (!current) return current
        let keptZeroLine = false
        return {
          ...current,
          lines: current.lines.flatMap(candidate => {
            if (getAllocationGroupKey(candidate) !== groupKey) return [candidate]
            if (keptZeroLine) return []
            keptZeroLine = true
            return [{ ...candidate, requestedAltQty: 0, altQty: 0, baseQty: 0 }]
          }),
          cleanupTypeAllocations: (current.cleanupTypeAllocations ?? [])
            .filter(allocation => !cleanupAllocationMatchesLine(allocation, line)),
        }
      })
      return
    }
    if (!deliveryBatchAutoSelection) return
    autoSelectDeliveryBatches({ ...line, requestedAltQty })
  }

  const pasteDeliveryRows = async (rows: DeliveryPasteRow[], startRow: number) => {
    if (!issue || !canEditDraft || saving || triggeredBy !== 'BR-DR') return
    if (!issue.farmId) throw new Error('Select a farm before pasting delivery rows.')
    const snapshot = issue
    setPastingDelivery(true)
    try {
      const placementLookups = new Map<string, Promise<DeliveryPlacementBatch[]>>()
      const flockInfoLookups = new Map<string, Promise<GoodsIssueFlockCardInfo | null>>()
      const getPasteFlockInfo = (buildingWarehouseId: number | null, buildingCode: string) => {
        const lookupKey = `${buildingWarehouseId ?? ''}|${buildingCode.trim().toUpperCase()}`
        let lookup = flockInfoLookups.get(lookupKey)
        if (!lookup) {
          lookup = getDeliveryFlockCardInfo({
            farmId: snapshot.farmId!,
            farmCycleId: snapshot.farmCycleId,
            buildingWarehouseId,
            buildingCode,
          })
          flockInfoLookups.set(lookupKey, lookup)
        }
        return lookup
      }
      const lines = await prepareDeliveryPaste({
        lines: issue.lines, rows, startRow, newLine, getAllocationGroupKey,
        warehouses: deliveryFarmWarehouses, items, getDefaultAltUom, getGroupUoms, calculateBaseQty,
        getBatchRuleId: line => getBatchRuleForLine(line)?.id ?? null,
        getAverageLiveWeight: async (line, age) => {
          const info = await getPasteFlockInfo(line.fromWarehouseId, line.fromWarehouseCode)
          return info?.bodyWeightsByAge[String(age)] ?? null
        },
        getHarvestAge: async (line, deliveredDate) => {
          const info = await getPasteFlockInfo(line.fromWarehouseId, line.fromWarehouseCode)
          return calculateBirdAgeFromPlacementDate(info?.placementDate ?? '', deliveredDate)
        },
        getPlacementBatches: warehouse => {
          const code = warehouse.whse_code ?? ''
          let lookup = placementLookups.get(code)
          if (!lookup) {
            lookup = (async () => {
              const info = await getPasteFlockInfo(warehouse.id ?? null, code)
              if (!info) throw new Error('The building has no eligible flock card.')
              return getDeliveryFlockCardPlacementBatches({ flockCardId: info.id, farmId: info.farmId, buildingWarehouseId: info.buildingWarehouseId, buildingCode: info.buildingCode, cycleNumber: info.cycleNumber })
            })()
            placementLookups.set(code, lookup)
          }
          return lookup
        },
      })
      if (issueSnapshotRef.current !== snapshot) throw new Error('The document changed while paste was loading. Paste again into the current table.')
      setIssue(current => current === snapshot ? { ...current, lines } : current)
    } finally { setPastingDelivery(false) }
  }

  useEffect(() => {
    if (!issue || issue.status !== 'Draft' || !isCleanup) return

    const processedGroups = new Set<string>()
    issue.lines.forEach(line => {
      if (line.batchNumber && line.altQty === 0 && line.baseQty === 0 && line.requestedAltQty !== 0 &&
        linePlacementBatches[String(line.id)]?.some(batch => batch.cleanupZeroBalance &&
          batch.itemCode === line.itemCode && batch.batchNumber === line.batchNumber)) {
        setIssue(current => current ? { ...current, lines: current.lines.map(candidate =>
          candidate.id === line.id ? { ...candidate, requestedAltQty: 0 } : candidate),
        } : current)
        return
      }
      if (!line.fromWarehouseCode || !line.itemCode || line.batchNumber) return
      const groupKey = `${line.fromWarehouseCode.trim().toUpperCase()}::${line.itemCode.trim().toUpperCase()}`
      if (processedGroups.has(groupKey)) return
      processedGroups.add(groupKey)

      const options = linePlacementBatches[String(line.id)]
        ?.filter(option => option.itemCode.trim().toUpperCase() === line.itemCode.trim().toUpperCase())
        .filter(option => option.onHandQty > 0 || option.cleanupZeroBalance) ?? []
      if (options.length === 0 || loadingLinePlacementBatches[String(line.id)]) return

      const selectedItem = getSelectedItem(line)
      const baseUom = selectedItem?.inventory_uom || selectedItem?.unit_measure || line.baseUom
      const altUom = line.altUom || getDefaultAltUom(baseUom)
      const baseQtyPerAltQty = calculateBaseQty(1, altUom, baseUom)
      if (baseQtyPerAltQty <= 0) return

      const fullBaseQty = options.reduce((total, option) => total + Number(option.onHandQty || 0), 0)
      const requestedAltQty = fullBaseQty / baseQtyPerAltQty
      if (requestedAltQty === 0 && options.every(option => option.cleanupZeroBalance)) {
        const batch = options[0]
        setIssue(current => current ? { ...current, lines: current.lines.map(candidate =>
          candidate.id === line.id ? { ...candidate, batchNumber: batch.batchNumber,
            altUom, baseUom, altQty: 0, baseQty: 0, requestedAltQty: 0, onHandQty: 0 } : candidate),
        } : current)
        return
      }
      if (requestedAltQty <= 0) return

      const signature = options.map(option => `${option.itemCode}:${option.batchNumber}:${option.onHandQty}`).join('|')
      if (handledAutoBatchSelectionRef.current[String(line.id)] === `CLEANUP:${signature}`) return
      handledAutoBatchSelectionRef.current[String(line.id)] = `CLEANUP:${signature}`
      batchSelectionActionsRef.current.autoSelectDeliveryBatches?.({ ...line, requestedAltQty })
    })
  }, [calculateBaseQty, getDefaultAltUom, getSelectedItem, isCleanup, issue, linePlacementBatches, loadingLinePlacementBatches])

  itemSelectionActionsRef.current = {
    getItemsForLine,
    selectItem,
  }

  useEffect(() => {
    if (!issue || issue.status !== 'Draft' || !usesLineWarehouse) return

    issue.lines.forEach(line => {
      if (!line.fromWarehouseCode || line.itemCode || loadingLinePlacementBatches[String(line.id)]) return
      const lineItems = itemSelectionActionsRef.current.getItemsForLine?.(line) ?? []
      if (lineItems.length !== 1 || !lineItems[0]?.item_code) return
      itemSelectionActionsRef.current.selectItem?.(line, lineItems[0].item_code).catch(console.error)
    })
  }, [issue, items, linePlacementBatches, loadingLinePlacementBatches, usesLineWarehouse])

  batchSelectionActionsRef.current = {
    getBatchOptionsForLine,
    selectBatch,
    autoSelectDeliveryBatches,
  }

  useEffect(() => {
    if (!issue || issue.status !== 'Draft' || !deliveryBatchAutoSelection || !usesLineWarehouse) return

    issue.lines.forEach(line => {
      if (!line.fromWarehouseCode || line.batchNumber) return

      const options = batchSelectionActionsRef.current.getBatchOptionsForLine?.(line) ?? []
      if (options.length === 0 || loadingLinePlacementBatches[String(line.id)]) return

      const signature = [
        issue.farmId ?? '',
        line.fromWarehouseCode,
        line.itemCode,
        line.requestedAltQty ?? '',
        options.map(option => `${option.itemCode}:${option.batchNumber}`).join('|'),
      ].join('::')

      if (handledAutoBatchSelectionRef.current[String(line.id)] === signature) return
      handledAutoBatchSelectionRef.current[String(line.id)] = signature

      if (options.length === 1) {
        batchSelectionActionsRef.current.selectBatch?.(line, options[0].batchNumber).catch(console.error)
        return
      }

      if (Number(line.requestedAltQty ?? 0) > 0) {
        batchSelectionActionsRef.current.autoSelectDeliveryBatches?.(line)
      }
    })
  }, [
    activeBatchLineId,
    deliveryBatchAutoSelection,
    issue,
    linePlacementBatches,
    loadingLinePlacementBatches,
    usesLineWarehouse,
  ])

  const completedLines = issue?.lines
    .filter(lineHasEnteredItem)
    .map(getLineWithRecalculatedQuantity) ?? []

  const validateCleanupTypeAllocations = (
    lines: GoodsIssueLine[],
    sourceAllocations: CleanupTypeAllocation[],
  ) => {
    const cleanupGroups = new Map<string, GoodsIssueLine[]>()
    lines.forEach(line => {
      const key = cleanupAllocationScopeKey(line)
      cleanupGroups.set(key, [...(cleanupGroups.get(key) ?? []), line])
    })
    const allocations = sourceAllocations.filter(allocation =>
      cleanupGroups.has(cleanupAllocationScopeKey(allocation)),
    )

    const invalid = Array.from(cleanupGroups.entries())
      .map(([key, group]): CleanupTypeAllocationValidationError | null => {
        const lineQuantity = cleanupLineGroupQuantity(group)
        if (Math.abs(lineQuantity) <= QUANTITY_TOLERANCE) return null

        const groupAllocations = allocations.filter(allocation =>
          cleanupAllocationScopeKey(allocation) === key,
        )
        if (groupAllocations.length === 0) return {
          group,
          message: 'Cleanup Type allocation is required when Clean up Quantity is greater than zero.',
        }
        if (groupAllocations.some(allocation => !allocation.remarks.trim())) {
          return { group, message: 'Remarks are required for every Cleanup Type.' }
        }
        if (groupAllocations.some(allocation => !Number.isFinite(allocation.quantity) || allocation.quantity < 0)) {
          return { group, message: 'Cleanup Type Quantity must be zero or greater.' }
        }
        const typeIds = groupAllocations.map(allocation => allocation.cleanupTypeId)
        if (new Set(typeIds).size !== typeIds.length) {
          return { group, message: 'Each Cleanup Type can appear only once.' }
        }
        const allocatedTotal = groupAllocations.reduce((total, allocation) => total + allocation.quantity, 0)
        if (Math.abs(allocatedTotal - lineQuantity) > QUANTITY_TOLERANCE) {
          return {
            group,
            message: `Cleanup Type Quantity must total ${formatQuantity(lineQuantity)} ${group[0]?.altUom ?? ''}.`.trim(),
          }
        }
        return null
      })
      .find((result): result is CleanupTypeAllocationValidationError => result !== null) ?? null

    return { allocations, invalid }
  }

  const showCleanupTypeAllocationError = (
    invalid: CleanupTypeAllocationValidationError,
    lines: GoodsIssueLine[],
  ) => {
    const lineGroups = Array.from(new Set(lines.map(getAllocationGroupKey)))
    const groupKey = getAllocationGroupKey(invalid.group[0])
    const lineNumber = Math.max(lineGroups.indexOf(groupKey) + 1, 1)

    cleanupTypeAllocationRequestIdRef.current += 1
    setPostConfirmOpen(false)
    setActiveIssueTab('lines')
    setCleanupTypeAllocationRequest({
      id: cleanupTypeAllocationRequestIdRef.current,
      groupKey,
      message: invalid.message,
    })
    toast.error(`Line ${lineNumber}: ${invalid.message}`)
  }

  const handleSaveDocumentClick = () => {
    if (isCleanup && issue) {
      const validation = validateCleanupTypeAllocations(
        completedLines,
        issue.cleanupTypeAllocations ?? [],
      )
      if (validation.invalid) {
        showCleanupTypeAllocationError(validation.invalid, completedLines)
        return
      }
    }
    setPostConfirmOpen(true)
  }

  const postBatchBalanceRequests = Array.from(completedLines.reduce((requests, line) => {
    const itemCode = line.itemCode.trim()
    const warehouseCode = line.fromWarehouseCode.trim()
    const batchNumber = line.batchNumber.trim()
    if (!itemCode || !warehouseCode || !batchNumber) return requests

    const key = [itemCode, warehouseCode, batchNumber]
      .map(value => value.toUpperCase())
      .join('|')
    if (!requests.has(key)) requests.set(key, { key, itemCode, warehouseCode, batchNumber })
    return requests
  }, new Map<string, { key: string; itemCode: string; warehouseCode: string; batchNumber: string }>()).values())
  const postBatchBalanceSignature = JSON.stringify(postBatchBalanceRequests)

  useEffect(() => {
    if (!postConfirmOpen || postBatchBalanceSignature === '[]') {
      if (!postConfirmOpen) setPostBatchBalances({})
      return
    }

    let cancelled = false
    const requests = JSON.parse(postBatchBalanceSignature) as typeof postBatchBalanceRequests
    setPostBatchBalances(Object.fromEntries(requests.map(request => [request.key, {
      loading: true,
      onHandQty: null,
      error: '',
    }])))

    void Promise.all(requests.map(async request => {
      try {
        const onHandQty = await getItemWarehouseOnHand(
          request.itemCode,
          request.warehouseCode,
          request.batchNumber,
        )
        return [request.key, { loading: false, onHandQty, error: '' }] as const
      } catch (error) {
        console.error(error)
        return [request.key, {
          loading: false,
          onHandQty: null,
          error: 'Unable to check balance',
        }] as const
      }
    })).then(results => {
      if (!cancelled) setPostBatchBalances(Object.fromEntries(results))
    })

    return () => { cancelled = true }
  }, [postBatchBalanceSignature, postConfirmOpen])

  const postLineNumberByAllocationGroup = new Map<string, number>()
  completedLines.forEach(line => {
    const key = getAllocationGroupKey(line)
    if (!postLineNumberByAllocationGroup.has(key)) {
      postLineNumberByAllocationGroup.set(key, postLineNumberByAllocationGroup.size + 1)
    }
  })
  const postUnbalancedAllocationGroups = new Set(
    Array.from(completedLines.reduce((groups, line) => {
      const key = getAllocationGroupKey(line)
      groups.set(key, [...(groups.get(key) ?? []), line])
      return groups
    }, new Map<string, GoodsIssueLine[]>()).entries())
      .filter(([, group]) => {
        const requestedQty = group.find(line => line.requestedAltQty !== undefined)?.requestedAltQty
          ?? group.reduce((total, line) => total + Number(line.altQty || 0), 0)
        const selectedQty = group
          .filter(line => line.batchNumber)
          .reduce((total, line) => total + Number(line.altQty || 0), 0)
        return Math.abs(Number(requestedQty) - selectedQty) > QUANTITY_TOLERANCE
      })
      .map(([key]) => key),
  )
  const postBatchSummaries = Array.from(completedLines.reduce((summaries, line) => {
    if (!line.batchNumber.trim()) return summaries

    const itemCode = line.itemCode.trim()
    const warehouseCode = line.fromWarehouseCode.trim()
    const batchNumber = line.batchNumber.trim()
    const key = [itemCode, warehouseCode, batchNumber]
      .map(value => value.toUpperCase())
      .join('|')
    const rawBatch = getRawBatchOptionsForLine(line).find(option =>
      option.batchNumber.trim().toUpperCase() === batchNumber.toUpperCase() &&
      (!option.itemCode || option.itemCode.trim().toUpperCase() === itemCode.toUpperCase()),
    )
    const liveBalance = postBatchBalances[key]
    const onHandQty = Number(liveBalance?.onHandQty ?? rawBatch?.onHandQty ?? line.onHandQty ?? 0)
    const lineNumber = postLineNumberByAllocationGroup.get(getAllocationGroupKey(line)) ?? 1
    const isLoading = postConfirmOpen
      ? liveBalance?.loading ?? true
      : Boolean(loadingLinePlacementBatches[String(line.id)])
    const balanceError = postConfirmOpen ? liveBalance?.error ?? '' : ''
    const hasAllocationError = postUnbalancedAllocationGroups.has(getAllocationGroupKey(line))
    const current = summaries.get(key)

    if (current) {
      current.requiredQty += Number(line.baseQty || 0)
      current.onHandQty = Math.max(current.onHandQty, onHandQty)
      current.isLoading ||= isLoading
      current.balanceError ||= balanceError
      current.hasAllocationError ||= hasAllocationError
      if (!current.lineNumbers.includes(lineNumber)) current.lineNumbers.push(lineNumber)
      return summaries
    }

    summaries.set(key, {
      key,
      batchNumber,
      itemCode,
      warehouseCode,
      lineNumbers: [lineNumber],
      requiredQty: Number(line.baseQty || 0),
      onHandQty,
      remainingQty: 0,
      isLoading,
      balanceError,
      hasStockError: false,
      hasAllocationError,
      hasError: false,
    })
    return summaries
  }, new Map<string, PostBatchSummary>()).values()).map(summary => ({
    ...summary,
    remainingQty: Math.max(summary.onHandQty - summary.requiredQty, 0),
    hasStockError: !summary.isLoading && !summary.balanceError && quantityExceeds(summary.requiredQty, summary.onHandQty),
    hasError: !summary.isLoading && (
      Boolean(summary.balanceError) ||
      quantityExceeds(summary.requiredQty, summary.onHandQty) ||
      summary.hasAllocationError
    ),
  }))
  const postBatchErrorCount = postBatchSummaries.filter(summary => summary.hasError).length
  const postBatchSummaryLoading = postBatchSummaries.some(summary => summary.isLoading)
  const totalQuantity = completedLines.reduce(
    (total, line) => total + Number(line.baseQty || 0),
    0,
  )
  const cleanupVarianceTotal = isCleanup
    ? Array.from(completedLines.reduce((groups, line) => {
        const key = `${line.fromWarehouseCode.trim().toUpperCase()}::${line.itemCode.trim().toUpperCase()}`
        groups.set(key, [...(groups.get(key) ?? []), line])
        return groups
      }, new Map<string, GoodsIssueLine[]>()).values()).reduce((total, group) => {
        const firstLine = group[0]
        if (!firstLine) return total
        if (issue?.status === 'Posted') return total + Number(firstLine.varianceQty ?? 0)
        const batchTotal = getTotalBatchOnHandForLine(firstLine)
        const cleanUpTotal = group.reduce((sum, line) => sum + Number(line.baseQty || 0), 0)
        return total + Math.max(batchTotal - cleanUpTotal, 0)
      }, 0)
    : 0
  const canEditDraft = issue?.status === 'Draft'
  const canPostDocument = allowImmediatePost || isPostMode || Boolean(issue?.id)

  const handleSave = async (targetStatus: GoodsIssueStatus) => {
    if (!issue) return
    if (pastingDelivery) return
    if (deliverySettingsError) {
      toast.error(deliverySettingsError)
      return
    }

    const posting = targetStatus === 'Posted'
    // Harvest drafts may be saved before stock and batch allocations are ready.
    const requiresStockValidation = posting || triggeredBy !== 'BR-DR'
    if (!canEditDraft) {
      toast('Only draft documents can be edited or posted.')
      return
    }
    if (!issue.farmId) {
      toast('Please select a farm.')
      return
    }
    if (isBroilerCycleIssue && !issue.farmCycleId) {
      toast('Please select a cycle.')
      return
    }
    if (!usesLineWarehouse && (!issue.fromWarehouseId || !issue.fromWarehouseCode)) {
      toast(`Please select a ${warehouseLabel.toLowerCase()}.`)
      return
    }
    // The Harvest grid displays transport details once per allocation group, while
    // split batches are persisted as separate lines. Keep those hidden lines in
    // sync with the visible row before validating and saving the document.
    const harvestTransportByAllocationGroup = new Map<string, Pick<GoodsIssueLine,
      'deliveredDate' | 'haulerName' | 'plateNumber' | 'destination' | 'liveSalesCustomerName' | 'truckSeal'
    >>()
    if (triggeredBy === 'BR-DR') {
      completedLines.forEach(line => {
        const key = getAllocationGroupKey(line)
        if (!harvestTransportByAllocationGroup.has(key)) {
          harvestTransportByAllocationGroup.set(key, {
            deliveredDate: line.deliveredDate,
            haulerName: line.haulerName,
            plateNumber: line.plateNumber,
            destination: line.destination,
            liveSalesCustomerName: line.liveSalesCustomerName,
            truckSeal: line.truckSeal,
          })
        }
      })
    }
    const completedLinesForSave = triggeredBy === 'BR-DR'
      ? completedLines.map(line => ({
          ...line,
          ...harvestTransportByAllocationGroup.get(getAllocationGroupKey(line)),
        }))
      : completedLines
    const linesToSave = isCleanup
      ? completedLinesForSave.map(line => {
          const group = completedLinesForSave.filter(candidate =>
            candidate.fromWarehouseCode === line.fromWarehouseCode && candidate.itemCode === line.itemCode,
          )
          const batchTotalQty = getTotalBatchOnHandForLine(line)
          const cleanedQty = group.reduce((total, candidate) => total + Number(candidate.baseQty || 0), 0)
          return {
            ...line,
            batchTotalQty,
            varianceQty: Math.max(batchTotalQty - cleanedQty, 0),
          }
        })
      : completedLinesForSave

    if (linesToSave.length === 0) {
      toast('Please select at least one item.')
      return
    }
    const lineNumberByAllocationGroup = new Map<string, number>()
    linesToSave.forEach(line => {
      const key = getAllocationGroupKey(line)
      if (!lineNumberByAllocationGroup.has(key)) {
        lineNumberByAllocationGroup.set(key, lineNumberByAllocationGroup.size + 1)
      }
    })
    const getDocumentLineNumber = (line: GoodsIssueLine) =>
      lineNumberByAllocationGroup.get(getAllocationGroupKey(line)) ?? 1

    if (isCleanup) {
      const unbalancedLine = linesToSave.find(line =>
        Math.abs(Number(line.varianceQty ?? 0)) > QUANTITY_TOLERANCE,
      )
      if (unbalancedLine) {
        toast(`Line ${getDocumentLineNumber(unbalancedLine)}: Clean Up Variance is required to be Zero (0) before saving.`)
        return
      }
    }

    let cleanupTypeAllocationsToSave: CleanupTypeAllocation[] = issue.cleanupTypeAllocations ?? []
    if (isCleanup) {
      const cleanupGroups = new Map<string, GoodsIssueLine[]>()
      linesToSave.forEach(line => {
        const key = cleanupAllocationScopeKey(line)
        cleanupGroups.set(key, [...(cleanupGroups.get(key) ?? []), line])
      })
      cleanupTypeAllocationsToSave = cleanupTypeAllocationsToSave.filter(allocation =>
        cleanupGroups.has(cleanupAllocationScopeKey(allocation)),
      )

      const invalidAllocation = Array.from(cleanupGroups.entries())
        .map(([key, group]) => {
          const lineQuantity = cleanupLineGroupQuantity(group)
          // A zero-balance closeout has no cleanup quantity to classify.
          if (Math.abs(lineQuantity) <= QUANTITY_TOLERANCE) return null

          const allocations = cleanupTypeAllocationsToSave.filter(allocation =>
            cleanupAllocationScopeKey(allocation) === key,
          )
          if (allocations.length === 0) return { group, message: 'Cleanup Type allocation is required.' }
          if (allocations.some(allocation => !allocation.remarks.trim())) {
            return { group, message: 'Remarks are required for every Cleanup Type.' }
          }
          if (allocations.some(allocation => !Number.isFinite(allocation.quantity) || allocation.quantity < 0)) {
            return { group, message: 'Cleanup Type Quantity must be zero or greater.' }
          }
          const typeIds = allocations.map(allocation => allocation.cleanupTypeId)
          if (new Set(typeIds).size !== typeIds.length) {
            return { group, message: 'Each Cleanup Type can appear only once.' }
          }
          const allocatedTotal = allocations.reduce((total, allocation) => total + allocation.quantity, 0)
          if (Math.abs(allocatedTotal - lineQuantity) > QUANTITY_TOLERANCE) {
            return {
              group,
              message: `Cleanup Type Quantity must total ${formatQuantity(lineQuantity)} ${group[0]?.altUom ?? ''}.`.trim(),
            }
          }
          return null
        })
        .find((result): result is { group: GoodsIssueLine[]; message: string } => result !== null)

      if (invalidAllocation) {
        toast(`Line ${getDocumentLineNumber(invalidAllocation.group[0])}: ${invalidAllocation.message}`)
        return
      }
    }

    if (triggeredBy === 'BR-DR') {
      const invalidAgeLine = linesToSave.find(line =>
        line.harvestAge == null || !Number.isInteger(Number(line.harvestAge)) || Number(line.harvestAge) < 1,
      )
      if (invalidAgeLine) {
        toast(`Line ${getDocumentLineNumber(invalidAgeLine)}: Delivery Date must be on or after the DOC Placement Date so Age can be calculated.`)
        return
      }
      try {
        linesToSave.forEach(line => deliveryDateValue(line.deliveredDate ?? ''))
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Delivered Date is required for every row.')
        return
      }
      const missingTransportField = linesToSave
        .map(line => {
          if (!line.haulerName?.trim()) return { line, field: 'Hauler Name' }
          if (!line.plateNumber?.trim()) return { line, field: 'Plate Number' }
          if (!line.destination?.trim()) return { line, field: 'Destination' }
          if (!line.liveSalesCustomerName?.trim()) return { line, field: 'Destination Details' }
          if (line.truckSeal == null || !Number.isFinite(Number(line.truckSeal))) {
            return { line, field: 'Truck Seal' }
          }
          return null
        })
        .find((result): result is { line: GoodsIssueLine; field: string } => result !== null)

      if (missingTransportField) {
        toast(`Line ${getDocumentLineNumber(missingTransportField.line)}: ${missingTransportField.field} is required.`)
        return
      }
    }

    if (usesLineWarehouse) {
      const invalidLine = linesToSave.find(line =>
        !line.itemCode ||
        !line.fromWarehouseCode ||
        lineHasInvalidQuantity(line),
      )

      if (invalidLine) {
        if (!invalidLine.fromWarehouseCode) {
          toast(`Please select a ${warehouseLabel.toLowerCase()} for each line.`)
          return
        }

        toast(`Please complete the line for ${invalidLine.itemCode || warehouseLabel.toLowerCase()}.`)
        return
      }
    }
    if (posting && isBroilerCycleIssue) {
      try {
        const ageShortage = await (triggeredBy === 'BR-CU' ? getBrCleanupAgeShortage : getBrDeliveryAgeShortage)({
          farmId: Number(issue.farmId),
          farmCycleId: issue.farmCycleId,
          lines: linesToSave,
        })
        if (ageShortage) {
          const currentAgeText = triggeredBy === 'BR-DR'
            ? ageShortage.currentAge === null
              ? 'has no Harvest age'
              : `has a Harvest age of only ${ageShortage.currentAge} day${ageShortage.currentAge === 1 ? '' : 's'}`
            : !ageShortage.hasFlockCard
            ? 'has no saved flock card'
            : ageShortage.currentAge === null
              ? 'has no mortality input to determine its actual age'
              : `has a last mortality age of only ${ageShortage.currentAge} day${ageShortage.currentAge === 1 ? '' : 's'}`
          toast(
            `${ageShortage.buildingName} ${currentAgeText}. DOC must be at least ${ageShortage.targetAge} days old for ${isCleanup ? 'clean up' : 'delivery'}.`,
          )
          return
        }
      } catch (error) {
        console.error(error)
        toast('Error: ' + (error instanceof Error ? error.message : `Unable to validate the DOC ${isCleanup ? 'clean-up' : 'delivery'} age.`))
        return
      }
    }
    if (linesToSave.some(lineHasInvalidQuantity)) {
      toast('Each item needs a UoM group, Alt UoM, and valid quantity.')
      return
    }
    const overOnHandBatch = requiresStockValidation
      ? postBatchSummaries.find(summary => summary.hasStockError)
      : undefined
    if (overOnHandBatch) {
      const lineText = overOnHandBatch.lineNumbers.length === 1 ? 'Line' : 'Lines'
      toast(`${lineText} ${overOnHandBatch.lineNumbers.join(', ')}, batch ${overOnHandBatch.batchNumber}: ${lineQuantityLabel} for ${overOnHandBatch.itemCode} must be less than or equal to the on-hand quantity (${formatQuantity(overOnHandBatch.requiredQty)} required, ${formatQuantity(overOnHandBatch.onHandQty)} on hand).`)
      return
    }
    const missingWarehouseLine = usesLineWarehouse
      ? linesToSave.find(line => !line.fromWarehouseId || !line.fromWarehouseCode)
      : null
    if (missingWarehouseLine) {
      toast(`Please select a ${warehouseLabel.toLowerCase()} for ${missingWarehouseLine.itemCode || 'each line'}.`)
      return
    }

    const missingBatchLine = linesToSave.find(line =>
      (itemNeedsBatch(line) || lineHasPlacementBatchOptions(line) || isBroilerCycleIssue) &&
      !line.batchNumber.trim(),
    )
    if (requiresStockValidation && missingBatchLine) {
      toast(`Line ${getDocumentLineNumber(missingBatchLine)}: Please select an on-hand batch for ${missingBatchLine.itemCode}.`)
      return
    }

    if (requiresStockValidation && usesLineWarehouse) {
      const allocationGroups = new Map<string, GoodsIssueLine[]>()
      linesToSave
        .filter(line => itemNeedsBatch(line) || lineHasPlacementBatchOptions(line) || isBroilerCycleIssue)
        .forEach(line => {
          const key = getAllocationGroupKey(line)
          allocationGroups.set(key, [...(allocationGroups.get(key) ?? []), line])
        })
      const incompleteAllocation = Array.from(allocationGroups.values())
        .map(group => ({ group, lineNumber: getDocumentLineNumber(group[0]) }))
        .find(({ group }) => {
          const requestedQty = group.find(line => line.requestedAltQty !== undefined)?.requestedAltQty
            ?? group.reduce((total, line) => total + Number(line.altQty || 0), 0)
          const selectedQty = group
            .filter(line => line.batchNumber)
            .reduce((total, line) => total + Number(line.altQty || 0), 0)
          return Math.abs(requestedQty - selectedQty) > 0.000001
        })
      if (incompleteAllocation) {
        const { group, lineNumber } = incompleteAllocation
        const requestedQty = group.find(line => line.requestedAltQty !== undefined)?.requestedAltQty
          ?? group.reduce((total, line) => total + Number(line.altQty || 0), 0)
        const selectedQty = group
          .filter(line => line.batchNumber)
          .reduce((total, line) => total + Number(line.altQty || 0), 0)
        const batches = Array.from(new Set(group.map(line => line.batchNumber.trim()).filter(Boolean)))
        const batchText = batches.length > 0
          ? `, ${batches.length === 1 ? 'batch' : 'batches'} ${batches.join(', ')}`
          : ''
        toast(`Batch selection for line ${lineNumber}${batchText} (${group[0].itemCode}) must equal ${lineQuantityLabel} (${formatQuantity(requestedQty)} required, ${formatQuantity(selectedQty)} selected).`)
        return
      }
    }

    setSaving(true)
    try {
      if (requiresStockValidation && linesToSave.length > 0) {
        const [shortage] = await getGoodsIssueOnHandShortages(linesToSave)
        if (shortage) {
          const shortageLine = linesToSave.find(line =>
            line.itemCode.trim().toUpperCase() === shortage.itemCode.trim().toUpperCase() &&
            line.fromWarehouseCode.trim().toUpperCase() === shortage.warehouseCode.trim().toUpperCase() &&
            line.batchNumber.trim().toUpperCase() === shortage.batchNumber.trim().toUpperCase(),
          )
          const lineText = shortageLine ? `Line ${getDocumentLineNumber(shortageLine)}, ` : ''
          toast(`${lineText}${formatShortageMessage(shortage)}`)
          return
        }
      }

      const firstLine = linesToSave[0]
      const issueToSave = usesLineWarehouse
        ? {
            ...issue,
            fromWarehouseId: firstLine?.fromWarehouseId ?? null,
            fromWarehouseCode: firstLine?.fromWarehouseCode ?? '',
            fromWarehouseName: firstLine?.fromWarehouseName ?? '',
          }
        : issue

      const savedIssue = await saveGoodsIssue({
        ...issueToSave,
        issueDate: triggeredBy === 'BR-DR' ? today() : issueToSave.issueDate,
        triggeredBy,
        status: targetStatus,
        lines: linesToSave,
        cleanupTypeAllocations: cleanupTypeAllocationsToSave,
      })

      toast(posting ? `${listLabel} posted successfully.` : `${listLabel} draft saved.`)

      if (onSaved) {
        onSaved({
          id: savedIssue?.id ?? null,
          date: savedIssue?.issueDate || issueToSave.issueDate,
          status: savedIssue?.status || targetStatus,
        })
        return
      }

      if (posting) {
        router.push(basePath)
        return
      }
      if (!isPostMode && savedIssue?.id) {
        router.push(`${basePath}/post?id=${savedIssue.id}`)
        return
      }
      if (savedIssue) setIssue(savedIssue)
    } catch (error) {
      console.error(error)
      toast.error(getPostgresErrorMessage(error, `Unable to save ${listLabel.toLowerCase()}.`))
    } finally {
      setSaving(false)
    }
  }

  if (!issue) return <GoodsIssueLoadingShell embedded={embedded} />

  const activeBatchLine = issue.lines.find(line => line.id === activeBatchLineId) ?? null
  const activeBatchAllocationLines = activeBatchLine
    ? issue.lines.filter(line => isSameAllocationGroup(line, activeBatchLine) && Boolean(line.batchNumber))
    : []
  const trailBatchLine = batchTrailTarget?.line ?? null
  const activeBatchTrailKey = trailBatchLine ? batchTrailKey(trailBatchLine) : ''
  const activeBatchTrailRows = activeBatchTrailKey ? batchTrailCache[activeBatchTrailKey] ?? [] : []
  const activeBatchKey = activeBatchLine ? batchOptionKey(activeBatchLine) : ''
  const activeBatchOptions = activeBatchLine ? getBatchOptionsForLine(activeBatchLine) : []
  const activeRequiredAltQty = activeBatchLine
    ? getRequestedLineQuantity(activeBatchLine)
    : 0
  const activeAllocatedAltQty = activeBatchAllocationLines.reduce((total, line) => total + Number(line.altQty || 0), 0)
  const activeRemainingAltQty = Math.max(activeRequiredAltQty - activeAllocatedAltQty, 0)
  const activeTotalBatchOnHand = activeBatchLine ? getTotalBatchOnHandForLine(activeBatchLine) : 0
  const activeAvailableBatchOptions = activeBatchLine
    ? getRawBatchOptionsForLine(activeBatchLine).map(batch => {
        const selectedBaseQty = activeBatchAllocationLines
          .filter(allocation => allocation.batchNumber === batch.batchNumber)
          .reduce((total, allocation) => total + Number(allocation.baseQty || 0), 0)
        return { ...batch, onHandQty: Math.max(batch.onHandQty - selectedBaseQty, 0) }
      })
    : []
  const activeBatchLoading = activeBatchKey ? Boolean(loadingBatchOptions[activeBatchKey]) : false
  const activeBatchHasSearched = activeBatchKey
    ? Object.prototype.hasOwnProperty.call(batchOptions, activeBatchKey)
    : false
  const activeDocumentIsPosted = issue.status === 'Posted'
  const standardLineGroups = Array.from(issue.lines.reduce((groups, line) => {
    const key = getAllocationGroupKey(line)
    groups.set(key, [...(groups.get(key) ?? []), line])
    return groups
  }, new Map<string, GoodsIssueLine[]>()).entries()).map(([key, allocations]) => {
    const line = allocations[0]
    const requestedAltQty = line?.requestedAltQty ?? allocations.reduce(
      (total, allocation) => total + Number(allocation.altQty || 0),
      0,
    )
    return { key, line, allocations, requestedAltQty }
  }).filter((group): group is {
    key: string
    line: GoodsIssueLine
    allocations: GoodsIssueLine[]
    requestedAltQty: number
  } => Boolean(group.line))

  const canSave = !saving && !pastingDelivery && !deliverySettingsError && canEditDraft && (issue.id ? !cannotEdit : !cannotInsert)
  const renderFlockCardInformation = (
    info: GoodsIssueFlockCardInfo | null,
    loading: boolean,
    hasBuilding: boolean,
    compact = false,
  ) => (
    <div className="rounded-md border border-stone-200 bg-stone-50 px-3 py-2 text-sm">
      {loading ? (
        <span className="text-stone-500">Loading flock card information...</span>
      ) : info ? (
        <div className={`grid gap-2 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
          <div>
            <div className="text-xs font-medium text-stone-500">Flock Card</div>
            <div className="font-semibold text-stone-950">{info.cardNo || '-'}</div>
          </div>
          <div>
            <div className="text-xs font-medium text-stone-500">Flock Code</div>
            <div className="font-semibold text-stone-950">{info.flockCode || '-'}</div>
          </div>
          <div>
            <div className="text-xs font-medium text-stone-500">Breed / Age</div>
            <div className="font-semibold text-stone-950">
              {info.breed || '-'} / {info.age ?? '-'}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-stone-500">Start Date</div>
            <div className="font-semibold text-stone-950">{formatDateValue(info.startDate)}</div>
          </div>
          <div>
            <div className="text-xs font-medium text-stone-500">Animal Qty</div>
            <div className="font-semibold text-stone-950">{formatQuantity(info.animalQty)}</div>
          </div>
          <div>
            <div className="text-xs font-medium text-stone-500">Broiler Type</div>
            <div className="font-semibold text-stone-950">{info.broilerType || '-'}</div>
          </div>
        </div>
      ) : (
        <span className="text-stone-500">
          {hasBuilding ? 'No saved flock card found for this farm and building.' : 'Select a building to load flock card information.'}
        </span>
      )}
    </div>
  )
  const cleanupSummaryTotals = cleanupSummaries.reduce(
    (totals, row) => ({
      placement: totals.placement + row.totalPlacement,
      mortality: totals.mortality + row.totalMortality,
      delivered: totals.delivered + row.totalDelivered,
      cleaned: totals.cleaned + row.totalCleaned,
      variance: totals.variance + row.totalVariance,
    }),
    { placement: 0, mortality: 0, delivered: 0, cleaned: 0, variance: 0 },
  )
  const flockCardInformationContent = showFlockCardInformation
    ? renderFlockCardInformation(flockCardInfo, loadingFlockCardInfo, Boolean(issue.fromWarehouseCode))
    : null
  const headerComponentList: GoodsIssueHeaderField[] = [
    {
      key: 'gi-no',
      label: documentNumberLabel ?? `${documentPrefix} No.`,
      content:
        (
          <div className='flex items-center gap-1'>
            <Input
              value={issue.giNo}
              placeholder={usesDatabaseAssignedDocumentNumber || !isBroilerCycleIssue ? 'Auto-generated on save' : undefined}
              readOnly
              className="bg-stone-50"
            />
            <span className={getInventoryStatusBadgeClass(issue.status)}>
              {isBroilerCycleIssue && issue.status === 'Cancelled' && !issue.draftCancelledAt ? 'Void' : issue.status}
            </span>
            {isCleanup && <CleanupReversalButton documentId={issue.id} documentNo={issue.giNo} status={issue.status} onReversed={() => router.push('/brd/cu')} />}
          </div>

        )
    },
    {
      key: 'issue-date',
      label: issueDateLabel,
      content: (
        <label className="relative">
          {!isBroilerCycleIssue && <CalendarDays className="pointer-events-none absolute left-3 top-2.5 size-4" />}
          <Input
            type="date"
            value={triggeredBy === 'BR-DR' && issue.status === 'Draft' ? today() : issue.issueDate}
            disabled={triggeredBy === 'BR-DR'}
            onChange={event => {
              const date = event.target.value
              setIssue(current => current ? { ...current, issueDate: date } : current)
              onTransactionDateChange?.(date)
            }}
            className={isBroilerCycleIssue ? undefined : 'pl-9'}
          />
        </label>
      ),
    },
    {
      key: 'farm',
      label: 'Farm',
      content: (
        <SearchableCombobox
          items={farmOptions}
          value={issue.farmId == null ? '' : String(issue.farmId)}
          onValueChange={selectFarm}
          showCode={false}
          placeholder={loadingReferences ? 'Loading farms...' : 'Select farm...'}
          className="w-full"
        />
      ),
    },
    ...(isBroilerCycleIssue
      ? [{
          key: 'cycle',
          label: 'Cycle #',
          content: (
            issue.status === 'Draft' ? (
              <BroilerCycleSelect
                farmId={issue.farmId}
                value={issue.farmCycleId == null ? '' : String(issue.farmCycleId)}
                label=""
                showRequiredIndicator={false}
                onValueChange={(cycleId, cycle) => setIssue(current => current ? {
                  ...current,
                  farmCycleId: cycleId ? Number(cycleId) : null,
                  farmCycleMask: cycle?.cycleMask ?? '',
                  lines: current.lines.map(line => clearWarehouseSensitiveLineData(line, null)),
                } : current)}
              />
            ) : (
              <Input value={issue.farmCycleMask || issue.lines[0]?.cycleMask || '-'} readOnly className="bg-muted/40" />
            )
          ),
        }]
      : []),

    {
      key: 'status',
      label: '',
      content: (
        <div>
        
        </div>
      ),
    },
    ...(!usesLineWarehouse
      ? [{
          key: 'warehouse',
          label: warehouseLabel,
          content: (
            <SearchableDropdown
              list={farmWarehouses}
              codeLabel="whse_code"
              nameLabel="whse_name"
              value={issue.fromWarehouseCode}
              placeholder={issue.farmId ? `Select ${warehouseLabel.toLowerCase()}...` : 'Select farm first'}
              width={360}
              onChange={(value) => selectHeaderWarehouse(value)}
            />
          ),
        }]
      : []),
    ...(!usesLineWarehouse && showFlockCardInformation
      ? [{
          key: 'flock-card-information',
          label: 'Flock card information',
          className: 'sm:col-span-2 sm:grid-cols-[112px_minmax(0,1fr)]',
          content: flockCardInformationContent,
        }]
      : []),
    ...(!showRemarksInActionRow
      ? [{
          key: 'remarks',
          label: 'Remarks',
          className: 'sm:col-span-2 sm:grid-cols-[112px_minmax(0,1fr)]',
          content: (
            <Input
              value={issue.remarks}
              onChange={event => setIssue(current => current ? { ...current, remarks: event.target.value } : current)}
              placeholder="Optional remarks"
            />
          ),
        }]
      : []),
  ]
  const displayedHeaderComponentList = isBroilerCycleIssue
    ? ['gi-no', 'farm', 'issue-date', 'cycle'].flatMap(key =>
        headerComponentList.filter(field => field.key === key),
      )
    : headerComponentList

  const Shell = embedded ? 'div' : PageShell

  return (
    <Shell className={embedded ? 'min-w-0 space-y-3' : undefined}>
      {!embedded && <PageHeader>
        <Breadcrumb
          SecondPreviewPageName={parentLabel}
          SecondPreviewPageLink={parentLink}
          FirstPreviewsPageName={listLabel}
          FirstPreviewsPageLink={basePath}
          CurrentPageName={formLabel ?? (isPostMode ? `Post ${documentPrefix}` : `New ${documentPrefix}`)}
        />
        <PageHeaderActions>
          <Button type="button" variant="outline" size="sm" onClick={() => router.push(basePath)}>
            <List className="size-4" />
            {listLabel} List
          </Button>
        </PageHeaderActions>
      </PageHeader>}

      <PageSection>
        <GoodsIssueHeaderSection fields={displayedHeaderComponentList} balanced={isBroilerCycleIssue} />

        <div className="border-t p-3">
          <Tabs value={activeIssueTab} onValueChange={setActiveIssueTab} className="space-y-2">
            {isCleanup && (
              <TabsList>
                <TabsTrigger value="lines">Clean up Lines</TabsTrigger>
                <TabsTrigger value="summary">Summary</TabsTrigger>
              </TabsList>
            )}
            <TabsContent value="lines" className="mt-0">
          {deliverySettingsError && (
            <div role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              <span>{deliverySettingsError}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => setDeliverySettingsRetry(value => value + 1)}>Retry</Button>
            </div>
          )}
          <section className="overflow-hidden rounded-md border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-3 py-2.5">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 className="text-sm font-semibold">Issue Lines</h2>
                {usesLineWarehouse && showFlockCardInformation && !deliverySettingsError && (
                  <span className="truncate text-xs text-muted-foreground">
                    {noAvailableDeliveryBuildings
                      ? isCleanup
                        ? 'No buildings in the selected cycle have a DOC Placement batch available for Clean Up.'
                        : 'No buildings meet the Delivery age and available-batch requirements.'
                      : isCleanup
                        ? 'Eligible buildings load the DOC Placement batch balance for the selected cycle. A zero balance can still be posted to close the cycle.'
                        : 'Flock card information: eligible buildings load automatically, or select a building manually.'}
                  </span>
                )}
              </div>
            </div>

            {usesBroilerLineLayout ? (
              <DeliveryIssueLinesTable
                issue={issue}
                warehouseLabel={warehouseLabel}
                farmWarehouses={deliveryFarmWarehouses}
                buildingNameReferences={triggeredBy === 'BR-DR' ? farmWarehouses : undefined}
                loadingBuildings={loadingEligibleBuildings}
                loadingBatchOptions={loadingBatchOptions}
                batchOptions={batchOptions}
                lineFlockCardInfo={lineFlockCardInfo}
                loadingLinePlacementBatches={loadingLinePlacementBatches}
                activeDocumentIsPosted={activeDocumentIsPosted}
                lockCycleCloseout={isCleanup}
                allowBuildingSelection={isCleanup && canSave}
                allowLockedRowDelete={allowLockedRowDelete}
                showLineRemarks={showLineRemarks}
                quantityLabel={lineQuantityLabel}
                bodyWeightLabel={bodyWeightLabel}
                showTsDrNumber={showLineTsDrNumber}
                excelAppearance={excelIssueLines}
                showQuantityAllocationWarnings={showLineQuantityAllocationWarnings}
                showOnHandQuantity={showLineOnHandQuantity}
                showRemainingOnHand={triggeredBy === 'BR-DR'}
                showVariance={showLineVariance}
                lockedQuantityEditable={lockedLineQuantityEditable}
                 allowDuplicateBuildings={triggeredBy === 'BR-DR'}
                 enableMobileLineModal={triggeredBy === 'BR-DR' || triggeredBy === 'BR-CU'}
                 enableCleanupTypeAllocations={isCleanup}
                 cleanupTypeAllocationRequest={cleanupTypeAllocationRequest}
                 onCleanupTypeAllocationRequestHandled={() => setCleanupTypeAllocationRequest(null)}
                 canEdit={canSave}
                showTransportFields={triggeredBy === 'BR-DR'}
                reallocatingQuantities={reallocatingQuantities}
                onReallocateQuantities={triggeredBy === 'BR-DR' ? reallocateDeliveryQuantities : undefined}
                onPasteRows={triggeredBy === 'BR-DR' ? pasteDeliveryRows : undefined}
                enableCopyDown={triggeredBy === 'BR-DR' && canSave}
                getAllocationGroupKey={getAllocationGroupKey}
                getItemsForLine={getItemsForLine}
                itemNeedsBatch={itemNeedsBatch}
                lineHasPlacementBatchOptions={lineHasPlacementBatchOptions}
                batchOptionKey={batchOptionKey}
                getBatchOptionsForLine={getBatchOptionsForLine}
                getTotalBatchOnHandForLine={getTotalBatchOnHandForLine}
                getRemainingOnHandForLine={getCurrentDocumentRemainingOnHandForLine}
                canOpenBatchSelector={canOpenBatchSelector}
                selectLineWarehouse={selectLineWarehouse}
                selectItem={selectItem}
                openBatchSelector={openBatchSelector}
                updateLine={updateLine}
                onTransferQuantityChange={handleTransferQuantityChange}
                setIssue={setIssue}
                newLine={newLine}
                calculateBaseQty={calculateBaseQty}
                getGroupUoms={getGroupUoms}
                getSelectedGroup={getSelectedGroup}
                numberValue={numberValue}
                formatQuantity={formatQuantity}
              />
            ) : (
            <div className="overflow-x-auto">
              <table className={`${usesLineWarehouse ? 'min-w-[1350px]' : 'min-w-[1090px]'} w-full table-fixed border-collapse text-xs [&_[data-slot=searchable-dropdown-trigger]]:h-7 [&_[data-slot=searchable-dropdown-trigger]]:rounded-none [&_[data-slot=searchable-dropdown-trigger]]:border-0 [&_[data-slot=searchable-dropdown-trigger]]:px-1.5 [&_[data-slot=searchable-dropdown-trigger]]:text-xs`}>
                <thead className="bg-muted text-left text-[11px] text-muted-foreground">
                  <tr>
                    <th className="w-9 border border-border px-1 py-1 text-center">#</th>
                    <th className="w-[240px] border border-border px-1.5 py-1">Item</th>
                    {usesLineWarehouse && (
                      <th className="w-[260px] border border-border px-1.5 py-1">{warehouseLabel}</th>
                    )}
                    <th className="w-[140px] border border-border px-1.5 py-1">UoM Group</th>
                    <th className="w-[90px] border border-border px-1.5 py-1">Qty</th>
                    <th className="w-[100px] border border-border px-1.5 py-1">Alt UoM</th>
                    <th className="w-[140px] border border-border px-1.5 py-1">Base Qty</th>
                    <th className="w-[190px] border border-border px-1.5 py-1">Batch</th>
                    <th className="w-[110px] border border-border px-1.5 py-1">{activeDocumentIsPosted ? 'Used Qty' : 'On Hand'}</th>
                    <th className="w-11 border border-border px-1 py-1" />
                  </tr>
                </thead>
                <tbody>
                  {standardLineGroups.map(({ key: allocationGroupKey, line, allocations, requestedAltQty }, index) => {
                    const needsBatch = itemNeedsBatch(line)
                    const batchKey = batchOptionKey(line)
                    const batches = batchOptions[batchKey] ?? []
                    const isLoadingBatches = Boolean(loadingBatchOptions[batchKey])
                    const hasSearchedBatches = Object.prototype.hasOwnProperty.call(batchOptions, batchKey)
                    const canSearchBatches = canSearchLineInventory(line)
                    const requestedBaseQty = calculateBaseQty(requestedAltQty, line.altUom, line.baseUom)
                    const selectedAllocations = allocations.filter(allocation => Boolean(allocation.batchNumber))
                    const batchSummary = selectedAllocations
                      .map(allocation => `${allocation.batchNumber} (${formatQuantity(allocation.altQty)})`)
                      .join(', ')
                    const displayedOnHandQty = selectedAllocations.length > 0
                      ? selectedAllocations.reduce((total, allocation) => total + Number(allocation.onHandQty || 0), 0)
                      : line.onHandQty
                    const isOver = canPostDocument && line.itemCode && selectedAllocations.some(allocation =>
                      allocation.onHandQty > 0 && allocation.baseQty > allocation.onHandQty,
                    )

                    return (
                      <tr key={allocationGroupKey} className="odd:bg-background even:bg-muted/40 hover:bg-accent/40">
                        <td className="border border-border bg-muted px-1 py-1 text-center align-middle text-muted-foreground">{index + 1}</td>
                        <td className="border border-border p-1 align-middle">
                          <SearchableDropdown
                            list={items}
                            codeLabel="item_code"
                            nameLabel="item_name"
                            value={line.itemCode}
                            placeholder="Select item..."
                            width={420}
                            onChange={(value) => selectItem(line, value)}
                          />
                        </td>
                        {usesLineWarehouse && (
                          <td className="border border-border p-1 align-top">
                            <div className="space-y-2">
                              <SearchableDropdown
                                list={farmWarehouses}
                                codeLabel="whse_code"
                                nameLabel="whse_name"
                                value={line.fromWarehouseCode}
                                placeholder={issue.farmId ? `Select ${warehouseLabel.toLowerCase()}...` : 'Select farm first'}
                                width={360}
                                onChange={(value) => {
                                  selectLineWarehouse(line, value).catch(console.error)
                                }}
                              />
                              {showFlockCardInformation && (() => {
                                const state = lineFlockCardInfo[String(line.id)]
                                return renderFlockCardInformation(
                                  state?.info ?? null,
                                  Boolean(state?.loading),
                                  Boolean(line.fromWarehouseCode),
                                  true,
                                )
                              })()}
                            </div>
                          </td>
                        )}
                        <td className="border border-border p-1 align-middle">
                          <select
                            value={line.baseUom}
                            disabled
                            className="h-7 w-full rounded-none border-0 bg-muted px-1.5 text-xs text-muted-foreground outline-none disabled:cursor-not-allowed disabled:opacity-100"
                          >
                            <option value="">Select item</option>
                            {uomGroups.map(group => (
                              <option key={group.id} value={group.code}>
                                {group.code} - {group.name} ({group.baseUomCode})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="border border-border p-1 align-middle">
                          <Input
                            type="number"
                            min="0"
                            step="any"
                            value={requestedAltQty}
                            onChange={event => {
                              const altQty = numberValue(event.target.value)
                              updateRequestedLineQuantity(line, altQty)
                            }}
                            className="h-7 rounded-none border-0 bg-background px-1.5 text-xs shadow-none focus-visible:ring-2 focus-visible:ring-inset"
                          />
                        </td>
                        <td className="border border-border p-1 align-middle">
                          <select
                            value={line.altUom}
                            disabled={!line.baseUom}
                            onChange={event => {
                              const altUom = event.target.value
                              setIssue(current => current ? {
                                ...current,
                                lines: current.lines.map(candidate => getAllocationGroupKey(candidate) === allocationGroupKey
                                  ? {
                                      ...candidate,
                                      altUom,
                                      baseQty: calculateBaseQty(candidate.altQty, altUom, candidate.baseUom),
                                    }
                                  : candidate),
                              } : current)
                            }}
                            className="h-7 w-full rounded-none border-0 bg-background px-1.5 text-xs outline-none transition focus:ring-2 focus:ring-inset focus:ring-ring/20 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60"
                          >
                            <option value="">{line.baseUom ? 'Select Alt UoM' : 'Select item first'}</option>
                            {getGroupUoms(line.baseUom).map(conversion => (
                              <option key={`${conversion.groupId}-${conversion.uomCode}`} value={conversion.uomCode}>
                                {conversion.uomCode}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="border border-border px-1.5 py-1 align-middle text-foreground">
                          {line.baseUom && line.altUom ? (
                            <div className="whitespace-nowrap">
                              <span className="font-medium tabular-nums">
                                {formatQuantity(requestedBaseQty)}
                              </span>{' '}
                              <span className="text-stone-600">
                                {getSelectedGroup(line.baseUom)?.baseUomCode}
                              </span>
                              <div className="text-[10px] leading-tight text-muted-foreground">
                                {formatQuantity(requestedAltQty)}{' '}
                                {line.altUom} x{' '}
                                {getSelectedConversion(line.baseUom, line.altUom)?.baseQty.toLocaleString(QUANTITY_LOCALE, QUANTITY_FORMAT_OPTIONS)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-stone-400">-</span>
                          )}
                        </td>
                        <td className="border border-border p-1 align-middle">
                          {needsBatch ? (
                            <div className="space-y-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                disabled={!canSearchBatches}
                                onClick={() => openBatchSelector(line)}
                                className={`h-7 w-full justify-start rounded-none border-0 px-1.5 text-left text-xs font-normal hover:bg-accent ${
                                  batchSummary
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                                    : 'bg-white text-stone-800'
                                }`}
                              >
                                {batchSummary ? (
                                  <span className="flex min-w-0 items-center gap-2 font-semibold">
                                    <PackageCheck className="size-3.5 shrink-0" />
                                    <span className="truncate">{batchSummary}</span>
                                  </span>
                                ) : (
                                  <span className="truncate">
                                    {canSearchBatches ? 'Select on-hand batch' : `Select item and ${warehouseLabel.toLowerCase()} first`}
                                  </span>
                                )}
                                {isLoadingBatches && (
                                  <Loader2 className="ml-auto size-4 shrink-0 animate-spin text-stone-500" />
                                )}
                              </Button>

                              {isLoadingBatches && (
                                <div className="flex items-center gap-1.5 text-xs text-stone-500">
                                  <Loader2 className="size-3.5 animate-spin" />
                                  <span>Searching on-hand batches for this item and {warehouseLabel.toLowerCase()}.</span>
                                </div>
                              )}

                              {!isLoadingBatches && hasSearchedBatches && canSearchBatches && batches.length === 0 && (
                                <div className="text-xs text-amber-700">
                                  No on-hand batches found for this item in {line.fromWarehouseCode}.
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex h-7 items-center px-1 text-muted-foreground">Not required</span>
                          )}
                        </td>
                        <td className="border border-border px-1.5 py-1 align-middle">
                          <div>
                            <div className="whitespace-nowrap">
                              <span className={`font-medium tabular-nums ${isOver ? 'text-red-600' : 'text-stone-800'}`}>
                                {formatQuantity(activeDocumentIsPosted ? requestedBaseQty : displayedOnHandQty)}
                              </span>{' '}
                              {line.baseUom && (
                                <span className={isOver ? 'text-red-600' : 'text-stone-600'}>
                                  {getSelectedGroup(line.baseUom)?.baseUomCode}
                                </span>
                              )}
                            </div>
                            {isOver && (
                              <div className="mt-1 text-xs font-medium text-red-600">
                                Exceeds on-hand
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="border border-border p-1 text-center align-middle">
                          <button
                            type="button"
                            onClick={() => setIssue(current => current ? {
                              ...current,
                              lines: current.lines.filter(candidate => getAllocationGroupKey(candidate) !== allocationGroupKey),
                            } : current)}
                            className="inline-flex size-7 items-center justify-center rounded-none text-red-600 transition hover:bg-red-50 focus:outline-none focus:ring-2 focus:ring-red-200"
                            aria-label={`Delete line ${index + 1}`}
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            )}

            {(!isCleanup || canEditDraft) && <div className={`${usesBroilerLineLayout ? 'hidden md:flex' : 'flex'} justify-end gap-2 border-t border-stone-200 bg-stone-50 px-3 py-3`}>
              <Input
                type="number"
                min="1"
                max={MAX_LINES_TO_ADD}
                value={lineCount}
                onChange={event => setLineCount(normalizeLineCount(event.target.value))}
                className="w-20 border-stone-300 bg-white"
                aria-label="Number of lines to add"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => setIssue(current => current ? {
                  ...current,
                  lines: [...current.lines, ...Array.from({ length: lineCount }, newLine)],
                } : current)}
              >
                <Plus className="size-4" />
                Add Lines
              </Button>
            </div>}
          </section>
            </TabsContent>

            {isCleanup && (
              <TabsContent value="summary" className="mt-0">
                <section className="overflow-hidden rounded-lg border border-stone-200 bg-white shadow-sm">
                  <div className="border-b border-stone-200 bg-white px-4 py-3">
                    <h2 className="text-base font-semibold">Cycle Summary</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Posted bird movements from placement through mortality, Harvest & Delivery, and Clean up.
                      Clean up and variance are shown separately from their posted inventory movements.
                    </p>
                  </div>

                  {loadingCleanupSummaries ? (
                    <div className="flex min-h-40 items-center justify-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" />
                      Loading inventory summary...
                    </div>
                  ) : cleanupSummaryError ? (
                    <div className="m-4 rounded-md border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-700">
                      {cleanupSummaryError}
                    </div>
                  ) : cleanupSummaries.length === 0 ? (
                    <div className="flex min-h-40 items-center justify-center text-sm text-muted-foreground">
                      No Flock Card cycle summary is available for the selected buildings.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-[1120px] w-full border-collapse text-sm">
                        <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                          <tr>
                            <th className="border-r px-3 py-3">Building</th>
                            <th className="border-r px-3 py-3">Flock Card</th>
                            <th className="border-r px-3 py-3 text-right">Growing #</th>
                            <th className="border-r px-3 py-3 text-right">Age</th>
                            <th className="border-r px-3 py-3 text-right">Total Placement</th>
                            <th className="border-r px-3 py-3 text-right">Total Mortality</th>
                            <th className="border-r px-3 py-3 text-right">Total Delivered</th>
                            <th className="border-r px-3 py-3 text-right">Total (TO) Cleaned</th>
                            <th className="px-3 py-3 text-right">Total Variance</th>
                          </tr>
                        </thead>
                        <tbody>
                          {cleanupSummaries.map(row => (
                            <tr key={row.flockCardId} className="border-t odd:bg-white even:bg-stone-50/70">
                              <td className="border-r px-3 py-3 font-medium">{row.buildingName || row.buildingCode}</td>
                              <td className="border-r px-3 py-3">{row.flockCard || '-'}</td>
                              <td className="border-r px-3 py-3 text-right tabular-nums">{row.cycleMask || '-'}</td>
                              <td className="border-r px-3 py-3 text-right tabular-nums">{row.age ?? '-'}</td>
                              <td className="border-r px-3 py-3 text-right tabular-nums">{formatQuantity(row.totalPlacement)}</td>
                              <td className="border-r px-3 py-3 text-right tabular-nums">{formatQuantity(row.totalMortality)}</td>
                              <td className="border-r px-3 py-3 text-right tabular-nums">{formatQuantity(row.totalDelivered)}</td>
                              <td className="border-r px-3 py-3 text-right font-semibold tabular-nums">{formatQuantity(row.totalCleaned)}</td>
                              <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatQuantity(row.totalVariance)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="border-t-2 bg-stone-100 font-semibold">
                          <tr>
                            <td colSpan={4} className="border-r px-3 py-3 text-right uppercase">Total</td>
                            <td className="border-r px-3 py-3 text-right tabular-nums">{formatQuantity(cleanupSummaryTotals.placement)}</td>
                            <td className="border-r px-3 py-3 text-right tabular-nums">{formatQuantity(cleanupSummaryTotals.mortality)}</td>
                            <td className="border-r px-3 py-3 text-right tabular-nums">{formatQuantity(cleanupSummaryTotals.delivered)}</td>
                            <td className="border-r px-3 py-3 text-right tabular-nums">{formatQuantity(cleanupSummaryTotals.cleaned)}</td>
                            <td className="px-3 py-3 text-right tabular-nums">{formatQuantity(cleanupSummaryTotals.variance)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </section>
              </TabsContent>
            )}
          </Tabs>

          <Dialog open={Boolean(activeBatchLine)} onOpenChange={open => {
            if (open) return
            setActiveBatchLineId(null)
            setBatchTrailTarget(null)
            setBatchTrailCache({})
            setBatchTrailErrors({})
            setLoadingBatchTrailKey('')
          }}>
            <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-5xl">
              <DialogHeader>
                <DialogTitle>{activeDocumentIsPosted ? 'Batch Information' : 'Batch Selection'}</DialogTitle>
                <DialogDescription>
                  {activeDocumentIsPosted
                    ? 'This is the batch used by the posted item stock out transaction.'
                    : `${activeBatchLine?.itemCode || 'Selected item'} batches in ${activeBatchLine?.fromWarehouseCode || `selected ${warehouseLabel.toLowerCase()}`}.`}
                </DialogDescription>
              </DialogHeader>

              {activeBatchLine && (
                <Tabs defaultValue="batches" className="space-y-4">
                  <div className="rounded-md border border-stone-200 bg-stone-50 px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">{activeBatchLine.itemCode}</Badge>
                        <Badge variant="outline">{activeBatchLine.fromWarehouseCode}</Badge>
                        {activeDocumentIsPosted && (
                          <Badge className={getInventoryStatusBadgeClass(issue.status)}>Posted</Badge>
                        )}
                        {activeBatchAllocationLines.length > 0 && (
                          <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                            {activeBatchAllocationLines.length} selected
                          </Badge>
                        )}
                      </div>
                      <TabsList>
                        <TabsTrigger value="batches">Batches</TabsTrigger>
                        <TabsTrigger value="conversion">UoM Conversion</TabsTrigger>
                      </TabsList>
                    </div>
                    <p className="mt-2 text-xs text-stone-500">
                      {activeDocumentIsPosted
                        ? 'Posted documents are read-only, so this view shows the batch saved on this transaction line.'
                        : usesLineWarehouse
                          ? `Choose one or more available batches. Additional selections are added to this ${warehouseLabel.toLowerCase()} automatically.`
                          : 'Choose an available batch for this item stock out line. Batch allocations use, but never replace, the quantity entered on the line.'}
                    </p>
                    {!activeDocumentIsPosted && (
                      <div className="mt-3 grid gap-2 sm:grid-cols-4">
                        <div className="rounded-md bg-white px-3 py-2 text-sm">
                          <div className="text-xs font-medium text-muted-foreground">Total On Hand</div>
                          <div className="font-semibold tabular-nums">{formatQuantity(activeTotalBatchOnHand)} {getSelectedGroup(activeBatchLine.baseUom)?.baseUomCode ?? activeBatchLine.altUom}</div>
                        </div>
                        <div className="rounded-md bg-white px-3 py-2 text-sm">
                          <div className="text-xs font-medium text-muted-foreground">Total Needed</div>
                          <div className="font-semibold tabular-nums">{formatQuantity(activeRequiredAltQty)} {activeBatchLine.altUom}</div>
                        </div>
                        <div className="rounded-md bg-white px-3 py-2 text-sm">
                          <div className="text-xs font-medium text-muted-foreground">Total Selected</div>
                          <div className="font-semibold tabular-nums">{formatQuantity(activeAllocatedAltQty)} {activeBatchLine.altUom}</div>
                        </div>
                        <div className="rounded-md bg-white px-3 py-2 text-sm">
                          <div className="text-xs font-medium text-muted-foreground">Remaining</div>
                          <div className={`font-semibold tabular-nums ${activeRemainingAltQty > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>{formatQuantity(activeRemainingAltQty)} {activeBatchLine.altUom}</div>
                        </div>
                      </div>
                    )}
                  </div>

                  <TabsContent value="batches" className="space-y-4">
                    {activeDocumentIsPosted ? (
                      activeBatchLine.batchNumber ? (
                        <div className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              title={`View ${activeBatchLine.batchNumber} batch trail`}
                              onClick={() => void openBatchTrail(activeBatchLine)}
                              className="flex min-h-9 min-w-0 items-center gap-1.5 text-left font-semibold text-amber-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 md:min-h-7"
                            >
                              <ArrowRightCircle className="size-4 shrink-0" />
                              <span className="truncate">{activeBatchLine.batchNumber}</span>
                            </button>
                            <div className="flex items-center gap-2">
                              <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">Used by this GI</Badge>
                            </div>
                          </div>

                          <div className="mt-3 grid gap-2 text-xs text-stone-700 sm:grid-cols-3">
                            <div className="rounded-md bg-white/70 px-2 py-1">
                              <span className="block font-medium text-stone-500">Issued Quantity</span>
                              <span className="font-semibold text-stone-950">
                                {formatQuantity(activeBatchLine.baseQty)} {getSelectedGroup(activeBatchLine.baseUom)?.baseUomCode ?? 'base'}
                              </span>
                            </div>
                            <div className="rounded-md bg-white/70 px-2 py-1">
                              <span className="block font-medium text-stone-500">{warehouseLabel}</span>
                              <span className="font-semibold text-stone-950">{activeBatchLine.fromWarehouseCode || '-'}</span>
                            </div>
                            <div className="rounded-md bg-white/70 px-2 py-1">
                              <span className="block font-medium text-stone-500">Manufacturing Date</span>
                              <span className="font-semibold text-stone-950">{formatDateValue(activeBatchLine.manufacturingDate)}</span>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-900">
                          No batch was saved on this posted transaction line.
                        </div>
                      )
                    ) : (
                      <>
                        {activeBatchLoading && (
                          <div className="flex min-h-32 items-center justify-center gap-2 rounded-md border border-dashed border-stone-300 bg-white text-sm text-stone-600">
                            <Loader2 className="size-4 animate-spin" />
                            Searching on-hand batches...
                          </div>
                        )}

                        {!activeBatchLoading && activeBatchHasSearched && activeBatchOptions.length === 0 && activeBatchAllocationLines.length === 0 && (
                          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-900">
                            No on-hand batches found for this item and {warehouseLabel.toLowerCase()}.
                          </div>
                        )}

                        {!activeBatchLoading && (activeBatchOptions.length > 0 || activeBatchAllocationLines.length > 0) && (
                          <div className="grid gap-4 lg:grid-cols-2">
                            <div className="min-w-0 overflow-hidden rounded-md border">
                              <div className="border-b bg-muted px-3 py-2 text-xs font-semibold uppercase text-muted-foreground">Available Batches</div>
                              <div className="grid grid-cols-[36px_minmax(100px,1fr)_90px_100px_84px] gap-2 border-b bg-muted/50 px-3 py-2 text-xs font-semibold text-muted-foreground">
                                <div>#</div><div>Batch</div><div className="text-right">Remaining Qty</div><div className="text-right">Selected Qty</div><div className="text-right">Allocate</div>
                              </div>
                              <div className="max-h-[38vh] overflow-y-auto bg-white">
                                {activeAvailableBatchOptions.length === 0 ? (
                                  <div className="px-3 py-8 text-center text-sm text-muted-foreground">No available batches.</div>
                                ) : activeAvailableBatchOptions.map((batch, index) => {
                                  const existingAllocation = activeBatchAllocationLines.find(allocation => allocation.batchNumber === batch.batchNumber)
                                  const baseQtyPerAltQty = calculateBaseQty(1, activeBatchLine.altUom, activeBatchLine.baseUom)
                                  const remainingBatchAltQty = baseQtyPerAltQty > 0 ? batch.onHandQty / baseQtyPerAltQty : 0
                                  const qtyToAllocate = Math.min(activeRemainingAltQty, remainingBatchAltQty)
                                  const allocationDraftKey = `${activeBatchLine.fromWarehouseCode}|${activeBatchLine.itemCode}|${batch.batchNumber}`
                                  const selectedQty = Math.min(batchAllocationDrafts[allocationDraftKey] ?? qtyToAllocate, qtyToAllocate)
                                  return (
                                  <div key={batch.batchNumber} className="grid grid-cols-[36px_minmax(100px,1fr)_90px_100px_84px] items-center gap-2 border-b px-3 py-2 text-sm last:border-b-0">
                                    <div className="text-muted-foreground">{index + 1}</div>
                                    <div className="min-w-0">
                                      <button
                                        type="button"
                                        title={`View ${batch.batchNumber} batch trail`}
                                        onClick={() => void openBatchTrail(
                                          {
                                            ...activeBatchLine,
                                            batchNumber: batch.batchNumber,
                                            manufacturingDate: batch.manufacturingDate,
                                            expiryDate: batch.expiryDate,
                                            onHandQty: batch.onHandQty,
                                          },
                                          false,
                                          'Available Quantity',
                                          batch.onHandQty,
                                        )}
                                        className="flex min-h-9 max-w-full items-center gap-1.5 text-left font-semibold text-amber-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 md:min-h-7"
                                      >
                                        <ArrowRightCircle className="size-3.5 shrink-0" />
                                        <span className="truncate">{batch.batchNumber}</span>
                                      </button>
                                      <div className="truncate text-xs text-muted-foreground">MFG: {formatDateValue(batch.manufacturingDate)}</div>
                                    </div>
                                    <div className="text-right font-semibold tabular-nums">{formatQuantity(batch.onHandQty)}</div>
                                    <Input
                                      type="number"
                                      min="0"
                                      max={qtyToAllocate}
                                      step="any"
                                      value={selectedQty}
                                      disabled={qtyToAllocate <= 0}
                                      onChange={event => {
                                        const value = Math.min(Math.max(numberValue(event.target.value), 0), qtyToAllocate)
                                        setBatchAllocationDrafts(current => ({ ...current, [allocationDraftKey]: value }))
                                      }}
                                      className="h-8 text-right tabular-nums"
                                    />
                                    <div className="text-right">
                                      <Button
                                        type="button"
                                        size="xs"
                                        disabled={selectedQty <= 0}
                                        onClick={() => {
                                          if (!existingAllocation) {
                                            selectBatch(activeBatchLine, batch.batchNumber, selectedQty).catch(console.error)
                                            setBatchAllocationDrafts(current => {
                                              const next = { ...current }
                                              delete next[allocationDraftKey]
                                              return next
                                            })
                                            return
                                          }
                                          const altQty = existingAllocation.altQty + selectedQty
                                          updateLine(existingAllocation.id, {
                                            altQty,
                                            baseQty: calculateBaseQty(altQty, existingAllocation.altUom, existingAllocation.baseUom),
                                          })
                                          setBatchAllocationDrafts(current => {
                                            const next = { ...current }
                                            delete next[allocationDraftKey]
                                            return next
                                          })
                                        }}
                                      >&gt;</Button>
                                    </div>
                                  </div>
                                  )
                                })}
                              </div>
                            </div>

                            <div className="min-w-0 overflow-hidden rounded-md border">
                              <div className="border-b bg-muted px-3 py-2 text-xs font-semibold uppercase text-muted-foreground">Selected Batches</div>
                              <div className="grid grid-cols-[36px_minmax(100px,1fr)_100px_100px_64px] gap-2 border-b bg-muted/50 px-3 py-2 text-xs font-semibold text-muted-foreground">
                                <div>#</div><div>Batch</div><div className="text-right">Selected Qty</div><div className="text-right">Remaining</div><div className="text-right">Remove</div>
                              </div>
                              <div className="max-h-[38vh] overflow-y-auto bg-white">
                                {activeBatchAllocationLines.length === 0 ? (
                                  <div className="px-3 py-8 text-center text-sm text-muted-foreground">No batches selected yet.</div>
                                ) : activeBatchAllocationLines.map((allocation, index) => {
                                  const otherSelectedQty = activeBatchAllocationLines.reduce(
                                    (total, candidate) => candidate.id === allocation.id ? total : total + Number(candidate.altQty || 0),
                                    0,
                                  )
                                  const baseQtyPerAltQty = calculateBaseQty(1, allocation.altUom, allocation.baseUom)
                                  const batchMaxAltQty = baseQtyPerAltQty > 0 ? allocation.onHandQty / baseQtyPerAltQty : 0
                                  const maxSelectedQty = Math.max(Math.min(activeRequiredAltQty - otherSelectedQty, batchMaxAltQty), 0)
                                  const remainingBatchQty = Math.max(getAvailableOnHandForLine(allocation) - allocation.baseQty, 0)
                                  return (
                                  <div key={allocation.id} className="grid grid-cols-[36px_minmax(100px,1fr)_100px_100px_64px] items-center gap-2 border-b px-3 py-2 text-sm last:border-b-0">
                                    <div className="text-muted-foreground">{index + 1}</div>
                                    <div className="min-w-0">
                                      <div className="truncate font-semibold">{allocation.batchNumber}</div>
                                      <div className="truncate text-xs text-muted-foreground">{allocation.itemCode}</div>
                                    </div>
                                    <Input
                                      type="number"
                                      min="0"
                                      max={maxSelectedQty}
                                      step="any"
                                      value={allocation.altQty}
                                      onChange={event => {
                                        const altQty = Math.min(Math.max(numberValue(event.target.value), 0), maxSelectedQty)
                                        updateLine(allocation.id, {
                                          altQty,
                                          baseQty: calculateBaseQty(altQty, allocation.altUom, allocation.baseUom),
                                        })
                                      }}
                                      className="h-8 text-right tabular-nums"
                                    />
                                    <div className="text-right font-medium tabular-nums">
                                      {formatQuantity(remainingBatchQty)}
                                    </div>
                                    <div className="text-right">
                                      <Button
                                        type="button"
                                        size="icon-xs"
                                        variant="outline"
                                        onClick={() => {
                                          if (activeBatchAllocationLines.length === 1) {
                                            updateLine(allocation.id, {
                                              batchNumber: '', manufacturingDate: '', expiryDate: '', onHandQty: 0,
                                            })
                                            return
                                          }
                                          setIssue(current => current ? {
                                            ...current,
                                            lines: current.lines.filter(candidate => candidate.id !== allocation.id),
                                          } : current)
                                        }}
                                        aria-label={`Remove ${allocation.batchNumber}`}
                                      ><X className="size-3.5" /></Button>
                                    </div>
                                  </div>
                                  )
                                })}
                              </div>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </TabsContent>

                  <TabsContent value="conversion">
                    <div className="rounded-md border border-stone-200 bg-white p-4">
                      {(() => {
                        const conversion = getSelectedConversion(activeBatchLine.baseUom, activeBatchLine.altUom)
                        const baseUomCode = getSelectedGroup(activeBatchLine.baseUom)?.baseUomCode ?? 'base'
                        const recalculatedBaseQty = calculateBaseQty(
                          activeBatchLine.altQty,
                          activeBatchLine.altUom,
                          activeBatchLine.baseUom,
                        )

                        return (
                          <div className="space-y-3 text-sm">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div>
                                <div className="font-semibold">{activeBatchLine.itemCode}</div>
                                <div className="text-xs text-stone-500">{activeBatchLine.description || 'Selected line'}</div>
                              </div>
                              <Badge variant="secondary">
                                Base UoM: {baseUomCode}
                              </Badge>
                            </div>

                            <div className="grid gap-3 sm:grid-cols-3">
                              <div className="rounded-md bg-stone-50 px-3 py-2">
                                <div className="text-xs font-medium text-stone-500">Entered Qty</div>
                                <div className="font-semibold tabular-nums">
                                  {formatQuantity(activeBatchLine.altQty)} {activeBatchLine.altUom || '-'}
                                </div>
                              </div>
                              <div className="rounded-md bg-stone-50 px-3 py-2">
                                <div className="text-xs font-medium text-stone-500">Conversion</div>
                                <div className="font-semibold tabular-nums">
                                  1 {activeBatchLine.altUom || '-'} = {formatQuantity(conversion?.baseQty ?? 0)} {baseUomCode}
                                </div>
                              </div>
                              <div className="rounded-md bg-stone-50 px-3 py-2">
                                <div className="text-xs font-medium text-stone-500">Base Quantity</div>
                                <div className="font-semibold tabular-nums">
                                  {formatQuantity(recalculatedBaseQty)} {baseUomCode}
                                </div>
                              </div>
                            </div>

                            <p className="text-xs text-stone-500">
                              Inventory on-hand quantities are already stored in base UoM. This tab only explains how the entered issue quantity converts to base quantity.
                            </p>
                          </div>
                        )
                      })()}
                    </div>
                  </TabsContent>
                </Tabs>
              )}

              <DialogFooter className="sm:justify-between">
                {!activeDocumentIsPosted && activeBatchLine ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={activeBatchLoading || getRawBatchOptionsForLine(activeBatchLine).length === 0 || activeRequiredAltQty <= 0}
                    onClick={() => autoSelectDeliveryBatches(activeBatchLine)}
                  >
                    <PackageCheck className="size-4" />
                    Auto Select
                  </Button>
                ) : <span />}
                <DialogClose asChild>
                  <Button type="button" disabled={!activeDocumentIsPosted && Math.abs(activeRequiredAltQty - activeAllocatedAltQty) > 0.000001}>Done</Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={Boolean(trailBatchLine)} onOpenChange={open => {
            if (!open) setBatchTrailTarget(null)
          }}>
            <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-4xl">
              <DialogHeader>
                <DialogTitle>Batch Trail</DialogTitle>
                <DialogDescription>
                  {trailBatchLine
                    ? `${trailBatchLine.batchNumber} complete inventory movement history across all warehouses.`
                    : 'Complete inventory movement history for the selected batch across all warehouses.'}
                </DialogDescription>
              </DialogHeader>

              {trailBatchLine && (
                <BatchTransactionTimeline
                  itemCode={trailBatchLine.itemCode}
                  itemLabel={[trailBatchLine.itemCode, trailBatchLine.description].filter(Boolean).join(' - ')}
                  batchNumber={trailBatchLine.batchNumber}
                  warehouseCode={trailBatchLine.fromWarehouseCode}
                  warehouseLabel={warehouseLabel}
                  showAllWarehouses
                  quantityLabel={batchTrailTarget?.quantityLabel ?? 'Selected Quantity'}
                  quantityValue={`${formatQuantity(batchTrailTarget?.quantityValue ?? trailBatchLine.baseQty)} ${getSelectedGroup(trailBatchLine.baseUom)?.baseUomCode ?? trailBatchLine.altUom}`}
                  rows={activeBatchTrailRows}
                  loading={loadingBatchTrailKey === activeBatchTrailKey}
                  error={batchTrailErrors[activeBatchTrailKey] ?? ''}
                  onRetry={() => void openBatchTrail(
                    trailBatchLine,
                    true,
                    batchTrailTarget?.quantityLabel,
                    batchTrailTarget?.quantityValue,
                  )}
                />
              )}

              <DialogFooter className="sticky bottom-0 z-10 -mx-4 -mb-4 border-t bg-background px-4 py-3">
                {trailBatchLine && (
                  <BatchWarehouseReportButton
                    batchNumber={trailBatchLine.batchNumber}
                    rows={activeBatchTrailRows}
                  />
                )}
                <DialogClose asChild>
                  <Button type="button" variant="outline">Close</Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <div className="mt-6 flex flex-col items-end gap-4">
            <div className="w-full rounded-lg border bg-card text-card-foreground">
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <h3 className="text-sm font-semibold">Issue Summary</h3>
                  <p className="mt-1 text-xs text-muted-foreground">Quantity summary</p>
                </div>
                <div className={`grid gap-2 text-right text-xs ${isCleanup ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  <div className="rounded-md border px-3 py-2">
                    <div className="text-muted-foreground">
                      {isCleanup ? 'Total Clean up Quantity' : 'Total Base Quantity'}
                    </div>
                    <div className="font-semibold tabular-nums">{formatQuantity(totalQuantity)}</div>
                  </div>
                  {isCleanup && (
                    <div className="rounded-md border px-3 py-2">
                      <div className="text-muted-foreground">Total Variance (Required: 0)</div>
                      <div className="font-semibold tabular-nums">{formatQuantity(cleanupVarianceTotal)}</div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {canEditDraft ? (
              <PageActionBar className={`w-full border-0 p-0 ${showRemarksInActionRow ? 'sm:justify-between' : ''}`}>
                {showRemarksInActionRow && (
                  <div className="w-full space-y-2 sm:max-w-xl">
                    <Label htmlFor="goods-issue-remarks">Remarks</Label>
                    <Input
                      id="goods-issue-remarks"
                      value={issue.remarks}
                      onChange={event => setIssue(current => current ? { ...current, remarks: event.target.value } : current)}
                      placeholder="Enter remarks..."
                      disabled={saving}
                    />
                  </div>
                )}
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleSave('Draft')}
                    disabled={!canSave}
                  >
                    <Save className="size-4" />
                    {saving ? 'Saving...' : 'Save as Draft'}
                  </Button>
                  {canPostDocument && (
                    <Button type="button" onClick={handleSaveDocumentClick} disabled={!canSave}>
                      <Save className="size-4" />
                      {saving ? 'Posting...' : 'Save Document'}
                    </Button>
                  )}
                </div>
              </PageActionBar>
            ) : (
              <p className="text-sm text-muted-foreground">
                {issue.status === 'Cancelled' ? 'This document is closed.' : 'This document is already posted and cannot be edited.'}
              </p>
            )}
          </div>
        </div>
      </PageSection>

      <Dialog open={postConfirmOpen} onOpenChange={open => !saving && setPostConfirmOpen(open)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Post this {listLabel.toLowerCase()}?</DialogTitle>
            <DialogDescription>
              Posting {issue.giNo || `this ${listLabel.toLowerCase()}`} will deduct inventory for the selected {listLabel.toLowerCase()} lines and cannot be edited afterward.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-md border bg-muted/30 px-3 py-2 text-sm">
            {isCleanup ? (
              <div className="space-y-2">
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Total Clean up Quantity</span>
                  <span className="font-semibold tabular-nums">{formatQuantity(totalQuantity)}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Total Variance (Required: 0)</span>
                  <span className="font-semibold tabular-nums">{formatQuantity(cleanupVarianceTotal)}</span>
                </div>
              </div>
            ) : (
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">Total Base Quantity</span>
                <span className="font-semibold tabular-nums">{formatQuantity(totalQuantity)}</span>
              </div>
            )}
          </div>

          {triggeredBy === 'BR-DR' && postBatchSummaries.length > 0 && (
            <Collapsible defaultOpen={false} className="rounded-md border">
              <CollapsibleTrigger className={`group flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left ${postBatchErrorCount > 0 ? 'bg-destructive/5 text-destructive' : 'bg-muted/20'}`}>
                <span className="flex min-w-0 items-center gap-2">
                  {postBatchErrorCount > 0 && <AlertTriangle className="size-4 shrink-0" />}
                  <span className="truncate text-sm font-medium">
                    Batch Summary ({postBatchSummaries.length})
                  </span>
                  {postBatchSummaryLoading && (
                    <Badge variant="outline"><Loader2 className="size-3 animate-spin" /> Checking</Badge>
                  )}
                  {postBatchErrorCount > 0 && (
                    <Badge variant="destructive">{postBatchErrorCount} error{postBatchErrorCount === 1 ? '' : 's'}</Badge>
                  )}
                </span>
                <ChevronDown className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-180" />
              </CollapsibleTrigger>
              <CollapsibleContent className="border-t">
                <div className="max-w-full overflow-x-auto">
                  <table className="w-full min-w-[620px] table-fixed text-xs">
                    <colgroup>
                      <col className="w-[9%]" />
                      <col className="w-[19%]" />
                      <col className="w-[10%]" />
                      <col className="w-[13%]" />
                      <col className="w-[13%]" />
                      <col className="w-[12%]" />
                      <col className="w-[12%]" />
                      <col className="w-[12%]" />
                    </colgroup>
                    <thead className="bg-muted/40 text-muted-foreground">
                      <tr>
                        <th className="px-2 py-2 text-left font-medium">Line</th>
                        <th className="px-2 py-2 text-left font-medium">Batch</th>
                        <th className="px-2 py-2 text-left font-medium">Item</th>
                        <th className="px-2 py-2 text-left font-medium">Building</th>
                        <th className="px-2 py-2 text-right font-medium">Harvest Qty</th>
                        <th className="px-2 py-2 text-right font-medium">On Hand</th>
                        <th className="px-2 py-2 text-right font-medium">Remaining</th>
                        <th className="px-2 py-2 text-left font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {postBatchSummaries.map(summary => (
                        <tr
                          key={summary.key}
                          className={summary.hasError
                            ? 'border-t border-destructive/30 bg-destructive/10 text-destructive'
                            : 'border-t'}
                        >
                          <td className="px-2 py-2 align-top">{formatNumberRanges(summary.lineNumbers)}</td>
                          <td className="break-all px-2 py-2 align-top font-semibold">{summary.batchNumber}</td>
                          <td className="break-words px-2 py-2 align-top">{summary.itemCode}</td>
                          <td className="break-words px-2 py-2 align-top">{summary.warehouseCode}</td>
                          <td className="px-2 py-2 text-right align-top tabular-nums">{formatQuantity(summary.requiredQty)}</td>
                          <td className="px-2 py-2 text-right align-top tabular-nums">
                            {summary.isLoading ? 'Checking...' : formatQuantity(summary.onHandQty)}
                          </td>
                          <td className="px-2 py-2 text-right align-top font-medium tabular-nums">
                            {summary.isLoading
                              ? '-'
                              : formatQuantity(summary.remainingQty <= QUANTITY_TOLERANCE ? 0 : summary.remainingQty)}
                          </td>
                          <td className="break-words px-2 py-2 align-top font-medium">
                            {summary.isLoading
                              ? 'Checking'
                              : summary.balanceError || (
                                summary.hasStockError
                                  ? `Short ${formatQuantity(summary.requiredQty - summary.onHandQty)}`
                                  : summary.hasAllocationError
                                    ? 'Not balanced'
                                    : 'OK'
                              )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CollapsibleContent>
            </Collapsible>
          )}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={saving}>
                Cancel
              </Button>
            </DialogClose>
            <Button
              type="button"
              disabled={!canSave || (triggeredBy === 'BR-DR' && (postBatchSummaryLoading || postBatchErrorCount > 0))}
              onClick={async () => {
                await handleSave('Posted')
                setPostConfirmOpen(false)
              }}
            >
              {/*  */}
              <Save className="size-4" />
              {saving ? 'Posting...' : 'Confirm Post'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Shell>
  )
}
