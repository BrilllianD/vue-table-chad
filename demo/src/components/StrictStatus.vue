<script setup lang="ts">
/**
 * The strict sibling of `TableStatus`: written here to show the other half of
 * the context seam.
 *
 * `requireTableContext` throws a named error when no root is above, which is
 * right for a control that cannot say anything without one; `TableStatus` uses
 * the optional `useTableContext` and degrades. The key itself is exported too,
 * so a component can `inject(TableContextKey)` with a default of its own, as
 * the second line below does.
 */
import { inject } from 'vue'
import { TableContextKey, requireTableContext } from '@brillliand/vue-table-chad'
import type { Employee } from '../data/dataset'

const context = requireTableContext<Employee>('StrictStatus')
// The same object by the raw key, for a consumer who wants their own fallback.
const sameContext = inject(TableContextKey, undefined)
</script>

<template>
  <p class="hint">
    <code>requireTableContext</code>: page {{ context.state.page.value }},
    {{ context.source.total.value }} rows. By <code>TableContextKey</code>:
    {{ sameContext === undefined ? 'no context' : 'the same context' }}.
  </p>
</template>
