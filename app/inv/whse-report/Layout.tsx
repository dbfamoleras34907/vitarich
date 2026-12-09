'use client'

import Breadcrumb from '@/lib/Breadcrumb'
import InventoryReportParameters from '@/components/reports/InventoryReportParameters'
import DynamicTable from '@/components/ui/DataTableV2'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useGlobalContext } from '@/lib/context/GlobalContext'
import { useSyncDefaultFarm } from '@/lib/farms/useDefaultFarmSelection'
import { FileSpreadsheet, Printer } from 'lucide-react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  getWarehouseMovementReport,
  getWarehouseReportFarms,
  getWarehouseReportWarehouses,
  type WarehouseBatchSummary,
  type WarehouseMovementReport,
  type WarehouseReportFarm,
  type WarehouseReportRow,
  type WarehouseReportWarehouse,
} from './api'
import { exportWarehouseBatchSummaryExcel, exportWarehouseReportExcel } from './excelExport'
import { printWarehouseBatchSummary, printWarehouseReport } from './pdfExport'
import { isDateInput, toLocalDateInput } from '@/lib/reports/warehouseReportLink'

const formatQuantity = (value: number) =>
  Number(value || 0).toLocaleString('en-PH', { maximumFractionDigits: 6 })

const warehouseColumn = {
  key: 'warehouseCode',
  label: 'Warehouse',
  sortable: true,
  render: (row: Pick<WarehouseReportRow, 'warehouseCode' | 'warehouseName'>) => (
    <div>
      <div className="font-medium">{row.warehouseCode}</div>
      <div className="text-xs text-muted-foreground">{row.warehouseName || '-'}</div>
    </div>
  ),
}

const itemColumn = {
  key: 'itemCode',
  label: 'Item',
  sortable: true,
  render: (row: Pick<WarehouseReportRow, 'itemCode' | 'itemName'>) => (
    <div>
      <div className="font-medium">{row.itemCode}</div>
      <div className="text-xs text-muted-foreground">{row.itemName || '-'}</div>
    </div>
  ),
}

const batchColumn = { key: 'batchNumber', label: 'Batch', sortable: true }

const quantityColumns = ([
  ['beginningBalance', 'Beginning Balance'],
  ['inQty', 'IN Qty'],
  ['outQty', 'OUT Qty'],
] as const).map(([key, label]) => ({
  key,
  label,
  align: 'right' as const,
  render: (row: Pick<WarehouseReportRow, 'beginningBalance' | 'inQty' | 'outQty'>) =>
    key !== 'beginningBalance' && !row[key] ? '-' : formatQuantity(row[key]),
}))

const batchSummaryColumns = [
  warehouseColumn,
  itemColumn,
  batchColumn,
  ...quantityColumns,
  {
    key: 'endingBalance',
    label: 'Ending Balance',
    sortable: true,
    align: 'right' as const,
    render: (row: WarehouseBatchSummary) => <span className="font-semibold">{formatQuantity(row.endingBalance)}</span>,
  },
]

const emptyReport: WarehouseMovementReport = { rows: [], batchSummaries: [] }

export default function Layout() {
  const searchParams = useSearchParams()
  const { getValue } = useGlobalContext()
  const today = useMemo(() => new Date(), [])
  const monthStart = useMemo(() => new Date(today.getFullYear(), today.getMonth(), 1), [today])
  const requestedFarmId = searchParams.get('farmId')?.trim() ?? ''
  const requestedWarehouseCode = searchParams.get('warehouse')?.trim() ?? ''
  const requestedFrom = searchParams.get('from')?.trim() ?? ''
  const requestedTo = searchParams.get('to')?.trim() ?? ''
  const autoGenerateFromBatchTrail = searchParams.get('source') === 'batchTrail'
  const autoGenerateHandledRef = useRef(false)
  const reportRevision = useRef(0)
  const [farms, setFarms] = useState<WarehouseReportFarm[]>([])
  const [selectedFarmCode, setSelectedFarmCode] = useState('')
  const [warehouses, setWarehouses] = useState<WarehouseReportWarehouse[]>([])
  const [selectedCodes, setSelectedCodes] = useState<string[]>([])
  const [from, setFrom] = useState(() => isDateInput(requestedFrom) ? requestedFrom : toLocalDateInput(monthStart))
  const [to, setTo] = useState(() => isDateInput(requestedTo) ? requestedTo : toLocalDateInput(today))
  const [separateByBatch, setSeparateByBatch] = useState(true)
  const [report, setReport] = useState(emptyReport)
  const [view, setView] = useState('details')
  const { rows, batchSummaries } = report
  const showSummary = view === 'summary'
  const hasExportRows = showSummary ? batchSummaries.length > 0 : rows.length > 0
  const [loadingFarms, setLoadingFarms] = useState(true)
  const [loadingWarehouses, setLoadingWarehouses] = useState(false)
  const [loading, setLoading] = useState(false)

  const clearReport = useCallback(() => {
    reportRevision.current += 1
    setReport(emptyReport)
  }, [])

  useEffect(() => {
    getWarehouseReportFarms()
      .then(data => {
        setFarms(data)
        const defaultFarmId = getValue('DefaultFarmId')
        const defaultFarm = data.find(farm => String(farm.id) === String(defaultFarmId))
        setSelectedFarmCode(current => current || defaultFarm?.code || '')
      })
      .catch(error => {
        console.error(error)
        toast.error('Unable to load farms')
      })
      .finally(() => setLoadingFarms(false))
  }, [getValue, requestedFarmId])

  const selectedFarm = useMemo(
    () => farms.find(farm => farm.code === selectedFarmCode),
    [farms, selectedFarmCode],
  )
  useSyncDefaultFarm(selectedFarm?.id)

  useEffect(() => {
    let active = true

    setWarehouses([])
    setSelectedCodes([])
    clearReport()

    if (!selectedFarm) return () => { active = false }

    setLoadingWarehouses(true)
    getWarehouseReportWarehouses(selectedFarm.id)
      .then(data => {
        if (!active) return

        setWarehouses(data)
        if (String(selectedFarm.id) === requestedFarmId && requestedWarehouseCode) {
          const requestedWarehouse = data.find(warehouse =>
            warehouse.code.toUpperCase() === requestedWarehouseCode.toUpperCase())
          setSelectedCodes(requestedWarehouse ? [requestedWarehouse.code] : [])
        }
      })
      .catch(error => {
        console.error(error)
        if (active) toast.error('Unable to load warehouses')
      })
      .finally(() => {
        if (active) setLoadingWarehouses(false)
      })

    return () => { active = false }
  }, [clearReport, requestedFarmId, requestedWarehouseCode, selectedFarm])

  const generate = useCallback(async () => {
    if (!selectedFarm) {
      toast.warning('Select a farm')
      return
    }
    if (selectedCodes.length === 0) {
      toast.warning('Select at least one warehouse or building')
      return
    }
    if (!from || !to) {
      toast.warning('From Date and To Date are required')
      return
    }
    if (from > to) {
      toast.warning('From Date cannot be after To Date')
      return
    }

    const revision = reportRevision.current
    setLoading(true)
    try {
      const result = await getWarehouseMovementReport({
        farmId: selectedFarm.id,
        warehouseCodes: selectedCodes,
        from,
        to,
        separateByBatch,
      })
      if (revision === reportRevision.current) setReport(result)
    } catch (error) {
      console.error(error)
      if (revision === reportRevision.current) {
        toast.error(error instanceof Error ? error.message : 'Unable to generate warehouse report')
      }
    } finally {
      setLoading(false)
    }
  }, [from, selectedCodes, selectedFarm, separateByBatch, to])

  useEffect(() => {
    if (!autoGenerateFromBatchTrail || autoGenerateHandledRef.current) return
    if (loadingFarms || loadingWarehouses || !selectedFarm || selectedCodes.length === 0) return
    if (String(selectedFarm.id) !== requestedFarmId) return
    if (!selectedCodes.some(code => code.toUpperCase() === requestedWarehouseCode.toUpperCase())) return

    autoGenerateHandledRef.current = true
    void generate()
  }, [
    autoGenerateFromBatchTrail,
    generate,
    loadingFarms,
    loadingWarehouses,
    requestedFarmId,
    requestedWarehouseCode,
    selectedCodes,
    selectedFarm,
  ])

  const columns = useMemo(() => [
    {
      key: 'createdAt',
      label: 'Date/Time',
      sortable: true,
      render: (row: WarehouseReportRow) => new Date(row.createdAt).toLocaleString('en-PH'),
    },
    warehouseColumn,
    { key: 'sourceDocType', label: 'Document Type', sortable: true },
    {
      key: 'documentNo',
      label: 'Document No.',
      render: (row: WarehouseReportRow) => row.documentUrl
        ? (
          <Button asChild size="xs" variant="outline">
            <Link
              href={row.documentUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {row.documentNo}
            </Link>
          </Button>
        )
        : row.documentNo,
    },
    { key: 'reference', label: 'Reference' },
    itemColumn,
    ...(separateByBatch ? [batchColumn] : []),
    { key: 'transferType', label: 'Transfer Type', sortable: true },
    ...quantityColumns,
    {
      key: 'runningBalance',
      label: 'Running Total',
      align: 'right' as const,
      render: (row: WarehouseReportRow) => <span className="font-semibold">{formatQuantity(row.runningBalance)}</span>,
    },
  ], [separateByBatch])

  return (
    <div className="@container min-w-0 space-y-3 p-3 md:p-4">
      <Breadcrumb CurrentPageName="Warehouse Report" />
      <Separator />

      <InventoryReportParameters
        className="@[32rem]:grid-cols-2 @[48rem]:grid-cols-3 @[64rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(140px,.8fr)_minmax(140px,.8fr)_auto_auto]"
        farms={farms}
        selectedFarmCode={selectedFarmCode}
        onFarmChange={value => {
          clearReport()
          setSelectedFarmCode(value)
        }}
        loadingFarms={loadingFarms}
        selectedFarm={selectedFarm}
        warehouses={warehouses}
        selectedCodes={selectedCodes}
        onSelectedCodesChange={value => {
          clearReport()
          setSelectedCodes(value)
        }}
        loadingWarehouses={loadingWarehouses}
        from={from}
        onFromChange={value => {
          clearReport()
          setFrom(value)
        }}
        to={to}
        onToChange={value => {
          clearReport()
          setTo(value)
        }}
        loading={loading}
        onGenerate={() => void generate()}
      >
        <label className="flex h-9 items-center gap-2 whitespace-nowrap rounded-md border px-3">
          <Checkbox checked={separateByBatch} onCheckedChange={checked => {
            clearReport()
            setSeparateByBatch(checked === true)
          }} />
          <span className="text-sm font-medium">Detail by batch</span>
        </label>
      </InventoryReportParameters>

      <Separator />

      <Tabs value={view} onValueChange={setView}>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="font-semibold">Warehouse movements</div>
            <div className="text-sm text-muted-foreground">
              {showSummary
                ? `${batchSummaries.length.toLocaleString()} batch rows`
                : `${rows.length.toLocaleString()} posted movement${rows.length === 1 ? '' : 's'}, ordered by posting ID`}
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" disabled={loading || !hasExportRows} onClick={() => {
              if (showSummary) exportWarehouseBatchSummaryExcel(batchSummaries)
              else exportWarehouseReportExcel(rows, separateByBatch)
            }}>
              <FileSpreadsheet className="mr-2 h-4 w-4" /> Excel
            </Button>
            <Button
              variant="outline"
              disabled={loading || !hasExportRows}
              onClick={() => {
                try {
                  if (showSummary) printWarehouseBatchSummary(batchSummaries, { from, to })
                  else printWarehouseReport(rows, { from, to, includeBatch: separateByBatch })
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : 'Unable to print report')
                }
              }}
            >
              <Printer className="mr-2 h-4 w-4" /> PDF / Print
            </Button>
          </div>
        </div>

        <TabsList className="max-sm:h-11">
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="summary">Batch Summary</TabsTrigger>
        </TabsList>
        <TabsContent value="details">
          <DynamicTable
            loading={loading}
            columns={columns}
            data={rows}
            pageSizeOptions={[25, 50, 100, 'Full']}
            rowKey="id"
            emptyMessage="Select warehouses and generate the report."
            searchPlaceholder="Search warehouse movements..."
          />
        </TabsContent>
        <TabsContent value="summary">
          <DynamicTable
            loading={loading}
            columns={batchSummaryColumns}
            data={batchSummaries}
            pageSizeOptions={[25, 50, 100, 'Full']}
            rowKey="id"
            emptyMessage={report === emptyReport ? 'Select warehouses and generate the report.' : 'No batch balances or movements for this period.'}
            searchPlaceholder="Search batch summaries..."
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}
