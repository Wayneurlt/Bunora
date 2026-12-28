<script setup lang="ts">
import type { AdjustmentDetail } from '~/types/inventory';
import { ADJ_STATUS, REASON_LABELS } from '~/types/inventory';

definePageMeta({ permissions: ['inventory.adjust', 'inventory.adjust.approve', 'inventory.view'] });

const session = useSessionStore();
const route = useRoute();
const toast = useToast();
const confirm = useConfirm();
const id = computed(() => String(route.params.id));
const canCost = computed(() => session.can('products.costs.view'));

const { data: doc, status, error, refresh } = useAsyncData(() => `adjustment-${id.value}`, () => useApi()<AdjustmentDetail>(`/inventory/adjustments/${id.value}`), { watch: [id] });
useHead(() => ({ title: `${doc.value?.number ?? 'Adjustment'} · Bunora` }));

const pending = computed(() => doc.value?.status === 'PENDING_APPROVAL');
const isOwn = computed(() => doc.value?.requestedById === session.me?.user.id);
const canDecide = computed(() => pending.value && session.can('inventory.adjust.approve') && !isOwn.value);
const total = computed(() => (doc.value?.items ?? []).reduce((s, i) => s + Number(i.value ?? 0), 0));

const comment = ref('');
const commentError = ref('');
const busy = ref<'approve' | 'reject' | null>(null);

async function approve() {
  if (!doc.value) return;
  const ok = await confirm({ title: `Approve ${doc.value.number}?`, description: 'Stock will change immediately and a journal entry will be posted. This cannot be undone except by another adjustment.', confirmLabel: 'Approve & post' });
  if (!ok) return;
  busy.value = 'approve';
  try {
    doc.value = await useApi()<AdjustmentDetail>(`/inventory/adjustments/${id.value}/approve`, { method: 'POST', body: { comment: comment.value || undefined } });
    comment.value = '';
    toast.add({ title: `${doc.value.number} approved and posted`, color: 'success', icon: 'i-lucide-check' });
  } catch (e) {
    toast.add({ title: 'Could not approve', description: toApiError(e).message, color: 'error', icon: 'i-lucide-circle-alert' });
    await refresh();
  } finally {
    busy.value = null;
  }
}

async function reject() {
  commentError.value = '';
  if (comment.value.trim().length < 3) { commentError.value = 'Say why you are rejecting it.'; return; }
  busy.value = 'reject';
  try {
    doc.value = await useApi()<AdjustmentDetail>(`/inventory/adjustments/${id.value}/reject`, { method: 'POST', body: { comment: comment.value } });
    comment.value = '';
    toast.add({ title: `${doc.value.number} rejected`, description: 'Stock was not changed.', color: 'neutral', icon: 'i-lucide-x' });
  } catch (e) {
    const a = toApiError(e);
    if (a.fieldErrors?.comment) commentError.value = a.fieldErrors.comment;
    else toast.add({ title: 'Could not reject', description: a.message, color: 'error', icon: 'i-lucide-circle-alert' });
    await refresh();
  } finally {
    busy.value = null;
  }
}

const timeline = computed(() => {
  const d = doc.value;
  if (!d) return [];
  const steps: { icon: string; tint: string; title: string; detail: string }[] = [
    { icon: 'i-lucide-file-plus', tint: 'bg-sky-500/10 text-sky-600', title: d.reason === 'OPENING' ? 'Recorded' : 'Requested', detail: `${d.requestedBy ?? 'Unknown user'} · ${formatDateTime(d.createdAt)}` },
  ];
  if (d.status === 'PENDING_APPROVAL') steps.push({ icon: 'i-lucide-hourglass', tint: 'bg-amber-500/10 text-amber-600', title: 'Waiting for approval', detail: 'Stock has not changed yet' });
  if (d.status === 'POSTED') steps.push({ icon: 'i-lucide-check', tint: 'bg-emerald-500/10 text-emerald-600', title: d.approvedBy && d.approvedBy !== d.requestedBy ? `Approved by ${d.approvedBy}` : 'Posted', detail: `${formatDateTime(d.postedAt)}${d.approval?.comment ? ` · “${d.approval.comment}”` : ''}` });
  if (d.status === 'REJECTED') steps.push({ icon: 'i-lucide-x', tint: 'bg-rose-500/10 text-rose-600', title: `Rejected${d.approvedBy ? ` by ${d.approvedBy}` : ''}`, detail: `${formatDateTime(d.approval?.decidedAt)}${d.approval?.comment ? ` · “${d.approval.comment}”` : ''}` });
  return steps;
});
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader :title="doc ? `${REASON_LABELS[doc.reason] ?? doc.reason} ${doc.number}` : 'Stock adjustment'" :description="doc ? `${doc.location.branch.name} · ${doc.location.name}` : undefined">
        <template #leading>
          <UButton to="/inventory/adjustments" color="neutral" variant="ghost" icon="i-lucide-arrow-left" aria-label="Back to adjustments" class="bg-default" />
        </template>
        <template #right>
          <UBadge v-if="doc" size="lg" :color="ADJ_STATUS[doc.status]?.color ?? 'neutral'" variant="subtle" :label="ADJ_STATUS[doc.status]?.label ?? doc.status" />
        </template>
      </PageHeader>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Adjustment could not be loaded" :description="toApiError(error).message" />
      <div v-else-if="status === 'pending' && !doc" class="grid gap-4 xl:grid-cols-[1fr_22rem]"><USkeleton class="h-80 rounded-xl" /><USkeleton class="h-80 rounded-xl" /></div>

      <div v-else-if="doc" class="grid gap-4 lg:gap-5 xl:grid-cols-[1fr_22rem] items-start">
        <section class="bunora-card overflow-hidden min-w-0">
          <div class="px-5 sm:px-6 py-5 border-b border-default">
            <h2 class="text-lg font-semibold text-highlighted">Products</h2>
            <p v-if="doc.notes" class="mt-1 text-sm text-muted">{{ doc.notes }}</p>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <caption class="sr-only">Adjustment lines</caption>
              <thead>
                <tr class="text-left text-muted border-b border-default">
                  <th class="px-6 py-3 font-medium">Product</th>
                  <th class="px-4 py-3 font-medium text-right">Change</th>
                  <th v-if="canCost" class="px-4 py-3 font-medium text-right">Unit cost</th>
                  <th v-if="canCost" class="px-6 py-3 font-medium text-right">Value</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="i in doc.items" :key="i.id">
                  <td class="px-6 py-3">
                    <NuxtLink :to="`/products/${i.product.id}`" class="block hover:text-primary">
                      <span class="block font-medium text-highlighted">{{ i.product.name }}</span>
                      <span class="block text-xs text-muted"><span class="font-mono">{{ i.product.sku }}</span><template v-if="i.batchNumber"> · batch {{ i.batchNumber }}</template><template v-if="i.note"> · {{ i.note }}</template></span>
                    </NuxtLink>
                  </td>
                  <td class="px-4 py-3 text-right tabular font-medium" :class="Number(i.quantityChange) > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-highlighted'">
                    {{ Number(i.quantityChange) > 0 ? '+' : '' }}{{ formatNumber(i.quantityChange, 3) }} {{ i.product.baseUnit.abbreviation }}
                  </td>
                  <td v-if="canCost" class="px-4 py-3 text-right tabular text-muted">{{ formatMoney(i.unitCost, session.currency) }}</td>
                  <td v-if="canCost" class="px-6 py-3 text-right tabular text-highlighted">{{ formatMoney(i.value, session.currency) }}</td>
                </tr>
              </tbody>
              <tfoot v-if="canCost">
                <tr class="border-t border-default">
                  <td class="px-6 py-4 font-medium text-highlighted" colspan="3">Total value</td>
                  <td class="px-6 py-4 text-right tabular font-semibold text-highlighted">{{ formatMoney(total, session.currency) }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p v-if="canCost && pending" class="px-6 pb-5 text-xs text-muted">Values are estimates at current cost; the posted value uses the cost at the moment of approval.</p>
        </section>

        <div class="space-y-4 lg:space-y-5">
          <section v-if="canDecide" class="bunora-card p-5 sm:p-6 ring-2 ring-amber-500/30">
            <h2 class="text-lg font-semibold text-highlighted">Your decision</h2>
            <p class="mt-1 text-sm text-muted">{{ doc.requestedBy }} asked for this change.</p>
            <UFormField label="Comment" :error="commentError" hint="Required to reject" class="mt-4">
              <UTextarea v-model="comment" :rows="3" class="w-full" autoresize />
            </UFormField>
            <div class="mt-4 grid grid-cols-2 gap-2">
              <UButton block color="error" variant="soft" label="Reject" icon="i-lucide-x" :loading="busy === 'reject'" :disabled="!!busy" @click="reject" />
              <UButton block label="Approve" icon="i-lucide-check" :loading="busy === 'approve'" :disabled="!!busy" @click="approve" />
            </div>
          </section>
          <UAlert v-else-if="pending && isOwn" color="warning" variant="subtle" icon="i-lucide-hourglass" title="Waiting for another approver" description="You cannot approve your own adjustment." />
          <UAlert v-else-if="pending" color="warning" variant="subtle" icon="i-lucide-hourglass" title="Waiting for approval" description="Someone with approval rights must review this before stock changes." />

          <section class="bunora-card p-5 sm:p-6">
            <h2 class="text-lg font-semibold text-highlighted">History</h2>
            <ol class="mt-4 space-y-4">
              <li v-for="(s, i) in timeline" :key="i" class="flex gap-3">
                <span class="size-9 shrink-0 rounded-full grid place-items-center" :class="s.tint"><UIcon :name="s.icon" class="size-4" /></span>
                <span class="min-w-0">
                  <span class="block text-sm font-medium text-highlighted">{{ s.title }}</span>
                  <span class="block text-xs text-muted">{{ s.detail }}</span>
                </span>
              </li>
            </ol>
            <div v-if="doc.journal" class="mt-5 rounded-lg bg-elevated/60 p-3 text-sm flex items-center gap-3">
              <UIcon name="i-lucide-book-open" class="size-4 text-muted" />
              <span class="flex-1">Journal <span class="font-mono">{{ doc.journal.number }}</span></span>
              <span class="tabular text-highlighted">{{ formatMoney(doc.journal.totalDebit, session.currency) }}</span>
            </div>
          </section>
        </div>
      </div>
    </template>
  </AppPage>
</template>
