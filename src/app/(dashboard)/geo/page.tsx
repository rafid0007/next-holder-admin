"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, MapPin, MapPinned, Pencil, Plus, Trash2 } from "lucide-react";
import { Card, CardBody } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SearchInput, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { DataTable, type Column } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { EmptyState, FilterBar, PageHeader } from "@/components/ui/misc";
import { ErrorState, InlineError, TableSkeleton } from "@/components/ui/states";
import { RequirePermission } from "@/components/layout/permission-gate";
import { ApiError } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import { deleteGeoNode, listAdminGeo } from "@/lib/api/admin";
import type { AdminGeoNode } from "@/lib/api/admin-types";
import { humanize, number } from "@/lib/utils";
import {
  AREA_LEVEL_LABELS,
  LEVELS,
  PICKER_PAGE_SIZE,
  areaTypeLabel,
  singular,
  type AreaLevel,
  type Level,
} from "./geo-meta";
import { LocationModal } from "./location-form";

const PAGE_SIZE = 50;
const NO_PARENT = "none";

const noResults = () => Promise.resolve(null);

export default function GeoPage() {
  return (
    <RequirePermission codes={["geo.manage"]}>
      <Geo />
    </RequirePermission>
  );
}

function useDebounced<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function Geo() {
  const [level, setLevel] = useState<Level>("divisions");
  const [search, setSearch] = useState("");
  const [divisionId, setDivisionId] = useState("");
  const [districtId, setDistrictId] = useState("");
  const [thanaId, setThanaId] = useState("");
  const [areaLevel, setAreaLevel] = useState<AreaLevel | "">("");
  const [parentId, setParentId] = useState("");

  const [editing, setEditing] = useState<AdminGeoNode | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<AdminGeoNode | null>(null);

  const term = useDebounced(search.trim());

  const showDivision = level !== "divisions";
  const showDistrict = level === "thanas" || level === "areas";
  const isArea = level === "areas";

  /** What the list is narrowed to, in the admin API's query names. */
  const filters = useMemo(
    () => ({
      search: term || undefined,
      // The areas endpoint has no division filter; there the division only narrows the pickers.
      divisionId: showDivision && !isArea ? divisionId || undefined : undefined,
      districtId: showDistrict ? districtId || undefined : undefined,
      thanaId: isArea ? thanaId || undefined : undefined,
      level: isArea ? areaLevel || undefined : undefined,
      parentId: isArea && thanaId ? parentId || undefined : undefined,
    }),
    [term, showDivision, showDistrict, isArea, divisionId, districtId, thanaId, areaLevel, parentId],
  );

  // The page number belongs to one level and filter set; changing either starts at page 1.
  const listKey = JSON.stringify([level, filters]);
  const [paging, setPaging] = useState({ key: listKey, page: 1 });
  const page = paging.key === listKey ? paging.page : 1;
  const goToPage = (next: number) => setPaging({ key: listKey, page: next });

  const feed = useApi(
    useCallback(
      () => listAdminGeo(level, { ...filters, page, page_size: PAGE_SIZE }),
      [level, filters, page],
    ),
  );

  // Filter pickers, each narrowed by the one before it.
  const divisions = useApi(
    useCallback(() => listAdminGeo("divisions", { page_size: PICKER_PAGE_SIZE }), []),
  );
  const districts = useApi(
    useCallback(
      () =>
        showDistrict && divisionId
          ? listAdminGeo("districts", { divisionId, page_size: PICKER_PAGE_SIZE })
          : noResults(),
      [showDistrict, divisionId],
    ),
  );
  const thanas = useApi(
    useCallback(
      () =>
        isArea && districtId
          ? listAdminGeo("thanas", { districtId, page_size: PICKER_PAGE_SIZE })
          : noResults(),
      [isArea, districtId],
    ),
  );
  const adminUnits = useApi(
    useCallback(
      () =>
        isArea && thanaId
          ? listAdminGeo("areas", { thanaId, level: "admin_unit", page_size: PICKER_PAGE_SIZE })
          : noResults(),
      [isArea, thanaId],
    ),
  );

  const rows = useMemo(() => feed.data?.results ?? [], [feed.data]);
  const count = feed.data?.count ?? 0;
  const totalPages = feed.data?.total_pages ?? 1;

  const refreshAll = () => {
    feed.refetch();
    divisions.refetch();
    districts.refetch();
    thanas.refetch();
    adminUnits.refetch();
  };

  const parentOf = (node: AdminGeoNode) => {
    if (isArea) return [node.parentName, node.thanaName].filter(Boolean).join(" · ") || "—";
    return node.districtName ?? node.divisionName ?? "—";
  };

  const columns: Column<AdminGeoNode>[] = [
    {
      key: "name",
      header: "Name",
      cell: (row) => (
        <span className="flex items-center gap-2.5">
          <span className="bg-surface-hover text-ink-subtle grid size-8 shrink-0 place-items-center rounded-lg">
            <MapPin className="size-4" />
          </span>
          <span className="min-w-0">
            <span className="text-ink block truncate text-[13px] font-medium">
              {row.name}
              {row.nameBn && <span className="text-ink-subtle ml-2 font-normal">{row.nameBn}</span>}
            </span>
            <span className="text-ink-subtle block truncate font-mono text-xs">/{row.slug}</span>
          </span>
        </span>
      ),
    },
    ...(level === "divisions"
      ? []
      : [
          {
            key: "parent",
            header: isArea ? "Union / ward · thana" : "Parent",
            hideOnMobile: true,
            cell: (row: AdminGeoNode) => (
              <span className="text-ink-muted text-[13px]">{parentOf(row)}</span>
            ),
          },
        ]),
    ...(isArea
      ? [
          {
            key: "type",
            header: "Type",
            hideOnMobile: true,
            cell: (row: AdminGeoNode) => (
              <Badge tone={row.level === "admin_unit" ? "brand" : "neutral"}>
                {areaTypeLabel(row.areaType)}
              </Badge>
            ),
          },
        ]
      : []),
    {
      key: "coords",
      header: "Coordinates",
      align: "right",
      hideOnMobile: true,
      cell: (row) => (
        <span className="text-ink-subtle font-mono text-xs">
          {row.latitude && row.longitude
            ? `${Number(row.latitude).toFixed(4)}, ${Number(row.longitude).toFixed(4)}`
            : "—"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (row) => (
        <span className="flex justify-end gap-1">
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Edit ${row.name}`}
            onClick={(event) => {
              event.stopPropagation();
              setEditing(row);
            }}
          >
            <Pencil className="size-3.5" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Delete ${row.name}`}
            onClick={(event) => {
              event.stopPropagation();
              setDeleting(row);
            }}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Locations"
        description="The Bangladesh address hierarchy: division → district → thana → union / ward → locality."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus className="size-4" /> Add {singular[level]}
          </Button>
        }
      />

      <Card>
        <Tabs
          items={LEVELS.map((id) => ({ id, label: humanize(id) }))}
          value={level}
          onChange={(id) => setLevel(id as Level)}
          className="px-3"
        />
        <FilterBar>
          <SearchInput
            placeholder={isArea ? "Search name, Bangla name or slug…" : "Search by name or slug…"}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full sm:w-72"
          />
          {showDivision && (
            <Select
              aria-label="Division"
              value={divisionId}
              onChange={(e) => {
                setDivisionId(e.target.value);
                setDistrictId("");
                setThanaId("");
                setParentId("");
              }}
              className="w-full sm:w-40"
            >
              <option value="">All divisions</option>
              {(divisions.data?.results ?? []).map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </Select>
          )}
          {showDistrict && (
            <Select
              aria-label="District"
              value={districtId}
              disabled={!divisionId}
              onChange={(e) => {
                setDistrictId(e.target.value);
                setThanaId("");
                setParentId("");
              }}
              className="w-full sm:w-40"
            >
              <option value="">All districts</option>
              {(districts.data?.results ?? []).map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </Select>
          )}
          {isArea && (
            <Select
              aria-label="Thana"
              value={thanaId}
              disabled={!districtId}
              onChange={(e) => {
                setThanaId(e.target.value);
                setParentId("");
              }}
              className="w-full sm:w-40"
            >
              <option value="">All thanas</option>
              {(thanas.data?.results ?? []).map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </Select>
          )}
          {isArea && (
            <Select
              aria-label="Union or ward"
              value={parentId}
              disabled={!thanaId}
              onChange={(e) => setParentId(e.target.value)}
              className="w-full sm:w-44"
            >
              <option value="">Any union / ward</option>
              <option value={NO_PARENT}>Not in a union / ward</option>
              {(adminUnits.data?.results ?? []).map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </Select>
          )}
          {isArea && (
            <Select
              aria-label="Level"
              value={areaLevel}
              onChange={(e) => setAreaLevel(e.target.value as AreaLevel | "")}
              className="w-full sm:w-36"
            >
              <option value="">All levels</option>
              {(Object.keys(AREA_LEVEL_LABELS) as AreaLevel[]).map((id) => (
                <option key={id} value={id}>
                  {AREA_LEVEL_LABELS[id]}
                </option>
              ))}
            </Select>
          )}
          <span className="text-ink-subtle ml-auto text-[13px]">{number(count)} total</span>
        </FilterBar>

        {feed.error ? (
          <CardBody>
            <ErrorState error={feed.error} onRetry={feed.refetch} resource="locations" />
          </CardBody>
        ) : feed.loading && !feed.data ? (
          <TableSkeleton rows={8} columns={4} />
        ) : rows.length === 0 ? (
          <CardBody>
            <EmptyState
              icon={<MapPinned className="size-5" />}
              title="No locations match"
              description="Try a different name or loosen the filters."
            />
          </CardBody>
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
              onRowClick={setEditing}
              pageSize={PAGE_SIZE}
            />
            {totalPages > 1 && (
              <div className="border-line flex items-center justify-end gap-2 border-t px-4 py-3">
                <span className="text-ink-subtle mr-auto text-[13px]">
                  {number((page - 1) * PAGE_SIZE + 1)}–{number(Math.min(page * PAGE_SIZE, count))} of{" "}
                  {number(count)}
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Previous page"
                  disabled={page <= 1 || feed.loading}
                  onClick={() => goToPage(page - 1)}
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <span className="text-ink-muted text-[13px]">
                  {number(page)} / {number(totalPages)}
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Next page"
                  disabled={page >= totalPages || feed.loading}
                  onClick={() => goToPage(page + 1)}
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            )}
          </>
        )}
      </Card>

      <p className="text-ink-subtle mt-4 text-center text-xs">
        Click a row to edit it. Deleting removes everything under it, and is refused while any
        property or provider still uses it.
      </p>

      {(creating || editing) && (
        <LocationModal
          key={editing ? `edit-${level}-${editing.id}` : `new-${level}`}
          level={level}
          node={editing ?? undefined}
          defaults={{
            divisionId,
            districtId,
            thanaId,
            parentId: parentId === NO_PARENT ? "" : parentId,
          }}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={refreshAll}
        />
      )}

      {deleting && (
        <DeleteLocationModal
          level={level}
          node={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={refreshAll}
        />
      )}
    </>
  );
}

function DeleteLocationModal({
  level,
  node,
  onClose,
  onDeleted,
}: {
  level: Level;
  node: AdminGeoNode;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const below: Record<Level, string> = {
    divisions: "This also deletes its districts, thanas and areas.",
    districts: "This also deletes its thanas and areas.",
    thanas: "This also deletes its areas.",
    areas:
      node.level === "admin_unit"
        ? "Its localities and roads stay, directly under the thana."
        : "Nothing else is affected.",
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Delete ${node.name}?`}
      description={`${below[level]} It can't be undone.`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setFailure(null);
              try {
                await deleteGeoNode(singular[level], node.id);
                onDeleted();
                onClose();
              } catch (caught) {
                setFailure(caught instanceof ApiError ? caught : new ApiError(0, "Could not delete"));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Deleting…" : "Delete"}
          </Button>
        </>
      }
    >
      {failure ? (
        <InlineError error={failure} />
      ) : (
        <p className="text-ink-muted text-[13px]">
          If a property or service provider still uses it, the delete is refused and you&apos;ll
          see which.
        </p>
      )}
    </Modal>
  );
}
