// Run: node scripts/tests/doc-placement-window.cjs
// Verifies that the seven-day DOC placement anchor ignores reversed documents.
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const root = path.resolve(__dirname, '../..')

function loadApi(rows) {
  const filters = []
  const query = {
    select(columns) {
      assert.match(columns, /goods_receipt!inner\(status\)/)
      return query
    },
    in(field, values) {
      filters.push([field, actual => values.some(value => String(value) === String(actual))])
      return query
    },
    eq(field, value) {
      return query.in(field, [value])
    },
    gt(field, value) {
      filters.push([field, actual => actual > value])
      return query
    },
    lte(field, value) {
      filters.push([field, actual => actual <= value])
      return query
    },
    not() {
      return query
    },
    order(field, { ascending }) {
      assert.equal(field, 'receive_date')
      assert.equal(ascending, true)
      return query
    },
    then(resolve, reject) {
      const filtered = rows
        .filter(row => filters.every(([field, matches]) =>
          matches(field.split('.').reduce((value, key) => value?.[key], row))))
        .sort((left, right) => left.receive_date.localeCompare(right.receive_date))
      return Promise.resolve({ data: filtered, error: null }).then(resolve, reject)
    },
  }
  const db = {
    from(table) {
      assert.equal(table, 'goods_receipt_doc')
      return query
    },
  }
  const source = fs.readFileSync(path.join(root, 'lib/data/queries/broilerDocPlacementDates.ts'), 'utf8')
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText
  const mod = { exports: {} }
  const localRequire = specifier => {
    if (specifier === '@/lib/Supabase/supabaseClient') return { db }
    return require(specifier)
  }
  new Function('require', 'module', 'exports', code)(localRequire, mod, mod.exports)
  return mod.exports
}

function loadPlacementWindow() {
  const source = fs.readFileSync(path.join(root, 'lib/functions/docPlacementWindow.ts'), 'utf8')
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', code)(require, mod, mod.exports)
  return mod.exports
}

async function run() {
  const rows = [
    { flock_card_id: 10, receive_date: '2026-08-01', void: '1', goods_receipt: { status: 'Reversed' } },
    { flock_card_id: 10, receive_date: '2026-08-03', void: '1', goods_receipt: { status: 'Posted' } },
    { flock_card_id: 10, receive_date: '2026-08-04', void: '1', goods_receipt: { status: 'Draft' } },
    { flock_card_id: 20, receive_date: '2026-08-02', void: '1', goods_receipt: { status: 'Reversed' } },
    { flock_card_id: 30, receive_date: '2026-08-05', void: '0', goods_receipt: { status: 'Posted' } },
  ]
  const { getFirstDocPlacementDates } = loadApi(rows)
  assert.deepEqual(await getFirstDocPlacementDates([10, 20, 30]), { 10: '2026-08-03' })
  assert.deepEqual(await getFirstDocPlacementDates([20]), {})
  assert.deepEqual(await getFirstDocPlacementDates([]), {})

  const placement = {
    flock_card_id: 10, building_warehouse_id: 50, actual_received: 1, void: '1',
    goods_receipt: { status: 'Posted', farm_id: 7 },
  }
  const postedApi = loadApi([
    { ...placement, receive_date: '2026-11-18', goods_receipt: { status: 'Draft', farm_id: 7 } },
    { ...placement, receive_date: '2026-11-19', goods_receipt: { status: 'Posted', farm_id: 8 } },
    { ...placement, receive_date: '2026-11-20', building_warehouse_id: 51 },
    { ...placement, receive_date: '2026-11-21', actual_received: 0 },
    { ...placement, receive_date: '2026-11-22', void: '0' },
    { ...placement, receive_date: '2026-11-24' },
    { ...placement, receive_date: '2026-11-26' },
    { ...placement, flock_card_id: 20, receive_date: '2026-12-24' },
  ])
  assert.deepEqual(await postedApi.getFirstDocPlacementDates([10, 20], {
    farmId: 7,
    buildingWarehouseByCardId: new Map([[10, 50], [20, 50]]),
    throughDate: '2026-12-14',
  }), { 10: '2026-11-24' })

  const { isOutsideDocPlacementWindow } = loadPlacementWindow()
  assert.equal(isOutsideDocPlacementWindow(6), false)
  assert.equal(isOutsideDocPlacementWindow(7), true)
  assert.equal(isOutsideDocPlacementWindow(-1), true)
  assert.equal(isOutsideDocPlacementWindow(7, true), false)
  assert.equal(isOutsideDocPlacementWindow(-1, true), false)
  console.log('DOC placement window tests passed')
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
