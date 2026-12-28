<script setup lang="ts">
import { BUSINESS_TYPES, BUSINESS_TYPE_LABELS, MONTHS, businessProfileSchema, businessSettingsSchema, documentSequenceSchema } from '@bunora/shared';

definePageMeta({ permissions: ['settings.view'] });
useHead({ title: 'Settings · Bunora' });

interface BusinessProfile {
  id: string; name: string; legalName: string | null; businessType: (typeof BUSINESS_TYPES)[number]; registrationNumber: string | null;
  kraPin: string | null; vatRegistered: boolean; address: string; city: string; phone: string; email: string; currency: string;
  financialYearStartMonth: number; timezone: string; hasLogo: boolean;
  settings: { pricesIncludeTax: boolean; inventoryCostingMethod: 'WEIGHTED_AVERAGE' | 'FIFO'; allowNegativeStock: boolean; defaultReorderLevel: string; maxDiscountPercent: string; allowCreditSales: boolean; requireJournalApproval: boolean; receiptFooter: string | null; invoiceTerms: string | null; monthlySalesTarget: string | null };
}
interface Sequence { id: string; type: string; label: string; prefix: string; nextNumber: number; padding: number; preview: string }
interface TaxRate { id: string; name: string; code: string; kind: string; rate: string; isDefault: boolean; isActive: boolean }

const session = useSessionStore();
const toast = useToast();
const canManage = computed(() => session.can('settings.manage'));
const api = useApi();
const { data: business, refresh: refreshBusiness, error } = useAsyncData('business-profile', () => api<BusinessProfile>('/business'));
const { data: sequences, refresh: refreshSequences } = useAsyncData('sequences', () => api<Sequence[]>('/business/sequences'), { default: () => [] });
const { data: taxRates } = useAsyncData('tax-rates', () => api<TaxRate[]>('/business/tax-rates'), { default: () => [] });

const route = useRoute();
const tab = ref(typeof route.query.tab === 'string' ? route.query.tab : 'profile');
const tabs = [
  { label: 'Business profile', value: 'profile', icon: 'i-lucide-building' },
  { label: 'Preferences', value: 'preferences', icon: 'i-lucide-sliders-horizontal' },
  { label: 'Tax', value: 'tax', icon: 'i-lucide-percent' },
  { label: 'Document numbering', value: 'numbering', icon: 'i-lucide-hash' },
];

// ---- Profile ----
const profile = ref<Record<string, any>>({});
const prefs = ref<Record<string, any>>({});
watch(business, (b) => {
  if (!b) return;
  profile.value = { name: b.name, legalName: b.legalName ?? '', businessType: b.businessType, registrationNumber: b.registrationNumber ?? '', kraPin: b.kraPin ?? '', vatRegistered: b.vatRegistered, address: b.address, city: b.city, phone: b.phone, email: b.email, currency: b.currency, financialYearStartMonth: b.financialYearStartMonth };
  prefs.value = { ...b.settings, receiptFooter: b.settings.receiptFooter ?? '', invoiceTerms: b.settings.invoiceTerms ?? '', monthlySalesTarget: b.settings.monthlySalesTarget == null ? '' : String(Number(b.settings.monthlySalesTarget)), defaultReorderLevel: String(Number(b.settings.defaultReorderLevel)), maxDiscountPercent: String(Number(b.settings.maxDiscountPercent)) };
}, { immediate: true });

const typeItems = BUSINESS_TYPES.map((t) => ({ label: BUSINESS_TYPE_LABELS[t], value: t }));
const monthItems = MONTHS.map((m, i) => ({ label: m, value: i + 1 }));
const costingItems = [
  { label: 'Weighted average cost', value: 'WEIGHTED_AVERAGE', description: 'Each receipt re-averages the unit cost. Simple and stable.' },
  { label: 'FIFO (first in, first out)', value: 'FIFO', description: 'Sales consume the oldest cost layers first.' },
];

const profileForm = useTemplateRef('profileForm');
const prefsForm = useTemplateRef('prefsForm');
const savingProfile = ref(false);
const savingPrefs = ref(false);
async function saveProfile() {
  if (savingProfile.value) return;
  savingProfile.value = true;
  try {
    const body = Object.fromEntries(Object.entries(profile.value).filter(([, v]) => v !== ''));
    await api('/business', { method: 'PUT', body });
    toast.add({ title: 'Business profile saved', color: 'success', icon: 'i-lucide-check' });
    await Promise.all([refreshBusiness(), session.fetchMe()]);
  } catch (e) {
    const err = toApiError(e);
    if (!applyFieldErrors(profileForm.value, err)) toast.add({ title: 'Could not save', description: err.message, color: 'error' });
  } finally {
    savingProfile.value = false;
  }
}
async function savePrefs() {
  if (savingPrefs.value) return;
  savingPrefs.value = true;
  try {
    const { pricesIncludeTax, inventoryCostingMethod, allowNegativeStock, defaultReorderLevel, maxDiscountPercent, allowCreditSales, requireJournalApproval, receiptFooter, invoiceTerms, monthlySalesTarget } = prefs.value;
    await api('/business/settings', { method: 'PUT', body: { pricesIncludeTax, inventoryCostingMethod, allowNegativeStock, defaultReorderLevel: String(defaultReorderLevel), maxDiscountPercent: String(maxDiscountPercent), allowCreditSales, requireJournalApproval, receiptFooter: receiptFooter || undefined, invoiceTerms: invoiceTerms || undefined, monthlySalesTarget: monthlySalesTarget === '' || monthlySalesTarget == null ? null : String(monthlySalesTarget) } });
    toast.add({ title: 'Preferences saved', color: 'success', icon: 'i-lucide-check' });
    await Promise.all([refreshBusiness(), session.fetchMe()]);
  } catch (e) {
    const err = toApiError(e);
    if (!applyFieldErrors(prefsForm.value, err)) toast.add({ title: 'Could not save', description: err.message, color: 'error' });
  } finally {
    savingPrefs.value = false;
  }
}

// ---- Numbering ----
const editingSeq = ref<Sequence | null>(null);
const seqDraft = ref({ prefix: '', nextNumber: 1, padding: 6 });
const seqError = ref('');
const savingSeq = ref(false);
function editSequence(s: Sequence) {
  editingSeq.value = s;
  seqDraft.value = { prefix: s.prefix, nextNumber: s.nextNumber, padding: s.padding };
  seqError.value = '';
}
const seqPreview = computed(() => `${seqDraft.value.prefix}${String(seqDraft.value.nextNumber || 1).padStart(Number(seqDraft.value.padding) || 1, '0')}`);
async function saveSequence() {
  if (!editingSeq.value || savingSeq.value) return;
  const parsed = documentSequenceSchema.safeParse(seqDraft.value);
  if (!parsed.success) { seqError.value = parsed.error.issues[0]?.message ?? 'Check the values'; return; }
  if (parsed.data.nextNumber < editingSeq.value.nextNumber) { seqError.value = `The next number cannot go below ${editingSeq.value.nextNumber} — that would reuse document numbers.`; return; }
  savingSeq.value = true;
  try {
    await api(`/business/sequences/${editingSeq.value.type}`, { method: 'PUT', body: parsed.data });
    toast.add({ title: 'Numbering updated', color: 'success' });
    editingSeq.value = null;
    await refreshSequences();
  } catch (e) {
    seqError.value = toApiError(e).message;
  } finally {
    savingSeq.value = false;
  }
}
const taxKindLabel: Record<string, string> = { STANDARD: 'Standard', ZERO_RATED: 'Zero-rated', EXEMPT: 'Exempt', OTHER: 'Not subject to VAT' };
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Settings">
      </PageHeader>
      <PageToolbar>
        <UTabs v-model="tab" :items="tabs" variant="pill" :content="false" :ui="{ list: 'bg-default p-1.5 w-auto', trigger: 'px-4 flex-none' }" />
      </PageToolbar>
    </template>
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Settings could not be loaded" :description="toApiError(error).message" />
      <USkeleton v-else-if="!business" class="h-96 rounded-xl" />
      <div v-else class="space-y-5">
        <UAlert v-if="!canManage" color="neutral" variant="subtle" icon="i-lucide-eye" description="You can view these settings. Changing them needs the “Manage settings” permission." />

        <div v-if="tab === 'profile'" class="grid gap-5 xl:grid-cols-[22rem_minmax(0,1fr)] items-start">
          <SectionCard title="Logo" description="Shown in the app and on receipts, invoices and reports. PNG, JPG or WebP up to 2 MB." icon="i-lucide-image">
            <LogoUploader v-if="canManage" @uploaded="refreshBusiness" />
            <p v-else class="text-sm text-muted">{{ business.hasLogo ? 'A logo has been uploaded.' : 'No logo uploaded.' }}</p>
          </SectionCard>
          <UCard>
            <UForm id="profile-form" ref="profileForm" :schema="businessProfileSchema" :state="profile" :disabled="!canManage" class="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3" @submit="saveProfile">
              <UFormField label="Trading name" name="name" required><UInput v-model="profile.name" class="w-full" /></UFormField>
              <UFormField label="Registered (legal) name" name="legalName" hint="Optional"><UInput v-model="profile.legalName" class="w-full" /></UFormField>
              <UFormField label="Business type" name="businessType" required><USelect v-model="profile.businessType" :items="typeItems" value-key="value" class="w-full" /></UFormField>
              <UFormField label="Registration number" name="registrationNumber" hint="Optional"><UInput v-model="profile.registrationNumber" class="w-full" /></UFormField>
              <UFormField label="KRA PIN" name="kraPin" :required="profile.vatRegistered" help="e.g. P051234567X"><UInput v-model="profile.kraPin" class="w-full uppercase" /></UFormField>
              <UFormField name="vatRegistered" label="VAT"><USwitch v-model="profile.vatRegistered" label="Registered for VAT" /></UFormField>
              <UFormField label="Address" name="address" required class="sm:col-span-2 2xl:col-span-3"><UInput v-model="profile.address" class="w-full" /></UFormField>
              <UFormField label="Town / city" name="city" required><UInput v-model="profile.city" class="w-full" /></UFormField>
              <UFormField label="Phone" name="phone" required><UInput v-model="profile.phone" type="tel" class="w-full" /></UFormField>
              <UFormField label="Email" name="email" required><UInput v-model="profile.email" type="email" class="w-full" /></UFormField>
              <UFormField label="Currency" name="currency" help="Bunora records amounts in this currency."><UInput v-model="profile.currency" class="w-full uppercase" maxlength="3" disabled /></UFormField>
              <UFormField label="Financial year starts" name="financialYearStartMonth" help="Changing this affects future financial years only.">
                <USelect v-model="profile.financialYearStartMonth" :items="monthItems" value-key="value" class="w-full" />
              </UFormField>
            </UForm>
            <template v-if="canManage" #footer>
              <div class="flex justify-end"><UButton type="submit" form="profile-form" :loading="savingProfile" label="Save profile" /></div>
            </template>
          </UCard>
        </div>

        <UCard v-else-if="tab === 'preferences'">
          <UForm id="prefs-form" ref="prefsForm" :schema="businessSettingsSchema" :state="prefs" :disabled="!canManage" class="grid gap-x-12 gap-y-6 xl:grid-cols-2 items-start" @submit="savePrefs">
            <section class="space-y-4">
              <h2 class="text-sm font-semibold text-highlighted">Inventory</h2>
              <UFormField label="Costing method" name="inventoryCostingMethod" help="Used to value stock and cost of goods sold. Change this only at the start of a financial period.">
                <URadioGroup v-model="prefs.inventoryCostingMethod" :items="costingItems" value-key="value" variant="card" orientation="horizontal" />
              </UFormField>
              <div class="grid gap-4 sm:grid-cols-2">
                <UFormField label="Default reorder level" name="defaultReorderLevel" help="Applied to new products without their own level."><UInput v-model="prefs.defaultReorderLevel" inputmode="decimal" class="w-full" /></UFormField>
                <UFormField name="allowNegativeStock" label="Negative stock"><USwitch v-model="prefs.allowNegativeStock" label="Allow selling below zero stock" description="Not recommended: it hides receiving and counting errors." /></UFormField>
              </div>
            </section>
            <USeparator class="xl:hidden" />
            <section class="space-y-4 xl:col-start-2 xl:row-start-1 xl:row-span-2 xl:border-l xl:border-default xl:pl-12">
              <h2 class="text-sm font-semibold text-highlighted">Sales</h2>
              <div class="grid gap-4 sm:grid-cols-2">
                <UFormField name="pricesIncludeTax" label="Price entry"><USwitch v-model="prefs.pricesIncludeTax" label="Selling prices include VAT" /></UFormField>
                <UFormField name="allowCreditSales" label="Credit"><USwitch v-model="prefs.allowCreditSales" label="Allow credit sales to approved customers" /></UFormField>
                <UFormField label="Maximum discount without approval (%)" name="maxDiscountPercent"><UInput v-model="prefs.maxDiscountPercent" inputmode="decimal" class="w-full" /></UFormField>
                <UFormField label="Monthly sales goal" name="monthlySalesTarget" hint="Optional" help="VAT inclusive. Shown as a gauge on the dashboard."><UInput v-model="prefs.monthlySalesTarget" inputmode="decimal" class="w-full" :placeholder="`e.g. 1500000`"><template #leading><span class="text-xs text-muted">{{ business?.currency }}</span></template></UInput></UFormField>
              </div>
              <UFormField label="Receipt footer" name="receiptFooter" hint="Optional"><UTextarea v-model="prefs.receiptFooter" :rows="2" class="w-full" placeholder="e.g. Goods once sold are not returnable without a receipt." /></UFormField>
              <UFormField label="Invoice terms" name="invoiceTerms" hint="Optional"><UTextarea v-model="prefs.invoiceTerms" :rows="3" class="w-full" placeholder="e.g. Payment due within 30 days." /></UFormField>
            </section>
            <USeparator class="xl:hidden" />
            <section class="space-y-4">
              <h2 class="text-sm font-semibold text-highlighted">Accounting</h2>
              <UFormField name="requireJournalApproval"><USwitch v-model="prefs.requireJournalApproval" label="Manual journal entries need approval before posting" /></UFormField>
            </section>
          </UForm>
          <template v-if="canManage" #footer>
            <div class="flex justify-end"><UButton type="submit" form="prefs-form" :loading="savingPrefs" label="Save preferences" /></div>
          </template>
        </UCard>

        <template v-else-if="tab === 'tax'">
          <UAlert color="info" variant="subtle" icon="i-lucide-info" title="Manual tax records" description="Bunora calculates VAT on your documents for your own records. It is not connected to KRA eTIMS, and the invoices it produces are not eTIMS invoices." />
          <UCard :ui="{ body: 'p-0 sm:p-0' }">
            <table class="w-full text-sm">
              <caption class="sr-only">Tax rates</caption>
              <thead class="text-left text-xs text-muted border-b border-default">
                <tr><th class="px-4 first:pl-6 last:pr-6 py-2.5 font-medium">Name</th><th class="px-4 first:pl-6 last:pr-6 py-2.5 font-medium">Code</th><th class="px-4 first:pl-6 last:pr-6 py-2.5 font-medium">Treatment</th><th class="px-4 first:pl-6 last:pr-6 py-2.5 font-medium text-right">Rate</th><th class="px-4 first:pl-6 last:pr-6 py-2.5" /></tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="t in taxRates" :key="t.id">
                  <td class="px-4 first:pl-6 last:pr-6 py-2.5 font-medium">{{ t.name }}</td>
                  <td class="px-4 first:pl-6 last:pr-6 py-2.5 font-mono text-xs">{{ t.code }}</td>
                  <td class="px-4 first:pl-6 last:pr-6 py-2.5">{{ taxKindLabel[t.kind] ?? t.kind }}</td>
                  <td class="px-4 first:pl-6 last:pr-6 py-2.5 text-right tabular">{{ formatNumber(t.rate) }}%</td>
                  <td class="px-4 first:pl-6 last:pr-6 py-2.5 text-right space-x-1">
                    <UBadge v-if="t.isDefault" color="primary" variant="subtle" label="Default" />
                    <UBadge v-if="!t.isActive" color="neutral" variant="subtle" label="Inactive" />
                  </td>
                </tr>
              </tbody>
            </table>
          </UCard>
        </template>

        <template v-else>
          <p class="text-sm text-muted">Every document gets the next number in its sequence when it is saved. Numbers are never reused, so the counter can only move forward.</p>
          <UCard :ui="{ body: 'p-0 sm:p-0' }">
            <ul class="divide-y divide-default">
              <li v-for="s in sequences" :key="s.id" class="flex items-center gap-3 px-4 py-3">
                <div class="flex-1 min-w-0">
                  <p class="text-sm font-medium text-highlighted">{{ s.label }}</p>
                  <p class="text-xs text-muted">Next: <span class="font-mono text-default">{{ s.preview }}</span></p>
                </div>
                <UButton v-if="canManage" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="`Edit ${s.label} numbering`" @click="editSequence(s)" />
              </li>
            </ul>
          </UCard>
        </template>
      </div>

      <UModal :open="!!editingSeq" :title="`${editingSeq?.label ?? ''} numbering`" @update:open="(v) => { if (!v) editingSeq = null }">
        <template #body>
          <div class="grid gap-4 sm:grid-cols-3">
            <UFormField label="Prefix"><UInput v-model="seqDraft.prefix" class="w-full uppercase font-mono" /></UFormField>
            <UFormField label="Next number"><UInput v-model.number="seqDraft.nextNumber" type="number" :min="editingSeq?.nextNumber" class="w-full" /></UFormField>
            <UFormField label="Digits"><UInput v-model.number="seqDraft.padding" type="number" min="1" max="10" class="w-full" /></UFormField>
          </div>
          <p class="mt-4 text-sm">Next document: <span class="font-mono font-semibold">{{ seqPreview }}</span></p>
          <p v-if="seqError" class="mt-2 text-sm text-error" role="alert">{{ seqError }}</p>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton color="neutral" variant="ghost" label="Cancel" @click="editingSeq = null" />
            <UButton :loading="savingSeq" label="Save numbering" @click="saveSequence" />
          </div>
        </template>
      </UModal>
    </template>
  </AppPage>
</template>
