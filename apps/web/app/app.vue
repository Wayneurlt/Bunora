<template>
  <UApp :toaster="{ position: 'top-right', duration: 4500 }">
    <AppSplash />
    <NuxtLoadingIndicator color="var(--ui-primary)" :height="2" />
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>
