<script setup lang="ts">
import type { FormSubmitEvent, StepperItem } from '@nuxt/ui';
import {
  BUSINESS_TYPES, BUSINESS_TYPE_LABELS, MONTHS,
  businessProfileSchema, ownerAccountSchema, primaryBranchSchema, registerBusinessSchema, taxSetupSchema,
} from '@bunora/shared';

definePageMeta({ layout: 'auth', public: true });
useHead({ title: 'Set up your business · Bunora' });

const session = useSessionStore();
const toast = useToast();

const steps: StepperItem[] = [
  { title: 'You', description: 'Owner account', icon: 'i-lucide-user-round' },
  { title: 'Business', description: 'Profile & contacts', icon: 'i-lucide-building-2' },
  { title: 'Tax & finance', description: 'VAT, currency, year', icon: 'i-lucide-receipt-text' },
  { title: 'First branch', description: 'Main location', icon: 'i-lucide-store' },
  { title: 'Review', description: 'Confirm & create', icon: 'i-lucide-check-check' },
];
const step = ref(0);
const created = ref(false);
const submitting = ref(false);

const state = reactive({
  owner: { fullName: '', email: '', phone: '', password: '' },
  business: {
    name: '', legalName: '', businessType: 'RETAIL_WHOLESALE' as (typeof BUSINESS_TYPES)[number], registrationNumber: '',
    address: '', city: '', phone: '', email: '', vatRegistered: true, kraPin: '', currency: 'KES', financialYearStartMonth: 1,
  },
  tax: { pricesIncludeTax: true, standardVatRate: '16' },
  branch: { name: '', code: '', address: '', phone: '' },
});

const profileStep = businessProfileSchema.pick({ name: true, legalName: true, businessType: true, registrationNumber: true, address: true, city: true, phone: true, email: true });
const financeStep = businessProfileSchema
  .pick({ vatRegistered: true, kraPin: true, currency: true, financialYearStartMonth: true })
  .refine((v) => !v.vatRegistered || !!v.kraPin, { message: 'A VAT-registered business must provide its KRA PIN', path: ['kraPin'] });

const businessTypeItems = BUSINESS_TYPES.map((t) => ({ label: BUSINESS_TYPE_LABELS[t], value: t }));
const monthItems = MONTHS.map((m, i) => ({ label: m, value: i + 1 }));
const currencyItems = [
  { label: 'Kenyan Shilling (KES)', value: 'KES' },
  { label: 'Ugandan Shilling (UGX)', value: 'UGX' },
  { label: 'Tanzanian Shilling (TZS)', value: 'TZS' },
  { label: 'US Dollar (USD)', value: 'USD' },
];

// Suggest a branch name/code from the town once the business step is done.
watch(step, (s) => {
  if (s === 3 && !state.branch.name && state.business.city) {
    state.branch.name = `${state.business.city} Main`;
    state.branch.code = state.business.city.replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase() || 'HQ';
  }
});

const next = () => { step.value = Math.min(step.value + 1, steps.length - 1); };
const back = () => { step.value = Math.max(step.value - 1, 0); };

const forms = { 0: useTemplateRef('f0'), 1: useTemplateRef('f1'), 2: useTemplateRef('f2'), 3: useTemplateRef('f3') } as const;

function clean<T extends Record<string, unknown>>(o: T) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '')) as T;
}

async function create(_e?: FormSubmitEvent<unknown>) {
  if (submitting.value) return;
  const payload = { owner: state.owner, business: clean(state.business), tax: state.tax, branch: clean(state.branch) };
  const parsed = registerBusinessSchema.safeParse(payload);
  if (!parsed.success) {
    toast.add({ title: 'Some details need attention', description: parsed.error.issues[0]?.message, color: 'warning' });
    return;
  }
  submitting.value = true;
  try {
    await useApi()('/onboarding/register', { method: 'POST', body: payload });
    await session.fetchMe();
    created.value = true;
  } catch (e) {
    const err = toApiError(e);
    const field = Object.keys(err.fieldErrors ?? {})[0] ?? '';
    const target = field.startsWith('owner.') ? 0 : field.startsWith('branch.') ? 3 : ['business.kraPin', 'business.vatRegistered', 'business.currency', 'business.financialYearStartMonth'].includes(field) || field.startsWith('tax.') ? 2 : field.startsWith('business.') ? 1 : null;
    if (target !== null) {
      step.value = target;
      await nextTick();
      const prefix = field.split('.')[0] + '.';
      applyFieldErrors(forms[target as 0 | 1 | 2 | 3].value as never, err, prefix === 'tax.' ? 'tax.' : prefix);
    }
    toast.add({ title: 'Could not create your business', description: err.message, color: 'error' });
  } finally {
    submitting.value = false;
  }
}

const review = computed(() => [
  { label: 'Owner', value: `${state.owner.fullName} · ${state.owner.email}` },
  { label: 'Business', value: `${state.business.name} · ${BUSINESS_TYPE_LABELS[state.business.businessType]}` },
  { label: 'Location', value: `${state.business.address}, ${state.business.city}` },
  { label: 'KRA PIN', value: state.business.kraPin || 'Not provided' },
  { label: 'VAT', value: state.business.vatRegistered ? `Registered · standard rate ${state.tax.standardVatRate}% · prices ${state.tax.pricesIncludeTax ? 'include' : 'exclude'} VAT` : 'Not VAT registered' },
  { label: 'Currency & year', value: `${state.business.currency} · financial year starts in ${MONTHS[state.business.financialYearStartMonth - 1]}` },
  { label: 'First branch', value: `${state.branch.name} (${state.branch.code.toUpperCase()})` },
]);
</script>

<template>
  <div class="w-full max-w-2xl space-y-5 sm:space-y-7">
    <template v-if="!created">
      <div class="space-y-1.5">
        <h1 class="text-2xl sm:text-[1.7rem] font-semibold tracking-tight text-highlighted">Set up your business</h1>
        <p class="text-sm text-muted">Five short steps. We create your branches, roles, chart of accounts and tax setup for you.</p>
      </div>

      <!-- Phones: a compact progress bar instead of five squeezed step labels. -->
      <div class="md:hidden">
        <div class="flex items-center justify-between gap-3 text-sm">
          <span class="flex items-center gap-2 font-medium text-highlighted"><UIcon :name="steps[step]!.icon!" class="size-4 text-primary" />{{ steps[step]!.title }}<span class="font-normal text-muted">· {{ steps[step]!.description }}</span></span>
          <span class="shrink-0 text-muted tabular">Step {{ step + 1 }} of {{ steps.length }}</span>
        </div>
        <div class="mt-2.5 grid grid-cols-5 gap-1.5" role="progressbar" :aria-valuenow="step + 1" aria-valuemin="1" :aria-valuemax="steps.length" :aria-label="`Step ${step + 1} of ${steps.length}`">
          <span v-for="(_, i) in steps" :key="i" class="h-1.5 rounded-full transition-colors" :class="i <= step ? 'bg-primary' : 'bg-accented'" />
        </div>
      </div>
      <UStepper v-model="step" :items="steps" size="sm" disabled class="w-full hidden md:block" />

      <div class="pt-5 sm:pt-6 border-t border-default">
        <!-- Step 1: owner -->
        <UForm v-if="step === 0" ref="f0" :schema="ownerAccountSchema" :state="state.owner" class="grid gap-5 sm:grid-cols-2" @submit="next">
          <UFormField label="Full name" name="fullName" required class="sm:col-span-2">
            <UInput v-model="state.owner.fullName" autocomplete="name" placeholder="e.g. Achieng Odhiambo" class="w-full" />
          </UFormField>
          <UFormField label="Email" name="email" required help="You will sign in with this email.">
            <UInput v-model="state.owner.email" type="email" autocomplete="email" class="w-full" />
          </UFormField>
          <UFormField label="Phone" name="phone" required>
            <UInput v-model="state.owner.phone" type="tel" autocomplete="tel" placeholder="0712 345 678" class="w-full" />
          </UFormField>
          <UFormField label="Password" name="password" required help="At least 8 characters with letters and numbers." class="sm:col-span-2">
            <PasswordInput v-model="state.owner.password" autocomplete="new-password" />
          </UFormField>
          <div class="sm:col-span-2 flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-between sm:gap-3">
            <UButton to="/login" color="neutral" variant="ghost" label="I already have an account" class="justify-center" />
            <UButton type="submit" size="lg" label="Continue" trailing-icon="i-lucide-arrow-right" class="justify-center" />
          </div>
        </UForm>

        <!-- Step 2: business profile -->
        <UForm v-else-if="step === 1" ref="f1" :schema="profileStep" :state="state.business" class="grid gap-5 sm:grid-cols-2" @submit="next">
          <UFormField label="Trading name" name="name" required>
            <UInput v-model="state.business.name" placeholder="e.g. Mwangaza Traders" class="w-full" />
          </UFormField>
          <UFormField label="Business type" name="businessType" required>
            <USelect v-model="state.business.businessType" :items="businessTypeItems" value-key="value" class="w-full" />
          </UFormField>
          <UFormField label="Registered name" name="legalName" hint="Optional">
            <UInput v-model="state.business.legalName" placeholder="e.g. Mwangaza Traders Ltd" class="w-full" />
          </UFormField>
          <UFormField label="Registration number" name="registrationNumber" hint="Optional">
            <UInput v-model="state.business.registrationNumber" placeholder="e.g. PVT-2X3Y4Z" class="w-full" />
          </UFormField>
          <UFormField label="Physical address" name="address" required>
            <UInput v-model="state.business.address" placeholder="Building, street" class="w-full" />
          </UFormField>
          <UFormField label="Town / city" name="city" required>
            <UInput v-model="state.business.city" placeholder="e.g. Nakuru" class="w-full" />
          </UFormField>
          <UFormField label="Business phone" name="phone" required>
            <UInput v-model="state.business.phone" type="tel" placeholder="0722 000 000" class="w-full" />
          </UFormField>
          <UFormField label="Business email" name="email" required help="Printed on invoices and receipts.">
            <UInput v-model="state.business.email" type="email" class="w-full" />
          </UFormField>
          <div class="sm:col-span-2 flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-between sm:gap-3">
            <UButton color="neutral" variant="ghost" icon="i-lucide-arrow-left" label="Back" class="justify-center" @click="back" />
            <UButton type="submit" size="lg" label="Continue" trailing-icon="i-lucide-arrow-right" class="justify-center" />
          </div>
        </UForm>

        <!-- Step 3: tax & finance -->
        <UForm v-else-if="step === 2" ref="f2" :schema="financeStep" :state="state.business" class="grid gap-5 sm:grid-cols-2" @submit="next">
          <UFormField name="vatRegistered" class="sm:col-span-2">
            <USwitch v-model="state.business.vatRegistered" label="This business is registered for VAT" description="VAT will be charged on taxable sales and claimed on purchases." />
          </UFormField>
          <UFormField label="KRA PIN" name="kraPin" :required="state.business.vatRegistered" help="Format: P051234567Q">
            <UInput v-model="state.business.kraPin" class="w-full uppercase font-mono" placeholder="P051234567Q" />
          </UFormField>
          <UFormField v-if="state.business.vatRegistered" label="Standard VAT rate (%)" name="standardVatRate" :error="taxSetupSchema.shape.standardVatRate.safeParse(state.tax.standardVatRate).success ? undefined : 'Enter a rate between 0 and 100'">
            <UInput v-model="state.tax.standardVatRate" inputmode="decimal" class="w-full" />
          </UFormField>
          <UFormField v-if="state.business.vatRegistered" name="pricesIncludeTax" class="sm:col-span-2">
            <USwitch v-model="state.tax.pricesIncludeTax" label="Selling prices include VAT" description="Most retail shops quote VAT-inclusive prices. You can change this later." />
          </UFormField>
          <UFormField label="Currency" name="currency" required>
            <USelect v-model="state.business.currency" :items="currencyItems" value-key="value" class="w-full" />
          </UFormField>
          <UFormField label="Financial year starts" name="financialYearStartMonth" required>
            <USelect v-model="state.business.financialYearStartMonth" :items="monthItems" value-key="value" class="w-full" />
          </UFormField>
          <UAlert class="sm:col-span-2" color="neutral" variant="subtle" icon="i-lucide-info" description="Bunora records invoices and tax summaries for your records. It is not yet connected to KRA eTIMS — confirm tax rates with your tax adviser before relying on them for filing." />
          <div class="sm:col-span-2 flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-between sm:gap-3">
            <UButton color="neutral" variant="ghost" icon="i-lucide-arrow-left" label="Back" class="justify-center" @click="back" />
            <UButton type="submit" size="lg" label="Continue" trailing-icon="i-lucide-arrow-right" class="justify-center" />
          </div>
        </UForm>

        <!-- Step 4: branch -->
        <UForm v-else-if="step === 3" ref="f3" :schema="primaryBranchSchema" :state="state.branch" class="grid gap-5 sm:grid-cols-2" @submit="next">
          <UFormField label="Branch name" name="name" required>
            <UInput v-model="state.branch.name" placeholder="e.g. Nakuru Main" class="w-full" />
          </UFormField>
          <UFormField label="Branch code" name="code" required help="Short code used on documents, e.g. NKR.">
            <UInput v-model="state.branch.code" class="w-full uppercase font-mono" maxlength="12" />
          </UFormField>
          <UFormField label="Branch address" name="address" hint="Optional" class="sm:col-span-2">
            <UInput v-model="state.branch.address" placeholder="Defaults to the business address" class="w-full" />
          </UFormField>
          <p class="sm:col-span-2 text-sm text-muted">
            We'll create a <strong class="text-default">shop floor</strong> and a <strong class="text-default">store room</strong> for this branch, plus a till, cash safe and petty cash account. You can add more branches and warehouses later.
          </p>
          <div class="sm:col-span-2 flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-between sm:gap-3">
            <UButton color="neutral" variant="ghost" icon="i-lucide-arrow-left" label="Back" class="justify-center" @click="back" />
            <UButton type="submit" size="lg" label="Review" trailing-icon="i-lucide-arrow-right" class="justify-center" />
          </div>
        </UForm>

        <!-- Step 5: review -->
        <div v-else class="space-y-6">
          <dl class="divide-y divide-default">
            <div v-for="r in review" :key="r.label" class="grid sm:grid-cols-3 gap-0.5 sm:gap-1 py-3 first:pt-0">
              <dt class="text-sm text-muted">{{ r.label }}</dt>
              <dd class="sm:col-span-2 text-sm font-medium text-highlighted">{{ r.value }}</dd>
            </div>
          </dl>
          <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between sm:gap-3">
            <UButton color="neutral" variant="ghost" icon="i-lucide-arrow-left" label="Back" class="justify-center" @click="back" />
            <UButton :loading="submitting" size="lg" class="justify-center" icon="i-lucide-sparkles" label="Create my business" @click="create()" />
          </div>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="space-y-2">
        <UBadge color="success" variant="subtle" icon="i-lucide-check" label="Business created" />
        <h1 class="text-2xl font-bold tracking-tight text-highlighted">Karibu, {{ state.owner.fullName.split(' ')[0] }}!</h1>
        <p class="text-sm text-muted">{{ state.business.name }} is ready. Add your logo now so it appears on receipts and invoices, or do it later in Settings.</p>
      </div>
      <div class="pt-5 sm:pt-6 border-t border-default">
        <LogoUploader @uploaded="navigateTo('/')" />
      </div>
      <div class="flex sm:justify-end">
        <UButton to="/" size="lg" label="Go to my dashboard" trailing-icon="i-lucide-arrow-right" class="w-full sm:w-auto justify-center" />
      </div>
    </template>
  </div>
</template>
