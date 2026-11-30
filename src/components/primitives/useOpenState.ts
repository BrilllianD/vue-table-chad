import { computed, ref, type WritableComputedRef } from 'vue'

/**
 * The open state of a popover that can be driven from outside or left alone.
 *
 * Semi-controlled: when the caller binds `open`, the prop decides, as it does on
 * `TableContextMenu`; unbound, the component keeps its own state, because the
 * popovers worked that way before they took the prop and must keep working. Every
 * write is reported through `emit`, so `v-model:open` follows a click, Escape or an
 * outside press.
 *
 * A writable computed rather than a bare value because the dismiss and position
 * helpers take a `Ref<boolean>` and write to it.
 */
export function useOpenState(
  prop: () => boolean | undefined,
  emit: (open: boolean) => void,
): WritableComputedRef<boolean> {
  const local = ref(prop() ?? false)
  return computed({
    get: () => prop() ?? local.value,
    set: (value) => {
      local.value = value
      emit(value)
    },
  })
}
