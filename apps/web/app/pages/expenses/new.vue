<script setup lang="ts">
import type { ExpenseCategory, ExpenseContext, ExpenseDetail } from '~/types/expenses';
import { MONEY_ACCOUNT_TYPE_LABELS } from '~/types/inventory';

definePageMeta({ permissions: ['expenses.create'] });
useHead({ title: 'Record expense · Bunora' });

const session = useSessionStore();
const toast = useToast();
const toastError = useApiErrorToast();
const { data: ctx, refresh: refreshCtx } = useAsyncData('expense-context', () => useApi()<ExpenseContext>('/expenses/context'));

const branchId = ref('');
const date = ref(todayYmd());
const categoryId = ref('');
const description = ref('');
const amount = ref<number | undefined>();
const vatAmount = ref<number | undefined>();
const paidFromAccountId = ref('');
const reference = ref('');
const errors = ref<Record<string, string>>({});
const saving = ref(false);

watch([ctx, () => session.branchId], () => {
  const branches = ctx.value?.branches ?? [];
  if (session.branchId && branches.some((b) => b.id === session.branchId)) branchId.value = session.branchId;
  else if (!branchId.value && branches.length === 1) branchId.value = branches[0]!.id;
}, { immediate: true });
const branchItems = computed(() => (ctx.value?.branches ?? []).map((b) => ({ label: b.name, value: b.id })));
const categoryItems = computed(() => (ctx.value?.categories ?? []).map((c) => ({ label: c.name, value: c.id })));
const category = computed(() => ctx.value?.categories.find((c) => c.id === categoryId.value));

// Accounts that can pay for this branch: the business's own and the branch's.
const payItems = computed(() => (ctx.value?.payAccounts ?? [])
  .filter((a) => !a.branchId || a.branchId === branchId.value)
  .map((a) => ({ label: a.name, value: a.id, description: MONEY_ACCOUNT_TYPE_LABELS[a.type] ?? a.type, accountType: a.type })));
watch(payItems, (items) => { if (!items.some((i) => i.value === paidFromAccountId.value)) paidFromAccountId.value = (items.find((i) => i.accountType === 'BANK') ?? items[0])?.value ?? ''; }, { immediate: true });
const payType = computed(() => payItems.value.find((i) => i.value === paidFromAccountId.value)?.accountType);

const total = computed(() => Number(amount.value) || 0);
const vat = computed(() => (ctx.value?.vatRegistered ? Number(vatAmount.value) || 0 : 0));
const net = computed(() => Math.max(0, total.value - vat.value));

// New category
const adding = ref(false);
const newCategory = ref('');
const addingSaving = ref(false);
const addError = ref('');
async function addCategory() {
  if (addingSaving.value) return;
  addError.value = '';
  addingSaving.value = true;
  try {
    const c = await useApi()<ExpenseCategory>('/expense-categories', { method: 'POST', body: { name: newCategory.value } });
    await refreshCtx();
    categoryId.value = c.id;
    adding.value = false;
    newCategory.value = '';
    toast.add({ title: `${c.name} added`, description: `It has its own line (${c.account.code}) on the income statement.`, color: 'success', icon: 'i-lucide-check' });
  } catch (e) {
    const a = toApiError(e);
    addError.value = a.fieldErrors?.name ?? a.message;
  } finally {
    addingSaving.value = false;
  }
}

async function submit(another = false) {
  if (saving.value) return;
  errors.value = {};
  if (!branchId.value) errors.value.branchId = 'Choose the branch.';
  if (!categoryId.value) errors.value.categoryId = 'Choose a category.';
  if (description.value.trim().length < 3) errors.value.description = 'Say what the expense was for.';
  if (!(total.value > 0)) errors.value.amount = 'Enter the amount paid.';
  if (vat.value >= total.value && vat.value > 0) errors.value.vatAmount = 'VAT must be less than the amount paid.';
  if (!paidFromAccountId.value) errors.value.paidFromAccountId = 'Choose the account it was paid from.';
  if (Object.keys(errors.value).length) return;
  saving.value = true;
  try {
    const doc = await useApi()<ExpenseDetail>('/expenses', {
      method: 'POST',
      body: {
        branchId: branchId.value, date: date.value, categoryId: categoryId.value, description: description.value,
        amount: total.value.toFixed(2), vatAmount: vat.value.toFixed(2), paidFromAccountId: paidFromAccountId.value, reference: reference.value || undefined,
      },
    });
    toast.add({ title: `${doc.number} saved`, description: `${doc.category.name}: ${formatMoney(doc.total)} paid from ${doc.paidFrom?.name ?? 'the account'}.`, color: 'success', icon: 'i-lucide-check' });
    if (another) {
      // Keep the branch, date and account; clear what differs between bills.
      categoryId.value = '';
      description.value = '';
      amount.value = undefined;
      vatAmount.value = undefined;
      reference.value = '';
    } else {
      await navigateTo(`/expenses/${doc.id}`);
    }
  } catch (e) {
    const a = toastError(e, 'Expense not saved');
    if (a.fieldErrors) errors.value = { ...a.fieldErrors };
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Record expense" description="A running cost you have paid, such as rent, electricity, water or salaries.">
        <template #leading>
          <UButton to="/expenses" color="neutral" variant="ghost" icon="i-lucide-arrow-left" aria-label="Back to expenses" class="bg-default" />
        </template>
      </PageHeader>
    </template>

    <template #body>
      <form class="grid gap-4 lg:gap-5 xl:grid-cols-[1fr_22rem] items-start" @submit.prevent="submit(false)">
        <section class="bunora-card p-5 sm:p-6 min-w-0">
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Category" :error="errors.categoryId" required class="sm:col-span-2">
              <div class="flex gap-2">
                <USelectMenu v-model="categoryId" :items="categoryItems" :loading="!ctx" value-key="value" class="flex-1" placeholder="Choose a category, e.g. Rent" :search-input="{ placeholder: 'Search categories' }" />
                <UButton v-if="ctx?.can.addCategory" color="neutral" variant="outline" class="bg-default" icon="i-lucide-plus" label="New" @click="adding = true" />
              </div>
            </UFormField>
            <UFormField label="What was it for?" :error="errors.description" required class="sm:col-span-2">
              <UInput v-model="description" class="w-full" :placeholder="category ? `e.g. ${category.name} for ${formatDate(date, { month: 'long', year: 'numeric' })}` : 'e.g. Shop rent for January'" maxlength="240" />
            </UFormField>
            <UFormField label="Amount paid" :hint="ctx?.vatRegistered ? 'VAT included' : undefined" :error="errors.amount" required>
              <UInputNumber v-model="amount" :min="0" :step="0.01" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" :increment="false" :decrement="false" class="w-full" placeholder="0.00" />
            </UFormField>
            <UFormField label="Date paid" :error="errors.date" required>
              <UInput v-model="date" type="date" :max="todayYmd()" class="w-full" />
            </UFormField>
            <UFormField v-if="ctx?.vatRegistered" label="VAT in this amount" hint="Optional" description="Only from a valid tax invoice. Leave empty if there was no VAT." :error="errors.vatAmount">
              <UInputNumber v-model="vatAmount" :min="0" :step="0.01" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" :increment="false" :decrement="false" class="w-full" placeholder="0.00" />
            </UFormField>
            <UFormField v-if="branchItems.length > 1" label="Branch" :error="errors.branchId" required>
              <USelect v-model="branchId" :items="branchItems" value-key="value" class="w-full" placeholder="Choose a branch" />
            </UFormField>
          </div>
        </section>

        <aside class="bunora-card p-5 sm:p-6 xl:sticky xl:top-24 space-y-5">
          <div class="space-y-3">
            <h2 class="text-lg font-semibold text-highlighted">Payment</h2>
            <UFormField label="Paid from" :error="errors.paidFromAccountId" required>
              <USelect v-model="paidFromAccountId" :items="payItems" :loading="!ctx" value-key="value" class="w-full" placeholder="Choose an account" />
            </UFormField>
            <UFormField :label="payType === 'MOBILE_MONEY' ? 'M-Pesa code' : payType === 'BANK' ? 'Bank or cheque reference' : 'Receipt or reference'" hint="Optional" :error="errors.reference">
              <UInput v-model="reference" class="w-full" :placeholder="payType === 'MOBILE_MONEY' ? 'e.g. SL7X2K9P4Q' : ''" maxlength="60" />
            </UFormField>
            <p v-if="payType === 'TILL'" class="text-xs text-muted">Paid from the till: it comes off the cash expected at that day’s cash count.</p>
            <p class="text-xs text-muted">Bunora only records the payment. It does not send money.</p>
          </div>

          <dl class="space-y-2 text-sm border-t border-default pt-4">
            <div v-if="ctx?.vatRegistered" class="flex justify-between"><dt class="text-muted">Expense before VAT</dt><dd class="tabular text-highlighted">{{ formatMoney(net, session.currency) }}</dd></div>
            <div v-if="ctx?.vatRegistered" class="flex justify-between"><dt class="text-muted">VAT you can claim</dt><dd class="tabular text-highlighted">{{ formatMoney(vat, session.currency) }}</dd></div>
            <div class="flex justify-between"><dt class="font-medium text-highlighted">Total paid</dt><dd class="tabular text-lg font-semibold text-highlighted">{{ formatMoney(total, session.currency) }}</dd></div>
            <p v-if="category" class="text-xs text-muted">Shows on the income statement under {{ category.account.name }}.</p>
          </dl>

          <div class="space-y-2">
            <UButton type="submit" block size="lg" :loading="saving" icon="i-lucide-check" label="Save expense" />
            <UButton block color="neutral" variant="outline" class="bg-default" :disabled="saving" icon="i-lucide-copy-plus" label="Save and record another" @click="submit(true)" />
            <UButton to="/expenses" block color="neutral" variant="ghost" label="Cancel" />
          </div>
        </aside>
      </form>

      <UModal v-model:open="adding" title="New expense category" description="It gets its own line under operating expenses on the income statement.">
        <template #body>
          <form @submit.prevent="addCategory">
            <UFormField label="Name" :error="addError" required>
              <UInput v-model="newCategory" autofocus class="w-full" placeholder="e.g. Security" maxlength="80" />
            </UFormField>
          </form>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton color="neutral" variant="ghost" label="Cancel" @click="adding = false" />
            <UButton :loading="addingSaving" :disabled="newCategory.trim().length < 2" label="Add category" @click="addCategory" />
          </div>
        </template>
      </UModal>
    </template>
  </AppPage>
</template>
