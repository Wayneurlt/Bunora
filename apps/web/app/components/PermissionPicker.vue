<script setup lang="ts">
/**
 * Grouped permission checklist. In "override" mode each permission cycles
 * through Inherited → Granted → Denied for an individual employee.
 */
import type { PermissionGroup } from '@bunora/shared';

const props = defineProps<{
  groups: PermissionGroup[];
  mode: 'role' | 'override';
  /** Permissions the current user may hand out. */
  grantable: string[];
  /** For override mode: permissions the employee already gets from roles. */
  inherited?: string[];
  disabled?: boolean;
}>();
const selected = defineModel<string[]>('selected', { default: () => [] });
const overrides = defineModel<Record<string, 'GRANT' | 'DENY'>>('overrides', { default: () => ({}) });

const canGrant = (key: string) => props.grantable.includes(key);

function toggle(key: string, on: boolean) {
  selected.value = on ? [...new Set([...selected.value, key])] : selected.value.filter((k) => k !== key);
}
function toggleGroup(group: PermissionGroup, on: boolean) {
  const keys = group.permissions.map((p) => p.key).filter(canGrant);
  selected.value = on ? [...new Set([...selected.value, ...keys])] : selected.value.filter((k) => !keys.includes(k));
}
const groupState = (group: PermissionGroup) => {
  const n = group.permissions.filter((p) => selected.value.includes(p.key)).length;
  return n === 0 ? false : n === group.permissions.length ? true : 'indeterminate';
};

function effective(key: string) {
  const o = overrides.value[key];
  if (o === 'DENY') return false;
  if (o === 'GRANT') return true;
  return !!props.inherited?.includes(key);
}
function setOverride(key: string, value: 'INHERIT' | 'GRANT' | 'DENY') {
  const next = { ...overrides.value };
  if (value === 'INHERIT') delete next[key];
  else next[key] = value;
  overrides.value = next;
}
const overrideItems = [
  { label: 'From role', value: 'INHERIT' },
  { label: 'Allow', value: 'GRANT' },
  { label: 'Block', value: 'DENY' },
];
</script>

<template>
  <div class="xl:columns-2 gap-5 [&>*]:mb-5 [&>*:last-child]:mb-0">
    <fieldset v-for="group in groups" :key="group.key" class="break-inside-avoid rounded-lg ring-1 ring-default overflow-hidden">
      <legend class="sr-only">{{ group.label }}</legend>
      <div class="flex items-center justify-between gap-3 px-4 py-2.5 bg-elevated/60 border-b border-default">
        <span class="text-sm font-semibold text-highlighted">{{ group.label }}</span>
        <UCheckbox v-if="mode === 'role'" :model-value="groupState(group)" :disabled="disabled" label="All" @update:model-value="(v) => toggleGroup(group, v === true)" />
      </div>
      <ul class="divide-y divide-default">
        <li v-for="p in group.permissions" :key="p.key" class="flex items-start gap-3 px-4 py-2.5">
          <template v-if="mode === 'role'">
            <UCheckbox
              :model-value="selected.includes(p.key)"
              :disabled="disabled || (!canGrant(p.key) && !selected.includes(p.key))"
              :ui="{ root: 'flex-1' }"
              @update:model-value="(v) => toggle(p.key, v === true)"
            >
              <template #label>
                <span class="text-sm font-medium">{{ p.label }}</span>
                <UBadge v-if="p.sensitive" color="warning" variant="subtle" size="sm" label="Sensitive" class="ml-2 align-middle" />
              </template>
              <template #description><span class="text-xs text-muted">{{ p.description }}</span></template>
            </UCheckbox>
          </template>
          <template v-else>
            <div class="flex-1 min-w-0">
              <p class="text-sm font-medium flex items-center gap-2">
                <UIcon :name="effective(p.key) ? 'i-lucide-circle-check' : 'i-lucide-circle-minus'" :class="effective(p.key) ? 'text-success' : 'text-dimmed'" class="size-4 shrink-0" />
                {{ p.label }}
                <UBadge v-if="p.sensitive" color="warning" variant="subtle" size="sm" label="Sensitive" />
              </p>
              <p class="text-xs text-muted pl-6">{{ p.description }}<template v-if="inherited?.includes(p.key)"> · included in role</template></p>
            </div>
            <USelect
              :model-value="overrides[p.key] ?? 'INHERIT'"
              :items="overrideItems.filter((i) => i.value !== 'GRANT' || canGrant(p.key) || overrides[p.key] === 'GRANT')"
              value-key="value"
              size="sm"
              class="w-32 shrink-0"
              :disabled="disabled"
              :aria-label="`${p.label} access`"
              @update:model-value="(v) => setOverride(p.key, v as 'INHERIT' | 'GRANT' | 'DENY')"
            />
          </template>
        </li>
      </ul>
    </fieldset>
  </div>
</template>
