<script setup lang="ts">
/**
 * What a primitive sees when it asks for the labels, by both routes.
 *
 * A child on purpose: `inject` reads the *parent's* provides, so the same
 * component that calls `provideTableLabels` would only ever find the default.
 */
import { computed, inject } from 'vue'
import { TableLabelsKey, useTableLabels } from '@brillliand/vue-table-chad'

const injected = useTableLabels()
// The same thing by the raw key, for a consumer whose own default is not English.
const injectedByKey = inject(TableLabelsKey, undefined)
const keyedPagination = computed(() => injectedByKey?.value.pagination)
</script>

<template>
  <p class="hint">
    <code>useTableLabels().value.pagination</code> is
    <code data-test="labels-injected">{{ injected.pagination }}</code>, and injected straight off
    <code>TableLabelsKey</code>: <code data-test="labels-keyed">{{ keyedPagination }}</code>
  </p>
</template>
