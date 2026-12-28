/** A ref that follows `source` after `ms` of quiet (used for search boxes). */
export function refDebounced<T>(source: Ref<T>, ms = 300) {
  const out = ref(source.value) as Ref<T>;
  let t: ReturnType<typeof setTimeout> | undefined;
  watch(source, (v) => {
    clearTimeout(t);
    t = setTimeout(() => { out.value = v; }, ms);
  });
  onScopeDispose(() => clearTimeout(t));
  return out;
}
