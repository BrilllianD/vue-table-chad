<script setup lang="ts">
/**
 * The fake server's two dials, which the Server and Editing views both show: written once, so the
 * 0.5 failure rate and the latency range cannot differ between them. What else a view adds to the
 * group goes in the default slot.
 */
import ControlGroup from './ControlGroup.vue'
import RangeControl from './RangeControl.vue'
import ToggleControl from './ToggleControl.vue'

defineProps<{
  /** What "flaky" does in this view. */
  flakyHint: string
  /** A sentence under the group. */
  hint?: string
}>()

const latencyMs = defineModel<number>('latencyMs', { required: true })
const failureRate = defineModel<number>('failureRate', { required: true })
</script>

<template>
  <ControlGroup legend="The fake server" :hint="hint">
    <RangeControl v-model="latencyMs" label="latency" :min="0" :max="2000" :step="50" unit="ms" />
    <ToggleControl
      :model-value="failureRate > 0"
      label="flaky"
      :hint="flakyHint"
      @update:model-value="failureRate = $event ? 0.5 : 0"
    />
    <slot />
  </ControlGroup>
</template>
