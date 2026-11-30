<script setup lang="ts">
/**
 * The label that follows the pointer while a column is being dragged.
 *
 * Needs a `<TableRoot>` above it: it reads the dragged column from the root's drag state, and
 * there is nothing a prop could stand in for that the slot would not need too. Without one it
 * throws, through `requireTableContext`, rather than rendering nothing.
 *
 * Teleported to `<body>` because the header it starts in is `overflow: hidden`
 * on the scroll container and sticky besides — a ghost rendered in place would
 * be clipped the moment it left the cell.
 */
import { computed } from 'vue'
import { requireTableContext } from '../../core/context'
import { usePortalAttrs, usePortalStyle } from './portalTheme'

// A `<Teleport>` root has no element to inherit attributes, so the ghost takes them.
defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{ offsetX?: number; offsetY?: number }>(), {
  offsetX: 14,
  offsetY: 14,
})

const context = requireTableContext('ColumnDragGhost')
const dnd = computed(() => context.dnd)


const column = computed(() => {
  const id = dnd.value?.activeId.value
  if (!id) return undefined
  return context.columns.all.value.find((entry) => entry.id === id)
})

const portalStyle = usePortalStyle(() => column.value !== undefined)
const portalAttrs = usePortalAttrs()

const style = computed(() => {
  const pointer = dnd.value?.pointer.value ?? { x: 0, y: 0 }
  return { transform: `translate(${pointer.x + props.offsetX}px, ${pointer.y + props.offsetY}px)` }
})
</script>

<template>
  <Teleport v-if="column" to="body">
    <div v-bind="portalAttrs" :style="portalStyle">
      <div v-bind="$attrs" class="vt-drag-ghost" :style="style" aria-hidden="true">
        <slot :column="column">{{ column.header ?? column.id }}</slot>
      </div>
    </div>
  </Teleport>
</template>
