import type { BandEdge } from '../../core/columnGroups'

/**
 * Writes a band edge's overrides into a cell's style object.
 *
 * Custom properties rather than `border-color` and `border-width` directly:
 * the stylesheet keeps ownership of *whether* the rule is drawn at all, so a
 * band naming a colour still disappears when `--vtc-band-border-width` is
 * zeroed, and a caller who has restyled the edge entirely is not overridden by
 * a band def written for the default theme.
 *
 * Shared by the three cell components rather than repeated in each, since a
 * boundary has to look the same in the header, the body and the footer or it
 * stops reading as one line.
 *
 * Lives in primitives, not core: it writes theme property names, which the preset owns and core
 * must not know.
 */
export function paintBandEdge(style: Record<string, string>, edge: BandEdge | undefined): void {
  if (!edge) return
  if (edge.color) style['--vtc-band-border-color'] = edge.color
  if (edge.width) style['--vtc-band-border-width'] = edge.width
}
