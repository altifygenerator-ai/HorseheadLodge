import {coexistenceRequested} from './public-shadow-policy.mjs';
import {database} from './db';
import {outlookDiscoveryEnabled,parsePreviewSelection} from './graph';
import type {PreviewOutlookSelection} from './graph';

const key='outlook_preview_selection_v1';
export async function readPreviewSelection():Promise<PreviewOutlookSelection|null>{
  if(!outlookDiscoveryEnabled())return null;
  const [row]=await database()<{value:string}[]>`select value from venue_state where key=${key}`;
  if(!row)return null;
  const selected=parsePreviewSelection(JSON.parse(row.value));
  if(!selected)throw Error('Invalid saved Outlook selection.');
  return selected;
}

/** Called only by the authenticated owner diagnostic after a complete live probe.
 * Never overwrite an existing pin or accept a browser-supplied ID.
 */
export async function pinPreviewSelection(selection:PreviewOutlookSelection):Promise<PreviewOutlookSelection>{
  if(coexistenceRequested()||!outlookDiscoveryEnabled()||!parsePreviewSelection(selection))throw Error('Outlook selection is unavailable.');
  await database()`insert into venue_state(key,value) values(${key},${JSON.stringify(selection)}) on conflict(key) do nothing`;
  const saved=await readPreviewSelection();
  if(!saved||JSON.stringify(saved)!==JSON.stringify(selection))throw Error('Outlook selection changed; reload diagnostics.');
  return saved;
}
