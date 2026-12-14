'use client'

import { Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import SearchableCombobox from '@/components/SearchableCombobox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { FarmBuildingListRow } from '@/app/brd/fc/api'
import { flockCardBreedComboOptions } from '@/app/brd/fc/[buildingId]/add-flock/api'
import { Modal } from '@/lib/Moda'
import { resolveCycleDisplayNumber } from '@/lib/broiler/cycleMask'

const expectedCycleEndDate = (startDate: string) => {
  const [year, month, day] = startDate.split('-').map(Number)
  if (!year || !month || !day) return ''
  const date = new Date(year, month - 1, day)
  date.setDate(date.getDate() + 45)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export type CycleInformationForm = {
  breed: string
  cycleNumber: string
  farmCycleId: string
  farmCycleStartDate?: string | null
}

type CycleInformationModalProps = {
  open: boolean
  building: FarmBuildingListRow | null
  form: CycleInformationForm
  startDate: string
  dateError: string | null
  age: number
  saving: boolean
  cycleNumberEditable: boolean
  doNotFormatCycleNumber: boolean
  onOpenChange: (open: boolean) => void
  onFormChange: (changes: Partial<CycleInformationForm>) => void
  onCancel: () => void
  onCreate: () => void
}

export default function CycleInformationModal({
  open,
  building,
  form,
  startDate,
  dateError,
  age,
  saving,
  cycleNumberEditable,
  doNotFormatCycleNumber,
  onOpenChange,
  onFormChange,
  onCancel,
  onCreate,
}: CycleInformationModalProps) {
  const cycleFormatDate = cycleNumberEditable
    ? startDate
    : form.farmCycleStartDate && form.farmCycleStartDate < startDate
      ? form.farmCycleStartDate
      : startDate
  const cycleNumber = resolveCycleDisplayNumber(
    form.cycleNumber,
    cycleFormatDate,
    doNotFormatCycleNumber,
  )

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Create Farm Cycle"
      description={
        building
          ? cycleNumberEditable
            ? `${building.code} - ${building.name} is excluded from the farm Cycle Master. Enter its Cycle Count.`
            : `${building.code} - ${building.name} does not have an active cycle. Its Cycle Count is assigned automatically from the farm Cycle Master.`
          : 'Complete the cycle information for the selected building.'
      }
      className="max-w-2xl"
      overlayZIndex={300}
    >
      <div className="px-4 pb-4">
        <Tabs defaultValue="cycle">
          <TabsList>
            <TabsTrigger value="cycle">Cycle Information</TabsTrigger>
          </TabsList>
          <TabsContent value="cycle" className="mt-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Building</Label>
                <Input
                  value={building ? `${building.code} - ${building.name}` : ''}
                  readOnly
                  className="bg-stone-50"
                />
              </div>
              <div className="space-y-2">
                <Label required>Cycle Count</Label>
                <Input
                  type="text"
                  value={form.cycleNumber}
                  readOnly={!cycleNumberEditable}
                  className={!cycleNumberEditable ? 'bg-stone-50' : undefined}
                  onChange={event => onFormChange({ cycleNumber: event.target.value })}
                  placeholder={cycleNumberEditable ? 'Enter Cycle Count' : 'Assigned automatically'}
                  required
                />
                {!form.cycleNumber.trim() && <p role="alert" className="text-xs text-destructive">Cycle Count is required.</p>}
              </div>
              <div className="space-y-2">
                <Label required>Cycle #</Label>
                <Input
                  value={cycleNumber}
                  readOnly
                  className="bg-stone-50"
                />
                {cycleNumberEditable && !doNotFormatCycleNumber ? <p className="text-xs text-muted-foreground">Formatted using the Cycle Start date.</p> : null}
                {!cycleNumber && <p role="alert" className="text-xs text-destructive">Cycle # is required.</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="doc-cycle-start" required>Cycle Start</Label>
                <Input
                  id="doc-cycle-start"
                  type="date"
                  value={startDate}
                  readOnly
                  className="bg-muted"
                  aria-describedby={dateError ? 'doc-cycle-date-error' : 'doc-cycle-start-help'}
                />
                <p id="doc-cycle-start-help" className="text-xs text-muted-foreground">Uses the DOC Production Date.</p>
              </div>
              <div className="space-y-2">
                <Label>Expected Clean up date</Label>
                <Input
                  type="date"
                  value={expectedCycleEndDate(startDate)}
                  readOnly
                  className="bg-stone-50"
                />
              </div>
              <div className="space-y-2">
                <Label>Age</Label>
                <Input value={age} readOnly className="bg-stone-50 text-right" />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label required>Breed</Label>
                <SearchableCombobox
                  items={flockCardBreedComboOptions}
                  value={form.breed}
                  onValueChange={breed => onFormChange({ breed })}
                  placeholder="Select breed"
                  showCode={false}
                  className="w-full"
                  contentPositionerZIndex={310}
                />
              </div>
            </div>
          </TabsContent>
        </Tabs>

        {dateError && (
          <p id="doc-cycle-date-error" role="alert" className="mt-4 text-sm font-medium text-destructive">
            {dateError}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" disabled={saving || Boolean(dateError) || !cycleNumber || !startDate || !form.breed.trim()} onClick={onCreate}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            {saving ? 'Creating...' : 'Create Cycle'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
