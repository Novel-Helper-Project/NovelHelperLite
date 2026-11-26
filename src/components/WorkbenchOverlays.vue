<template>
  <component v-for="overlay in workbenchOverlays" :key="overlay.id" :is="overlay.component" />
</template>
<script setup lang="ts">
import { workbenchOverlays } from 'src/services/workbenchOverlays';
</script>
