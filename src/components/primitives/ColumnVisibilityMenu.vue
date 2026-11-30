<script setup lang="ts">
/**
 * Show/hide columns, reorder them, and pin them to either edge. Reordering is
 * button-driven rather than drag-only so it stays keyboard-accessible.
 *
 * The panel is teleported to `<body>` and positioned from the trigger's rect,
 * so a scroll container or a window frame with `overflow: hidden` cannot clip it.
 */
import { computed, nextTick, ref, watch } from 'vue'
import { requireTableContext, useTableLabels } from '../../core/context'
import { usePortalAttrs, usePortalStyle } from './portalTheme'
import type { PinSide } from '../../core/types'
import SelectionCheckbox from './SelectionCheckbox.vue'
import { closeOnEscape, refocusAfterMove, returnFocus, useMenuDismiss } from './useMenuDismiss'
import { usePopoverPosition } from './usePopoverPosition'
import { useOpenState } from './useOpenState'

const props = withDefaults(
  defineProps<{
    /** The trigger's text. Defaults to the table's `columns` label. */
    label?: string
    /**
     * Whether the panel is open. Bind it with `v-model:open` to open or close the panel from
     * outside; left unbound, the popover keeps its own state.
     */
    open?: boolean
  }>(),
  // Boolean props cast an absent value to `false`, which would read as a bound, closed panel.
  { open: undefined },
)

const emit = defineEmits<{ 'update:open': [open: boolean] }>()

const context = requireTableContext('ColumnVisibilityMenu')
const labels = useTableLabels()
/** The prop wins; the record is only where its default comes from. */
const triggerLabel = computed(() => props.label ?? labels.value.columns)
const open = useOpenState(
  () => props.open,
  (value) => emit('update:open', value),
)
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)

/** The CSS `min-width`, used until the panel is rendered and can be measured. */
const PANEL_WIDTH = 260


const portalStyle = usePortalStyle(() => open.value)
const portalAttrs = usePortalAttrs()

const columns = computed(() => context.columns.all.value)
/**
 * Never let the user hide the last column on screen. A column folded away by a
 * band is visible but not on screen, so it does not count.
 */
const visibleCount = computed(
  () => columns.value.filter((column) => column.visible && !column.collapsed).length,
)

function canHide(columnId: string): boolean {
  const column = columns.value.find((entry) => entry.id === columnId)
  if (!column) return false
  if (column.hideable === false) return false
  // A folded-away column stays hideable: hiding it removes nothing from screen.
  return !(column.visible && !column.collapsed && visibleCount.value <= 1)
}

async function move(event: MouseEvent, columnId: string, delta: number): Promise<void> {
  const order = columns.value.map((column) => column.id)
  const index = order.indexOf(columnId)
  context.columns.moveColumn(columnId, index + delta)
  // Reordering re-inserts this row, which costs the button its focus.
  await refocusAfterMove(event.currentTarget as HTMLElement, delta)
}

function cyclePin(columnId: string, current: PinSide | false): void {
  const next: PinSide | false = current === false ? 'left' : current === 'left' ? 'right' : false
  context.columns.setPinned(columnId, next)
}

// The root and the teleported panel both need it: a key pressed in the panel bubbles through
// <body>, not through the root.
function onEscape(event: KeyboardEvent): void {
  if (closeOnEscape(event, open)) returnFocus(trigger.value)
}

const onFocusOut = useMenuDismiss(open, (node) =>
  Boolean(root.value?.contains(node) || panel.value?.contains(node)),
)

const { style: panelStyle, update: updatePosition } = usePopoverPosition({
  root,
  panel,
  open,
  enabled: true,
  width: PANEL_WIDTH,
  align: 'end',
})

watch(open, (isOpen) => {
  if (!isOpen) return
  updatePosition()
  void nextTick(() => {
    // Re-run now that the panel has a measurable height, then move focus in:
    // the panel no longer follows the trigger in DOM order.
    updatePosition()
    panel.value?.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled)')?.focus()
  })
})
</script>

<template>
  <div ref="root" class="vt-columns-menu" @focusout="onFocusOut" @keydown.esc="onEscape">
    <button
      ref="trigger"
      type="button"
      class="vt-btn"
      aria-haspopup="dialog"
      :aria-expanded="open"
      @click="open = !open"
    >
      {{ triggerLabel }} ▾
    </button>

    <Teleport to="body">
    <div
      v-if="open"
      ref="panel"
      class="vt-columns-panel"
      v-bind="portalAttrs"
      :style="[panelStyle, portalStyle]"
      role="dialog"
      :aria-label="labels.columnOptions"
      @focusout="onFocusOut"
      @keydown.esc="onEscape"
    >
      <!-- The actions lead, because the row list below grows with the column count. -->
      <div class="vt-columns-actions">
        <button type="button" class="vt-btn vt-btn-link" @click="context.columns.showAll()">
          {{ labels.showAll }}
        </button>
        <button type="button" class="vt-btn vt-btn-link" @click="context.columns.resetLayout()">
          {{ labels.resetLayout }}
        </button>
      </div>

      <div v-for="(column, index) in columns" :key="column.id" class="vt-columns-row">
        <SelectionCheckbox
          :model-value="column.visible"
          :disabled="!canHide(column.id)"
          :label="labels.showColumn(column.header ?? column.id)"
          @update:model-value="context.columns.toggleVisibility(column.id)"
        />
        <span class="vt-columns-label">{{ column.header ?? column.id }}</span>

        <button
          type="button"
          class="vt-btn vt-btn-icon"
          :disabled="index === 0"
          :aria-label="labels.moveUp"
          @click="move($event, column.id, -1)"
        >
          ↑
        </button>
        <button
          type="button"
          class="vt-btn vt-btn-icon"
          :disabled="index === columns.length - 1"
          :aria-label="labels.moveDown"
          @click="move($event, column.id, 1)"
        >
          ↓
        </button>
        <button
          type="button"
          class="vt-btn vt-btn-icon"
          :data-active="!!column.pinned || undefined"
          :title="labels.pinState(column.pinned || 'none')"
          :aria-label="labels.pinColumn(column.header ?? column.id)"
          @click="cyclePin(column.id, column.pinned)"
        >
          {{ column.pinned === 'left' ? '⇤' : column.pinned === 'right' ? '⇥' : '⇔' }}
        </button>
      </div>
    </div>
    </Teleport>
  </div>
</template>
