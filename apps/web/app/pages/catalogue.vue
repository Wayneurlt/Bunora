<script setup lang="ts">
import type { Brand, Category, Unit } from '~/types/inventory';

definePageMeta({ permissions: ['products.view'] });
useHead({ title: 'Categories & units · Bunora' });

const session = useSessionStore();
const toast = useToast();
const canManage = computed(() => session.can('products.manage'));
const { data: categories, refresh: refreshCategories, status: catStatus } = useCategories();
const { data: brands, refresh: refreshBrands } = useBrands();
const { data: units, refresh: refreshUnits } = useUnits();

const tops = computed(() => categories.value.filter((c) => !c.parentId).sort((a, b) => a.name.localeCompare(b.name)));
const children = (id: string) => categories.value.filter((c) => c.parentId === id).sort((a, b) => a.name.localeCompare(b.name));

// One editor for all three kinds.
type Kind = 'category' | 'brand' | 'unit';
const editor = ref<{ kind: Kind; id?: string; name: string; parentId?: string; abbreviation?: string; allowsDecimal?: boolean; isActive: boolean } | null>(null);
const errors = ref<Record<string, string>>({});
const saving = ref(false);

function open(kind: Kind, item?: Category | Brand | Unit, parentId?: string) {
  errors.value = {};
  if (kind === 'category') {
    const c = item as Category | undefined;
    editor.value = { kind, id: c?.id, name: c?.name ?? '', parentId: c?.parentId ?? parentId, isActive: c?.isActive ?? true };
  } else if (kind === 'brand') {
    const b = item as Brand | undefined;
    editor.value = { kind, id: b?.id, name: b?.name ?? '', isActive: b?.isActive ?? true };
  } else {
    const u = item as Unit | undefined;
    editor.value = { kind, id: u?.id, name: u?.name ?? '', abbreviation: u?.abbreviation ?? '', allowsDecimal: u?.allowsDecimal ?? false, isActive: u?.isActive ?? true };
  }
}
const titles: Record<Kind, string> = { category: 'category', brand: 'brand', unit: 'unit of measure' };
const parentItems = computed(() => [{ label: 'None (top level)', value: '' }, ...tops.value.filter((t) => t.id !== editor.value?.id).map((t) => ({ label: t.name, value: t.id }))]);

async function save() {
  const e = editor.value;
  if (!e || saving.value) return;
  saving.value = true;
  errors.value = {};
  const path = { category: '/catalogue/categories', brand: '/catalogue/brands', unit: '/catalogue/units' }[e.kind];
  const body = e.kind === 'category' ? { name: e.name, parentId: e.parentId || undefined, isActive: e.isActive }
    : e.kind === 'brand' ? { name: e.name, isActive: e.isActive }
    : { name: e.name, abbreviation: e.abbreviation, allowsDecimal: e.allowsDecimal, isActive: e.isActive };
  try {
    await useApi()(e.id ? `${path}/${e.id}` : path, { method: e.id ? 'PUT' : 'POST', body });
    toast.add({ title: `${titles[e.kind].replace(/^./, (c) => c.toUpperCase())} ${e.id ? 'updated' : 'added'}`, color: 'success', icon: 'i-lucide-check' });
    editor.value = null;
    await ({ category: refreshCategories, brand: refreshBrands, unit: refreshUnits }[e.kind])();
  } catch (err) {
    const a = toApiError(err);
    if (a.fieldErrors) errors.value = { ...a.fieldErrors };
    if (a.code === 'DUPLICATE') errors.value.name = 'That name is already used.';
    if (!a.fieldErrors && a.code !== 'DUPLICATE') toast.add({ title: 'Could not save', description: a.message, color: 'error' });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Categories & units" description="Organise products and define the units they are counted, bought and sold in." />
    </template>
    <template #body>
      <div class="grid gap-4 lg:gap-5 xl:grid-cols-3 items-start">
        <!-- Categories -->
        <section class="bunora-card p-5 sm:p-6 min-w-0">
          <div class="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 class="text-lg font-semibold text-highlighted">Categories</h2>
              <p class="text-sm text-muted">Two levels: category › sub-category.</p>
            </div>
            <UButton v-if="canManage" icon="i-lucide-plus" label="Add" size="sm" @click="open('category')" />
          </div>
          <div v-if="catStatus === 'pending' && !categories.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-12 rounded-lg" /></div>
          <p v-else-if="!tops.length" class="rounded-lg bg-elevated/50 px-4 py-8 text-center text-sm text-muted">No categories yet.</p>
          <ul v-else class="space-y-2">
            <li v-for="c in tops" :key="c.id" class="rounded-lg bg-elevated/50 px-4 py-3">
              <div class="flex items-center gap-3">
                <span class="size-9 shrink-0 rounded-full bg-sky-500/10 text-sky-600 grid place-items-center"><UIcon name="i-lucide-folder" class="size-4" /></span>
                <span class="flex-1 min-w-0">
                  <span class="block text-sm font-medium text-highlighted truncate">{{ c.name }} <UBadge v-if="!c.isActive" size="sm" color="neutral" variant="outline" label="Inactive" class="ml-1" /></span>
                  <span class="block text-xs text-muted">{{ c.productCount }} {{ c.productCount === 1 ? 'product' : 'products' }}</span>
                </span>
                <template v-if="canManage">
                  <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-folder-plus" :aria-label="`Add sub-category to ${c.name}`" @click="open('category', undefined, c.id)" />
                  <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="`Edit ${c.name}`" @click="open('category', c)" />
                </template>
              </div>
              <ul v-if="children(c.id).length" class="mt-2 ml-12 space-y-1">
                <li v-for="s in children(c.id)" :key="s.id" class="flex items-center gap-2 text-sm">
                  <UIcon name="i-lucide-corner-down-right" class="size-3.5 text-dimmed" />
                  <span class="flex-1 truncate" :class="s.isActive ? 'text-default' : 'text-muted line-through'">{{ s.name }}</span>
                  <span class="text-xs text-muted">{{ s.productCount }}</span>
                  <UButton v-if="canManage" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="`Edit ${s.name}`" @click="open('category', s)" />
                </li>
              </ul>
            </li>
          </ul>
        </section>

        <!-- Brands -->
        <section class="bunora-card p-5 sm:p-6 min-w-0">
          <div class="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 class="text-lg font-semibold text-highlighted">Brands</h2>
              <p class="text-sm text-muted">Optional, for filtering and reports.</p>
            </div>
            <UButton v-if="canManage" icon="i-lucide-plus" label="Add" size="sm" @click="open('brand')" />
          </div>
          <p v-if="!brands.length" class="rounded-lg bg-elevated/50 px-4 py-8 text-center text-sm text-muted">No brands yet.</p>
          <ul v-else class="space-y-2">
            <li v-for="b in brands" :key="b.id" class="flex items-center gap-3 rounded-lg bg-elevated/50 px-4 py-3">
              <span class="size-9 shrink-0 rounded-full bg-violet-500/10 text-violet-600 grid place-items-center text-xs font-semibold">{{ initials(b.name) }}</span>
              <span class="flex-1 min-w-0">
                <span class="block text-sm font-medium text-highlighted truncate">{{ b.name }} <UBadge v-if="!b.isActive" size="sm" color="neutral" variant="outline" label="Inactive" class="ml-1" /></span>
                <span class="block text-xs text-muted">{{ b.productCount }} {{ b.productCount === 1 ? 'product' : 'products' }}</span>
              </span>
              <UButton v-if="canManage" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="`Edit ${b.name}`" @click="open('brand', b)" />
            </li>
          </ul>
        </section>

        <!-- Units -->
        <section class="bunora-card p-5 sm:p-6 min-w-0">
          <div class="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 class="text-lg font-semibold text-highlighted">Units of measure</h2>
              <p class="text-sm text-muted">Pieces, cartons, kilograms…</p>
            </div>
            <UButton v-if="canManage" icon="i-lucide-plus" label="Add" size="sm" @click="open('unit')" />
          </div>
          <ul class="space-y-2">
            <li v-for="u in units" :key="u.id" class="flex items-center gap-3 rounded-lg bg-elevated/50 px-4 py-3">
              <span class="min-w-12 h-9 px-2 shrink-0 rounded-full bg-amber-500/10 text-amber-600 grid place-items-center text-xs font-semibold">{{ u.abbreviation }}</span>
              <span class="flex-1 min-w-0">
                <span class="block text-sm font-medium text-highlighted truncate">{{ u.name }} <UBadge v-if="!u.isActive" size="sm" color="neutral" variant="outline" label="Inactive" class="ml-1" /></span>
                <span class="block text-xs text-muted">{{ u.allowsDecimal ? 'Fractions allowed' : 'Whole numbers only' }} · {{ u.productCount }} {{ u.productCount === 1 ? 'product' : 'products' }}</span>
              </span>
              <UButton v-if="canManage" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="`Edit ${u.name}`" @click="open('unit', u)" />
            </li>
          </ul>
        </section>
      </div>

      <UModal :open="!!editor" :title="editor ? `${editor.id ? 'Edit' : 'Add'} ${titles[editor.kind]}` : ''" @update:open="(v) => { if (!v) editor = null }">
        <template #body>
          <form v-if="editor" id="catalogue-form" class="space-y-4" @submit.prevent="save">
            <UFormField label="Name" :error="errors.name" required>
              <UInput v-model="editor.name" class="w-full" autofocus />
            </UFormField>
            <UFormField v-if="editor.kind === 'category'" label="Parent category" :error="errors.parentId">
              <USelect :model-value="editor.parentId ?? ''" :items="parentItems" value-key="value" class="w-full" @update:model-value="(v) => editor && (editor.parentId = String(v) || undefined)" />
            </UFormField>
            <template v-if="editor.kind === 'unit'">
              <UFormField label="Short form" :error="errors.abbreviation" required help="Shown next to quantities, e.g. pc, ctn, kg.">
                <UInput v-model="editor.abbreviation" class="w-full" />
              </UFormField>
              <USwitch v-model="editor.allowsDecimal" label="Allow fractions" description="For weighed or measured goods (kg, litre)." />
            </template>
            <USwitch v-model="editor.isActive" label="Active" />
          </form>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton color="neutral" variant="ghost" label="Cancel" @click="editor = null" />
            <UButton type="submit" form="catalogue-form" :loading="saving" label="Save" />
          </div>
        </template>
      </UModal>
    </template>
  </AppPage>
</template>
