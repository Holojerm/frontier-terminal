// Where an alert permalink sends a reader next, read off the changes it cites
// (provider and entity type), never its prose: the lab, the cited record's own
// page where it has one, the dataset page, more alerts like it, and the feed.

import { isLab, LAB_DISPLAY, labPath } from '../../../core/shared/utils/lab-names'
import type { AlertView } from '../types/alerts'
import { alertAxis, alertLabs, AXIS_DISPLAY, AXIS_PATH } from './terminal-labs'

export interface AlertLink {
  label: string
  to: string
  /** A server route rather than a page: the feed. */
  external?: boolean
}

/** A cited record with a page of its own: a filing, a price-list entry. */
function recordLink(change: AlertView['changes'][number]): AlertLink | null {
  const [kind, ...rest] = change.entity_key.split(':')
  if (change.entity_type === 'filing' && kind === 'filing' && rest.length === 1) {
    return { label: 'The filing', to: `/filings/${rest[0]}` }
  }
  if (change.entity_type === 'model' && kind === 'model') {
    return { label: 'The model’s prices', to: `/prices/${change.entity_key}` }
  }
  return null
}

export function alertLinks(alert: Pick<AlertView, 'changes'>): AlertLink[] {
  const labs = alertLabs(alert).filter(isLab)
  const axis = alertAxis(alert)
  const lab = labs.length === 1 ? labs[0]! : null
  const links: AlertLink[] = labs.map((l) => ({ label: LAB_DISPLAY[l], to: labPath(l) }))

  const records = alert.changes.map(recordLink).filter((l): l is AlertLink => l !== null)
  if (records.length === 1) links.push(records[0]!)

  if (axis) {
    // /incidents filters its list by lab; the other dataset pages show every lab at once.
    const dataset =
      axis === 'incidents' && lab
        ? { label: `All ${LAB_DISPLAY[lab]} incidents`, to: `/incidents?lab=${lab}#incidents` }
        : { label: AXIS_DISPLAY[axis], to: AXIS_PATH[axis] }
    links.push(dataset)
  }

  const query = new URLSearchParams()
  if (lab) query.set('lab', lab)
  if (axis) query.set('topic', axis)
  const q = query.toString()
  links.push({ label: 'Alerts like this', to: q ? `/alerts?${q}` : '/alerts' })
  links.push({ label: 'Atom feed', to: '/alerts.xml', external: true })
  return links
}
