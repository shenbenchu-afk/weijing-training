export {CATALOG_VERSION,CATALOG_SOURCE,iconPath as catalogIcon} from '../shared/catalog.mjs';
import {CATALOG_VERSION} from '../shared/catalog.mjs';

const dataFiles = new Map();
const supported = new Set(['champion', 'item', 'spell', 'rune']);

export function loadCatalog(kind) {
  if (!supported.has(kind) && kind !== 'heroes') return Promise.resolve([]);
  if (!dataFiles.has(kind)) {
    const request = fetch('/src/library/data/' + kind + '.json?v=' + CATALOG_VERSION)
      .then(response => {
        if (!response.ok) throw new Error('版本资料暂时无法读取');
        return response.json();
      })
      .catch(error => { dataFiles.delete(kind); throw error; });
    dataFiles.set(kind, request);
  }
  return dataFiles.get(kind);
}
