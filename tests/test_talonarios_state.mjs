import assert from 'node:assert/strict';
import { availableCentralTalonarios, configuredTalonarioOwnerLabel, configuredTalonarioOwnerMatches, currentTalonarioNumber, deduplicateTalonarioHistory, justifiedTalonarioDocumentsForLocal, missingTalonarioNumbers, missingTalonarioNumbersForLocal, nextAvailableCentralTalonario, normalizeActiveTalonarios, renderTalonarios, talonarioModal, talonarioSalesDocuments } from '../js/modules/talonarios.js';

assert.equal(configuredTalonarioOwnerLabel('REMISION', 15801, 15850), 'INV CRR 5 3 26');
assert.equal(configuredTalonarioOwnerMatches('REMISION', 15801, 15850, ['INV CRR 5 3 26']), true);
assert.equal(configuredTalonarioOwnerMatches('REMISION', 15801, 15850, ['INV CARTAGENITA']), false);
assert.equal(configuredTalonarioOwnerMatches('REMISION', 15901, 15950, ['INV CARTAGENITA']), true);

const manablancaTalonario = {
  id: 'MANABLANCA-15751',
  type: 'REMISION',
  startNumber: 15751,
  endNumber: 15800,
  storeId: 'INV MANABLANCA',
  destinationName: 'INV MANABLANCA',
  consecutiveBaseline: 15760,
};
const saleFromOtherStore = {
  invoiceNumber: '15761',
  documentType: 'REMISION',
  storeId: 'INV CRR 5 3 17',
};

assert.deepEqual(
  talonarioSalesDocuments(manablancaTalonario, [saleFromOtherStore]),
  [],
  'a remision registered at another store should not count against this local range'
);
assert.deepEqual(
  missingTalonarioNumbers(manablancaTalonario, [saleFromOtherStore]),
  [],
  'a cross-store sale should not appear as a missing remision'
);
const cr7Talonario = { type: 'REMISION', startNumber: 15651, endNumber: 15700, currentNumber: 15674, consecutiveBaseline: 15669, storeId: 'INV CRR 7 6A 15', destinationName: 'INV CRR 7 6A 15' };
const cr7ForeignInvoice = { invoiceNumber: '15670', documentType: 'REMISION', storeId: 'INV CRR 5 3 17' };
assert.equal(
  missingTalonarioNumbers(cr7Talonario, [cr7ForeignInvoice]).includes(15670),
  false,
  'invoice 15670 recorded at another local should not appear as missing'
);
const cr26Talonario = { type: 'REMISION', startNumber: 15801, endNumber: 15850, currentNumber: 15821, consecutiveBaseline: 15819, storeId: 'INV CRR 5 3 26', destinationName: 'INV CRR 5 3 26' };
const cr26Sales = [
  { invoiceNumber: '15820', documentType: 'REMISION', storeId: 'INV CRR 5 3 17' },
  { invoiceNumber: '15821', documentType: 'REMISION', storeId: 'INV CRR 5 3 26' },
];
assert.deepEqual(
  missingTalonarioNumbers(cr26Talonario, cr26Sales),
  [],
  'invoice 15820 recorded at another local should count as used without changing the current local invoice'
);
assert.equal(currentTalonarioNumber(cr26Talonario, cr26Sales), 15821);
const crr5556Talonario = {
  id: 'CRR5556-16001',
  type: 'REMISION',
  startNumber: 16001,
  endNumber: 16050,
  currentNumber: 16011,
  consecutiveBaseline: 16008,
  storeId: 'INV CRR 5 5 56',
  destinationName: 'INV CRR 5 5 56',
  status: 'EN_USO',
};
const crr5556Sales = [
  ...Array.from({ length: 8 }, (_, index) => ({
    invoiceNumber: String(16001 + index),
    documentType: 'REMISION',
    storeId: 'INV CRR 5 5 56',
  })),
  { invoiceNumber: '16010', documentType: 'REMISION', storeId: 'INV CRR 5 5 56' },
  { invoiceNumber: '16011', documentType: 'REMISION', storeId: 'INV CRR 5 5 56' },
];
assert.deepEqual(
  missingTalonarioNumbers(crr5556Talonario, crr5556Sales),
  [16009],
  'a stale consecutive baseline must not hide an unregistered invoice before the current number'
);
const telegramAndErpSales = [
  { factura: '16102', local_origen: 'INV FUTURO', origen: 'telegram' },
  { factura: '16104', tipo_documento: 'Remisión', local_origen: 'INV FUTURO', origen: 'telegram' },
  { invoiceNumber: '16106', documentType: 'REMISION', storeId: 'INV FUTURO', origen: 'ERP' },
  { invoiceNumber: '16107', documentType: 'REMISION', storeId: 'INV FUTURO', origen: 'ERP' },
];
const telegramAndErpTalonario = {
  id: 'TELEGRAM-ERP-16101',
  type: 'REMISION',
  startNumber: 16101,
  endNumber: 16150,
  currentNumber: 16107,
  consecutiveBaseline: 16105,
  storeId: 'INV FUTURO',
  destinationName: 'INV FUTURO',
  status: 'EN_USO',
};
assert.deepEqual(
  talonarioSalesDocuments(telegramAndErpTalonario, telegramAndErpSales),
  [16102, 16104, 16106, 16107],
  'invoice records from Telegram and ERP field formats should be recognized for the assigned local'
);
assert.deepEqual(
  missingTalonarioNumbers(telegramAndErpTalonario, telegramAndErpSales),
  [16103, 16105],
  'missing invoices should start from recorded movement evidence, not a stale baseline'
);
const trackingBoundaryTalonario = {
  ...telegramAndErpTalonario,
  id: 'TRACKING-BOUNDARY-16201',
  startNumber: 16201,
  endNumber: 16250,
  currentNumber: 16208,
  consecutiveBaseline: 16205,
};
assert.deepEqual(
  missingTalonarioNumbers(trackingBoundaryTalonario, [
    { factura: '16207', local_origen: 'INV FUTURO', origen: 'telegram' },
    { invoiceNumber: '16208', storeId: 'INV FUTURO', documentType: 'REMISION', origen: 'ERP' },
  ]),
  [16206],
  'when no earlier movement is recorded, missing invoices should be counted from the saved tracking boundary'
);
const annulled16009 = {
  id: 'JUST-16009',
  talonarioId: crr5556Talonario.id,
  number: 16009,
  reason: 'ANULADA',
  notes: 'Prueba de anulacion',
  status: 'JUSTIFICADA',
};
assert.deepEqual(
  missingTalonarioNumbers(crr5556Talonario, crr5556Sales, [annulled16009]),
  [],
  'an annulled invoice should no longer be treated as an unexplained gap'
);
const additionalJustifications = [
  annulled16009,
  { id: 'JUST-16010', talonarioId: crr5556Talonario.id, number: 16010, reason: 'DANADA', notes: 'Papel roto', status: 'JUSTIFICADA' },
  { id: 'JUST-16011', talonarioId: crr5556Talonario.id, number: 16011, reason: 'OTRO', notes: 'Observación adicional', status: 'JUSTIFICADA' },
  { id: 'JUST-PENDING', talonarioId: crr5556Talonario.id, number: 16012, reason: 'PERDIDA', status: 'PENDIENTE' },
];
assert.deepEqual(
  justifiedTalonarioDocumentsForLocal(crr5556Talonario, [crr5556Talonario], additionalJustifications).map(({ number, reason, notes }) => ({ number, reason, notes })),
  [
    { number: 16009, reason: 'ANULADA', notes: 'Prueba de anulacion' },
    { number: 16010, reason: 'DANADA', notes: 'Papel roto' },
    { number: 16011, reason: 'OTRO', notes: 'Observación adicional' },
  ],
  'the justification list should include every saved reason with its observation and exclude pending entries'
);
const historicalTalonario = {
  id: 'HISTORICAL-2001',
  type: 'REMISION',
  startNumber: 2001,
  endNumber: 2050,
  currentNumber: 2008,
  storeId: 'INV FUTURO',
  destinationName: 'INV FUTURO',
  status: 'TERMINADO',
};
const historicalSales = [2001, 2003, 2006].map(invoiceNumber => ({
  invoiceNumber: String(invoiceNumber),
  documentType: 'REMISION',
  storeId: 'INV FUTURO',
}));
const historicalJustifications = [{
  id: 'JUST-HIST-2004',
  talonarioId: historicalTalonario.id,
  number: 2004,
  reason: 'ANULADA',
  status: 'JUSTIFICADA',
}];
assert.deepEqual(
  missingTalonarioNumbersForLocal(historicalTalonario, [historicalTalonario], historicalSales, historicalJustifications),
  [2002, 2005, 2007, 2008],
  'all historical gaps should be listed while justified numbers are excluded'
);
const justifiedSummary = renderTalonarios({ talonarios: [crr5556Talonario], sales: crr5556Sales, talonarioJustifications: [annulled16009] });
assert.match(justifiedSummary, /<th>Justificación<\/th>/, 'the summary column should be named Justificación');
assert.match(justifiedSummary, /data-action="view-talonario-justifications"[^>]*>Justificación<\/button>/, 'the summary should open a justification list instead of showing annulled badges');
assert.doesNotMatch(justifiedSummary, /16\.?009\s*·\s*Anulada/, 'the summary should not display individual annulled numbers inline');
const receiptTalonario = {
  id: 'RECEIPT-ACTIVE',
  type: 'RECIBO',
  startNumber: 7001,
  endNumber: 7050,
  currentNumber: 7002,
  storeId: 'INV FUTURO',
  destinationName: 'INV FUTURO',
  status: 'EN_USO',
};
const renderedTalonarios = renderTalonarios({
  talonarios: [receiptTalonario, { ...historicalTalonario, status: 'EN_USO' }],
  sales: [
    { invoiceNumber: '7001', documentType: 'RECIBO', storeId: 'INV FUTURO' },
    ...historicalSales,
  ],
});
const availableInvoicesSummary = renderedTalonarios.match(/<section class="panel talonarios-summary">([\s\S]*?)<\/section>/)?.[1] || '';
assert.match(availableInvoicesSummary, /Remisiones/, 'the active summary should include remision talonarios');
assert.doesNotMatch(availableInvoicesSummary, /Recibos|RECEIPT-ACTIVE|7001/, 'the active summary should not include receipt talonarios');
assert.match(renderedTalonarios, /Recibos/, 'receipt talonarios should remain visible in the history');
assert.match(renderedTalonarios, /data-talonario-id="HISTORICAL-2001" data-talonario-number="2002"/, 'historical missing invoices should link to the talonario they belong to');
const previousRange = {
  id: 'PREVIOUS-2001',
  type: 'REMISION',
  startNumber: 2001,
  endNumber: 2050,
  currentNumber: 2008,
  storeId: 'INV FUTURO',
  destinationName: 'INV FUTURO',
  status: 'TERMINADO',
};
const currentRange = {
  id: 'CURRENT-2051',
  type: 'REMISION',
  startNumber: 2051,
  endNumber: 2100,
  currentNumber: 2054,
  storeId: 'INV FUTURO',
  destinationName: 'INV FUTURO',
  status: 'EN_USO',
};
const currentOnlyMissingView = renderTalonarios({
  talonarios: [previousRange, currentRange],
  sales: [
    { invoiceNumber: '2001', documentType: 'REMISION', storeId: 'INV FUTURO' },
    { invoiceNumber: '2003', documentType: 'REMISION', storeId: 'INV FUTURO' },
    { invoiceNumber: '2051', documentType: 'REMISION', storeId: 'INV FUTURO' },
    { invoiceNumber: '2053', documentType: 'REMISION', storeId: 'INV FUTURO' },
  ],
});
const currentOnlySummary = currentOnlyMissingView.match(/<section class="panel talonarios-summary">([\s\S]*?)<\/section>/)?.[1] || '';
const currentOnlyHistory = currentOnlyMissingView.match(/<h3>Historial por local<\/h3>([\s\S]*?)<\/section>/)?.[1] || '';
assert.match(currentOnlySummary, /data-talonario-id="CURRENT-2051" data-talonario-number="2052"/, 'the available-invoices summary should show missing invoices from the current range');
assert.match(currentOnlySummary, /data-talonario-id="PREVIOUS-2001" data-talonario-number="2002"/, 'the available-invoices summary should also show missing invoices from previous ranges');
assert.match(currentOnlySummary, /data-talonario-id="PREVIOUS-2001" data-talonario-number="2008"/, 'the summary should show missing numbers through the previous range last-used number');
assert.match(currentOnlyHistory, /data-talonario-id="PREVIOUS-2001" data-talonario-number="2002"/, 'the previous range should show its missing invoices in the history');
assert.match(currentOnlyHistory, /data-talonario-id="CURRENT-2051" data-talonario-number="2052"/, 'the current range should show its missing invoices in the history');
assert.deepEqual(
  missingTalonarioNumbersForLocal(
    { ...manablancaTalonario, startNumber: 15851, endNumber: 15900, storeId: 'INV CARTAGENITA II', destinationName: 'INV CARTAGENITA II' },
    [
      { ...manablancaTalonario, id: 'CARTAGENITA-OLD', startNumber: 15401, endNumber: 15450, status: 'TERMINADO', storeId: 'INV CARTAGENITA', destinationName: 'Cartagenita' },
      { ...manablancaTalonario, id: 'CARTAGENITA-CURRENT', startNumber: 15851, endNumber: 15900, currentNumber: 15853, consecutiveBaseline: 15850, storeId: 'INV CARTAGENITA II', destinationName: 'INV CARTAGENITA II' },
    ],
    [
      { invoiceNumber: '15448', documentType: 'REMISION', storeId: 'INV CARTAGENITA II' },
      { invoiceNumber: '15851', documentType: 'REMISION', storeId: 'INV CARTAGENITA II' },
      { invoiceNumber: '15853', documentType: 'REMISION', storeId: 'INV CARTAGENITA II' },
    ]
  ),
  [15449, 15450, 15852],
  'the same local should show gaps across the retired and current ranges'
);
assert.deepEqual(
  missingTalonarioNumbersForLocal(
    { ...manablancaTalonario, startNumber: 15851, endNumber: 15900, storeId: 'INV CARTAGENITA II', destinationName: 'INV CARTAGENITA II' },
    [
      { ...manablancaTalonario, id: 'CARTAGENITA-HISTORICAL-NAME', startNumber: 15401, endNumber: 15450, status: 'TERMINADO', destinationName: 'Cartagenita' },
      { ...manablancaTalonario, id: 'CARTAGENITA-CURRENT-NAME', startNumber: 15851, endNumber: 15900, currentNumber: 15853, consecutiveBaseline: 15850, storeId: 'INV CARTAGENITA II', destinationName: 'INV CARTAGENITA II' },
    ],
    [
      { invoiceNumber: '15448', documentType: 'REMISION', storeId: 'INV CARTAGENITA II' },
      { invoiceNumber: '15450', documentType: 'REMISION', storeId: 'INV CARTAGENITA II' },
      { invoiceNumber: '15851', documentType: 'REMISION', storeId: 'INV CARTAGENITA II' },
      { invoiceNumber: '15853', documentType: 'REMISION', storeId: 'INV CARTAGENITA II' },
    ]
  ),
  [15449, 15852],
  'the historical Cartagenita label should map to Cartagenita II'
);
assert.deepEqual(
  missingTalonarioNumbersForLocal(
    { id: 'CENTRAL-CURRENT', type: 'REMISION', startNumber: 15801, endNumber: 15850, currentNumber: 15812, consecutiveBaseline: 15808, status: 'EN_USO', storeId: 'INV CRR 5 3 26', destinationName: 'INV CRR 5 3 26' },
    [
      { id: 'CENTRAL-CURRENT', type: 'REMISION', startNumber: 15801, endNumber: 15850, currentNumber: 15812, consecutiveBaseline: 15808, status: 'EN_USO', storeId: 'INV CRR 5 3 26', destinationName: 'INV CRR 5 3 26' },
      { id: 'CENTRAL-OLD', type: 'REMISION', startNumber: 15901, endNumber: 15950, currentNumber: 15950, status: 'TERMINADO', storeId: 'INV CRR 5 3 26', destinationName: 'INV CRR 5 3 26' },
    ],
    [{ invoiceNumber: '15812', documentType: 'REMISION', storeId: 'INV CRR 5 3 26' }, { invoiceNumber: '15901', documentType: 'REMISION', storeId: 'INV CRR 5 3 26' }]
  ),
  [15809, 15810, 15811],
  'the central store should only inspect its current range'
);

const staleState = [
  {
    id: 'ALIAS-OLD',
    type: 'REMISION',
    startNumber: 15601,
    endNumber: 15650,
    storeId: 'INV CRR 5 5 56',
    destinationName: 'INV CRR 5 5 56',
    status: 'EN_USO',
    currentNumber: 15650,
  },
  {
    id: 'ALIAS-CURRENT',
    type: 'REMISION',
    startNumber: 15701,
    endNumber: 15750,
    storeId: 'INV CRR 5 5 56',
    destinationName: 'INV CRR 5 5 56',
    status: 'ENVIADO',
    currentNumber: 15701,
  },
  {
    id: 'CRR5326-CURRENT',
    type: 'REMISION',
    startNumber: 15801,
    endNumber: 15850,
    storeId: 'INV CRR 5 3 26',
    destinationName: 'INV CRR 5 3 26',
    status: 'ENVIADO',
    currentNumber: 15801,
  },
  {
    id: 'OLD-CRR5326',
    type: 'REMISION',
    startNumber: 15301,
    endNumber: 15350,
    storeId: 'INV CRR 5 3 26',
    destinationName: 'INV CRR 5 3 26',
    status: 'EN_USO',
    currentNumber: 15347,
  },
  {
    id: 'RECEIPT-5651',
    type: 'RECIBO',
    startNumber: 5651,
    endNumber: 5700,
    storeId: 'Cr 5 -3-26',
    destinationName: 'Cr 5 -3-26',
    status: 'ENVIADO',
    currentNumber: 5700,
  },
  {
    id: 'SENT-15751',
    type: 'REMISION',
    startNumber: 15751,
    endNumber: 15800,
    storeId: 'INV CRR 5 5 56',
    destinationName: 'INV CRR 5 5 56',
    status: 'ALMACENADO',
    currentNumber: 15751,
  },
  {
    id: 'MANABLANCA-OLD',
    type: 'REMISION',
    startNumber: 15551,
    endNumber: 15600,
    storeId: 'INV MANABLANCA',
    destinationName: 'INV MANABLANCA',
    status: 'EN_USO',
    currentNumber: 15600,
  },
  {
    id: 'MANABLANCA-CURRENT',
    type: 'REMISION',
    startNumber: 15751,
    endNumber: 15800,
    storeId: 'INV MANABLANCA',
    destinationName: 'INV MANABLANCA',
    status: 'ENVIADO',
    currentNumber: 15754,
  },
  {
    id: 'FUTURE-OLD',
    type: 'REMISION',
    startNumber: 15951,
    endNumber: 16000,
    storeId: 'INV FUTURO',
    destinationName: 'INV FUTURO',
    status: 'EN_USO',
    currentNumber: 15850,
  },
  {
    id: 'FUTURE-NEXT',
    type: 'REMISION',
    startNumber: 16001,
    endNumber: 16050,
    storeId: 'INV FUTURO',
    destinationName: 'INV FUTURO',
    status: 'ENVIADO',
    currentNumber: 16001,
  },
];

const normalized = normalizeActiveTalonarios(staleState);

assert.equal(
  normalized.find((item) => item.id === 'ALIAS-OLD')?.status,
  'TERMINADO',
  'stale EN_USO range should be deactivated'
);
assert.equal(
  normalized.find((item) => item.id === 'ALIAS-CURRENT')?.status,
  'EN_USO',
  'configured current range should remain active'
);
assert.equal(
  normalized.find((item) => item.id === 'OLD-CRR5326')?.status,
  'ALMACENADO',
  'an old central range without send evidence should remain stored'
);
assert.equal(
  normalized.find((item) => item.id === 'RECEIPT-5651')?.status,
    'TERMINADO',
    'the configured receipt range should be terminated once its final number is used'
);
assert.equal(
  normalized.find((item) => item.id === 'SENT-15751')?.status,
  'EN_USO',
  'a configured range should be moved to its owning local'
);
assert.equal(normalized.find((item) => item.id === 'SENT-15751')?.storeId, 'INV MANABLANCA');
assert.equal(
  normalized.find((item) => item.id === 'MANABLANCA-OLD')?.status,
  'TERMINADO',
  'an exhausted old local range should be terminated'
);
assert.equal(
  normalized.find((item) => item.id === 'MANABLANCA-CURRENT')?.status,
  'EN_USO',
  'the newer started range should become active'
);
assert.equal(
  normalized.find((item) => item.id === 'FUTURE-OLD')?.status,
  'TERMINADO',
  'the rotation should terminate any exhausted previous range'
);
assert.equal(
  normalized.find((item) => item.id === 'FUTURE-NEXT')?.status,
  'EN_USO',
  'the rotation should activate any newer started range'
);

const centralLabelLocalSend = normalizeActiveTalonarios([
  {
    id: 'TAL-STOCK-REMISION-16051',
    type: 'REMISION',
    startNumber: 16051,
    endNumber: 16100,
    currentNumber: 16051,
    storeId: 'INV CRR 5 3 26',
    destinationName: 'INV CRR 5 3 26',
    destinationStoreId: 'INV CRR 5 3 26',
    status: 'ENVIADO',
    sentAt: '2026-11-03T20:00:00.000Z',
  },
  {
    id: 'TAL-TAL-STOCK-REMISION-16051-INVCRR5326',
    type: 'REMISION',
    startNumber: 16051,
    endNumber: 16100,
    currentNumber: 16051,
    storeId: 'INV CRR 5 3 26',
    destinationName: 'INV CRR 5 3 26',
    destinationStoreId: 'INV CRR 5 3 26',
    sentFrom: 'INV CRR 5 3 26',
    status: 'EN_USO',
    sentAt: '2026-11-03T20:00:00.000Z',
  },
]);
assert.equal(
  availableCentralTalonarios(centralLabelLocalSend, 'REMISION').some((item) => item.startNumber === 16051),
  false,
  'a sent range remains assigned when its local name matches the central warehouse label'
);
assert.match(
  renderTalonarios({ talonarios: centralLabelLocalSend }),
  /16051\s*-\s*16100/,
  'a sent range with the central warehouse label remains visible in local history after normalization'
);

const reportedTalonarios = [
  { id: 'CARTAGENITA-CURRENT', type: 'REMISION', startNumber: 15451, endNumber: 15500, currentNumber: 15473, storeId: 'INV CARTAGENITA', destinationName: 'INV CARTAGENITA', status: 'ENVIADO' },
  { id: 'CARTAGENITA-SENT', type: 'REMISION', startNumber: 15901, endNumber: 15950, currentNumber: 15901, storeId: 'INV CARTAGENITA', destinationName: 'INV CARTAGENITA', sentFrom: 'INV CRR 5 3 26', sentAt: '2026-10-08T10:00:00Z', status: 'EN_USO' },
  { id: 'CARTAGENITA-CENTRAL-SOURCE', type: 'REMISION', startNumber: 15901, endNumber: 15950, currentNumber: 15901, storeId: 'INV CRR 5 3 26', destinationName: 'INV CRR 5 3 26', destinationStoreId: 'INV CARTAGENITA', sentAt: '2026-10-08T10:00:00Z', status: 'ENVIADO' },
  { id: 'CARTAGENITA-II-CURRENT', type: 'REMISION', startNumber: 15851, endNumber: 15900, currentNumber: 15851, storeId: 'INV CARTAGENITA II', destinationName: 'INV CARTAGENITA II', status: 'ENVIADO' },
  { id: 'CRR5317-CURRENT', type: 'REMISION', startNumber: 14051, endNumber: 14100, currentNumber: 14095, storeId: 'INV CRR 5 3 17', destinationName: 'INV CRR 5 3 17', status: 'EN_USO' },
  { id: 'CRR5326-CURRENT', type: 'REMISION', startNumber: 15801, endNumber: 15850, currentNumber: 15808, storeId: 'INV CRR 5 3 26', destinationName: 'INV CRR 5 3 26', status: 'ENVIADO' },
  { id: 'CRR5556-CURRENT', type: 'REMISION', startNumber: 15701, endNumber: 15750, currentNumber: 15708, storeId: 'INV CRR 5 5 56', destinationName: 'INV CRR 5 5 56', status: 'ENVIADO' },
  { id: 'CRR76A15-CURRENT', type: 'REMISION', startNumber: 15651, endNumber: 15700, currentNumber: 15656, storeId: 'INV CRR 7 6A 15', destinationName: 'INV CRR 7 6A 15', status: 'ENVIADO' },
  { id: 'MANABLANCA-CURRENT', type: 'REMISION', startNumber: 15751, endNumber: 15800, currentNumber: 15754, storeId: 'INV MANABLANCA', destinationName: 'INV MANABLANCA', status: 'ENVIADO' },
  { id: 'CRR5326-RECEIPT', type: 'RECIBO', startNumber: 5651, endNumber: 5700, currentNumber: 5700, storeId: 'INV CRR 5 3 26', destinationName: 'INV CRR 5 3 26', status: 'ENVIADO' },
];

normalizeActiveTalonarios(reportedTalonarios);
const wrongLocalRange = { id: 'WRONG-CARTAGENITA-15801', type: 'REMISION', startNumber: 15801, endNumber: 15850, currentNumber: 15821, consecutiveBaseline: 15801, storeId: 'INV CARTAGENITA', destinationName: 'INV CARTAGENITA', sentFrom: 'INV CRR 5 3 26', sentAt: '2026-10-08T18:32:22Z', status: 'ENVIADO' };
normalizeActiveTalonarios([wrongLocalRange]);
assert.equal(wrongLocalRange.storeId, 'INV CRR 5 3 26');
assert.equal(wrongLocalRange.destinationName, 'INV CRR 5 3 26');
assert.equal(wrongLocalRange.status, 'EN_USO');
assert.equal(currentTalonarioNumber(wrongLocalRange, [
  { invoiceNumber: '15822', documentType: 'REMISION', storeId: 'INV CRR 5 3 17' },
]), 15821);
assert.equal(reportedTalonarios.find((item) => item.id === 'CARTAGENITA-CURRENT')?.status, 'EN_USO');
assert.equal(currentTalonarioNumber(reportedTalonarios.find((item) => item.id === 'CARTAGENITA-CURRENT')), 15496);
assert.equal(reportedTalonarios.find((item) => item.id === 'CARTAGENITA-SENT')?.status, 'ENVIADO');
assert.equal(reportedTalonarios.find((item) => item.id === 'CARTAGENITA-CENTRAL-SOURCE')?.status, 'ENVIADO');
assert.equal(currentTalonarioNumber(reportedTalonarios.find((item) => item.id === 'CARTAGENITA-II-CURRENT')), 15857);
assert.equal(reportedTalonarios.find((item) => item.id === 'CRR5317-CURRENT')?.status, 'TERMINADO');
assert.equal(currentTalonarioNumber(reportedTalonarios.find((item) => item.id === 'CRR5317-CURRENT')), 14100);
assert.equal(currentTalonarioNumber(reportedTalonarios.find((item) => item.id === 'CRR5326-CURRENT')), 15821);
assert.equal(currentTalonarioNumber(reportedTalonarios.find((item) => item.id === 'CRR5556-CURRENT')), 15734);
assert.equal(reportedTalonarios.find((item) => item.id === 'CRR76A15-CURRENT')?.status, 'EN_USO');
assert.equal(currentTalonarioNumber(reportedTalonarios.find((item) => item.id === 'MANABLANCA-CURRENT')), 15791);
assert.equal(reportedTalonarios.find((item) => item.id === 'CRR5326-RECEIPT')?.status, 'TERMINADO');

const cartagenitaRotation = [
  { id: 'CARTAGENITA-EXHAUSTED', type: 'REMISION', startNumber: 15451, endNumber: 15500, currentNumber: 15496, storeId: 'INV CARTAGENITA', destinationName: 'INV CARTAGENITA', status: 'EN_USO' },
  { id: 'CARTAGENITA-IN-USE', type: 'REMISION', startNumber: 15901, endNumber: 15950, currentNumber: 15900, storeId: 'INV CARTAGENITA', destinationName: 'INV CARTAGENITA', sentFrom: 'INV CRR 5 3 26', sentAt: '2026-10-08T18:52:17Z', status: 'ENVIADO' },
];
const cartagenitaSales = [
  { id: 930, invoiceNumber: '15500', documentType: 'REMISION', storeId: 'INV CARTAGENITA' },
  { id: 931, invoiceNumber: '15903', documentType: 'REMISION', storeId: 'INV CARTAGENITA' },
];
normalizeActiveTalonarios(cartagenitaRotation, cartagenitaSales);
assert.equal(cartagenitaRotation[0].status, 'TERMINADO', 'an exhausted previous range should no longer remain active');
assert.equal(cartagenitaRotation[0].currentNumber, 15500, 'the previous range should retain its final used consecutive');
assert.equal(cartagenitaRotation[1].status, 'EN_USO', 'a sent range with matching sales should be activated');
assert.equal(cartagenitaRotation[1].currentNumber, 15903, 'the active range should advance to its latest matching sale');
assert.match(
  renderTalonarios({ stores: [], talonarios: cartagenitaRotation, sales: cartagenitaSales }),
  /15901 - 15950<\/td><td>15903<\/td><td><strong>47<\/strong>/,
  'the summary should display the range used by the latest sale and its remaining documents'
);

const previousCartagenitaRange = {
  id: 'CARTAGENITA-PREVIOUS',
  type: 'REMISION',
  startNumber: 15451,
  endNumber: 15500,
  currentNumber: 15496,
  storeId: 'INV CARTAGENITA',
  destinationName: 'INV CARTAGENITA',
  status: 'EN_USO',
};
const laterCartagenitaRange = {
  id: 'CARTAGENITA-LATER',
  type: 'REMISION',
  startNumber: 15901,
  endNumber: 15950,
  currentNumber: 15900,
  storeId: 'INV CARTAGENITA',
  destinationName: 'INV CARTAGENITA',
  sentFrom: 'INV CRR 5 3 26',
  sentAt: '2026-10-08T18:52:17Z',
  status: 'ENVIADO',
};
normalizeActiveTalonarios([previousCartagenitaRange, laterCartagenitaRange], [
  { invoiceNumber: '15903', documentType: 'REMISION', storeId: 'INV CARTAGENITA' },
]);
assert.equal(previousCartagenitaRange.status, 'TERMINADO', 'Cartagenita should retire its previous range when a later range is in use');
assert.equal(laterCartagenitaRange.status, 'EN_USO', 'Cartagenita should activate the later range used by a sale');

const configuredLocalRotations = [
  ['INV CARTAGENITA II', 15851, 16301],
  ['INV CRR 5 3 17', 14051, 14551],
  ['INV CRR 5 5 56', 15701, 16201],
  ['INV CRR 7 6A 15', 15651, 16151],
  ['INV MANABLANCA', 15751, 16251],
];
for (const [local, previousStart, activeStart] of configuredLocalRotations) {
  const previousEnd = previousStart + 49;
  const activeEnd = activeStart + 49;
  const talonarios = [
    { id: `${local}-PREVIOUS`, type: 'REMISION', startNumber: previousStart, endNumber: previousEnd, currentNumber: previousEnd - 1, storeId: local, destinationName: local, status: 'EN_USO' },
    { id: `${local}-ACTIVE`, type: 'REMISION', startNumber: activeStart, endNumber: activeEnd, currentNumber: activeStart - 1, storeId: local, destinationName: local, sentFrom: 'INV CRR 5 3 26', sentAt: '2026-10-08T18:52:17Z', status: 'ENVIADO' },
  ];
  normalizeActiveTalonarios(talonarios, [
    { invoiceNumber: String(activeStart + 2), documentType: 'REMISION', storeId: local },
  ]);
  assert.equal(talonarios[0].status, 'TERMINADO', `${local} should retire its previous range when a later range is in use`);
  assert.equal(talonarios[1].status, 'EN_USO', `${local} should activate its sent range after a sale is registered`);
  assert.equal(talonarios[1].currentNumber, activeStart + 2, `${local} should track the latest sale in its active range`);
}

const newerAvailableModalCase = {
  stores: [{ id: 'INV CRR 5 3 26', name: 'INV CRR 5 3 26' }],
  talonarios: [
    { id: 'STALE-OLD', type: 'REMISION', startNumber: 15751, endNumber: 15800, storeId: 'INV CRR 5 3 26', destinationName: 'INV CRR 5 3 26', status: 'ALMACENADO' },
    { id: 'MANABLANCA-ASSIGNED', type: 'REMISION', startNumber: 15751, endNumber: 15800, storeId: 'INV MANABLANCA', destinationName: 'INV MANABLANCA', status: 'EN_USO', currentNumber: 15792 },
    { id: 'CENTRAL-IN-USE', type: 'REMISION', startNumber: 15801, endNumber: 15850, storeId: 'INV CRR 5 3 26', destinationName: 'INV CRR 5 3 26', status: 'EN_USO', currentNumber: 15821 },
    { id: 'NEXT-FUTURE', type: 'REMISION', startNumber: 15951, endNumber: 16000, storeId: 'INV CRR 5 3 26', destinationName: 'INV CRR 5 3 26', status: 'ALMACENADO' },
    { id: 'LATER-RANGE', type: 'REMISION', startNumber: 16801, endNumber: 16850, storeId: 'INV CRR 5 3 26', destinationName: 'INV CRR 5 3 26', status: 'ALMACENADO' },
  ],
};
assert.equal(nextAvailableCentralTalonario(newerAvailableModalCase.talonarios, 'REMISION')?.id, 'NEXT-FUTURE');
assert.deepEqual(availableCentralTalonarios(newerAvailableModalCase.talonarios, 'REMISION').map(item => item.id), ['NEXT-FUTURE', 'LATER-RANGE']);
assert.match(
  talonarioModal(newerAvailableModalCase),
  /15951\s*-\s*16000/,
  'the modal should skip stale duplicate and in-use ranges and show the next central range'
);
assert.doesNotMatch(
  talonarioModal(newerAvailableModalCase),
  /name="startNumber" value="15751"/,
  'an already assigned range must not be offered for a new shipment'
);

const reportedReceipts = [
  { id: 'RECEIPT-CARTAGENITA', type: 'RECIBO', startNumber: 5551, endNumber: 5600, storeId: 'INV CARTAGENITA', destinationName: 'INV CARTAGENITA', status: 'ENVIADO' },
  { id: 'RECEIPT-CARTAGENITA-II', type: 'RECIBO', startNumber: 5751, endNumber: 5800, storeId: 'INV CARTAGENITA II', destinationName: 'INV CARTAGENITA II', status: 'ENVIADO' },
  { id: 'RECEIPT-CRR5317', type: 'RECIBO', startNumber: 5101, endNumber: 5150, storeId: 'INV CRR 5 3 17', destinationName: 'INV CRR 5 3 17', status: 'ENVIADO' },
  { id: 'RECEIPT-CRR5556', type: 'RECIBO', startNumber: 5501, endNumber: 5550, storeId: 'INV CRR 5 5 56', destinationName: 'INV CRR 5 5 56', status: 'ENVIADO' },
  { id: 'RECEIPT-MANABLANCA', type: 'RECIBO', startNumber: 5701, endNumber: 5750, storeId: 'INV MANABLANCA', destinationName: 'INV MANABLANCA', status: 'ENVIADO' },
];
normalizeActiveTalonarios(reportedReceipts);
assert.deepEqual(reportedReceipts.map((item) => item.status), ['EN_USO', 'EN_USO', 'EN_USO', 'EN_USO', 'EN_USO']);
assert.deepEqual(
  deduplicateTalonarioHistory([
    { id: 'DUPLICATE-OLD', type: 'REMISION', startNumber: 15801, endNumber: 15850, storeId: 'INV CRR 5 3 26', destinationName: 'INV CRR 5 3 26', status: 'ENVIADO', sentAt: '2026-09-17' },
    { id: 'DUPLICATE-NEW', type: 'REMISION', startNumber: 15801, endNumber: 15850, storeId: 'INV CRR 5 3 26', destinationName: 'INV CRR 5 3 26', status: 'EN_USO', sentAt: '2026-10-08' },
  ]).map((item) => item.id),
  ['DUPLICATE-NEW'],
  'the local history should show only the strongest record for a repeated range'
);

console.log('talonarios state regression checks passed');
