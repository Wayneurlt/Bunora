<script setup lang="ts">
/**
 * Taking payment at the till. Staff record what the customer paid; nothing
 * here talks to M-Pesa, a card terminal or a bank. Cash is applied last and
 * its surplus is change; whatever is left unpaid goes on the customer's
 * account when credit is allowed.
 */
import { applyTender, PAYMENT_METHOD_LABELS } from '@bunora/shared';
import type { PayMethod, PosContext, PosCustomer } from '~/types/sales';
import { METHOD_ICONS } from '~/types/sales';

const props = defineProps<{
  total: string;
  currency: string;
  context: PosContext;
  branchId: string;
  customer: PosCustomer | null;
  submitting?: boolean;
  serverError?: string | null;
}>();
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ confirm: [payments: { method: PayMethod; amount: string; reference?: string; moneyAccountId?: string }[]] }>();

interface Row { key: number; method: PayMethod; amount: number | undefined; reference: string; moneyAccountId?: string }
let seq = 0;
const rows = ref<Row[]>([]);
watch(open, (v) => {
  if (v) rows.value = [{ key: ++seq, method: 'CASH', amount: Number(props.total), reference: '' }];
});

const mpesa = computed(() => props.context.mpesaAccounts.filter((a) => !a.branchId || a.branchId === props.branchId));
const banks = computed(() => props.context.bankAccounts.filter((a) => !a.branchId || a.branchId === props.branchId));
const methods = computed(() => ([
  { method: 'CASH', available: true },
  { method: 'MPESA', available: mpesa.value.length > 0 },
  { method: 'CARD', available: true },
  { method: 'BANK_TRANSFER', available: banks.value.length > 0 },
] as const).filter((m) => m.available));

const paidSoFar = (except?: Row) => rows.value.filter((r) => r !== except).reduce((s, r) => s + (r.amount ?? 0), 0);
function add(method: PayMethod) {
  if (method === 'CASH' && rows.value.some((r) => r.method === 'CASH')) return;
  const left = Math.max(0, Math.round((Number(props.total) - paidSoFar()) * 100) / 100);
  const accounts = method === 'MPESA' ? mpesa.value : method === 'BANK_TRANSFER' ? banks.value : [];
  rows.value.push({ key: ++seq, method, amount: left || undefined, reference: '', moneyAccountId: accounts[0]?.id });
}
function remove(r: Row) {
  rows.value = rows.value.filter((x) => x !== r);
}

const tender = computed(() => applyTender(props.total, rows.value.filter((r) => (r.amount ?? 0) > 0).map((r) => ({ method: r.method, amount: String(r.amount) }))));
const balance = computed(() => Number(tender.value.due));
const creditPossible = computed(() => props.context.can.credit && props.context.settings.allowCreditSales && !!props.customer && props.customer.type !== 'WALK_IN');
const missingRef = computed(() => rows.value.some((r) => (r.method === 'MPESA' || r.method === 'BANK_TRANSFER') && !r.reference.trim()));
const badMpesa = (r: Row) => r.method === 'MPESA' && r.reference.trim() !== '' && !/^[A-Z0-9]{8,12}$/i.test(r.reference.trim());
const canConfirm = computed(() => !tender.value.overpaid && !missingRef.value && !rows.value.some(badMpesa) && (balance.value <= 0 || creditPossible.value));

/** Notes people actually hand over: the exact amount, then the next round figures. */
const quickCash = computed(() => {
  const t = Number(props.total) - rows.value.filter((r) => r.method !== 'CASH').reduce((s, r) => s + (r.amount ?? 0), 0);
  if (t <= 0) return [];
  const set = new Set<number>([Math.round(t * 100) / 100]);
  for (const step of [50, 100, 500, 1000]) set.add(Math.ceil(t / step) * step);
  return [...set].sort((a, b) => a - b).slice(0, 5);
});

function confirm() {
  if (!canConfirm.value) return;
  emit('confirm', rows.value.filter((r) => (r.amount ?? 0) > 0).map((r) => ({
    method: r.method, amount: (r.amount ?? 0).toFixed(2), reference: r.reference.trim() || undefined, moneyAccountId: r.moneyAccountId,
  })));
}
defineShortcuts({ meta_enter: () => open.value && confirm() });
const fmt = (v: string | number) => formatMoney(v, props.currency);
</script>

<template>
  <UModal v-model:open="open" title="Take payment" :description="`Record how the customer paid. Payments are entered by hand.`" :dismissible="!submitting" :ui="{ content: 'sm:max-w-2xl' }">
    <template #body>
      <div class="flex flex-col gap-5">
        <div class="rounded-xl bg-elevated/60 px-5 py-4 flex items-end justify-between gap-4">
          <div>
            <p class="text-sm text-muted">Amount to pay</p>
            <p class="text-3xl font-semibold tracking-tight text-highlighted tabular">{{ fmt(total) }}</p>
          </div>
          <div class="flex flex-wrap justify-end gap-1.5">
            <UButton
              v-for="m in methods" :key="m.method" size="sm" color="neutral" variant="outline" class="bg-default"
              :icon="METHOD_ICONS[m.method]" :label="PAYMENT_METHOD_LABELS[m.method]"
              :disabled="m.method === 'CASH' && rows.some((r) => r.method === 'CASH')"
              @click="add(m.method)"
            />
          </div>
        </div>

        <p v-if="!rows.length" class="text-sm text-muted text-center py-4">Add a payment method above<template v-if="creditPossible">, or complete the sale on account</template>.</p>

        <div v-for="r in rows" :key="r.key" class="rounded-xl ring-1 ring-default p-4 flex flex-col gap-3">
          <div class="flex items-center gap-3">
            <span class="size-9 rounded-full bg-primary/10 text-primary grid place-items-center shrink-0"><UIcon :name="METHOD_ICONS[r.method]!" class="size-4.5" /></span>
            <span class="font-medium text-highlighted flex-1">{{ PAYMENT_METHOD_LABELS[r.method] }}</span>
            <UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-trash-2" :aria-label="`Remove ${PAYMENT_METHOD_LABELS[r.method]}`" @click="remove(r)" />
          </div>
          <div class="grid sm:grid-cols-2 gap-3">
            <UFormField :label="r.method === 'CASH' ? 'Cash received' : 'Amount'">
              <UInputNumber :step-snapping="false" v-model="r.amount" :min="0" :step="r.method === 'CASH' ? 50 : 1" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" class="w-full" size="lg" :autofocus="r.method === 'CASH'" />
            </UFormField>
            <UFormField v-if="r.method === 'MPESA'" label="M-Pesa code" :error="badMpesa(r) ? '8–12 letters and numbers' : undefined" required>
              <UInput v-model="r.reference" placeholder="e.g. SLK4H7ZQ2P" class="w-full font-mono uppercase" size="lg" @update:model-value="r.reference = String($event).toUpperCase()" />
            </UFormField>
            <UFormField v-else-if="r.method === 'BANK_TRANSFER'" label="Bank reference" required>
              <UInput v-model="r.reference" class="w-full" size="lg" />
            </UFormField>
            <UFormField v-else-if="r.method === 'CARD'" label="Card slip number" hint="Optional">
              <UInput v-model="r.reference" class="w-full" size="lg" />
            </UFormField>
          </div>
          <UFormField v-if="r.method === 'MPESA' && mpesa.length > 1" label="Received on">
            <USelect v-model="r.moneyAccountId" :items="mpesa.map((a) => ({ label: a.number ? `${a.name} (${a.number})` : a.name, value: a.id }))" value-key="value" class="w-full" />
          </UFormField>
          <UFormField v-if="r.method === 'BANK_TRANSFER' && banks.length > 1" label="Paid into">
            <USelect v-model="r.moneyAccountId" :items="banks.map((a) => ({ label: a.name, value: a.id }))" value-key="value" class="w-full" />
          </UFormField>
          <div v-if="r.method === 'CASH' && quickCash.length" class="flex flex-wrap gap-1.5">
            <UButton v-for="q in quickCash" :key="q" size="xs" color="neutral" variant="soft" :label="formatNumber(q)" @click="r.amount = q" />
          </div>
        </div>

        <dl class="grid grid-cols-3 gap-3 text-sm">
          <div class="rounded-xl bg-elevated/60 px-4 py-3"><dt class="text-muted">Paid</dt><dd class="mt-0.5 font-semibold text-highlighted tabular">{{ fmt(tender.paid) }}</dd></div>
          <div class="rounded-xl px-4 py-3" :class="Number(tender.change) > 0 ? 'bg-emerald-500/10' : 'bg-elevated/60'">
            <dt class="text-muted">Change</dt><dd class="mt-0.5 font-semibold tabular" :class="Number(tender.change) > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-highlighted'">{{ fmt(tender.change) }}</dd>
          </div>
          <div class="rounded-xl px-4 py-3" :class="balance > 0 ? 'bg-amber-500/10' : 'bg-elevated/60'">
            <dt class="text-muted">{{ balance > 0 && creditPossible ? 'On account' : 'Still to pay' }}</dt>
            <dd class="mt-0.5 font-semibold tabular" :class="balance > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-highlighted'">{{ fmt(tender.due) }}</dd>
          </div>
        </dl>

        <UAlert v-if="tender.overpaid" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Too much on a non-cash payment" description="Only cash can give change. Reduce the M-Pesa, card or bank amount." />
        <UAlert v-else-if="balance > 0 && creditPossible" color="warning" variant="subtle" icon="i-lucide-notebook-pen" :title="`${fmt(tender.due)} goes on ${customer!.name}’s account`" :description="customer!.paymentTermsDays ? `Due in ${customer!.paymentTermsDays} days. Their credit limit is checked when you complete the sale.` : 'Their credit limit and terms are checked when you complete the sale.'" />
        <UAlert v-else-if="balance > 0" color="neutral" variant="subtle" icon="i-lucide-info" title="The sale is not fully paid" :description="context.can.credit && context.settings.allowCreditSales ? 'Choose a registered customer to put the balance on their account.' : 'Record the full amount to complete the sale.'" />
        <UAlert v-if="serverError" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Sale not recorded" :description="serverError" />
      </div>
    </template>
    <template #footer>
      <div class="flex items-center justify-between gap-2 w-full">
        <span class="hidden sm:block text-xs text-muted">Ctrl/⌘ + Enter to complete</span>
        <div class="flex gap-2 ml-auto">
          <UButton color="neutral" variant="ghost" label="Back to cart" :disabled="submitting" @click="open = false" />
          <UButton size="lg" icon="i-lucide-check" :label="balance > 0 && creditPossible ? 'Complete on account' : 'Complete sale'" :loading="submitting" @click="confirm" />
        </div>
      </div>
    </template>
  </UModal>
</template>
