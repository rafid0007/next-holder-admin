"use client";

import { useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { InlineError } from "@/components/ui/states";
import { ApiError, fieldErrors } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import { createGeoNode, listAdminGeo, updateGeoNode } from "@/lib/api/admin";
import type { AdminGeoNode } from "@/lib/api/admin-types";
import { AREA_TYPES, PICKER_PAGE_SIZE, areaLevelOf, singular, type Level } from "./geo-meta";

/** Where a new location goes by default: the filters the list is narrowed to. */
export interface LocationDefaults {
  divisionId?: string;
  districtId?: string;
  thanaId?: string;
  parentId?: string;
}

type Body = Record<string, unknown>;

const noResults = () => Promise.resolve(null);

/** Keep the saved value visible in a picker while its list loads (or if it falls past the page). */
function withCurrent(nodes: AdminGeoNode[], id: string, name: string | null | undefined) {
  if (!id || !name || nodes.some((n) => String(n.id) === id)) return nodes;
  return [{ id: Number(id), name } as AdminGeoNode, ...nodes];
}

const str = (value: number | string | null | undefined) => (value == null ? "" : String(value));

/**
 * Add or edit one location. Editing sends only the fields that changed, so a rename never
 * touches the parent chain. The backend validates the chain (a union's localities stay in
 * its thana, a union can't sit under another one) and its messages land under each field.
 */
export function LocationModal({
  level,
  node,
  defaults,
  onClose,
  onSaved,
}: {
  level: Level;
  /** The location to edit; omit to add a new one. */
  node?: AdminGeoNode;
  defaults?: LocationDefaults;
  onClose: () => void;
  onSaved: (saved: AdminGeoNode) => void;
}) {
  const editing = Boolean(node);
  const isArea = level === "areas";

  const [name, setName] = useState(node?.name ?? "");
  const [slug, setSlug] = useState(node?.slug ?? "");
  const [nameBn, setNameBn] = useState(node?.nameBn ?? "");
  const [aliases, setAliases] = useState((node?.aliases ?? []).join(", "));
  const [areaType, setAreaType] = useState(node?.areaType ?? (isArea ? "neighbourhood" : ""));
  const [latitude, setLatitude] = useState(node?.latitude ?? "");
  const [longitude, setLongitude] = useState(node?.longitude ?? "");
  const [divisionId, setDivisionId] = useState(str(node?.divisionId) || (defaults?.divisionId ?? ""));
  const [districtId, setDistrictId] = useState(str(node?.districtId) || (defaults?.districtId ?? ""));
  const [thanaId, setThanaId] = useState(str(node?.thanaId) || (defaults?.thanaId ?? ""));
  const [parentId, setParentId] = useState(
    node ? str(node.parentId) : (defaults?.parentId ?? ""),
  );

  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const errors = failure ? fieldErrors(failure) : {};

  const isAdminUnit = isArea && areaLevelOf(areaType) === "admin_unit";

  const needsDivision = level !== "divisions";
  const needsDistrict = level === "thanas" || level === "areas";

  const divisions = useApi(
    useCallback(
      () => (needsDivision ? listAdminGeo("divisions", { page_size: PICKER_PAGE_SIZE }) : noResults()),
      [needsDivision],
    ),
  );
  const districts = useApi(
    useCallback(
      () =>
        needsDistrict && divisionId
          ? listAdminGeo("districts", { divisionId, page_size: PICKER_PAGE_SIZE })
          : noResults(),
      [needsDistrict, divisionId],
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

  const divisionOptions = withCurrent(divisions.data?.results ?? [], divisionId, node?.divisionName);
  const districtOptions = withCurrent(districts.data?.results ?? [], districtId, node?.districtName);
  const thanaOptions = withCurrent(thanas.data?.results ?? [], thanaId, node?.thanaName);
  const parentOptions = withCurrent(
    (adminUnits.data?.results ?? []).filter((unit) => unit.id !== node?.id),
    parentId,
    node?.parentName,
  );

  /** The request body for the current form, in the backend's field names. */
  const body = useMemo(() => {
    const out: Body = {
      name: name.trim(),
      latitude: latitude.trim() || null,
      longitude: longitude.trim() || null,
    };
    if (slug.trim()) out.slug = slug.trim();
    if (level === "districts") out.divisionId = divisionId ? Number(divisionId) : null;
    if (level === "thanas") out.districtId = districtId ? Number(districtId) : null;
    if (isArea) {
      out.thanaId = thanaId ? Number(thanaId) : null;
      out.parentId = !isAdminUnit && parentId ? Number(parentId) : null;
      out.areaType = areaType;
      out.nameBn = nameBn.trim();
      out.aliases = aliases
        .split(",")
        .map((alias) => alias.trim())
        .filter(Boolean);
    }
    return out;
  }, [
    name, slug, latitude, longitude, level, divisionId, districtId, isArea, thanaId,
    isAdminUnit, parentId, areaType, nameBn, aliases,
  ]);

  /** What the saved record would send, to diff against when editing. */
  const original = useMemo<Body>(() => {
    if (!node) return {};
    return {
      name: node.name,
      slug: node.slug,
      latitude: node.latitude,
      longitude: node.longitude,
      divisionId: node.divisionId ?? null,
      districtId: node.districtId ?? null,
      thanaId: node.thanaId ?? null,
      parentId: node.parentId ?? null,
      areaType: node.areaType ?? "",
      nameBn: node.nameBn ?? "",
      aliases: node.aliases ?? [],
    };
  }, [node]);

  const changes = useMemo(() => {
    if (!editing) return body;
    // Coordinates come back padded ("23.746000"), so "23.746" is not a change.
    const same = (key: string, a: unknown, b: unknown) =>
      (key === "latitude" || key === "longitude") && a != null && b != null
        ? Number(a) === Number(b)
        : JSON.stringify(a) === JSON.stringify(b);
    return Object.fromEntries(
      Object.entries(body).filter(([key, value]) => !same(key, value, original[key])),
    );
  }, [editing, body, original]);

  const missingParent =
    (level === "districts" && !divisionId) ||
    (level === "thanas" && !districtId) ||
    (isArea && !thanaId);
  const unchanged = editing && Object.keys(changes).length === 0;

  async function save() {
    setBusy(true);
    setFailure(null);
    try {
      const saved = node
        ? await updateGeoNode(singular[level], node.id, changes)
        : await createGeoNode(level, changes);
      onSaved(saved);
      onClose();
    } catch (caught) {
      setFailure(caught instanceof ApiError ? caught : new ApiError(0, "Could not save"));
    } finally {
      setBusy(false);
    }
  }

  const noun = singular[level];

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={editing ? `Edit ${node!.name}` : `Add a ${noun}`}
      description={
        editing
          ? `Changes apply everywhere this ${noun} is used, and are recorded in the audit log.`
          : "New locations slot into the division → district → thana → area chain."
      }
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={busy || !name.trim() || missingParent || unchanged}
            onClick={save}
          >
            {busy ? "Saving…" : editing ? "Save changes" : `Add ${noun}`}
          </Button>
        </>
      }
    >
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && name.trim() && !missingParent && !unchanged) void save();
        }}
      >
        {failure && <InlineError error={failure} />}

        {needsDivision && (
          <Field
            label="Division"
            error={errors.divisionId}
            hint={level === "districts" ? undefined : "Narrows the district list."}
          >
            <Select
              value={divisionId}
              onChange={(e) => {
                setDivisionId(e.target.value);
                setDistrictId("");
                setThanaId("");
                setParentId("");
              }}
            >
              <option value="">Select a division…</option>
              {divisionOptions.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {needsDistrict && (
          <Field label="District" error={errors.districtId}>
            <Select
              value={districtId}
              disabled={!divisionId}
              onChange={(e) => {
                setDistrictId(e.target.value);
                setThanaId("");
                setParentId("");
              }}
            >
              <option value="">{divisionId ? "Select a district…" : "Pick a division first"}</option>
              {districtOptions.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {isArea && (
          <Field label="Thana" error={errors.thanaId}>
            <Select
              value={thanaId}
              disabled={!districtId}
              onChange={(e) => {
                setThanaId(e.target.value);
                setParentId("");
              }}
            >
              <option value="">{districtId ? "Select a thana…" : "Pick a district first"}</option>
              {thanaOptions.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {isArea && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Type"
              error={errors.areaType}
              hint={isAdminUnit ? "Unions, paurashavas and wards sit directly under the thana." : undefined}
            >
              <Select
                value={areaType}
                onChange={(e) => {
                  setAreaType(e.target.value);
                  if (areaLevelOf(e.target.value) === "admin_unit") setParentId("");
                }}
              >
                {areaType === "" && <option value="">Untyped</option>}
                {AREA_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Union / paurashava / ward"
              error={errors.parentId}
              hint={isAdminUnit ? undefined : "Leave empty if it lies outside all of them."}
            >
              <Select
                value={isAdminUnit ? "" : parentId}
                disabled={isAdminUnit || !thanaId}
                onChange={(e) => setParentId(e.target.value)}
              >
                <option value="">
                  {isAdminUnit ? "Not applicable" : thanaId ? "None" : "Pick a thana first"}
                </option>
                {!isAdminUnit &&
                  parentOptions.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" error={errors.name}>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Banasree" />
          </Field>
          <Field
            label="Slug"
            error={errors.slug}
            hint={editing ? "Used in URLs. Renaming doesn't change it." : "Leave empty to build it from the name."}
          >
            <Input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="banasree" />
          </Field>
        </div>

        {isArea && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Bangla name" error={errors.nameBn}>
              <Input value={nameBn} onChange={(e) => setNameBn(e.target.value)} placeholder="বনশ্রী" />
            </Field>
            <Field label="Other spellings" error={errors.aliases} hint="Comma-separated. Search matches these.">
              <Input
                value={aliases}
                onChange={(e) => setAliases(e.target.value)}
                placeholder="Banashree, Banosree"
              />
            </Field>
          </div>
        )}

        <div className="grid grid-cols-2 gap-4">
          <Field label="Latitude" error={errors.latitude}>
            <Input
              inputMode="decimal"
              value={latitude}
              onChange={(e) => setLatitude(e.target.value)}
              placeholder="23.7651"
            />
          </Field>
          <Field label="Longitude" error={errors.longitude}>
            <Input
              inputMode="decimal"
              value={longitude}
              onChange={(e) => setLongitude(e.target.value)}
              placeholder="90.4260"
            />
          </Field>
        </div>

        {/* Lets Enter submit from any field. */}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
