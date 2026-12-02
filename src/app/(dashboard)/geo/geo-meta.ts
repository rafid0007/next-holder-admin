/** Shared definitions for the locations screen. Mirrors `apps/geo/models.py` on the backend. */

export type Level = "divisions" | "districts" | "thanas" | "areas";

export const LEVELS: Level[] = ["divisions", "districts", "thanas", "areas"];

export const singular = {
  divisions: "division",
  districts: "district",
  thanas: "thana",
  areas: "area",
} as const;

export type AreaLevel = "admin_unit" | "locality" | "road";

export const AREA_LEVEL_LABELS: Record<AreaLevel, string> = {
  admin_unit: "Union / ward",
  locality: "Locality",
  road: "Road",
};

/** Every `AreaType` the backend accepts, with the address level it belongs to. */
export const AREA_TYPES: { value: string; label: string; level: AreaLevel }[] = [
  { value: "union_or_adm4_area", label: "Union", level: "admin_unit" },
  { value: "municipality", label: "Paurashava (municipality)", level: "admin_unit" },
  { value: "ward", label: "City ward", level: "admin_unit" },
  { value: "neighbourhood", label: "Neighbourhood", level: "locality" },
  { value: "city_locality", label: "City locality", level: "locality" },
  { value: "locality", label: "Locality", level: "locality" },
  { value: "populated_place", label: "Populated place", level: "locality" },
  { value: "village", label: "Village", level: "locality" },
  { value: "hamlet", label: "Hamlet", level: "locality" },
  { value: "town", label: "Town", level: "locality" },
  { value: "market_area", label: "Market area", level: "locality" },
  { value: "road", label: "Road", level: "road" },
];

export const areaLevelOf = (areaType: string | undefined): AreaLevel =>
  AREA_TYPES.find((t) => t.value === areaType)?.level ?? "locality";

export const areaTypeLabel = (areaType: string | undefined) =>
  AREA_TYPES.find((t) => t.value === areaType)?.label ?? "Untyped";

/** Pickers ask for one page this size; the backend caps page_size at 100. */
export const PICKER_PAGE_SIZE = 100;
