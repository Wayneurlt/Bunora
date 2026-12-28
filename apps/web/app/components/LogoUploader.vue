<script setup lang="ts">
/** Uploads the business logo (PNG/JPEG/WebP, up to 2 MB). The server re-checks the real file type. */
const emit = defineEmits<{ uploaded: [] }>();
const session = useSessionStore();
const toast = useToast();
const file = ref<File | null>(null);
const uploading = ref(false);
const current = computed(() => (session.me?.business?.hasLogo ? `/api/business/logo?v=${session.logoVersion}` : null));

async function upload() {
  if (!file.value || uploading.value) return;
  if (file.value.size > 2 * 1024 * 1024) {
    toast.add({ title: 'File too large', description: 'Choose an image smaller than 2 MB.', color: 'error' });
    return;
  }
  uploading.value = true;
  try {
    const body = new FormData();
    body.append('file', file.value);
    await useApi()('/business/logo', { method: 'POST', body });
    await session.fetchMe();
    session.logoVersion++;
    file.value = null;
    toast.add({ title: 'Logo updated', color: 'success', icon: 'i-lucide-check' });
    emit('uploaded');
  } catch (e) {
    toast.add({ title: 'Upload failed', description: toApiError(e).message, color: 'error' });
  } finally {
    uploading.value = false;
  }
}
</script>

<template>
  <div class="flex flex-col sm:flex-row gap-5 items-start">
    <div class="size-24 shrink-0 rounded-lg ring-1 ring-default bg-elevated grid place-items-center overflow-hidden">
      <img v-if="current" :src="current" alt="Current logo" class="size-full object-contain p-2">
      <UIcon v-else name="i-lucide-image" class="size-8 text-dimmed" />
    </div>
    <div class="flex-1 w-full space-y-3">
      <UFileUpload
        v-model="file"
        accept="image/png,image/jpeg,image/webp"
        label="Drop your logo here"
        description="PNG, JPG or WebP · up to 2 MB · square works best"
        layout="list"
        class="w-full min-h-32"
      />
      <UButton :disabled="!file" :loading="uploading" icon="i-lucide-upload" label="Upload logo" @click="upload" />
    </div>
  </div>
</template>
