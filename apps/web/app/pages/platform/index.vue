<script setup lang="ts">
import { SUBSCRIPTION_STATE_LABELS } from '@bunora/shared';
import { SUBSCRIPTION_STATE_COLORS, type PlatformAuditRow, type PlatformBilling, type PlatformInsights, type PlatformOverview } from '~/types/platform';
import type { Page } from '~/types/inventory';

definePageMeta({ platformAdmin: true });
useHead({ title: 'Platform · Bunora' });

const api = useApi();
const range = ref<6 | 12 | 24>(12);
const { data: overview } = useAsyncData('platform-overview', () => api<PlatformOverview>('/platform/overview'));
const { data: insights, status: insightsStatus } = useAsyncData('platform-insights', () => api<PlatformInsights>('/platform/insights', { query: { months: range.value } }), { watch: [range] });
const { data: billing } = useAsyncData('platform-billing', () => api<PlatformBilling>('/platform/billing'));
const { data: activity } = useAsyncData('platform-activity', () => api<Page<PlatformAuditRow>>('/platform/audit', { query: { pageSize: 8 } }));

const monthLabel = (ym: string, long = false) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-KE', { month: long ? 'long' : 'short', year: long ? 'numeric' : undefined, timeZone: 'UTC' });
const newPoints = computed(() => (insights.value?.months ?? []).map((m) => ({ key: m.month, label: monthLabel(m.month), title: monthLabel(m.month, true), value: m.newBusinesses, detail: `${formatNumber(m.totalBusinesses)} in total by the end of the month` })));
const signInPoints = computed(() => (insights.value?.months ?? []).map((m) => ({ key: m.month, label: monthLabel(m.month), title: monthLabel(m.month, true), value: m.signIns, detail: `${formatNumber(m.activeUsers)} different ${m.activeUsers === 1 ? 'person' : 'people'}` })));
const thisMonth = computed(() => insights.value?.months.at(-1));

/** Activity in the last 30 days, as parts of all businesses. */
const usageParts = computed(() => {
  const u = insights.value?.usage;
  if (!u) return [];
  return [
    { key: 'selling', label: 'Recording sales', help: 'Recorded at least one sale', count: u.selling, swatch: 'bg-(--ui-chart-1)' },
    { key: 'signing', label: 'Signing in only', help: 'Signed in, but no sales', count: u.signingInOnly, swatch: 'bg-(--ui-chart-2)' },
    { key: 'idle', label: 'Idle', help: 'No sign-ins and no sales', count: u.idle, swatch: 'bg-accented' },
    { key: 'suspended', label: 'Suspended', help: 'Cannot sign in', count: u.suspended, swatch: 'bg-accented bunora-hatch' },
  ];
});
const usageTotal = computed(() => usageParts.value.reduce((s, p) => s + p.count, 0));
const tables = reactive({ growth: false, signins: false });
</script>

<template>
  <AppPage>
    <template #header>
      <PageHeader title="Platform overview" description="Growth and usage across every business on Bunora.">
        <template #right>
          <UTabs v-model="range" :items="[{ label: '6 months', value: 6 }, { label: '12 months', value: 12 }, { label: '24 months', value: 24 }]" :content="false" size="sm" color="neutral" />
        </template>
      </PageHeader>
    </template>
    <template #body>
      <div class="grid gap-3 grid-cols-2 xl:grid-cols-4">
        <StatTile label="Businesses" icon="i-lucide-building-2" :loading="!overview" :value="overview ? formatNumber(overview.businesses) : ''" :hint="thisMonth ? `${formatNumber(thisMonth.newBusinesses)} joined this month` : undefined" />
        <StatTile label="Employee accounts" icon="i-lucide-users" :loading="!overview" :value="overview ? formatNumber(overview.users) : ''" :hint="thisMonth ? `${formatNumber(thisMonth.activeUsers)} signed in this month` : undefined" />
        <StatTile
          label="Overdue subscriptions" icon="i-lucide-receipt" :loading="!billing" :value="billing ? formatNumber(billing.counts.OVERDUE) : ''"
          :hint="billing ? `${formatNumber(billing.counts.DUE_SOON)} due within 7 days` : undefined" :tone="billing?.counts.OVERDUE ? 'critical' : 'default'"
        />
        <StatTile
          label="Sign-ins (24 h)" icon="i-lucide-log-in" :loading="!overview" :value="overview ? formatNumber(overview.logins24h) : ''"
          :hint="overview ? `${formatNumber(overview.failedLogins24h)} failed` : undefined" :tone="overview && overview.failedLogins24h >= 20 ? 'warning' : 'default'"
        />
      </div>

      <div class="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <SectionCard title="New businesses" icon="i-lucide-trending-up" description="Businesses that signed up each month.">
          <template #actions><UButton color="neutral" variant="ghost" size="xs" :icon="tables.growth ? 'i-lucide-chart-column' : 'i-lucide-table'" :label="tables.growth ? 'Chart' : 'Table'" @click="tables.growth = !tables.growth" /></template>
          <USkeleton v-if="!insights && insightsStatus === 'pending'" class="h-56" />
          <MonthBars v-else :points="newPoints" :unit="['new business', 'new businesses']" aria-label="New businesses by month" :table="tables.growth" />
        </SectionCard>

        <SectionCard title="Activity in the last 30 days" icon="i-lucide-activity" :description="insights ? `${formatNumber(usageTotal)} business${usageTotal === 1 ? '' : 'es'} in all` : undefined">
          <USkeleton v-if="!insights" class="h-56" />
          <div v-else>
            <div class="flex h-4 w-full gap-0.5 overflow-hidden rounded-full" role="img" :aria-label="usageParts.map((p) => `${p.label}: ${p.count}`).join(', ')">
              <template v-for="p in usageParts" :key="p.key">
                <UTooltip v-if="p.count" :text="`${p.label}: ${p.count}`">
                  <div class="h-full first:rounded-l-full last:rounded-r-full" :class="p.swatch" :style="{ width: `${(p.count / usageTotal) * 100}%` }" />
                </UTooltip>
              </template>
            </div>
            <ul class="mt-6 grid gap-x-6 gap-y-4 sm:grid-cols-2">
              <li v-for="p in usageParts" :key="p.key" class="flex items-start gap-3">
                <span class="mt-1 size-3 shrink-0 rounded-[3px]" :class="p.swatch" />
                <span class="min-w-0">
                  <span class="block text-sm text-highlighted">{{ p.label }}</span>
                  <span class="block text-xs text-muted">{{ p.help }}</span>
                </span>
                <span class="ml-auto text-right tabular">
                  <span class="block text-lg font-semibold text-highlighted leading-tight">{{ formatNumber(p.count) }}</span>
                  <span class="block text-xs text-muted">{{ usageTotal ? Math.round((p.count / usageTotal) * 100) : 0 }}%</span>
                </span>
              </li>
            </ul>
          </div>
        </SectionCard>

        <SectionCard title="Sign-ins" icon="i-lucide-log-in" description="Successful sign-ins by business employees each month.">
          <template #actions><UButton color="neutral" variant="ghost" size="xs" :icon="tables.signins ? 'i-lucide-chart-column' : 'i-lucide-table'" :label="tables.signins ? 'Chart' : 'Table'" @click="tables.signins = !tables.signins" /></template>
          <USkeleton v-if="!insights && insightsStatus === 'pending'" class="h-56" />
          <MonthBars v-else :points="signInPoints" :unit="['sign-in', 'sign-ins']" aria-label="Sign-ins by month" :table="tables.signins" />
        </SectionCard>

        <SectionCard title="Needs attention" icon="i-lucide-bell" description="Overdue and due-soon subscriptions.">
          <template #actions><UButton to="/platform/billing" color="neutral" variant="ghost" size="xs" label="Plans & payments" trailing-icon="i-lucide-chevron-right" /></template>
          <USkeleton v-if="!billing" class="h-40" />
          <UEmpty v-else-if="!billing.attention.length && !billing.trialsEnding.length" icon="i-lucide-circle-check" title="All paid up" description="No overdue or due-soon subscriptions." size="sm" />
          <ul v-else class="-mx-5 sm:-mx-6 divide-y divide-default border-t border-default">
            <li v-for="r in [...billing.attention, ...billing.trialsEnding].slice(0, 6)" :key="r.id">
              <NuxtLink :to="`/platform/businesses/${r.id}`" class="flex items-center gap-3 px-5 sm:px-6 py-2.5 hover:bg-elevated/50">
                <span class="flex-1 min-w-0">
                  <span class="block text-sm font-medium text-highlighted truncate">{{ r.name }}</span>
                  <span class="block text-xs text-muted">
                    {{ r.plan ?? 'No plan' }} ·
                    <template v-if="r.state === 'OVERDUE'">{{ r.daysLate !== null ? `${r.daysLate} day${r.daysLate === 1 ? '' : 's'} overdue` : 'Never paid' }}</template>
                    <template v-else-if="r.state === 'DUE_SOON'">paid until {{ formatDate(r.paidUntil) }}</template>
                    <template v-else>trial ends {{ formatDate(r.trialEndsAt) }}</template>
                  </span>
                </span>
                <UBadge :color="SUBSCRIPTION_STATE_COLORS[r.state]" variant="subtle" size="sm" :label="r.state === 'TRIAL' ? 'Trial ending' : SUBSCRIPTION_STATE_LABELS[r.state]" />
              </NuxtLink>
            </li>
          </ul>
        </SectionCard>

        <SectionCard title="Businesses by type" icon="i-lucide-shapes">
          <USkeleton v-if="!insights" class="h-40" />
          <RankBars v-else :items="insights.byType" :unit="['business', 'businesses']" />
        </SectionCard>

        <SectionCard title="Businesses by town" icon="i-lucide-map-pin" description="As entered when the business signed up.">
          <USkeleton v-if="!insights" class="h-40" />
          <RankBars v-else :items="insights.byCity" :unit="['business', 'businesses']" />
        </SectionCard>
      </div>

      <SectionCard title="Recent platform activity" icon="i-lucide-scroll-text">
        <template #actions><UButton to="/platform/audit" color="neutral" variant="ghost" size="xs" label="Audit log" trailing-icon="i-lucide-chevron-right" /></template>
        <USkeleton v-if="!activity" class="h-32" />
        <UEmpty v-else-if="!activity.items.length" icon="i-lucide-activity" title="Nothing yet" size="sm" />
        <ul v-else class="grid gap-x-8 gap-y-3 md:grid-cols-2">
          <li v-for="a in activity.items" :key="a.id" class="text-sm min-w-0">
            <p class="text-highlighted truncate">{{ a.summary }}</p>
            <p class="text-xs text-muted truncate"><template v-if="a.business">{{ a.business.name }} · </template>{{ a.by?.fullName ?? 'System' }} · {{ timeAgo(a.createdAt) }}</p>
          </li>
        </ul>
      </SectionCard>
    </template>
  </AppPage>
</template>
