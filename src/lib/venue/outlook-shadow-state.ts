/** Pure start-state rules for staging. An explicit pause overrides a legacy env start. */
export function shadowStart(stored:string|undefined,envStart:string|undefined):string|undefined {
  if(stored==='paused')return undefined;
  return stored || envStart || undefined;
}
export function shadowStartValid(value:string|undefined) {
  return Boolean(value && Number.isFinite(Date.parse(value)) && Date.parse(value)<=Date.now());
}
