import type { Brand, Category, StockLocation, TaxRate, Unit } from '~/types/inventory';

/** Reference data for product and stock screens, cached per session. */
export function useUnits() {
  return useAsyncData('ref-units', () => useApi()<Unit[]>('/catalogue/units'), { default: () => [] as Unit[] });
}
export function useCategories() {
  return useAsyncData('ref-categories', () => useApi()<Category[]>('/catalogue/categories'), { default: () => [] as Category[] });
}
export function useBrands() {
  return useAsyncData('ref-brands', () => useApi()<Brand[]>('/catalogue/brands'), { default: () => [] as Brand[] });
}
export function useTaxRates() {
  const session = useSessionStore();
  return useAsyncData('ref-tax-rates', () => (session.can('settings.view') ? useApi()<TaxRate[]>('/business/tax-rates') : Promise.resolve([] as TaxRate[])), { default: () => [] as TaxRate[] });
}
export function useStockLocations() {
  return useAsyncData('ref-locations', () => useApi()<StockLocation[]>('/inventory/locations'), { default: () => [] as StockLocation[] });
}

/** Category options with sub-categories indented under their parent. */
export function categoryOptions(categories: Category[], opts: { topLevelOnly?: boolean } = {}) {
  const tops = categories.filter((c) => !c.parentId).sort((a, b) => a.name.localeCompare(b.name));
  return tops.flatMap((t) => [
    { label: t.name, value: t.id },
    ...(opts.topLevelOnly ? [] : categories.filter((c) => c.parentId === t.id).sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ label: `${t.name} › ${c.name}`, value: c.id }))),
  ]);
}

export function locationOptions(locations: StockLocation[]) {
  return locations.map((l) => ({ label: `${l.branch.name} · ${l.name}`, value: l.id }));
}
