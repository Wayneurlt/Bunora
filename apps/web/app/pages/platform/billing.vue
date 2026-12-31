<script setup lang="ts">
import { SUBSCRIPTION_PAYMENT_METHOD_LABELS, SUBSCRIPTION_STATE_LABELS, SUBSCRIPTION_STATES } from '@bunora/shared';
import { SUBSCRIPTION_STATE_COLORS, type PlatformBilling, type PlatformPlan } from '~/types/platform';

definePageMeta({ platformAdmin: true });
useHead({ title: 'Plans & payments · Platform · Bunora' });

const api = useApi();
const toast = useToast();
const { data: billing, refresh: refreshBilling } = useAsyncData('platform-billing', () => api<PlatformBilling>('/platform/billing'));
const { data: plans, refresh: refreshPlans } = useAsyncData('platform-plans', () => api<PlatformPlan[]>('/platform/plans'));

const monthLabel = (ym: string, long = false) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-KE', { month: long ? 'long' : 'short', year: long ? 'numeric' : undefined, timeZone: 'UTC' });
const receivedPoints = computed(() => (billing.value?.months ?? []).map((m) => ({
  key: m.month, label: monthLabel(m.month), title: monthLabel(m.month, true), value: Number(m.total), detail: `${m.count} payment${m.count === 1 ? '' : 's'}`,
})));
const receivedTable = ref(false);
const money = (v: number, compact?: boolean) => formatMoney(v, 'KES', { compact });

/* Add or edit a plan */
const planOpen = ref(false);
const editing = ref<PlatformPlan | null>(null);
const form = reactive({ name: '', monthlyPrice: '', description: '', isActive: true });
const saving = ref(false);
const fieldErrors = ref<Record<string, string>>({});
function openPlan(p: PlatformPlan | null) {
  editing.value = p;
  form.name = p?.name ?? '';
  form.monthlyPrice = p?.monthlyPrice ?? '';
  form.description = p?.description ?? '';
  form.isActive = p?.isActive ?? true;
  fieldErrors.value = {};
  planOpen.value = true;
}
async function savePlan() {
  if (saving.value) return;
  saving.value = true;
  fieldErrors.value = {};
  try {
    const body = { name: form.name, monthlyPrice: String(form.monthlyPrice), description: form.description || undefined, isActive: form.isActive };
    if (editing.value) await api(`/platform/plans/${editing.value.id}`, { method: 'PUT', body });
    else await api('/platform/plans', { method: 'POST', body });
    toast.add({ title: editing.value ? 'Plan updated' : 'Plan created', color: 'success' });
    planOpen.value = false;
    await Promise.all([refreshPlans(), refreshBilling()]);
  } catch (e) {
    const err = toApiError(e);
    fieldErrors.value = (err.fieldErrors as Record<string, string>) ?? {};
    toast.add({ title: 'Could not save the plan', description: err.message, color: 'error' });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Plans & payments" description="Plans, trials and payments. Payments are entered by hand once the money is received; Bunora does not collect money.">
        <template #right>
          <UButton icon="i-lucide-plus" label="New plan" @click="openPlan(null)" />
        </template>
      </PageHeader>
    </template>
    <template #body>
      <div class="grid gap-3 grid-cols-2 xl:grid-cols-4">
        <StatTile label="Received this month" icon="i-lucide-banknote" :loading="!billing" :value="billing ? formatMoney(billing.receivedThisMonth) : ''" hint="Payments recorded, voids excluded" />
        <StatTile label="Monthly value of paid-up businesses" icon="i-lucide-repeat" :loading="!billing" :value="billing ? formatMoney(billing.paidUpMonthlyValue) : ''" :hint="billing ? `${billing.counts.PAID + billing.counts.DUE_SOON} paid up` : undefined" />
        <StatTile label="Overdue" icon="i-lucide-circle-alert" :loading="!billing" :value="billing ? formatNumber(billing.counts.OVERDUE) : ''" :tone="billing?.counts.OVERDUE ? 'critical' : 'default'" :hint="billing ? `${billing.counts.DUE_SOON} due within 7 days` : undefined" />
        <StatTile label="On trial" icon="i-lucide-hourglass" :loading="!billing" :value="billing ? formatNumber(billing.counts.TRIAL) : ''" :hint="billing ? `${billing.trialsEnding.length} ending within 7 days · ${billing.counts.NO_PLAN} with no plan` : undefined" />
      </div>

      <div class="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start">
        <SectionCard title="Needs attention" icon="i-lucide-bell" description="Overdue first, then due within 7 days and trials ending. Active businesses only.">
          <USkeleton v-if="!billing" class="h-40" />
          <UEmpty v-else-if="!billing.attention.length && !billing.trialsEnding.length" icon="i-lucide-circle-check" title="All paid up" size="sm" />
          <ul v-else class="-mx-5 sm:-mx-6 divide-y divide-default border-t border-default">
            <li v-for="r in [...billing.attention, ...billing.trialsEnding]" :key="r.id">
              <NuxtLink :to="`/platform/businesses/${r.id}`" class="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 sm:px-6 py-3 hover:bg-elevated/50">
                <span class="flex-1 min-w-48">
                  <span class="block text-sm font-medium text-highlighted">{{ r.name }}</span>
                  <span class="block text-xs text-muted">{{ r.phone }} · {{ r.email }}</span>
                </span>
                <span class="text-xs text-muted text-right">
                  {{ r.plan ?? 'No plan' }}<template v-if="r.monthlyPrice"> · {{ formatMoney(r.monthlyPrice) }}/month</template><br />
                  <template v-if="r.state === 'OVERDUE'">{{ r.daysLate !== null ? `${r.daysLate} day${r.daysLate === 1 ? '' : 's'} overdue` : 'No trial or payment yet' }}</template>
                  <template v-else-if="r.state === 'DUE_SOON'">Paid until {{ formatDate(r.paidUntil) }}</template>
                  <template v-else>Trial ends {{ formatDate(r.trialEndsAt) }}</template>
                </span>
                <UBadge :color="SUBSCRIPTION_STATE_COLORS[r.state]" variant="subtle" size="sm" :label="r.state === 'TRIAL' ? 'Trial ending' : SUBSCRIPTION_STATE_LABELS[r.state]" />
              </NuxtLink>
            </li>
          </ul>
        </SectionCard>

        <SectionCard title="Money received" icon="i-lucide-banknote" description="Subscription payments recorded each month, by date received.">
          <template #actions><UButton color="neutral" variant="ghost" size="xs" :icon="receivedTable ? 'i-lucide-chart-column' : 'i-lucide-table'" :label="receivedTable ? 'Chart' : 'Table'" @click="receivedTable = !receivedTable" /></template>
          <USkeleton v-if="!billing" class="h-56" />
          <MonthBars v-else :points="receivedPoints" :unit="['payment', 'payments']" aria-label="Subscription money received by month" :format="money" :table="receivedTable" />
        </SectionCard>
      </div>

      <div class="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start">
        <SectionCard title="Plans" icon="i-lucide-layers" description="What businesses are asked to pay each month.">
          <USkeleton v-if="!plans" class="h-32" />
          <UEmpty v-else-if="!plans.length" icon="i-lucide-layers" title="No plans yet" description="Create a plan, then put businesses on it from their page." size="sm">
            <template #actions><UButton icon="i-lucide-plus" label="New plan" size="sm" @click="openPlan(null)" /></template>
          </UEmpty>
          <ul v-else class="-mx-5 sm:-mx-6 divide-y divide-default border-t border-default">
            <li v-for="p in plans" :key="p.id" class="flex flex-wrap items-center gap-3 px-5 sm:px-6 py-3">
              <div class="flex-1 min-w-48">
                <p class="text-sm font-medium text-highlighted flex items-center gap-2">{{ p.name }}<UBadge v-if="!p.isActive" color="neutral" variant="subtle" size="sm" label="Not offered" /></p>
                <p class="text-xs text-muted">{{ p.description || 'No description' }}</p>
              </div>
              <div class="text-right">
                <p class="text-sm font-semibold tabular text-highlighted">{{ formatMoney(p.monthlyPrice) }}<span class="text-xs font-normal text-muted"> / month</span></p>
                <p class="text-xs text-muted">{{ p.businessCount }} business{{ p.businessCount === 1 ? '' : 'es' }}</p>
              </div>
              <UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-pencil" aria-label="Edit plan" @click="openPlan(p)" />
            </li>
          </ul>
        </SectionCard>

        <SectionCard title="Latest payments" icon="i-lucide-list">
          <USkeleton v-if="!billing" class="h-32" />
          <UEmpty v-else-if="!billing.recentPayments.length" icon="i-lucide-banknote" title="No payments recorded yet" description="Record a payment from a business's page." size="sm" />
          <ul v-else class="-mx-5 sm:-mx-6 divide-y divide-default border-t border-default">
            <li v-for="p in billing.recentPayments" :key="p.id">
              <NuxtLink :to="`/platform/businesses/${p.business.id}`" class="flex items-center gap-3 px-5 sm:px-6 py-2.5 hover:bg-elevated/50">
                <span class="flex-1 min-w-0">
                  <span class="block text-sm text-highlighted truncate">{{ p.business.name }}</span>
                  <span class="block text-xs text-muted">{{ formatDate(p.paidAt) }} · {{ SUBSCRIPTION_PAYMENT_METHOD_LABELS[p.method] }}<template v-if="p.reference"> · {{ p.reference }}</template> · {{ p.months }} month{{ p.months === 1 ? '' : 's' }}</span>
                </span>
                <span class="text-sm font-medium tabular text-highlighted">{{ formatMoney(p.amount) }}</span>
              </NuxtLink>
            </li>
          </ul>
        </SectionCard>
      </div>

      <p v-if="billing" class="text-xs text-muted px-1">
        Active businesses by state:
        <template v-for="(s, i) in SUBSCRIPTION_STATES" :key="s">{{ i ? ' · ' : '' }}{{ SUBSCRIPTION_STATE_LABELS[s] }} {{ billing.counts[s] }}</template>
      </p>

      <UModal v-model:open="planOpen" :title="editing ? `Edit ${editing.name}` : 'New plan'" :description="editing ? 'A new price applies to payments recorded from now on. Payments already recorded keep their amounts.' : undefined">
        <template #body>
          <div class="space-y-4">
            <UFormField label="Name" :error="fieldErrors.name" required>
              <UInput v-model="form.name" class="w-full" maxlength="60" placeholder="e.g. Standard" />
            </UFormField>
            <UFormField label="Monthly price (KES)" :error="fieldErrors.monthlyPrice" required>
              <UInput v-model="form.monthlyPrice" inputmode="decimal" class="w-full tabular" placeholder="0.00" />
            </UFormField>
            <UFormField label="Description" hint="Optional">
              <UTextarea v-model="form.description" :rows="2" maxlength="240" class="w-full" placeholder="e.g. Up to 3 branches" />
            </UFormField>
            <USwitch v-model="form.isActive" label="Offered to businesses" description="Turn off to stop putting new businesses on this plan. Businesses already on it stay." />
          </div>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton color="neutral" variant="ghost" label="Cancel" @click="planOpen = false" />
            <UButton :loading="saving" :disabled="!form.name || !form.monthlyPrice" :label="editing ? 'Save' : 'Create plan'" @click="savePlan" />
          </div>
        </template>
      </UModal>
    </template>
  </AppPage>
</template>
