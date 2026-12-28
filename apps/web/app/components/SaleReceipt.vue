<script setup lang="ts">
/**
 * A till receipt for a recorded sale, sized for 80 mm paper. It is a sales
 * receipt only: Bunora is not connected to KRA eTIMS, so the receipt says so
 * rather than looking like a tax invoice.
 */
import { PAYMENT_METHOD_LABELS } from '@bunora/shared';
import type { SaleDetail } from '~/types/sales';

const props = defineProps<{ sale: SaleDetail }>();
const root = ref<HTMLElement | null>(null);
const cur = computed(() => props.sale.business.currency);
const money2 = (v: string) => Number(v).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const change = computed(() => props.sale.payments.map((p) => p.notes?.match(/change ([\d.]+)/)?.[1]).find(Boolean) ?? null);
const tendered = computed(() => props.sale.payments.map((p) => p.notes?.match(/Tendered ([\d.]+)/)?.[1]).find(Boolean) ?? null);

/** Prints only the receipt, in its own frame, so the app's layout never reaches the printer. */
function print() {
  if (!root.value) return;
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(`<!doctype html><html><head><title>${props.sale.number}</title><style>
    @page { size: 80mm auto; margin: 4mm; }
    body { font: 12px/1.35 ui-monospace, Menlo, Consolas, monospace; color: #000; margin: 0; }
    .r { width: 72mm; } .c { text-align: center; } .b { font-weight: 700; } .s { font-size: 10.5px; }
    .row { display: flex; justify-content: space-between; gap: 8px; } .rule { border-top: 1px dashed #000; margin: 6px 0; }
    .big { font-size: 15px; } p { margin: 0; } ul { list-style: none; padding: 0; margin: 0; } li { margin: 3px 0; }
    .void { border: 2px solid #000; text-align: center; font-weight: 700; padding: 2px; margin: 4px 0; }
  </style></head><body>${root.value.innerHTML}</body></html>`);
  doc.close();
  frame.contentWindow!.focus();
  setTimeout(() => {
    frame.contentWindow!.print();
    setTimeout(() => frame.remove(), 1000);
  }, 50);
}
defineExpose({ print });
</script>

<template>
  <div ref="root" class="r font-mono text-[12.5px] leading-snug text-highlighted">
    <div class="r">
      <p class="c b big text-center font-bold text-[15px]">{{ sale.business.name }}</p>
      <p v-if="sale.business.legalName && sale.business.legalName !== sale.business.name" class="c text-center">{{ sale.business.legalName }}</p>
      <p class="c s text-center text-[11px]">{{ sale.branch.name }} · {{ sale.business.city }}</p>
      <p class="c s text-center text-[11px]">Tel {{ sale.branch.phone || sale.business.phone }}</p>
      <p v-if="sale.business.kraPin" class="c s text-center text-[11px]">PIN {{ sale.business.kraPin }}</p>
      <div class="rule my-2 border-t border-dashed border-default" />
      <p class="c b text-center font-bold">SALES RECEIPT</p>
      <div v-if="sale.status === 'VOIDED'" class="void my-1 border-2 border-current text-center font-bold">VOIDED</div>
      <div class="row flex justify-between gap-2"><span>No.</span><span>{{ sale.number }}</span></div>
      <div class="row flex justify-between gap-2"><span>Date</span><span>{{ formatDateTime(sale.saleDate) }}</span></div>
      <div class="row flex justify-between gap-2"><span>Served by</span><span>{{ sale.cashier?.fullName ?? '—' }}</span></div>
      <div v-if="sale.customer && sale.customer.type !== 'WALK_IN'" class="row flex justify-between gap-2"><span>Customer</span><span class="text-right">{{ sale.customer.name }}</span></div>
      <div v-if="sale.customer?.kraPin" class="row flex justify-between gap-2"><span>Cust. PIN</span><span>{{ sale.customer.kraPin }}</span></div>
      <div class="rule my-2 border-t border-dashed border-default" />
      <ul class="space-y-1.5">
        <li v-for="it in sale.items" :key="it.id">
          <p>{{ it.description }}</p>
          <div class="row flex justify-between gap-2">
            <span>{{ formatNumber(it.quantity, 4) }} {{ it.unitLabel }} × {{ money2(it.unitPrice) }}</span>
            <span>{{ money2(it.total) }}</span>
          </div>
          <div v-if="Number(it.discount) > 0" class="row s flex justify-between gap-2 text-[11px]"><span>  Discount</span><span>-{{ money2(it.discount) }}</span></div>
        </li>
      </ul>
      <div class="rule my-2 border-t border-dashed border-default" />
      <div v-if="Number(sale.discountTotal) > 0" class="row flex justify-between gap-2"><span>Discounts</span><span>-{{ money2(sale.discountTotal) }}</span></div>
      <template v-if="sale.business.vatRegistered">
        <div class="row flex justify-between gap-2"><span>Net of VAT</span><span>{{ money2(sale.netTotal) }}</span></div>
        <div class="row flex justify-between gap-2"><span>VAT</span><span>{{ money2(sale.taxTotal) }}</span></div>
      </template>
      <div class="row b big flex justify-between gap-2 font-bold text-[15px]"><span>TOTAL {{ cur }}</span><span>{{ money2(sale.total) }}</span></div>
      <div class="rule my-2 border-t border-dashed border-default" />
      <div v-for="p in sale.payments" :key="p.id" class="row flex justify-between gap-2">
        <span>{{ PAYMENT_METHOD_LABELS[p.method] ?? p.method }}<template v-if="p.reference"> {{ p.reference }}</template></span>
        <span>{{ money2(p.method === 'CASH' && tendered ? tendered : p.amount) }}</span>
      </div>
      <div v-if="change && Number(change) > 0" class="row flex justify-between gap-2"><span>Change</span><span>{{ money2(change) }}</span></div>
      <div v-if="Number(sale.amountDue) > 0" class="row b flex justify-between gap-2 font-bold"><span>Balance on account</span><span>{{ money2(sale.amountDue) }}</span></div>
      <p v-if="sale.dueDate && Number(sale.amountDue) > 0" class="s text-[11px]">Due by {{ formatDate(sale.dueDate) }}</p>
      <div class="rule my-2 border-t border-dashed border-default" />
      <p v-if="sale.business.receiptFooter" class="c text-center">{{ sale.business.receiptFooter }}</p>
      <p v-else class="c text-center">Thank you for shopping with us.</p>
      <p class="c s mt-1 text-center text-[10.5px] text-muted">Sales receipt only. Not a KRA eTIMS tax invoice.</p>
    </div>
  </div>
</template>
