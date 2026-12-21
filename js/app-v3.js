function showCreditDetail(creditId){const credit=store.collection.credits.find(item=>String(item.id)===String(creditId));if(!credit)return;const saleId=credit.saleId||credit.sale_id||credit.venta_id||credit.sourceId;const sale=store.collection.sales.find(item=>String(item.id)===String(saleId));if(sale)return saleDetail(sale.id);const items=Array.isArray(credit.items)?credit.items:[];const total=Number(credit.total||0);$('#modal-root').innerHTML=`<div class="modal-backdrop"><section class="modal"><button type="button" class="modal-close">×</button><p class="eyebrow">CARTERA</p><h2>Credito ${credit.id}</h2><div class="detail-grid"><div><span>Cliente</span><strong>${credit.customer||credit.cliente||'Cliente sin nombre'}</strong></div><div><span>Factura</span><strong>${credit.invoiceNumber||'-'}</strong></div><div><span>Total</span><strong>${money(total)}</strong></div><div><span>Saldo</span><strong>${money(creditPendingBalance(credit))}</strong></div></div><h3>Productos vendidos</h3>${items.length?table(['Producto','Cantidad','Valor unitario','Subtotal'],items.map(item=>`<tr><td>${item.name||item.productId||'Producto'}</td><td>${item.quantity||0}</td><td>${money(item.unitPrice||0)}</td><td>${money(item.subtotal||Number(item.quantity||0)*Number(item.unitPrice||0))}</td></tr>`)): '<p>No hay lineas de producto disponibles.</p>'}</section></div>`;$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';}
function transferRecord(transferId){const local=(store.collection.transfers||[]).find(item=>String(item.id)===String(transferId));if(local)return local;return (store.collection.inventoryMovements||[]).filter(item=>String(item.tipo||'').toUpperCase()==='TRASLADO').map(item=>({...item,id:String(item.id),originStoreId:String(item.local_origen||''),destinationStoreId:String(item.local_destino||''),createdAt:item.fecha||item.creado_en||'',createdBy:item.usuario_id||item.empleado||'',status:String(item.estado||'RECIBIDO').toUpperCase()==='COMPLETADO'?'RECIBIDO':String(item.estado||'RECIBIDO').toUpperCase(),items:Array.isArray(item.items)?item.items:[{productId:item.codigo||'',quantity:Number(item.cantidad||0),name:item.descripcion||item.codigo||'Producto'}]})).find(item=>String(item.id)===String(transferId));}
function showTransferDetail(transferId){const transfer=transferRecord(transferId);if(!transfer)return showToast('No se encontro el traslado.','error');const items=transfer.items||[];$('#modal-root').innerHTML=`<div class="modal-backdrop"><section class="modal"><button type="button" class="modal-close">×</button><p class="eyebrow">INVENTARIO</p><h2>Traslado ${transfer.id}</h2><div class="detail-grid"><div><span>Origen</span><strong>${transfer.originStoreId||transfer.local_origen||'-'}</strong></div><div><span>Destino</span><strong>${transfer.destinationStoreId||transfer.local_destino||'-'}</strong></div><div><span>Fecha</span><strong>${transfer.createdAt||transfer.fecha||'-'}</strong></div><div><span>Estado</span><strong>${transfer.status||transfer.estado||'-'}</strong></div></div><h3>Productos</h3>${table(['Producto','Cantidad'],items.map(item=>`<tr><td>${item.name||item.descripcion||item.productId||item.codigo||'Producto'}</td><td>${item.quantity||item.cantidad||0}</td></tr>`))}</section></div>`;$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';}
function editTransfer(transferId){const transfer=transferRecord(transferId);if(!transfer)return showToast('No se encontro el traslado.','error');$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="transfer-edit-form"><button type="button" class="modal-close">×</button><p class="eyebrow">INVENTARIO</p><h2>Editar traslado</h2><textarea class="field" name="data" rows="12" required>${JSON.stringify(transfer,null,2)}</textarea><button class="primary wide">Guardar cambios</button></form></div>`;$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';$('#transfer-edit-form').onsubmit=async event=>{event.preventDefault();try{const updated=JSON.parse(new FormData(event.target).get('data'));if(String(updated.id)!==String(transfer.id))throw new Error('El ID no puede cambiarse.');await persistDomainRecord('transfers',updated);store.collection.transfers=[...(store.collection.transfers||[]).filter(item=>String(item.id)!==String(updated.id)),updated];$('#modal-root').innerHTML='';render();showToast('Traslado actualizado correctamente.');}catch(error){showToast(error.message,'error');}};}
async function deleteTransferRemote(transferId){if(!window.confirm('¿Eliminar este traslado?'))return;try{await persistCatalogRecord(`/api/domain/transfers/${encodeURIComponent(transferId)}`,{},'DELETE');store.collection.transfers=(store.collection.transfers||[]).filter(item=>String(item.id)!==String(transferId));$('#modal-root').innerHTML='';render();showToast('Traslado eliminado correctamente.');}catch(error){showToast(error.message,'error');}}
import { store } from './data/store.js?v=21';
import { hydrateState, hydrateStateWithRetry, hydrateCatalog, saveState, authHeaders, activeTenantId, isStaticDeployment } from './data/storage.js?v=33';
import { generateId } from './utils/ids.js';
import { escapeHtml } from './utils/html.js';
import { currentRoute, startRouter } from './router.js?v=19';
import { navItems, navGroups } from './components/sidebar.js?v=27';
import { showToast } from './components/toast.js';
import { table } from './components/tables.js?v=2';
import { renderNotifications } from './components/notifications.js';
import { renderDashboard } from './modules/dashboard-v3.js?v=20261219-dashboard-corrections-v1';
import { canonicalSellerName, renderVentas, salesTable, salesSummary, normalizeSales, salesWithAnnulledTalonarios, salesMonthKey, saleTimestamp, filterSales, salesSellers, findMatchingSaleCustomer, upsertSaleRecord } from './modules/ventas.js?v=20261104-sale-submit-recovery-v1';
import { renderFacturacion, cartTotal, productResults, customerResults } from './modules/facturacion.js?v=20261126-critical-round-1';
import { renderProductos, productTable, productMatches } from './modules/productos.js?v=20261126-critical-round-1';
import { buildRentabilidadBulkPricePlan, parseRentabilidadPriceCsv, parseRentabilidadPriceImport, parseRentabilidadPriceRecords, rentabilidadExportRows, rentabilidadPriceTemplateRows, renderRentabilidad, renderRentabilidadBulkPriceEditor, renderRentabilidadBulkPriceOutcome, renderRentabilidadBulkPricePreview, renderRentabilidadPriceEditor, renderRentabilidadPriceImportEditor, renderRentabilidadPriceImportPreview, renderRentabilidadPriceHistory, renderRentabilidadResults } from './modules/rentabilidad.js?v=12';
import { pricingAnalysis } from './utils/rentabilidad-calculations.js?v=1';
import { getProductPriceHistory, updateProductPrice, updateProductPrices } from './services/pricing-service.js?v=1';
import { renderInventario, inventoryContent } from './modules/inventario.js?v=20';
import { renderTraslados, transferModal, transferTable } from './modules/traslados.js?v=20';
import { inventoryEntry, ensureInventoryEntry } from './utils/inventory.js?v=19';
import { renderClientes, customerTable } from './modules/clientes.js?v=20';
import { renderCreditos, creditPendingBalance, filterDuplicateHistoricalCredits, filterInternalCredits, normalizeCredit, paymentsForCredit } from './modules/creditos.js?v=20261019-exclude-sistecredito-v1';
import { renderCartera } from './modules/cartera.js?v=25';
import { renderLocales } from './modules/locales.js?v=19';
import { renderReportes, renderReportPreview, renderInventoryHandoverDocument, reportDefinition } from './modules/reportes.js?v=21';
import { renderConfiguracion } from './modules/configuracion.js?v=18';
import { renderGastos } from './modules/gastos.js?v=19';
import { renderGasolina } from './modules/gasolina.js?v=20261011-fuel-user-delete-v1';
import { mergeUserSources, renderUsuarios } from './modules/usuarios.js?v=24';
import { renderDescansos } from './modules/descansos.js?v=20261201-store-singleton-v1';
import { renderAuditoria, resetAuditFilters, setAuditFilters } from './modules/auditoria.js?v=28';
import { renderTalonarios, talonarioModal, setTalonarioFilters, currentTalonarioNumber, normalizeActiveTalonarios, availableCentralTalonarios, nextAvailableCentralTalonario, configuredTalonarioOwnerLabel, configuredTalonarioOwnerMatches, talonarioSalesDocuments, justifiedTalonarioDocumentsForLocal } from './modules/talonarios.js?v=35';
import { historicalTalonarios, historicalRecibos, storedTalonarios } from './modules/talonarios-historial.js?v=1';
import { renderApartados } from './modules/apartados.js?v=20261015-finance-identifiers-v1';
import { createApartado, decreaseSaleInventory, runTransaction, addMovement } from './modules/finanzas.js?v=18';
import { formatCurrency as money } from './utils/currency.js?v=18';
import { clearPendingOperation, getOrCreatePendingOperation } from './utils/pending-operations.js?v=1';

let appHydrating = true;
window.addEventListener('famimuebles:save-error', event => {
	showToast(`No se guardaron los cambios: ${event.detail?.message || 'error de sincronizacion.'}`, 'error');
});
import { adjustStock, increaseStock, decreaseStock } from './services/inventory-service.js?v=18';
import { createProduct, updateProduct, updateProductPricing, setProductActive, generateTestProducts, searchProducts, categoryFromProductName } from './services/product-service.js?v=23';
import { productDetail } from './modules/product-detail.js?v=15';
import { importPreview, importPreviewRows, importProducts } from './modules/product-import.js?v=15';
import { renderProveedores, supplierRecords, supplierTable } from './modules/proveedores.js?v=20261019-preserve-supplier-history-v1';
import { renderCompras, purchaseTable, purchaseSummary } from './modules/compras.js?v=20261020-purchase-entry-sequence-v1';
import { purchaseTotal, createPurchase, receivePurchase, receiveTalonarioPurchase, validatePurchaseDueDate, nextPurchaseId, nextPurchaseEntryId } from './services/purchase-service.js?v=20261020-purchase-entry-sequence-v2';
import { purchaseDetail } from './modules/purchase-detail.js?v=16';
import { renderCuentasPorPagar, payableTable, payableSummary } from './modules/cuentas-por-pagar.js?v=20261010-payables-summary-v1';
import { accountsPayableDetail } from './modules/accounts-payable-detail.js?v=20261020-purchase-payable-sync-v1';
import { accountPayableSupplierKey, calculateBalance, filterAccountsPayable, normalizePayableSuppliers, registerPayment as registerSupplierPayment, updateAccountPayableStatus } from './services/accounts-payable-service.js?v=20261019-preserve-supplier-history-v1';
import { renderOperaciones, advancedModal, nextAdvancedId } from './modules/operaciones.js?v=2';
import { renderParidad, payrollModal, payrollConfigModal, countModal, sistecreditoModal, sistecreditoDepositModal, sistecreditoOpeningModal, formatParityResult, sistecreditoSummary, sistecreditoTable } from './modules/paridad.js?v=20261019-credinet-reconciliation-v1';
import { api } from './services/api-client.js?v=20261125-rentabilidad-bulk-v1';

const state = { cart:[], payment:'Efectivo', customerId:'CLI-00001', storeId:store.collection.stores[0]?.id || '', transport:0, transportDestination:'', transportNote:'', sistecreditoMixedAmount:0, mixedOtherMethod:'Efectivo' };
let sistecreditoLedgerEnabled = false;
let sistecreditoLedgerStatus = 'unavailable';
let sharedRefreshInFlight = false;
let sharedRefreshTimer = null;
let automaticSharedRefreshEnabled = false;
let automaticRefreshFailureNotified = false;
let initialDomainHydrationStarted = false;
let initialDomainHydrationTimer = null;
let saleSubmissionInFlight = false;
let pendingSaleSubmission = null;
let pendingPurchaseSubmission = null;
let pendingProductImport = null;
const automaticSharedRefreshIntervalMs = 30000;
let lastAutomaticSharedRefreshAt = 0;
let inventoryViewState = { store:'all', query:'', active:'active', status:'all', sort:'name', version:0 };
let creditViewState = { filter:'all', query:'', page:1, pageSize:20, overdueInstallments:[] };
let apartadoViewState = { filter:'all', query:'', page:1, pageSize:20 };
let salesViewState = { query:'', store:'all', month:`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}`, seller:'all', version:0 };
let productViewState = { query:'', store:'all', active:'active', version:0 };
let rentabilidadViewState = { code:'', name:'', reference:'', store:'all', category:'all', active:'all', stock:'all', belowCost:false, belowMinimum:false, noPurchaseHistory:false };
let rentabilidadSelectedProductIds = new Set();
function syncCustomerBalances(){
	const allCredits=store.collection.credits||[], sales=store.collection.sales||[];
	const credits=filterInternalCredits(filterDuplicateHistoricalCredits(allCredits),sales);
	const normalizedCredits=new Map(credits.map(credit=>[
		String(credit.id),
		normalizeCredit(credit,sales,store.collection.payments||[],allCredits),
	]));
	const matchesCustomer=(item,customer)=>String(item.customerId||item.cliente_id||'')===String(customer.id)||String(item.customer||item.cliente||item.cliente_nombre||'').trim().toLowerCase()===String(customer.name||'').trim().toLowerCase();
	(store.collection.customers||[]).forEach(customer=>{
		const customerSales=sales.filter(item=>matchesCustomer(item,customer));
		const customerCredits=credits.filter(item=>matchesCustomer(item,customer));
		if(!String(customer.phone||'').trim()) customer.phone=customerSales.map(item=>item.phone||item.telefono||'').find(value=>String(value).trim())||customer.phone||'';
		customer.purchases=customerSales.length;
		customer.credits=customerCredits.length;
		customer.purchaseTotal=customerSales.reduce((sum,item)=>sum+Number(item.total??item.valor_total??item.amount??0),0);
		if(customer.purchaseTotal===0) customer.purchaseTotal=customerCredits.reduce((sum,item)=>sum+(normalizedCredits.get(String(item.id))?.total||0),0);
		customer.balance=customerCredits.reduce((sum,item)=>sum+(normalizedCredits.get(String(item.id))?.pending||0),0);
		customer.status=customer.balance>0?'Credito':'Al dia';
	});
}
const transferDraft = [];
let transferRequestId = '';
let productPage = 1;
let purchaseDraft = [];
let userPermissions = null;
const actionPermissionMap = {
	'new-user':['Usuarios','create'],'edit-user':['Usuarios','edit'],'user-permissions':['Usuarios','edit'],
	'new-store':['Locales','create'],'edit-store':['Locales','edit'],'delete-store':['Locales','delete'],
	'edit-rentabilidad-prices':['Productos','edit'],'bulk-edit-rentabilidad-prices':['Productos','edit'],'open-rentabilidad-price-import':['Productos','edit'],
	'export-rentabilidad-prices':['Productos','view'],'download-rentabilidad-template':['Productos','view'],'view-rentabilidad-price-history':['Productos','view'],
	'sale-detail':['Ventas','view'],'edit-sale':['Ventas','edit'],'delete-sale':['Ventas','delete'],'new-sale':['Ventas','create'],
	'purchase-detail':['Compras','view'],'edit-purchase':['Compras','edit'],'delete-purchase':['Compras','delete'],'delete-purchase-mirror':['Compras','delete'],'new-purchase':['Compras','create'],
	'view-transfer':['Traslados','view'],'edit-transfer':['Traslados','edit'],'delete-transfer':['Traslados','delete'],'transfer-send':['Traslados','edit'],'transfer-receive':['Traslados','edit'],'transfer-cancel':['Traslados','delete'],'new-transfer':['Traslados','create'],
	'product-detail':['Productos','view'],'edit-product':['Productos','edit'],'delete-product':['Productos','delete'],'new-product':['Productos','create'],
	'view-customer':['Clientes','view'],'edit-customer':['Clientes','edit'],'delete-customer':['Clientes','delete'],'new-customer':['Clientes','create'],
	'view-supplier':['Proveedores','view'],'edit-supplier':['Proveedores','edit'],'delete-supplier':['Proveedores','delete'],'new-supplier':['Proveedores','create'],
	'view-credit':['Creditos','view'],'edit-credit':['Creditos','edit'],'delete-credit':['Creditos','delete'],'credit-payment':['Creditos','edit'],'new-credit':['Creditos','create'],
	'view-apartado':['Apartados','view'],'edit-apartado':['Apartados','edit'],'delete-apartado':['Apartados','delete'],
	'new-talonario':['Talonarios','edit'],'send-talonario':['Talonarios','edit'],
	'justify-talonario-number':['Talonarios','create'],'view-talonario-justifications':['Talonarios','view'],
	'convert-talonario-justification':['Ventas','create'],
	'view-expense':['Gastos','view'],'edit-expense':['Gastos','edit'],'delete-expense':['Gastos','delete'],'new-expense':['Gastos','create'],
	'adjust-inventory':['Inventario','edit'],'delete-inventory':['Inventario','delete'],'report':['Reportes','view'],
	'parity-count':['Inventario','edit'],'parity-sistecredito':['Creditos','create'],
	'sistecredito-deposit':['Creditos','create'],'sistecredito-opening':['Creditos','create']
};
const $ = selector => document.querySelector(selector);
const isLocalApp = ['localhost','127.0.0.1','::1'].includes(window.location.hostname);
const views = { dashboard:()=>renderDashboard({...store.collection,sistecreditoOpeningDefault:activeTenantId()==='tenant-default'}), ventas:()=>renderVentas(store.collection), facturacion:()=>renderFacturacion(store.collection,state.cart,state.payment,state.customerId,state.transport,state.transportDestination,state.transportNote,state.storeId,state.sistecreditoMixedAmount,state.mixedOtherMethod,sistecreditoLedgerEnabled), productos:()=>renderProductos(store.collection), inventario:()=>renderInventario(store.collection,state.storeId), traslados:()=>renderTraslados(store.collection), proveedores:()=>renderProveedores(store.collection), compras:()=>renderCompras(store.collection), 'cuentas-por-pagar':()=>renderCuentasPorPagar(store.collection), clientes:()=>renderClientes(store.collection), creditos:()=>renderCreditos({...store.collection,installments:[...(store.collection.installments||[]),...creditViewState.overdueInstallments],creditFilter:creditViewState.filter,creditQuery:creditViewState.query,creditPage:creditViewState.page,creditPageSize:creditViewState.pageSize}), cartera:()=>renderCartera({...store.collection,installments:[...(store.collection.installments||[]),...creditViewState.overdueInstallments],creditFilter:creditViewState.filter,creditQuery:creditViewState.query,creditPage:creditViewState.page,creditPageSize:creditViewState.pageSize}), apartados:()=>renderApartados({...store.collection,apartadoFilter:apartadoViewState.filter,apartadoQuery:apartadoViewState.query,apartadoPage:apartadoViewState.page,apartadoPageSize:apartadoViewState.pageSize}), locales:()=>renderLocales(store.collection), descansos:()=>renderDescansos(store.collection), operaciones:()=>renderOperaciones(store.collection), paridad:()=>renderParidad({...store.collection,sistecreditoOpeningDefault:activeTenantId()==='tenant-default',sistecreditoLedgerEnabled,sistecreditoLedgerStatus}), gastos:()=>renderGastos(store.collection), gasolina:()=>renderGasolina(store.collection,canPerform('Gasolina','delete')), auditoria:()=>renderAuditoria(store.collection), usuarios:()=>renderUsuarios(store.collection), talonarios:()=>renderTalonarios(store.collection), reportes:()=>renderReportes(store.collection), configuracion:renderConfiguracion };
views.rentabilidad = () => renderRentabilidad(store.collection, { ...rentabilidadViewState, selectedProductIds:[...rentabilidadSelectedProductIds] });
function activeStoreKey(){ return `famimuebles-active-store-${activeTenantId() || 'default'}`; }
function resolveActiveStore(){ const stores=store.collection.stores||[]; const saved=localStorage.getItem(activeStoreKey()); return stores.some(item=>String(item.id)===String(saved)) ? String(saved) : (stores[0]?.id || ''); }
function syncActiveStoreSelector(){ const selector=$('#active-store-selector'); if(!selector)return; const stores=store.collection.stores||[]; selector.innerHTML=stores.length ? stores.map(item=>`<option value="${item.id}">${item.name}</option>`).join('') : '<option value="">Sin locales registrados</option>'; selector.disabled=!stores.length; selector.value=state.storeId; }
function setActiveStore(storeId){ if(!(store.collection.stores||[]).some(item=>String(item.id)===String(storeId)))return; state.storeId=String(storeId); state.cart=[]; localStorage.setItem(activeStoreKey(),state.storeId); syncActiveStoreSelector(); render(); }
function applyShellMode(){ const brandSmall=document.querySelector('.brand-copy small'); const statusLabel=document.querySelector('.sidebar-foot span:last-child'); if(brandSmall) brandSmall.textContent = 'ERP LOCAL'; if(statusLabel) statusLabel.textContent = 'Modo local'; }
function allowedRoute(route){ const role=String(JSON.parse(localStorage.getItem('famimuebles-user')||'{}').role||'').toUpperCase(); if(role==='ADMINISTRADOR'||role==='GERENTE')return true; const restricted={CONTADOR:['dashboard','ventas','cuentas-por-pagar','cartera','reportes'],SUPERVISOR:['dashboard','ventas','productos','rentabilidad','inventario','traslados','compras','proveedores','operaciones','reportes'],BODEGA:['dashboard','productos','inventario','traslados','compras','operaciones'],CAJERO:['dashboard','ventas','facturacion','clientes','cartera','operaciones'],VENDEDOR:['dashboard','ventas','facturacion','clientes','apartados','cotizaciones']}; return (restricted[role]||['dashboard']).includes(route); }
function canPerform(resource,action){const role=String(JSON.parse(localStorage.getItem('famimuebles-user')||'{}').role||'').toUpperCase();if(role==='ADMINISTRADOR')return true;const permissions=Array.isArray(userPermissions)?userPermissions:[];const item=permissions.find(permission=>permission.resource===resource&&permission.action===action);return Boolean(item?.allowed);}
function applyUserPermissions(){const mapping=actionPermissionMap;
	document.querySelectorAll('[data-action]').forEach(element=>{const target=mapping[element.dataset.action];if(target)element.hidden=!canPerform(target[0],target[1]);});}
function scheduleInitialDomainHydration(){
	if(isStaticDeployment()||initialDomainHydrationStarted)return;
	const route=currentRoute();
	if(route==='gasolina'){
		if(initialDomainHydrationTimer)clearTimeout(initialDomainHydrationTimer);
		initialDomainHydrationTimer=null;
		return;
	}
	const delay=route==='talonarios'?0:3000;
	if(initialDomainHydrationTimer){
		if(delay!==0)return;
		clearTimeout(initialDomainHydrationTimer);
	}
	initialDomainHydrationTimer=setTimeout(()=>{
		initialDomainHydrationTimer=null;
		if(currentRoute()==='gasolina')return;
		initialDomainHydrationStarted=true;
		hydrateDomainCollections(store.state).catch(error=>console.warn('No se pudieron cargar los datos adicionales:',error.message));
	},delay);
}
function renderNav(){ const visible=navItems.filter(item=>allowedRoute(item.id)); const quick=['dashboard','inventario','facturacion'].map(id=>visible.find(item=>item.id===id)).filter(Boolean); const activeRoute=currentRoute(); const stored=JSON.parse(localStorage.getItem('famimuebles-nav-groups')||'{}'); const grouped=navGroups.map(group=>{const children=group.items.map(id=>visible.find(item=>item.id===id)).filter(Boolean);if(!children.length)return '';const hasStored=Object.prototype.hasOwnProperty.call(stored,group.id);const open=hasStored?stored[group.id]:children.some(item=>item.id===activeRoute);return `<section class="nav-group ${open?'is-open':''}" data-nav-group-section="${group.id}"><button class="nav-group-toggle" type="button" data-nav-group="${group.id}" aria-expanded="${open}"><span><span class="nav-icon">${group.icon}</span>${group.label}</span><span class="nav-chevron">⌄</span></button><div class="nav-group-items">${children.map(item=>`<a class="nav-item ${activeRoute===item.id?'active':''}" href="#${item.id}"><span class="nav-icon">${item.icon}</span><span>${item.label}</span></a>`).join('')}</div></section>`;}).join(''); $('#main-nav').innerHTML=quick.map(item=>`<a class="nav-item nav-quick ${activeRoute===item.id?'active':''}" href="#${item.id}"><span class="nav-icon">${item.icon}</span><span>${item.label}</span></a>`).join('')+grouped; const mobileItems=visible.filter(item=>['dashboard','inventario','facturacion','ventas'].includes(item.id)); $('#bottom-nav').innerHTML=mobileItems.map(item=>`<a class="${activeRoute===item.id?'active':''}" href="#${item.id}"><span>${item.icon}</span><span>${item.label}</span></a>`).join('')+'<button type="button" class="mobile-nav-menu" aria-label="Abrir menu"><span aria-hidden="true"><i></i><i></i><i></i></span><span>Mas</span></button>'; }
document.addEventListener('click',event=>{const toggle=event.target.closest('[data-nav-group]');if(!toggle)return;event.preventDefault();event.stopImmediatePropagation();const section=toggle.closest('[data-nav-group-section]');const groupId=toggle.dataset.navGroup;const open=!section.classList.contains('is-open');const stored=JSON.parse(localStorage.getItem('famimuebles-nav-groups')||'{}');document.querySelectorAll('[data-nav-group-section]').forEach(item=>{const same=item===section;item.classList.toggle('is-open',same&&open);item.querySelector('[data-nav-group]')?.setAttribute('aria-expanded',String(same&&open));const id=item.dataset.navGroupSection;if(id)stored[id]=same&&open;});stored[groupId]=open;localStorage.setItem('famimuebles-nav-groups',JSON.stringify(stored));},true);
function setMobileSidebar(open){ $('#sidebar')?.classList.toggle('open',open); $('#sidebar-backdrop')?.classList.toggle('is-visible',open); }
document.addEventListener('click',event=>{if(!event.target.closest('.mobile-nav-menu'))return;setMobileSidebar(true);});
document.addEventListener('click',event=>{if(event.target.closest('#sidebar-backdrop'))setMobileSidebar(false);});
function downloadReport(collection){ const link=document.createElement('a');const params=new URLSearchParams();const from=$('#report-from')?.value,to=$('#report-to')?.value,storeId=$('#report-store')?.value;if(from)params.set('from',from);if(to)params.set('to',to);if(storeId)params.set('storeId',storeId);if(collection==='inventoryByStore'&&!storeId)params.set('consolidated','1');const query=params.toString();const request=api.download(`/api/report-pdf/${encodeURIComponent(collection)}.pdf${query?`?${query}`:''}`,{headers:{Accept:'application/pdf','X-Tenant-ID':activeTenantId()}}).then(async response=>{const type=response.headers.get('content-type')||'';const blob=await response.blob();if(!type.includes('application/pdf')||blob.size<4||String.fromCharCode(...new Uint8Array(await blob.slice(0,4).arrayBuffer()))!=='%PDF')throw new Error('El servidor no devolvio un PDF valido.');return blob;}).then(blob=>{const url=URL.createObjectURL(blob);link.href=url;link.download=`famimuebles-${collection}.pdf`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);showToast('Reporte PDF descargado correctamente.');}).catch(error=>showToast(error.message,'error')); return request; }
function refreshReportPreview(){ const type=$('#report-type')?.value||'inventory';const preview=renderReportPreview(store.collection,type,{store:$('#report-store')?.value||'',from:$('#report-from')?.value||'',to:$('#report-to')?.value||''});const title=$('#report-preview-title'),count=$('#report-count'),tableRoot=$('#report-preview-table');if(title)title.textContent=preview.title;if(count)count.textContent=`${preview.count} registros`;if(tableRoot)tableRoot.innerHTML=preview.html; }
function updateReportControls(){const handover=$('#report-type')?.value==='inventoryReplacement';const fields=$('#report-handover-fields'),button=$('[data-action="report-generate"]');if(fields)fields.hidden=!handover;['#report-from-field','#report-to-field'].forEach(selector=>{const field=$(selector);if(field)field.hidden=handover;});if(button)button.textContent=handover?'Imprimir / Guardar PDF':'Generar reporte en PDF';}
function printInventoryHandoverReport(){try{const html=renderInventoryHandoverDocument(store.collection,{store:$('#report-store')?.value||'',primarySeller:$('#report-primary-seller')?.value||'',replacementSeller:$('#report-replacement-seller')?.value||''});const reportWindow=window.open('','_blank');if(!reportWindow)throw new Error('El navegador bloqueo la ventana de impresion. Permite las ventanas emergentes e intenta de nuevo.');reportWindow.document.open();reportWindow.document.write(html);reportWindow.document.close();}catch(error){showToast(error.message,'error');}}
function openTenantModal(){ $('#modal-root').innerHTML='<div class="modal-backdrop"><form class="modal" id="tenant-form"><button type="button" class="modal-close">x</button><p class="eyebrow">PLATAFORMA</p><h2>Nueva empresa</h2><label class="input-label">Nombre comercial<input class="field" name="name" required minlength="2"></label><label class="input-label">Identificador<input class="field" name="slug" required minlength="2" placeholder="ejemplo-muebles"></label><label class="input-label">Plan<select class="field" name="plan"><option value="starter">Inicial</option><option value="business">Empresarial</option></select></label><button class="primary wide">Crear empresa</button><p class="danger-text" data-tenant-error></p></form></div>';$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';$('#tenant-form').onsubmit=async event=>{event.preventDefault();const values=Object.fromEntries(new FormData(event.target));values.slug=values.slug.toLowerCase().trim().replace(/[^a-z0-9]+/g,'-');try{const payload=await api.post('/api/tenants',values);localStorage.setItem('famimuebles-tenant-id',payload.id);location.reload();}catch(error){event.target.querySelector('[data-tenant-error]').textContent=error.message;}}; }
function toggleTenantMenu(open){ const toggle=$('#tenant-toggle'),menu=$('#tenant-menu'); if(!toggle||!menu)return;const next=typeof open==='boolean'?open:menu.hidden;menu.hidden=!next;toggle.setAttribute('aria-expanded',String(next)); }
document.addEventListener('click',event=>{if(!event.target.closest('#tenant-menu')&&!event.target.closest('#tenant-toggle'))toggleTenantMenu(false);});
document.addEventListener('click',event=>{const action=event.target.closest('[data-action]')?.dataset.action;const permission=action&&actionPermissionMap[action];if(permission&&!canPerform(permission[0],permission[1])){event.preventDefault();event.stopImmediatePropagation();showToast('No tienes permiso para realizar esta accion.','error');}},true);
async function loadTenants(){ const selector=$('#tenant-selector'); if(!selector)return;$('#tenant-toggle').onclick=()=>toggleTenantMenu(); try{const payload=await api.get('/api/tenants');selector.innerHTML=(payload.items||[]).map(item=>`<option value="${item.id}">${item.name}</option>`).join('');selector.value=activeTenantId();selector.onchange=()=>{localStorage.setItem('famimuebles-tenant-id',selector.value);location.reload();};$('#tenant-create').onclick=openTenantModal;}catch(error){selector.innerHTML='<option>Empresa</option>';}}
function syncBillingSummary(){ const summary=$('.financial-summary'); if(!summary)return; const transportRow=summary.querySelector('[data-transport-row]') || document.createElement('div'); transportRow.dataset.transportRow='true'; transportRow.innerHTML='<span>Transporte</span><input class="field transport-input" type="number" min="0" value="'+(Number(state.transport)||'')+'" data-transport-value placeholder="0">'; const rows=[...summary.children]; const oldTransport=rows.find(row=>row.textContent.trim().startsWith('Transporte')); if(oldTransport)oldTransport.replaceWith(transportRow);else summary.insertBefore(transportRow,summary.querySelector('.grand-total')); const discount=state.cart.reduce((sum,item)=>sum + Math.max(0,Number(item.priceLista ?? item.price) - Number(item.priceVenta ?? item.price)) * Number(item.quantity || 0),0); let discountRow=summary.querySelector('[data-discount-row]'); if(!discountRow){discountRow=document.createElement('div');discountRow.dataset.discountRow='true';summary.insertBefore(discountRow,summary.querySelector('.grand-total'));} discountRow.innerHTML='<span>Descuento</span><strong>'+money(discount)+'</strong>'; }
function syncInvoiceCustomer(){const card=$('[data-invoice-customer]');if(!card)return;const customer=store.collection.customers.find(item=>String(item.id)===String(state.customerId));card.hidden=!customer;if(customer)card.querySelector('strong').textContent=customer.name||customer.customer||'Cliente';}
function syncInvoiceField(){const summary=document.querySelector('.billing-summary');if(!summary||document.querySelector('[data-physical-invoice]'))return;const typeField=document.createElement('label');typeField.className='input-label';typeField.innerHTML='<span>Tipo de documento</span><select class="field" name="documentType" data-document-type><option value="REMISION">Remision</option><option value="RECIBO">Recibo</option></select>';const dateField=document.createElement('label');dateField.className='input-label';dateField.innerHTML='<span>Fecha de venta</span><input class="field" type="date" name="date" data-sale-date value="'+localDateValue()+'" required>';const field=document.createElement('label');field.className='input-label';field.innerHTML='<span>Numero de factura fisica</span><input class="field" type="text" name="invoiceNumber" data-physical-invoice placeholder="Numero de remision o recibo" required>';summary.prepend(field);summary.prepend(dateField);summary.prepend(typeField);}
function syncCreditFlow(){ const summary=$('.billing-summary'); if(!summary)return; summary.querySelector('[data-credit-flow]')?.remove(); if(state.payment!=='Crédito interno FAMIMUEBLES')return; const flow=document.createElement('div'); flow.className='credit-flow'; flow.dataset.creditFlow='true'; flow.innerHTML='<p class="eyebrow">CREDITO INTERNO</p><label>Cuota inicial<input class="field" type="number" min="0" value="0" data-credit-initial placeholder="Cuota inicial"></label><label>Numero de cuotas<input class="field" type="number" min="1" value="6" data-credit-installments placeholder="Numero de cuotas"></label>'; summary.querySelector('[data-action="finish-sale"]')?.before(flow); }
function captureViewState(){
	return {
		scrollY:window.scrollY,
		activeId:document.activeElement?.id || '',
		controls:[...document.querySelectorAll('input,select,textarea')].map((element,index)=>({index,id:element.id,name:element.name,value:element.value,checked:element.checked}))
	};
}
function restoreViewState(snapshot){
	if(!snapshot)return;
	const controls=[...document.querySelectorAll('input,select,textarea')];
	snapshot.controls.forEach(saved=>{
		const element=(saved.id&&document.getElementById(saved.id)) || (saved.name&&document.querySelector(`[name="${CSS.escape(saved.name)}"]`)) || controls[saved.index];
		if(!element)return;
		element.value=saved.value;
		if('checked' in saved)element.checked=saved.checked;
	});
	if(snapshot.activeId)document.getElementById(snapshot.activeId)?.focus({preventScroll:true});
	window.scrollTo(0,snapshot.scrollY);
}
function ensureViewActions(){document.querySelectorAll('.table-wrap tbody tr').forEach(row=>{const action=row.querySelector('[data-action^="edit-"],[data-action^="delete-"]');if(!action)return;const actions=action.parentElement;if(row.querySelector('[data-action="edit-credit"]')&&!row.querySelector('[data-action="credit-payment"]')){const payment=document.createElement('button');payment.className='table-action';payment.textContent='Registrar abono';payment.dataset.action='credit-payment';payment.dataset.creditId=action.dataset.creditId;actions.prepend(payment);}if(row.querySelector('[data-action^="view-"],[data-action="sale-detail"],[data-action="purchase-detail"],[data-action="product-detail"]'))return;const view=document.createElement('button');view.className='table-action';view.textContent='Ver';view.dataset.action=action.dataset.action.replace(/^edit-|^delete-/,'view-');Object.keys(action.dataset).filter(key=>key.endsWith('Id')).forEach(key=>{view.dataset[key]=action.dataset[key];});actions.prepend(view);});}
let creditArrearsLoaded = false;
let creditArrearsRequest = null;
function loadCreditArrears() {
	if(creditArrearsLoaded||creditArrearsRequest)return;
	creditArrearsRequest=api.get('/api/parity/mora').then(payload=>{
		if(!Array.isArray(payload.items))throw new Error('El servidor devolvio un listado de vencimientos invalido.');
		creditViewState.overdueInstallments=payload.items;
	}).catch(error=>{
		showToast(`No se pudieron cargar las cuotas vencidas: ${error.message}`,'error');
	}).finally(()=>{
		creditArrearsLoaded=true;
		creditArrearsRequest=null;
		if(['creditos','cartera'].includes(currentRoute()))render();
	});
}
function render(){ const route=currentRoute(); $('#section-title').textContent=navItems.find(item=>item.id===route)?.label||'Dashboard'; $('#app-content').innerHTML=views[route](); if(['creditos','cartera'].includes(route))loadCreditArrears(); if(route==='facturacion'){syncBillingSummary();syncCreditFlow();syncInvoiceField();syncInvoiceCustomer();} if(route==='ventas')applySalesFilters(); if(route==='productos'){const filters=$('.product-filters');if(filters&&!filters.querySelector('[data-action="clear-product-filters"]')){const button=document.createElement('button');button.className='outline';button.type='button';button.dataset.action='clear-product-filters';button.textContent='Limpiar filtros';filters.append(button);}} applyUserPermissions(); applyShellMode(); renderNav(); syncActiveStoreSelector(); const notificationCount=$('#notification-count'); if(notificationCount){const pending=store.collection.notifications.filter(item=>!item.read).length;notificationCount.textContent=pending;notificationCount.hidden=pending===0;} setMobileSidebar(false); }
/* Código histórico de integración remota eliminado del flujo local.
async function loadRemoteCatalogLegacy(){ try { const catalog=await fetchCatalog(); if(catalog?.modo_demo!==false||!Array.isArray(catalog.locales)||!Array.isArray(catalog.productos))return; store.collection.remoteMode=true; globalThis.famimueblesDemoMode=false; store.collection.stores=catalog.locales.map(item=>({ ...item, id:String(item.id), code:String(item.codigo || item.id), name:String(item.nombre || ''), status:item.activo === false || String(item.activo).toUpperCase() === 'NO' ? 'Inactivo' : 'Activo' })); store.collection.products=catalog.productos.map(item=>({ ...item, id:String(item.id), code:String(item.codigo || item.id), reference:String(item.referencia || item.codigo || item.id), name:String(item.nombre || ''), category:String(item.categoria || 'General'), categoryName:String(item.categoria || 'General'), brand:String(item.marca || ''), price:Number(item.precio_venta ?? item.precio ?? 0), salePrice:Number(item.precio_venta ?? item.precio ?? 0), cost:Number(item.precio_compra || 0), active:item.activo !== false, activo:item.activo !== false, estado:item.activo === false ? 'Inactivo' : 'Activo' })); const productByCode=new Map(store.collection.products.map(product=>[product.code,product.id])); const storeByName=new Map(store.collection.stores.map(store=>[store.name.toUpperCase(),store.id])); store.collection.inventoryByStore=(catalog.inventarios || []).map(item=>{const productId=item.producto_id || productByCode.get(String(item.codigo || '').trim());const storeId=item.local_id || storeByName.get(String(item.local || '').toUpperCase());return { id:String(item.id), productId:productId ? String(productId) : '', storeId:storeId ? String(storeId) : '', quantity:Number(item.stock ?? item.cantidad ?? 0), minimumStock:0, minimum:0, updatedAt:item.actualizado || new Date().toISOString() }; }).filter(item=>item.productId&&item.storeId); store.collection.customers=(catalog.clientes || []).map(item=>({ ...item, id:String(item.id), name:String(item.nombre || ''), document:String(item.documento || ''), phone:String(item.telefono || ''), email:String(item.email || ''), purchases:0, credits:0, balance:0, status:'Activo' })); store.collection.sales=(catalog.ventas || []).map(item=>({ ...item, id:String(item.id), invoiceId:String(item.numero_factura || item.id), customer:String(item.cliente_nombre || ''), customerId:item.cliente_id ? String(item.cliente_id) : '', storeId:item.local_id ? String(item.local_id) : '', date:item.fecha_venta, total:Number(item.total_venta || 0), paymentMethod:String(item.metodo_pago || ''), status:'Completada', items:[] })); store.collection.apartados=catalog.apartados || []; store.collection.credits=catalog.creditos || []; store.collection.payments=catalog.abonos || []; store.collection.transfers=catalog.traslados || []; store.collection.inventoryMovements=catalog.movimientos || []; render(); } catch (error) { console.warn(error.message); } }
async function loadRemoteCatalog(){ try { const catalog=await fetchOperationalData(); if(catalog?.modo_demo!==false||!Array.isArray(catalog.locales)||!Array.isArray(catalog.productos))return; store.collection.remoteMode=true; globalThis.famimueblesDemoMode=false; store.collection.stores=catalog.locales.map(item=>({ ...item, id:String(item.id), code:String(item.codigo || item.id), name:String(item.nombre || ''), status:item.activo === false || String(item.activo).toUpperCase() === 'NO' ? 'Inactivo' : 'Activo' })); store.collection.products=catalog.productos.map(item=>({ ...item, id:String(item.id), code:String(item.codigo || item.id), reference:String(item.referencia || item.codigo || item.id), name:String(item.nombre || ''), category:String(item.categoria || 'General'), categoryName:String(item.categoria || 'General'), brand:String(item.marca || ''), price:Number(item.precio_venta ?? item.precio ?? 0), salePrice:Number(item.precio_venta ?? item.precio ?? 0), cost:Number(item.precio_compra || 0), active:item.activo !== false, activo:item.activo !== false, estado:item.activo === false ? 'Inactivo' : 'Activo' })); store.collection.customers = Array.isArray(catalog.clientes) ? catalog.clientes.map(item => ({ ...item, id:String(item.id ?? item.cliente_id ?? ''), name:String(item.nombre ?? item.name ?? 'Cliente'), document:String(item.documento ?? item.document ?? ''), phone:String(item.telefono ?? item.phone ?? ''), email:String(item.email ?? ''), status:String(item.estado ?? item.status ?? 'Activo') })).filter(item => item.id || item.name) : []; const userSources = [catalog.usuarios, catalog.users, catalog.empleados, catalog.administradores, catalog.admins]; const remoteUsers = userSources.flatMap(items => Array.isArray(items) ? items : []); const userMap = new Map(); remoteUsers.forEach((user) => { const record = { ...user }; const rawId = record.id ?? record.id_telegram ?? record.telegram_id ?? record.usuario_id ?? record.user_id ?? ''; const id = String(rawId ?? '').trim(); const name = String(record.name ?? record.nombre ?? record.usuario ?? record.username ?? 'Sin nombre').trim(); const username = String(record.usuario ?? record.username ?? '').trim(); const email = String(record.email ?? record.correo ?? '').trim(); const role = String(record.role ?? record.rol ?? 'Usuario').trim() || 'Usuario'; const status = String(record.status ?? record.estado ?? (record.activo === false ? 'Inactivo' : 'Activo')).trim(); const normalizedStatus = status === 'true' || status === 'TRUE' || status === 'SI' ? 'Activo' : status === 'false' || status === 'FALSE' || status === 'NO' ? 'Inactivo' : status || 'Activo'; const key = id || name || username || `${userMap.size + 1}`; if (!key || (!name && !username && !email)) return; const existing = userMap.get(key) || {}; userMap.set(key, { ...existing, ...record, id: id || existing.id || key, name: name || existing.name || 'Sin nombre', username: username || existing.username || '', email: email || existing.email || '', role: role || existing.role || 'Usuario', status: normalizedStatus || existing.status || 'Activo' }); }); store.collection.users = Array.from(userMap.values()).map(item => ({ ...item, id:String(item.id || item.user_id || item.id_telegram || item.telegram_id || ''), name:String(item.name || item.nombre || item.usuario || item.username || 'Sin nombre'), email:String(item.email || item.correo || ''), role:String(item.role || item.rol || 'Usuario'), status:String(item.status || item.estado || (item.activo === false ? 'Inactivo' : 'Activo')), username:String(item.usuario || item.username || '') })).filter(item => item.name || item.username || item.id); store.collection.sales = Array.isArray(catalog.ventas) ? catalog.ventas : []; store.collection.ventas = Array.isArray(catalog.ventas) ? catalog.ventas : []; store.collection.gastos = Array.isArray(catalog.gastos) ? catalog.gastos : []; store.collection.gasolina = Array.isArray(catalog.gasolina) ? catalog.gasolina : []; store.collection.expenses = Array.isArray(catalog.gastos) ? catalog.gastos : []; store.collection.fuelRecords = Array.isArray(catalog.gasolina) ? catalog.gasolina : []; store.collection.credits = Array.isArray(catalog.creditos) ? catalog.creditos : []; store.collection.apartados = Array.isArray(catalog.apartados) ? catalog.apartados : []; store.collection.payments = Array.isArray(catalog.abonos) ? catalog.abonos : []; store.collection.transfers = Array.isArray(catalog.traslados) ? catalog.traslados : []; store.collection.movements = Array.isArray(catalog.movimientos) ? catalog.movimientos : []; store.collection.movimiento_productos = Array.isArray(catalog.movimiento_productos) ? catalog.movimiento_productos : []; store.collection.movementProducts = Array.isArray(catalog.movimiento_productos) ? catalog.movimiento_productos : []; const productByCode=new Map(store.collection.products.map(product=>[product.code,product.id])); const storeByName=new Map(store.collection.stores.map(store=>[store.name.toUpperCase(),store.id])); store.collection.inventoryByStore=(catalog.inventarios || []).map(item=>{const productId=item.producto_id || productByCode.get(String(item.codigo || '').trim());const storeId=item.local_id || storeByName.get(String(item.local || '').toUpperCase());return { id:String(item.id), productId:productId ? String(productId) : '', storeId:storeId ? String(storeId) : '', quantity:Number(item.stock ?? item.cantidad ?? 0), minimumStock:0, minimum:0, updatedAt:item.actualizado || new Date().toISOString() }; }).filter(item=>item.productId&&item.storeId); const frequency=new Map(); (catalog.ventas_detalles || []).forEach(detail=>{const name=String(detail.producto_nombre || '').trim().toLocaleLowerCase();const product=store.collection.products.find(candidate=>candidate.name.toLocaleLowerCase()===name);if(product)frequency.set(product.id,(frequency.get(product.id)||0)+Number(detail.cantidad||0));}); store.collection.frequentProductIds=[...frequency.entries()].sort((a,b)=>b[1]-a[1]).slice(0,4).map(entry=>entry[0]); store.collection.customers=(catalog.clientes || []).map(item=>({ ...item, id:String(item.id), name:String(item.nombre || ''), document:String(item.documento || ''), phone:String(item.telefono || ''), email:String(item.email || ''), purchases:0, credits:0, balance:0, status:'Activo' })); store.collection.sales=(catalog.ventas || []).map(item=>({ ...item, id:String(item.id), invoiceId:String(item.numero_factura || item.id), customer:String(item.cliente_nombre || ''), customerId:item.cliente_id ? String(item.cliente_id) : '', storeId:item.local_id ? String(item.local_id) : '', date:item.fecha_venta, total:Number(item.total_venta || 0), paymentMethod:String(item.metodo_pago || ''), status:'Completada', items:[] })); store.collection.apartados=catalog.apartados || []; store.collection.credits=catalog.creditos || []; store.collection.payments=catalog.abonos || []; store.collection.transfers=catalog.traslados || []; store.collection.inventoryMovements=catalog.movimientos || []; render(); } catch (error) { console.warn(error.message); } }
*/
function refreshProducts(){ const query=$('[data-filter="products"]')?.value||'',storeId=$('[data-product-store]')?.value||'all',active=$('[data-product-active]')?.value||'all',limit=50,stockMap=new Map(store.collection.products.map(product=>[product.id,store.collection.inventoryByStore.filter(row=>row.productId===product.id&&(storeId==='all'||String(row.storeId)===String(storeId))).reduce((sum,row)=>sum+Number(row.quantity||0),0)]));let items=store.collection.products.filter(product=>productMatches(product,{query,active,stockMap}));const pages=Math.max(1,Math.ceil(items.length/limit));productPage=Math.min(productPage,pages);if($('#products-table'))$('#products-table').innerHTML=productTable(items,store.collection.stores,limit,productPage,store.collection,storeId);if($('[data-product-count]'))$('[data-product-count]').textContent=`${items.length} productos`;if($('[data-product-page-label]'))$('[data-product-page-label]').textContent=`Pagina ${productPage} de ${pages}`;}
function clearProductFilters(){ const defaults={'[data-filter="products"]':'','[data-product-store]':'all','[data-product-active]':'active'};Object.entries(defaults).forEach(([selector,value])=>{const element=$(selector);if(element)element.value=value;});productPage=1;refreshProducts();}
function modal(title, fields, onSubmit){ $('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="data-modal"><button type="button" class="modal-close">×</button><p class="eyebrow">FAMIMUEBLES ERP</p><h2>${title}</h2>${fields.map(field=>`<label class="input-label">${field.label}<input class="field" name="${field.name}" type="${field.type||'text'}" value="${field.value||''}" ${field.required===false?'':'required'}></label>`).join('')}<button class="primary wide">Guardar</button></form></div>`; $('.modal-close').onclick=()=>$('#modal-root').innerHTML=''; $('#data-modal').onsubmit=async event=>{event.preventDefault();const button=event.target.querySelector('button.primary');button.disabled=true;try{await onSubmit(Object.fromEntries(new FormData(event.target)));}catch(error){showToast(error.message,'error');}finally{button.disabled=false;}}; }
async function persistCatalogRecord(path, record, method='POST', stableRequestId=''){ const requestId=method==='POST'?(stableRequestId||(globalThis.crypto?.randomUUID?crypto.randomUUID():`${path}-${Date.now()}-${Math.random()}`)):''; const options={headers:{'X-Tenant-ID':activeTenantId(),...(requestId?{'Idempotency-Key':requestId}: {})}}; const body={...record,...(requestId?{requestId}:{}),tenantId:activeTenantId()}; try { return method==='PUT' ? await api.put(path,body,options) : method==='DELETE' ? await api.delete(path,body,options) : await api.post(path,body,options); } catch(error) { if(error.status===401){localStorage.removeItem('famimuebles-auth-token');localStorage.removeItem('famimuebles-user');const authError=new Error('La sesion expiro. Inicia sesion nuevamente para guardar cambios.');authError.status=error.status;authError.details=error.details;throw authError;} throw error; } }
async function reservePurchaseId(){
	const records=[
		...(store.collection.purchases||[]),
		...(store.collection.entries||[]),
		...(store.collection.inventoryMovements||[]),
		...(store.collection.movements||[]),
	];
	if(isStaticDeployment())return {id:nextPurchaseId(records),serverReserved:false};
	try{
		const result=await persistCatalogRecord('/api/purchases/next-id',{});
		if(!result?.id)throw new Error('El servidor no devolvio el consecutivo de la compra.');
		return {id:String(result.id),serverReserved:true};
	}catch(error){
		if(error.status!==404)throw error;
		return {id:nextPurchaseId(records),serverReserved:false};
	}
}
const remoteDomainCollections=['customers','suppliers','purchases','credits','expenses','accountsPayable','supplierPayments','customerAccounts','returns','supplierReturns','stockCounts','reservations','warranties','damagedStock','cashSessions','cashMovements','bankAccounts','quotes','orders','deliveries','creditNotes','transfers','talonarios','talonarioJustifications','workSchedules','staffAbsences','sistecreditoAdjustments','sistecreditoSaleAmounts'];
async function persistDomainRecord(collection, record){
	const path=`/api/domain/${encodeURIComponent(collection)}`;
	const payload={...record,tenantId:activeTenantId()};
	try {
		return await persistCatalogRecord(path,payload);
	} catch(error) {
		if(error.status!==400 || !String(error.message||'').toLowerCase().includes('cambio mientras'))throw error;
		const retry={...payload};
		delete retry.version;
		delete retry._version;
		return persistCatalogRecord(path,retry);
	}
}
async function persistTalonarioNormalizationChanges(previous, items){
	const changed=items.filter(item=>{
		const before=previous.get(String(item.id));
		return before&&(before.status!==item.status||before.currentNumber!==item.currentNumber);
	});
	const retired=changed.filter(item=>String(item.status||'').toUpperCase()==='TERMINADO');
	const retireResults=await Promise.allSettled(retired.map(item=>persistDomainRecord('talonarios',item)));
	const retireFailure=retireResults.find(result=>result.status==='rejected');
	if(retireFailure)throw retireFailure.reason;
	await Promise.all(changed.filter(item=>String(item.status||'').toUpperCase()!=='TERMINADO').map(item=>persistDomainRecord('talonarios',item)));
}
async function seedHistoricalTalonarios(state){
	if(!Array.isArray(state.talonarios))state.talonarios=[];
	state.talonarios = normalizeActiveTalonarios(state.talonarios,state.sales||[]);
	const existing=new Set(state.talonarios.map(item=>String(item.id)));
	const missing=[...historicalTalonarios,...historicalRecibos,...storedTalonarios].filter(item=>!existing.has(item.id));
	if(!missing.length)return;
	state.talonarios.push(...missing.map(item => ({ ...item, status: String(item.status || '').toUpperCase() === 'TERMINADO' && !item.sentAt && String(item.storeId || item.destinationName || '').toUpperCase() === 'INV CRR 5 3 26' ? 'ALMACENADO' : item.status })));
	state.talonarios = normalizeActiveTalonarios(state.talonarios,state.sales||[]);
	for(const item of missing){
		try{await persistDomainRecord('talonarios', { ...item, status: String(item.status || '').toUpperCase() === 'TERMINADO' && !item.sentAt && (String(item.storeId || item.destinationName || '').toUpperCase() === 'INV CRR 5 3 26' || String(item.storeId || item.destinationName || '').toUpperCase() === 'INV CRR 5 3 26') ? 'ALMACENADO' : item.status });}catch(error){console.warn('No se pudo guardar el historial de talonarios:',error.message);}
	}
}
function openTalonarioModal(itemId=''){
	const item=(store.collection.talonarios||[]).find(entry=>String(entry.id)===String(itemId));
	$('#modal-root').innerHTML=talonarioModal(store.collection,item);
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
}
function validateLocalTalonarioAssignment(type,startNumber,endNumber,destinationId,destinationName){
	const owner=configuredTalonarioOwnerLabel(type,startNumber,endNumber);
	if(owner&&!configuredTalonarioOwnerMatches(type,startNumber,endNumber,[destinationId,destinationName]))throw new Error(`El rango ${startNumber}-${endNumber} pertenece a ${owner}.`);
	const existing=(store.collection.talonarios||[]).find(item=>String(item.type).toUpperCase()===String(type).toUpperCase()&&Number(item.startNumber)===Number(startNumber)&&Number(item.endNumber)===Number(endNumber)&&['EN_USO','ENVIADO'].includes(String(item.status||'').toUpperCase()));
	if(existing)throw new Error(`Ese rango ya esta asignado a ${existing.destinationStoreId||existing.destinationName||existing.storeId||'otro local'}.`);
}
async function saveTalonarioForm(form){
	if(!Array.isArray(store.state.talonarios))store.state.talonarios=[];
	const values=Object.fromEntries(new FormData(form));
	const startNumber=Number(values.startNumber), endNumber=Number(values.endNumber);
	if(!Number.isInteger(startNumber)||!Number.isInteger(endNumber)||endNumber<startNumber)throw new Error('El rango de consecutivos no es valido.');
	let sourceId=form.dataset.talonarioId;
	if(!sourceId){
		const source=nextAvailableCentralTalonario(store.collection.talonarios||[],values.type);
		sourceId=source?.id || '';
	}
	if(sourceId){
		const source=(store.collection.talonarios||[]).find(item=>String(item.id)===String(sourceId));
		if(!source||String(source.status||'ALMACENADO')!=='ALMACENADO')throw new Error('El talonario ya no esta disponible en el almacen central.');
		const destinationOption=form.elements.destinationStoreId?.selectedOptions?.[0];
		const destinationId=String(destinationOption?.value||'').trim();
		const destinationName=String(destinationOption?.textContent||'').replace(/\s+·.*$/,'').trim();
		if(!destinationId||!destinationName)throw new Error('Selecciona un local destino valido.');
		validateLocalTalonarioAssignment(source.type,source.startNumber,source.endNumber,destinationId,destinationName);
		const sentAt=new Date().toISOString();
		const result=await persistCatalogRecord('/api/domain/talonarios/send',{sourceId:String(source.id),destinationStoreId:destinationId,destinationName,sentAt});
		const sourceUpdate=result?.source;
		const destination=result?.destination;
		if(!sourceUpdate?.id||!destination?.id)throw new Error('El servidor no confirmo el envio del talonario.');
		Object.assign(source,sourceUpdate);
		const destinationIndex=store.collection.talonarios.findIndex(item=>String(item.id)===String(destination.id));
		if(destinationIndex<0)store.collection.talonarios.push(destination);
		else store.collection.talonarios[destinationIndex]=destination;
		refreshTalonarioLowStockNotification(source.type);
	}else{
		const destinationOption=form.elements.destinationStoreId?.selectedOptions?.[0];
		const destinationId=String(destinationOption?.value||'').trim() || 'INV CRR 5 3 26';
		const destinationName=String(destinationOption?.textContent||destinationId).replace(/\s+·.*$/,'').trim();
		const sent=destinationId!=='INV CRR 5 3 26';
		if(sent)validateLocalTalonarioAssignment(values.type,startNumber,endNumber,destinationId,destinationName);
		const item={id:`TAL-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,type:values.type,startNumber,endNumber,currentNumber:startNumber,storeId:destinationId,destinationName,status:sent?'EN_USO':'ALMACENADO',sentFrom:sent?'INV CRR 5 3 26':'',sentAt:sent?new Date().toISOString():'',createdAt:new Date().toISOString()};
		await persistDomainRecord('talonarios',item);
		if(!Array.isArray(store.collection.talonarios))store.collection.talonarios=[];
		store.collection.talonarios.push(item);
	}
	await store.save({notify:false});
	$('#modal-root').innerHTML='';
	render();
	showToast(sourceId?'Talonario enviado correctamente.':'Talonario almacenado correctamente.');
}
function refreshTalonarioLowStockNotification(type){
	if(!Array.isArray(store.collection.notifications))store.collection.notifications=[];
	const available=availableCentralTalonarios(store.collection.talonarios||[],type).length;
	const normalized=String(type).toUpperCase()==='RECIBO'?'recibos':'remisiones';
	if(available<3){
		const today=localDateValue();
		const key=`talonarios-bajo:${normalized}:${today}`;
		if(!store.collection.notifications.some(item=>item.key===key))store.collection.notifications.push({id:`NOT-TAL-${normalized}-${today}`,key,text:`Quedan ${available} talonarios de ${normalized} disponibles en INV CRR 5 3 26.`,type:'warning',action:'talonarios',targetId:'',createdAt:new Date().toISOString(),read:false});
	}
}
function talonarioGroupKey(item){
	const local=String(item.destinationName||item.storeId||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
	return `${local}:${String(item.type||'REMISION').toUpperCase()}`;
}
function currentTalonarioFor(item, items){
	const group=talonarioGroupKey(item);
	return [...(items||[])].filter(candidate=>talonarioGroupKey(candidate)===group&&['EN_USO','ENVIADO'].includes(String(candidate.status||'').toUpperCase())).sort((left,right)=>Number(right.startNumber||0)-Number(left.startNumber||0))[0];
}
async function registerTalonarioSale(talonario){
	if(!talonario?.id)return;
	const talonarios=store.collection.talonarios||[];
	const index=talonarios.findIndex(item=>String(item.id)===String(talonario.id));
	if(index<0)talonarios.push(talonario);
	else talonarios[index]={...talonarios[index],...talonario};
	store.collection.talonarios=talonarios;
	const localName=String(talonario.destinationName||talonario.storeId||'Sin local');
	const type=String(talonario.type||'REMISION').toUpperCase();
	const remaining=Number(talonario.endNumber)-Number(talonario.currentNumber);
	if(remaining<3&&remaining>=0){
		if(!Array.isArray(store.collection.notifications))store.collection.notifications=[];
		const today=localDateValue();
		const key=`talonario-venta-bajo:${talonario.id}:${today}`;
		if(!store.collection.notifications.some(item=>item.key===key))store.collection.notifications.push({id:`NOT-TAL-VENTA-${talonario.id}-${today}`,key,text:`Alerta: al talonario de ${type==='RECIBO'?'recibos':'remisiones'} ${talonario.startNumber} - ${talonario.endNumber} del local ${localName} le quedan ${remaining} documentos. Envia un talonario nuevo.`,type:'warning',action:'talonarios',targetId:talonario.id,createdAt:new Date().toISOString(),read:false});
	}
	await store.save({notify:false});
}
async function refreshTalonarioSalesAlerts(){
	const sales=store.collection.sales||[];
	const talonarios=store.collection.talonarios||[];
	for(const talonario of talonarios.filter(item=>String(item.status||'').toUpperCase()==='EN_USO')){
		const currentTalonario=currentTalonarioFor(talonario,talonarios);
		if(!currentTalonario||String(currentTalonario.id)!==String(talonario.id)){
			store.collection.notifications=(store.collection.notifications||[]).filter(item=>!String(item.key||'').startsWith(`talonario-venta-bajo:${talonario.id}:`));
			continue;
		}
		const type=String(talonario.type||'REMISION').toUpperCase();
		const alertLocalName=String(talonario.destinationName||talonario.storeId||'Sin local');
		const latest=currentTalonarioNumber(talonario, sales);
		const previous=Number(talonario.currentNumber||talonario.startNumber);
		if(latest!==previous){
			if(latest>previous&&!Object.prototype.hasOwnProperty.call(talonario,'consecutiveBaseline'))talonario.consecutiveBaseline=previous;
			talonario.currentNumber=latest;
			try{await persistDomainRecord('talonarios',talonario);}catch(error){console.warn('No se pudo actualizar el consecutivo del talonario:',error.message);}
		}
		const remaining=Number(talonario.endNumber)-latest;
		if(remaining<3&&remaining>=0){
			if(!Array.isArray(store.collection.notifications))store.collection.notifications=[];
			const today=localDateValue();
			const key=`talonario-venta-bajo:${talonario.id}:${today}`;
			if(!store.collection.notifications.some(item=>item.key===key))store.collection.notifications.push({id:`NOT-TAL-VENTA-${talonario.id}-${today}`,key,text:`Alerta: al talonario de ${type==='RECIBO'?'recibos':'remisiones'} ${talonario.startNumber} - ${talonario.endNumber} del local ${alertLocalName} le quedan ${remaining} documentos. Envia un talonario nuevo.`,type:'warning',action:'talonarios',targetId:talonario.id,createdAt:new Date().toISOString(),read:false});
		}
	}
	await store.save({notify:false});
}
const criticalDomainCollections = new Set(['customers','suppliers','purchases','accountsPayable','supplierPayments','talonarios','talonarioJustifications','credits','expenses','transfers','sistecreditoAdjustments','sistecreditoSaleAmounts']);
const DOMAIN_COLLECTION_TIMEOUT_MS=30000;
async function loadDomainCollection(state, collection, timeout=DOMAIN_COLLECTION_TIMEOUT_MS, retries=0, refreshExisting=false){
	if(['sistecreditoAdjustments','sistecreditoSaleAmounts'].includes(collection)&&!sistecreditoLedgerEnabled)return true;
	if(!refreshExisting&&collection!=='transfers'&&Array.isArray(state[collection])&&state[collection].length)return true;
	for(let attempt=0;attempt<=retries;attempt++){
		try {
			const payload=await api.get(`/api/domain/${encodeURIComponent(collection)}`,{headers:{'X-Tenant-ID':activeTenantId()},cache:'no-store',timeout});
			const items=Array.isArray(payload.items)?payload.items:[];
			if(refreshExisting||items.length||!Array.isArray(state[collection])||state[collection].length===0)state[collection]=items;
			return true;
		} catch(error) {
			const retryable=error.status===0||[408,429,502,503,504].includes(error.status);
			if(attempt<retries&&retryable){
				await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));
				continue;
			}
			console.warn(`No se pudo cargar ${collection}:`,error.message);
			return false;
		}
	}
	return false;
}
async function loadDomainCollections(state,collections,timeout=DOMAIN_COLLECTION_TIMEOUT_MS,concurrency=3,retries=0,refreshExisting=false){
	const results=[];
	for(let index=0;index<collections.length;index+=concurrency){
		const batch=collections.slice(index,index+concurrency);
		results.push(...await Promise.all(batch.map(collection=>loadDomainCollection(state,collection,timeout,retries,refreshExisting))));
	}
	return results;
}
function hydrateSecondaryDomainCollections(state, renderWhenLoaded=true, requireComplete=false, refreshExisting=false){
	const deferredTalonarios=['talonarios','talonarioJustifications'];
	const deferredAttendance=['workSchedules','staffAbsences'];
	const secondary=remoteDomainCollections.filter(collection=>!criticalDomainCollections.has(collection)&&!deferredTalonarios.includes(collection)&&!deferredAttendance.includes(collection));
	return loadDomainCollections(state,secondary,DOMAIN_COLLECTION_TIMEOUT_MS,3,0,refreshExisting).then(results=>{
		if(requireComplete&&results.some(result=>!result))throw new Error('No se pudieron cargar todas las colecciones compartidas.');
		if(renderWhenLoaded&&!['dashboard','gasolina'].includes(currentRoute()))render();
		return results;
	});
}
async function hydrateDomainCollections(state, loadSecondary=true, allowSideEffects=true, requireComplete=false, refreshExisting=false){
 const deferredTalonarios=['talonarios','talonarioJustifications'];
 const deferredAttendance=['workSchedules','staffAbsences'];
 const critical=remoteDomainCollections.filter(collection=>criticalDomainCollections.has(collection)&&!deferredTalonarios.includes(collection));
 const payableCollections=['suppliers','accountsPayable'].filter(collection=>critical.includes(collection));
 const remainingCritical=critical.filter(collection=>!payableCollections.includes(collection));
 const talonarioResults=await loadDomainCollections(state,deferredTalonarios,DOMAIN_COLLECTION_TIMEOUT_MS,2,1,refreshExisting);
 const [payableResults,remainingResults]=await Promise.all([
  loadDomainCollections(state,payableCollections,DOMAIN_COLLECTION_TIMEOUT_MS,2,1,refreshExisting),
  loadDomainCollections(state,[...remainingCritical,...deferredAttendance],DOMAIN_COLLECTION_TIMEOUT_MS,3,0,refreshExisting)
 ]);
 const loadResults=[remainingResults,talonarioResults];
	const talonariosBeforeNormalization=new Map((state.talonarios||[]).map(item=>[String(item.id),{status:item.status,currentNumber:item.currentNumber}]));
	if(talonarioResults[0]){
		state.talonarios=normalizeActiveTalonarios(state.talonarios||[],state.sales||[]);
		if(allowSideEffects&&currentRoute()==='talonarios'){
			store.state=state;
			render();
		}
	}
 if(requireComplete&&payableResults.some(result=>!result))throw new Error('No se pudieron cargar todas las cuentas por pagar.');
 const normalizedPayables=normalizePayableSuppliers(state);
 if(allowSideEffects&&normalizedPayables.length){
  await store.save({notify:false});
  Promise.allSettled(normalizedPayables.map(account=>persistDomainRecord('accountsPayable',account))).then(results=>results.filter(result=>result.status==='rejected').forEach(result=>console.warn('No se pudo normalizar el proveedor de una cuenta por pagar:',result.reason?.message||result.reason)));
 }
 if(loadSecondary&&['dashboard','cuentas-por-pagar'].includes(currentRoute()))render();
 if(requireComplete&&loadResults.flat().some(result=>!result))throw new Error('No se pudieron cargar todas las colecciones compartidas.');
	if(talonarioResults[0]&&allowSideEffects){
		store.collection.talonarios=normalizeActiveTalonarios(store.collection.talonarios||[],store.collection.sales||[]);
		Promise.resolve().then(async()=>{
			await seedHistoricalTalonarios(state);
			await seedConfiguredTalonariosActivos();
			store.collection.talonarios=normalizeActiveTalonarios(store.collection.talonarios||[],store.collection.sales||[]);
			await persistTalonarioNormalizationChanges(talonariosBeforeNormalization,store.collection.talonarios);
			await refreshTalonarioSalesAlerts();
			if(currentRoute()==='talonarios')render();
		}).catch(error=>{
			console.warn('No se pudieron preparar los talonarios:',error.message);
			if(currentRoute()==='talonarios')showToast(`No se pudieron guardar los cambios de talonarios: ${error.message}`,'error');
		});
	}
	if(loadSecondary&&['dashboard','cuentas-por-pagar'].includes(currentRoute()))render();
	if(loadSecondary)hydrateSecondaryDomainCollections(state);
	return state;
}
function isUserActive(user){
	const active=user?.active;
	if(active!==undefined&&active!==null&&active!==''){
		return ![false,0,'0','false','inactivo','inactive','no'].includes(typeof active==='string'?active.trim().toLowerCase():active);
	}
	return !['inactivo','inactive','false','0','no'].includes(String(user?.status||user?.estado||'').trim().toLowerCase());
}
function hasManagedUserAccount(user){
	return user?.managedAccount===true||Boolean(user?.authAccountId);
}
async function hydrateUsers(state){
	const localUsers=Array.isArray(state.users)?state.users:[];
	const results=await Promise.allSettled([
		api.get('/api/users',{headers:{'X-Tenant-ID':activeTenantId()},cache:'no-store',timeout:5000}),
		api.get('/api/domain/users',{headers:{'X-Tenant-ID':activeTenantId()},cache:'no-store',timeout:5000})
	]);
	const authPayload=results[0].status==='fulfilled'?results[0].value:null;
	const employeePayload=results[1].status==='fulfilled'?results[1].value:null;
	const employees=Array.isArray(employeePayload?.items)?employeePayload.items:localUsers;
	state.users=mergeUserSources(employees,authPayload?.items);
	return state;
}
async function hydrateCurrentUserPermissions(){const user=JSON.parse(localStorage.getItem('famimuebles-user')||'{}');if(!user.id){userPermissions=[];return;}try{const payload=await api.get(`/api/users/${encodeURIComponent(user.id)}/permissions`,{headers:{'X-Tenant-ID':activeTenantId()},cache:'no-store',timeout:4000});userPermissions=Array.isArray(payload.items)?payload.items:[];}catch(error){userPermissions=[];}}
async function refreshSharedState(automatic=false){
	if(document.querySelector('.modal-backdrop') || sharedRefreshInFlight)return false;
	sharedRefreshInFlight=true;
	const previousState=store.state;
	const viewSnapshot=captureViewState();
	let replacedState=false;
	try{
		const route=currentRoute();
		const bootstrap=route==='talonarios';
		const inventoryVersion=inventoryViewState.version;
		const inventoryFilters=route==='inventario' ? {...inventoryViewState} : null;
		const salesVersion=salesViewState.version;
		const salesFilters=route==='ventas' ? {...salesViewState} : null;
		const productVersion=productViewState.version;
		const productFilters=route==='productos' ? {...productViewState} : null;
		const normalized=await hydrateState(bootstrap);
		if(!normalized)return false;
		const fuelRecordsChanged=automatic&&JSON.stringify(previousState?.fuelRecords||previousState?.gasolina||[])!==JSON.stringify(normalized.fuelRecords||normalized.gasolina||[]);
		if(automatic){
			for(const collection of [...remoteDomainCollections,...(bootstrap?[]:['products','stores','sales','inventory','inventoryByStore'])]){
				if(Array.isArray(previousState?.[collection]))normalized[collection]=previousState[collection];
			}
			try{
				await hydrateCatalog(normalized,bootstrap,true);
			}catch(error){
				console.warn('No se pudo actualizar el catalogo compartido; se conservaron los datos anteriores:',error.message);
			}
			await hydrateDomainCollections(normalized,false,false,false,true);
			await hydrateSecondaryDomainCollections(normalized,false,false,true);
			await hydrateUsers(normalized);
			if(document.querySelector('.modal-backdrop'))return true;
			store.state=normalized;
			replacedState=true;
		}else{
			store.state=normalized;
			replacedState=true;
			await hydrateCatalog(store.state,bootstrap);
			await hydrateDomainCollections(store.state);
			repairTalonario15301().catch(error=>console.warn('No se pudo corregir el talonario 15301-15350:',error.message));
			refreshTalonarioSalesAlerts().then(()=>{if(currentRoute()==='talonarios')render();}).catch(error=>console.warn('No se pudieron actualizar las alertas de talonarios:',error.message));
			await hydrateUsers(store.state);
		}
		normalizePayableSuppliers(store.state);
		syncCustomerBalances();
		if(!automatic){
			try {
				await parityPost('/api/shared-payment', { kind:'mora', amount:0 });
				const overdue = await api.get('/api/parity/mora', {headers:{'X-Tenant-ID':activeTenantId()}, cache:'no-store'});
				const existing = new Set(store.collection.notifications.map(item=>item.key));
				(overdue.items || []).forEach(item=>{ const key=`overdue-quota:${item.id}`; if(!existing.has(key))store.collection.notifications.push({id:`MORA-${item.id}`,key,text:`Cuota vencida de ${item.cliente || 'cliente'} por ${money(Number(item.valor_programado || 0) - Number(item.valor_pagado || 0))}.`,type:'danger',action:'credit-payment',targetId:item.credito_id,read:false,createdAt:new Date().toISOString()}); });
			} catch (error) { }
		}
		if(!store.collection.stores.some(item=>String(item.id)===String(state.storeId)))state.storeId=resolveActiveStore();
		if(inventoryFilters && currentRoute()==='inventario'){
			const currentFilters=inventoryViewState.version===inventoryVersion ? inventoryFilters : inventoryViewState;
			const storeSelect=$('[data-inventory-store]');
			const queryInput=$('[data-filter="inventory"]');
			const activeSelect=$('[data-inventory-active]');
			const statusSelect=$('[data-inventory-status]');
			const sortSelect=$('[data-inventory-sort]');
			if(storeSelect)storeSelect.value=currentFilters.store;
			if(queryInput)queryInput.value=currentFilters.query;
			if(activeSelect)activeSelect.value=currentFilters.active;
			if(statusSelect)statusSelect.value=currentFilters.status;
			if(sortSelect)sortSelect.value=currentFilters.sort;
			if($('#inventory-content'))$('#inventory-content').innerHTML=inventoryContent(store.collection,currentFilters.store,currentFilters.query,currentFilters.active,currentFilters.status,currentFilters.sort);
		} else if(currentRoute()==='ventas'){
			if(salesFilters && salesViewState.version===salesVersion)salesViewState=salesFilters;
			applySalesFilters();
		} else if(productFilters && currentRoute()==='productos'){
			if(productViewState.version===productVersion)productViewState=productFilters;
			const currentFilters=productViewState;
			for(const [selector,value] of Object.entries({'[data-filter="products"]':currentFilters.query,'[data-product-store]':currentFilters.store,'[data-product-active]':currentFilters.active})){
				const element=$(selector);if(element)element.value=value;
			}
			productPage=Math.max(1,Number(currentFilters.pageSize ? productPage : 1));
			refreshProducts();
		} else {
			if(automatic&&currentRoute()==='gasolina'&&!fuelRecordsChanged)return true;
			if(automatic&&document.activeElement?.matches('input,select,textarea'))return true;
			const viewSnapshot=captureViewState();
			render();
			restoreViewState(viewSnapshot);
		}
		return true;
	}catch(error){
		if(replacedState){
			store.state=previousState;
			render();
			restoreViewState(viewSnapshot);
		}
		console.warn('No se pudo actualizar la informacion compartida:',error.message);
		return false;
	}finally{
		sharedRefreshInFlight=false;
	}
}
async function runAutomaticSharedRefresh(force=false){
	if(!automaticSharedRefreshEnabled || document.hidden || navigator.onLine===false || document.querySelector('.modal-backdrop') || sharedRefreshInFlight)return;
	if(currentRoute()==='gasolina')return;
	if(!force&&Date.now()-lastAutomaticSharedRefreshAt<automaticSharedRefreshIntervalMs)return;
	lastAutomaticSharedRefreshAt=Date.now();
	const refreshed=await refreshSharedState(true);
	if(!refreshed){
		if(!automaticRefreshFailureNotified){
			console.warn('No se pudo completar la actualizacion automatica; se reintentara en el siguiente ciclo.');
			showToast('No se pudo completar la actualizacion. Se reintentara automaticamente.','error');
			automaticRefreshFailureNotified=true;
		}
		return;
	}
	if(automaticRefreshFailureNotified){
		showToast('La actualizacion automatica se reanudo correctamente.');
		automaticRefreshFailureNotified=false;
	}
}
function startAutomaticSharedRefresh(){
	if(isStaticDeployment() || sharedRefreshTimer)return;
	automaticSharedRefreshEnabled=true;
	lastAutomaticSharedRefreshAt=Date.now();
	sharedRefreshTimer=setInterval(runAutomaticSharedRefresh,automaticSharedRefreshIntervalMs);
	document.addEventListener('visibilitychange',()=>{
		if(!document.hidden)runAutomaticSharedRefresh(true);
	});
	window.addEventListener('online',()=>runAutomaticSharedRefresh(true));
	window.addEventListener('focus',()=>runAutomaticSharedRefresh(true));
}
function openUserModal(){
	const stores=store.collection.stores.map(item=>`<option value="${item.id}">${item.name}</option>`).join('');
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="user-form"><button type="button" class="modal-close">x</button><p class="eyebrow">ADMINISTRACION</p><h2>Nuevo usuario</h2><label class="input-label">Usuario<input class="field" name="username" minlength="3" required></label><label class="input-label">Correo<input class="field" name="email" type="email"></label><label class="input-label">Telefono<input class="field" name="phone" type="tel"></label><label class="input-label">Clave<input class="field" name="password" type="password" minlength="8" required></label><label class="input-label">Rol<select class="field" name="role"><option>VENDEDOR</option><option>CAJERO</option><option>BODEGA</option><option>SUPERVISOR</option><option>CONTADOR</option><option>GERENTE</option><option>ADMINISTRADOR</option></select></label><label class="input-label">Local<select class="field" name="storeId"><option value="">Todos</option>${stores}</select></label><p class="danger-text" data-user-error></p><button class="primary wide">Crear usuario</button></form></div>`;
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
	$('#user-form').onsubmit=async event=>{
		event.preventDefault();
		const form=event.target;
		try{
			await persistCatalogRecord('/api/users',Object.fromEntries(new FormData(form)));
			await hydrateUsers(store.state);
			await store.save({notify:false});
			$('#modal-root').innerHTML='';
			render();
			showToast('Usuario creado correctamente.');
		}catch(error){
			form.querySelector('[data-user-error]').textContent=error.message;
		}
	};
}
function userFormHtml(value){
	return String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
}
function openEditUserModal(userId,permissionsAfterCreate=false){
	const user=store.collection.users.find(item=>String(item.id)===String(userId));
	if(!user)return showToast('No se encontro el usuario.','error');
	const managed=hasManagedUserAccount(user);
	const displayName=user.displayName||user.name||user.nombre||user.username||'Usuario';
	const initialUsername=user.username||String(displayName).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'.').replace(/^\.|\.$/g,'');
	const stores=store.collection.stores.map(item=>`<option value="${userFormHtml(item.id)}" ${String(item.id)===String(user.storeId||user.store_id||user.local_asignado)?'selected':''}>${userFormHtml(item.name||item.id)}</option>`).join('');
	const selectedRole=String(user.role||user.rol||'VENDEDOR').toUpperCase();
	const roleOptions=['VENDEDOR','CAJERO','BODEGA','SUPERVISOR','CONTADOR','GERENTE','ADMINISTRADOR'].map(role=>`<option value="${role}" ${role===selectedRole?'selected':''}>${role}</option>`).join('');
	const accountNote=!managed?`<p class="muted">${permissionsAfterCreate?'Crea el acceso para continuar y asignar sus permisos.':'Este usuario aun no tiene cuenta de acceso. Al guardar se creara su acceso y podras asignarle el local.'}</p>`:'';
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="edit-user-form"><button type="button" class="modal-close">x</button><p class="eyebrow">ADMINISTRACION</p><h2>${managed?'Editar usuario':`Dar acceso a ${userFormHtml(displayName)}`}</h2>${accountNote}<label class="input-label">Usuario<input class="field" name="username" minlength="3" value="${userFormHtml(initialUsername)}" required></label><label class="input-label">Correo<input class="field" name="email" type="email" value="${userFormHtml(user.email||user.correo||'')}"></label><label class="input-label">Telefono<input class="field" name="phone" type="tel" value="${userFormHtml(user.phone||user.telefono||'')}"></label><label class="input-label">${managed?'Nueva clave':'Clave de acceso'}<input class="field" name="password" type="password" minlength="8" ${managed?'placeholder="Dejar vacia para conservarla"':'required'}></label><label class="input-label">Rol<select class="field" name="role">${roleOptions}</select></label><label class="input-label">Local<select class="field" name="storeId"><option value="">Todos</option>${stores}</select></label><label class="input-label">Estado<select class="field" name="active"><option value="true" ${isUserActive(user)?'selected':''}>Activo</option><option value="false" ${!isUserActive(user)?'selected':''}>Inactivo</option></select></label><p class="danger-text" data-user-error></p><button class="primary wide">${managed?'Guardar cambios':'Crear acceso'}</button></form></div>`;
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
	$('#edit-user-form').onsubmit=async event=>{
		event.preventDefault();
		const form=event.target;
		const values=Object.fromEntries(new FormData(form));
		values.active=values.active==='true';
		values.displayName=displayName;
		values.telegramId=String(user.telegramId||user.telegram_id||user.id_telegram||user.idTelegram||(!managed?user.id:'')||'');
		if(managed)values.id=user.authAccountId||user.id;
		if(managed&&!values.password)delete values.password;
		try{
			const result=await persistCatalogRecord('/api/users',values,managed?'PUT':'POST');
			await hydrateUsers(store.state);
			await store.save({notify:false});
			$('#modal-root').innerHTML='';
			render();
			showToast(managed?'Usuario actualizado correctamente.':'Acceso creado y local asignado correctamente.');
			if(!managed&&permissionsAfterCreate&&result?.id)await openUserPermissionsModal(result.id);
		}catch(error){
			form.querySelector('[data-user-error]').textContent=error.message;
		}
	};
}
function authScreen(configured, telegramBotUsername='', connectionError=''){ const hostname=String(location.hostname||'').replace(/^\[|\]$/g,''); const showTelegramLogin=Boolean(telegramBotUsername)&&!['localhost','127.0.0.1','::1'].includes(hostname)&&!hostname.endsWith('.github.io'); const telegramMarkup=showTelegramLogin?'<div class="telegram-login-wrap"><p class="muted">Acceso seguro con Telegram</p><div id="telegram-login"></div><p class="muted">Tu Telegram debe estar vinculado a un usuario ERP activo.</p></div>':''; const retryMarkup=connectionError?'<button class="outline wide" id="retry-server" type="button">Reintentar conexion</button>':''; document.body.innerHTML=`<main class="auth-screen"><section class="auth-card"><p class="eyebrow">FAMIMUEBLES ERP</p><h1>${configured?'Iniciar sesion':'Configurar administrador'}</h1><p class="muted">${configured?'Accede a tu empresa para continuar.':'Crea el primer usuario administrador de esta instalacion.'}</p>${telegramMarkup}<form id="auth-form"><label class="input-label">Usuario<input class="field" name="username" minlength="3" required autocomplete="username"></label><label class="input-label">Clave<input class="field" name="password" type="password" minlength="8" required autocomplete="current-password"></label><button class="primary wide">${configured?'Entrar':'Crear administrador'}</button><p id="auth-error" class="danger-text" role="alert"></p>${retryMarkup}</form></section></main>`; if(connectionError){document.querySelector('#auth-error').textContent=connectionError;$('#retry-server').onclick=()=>location.reload();} if(showTelegramLogin){window.onTelegramAuth=async user=>{try{const payload=await api.post('/api/auth/telegram',user);localStorage.setItem('famimuebles-auth-token',payload.token);localStorage.setItem('famimuebles-user',JSON.stringify(payload.user));location.reload();}catch(error){const message=document.querySelector('#auth-error');if(message)message.textContent=error.message;}};const script=document.createElement('script');script.src='https://telegram.org/js/telegram-widget.js?22';script.async=true;script.dataset.telegramLogin=telegramBotUsername;script.dataset.size='large';script.dataset.userpic='false';script.dataset.requestAccess='write';script.dataset.onauth='onTelegramAuth(user)';document.querySelector('#telegram-login').appendChild(script);}$('#auth-form').onsubmit=async event=>{event.preventDefault();const values=Object.fromEntries(new FormData(event.target));const endpoint=configured?'/api/auth/login':'/api/auth/setup';try{const payload=await api.post(endpoint,values);if(payload.token)localStorage.setItem('famimuebles-auth-token',payload.token);localStorage.setItem('famimuebles-user',JSON.stringify(payload.user||{username:values.username,role:'ADMINISTRADOR'}));location.reload();}catch(error){document.querySelector('#auth-error').textContent=error.message;}}; }
function openNotifications(){ const pending=store.collection.notifications.filter(item=>!item.read); $('#modal-root').innerHTML='<div class="modal-backdrop"><section class="modal notification-modal"><button type="button" class="modal-close">×</button><p class="eyebrow">CENTRO DE AVISOS</p><h2>Notificaciones</h2><div class="notification-list">'+renderNotifications(pending)+'</div><button class="outline wide" data-action="mark-notifications-read" '+(!pending.length?'disabled':'')+'>Marcar como leidas</button></section></div>'; $('.modal-close').onclick=()=>$('#modal-root').innerHTML=''; }
function creditPaymentModal(creditId) {
	const credit = store.collection.credits.find(item => String(item.id) === String(creditId));
	if (!credit) return;
	if (!/^\d+$/.test(String(credit.id))) {
		showToast('Este crédito histórico no tiene un identificador financiero válido en PostgreSQL y no puede recibir abonos.', 'error');
		return;
	}
	const normalizedCredit = normalizeCredit(
		credit,
		store.collection.sales || [],
		store.collection.payments || [],
		store.collection.credits || [],
	);
	const balance = normalizedCredit.pending ?? creditPendingBalance(credit);
	if (balance <= 0) {
		showToast('Este crédito no tiene saldo pendiente para abonar.', 'error');
		return;
	}
	$('#modal-root').innerHTML = `<div class="modal-backdrop"><form class="modal" id="credit-payment-form"><button type="button" class="modal-close">×</button><p class="eyebrow">CARTERA</p><h2>Registrar abono</h2><p>Cliente: <strong>${credit.customer || credit.cliente || 'Sin nombre'}</strong></p><p>Abonos registrados: <strong>${money(normalizedCredit.paid)}</strong></p><p>Saldo pendiente: <strong>${money(balance)}</strong></p><label class="input-label">Monto<input class="field" name="amount" type="number" min="1" max="${balance}" step="1" required></label><label class="input-label">Numero de recibo<input class="field" name="receiptNumber" required placeholder="Recibo del abono"></label><label class="input-label">Metodo<select class="field" name="method"><option>Efectivo</option><option>Transferencia</option><option>Consignacion</option><option>Tarjeta</option></select></label><button class="primary wide">Guardar abono</button></form></div>`;
	$('.modal-close').onclick = () => $('#modal-root').innerHTML = '';
	$('#credit-payment-form').onsubmit = async event => {
		event.preventDefault();
		const form = event.currentTarget;
		const submitButton = form.querySelector('button[type="submit"], button:not([type])');
		if (submitButton) submitButton.disabled = true;
		try {
			const values = Object.fromEntries(new FormData(form));
			const amount = Number(values.amount);
			if (!Number.isInteger(amount) || amount <= 0 || amount > balance) {
				throw new Error('El abono debe ser un monto entero mayor que cero y no puede superar el saldo pendiente.');
			}
			if (!String(values.receiptNumber || '').trim()) throw new Error('Ingresa el número de recibo del abono.');
			if (!window.confirm(`Se registrará un abono por ${money(amount)} y se modificará la cartera actual. ¿Deseas continuar?`)) {
				if (submitButton) submitButton.disabled = false;
				return;
			}
			await persistCatalogRecord('/api/shared-payment', {
				kind: 'credit',
				id: String(credit.id),
				amount,
				receiptNumber: String(values.receiptNumber).trim(),
				method: values.method,
			});
			$('#modal-root').innerHTML = '';
			showToast('Abono registrado correctamente en PostgreSQL.');
			try {
				const normalized = await hydrateState();
				if (!normalized) throw new Error('No se recibieron datos actualizados.');
				store.state = normalized;
				await hydrateCatalog(store.state);
				render();
			} catch (error) {
				showToast(`El abono se guardó, pero no se pudo actualizar la cartera: ${error.message}`, 'error');
			}
		} catch (error) {
			if (submitButton) submitButton.disabled = false;
			showToast(error.message, 'error');
		}
	};
}
function apartadoPaymentModal(apartadoId){const apartado=store.collection.apartados.find(item=>String(item.id)===String(apartadoId));if(!apartado)return;const balance=Math.max(0,Number(apartado.saldoPendiente ?? apartado.saldo_pendiente ?? apartado.total ?? 0));$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="apartado-payment-form"><button type="button" class="modal-close">×</button><p class="eyebrow">APARTADOS</p><h2>Registrar abono</h2><p>Cliente: <strong>${apartado.customer||apartado.cliente||apartado.clienteNombre||'Sin nombre'}</strong></p><p>Saldo pendiente: <strong>${money(balance)}</strong></p><label class="input-label">Monto<input class="field" name="amount" type="number" min="1" max="${balance}" required></label><label class="input-label">Numero de recibo<input class="field" name="receiptNumber" required placeholder="Recibo del abono"></label><label class="input-label">Metodo<select class="field" name="method"><option>Efectivo</option><option>Transferencia</option><option>Consignacion</option><option>Tarjeta</option></select></label><button class="primary wide">Guardar abono</button></form></div>`;$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';$('#apartado-payment-form').onsubmit=async event=>{event.preventDefault();try{const values=Object.fromEntries(new FormData(event.target));const amount=Number(values.amount);if(!Number.isFinite(amount)||amount<=0){throw new Error('El abono debe ser mayor que cero.');}if(!window.confirm(`Se registrará un abono por ${money(amount)} y cambiará el saldo actual del apartado. ¿Deseas continuar?`))return;await persistCatalogRecord('/api/shared-payment',{kind:'apartado',id:apartadoId,amount,receiptNumber:values.receiptNumber,method:values.method});const normalized=await hydrateState();if(normalized){store.state=normalized;await hydrateCatalog(store.state);}$('#modal-root').innerHTML='';render();showToast('Abono registrado correctamente.');}catch(error){showToast(error.message,'error');}};}
function renderApp(){ const route=currentRoute(); $('#section-title').textContent=navItems.find(item=>item.id===route)?.label||'Dashboard'; $('#app-content').innerHTML=appHydrating ? '<section class="panel app-loading"><strong>Cargando información…</strong><span>Preparando los datos actualizados.</span></section>' : views[route](); if(appHydrating)return; scheduleInitialDomainHydration(); if(route==='facturacion'){syncBillingSummary();syncInvoiceField();} const pendingNotifications=store.collection.notifications.filter(item=>!item.read).length; const notificationCount=$('#notification-count'); if(notificationCount){notificationCount.textContent=pendingNotifications; notificationCount.hidden=pendingNotifications===0;} if(route==='productos'){const filters=$('.product-filters');if(filters&&!filters.querySelector('[data-action="clear-product-filters"]')){const button=document.createElement('button');button.className='outline';button.type='button';button.dataset.action='clear-product-filters';button.textContent='Limpiar filtros';filters.append(button);}} applyShellMode(); renderNav(); $('#sidebar').classList.remove('open'); }
function openCustomerModal(customerId=''){ const customer=customerId && store.collection.customers.find(item=>item.id===customerId); modal(customer ? 'Editar cliente' : 'Nuevo cliente', [{name:'name',label:'Nombre completo',value:customer?.name||''},{name:'document',label:'Documento',value:customer?.document||'',required:false},{name:'phone',label:'Telefono',value:customer?.phone||''},{name:'email',label:'Correo',value:customer?.email||'',required:false},{name:'status',label:'Estado',value:customer?.status||'Activo'}],async values=>{ const payload={id:customer?.id||generateId('CLI',store.collection.customers),...values,purchases:Number(customer?.purchases ?? 0),credits:Number(customer?.credits ?? 0),balance:Number(customer?.balance ?? 0),status:String(values.status || customer?.status || 'Activo'),updatedAt:new Date().toISOString()}; await persistDomainRecord('customers',payload); const index=store.collection.customers.findIndex(item=>item.id===payload.id);if(index===-1)store.collection.customers.push(payload);else store.collection.customers[index]=payload; $('#modal-root').innerHTML=''; render(); showToast(customer ? 'Cliente actualizado correctamente.' : 'Cliente guardado correctamente.');}); }
async function openFuelModal(){
	await hydrateUsers(store.state);
	const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
	const stores=store.collection.stores||[];
	const selectedStoreId=stores.some(item=>String(item.id)===String(state.storeId))?String(state.storeId):String(stores[0]?.id||'');
	const storeOptions=stores.map(item=>`<option value="${escapeHtml(item.id)}" ${String(item.id)===selectedStoreId?'selected':''}>${escapeHtml(item.name||item.id)}</option>`).join('');
	const users=(store.collection.users||[])
		.filter(user=>isUserActive(user))
		.map(user=>({name:String(user.displayName||user.display_name||user.name||user.nombre||user.empleado||user.username||user.usuario||'').trim()}))
		.filter(user=>user.name)
		.filter((user,index,all)=>all.findIndex(candidate=>candidate.name.toLocaleLowerCase()===user.name.toLocaleLowerCase())===index)
		.sort((left,right)=>left.name.localeCompare(right.name,'es'));
	const userOptions=users.map(user=>`<option value="${escapeHtml(user.name)}">${escapeHtml(user.name)}</option>`).join('');
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="fuel-entry-form"><button type="button" class="modal-close">×</button><p class="eyebrow">OPERACION</p><h2>Registrar gasolina</h2><label class="input-label">Fecha<input class="field" name="date" type="date" value="${localDateValue()}" required></label><label class="input-label">Local<select class="field" name="storeId" required><option value="">Selecciona un local</option>${storeOptions}</select></label><label class="input-label">Vehiculo<input class="field" name="vehicle" required></label><label class="input-label">Conductor<select class="field" name="driver" required ${users.length?'':'disabled'}><option value="">${users.length?'Selecciona un usuario':'No hay usuarios activos configurados'}</option>${userOptions}</select></label><label class="input-label">Galones<input class="field" name="quantity" type="number" min="0" step="any" required></label><label class="input-label">Valor<input class="field" name="amount" type="number" min="1" step="1" required></label><label class="input-label">Kilometraje actual<input class="field" name="mileage" type="number" min="0" step="1" required></label><label class="input-label">Estacion de servicio<input class="field" name="station" required></label><label class="input-label">Numero de factura<input class="field" name="invoiceNumber" placeholder="Opcional"></label><label class="setting"><span>Crear cuenta por pagar<small>La cuenta quedara pendiente en el modulo de cuentas por pagar.</small></span><input name="createAccountPayable" type="checkbox" checked></label><button class="primary wide" ${users.length?'':'disabled'}>Guardar gasolina</button></form></div>`;
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
	const form=$('#fuel-entry-form');
	form.onsubmit=async event=>{
		event.preventDefault();
		const button=form.querySelector('button.primary');
		button.disabled=true;
		try{
			const values=Object.fromEntries(new FormData(form));
			const response=await persistCatalogRecord('/api/parity/gasolina',{
				date:values.date,
				storeId:values.storeId,
				vehicle:values.vehicle,
				driver:values.driver,
				quantity:Number(values.quantity),
				amount:Number(values.amount),
				mileage:Number(values.mileage),
				station:values.station,
				invoiceNumber:values.invoiceNumber,
				createAccountPayable:form.elements.namedItem('createAccountPayable').checked
			});
			if(!response?.item)throw new Error('El servidor no devolvio el registro de gasolina guardado.');
			const fuelRecords=store.collection.fuelRecords||[];
			store.collection.fuelRecords=[response.item,...fuelRecords.filter(item=>String(item.id)!==String(response.item.id))];
			store.collection.gasolina=store.collection.fuelRecords;
			if(response.account){
				const accounts=store.collection.accountsPayable||[];
				store.collection.accountsPayable=[response.account,...accounts.filter(item=>String(item.id)!==String(response.account.id))];
			}
			$('#modal-root').innerHTML='';
			render();
			showToast(response.account?'Gasolina registrada y cuenta por pagar creada.':'Gasolina registrada sin cuenta por pagar.');
		}catch(error){
			showToast(error.message,'error');
			button.disabled=false;
		}
	};
}
function openModal(type, recordId=''){
	if(type==='fuel'){openFuelModal().catch(error=>showToast(error.message,'error'));return;}
	const existingCustomer=type==='customer' ? (store.collection.customers||[]).find(item=>String(item.id)===String(recordId)) : null;
	const configs={
		customer:{title:existingCustomer?'Editar cliente':'Nuevo cliente',fields:[['name','Nombre completo','text',existingCustomer?.name||'',true],['document','Documento','text',existingCustomer?.document||'',false],['phone','Telefono','text',existingCustomer?.phone||'',false],['email','Correo','email',existingCustomer?.email||'',false]],collection:'customers',create:(values,draft,existing)=>existing?{...existing,...values,name:String(values.name||'').trim(),document:String(values.document||'').trim(),phone:String(values.phone||'').trim(),email:String(values.email||'').trim(),status:existing.status||'Activo'}:{id:generateId('CLI',store.collection.customers),...values,name:String(values.name||'').trim(),document:String(values.document||'').trim(),phone:String(values.phone||'').trim(),email:String(values.email||'').trim(),purchases:0,credits:0,balance:0,status:'Activo'}},
		product:{title:'Nuevo producto',fields:[['name','Nombre'],['code','Codigo'],['reference','Referencia'],['category','Categoria'],['price','Precio','number'],['minimum','Stock minimo','number']],collection:'products',create:(values,draft)=>{const product=createProduct(draft,{...values,price:Number(values.price)||0,minimum:Number(values.minimum)||0,minimumPrice:Number(values.price)||0,storeId:state.storeId});ensureInventoryEntry(draft,product.id,state.storeId);return product;}},
		credit:{title:'Nuevo credito',fields:[['total','Valor total','number'],['initial','Cuota inicial','number'],['installmentsCount','Numero de cuotas','number']],collection:'credits',create:values=>({id:generateId('CR',store.collection.credits),customerId:state.customerId,total:Number(values.total)||0,originalAmount:Number(values.total)||0,initial:Number(values.initial)||0,downPayment:Number(values.initial)||0,paid:0,financedAmount:Math.max(0,(Number(values.total)||0)-(Number(values.initial)||0)),installmentsCount:Number(values.installmentsCount)||1,installmentAmount:0,next:'Pendiente',date:'Ahora',status:'Al dia'})},
		expense:{title:'Nuevo gasto',fields:[['description','Descripcion'],['amount','Valor','number']],collection:'expenses',create:values=>({id:generateId('GAS',store.collection.expenses),date:new Date().toISOString().slice(0,10),storeId:state.storeId,category:'Otros',description:values.description,amount:Number(values.amount)||0,paymentMethod:'Efectivo',createdBy:'USR-00001'})},
		user:{title:'Nuevo usuario',fields:[['name','Nombre'],['email','Correo'],['role','Rol']],collection:'users',create:values=>({id:generateId('USR',store.collection.users),...values,status:'Activo'})},
	};
	const config=configs[type];
	if(!config)return;
	let pendingRecord=null;
	let pendingFingerprint='';
	modal(config.title,config.fields.map(field=>({name:field[0],label:field[1],type:field[2],value:field[3],required:field[4]})),async values=>{
		if(config.collection==='customers'&&!String(values.name||'').trim())throw new Error('El nombre del cliente es obligatorio.');
		const fingerprint=JSON.stringify(values);
		if(!pendingRecord||pendingFingerprint!==fingerprint){
			const draftState=structuredClone(store.collection);
			pendingRecord={record:config.create(values,draftState,existingCustomer),draftState,requestId:`customer-${globalThis.crypto?.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random()}`}`};
			pendingFingerprint=fingerprint;
		}
		if(!isStaticDeployment()){
			const result=config.collection==='products'
				?await persistCatalogRecord('/api/catalog/product',{...pendingRecord.record,id:pendingRecord.record.id,salePrice:pendingRecord.record.salePrice||pendingRecord.record.price,taxRate:pendingRecord.record.iva||0},'POST',pendingRecord.requestId)
				:await persistDomainRecord(config.collection,pendingRecord.record);
			if(result?.ok!==true)throw new Error('El servidor no confirmo el guardado del registro.');
		}
		if(config.collection==='products'){
			store.state=pendingRecord.draftState;
		}else{
			if(isStaticDeployment())store.state=pendingRecord.draftState;
			const index=store.collection[config.collection].findIndex(item=>String(item.id)===String(pendingRecord.record.id));
			if(index===-1)store.add(config.collection,pendingRecord.record,{persist:false});
			else store.collection[config.collection][index]=pendingRecord.record;
		}
		if(isStaticDeployment())await store.save({notify:false});
		pendingRecord=null;
		pendingFingerprint='';
		$('#modal-root').innerHTML='';
		render();
		showToast('Registro guardado correctamente.');
	});
}
function openStoreModal(storeId=''){ const storeItem=storeId && store.collection.stores.find(item=>item.id===storeId); modal(storeItem ? 'Editar local' : 'Nuevo local', [{name:'name',label:'Nombre',value:storeItem?.name||''},{name:'code',label:'Codigo',value:storeItem?.code||''},{name:'address',label:'Direccion',value:storeItem?.address||'',required:false},{name:'phone',label:'Telefono',value:storeItem?.phone||'',required:false},{name:'status',label:'Estado',value:storeItem?.status||'Activo'}],async values=>{ const payload={id:storeItem?.id||generateId('LOC',store.collection.stores),name:values.name,code:values.code,address:values.address||'',phone:values.phone||'',status:values.status||'Activo'}; await persistCatalogRecord('/api/catalog/store',payload,storeItem?'PUT':'POST'); const normalized=await hydrateState(); if(normalized){store.state=normalized;await hydrateCatalog(store.state);} $('#modal-root').innerHTML=''; render(); showToast(storeItem ? 'Local actualizado correctamente.' : 'Local guardado correctamente.'); }); }
function showStoreDetail(storeId){ const storeItem=store.collection.stores.find(item=>item.id===storeId); if(!storeItem) return; const inventoryCount=(store.collection.inventoryByStore||[]).filter(item=>String(item.storeId)===String(storeId)).length; const inventoryUnits=(store.collection.inventoryByStore||[]).filter(item=>String(item.storeId)===String(storeId)).reduce((sum,item)=>sum+Number(item.quantity||0),0); $('#modal-root').innerHTML=`<div class="modal-backdrop"><div class="modal"><button type="button" class="modal-close">×</button><p class="eyebrow">LOCAL</p><h2>${storeItem.name || storeItem.code || 'Detalle del local'}</h2><div class="detail-grid"><div><span class="muted">Codigo</span><strong>${storeItem.code || '-'}</strong></div><div><span class="muted">Estado</span><strong>${storeItem.status || 'Activo'}</strong></div><div><span class="muted">Direccion</span><strong>${storeItem.address || 'Sin direccion'}</strong></div><div><span class="muted">Telefono</span><strong>${storeItem.phone || 'Sin telefono'}</strong></div><div><span class="muted">Productos</span><strong>${inventoryCount}</strong></div><div><span class="muted">Unidades</span><strong>${inventoryUnits}</strong></div></div><div class="store-actions" style="margin-top:18px;display:flex;gap:8px;flex-wrap:wrap;"><button class="outline" type="button" data-action="edit-store" data-store-id="${storeItem.id}">Editar local</button><button class="outline" type="button" data-action="local-inventory" data-store-id="${storeItem.id}">Inventario</button><button class="outline" type="button" data-action="local-transfer" data-store-id="${storeItem.id}">Trasladar</button></div></div></div>`; $('.modal-close').onclick=()=>$('#modal-root').innerHTML=''; }
function saleDetail(saleId){ const sale = (store.collection.sales || []).find(item => String(item.id) === String(saleId)) || (store.collection.ventas || []).find(item => String(item.id) === String(saleId)); if(!sale) return; const customerName = sale.customer || sale.cliente || sale.cliente_nombre || 'Cliente'; const saleStore = (store.collection.stores || []).find(item => String(item.id) === String(sale.storeId || sale.local_id || sale.local)) || {name: sale.storeName || sale.local || 'Sin local'}; const rows = (sale.items && sale.items.length) ? sale.items : ((store.collection.movimiento_productos || []).filter(item => String(item.movimiento_id) === String(sale.movimiento_id ?? sale.id)).map(item => ({ productId:String(item.codigo || item.descripcion || ''), quantity:Number(item.cantidad || 0), price:Number(item.precio_unitario || 0), subtotal:Number(item.precio_total || 0), name:String(item.descripcion || item.producto || item.codigo || 'Producto') }))); const total = Number(sale.total || rows.reduce((sum,item)=>sum + Number(item.subtotal || (Number(item.quantity||0) * Number(item.price||0))), 0)); $('#modal-root').innerHTML=`<div class="modal-backdrop"><section class="modal"><button type="button" class="modal-close">×</button><p class="eyebrow">DETALLE DE VENTA</p><h2>${sale.id}</h2><div class="detail-grid"><div><span>Cliente</span><strong>${customerName}</strong></div><div><span>Local</span><strong>${saleStore.name}</strong></div><div><span>Fecha</span><strong>${sale.date || sale.fecha || '-'}</strong></div><div><span>Vendedor</span><strong>${sale.vendedor || sale.user || sale.empleado || 'No informado'}</strong></div><div><span>Metodo de pago</span><strong>${sale.paymentMethod || sale.metodo_pago || 'Sin dato'}</strong></div><div><span>Total</span><strong>${money(total)}</strong></div></div><h3>Productos</h3>${table(['Producto','Cantidad','Valor unitario','Subtotal'], rows.map(item => `<tr><td>${item.name || item.productId || 'Producto'}</td><td>${item.quantity || 0}</td><td>${money(Number(item.price || 0))}</td><td>${money(Number(item.subtotal || ((Number(item.quantity||0) * Number(item.price||0)) || 0)))}</td></tr>`))}<p class="muted">Estado: ${sale.status || 'Completada'}</p></section></div>`; $('.modal-close').onclick=()=>$('#modal-root').innerHTML=''; }
function resolveSellerName(sale){ const value=sale.seller || sale.vendedor || sale.empleado || sale.usuario || sale.usuario_nombre || sale.userName || sale.user || sale.createdBy || sale.created_by || sale.userId || sale.usuario_id || ''; const user=(store.collection.users||[]).find(item=>String(item.id)===String(value)||String(item.username)===String(value)); return canonicalSellerName(user?.name || user?.username || value); }
function decorateSaleSeller(saleId){ const sale=(store.collection.sales||[]).find(item=>String(item.id)===String(saleId)) || (store.collection.ventas||[]).find(item=>String(item.id)===String(saleId)); const field=[...document.querySelectorAll('#modal-root .detail-grid > div')].find(item=>item.querySelector('span')?.textContent.trim()==='Vendedor'); if(sale&&field)field.querySelector('strong').textContent=resolveSellerName(sale); }
function openSellerRanking(){
	const currentMonth=new Date().toISOString().slice(0,7);
	const renderRanking=month=>{
		const ranking=new Map();
		normalizeSales(store.collection.sales||store.collection.ventas||[]).filter(sale=>salesMonthKey(sale.date)===month).forEach(sale=>{
			const name=resolveSellerName(sale);
			const entry=ranking.get(name)||{name,count:0,total:0};
			entry.count+=1;
			entry.total+=Number(sale.total||0);
			ranking.set(name,entry);
		});
		const rows=[...ranking.values()].sort((left,right)=>right.total-left.total||right.count-left.count);
		const best=rows[0];
		const monthLabel=new Date(`${month}-01T00:00:00`).toLocaleDateString('es-CO',{month:'long',year:'numeric'});
		const container=$('#seller-ranking-results');
		if(!container)return;
		container.innerHTML=`${best?`<div class="seller-ranking-highlight"><span>MEJOR VENDEDOR</span><strong>${best.name}</strong><b>${money(best.total)}</b></div>`:'<p class="muted">No hay ventas registradas este mes.</p>'}${rows.length?table(['Posicion','Vendedor','Ventas','Total vendido'],rows.map((item,index)=>`<tr><td><strong>${index+1}</strong></td><td>${item.name}</td><td>${item.count}</td><td><strong>${money(item.total)}</strong></td></tr>`)):''}`;
		const label=$('#seller-ranking-month-label');
		if(label)label.textContent=`Ventas registradas en ${monthLabel}.`;
	};
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><section class="modal seller-ranking-modal"><button type="button" class="modal-close">×</button><p class="eyebrow">ANALITICA COMERCIAL</p><h2>Ranking mensual de vendedores</h2><label class="input-label">Mes del ranking<input class="field" type="month" id="seller-ranking-month" value="${currentMonth}"></label><p class="muted" id="seller-ranking-month-label"></p><div id="seller-ranking-results"></div></section></div>`;
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
	$('#seller-ranking-month').onchange=event=>renderRanking(event.target.value||currentMonth);
	renderRanking(currentMonth);
}
window.addEventListener('open-seller-ranking',openSellerRanking);
function attachSaleItemForm(saleId){
	if(!canPerform('Ventas','edit'))return;
	const sale=(store.collection.sales||[]).find(item=>String(item.id)===String(saleId)) || (store.collection.ventas||[]).find(item=>String(item.id)===String(saleId));
	if(!sale)return;
	const storeId=sale.storeId || sale.local_id || sale.local;
	const options=(store.collection.products||[]).map(product=>{const stock=(store.collection.inventoryByStore||[]).find(item=>String(item.productId)===String(product.id)&&String(item.storeId)===String(storeId))?.quantity ?? 0;return `<option value="${product.id}" ${stock<=0?'disabled':''}>${product.name} · ${product.code||product.id} · Stock: ${stock}</option>`;}).join('');
	const form=document.createElement('form');
	form.id='add-sale-item-form';
	form.className='sale-item-form';
	form.innerHTML=`<details><summary>Agregar producto faltante</summary><div class="sale-item-fields"><label class="input-label">Producto<select class="field" name="productId" required>${options}</select></label><label class="input-label">Cantidad<input class="field" name="quantity" type="number" min="1" step="1" value="1" required></label><label class="input-label">Valor unitario<input class="field" name="unitPrice" type="number" min="0" step="1" required></label><button class="primary wide">Agregar y descontar inventario</button></div></details>`;
	$('#modal-root .modal')?.append(form);
	form.addEventListener('submit',async event=>{event.preventDefault();const values=Object.fromEntries(new FormData(form));const button=form.querySelector('button');button.disabled=true;try{await persistCatalogRecord('/api/catalog/sale-item',{saleId,productId:values.productId,quantity:Number(values.quantity),unitPrice:Number(values.unitPrice),tenantId:activeTenantId()});const normalized=await hydrateState();if(normalized){store.state=normalized;await hydrateCatalog(store.state);}$('#modal-root').innerHTML='';saleDetail(saleId);attachSaleItemForm(saleId);showToast('Producto agregado y descontado del inventario.');}catch(error){showToast(error.message,'error');button.disabled=false;}});
}
function localDateValue(){const date=new Date();date.setMinutes(date.getMinutes()-date.getTimezoneOffset());return date.toISOString().slice(0,10);}
function editableDateValue(value){
	const text=String(value||'').trim();
	const iso=text.match(/^(\d{4})-(\d{2})-(\d{2})/);
	if(iso)return `${iso[1]}-${iso[2]}-${iso[3]}`;
	const local=text.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
	if(local)return `${local[3]}-${local[2].padStart(2,'0')}-${local[1].padStart(2,'0')}`;
	return localDateValue();
}
function openSaleEditModal(saleId){
	const sale=(store.collection.sales||[]).find(item=>String(item.id)===String(saleId)) || (store.collection.ventas||[]).find(item=>String(item.id)===String(saleId));
	if(!sale)return;
	const saleCustomerName=String(sale.customer||sale.cliente||sale.cliente_nombre||sale.customer_name||sale.nombre_cliente||sale.customerId||sale.customer_id||sale.cliente_id||'').trim();
	const matchingCustomer=findMatchingSaleCustomer(sale,store.collection.customers);
	const currentCustomerValue=String(matchingCustomer?.id??saleCustomerName);
	const escapeOption=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
	const customerOptions=store.collection.customers.map(item=>`<option value="${escapeOption(item.id)}" ${String(item.id)===currentCustomerValue?'selected':''}>${escapeOption(item.name)}</option>`).join('');
	const currentCustomerOption=matchingCustomer?'':`<option value="${escapeOption(currentCustomerValue)}" selected>${escapeOption(saleCustomerName||'Cliente sin nombre')}</option>`;
	const currentPayment=String(sale.paymentMethod??sale.metodo_pago??sale.forma_pago??sale.payment??'').trim();
	const paymentMethods=['Efectivo','Transferencia','Tarjeta','Sistecrédito','Crédito interno FAMIMUEBLES','Apartado'];
	if(currentPayment && !paymentMethods.some(method=>method.toLowerCase()===currentPayment.toLowerCase()))paymentMethods.push(currentPayment);
	const paymentOptions=paymentMethods.map(method=>`<option value="${method}" ${method.toLowerCase()===currentPayment.toLowerCase()?'selected':''}>${method}</option>`).join('');
	const saleDate=editableDateValue(sale.date||sale.fecha||sale.fecha_venta||sale.created_at||sale.createdAt);
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="sale-edit-modal"><button type="button" class="modal-close">×</button><p class="eyebrow">ADMINISTRACION</p><h2>Editar venta ${sale.id}</h2><label class="input-label">Fecha de venta<input class="field" type="date" name="date" value="${saleDate}" required></label><label class="input-label">Cliente<select class="field" name="customerId">${currentCustomerOption}${customerOptions}</select></label><label class="input-label">Metodo de pago<select class="field" name="paymentMethod">${paymentOptions}</select></label><button class="primary wide">Guardar cambios</button></form></div>`;
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
	$('#sale-edit-modal').onsubmit=async event=>{event.preventDefault();try{const values=Object.fromEntries(new FormData(event.target));await persistCatalogRecord('/api/catalog/sale',{...sale,...values,paymentMethod:values.paymentMethod||currentPayment},'PUT');Object.assign(sale,values,{paymentMethod:values.paymentMethod||currentPayment});await hydrateCatalog(store.state);$('#modal-root').innerHTML='';render();showToast('Venta actualizada correctamente.');}catch(error){showToast(error.message,'error');}};
}
async function deleteSale(saleId){if(!window.confirm('¿Anular esta venta? El inventario sera revertido y quedara registro de auditoria.'))return;try{await persistCatalogRecord(`/api/catalog/sale/${encodeURIComponent(saleId)}`,{},'DELETE');const normalized=await hydrateState();if(normalized){store.state=normalized;await hydrateCatalog(store.state);}$('#modal-root').innerHTML='';render();showToast('Venta anulada e inventario revertido.');}catch(error){showToast(error.message,'error');}}
async function deleteLocalTransfer(transferId){if(!window.confirm('¿Eliminar este traslado?'))return;const transfer=store.collection.transfers.find(item=>String(item.id)===String(transferId));if(!transfer)return;const previousState=structuredClone(store.state);try{runTransaction(store.collection,()=>{if(transfer.status==='EN_TRANSITO')transfer.items.forEach(item=>increaseStock(store.collection,item.productId,transfer.originStoreId,item.quantity,transfer.id,'ANULACION_TRASLADO'));if(transfer.status==='RECIBIDO'){transfer.items.forEach(item=>{decreaseStock(store.collection,item.productId,transfer.destinationStoreId,item.quantity,transfer.id,'ANULACION_TRASLADO');increaseStock(store.collection,item.productId,transfer.originStoreId,item.quantity,transfer.id,'ANULACION_TRASLADO');});}store.collection.transfers=store.collection.transfers.filter(item=>item.id!==transfer.id);store.collection.auditLog.push({id:generateId('AUD',store.collection.auditLog),date:new Date().toISOString(),userId:'USR-00001',action:'Eliminar traslado',transferId:transfer.id});});await store.save({notify:false});render();showToast('Traslado eliminado e inventario revertido.');}catch(error){store.state=previousState;render();showToast(error.message,'error');}}
async function deleteLocalPurchase(purchaseId){
	if(!window.confirm('¿Eliminar esta compra?'))return;
	const domainPurchase=(store.collection.purchases||[]).find(item=>String(item.id)===String(purchaseId));
	const entry=(store.collection.entries||[]).find(item=>String(item.id)===String(purchaseId));
	const purchase=domainPurchase||entry;
	if(!purchase)return;
	try{
		const linkedEntry=domainPurchase&&(store.collection.entries||[]).find(candidate=>{
			if([candidate.purchaseId,candidate.purchase_id,candidate.compra_id,candidate.referencia].some(id=>String(id||'')===String(domainPurchase.id)))return true;
			const invoice=String(domainPurchase.supplierInvoice||domainPurchase.invoiceNumber||domainPurchase.factura||'').trim().toUpperCase();
			const candidateInvoice=String(candidate.supplierInvoice||candidate.invoiceNumber||candidate.factura||candidate.numero_factura||'').trim().toUpperCase();
			const date=String(domainPurchase.createdAt||domainPurchase.fecha||'').slice(0,10);
			const candidateDate=String(candidate.createdAt||candidate.fecha||candidate.created_at||'').slice(0,10);
			const amount=Number(domainPurchase.total??domainPurchase.amount??purchaseTotal(store.collection,domainPurchase));
			const candidateAmount=Number(candidate.total??candidate.valor??candidate.amount??candidate.monto??candidate.valor_total??0);
			const storeKey=value=>{
				const text=String(value||'').trim();
				return String((store.collection.stores||[]).find(item=>[item.id,item.code,item.name].some(key=>String(key||'')===text))?.name||text).toUpperCase();
			};
			const purchaseStore=storeKey(domainPurchase.storeId||domainPurchase.local_id||domainPurchase.local);
			const entryStore=storeKey(candidate.storeId||candidate.local_id||candidate.local);
			return invoice&&invoice===candidateInvoice&&date&&date===candidateDate&&Math.round(amount)===Math.round(candidateAmount)&&purchaseStore===entryStore;
		});
		const linkedPayables=(store.collection.accountsPayable||[]).filter(item=>String(item.purchaseId||'')===String(purchase.id));
		if(domainPurchase&&String(purchase.status||'').toUpperCase()==='RECIBIDA'&&!linkedEntry){
			throw new Error('No se puede eliminar una compra recibida sin una entrada vinculada; registre una devolucion al proveedor.');
		}
		if(domainPurchase&&linkedPayables.length){
			throw new Error('No se puede eliminar la compra mientras tenga cuentas por pagar vinculadas.');
		}
		const path=domainPurchase
			? `/api/domain/purchases/${encodeURIComponent(purchase.id)}`
			: `/api/shared-entry/${encodeURIComponent(purchase.id)}`;
		await persistCatalogRecord(path,{},'DELETE');
		if(domainPurchase){
			store.collection.purchases=(store.collection.purchases||[]).filter(item=>String(item.id)!==String(purchaseId));
		}else{
			store.collection.entries=(store.collection.entries||[]).filter(item=>String(item.id)!==String(purchaseId));
			const normalized=await hydrateState();
			if(normalized){store.state=normalized;await hydrateCatalog(store.state);}
		}
		await store.save({notify:false});
		render();
		showToast('Compra eliminada.');
	}catch(error){showToast(error.message,'error');}
}
async function deletePurchaseMirror(purchaseId,entryId){
	const sameId=String(purchaseId)===String(entryId);
	if(!window.confirm(`¿Eliminar solo el registro duplicado ${purchaseId}? Se conservarán la entrada ${entryId}, el inventario y las cuentas por pagar.`))return;
	try{
		const purchase=(store.collection.purchases||[]).find(item=>String(item.id)===String(purchaseId));
		const entry=(store.collection.entries||[]).find(item=>String(item.id)===String(entryId));
		if(!purchase||!entry)throw new Error('No se encontró el espejo de compra y su entrada relacionada.');
		if(sameId){
			await persistCatalogRecord(`/api/domain/purchases/${encodeURIComponent(purchaseId)}`,{},'DELETE');
		}else{
			await persistCatalogRecord(`/api/purchases/duplicate/${encodeURIComponent(purchaseId)}/${encodeURIComponent(entryId)}`,{},'DELETE');
		}
		store.collection.purchases=(store.collection.purchases||[]).filter(item=>String(item.id)!==String(purchaseId));
		await store.save({notify:false});
		render();
		showToast(`Registro duplicado ${purchaseId} eliminado. La entrada y el inventario siguen intactos.`);
	}catch(error){showToast(error.message,'error');}
}
document.addEventListener('click',event=>{const button=event.target.closest('[data-action]');if(!button)return;const storeId=button.dataset.storeId;if(button.dataset.action==='toggle-store')toggleStore(storeId);if(button.dataset.action==='delete-store')deleteStore(storeId);});
async function toggleStore(storeId){const storeItem=store.collection.stores.find(item=>String(item.id)===String(storeId));if(!storeItem)return;try{await persistCatalogRecord('/api/catalog/store',{...storeItem,status:storeItem.status==='Inactivo'?'Activo':'Inactivo',active:storeItem.status==='Inactivo'},'PUT');storeItem.status=storeItem.status==='Inactivo'?'Activo':'Inactivo';storeItem.active=storeItem.status==='Activo';await store.save({notify:false});render();showToast(`Local ${storeItem.status==='Activo'?'activado':'desactivado'}.`);}catch(error){showToast(error.message,'error');}}
async function deleteStore(storeId){if(!window.confirm('¿Eliminar este local? Solo se permite si no tiene información relacionada.'))return;try{await persistCatalogRecord(`/api/catalog/store/${encodeURIComponent(storeId)}`,{},'DELETE');store.collection.stores=store.collection.stores.filter(item=>String(item.id)!==String(storeId));await store.save({notify:false});render();showToast('Local eliminado correctamente.');}catch(error){showToast(error.message,'error');}}
function openApartadoEditModal(id){
	const item=store.collection.apartados.find(entry=>String(entry.id)===String(id));
	if(!item)return;
	const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
	const items=Array.isArray(item.items)?item.items:[];
	const currentStatus=String(item.status||item.estado||'PENDIENTE').toUpperCase();
	const statuses=[...new Set(['PENDIENTE','PAGADO','ENTREGADO','CANCELADO',currentStatus])];
	const detailFields=items.map((product,index)=>`<fieldset class="apartado-edit-item"><legend>Producto ${index+1}</legend><label class="input-label">Codigo<input class="field" name="item-${index}-code" value="${escapeHtml(product.code||product.productId||product.codigo||'')}" required></label><label class="input-label">Producto<input class="field" name="item-${index}-product" value="${escapeHtml(product.product||product.name||product.productName||'')}" required></label><label class="input-label">Cantidad<input class="field" name="item-${index}-quantity" type="number" min="1" step="1" value="${Number(product.quantity??product.cantidad??1)}" required></label><label class="input-label">Valor unitario<input class="field" name="item-${index}-unit-price" type="number" min="0" step="1" value="${Number(product.unitPrice??product.valor_unitario??product.price??0)}" required></label><label class="input-label"><input type="checkbox" name="item-${index}-remove"> Quitar este producto</label><input type="hidden" name="item-${index}-id" value="${escapeHtml(product.id)}"></fieldset>`).join('');
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="apartado-edit-form"><button type="button" class="modal-close">×</button><p class="eyebrow">APARTADOS</p><h2>Editar apartado ${escapeHtml(item.id)}</h2><label class="input-label">Cliente<input class="field" name="customer" value="${escapeHtml(item.customer||item.clienteNombre||item.cliente_nombre||item.cliente||'')}" required></label><label class="input-label">Telefono<input class="field" name="phone" value="${escapeHtml(item.phone||item.clienteTelefono||item.cliente_telefono||item.telefono||'')}"></label><label class="input-label">Direccion<input class="field" name="address" value="${escapeHtml(item.address||item.direccion||'')}"></label><label class="input-label">Estado<select class="field" name="status">${statuses.map(status=>`<option value="${status}" ${status===currentStatus?'selected':''}>${status}</option>`).join('')}</select></label><h3>Productos y valores</h3>${detailFields||'<p class="danger-text">Este apartado no tiene productos en el detalle y no puede editarse desde aquí.</p>'}<button class="primary wide" ${items.length?'':'disabled'}>Guardar cambios</button></form></div>`;
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
	$('#apartado-edit-form').onsubmit=async event=>{
		event.preventDefault();
		const form=event.currentTarget;
		const values=Object.fromEntries(new FormData(form));
		const editedItems=items.map((product,index)=>({
			id:values[`item-${index}-id`],
			code:values[`item-${index}-code`],
			product:values[`item-${index}-product`],
			quantity:values[`item-${index}-quantity`],
			unitPrice:values[`item-${index}-unit-price`],
			remove:form.elements[`item-${index}-remove`].checked,
		}));
		const button=form.querySelector('button.primary');
		button.disabled=true;
		try{
			await persistCatalogRecord('/api/shared-apartado',{id:item.id,customer:values.customer,phone:values.phone,address:values.address,status:values.status,items:editedItems});
			const normalized=await hydrateState();
			if(normalized){store.state=normalized;await hydrateCatalog(store.state);}
			$('#modal-root').innerHTML='';
			render();
			showToast('Apartado y productos actualizados correctamente.');
		}catch(error){
			showToast(error.message,'error');
			button.disabled=false;
		}
	};
}
function openPurchaseEditModal(purchase,targetCollection='purchases'){
	const suppliers=store.collection.suppliers||[];
	const stores=store.collection.stores||[];
	const currentSupplier=suppliers.find(item=>String(item.id)===String(purchase.supplierId||purchase.supplier_id||purchase.proveedor_id||purchase.supplierName||purchase.supplier_name||purchase.empleado))||suppliers.find(item=>String(item.name||'').trim().toLowerCase()===String(purchase.supplierName||purchase.supplier_name||purchase.empleado||'').trim().toLowerCase());
	const supplierOptions=suppliers.map(supplier=>`<option value="${supplier.id}" ${String(supplier.id)===String(currentSupplier?.id)?'selected':''}>${supplier.code||''} · ${supplier.name}</option>`).join('');
	const storeId=purchase.storeId||purchase.local_id||purchase.local||'';
	const destination=stores.find(item=>String(item.id)===String(storeId))?.name||storeId||'Sin local';
	const availableStores=storeId&&!stores.some(item=>String(item.id)===String(storeId))?[{id:storeId,name:destination},...stores]:stores;
	const storeOptions=availableStores.map(item=>`<option value="${escapeHtml(item.id)}" ${String(item.id)===String(storeId)?'selected':''}>${escapeHtml(item.name||item.code||item.id)}</option>`).join('');
	const storeField=targetCollection==='entries'
		?`<label class="input-label">Local destino<select class="field" name="storeId" required>${storeId?'':'<option value="" selected disabled>Seleccionar local</option>'}${storeOptions}</select></label>`
		:`<p class="muted">Local destino: ${escapeHtml(destination)} · Estado: ${escapeHtml(purchase.status||purchase.estado||'RECIBIDA')}</p>`;
	const items=Array.isArray(purchase.items)?purchase.items:[];
	const total=Number(purchase.total ?? purchase.amount ?? purchase.valor_total ?? purchase.valor ?? items.reduce((sum,item)=>sum+Number(item.quantity||0)*Number(item.unitCost??item.price??0),0));
	const paymentMethod=String(purchase.paymentMethod||purchase.metodo_pago||'Contado');
	const purchaseDate=String(purchase.createdAt||purchase.created_at||purchase.fecha||new Date().toISOString()).slice(0,10);
	const parsedPurchaseDate=new Date(`${purchaseDate}T00:00:00`);
	const defaultDueDate=(Number.isNaN(parsedPurchaseDate.getTime())?Date.now():parsedPurchaseDate.getTime())+30*86400000;
	const dueDate=String(purchase.dueDate||'').slice(0,10)||new Date(defaultDueDate).toISOString().slice(0,10);
	const paymentFields=`<label class="input-label">Forma de pago<select class="field" name="paymentMethod"><option value="Contado" ${paymentMethod.toLowerCase()==='contado'?'selected':''}>Contado</option><option value="Credito" ${paymentMethod.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').includes('credito')?'selected':''}>Crédito (crear cuenta por pagar)</option><option value="Transferencia" ${paymentMethod.toLowerCase()==='transferencia'?'selected':''}>Transferencia</option></select></label><label class="input-label">Vencimiento de la cuenta<input class="field" name="dueDate" type="date" value="${dueDate}"></label>`;
	const productRows=items.map((item,index)=>{
		const productId=String(item.productId||item.code||item.codigo||'');
		const productOptions=(store.collection.products||[]).map(product=>{
			const code=String(product.code||product.id);
			return `<option value="${code}" ${code===productId||String(product.id)===productId?'selected':''}>${product.name||code} · ${code}</option>`;
		}).join('');
		return `<div class="purchase-edit-line" data-purchase-edit-line="${index}"><label class="input-label">Producto<select class="field" data-purchase-edit-product>${productOptions}</select></label><div class="purchase-line-fields"><input class="field" type="number" min="1" step="1" value="${Number(item.quantity||1)}" data-purchase-edit-quantity placeholder="Cantidad"><input class="field" type="number" min="0" step="1" value="${Number(item.unitCost??item.price??0)}" data-purchase-edit-cost placeholder="Costo unitario">${targetCollection==='entries'?'':'<input class="field" type="number" min="0" step="0.01" value="'+Number(item.iva||0)+'" data-purchase-edit-iva placeholder="IVA %"><input class="field" type="number" min="0" step="0.01" value="'+Number(item.discount||0)+'" data-purchase-edit-discount placeholder="Descuento">'}</div><button type="button" class="table-action danger-text" data-action="remove-purchase-edit-line">Quitar producto</button></div>`;
	}).join('');
	const addLineButton=targetCollection==='entries'?'': '<button type="button" class="outline wide" data-action="add-purchase-edit-line">Agregar producto</button>';
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="purchase-edit-form"><button type="button" class="modal-close">×</button><p class="eyebrow">ABASTECIMIENTO</p><h2>Editar compra ${purchase.id}</h2><label class="input-label">Proveedor<select class="field" name="supplierId" required><option value="">Seleccionar proveedor</option>${supplierOptions}</select></label>${storeField}<label class="input-label">Fecha de compra<input class="field" name="date" type="date" value="${editableDateValue(purchaseDate)}" required></label><label class="input-label">Factura proveedor<input class="field" name="supplierInvoice" value="${purchase.supplierInvoice||purchase.factura||purchase.numero_factura||''}"></label><h3>Productos y cantidades</h3><div data-purchase-edit-lines>${productRows}</div>${addLineButton}<label class="input-label">Total de la compra<input class="field" name="total" type="number" min="0" step="0.01" value="${total}" readonly required></label>${paymentFields}<p class="muted">${targetCollection==='entries'?'Cambiar el local trasladará las cantidades de esta entrada. Si no hay existencias suficientes en el local actual, el cambio será rechazado sin aplicar cambios.':'Al guardar se actualizarán los productos y la cuenta por pagar vinculada.'}</p><button class="primary wide">Guardar cambios</button></form></div>`;
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
	const form=$('#purchase-edit-form');
	const updatePaymentFields=()=>{
		const isCredit=String(form.elements.paymentMethod.value||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').includes('credito');
		form.elements.dueDate.required=isCredit;
		form.elements.dueDate.disabled=!isCredit;
	};
	form.elements.paymentMethod.addEventListener('change',updatePaymentFields);
	updatePaymentFields();
	const updateTotal=()=>{
		const lines=[...form.querySelectorAll('[data-purchase-edit-line]')];
		const amount=lines.reduce((sum,line)=>{
			const quantity=Number(line.querySelector('[data-purchase-edit-quantity]').value||0);
			const cost=Number(line.querySelector('[data-purchase-edit-cost]').value||0);
			const iva=Number(line.querySelector('[data-purchase-edit-iva]')?.value||0);
			const discount=Number(line.querySelector('[data-purchase-edit-discount]')?.value||0);
			const base=Math.max(0,quantity*cost-discount);
			return sum+base+base*iva/100;
		},0);
		form.elements.total.value=String(Math.round(amount*100)/100);
	};
	form.addEventListener('input',event=>{if(event.target.matches('[data-purchase-edit-quantity],[data-purchase-edit-cost],[data-purchase-edit-iva],[data-purchase-edit-discount]'))updateTotal();});
	form.addEventListener('change',event=>{if(event.target.matches('[data-purchase-edit-product]'))updateTotal();});
	form.addEventListener('click',event=>{
		const remove=event.target.closest('[data-action="remove-purchase-edit-line"]');
		if(remove){remove.closest('[data-purchase-edit-line]').remove();updateTotal();}
		if(event.target.closest('[data-action="add-purchase-edit-line"]')){
			const product=(store.collection.products||[]).find(item=>!form.querySelector(`[data-purchase-edit-product] option[value="${item.code||item.id}"]:checked`));
			if(!product)return showToast('No hay más productos disponibles para agregar.','error');
			const line=document.createElement('div');
			line.className='purchase-edit-line';
			line.dataset.purchaseEditLine='new';
			line.innerHTML=`<label class="input-label">Producto<select class="field" data-purchase-edit-product>${(store.collection.products||[]).map(item=>`<option value="${item.code||item.id}" ${String(item.id)===String(product.id)?'selected':''}>${item.name} · ${item.code||item.id}</option>`).join('')}</select></label><div class="purchase-line-fields"><input class="field" type="number" min="1" step="1" value="1" data-purchase-edit-quantity placeholder="Cantidad"><input class="field" type="number" min="0" step="1" value="${Number(product.cost||0)}" data-purchase-edit-cost placeholder="Costo unitario"><input class="field" type="number" min="0" step="0.01" value="0" data-purchase-edit-iva placeholder="IVA %"><input class="field" type="number" min="0" step="0.01" value="0" data-purchase-edit-discount placeholder="Descuento"></div><button type="button" class="table-action danger-text" data-action="remove-purchase-edit-line">Quitar producto</button>`;
			form.querySelector('[data-purchase-edit-lines]').append(line);
			updateTotal();
		}
	});
	$('#purchase-edit-form').onsubmit=async event=>{
		event.preventDefault();
		const saveButton=event.target.querySelector('button.primary');
		saveButton.disabled=true;
		let savedPurchase=false;
		try{
			const values=Object.fromEntries(new FormData(event.target));
			const supplier=suppliers.find(item=>String(item.id)===String(values.supplierId));
			if(!supplier)throw new Error('Selecciona un proveedor válido.');
			const selectedStoreId=targetCollection==='entries'?String(values.storeId||'').trim():String(storeId);
			if(targetCollection==='entries'&&!selectedStoreId)throw new Error('Selecciona un local válido.');
			if(targetCollection==='entries'&&selectedStoreId!==String(storeId)&&!window.confirm(`Cambiar el local trasladará el inventario de ${destination} a ${stores.find(item=>String(item.id)===selectedStoreId)?.name||selectedStoreId}. ¿Deseas continuar?`)){
				saveButton.disabled=false;
				return;
			}
			const updatedItems=[...form.querySelectorAll('[data-purchase-edit-line]')].map(line=>({
				...(items[Number(line.dataset.purchaseEditLine)]||{}),
				productId:String(line.querySelector('[data-purchase-edit-product]').value||''),
				quantity:Number(line.querySelector('[data-purchase-edit-quantity]').value),
				unitCost:Number(line.querySelector('[data-purchase-edit-cost]').value),
				iva:Number(line.querySelector('[data-purchase-edit-iva]')?.value||0),
				discount:Number(line.querySelector('[data-purchase-edit-discount]')?.value||0),
			}));
			if(!updatedItems.length||updatedItems.some(item=>!item.productId||!Number.isInteger(item.quantity)||item.quantity<=0||!Number.isFinite(item.unitCost)||item.unitCost<0||!Number.isFinite(item.iva)||item.iva<0||!Number.isFinite(item.discount)||item.discount<0))throw new Error('Revisa productos, cantidades y costos antes de guardar.');
			const amount=updatedItems.reduce((sum,item)=>{
				const base=Math.max(0,item.quantity*item.unitCost-item.discount);
				return sum+base+base*item.iva/100;
			},0);
			if(!Number.isFinite(amount)||amount<0)throw new Error('El total debe ser un valor válido.');
			const updated={...purchase,supplierId:supplier.id,supplierName:supplier.name,supplier_name:supplier.name,storeId:selectedStoreId,local:selectedStoreId,date:values.date,createdAt:values.date,fecha:values.date,supplierInvoice:String(values.supplierInvoice||''),factura:String(values.supplierInvoice||''),paymentMethod:values.paymentMethod||purchase.paymentMethod||purchase.metodo_pago||'',metodo_pago:values.paymentMethod||purchase.paymentMethod||purchase.metodo_pago||'',dueDate:values.dueDate||purchase.dueDate||'',items:updatedItems,total:amount,amount,status:purchase.status||purchase.estado||'RECIBIDA',updatedAt:new Date().toISOString()};
			const source=store.collection[targetCollection]||[];
			const purchaseReferences=new Set([purchase.id,purchase.referencia,purchase.purchaseId].filter(Boolean).map(String));
			const existing=(store.collection.accountsPayable||[]).find(account=>purchaseReferences.has(String(account.purchaseId||'')));
			if(targetCollection!=='entries'&&existing&&Number(existing.paidAmount||0)>0&&!String(values.paymentMethod||'').toLowerCase().includes('credito')){
				throw new Error('No se puede cambiar una compra a pago de contado porque ya tiene abonos registrados.');
			}
			let entrySaveResult=null;
			if(targetCollection==='entries'){
				entrySaveResult=await persistCatalogRecord('/api/shared-entry',updated,'PUT');
				if(Number.isFinite(Number(entrySaveResult?.total)))updated.total=updated.amount=Number(entrySaveResult.total);
			}else{
				await persistDomainRecord('purchases',updated);
				savedPurchase=true;
			}
			let accountUpdate=null;
			if(targetCollection==='entries'&&Array.isArray(entrySaveResult?.accountsPayable)){
				for(const account of entrySaveResult.accountsPayable){
					const accountIndex=(store.collection.accountsPayable||[]).findIndex(item=>String(item.id)===String(account.id));
					if(accountIndex<0)store.collection.accountsPayable.push(account);
					else store.collection.accountsPayable[accountIndex]=account;
				}
				for(const purchaseUpdate of entrySaveResult.purchases||[]){
					const purchaseIndex=(store.collection.purchases||[]).findIndex(item=>String(item.id)===String(purchaseUpdate.id));
					if(purchaseIndex>=0)store.collection.purchases[purchaseIndex]=purchaseUpdate;
				}
			}else if(targetCollection!=='entries'&&String(values.paymentMethod).toLowerCase().includes('credito')){
				accountUpdate={...(existing||{id:generateId('CXP',store.collection.accountsPayable),purchaseId:String(purchase.id),paidAmount:0,createdAt:new Date().toISOString()}),supplierId:supplier.id,supplierName:supplier.name,storeId,invoiceNumber:String(values.supplierInvoice||purchase.id),issueDate:purchase.createdAt||new Date().toISOString(),dueDate:values.dueDate?`${values.dueDate}T23:59:59.000Z`:new Date(Date.now()+30*86400000).toISOString(),totalAmount:amount,balance:Math.max(0,amount-Number(existing?.paidAmount||0)),status:Number(existing?.paidAmount||0)>=amount?'PAGADA':'PENDIENTE',paymentTerms:'Credito',updatedAt:new Date().toISOString()};
				await persistDomainRecord('accountsPayable',accountUpdate);
			}else if(targetCollection!=='entries'&&existing&&Number(existing.paidAmount||0)===0){
				accountUpdate={...existing,status:'ANULADA',updatedAt:new Date().toISOString()};
				await persistDomainRecord('accountsPayable',accountUpdate);
			}
			const index=source.findIndex(item=>String(item.id)===String(purchase.id));
			if(index>=0)source[index]=updated;
			if(accountUpdate){
				const accountIndex=(store.collection.accountsPayable||[]).findIndex(account=>String(account.id)===String(accountUpdate.id));
				if(accountIndex<0)store.collection.accountsPayable.push(accountUpdate);
				else store.collection.accountsPayable[accountIndex]=accountUpdate;
			}
			await store.save({notify:false});$('#modal-root').innerHTML='';render();showToast('Compra y cuenta por pagar actualizadas correctamente.');
		}catch(error){
			if(savedPurchase){
				try{await persistDomainRecord('purchases',purchase);}
				catch(rollbackError){error=new Error(`${error.message} No se pudo restaurar la compra anterior: ${rollbackError.message}`);}
			}
			saveButton.disabled=false;
			showToast(error.message,'error');
		}
	};
}
function openDomainEditModal(collection,id,label){
	let item=(store.collection[collection]||[]).find(entry=>String(entry.id)===String(id));
	if(!item && collection==='purchases') item=(store.collection.entries||[]).find(entry=>String(entry.id)===String(id) || String(entry.numero_factura || entry.factura || entry.compra_id || '')===String(id));
	if(!item && collection==='entries') item=(store.collection.purchases||[]).find(entry=>String(entry.id)===String(id) || String(entry.numero_factura || entry.factura || entry.compra_id || '')===String(id));
	if(!item)return;
	if(collection==='apartados')return openApartadoEditModal(id);
	const targetCollection = collection === 'purchases' && !(store.collection.purchases||[]).some(entry => String(entry.id) === String(id)) ? 'entries' : collection;
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="domain-edit-form"><button type="button" class="modal-close">×</button><p class="eyebrow">ADMINISTRACION</p><h2>Editar ${label}</h2><textarea class="field" name="data" rows="12" required>${JSON.stringify(item,null,2)}</textarea><button class="primary wide">Guardar cambios</button></form></div>`;
	const closeButton=$('.modal-close');
	if(closeButton)closeButton.onclick=()=>$('#modal-root').innerHTML='';
	$('#domain-edit-form').onsubmit=async event=>{event.preventDefault();try{const updated=JSON.parse(new FormData(event.target).get('data'));if(!updated.id||String(updated.id)!==String(item.id))throw new Error('El ID no puede cambiarse.');if(targetCollection==='entries')await persistCatalogRecord('/api/shared-entry',updated,'PUT');else await persistDomainRecord(targetCollection,updated);const source=(store.collection[targetCollection]||[]);const index=source.findIndex(entry=>String(entry.id)===String(id));if(index>=0)source[index]=updated;else if(Array.isArray(store.collection[targetCollection]))store.collection[targetCollection].push(updated);await store.save({notify:false});$('#modal-root').innerHTML='';render();showToast(`${label} actualizado correctamente.`);}catch(error){showToast(error.message,'error');}};}
function openApartadoViewModal(item){
	const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
	const customer=item.customer||item.cliente_nombre||item.cliente||'Sin cliente';
	const phone=item.phone||item.cliente_telefono||item.telefono||'-';
	const product=item.productName||item.producto||item.descripcion||item.name||item.productId||'-';
	const code=item.codigo||item.productId||'-';
	const local=item.local||item.localName||item.storeName||item.local_id||'-';
	const total=Number(item.total??item.valor_total??item.total_apartado??0);
	const initial=Number(item.initial??item.abono_inicial??0);
	const paid=Number(item.valor_pagado??Math.max(0,initial));
	const pending=Number(item.saldo_pendiente??Math.max(0,total-paid));
	const date=item.date||item.fecha||item.creado_en||'-';
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><section class="modal"><button type="button" class="modal-close">×</button><p class="eyebrow">DETALLE</p><h2>Ver apartado</h2><div class="detail-grid"><div><span>Identificador</span><strong>${escapeHtml(item.id)}</strong></div><div><span>Recibo</span><strong>${escapeHtml(item.numero_recibo||item.numeroRecibo||'-')}</strong></div><div><span>Cliente</span><strong>${escapeHtml(customer)}</strong></div><div><span>Telefono</span><strong>${escapeHtml(phone)}</strong></div><div><span>Producto</span><strong>${escapeHtml(product)}</strong></div><div><span>Codigo</span><strong>${escapeHtml(code)}</strong></div><div><span>Cantidad</span><strong>${escapeHtml(item.cantidad??1)}</strong></div><div><span>Local</span><strong>${escapeHtml(local)}</strong></div><div><span>Vendedor</span><strong>${escapeHtml(item.vendedor||'-')}</strong></div><div><span>Fecha</span><strong>${escapeHtml(date)}</strong></div><div><span>Total</span><strong>${money(total)}</strong></div><div><span>Abono inicial</span><strong>${money(initial)}</strong></div><div><span>Pagado</span><strong>${money(paid)}</strong></div><div><span>Saldo pendiente</span><strong>${money(pending)}</strong></div><div><span>Estado</span><strong>${escapeHtml(item.status||item.estado||'PENDIENTE')}</strong></div></div></section></div>`;
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
}
function openDomainViewModal(collection,id,label){
	const item=(store.collection[collection]||[]).find(entry=>String(entry.id)===String(id));
	if(!item)return;
	if(collection==='apartados')return openApartadoViewModal(item);
	const labels={id:'Identificador',code:'Codigo',name:'Nombre',document:'Documento',phone:'Telefono',whatsapp:'WhatsApp',email:'Correo',address:'Direccion',city:'Ciudad',contact:'Contacto',paymentTerms:'Condiciones de pago',creditDays:'Dias de credito',notes:'Observaciones',status:'Estado',createdAt:'Creado',updatedAt:'Actualizado',date:'Fecha',fecha:'Fecha',customerId:'Cliente',supplierId:'Proveedor',storeId:'Local',local:'Local',local_id:'Local',vehicle:'Vehiculo',driver:'Conductor',conductor:'Conductor',empleado:'Conductor',carro:'Vehiculo',vehiculo:'Vehiculo',placa:'Placa',quantity:'Cantidad',cantidad:'Cantidad',unit:'Unidad',amount:'Valor',valor:'Valor',monto:'Valor',total:'Total',mileage:'Kilometraje',kilometraje:'Kilometraje',km_actual:'Kilometraje',station:'Estacion',estacion:'Estacion',lugar:'Estacion',invoiceNumber:'Factura',factura:'Factura',galones:'Galones',litros:'Litros',initial:'Cuota inicial',paid:'Pagado',balance:'Saldo',category:'Categoria',description:'Descripcion',paymentMethod:'Metodo de pago'};
	const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
	const fuelDetailLabels=new Set();
	const fields=Object.entries(item).filter(([,value])=>value!==null&&value!==undefined&&!Array.isArray(value)&&typeof value!=='object').map(([key,value])=>{const fieldLabel=labels[key]||key;if(collection==='fuelRecords'&&fuelDetailLabels.has(fieldLabel))return '';if(collection==='fuelRecords')fuelDetailLabels.add(fieldLabel);return `<div><span>${fieldLabel}</span><strong>${escapeHtml(collection==='fuelRecords'&&['amount','valor','monto','total'].includes(key)?money(Number(value)||0):value)}</strong></div>`;}).join('');
	const arrays=Object.entries(item).filter(([,value])=>Array.isArray(value)&&value.length).map(([key,value])=>`<section><h3>${labels[key]||key}</h3><pre class="muted" style="white-space:pre-wrap;overflow:auto">${escapeHtml(JSON.stringify(value,null,2))}</pre></section>`).join('');
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><section class="modal"><button type="button" class="modal-close">×</button><p class="eyebrow">DETALLE</p><h2>Ver ${label}</h2><div class="detail-grid">${fields}</div>${arrays}</section></div>`;
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
}
function showCreditDetailConsolidated(creditId){
	const credit=(store.collection.credits||[]).find(item=>String(item.id)===String(creditId));
	if(!credit)return;
	const saleId=credit.saleId||credit.sale_id||credit.venta_id||credit.sourceId||credit.source_id||'';
	const sale=(store.collection.sales||[]).find(item=>String(item.id)===String(saleId))||{};
	const customer=(store.collection.customers||[]).find(item=>String(item.id)===String(credit.customerId||credit.cliente_id||sale.customerId||''))||{};
	const total=Number(credit.total??credit.originalAmount??credit.valor_total??sale.total??0);
	const initial=Number(credit.initial??credit.downPayment??credit.cuota_inicial??credit.abono_inicial??0);
	const paid=Number(credit.paid??credit.valor_pagado??credit.pagado??0);
	const pending=creditPendingBalance(credit);
	const customerName=credit.customer||credit.cliente||credit.cliente_nombre||sale.customer||sale.cliente||customer.name||'Cliente sin nombre';
	const local=credit.local||credit.local_nombre||sale.local||sale.storeName||((store.collection.stores||[]).find(item=>String(item.id)===String(credit.storeId||sale.storeId||sale.local_id||''))?.name)||'-';
	const invoice=credit.factura||credit.invoiceNumber||sale.invoiceNumber||sale.factura||sale.numero_factura||'-';
	const seller=credit.vendedor||credit.seller||sale.vendedor||sale.seller||sale.empleado||credit.creado_por||credit.createdBy||'-';
	const movementId=credit.movimiento_id||credit.movementId||sale.movimiento_id||sale.movementId||'-';
	const items=Array.isArray(sale.items)&&sale.items.length?sale.items:(Array.isArray(credit.items)?credit.items:[]);
	const payments=paymentsForCredit(credit,store.collection.payments||[]);
	const escapeHtml=value=>String(value??'-').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
	const field=(label,value)=>`<div><span>${label}</span><strong>${escapeHtml(value)}</strong></div>`;
	const productBody=items.map(item=>{const quantity=Number(item.quantity??item.cantidad??0);const unitPrice=Number(item.unitPrice??item.unit_price??item.price??item.precio_unitario??0);const subtotal=Number(item.subtotal??item.precio_total??quantity*unitPrice);return `<tr><td>${escapeHtml(item.name||item.producto||item.productId||item.codigo||'Producto')}</td><td>${quantity}</td><td>${money(unitPrice)}</td><td>${money(subtotal)}</td></tr>`;}).join('');
	const productRows=items.length?table(['Producto','Cantidad','Valor unitario','Subtotal'],productBody):'<p class="muted">No hay lineas de producto disponibles.</p>';
	const paymentBody=payments.map(item=>`<tr><td>${escapeHtml(item.date||item.fecha||'-')}</td><td>${escapeHtml(item.receiptNumber||item.numero_recibo||'-')}</td><td><strong>${money(Number(item.amount??item.valor_abono??0))}</strong></td><td>${escapeHtml(item.method||item.metodo_pago||'-')}</td><td>${money(Number(item.previousBalance??item.saldo_anterior??0))}</td><td>${money(Number(item.newBalance??item.saldo_nuevo??0))}</td><td>${escapeHtml(item.user||item.usuario||item.createdBy||'-')}</td></tr>`).join('');
	const paymentRows=payments.length?table(['Fecha','Recibo','Valor','Metodo','Saldo anterior','Saldo nuevo','Registrado por'],paymentBody):'<p class="muted">No hay abonos registrados para este credito.</p>';
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><section class="modal credit-detail-modal"><button type="button" class="modal-close">×</button><p class="eyebrow">CARTERA</p><h2>Detalle del credito ${escapeHtml(credit.id)}</h2><h3>Informacion del credito</h3><div class="detail-grid">${field('Identificador',credit.id)}${field('Saldo pendiente',money(pending))}${field('Estado',credit.status||credit.estado||'PENDIENTE')}${field('Creado',credit.createdAt||credit.creado_en||credit.date||credit.fecha||'-')}${field('Actualizado',credit.updatedAt||credit.actualizado_en||'-')}${field('Movimiento',movementId)}${field('Total',money(total))}${field('Abono inicial',money(initial))}${field('Pagado',money(paid))}</div><h3>Cliente</h3><div class="detail-grid">${field('Nombre',customerName)}${field('Documento',credit.documento||credit.document||customer.document||'-')}${field('Telefono',credit.telefono||credit.phone||customer.phone||'-')}${field('Creado por',credit.creado_por||credit.createdBy||'-')}</div><h3>Venta</h3><div class="detail-grid">${field('Factura',invoice)}${field('Vendedor',seller)}${field('Local',local)}${field('Fecha',sale.date||sale.fecha||'-')}</div><h3>Historial de abonos</h3>${paymentRows}<h3>Productos vendidos</h3>${productRows}</section></div>`;
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
}
async function deleteDomainRecord(collection,id,label){if(!window.confirm(`¿Eliminar ${label}?`))return;try{await persistCatalogRecord(`/api/domain/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`,{},'DELETE');if(Array.isArray(store.collection[collection]))store.collection[collection]=store.collection[collection].filter(item=>String(item.id)!==String(id));await store.save({notify:false});render();showToast(`${label} eliminado correctamente.`);}catch(error){showToast(error.message,'error');}}
async function deleteInventoryEntry(productId,storeId){if(!window.confirm('¿Eliminar esta existencia del local?'))return;const index=store.collection.inventoryByStore.findIndex(item=>String(item.productId)===String(productId)&&String(item.storeId)===String(storeId));if(index<0)return;const previousState=structuredClone(store.collection);try{store.collection.inventoryByStore.splice(index,1);store.collection.inventory=store.collection.inventory.filter(item=>!(String(item.productId)===String(productId)&&String(item.storeId)===String(storeId)));store.collection.auditLog.push({id:generateId('AUD',store.collection.auditLog),date:new Date().toISOString(),userId:'USR-00001',action:'Eliminar existencia',productId,storeId});await store.save({notify:false});render();showToast('Existencia eliminada del local.');}catch(error){store.state=previousState;render();showToast(error.message,'error');}}
function openAdjustment(productId='', storeId=''){
	const selectedStore=storeId||state.storeId||store.collection.stores[0]?.id;
	const selectedProduct=productId||store.collection.products[0]?.id;
	const current=inventoryEntry(store.collection,selectedProduct,selectedStore)?.quantity||0;
	modal('Ajuste de inventario',[{name:'storeId',label:'Local',value:selectedStore},{name:'productId',label:'Producto',value:selectedProduct},{name:'newQuantity',label:'Nueva cantidad',type:'number',value:current},{name:'reason',label:'Motivo'}],async values=>{
		const target=Number(values.newQuantity);
		if(!Number.isInteger(target)||target<0)throw new Error('La nueva cantidad debe ser un entero mayor o igual a cero.');
		const fingerprint=JSON.stringify({storeId:values.storeId,productId:values.productId,targetQuantity:target,note:values.reason||'',tenantId:activeTenantId()});
		const pending=getOrCreatePendingOperation({
			operation:'inventory-adjustment',
			tenantId:activeTenantId(),
			fingerprint,
			create:()=>({requestId:`inventory-adjustment-${globalThis.crypto?.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random()}`}`}),
		});
		if(isStaticDeployment()){
			const draftState=structuredClone(store.collection);
			if((draftState.inventoryMovements||[]).some(item=>String(item.id)===String(pending.requestId))){
				try{clearPendingOperation({operation:'inventory-adjustment',tenantId:activeTenantId(),fingerprint});}
				catch(error){console.error('[app] No se pudo limpiar la clave del ajuste local confirmado:',error);}
				$('#modal-root').innerHTML='';
				showToast('Este ajuste ya se habia guardado en este dispositivo.');
				return;
			}
			adjustStock(draftState,values.productId,values.storeId,target,values.reason||'Ajuste manual');
			draftState.inventoryMovements.at(-1).id=pending.requestId;
			await saveState(draftState);
			store.state=draftState;
		}else{
			const result=await persistCatalogRecord('/api/catalog/inventory-movement',{id:pending.requestId,productId:values.productId,storeId:values.storeId,targetQuantity:target,movementType:'AJUSTE',note:values.reason||'Ajuste manual'},'POST',pending.requestId);
			if(result?.ok!==true)throw new Error('El servidor no confirmo el ajuste de inventario.');
			const remote=await hydrateState();
			if(remote){store.state=remote;await hydrateCatalog(store.state);}
		}
		try{clearPendingOperation({operation:'inventory-adjustment',tenantId:activeTenantId(),fingerprint});}
		catch(error){console.error('[app] No se pudo limpiar la clave del ajuste confirmado:',error);}
		$('#modal-root').innerHTML='';
		render();
		showToast('Cantidad actualizada y movimiento registrado.');
	});
}
function openSupplierModal(supplierId=''){ const supplier=supplierId&&store.collection.suppliers.find(item=>item.id===supplierId); modal(supplier?'Editar proveedor':'Nuevo proveedor',[{name:'code',label:'Codigo',value:supplier?.code,required:false},{name:'name',label:'Nombre o razon social',value:supplier?.name},{name:'document',label:'NIT o documento',value:supplier?.document,required:false},{name:'phone',label:'Telefono',value:supplier?.phone,required:false},{name:'whatsapp',label:'WhatsApp',value:supplier?.whatsapp,required:false},{name:'email',label:'Correo',value:supplier?.email,required:false},{name:'address',label:'Direccion',value:supplier?.address,required:false},{name:'city',label:'Ciudad',value:supplier?.city,required:false},{name:'contact',label:'Contacto',value:supplier?.contact,required:false},{name:'paymentTerms',label:'Condiciones de pago',value:supplier?.paymentTerms||'Contado',required:false},{name:'creditDays',label:'Dias de credito',type:'number',value:supplier?.creditDays||0,required:false},{name:'notes',label:'Observaciones',value:supplier?.notes,required:false}],async values=>{const payload={id:supplier?.id||generateId('SUP',store.collection.suppliers),...values,creditDays:Number(values.creditDays||0),paymentTerms:String(values.paymentTerms||'Contado'),active:supplier?.active!==false,createdAt:supplier?.createdAt||new Date().toISOString(),updatedAt:new Date().toISOString()};await persistDomainRecord('suppliers',payload);const index=store.collection.suppliers.findIndex(item=>item.id===payload.id);if(index===-1)store.collection.suppliers.push(payload);else store.collection.suppliers[index]=payload;$('#modal-root').innerHTML='';render();showToast('Proveedor guardado correctamente.');}); }
function openPurchaseModal(){ purchaseDraft=[]; const suppliers=store.collection.suppliers.filter(item=>item.active!==false).map(item=>`<option value="${item.id}">${item.code} · ${item.name}</option>`).join(''); const stores=store.collection.stores.map(item=>`<option value="${item.id}">${item.name}</option>`).join(''); const products=store.collection.products.map(item=>`<option value="${item.id}">${item.code} · ${item.name}</option>`).join(''); $('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="purchase-modal"><button type="button" class="modal-close">×</button><p class="eyebrow">ABASTECIMIENTO</p><h2>Nueva compra</h2><label class="input-label">Proveedor<select class="field" name="supplierId" required>${suppliers}</select></label><label class="input-label">Local destino<select class="field" name="storeId" required>${stores}</select></label><label class="input-label">Factura proveedor<input class="field" name="supplierInvoice"></label><label class="input-label">Forma de pago<select class="field" name="paymentMethod"><option>Contado</option><option>Credito</option><option>Transferencia</option></select></label><label class="input-label">Producto<select class="field" data-purchase-product>${products}</select></label><div class="purchase-line-fields"><input class="field" type="number" min="1" value="1" data-purchase-quantity placeholder="Cantidad"><input class="field" type="number" min="0" value="0" data-purchase-cost placeholder="Costo unitario"><input class="field" type="number" min="0" value="0" data-purchase-iva placeholder="IVA %"><input class="field" type="number" min="0" value="0" data-purchase-discount placeholder="Descuento"></div><button type="button" class="outline wide" data-action="add-purchase-line">Agregar producto</button><div class="purchase-draft"></div><label class="input-label">Observaciones<textarea class="field" name="notes"></textarea></label><button class="primary wide">Guardar compra</button></form></div>`;$('.modal-close').onclick=()=>$('#modal-root').innerHTML=''; }
function openPurchaseModalV2(){
	purchaseDraft=[];
	const suppliers=store.collection.suppliers.filter(item=>item.active!==false).map(item=>`<option value="${item.id}">${item.code} · ${item.name}</option>`).join('');
	const stores=store.collection.stores.map(item=>`<option value="${item.id}">${item.name}</option>`).join('');
	const products=store.collection.products.map(item=>`<option value="${item.id}">${item.code} · ${item.name}</option>`).join('');
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="purchase-modal"><button type="button" class="modal-close">×</button><p class="eyebrow">ABASTECIMIENTO</p><h2>Nueva compra</h2><label class="input-label">Tipo de compra<select class="field" name="purchaseType" data-purchase-type><option value="PRODUCTOS">Productos</option><option value="TALONARIOS">Talonarios</option></select></label><label class="input-label">Proveedor<select class="field" name="supplierId" required>${suppliers}</select></label><label class="input-label">Local destino<select class="field" name="storeId" required>${stores}</select></label><label class="input-label">Factura proveedor<input class="field" name="supplierInvoice"></label><label class="input-label">Forma de pago<select class="field" name="paymentMethod"><option>Contado</option><option>Credito</option><option>Transferencia</option></select></label><label class="input-label" data-purchase-due-date hidden>Fecha de vencimiento<input class="field" name="dueDate" type="date"></label><div data-talonario-purchase-fields hidden><label class="input-label">Tipo de talonario<select class="field" name="talonarioType"><option value="REMISION">Remisiones</option><option value="RECIBO">Recibos</option></select></label><label class="input-label">Cantidad de talonarios<input class="field" name="talonarioCount" type="number" min="1" step="1"></label><label class="input-label">Consecutivo inicial recibido<input class="field" name="talonarioStart" type="number" min="1" step="1"></label><label class="input-label">Consecutivo final recibido<input class="field" name="talonarioEnd" type="number" min="1" step="1"></label><label class="input-label">Valor total de la compra<input class="field" name="talonarioTotal" type="number" min="0" step="0.01"></label></div><div data-purchase-products><label class="input-label">Producto<select class="field" data-purchase-product>${products}</select></label><div class="purchase-line-fields"><input class="field" type="number" min="1" value="1" data-purchase-quantity placeholder="Cantidad"><input class="field" type="number" min="0" value="0" data-purchase-cost placeholder="Costo unitario"><input class="field" type="number" min="0" value="0" data-purchase-iva placeholder="IVA %"><input class="field" type="number" min="0" value="0" data-purchase-discount placeholder="Descuento"></div><button type="button" class="outline wide" data-action="add-purchase-line">Agregar producto</button><div class="purchase-draft"></div></div><label class="input-label">Observaciones<textarea class="field" name="notes"></textarea></label><button class="primary wide">Guardar y recibir compra</button></form></div>`;
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
	const form=$('#purchase-modal');
	const sync=()=>{const isTalonarios=form.elements.purchaseType.value==='TALONARIOS';const isCredit=String(form.elements.paymentMethod.value).toLocaleLowerCase().includes('credito');form.querySelector('[data-talonario-purchase-fields]').hidden=!isTalonarios;form.querySelector('[data-purchase-products]').hidden=isTalonarios;form.querySelector('[data-purchase-due-date]').hidden=!isCredit;form.elements.dueDate.required=isCredit;form.elements.talonarioCount.required=isTalonarios;form.elements.talonarioStart.required=isTalonarios;form.elements.talonarioEnd.required=isTalonarios;form.elements.talonarioTotal.required=isTalonarios;};
	form.elements.purchaseType.onchange=sync;
	form.elements.paymentMethod.onchange=sync;
	form.querySelector('[name="storeId"]').value=state.storeId||store.collection.stores[0]?.id||'';
	sync();
}
function addPurchaseLine(){ const productId=$('[data-purchase-product]').value,quantity=Number($('[data-purchase-quantity]').value),unitCost=Number($('[data-purchase-cost]').value),iva=Number($('[data-purchase-iva]').value||0),discount=Number($('[data-purchase-discount]').value||0);if(!productId||!Number.isInteger(quantity)||quantity<=0||!Number.isFinite(unitCost)||unitCost<0)return showToast('Producto, cantidad y costo son obligatorios.','error');purchaseDraft.push({productId,quantity,unitCost,iva,discount});$('.purchase-draft').innerHTML=purchaseDraft.map(item=>`<p>${store.collection.products.find(product=>product.id===item.productId)?.name} · ${item.quantity} · ${money(item.unitCost)}</p>`).join('');}
document.addEventListener('submit',async event=>{
	if(!event.target.matches('#purchase-modal')||event.target.elements.purchaseType?.value!=='TALONARIOS')return;
	event.preventDefault();event.stopImmediatePropagation();
	const submitButton=event.target.querySelector('button.primary');
	submitButton.disabled=true;
	try{
		const values=Object.fromEntries(new FormData(event.target));
		const count=Number(values.talonarioCount),start=Number(values.talonarioStart),end=Number(values.talonarioEnd),total=Number(values.talonarioTotal);
		if(!Number.isInteger(count)||count<=0||!Number.isInteger(start)||!Number.isInteger(end)||end<start||!Number.isFinite(total)||total<0)throw new Error('Cantidad, rango y valor total son obligatorios y validos.');
		const paymentMethod=String(values.paymentMethod||'Credito');
		const dueDate=validatePurchaseDueDate(paymentMethod,values.dueDate);
		if(!store.collection.suppliers.some(item=>String(item.id)===String(values.supplierId)))throw new Error('El proveedor de la compra no existe.');
		if(!store.collection.stores.some(item=>String(item.id)===String(values.storeId)))throw new Error('El local destino de la compra no existe.');
		const draftState=structuredClone(store.collection);
		const reservation=await reservePurchaseId();
		const purchase={id:reservation.id,purchaseType:'TALONARIOS',supplierId:values.supplierId,storeId:values.storeId,supplierInvoice:String(values.supplierInvoice||''),paymentMethod,dueDate,notes:String(values.notes||''),talonarioType:values.talonarioType,talonarioCount:count,talonarioStart:start,talonarioEnd:end,talonarioTotal:total,talonarioUnitCost:total/count,items:[{productId:'TALONARIOS',quantity:count,unitCost:total/count,iva:0,discount:0}],createdAt:new Date().toISOString(),status:'BORRADOR'};
		if(!Array.isArray(draftState.purchases))draftState.purchases=[];
		draftState.purchases.push(purchase);
		const received=receiveTalonarioPurchase(draftState,purchase.id);
		if(!isStaticDeployment()){
			await persistDomainRecord('purchases',received.purchase);
			for(const talonario of received.records)await persistDomainRecord('talonarios',talonario);
			for(const account of draftState.accountsPayable.filter(item=>String(item.purchaseId)===String(purchase.id)))await persistDomainRecord('accountsPayable',account);
		}
		if(isStaticDeployment())await saveState(draftState);
		store.state=draftState;
		if(!isStaticDeployment())await store.save({notify:false});
		$('#modal-root').innerHTML='';location.hash='#compras';render();showToast(reservation.serverReserved?'Compra de talonarios recibida y cuenta por pagar creada.':'Compra recibida y cuenta por pagar creada. Consecutivo calculado con el historial disponible; reinicia el servidor para habilitar reserva central.');
	}catch(error){submitButton.disabled=false;showToast(error.message,'error');}
},true);
function openProductEditor(productId=''){
	const product=productId&&store.collection.products.find(item=>item.id===productId);
	if(product&&!canPerform('Productos','edit'))return showToast('No tienes permiso para editar productos.','error');
	if(!product&&!canPerform('Productos','create'))return showToast('No tienes permiso para crear productos.','error');
	const fields=[['name','Nombre',product?.name],['code','Codigo',product?.code],['barcode','Codigo de barras',product?.barcode],['reference','Referencia',product?.reference],['category','Categoria',product?.category],['subcategory','Subcategoria',product?.subcategory],['brand','Marca',product?.brand],['supplierName','Proveedor',product?.supplierName],['cost','Costo',product?.cost||0,'number'],['price','Precio de venta',product?.salePrice??product?.price??0,'number'],['minimumPrice','Precio minimo de venta',product?.minimumPrice??0,'number'],['specialPrice','Precio especial',product?.specialPrice||0,'number'],['iva','IVA',product?.iva||0,'number'],['minimum','Stock minimo',product?.minimum||0,'number'],['maximum','Stock maximo',product?.maximum||0,'number']].map(field=>({name:field[0],label:field[1],value:field[2],type:field[3]}));
	let pendingSave=null;
	modal(product?'Editar producto':'Nuevo producto',fields,async values=>{
		if(product&&!canPerform('Productos','edit'))throw new Error('No tienes permiso para editar productos.');
		if(!product&&!canPerform('Productos','create'))throw new Error('No tienes permiso para crear productos.');
		const fingerprint=JSON.stringify(values);
		if(!pendingSave||pendingSave.fingerprint!==fingerprint){
			const draftState=structuredClone(store.collection);
			const normalized=product?updateProduct(draftState,product.id,values):createProduct(draftState,values);
			if(!product)ensureInventoryEntry(draftState,normalized.id,state.storeId);
			pendingSave={fingerprint,draftState,product:normalized,requestId:`product-${normalized.id}-${globalThis.crypto?.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random()}`}`};
		}
		const normalized=pendingSave.product;
		if(isStaticDeployment()){
			await saveState(pendingSave.draftState);
			store.state=pendingSave.draftState;
		}else{
			const result=await persistCatalogRecord('/api/catalog/product',{...normalized,id:normalized.id,salePrice:normalized.salePrice||normalized.price,taxRate:normalized.iva||0},product?'PUT':'POST',pendingSave.requestId);
			if(result?.ok!==true)throw new Error('El servidor no confirmo el guardado del producto.');
			store.state=pendingSave.draftState;
			const remote=await hydrateState();
			if(remote){store.state=remote;await hydrateCatalog(store.state);}
		}
		pendingSave=null;
		$('#modal-root').innerHTML='';
		render();
		showToast('Producto guardado correctamente.');
	});
}
async function persistProductActivation(product){
	const draftState=structuredClone(store.collection);
	const updated=setProductActive(draftState,product.id,product.active===false);
	if(isStaticDeployment()){
		await saveState(draftState);
		store.state=draftState;
	}else{
		const result=await persistCatalogRecord('/api/catalog/product',{...updated,id:updated.id,salePrice:updated.salePrice||updated.price,taxRate:updated.iva||0},'PUT');
		if(result?.ok!==true)throw new Error('El servidor no confirmo el cambio de estado del producto.');
		store.state=draftState;
		const remote=await hydrateState();
		if(remote){store.state=remote;await hydrateCatalog(store.state);}
	}
	render();
	showToast(`Producto ${updated.active?'activado':'desactivado'} correctamente.`);
}
document.addEventListener('click',event=>{
	const button=event.target.closest('[data-action="toggle-product"]');
	if(!button)return;
	event.preventDefault();
	event.stopImmediatePropagation();
	const product=store.collection.products.find(item=>item.id===button.closest('[data-product-id]')?.dataset.productId);
	if(!product)return;
	if(!canPerform('Productos','edit'))return showToast('No tienes permiso para editar productos.','error');
	persistProductActivation(product).catch(error=>showToast(error.message,'error'));
},true);
document.addEventListener('click',async event=>{
	const button=event.target.closest('[data-action="toggle-supplier"]');
	if(!button)return;
	event.preventDefault();
	event.stopImmediatePropagation();
	const supplier=store.collection.suppliers.find(item=>String(item.id)===String(button.closest('[data-supplier-id]')?.dataset.supplierId));
	if(!supplier)return;
	const previous=supplier.active;
	supplier.active=supplier.active===false;
	try{
		await store.save({notify:false});
		render();
	}catch(error){
		supplier.active=previous;
		render();
		showToast(error.message,'error');
	}
},true);
function parseRentabilidadPrice(value, label) {
	const raw=String(value??'').trim();
	if(!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(raw))throw new Error(`${label} debe ser un valor valido en pesos colombianos, sin decimales ni negativos.`);
	const amount=Number(raw.replaceAll('.',''));
	if(!Number.isSafeInteger(amount))throw new Error(`${label} excede el valor permitido.`);
	return amount;
}
function openRentabilidadPriceEditor(productId){
	if(!canPerform('Productos','edit'))return showToast('No tienes permiso para editar precios.','error');
	const analysis=pricingAnalysis(store.collection,rentabilidadViewState.store).find(row=>String(row.product.id)===String(productId));
	if(!analysis)return showToast('No se encontro el producto para editar sus precios.','error');
	const root=$('#modal-root');
	root.innerHTML=renderRentabilidadPriceEditor(analysis);
	const form=$('#rentabilidad-price-form');
	const close=()=>{root.innerHTML='';document.removeEventListener('keydown',handleEscape);};
	const handleEscape=event=>{if(event.key==='Escape')close();};
	form.querySelectorAll('[data-action="cancel-rentabilidad-price-edit"]').forEach(button=>button.addEventListener('click',close));
	$('.rentabilidad-modal-backdrop').addEventListener('click',event=>{if(event.target===event.currentTarget)close();});
	document.addEventListener('keydown',handleEscape);
	form.querySelectorAll('[data-cop-price]').forEach(input=>input.addEventListener('blur',()=>{
		const raw=input.value.trim();
		if(/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(raw)){
			const amount=Number(raw.replaceAll('.',''));
			if(Number.isSafeInteger(amount))input.value=amount.toLocaleString('es-CO');
		}
	}));
	form.addEventListener('submit',async event=>{
		event.preventDefault();
		if(!canPerform('Productos','edit'))return showToast('No tienes permiso para editar precios.','error');
		if(!form.reportValidity())return;
		const submitButton=form.querySelector('[type="submit"]');
		if(!submitButton||submitButton.disabled)return;
		try{
			const values=Object.fromEntries(new FormData(form));
			values.price=parseRentabilidadPrice(values.price,'El precio de venta');
			values.minimumPrice=parseRentabilidadPrice(values.minimumPrice,'El precio minimo');
			const draftState=structuredClone(store.collection);
			const updated=updateProductPricing(draftState,analysis.product.id,values);
			if(!window.confirm(`¿Guardar los cambios de precio para ${analysis.product.name}?`))return;
			if(!canPerform('Productos','edit'))return showToast('No tienes permiso para editar precios.','error');
			submitButton.disabled=true;
			try{
				if(isStaticDeployment()){
					await saveState(draftState);
					store.state=draftState;
				}else{
					const result=await updateProductPrice({
						id:updated.id,
						salePrice:updated.salePrice,
						minimumPrice:updated.minimumPrice,
					});
					if(result?.ok!==true)throw new Error('El servidor no confirmo la actualización de precios.');
					store.state=draftState;
					await store.save({notify:false});
				}
				close();
				render();
				showToast('Precios actualizados correctamente.');
			}catch(error){
				showToast(error.message,'error');
			}finally{
				if(submitButton.isConnected)submitButton.disabled=false;
			}
		}catch(error){
			showToast(error.message,'error');
		}
	});
}
document.addEventListener('click',event=>{
	const button=event.target.closest('[data-action="edit-rentabilidad-prices"]');
	if(button)openRentabilidadPriceEditor(button.dataset.productId);
});
function openImportModal(){ $('#modal-root').innerHTML='<div class="modal-backdrop"><form class="modal" id="import-modal"><button type="button" class="modal-close">×</button><p class="eyebrow">PRODUCTOS</p><h2>Importar productos</h2><p class="muted">Sube un archivo Excel (.xlsx, .xls), PDF o CSV. Encabezados recomendados: codigo, nombre, referencia, categoria, costo, precio, barcode.</p><label class="input-label">Archivo de productos<input class="field" id="import-file" type="file" accept=".xlsx,.xls,.pdf,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/pdf,text/csv" required></label><textarea class="field import-text" rows="6" placeholder="O pega aqui un CSV: codigo,nombre,categoria,costo,precio"></textarea><div class="import-preview"></div><button type="button" class="outline" data-action="preview-import">Vista previa</button><button class="primary wide" data-action="confirm-import" disabled>Importar productos</button></form></div>';$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';$('#import-file').onchange=()=>readImportFile(); }
async function readImportFile(){const file=$('#import-file')?.files?.[0];if(!file)return;try{const extension=file.name.toLowerCase().split('.').pop();if(extension==='csv'){$('.import-text').value=await file.text();return previewImport();}if(extension==='xlsx'||extension==='xls'){if(!globalThis.XLSX)throw new Error('No se pudo cargar el lector de Excel.');const workbook=XLSX.read(await file.arrayBuffer(),{type:'array'});const sheet=workbook.Sheets[workbook.SheetNames[0]];const rows=XLSX.utils.sheet_to_json(sheet,{defval:'',raw:false});return showImportPreview(importPreviewRows(store.collection,normalizeImportRows(rows)));}if(extension==='pdf')return showImportPreview(importPreviewRows(store.collection,await parsePdfRows(await file.arrayBuffer())));throw new Error('Formato no admitido. Usa Excel, PDF o CSV.');}catch(error){showImportPreview({rows:[],errors:[error.message]});}}
function normalizeImportRows(rows){return rows.map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[String(key).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,'_'),String(value??'').trim()])));}
async function parsePdfRows(buffer){const pdfjs=await import('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs');const document=await pdfjs.getDocument({data:buffer}).promise;const rows=[];for(let pageNumber=1;pageNumber<=document.numPages;pageNumber++){const page=await document.getPage(pageNumber);const content=await page.getTextContent();const lines=new Map();content.items.forEach(item=>{const y=Math.round(item.transform[5]);if(!lines.has(y))lines.set(y,[]);lines.get(y).push(item);});[...lines.entries()].sort((a,b)=>b[0]-a[0]).forEach(([,items])=>{const values=items.sort((a,b)=>a.transform[4]-b.transform[4]).map(item=>item.str.trim()).filter(Boolean);if(values.length>=2)rows.push(values);});}if(rows.length<2)throw new Error('El PDF no contiene una tabla de productos legible.');const headers=rows.shift().map(value=>String(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,'_'));return rows.map(values=>Object.fromEntries(headers.map((header,index)=>[header,values[index]||''])));}
function showImportPreview(result){$('.import-preview').innerHTML=`<p>${result.rows.length} filas · ${result.errors.length} errores</p>${result.errors.map(error=>`<p class="danger-text">${error}</p>`).join('')}`;const button=$('[data-action="confirm-import"]');button.disabled=Boolean(result.errors.length||!result.rows.length);button.dataset.rows=JSON.stringify(result.rows);}
function previewImport(){const result=importPreview(store.collection,$('.import-text').value);showImportPreview(result);}
async function confirmImport(){
	const button=$('[data-action="confirm-import"]');
	if(!button||button.disabled)return;
	button.disabled=true;
	try{
		const rows=JSON.parse(button.dataset.rows||'[]');
		const fingerprint=JSON.stringify(rows);
		if(!pendingProductImport||pendingProductImport.fingerprint!==fingerprint){
			const draftState=structuredClone(store.collection);
			const products=importProducts(draftState,rows);
			products.forEach(product=>draftState.stores.forEach(storeItem=>ensureInventoryEntry(draftState,product.id,storeItem.id)));
			pendingProductImport={
				fingerprint,
				draftState,
				products,
				requestIds:new Map(products.map(product=>[String(product.id),`product-import-${globalThis.crypto?.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random()}`}`])),
			};
		}
		if(isStaticDeployment()){
			await saveState(pendingProductImport.draftState);
			store.state=pendingProductImport.draftState;
		}else{
			for(const product of pendingProductImport.products){
				const requestId=pendingProductImport.requestIds.get(String(product.id));
				const result=await persistCatalogRecord('/api/catalog/product',{...product,id:product.id,salePrice:product.salePrice||product.price,taxRate:product.iva||0},'POST',requestId);
				if(result?.ok!==true)throw new Error(`El servidor no confirmo el producto ${product.code}.`);
			}
			store.state=pendingProductImport.draftState;
			const remote=await hydrateState();
			if(remote){store.state=remote;await hydrateCatalog(store.state);}
		}
		const importedCount=pendingProductImport.products.length;
		pendingProductImport=null;
		$('#modal-root').innerHTML='';
		render();
		showToast(`${importedCount} productos importados.`);
	}catch(error){
		showToast(error.message,'error');
		button.disabled=false;
	}
}
function addProduct(productId){ const product=store.collection.products.find(item=>item.id===productId); const row=product&&inventoryEntry(store.collection,product.id,state.storeId); if(!product||!row||row.quantity<=0)return showToast('El producto no tiene stock en este local.','error'); const item=state.cart.find(entry=>entry.id===product.id); if(item)item.quantity=Math.min(row.quantity,item.quantity+1); else {const currentPrice=Number(product.salePrice??product.price??0);state.cart.push({...product,stock:row.quantity,priceLista:currentPrice,priceVenta:currentPrice,quantity:1,quantityInvalid:false});} render(); }
async function finishSaleLegacy(){
	if(!state.storeId)return showToast('Selecciona un local.','error');
	if(!state.cart.length)return showToast('Agrega al menos un producto.','error');
	if(!state.customerId)return showToast('Selecciona un cliente.','error');
	const previousState=structuredClone(store.state);
	try{
		runTransaction(store.collection,()=>{
			state.cart.forEach(item=>{
				const row=inventoryEntry(store.collection,item.id,state.storeId);
				if(!row||item.quantityInvalid||item.quantity<=0||item.quantity>row.quantity)throw new Error(`Stock insuficiente en este local para ${item.name}.`);
				if(item.priceVenta<item.minimumPrice)throw new Error(`Precio minimo autorizado: ${money(item.minimumPrice)}.`);
			});
			const sale={id:generateId('VEN',store.collection.sales),invoiceId:generateId('FAC',store.collection.sales),customerId:state.customerId,customer:store.collection.customers.find(item=>item.id===state.customerId)?.name||'Cliente contado',storeId:state.storeId,items:state.cart.map(item=>({productId:item.id,quantity:item.quantity,priceLista:item.priceLista,priceVenta:item.priceVenta})),transport:state.transport,transportDestination:state.transportDestination,transportNote:state.transportNote,paymentMethod:state.payment,total:cartTotal(state.cart,state.transport),date:new Date().toISOString(),status:state.payment==='Apartado'?'Apartado':'Completada'};
			store.collection.sales.push(sale);
			if(state.payment==='Apartado')createApartado(store.collection,sale,Number($('[data-apartado-initial]')?.value||0),'Efectivo');
			else decreaseSaleInventory(store.collection,sale);
			if(state.payment.toLowerCase().includes('intern')){
				const credit={id:generateId('CR',store.collection.credits),customerId:sale.customerId,saleId:sale.id,total:sale.total,originalAmount:sale.total,initial:0,downPayment:0,paid:0,financedAmount:sale.total,installmentsCount:6,installmentAmount:Math.ceil(sale.total/6),next:'Pendiente',date:'Ahora',status:'Al dia'};
				store.add('credits',credit,{persist:false});
				store.add('installments',{id:generateId('CUO',store.collection.installments),creditId:credit.id,number:1,dueDate:'Pendiente',amount:credit.installmentAmount,paidAmount:0,status:'Pendiente'},{persist:false});
			}
			store.collection.auditLog.push({id:generateId('AUD',store.collection.auditLog),date:new Date().toISOString(),userId:'USR-00001',action:'Crear venta',saleId:sale.id,storeId:state.storeId});
		});
		await store.save({notify:false});
		state.cart=[];
		showToast('Venta creada y stock actualizado.');
		render();
	}catch(error){
		store.state=previousState;
		showToast(error.message,'error');
	}
}
async function finishSale(){
	if(saleSubmissionInFlight)return;
	saleSubmissionInFlight=true;
	const submitButton=$('[data-action="finish-sale"]');
	if(submitButton)submitButton.disabled=true;
	let salePayload;
	let createdSale;
	let submittedTotal=0;
	try {
		if(!state.storeId)throw new Error('Selecciona un local.');
		if(!state.cart.length)throw new Error('Agrega al menos un producto.');
		if(!state.customerId)throw new Error('Selecciona un cliente.');
		const selectedCustomer=store.collection.customers.find(customer=>String(customer.id)===String(state.customerId));
		const saleTotal=cartTotal(state.cart,state.transport);
		submittedTotal=saleTotal;
		const mixedAmount=Number(state.sistecreditoMixedAmount||0);
		if(state.payment==='Mixto'&&!sistecreditoLedgerEnabled)throw new Error('El servidor aún no está actualizado para registrar pagos mixtos Sistecrédito. Actualiza y reinicia el servidor ERP antes de usar esta opción.');
		if(state.payment==='Mixto'&&(!Number.isSafeInteger(mixedAmount)||mixedAmount<=0||mixedAmount>=saleTotal))throw new Error('Ingresa un valor Sistecrédito válido y deja un saldo positivo para el otro medio de pago.');
		const sistecreditoAmount=state.payment==='Sistecrédito'?saleTotal:state.payment==='Mixto'?mixedAmount:null;
		const salePaymentMethod=state.payment==='Mixto'?`Mixto (Sistecrédito + ${state.mixedOtherMethod})`:state.payment;
		salePayload={
			storeId:state.storeId,
			customerId:state.customerId,
			customer:selectedCustomer?.name||selectedCustomer?.customer||'',
			invoiceNumber:$('[data-physical-invoice]')?.value.trim()||'',
			documentType:$('[data-document-type]')?.value||'REMISION',
			date:$('[data-sale-date]')?.value||localDateValue(),
			paymentMethod:salePaymentMethod,
			sistecreditoAmount,
			otherPaymentMethod:state.payment==='Mixto'?state.mixedOtherMethod:'',
			items:state.cart.map(item=>({
				productId:item.id,
				quantity:Number(item.quantity||0),
				unitPrice:Number(item.priceVenta??item.price??0),
				price:Number(item.priceVenta??item.price??0),
				taxRate:Number(item.iva||item.taxRate||0)
			})),
			transport:Number(state.transport||0),
			transportDestination:state.transportDestination,
			transportNote:state.transportNote,
			creditInitial:Number($('[data-credit-initial]')?.value||0),
			creditInstallments:Number($('[data-credit-installments]')?.value||6),
			apartadoInitial:Number($('[data-apartado-initial]')?.value||0),
			tenantId:activeTenantId()
		};
		const fingerprint=JSON.stringify(salePayload);
		pendingSaleSubmission=getOrCreatePendingOperation({
			operation:'sale',
			tenantId:activeTenantId(),
			fingerprint,
			create:()=>({
				id:generateId('VEN',store.collection.sales),
				requestId:globalThis.crypto?.randomUUID?crypto.randomUUID():`sale-${Date.now()}-${Math.random()}`,
				invoiceNumber:salePayload.invoiceNumber||(isStaticDeployment()?generateId('FAC',store.collection.sales):''),
				date:salePayload.date,
			}),
		});
		salePayload.invoiceNumber=pendingSaleSubmission.invoiceNumber;
		salePayload.date=pendingSaleSubmission.date;
		salePayload.id=pendingSaleSubmission.id;
		salePayload.requestId=pendingSaleSubmission.requestId;
		if(isStaticDeployment()){
			const draftState=structuredClone(store.collection);
			const existingSale=draftState.sales.find(item=>String(item.id)===String(pendingSaleSubmission.id));
			if(existingSale){
				try{clearPendingOperation({operation:'sale',tenantId:activeTenantId(),fingerprint});}
				catch(error){console.error('[app] No se pudo limpiar la clave de la venta local confirmada:',error);}
				pendingSaleSubmission=null;
				saleSubmissionInFlight=false;
				if(submitButton?.isConnected)submitButton.disabled=false;
				$('#modal-root').innerHTML='';
				showToast('Esta venta ya se habia guardado en este dispositivo.');
				return;
			}
			const items=salePayload.items.map(item=>{
				const product=draftState.products.find(candidate=>String(candidate.id)===String(item.productId));
				const stock=inventoryEntry(draftState,item.productId,salePayload.storeId);
				if(!product||product.active===false||!stock||!Number.isSafeInteger(item.quantity)||item.quantity<=0||item.quantity>Number(stock.quantity||0))throw new Error(`Producto inactivo o stock insuficiente para ${product?.name||item.productId}.`);
				if(!Number.isSafeInteger(item.unitPrice)||item.unitPrice<=0||item.unitPrice<Number(product.minimumPrice||0))throw new Error(`Precio minimo autorizado: ${money(product.minimumPrice||0)}.`);
				return {...item,name:product.name,code:product.code,priceLista:item.unitPrice,priceVenta:item.unitPrice,subtotal:item.quantity*item.unitPrice};
			});
			const total=items.reduce((sum,item)=>sum+item.subtotal,Number(salePayload.transport||0));
			const sale={
				...salePayload,
				id:pendingSaleSubmission.id,
				invoiceId:salePayload.invoiceNumber,
				total,
				items,
				createdAt:new Date().toISOString(),
				status:String(salePayload.paymentMethod).toLowerCase().includes('apartado')?'Apartado':'Completada',
			};
			const normalizedPaymentMethod=String(salePayload.paymentMethod).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
			runTransaction(draftState,()=>{
				draftState.sales.push(sale);
				if(sale.status==='Apartado'){
					if(!Number.isFinite(salePayload.apartadoInitial)||salePayload.apartadoInitial<0||salePayload.apartadoInitial>total)throw new Error('El abono inicial del apartado no es válido.');
					createApartado(draftState,sale,salePayload.apartadoInitial,'Efectivo');
				}else{
					decreaseSaleInventory(draftState,sale);
				}
				if(salePayload.sistecreditoAmount!==null){
					draftState.sistecreditoSaleAmounts.push({id:sale.id,saleId:sale.id,type:'sale_payment',date:sale.date,amount:salePayload.sistecreditoAmount,otherPaymentMethod:salePayload.otherPaymentMethod});
				}
				if(normalizedPaymentMethod.includes('credito')&&!normalizedPaymentMethod.includes('siste')){
					const initial=salePayload.creditInitial;
					if(!Number.isFinite(initial)||initial<0||initial>total)throw new Error('La cuota inicial no puede superar el total de la venta.');
					const installmentsCount=salePayload.creditInstallments;
					if(!Number.isSafeInteger(installmentsCount)||installmentsCount<1)throw new Error('El número de cuotas no es válido.');
					const financedAmount=total-initial;
					const credit={id:generateId('CR',draftState.credits),saleId:sale.id,customerId:sale.customerId,customer:sale.customer,total,originalAmount:total,initial,downPayment:initial,paid:0,financedAmount,installmentsCount,installmentAmount:financedAmount/installmentsCount,date:sale.date,status:financedAmount?'Al dia':'Saldado',storeId:sale.storeId,items};
					draftState.credits.push(credit);
					draftState.installments.push({id:generateId('CUO',draftState.installments),creditId:credit.id,number:1,dueDate:'Pendiente',amount:financedAmount,paidAmount:0,status:financedAmount?'Pendiente':'Pagada'});
				}
				draftState.auditLog.push({id:generateId('AUD',draftState.auditLog),date:new Date().toISOString(),userId:'USR-00001',action:'Crear venta',saleId:sale.id,storeId:sale.storeId});
			});
			await saveState(draftState);
			store.state=draftState;
			try{clearPendingOperation({operation:'sale',tenantId:activeTenantId(),fingerprint});}
			catch(error){console.error('[app] No se pudo limpiar la clave de la venta local confirmada:',error);}
			pendingSaleSubmission=null;
			state.cart=[];
			state.customerId='';
			state.payment='Efectivo';
			state.sistecreditoMixedAmount=0;
			state.mixedOtherMethod='Efectivo';
			state.transport=0;
			state.transportDestination='';
			state.transportNote='';
			saleSubmissionInFlight=false;
			if(currentRoute()==='facturacion')render();
			else if(currentRoute()==='ventas')applySalesFilters();
			showToast('Venta guardada en este dispositivo.');
			return;
		}
		createdSale=await api.post('/api/catalog/sale',salePayload,{headers:{'X-Tenant-ID':activeTenantId(),'Idempotency-Key':salePayload.requestId}});
	}catch(error){
		saleSubmissionInFlight=false;
		if(submitButton?.isConnected)submitButton.disabled=false;
		showToast(error.message,'error');
		return;
	}
	try{clearPendingOperation({operation:'sale',tenantId:activeTenantId(),fingerprint:pendingSaleSubmission.fingerprint});}
	catch(error){console.error('[app] No se pudo limpiar la clave de la venta confirmada:',error);}
	pendingSaleSubmission=null;
	const registeredSale={
		...salePayload,
		...createdSale,
		id:String(createdSale.id??salePayload.id),
		total:Number(createdSale.total??submittedTotal),
		date:salePayload.date,
		status:'Completada'
	};
	store.collection.sales=upsertSaleRecord(store.collection.sales,registeredSale);
	if(salePayload.sistecreditoAmount!==null){
		const amountRecord={id:registeredSale.id,saleId:registeredSale.id,type:'sale_payment',date:salePayload.date,amount:salePayload.sistecreditoAmount,otherPaymentMethod:salePayload.otherPaymentMethod};
		store.collection.sistecreditoSaleAmounts=[...(store.collection.sistecreditoSaleAmounts||[]).filter(item=>String(item.saleId||item.id)!==registeredSale.id),amountRecord];
	}
	state.cart=[];
	state.customerId='';
	state.payment='Efectivo';
	state.sistecreditoMixedAmount=0;
	state.mixedOtherMethod='Efectivo';
	state.transport=0;
	state.transportDestination='';
	state.transportNote='';
	saleSubmissionInFlight=false;
	if(currentRoute()==='facturacion')render();
	else if(currentRoute()==='ventas')applySalesFilters();
	const saleWarnings=[];
	try{await registerTalonarioSale(createdSale.talonario);}
	catch(error){console.error('La venta se registro, pero no se pudo guardar la actualizacion del talonario:',error);saleWarnings.push('no se pudo guardar la actualizacion local del talonario.');}
	try{
		await hydrateCatalog(store.state,false,true);
		if(currentRoute()==='ventas')applySalesFilters();
	}catch(error){
		console.warn('La venta se registro, pero no se pudo actualizar el catalogo de ventas:',error.message);
		saleWarnings.push('no se pudo actualizar la lista local de ventas.');
	}
	showToast(`Venta registrada correctamente con el backend transaccional.${saleWarnings.length?` Aviso: ${saleWarnings.join(' ')}`:''}`,saleWarnings.length?'info':'success');
}
function transferField(name){return document.querySelector(`.transfer-modal [data-transfer-${name}]`);} function updateTransferAvailability(){const row=inventoryEntry(store.collection,transferField('product')?.value,transferField('origin')?.value);document.querySelector('[data-transfer-origin-stock]')?.replaceChildren(String(row?.quantity||0));} function openTransfer(){transferDraft.length=0;transferRequestId=globalThis.crypto?.randomUUID?crypto.randomUUID():`transfer-${Date.now()}-${Math.random()}`;$('#modal-root').innerHTML=transferModal(store.collection);$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';const origin=transferField('origin');if(origin)origin.value=state.storeId;updateTransferAvailability();} function addTransferItem(){const origin=transferField('origin').value,destination=transferField('destination').value,productId=transferField('product').value,quantity=Number(transferField('quantity').value),row=inventoryEntry(store.collection,productId,origin);if(origin===destination)return showToast('El origen y destino deben ser diferentes.','error');if(!row||quantity<=0||quantity>row.quantity)return showToast('La cantidad supera el stock disponible.','error');transferDraft.push({productId,quantity});$('#transfer-items').innerHTML=transferDraft.map(item=>`<p>${store.collection.products.find(product=>product.id===item.productId)?.name} · ${item.quantity} unidades</p>`).join('');}
document.addEventListener('click',async event=>{const action=event.target.closest('[data-action]')?.dataset.action;if(action==='new-sale')location.hash='#facturacion';else if(action==='new-store')openStoreModal();else if(action==='edit-store')openStoreModal(event.target.closest('[data-store-id]')?.dataset.storeId);else if(action==='local-detail')showStoreDetail(event.target.closest('[data-store-id]')?.dataset.storeId);else if(action==='local-inventory'){const storeId=event.target.closest('[data-store-id]')?.dataset.storeId;if(storeId){state.storeId=storeId;location.hash='#inventario';render();}}else if(action==='local-transfer'){const storeId=event.target.closest('[data-store-id]')?.dataset.storeId;if(storeId){state.storeId=storeId;openTransfer();}}else if(action==='adjust-inventory')openAdjustment(event.target.closest('[data-product-id]')?.dataset.productId,event.target.closest('[data-store-id]')?.dataset.storeId);else if(action==='new-product')openProductEditor();else if(action==='edit-product'){const product=store.collection.products.find(item=>item.id===event.target.closest('[data-product-id]')?.dataset.productId);openProductEditor(product?.id);}else if(action==='toggle-product'){const product=store.collection.products.find(item=>item.id===event.target.closest('[data-product-id]')?.dataset.productId);if(product){const active=product.active;setProductActive(store.collection,product.id,product.active===false);try{await store.save({notify:false});render();}catch(error){product.active=active;render();showToast(error.message,'error');}}}else if(action==='new-supplier')openSupplierModal();else if(action==='edit-supplier')openSupplierModal(event.target.closest('[data-supplier-id]')?.dataset.supplierId);else if(action==='toggle-supplier'){const supplier=store.collection.suppliers.find(item=>item.id===event.target.closest('[data-supplier-id]')?.dataset.supplierId);if(supplier){const active=supplier.active;supplier.active=supplier.active===false;try{await store.save({notify:false});render();}catch(error){supplier.active=active;render();showToast(error.message,'error');}}}else if(action==='product-detail'){const id=event.target.closest('[data-product-id]')?.dataset.productId;$('#modal-root').innerHTML=productDetail(store.collection,id);$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';}else if(action==='import-products')openImportModal();else if(action==='preview-import')previewImport();else if(action==='confirm-import')confirmImport();else if(action==='new-customer')openModal('customer');else if(action==='edit-customer')openModal('customer',event.target.closest('[data-customer-id]')?.dataset.customerId);else if(['new-credit','new-expense','new-fuel','new-user'].includes(action))openModal(action.replace('new-',''));else if(action==='finish-sale')finishSaleLegacy();else if(action==='cancel-invoice'){state.cart=[];render();}else if(action==='add-product')addProduct(event.target.closest('[data-product-id]')?.dataset.productId);else if(action==='new-transfer')openTransfer();else if(action==='payment')showToast('Registra abonos desde el modulo de cartera.','info');if(event.target.dataset.productId&&!action)addProduct(event.target.dataset.productId);if(event.target.dataset.customerId&&!['edit-customer','view-customer','delete-customer'].includes(action)){state.customerId=event.target.dataset.customerId;render();}if(event.target.dataset.payment){state.payment=event.target.dataset.payment;render();}if(event.target.closest('[data-transfer-add]'))addTransferItem();});
document.addEventListener('click',event=>{if(event.target.dataset.remove){state.cart=state.cart.filter(item=>String(item.id)!==event.target.dataset.remove);render();}if(event.target.dataset.increase){const item=state.cart.find(entry=>entry.id===event.target.dataset.increase);const row=item&&inventoryEntry(store.collection,item.id,state.storeId);if(item&&row)item.quantity=Math.min(row.quantity,item.quantity+1);render();}if(event.target.dataset.decrease){const item=state.cart.find(entry=>entry.id===event.target.dataset.decrease);if(item)item.quantity=Math.max(1,item.quantity-1);render();}});
document.addEventListener('input',event=>{if(event.target.id==='billing-product'){const available=document.querySelector('[data-billing-available]')?.checked!==false;$('#product-results').innerHTML=productResults(store.collection.products,state.storeId,store.collection,event.target.value,available);}if(event.target.id==='customer-search')$('#customer-results').innerHTML=customerResults(store.collection.customers.filter(item=>`${item.name} ${item.document} ${item.phone} ${item.id}`.toLowerCase().includes(event.target.value.toLowerCase())),state.customerId);if(event.target.matches('[data-filter="products"]'))updateProductViewState();if(event.target.dataset.quantity){const item=state.cart.find(entry=>String(entry.id)===event.target.dataset.quantity);const row=item&&inventoryEntry(store.collection,item.id,state.storeId);const requested=Number(event.target.value)||0;if(item&&row){item.quantity=Math.max(1,requested);item.quantityInvalid=requested>row.quantity;if(item.quantityInvalid)showToast('Stock insuficiente en este local.','error');render();}}if(event.target.dataset.price){const item=state.cart.find(entry=>String(entry.id)===event.target.dataset.price);if(item)item.priceVenta=Math.max(item.minimumPrice,Number(event.target.value)||0);}});
document.addEventListener('input',event=>{
	if(!event.target.matches('[data-sistecredito-mixed-amount]'))return;
	state.sistecreditoMixedAmount=Number(event.target.value);
	const total=cartTotal(state.cart,state.transport);
	const remaining=Math.max(0,total-(Number.isFinite(state.sistecreditoMixedAmount)?state.sistecreditoMixedAmount:0));
	const preview=event.target.closest('.credit-flow')?.querySelector('[data-mixed-other-amount]');
	if(preview)preview.textContent=money(remaining);
});
document.addEventListener('change',event=>{
	if(event.target.matches('[data-mixed-other-method]'))state.mixedOtherMethod=event.target.value;
});
document.addEventListener('input',event=>{
	const input=event.target.closest('#customer-search,#billing-product');
	if(!input)return;
	const wrapper=input.closest('.billing-search');
	const query=input.value.trim();
	wrapper?.querySelector('.billing-suggestions')?.classList.toggle('is-open',Boolean(query));
	input.setAttribute('aria-expanded',String(Boolean(query)));
});
document.addEventListener('click',event=>{
	if(event.target.closest('.billing-search'))return;
	document.querySelectorAll('.billing-search .billing-suggestions.is-open').forEach(list=>list.classList.remove('is-open'));
	document.querySelectorAll('#customer-search,#billing-product').forEach(input=>input.setAttribute('aria-expanded','false'));
});
document.addEventListener('keydown',event=>{
	if(event.key!=='Escape'||!event.target.matches('#customer-search,#billing-product'))return;
	const wrapper=event.target.closest('.billing-search');
	wrapper?.querySelector('.billing-suggestions')?.classList.remove('is-open');
	event.target.setAttribute('aria-expanded','false');
});
document.addEventListener('change',event=>{if(!event.target.matches('[data-billing-available]'))return;const query=document.querySelector('#billing-product')?.value||'';$('#product-results').innerHTML=productResults(store.collection.products,state.storeId,store.collection,query,event.target.checked);});
document.addEventListener('change',event=>{if(event.target.matches('#active-store-selector')){setActiveStore(event.target.value);return;}if(event.target.matches('[data-sale-store]')){setActiveStore(event.target.value);return;}if(event.target.matches('[data-price],[data-transport-value]')){if(event.target.dataset.transportValue!==undefined)state.transport=Math.max(0,Number(event.target.value)||0);render();}if(event.target.matches('[data-inventory-store],[data-inventory-category],[data-inventory-status],[data-inventory-sort]')){const storeId=$('[data-inventory-store]')?.value||'all',query=$('[data-filter="inventory"]')?.value.toLowerCase()||'',category=$('[data-inventory-category]')?.value||'all',status=$('[data-inventory-status]')?.value||'all',sort=$('[data-inventory-sort]')?.value||'name';$('#inventory-content').innerHTML=inventoryContent(store.collection,storeId,query,category,status,sort);}if(event.target.matches('[data-transfer-origin],[data-transfer-product]'))updateTransferAvailability();if(event.target.id==='dark-mode'){document.body.classList.toggle('dark',event.target.checked);localStorage.setItem('famimuebles-theme',event.target.checked?'dark':'light');}});
document.addEventListener('change',event=>{if(event.target.matches('[data-talonario-filter]')){setTalonarioFilters({[event.target.dataset.talonarioFilter]:event.target.value});render();}});
document.addEventListener('input',event=>{if(event.target.matches('[data-talonario-filter="query"]')){setTalonarioFilters({query:event.target.value});render();}});
function updateSalesViewState(){
	salesViewState={query:$('[data-filter="sales"]')?.value.trim()||'',store:$('[data-sales-store]')?.value||'all',month:$('[data-sales-month]')?.value||'',seller:$('[data-sales-seller]')?.value||'all',version:salesViewState.version+1};
	applySalesFilters();
}
document.addEventListener('input',event=>{if(event.target.matches('[data-filter="sales"]'))updateSalesViewState();});
document.addEventListener('change',event=>{if(event.target.matches('[data-sales-store],[data-sales-month],[data-sales-seller]'))updateSalesViewState();});
function updateProductViewState(){productViewState={query:$('[data-filter="products"]')?.value||'',store:$('[data-product-store]')?.value||'all',active:$('[data-product-active]')?.value||'all',version:productViewState.version+1};productPage=1;refreshProducts();}
function updateRentabilidadViewState(){
	rentabilidadViewState = {
		code:$('[data-rentabilidad-code]')?.value || '',
		name:$('[data-rentabilidad-name]')?.value || '',
		reference:$('[data-rentabilidad-reference]')?.value || '',
		store:$('[data-rentabilidad-store]')?.value || 'all',
		category:$('[data-rentabilidad-category]')?.value || 'all',
		active:$('[data-rentabilidad-active]')?.value || 'all',
		stock:$('[data-rentabilidad-stock]')?.value || 'all',
		belowCost:Boolean($('[data-rentabilidad-below-cost]')?.checked),
		belowMinimum:Boolean($('[data-rentabilidad-below-minimum]')?.checked),
		noPurchaseHistory:Boolean($('[data-rentabilidad-no-purchases]')?.checked),
		selectedProductIds:[...rentabilidadSelectedProductIds]
	};
	const results=$('#rentabilidad-results');
	if(results)results.innerHTML=renderRentabilidadResults(store.collection,rentabilidadViewState);
}
function refreshRentabilidadSelection(){
	rentabilidadViewState.selectedProductIds=[...rentabilidadSelectedProductIds];
	const results=$('#rentabilidad-results');
	if(results)results.innerHTML=renderRentabilidadResults(store.collection,rentabilidadViewState);
}
document.addEventListener('change',event=>{
	const productCheckbox=event.target.closest('[data-rentabilidad-select-product]');
	if(productCheckbox){
		const id=String(productCheckbox.value);
		if(productCheckbox.checked)rentabilidadSelectedProductIds.add(id);
		else rentabilidadSelectedProductIds.delete(id);
		refreshRentabilidadSelection();
		return;
	}
	if(event.target.matches('[data-rentabilidad-select-visible]')){
		document.querySelectorAll('[data-rentabilidad-select-product]').forEach(checkbox=>{
			if(event.target.checked)rentabilidadSelectedProductIds.add(String(checkbox.value));
			else rentabilidadSelectedProductIds.delete(String(checkbox.value));
		});
		refreshRentabilidadSelection();
	}
});
function rentabilidadCsvContent(headers,rows){
	const encode=value=>{
		let text=value===null||value===undefined?'':String(value);
		if(typeof value==='string'&&/^\s*[=+\-@]/.test(text))text=`\t${text}`;
		return /[;"\r\n]/.test(text)?`"${text.replaceAll('"','""')}"`:text;
	};
	return `\uFEFF${[headers,...rows.map(row=>headers.map(header=>row[header]))].map(row=>row.map(encode).join(';')).join('\r\n')}`;
}
function downloadRentabilidadText(content,mimeType,filename){
	const blob=new Blob([content],{type:mimeType});
	const url=URL.createObjectURL(blob);
	const link=document.createElement('a');
	link.href=url;
	link.download=filename;
	document.body.append(link);
	link.click();
	link.remove();
	window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function downloadRentabilidadWorkbook(rows,headers,filename,sheetName='Rentabilidad'){
	const xlsx=globalThis.XLSX;
	if(!xlsx?.utils?.aoa_to_sheet||!xlsx?.writeFile)throw new Error('La biblioteca Excel no está disponible. Recarga el ERP e intenta nuevamente.');
	const sheet=xlsx.utils.aoa_to_sheet([headers,...rows.map(row=>headers.map(header=>row[header]??''))]);
	sheet['!cols']=headers.map(header=>({wch:Math.min(38,Math.max(14,header.length+2))}));
	headers.forEach((header,columnIndex)=>{
		const format=header.includes('(COP)')||header==='Margen estimado (COP)'
			?'$ #,##0'
			:header==='Margen estimado (%)'?'0.0"%"':'';
		if(!format)return;
		for(let rowIndex=1;rowIndex<=rows.length;rowIndex+=1){
			const cell=xlsx.utils.encode_cell({r:rowIndex,c:columnIndex});
			if(sheet[cell]&&typeof sheet[cell].v==='number')sheet[cell].z=format;
		}
	});
	const workbook=xlsx.utils.book_new();
	xlsx.utils.book_append_sheet(workbook,sheet,sheetName);
	xlsx.writeFile(workbook,filename);
}
function exportRentabilidadPrices(format,filtered){
	const rows=rentabilidadExportRows(store.collection,rentabilidadViewState,filtered);
	if(!rows.length)return showToast('No hay productos para exportar con el alcance seleccionado.','info');
	const headers=Object.keys(rows[0]);
	const scope=filtered?'filtrados':'completo';
	const date=new Date().toISOString().slice(0,10);
	const filename=`rentabilidad-${scope}-${date}.${format}`;
	try{
		if(format==='csv')downloadRentabilidadText(rentabilidadCsvContent(headers,rows),'text/csv;charset=utf-8',filename);
		else if(format==='xlsx')downloadRentabilidadWorkbook(rows,headers,filename);
		else throw new Error('Formato de exportación no soportado.');
		showToast(`${rows.length} productos exportados correctamente.`);
	}catch(error){showToast(error.message,'error');}
}
function downloadRentabilidadTemplate(format){
	const rows=rentabilidadPriceTemplateRows(store.collection);
	const headers=['codigo','nombre','precio'];
	const date=new Date().toISOString().slice(0,10);
	try{
		if(format==='csv')downloadRentabilidadText(rentabilidadCsvContent(headers,rows),'text/csv;charset=utf-8',`plantilla-precios-rentabilidad-${date}.csv`);
		else if(format==='xlsx')downloadRentabilidadWorkbook(rows,headers,`plantilla-precios-rentabilidad-${date}.xlsx`,'Plantilla');
		else throw new Error('Formato de plantilla no soportado.');
		showToast(`Plantilla generada con ${rows.length} productos.`);
	}catch(error){showToast(error.message,'error');}
}
async function persistRentabilidadPricePlan(plan,operationType='masiva'){
	if(!canPerform('Productos','edit')){
		return {
			updated:[],
			notUpdated:plan.map(item=>({id:String(item.product.id),code:item.product.code||item.product.id,name:item.product.name,reason:'No tienes permiso para editar precios.'})),
			errorMessage:'No tienes permiso para editar precios.',
			succeeded:false,
		};
	}
	const eligible=plan.filter(item=>item.eligible);
	const blocked=plan.filter(item=>!item.eligible).map(item=>({
		id:String(item.product.id),code:item.product.code||item.product.id,name:item.product.name,reason:item.reason,
	}));
	const productById=new Map(plan.map(item=>[String(item.product.id),item.product]));
	const withProductDetails=items=>items.map(item=>{
		const product=productById.get(String(item.id));
		return {...item,code:product?.code||item.code||item.id,name:product?.name||item.name||'Producto'};
	});
	const applyReportedUpdates=items=>items.forEach(item=>{
		const product=store.collection.products.find(candidate=>String(candidate.id)===String(item.id));
		if(!product)return;
		product.price=Number(item.salePrice);
		product.salePrice=Number(item.salePrice);
		product.updatedAt=new Date().toISOString();
	});
	if(!eligible.length)return {updated:[],notUpdated:withProductDetails(blocked),errorMessage:'No hay productos que cumplan las validaciones.',succeeded:false};
	try{
		const response=await updateProductPrices(
			eligible.map(item=>({id:String(item.product.id),salePrice:item.newPrice})),
			operationType,
		);
		if(!Array.isArray(response.updated)||!Array.isArray(response.notUpdated))throw new Error('El servidor no devolvió resultados individuales para el lote.');
		applyReportedUpdates(response.updated);
		await store.save({notify:false});
		updateRentabilidadViewState();
		return {updated:withProductDetails(response.updated),notUpdated:withProductDetails([...blocked,...response.notUpdated]),errorMessage:'',succeeded:true};
	}catch(error){
		let updated=[];
		let notUpdated=[];
		let errorMessage=error.message;
		if(Array.isArray(error.details?.notUpdated)){
			updated=Array.isArray(error.details.updated)?error.details.updated:[];
			applyReportedUpdates(updated);
			if(updated.length){
				await store.save({notify:false});
				updateRentabilidadViewState();
			}
			notUpdated=[...blocked,...error.details.notUpdated];
		}else if(error.status>0){
			notUpdated=[...blocked,...eligible.map(item=>({
				id:String(item.product.id),
				reason:error.status>=500
					?`No se pudo confirmar el resultado del lote: ${error.message}`
					:`La API no aceptó el lote: ${error.message}`,
				...(error.status>=500?{status:'unknown'}:{}),
			}))];
		}else{
			try{
				await hydrateCatalog(store.state,false,true);
				await store.save({notify:false});
				eligible.forEach(item=>{
					const product=store.collection.products.find(candidate=>String(candidate.id)===String(item.product.id));
					const currentPrice=Number(product?.salePrice??product?.price);
					if(currentPrice===item.newPrice)updated.push({id:String(item.product.id),salePrice:item.newPrice});
					else notUpdated.push({id:String(item.product.id),reason:'El precio solicitado no aparece en el catálogo tras verificar el estado del servidor.'});
				});
				notUpdated=[...blocked,...notUpdated];
				errorMessage='Se perdió la respuesta de guardado; el resultado se contrastó con el catálogo actualizado.';
				updateRentabilidadViewState();
			}catch(reconcileError){
				notUpdated=[...blocked,...eligible.map(item=>({
					id:String(item.product.id),
					reason:`No se pudo confirmar el resultado del servidor: ${reconcileError.message}`,
					status:'unknown',
				}))];
				errorMessage='No fue posible consultar el estado final del lote. Verifica el catálogo antes de reintentar.';
			}
		}
		return {updated:withProductDetails(updated),notUpdated:withProductDetails(notUpdated),errorMessage,succeeded:false};
	}
}
function openRentabilidadBulkPriceEditor(){
	if(!canPerform('Productos','edit'))return showToast('No tienes permiso para editar precios.','error');
	const allRows=pricingAnalysis(store.collection,'all');
	const availableIds=new Set(allRows.map(row=>String(row.product.id)));
	rentabilidadSelectedProductIds=new Set([...rentabilidadSelectedProductIds].filter(id=>availableIds.has(id)));
	const selectedRows=allRows.filter(row=>rentabilidadSelectedProductIds.has(String(row.product.id)));
	if(!selectedRows.length)return showToast('Selecciona al menos un producto para editar.','error');
	if(selectedRows.length>1000)return showToast('El lote admite hasta 1.000 productos por operación. Reduce la selección y vuelve a intentar.','error');
	const root=$('#modal-root');
	root.innerHTML=renderRentabilidadBulkPriceEditor(selectedRows);
	const modal=root.querySelector('.rentabilidad-bulk-modal');
	const operation=modal.querySelector('[data-rentabilidad-bulk-operation]');
	const amountLabel=modal.querySelector('[data-rentabilidad-bulk-amount-label]');
	const amountInput=modal.querySelector('[data-rentabilidad-bulk-amount]');
	const importSection=modal.querySelector('[data-rentabilidad-bulk-import]');
	const importInput=modal.querySelector('[data-rentabilidad-bulk-import-text]');
	const fileInput=modal.querySelector('[data-rentabilidad-bulk-file]');
	const preview=modal.querySelector('[data-rentabilidad-bulk-preview]');
	const previewButton=modal.querySelector('[data-action="preview-rentabilidad-bulk-edit"]');
	const applyButton=modal.querySelector('[data-action="apply-rentabilidad-bulk-edit"]');
	const close=()=>{root.innerHTML='';document.removeEventListener('keydown',handleEscape);};
	const handleEscape=event=>{if(event.key==='Escape')close();};
	let pendingPlan=null;
	const clearPreview=()=>{
		pendingPlan=null;
		preview.innerHTML='';
		applyButton.hidden=true;
		applyButton.disabled=true;
	};
	const configureOperation=()=>{
		const isSpecific=operation.value==='specific';
		const isPercent=operation.value.endsWith('percent');
		importSection.hidden=!isSpecific;
		amountLabel.hidden=isSpecific;
		amountLabel.querySelector('span').textContent=isPercent
			?(operation.value==='increase-percent'?'Porcentaje de aumento':'Porcentaje de descuento')
			:(operation.value==='increase-fixed'?'Incremento fijo (COP)':'Descuento fijo (COP)');
		amountInput.inputMode=isPercent?'decimal':'numeric';
		amountInput.placeholder=isPercent?'Ej. 10 o 2,5':'Ej. 25000 o 25.000';
		amountInput.required=!isSpecific;
		clearPreview();
	};
	modal.querySelectorAll('[data-action="cancel-rentabilidad-bulk-edit"]').forEach(button=>button.addEventListener('click',close));
	root.querySelector('.rentabilidad-modal-backdrop').addEventListener('click',event=>{if(event.target===event.currentTarget)close();});
	document.addEventListener('keydown',handleEscape);
	operation.addEventListener('change',configureOperation);
	[amountInput,importInput].forEach(input=>input.addEventListener('input',clearPreview));
	fileInput.addEventListener('change',async()=>{
		const file=fileInput.files?.[0];
		if(!file)return;
		if(file.size>1024*1024){showToast('El archivo CSV no puede superar 1 MB.','error');fileInput.value='';return;}
		try{importInput.value=await file.text();clearPreview();}
		catch(error){showToast(`No se pudo leer el archivo: ${error.message}`,'error');}
	});
	previewButton.addEventListener('click',()=>{
		try{
			const value=operation.value==='specific'
				?parseRentabilidadPriceImport(importInput.value,selectedRows)
				:amountInput.value;
			pendingPlan=buildRentabilidadBulkPricePlan(selectedRows,operation.value,value);
			preview.innerHTML=renderRentabilidadBulkPricePreview(pendingPlan);
			const eligibleCount=pendingPlan.filter(item=>item.eligible).length;
			applyButton.textContent=`Aplicar cambios (${eligibleCount})`;
			applyButton.disabled=eligibleCount===0;
			applyButton.hidden=false;
		}catch(error){clearPreview();showToast(error.message,'error');}
	});
	applyButton.addEventListener('click',async()=>{
		if(!pendingPlan||applyButton.disabled)return;
		if(!canPerform('Productos','edit'))return showToast('No tienes permiso para editar precios.','error');
		const eligible=pendingPlan.filter(item=>item.eligible);
		if(!window.confirm(`Se actualizarán ${eligible.length} productos seleccionados. Los precios bajo costo se mostrarán como advertencia; los que estén debajo del mínimo no se modificarán. ¿Confirmas el lote?`))return;
		applyButton.disabled=true;
		previewButton.disabled=true;
		try{
			const result=await persistRentabilidadPricePlan(pendingPlan);
			if(result.succeeded){
				rentabilidadSelectedProductIds.clear();
				rentabilidadViewState.selectedProductIds=[];
				updateRentabilidadViewState();
				showToast(`${result.updated.length} productos actualizados; ${result.notUpdated.length} no actualizados.`);
			}else showToast(result.errorMessage,'error');
			preview.innerHTML=renderRentabilidadBulkPriceOutcome(result.updated,result.notUpdated,result.errorMessage);
			applyButton.hidden=true;
			previewButton.hidden=true;
		}finally{
			applyButton.disabled=false;
			previewButton.disabled=false;
		}
	});
	configureOperation();
}
function openRentabilidadPriceImport(){
	if(!canPerform('Productos','edit'))return showToast('No tienes permiso para importar precios.','error');
	const root=$('#modal-root');
	root.innerHTML=renderRentabilidadPriceImportEditor();
	const modal=root.querySelector('.rentabilidad-import-modal');
	const fileInput=modal.querySelector('[data-rentabilidad-price-import-file]');
	const fileStatus=modal.querySelector('[data-rentabilidad-import-file-status]');
	const preview=modal.querySelector('[data-rentabilidad-price-import-preview]');
	const validateButton=modal.querySelector('[data-action="validate-rentabilidad-price-import"]');
	const confirmButton=modal.querySelector('[data-action="confirm-rentabilidad-price-import"]');
	let importedRecords=null;
	let pendingPlan=null;
	const close=()=>{root.innerHTML='';document.removeEventListener('keydown',handleEscape);};
	const handleEscape=event=>{if(event.key==='Escape')close();};
	const clearPreview=()=>{
		pendingPlan=null;
		preview.innerHTML='';
		confirmButton.hidden=true;
		confirmButton.disabled=true;
	};
	modal.querySelectorAll('[data-action="cancel-rentabilidad-price-import"]').forEach(button=>button.addEventListener('click',close));
	root.querySelector('.rentabilidad-modal-backdrop').addEventListener('click',event=>{if(event.target===event.currentTarget)close();});
	document.addEventListener('keydown',handleEscape);
	fileInput.addEventListener('change',async()=>{
		importedRecords=null;
		validateButton.disabled=true;
		clearPreview();
		const file=fileInput.files?.[0];
		if(!file){
			fileStatus.textContent='Selecciona un archivo para continuar.';
			return;
		}
		if(file.size>5*1024*1024){
			fileStatus.textContent='El archivo supera el límite de 5 MB.';
			return;
		}
		try{
			if(/\.csv$|\.txt$/i.test(file.name)){
				importedRecords=parseRentabilidadPriceCsv(await file.text());
			}else if(/\.xlsx$|\.xls$/i.test(file.name)){
				const xlsx=globalThis.XLSX;
				if(!xlsx?.read||!xlsx?.utils?.sheet_to_json)throw new Error('La biblioteca Excel no está disponible. Recarga el ERP e intenta nuevamente.');
				const workbook=xlsx.read(await file.arrayBuffer(),{type:'array'});
				const firstSheet=workbook.SheetNames[0];
				if(!firstSheet)throw new Error('El libro de Excel no contiene hojas.');
				importedRecords=xlsx.utils.sheet_to_json(workbook.Sheets[firstSheet],{defval:'',raw:true});
			}else throw new Error('Selecciona un archivo CSV o Excel (.xlsx o .xls).');
			if(!importedRecords.length)throw new Error('La primera hoja del archivo no contiene filas de datos.');
			fileStatus.textContent=`${file.name} cargado (${importedRecords.length} filas). Pulsa «Validar y previsualizar»; todavía no se ha modificado ningún precio.`;
			validateButton.disabled=false;
		}catch(error){
			fileStatus.textContent=error.message;
			showToast(error.message,'error');
		}
	});
	validateButton.addEventListener('click',()=>{
		if(!importedRecords)return;
		try{
			const rows=pricingAnalysis(store.collection,'all');
			const result=parseRentabilidadPriceRecords(importedRecords,rows);
			if(result.plan.length>1000)result.errors.push('El lote admite hasta 1.000 productos por operación. Divide el archivo y vuelve a validarlo.');
			pendingPlan=result.plan;
			preview.innerHTML=renderRentabilidadPriceImportPreview(result);
			const eligibleCount=pendingPlan.filter(item=>item.eligible).length;
			confirmButton.textContent=`Confirmar actualización (${eligibleCount})`;
			confirmButton.disabled=result.errors.length>0||eligibleCount===0;
			confirmButton.hidden=false;
		}catch(error){
			clearPreview();
			preview.innerHTML=`<div class="rentabilidad-import-errors" role="alert"><strong>${error.message}</strong></div>`;
		}
	});
	confirmButton.addEventListener('click',async()=>{
		if(!pendingPlan||confirmButton.disabled)return;
		if(!canPerform('Productos','edit'))return showToast('No tienes permiso para importar precios.','error');
		const eligibleCount=pendingPlan.filter(item=>item.eligible).length;
		if(!window.confirm(`Se actualizarán ${eligibleCount} precios del archivo validado. Los productos debajo del mínimo configurado no se modificarán. ¿Confirmas la operación?`))return;
		confirmButton.disabled=true;
		validateButton.disabled=true;
		try{
			const result=await persistRentabilidadPricePlan(pendingPlan,'importacion');
			preview.innerHTML=renderRentabilidadBulkPriceOutcome(result.updated,result.notUpdated,result.errorMessage);
			confirmButton.hidden=true;
			validateButton.hidden=true;
			if(result.succeeded)showToast(`${result.updated.length} productos actualizados; ${result.notUpdated.length} no actualizados.`);
			else showToast(result.errorMessage,'error');
		}finally{
			confirmButton.disabled=false;
			validateButton.disabled=false;
		}
	});
}
function openRentabilidadPriceHistory(){
	if(!canPerform('Productos','view'))return showToast('No tienes permiso para consultar el historial de precios.','error');
	const root=$('#modal-root');
	let items=[];
	let beforeId=0;
	let hasMore=true;
	let loading=false;
	let error='';
	const close=()=>{
		root.innerHTML='';
		document.removeEventListener('keydown',handleEscape);
	};
	const handleEscape=event=>{if(event.key==='Escape')close();};
	const renderHistory=()=>{
		root.innerHTML=renderRentabilidadPriceHistory(items,{hasMore,loading,error});
		root.querySelector('[data-action="close-rentabilidad-price-history"]')?.addEventListener('click',close);
		root.querySelector('.rentabilidad-modal-backdrop')?.addEventListener('click',event=>{
			if(event.target===event.currentTarget)close();
		});
		root.querySelector('[data-action="load-more-rentabilidad-price-history"]')?.addEventListener('click',()=>loadHistory());
	};
	const loadHistory=async()=>{
		if(loading||!hasMore)return;
		if(!canPerform('Productos','view')){
			error='No tienes permiso para consultar el historial de precios.';
			hasMore=items.length===0;
			renderHistory();
			return;
		}
		loading=true;
		error='';
		renderHistory();
		try{
			const response=await getProductPriceHistory({beforeId,limit:50});
			if(!Array.isArray(response.items))throw new Error('El servidor devolvió un historial con formato inválido.');
			items=[...items,...response.items];
			beforeId=Number(response.nextBeforeId)||0;
			hasMore=Boolean(response.hasMore);
		}catch(loadError){
			error=loadError.message;
			hasMore=true;
		}finally{
			loading=false;
			renderHistory();
		}
	};
	document.addEventListener('keydown',handleEscape);
	renderHistory();
	loadHistory();
}
document.addEventListener('input',event=>{if(event.target.matches('[data-rentabilidad-code],[data-rentabilidad-name],[data-rentabilidad-reference]'))updateRentabilidadViewState();});
document.addEventListener('change',event=>{if(event.target.matches('[data-rentabilidad-store],[data-rentabilidad-category],[data-rentabilidad-active],[data-rentabilidad-stock],[data-rentabilidad-below-cost],[data-rentabilidad-below-minimum],[data-rentabilidad-no-purchases]'))updateRentabilidadViewState();});
document.addEventListener('click',event=>{
	if(!event.target.closest('[data-action="clear-rentabilidad-filters"]'))return;
	document.querySelectorAll('.rentabilidad-filters input').forEach(input=>{
		if(input.type==='checkbox')input.checked=false;
		else input.value='';
	});
	document.querySelectorAll('.rentabilidad-filters select').forEach(select=>{select.value='all';});
	updateRentabilidadViewState();
});
document.addEventListener('click',event=>{
	const actionElement=event.target.closest('[data-action]');
	const action=actionElement?.dataset.action;
	if(action==='bulk-edit-rentabilidad-prices')openRentabilidadBulkPriceEditor();
	if(action==='export-rentabilidad-prices'){
		const filtered=document.querySelector('[data-rentabilidad-export-scope]')?.value==='filtered';
		exportRentabilidadPrices(actionElement.dataset.format,filtered);
	}
	if(action==='download-rentabilidad-template')downloadRentabilidadTemplate(actionElement.dataset.format);
	if(action==='open-rentabilidad-price-import')openRentabilidadPriceImport();
	if(action==='view-rentabilidad-price-history')openRentabilidadPriceHistory();
	if(action==='clear-rentabilidad-selection'){
		rentabilidadSelectedProductIds.clear();
		refreshRentabilidadSelection();
	}
});
function filterSharedPurchases(){
	const query=$('[data-filter="purchases"]')?.value.toLowerCase()||'';
	const supplier=$('[data-purchase-supplier]')?.value||'all';
	const storeId=$('[data-purchase-store]')?.value||'all';
	const status=$('[data-purchase-status]')?.value||'all';
	const items=[...(store.collection.purchases||[]),...(store.collection.entries||[])].filter(item=>{
		const linkedPayable=(store.collection.accountsPayable||[]).find(account=>String(account.purchaseId||'')===String(item.id||''));
		const rawSupplierId=String(item.supplierId||item.supplier_id||item.proveedor_id||item.id_proveedor||'');
		const supplierByName=(store.collection.suppliers||[]).find(supplier=>String(supplier.name||'').trim().toLowerCase()===String(item.supplierName||item.supplier_name||item.empleado||'').trim().toLowerCase());
		const supplierRecord=(store.collection.suppliers||[]).find(candidate=>String(candidate.id)===rawSupplierId);
		const text=`${Object.values(item).map(value=>String(value??'')).join(' ')} ${supplierRecord?.name||supplierByName?.name||''}`.toLowerCase();
		const linkedSupplierId=linkedPayable?accountPayableSupplierKey(store.collection,linkedPayable):rawSupplierId||String(supplierByName?.id||'');
		const currentStatus=String(item.status||item.estado||'').toUpperCase();
		const statusMatches=status==='all'||currentStatus===status||(status==='RECIBIDA'&&currentStatus==='COMPLETADO'&&(item.estado||item.local||item.supplier_name));
		const rawStore=String(item.storeId||item.local_id||item.local||'');
		const matchedStore=(store.collection.stores||[]).find(candidate=>[candidate.id,candidate.code,candidate.name].some(value=>String(value||'')===rawStore));
		const purchaseStoreId=String(matchedStore?.id||rawStore);
		return text.includes(query)&&(supplier==='all'||linkedSupplierId===supplier)&&(storeId==='all'||purchaseStoreId===storeId)&&statusMatches;
	});
	if($('[data-purchase-summary]'))$('[data-purchase-summary]').innerHTML=purchaseSummary(store.collection,items);
	if($('#purchases-table'))$('#purchases-table').innerHTML=purchaseTable(store.collection,items);
}
document.addEventListener('input',event=>{if(event.target.matches('[data-filter="purchases"]'))filterSharedPurchases();});
document.addEventListener('change',event=>{if(event.target.matches('[data-purchase-supplier],[data-purchase-store],[data-purchase-status]'))filterSharedPurchases();});
document.addEventListener('input',event=>{if(event.target.matches('[data-filter="payables"]'))filterPayables();});
document.addEventListener('change',event=>{if(event.target.matches('[data-payable-status],[data-payable-supplier]'))filterPayables();});
function filterPayables(){const query=$('[data-filter="payables"]')?.value||'',status=$('[data-payable-status]')?.value||'all',supplierId=$('[data-payable-supplier]')?.value||'all';const matches=filterAccountsPayable(store.collection,{query,status,supplierId});if($('[data-payables-summary]'))$('[data-payables-summary]').innerHTML=payableSummary(matches);if($('#payables-table'))$('#payables-table').innerHTML=payableTable(store.collection,matches);}
function escapeSalesOption(value){return String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));}
function applySalesFilters(){
	const allSales=normalizeSales(store.collection.sales||store.collection.ventas||[]);
	const displaySales=salesWithAnnulledTalonarios(store.collection,allSales);
	const users=store.collection.users||[];
	const sellerValues=salesSellers(allSales,users);
	const sellerSelect=$('[data-sales-seller]');
	if(sellerSelect)sellerSelect.innerHTML='<option value="all">Todos los usuarios</option>'+sellerValues.map(seller=>`<option value="${escapeSalesOption(seller.value)}">${escapeSalesOption(seller.name)}</option>`).join('');
	if(sellerSelect){sellerSelect.value=salesViewState.seller;if(sellerSelect.value!==salesViewState.seller)salesViewState.seller='all';}
	const sales=filterSales(displaySales,{...salesViewState,stores:store.collection.stores,users}).sort((left,right)=>{
		const leftTime=saleTimestamp(left.date);
		const rightTime=saleTimestamp(right.date);
		return rightTime-leftTime;
	});
	if($('[data-sales-store]'))$('[data-sales-store]').value=salesViewState.store;
	if($('[data-sales-month]'))$('[data-sales-month]').value=salesViewState.month;
	if($('[data-filter="sales"]'))$('[data-filter="sales"]').value=salesViewState.query;
	if($('[data-sales-summary]'))$('[data-sales-summary]').innerHTML=salesSummary(sales);
	if($('[data-sales-table]'))$('[data-sales-table]').innerHTML=salesTable(store.collection,sales);
}
async function readAttachment(file){if(!file)return null;if(file.size>5*1024*1024)throw new Error('El soporte no puede superar 5 MB.');return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve({name:file.name,type:file.type,data:reader.result});reader.onerror=()=>reject(new Error('No se pudo leer el soporte.'));reader.readAsDataURL(file);});}
function externalPayableModal(){const stores=store.collection.stores.map(item=>`<option value="${item.id}">${item.name}</option>`).join('');$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="external-payable-form"><button type="button" class="modal-close">×</button><p class="eyebrow">FINANZAS</p><h2>Registrar factura pendiente</h2><p class="muted">Esta carga no recibe mercancía ni modifica el inventario.</p><label class="input-label">Tipo<select class="field" name="type" required><option value="SERVICIO">Servicio (luz, internet, etc.)</option><option value="GASTO">Gasto (pendones, publicidad, etc.)</option><option value="MERCANCIA_EXISTENTE">Mercancía ya registrada en inventario</option></select></label><label class="input-label">Proveedor / acreedor<input class="field" name="supplierName" required></label><label class="input-label">Número de factura o referencia<input class="field" name="invoiceNumber" required></label><label class="input-label">Valor total<input class="field" name="totalAmount" type="number" min="1" step="0.01" required></label><label class="input-label">Fecha de emisión<input class="field" name="issueDate" type="date" value="${new Date().toISOString().slice(0,10)}" required></label><label class="input-label">Fecha límite de pago<input class="field" name="dueDate" type="date" required></label><label class="input-label">Local<select class="field" name="storeId"><option value="">Sin local / empresa</option>${stores}</select></label><label class="input-label">Descripción<textarea class="field" name="description" rows="3" required></textarea></label><label class="input-label">Soporte de la factura<input class="field" name="attachment" type="file" accept="image/*,.pdf"></label><button class="primary wide">Guardar cuenta por pagar</button></form></div>`;$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';$('#external-payable-form').onsubmit=async event=>{event.preventDefault();const form=event.target;const button=form.querySelector('button.primary');button.disabled=true;try{const values=Object.fromEntries(new FormData(form));const attachment=await readAttachment(form.elements.attachment.files[0]);const account={id:generateId('CXP',store.collection.accountsPayable||[]),supplierId:`EXT-${Date.now()}`,supplierName:String(values.supplierName).trim(),invoiceNumber:String(values.invoiceNumber).trim(),type:values.type,description:String(values.description).trim(),storeId:values.storeId||'',issueDate:values.issueDate,dueDate:values.dueDate,totalAmount:Number(values.totalAmount),paidAmount:0,balance:Number(values.totalAmount),status:'PENDIENTE',paymentTerms:'Credito',noInventory:true,source:'external-invoice',attachment,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};if(!Number.isFinite(account.totalAmount)||account.totalAmount<=0)throw new Error('El valor total debe ser mayor que cero.');await persistDomainRecord('accountsPayable',account);store.collection.accountsPayable.push(account);$('#modal-root').innerHTML='';render();showToast('Factura pendiente registrada sin afectar inventario.');}catch(error){showToast(error.message,'error');}finally{button.disabled=false;}};}
async function createExpenseFromPaidAccount(account,payment){if(!['SERVICIO','GASTO'].includes(String(account.type||'').toUpperCase())||account.expenseCreatedAt)return;if(!Array.isArray(store.collection.expenses))store.collection.expenses=[];const expense={id:generateId('GAS',store.collection.expenses),date:payment.date||new Date().toISOString().slice(0,10),storeId:account.storeId||'',category:String(account.type).toUpperCase()==='SERVICIO'?'Servicios':'Publicidad',description:account.description||account.invoiceNumber,amount:Number(account.totalAmount||0),paymentMethod:payment.method||'EFECTIVO',createdBy:'USR-00001',provider:account.supplierName||'',sourceAccountId:account.id};await persistDomainRecord('expenses',expense);store.collection.expenses.push(expense);account.expenseCreatedAt=new Date().toISOString();await persistDomainRecord('accountsPayable',account);}
function payablePaymentModal(accountId){
	const account=store.collection.accountsPayable.find(item=>item.id===accountId);
	if(!account)return;
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="payable-payment-form"><button type="button" class="modal-close">×</button><p class="eyebrow">FINANZAS</p><h2>Registrar pago</h2><p>Saldo: <strong>${money(calculateBalance(account))}</strong></p><label class="input-label">Fecha<input class="field" name="date" type="date" value="${new Date().toISOString().slice(0,10)}" required></label><label class="input-label">Monto<input class="field" name="amount" type="number" min="1" max="${calculateBalance(account)}" required></label><label class="input-label">Metodo<select class="field" name="method"><option>EFECTIVO</option><option>TRANSFERENCIA</option><option>CONSIGNACION</option><option>CHEQUE</option><option>OTRO</option></select></label><label class="input-label">Referencia<input class="field" name="reference" required></label><label class="input-label">Observacion<input class="field" name="note"></label><button class="primary wide">Guardar pago</button></form></div>`;
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
	$('#payable-payment-form').onsubmit=async event=>{
		event.preventDefault();
		const form=event.target;
		const button=form.querySelector('button.primary');
		button.disabled=true;
		try{
			const values=Object.fromEntries(new FormData(form));
			const payment=registerSupplierPayment(store.collection,accountId,values);
			await persistDomainRecord('supplierPayments',payment);
			await persistDomainRecord('accountsPayable',account);
			if(account.status==='PAGADA')await createExpenseFromPaidAccount(account,payment);
			await store.save({notify:false});
			$('#modal-root').innerHTML='';
			render();
			showToast(account.status==='PAGADA'&&['SERVICIO','GASTO'].includes(String(account.type||'').toUpperCase())?'Pago registrado y gasto creado.':'Pago registrado correctamente.');
		}catch(error){
			showToast(error.message,'error');
		}finally{
			button.disabled=false;
		}
	};
}
async function saveSupplierPayment(account, values, amount, reference){const payment=registerSupplierPayment(store.collection,account.id,{...values,amount,reference});await persistDomainRecord('supplierPayments',payment);await persistDomainRecord('accountsPayable',account);if(account.status==='PAGADA')await createExpenseFromPaidAccount(account,payment);return payment;}
function externalPayableModalV2(){const stores=store.collection.stores.map(item=>`<option value="${item.id}">${item.name}</option>`).join('');const suppliers=store.collection.suppliers.slice().sort((left,right)=>String(left.name).localeCompare(String(right.name),'es')).map(item=>`<option value="${item.id}">${item.name}${item.document?' · '+item.document:''}</option>`).join('');$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="external-payable-form"><button type="button" class="modal-close">×</button><p class="eyebrow">FINANZAS</p><h2>Registrar factura pendiente</h2><p class="muted">Esta factura no recibe mercancía ni modifica el inventario.</p><label class="input-label">Tipo<select class="field" name="type" required><option value="SERVICIO">Servicio</option><option value="GASTO">Gasto</option><option value="MERCANCIA_EXISTENTE">Mercancía ya registrada</option></select></label><label class="input-label">Proveedor<select class="field" name="supplierId" required><option value="">Selecciona un proveedor</option>${suppliers}</select></label><label class="input-label">Factura o referencia<input class="field" name="invoiceNumber" required></label><label class="input-label">Valor total<input class="field" name="totalAmount" type="number" min="1" step="0.01" required></label><label class="input-label">Fecha de emisión<input class="field" name="issueDate" type="date" value="${new Date().toISOString().slice(0,10)}" required></label><label class="input-label">Fecha límite de pago<input class="field" name="dueDate" type="date" required></label><label class="input-label">Local<select class="field" name="storeId"><option value="">Sin local / empresa</option>${stores}</select></label><label class="input-label">Descripción<textarea class="field" name="description" rows="3" required></textarea></label><label class="input-label">Soporte<input class="field" name="attachment" type="file" accept="image/*,.pdf"></label><button class="primary wide">Guardar cuenta por pagar</button></form></div>`;const form=$('#external-payable-form');$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';form.onsubmit=async event=>{event.preventDefault();const button=form.querySelector('button.primary');button.disabled=true;try{const values=Object.fromEntries(new FormData(form));const supplier=store.collection.suppliers.find(item=>String(item.id)===String(values.supplierId));if(!supplier)throw new Error('Selecciona un proveedor válido.');const attachment=await readAttachment(form.elements.attachment.files[0]);const account={id:generateId('CXP',store.collection.accountsPayable||[]),supplierId:supplier.id,supplierName:supplier.name,invoiceNumber:String(values.invoiceNumber).trim(),type:values.type,description:String(values.description).trim(),storeId:values.storeId||'',issueDate:values.issueDate,dueDate:values.dueDate,totalAmount:Number(values.totalAmount),paidAmount:0,balance:Number(values.totalAmount),status:'PENDIENTE',paymentTerms:'Credito',noInventory:true,source:'external-invoice',attachment,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};if(!Number.isFinite(account.totalAmount)||account.totalAmount<=0)throw new Error('El valor total debe ser mayor que cero.');await persistDomainRecord('accountsPayable',account);store.collection.accountsPayable.push(account);$('#modal-root').innerHTML='';render();showToast('Factura pendiente registrada sin afectar inventario.');}catch(error){showToast(error.message,'error');}finally{button.disabled=false;}};}
function supplierPaymentModal(){
	const suppliers=store.collection.suppliers
		.filter(supplier=>store.collection.accountsPayable.some(account=>String(account.supplierId)===String(supplier.id)&&calculateBalance(account)>0))
		.sort((left,right)=>String(left.name).localeCompare(String(right.name),'es'));
	if(!suppliers.length)return showToast('No hay proveedores con saldo pendiente.','info');
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="supplier-payment-form"><button type="button" class="modal-close">×</button><p class="eyebrow">FINANZAS</p><h2>Abonar a proveedor</h2><label class="input-label">Proveedor<select class="field" name="supplierId" required>${suppliers.map(supplier=>`<option value="${supplier.id}">${supplier.name}${supplier.document?' · '+supplier.document:''}</option>`).join('')}</select></label><div class="muted" data-supplier-balance></div><label class="input-label">Monto del abono<input class="field" name="amount" type="number" min="1" step="0.01" required></label><label class="input-label">Fecha<input class="field" name="date" type="date" value="${new Date().toISOString().slice(0,10)}" required></label><label class="input-label">Metodo<select class="field" name="method"><option>EFECTIVO</option><option>TRANSFERENCIA</option><option>CONSIGNACION</option><option>CHEQUE</option><option>OTRO</option></select></label><label class="input-label">Referencia<input class="field" name="reference" required></label><label class="input-label">Observacion<input class="field" name="note"></label><p class="muted">El abono se distribuirá entre las facturas pendientes más antiguas de este proveedor.</p><button class="primary wide">Guardar abono</button></form></div>`;
	const form=$('#supplier-payment-form');
	const updateBalance=()=>{
		const total=store.collection.accountsPayable
			.filter(account=>String(account.supplierId)===String(form.elements.supplierId.value))
			.reduce((sum,account)=>sum+calculateBalance(account),0);
		form.querySelector('[data-supplier-balance]').textContent=`Saldo pendiente: ${money(total)}`;
	};
	form.elements.supplierId.onchange=updateBalance;
	updateBalance();
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
	form.onsubmit=async event=>{
		event.preventDefault();
		const button=form.querySelector('button.primary');
		button.disabled=true;
		try{
			const values=Object.fromEntries(new FormData(form));
			let remaining=Number(values.amount);
			if(!Number.isFinite(remaining)||remaining<=0)throw new Error('El abono debe ser mayor que cero.');
			const accounts=store.collection.accountsPayable
				.filter(account=>String(account.supplierId)===String(values.supplierId)&&calculateBalance(account)>0)
				.sort((left,right)=>String(left.dueDate||left.issueDate||'').localeCompare(String(right.dueDate||right.issueDate||'')));
			const balance=accounts.reduce((sum,account)=>sum+calculateBalance(account),0);
			if(remaining>balance)throw new Error('El abono no puede superar el saldo total del proveedor.');
			for(let index=0;index<accounts.length&&remaining>0;index+=1){
				const account=accounts[index];
				const amount=Math.min(remaining,calculateBalance(account));
				await saveSupplierPayment(account,values,amount,`${values.reference}-${index+1}`);
				remaining-=amount;
			}
			await store.save({notify:false});
			$('#modal-root').innerHTML='';
			render();
			showToast('Abono distribuido entre las facturas del proveedor.');
		}catch(error){
			showToast(error.message,'error');
		}finally{
			button.disabled=false;
		}
	};
}
function showPayableDetail(accountId){$('#modal-root').innerHTML=accountsPayableDetail(store.collection,accountId);$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';}
document.addEventListener('click',async event=>{const action=event.target.closest('[data-action]')?.dataset.action;if(action==='new-external-payable')externalPayableModal();if(action==='payable-detail')showPayableDetail(event.target.closest('[data-payable-id]')?.dataset.payableId);if(action==='payable-payment')payablePaymentModal(event.target.closest('[data-payable-id]')?.dataset.payableId);if(action==='refresh-payables'){const previousState=structuredClone(store.collection);(store.collection.accountsPayable||[]).forEach(account=>updateAccountPayableStatus(store.collection,account));try{await store.save({notify:false});render();}catch(error){store.state=previousState;render();showToast(error.message,'error');}}});
document.addEventListener('input',event=>{if(event.target.matches('[data-filter="suppliers"]')){const query=event.target.value.toLowerCase();const items=supplierRecords(store.collection).filter(item=>`${item.code} ${item.name} ${item.document} ${item.contact} ${item.phone} ${item.email}`.toLowerCase().includes(query));if($('#suppliers-table'))$('#suppliers-table').innerHTML=supplierTable(store.collection,items);}});
document.addEventListener('input',event=>{if(event.target.matches('[data-filter="customers"]')){const query=event.target.value.toLocaleLowerCase();const items=(store.collection.customers||[]).filter(item=>`${item.id} ${item.name} ${item.document} ${item.phone} ${item.email}`.toLocaleLowerCase().includes(query));if($('#customers-table'))$('#customers-table').innerHTML=customerTable(items);}});
function transferSource(){return store.collection.transfers?.length ? store.collection.transfers : (store.collection.inventoryMovements||[]).filter(item=>String(item.tipo||'').toUpperCase()==='TRASLADO').map(item=>({...item,id:String(item.id),originStoreId:String(item.local_origen||''),destinationStoreId:String(item.local_destino||''),createdAt:item.fecha||item.creado_en||'',createdBy:item.usuario_id||item.empleado||'',status:String(item.estado||'RECIBIDO').toUpperCase()==='COMPLETADO'?'RECIBIDO':String(item.estado||'RECIBIDO').toUpperCase(),items:Array.isArray(item.items)&&item.items.length ? item.items : [{productId:item.codigo||'',quantity:Number(item.cantidad||0)}]}));}
function filterTransfers(){const query=$('[data-filter="transfers"]')?.value.toLocaleLowerCase()||'',origin=$('[data-transfer-origin]')?.value||'all',destination=$('[data-transfer-destination]')?.value||'all',status=$('[data-transfer-status]')?.value||'Todos',date=$('[data-transfer-date]')?.value||'';const items=transferSource().filter(item=>{const products=(item.items||[]).map(line=>`${line.productId||''} ${line.name||''}`).join(' ');const haystack=`${item.id||''} ${item.originStoreId||''} ${item.destinationStoreId||''} ${item.createdBy||''} ${item.status||''} ${products}`.toLocaleLowerCase();const created=String(item.createdAt||item.fecha||'').slice(0,10);return (!query||haystack.includes(query))&&(origin==='all'||String(item.originStoreId)===origin)&&(destination==='all'||String(item.destinationStoreId)===destination)&&(status==='Todos'||String(item.status).toUpperCase()===status)&&(date===''||created===date);});if($('#transfers-table'))$('#transfers-table').innerHTML=transferTable(store.collection,items);}
document.addEventListener('input',event=>{if(event.target.matches('[data-filter="transfers"]'))filterTransfers();});
document.addEventListener('change',event=>{if(event.target.matches('[data-transfer-origin],[data-transfer-destination],[data-transfer-status],[data-transfer-date]'))filterTransfers();});
document.addEventListener('click',event=>{
	const button=event.target.closest('[data-action]');
	if(!button)return;
	const action=button.dataset.action;
	if(action==='new-supplier')openSupplierModal();
	if(action==='new-purchase')openPurchaseModalV2();
	if(action==='add-purchase-line')addPurchaseLine();
	if(action==='purchase-detail'){
		const purchaseId=button.dataset.purchaseId;
		if(!purchaseId)return;
		$('#modal-root').innerHTML=purchaseDetail(store.collection,purchaseId);
		const closeButton=$('.modal-close');
		if(closeButton)closeButton.onclick=()=>$('#modal-root').innerHTML='';
	}
});
document.addEventListener('click',event=>{const rankingButton=event.target.closest('[data-action="seller-ranking"]');if(rankingButton){openSellerRanking();return;}if(event.target.closest('[data-action="sale-detail"]')){const saleId=event.target.closest('[data-sale-id]')?.dataset.saleId;saleDetail(saleId);decorateSaleSeller(saleId);attachSaleItemForm(saleId);$('.modal-close')?.addEventListener('click',()=>$('#modal-root').innerHTML='');}});
document.addEventListener('click',event=>{const button=event.target.closest('[data-action]');if(!button)return;const saleId=button.dataset.saleId;if(button.dataset.action==='edit-sale')openSaleEditModal(saleId);if(button.dataset.action==='delete-sale')deleteSale(saleId);});
	document.addEventListener('click',event=>{const button=event.target.closest('[data-action]');if(!button)return;const actions={
	'delete-purchase':()=>deleteLocalPurchase(button.dataset.purchaseId),
	'delete-purchase-mirror':()=>deletePurchaseMirror(button.dataset.purchaseId,button.dataset.entryId),
	'delete-transfer':()=>deleteTransferRemote(button.dataset.transferId),
	'delete-inventory':()=>deleteInventoryEntry(button.dataset.productId,button.dataset.storeId),
	'delete-customer':()=>deleteDomainRecord('customers',button.dataset.customerId,'cliente'),
	'delete-supplier':()=>deleteDomainRecord('suppliers',button.dataset.supplierId,'proveedor'),
	'delete-credit':()=>deleteDomainRecord('credits',button.dataset.creditId,'credito'),
	'delete-apartado':()=>deleteDomainRecord('apartados',button.dataset.apartadoId,'apartado'),
	'delete-expense':()=>deleteDomainRecord('expenses',button.dataset.expenseId,'gasto'),
	'edit-transfer':()=>editTransfer(button.dataset.transferId),
	'edit-credit':()=>openCreditEditModal(button.dataset.creditId),
	'edit-apartado':()=>openDomainEditModal('apartados',button.dataset.apartadoId,'apartado'),
	'edit-expense':()=>openDomainEditModal('expenses',button.dataset.expenseId,'gasto'),
	'view-customer':()=>openDomainViewModal('customers',button.dataset.customerId,'cliente'),
	'view-supplier':()=>openDomainViewModal('suppliers',button.dataset.supplierId,'proveedor'),
	'view-transfer':()=>showTransferDetail(button.dataset.transferId),
	'view-fuel':()=>openDomainViewModal('fuelRecords',button.dataset.fuelId,'registro de gasolina'),
		'view-credit':()=>showCreditDetailConsolidated(button.dataset.creditId),
	'view-apartado':()=>openDomainViewModal('apartados',button.dataset.apartadoId,'apartado'),
	'view-expense':()=>openDomainViewModal('expenses',button.dataset.expenseId,'gasto'),
	'edit-purchase':()=>{
		const purchaseId = button.dataset.purchaseId;
		if(!purchaseId)return;
		const sharedEntry=(store.collection.entries||[]).find(item=>String(item.id)===String(purchaseId));
		const purchase=sharedEntry || (store.collection.purchases||[]).find(item=>String(item.id)===String(purchaseId)) || (store.collection.entries||[]).find(item=>String(item.numero_factura || item.factura || item.compra_id || '')===String(purchaseId));
		if(!purchase)return;
		openPurchaseEditModal(purchase,sharedEntry?'entries':(store.collection.purchases||[]).some(item=>String(item.id)===String(purchaseId))?'purchases':'entries');
	}
};if(actions[button.dataset.action])actions[button.dataset.action]();});
document.addEventListener('click',event=>{const button=event.target.closest('[data-action="edit-sale"]');if(!button)return;setTimeout(()=>{const sale=store.collection.sales.find(item=>String(item.id)===String(button.dataset.saleId));const form=$('#sale-edit-modal');if(!sale||!form||form.querySelector('[name="items"]'))return;const input=document.createElement('input');input.type='hidden';input.name='items';input.value=JSON.stringify((sale.items||[]).map(item=>({productId:item.productId,quantity:Number(item.quantity||0),unitPrice:Number(item.unitPrice??item.price??0),price:Number(item.unitPrice??item.price??0),taxRate:Number(item.taxRate||0)})));form.append(input);const lines=document.createElement('div');lines.innerHTML='<h3>Productos</h3>'+((sale.items||[]).map((item,index)=>`<label class="input-label">Producto ${index+1}<select class="field" data-sale-product="${index}">${store.collection.products.map(product=>`<option value="${product.id}" ${product.id===item.productId?'selected':''}>${product.name}</option>`).join('')}</select><input class="field" type="number" min="1" value="${item.quantity}" data-sale-quantity="${index}" placeholder="Cantidad"><input class="field" type="number" min="0" value="${item.unitPrice??item.price??0}" data-sale-price="${index}" placeholder="Precio"></label>`).join(''));form.querySelector('button.primary')?.before(lines);const sync=()=>{const items=(sale.items||[]).map((item,index)=>({productId:$(`[data-sale-product="${index}"]`).value,quantity:Number($(`[data-sale-quantity="${index}"]`).value||0),unitPrice:Number($(`[data-sale-price="${index}"]`).value||0),price:Number($(`[data-sale-price="${index}"]`).value||0),taxRate:Number(item.taxRate||0)}));input.value=JSON.stringify(items);};form.addEventListener('input',sync);form.addEventListener('change',sync);},0);});
document.addEventListener('submit',async event=>{
	if(!event.target.matches('.transfer-modal'))return;
	event.preventDefault();
	if(!transferDraft.length)return showToast('Agrega al menos un producto.','error');
	const button=event.target.querySelector('button.primary');
	button.disabled=true;
	try{
		const result=await persistCatalogRecord('/api/shared-transfer',{originStoreId:transferField('origin').value,destinationStoreId:transferField('destination').value,items:transferDraft},'POST',transferRequestId);
		if(!result?.transfer||!Array.isArray(result.inventory))throw new Error('El servidor no confirmo el traslado.');
		for(const update of result.inventory){
			let row=inventoryEntry(store.collection,update.productId,update.storeId);
			if(!row){
				row={id:`TRANSFER-${result.transfer.sourceId}-${store.collection.inventoryByStore.length+1}`,productId:update.productId,storeId:update.storeId};
				store.collection.inventoryByStore.push(row);
			}
			row.quantity=Number(update.quantity);
			row.updatedAt=result.transfer.createdAt;
		}
		store.collection.transfers=(store.collection.transfers||[]).filter(item=>String(item.id)!==String(result.transfer.id));
		store.collection.transfers.push(result.transfer);
		await store.save({notify:false});
		$('#modal-root').innerHTML='';
		render();
		showToast(`Traslado ${result.transfer.id} realizado: inventario actualizado en ambos locales.`);
	}catch(error){
		button.disabled=false;
		showToast(error.message,'error');
	}
});
function addSaleItemToEditForm(form,sale){
	if(!canPerform('Ventas','edit'))return;
	const storeId=sale.storeId||sale.local_id||sale.local;
	const options=(store.collection.products||[]).map(product=>{const stock=(store.collection.inventoryByStore||[]).find(item=>String(item.productId)===String(product.id)&&String(item.storeId)===String(storeId))?.quantity??0;return `<option value="${product.id}" ${stock<=0?'disabled':''}>${product.name} · ${product.code||product.id} · Stock: ${stock}</option>`;}).join('');
	const block=document.createElement('details');
	block.innerHTML=`<summary>Agregar productos</summary><div class="sale-item-fields"><label class="input-label">Producto<select class="field" name="additionalProductId"><option value="">Seleccionar producto</option>${options}</select></label><label class="input-label">Cantidad<input class="field" name="additionalQuantity" type="number" min="1" step="1" value="1"></label><label class="input-label">Valor unitario<input class="field" name="additionalUnitPrice" type="number" min="0" step="1" value="0"></label></div>`;
	form.querySelector('button.primary')?.before(block);
	const originalSubmit=form.onsubmit;
	form.onsubmit=async event=>{
		event.preventDefault();
		const values=Object.fromEntries(new FormData(form));
		const additionalProductId=values.additionalProductId;
		const additionalQuantity=Number(values.additionalQuantity||0);
		const additionalUnitPrice=Number(values.additionalUnitPrice||0);
		const button=form.querySelector('button.primary');
		button.disabled=true;
		try{
			if(additionalProductId){
				if(!Number.isInteger(additionalQuantity)||additionalQuantity<=0||additionalUnitPrice<0)throw new Error('Producto, cantidad y valor unitario son obligatorios.');
				if(store.collection.remoteMode){
					await persistCatalogRecord('/api/catalog/sale-item',{saleId:sale.id,productId:additionalProductId,quantity:additionalQuantity,unitPrice:additionalUnitPrice,tenantId:activeTenantId()});
				}else{
					const items=JSON.parse(values.items||'[]');
					items.push({productId:additionalProductId,quantity:additionalQuantity,unitPrice:additionalUnitPrice,price:additionalUnitPrice,taxRate:0});
					form.querySelector('[name="items"]').value=JSON.stringify(items);
				}
			}
			if(store.collection.remoteMode&&additionalProductId){
			}else if(typeof originalSubmit==='function'){
				await originalSubmit(event);
				return;
			}
			const normalized=await hydrateState();
			if(normalized){store.state=normalized;await hydrateCatalog(store.state);}
		$('#modal-root').innerHTML='';render();showToast('Venta actualizada y producto agregado al inventario.');
		}catch(error){showToast(error.message,'error');button.disabled=false;}
	};
}
document.addEventListener('click',event=>{const button=event.target.closest('[data-action="edit-sale"]');if(!button)return;setTimeout(()=>{const sale=store.collection.sales.find(item=>String(item.id)===String(button.dataset.saleId));const form=$('#sale-edit-modal');if(sale&&form)addSaleItemToEditForm(form,sale);},0);});
async function changeTransfer(id, action){const transfer=store.collection.transfers.find(item=>item.id===id);if(!transfer)return;if(action==='cancel'&&transfer.status==='BORRADOR')transfer.status='CANCELADO';else if(action==='send'&&transfer.status==='BORRADOR'){try{for(const item of transfer.items)await persistCatalogRecord('/api/catalog/inventory-movement',{id:`${transfer.id}-OUT-${item.productId}`,productId:item.productId,storeId:transfer.originStoreId,quantity:item.quantity,movementType:'TRASLADO_SALIDA',referenceId:transfer.id,note:`Traslado ${transfer.id}`});transfer.status='EN_TRANSITO';transfer.sentAt=new Date().toISOString();}catch(error){showToast(error.message,'error');return;}}else if(action==='receive'&&transfer.status==='EN_TRANSITO'){try{for(const item of transfer.items)await persistCatalogRecord('/api/catalog/inventory-movement',{id:`${transfer.id}-IN-${item.productId}`,productId:item.productId,storeId:transfer.destinationStoreId,quantity:item.quantity,movementType:'TRASLADO_ENTRADA',referenceId:transfer.id,note:`Traslado ${transfer.id}`});transfer.status='RECIBIDO';transfer.receivedAt=new Date().toISOString();}catch(error){showToast(error.message,'error');return;}}else return showToast('Transicion de traslado no permitida.','error');try{await persistDomainRecord('transfers',transfer);await store.save({notify:false});render();showToast(action==='send'?'Traslado enviado y descontado en PostgreSQL.':action==='receive'?'Traslado recibido y actualizado en PostgreSQL.':'Traslado cancelado.');}catch(error){showToast(error.message,'error');}}
document.addEventListener('click',event=>{const action=event.target.closest('[data-action]')?.dataset.action;if(['transfer-send','transfer-receive','transfer-cancel'].includes(action))changeTransfer(event.target.closest('[data-transfer-id]')?.dataset.transferId,action.replace('transfer-',''));});
document.addEventListener('click',event=>{const pageAction=event.target.closest('[data-product-page]')?.dataset.productPage;if(pageAction){productPage=Math.max(1,pageAction==='next'?productPage+1:productPage-1);refreshProducts();}});
document.addEventListener('change',async event=>{const input=event.target.closest('[data-permission-index] input');if(!input)return;const row=input.closest('[data-permission-index]');const item=store.collection.permissionMatrix[Number(row.dataset.permissionIndex)];if(!item)return;const action=input.dataset.permissionAction,previous=item.actions[action];item.actions[action]=input.checked;try{await store.save({notify:false});showToast('Permiso actualizado.');}catch(error){item.actions[action]=previous;input.checked=previous;showToast(error.message,'error');}});
	document.addEventListener('input',event=>{if(event.target.matches('[data-filter="products"]'))updateProductViewState();});
document.addEventListener('change',event=>{if(event.target.matches('[data-product-store],[data-product-active]')){updateProductViewState();}});
document.addEventListener('change',event=>{if(event.target.matches('#report-store,#report-type,#report-from,#report-to')){refreshReportPreview();updateReportControls();}});
document.addEventListener('click',event=>{if(event.target.closest('[data-action="clear-product-filters"]'))clearProductFilters();});
document.addEventListener('click',async event=>{const action=event.target.closest('[data-action]')?.dataset.action;if(action==='open-notifications')openNotifications();if(action==='mark-notifications-read'){const button=event.target.closest('[data-action="mark-notifications-read"]');if(button)button.disabled=true;store.collection.notifications.forEach(item=>{item.read=true;});try{await saveState(store.state);$('#modal-root').innerHTML='';render();}catch(error){store.collection.notifications.forEach(item=>{item.read=false;});if(button)button.disabled=false;showToast(error.message,'error');}}});
document.addEventListener('click',event=>{const action=event.target.closest('[data-action]')?.dataset.action;if(action==='notification-credit')creditPaymentModal(event.target.closest('[data-credit-id]')?.dataset.creditId);if(action==='apartado-payment')apartadoPaymentModal(event.target.closest('[data-apartado-id]')?.dataset.apartadoId);});
document.addEventListener('click',event=>{if(event.target.closest('[data-action="credit-detail"]'))showCreditDetail(event.target.closest('[data-credit-id]')?.dataset.creditId);});
document.addEventListener('click',event=>{const action=event.target.closest('[data-action]')?.dataset.action;if(action==='credit-payment')creditPaymentModal(event.target.closest('[data-credit-id]')?.dataset.creditId);});
$('#user-menu').addEventListener('click',async()=>{try{await api.post('/api/auth/logout',{});}finally{localStorage.removeItem('famimuebles-auth-token');localStorage.removeItem('famimuebles-user');location.reload();}});
document.addEventListener('click',event=>{const action=event.target.closest('[data-action]')?.dataset.action;if(action==='report-generate'){if($('#report-type')?.value==='inventoryReplacement')printInventoryHandoverReport();else downloadReport(reportDefinition($('#report-type')?.value||'inventory').collection);}if(action==='report'){downloadReport(event.target.closest('[data-report-collection]')?.dataset.reportCollection||'sales');}if(action==='advanced-new'){const collection=event.target.closest('[data-collection]')?.dataset.collection;$('#modal-root').innerHTML=advancedModal(collection,store.collection);$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';}if(action==='advanced-export'){const payload=Object.fromEntries(['returns','supplierReturns','stockCounts','reservations','warranties','damagedStock','cashSessions','cashMovements','bankAccounts','customerAccounts','quotes','orders','deliveries','creditNotes'].map(key=>[key,store.collection[key]||[]]));const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));link.download='famimuebles-operaciones.json';link.click();URL.revokeObjectURL(link.href);}});
async function changeWarrantyStatus(id, action, localRecibido=''){
	if(!id)return;
	try{
		await api.post(`/api/domain/warranties/${encodeURIComponent(id)}/action`,{action,localRecibido},{headers:{'X-Tenant-ID':activeTenantId()}});
		const normalized=await hydrateState();
		if(normalized){store.state=normalized;await hydrateCatalog(store.state);await hydrateDomainCollections(store.state);}
		render();
		showToast(action==='receive'?'Garantia recibida correctamente.':'Garantia cancelada correctamente.');
	}catch(error){showToast(error.message,'error');}
}
async function showWarrantyTrace(id){
	if(!id)return;
	try{
		const payload=await api.get(`/api/domain/warranties/${encodeURIComponent(id)}/trace`,{headers:{'X-Tenant-ID':activeTenantId()},cache:'no-store'});
		const warranty=payload.warranty||{};
		const guaranteeInventory=payload.guaranteeInventory||[];
		const movements=payload.movements||[];
		const history=payload.history||[];
		const date=value=>value?new Date(value).toLocaleString('es-CO'):'-';
		const text=value=>String(value??'-');
		const emptyRows=(columns,message)=>`<tr><td colspan="${columns}" class="muted">${message}</td></tr>`;
		$('#modal-root').innerHTML=`<div class="modal-backdrop"><section class="modal"><button type="button" class="modal-close">x</button><p class="eyebrow">TRAZABILIDAD DE GARANTIA</p><h2>${text(warranty.descripcion_recibido||warranty.descripcion)}</h2><p class="muted">Garantia #${text(warranty.id)} · Codigo ${text(warranty.codigo_recibido||warranty.codigo)} · Recibida en ${text(warranty.local_recibido||'-')} el ${date(warranty.fecha_recibido||warranty.fecha)}</p><h3>Historial de la garantia</h3>${table(['Fecha','Evento','Estado','Local','Destino','Cantidad','Usuario','Observacion'],history.length?history.map(item=>`<tr><td>${date(item.fecha)}</td><td>${text(item.tipo)}</td><td>${text(item.estado)}</td><td>${text(item.local)}</td><td>${text(item.local_destino)}</td><td>${text(item.cantidad)}</td><td>${text(item.usuario)}</td><td>${text(item.observacion)}</td></tr>`):emptyRows(8,'No hay eventos registrados') )}<h3>Inventario independiente de garantias</h3>${table(['Local','Codigo','Cantidad','Actualizado'],guaranteeInventory.length?guaranteeInventory.map(item=>`<tr><td>${text(item.local)}</td><td>${text(item.codigo)}</td><td><strong>${text(item.cantidad)}</strong></td><td>${date(item.actualizado)}</td></tr>`):emptyRows(4,'No hay existencias en inventario de garantias') )}<h3>Movimientos registrados</h3>${table(['Fecha','Tipo','Origen','Destino','Cantidad','Responsable'],movements.length?movements.map(item=>`<tr><td>${date(item.fecha)}</td><td>${text(item.tipo)}</td><td>${text(item.local_origen)}</td><td>${text(item.local_destino)}</td><td>${text(item.cantidad)}</td><td>${text(item.vendedor||item.empleado)}</td></tr>`):emptyRows(6,'No hay movimientos generales relacionados') )}</section></div>`;
		$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
	}catch(error){showToast(error.message,'error');}
}
document.addEventListener('click',event=>{
	const button=event.target.closest('[data-action="warranty-receive"],[data-action="warranty-cancel"],[data-action="warranty-supplier-send"],[data-action="warranty-supplier-return"]');
	if(!button)return;
	const actionByButton={
		'warranty-receive':'receive',
		'warranty-cancel':'cancel',
		'warranty-supplier-send':'supplier-send',
		'warranty-supplier-return':'supplier-return',
	};
	const action=actionByButton[button.dataset.action];
	const confirmation={cancel:'¿Cancelar esta garantia?', 'supplier-send':'¿Enviar esta garantia al proveedor?', 'supplier-return':'¿Registrar el regreso de esta garantia desde el proveedor?'}[action];
	if(confirmation&&!window.confirm(confirmation))return;
	let localRecibido='';
	if(action==='receive'){
		localRecibido=window.prompt('Escribe el local donde se recibe la garantia:', button.closest('tr')?.querySelector('td:nth-child(4)')?.textContent?.trim()||'');
		if(localRecibido===null||!localRecibido.trim()){showToast('Debes indicar el local de recepcion.','error');return;}
	}
	button.disabled=true;
	changeWarrantyStatus(button.dataset.id,action,localRecibido.trim()).finally(()=>{button.disabled=false;});
});
document.addEventListener('click',event=>{
	const button=event.target.closest('[data-action="warranty-trace"]');
	if(button)showWarrantyTrace(button.dataset.id);
});
document.addEventListener('click',event=>{
	const button=event.target.closest('[data-action]');
	if(!button)return;
	if(button.dataset.action==='new-talonario')openTalonarioModal();
	if(button.dataset.action==='send-talonario')openTalonarioModal(button.dataset.talonarioId);
	if(button.dataset.action==='justify-talonario-number')openTalonarioJustificationModal(button.dataset.talonarioId,button.dataset.talonarioNumber);
	if(button.dataset.action==='view-talonario-justifications')openTalonarioJustificationsModal(button.dataset.talonarioId);
	if(button.dataset.action==='convert-talonario-justification'){
		const justification=(store.collection.talonarioJustifications||[]).find(item=>String(item.id)===String(button.dataset.justificationId));
		const talonario=(store.collection.talonarios||[]).find(item=>String(item.id)===String(button.dataset.talonarioId));
		if(justification&&talonario)openTalonarioJustificationForm(talonario,button.dataset.talonarioNumber,justification);
	}
});
document.addEventListener('submit',async event=>{
	if(event.target.id!=='talonario-form')return;
	event.preventDefault();
	const button=event.target.querySelector('button.primary');
	button.disabled=true;
	try{await saveTalonarioForm(event.target);}catch(error){showToast(error.message,'error');button.disabled=false;}
});
document.addEventListener('submit',async event=>{
	if(event.target.id!=='talonario-justification-form')return;
	event.preventDefault();
	const button=event.target.querySelector('button.primary');button.disabled=true;
	try{await saveTalonarioJustification(event.target);}catch(error){showToast(error.message,'error');button.disabled=false;}
});
document.addEventListener('change',event=>{
	if(!event.target.matches('#talonario-form select[name="type"]'))return;
	const form=event.target.form;
	const type=event.target.value;
	const source=nextAvailableCentralTalonario(store.collection.talonarios||[],type);
	if(source){form.elements.startNumber.value=source.startNumber;form.elements.endNumber.value=source.endNumber;form.querySelector('[data-talonario-next]').textContent=`${source.startNumber} - ${source.endNumber}`;form.querySelector('button.primary').disabled=false;}else{form.elements.startNumber.value='';form.elements.endNumber.value='';form.querySelector('[data-talonario-next]').textContent='Sin talonarios disponibles';form.querySelector('button.primary').disabled=true;}
});
document.addEventListener('submit',async event=>{if(event.target.id!=='advanced-form')return;event.preventDefault();const values=Object.fromEntries(new FormData(event.target));const collection=values.collection;const actionLabel=(event.target.querySelector('[data-confirm-label]')?.dataset.confirmLabel||'Guardar registro');const confirmed = window.confirm(`¿Deseas confirmar ${actionLabel.toLowerCase()}? Se modificará la información registrada.`);
if(!confirmed)return;const item={...values,id:values.id.trim()||nextAdvancedId(store.collection,collection),amount:Number(values.amount||0),createdAt:new Date().toISOString(),createdBy:JSON.parse(localStorage.getItem('famimuebles-user')||'{}').username||'usuario'};delete item.collection;try{await persistDomainRecord(collection,item);if(!Array.isArray(store.collection[collection]))store.collection[collection]=[];const index=store.collection[collection].findIndex(entry=>entry.id===item.id);if(index===-1)store.collection[collection].push(item);else store.collection[collection][index]=item;$('#modal-root').innerHTML='';render();showToast(`${actionLabel} guardado correctamente.`);}catch(error){showToast(error.message,'error');}});
async function parityPost(path, payload) { return api.post(path, {...payload, tenantId:activeTenantId()}, {headers:{'X-Tenant-ID':activeTenantId()}}); }
document.addEventListener('click', async event=>{
	const action=event.target.closest('[data-action]')?.dataset.action;
	if(action==='sistecredito-edit'){
		const recordId=event.target.closest('[data-action="sistecredito-edit"]')?.dataset.id;
		const record=(store.collection.sistecredito||[]).find(item=>String(item.id)===String(recordId));
		if(!record)return showToast('No se encontró el registro a editar.','error');
		const dateValue=(record.fecha || record.date || record.createdAt || record.created_at || '').toString().slice(0,10);
		$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="sistecredito-date-edit-form" data-id="${record.id}"><button type="button" class="modal-close">×</button><p class="eyebrow">SISTECREDITO</p><h2>Editar fecha</h2><p class="muted">Registro #${record.id}</p><label class="input-label">Fecha correcta<input class="field" name="fecha" type="date" value="${dateValue}" required></label><button class="primary wide">Guardar fecha</button><div data-parity-result></div></form></div>`;
		$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
		return;
	}
	if(action==='sistecredito-photo'){
		const photo=event.target.closest('[data-action="sistecredito-photo"]')?.dataset.photo;
		if(!photo)return showToast('Este registro no tiene una foto guardada.','error');
		try {
			const isInlineImage=/^(https?:|data:image\/|blob:)/i.test(photo);
			const response=isInlineImage?null:await api.download(`/api/parity/sistecredito/photo?file_id=${encodeURIComponent(photo)}`);
			const imageSource=response?URL.createObjectURL(await response.blob()):photo;
			$('#modal-root').innerHTML=`<div class="modal-backdrop"><section class="modal photo-modal"><button type="button" class="modal-close">×</button><p class="eyebrow">SISTECREDITO</p><h2>Comprobante</h2><img src="${imageSource}" alt="Comprobante de Sistecrédito" style="max-width:100%;height:auto;display:block;margin:auto;"></section></div>`;
			$('.modal-close').onclick=()=>{if(response)URL.revokeObjectURL(imageSource);$('#modal-root').innerHTML='';};
		} catch (error) { showToast(error.message, 'error'); }
		return;
	}
	if(action==='parity-count-add-product'){
		const form=event.target.closest('#parity-count-form');
		const code=form?.querySelector('[data-count-add-code]')?.value.trim();
		const name=form?.querySelector('[data-count-add-name]')?.value.trim();
		const physical=form?.querySelector('[data-count-add-physical]')?.value;
		if(!form||!code||!name||physical===''||Number(physical)<0){showToast('Ingresa código, descripción y cantidad física válida.','error');return;}
		const row=document.createElement('div'); row.className='count-row'; row.dataset.countProduct=code; row.dataset.countDescription=name;
		row.innerHTML=`<span>${name}</span><small>${code} · Producto nuevo</small><input class="field" data-count-physical type="number" min="0" value="${Number(physical)}" aria-label="Cantidad física"><input class="field" data-count-reason placeholder="Motivo">`;
		form.querySelector('.count-add-product')?.before(row);
		form.querySelector('[data-count-add-code]').value=''; form.querySelector('[data-count-add-name]').value=''; form.querySelector('[data-count-add-physical]').value='';
		return;
	}
	if(action==='parity-payroll'){$('#modal-root').innerHTML=payrollModal(store.collection);$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';}
	if(action==='parity-payroll-config'){$('#modal-root').innerHTML=payrollConfigModal();$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';}
	if(action==='parity-count'){$('#modal-root').innerHTML=countModal(store.collection);$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';}
	if(action==='parity-sistecredito'){$('#modal-root').innerHTML=sistecreditoModal(store.collection);$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';}
	if(['sistecredito-deposit','sistecredito-opening'].includes(action)&&!sistecreditoLedgerEnabled){showToast(sistecreditoLedgerStatus==='unsupported'?'Actualiza y reinicia el servidor ERP para habilitar esta función.':'No se pudo verificar el soporte del servidor; por seguridad no se guardó ningún cambio.','error');return;}
	if(action==='sistecredito-deposit'){$('#modal-root').innerHTML=sistecreditoDepositModal();$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';}
	if(action==='sistecredito-opening'){$('#modal-root').innerHTML=sistecreditoOpeningModal({...store.collection,sistecreditoOpeningDefault:activeTenantId()==='tenant-default'});$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';}
	if(action==='parity-report'){
		try { const report=event.target.closest('[data-report]')?.dataset.report||''; const params=new URLSearchParams(); [['local','parity-local'],['vendedor','parity-vendedor'],['metodo_pago','parity-method']].forEach(([key,id])=>{const value=document.getElementById(id)?.value;if(value)params.set(key,value);}); const query=params.toString(); const payload=await api.get(`/api/parity/report/${encodeURIComponent(report)}${query?`?${query}`:''}`,{headers:{'X-Tenant-ID':activeTenantId()}}); $('#modal-root').innerHTML=`<div class="modal-backdrop"><section class="modal"><button type="button" class="modal-close">x</button><p class="eyebrow">REPORTE ESPECIALIZADO</p><h2>${payload.report}</h2><div class="quick-actions"><button class="outline" data-action="parity-download" data-report="${report}" data-format="csv">CSV</button><button class="outline" data-action="parity-download" data-report="${report}" data-format="xlsx">XLSX</button><button class="outline" data-action="parity-download" data-report="${report}" data-format="pdf">PDF</button></div>${formatParityResult(payload)}</section></div>`;$('.modal-close').onclick=()=>$('#modal-root').innerHTML=''; } catch(error) { showToast(error.message,'error'); }
	}
	if(action==='parity-download'){ const report=event.target.closest('[data-report]')?.dataset.report||''; const format=event.target.closest('[data-format]')?.dataset.format||'csv'; const params=new URLSearchParams(); [['local','parity-local'],['vendedor','parity-vendedor'],['metodo_pago','parity-method']].forEach(([key,id])=>{const value=document.getElementById(id)?.value;if(value)params.set(key,value);}); const query=params.toString(); try { const response=await api.download(`/api/parity/report/${encodeURIComponent(report)}.${format}${query?`?${query}`:''}`,{headers:{'X-Tenant-ID':activeTenantId()}}); const url=URL.createObjectURL(await response.blob()); const link=document.createElement('a');link.href=url;link.download=`famimuebles-${report}.${format}`;link.click();URL.revokeObjectURL(url); } catch(error) { showToast(error.message,'error'); } }
	if(action==='parity-payroll-preview'){
		const form=event.target.closest('#parity-payroll-form'); if(!form)return;
		try { const values=Object.fromEntries(new FormData(form)); const payload=await parityPost('/api/parity/nomina',{action:'preview',start:values.start,end:values.end,local:values.local,commissionRate:Number(values.rate||0),employees:values.employees?JSON.parse(values.employees):[]}); form.querySelector('[data-parity-result]').innerHTML=formatParityResult(payload); } catch(error) { showToast(error.message,'error'); }
	}
});
document.addEventListener('submit',async event=>{
	const form=event.target;
	if(form.id==='parity-payroll-form'){
		event.preventDefault();
		try {
			const values=Object.fromEntries(new FormData(form));
			if (!window.confirm('Se cerrará la nómina del período y se guardarán los cambios en los datos del local. ¿Deseas continuar?')) return;
			const payload=await parityPost('/api/parity/nomina',{action:'close',start:values.start,end:values.end,local:values.local,commissionRate:Number(values.rate||0),employees:values.employees?JSON.parse(values.employees):[]}); form.querySelector('[data-parity-result]').innerHTML=formatParityResult(payload); showToast('Nómina cerrada y guardada.');
		} catch(error) { showToast(error.message,'error'); }
	}
	if(form.id==='parity-count-form'){
		event.preventDefault();
		try { const sessionId=form.dataset.sessionId; const results=[...form.querySelectorAll('[data-count-product]')].map(row=>({codigo:row.dataset.countProduct,descripcion:row.dataset.countDescription,cantidad_fisica:Number(row.querySelector('[data-count-physical]')?.value||0),motivo:row.querySelector('[data-count-reason]')?.value||'',observacion:row.querySelector('[data-count-note]')?.value||''})); const values=Object.fromEntries(new FormData(form)); if (!window.confirm('Este conteo modificará el inventario real del local y debe guardarse. ¿Deseas continuar?')) return; const payload=await parityPost('/api/parity/conteo',sessionId?{action:'apply',sessionId,results}:{action:'create',local:values.local,products:results}); if(!sessionId){form.dataset.sessionId=payload.id;form.innerHTML=`<button type="button" class="modal-close">x</button><p class="eyebrow">INVENTARIO</p><h2>Aplicar conteo ${payload.id}</h2><p class="muted">Confirma nuevamente las cantidades antes de aplicarlas.</p>${results.map(item=>`<div class="count-row" data-count-product="${item.codigo}" data-count-description="${item.descripcion}"><span>${item.descripcion}</span><small>${item.codigo}</small><input class="field" data-count-physical type="number" min="0" value="${item.cantidad_fisica}" aria-label="Cantidad física"><input class="field" data-count-reason placeholder="Motivo"></div>`).join('')}<button class="primary wide">Aplicar ajustes confirmados y guardar</button><div data-parity-result></div>`;form.querySelector('.modal-close').onclick=()=>$('#modal-root').innerHTML='';showToast('Sesión de conteo creada.');}else{$('#modal-root').innerHTML='';showToast(`Conteo aplicado: ${payload.applied} productos.`);} } catch(error) { showToast(error.message,'error'); }
	}
	if(form.id==='sistecredito-date-edit-form'){
		event.preventDefault();
		try {
			const id = Number(form.dataset.id || 0);
			const values = Object.fromEntries(new FormData(form));
			if (!id || !values.fecha) throw new Error('Debes seleccionar la fecha correcta.');
			const payload = await parityPost('/api/parity/sistecredito', { action: 'update', id, fecha: values.fecha });
			form.querySelector('[data-parity-result]').innerHTML=`<p class="muted">Fecha actualizada: ${payload.fecha || values.fecha}.</p>`;
			const normalized = await hydrateState();
			if (normalized) { store.state = normalized; await hydrateCatalog(store.state); }
			$('#modal-root').innerHTML='';
			render();
			showToast('Fecha de Sistecrédito actualizada.');
		} catch(error) { showToast(error.message,'error'); }
	}
	if(form.id==='parity-sistecredito-form'){
		event.preventDefault();
		try { const values=Object.fromEntries(new FormData(form)); if (!window.confirm('Se registrará esta operación de Sistecrédito y se modificarán los datos del día. ¿Deseas continuar?')) return; const payload=await parityPost('/api/parity/sistecredito',{vendedor:values.vendedor,local:values.local,amount:Number(values.amount)}); form.querySelector('[data-parity-result]').innerHTML=`<p class="muted">Operación registrada: ${payload.id}.</p>`; showToast('Sistecrédito registrado.'); } catch(error) { showToast(error.message,'error'); }
	}
	if(form.id==='sistecredito-deposit-form'){
		event.preventDefault();
		try {
			if(!sistecreditoLedgerEnabled)throw new Error('El servidor no admite todavía guardar consignaciones Sistecrédito. Actualiza y reinicia el servidor ERP.');
			const values=Object.fromEntries(new FormData(form));
			const amount=Number(values.amount);
			if(!values.date||!Number.isSafeInteger(amount)||amount<=0)throw new Error('Ingresa una fecha y un valor de consignación válido.');
			if(!window.confirm(`Se registrará la consignación de ${money(amount)} y se descontará del saldo pendiente. ¿Deseas continuar?`))return;
			const uniqueId=globalThis.crypto?.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
			const record={id:`SCD-${uniqueId}`,type:'deposit',date:values.date,salesPeriod:String(values.salesPeriod||'').trim(),amount,reference:String(values.reference||'').trim(),note:String(values.note||'').trim(),createdAt:new Date().toISOString(),createdBy:JSON.parse(localStorage.getItem('famimuebles-user')||'{}').username||'usuario'};
			await persistDomainRecord('sistecreditoAdjustments',record);
			store.collection.sistecreditoAdjustments=[...(store.collection.sistecreditoAdjustments||[]),record];
			$('#modal-root').innerHTML='';
			render();
			showToast('Consignación de Sistecrédito registrada.');
		} catch(error) { showToast(error.message,'error'); }
	}
	if(form.id==='sistecredito-opening-form'){
		event.preventDefault();
		try {
			if(!sistecreditoLedgerEnabled)throw new Error('El servidor no admite todavía guardar el saldo inicial Sistecrédito. Actualiza y reinicia el servidor ERP.');
			const values=Object.fromEntries(new FormData(form));
			const amount=Number(values.amount);
			if(!values.date||!Number.isSafeInteger(amount)||amount<0)throw new Error('Ingresa una fecha y un saldo de apertura válido.');
			if(!window.confirm(`El saldo inicial quedará en ${money(amount)} al ${values.date}. ¿Deseas continuar?`))return;
			const record={id:'sistecredito-opening-balance',type:'opening_balance',date:values.date,amount,updatedAt:new Date().toISOString()};
			await persistDomainRecord('sistecreditoAdjustments',record);
			store.collection.sistecreditoAdjustments=[...(store.collection.sistecreditoAdjustments||[]).filter(item=>item?.type!=='opening_balance'),record];
			$('#modal-root').innerHTML='';
			render();
			showToast('Saldo inicial de Sistecrédito guardado.');
		} catch(error) { showToast(error.message,'error'); }
	}
	if(form.id==='parity-payroll-config-form'){
		event.preventDefault();
		try { const values=Object.fromEntries(new FormData(form)); if (!window.confirm('Se guardará esta configuración de nómina y afectará el cálculo siguiente. ¿Deseas continuar?')) return; const kind=values.kind; const payload=kind==='parameter'?{kind,name:values.name,value:values.value}:kind==='employee'?{kind,id_telegram:values.identifier,nombre:values.name,salario_base:Number(values.value||0),local:values.local}:{kind,codigo:values.identifier,producto:values.name,comision:Number(values.value||0)}; await parityPost('/api/parity/nomina/config',payload); form.querySelector('[data-parity-result]').textContent='Configuración guardada.'; showToast('Configuración de nómina guardada.'); } catch(error) { showToast(error.message,'error'); }
	}
});
document.addEventListener('input', event => {
	const control=event.target.closest('[data-audit-filter]');
	if(!control || !['text','search'].includes(control.type || 'text'))return;
	const name=control.dataset.auditFilter;
	const caret=typeof control.selectionStart==='number' ? control.selectionStart : null;
	setAuditFilters({[name]:control.value});
	render();
	const next=document.querySelector(`[data-audit-filter="${name}"]`);
	if(next){next.focus();if(caret!==null)next.setSelectionRange(caret,caret);}
});
document.addEventListener('click', event => {
	const button=event.target.closest('[data-audit-reset]');
	if(!button)return;
	resetAuditFilters(button.dataset.auditReset);
	render();
});
document.addEventListener('change', event => {
	const control=event.target.closest('[data-audit-filter]');
	if(!control)return;
	setAuditFilters({[control.dataset.auditFilter]:control.value});
	render();
});
if(localStorage.getItem('famimuebles-theme')==='dark')document.body.classList.add('dark');
document.addEventListener('click',event=>{if(event.target.closest('[data-action="finish-sale"]')){event.stopImmediatePropagation();finishSale();}},true);
document.addEventListener('click',event=>{if(event.target.closest('[data-action="new-user"]')){event.stopImmediatePropagation();openUserModal();}},true);
document.addEventListener('click',event=>{const button=event.target.closest('[data-action="edit-user"]');if(button){event.stopImmediatePropagation();openEditUserModal(button.dataset.userId);}},true);
document.addEventListener('click',async event=>{
	const button=event.target.closest('[data-action="toggle-user-active"]');
	if(!button)return;
	event.stopImmediatePropagation();
	const user=store.collection.users.find(item=>String(item.id)===String(button.dataset.userId));
	if(!user)return showToast('No se encontro el usuario.','error');
	const active=!isUserActive(user);
	const action=active?'activar':'desactivar';
	if(!window.confirm(`¿Deseas ${action} al usuario ${user.username||user.displayName||user.name}?`))return;
	try{
		await persistCatalogRecord('/api/users',{
			id:user.authAccountId||user.id,
			username:user.username||user.displayName||user.name,
			displayName:user.displayName||user.name||user.username,
			email:user.email||user.correo||'',
			phone:user.phone||user.telefono||'',
			role:user.role||user.rol||'VENDEDOR',
			storeId:user.storeId||user.store_id||user.local_asignado||'',
			telegramId:user.telegramId||user.telegram_id||user.id_telegram||user.idTelegram||(!hasManagedUserAccount(user)?user.id:''),
			active
		},'PUT');
		await hydrateUsers(store.state);
		await store.save({notify:false});
		render();
		showToast(`Usuario ${active?'activado':'desactivado'} correctamente.`);
	}catch(error){
		showToast(error.message,'error');
	}
},true);
document.addEventListener('submit',async event=>{
	if(!event.target.matches('#purchase-modal')||event.target.elements.purchaseType?.value==='TALONARIOS')return;
	event.preventDefault();
	if(!purchaseDraft.length)return showToast('Agrega al menos un producto.','error');
	const submitButton=event.target.querySelector('button.primary');
	submitButton.disabled=true;
	try{
		const values=Object.fromEntries(new FormData(event.target));
		const draftState=structuredClone(store.collection);
		const purchaseFingerprint=JSON.stringify({values,items:purchaseDraft,tenantId:activeTenantId()});
		pendingPurchaseSubmission=getOrCreatePendingOperation({
			operation:'purchase',
			tenantId:activeTenantId(),
			fingerprint:purchaseFingerprint,
			create:()=>{
				const id=isStaticDeployment()
					?nextPurchaseEntryId([...(store.collection.purchases||[]),...(store.collection.entries||[])])
					:`TMP-${globalThis.crypto?.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random()}`}`;
				const pendingState=structuredClone(store.collection);
				const payload=createPurchase(pendingState,{...values,id,items:purchaseDraft});
				return {
					id,
					requestId:`purchase-${globalThis.crypto?.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random()}`}`,
					payload:structuredClone(payload),
				};
			},
		});
		const provisionalPurchaseId=pendingPurchaseSubmission.id;
		const purchasePayload=structuredClone(pendingPurchaseSubmission.payload);
		if(isStaticDeployment()&&(draftState.purchases||[]).some(item=>String(item.id)===String(provisionalPurchaseId))){
			try{clearPendingOperation({operation:'purchase',tenantId:activeTenantId(),fingerprint:purchaseFingerprint});}
			catch(error){console.error('[app] No se pudo limpiar la clave de la compra local confirmada:',error);}
			pendingPurchaseSubmission=null;
			purchaseDraft=[];
			$('#modal-root').innerHTML='';
			showToast('Esta compra ya se habia guardado en este dispositivo.');
			return;
		}
		if(!isStaticDeployment()&&!draftState.purchases.some(item=>String(item.id)===String(purchasePayload.id))){
			draftState.purchases.push(structuredClone(purchasePayload));
		}
		const purchase=purchasePayload;
		const received=receivePurchase(draftState,purchase.id);
		const result=isStaticDeployment()
			? {id:purchase.id,purchase:received,accountPayable:draftState.accountsPayable.find(item=>String(item.purchaseId)===String(purchase.id))}
			: await persistCatalogRecord('/api/shared-purchase',{purchase:purchasePayload,tenantId:activeTenantId()},'POST',pendingPurchaseSubmission.requestId);
		Object.assign(received,result.purchase||{});
		const entryId=String(result.id||'');
		if(!/^\d+$/.test(entryId))throw new Error('El servidor no devolvió el consecutivo numérico de la entrada.');
		received.id=entryId;
		if(!Array.isArray(draftState.accountsPayable))draftState.accountsPayable=[];
		if(result.accountPayable){
			draftState.accountsPayable=draftState.accountsPayable.filter(item=>String(item.purchaseId)!==provisionalPurchaseId&&String(item.id)!==String(result.accountPayable.id));
			draftState.accountsPayable.push({...result.accountPayable,purchaseId:entryId});
		}else{
			const localPayable=draftState.accountsPayable.find(item=>String(item.purchaseId)===provisionalPurchaseId);
			if(localPayable)localPayable.purchaseId=entryId;
		}
		const accountPayable=draftState.accountsPayable.find(item=>String(item.purchaseId)===entryId);
		if(!accountPayable)throw new Error('La compra se recibio, pero no se pudo preparar su cuenta por pagar.');
		if(!isStaticDeployment()){
			await persistDomainRecord('purchases',received);
			await persistDomainRecord('accountsPayable',accountPayable);
			if(provisionalPurchaseId!==entryId){
				await persistCatalogRecord(`/api/domain/purchases/${encodeURIComponent(provisionalPurchaseId)}`,{},'DELETE');
			}
		}
		if(isStaticDeployment())await saveState(draftState);
		store.state=draftState;
		if(!isStaticDeployment())await store.save({notify:false});
		try{clearPendingOperation({operation:'purchase',tenantId:activeTenantId(),fingerprint:purchaseFingerprint});}
		catch(error){console.error('[app] No se pudo limpiar la clave de la compra confirmada:',error);}
		pendingPurchaseSubmission=null;
		purchaseDraft=[];
		$('#modal-root').innerHTML='';
		location.hash='#compras';
		render();
		showToast(`Compra recibida con consecutivo ${entryId}. Inventario y cuenta por pagar actualizados.`);
	}catch(error){
		submitButton.disabled=false;
		showToast(error.message,'error');
	}
});
function renderHydrationFailure(error){
	appHydrating=false;
	const appContent=$('#app-content');
	if(!appContent)return;
	appContent.innerHTML='<section class="panel app-loading"><strong data-hydration-module></strong><span data-hydration-error></span><p>Los datos anteriores no se marcaron como sincronizados. Puedes reintentar la carga.</p><button class="primary" type="button" data-action="retry-hydration">Reintentar carga</button></section>';
	appContent.querySelector('[data-hydration-module]').textContent=`No se pudo cargar ${error.hydrationModule||'informacion del ERP'}.`;
	appContent.querySelector('[data-hydration-error]').textContent=error.message||'Error inesperado durante la sincronizacion.';
}
async function boot() {
	appHydrating=true;
	const appContent = $('#app-content');
	if (appContent) appContent.innerHTML = '<section class="page-shell"><p class="eyebrow">FAMIMUEBLES ERP</p><h1>Cargando informacion...</h1></section>';
	const publishButton = $('#publish-local');
	if (publishButton) publishButton.hidden = !isLocalApp;
	renderNav();
	if (isStaticDeployment()) {
		localStorage.setItem('famimuebles-user', JSON.stringify({ id:'STATIC-USER', username:'Administrador', role:'ADMINISTRADOR' }));
		store.collection.demoMode = true;
		appHydrating = false;
		startRouter(renderApp);
		state.storeId = resolveActiveStore();
		renderApp();
		return;
	}
	const authToken = localStorage.getItem('famimuebles-auth-token');
	if(!authToken){
		try{
			const auth=await api.get('/api/auth/status',{cache:'no-store'});
			authScreen(auth.configured,auth.telegramLoginConfigured?auth.telegramBotUsername:'');
		}catch(error){
			authScreen(true,'',error.message);
		}
		return;
	}
	try {
		const health=await api.get('/api/health',{cache:'no-store',timeout:3000});
		sistecreditoLedgerEnabled=health.features?.sistecreditoLedger===true;
		sistecreditoLedgerStatus=sistecreditoLedgerEnabled?'supported':'unsupported';
	} catch(error) {
		sistecreditoLedgerStatus='unavailable';
		console.warn('No se pudo verificar el soporte de cartera Sistecrédito:',error.message);
	}
	const permissionsPromise=hydrateCurrentUserPermissions();
	const bootstrap = currentRoute() === 'talonarios';
	let routerStarted=false;
	if(bootstrap&&store.collection.talonarios?.length){
		initialDomainHydrationStarted=true;
		appHydrating=false;
		store.collection.demoMode=false;
		state.storeId=resolveActiveStore();
		startRouter(renderApp);
		routerStarted=true;
		syncActiveStoreSelector();
		render();
		showToast('Mostrando los datos guardados mientras se actualizan los talonarios.');
	}
	let normalized;
	try{
		normalized=await hydrateStateWithRetry(3,bootstrap);
		if(!normalized)throw new Error('El servidor no devolvio informacion valida.');
		const hydratedState=structuredClone(normalized);
		await hydrateCatalog(hydratedState,bootstrap,true);
		const criticalCollections=['suppliers','purchases','accountsPayable'];
		const criticalResults=await loadDomainCollections(hydratedState,criticalCollections,DOMAIN_COLLECTION_TIMEOUT_MS,3,1,true);
		const failedCriticalCollections=criticalCollections.filter((_collection,index)=>!criticalResults[index]);
		if(failedCriticalCollections.length){
			const error=new Error(`No se pudieron actualizar los modulos: ${failedCriticalCollections.join(', ')}.`);
			error.hydrationModule=failedCriticalCollections.join(', ');
			throw error;
		}
		if(sistecreditoLedgerEnabled&&['dashboard','paridad'].includes(currentRoute())){
			const financeCollections=['sistecreditoAdjustments','sistecreditoSaleAmounts'];
			const financeResults=await loadDomainCollections(hydratedState,financeCollections,DOMAIN_COLLECTION_TIMEOUT_MS,2,1,true);
			const failedFinanceCollections=financeCollections.filter((_collection,index)=>!financeResults[index]);
			if(failedFinanceCollections.length){
				const error=new Error(`No se pudieron actualizar los modulos: ${failedFinanceCollections.join(', ')}.`);
				error.hydrationModule=failedFinanceCollections.join(', ');
				throw error;
			}
		}
		normalized=hydratedState;
	}catch(error){
		console.error('[app] Fallo la sincronizacion inicial:',error);
		if(routerStarted)initialDomainHydrationStarted=false;
		renderHydrationFailure(error);
		return;
	}
	store.state = normalized;
	store.collection.demoMode = false;
	await hydrateUsers(store.state);
	await permissionsPromise;
	try{await store.save({notify:false});}
	catch(error){
		console.error('[app] No se pudo guardar el estado hidratado:',error);
		showToast(`Datos sincronizados, pero no se pudo guardar el estado local: ${error.message}`,'error');
	}
	state.storeId = resolveActiveStore();
	appHydrating = false;
	if(!routerStarted)startRouter(renderApp);
	loadTenants();
	syncActiveStoreSelector();
	syncCustomerBalances();
	initialDomainHydrationStarted=false;
	render();
	startAutomaticSharedRefresh();
}
document.addEventListener('click', async event => {
	const deleteFuelButton=event.target.closest('[data-action="delete-fuel"]');
	if(!deleteFuelButton)return;
	const fuelId=String(deleteFuelButton.dataset.fuelId||'');
	const fuelRecord=(store.collection.fuelRecords||[]).find(item=>String(item.id)===fuelId);
	if(!fuelRecord)return showToast('No se encontro el registro de gasolina.','error');
	const payable=(store.collection.accountsPayable||[]).find(item=>String(item.fuelRecordId||'')===fuelId);
	const fuelDate=String(fuelRecord.date||fuelRecord.fecha||fuelRecord.createdAt||'').slice(0,10)||'fecha sin registrar';
	const vehicle=String(fuelRecord.vehicle||fuelRecord.carro||fuelRecord.vehiculo||'vehiculo');
	const driver=String(fuelRecord.driver||fuelRecord.conductor||fuelRecord.empleado||'conductor');
	const description=`gasolina del ${fuelDate} (${vehicle}, ${driver})${payable?` y cuenta ${payable.id}`:''}`;
	if(!window.confirm(`¿Eliminar ${description}? Esta accion no se puede deshacer.`))return;
	deleteFuelButton.disabled=true;
	try{
		await api.delete(`/api/parity/gasolina/${encodeURIComponent(fuelId)}`,{}, {headers:{'X-Tenant-ID':activeTenantId()}});
		store.collection.fuelRecords=store.collection.fuelRecords.filter(item=>String(item.id)!==fuelId);
		store.collection.gasolina=store.collection.fuelRecords;
		if(payable)store.collection.accountsPayable=store.collection.accountsPayable.filter(item=>String(item.id)!==String(payable.id));
		render();
		showToast(payable?'Gasolina y cuenta por pagar eliminadas.':'Registro de gasolina eliminado.');
	}catch(error){
		showToast(error.message,'error');
		deleteFuelButton.disabled=false;
	}
});
document.addEventListener('click', async event => {
	if (!event.target.closest('#sync-data')) return;
	const button = $('#sync-data');
	if (!button || sharedRefreshInFlight) return;
	button.disabled = true;
	button.classList.add('is-loading');
	try {
		const refreshed=await refreshSharedState();
		if(!refreshed){
			showToast('No se pudieron actualizar los datos. La informacion actual se conserva.','error');
			return;
		}
		showToast('Datos actualizados desde PostgreSQL.');
	} finally {
		button.disabled = false;
		button.classList.remove('is-loading');
	}
});
document.addEventListener('click', async event => {
	const button = event.target.closest('#publish-local');
	if (!button || !isLocalApp || button.disabled) return;
	if (!window.confirm('¿Publicar los cambios funcionales locales en GitHub Pages?')) return;
	button.disabled = true;
	button.classList.add('is-loading');
	try {
		const result = await api.post('/api/local/publish', {});
		showToast(result.message || 'Actualizacion publicada correctamente.');
	} catch (error) {
		showToast(error.message, 'error');
	} finally {
		button.disabled = false;
		button.classList.remove('is-loading');
	}
});
document.addEventListener('input', event => {
	if (event.target.matches('#parity-from,#parity-to,#parity-local,#parity-vendedor,#parity-method')) {
		const filters = { from: $('#parity-from')?.value || '', to: $('#parity-to')?.value || '', local: $('#parity-local')?.value || '', vendedor: $('#parity-vendedor')?.value || '', method: $('#parity-method')?.value || '' };
		const summary = $('#sistecredito-summary');
		if (summary) summary.innerHTML = sistecreditoSummary(store.collection, filters);
		const container = $('#sistecredito-table');
		if (container) container.innerHTML = sistecreditoTable(store.collection, filters);
	}
	if (event.target.matches('[data-filter="inventory"]')) {
		const storeId = $('[data-inventory-store]')?.value || 'all';
		const active = $('[data-inventory-active]')?.value || 'all';
		const status = $('[data-inventory-status]')?.value || 'all';
		const sort = $('[data-inventory-sort]')?.value || 'name';
		inventoryViewState = { store:storeId, query:event.target.value, active, status, sort, version:inventoryViewState.version + 1 };
		$('#inventory-content').innerHTML = inventoryContent(store.collection, storeId, event.target.value, active, status, sort);
	}
});
document.addEventListener('change', event => {
	if (!event.target.matches('#parity-from,#parity-to,#parity-local,#parity-vendedor,#parity-method')) return;
	const filters = { from: $('#parity-from')?.value || '', to: $('#parity-to')?.value || '', local: $('#parity-local')?.value || '', vendedor: $('#parity-vendedor')?.value || '', method: $('#parity-method')?.value || '' };
	const summary = $('#sistecredito-summary');
	if (summary) summary.innerHTML = sistecreditoSummary(store.collection, filters);
	const container = $('#sistecredito-table');
	if (container) container.innerHTML = sistecreditoTable(store.collection, filters);
});
document.addEventListener('change', event => {
	if (event.target.matches('[data-inventory-store],[data-inventory-active],[data-inventory-status],[data-inventory-sort]')) {
		const storeId = $('[data-inventory-store]')?.value || 'all';
		if (event.target.matches('[data-inventory-store]') && storeId !== 'all') {
			state.storeId = storeId;
			localStorage.setItem(activeStoreKey(), storeId);
			syncActiveStoreSelector();
		}
		const query = $('[data-filter="inventory"]')?.value || '';
		const active = $('[data-inventory-active]')?.value || 'all';
		const status = $('[data-inventory-status]')?.value || 'all';
		const sort = $('[data-inventory-sort]')?.value || 'name';
		inventoryViewState = { store:storeId, query, active, status, sort, version:inventoryViewState.version + 1 };
		$('#inventory-content').innerHTML = inventoryContent(store.collection, storeId, query, active, status, sort);
	}
	if (event.target.matches('[data-product-store],[data-product-active]')) {
		updateProductViewState();
	}
});
document.addEventListener('click', event => {
	if (event.target.closest('[data-action="new-product"]')) {
		setTimeout(() => {
			const form = $('#data-modal');
			if (!form || form.querySelector('[data-product-store]')) return;
			const stores = store.collection.stores.map(item => `<option value="${item.id}">${item.name}</option>`).join('');
			const label = document.createElement('label');
			label.className = 'input-label';
			label.innerHTML = `<span>Local inicial</span><select class="field" name="storeId" data-product-store required>${stores}</select>`;
			form.insertBefore(label, form.querySelector('button.primary'));
			const select = label.querySelector('select');
			select.value = state.storeId || store.collection.stores[0]?.id || '';
			select.onchange = () => { state.storeId = select.value; };
		}, 0);
	}
});
async function deleteProduct(productId){const product=store.collection.products.find(item=>String(item.id)===String(productId));if(!product||!window.confirm(`¿Eliminar el producto ${product.name}?`))return;try{await persistCatalogRecord(`/api/catalog/product/${encodeURIComponent(product.id)}`,{},'DELETE');store.collection.products=store.collection.products.filter(item=>item.id!==product.id);store.collection.inventoryByStore=store.collection.inventoryByStore.filter(item=>item.productId!==product.id);await store.save({notify:false});$('#modal-root').innerHTML='';render();showToast('Producto eliminado correctamente.');}catch(error){showToast(error.message,'error');}}
function renderPurchaseDraft(){const container=$('.purchase-draft');if(!container)return;container.innerHTML=purchaseDraft.map((item,index)=>`<p>${store.collection.products.find(product=>product.id===item.productId)?.name} · ${item.quantity} · ${money(item.unitCost)} <button type="button" class="table-action" data-action="remove-purchase-line" data-purchase-line="${index}" aria-label="Quitar producto">×</button></p>`).join('');}
document.addEventListener('click',event=>{if(event.target.closest('[data-action="add-purchase-line"]'))setTimeout(renderPurchaseDraft,0);const removeButton=event.target.closest('[data-action="remove-purchase-line"]');if(removeButton){purchaseDraft.splice(Number(removeButton.dataset.purchaseLine),1);renderPurchaseDraft();}});
document.addEventListener('click',event=>{if(!event.target.closest('[data-action="new-purchase"]'))return;setTimeout(()=>{const selector=$('#purchase-modal [name="storeId"]');if(selector)selector.value=state.storeId;const fields=[['[data-purchase-quantity]','Cantidad'],['[data-purchase-cost]','Precio o costo unitario'],['[data-purchase-iva]','IVA (%)'],['[data-purchase-discount]','Descuento']];fields.forEach(([selector,placeholder])=>{const input=$(`#purchase-modal ${selector}`);if(input){input.value='';input.placeholder=placeholder;}});},0);});
new MutationObserver(ensureViewActions).observe($('#app-content'),{childList:true,subtree:true});
document.addEventListener('click',event=>{if(!event.target.closest('[data-action="new-product"],[data-action="edit-product"]'))return;setTimeout(()=>{const form=$('#data-modal');if(!form||!form.querySelector('h2')?.textContent.toLowerCase().includes('producto'))return;form.querySelectorAll('input').forEach(input=>{input.required=input.name==='name'||input.name==='code';});if(event.target.closest('[data-action="new-product"]')){const code=form.querySelector('[name="code"]');if(code){code.required=false;code.placeholder='Se genera automáticamente';}}},0);});
document.addEventListener('click',event=>{const button=event.target.closest('[data-action="edit-product"]');if(!button)return;setTimeout(()=>{const form=$('#data-modal');if(!form||form.querySelector('[data-action="delete-product"]'))return;const deleteButton=document.createElement('button');deleteButton.type='button';deleteButton.className='outline danger-text';deleteButton.dataset.action='delete-product';deleteButton.dataset.productId=button.dataset.productId;deleteButton.textContent='Eliminar producto';form.querySelector('button.primary')?.before(deleteButton);},0);});
document.addEventListener('click',event=>{const button=event.target.closest('[data-action="delete-product"]');if(button)deleteProduct(button.dataset.productId);});
function rerenderFinanceList(event, viewState, key, selector, resetPage = false) {
	const activeElement = event.target;
	const selectionStart = typeof activeElement.selectionStart === 'number' ? activeElement.selectionStart : null;
	viewState[key] = activeElement.value;
	if(resetPage)viewState.page=1;
	render();
	const replacement = $(selector);
	replacement?.focus({preventScroll:true});
	if(selectionStart !== null && typeof replacement?.setSelectionRange === 'function') {
		replacement.setSelectionRange(selectionStart, selectionStart);
	}
}
document.addEventListener('input',event=>{
	if(event.target.matches('[data-credit-search]'))rerenderFinanceList(event,creditViewState,'query','[data-credit-search]',true);
	if(event.target.matches('[data-apartado-search]'))rerenderFinanceList(event,apartadoViewState,'query','[data-apartado-search]',true);
});
document.addEventListener('search',event=>{
	if(event.target.matches('[data-credit-search]'))rerenderFinanceList(event,creditViewState,'query','[data-credit-search]',true);
	if(event.target.matches('[data-apartado-search]'))rerenderFinanceList(event,apartadoViewState,'query','[data-apartado-search]',true);
});
document.addEventListener('change',event=>{
	if(event.target.matches('[data-credit-filter]'))rerenderFinanceList(event,creditViewState,'filter','[data-credit-filter]',true);
	if(event.target.matches('[data-credit-page-size]'))rerenderFinanceList(event,creditViewState,'pageSize','[data-credit-page-size]',true);
	if(event.target.matches('[data-apartado-filter]'))rerenderFinanceList(event,apartadoViewState,'filter','[data-apartado-filter]',true);
	if(event.target.matches('[data-apartado-page-size]'))rerenderFinanceList(event,apartadoViewState,'pageSize','[data-apartado-page-size]',true);
});
document.addEventListener('click',event=>{
	const button=event.target.closest('[data-action="credit-page"],[data-action="apartado-page"]');
	if(!button||button.disabled)return;
	const viewState=button.dataset.action==='credit-page'?creditViewState:apartadoViewState;
	viewState.page=Number(button.dataset.page)||1;
	render();
	document.querySelector(`[data-action="${button.dataset.action}"][data-page="${viewState.page}"]`)?.focus({preventScroll:true});
});
function openCreditScheduleEditModal(id){
	const item=store.collection.credits.find(entry=>String(entry.id)===String(id));
	if(!item)return;
	const current=(store.collection.installments||[]).filter(entry=>String(entry.creditId??entry.credito_id??'')===String(id));
	const total=Number(item.total??item.originalAmount??0),initial=Number(item.initial??item.downPayment??0),paid=Number(item.paid??Math.max(0,total-initial-Number(item.saldo_pendiente??item.saldoPendiente??0)));
	const financed=Math.max(0,total-initial),count=Math.max(1,Number(item.installmentsCount||current.length||1));
	const dateValue=value=>String(value||'').slice(0,10);
	const defaultDate=index=>{const date=new Date();date.setMonth(date.getMonth()+index+1);return date.toISOString().slice(0,10);};
	const rows=Array.from({length:Math.max(count,current.length)},(_,index)=>{const quota=current[index]||{};return `<div class="credit-quota-row"><strong>Cuota ${index+1}</strong><input class="field" type="date" data-quota-date value="${dateValue(quota.dueDate??quota.fecha_vencimiento)||defaultDate(index)}" required><input class="field" type="number" min="0" step="1" data-quota-amount value="${Number(quota.amount??quota.valor_programado??(financed/count))}" required><input class="field" type="number" min="0" step="1" data-quota-paid value="${Number(quota.paidAmount??quota.valor_pagado??0)}" required></div>`;}).join('');
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal credit-edit-modal" id="credit-edit-form"><button type="button" class="modal-close">×</button><p class="eyebrow">CARTERA</p><h2>Editar credito ${item.id}</h2><label class="input-label">Valor total<input class="field" name="total" type="number" min="0" step="1" value="${total}" required></label><label class="input-label">Cuota inicial<input class="field" name="initial" type="number" min="0" step="1" value="${initial}" required></label><label class="input-label">Numero de cuotas<input class="field" name="installmentsCount" type="number" min="1" step="1" value="${Math.max(count,current.length)}" required></label><p class="muted">Cuotas: fecha de vencimiento, valor programado y valor pagado.</p><div class="credit-quota-list">${rows}</div><button type="button" class="outline wide" data-action="add-credit-quota">Agregar cuota</button><button class="primary wide">Guardar cambios</button></form></div>`;
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
	$('#credit-edit-form').onsubmit=async event=>{event.preventDefault();const form=event.target;const values=Object.fromEntries(new FormData(form));const nextTotal=Number(values.total),nextInitial=Number(values.initial),nextPaid=paid;const quotaRows=[...form.querySelectorAll('.credit-quota-row')];const installments=quotaRows.map((row,index)=>({number:index+1,dueDate:row.querySelector('[data-quota-date]').value,amount:Number(row.querySelector('[data-quota-amount]').value),paidAmount:Number(row.querySelector('[data-quota-paid]').value)}));if(!Number.isFinite(nextTotal)||nextTotal<0||!Number.isFinite(nextInitial)||nextInitial<0||nextInitial>nextTotal||!installments.length||installments.some(quota=>!quota.dueDate||quota.amount<0||quota.paidAmount<0||quota.paidAmount>quota.amount))return showToast('Revisa los valores y fechas de las cuotas.','error');const payload={id:item.id,total:nextTotal,initial:nextInitial,paid:nextPaid,installments};try{if(store.collection.remoteMode){await api.put(`/api/domain/credits/${encodeURIComponent(item.id)}/schedule`,payload,{headers:{'X-Tenant-ID':activeTenantId()}});}else{await persistDomainRecord('credits',{...item,total:nextTotal,originalAmount:nextTotal,initial:nextInitial,downPayment:nextInitial,installmentsCount:installments.length,installmentAmount:Math.round(Math.max(0,nextTotal-nextInitial)/installments.length)});}const updated={...item,total:nextTotal,originalAmount:nextTotal,initial:nextInitial,downPayment:nextInitial,paid:nextPaid,financedAmount:Math.max(0,nextTotal-nextInitial),installmentsCount:installments.length,installmentAmount:Math.round(Math.max(0,nextTotal-nextInitial)/installments.length),saldo_pendiente:Math.max(0,nextTotal-nextInitial-nextPaid),pending:Math.max(0,nextTotal-nextInitial-nextPaid),status:nextTotal-nextInitial-nextPaid<=0?'PAGADO':'PENDIENTE'};const creditIndex=store.collection.credits.findIndex(entry=>String(entry.id)===String(id));store.collection.credits[creditIndex]=updated;store.collection.installments=(store.collection.installments||[]).filter(entry=>String(entry.creditId??entry.credito_id??'')!==String(id)).concat(installments.map(quota=>({...quota,creditId:id})));await store.save({notify:false});$('#modal-root').innerHTML='';render();showToast('Credito y cuotas actualizados correctamente.');}catch(error){showToast(error.message,'error');}};
	$('#credit-edit-form').addEventListener('click',event=>{if(!event.target.closest('[data-action="add-credit-quota"]'))return;const form=document.querySelector('#credit-edit-form'),list=form.querySelector('.credit-quota-list'),index=list.children.length;const row=document.createElement('div');row.className='credit-quota-row';row.innerHTML=`<strong>Cuota ${index+1}</strong><input class="field" type="date" data-quota-date value="${defaultDate(index)}" required><input class="field" type="number" min="0" step="1" data-quota-amount value="0" required><input class="field" type="number" min="0" step="1" data-quota-paid value="0" required>`;list.append(row);form.querySelector('[name="installmentsCount"]').value=list.children.length;});
}
function openCreditEditModal(id){return openCreditScheduleEditModal(id);}
document.addEventListener('click',event=>{
	const button=event.target.closest('[data-action="retry-hydration"]');
	if(!button)return;
	button.disabled=true;
	boot();
});
boot();

document.addEventListener('click',event=>{
	const result=event.target.closest('.customer-result[data-customer-id]');
	if(!result)return;
	event.stopPropagation();
	state.customerId=result.dataset.customerId;
	const selected=store.collection.customers.find(customer=>String(customer.id)===String(state.customerId));
	const search=$('#customer-search');
	const results=$('#customer-results');
	if(search)search.value='';
	if(results){results.innerHTML='';results.classList.remove('is-open');}
	if(search)search.setAttribute('aria-expanded','false');
	syncInvoiceCustomer();
},true);

document.addEventListener('click',event=>{const action=event.target.closest('[data-action]')?.dataset.action;if(action==='new-external-payable'){event.preventDefault();event.stopImmediatePropagation();externalPayableModalV2();}if(action==='supplier-payment'){event.preventDefault();event.stopImmediatePropagation();supplierPaymentModal();}},true);

async function openUserPermissionsModal(userId){const user=store.collection.users.find(item=>String(item.id)===String(userId)||String(item.authAccountId||'')===String(userId));if(!user)return showToast('No se encontro el usuario.','error');if(!hasManagedUserAccount(user)){openEditUserModal(user.id,true);return;}const permissionUserId=user.authAccountId||user.id;const resources=['Usuarios','Locales','Ventas','Compras','Traslados','Inventario','Productos','Clientes','Proveedores','Creditos','Cartera','Apartados','Gastos','Reportes'];let current=[];try{const payload=await api.get(`/api/users/${encodeURIComponent(permissionUserId)}/permissions`,{headers:{'X-Tenant-ID':activeTenantId()}});current=payload.items||[];}catch(error){showToast('No se pudieron cargar los permisos.','error');return;}const allowed=(resource,action)=>current.some(item=>item.resource===resource&&item.action===action&&item.allowed);$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="permissions-form"><button type="button" class="modal-close">×</button><p class="eyebrow">ADMINISTRACION</p><h2>Permisos: ${user.name||user.displayName||user.username}</h2>${resources.map(resource=>`<div class="permission-row"><strong>${resource}</strong>${['view','create','edit','delete'].map(action=>`<label><input type="checkbox" name="${resource}:${action}" ${allowed(resource,action)?'checked':''}> ${action==='view'?'Ver':action==='create'?'Crear':action==='edit'?'Editar':'Eliminar'}</label>`).join('')}</div>`).join('')}<button class="primary wide">Guardar permisos</button></form></div>`;$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';$('#permissions-form').onsubmit=async event=>{event.preventDefault();const form=new FormData(event.target);const permissions=[];resources.forEach(resource=>['view','create','edit','delete'].forEach(action=>permissions.push({resource,action,allowed:form.has(`${resource}:${action}`)})));try{await persistCatalogRecord(`/api/users/${encodeURIComponent(permissionUserId)}/permissions`,{permissions});$('#modal-root').innerHTML='';showToast('Permisos guardados correctamente.');}catch(error){showToast(error.message,'error');}};
}
document.addEventListener('click',event=>{const button=event.target.closest('[data-action="user-permissions"]');if(button)openUserPermissionsModal(button.dataset.userId);});

function pickRemoteNumber(row = {}, keys = []) {
	for (const key of keys) {
		if (!row || !Object.prototype.hasOwnProperty.call(row, key)) continue;
		const value = row[key];
		if (value === null || value === undefined || value === '') continue;
		const parsed = Number(value);
		if (Number.isFinite(parsed)) return parsed;
	}
	return 0;
}

function parseRemoteRowData(item = {}) {
	const raw = item && item.data_json;
	if (!raw) return item;
	try {
		const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
		if (parsed && typeof parsed === 'object') return { ...item, ...parsed };
	} catch (error) {
		// Ignorar si el JSON anidado no es válido.
	}
	return item;
}

function ensureRemoteHistoryCollections() {
	if (!store.collection.remoteMode) return;
	const storeByCode = new Map((store.collection.stores || []).map(item => [String(item.code || item.id || '').toUpperCase(), item.id]));
	const storeByName = new Map((store.collection.stores || []).map(item => [String(item.name || '').toUpperCase(), item.id]));
	const customerCandidates = [...(Array.isArray(store.collection.customers) ? store.collection.customers : []), ...(Array.isArray(store.collection.clientes) ? store.collection.clientes : [])];
	const customerByName = new Map(customerCandidates.map(item => [String(item.name || item.nombre || '').trim().toLowerCase(), String(item.id ?? '')]));
	const customerByDocument = new Map(customerCandidates.map(item => [String(item.document || item.documento || '').trim(), String(item.id ?? '')]));
	const resolveCustomerId = row => {
		const direct = [row.customerId, row.cliente_id, row.id_cliente, row.customer_id, row.clienteId, row.id_cliente_telegram];
		for (const candidate of direct) {
			if (candidate !== undefined && candidate !== null && candidate !== '') return String(candidate);
		}
		const names = [row.customer, row.cliente, row.cliente_nombre, row.nombre_cliente, row.name, row.nombre];
		for (const name of names) {
			if (!name) continue;
			const key = String(name).trim().toLowerCase();
			if (customerByName.has(key)) return customerByName.get(key);
		}
		const docs = [row.document, row.documento, row.numero_documento];
		for (const doc of docs) {
			if (!doc) continue;
			const key = String(doc).trim();
			if (customerByDocument.has(key)) return customerByDocument.get(key);
		}
		return '';
	};
	const getStoreId = value => {
		if (!value && value !== 0) return '';
		const text = String(value).trim();
		if (!text) return '';
		return storeByCode.get(text.toUpperCase()) || storeByName.get(text.toUpperCase()) || text;
	};
	const movementProducts = Array.isArray(store.collection.movementProducts) ? store.collection.movementProducts : (Array.isArray(store.collection.movimiento_productos) ? store.collection.movimiento_productos : []);
	const detailsByMovement = new Map();
	movementProducts.forEach(detail => {
		const key = String(detail.movimiento_id ?? detail.movement_id ?? detail.movimiento ?? '');
		if (!key) return;
		const bucket = detailsByMovement.get(key) || [];
		bucket.push(detail);
		detailsByMovement.set(key, bucket);
	});
	const joinSales = [...(Array.isArray(store.collection.sales) ? store.collection.sales : []), ...(Array.isArray(store.collection.movimientos) ? store.collection.movimientos.filter(item => String(item.tipo || '').toUpperCase() === 'VENTA') : [])];
	store.collection.sales = joinSales.map(item => {
		const row = parseRemoteRowData(item);
		const detailRows = detailsByMovement.get(String(row.id ?? row.movimiento_id ?? row.movement_id ?? '')) || [];
		const items = Array.isArray(row.items) && row.items.length ? row.items : detailRows.map(detail => ({
			productId: String(detail.codigo || detail.producto || detail.descripcion || ''),
			name: String(detail.descripcion || detail.producto || detail.codigo || 'Producto'),
			quantity: Number(detail.cantidad || 0),
			price: Number(detail.precio_unitario || 0),
			subtotal: Number(detail.precio_total || 0),
		}));
		return {
			...row,
			id: String(row.id ?? row.factura ?? row.numero_factura ?? row.invoiceId ?? ''),
			customerId: resolveCustomerId(row),
			customer: String(row.customer ?? row.cliente ?? row.cliente_nombre ?? row.customer_name ?? row.nombre_cliente ?? 'Cliente'),
			storeId: getStoreId(row.storeId ?? row.local_id ?? row.local ?? row.local_origen ?? row.local_destino),
			date: String(row.date ?? row.fecha ?? row.fecha_venta ?? row.createdAt ?? ''),
			paymentMethod: String(row.paymentMethod ?? row.metodo_pago ?? row.forma_pago ?? 'Sin dato'),
			total: pickRemoteNumber(row, ['total_venta', 'valor_total', 'monto', 'total', 'valor', 'amount']),
			status: String(row.status ?? row.estado ?? 'Completada'),
			items,
			vendedor: String(row.vendedor ?? row.seller ?? row.empleado ?? row.usuario ?? row.vendor ?? row.createdBy ?? row.created_by ?? 'No informado'),
			seller: String(row.vendedor ?? row.seller ?? row.empleado ?? row.usuario ?? row.vendor ?? row.createdBy ?? row.created_by ?? ''),
			movimiento_id: row.movimiento_id ?? row.id ?? '',
		};
	});
	store.collection.ventas = store.collection.sales;
	store.collection.credits = (Array.isArray(store.collection.credits) ? store.collection.credits : []).map(item => {
		const row = parseRemoteRowData(item);
		const sale = Array.isArray(store.collection.sales) ? store.collection.sales.find(candidate => String(candidate.id) === String(row.venta_id ?? row.saleId ?? '')) : null;
		return {
			...row,
			id: String(row.id ?? 'CR-01'),
			customerId: resolveCustomerId(row) || (sale ? sale.customerId : ''),
			customer: String(row.customer ?? row.cliente ?? sale?.customer ?? 'Sin cliente'),
			date: String(row.date ?? row.fecha ?? row.creado_en ?? ''),
			total: pickRemoteNumber(row, ['total', 'valor_total', 'monto', 'amount']),
			initial: pickRemoteNumber(row, ['initial', 'abono_inicial', 'cuota_inicial', 'downPayment']),
			paid: pickRemoteNumber(row, ['paid', 'pagado', 'abonos', 'valor_pagado']),
			saldo_pendiente: pickRemoteNumber(row, ['saldo_pendiente', 'balance', 'pendingBalance']),
			status: String(row.status ?? row.estado ?? 'PENDIENTE'),
		};
	});
	store.collection.apartados = (Array.isArray(store.collection.apartados) ? store.collection.apartados : []).map(item => {
		const row = parseRemoteRowData(item);
		return {
			...row,
			id: String(row.id ?? row.numero_recibo ?? 'APT-01'),
			customerId: resolveCustomerId(row),
			customer: String(row.customer ?? row.cliente ?? row.cliente_nombre ?? 'Sin cliente'),
			total: pickRemoteNumber(row, ['total', 'valor_total', 'monto', 'amount']),
			initial: pickRemoteNumber(row, ['initial', 'abono_inicial', 'cuota_inicial', 'downPayment']),
			paid: pickRemoteNumber(row, ['paid', 'valor_pagado', 'pagado']),
			saldo_pendiente: pickRemoteNumber(row, ['saldo_pendiente', 'balance', 'pendingBalance']),
			date: String(row.date ?? row.fecha ?? row.creado_en ?? ''),
			status: String(row.status ?? row.estado ?? 'Activo'),
			storeId: getStoreId(row.storeId ?? row.local_id ?? row.local),
		};
	});
	store.collection.expenses = (Array.isArray(store.collection.gastos) ? store.collection.gastos : []).map(item => {
		const row = parseRemoteRowData(item);
		return {
			...row,
			id: String(row.id ?? 'GASTO-01'),
			date: String(row.date ?? row.fecha ?? ''),
			storeId: getStoreId(row.storeId ?? row.local_id ?? row.local),
			category: String(row.category ?? row.categoria ?? 'General'),
			description: String(row.description ?? row.detalle ?? row.descripcion ?? 'Sin descripción'),
			amount: pickRemoteNumber(row, ['amount', 'valor', 'total', 'monto']),
			paymentMethod: String(row.paymentMethod ?? row.metodo_pago ?? 'N/A'),
			createdBy: String(row.createdBy ?? row.empleado ?? row.usuario ?? 'Sistema')
		};
	});
	store.collection.gastos = store.collection.expenses;
	store.collection.fuelRecords = (Array.isArray(store.collection.gasolina) ? store.collection.gasolina : []).map(item => {
		const row = parseRemoteRowData(item);
		return {
			...row,
			id: String(row.id ?? 'FUE-01'),
			date: String(row.date ?? row.fecha ?? ''),
			storeId: getStoreId(row.storeId ?? row.local_id ?? row.local),
			vehicle: String(row.vehicle ?? row.carro ?? row.vehiculo ?? 'N/A'),
			driver: String(row.driver ?? row.conductor ?? row.empleado ?? 'N/A'),
			quantity: pickRemoteNumber(row, ['quantity', 'cantidad', 'litros', 'galones']),
			amount: pickRemoteNumber(row, ['amount', 'valor', 'total', 'monto']),
			unit: String(row.unit ?? (Number(row.quantity ?? row.cantidad ?? row.galones ?? 0) > 0 ? 'galones' : 'litros')),
			mileage: Number(row.mileage ?? row.kilometraje ?? row.km_actual ?? 0),
			station: String(row.station ?? row.estacion ?? row.lugar ?? 'N/A')
		};
	});
	store.collection.gasolina = store.collection.fuelRecords;
	store.collection.movimientos = Array.isArray(store.collection.movements) ? store.collection.movements : (Array.isArray(store.collection.movimientos) ? store.collection.movimientos : []);
	store.collection.purchases = (Array.isArray(store.collection.movimientos) ? store.collection.movimientos.filter(item => String(item.tipo || '').toUpperCase() === 'ENTRADA') : []).map(item => {
		const row = parseRemoteRowData(item);
		const details = detailsByMovement.get(String(row.id)) || [];
		const total = Number(row.total ?? row.valor ?? row.monto ?? details.reduce((sum, detail) => sum + Number(detail.precio_total ?? detail.precio_unitario ?? 0) * Number(detail.cantidad ?? 1), 0) ?? 0);
		return {
			...row,
			id: String(row.id ?? 'ENTR-01'),
			storeId: getStoreId(row.local_id ?? row.local),
			createdAt: String(row.fecha ?? row.creado_en ?? ''),
			supplierName: String(row.proveedor ?? row.empleado ?? 'Proveedor'),
			total,
			status: String(row.estado ?? 'RECIBIDA')
		};
	});
}

function normalizeRemoteTransfers() {
	if (!store.collection.remoteMode) return;
  store.collection.transfers=(store.collection.transfers || []).map(item => {
    const status=String(item.estado || item.status || 'COMPLETADO').toUpperCase();
    const items=Array.isArray(item.items) && item.items.length ? item.items : [{ productId:String(item.codigo || ''), quantity:Number(item.cantidad || 0) }];
    return { ...item, id:String(item.id), originStoreId:String(item.originStoreId || item.local_origen_id || item.local_origen || ''), destinationStoreId:String(item.destinationStoreId || item.local_destino_id || item.local_destino || ''), createdAt:item.createdAt || item.fecha || item.creado_en || '', createdBy:String(item.createdBy || item.usuario_id || item.empleado || ''), status:status === 'COMPLETADO' ? 'RECIBIDO' : status, items:items.map(detail => ({ ...detail, productId:String(detail.productId || detail.codigo || ''), quantity:Number(detail.quantity ?? detail.cantidad ?? 0) })) };
  });
	render();
}
async function repairTalonario15301(){
	const item=(store.collection.talonarios||[]).find(entry=>String(entry.type).toUpperCase()==='REMISION'&&Number(entry.startNumber)===15301&&Number(entry.endNumber)===15350);
	if(!item)return;
	item.storeId='INV CRR 5 3 26';
	item.destinationName='INV CRR 5 3 26';
	item.status='TERMINADO';
	item.currentNumber=Math.max(Number(item.currentNumber||0),15347);
	try{await persistDomainRecord('talonarios',item);}catch(error){console.warn('No se pudo actualizar el talonario 15301-15350:',error.message);}
}
const configuredTalonariosActivos=[
	{local:'INV CARTAGENITA',aliases:['Cartagenita','Cartagenita / Vital'],type:'REMISION',startNumber:15451,endNumber:15500,currentNumber:15496},
	{local:'INV CARTAGENITA II',aliases:['Cartagenita II'],type:'REMISION',startNumber:15851,endNumber:15900,currentNumber:15857},
	{local:'INV CRR 5 3 17',aliases:['Local Esquina'],type:'REMISION',startNumber:14051,endNumber:14100,currentNumber:14100,active:false},
	{local:'INV CRR 5 3 26',aliases:['Cr 5 #3-26','Cr 5 -3-26'],type:'REMISION',startNumber:15801,endNumber:15850,currentNumber:15821},
	{local:'INV CRR 5 5 56',aliases:['Cr 5 - 56','Cr 5 #5 Sur'],type:'REMISION',startNumber:15701,endNumber:15750,currentNumber:15734},
	{local:'INV CRR 7 6A 15',aliases:['Cr 7 #6A-15'],type:'REMISION',startNumber:15651,endNumber:15700},
	{local:'INV MANABLANCA',aliases:['Manablanca','Local Manablanca'],type:'REMISION',startNumber:15751,endNumber:15800,currentNumber:15791},
	{local:'INV CARTAGENITA',aliases:['Cartagenita'],type:'RECIBO',startNumber:5551,endNumber:5600,currentNumber:5550},
	{local:'INV CARTAGENITA II',aliases:['Cartagenita II'],type:'RECIBO',startNumber:5751,endNumber:5800,currentNumber:5750},
	{local:'INV CRR 5 3 17',aliases:[],type:'RECIBO',startNumber:5101,endNumber:5150,currentNumber:5100},
	{local:'INV CRR 5 3 26',aliases:['Cr 5 #3-26','Cr 5 -3-26'],type:'RECIBO',startNumber:5651,endNumber:5700,currentNumber:5650},
	{local:'INV CRR 5 5 56',aliases:['Cr 5 - 56','Cr 5 #5 Sur'],type:'RECIBO',startNumber:5501,endNumber:5550,currentNumber:5500},
	{local:'INV MANABLANCA',aliases:['Manablanca','Local Manablanca'],type:'RECIBO',startNumber:5701,endNumber:5750,currentNumber:5700}
];
const talonarioNameKey=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Z0-9]/gi,'').toUpperCase();
async function seedConfiguredTalonariosActivos(){
	if(!Array.isArray(store.collection.talonarios))store.collection.talonarios=[];
	const sales=store.collection.sales||[];
	for(const config of configuredTalonariosActivos){
		const localKeys=[config.local,...(config.aliases||[])].map(talonarioNameKey);
		const local=store.collection.stores.find(item=>localKeys.includes(talonarioNameKey(item.id))||localKeys.includes(talonarioNameKey(item.name)));
		const storeId=local?.id||config.local;
		const matches=store.collection.talonarios.filter(entry=>String(entry.type).toUpperCase()===config.type&&Number(entry.startNumber)===config.startNumber&&Number(entry.endNumber)===config.endNumber);
		let item=matches.find(entry=>!entry.historical&&!entry.historicalDate&&(localKeys.includes(talonarioNameKey(entry.storeId))||localKeys.includes(talonarioNameKey(entry.destinationName))||talonarioNameKey(entry.storeId)===talonarioNameKey(storeId)));
		if(!item)item=matches.find(entry=>!entry.historical&&!entry.historicalDate&&talonarioNameKey(entry.storeId)==='INVCRR5326'&&String(entry.status||'').toUpperCase()==='ALMACENADO'&&!entry.destinationStoreId);
		const newerRangeInUse=store.collection.talonarios.some(entry=>
			String(entry.type).toUpperCase()===config.type
			&&Number(entry.startNumber)>config.startNumber
			&&[entry.storeId,entry.destinationName].some(value=>localKeys.includes(talonarioNameKey(value)))
			&&!entry.historical
			&&!entry.historicalDate
			&&talonarioSalesDocuments(entry,sales).length>0
		);
		if(!item&&newerRangeInUse)continue;
		let shouldPersist=false;
		let isNew=false;
		if(!item){
			item={id:`TAL-ACTIVO-${config.type}-${config.startNumber}-${talonarioNameKey(config.local)}`,type:config.type,startNumber:config.startNumber,endNumber:config.endNumber,currentNumber:config.currentNumber??config.startNumber-1,storeId,destinationName:local?.name||config.local,status:config.active===false?'TERMINADO':'EN_USO',sentFrom:'INV CRR 5 3 26',historical:false};
			store.collection.talonarios.push(item);
			shouldPersist=true;
			isNew=true;
		}else{
			const destinationName=local?.name||config.local;
			const documents=talonarioSalesDocuments(item,sales);
			const nextCurrent=Math.max(Number(item.currentNumber??config.startNumber-1),Number(config.currentNumber??config.startNumber-1),...documents);
			const nextStatus=config.active===false||newerRangeInUse||nextCurrent>=Number(item.endNumber||item.startNumber)?'TERMINADO':'EN_USO';
			shouldPersist=String(item.storeId)!==String(storeId)||String(item.destinationName)!==String(destinationName)||String(item.status||'').toUpperCase()!==nextStatus||Number(item.currentNumber)!==nextCurrent;
			item.storeId=storeId;item.destinationName=destinationName;item.currentNumber=nextCurrent;item.status=nextStatus;
		}
		if(shouldPersist&&isNew)try{await persistDomainRecord('talonarios',item);}catch(error){console.warn('No se pudo preparar talonario activo:',error.message);}
	}
	const replacedActiveRanges=[[15301,15350,'INV CRR 5 3 26'],[15601,15650,'INV CRR 5 5 56']];
	for(const [startNumber,endNumber,localName] of replacedActiveRanges){
		const matches=store.collection.talonarios.filter(item=>String(item.type).toUpperCase()==='REMISION'&&Number(item.startNumber)===startNumber&&Number(item.endNumber)===endNumber&&(talonarioNameKey(item.storeId)===talonarioNameKey(localName)||talonarioNameKey(item.destinationName)===talonarioNameKey(localName)));
		for(const item of matches.filter(candidate=>String(candidate.status||'').toUpperCase()==='EN_USO')){
			item.status='TERMINADO';
			try{await persistDomainRecord('talonarios',item);}catch(error){console.warn('No se pudo retirar talonario reemplazado:',error.message);}
		}
	}
}
function openTalonarioJustificationModal(talonarioId, number){
	const talonario=(store.collection.talonarios||[]).find(item=>String(item.id)===String(talonarioId));
	if(!talonario)return;
	openTalonarioJustificationForm(talonario, number, null);
}
function openTalonarioJustificationForm(talonario, number, existing){
	const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
	const products=(store.collection.products||[]).filter(product=>product.active!==false&&Number(product.active)!==0&&String(product.status||'').toUpperCase()!=='INACTIVO');
	const productOptions=products.map(product=>`<option value="${escapeHtml(product.id||product.code)}">${escapeHtml(product.name||product.nombre||product.code||product.id)} · ${escapeHtml(product.code||product.id)}</option>`).join('');
	const initialReason=existing&&String(existing.reason||'').toUpperCase()==='ANULADA'&&/venta\s+no\s+registrada/i.test(String(existing.notes||''))?'VENTA_NO_REGISTRADA':String(existing?.reason||'ANULADA').toUpperCase();
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><form class="modal" id="talonario-justification-form" data-existing-justification-id="${escapeHtml(existing?.id||'')}"><button type="button" class="modal-close">×</button><p class="eyebrow">CONTROL DE CONSECUTIVOS</p><h2>${existing?'Convertir justificación':'Justificar'} ${Number(number).toLocaleString('es-CO')}</h2><p class="muted">${escapeHtml(talonario.destinationName||talonario.storeId||'Sin local')} · ${escapeHtml(talonario.type||'REMISION')}</p><input type="hidden" name="talonarioId" value="${escapeHtml(talonario.id)}"><input type="hidden" name="number" value="${escapeHtml(number)}"><label class="input-label">Motivo<select class="field" name="reason" required><option value="ANULADA" ${initialReason==='ANULADA'?'selected':''}>Anulada</option><option value="VENTA_NO_REGISTRADA" ${initialReason==='VENTA_NO_REGISTRADA'?'selected':''}>Venta no registrada (histórica)</option><option value="DANADA" ${initialReason==='DANADA'?'selected':''}>Dañada</option><option value="PERDIDA" ${initialReason==='PERDIDA'?'selected':''}>Perdida</option><option value="ERROR_DIGITACION" ${initialReason==='ERROR_DIGITACION'?'selected':''}>Error de digitación</option><option value="NO_UTILIZADA" ${initialReason==='NO_UTILIZADA'?'selected':''}>No utilizada</option><option value="OTRO" ${initialReason==='OTRO'?'selected':''}>Otro</option></select></label><label class="input-label">Observación<textarea class="field" name="notes" rows="3" required>${escapeHtml(existing?.notes||'')}</textarea></label><section data-historical-sale-fields hidden><p class="muted">Se guardará en el historial con la fecha original y sin modificar las existencias.</p><label class="input-label">Fecha original de la venta<input class="field" type="date" name="saleDate"></label><label class="input-label">Cliente (opcional)<input class="field" name="customer" maxlength="160" placeholder="Cliente contado"></label><label class="input-label">Medio de pago<input class="field" name="paymentMethod" maxlength="80" placeholder="Sin dato"></label><label class="input-label">Buscar producto<select class="field" name="productSearch"><option value="">Selecciona un producto</option>${productOptions}</select></label><div class="detail-grid"><label class="input-label">Cantidad<input class="field" name="productQuantity" type="number" min="1" step="1" value="1"></label><label class="input-label">Valor unitario<input class="field" name="productUnitPrice" type="number" min="1" step="1"></label></div><button type="button" class="secondary" data-add-historical-product>Agregar producto</button><div data-historical-sale-items></div><strong data-historical-sale-total>Total: $0</strong></section><button class="primary wide" data-submit-justification>${initialReason==='VENTA_NO_REGISTRADA'?'Registrar venta histórica':'Guardar justificación'}</button></form></div>`;
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
	setupHistoricalSaleForm($('#talonario-justification-form'));
	if(initialReason==='VENTA_NO_REGISTRADA')$('#talonario-justification-form [data-historical-sale-fields]').hidden=false;
}
function setupHistoricalSaleForm(form){
	const fields=form.querySelector('[data-historical-sale-fields]');
	const reason=form.elements.reason;
	const rows=form.querySelector('[data-historical-sale-items]');
	const total=form.querySelector('[data-historical-sale-total]');
	const submit=form.querySelector('[data-submit-justification]');
	const productSelect=form.elements.productSearch;
	const availableProducts=[...productSelect.options].slice(1).map(option=>({id:option.value,label:option.textContent}));
	const productFilter=document.createElement('input');
	productFilter.type='search';productFilter.className='field';productFilter.placeholder='Escribe nombre o código del producto';productFilter.setAttribute('aria-label','Buscar producto');
	productSelect.before(productFilter);
	productFilter.addEventListener('input',()=>{
		const query=productFilter.value.trim().toLocaleLowerCase();
		productSelect.replaceChildren(new Option('Selecciona un producto',''));
		availableProducts.filter(product=>product.label.toLocaleLowerCase().includes(query)).forEach(product=>productSelect.add(new Option(product.label,product.id)));
	});
	let items=[];
	const renderItems=()=>{
		form.dataset.historicalItems=JSON.stringify(items);
		rows.innerHTML=items.length?`<div class="table-wrap"><table><thead><tr><th>Producto</th><th>Cantidad</th><th>Valor unitario</th><th>Subtotal</th><th></th></tr></thead><tbody>${items.map((item,index)=>`<tr><td>${String(item.name).replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]))}</td><td>${item.quantity}</td><td>${money(item.unitPrice)}</td><td>${money(item.quantity*item.unitPrice)}</td><td><button type="button" class="table-action danger-text" data-remove-historical-product="${index}">Quitar</button></td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">Agrega los productos incluidos en la factura.</p>';
		total.textContent=`Total: ${money(items.reduce((sum,item)=>sum+item.quantity*item.unitPrice,0))}`;
	};
	const syncReason=()=>{const isHistorical=reason.value==='VENTA_NO_REGISTRADA';fields.hidden=!isHistorical;submit.textContent=isHistorical?'Registrar venta histórica':'Guardar justificación';};
	reason.addEventListener('change',syncReason);
	form.querySelector('[data-add-historical-product]').addEventListener('click',()=>{
		const productId=String(form.elements.productSearch.value||'');
		const product=(store.collection.products||[]).find(item=>String(item.id||item.code)===productId);
		const quantity=Number(form.elements.productQuantity.value);
		const unitPrice=Number(form.elements.productUnitPrice.value||product?.salePrice||product?.price||product?.precio_venta||0);
		if(!product||!Number.isInteger(quantity)||quantity<1||!Number.isInteger(unitPrice)||unitPrice<1){showToast('Selecciona un producto e indica cantidad y valor unitario válidos.','error');return;}
		const existing=items.find(item=>item.productId===productId&&item.unitPrice===unitPrice);
		if(existing)existing.quantity+=quantity;
		else items.push({productId,quantity,unitPrice,name:String(product.name||product.nombre||product.code||product.id)});
		form.elements.productSearch.value='';
		form.elements.productQuantity.value='1';
		form.elements.productUnitPrice.value='';
		renderItems();
	});
	rows.addEventListener('click',event=>{
		const button=event.target.closest('[data-remove-historical-product]');
		if(!button)return;
		items.splice(Number(button.dataset.removeHistoricalProduct),1);
		renderItems();
	});
	syncReason();
	renderItems();
}
function openTalonarioJustificationsModal(talonarioId){
	const talonario=(store.collection.talonarios||[]).find(item=>String(item.id)===String(talonarioId));
	if(!talonario)return showToast('No se encontro el talonario para consultar sus justificaciones.','error');
	const escapeHtml=value=>String(value??'-').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
	const reasonLabels={ANULADA:'Anulada',VENTA_NO_REGISTRADA:'Venta no registrada',DANADA:'Dañada',PERDIDA:'Perdida',ERROR_DIGITACION:'Error de digitación',NO_UTILIZADA:'No utilizada',OTRO:'Otro'};
	const documents=justifiedTalonarioDocumentsForLocal(talonario,store.collection.talonarios||[],store.collection.talonarioJustifications||[]);
	const entries=documents.length
		?`<div class="talonario-justifications-list">${documents.map(document=>{const record=(store.collection.talonarioJustifications||[]).find(item=>String(item.talonarioId)===String(document.talonarioId)&&Number(item.number)===Number(document.number));const canConvert=record&&String(record.reason||'').toUpperCase()==='ANULADA'&&/venta\s+no\s+registrada/i.test(String(record.notes||''))&&!record.historicalSaleId;return `<article class="talonario-justification-entry"><div class="talonario-justification-heading"><strong>${Number(document.number).toLocaleString('es-CO')}</strong><span>${escapeHtml(reasonLabels[document.reason.toUpperCase()]||document.reason||'Sin motivo')}</span></div><p>${escapeHtml(document.notes||'Sin observación')}</p>${canConvert?`<button type="button" class="table-action" data-action="convert-talonario-justification" data-justification-id="${escapeHtml(record.id)}" data-talonario-id="${escapeHtml(record.talonarioId)}" data-talonario-number="${Number(record.number)}">Registrar venta histórica</button>`:''}</article>`;}).join('')}</div>`
		:'<p class="muted">No hay consecutivos justificados para este local.</p>';
	$('#modal-root').innerHTML=`<div class="modal-backdrop"><section class="modal talonario-justifications-modal" role="dialog" aria-modal="true" aria-labelledby="talonario-justifications-title"><button type="button" class="modal-close" aria-label="Cerrar">×</button><p class="eyebrow">CONTROL DE CONSECUTIVOS</p><h2 id="talonario-justifications-title">Justificaciones</h2><p class="muted">${escapeHtml(talonario.destinationName||talonario.storeId||'Sin local')} · ${escapeHtml(talonario.type||'REMISION')}</p>${entries}</section></div>`;
	$('.modal-close').onclick=()=>$('#modal-root').innerHTML='';
}
async function saveTalonarioJustification(form){
	const values=Object.fromEntries(new FormData(form));
	const number=Number(values.number);
	if(!Number.isInteger(number)||!String(values.notes||'').trim())throw new Error('El motivo y la observacion son obligatorios.');
	if(!Array.isArray(store.collection.talonarioJustifications))store.collection.talonarioJustifications=[];
	const existing=store.collection.talonarioJustifications.find(item=>String(item.talonarioId)===String(values.talonarioId)&&Number(item.number)===number&&String(item.status||'JUSTIFICADA').toUpperCase()==='JUSTIFICADA');
	if(String(values.reason)==='VENTA_NO_REGISTRADA'){
		await saveHistoricalTalonarioSale(form,values,existing);
		return;
	}
	if(existing)throw new Error('Este consecutivo ya tiene una justificacion.');
	const justification={id:generateId('TJU',store.collection.talonarioJustifications),talonarioId:String(values.talonarioId),number,reason:String(values.reason),notes:String(values.notes).trim(),status:'JUSTIFICADA',createdAt:new Date().toISOString(),createdBy:JSON.parse(localStorage.getItem('famimuebles-user')||'{}').username||'usuario'};
	await persistDomainRecord('talonarioJustifications',justification);
	store.collection.talonarioJustifications.push(justification);if(isStaticDeployment())await store.save({notify:false});$('#modal-root').innerHTML='';render();showToast('Consecutivo justificado correctamente.');
}
async function saveHistoricalTalonarioSale(form,values,existing){
	const items=JSON.parse(form.dataset.historicalItems||'[]');
	if(!String(values.saleDate||'').trim())throw new Error('Selecciona la fecha original de la venta.');
	if(!items.length)throw new Error('Agrega al menos un producto a la venta histórica.');
	if(existing&&String(existing.reason||'').toUpperCase()!=='ANULADA'&&String(existing.reason||'').toUpperCase()!=='VENTA_NO_REGISTRADA')throw new Error('Solo puedes convertir una justificación anulada en venta histórica.');
	if(existing?.historicalSaleId)throw new Error('Esta justificación ya tiene una venta histórica asociada.');
	const justification={...(existing||{}),id:existing?.id||generateId('TJU',store.collection.talonarioJustifications),talonarioId:String(values.talonarioId),number:Number(values.number),reason:'VENTA_NO_REGISTRADA',notes:String(values.notes).trim(),status:'JUSTIFICADA',createdAt:existing?.createdAt||new Date().toISOString(),createdBy:existing?.createdBy||JSON.parse(localStorage.getItem('famimuebles-user')||'{}').username||'usuario'};
	const saleId=generateId('VEN',store.collection.sales||[]);
	const talonario=(store.collection.talonarios||[]).find(item=>String(item.id)===String(values.talonarioId));
	const talonarioStore=String(talonario?.destinationName||talonario?.storeId||'');
	const matchingStore=(store.collection.stores||[]).find(candidate=>[candidate.id,candidate.code,candidate.name].some(value=>String(value||'').trim()===talonarioStore.trim()));
	const payload={id:saleId,saleId,requestId:saleId,tenantId:activeTenantId(),storeId:String(matchingStore?.id||talonarioStore),invoiceNumber:String(values.number),date:String(values.saleDate),customer:String(values.customer||'Cliente contado').trim()||'Cliente contado',paymentMethod:String(values.paymentMethod||'Sin dato').trim()||'Sin dato',items,justification};
	const response=await api.post('/api/catalog/historical-sale',payload,{headers:{'X-Tenant-ID':activeTenantId(),'Idempotency-Key':saleId}});
	if(!response?.saleId)throw new Error('El servidor no confirmó el registro de la venta histórica.');
	const savedJustification=response.justification||{...justification,historicalSaleId:String(response.saleId),saleDate:response.date||payload.date,saleTotal:response.total,items:response.items||items,inventoryEffect:false};
	const justificationIndex=store.collection.talonarioJustifications.findIndex(item=>String(item.id)===String(savedJustification.id));
	if(justificationIndex===-1)store.collection.talonarioJustifications.push(savedJustification);
	else store.collection.talonarioJustifications[justificationIndex]=savedJustification;
	const saleItems=(response.items||items).map(item=>({...item,price:item.unitPrice??item.price,subtotal:Number(item.quantity||0)*Number(item.unitPrice??item.price??0)}));
	store.collection.sales=upsertSaleRecord(store.collection.sales,{
		id:String(response.id||response.saleId),storeId:payload.storeId,invoiceNumber:payload.invoiceNumber,
		customer:payload.customer,seller:'Sin vendedor',vendedor:'Sin vendedor',date:String(response.date||payload.date),
		paymentMethod:payload.paymentMethod,total:Number(response.total??saleItems.reduce((sum,item)=>sum+item.subtotal,0)),
		status:'VENTA_NO_REGISTRADA',historicalNoStock:true,inventoryEffect:false,items:saleItems,
	});
	$('#modal-root').innerHTML='';
	render();
	showToast('Venta histórica registrada en el historial sin descontar inventario.');
}