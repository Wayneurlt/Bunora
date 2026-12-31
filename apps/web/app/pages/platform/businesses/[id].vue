<script setup lang="ts">
import { BUSINESS_TYPE_LABELS, SUBSCRIPTION_PAYMENT_METHODS, SUBSCRIPTION_PAYMENT_METHOD_LABELS, SUBSCRIPTION_STATE_LABELS, type SubscriptionPaymentMethod } from '@bunora/shared';
import { SUBSCRIPTION_STATE_COLORS, type PlatformBusinessDetail, type PlatformPlan, type SubscriptionDetail, type SubscriptionPayment } from '~/types/platform';

definePageMeta({ platformAdmin: true });

const route = useRoute();
const api = useApi();
const toast = useToast();
const id = computed(() => String(route.params.id));

const { data: b, error, refresh } = useAsyncData(() => `platform-business-${id.value}`, () => api<PlatformBusinessDetail>(`/platform/businesses/${id.value}`));
const { data: sub, refresh: refreshSub } = useAsyncData(() => `platform-sub-${id.value}`, () => api<SubscriptionDetail>(`/platform/businesses/${id.value}/subscription`));
const { data: plans } = useAsyncData('platform-plans', () => api<PlatformPlan[]>('/platform/plans'));
useHead(() => ({ title: `${b.value?.name ?? 'Business'} · Platform · Bunora` }));

const today = computed(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date()));
const isLocked = (u: { lockedUntil: string | null }) => !!u.lockedUntil && new Date(u.lockedUntil) > new Date();

/* Suspend / reactivate */
const statusTarget = ref<PlatformBusinessDetail | null>(null);

/* Temporary password and unlock */
const resetTarget = ref<{ id: string; fullName: string } | null>(null);
async function unlock(u: { id: string; fullName: string }) {
  try {
    await api(`/platform/users/${u.id}/unlock`, { method: 'POST' });
    toast.add({ title: `${u.fullName} can sign in again`, color: 'success' });
    await refresh();
  } catch (e) {
    toast.add({ title: 'Could not unlock', description: toApiError(e).message, color: 'error' });
  }
}

/* Plan and trial */
const planOpen = ref(false);
const NO_PLAN = 'none';
const planState = reactive({ planId: NO_PLAN, trialEndsAt: '', notes: '' });
const planSaving = ref(false);
const planItems = computed(() => [
  { label: 'No plan', value: NO_PLAN },
  ...(plans.value ?? []).filter((p) => p.isActive || p.id === sub.value?.planId).map((p) => ({ label: `${p.name} · ${formatMoney(p.monthlyPrice)} a month`, value: p.id })),
]);
function openPlan() {
  planState.planId = sub.value?.planId ?? NO_PLAN;
  planState.trialEndsAt = sub.value?.trialEndsAt ?? '';
  planState.notes = sub.value?.notes ?? '';
  planOpen.value = true;
}
async function savePlan() {
  if (planSaving.value) return;
  planSaving.value = true;
  try {
    await api(`/platform/businesses/${id.value}/subscription`, { method: 'PUT', body: { planId: planState.planId === NO_PLAN ? null : planState.planId, trialEndsAt: planState.trialEndsAt || null, notes: planState.notes || undefined } });
    toast.add({ title: 'Plan saved', color: 'success' });
    planOpen.value = false;
    await Promise.all([refreshSub(), refresh()]);
  } catch (e) {
    toast.add({ title: 'Could not save the plan', description: toApiError(e).message, color: 'error' });
  } finally {
    planSaving.value = false;
  }
}

/* Record a payment */
const payOpen = ref(false);
const pay = reactive({ amount: '', months: 1, paidAt: '', method: 'MPESA' as SubscriptionPaymentMethod, reference: '' });
const paySaving = ref(false);
const methodItems = SUBSCRIPTION_PAYMENT_METHODS.map((m) => ({ label: SUBSCRIPTION_PAYMENT_METHOD_LABELS[m], value: m }));
function openPay() {
  pay.months = 1;
  pay.amount = sub.value?.plan?.monthlyPrice ?? '';
  pay.paidAt = today.value;
  pay.method = 'MPESA';
  pay.reference = '';
  payOpen.value = true;
}
watch(() => pay.months, (m) => {
  const price = Number(sub.value?.plan?.monthlyPrice ?? 0);
  if (price > 0 && m > 0) pay.amount = (price * m).toFixed(2);
});
/** What the payment will cover, worked out the same way the server does. */
const payCovers = computed(() => {
  if (!pay.paidAt || !pay.months) return null;
  const from = sub.value?.paidUntil && sub.value.paidUntil >= pay.paidAt ? shiftDays(sub.value.paidUntil, 1) : pay.paidAt;
  return { from, to: shiftDays(shiftMonths(from, pay.months), -1) };
});
function shiftDays(ymd: string, days: number) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function shiftMonths(ymd: string, months: number) {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}
async function savePay() {
  if (paySaving.value) return;
  paySaving.value = true;
  try {
    const res = await api<{ paidUntil: string }>(`/platform/businesses/${id.value}/payments`, {
      method: 'POST', body: { amount: String(pay.amount), months: pay.months, paidAt: pay.paidAt, method: pay.method, reference: pay.reference || undefined },
    });
    toast.add({ title: 'Payment recorded', description: `Paid until ${formatDate(res.paidUntil)}.`, color: 'success' });
    payOpen.value = false;
    await refreshSub();
  } catch (e) {
    toast.add({ title: 'Could not record the payment', description: toApiError(e).message, color: 'error' });
  } finally {
    paySaving.value = false;
  }
}

/* Void the latest payment */
const voidTarget = ref<SubscriptionPayment | null>(null);
const voidReason = ref('');
const voiding = ref(false);
async function saveVoid() {
  const p = voidTarget.value;
  if (!p || voiding.value) return;
  voiding.value = true;
  try {
    await api(`/platform/businesses/${id.value}/payments/${p.id}/void`, { method: 'POST', body: { reason: voidReason.value } });
    toast.add({ title: 'Payment voided', color: 'success' });
    voidTarget.value = null;
    voidReason.value = '';
    await refreshSub();
  } catch (e) {
    toast.add({ title: 'Could not void the payment', description: toApiError(e).message, color: 'error' });
  } finally {
    voiding.value = false;
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader :title="b?.name ?? 'Business'" :description="b ? `${BUSINESS_TYPE_LABELS[b.businessType]} · ${b.city} · on Bunora since ${formatDate(b.createdAt)}` : undefined">
        <template #leading>
          <UButton to="/platform/businesses" color="neutral" variant="ghost" icon="i-lucide-arrow-left" aria-label="Back to businesses" class="bg-default mb-2" />
        </template>
        <template #right>
          <UBadge v-if="b" :color="b.status === 'ACTIVE' ? 'success' : 'error'" variant="subtle" :label="b.status === 'ACTIVE' ? 'Active' : 'Suspended'" />
          <UButton v-if="b" :color="b.status === 'ACTIVE' ? 'error' : 'success'" variant="soft" :icon="b.status === 'ACTIVE' ? 'i-lucide-ban' : 'i-lucide-rotate-ccw'" :label="b.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'" @click="statusTarget = b" />
        </template>
      </PageHeader>
    </template>
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="toApiError(error).message" />
      <template v-else>
        <UAlert v-if="b?.status === 'SUSPENDED'" color="error" variant="subtle" icon="i-lucide-ban" title="This business is suspended" :description="b.statusReason ?? 'No reason was given.'" />

        <div class="grid gap-3 grid-cols-2 xl:grid-cols-4">
          <StatTile
            label="Subscription" :loading="!sub" icon="i-lucide-receipt"
            :value="sub ? SUBSCRIPTION_STATE_LABELS[sub.state] : ''"
            :hint="sub?.paidUntil ? `Paid until ${formatDate(sub.paidUntil)}` : sub?.trialEndsAt ? `Trial until ${formatDate(sub.trialEndsAt)}` : sub?.plan ? 'No payments yet' : 'Not on a plan'"
            :tone="sub?.state === 'OVERDUE' ? 'critical' : sub?.state === 'DUE_SOON' ? 'warning' : sub?.state === 'PAID' ? 'good' : 'default'"
          />
          <StatTile label="Last sign-in" :loading="!b" icon="i-lucide-log-in" :value="b?.usage.lastSignInAt ? timeAgo(b.usage.lastSignInAt) : 'Never'" :hint="b ? `${b.users.length} employee account${b.users.length === 1 ? '' : 's'}` : undefined" />
          <StatTile label="Sales in the last 30 days" :loading="!b" icon="i-lucide-shopping-cart" :value="b ? formatNumber(b.usage.sales30d) : ''" :hint="b?.usage.lastSaleAt ? `Last sale ${timeAgo(b.usage.lastSaleAt)}` : 'No sales recorded yet'" />
          <StatTile label="Products" :loading="!b" icon="i-lucide-package" :value="b ? formatNumber(b.usage.products) : ''" :hint="b ? `${formatNumber(b.usage.customers)} customers` : undefined" />
        </div>

        <div class="grid gap-5 xl:grid-cols-[minmax(0,1fr)_24rem] items-start">
          <div class="space-y-5 min-w-0">
            <!-- Subscription -->
            <SectionCard title="Plan and payments" icon="i-lucide-receipt" description="Payments are entered here by hand once the money has been received.">
              <template #actions>
                <div class="flex flex-wrap gap-2 justify-end">
                  <UButton color="neutral" variant="outline" size="sm" icon="i-lucide-pencil" label="Plan & trial" @click="openPlan" />
                  <UButton size="sm" icon="i-lucide-plus" label="Record payment" :disabled="!sub?.plan" @click="openPay" />
                </div>
              </template>
              <USkeleton v-if="!sub" class="h-24" />
              <template v-else>
                <dl class="grid gap-x-6 gap-y-3 sm:grid-cols-4 text-sm">
                  <div><dt class="text-muted">Plan</dt><dd class="font-medium text-highlighted">{{ sub.plan?.name ?? 'No plan' }}</dd></div>
                  <div><dt class="text-muted">Price</dt><dd class="font-medium text-highlighted tabular">{{ sub.plan ? `${formatMoney(sub.plan.monthlyPrice)} / month` : '—' }}</dd></div>
                  <div><dt class="text-muted">Trial until</dt><dd class="font-medium text-highlighted">{{ sub.trialEndsAt ? formatDate(sub.trialEndsAt) : '—' }}</dd></div>
                  <div>
                    <dt class="text-muted">Paid until</dt>
                    <dd class="font-medium text-highlighted flex items-center gap-2">
                      {{ sub.paidUntil ? formatDate(sub.paidUntil) : '—' }}
                      <UBadge :color="SUBSCRIPTION_STATE_COLORS[sub.state]" variant="subtle" size="sm" :label="SUBSCRIPTION_STATE_LABELS[sub.state]" />
                    </dd>
                  </div>
                </dl>
                <p v-if="sub.notes" class="mt-3 text-sm text-muted">{{ sub.notes }}</p>
                <p v-if="!sub.plan" class="mt-3 text-sm text-muted">Put the business on a plan before recording payments.</p>

                <div v-if="sub.payments.length" class="mt-5 -mx-5 sm:-mx-6 overflow-x-auto">
                  <table class="w-full text-sm min-w-[40rem]">
                    <thead class="text-xs text-muted text-left">
                      <tr class="border-y border-default">
                        <th class="font-medium py-2 pl-5 sm:pl-6">Paid on</th><th class="font-medium py-2">Covers</th><th class="font-medium py-2">Method</th>
                        <th class="font-medium py-2 text-right">Amount</th><th class="py-2 pr-5 sm:pr-6"><span class="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-default">
                      <tr v-for="p in sub.payments" :key="p.id" :class="p.voidedAt ? 'text-dimmed' : ''">
                        <td class="py-2.5 pl-5 sm:pl-6 whitespace-nowrap">{{ formatDate(p.paidAt) }}<span class="block text-xs text-muted">by {{ p.recordedBy ?? 'unknown' }}</span></td>
                        <td class="py-2.5 whitespace-nowrap">{{ formatDate(p.coversFrom) }} – {{ formatDate(p.coversTo) }}<span class="block text-xs text-muted">{{ p.months }} month{{ p.months === 1 ? '' : 's' }}<template v-if="p.plan"> · {{ p.plan.name }}</template></span></td>
                        <td class="py-2.5">{{ SUBSCRIPTION_PAYMENT_METHOD_LABELS[p.method] }}<span v-if="p.reference" class="block text-xs text-muted font-mono">{{ p.reference }}</span></td>
                        <td class="py-2.5 text-right tabular font-medium" :class="p.voidedAt ? 'line-through' : 'text-highlighted'">{{ formatMoney(p.amount) }}</td>
                        <td class="py-2.5 pr-5 sm:pr-6 text-right">
                          <UTooltip v-if="p.voidedAt" :text="`Voided by ${p.voidedBy ?? 'unknown'}: ${p.voidReason}`"><UBadge color="neutral" variant="subtle" size="sm" label="Void" /></UTooltip>
                          <UButton v-else-if="p.canVoid" color="error" variant="ghost" size="xs" label="Void" @click="voidTarget = p; voidReason = ''" />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </template>
            </SectionCard>

            <!-- Employees -->
            <SectionCard title="Employees" icon="i-lucide-users" :description="b ? `${b.users.length} account${b.users.length === 1 ? '' : 's'}` : undefined">
              <USkeleton v-if="!b" class="h-32" />
              <ul v-else class="-mx-5 sm:-mx-6 divide-y divide-default border-t border-default">
                <li v-for="u in b.users" :key="u.id" class="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 sm:px-6 py-3">
                  <div class="flex-1 min-w-56">
                    <p class="text-sm font-medium text-highlighted flex flex-wrap items-center gap-2">
                      {{ u.fullName }}
                      <UBadge v-if="u.isOwner" color="primary" variant="subtle" size="sm" label="Owner" />
                      <UBadge v-if="u.status !== 'ACTIVE'" color="error" variant="subtle" size="sm" label="Suspended" />
                      <UBadge v-if="isLocked(u)" color="warning" variant="subtle" size="sm" icon="i-lucide-lock" label="Locked" />
                      <UBadge v-if="u.mustChangePassword" color="neutral" variant="subtle" size="sm" label="Temporary password" />
                    </p>
                    <p class="text-xs text-muted">{{ u.email }}<template v-if="u.phone"> · {{ u.phone }}</template> · {{ u.roles.map((r) => r.name).join(', ') || 'No role' }}</p>
                  </div>
                  <span class="text-xs text-muted">{{ u.lastLoginAt ? `Signed in ${timeAgo(u.lastLoginAt)}` : 'Never signed in' }}</span>
                  <div class="flex gap-1.5">
                    <UButton v-if="isLocked(u)" color="warning" variant="soft" size="xs" icon="i-lucide-lock-open" label="Unlock" @click="unlock(u)" />
                    <UButton color="neutral" variant="outline" size="xs" icon="i-lucide-key-round" label="Reset password" @click="resetTarget = u" />
                  </div>
                </li>
              </ul>
            </SectionCard>
          </div>

          <div class="space-y-5 min-w-0">
            <SectionCard title="Business details" icon="i-lucide-building-2">
              <USkeleton v-if="!b" class="h-40" />
              <dl v-else class="space-y-3 text-sm">
                <div v-if="b.legalName"><dt class="text-muted">Registered name</dt><dd class="text-highlighted">{{ b.legalName }}</dd></div>
                <div><dt class="text-muted">Email</dt><dd><a :href="`mailto:${b.email}`" class="text-primary hover:underline break-all">{{ b.email }}</a></dd></div>
                <div><dt class="text-muted">Phone</dt><dd><a :href="`tel:${b.phone}`" class="text-primary hover:underline">{{ b.phone }}</a></dd></div>
                <div><dt class="text-muted">Address</dt><dd class="text-highlighted">{{ b.address }}, {{ b.city }}</dd></div>
                <div><dt class="text-muted">KRA PIN</dt><dd class="text-highlighted font-mono">{{ b.kraPin ?? '—' }}</dd></div>
                <div v-if="b.registrationNumber"><dt class="text-muted">Registration number</dt><dd class="text-highlighted">{{ b.registrationNumber }}</dd></div>
                <div><dt class="text-muted">VAT</dt><dd class="text-highlighted">{{ b.vatRegistered ? 'Registered for VAT' : 'Not registered for VAT' }}</dd></div>
              </dl>
            </SectionCard>

            <SectionCard title="Branches" icon="i-lucide-store" :description="b ? `${b.branches.length} branch${b.branches.length === 1 ? '' : 'es'}` : undefined">
              <USkeleton v-if="!b" class="h-20" />
              <ul v-else class="space-y-2.5 text-sm">
                <li v-for="br in b.branches" :key="br.id" class="flex items-center justify-between gap-3">
                  <span class="min-w-0">
                    <span class="font-medium text-highlighted">{{ br.name }}</span>
                    <span class="text-muted"> · {{ br.code }}<template v-if="br.city"> · {{ br.city }}</template></span>
                  </span>
                  <span class="flex gap-1">
                    <UBadge v-if="br.isHeadOffice" color="primary" variant="subtle" size="sm" label="Head office" />
                    <UBadge v-if="!br.isActive" color="neutral" variant="subtle" size="sm" label="Closed" />
                  </span>
                </li>
              </ul>
            </SectionCard>

            <SectionCard title="Account history" icon="i-lucide-history">
              <USkeleton v-if="!b" class="h-20" />
              <UEmpty v-else-if="!b.history.length" icon="i-lucide-history" title="Nothing yet" size="sm" />
              <ol v-else class="relative space-y-4 border-l border-default ml-1.5 pl-4">
                <li v-for="h in b.history" :key="h.id" class="relative text-sm">
                  <span class="absolute -left-[1.3rem] top-1.5 size-2 rounded-full bg-primary ring-4 ring-(--ui-bg)" />
                  <p class="text-highlighted">{{ h.summary }}</p>
                  <p class="text-xs text-muted">{{ formatDateTime(h.createdAt) }}<template v-if="h.by"> · {{ h.by }}</template></p>
                </li>
              </ol>
            </SectionCard>
          </div>
        </div>
      </template>

      <PlatformStatusModal :business="statusTarget" @close="statusTarget = null" @changed="refresh()" />
      <TempPasswordModal :person="resetTarget" :endpoint="(uid) => `/platform/businesses/${id}/users/${uid}/reset-password`" @close="resetTarget = null" @done="refresh()" />

      <UModal v-model:open="planOpen" title="Plan and trial" :description="`For ${b?.name}. Changing the plan does not change payments already recorded.`">
        <template #body>
          <div class="space-y-4">
            <UFormField label="Plan">
              <USelect v-model="planState.planId" :items="planItems" class="w-full" placeholder="Choose a plan" />
              <template v-if="!plans?.length" #help>No plans yet. <NuxtLink to="/platform/billing" class="text-primary hover:underline">Create one</NuxtLink>.</template>
            </UFormField>
            <UFormField label="Free trial until" hint="Optional" help="Leave empty for no trial.">
              <UInput v-model="planState.trialEndsAt" type="date" class="w-full" />
            </UFormField>
            <UFormField label="Notes" hint="Optional">
              <UTextarea v-model="planState.notes" :rows="2" maxlength="240" class="w-full" />
            </UFormField>
          </div>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton color="neutral" variant="ghost" label="Cancel" @click="planOpen = false" />
            <UButton :loading="planSaving" label="Save" @click="savePlan" />
          </div>
        </template>
      </UModal>

      <UModal v-model:open="payOpen" title="Record a payment" :description="`Money already received from ${b?.name}. Nothing is charged or requested here.`">
        <template #body>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Months paid for">
              <UInputNumber v-model="pay.months" :min="1" :max="36" class="w-full" />
            </UFormField>
            <UFormField label="Amount received (KES)">
              <UInput v-model="pay.amount" inputmode="decimal" class="w-full tabular" />
            </UFormField>
            <UFormField label="Date received">
              <UInput v-model="pay.paidAt" type="date" :max="today" class="w-full" />
            </UFormField>
            <UFormField label="How it was paid">
              <USelect v-model="pay.method" :items="methodItems" class="w-full" />
            </UFormField>
            <UFormField label="Reference" hint="Optional" help="M-Pesa code, bank or cheque reference." class="sm:col-span-2">
              <UInput v-model="pay.reference" class="w-full font-mono" maxlength="60" />
            </UFormField>
          </div>
          <p v-if="payCovers" class="mt-4 rounded-xl bg-elevated px-4 py-3 text-sm text-muted">
            Covers <span class="font-medium text-highlighted">{{ formatDate(payCovers.from) }}</span> to <span class="font-medium text-highlighted">{{ formatDate(payCovers.to) }}</span>.
          </p>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton color="neutral" variant="ghost" label="Cancel" @click="payOpen = false" />
            <UButton :loading="paySaving" :disabled="!pay.amount || !pay.paidAt" label="Record payment" @click="savePay" />
          </div>
        </template>
      </UModal>

      <UModal :open="!!voidTarget" title="Void this payment?" :description="voidTarget ? `${formatMoney(voidTarget.amount)} received ${formatDate(voidTarget.paidAt)}. 'Paid until' moves back to the payment before it. The record is kept.` : undefined" @update:open="(v) => { if (!v) voidTarget = null }">
        <template #body>
          <UFormField label="Reason" required>
            <UTextarea v-model="voidReason" :rows="2" maxlength="240" class="w-full" placeholder="e.g. Entered twice, cheque bounced" />
          </UFormField>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton color="neutral" variant="ghost" label="Cancel" @click="voidTarget = null" />
            <UButton color="error" :loading="voiding" :disabled="voidReason.trim().length < 5" label="Void payment" @click="saveVoid" />
          </div>
        </template>
      </UModal>
    </template>
  </AppPage>
</template>
