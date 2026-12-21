import { page, table, badge } from '../components/tables.js';
import { escapeHtml } from '../utils/html.js';

const CENTRAL = 'INV CRR 5 3 26';
const CONFIGURED_RANGES = [
  { local: 'INVCARTAGENITA', aliases: ['CARTAGENITA', 'CARTAGENITA / VITAL'], type: 'REMISION', start: 15451, end: 15500, current: 15496 },
  { local: 'INVCARTAGENITAII', aliases: ['CARTAGENITA II'], type: 'REMISION', start: 15851, end: 15900, current: 15857 },
  { local: 'INVCRR5317', aliases: ['LOCAL ESQUINA'], type: 'REMISION', start: 14051, end: 14100, current: 14100, active: false },
  { local: 'INVCRR5326', aliases: ['CR 5 #3-26', 'CR 5 -3-26'], type: 'REMISION', start: 15801, end: 15850, current: 15821 },
  { local: 'INVCRR5556', aliases: ['INV CRR 5 5 56', 'CR 5 - 56', 'CR 5 #5 SUR'], type: 'REMISION', start: 15701, end: 15750, current: 15734 },
  { local: 'INVCRR76A15', aliases: ['CR 7 #6A-15'], type: 'REMISION', start: 15651, end: 15700 },
  { local: 'INVMANABLANCA', aliases: ['MANABLANCA', 'LOCAL MANABLANCA'], type: 'REMISION', start: 15751, end: 15800, current: 15791 },
  { local: 'INVCARTAGENITA', aliases: ['CARTAGENITA'], type: 'RECIBO', start: 5551, end: 5600 },
  { local: 'INVCARTAGENITAII', aliases: ['CARTAGENITA II'], type: 'RECIBO', start: 5751, end: 5800 },
  { local: 'INVCRR5317', aliases: [], type: 'RECIBO', start: 5101, end: 5150 },
  { local: 'INVCRR5326', aliases: ['CR 5 #3-26', 'CR 5 -3-26'], type: 'RECIBO', start: 5651, end: 5700 },
  { local: 'INVCRR5556', aliases: ['INV CRR 5 5 56', 'CR 5 - 56', 'CR 5 #5 SUR'], type: 'RECIBO', start: 5501, end: 5550 },
  { local: 'INVMANABLANCA', aliases: ['MANABLANCA', 'LOCAL MANABLANCA'], type: 'RECIBO', start: 5701, end: 5750 }
];
const CONFIGURED_LOCAL_LABELS = {
  INVCARTAGENITA: 'INV CARTAGENITA',
  INVCARTAGENITAII: 'INV CARTAGENITA II',
  INVCRR5317: 'INV CRR 5 3 17',
  INVCRR5326: 'INV CRR 5 3 26',
  INVCRR5556: 'INV CRR 5 5 56',
  INVCRR76A15: 'INV CRR 7 6A 15',
  INVMANABLANCA: 'INV MANABLANCA'
};
const labelType = value => String(value).toUpperCase() === 'RECIBO' ? 'Recibos' : 'Remisiones';
const range = item => `${escapeHtml(item.startNumber)} - ${escapeHtml(item.endNumber)}`;
const dateLabel = item => item.historicalDate || String(item.sentAt || '').slice(0, 10) || '-';
const localKey = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const localLabel = item => item.destinationName || item.storeId || 'Sin local';
const configuredRangeFor = item => {
  const keys = [item?.storeId, item?.destinationName].map(localKey);
  const type = String(item?.type || 'REMISION').toUpperCase();
  return CONFIGURED_RANGES.find(config => config.type === type && Number(item.startNumber) === config.start && Number(item.endNumber) === config.end)
    || CONFIGURED_RANGES.find(config => config.type === type && [config.local, ...config.aliases.map(localKey)].some(key => keys.includes(key)));
};
const isConfiguredLocal = (item, config) => [item?.storeId, item?.destinationName].map(localKey).some(key => [config.local, ...config.aliases.map(localKey)].includes(key));
const localIdentity = (value, type) => CONFIGURED_RANGES.find(config => config.type === type && [config.local, ...config.aliases.map(localKey)].includes(localKey(value)))?.local || localKey(value);
export function configuredTalonarioOwnerLabel(type, startNumber, endNumber) {
  const config = CONFIGURED_RANGES.find(item => item.type === String(type || 'REMISION').toUpperCase() && item.start === Number(startNumber) && item.end === Number(endNumber));
  return config ? CONFIGURED_LOCAL_LABELS[config.local] || config.local : '';
}
export function configuredTalonarioOwnerMatches(type, startNumber, endNumber, localValues = []) {
  const config = CONFIGURED_RANGES.find(item => item.type === String(type || 'REMISION').toUpperCase() && item.start === Number(startNumber) && item.end === Number(endNumber));
  if (!config) return true;
  const allowed = [config.local, ...config.aliases.map(localKey)];
  return localValues.map(localKey).some(key => allowed.includes(key));
}
const isCentralStore = item => {
  if (localKey(String(item?.storeId || item?.destinationName || item?.sentFrom || CENTRAL)) !== localKey(CENTRAL)) return false;
  const status = String(item?.status || '').toUpperCase();
  const hasDestination = Boolean(item?.destinationStoreId && (localKey(item.destinationStoreId) !== localKey(CENTRAL) || item?.sentAt));
  const isActiveCentralLocalRange = CONFIGURED_RANGES.some(config => config.type === String(item?.type || 'REMISION').toUpperCase() && Number(item?.startNumber) === config.start && Number(item?.endNumber) === config.end) && status !== 'ALMACENADO' && !item?.historical && !item?.historicalDate;
  const hasLocalAssignment = Boolean(item?.destinationStoreId && item?.sentAt);
  return !(hasDestination || hasLocalAssignment || isActiveCentralLocalRange);
};
const isHistoricalCentralEntry = item => Boolean(item?.historical || item?.historicalDate) && isCentralStore(item);
const localGroupKey = item => `${configuredRangeFor(item)?.local || localKey(localLabel(item))}:${String(item.type || 'REMISION').toUpperCase()}`;
const isConfiguredCurrent = item => {
  const config = configuredRangeFor(item);
  return Boolean(config && !isCentralStore(item) && isConfiguredLocal(item, config) && Number(item.startNumber) === config.start && Number(item.endNumber) === config.end);
};
const normalizeConfiguredDisplayItems = (items = [], sales = []) => (Array.isArray(items) ? items : []).map(item => {
  const copy = { ...item };
  if (!isConfiguredCurrent(copy)) return copy;
  const config = configuredRangeFor(copy);
  const documents = talonarioSalesDocuments(copy, sales);
  const start = Number(copy.startNumber);
  const end = Number(copy.endNumber);
  const savedCurrent = Number(copy.currentNumber ?? start - 1);
  copy.currentNumber = Math.max(savedCurrent, ...documents, config?.current !== undefined ? Number(config.current) : start - 1);
  return copy;
});
const isConfiguredCurrentCentral = item => isCentralStore(item) && isConfiguredCurrent(item);
const isExactCurrent = item => isConfiguredCurrent(item);
const hasActualSendEvidence = item => {
  const destination = String(item.destinationStoreId || item.destinationName || item.sentFrom || '').trim();
  const sentAt = String(item.sentAt || '').trim();
  return Boolean(sentAt && (item.destinationStoreId || destination && destination !== CENTRAL));
};
const isCentralSendSource = item => localKey(item?.storeId) === localKey(CENTRAL)
  && Boolean(item?.destinationStoreId && localKey(item.destinationStoreId) !== localKey(CENTRAL) && item?.sentAt);
function activeRangeWinner(items = []) {
  const candidates = (items || []).filter(item => {
    const status = String(item.status || '').toUpperCase();
    const current = Number(item.currentNumber ?? item.startNumber ?? 0);
    return status === 'EN_USO' && current >= Number(item.startNumber || 0);
  });
  if (!candidates.length) return null;
  return [...candidates].sort((left, right) => Number(right.startNumber) - Number(left.startNumber))[0];
}
function isCurrentActiveRange(item, items = []) {
  const sameGroup = items.filter(candidate => localGroupKey(candidate) === localGroupKey(item));
  const current = activeRangeWinner(sameGroup);
  if (!current) return isConfiguredCurrent(item) && String(item.status || '').toUpperCase() === 'EN_USO';
  return String(item.id) === String(current.id);
}
function currentAssignedRange(item, items = []) {
  const candidates = items.filter(candidate =>
    !isCentralSendSource(candidate)
    && !candidate.historical
    && !candidate.historicalDate
    && localGroupKey(candidate) === localGroupKey(item)
    && ['EN_USO', 'ENVIADO'].includes(String(candidate.status || '').toUpperCase())
  );
  return [...candidates].sort((left, right) =>
    Number(right.startNumber) - Number(left.startNumber)
    || Number(String(right.status || '').toUpperCase() === 'EN_USO') - Number(String(left.status || '').toUpperCase() === 'EN_USO')
    || Number(right.currentNumber || 0) - Number(left.currentNumber || 0)
    || dateLabel(right).localeCompare(dateLabel(left))
    || String(left.id || '').localeCompare(String(right.id || ''))
  )[0] || null;
}
export function normalizeActiveTalonarios(items = [], sales = []) {
  if (!Array.isArray(items)) return [];
  const groups = new Map();
  for (const item of items) {
    const key = localGroupKey(item);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  for (const item of items) {
    const status = String(item.status || '').toUpperCase();
    if ((item.historical || item.historicalDate) && status === 'EN_USO') {
      item.status = 'TERMINADO';
      continue;
    }
    const current = Number(item.currentNumber ?? item.startNumber ?? 0);
    const start = Number(item.startNumber || 0);
    const end = Number(item.endNumber || start);
    const isCentral = isCentralStore(item);
    const configured = configuredRangeFor(item);
    if (configured && !isCentral && !isConfiguredLocal(item, configured)) {
      item.storeId = CONFIGURED_LOCAL_LABELS[configured.local] || configured.local;
      item.destinationName = CONFIGURED_LOCAL_LABELS[configured.local] || configured.local;
    }
    const wasTerminated = status === 'TERMINADO';
    const documents = !isCentral && !item.historical && !item.historicalDate
      ? talonarioSalesDocuments(item, sales)
      : [];
    if (documents.length) {
      item.currentNumber = Math.max(current, ...documents);
      if (item.currentNumber >= end || wasTerminated) item.status = 'TERMINADO';
      else item.status = 'EN_USO';
    }
    if (configured && isConfiguredCurrent(item)) {
      if (!documents.length && configured.current !== undefined && current < Number(configured.current)) {
        item.currentNumber = Number(configured.current);
      }
      const newerRangeInUse = (groups.get(localGroupKey(item)) || []).some(candidate =>
        candidate !== item
        && !isCentralStore(candidate)
        && !candidate.historical
        && !candidate.historicalDate
        && Number(candidate.startNumber) > start
        && talonarioSalesDocuments(candidate, sales).length > 0
      );
      item.status = configured.active === false
        || wasTerminated
        || Number(item.currentNumber ?? start - 1) >= end
        || newerRangeInUse
        ? 'TERMINADO'
        : 'EN_USO';
      continue;
    }
    if (isCentral && ['TERMINADO', 'ENVIADO', 'EN_USO'].includes(status) && !hasActualSendEvidence(item)) {
      if (isConfiguredCurrentCentral(item)) {
        item.status = 'EN_USO';
        item.currentNumber = Math.max(current, start);
        continue;
      }
      if (isHistoricalCentralEntry(item)) {
        item.storeId = CENTRAL;
        item.destinationName = CENTRAL;
        continue;
      }
      item.storeId = CENTRAL;
      item.destinationName = CENTRAL;
      item.status = 'ALMACENADO';
      item.currentNumber = Math.max(current, start);
      continue;
    }
    if (isCentral && status === 'ALMACENADO') {
      continue;
    }
    if (isExactCurrent(item)) {
      item.status = configured?.active === false ? 'TERMINADO' : 'EN_USO';
    } else if (configured && Number(item.startNumber) > configured.start && hasActualSendEvidence(item)) {
      if (documents.length) {
        item.currentNumber = Math.max(Number(item.currentNumber ?? start - 1), ...documents);
        item.status = Number(item.currentNumber) >= end ? 'TERMINADO' : 'EN_USO';
      } else {
        item.status = 'ENVIADO';
      }
    } else if (status === 'ENVIADO' && hasActualSendEvidence(item)) {
      continue;
    } else if (!isCentral && ['EN_USO', 'ENVIADO'].includes(status)) {
      continue;
    } else if (status === 'TERMINADO') {
      continue;
    } else if (status !== 'ALMACENADO' || !isCentral) {
      item.status = 'TERMINADO';
    }
  }
  for (const matches of groups.values()) {
    const configured = matches.map(configuredRangeFor).find(Boolean);
    if (configured) {
      for (const item of matches) {
        const status = String(item.status || '').toUpperCase();
        if (isCentralStore(item) && hasActualSendEvidence(item)) {
          item.status = 'ENVIADO';
          continue;
        }
        if (isCentralStore(item) || status === 'ALMACENADO' || isConfiguredCurrent(item)) continue;
        if (Number(item.startNumber) < configured.start && status === 'EN_USO') item.status = 'TERMINADO';
        if (Number(item.startNumber) > configured.start && status === 'EN_USO') {
          const documents = talonarioSalesDocuments(item, sales);
          if (documents.length) {
            item.currentNumber = Math.max(Number(item.currentNumber ?? Number(item.startNumber) - 1), ...documents);
            item.status = Number(item.currentNumber) >= Number(item.endNumber) ? 'TERMINADO' : 'EN_USO';
          } else {
            item.status = hasActualSendEvidence(item) ? 'ENVIADO' : 'TERMINADO';
          }
        }
      }
      continue;
    }
    const started = matches.filter(item => {
      const status = String(item.status || '').toUpperCase();
      const current = Number(item.currentNumber ?? item.startNumber ?? 0);
      const start = Number(item.startNumber || 0);
      return status !== 'ALMACENADO' && status !== 'TERMINADO' && current >= start && !(isCentralStore(item) && hasActualSendEvidence(item));
    });
    const active = [...started]
      .filter(item => Number(item.currentNumber ?? item.startNumber ?? 0) < Number(item.endNumber || item.startNumber || 0))
      .sort((left, right) => Number(right.startNumber) - Number(left.startNumber))[0]
      || matches.find(item => isExactCurrent(item));
    const nextSent = active
      ? [...matches]
        .filter(item => Number(item.startNumber) > Number(active.startNumber) && ['ENVIADO', 'EN_USO'].includes(String(item.status || '').toUpperCase()))
        .sort((left, right) => Number(left.startNumber) - Number(right.startNumber))[0]
      : null;
    for (const item of matches) {
      const current = Number(item.currentNumber ?? item.startNumber ?? 0);
      const start = Number(item.startNumber || 0);
      const end = Number(item.endNumber || start);
      const status = String(item.status || '').toUpperCase();
      const isCentral = isCentralStore(item);
      const startedInRange = current >= start;
      if (isCentral && hasActualSendEvidence(item)) {
        item.status = 'ENVIADO';
        continue;
      }
      if (isCentral && ['TERMINADO', 'ENVIADO', 'EN_USO'].includes(status) && !hasActualSendEvidence(item)) {
        if (isConfiguredCurrentCentral(item)) {
          item.status = 'EN_USO';
          item.currentNumber = Math.max(current, start);
          continue;
        }
        if (isHistoricalCentralEntry(item)) {
          item.storeId = CENTRAL;
          item.destinationName = CENTRAL;
          continue;
        }
        item.storeId = CENTRAL;
        item.destinationName = CENTRAL;
        item.status = 'ALMACENADO';
        item.currentNumber = Math.max(current, start);
        continue;
      }
      if (isCentral && status === 'ALMACENADO') {
        continue;
      }
      if (active && item.id === active.id) {
        item.status = 'EN_USO';
        continue;
      }
      if (active && Number(item.startNumber) < Number(active.startNumber)) {
        item.status = 'TERMINADO';
        continue;
      }
      if (active && item.id === active.id && isExactCurrent(item)) {
        item.status = 'EN_USO';
        continue;
      }
      if (nextSent && item.id === nextSent.id && status === 'ENVIADO') {
        item.status = 'ENVIADO';
        continue;
      }
      if (status !== 'TERMINADO' && startedInRange && current < end) {
        item.status = 'EN_USO';
        continue;
      }
      if (status === 'TERMINADO' || (!isCentral && status !== 'ALMACENADO')) {
        item.status = 'TERMINADO';
      }
    }
  }
  const activeAssignments = new Map();
  for (const item of items) {
    if (isCentralSendSource(item) || item.historical || item.historicalDate || String(item.status || '').toUpperCase() !== 'EN_USO') continue;
    const key = `${localGroupKey(item)}:${String(item.type || 'REMISION').toUpperCase()}:${Number(item.startNumber)}:${Number(item.endNumber)}`;
    if (!activeAssignments.has(key)) activeAssignments.set(key, []);
    activeAssignments.get(key).push(item);
  }
  for (const duplicates of activeAssignments.values()) {
    if (duplicates.length < 2) continue;
    const winner = [...duplicates].sort((left, right) =>
      talonarioSalesDocuments(right, sales).length - talonarioSalesDocuments(left, sales).length
      || Number(right.currentNumber || 0) - Number(left.currentNumber || 0)
      || dateLabel(right).localeCompare(dateLabel(left))
      || String(left.id || '').localeCompare(String(right.id || ''))
    )[0];
    for (const duplicate of duplicates) {
      if (duplicate !== winner) duplicate.status = 'TERMINADO';
    }
  }
  return items;
}
export function availableCentralTalonarios(items = [], type = 'REMISION') {
  if (!Array.isArray(items)) return [];
  const normalized = normalizeActiveTalonarios(items.map(item => ({ ...item })));
  const normalizedType = String(type || 'REMISION').toUpperCase();
  const assignedRanges = new Set(normalized
    .filter(item => String(item.type || 'REMISION').toUpperCase() === normalizedType && !isCentralStore(item))
    .map(item => `${Number(item.startNumber)}:${Number(item.endNumber)}`));
  return normalized
    .filter(item => String(item.type || 'REMISION').toUpperCase() === normalizedType
      && isCentralStore(item)
      && String(item.status || '').toUpperCase() === 'ALMACENADO'
      && !assignedRanges.has(`${Number(item.startNumber)}:${Number(item.endNumber)}`))
    .sort((left, right) => Number(left.startNumber) - Number(right.startNumber));
}
export const nextAvailableCentralTalonario = (items = [], type = 'REMISION') => availableCentralTalonarios(items, type)[0] || null;
const numberLabel = value => Number(value).toLocaleString('es-CO');
const saleNumber = (sale, talonario = null) => {
  const raw = Number(String(sale.invoiceNumber ?? sale.numero_factura ?? sale.numeroFactura ?? sale.factura ?? sale.invoice ?? sale.invoiceId ?? sale.invoice_id ?? '').trim());
  if (!Number.isInteger(raw) || !talonario) return raw;
  if (raw >= Number(talonario.startNumber) && raw <= Number(talonario.endNumber)) return raw;
  const shifted = raw + 10000;
  return shifted >= Number(talonario.startNumber) && shifted <= Number(talonario.endNumber) ? shifted : raw;
};
const saleType = sale => String(sale.documentType || sale.document_type || sale.tipoDocumento || sale.tipo_documento || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
export function talonarioSalesDocuments(talonario, sales = [], options = {}) {
  const start = Number(talonario.startNumber);
  const end = Number(talonario.endNumber);
  const type = String(talonario.type || 'REMISION').toUpperCase();
  const isCartagenitaIIHistory = type === 'REMISION' && start === 15401 && end === 15450 && localKey(localLabel(talonario)) === localKey('Cartagenita');
  const owner = isCartagenitaIIHistory ? localKey('INV CARTAGENITA II') : localIdentity(localLabel(talonario), type);
  return sales.filter(sale => {
    const number = saleNumber(sale, talonario);
    const documentType = saleType(sale);
    const saleStore = sale.storeId || sale.store_id || sale.store || sale.localId || sale.local_id || sale.localOrigen || sale.local_origen || sale.local;
    const sameLocal = options.includeOtherStores === true || !saleStore || localIdentity(saleStore, type) === owner;
    return Number.isInteger(number) && number >= start && number <= end && (!documentType || documentType === type) && sameLocal;
  }).map(sale => saleNumber(sale, talonario));
}
export function justifiedTalonarioDocuments(talonarios = [], justifications = []) {
  const talonariosById = new Map((Array.isArray(talonarios) ? talonarios : []).map(item => [String(item.id), item]));
  return (Array.isArray(justifications) ? justifications : []).flatMap(justification => {
    if (String(justification.status || 'JUSTIFICADA').toUpperCase() !== 'JUSTIFICADA') return [];
    const talonarioId = String(justification.talonarioId || '');
    const talonario = talonariosById.get(talonarioId);
    const number = Number(justification.number);
    if (!talonario || !Number.isInteger(number) || number < Number(talonario.startNumber) || number > Number(talonario.endNumber)) return [];
    return [{
      id: String(justification.id || `${talonarioId}-${number}`),
      talonarioId,
      number,
      type: String(talonario.type || 'REMISION').toUpperCase(),
      storeId: String(talonario.destinationName || talonario.storeId || ''),
      startNumber: Number(talonario.startNumber),
      endNumber: Number(talonario.endNumber),
      reason: String(justification.reason || ''),
      notes: String(justification.notes || ''),
      date: String(justification.createdAt || justification.date || ''),
    }];
  });
}
export function justifiedTalonarioDocumentsForLocal(talonario, talonarios = [], justifications = []) {
  const type = String(talonario?.type || 'REMISION').toUpperCase();
  const owner = localIdentity(localLabel(talonario), type);
  return justifiedTalonarioDocuments(talonarios, justifications)
    .filter(document => document.type === type && localIdentity(document.storeId, type) === owner)
    .sort((left, right) => left.number - right.number || left.talonarioId.localeCompare(right.talonarioId));
}
export function deduplicateTalonarioHistory(items = []) {
  const statusPriority = { EN_USO: 3, ENVIADO: 2, TERMINADO: 1 };
  const unique = new Map();
  for (const item of items) {
    const type = String(item.type || 'REMISION').toUpperCase();
    const key = `${localIdentity(localLabel(item), type)}:${type}:${Number(item.startNumber)}:${Number(item.endNumber)}`;
    const existing = unique.get(key);
    const priority = statusPriority[String(item.status || '').toUpperCase()] || 0;
    const existingPriority = statusPriority[String(existing?.status || '').toUpperCase()] || 0;
    const preferred = isConfiguredCurrent(item) && !item.historical && !item.historicalDate;
    const existingPreferred = existing && isConfiguredCurrent(existing) && !existing.historical && !existing.historicalDate;
    if (!existing || preferred && !existingPreferred || preferred === existingPreferred && (priority > existingPriority || (priority === existingPriority && dateLabel(item) > dateLabel(existing)))) unique.set(key, item);
  }
  return [...unique.values()];
}
export function currentTalonarioNumber(talonario, sales = []) {
  const start = Number(talonario.startNumber);
  const documents = talonarioSalesDocuments(talonario, sales);
  const savedCurrent = Number(talonario.currentNumber ?? start - 1);
  return Math.max(savedCurrent, ...documents, start - 1);
}
export const activeTalonariosFor = (talonario, items) => {
  const current = currentAssignedRange(talonario, items);
  return current ? [current] : [];
};
const talonarioRemaining = (talonario, sales) => {
  const current = currentTalonarioNumber(talonario, sales);
  const documents = talonarioSalesDocuments(talonario, sales);
  return documents.length ? Math.max(0, Number(talonario.endNumber) - current) : Math.max(0, Number(talonario.endNumber) - Number(talonario.startNumber) + 1);
};
export function missingTalonarioNumbers(talonario, sales = [], justifications = []) {
  const start = Number(talonario.startNumber);
  const end = Number(talonario.endNumber);
  const documents = talonarioSalesDocuments(talonario, sales);
  const registeredDocuments = [...new Set(talonarioSalesDocuments(talonario, sales, { includeOtherStores: true }))];
  const hasBaseline = talonario.consecutiveBaseline !== undefined && talonario.consecutiveBaseline !== null && Number.isFinite(Number(talonario.consecutiveBaseline));
  const baseline = hasBaseline ? Number(talonario.consecutiveBaseline) : null;
  const firstRegistered = registeredDocuments.length ? Math.min(...registeredDocuments) : null;
  const trackingStart = firstRegistered === null
    ? (hasBaseline ? baseline + 1 : Number.POSITIVE_INFINITY)
    : (hasBaseline && !registeredDocuments.some(number => number <= baseline) ? baseline + 1 : firstRegistered);
  const latest = Math.max(currentTalonarioNumber(talonario, sales), ...documents, start);
  if (!Number.isFinite(trackingStart) || latest < trackingStart) return [];
  const used = new Set(registeredDocuments);
  const justified = new Set(justifications.filter(item => String(item.talonarioId) === String(talonario.id) && String(item.status || 'JUSTIFICADA').toUpperCase() === 'JUSTIFICADA').map(item => Number(item.number)));
  const missing=[];
  for (let number = Math.max(start, trackingStart); number <= Math.min(latest, end); number += 1) {
    if (!used.has(number) && !justified.has(number)) missing.push(number);
  }
  return missing;
}
function missingTalonarioEntriesForLocal(talonario, talonarios = [], sales = [], justifications = []) {
  const type = String(talonario.type || 'REMISION').toUpperCase();
  const local = localIdentity(localLabel(talonario), type);
  const isCartagenitaIIHistory = item => local === localKey('INV CARTAGENITA II') && Number(item.startNumber) === 15401 && Number(item.endNumber) === 15450;
  return talonarios
    .filter(item => (localIdentity(localLabel(item), type) === local || isCartagenitaIIHistory(item)) && String(item.type || 'REMISION').toUpperCase() === type && (local !== localKey(CENTRAL) || item.id === talonario.id))
    .flatMap(item => {
      const status = String(item.status || '').toUpperCase();
      if (status === 'EN_USO') return missingTalonarioNumbers(item, sales, justifications).map(number => ({ talonarioId: String(item.id), number }));
      const documents = talonarioSalesDocuments(item, sales, { includeOtherStores: true });
      if (!documents.length) return [];
      const orderedDocuments = [...new Set(documents)].sort((left, right) => left - right);
      const justified = new Set(justifications.filter(entry => String(entry.talonarioId) === String(item.id) && String(entry.status || 'JUSTIFICADA').toUpperCase() === 'JUSTIFICADA').map(entry => Number(entry.number)));
      const missing = [];
      const lastRegistered = orderedDocuments[orderedDocuments.length - 1];
      for (let index = 1; index < orderedDocuments.length; index += 1) {
        for (let number = orderedDocuments[index - 1] + 1; number < orderedDocuments[index]; number += 1) {
          if (!justified.has(number)) missing.push(number);
        }
      }
      const historicalEnd = Math.min(Math.max(lastRegistered, Number(item.currentNumber ?? item.endNumber)), Number(item.endNumber));
      for (let number = lastRegistered + 1; number <= historicalEnd; number += 1) {
        if (!justified.has(number)) missing.push(number);
      }
      return missing.map(number => ({ talonarioId: String(item.id), number }));
    })
    .sort((left, right) => left.number - right.number || left.talonarioId.localeCompare(right.talonarioId));
}
export function missingTalonarioNumbersForLocal(talonario, talonarios = [], sales = [], justifications = []) {
  return missingTalonarioEntriesForLocal(talonario, talonarios, sales, justifications).map(entry => entry.number);
}
let talonarioFilters = { query:'', type:'all', status:'all', store:'all' };
export function setTalonarioFilters(filters) { talonarioFilters = { ...talonarioFilters, ...filters }; }

export function renderTalonariosSummary(state) {
  const talonarios = normalizeConfiguredDisplayItems(
    (Array.isArray(state?.talonarios) ? state.talonarios : []).map(item => ({ ...item })),
    state?.sales || state?.ventas || []
  );
  const active = deduplicateTalonarioHistory(talonarios.filter(item => String(item.type || '').toUpperCase() === 'REMISION' && String(item.status || '').toUpperCase() === 'EN_USO' && isCurrentActiveRange(item, talonarios)));
  const sales = state?.sales || state?.ventas || [];
  const rows = active
    .sort((left, right) => localLabel(left).localeCompare(localLabel(right), 'es'))
    .map(item => `<div class="dashboard-list-row talonario-summary-row"><span class="talonario-summary-local">${escapeHtml(localLabel(item))}</span><span class="talonario-summary-type">${labelType(item.type)}</span><strong>${numberLabel(currentTalonarioNumber(item, sales))} / ${numberLabel(item.endNumber)}</strong></div>`)
    .join('');
  return `<section class="panel dashboard-panel"><div class="panel-head"><div><h3>Talonarios en uso</h3><p class="muted">Consecutivos actuales por local</p></div><a href="#talonarios">Ver talonarios →</a></div><div class="dashboard-list">${rows || '<p class="muted">No hay talonarios en uso.</p>'}</div></section>`;
}

export function renderTalonarios(state) {
  const sales = state?.sales || state?.ventas || [];
  const items = normalizeConfiguredDisplayItems(
    (Array.isArray(state?.talonarios) ? state.talonarios : []).map(item => ({ ...item })),
    sales
  );
  const stores = state?.stores || [];
  const storeNames = new Map(stores.map(store => [String(store.id), store.name || store.id]));
  const filteredItems = items.filter(item => {
    const type = String(item.type || '').toUpperCase();
    const status = String(item.status || '').toUpperCase();
    const store = String(item.destinationName || item.storeId || '');
    const haystack = `${dateLabel(item)} ${store} ${type} ${item.startNumber || ''} ${item.endNumber || ''}`.toLowerCase();
    return (!talonarioFilters.query || haystack.includes(talonarioFilters.query.toLowerCase())) && (talonarioFilters.type === 'all' || type === talonarioFilters.type) && (talonarioFilters.status === 'all' || status === talonarioFilters.status) && (talonarioFilters.store === 'all' || store === talonarioFilters.store);
  });
  const central = filteredItems.filter(item => isCentralStore(item) && String(item.status || 'ALMACENADO') === 'ALMACENADO');
  const activeItems = items.filter(item => String(item.type || '').toUpperCase() === 'REMISION'
    && ['EN_USO', 'ENVIADO'].includes(String(item.status || '').toUpperCase())
    && currentAssignedRange(item, items)?.id === item.id);
  const justifications = state?.talonarioJustifications || [];
  const missingByLocal = new Map();
  const missingForLocal = talonario => {
    const key = localGroupKey(talonario);
    if (!missingByLocal.has(key)) {
      missingByLocal.set(key, missingTalonarioEntriesForLocal(talonario, items, sales, justifications));
    }
    return missingByLocal.get(key);
  };
  const summaryMap = new Map();
  activeItems.forEach(item => {
    const key = localGroupKey(item);
    const previous = summaryMap.get(key);
    if (!previous || isCurrentActiveRange(item, items) && !isCurrentActiveRange(previous, items)) summaryMap.set(key, item);
  });
  const summaryRows = [...summaryMap.values()].sort((left, right) => localLabel(left).localeCompare(localLabel(right), 'es') || String(left.type).localeCompare(String(right.type))).map(item => {
    const activeRanges = activeTalonariosFor(item, items);
    const activeRange = activeRanges[0] || item;
    const current = currentTalonarioNumber(activeRange, sales);
    const documents = talonarioSalesDocuments(activeRange, sales);
    const status = String(activeRange.status || 'EN_USO').toUpperCase();
    const notStarted = status === 'ENVIADO' && !documents.length && current <= Number(activeRange.startNumber);
    const remaining = notStarted
      ? Math.max(0, Number(activeRange.endNumber) - Number(activeRange.startNumber) + 1)
      : Math.max(0, Number(activeRange.endNumber) - current);
    const missing = missingForLocal(activeRange).filter(entry => entry.talonarioId === String(activeRange.id));
    const missingHtml = missing.length ? `<div class="talonario-missing-list">${missing.map(({ talonarioId, number }) => `<button type="button" class="table-action danger-text" data-action="justify-talonario-number" data-talonario-id="${escapeHtml(talonarioId)}" data-talonario-number="${number}">${numberLabel(number)}</button>`).join(' ')}</div>` : '<span class="muted">Ninguna</span>';
    const justificationsHtml = `<button type="button" class="table-action talonario-justifications-link" data-action="view-talonario-justifications" data-talonario-id="${escapeHtml(activeRange.id)}">Justificación</button>`;
    const lastInvoice = notStarted ? 'Sin iniciar' : current;
    return `<tr class="${missing.length ? 'talonario-row-missing' : ''}"><td><strong>${escapeHtml(localLabel(item))}</strong></td><td>${labelType(item.type)}</td><td>${range(activeRange)}</td><td>${lastInvoice}</td><td><strong>${remaining}</strong></td><td>${badge(status)}</td><td>${missingHtml}</td><td>${justificationsHtml}</td></tr>`;
  });
  const centralRows = central.map(item => `<tr><td>${labelType(item.type)}</td><td><strong>${range(item)}</strong></td><td>${escapeHtml(item.supplierName || 'MISELANEA PAPELERIA')}</td><td>${badge(item.status || 'ALMACENADO')}</td><td><button class="table-action" data-action="send-talonario" data-talonario-id="${escapeHtml(item.id)}">Enviar</button></td></tr>`);
  const localRows = deduplicateTalonarioHistory(filteredItems.filter(item => !isCentralStore(item) && String(item.status || '').toUpperCase() !== 'ALMACENADO')).sort((left, right) => Number(right.startNumber || 0) - Number(left.startNumber || 0)).map(item => {
    const storeId = String(item.destinationName || item.storeId || 'Sin local');
    const missing = missingForLocal(item).filter(entry => entry.talonarioId === String(item.id));
    const missingHtml = missing.length
      ? `<div class="talonario-missing-list">${missing.map(({ talonarioId, number }) => `<button type="button" class="table-action danger-text" data-action="justify-talonario-number" data-talonario-id="${escapeHtml(talonarioId)}" data-talonario-number="${number}">${numberLabel(number)}</button>`).join(' ')}</div>`
      : '<span class="muted">Ninguna</span>';
    return `<tr><td>${escapeHtml(dateLabel(item))}</td><td>${escapeHtml(storeNames.get(storeId) || storeId)}</td><td>${labelType(item.type)}</td><td><strong>${range(item)}</strong></td><td>${currentTalonarioNumber(item, sales)}</td><td>${badge(item.status || 'EN_USO')}</td><td>${missingHtml}</td></tr>`;
  });
  const storeOptions = [...new Set([
    CENTRAL,
    ...Object.values(CONFIGURED_LOCAL_LABELS),
    ...items.filter(item => String(item.storeId || '') !== CENTRAL).map(item => String(item.destinationName || item.storeId || '')).filter(Boolean),
  ])].sort((left, right) => left.localeCompare(right, 'es')).map(store => `<option value="${escapeHtml(store)}" ${talonarioFilters.store === store ? 'selected' : ''}>${escapeHtml(store)}</option>`).join('');
  return page('ADMINISTRACION', 'Talonarios', '<button class="primary" data-action="new-talonario">＋ Registrar talonario</button>', `<section class="panel talonarios-summary"><h3>Facturas disponibles por local</h3><p class="muted">Rango más reciente enviado o actualmente en uso.</p>${table(['Local','Tipo','Talonario','Ultima factura','Le quedan','Estado','No registradas','Justificación'], summaryRows.length ? summaryRows : '<tr><td colspan="8" class="muted">No hay talonarios enviados o en uso registrados.</td></tr>')}</section><div class="talonarios-filters"><input class="field" data-talonario-filter="query" value="${escapeHtml(talonarioFilters.query)}" placeholder="Buscar rango o local"><select class="field" data-talonario-filter="type"><option value="all">Todos los tipos</option><option value="REMISION" ${talonarioFilters.type === 'REMISION' ? 'selected' : ''}>Remisiones</option><option value="RECIBO" ${talonarioFilters.type === 'RECIBO' ? 'selected' : ''}>Recibos</option></select><select class="field" data-talonario-filter="store"><option value="all">Todos los locales</option>${storeOptions}</select><select class="field" data-talonario-filter="status"><option value="all">Todos los estados</option><option value="ALMACENADO" ${talonarioFilters.status === 'ALMACENADO' ? 'selected' : ''}>Almacenados</option><option value="EN_USO" ${talonarioFilters.status === 'EN_USO' ? 'selected' : ''}>En uso</option><option value="ENVIADO" ${talonarioFilters.status === 'ENVIADO' ? 'selected' : ''}>Enviados</option><option value="TERMINADO" ${talonarioFilters.status === 'TERMINADO' ? 'selected' : ''}>Terminados</option></select></div><div class="talonarios-layout">
    <section class="panel"><h3>Historial por local</h3><p class="muted">Los consecutivos mas recientes aparecen primero.</p><div class="talonarios-history-scroll">${table(['Fecha','Local','Tipo','Rango','Usando','Estado','Facturas faltantes'], localRows.length ? localRows : '<tr><td colspan="7" class="muted">Aun no hay envios registrados.</td></tr>')}</div></section>
    <section class="panel"><h3>Almacen central · ${CENTRAL}</h3><p class="muted">Talonarios disponibles para enviar a los locales.</p>${table(['Tipo','Consecutivo','Proveedor','Estado','Acciones'], centralRows.length ? centralRows : '<tr><td colspan="5" class="muted">No hay talonarios almacenados.</td></tr>')}</section>
  </div>`);
}

export function talonarioModal(state, item = null) {
  const catalogStores = state?.stores || [];
  const centralStore = catalogStores.find(store => String(store.id).trim() === CENTRAL) || { id: CENTRAL, name: CENTRAL };
  const destinationStores = [centralStore, ...catalogStores.filter(store => String(store.id).trim() !== CENTRAL)];
  const stores = destinationStores.map(store => `<option value="${escapeHtml(store.id)}" ${String(item?.storeId || CENTRAL).trim() === String(store.id).trim() ? 'selected' : ''}>${escapeHtml(store.name || store.id)}</option>`).join('');
  const nextRemision = nextAvailableCentralTalonario(state?.talonarios || [], 'REMISION');
  const nextRecibo = nextAvailableCentralTalonario(state?.talonarios || [], 'RECIBO');
  const next = item || nextRemision || nextRecibo;
  const selectedType = String(item?.type || next?.type || 'REMISION').toUpperCase();
  const nextRange = item ? range(item) : (next ? range(next) : 'Sin talonarios disponibles');
  return `<div class="modal-backdrop"><form class="modal" id="talonario-form" data-talonario-id="${escapeHtml(item?.id || '')}"><button type="button" class="modal-close">×</button><p class="eyebrow">ADMINISTRACION</p><h2>${item ? 'Enviar talonario' : 'Registrar talonario'}</h2>
    <label class="input-label">Tipo<select class="field" name="type" required><option value="REMISION" ${selectedType === 'REMISION' ? 'selected' : ''}>Remisiones</option><option value="RECIBO" ${selectedType === 'RECIBO' ? 'selected' : ''}>Recibos</option></select></label>
    <div class="input-label"><span>Proximo talonario disponible</span><strong data-talonario-next>${nextRange}</strong></div>
    <input type="hidden" name="startNumber" value="${escapeHtml(next?.startNumber || '')}"><input type="hidden" name="endNumber" value="${escapeHtml(next?.endNumber || '')}">
    <label class="input-label">Destino<select class="field" name="destinationStoreId" required>${stores}</select></label>
    <button class="primary wide" ${!item && !next ? 'disabled' : ''}>${item ? 'Registrar envio' : 'Enviar'}</button></form></div>`;
}
