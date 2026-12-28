import ConfirmModal from '~/components/ConfirmModal.vue';

/** `await confirm({ title, ... })` resolves true when the user confirms. */
export function useConfirm() {
  const overlay = useOverlay();
  const modal = overlay.create(ConfirmModal);
  return async (opts: { title: string; description?: string; confirmLabel?: string; danger?: boolean }) => {
    const instance = modal.open(opts);
    return Boolean(await instance.result);
  };
}
