'use client'

import { db } from '@/lib/Supabase/supabaseClient'

export type GoodsReceiptStatus = 'Draft' | 'Posted' | 'Cancelled' | 'Reversed'
type GoodsReceiptDbStatus = GoodsReceiptStatus | 'Received'

export type GoodsReceiptLine = {
  drReference: string
  receiveDate: string
  id: number | string
  itemId: number | null
  itemCode: string
  description: string
  batchRuleId: number | null
  batchNumber: string
  supplierBatchNumber: string
  manufacturingDate: string
  expiryDate: string
  altQty: number
  altUom: string
  baseQty: number
  baseUom: string
  warehouseId: number | null
  warehouseCode: string
  warehouseName: string
  returnedQty: number
}

export type GoodsReceipt = {
  id: number | null
  grNo: string
  drReference: string
  vendor: string
  receiveDate: string
  fmsType: string
  farmId: number | null
  farmCode: string
  farmName: string
  defaultWarehouseId: number | null
  status: GoodsReceiptDbStatus
  lines: GoodsReceiptLine[]
  createdAt: string
}

type GoodsReceiptRow = {
  id: number
  gr_no: string
  dr_reference: string
  vendor: string
  receive_date: string
  fms_type: string | null
  farm_id: number | null
  farm_code: string | null
  farm_name: string | null
  default_warehouse_id: number | null
  status: GoodsReceiptStatus
  created_at: string
}

type GoodsReceiptItemRow = {
  dr_reference: string | null
  receive_date: string | null
  id: number
  goods_reciept_id: number
  item_id: number | null
  item_code: string
  description: string | null
  batch_rule_id: number | null
  batch_number: string | null
  supplier_batch_number: string | null
  manufacturing_date: string | null
  expiry_date: string | null
  alt_qty: number
  alt_uom: string
  base_qty: number
  base_uom: string
  warehouse_id: number | null
  warehouse_code: string | null
  warehouse_name: string | null
  returned_qty: number
  void: string
}

type ItemBatchRow = {
  id: number
  batch_number: string
}

type DbErrorLike = {
  code?: string
  details?: string | null
  message?: string | null
}

const isDuplicateGoodsReceiptNumberError = (error: DbErrorLike | null | undefined) => {
  if (error?.code !== '23505') return false

  const detailText = `${error.details ?? ''} ${error.message ?? ''}`.toLowerCase()
  return detailText.includes('goods_reciept_gr_no_key') || detailText.includes('gr_no')
}

const toReceiptLine = (row: GoodsReceiptItemRow): GoodsReceiptLine => ({
  id: row.id,
  drReference: row.dr_reference ?? '',
  receiveDate: row.receive_date ?? '',
  itemId: row.item_id,
  itemCode: row.item_code,
  description: row.description ?? '',
  batchRuleId: row.batch_rule_id ?? null,
  batchNumber: row.batch_number ?? '',
  supplierBatchNumber: row.supplier_batch_number ?? '',
  manufacturingDate: row.manufacturing_date ?? '',
  expiryDate: row.expiry_date ?? '',
  altQty: Number(row.alt_qty),
  altUom: row.alt_uom,
  baseQty: Number(row.base_qty),
  baseUom: row.base_uom,
  warehouseId: row.warehouse_id,
  warehouseCode: row.warehouse_code ?? '',
  warehouseName: row.warehouse_name ?? '',
  returnedQty: Number(row.returned_qty),
})

const normalizeReceiptStatus = (status: GoodsReceiptDbStatus): GoodsReceiptStatus =>
  status === 'Received' ? 'Posted' : status

const toReceipt = (
  row: GoodsReceiptRow,
  lines: GoodsReceiptItemRow[],
): GoodsReceipt => ({
  id: row.id,
  grNo: row.gr_no,
  drReference: row.dr_reference,
  vendor: row.vendor,
  receiveDate: row.receive_date,
  fmsType: row.fms_type ?? '',
  farmId: row.farm_id,
  farmCode: row.farm_code ?? '',
  farmName: row.farm_name ?? '',
  defaultWarehouseId: row.default_warehouse_id,
  status: normalizeReceiptStatus(row.status),
  lines: lines.map(toReceiptLine),
  createdAt: row.created_at,
})

async function getSessionUserId() {
  const { data, error } = await db.auth.getSession()
  if (error) throw error
  return data.session?.user.id ?? null
}

async function getOrCreateItemBatch({
  line,
  goodsReceiptId,
  userId,
  batchNumberByKey,
}: {
  line: GoodsReceiptLine
  goodsReceiptId: number
  userId: string | null
  batchNumberByKey: Map<string, string>
}) {
  const batchNumber = line.batchNumber.trim()
  if (!line.itemCode || !line.manufacturingDate || !batchNumber) {
    return { batchNumber, created: false }
  }

  const batchKey = `${line.itemCode.trim().toUpperCase()}|${line.manufacturingDate}|${line.expiryDate || 'NO_EXP'}`
  const existingLineBatchNumber = batchNumberByKey.get(batchKey)
  if (existingLineBatchNumber) {
    return { batchNumber: existingLineBatchNumber, created: false }
  }

  let existingBatchQuery = db
    .from('item_batches')
    .select('id, batch_number')
    .eq('item_code', line.itemCode)
    .eq('manufacturing_date', line.manufacturingDate)
    .eq('void', '1')

  existingBatchQuery = line.expiryDate
    ? existingBatchQuery.eq('expiry_date', line.expiryDate)
    : existingBatchQuery.is('expiry_date', null)

  const { data: existingBatch, error: existingBatchError } = await existingBatchQuery.maybeSingle()

  if (existingBatchError) throw existingBatchError
  if (existingBatch) {
    batchNumberByKey.set(batchKey, (existingBatch as ItemBatchRow).batch_number)
    return {
      batchNumber: (existingBatch as ItemBatchRow).batch_number,
      created: false,
    }
  }

  const payload = {
    item_id: line.itemId,
    item_code: line.itemCode,
    batch_number: batchNumber,
    supplier_batch_number: line.supplierBatchNumber.trim() || null,
    manufacturing_date: line.manufacturingDate,
    expiry_date: line.expiryDate || null,
    batch_rule_id: line.batchRuleId,
    source_gr_id: goodsReceiptId,
    status: 'Active',
    void: '1',
    created_by: userId,
    updated_by: userId,
  }

  const { data: insertedBatch, error: insertBatchError } = await db
    .from('item_batches')
    .insert(payload)
    .select('id, batch_number')
    .single()

  if (!insertBatchError) {
    batchNumberByKey.set(batchKey, (insertedBatch as ItemBatchRow).batch_number)
    return {
      batchNumber: (insertedBatch as ItemBatchRow).batch_number,
      created: true,
    }
  }

  if (insertBatchError.code !== '23505') throw insertBatchError

  let racedBatchQuery = db
    .from('item_batches')
    .select('id, batch_number')
    .eq('item_code', line.itemCode)
    .eq('manufacturing_date', line.manufacturingDate)
    .eq('void', '1')

  racedBatchQuery = line.expiryDate
    ? racedBatchQuery.eq('expiry_date', line.expiryDate)
    : racedBatchQuery.is('expiry_date', null)

  const { data: racedBatch, error: racedBatchError } = await racedBatchQuery.maybeSingle()

  if (racedBatchError) throw racedBatchError

  const resolvedBatchNumber = racedBatch ? (racedBatch as ItemBatchRow).batch_number : batchNumber
  batchNumberByKey.set(batchKey, resolvedBatchNumber)

  return {
    batchNumber: resolvedBatchNumber,
    created: false,
  }
}

export async function getGoodsReceiptById(id: number): Promise<GoodsReceipt | null> {
  const { data: receiptRow, error: receiptError } = await db
    .from('goods_receipt')
    .select('*')
    .eq('id', id)
    .maybeSingle()

  if (receiptError) throw receiptError
  if (!receiptRow) return null

  const { data: itemRows, error: itemError } = await db
    .from('goods_receipt_items')
    .select('*')
    .eq('goods_reciept_id', id)
    .eq('void', '1')
    .order('line_no', { ascending: true })

  if (itemError) throw itemError

  return toReceipt(
    receiptRow as GoodsReceiptRow,
    (itemRows ?? []) as GoodsReceiptItemRow[],
  )
}

export async function saveGoodsReceipt(receipt: GoodsReceipt) {
  const userId = await getSessionUserId()
  const previousStatus = receipt.id
    ? await db
        .from('goods_receipt')
        .select('status')
        .eq('id', receipt.id)
        .maybeSingle()
    : { data: null, error: null }

  if (previousStatus.error) throw previousStatus.error
  if (previousStatus.data?.status === 'Cancelled') {
    throw new Error('This draft has been cancelled. Refresh the document to continue.')
  }
  if (previousStatus.data?.status === 'Reversed') {
    throw new Error('This document has been voided. Refresh the document to continue.')
  }

  const wasPosted = previousStatus.data
    ? normalizeReceiptStatus(previousStatus.data.status as GoodsReceiptDbStatus) === 'Posted'
    : false
  const targetStatus = normalizeReceiptStatus(receipt.status)
  const shouldPostAfterLines = targetStatus === 'Posted' && !wasPosted
  const saveStatus = shouldPostAfterLines
    ? (previousStatus.data?.status as GoodsReceiptDbStatus | undefined) ?? 'Draft'
    : receipt.status

  const headerPayload = {
    gr_no: receipt.grNo,
    // Compatibility summary for existing header consumers; item rows own these values.
    dr_reference: receipt.lines[0]?.drReference.trim() ?? '',
    vendor: receipt.vendor,
    receive_date: receipt.lines.find(line => line.receiveDate)?.receiveDate || receipt.receiveDate,
    fms_type: receipt.fmsType || null,
    farm_id: receipt.farmId,
    farm_code: receipt.farmCode || null,
    farm_name: receipt.farmName || null,
    default_warehouse_id: receipt.defaultWarehouseId,
    status: saveStatus,
    ...(receipt.id ? { updated_by: userId } : { created_by: userId }),
  }

  const saveHeader = async (payload: typeof headerPayload) => receipt.id
    ? db
        .from('goods_receipt')
        .update(payload)
        .eq('id', receipt.id)
        .select('*')
        .single()
    : db
        .from('goods_receipt')
        .insert(payload)
        .select('*')
        .single()

  const saveHeaderWithStatusFallback = async (payload: typeof headerPayload) => {
    let result = await saveHeader(payload)

    if (result.error?.code === '23514' && receipt.status === 'Posted') {
      result = await saveHeader({
        ...payload,
        status: 'Received' as GoodsReceiptDbStatus,
      })
    }

    return result
  }

  let savedHeader = null
  let headerError = null

  if (receipt.id) {
    const result = await saveHeaderWithStatusFallback(headerPayload)
    savedHeader = result.data
    headerError = result.error
  } else {
    let payload = headerPayload

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const result = await saveHeaderWithStatusFallback(payload)
      savedHeader = result.data
      headerError = result.error

      if (!headerError) break
      if (!isDuplicateGoodsReceiptNumberError(headerError)) break
      if (attempt === 3) break

      payload = {
        ...payload,
        gr_no: await createGoodsReceiptNumber(),
      }
    }
  }

  if (isDuplicateGoodsReceiptNumberError(headerError)) {
    throw new Error('Unable to generate a unique GR number after 3 attempts. Please try again.')
  }

  if (headerError) throw headerError

  const header = savedHeader as GoodsReceiptRow

  const { data: existingItems, error: existingItemsError } = await db
    .from('goods_receipt_items')
    .select('id')
    .eq('goods_reciept_id', header.id)
    .eq('void', '1')

  if (existingItemsError) throw existingItemsError

  for (const item of existingItems ?? []) {
    const itemId = Number(item.id)
    const { error: shiftLineError } = await db
      .from('goods_receipt_items')
      .update({
        line_no: -itemId,
        updated_by: userId,
      })
      .eq('id', itemId)

    if (shiftLineError) throw shiftLineError
  }

  const retainedItemIds = new Set(
    receipt.lines
      .map(line => line.id)
      .filter((id): id is number => typeof id === 'number')
  )
  const removedItemIds = (existingItems ?? [])
    .map(item => Number(item.id))
    .filter(id => !retainedItemIds.has(id))

  if (removedItemIds.length > 0) {
    const { error: removedItemsError } = await db
      .from('goods_receipt_items')
      .update({
        void: '0',
        updated_by: userId,
      })
      .in('id', removedItemIds)

    if (removedItemsError) throw removedItemsError
  }

  const newlyCreatedBatchRuleIds: number[] = []
  const batchNumberByKey = new Map<string, string>()

  for (const [index, line] of receipt.lines.entries()) {
    const batchResult = await getOrCreateItemBatch({
      line,
      goodsReceiptId: header.id,
      userId,
      batchNumberByKey,
    })

    if (batchResult.created && typeof line.batchRuleId === 'number') {
      newlyCreatedBatchRuleIds.push(line.batchRuleId)
    }

    const itemPayload = {
      goods_reciept_id: header.id,
      line_no: index + 1,
      dr_reference: line.drReference.trim() || null,
      receive_date: line.receiveDate || null,
      item_id: line.itemId,
      item_code: line.itemCode,
      description: line.description || null,
      batch_rule_id: line.batchRuleId,
      batch_number: batchResult.batchNumber || null,
      supplier_batch_number: line.supplierBatchNumber.trim() || null,
      manufacturing_date: line.manufacturingDate || null,
      expiry_date: line.expiryDate || null,
      alt_qty: line.altQty,
      alt_uom: line.altUom,
      base_qty: line.baseQty,
      base_uom: line.baseUom,
      warehouse_id: line.warehouseId,
      warehouse_code: line.warehouseCode || null,
      warehouse_name: line.warehouseName || null,
      returned_qty: line.returnedQty,
      void: '1',
      updated_by: userId,
    }

    if (typeof line.id === 'number') {
      const { error: updateItemError } = await db
        .from('goods_receipt_items')
        .update(itemPayload)
        .eq('id', line.id)

      if (updateItemError) throw updateItemError
    } else {
      const { error: insertItemError } = await db
        .from('goods_receipt_items')
        .insert({
          ...itemPayload,
          created_by: userId,
        })

      if (insertItemError) throw insertItemError
    }
  }

  const staleLineVoid = db
    .from('goods_receipt_items')
    .update({
      void: '0',
      updated_by: userId,
    })
    .eq('goods_reciept_id', header.id)
    .eq('void', '1')

  const { error: deleteError } = receipt.lines.length > 0
    ? await staleLineVoid.gt('line_no', receipt.lines.length)
    : await staleLineVoid

  if (deleteError) throw deleteError

  if (newlyCreatedBatchRuleIds.length > 0) {
    const ruleIds = Array.from(new Set(newlyCreatedBatchRuleIds))

    if (ruleIds.length > 0) {
      const { data: rules, error: rulesError } = await db
        .from('batch_rules')
        .select('id, series_id, auto_generate')
        .in('id', ruleIds)
        .eq('auto_generate', true)

      if (rulesError) throw rulesError

      const seriesUsage = new Map<number, number>()
      for (const rule of rules ?? []) {
        const seriesId = Number(rule.series_id)
        if (!seriesId) continue

        const lineCount = newlyCreatedBatchRuleIds.filter(ruleId => ruleId === Number(rule.id)).length

        if (lineCount > 0) {
          seriesUsage.set(seriesId, (seriesUsage.get(seriesId) ?? 0) + lineCount)
        }
      }

      for (const [seriesId, incrementBy] of seriesUsage) {
        const { data: series, error: seriesError } = await db
          .from('batch_number_series')
          .select('next_number')
          .eq('id', seriesId)
          .maybeSingle()

        if (seriesError) throw seriesError
        if (!series) continue

        const { error: updateSeriesError } = await db
          .from('batch_number_series')
          .update({
            next_number: Number(series.next_number ?? 0) + incrementBy,
            updated_by: userId,
            updated_at: new Date().toISOString(),
          })
          .eq('id', seriesId)

        if (updateSeriesError) throw updateSeriesError
      }
    }
  }

  if (shouldPostAfterLines) {
    let { error: postError } = await db
      .from('goods_receipt')
      .update({
        status: 'Posted',
        updated_by: userId,
      })
      .eq('id', header.id)

    if (postError?.code === '23514') {
      const fallbackResult = await db
        .from('goods_receipt')
        .update({
          status: 'Received',
          updated_by: userId,
        })
        .eq('id', header.id)

      postError = fallbackResult.error
    }

    if (postError) throw postError
  }

  return getGoodsReceiptById(header.id)
}

export async function createGoodsReceiptNumber() {
  const year = new Date().getFullYear()
  const yearSuffix = String(year).slice(-2)

  const { data, error } = await db
    .from('goods_receipt')
    .select('gr_no')
    .ilike('gr_no', `GR-${yearSuffix}-%`)
    .order('gr_no', { ascending: false })
    .limit(1)

  if (error) throw error

  const latestNo = data?.[0]?.gr_no ?? ''
  const latestSequence = Number(latestNo.match(/(\d+)$/)?.[1] ?? 0)
  const sequence = Number.isFinite(latestSequence) ? latestSequence + 1 : 1

  return `GR-${yearSuffix}-${String(sequence).padStart(6, '0')}`
}
