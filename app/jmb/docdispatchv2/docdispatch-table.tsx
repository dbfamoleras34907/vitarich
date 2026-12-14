"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { useRouter } from "next/navigation";

import Breadcrumb from "@/lib/Breadcrumb";

import { Button } from "@/components/ui/button";
import { DraftCancelMenuItem } from "@/components/DraftCancelMenuItem";
import { useDraftCancellation } from "@/hooks/useCancelDraft";

import {
  ClipboardCopy,
  Copy,
  FileSearch,
  MoreHorizontal,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
} from "lucide-react";

import {
  listDispatchDocs,
  softDeleteDispatchDoc,
  type DispatchDocListRow,
} from "./newv2/api";

import { refreshSessionx } from "@/app/admin/user/RefreshSession";

import DynamicTable from "@/components/ui/DataTableV2";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import {
  ColumnConfig,
  RowDataKey,
} from "@/lib/Defaults/DefaultTypes";

import { RowAction } from "@/lib/types";

import {
  copyRow,
  copyTable,
} from "@/lib/tableActions";

import { usePermission } from "@/hooks/usePermission";
import { attachProcessListAttributions } from "@/lib/data/repositories/processListAttribution";
import { getErrorMessage } from "@/lib/errorMessage";

import { useGlobalContext } from "@/lib/context/GlobalContext";
import { buildDefaultFarmInitialFilters, FARM_FILTER_KEY } from "@/lib/farmFilter";
import HatcheryListParameters, { isWithinHatcheryDateRange, useHatcheryListParameters } from "@/components/hatchery/HatcheryListParameters";

export default function DocdispatchTable() {
  const router = useRouter();

  const [items, setItems] = useState<
    RowDataKey[]
  >([]);

  const [loading, setLoading] =
    useState(false);
  const [loadError, setLoadError] = useState("");

  const { setValue } = useGlobalContext();
  const parameters = useHatcheryListParameters();
  const defaultFarmFilters = useMemo(
    () => buildDefaultFarmInitialFilters(parameters.farmId),
    [parameters.farmId],
  );

  const canView = usePermission(
    "/jmb/docdispatchv2/view",
  );

  const canInsert = usePermission(
    "/jmb/docdispatchv2/insert",
  );

  const canEdit = usePermission(
    "/jmb/docdispatchv2/edit",
  );

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");

    try {
      const rows = await listDispatchDocs({
        dateFrom: parameters.dateFrom,
        dateTo: parameters.dateTo,
      });

      const mapped =
        Array.isArray(rows)
          ? rows.filter(item => isWithinHatcheryDateRange(item.doc_date, parameters.dateFrom, parameters.dateTo)).map(
            (
              item: DispatchDocListRow,
              index: number,
            ) => ({
              id: item.id ?? 0,

              "#": index + 1,

              doc_date: item.doc_date || "-",

              dr_no: item.dr_no || "-",
              created_by: item.created_by ?? null,
              farm_ids: item.hatchery_farm_ids,

              farm_name: item.farm_name || "-",
              [FARM_FILTER_KEY]: String(item.hatchery_farm_id ?? ""),

              hauler_name:
                item.hauler_name || "-",

              hauler_plate_no:
                item.hauler_plate_no || "-",

              truck_seal_no:
                item.truck_seal_no || "-",

              chick_van_temp_c:
                item.chick_van_temp_c == null
                  ? "-"
                  : `${item.chick_van_temp_c} °C`,

              number_of_fans:
                item.number_of_fans || "-",

              remarks: item.remarks || "-",
              status: item.status || "Draft",
            }),
          )
          : [];
      try {
        setItems(await attachProcessListAttributions(mapped));
      } catch (attributionError) {
        // Attribution is supplementary. Do not hide dispatch documents when
        // a user's RLS policy does not permit one of its lookup tables.
        console.warn("DOC Dispatch attribution is unavailable.", getErrorMessage(attributionError, "Unknown attribution error."));
        setItems(mapped);
      }
    } catch (e) {
      console.warn("DOC Dispatch list could not be loaded.", getErrorMessage(e, "Unknown list error."));
      setLoadError(getErrorMessage(e, "Unable to load DOC Dispatch records. Refresh and try again."));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [parameters.dateFrom, parameters.dateTo]);
  const draftAction = useDraftCancellation(softDeleteDispatchDoc, load, canEdit);

  useEffect(() => {
    refreshSessionx(router);
  }, [router]);

  useEffect(() => {
    router.prefetch(
      "/jmb/docdispatchv2/newv2",
    );

    load();
  }, [load, router]);

  useEffect(() => {
    setValue("loading_g", loading);
  }, [loading, setValue]);

  const tableColumns: ColumnConfig[] =
    useMemo(
      () => [
        {
          key: "#",
          label: "#",
          type: "text",
          disabled: true,
        },

        {
          key: "action",
          label: "Action",
          type: "button",
          disabled: false,
        },

        {
          key: "doc_date",
          label: "Date",
          type: "text",
          disabled: true,
        },

        {
          key: "dr_no",
          label: "Delivery Receipt No.",
          type: "text",
          disabled: true,
        },

        {
          key: "farm_name",
          label: "Destination Farm",
          type: "text",
          disabled: true,
        },

        {
          key: "status",
          label: "Status",
          type: "text",
          disabled: true,
        },

        {
          key: "hauler_name",
          label: "Hauler Name",
          type: "text",
          disabled: true,
        },

        {
          key: "hauler_plate_no",
          label: "Plate Number",
          type: "text",
          disabled: true,
        },

        {
          key: "truck_seal_no",
          label: "Truck Seal Number",
          type: "text",
          disabled: true,
        },

        {
          key: "chick_van_temp_c",
          label: "Chick Van Temp",
          type: "text",
          disabled: true,
        },

        {
          key: "number_of_fans",
          label: "Number of Fans",
          type: "text",
          disabled: true,
        },

        {
          key: "remarks",
          label: "Remarks",
          type: "text",
          disabled: true,
        },
        { key: "createdByName", label: "Created by", type: "text", disabled: true },
        { key: "assignedTaLabel", label: "Assigned TA", type: "text", disabled: true },
      ],
      [],
    );

  const getRowActions = (
    row: RowDataKey,
  ): RowAction[] => {
    return [
      {
        label: "View",

        icon: (
          <FileSearch className="w-4 h-4" />
        ),

        disabled: canView,

        onClick: () => {
          router.push(
            `/jmb/docdispatchv2/view/${row.id}`,
          );
        },
      },

      {
        label: "Edit",

        disabled: canEdit,

        icon: <Pencil className="w-4 h-4" />,

        onClick: () => {
          router.push(
            `/jmb/docdispatchv2/newv2?id=${row.id}`,
          );
        },
      },

      {
        label: "Print",

        icon: <Printer className="w-4 h-4" />,

        onClick: () => {
          window.open(
            `/jmb/docdispatchv2/${row.id}/print`,
            "_blank",
          );
        },
      },

      {
        label: "Copy Row",

        icon: <Copy className="w-4 h-4" />,

        onClick: () => {
          copyRow(row);
        },
      },

      {
        label: "Copy Table",

        icon: (
          <ClipboardCopy className="w-4 h-4" />
        ),

        onClick: () => {
          copyTable(items);
        },
      },
    ];
  };

  return (
    <div className="rounded-md p-4">
      <Breadcrumb
        SecondPreviewPageName="Hatchery"
        CurrentPageName="DOC Dispatch"
      />

      <div className="flex items-center justify-between mb-4 gap-3">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={load}
            disabled={loading}
            className="flex items-center gap-2"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading
                  ? "animate-spin"
                  : ""
                }`}
            />

            {loading
              ? "Refreshing..."
              : "Refresh"}
          </Button>
        </div>

        <Button
          type="button"
          className="flex items-center gap-2"
          disabled={canInsert}
          onClick={() =>
            router.push(
              "/jmb/docdispatchv2/newv2",
            )
          }
        >
          <Plus className="h-4 w-4" />

          New Dispatch Doc
        </Button>
      </div>

      <div className="mx-4"><HatcheryListParameters {...parameters} /></div>

      {loadError && <div role="alert" className="mt-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{loadError}</div>}

      <div className="mt-4">
        <DynamicTable
          key={JSON.stringify(defaultFarmFilters)}
          loading={loading}
          initialFilters={defaultFarmFilters}
          columns={tableColumns.map((col) => ({
            key: col.key,

            label: col.label,

            align:
              col.key === "action"
                ? "right"
                : "left",

            render: (row: RowDataKey) => {
              const key = col.key;

              if (key === "action") {
                const actions =
                  getRowActions(row);

                return (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="xs">
                        <MoreHorizontal className="w-4 h-4" />
                      </Button>
                    </DropdownMenuTrigger>

                    <DropdownMenuContent align="end">
                      {actions.map(
                        (action, index) => (
                          <DropdownMenuItem
                            key={index}
                            disabled={
                              action.disabled
                            }
                            onClick={() =>
                              action.onClick(row)
                            }
                            className="cursor-pointer flex items-center gap-2"
                          >
                            {action.icon}

                            {action.label}
                          </DropdownMenuItem>
                        ),
                      )}
                      <DraftCancelMenuItem id={Number(row.id) || null} documentNo={String(row.dr_no)}
                        status={String(row.status)} action={draftAction} />
                    </DropdownMenuContent>
                  </DropdownMenu>
                );
              }

              const value = row[key];

              if (
                value === null ||
                value === undefined ||
                value === ""
              ) {
                return "-";
              }

              return String(value);
            },
          }))}
          data={items}
        />
      </div>
    </div>
  );
}
