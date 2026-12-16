function contextoInstitucional_(plantilla, actividad, decision) {
  const original=String(plantilla||'');
  const normal=String(actividad||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const asistencia=/\b(?:ceremonia|gala|premiacion|reconocimiento|acto institucional|graduacion|inauguracion|clausura|seminario|charla)\b/.test(normal);
  const deporte=/\b(?:competencia|competicion|campeonato|torneo|partido|copa|liga|representacion|fenaude|ldes|fisu)\b/.test(normal);
  const negacion=/\b(?:no|sin)\s+(?:(?:habra|es|participar[aá]|competir[aá])\s+)?(?:competencia|competicion|representacion|partido)\b/.test(normal);
  const clausula=/(Asimismo,\s+se deja constancia de que\s+el\/la estudiante\s+)participará en representación de la Universidad de Santiago de Chile en\s+(?=\*?\{actividad\})/;
  const reconoce=clausula.test(original);
  let modo='';
  if(decision==='ASISTENCIA'||decision==='REPRESENTACION')modo=decision;
  else if(asistencia&&!deporte&&!negacion)modo='ASISTENCIA';
  else if(deporte&&!asistencia&&!negacion)modo='REPRESENTACION';
  const aviso=reconoce && !modo && normal
    ? 'La actividad no permite distinguir asistencia de representación deportiva. Elige el contexto o revisa la cláusula antes de emitir.' : '';
  return {texto:modo==='ASISTENCIA'&&reconoce?original.replace(clausula,'$1asistirá a '):original,
    modo,aviso};
}
function aplicarTiempoActividad_(plantilla,estado){
  if(estado!=='finalizado'&&estado!=='en_curso')return String(plantilla||'');
  return String(plantilla||'').replace(
    /(Asimismo,\s+se deja constancia de que\s+el\/la estudiante\s+)(participará|asistirá)(?=[^\n]*\{actividad\})[^\n]*/g,
    (original,inicio,verbo)=>{
      const acc=verbo==='asistirá'
        ? (estado==='finalizado'?'asistió':'asiste')
        : (estado==='finalizado'?'participó':'se encuentra participando');
      const evento=estado==='finalizado'?'que se llevó a cabo':'que se desarrolla';
      return inicio+acc+original.slice(inicio.length+verbo.length).replace('que se llevará a cabo',evento);
    });
}
function actividadCartaInstitucional_(actividad,formatoAnterior=false){
  const raw=String(actividad||'').trim();
  if(!raw||/^(el|la|los|las|un|una)\s+/i.test(raw))return raw;
  if(/^(open|campeonato|torneo|encuentro|partido|gran premio|nacional)\b/i.test(raw) ||
     (!formatoAnterior&&/^(acto|seminario)\b/i.test(raw)))return 'el '+raw;
  if(/^(vuelta|competencia|copa|carrera|fecha)\b/i.test(raw) ||
     (!formatoAnterior&&/^(competición|ceremonia|gala|premiación|inauguración|clausura|charla)\b/i.test(raw)))return 'la '+raw;
  return raw;
}
function avisoContextoEmision_(certificado) {
  if(certificado.tipo!=='Certificado de justificación deportiva')return '';
  const texto=String(certificado.textoFinal||'');
  const afirmaRepresentacion=/\b(?:participar[aá]|particip[oó]|participa|se encuentra participando)\s+en representación de la Universidad de Santiago de Chile\b/i.test(texto);
  if(!afirmaRepresentacion)return '';
  const modo=contextoInstitucional_('',certificado.actividad,certificado.contextoActividad).modo;
  if(modo==='ASISTENCIA')return 'El texto todavía afirma representación deportiva. Regenera la cláusula de asistencia o corrige ese párrafo.';
  if(!modo)return 'Confirma si corresponde asistencia o representación deportiva antes de emitir este texto.';
  return '';
}

const App = (() => {
  const state = {
    puedeModificarNomina: false, // Sincronización y revisión de conflictos
    puedeCambiarUrlNomina: false, // Reservado para el administrador
    puedeAdministrarFuncionarios: false,
    funcionarios: [],
    funcionariosRevision: null,
    funcionariosCargando: false,
    solicitudes: [],
    resumen: { total: 0, nueva: 0, enRevision: 0, error: 0 },
    solicitudFilter: '',
    deportistas: [],
    deportistasResumen: { total: 0, completos: 0, pendientes: 0, conflictos: 0, revisar: 0, lastSync: '' },
    deportistasFilter: '',
    deportistasLoaded: false,
    deportistasResumenDisponible: false,
    deportistasSeleccionesCount: 0,
    deportistasConsultaCargando: false,
    deportistasConsultaError: false,
    deportistasSeleccionFilter: '',
    deportistasPagina: 1,
    deportistasPorPagina: 25,
    selectedDeportistaId: null,
    nomina: { configured: false, url: '', spreadsheetName: '', sheetName: '', lastSync: '' },
    pdfConfig: { configured: false, automatic: true, templateName: '', folderName: '', rootFolderName: '', error: '' },
    pdfPreviewValid: false,
    pdfPreviewBase64: '',
    pdfPreviewSignature: '',
    pdfTemplateBase64: '',
    historial: [],
    historialResumen: { total: 0, carpetas: 0, enviados: 0, noEnviados: 0, rehechos: 0 },
    historialFilter: '',
    historialLoaded: false,
    historialPeriodo: '30',
    historialHayMas: false,
    historialSiguienteOffset: 0,
    historialTotalFiltrado: 0,
    historialRequest: 0,
    historialCargando: false,
    historialUltimaCarga: 0,
    configLastLoaded: 0,
    plantillasLoaded: false,
    plantillasData: {},
    plantillasOriginal: {},
    plantillasCorreoOriginal: {asunto:'', cuerpo:''},
    plantillasTipo: '',
    plantillasSection: 'certificados',
    plantillasPendingResolver: null,
    selectedHistoryId: null,
    formsLastSync: '',
    currentSolicitudId: null,
    prepareData: null,
    prepareOrigin: null,
    prepareTextTouched: false,
    prepareUpdatingText: false,
    prepareTimer: null,
  };


  // Conservar únicamente cifras agregadas y fechas. Jamás almacenar nómina,
  // solicitudes o certificados individuales en el navegador.
  const GC_RESUMENES_KEY='usach-cd-resumenes-v22:'+location.pathname;
  function leerResumenesLocales_() {
    try {
      const x=JSON.parse(localStorage.getItem(GC_RESUMENES_KEY)||'{}');
      if(x&&x.nomina&&Number.isFinite(Number(x.nomina.total))){
        state.deportistasResumen=Object.assign({},state.deportistasResumen,x.nomina);
        state.deportistasSeleccionesCount=Math.max(0,Number(x.selecciones)||0);
        state.deportistasResumenDisponible=true;
      }
      if(x&&x.historial&&Number.isFinite(Number(x.historial.total)))
        state.historialResumen=Object.assign({},state.historialResumen,x.historial);
      if(x&&x.solicitudes&&Number.isFinite(Number(x.solicitudes.total)))
        state.resumen=Object.assign({},state.resumen,x.solicitudes);
    }catch(_){}
  }
  function guardarResumenesLocales_() {
    try {
      localStorage.setItem(GC_RESUMENES_KEY,JSON.stringify({
        nomina:state.deportistasResumenDisponible?state.deportistasResumen:null,
        selecciones:state.deportistasSeleccionesCount,
        historial:state.historialResumen,
        solicitudes:state.resumen
      }));
    }catch(_){} // No impedir la app si el almacenamiento está deshabilitado.
  }
  function actualizarResumenNominaLocal_(lista) {
    state.deportistasResumenDisponible=true;
    if(Array.isArray(lista)) {
      const selecciones=new Set();
      lista.forEach(d=>(Array.isArray(d.selecciones)&&d.selecciones.length?d.selecciones:[d.seleccion])
        .filter(Boolean).forEach(nombre=>selecciones.add(String(nombre).trim().toLocaleLowerCase('es'))));
      state.deportistasSeleccionesCount=selecciones.size;
    }
    guardarResumenesLocales_();
  }
  async function cargarResumenNominaVisual_(forzar=false){
    const cerrarCarga=(!state.deportistasResumenDisponible||forzar)
      ?beginPageLoading('deportistas','Actualizando resumen de deportistas...'):()=>{};
    try {
      const data=await serverQuiet('obtenerResumenNominaVisual',forzar===true);
      if(!data||!data.resumen)return;
      // Un resumen leído antes de la última sincronización no reemplaza datos
      // actualizados en esta sesión.
      if(!forzar&&state.deportistasLoaded)return;
      state.deportistasResumen=Object.assign({},state.deportistasResumen,data.resumen);
      state.deportistasSeleccionesCount=Math.max(0,Number(data.selecciones)||0);
      state.deportistasResumenDisponible=true;
      guardarResumenesLocales_();
      renderDeportistas();
    }catch(_){
      // Los totales conservados siguen disponibles si la consulta falla.
      renderDeportistas();
      if(!state.deportistasResumenDisponible){
        const estado=document.getElementById('nomina-status');
        if(estado)estado.textContent='No se pudo cargar el resumen · usa Actualizar';
      }
    }finally{cerrarCarga();}
  }
  function asegurarEstadoHistorial_(){
    const barra=document.querySelector('#page-historial .toolbar');
    if(!barra)return null;
    let el=document.getElementById('gc-historial-carga-estado');
    if(!el){
      el=document.createElement('span');el.id='gc-historial-carga-estado';
      el.className='gc-data-status';el.setAttribute('role','status');
      el.setAttribute('aria-live','polite');
      barra.appendChild(el);
    }
    return el;
  }
  function mostrarCargaHistorial_(texto,cargando){
    const el=asegurarEstadoHistorial_();
    if(el){
      el.textContent=texto||'';
      el.classList.toggle('gc-is-loading',!!cargando);
    }
    const empty=document.getElementById('historial-empty');
    const body=document.getElementById('historial-body');
    if(empty&&body&&!body.children.length){
      empty.textContent=cargando?'Cargando certificados del período…':(texto&&texto.startsWith('No se pudo')?'No se pudo cargar Historial. Vuelve a intentarlo.':'No hay certificados en el período seleccionado.');
      empty.classList.toggle('hidden',!cargando && !!(state.historialLoaded&&state.historialTotalFiltrado));
    }
  }

  let certificatePreviewBusy=false,certificateSaveBusy=false;

  const loadingOperations=new Map(),loadingRoots=new Map();
  let loadingFocus=null;
  const LOADING_MESSAGES={getBootstrapData:'Cargando aplicación...',sincronizarSolicitudes:'Actualizando solicitudes...',
    cargarPantallaDeportistas:'Cargando deportistas...',sincronizarNomina:'Actualizando nómina...',
    listarHistorialCertificados:'Cargando Historial...',listarLotesMigrados:'Cargando carpetas...',
    listarPlantillasConfigurables:'Cargando plantillas...',estadoProyecto:'Cargando configuración...',
    prepararCorreoCertificado:'Preparando correo...',enviarCertificadoCorreo:'Enviando correo...',
    guardarBorradorCorreoCertificado:'Guardando borrador de correo...',prepararVistaPreviaPdfCertificado:'Generando vista previa...',
    guardarCertificadoPdf:'Guardando certificado...',guardarNuevaVersionCertificado:'Guardando nueva versión...'};
  function loadingMessage(method){
    return LOADING_MESSAGES[method]||(/^obtenerDatos|^preparar/.test(method)?'Preparando información...':
      /^listar|^obtener|^analizar|^estado/.test(method)?'Cargando información...':
      /^guardar/.test(method)?'Guardando información...':'Actualizando información...');
  }
  // El límite solo se aplica a consultas de lectura. Nunca se da por fallido un
  // envío o guardado cuyo resultado pueda haber quedado pendiente en el servidor.
  const READ_ONLY_CALLS=new Set([
    'getBootstrapData','obtenerResumenNominaVisual','cargarPantallaDeportistas',
    'consultarHistorialVisual','listarPlantillasConfigurables','consultarReglasRedaccionUSACH','estadoProyecto',
    'listarFuncionariosAutorizados'
  ]);
  const READ_TIMEOUT_MS=45000;
  // Reintentar una sola vez únicamente llamadas idempotentes, y solamente
  // cuando LockService indica que NO se pudo adquirir el candado. Jamás
  // reintentar automáticamente PDF, correos, borradores ni cambios de estado.
  const LOCK_RETRY_SAFE=new Set([
    'getBootstrapData','obtenerResumenNominaVisual','cargarPantallaDeportistas',
    'consultarHistorialVisual','listarPlantillasConfigurables','consultarReglasRedaccionUSACH','estadoProyecto',
    'listarFuncionariosAutorizados','obtenerSolicitudRevision','sincronizarSolicitudes'
  ]);
  function esEsperaCandado_(err){
    const texto=String(err&&err.message||err||'').toLowerCase();
    return /(?:candado|lock)/i.test(texto) &&
      /(?:tiempo de espera|time(?:out|d out)|espera|acquir|expired|obtener)/i.test(texto);
  }
  async function requestServer(method,args,quiet){
    const detailed=document.querySelector('[data-detailed-loading="true"]');
    const loadingToken=quiet||detailed?null:setLoading(true,loadingMessage(method));
    try{
      for(let attempt=0;attempt<2;attempt++){
        let watchdog=null;
        try{
          const result=new Promise((resolve,reject)=>{
            const runner=google.script.run.withSuccessHandler(resolve)
              .withFailureHandler(err=>reject(new Error(err&&err.message?err.message:String(err))));
            try{runner[method](...args);}catch(err){reject(err);}
          });
          if(!READ_ONLY_CALLS.has(method))return await result;
          return await Promise.race([
            result,
            new Promise((_,reject)=>{
              watchdog=setTimeout(()=>reject(new Error('La consulta tardó demasiado. Puedes volver a intentarlo; los últimos datos disponibles se conservarán.')),READ_TIMEOUT_MS);
            })
          ]);
        }catch(err){
          if(attempt===0&&LOCK_RETRY_SAFE.has(method)&&esEsperaCandado_(err)){
            // Espera acotada: la mayoría de las operaciones breves termina
            // antes de la segunda consulta. No duplicar acciones sensibles.
            await new Promise(resolve=>setTimeout(resolve,1200));
            continue;
          }
          throw err;
        }finally{if(watchdog!==null)clearTimeout(watchdog);}
      }
    }finally{if(loadingToken)setLoading(false,loadingToken);}
  }
  function server(method,...args){return requestServer(method,args,false);}
  function serverQuiet(method,...args){return requestServer(method,args,true);}

  // Solo se conservan IDs opacos en esta pestaña. El servidor valida titularidad.
  const TICKETS_LOCALES='usach-cd-tickets:'+location.pathname;
  let ticketsLocales=[];
  try {
    const lista=JSON.parse(sessionStorage.getItem(TICKETS_LOCALES)||'[]');
    if(Array.isArray(lista))ticketsLocales=lista.filter(x=>typeof x==='string'&&x.length<=150).slice(-20);
  }catch(_){}
  function pintarTickets_(){
    const button=document.getElementById('btn-recuperar-operaciones');
    if(button)button.hidden=!ticketsLocales.length;
  }
  function guardarTickets_(ids){
    ticketsLocales=ids.slice(-20);
    try {sessionStorage.setItem(TICKETS_LOCALES,JSON.stringify(ticketsLocales));}catch(_){}
    pintarTickets_();
  }
  function recordarTicket(id){
    if(typeof id==='string'&&id&&!ticketsLocales.includes(id))guardarTickets_(ticketsLocales.concat(id));
  }
  function olvidarTicket(id){guardarTickets_(ticketsLocales.filter(x=>x!==id));}
  function reemplazarTicket(anterior,nuevo){if(anterior!==nuevo){olvidarTicket(anterior);recordarTicket(nuevo);}}
  async function consultarOperacionesRecientes(){
    const button=document.getElementById('btn-recuperar-operaciones');
    if(button.disabled||!ticketsLocales.length)return;
    button.disabled=true;
    try{
      const tickets=await server('consultarOperacionesInstitucionales',ticketsLocales.slice());
      const estados=tickets.map(t=>t.operationId+' · '+t.estado);
      document.getElementById('estado-operaciones-recientes').textContent=estados.join(' / ');
      const terminados=tickets.filter(t=>t.estado==='HECHO');
      terminados.forEach(t=>olvidarTicket(t.operationId));
      if(terminados.length){
        const data=await serverQuiet('getBootstrapData');
        state.solicitudes=data.solicitudes;state.resumen=data.resumen;
        guardarResumenesLocales_();renderSolicitudes();
        if(state.historialLoaded)await loadHistorial();
      }
    }catch(error){toast(error.message,true);}
    finally{button.disabled=false;}
  }

  // Una única pantalla de carga para las cinco páginas. Un retardo corto evita
  // que parpadee cuando la consulta responde inmediatamente. La última carga
  // del mismo módulo tiene prioridad sobre una solicitud anterior.
  const pageLoadClosers=new Map();
  function beginPageLoading(page,message,delay=220){
    const previous=pageLoadClosers.get(page);
    if(previous)previous();
    let loadingToken=null,ready=false;
    const sync=()=>{
      const target=document.getElementById('page-'+page);
      const active=!!(target&&target.classList.contains('active'));
      if(ready&&active&&!loadingToken)loadingToken=setLoading(true,message);
      else if(!active&&loadingToken){setLoading(false,loadingToken);loadingToken=null;}
    };
    const timer=setTimeout(()=>{ready=true;sync();},delay);
    const close=()=>{
      clearTimeout(timer);
      if(loadingToken){setLoading(false,loadingToken);loadingToken=null;}
      if(pageLoadClosers.get(page)===close)pageLoadClosers.delete(page);
    };
    close.sync=sync;
    pageLoadClosers.set(page,close);
    return close;
  }
  function syncPageLoadingVisibility(){
    for(const pending of pageLoadClosers.values())pending.sync();
  }

  /** Nunca confunde el ticket en cola con un guardado o envío confirmado. */
  async function esperarOperacionInstitucional(ticket,limiteMs=180000) {
    if (!ticket||!ticket.operationId)throw new Error('El servidor no entregó un identificador de operación.');
    const start=Date.now();
    let result=ticket;
    let intervalo=3500;
    while(true) {
      if(result.estado==='HECHO'){olvidarTicket(result.operationId);return result.resultado||{ok:true};}
      if(result.estado==='ERROR'||result.estado==='INCIERTO')
        throw new Error((result.estado==='INCIERTO'?'Operación de resultado incierto; no se debe reintentar automáticamente. ':'')+
          (result.error||'Revisa el historial institucional antes de continuar.'));
      if(!['PENDIENTE','PROCESANDO'].includes(result.estado))
        throw new Error('Estado de operación institucional no reconocido: '+result.estado);
      if(Date.now()-start>=limiteMs)return {pendiente:true,operationId:ticket.operationId};
      await new Promise(resolve=>setTimeout(resolve,intervalo));
      intervalo=Math.min(15000,Math.round(intervalo*1.6));
      result=await serverQuiet('consultarOperacionInstitucional',ticket.operationId);
    }
  }

  function dialogLevel(){
    return [...document.querySelectorAll('.modal-backdrop:not(.hidden)')]
      .reduce((z,el)=>Math.max(z,Number(getComputedStyle(el).zIndex)||0),1000);
  }
  function originalInert(el){
    if(loadingRoots.has(el))return loadingRoots.get(el);
    const parent=previewOrigin&&previewOrigin.parents.find(x=>x.el===el);
    return parent?parent.inert:el.inert;
  }
  function renderLoading(){
    const overlay=document.getElementById('loading'),active=loadingOperations.size>0;
    overlay.classList.toggle('visible',active);overlay.setAttribute('aria-hidden',String(!active));
    document.getElementById('app').setAttribute('aria-busy',String(active));
    if(active){
      overlay.style.zIndex=String(dialogLevel()+20);
      document.getElementById('loading-text').textContent=[...loadingOperations.values()].at(-1);
      for(const el of [document.getElementById('app'),...document.querySelectorAll('.modal-backdrop:not(.hidden)')]){
        if(!loadingRoots.has(el))loadingRoots.set(el,originalInert(el));el.inert=true;
      }
      overlay.focus({preventScroll:true});
    }else{
      overlay.style.zIndex='';
      for(const [el,inert]of loadingRoots){const underViewer=previewOrigin&&previewOrigin.parents.some(x=>x.el===el);el.inert=underViewer?true:inert;}
      loadingRoots.clear();
      const viewer=document.getElementById('content-preview-backdrop');
      if(!viewer.classList.contains('hidden'))document.getElementById('pdf-preview-close').focus({preventScroll:true});
      else if(loadingFocus&&loadingFocus.isConnected&&!loadingFocus.closest('[inert],.hidden'))loadingFocus.focus({preventScroll:true});
      loadingFocus=null;
    }
  }
  function setLoading(visible,textOrToken){
    if(visible){
      if(!loadingOperations.size)loadingFocus=document.activeElement;
      const token=Symbol('loading');loadingOperations.set(token,textOrToken||'Cargando...');renderLoading();return token;
    }
    // Un cierre sin propietario (o tardío) nunca borra otras operaciones.
    if(textOrToken)loadingOperations.delete(textOrToken);
    renderLoading();
  }

  function toast(message, isError) {
    const root = document.getElementById('toast-root');
    const el = document.createElement('div');
    el.className = 'toast' + (isError ? ' error' : '');
    el.textContent = message;
    root.style.zIndex=String(Math.max(dialogLevel(),Number(document.getElementById('loading').style.zIndex)||0)+10);
    el.setAttribute('role',isError?'alert':'status');
    root.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function normalize(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  async function navigate(page) {
    const enPlantillas = document.getElementById('page-plantillas').classList.contains('active');
    if (enPlantillas && page !== 'plantillas' && !(await resolvePlantillasChanges())) return;
    document.querySelectorAll('.page').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.nav-tab').forEach(el => el.classList.remove('active'));
    const target = document.getElementById('page-' + page);
    const nav = document.querySelector(`.nav-tab[data-page="${page}"]`);
    if (target) target.classList.add('active');
    if (nav) nav.classList.add('active');
    closeActionMenu();
    // Una consulta iniciada en segundo plano debe mostrar su carga si el
    // funcionario entra en esa pestaña antes de que termine.
    syncPageLoadingVisibility();

    if (page === 'deportistas') {
      volverACrear(false);
    }
    // Si está cargado hace poco, no volver a pedirlo al entrar. Si quedó
    // antiguo mientras la pestaña estuvo cerrada, refrescar una sola vez.
    if (page === 'historial' && (!state.historialLoaded || Date.now()-state.historialUltimaCarga>=60000))
      await loadHistorial(true);
    if (page === 'plantillas' && !state.plantillasLoaded) await loadPlantillas();
    if (page === 'configuracion') renderConfiguracion();
  }

  function enfocarNominaCrear() {
    document.getElementById('crear-portada-heading').hidden=true;
    document.getElementById('crear-modos').hidden=true;
    document.getElementById('crear-nomina').hidden=false;
    void loadDeportistas();
    const input=document.getElementById('search-deportistas');
    input.scrollIntoView({block:'nearest'});
    input.focus({preventScroll:true});
  }

  function volverACrear(enfocar=true) {
    document.getElementById('crear-nomina').hidden=true;
    document.getElementById('crear-portada-heading').hidden=false;
    document.getElementById('crear-modos').hidden=false;
    if(enfocar)document.getElementById('crear-individual').focus();
  }


  // Edición de plantillas: misma separación Certificados/Correo de la app original.
  const PLANTILLA_VAR_LABELS = {
    nombre:'Nombre', rut:'RUT', carrera:'Carrera', facultad:'Facultad', seleccion:'Selección',
    institucion_destino:'Institución de destino', actividad:'Actividad / campeonato',
    organizacion_deportiva:'Organización deportiva',
    lugar:'Lugar', fecha_actividad:'Fecha o periodo', dias_tope:'Días con tope',
    horario_tope:'Horario de tope', horario_diferente:'Horario diferente',
    asignaturas_justificar:'Asignaturas a justificar', autoridad_destinataria:'Autoridad destinataria',
  };
  const PLANTILLA_VAR_DESCRIPCIONES = {
    nombre:'Inserta solamente el nombre completo del estudiante.',
    rut:'Inserta solamente el RUT formateado.',
    carrera:'Inserta solamente el nombre de la carrera, sin conectores.',
    facultad:'Inserta solamente el nombre de la facultad, sin conectores.',
    seleccion:'Inserta solamente el nombre de la selección.',
    institucion_destino:'Inserta la institución donde se presentará la carta o certificado.',
    organizacion_deportiva:'Inserta el nombre de la organización deportiva informada. Usa [[texto con {organizacion_deportiva}]] para omitir la frase si está vacío.',
    actividad:'En justificación deportiva agrega el conector adecuado (el Campeonato, un partido, etc.).',
    lugar:'Inserta el lugar con su conector automático, según el tipo de lugar.',
    fecha_actividad:'Inserta la fecha o período de la actividad ya formateado.',
    dias_tope:'Inserta los días del tope de horario.',
    horario_tope:'Inserta el horario del tope.',
    horario_diferente:'Inserta el horario diferente, si corresponde.',
    asignaturas_justificar:'Inserta las asignaturas indicadas en la solicitud.',
    autoridad_destinataria:'Inserta el nombre y cargo de la autoridad indicada.',
  };
  const PLANTILLA_VAR_ESPECIFICAS = {
    'Carta de apoyo': ['institucion_destino','organizacion_deportiva','actividad','lugar','fecha_actividad'],
    'Certificado pertenencia a selección': ['institucion_destino'],
    'Certificado de justificación deportiva': ['actividad','lugar','fecha_actividad'],
    'Certificado de Justificación deportiva por tope de horario': ['dias_tope','horario_tope','horario_diferente','asignaturas_justificar','autoridad_destinataria'],
    'Otro': ['institucion_destino','actividad','lugar','fecha_actividad'],
  };
  const PLANTILLA_VAR_COMUNES = ['nombre','rut','carrera','facultad','seleccion'];
  const PLANTILLA_VAR_PERMITIDAS = [
    ...new Set([...PLANTILLA_VAR_COMUNES, ...Object.values(PLANTILLA_VAR_ESPECIFICAS).flat(), 'fecha_emision','correo'])
  ];

  let plantillasConsultaEnCurso=false;
  async function loadPlantillas() {
    if(plantillasConsultaEnCurso)return;
    plantillasConsultaEnCurso=true;
    const cerrarCarga=beginPageLoading('plantillas','Cargando plantillas...');
    const aviso=document.getElementById('plantilla-estado');
    if(aviso)aviso.textContent='Cargando...';
    try {
      const data = await serverQuiet('listarPlantillasConfigurables');
      state.plantillasData = data.plantillas || {};
      state.plantillasOriginal = JSON.parse(JSON.stringify(state.plantillasData));
      state.plantillasCorreoOriginal = data.correo || {asunto:'', cuerpo:''};
      state.plantillasLoaded = true;
      const select = document.getElementById('plantillas-tipo');
      const tipos = data.tipos || [];
      select.innerHTML = tipos.map(tipo => `<option value="${escapeHtml(tipo)}">${escapeHtml(tipo)}</option>`).join('');
      if (!tipos.includes(state.plantillasTipo)) state.plantillasTipo = tipos[0] || '';
      select.value = state.plantillasTipo;
      renderPlantillaEditor();
      document.getElementById('plantilla-correo-asunto').value = state.plantillasCorreoOriginal.asunto || '';
      document.getElementById('plantilla-correo-cuerpo').value = state.plantillasCorreoOriginal.cuerpo || '';
      state.plantillasSection = 'certificados';
      renderPlantillasSection();
      // La falta de reglas no bloquea las plantillas ni el flujo de emisión.
      try { await cargarReglasRedaccion_(); }
      catch (error) { console.warn('No se pudieron consultar reglas de redacción:', error.message); }
    } catch (err) {
      if(aviso)aviso.textContent='No se pudieron cargar las plantillas.';
      toast('No se pudieron cargar las plantillas: ' + err.message, true);
    } finally {
      plantillasConsultaEnCurso=false;
      cerrarCarga();
    }
  }

  function plantillaActualEditada() {
    return {
      titulo: String(document.getElementById('plantillas-titulo').value || ''),
      texto: String(document.getElementById('plantillas-texto').value || ''),
    };
  }

  function plantillasHasChanges() {
    if (!state.plantillasLoaded) return false;
    if (state.plantillasSection === 'correo') {
      const original = state.plantillasCorreoOriginal || {};
      return document.getElementById('plantilla-correo-asunto').value !== (original.asunto || '') ||
        document.getElementById('plantilla-correo-cuerpo').value !== (original.cuerpo || '');
    }
    if (state.plantillasSection === 'redaccion') return reglasRedaccionCambiaron_();
    const original = (state.plantillasOriginal || {})[state.plantillasTipo] || {};
    const actual = plantillaActualEditada();
    return actual.titulo !== (original.titulo || '') || actual.texto !== (original.texto || '');
  }

  function confirmPlantillasUnsaved() {
    return new Promise(resolve => {
      state.plantillasPendingResolver = resolve;
      document.getElementById('plantillas-unsaved-backdrop').classList.remove('hidden');
    });
  }

  function resolvePlantillaPending(action) {
    document.getElementById('plantillas-unsaved-backdrop').classList.add('hidden');
    const resolve = state.plantillasPendingResolver;
    state.plantillasPendingResolver = null;
    if (resolve) resolve(action);
  }

  async function resolvePlantillasChanges() {
    if (!plantillasHasChanges()) return true;
    const action = await confirmPlantillasUnsaved();
    if (action === 'cancelar') return false;
    if (action === 'guardar') return state.plantillasSection === 'correo'
      ? await guardarPlantillaCorreo() : state.plantillasSection === 'redaccion'
      ? await guardarReglasRedaccion() : await guardarPlantilla();
    if (action === 'descartar') {
      if (state.plantillasSection === 'correo') renderPlantillaCorreo();
      else if (state.plantillasSection === 'redaccion') descartarReglasRedaccion();
      else renderPlantillaEditor();
      return true;
    }
    return false;
  }

  function renderPlantillaEditor() {
    const plantilla = (state.plantillasData || {})[state.plantillasTipo] || {titulo:'', texto:''};
    document.getElementById('plantillas-tipo').value = state.plantillasTipo;
    document.getElementById('plantillas-titulo').value = plantilla.titulo || '';
    document.getElementById('plantillas-texto').value = plantilla.texto || '';
    renderPlantillasVariables();
    onPlantillaEdit();
  }

  function renderPlantillaCorreo() {
    const correo = state.plantillasCorreoOriginal || {asunto:'', cuerpo:''};
    document.getElementById('plantilla-correo-asunto').value = correo.asunto || '';
    document.getElementById('plantilla-correo-cuerpo').value = correo.cuerpo || '';
    onPlantillaCorreoEdit();
  }

  function renderPlantillasVariables() {
    const variables = [...PLANTILLA_VAR_COMUNES, ...(PLANTILLA_VAR_ESPECIFICAS[state.plantillasTipo] || [])];
    document.getElementById('plantillas-variable-buttons').innerHTML = variables.map(v => `
      <button type="button" class="plantillas-variable" title="Marcador: {${v}}. ${escapeHtml(PLANTILLA_VAR_DESCRIPCIONES[v] || '')}"
        onclick="App.insertarVariablePlantilla('${v}')">${escapeHtml(PLANTILLA_VAR_LABELS[v] || v)}</button>
    `).join('');
  }

  function insertarVariablePlantilla(variable) {
    if (!PLANTILLA_VAR_PERMITIDAS.includes(variable)) return;
    const editor = document.getElementById('plantillas-texto');
    const marker = '{' + variable + '}';
    const start = editor.selectionStart == null ? editor.value.length : editor.selectionStart;
    const end = editor.selectionEnd == null ? start : editor.selectionEnd;
    editor.setRangeText(marker, start, end, 'end');
    editor.focus();
    onPlantillaEdit();
  }

  function onPlantillaEdit() {
    const contenido = document.getElementById('plantillas-texto').value || '';
    const vars = [...contenido.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)].map(x => x[1]);
    const invalidas = [...new Set(vars.filter(x => !PLANTILLA_VAR_PERMITIDAS.includes(x)))];
    document.getElementById('plantillas-variables-estado').textContent = invalidas.length
      ? 'Variables no reconocidas: ' + invalidas.map(x => '{' + x + '}').join(', ')
      : '';
    const estado = document.getElementById('plantilla-estado');
    estado.textContent = plantillasHasChanges() ? 'Cambios sin guardar' : 'Guardado';
    estado.style.color = plantillasHasChanges() ? '#9D6A0C' : 'var(--primary-dark)';
  }

  function onPlantillaCorreoEdit() {
    const el = document.getElementById('plantilla-correo-estado');
    el.textContent = plantillasHasChanges()
      ? 'Cambios sin guardar.'
      : 'Los cambios se aplicarán a los próximos envíos que abras desde Historial.';
  }

  async function changePlantillaTipo(tipoNuevo) {
    if (!state.plantillasLoaded || tipoNuevo === state.plantillasTipo) return;
    const anterior = state.plantillasTipo;
    const permitido = await resolvePlantillasChanges();
    if (!permitido) {
      document.getElementById('plantillas-tipo').value = anterior;
      return;
    }
    state.plantillasTipo = tipoNuevo;
    renderPlantillaEditor();
  }

  async function switchPlantillasSection(section) {
    if (!['certificados','correo','redaccion'].includes(section) || section === state.plantillasSection) return;
    if (!(await resolvePlantillasChanges())) return;
    state.plantillasSection = section;
    renderPlantillasSection();
  }

  function renderPlantillasSection() {
    const section = state.plantillasSection;
    const sections = [['certificados','plantilla-certificado-panel','plantilla-tab-certificados'],
      ['correo','plantilla-correo-panel','plantilla-tab-correo'],
      ['redaccion','plantilla-redaccion-panel','plantilla-tab-redaccion']];
    for(const [name,panelId,tabId] of sections){
      const active = name===section, panel=document.getElementById(panelId),tab=document.getElementById(tabId);
      if(panel)panel.classList.toggle('hidden',!active);
      if(tab){tab.classList.toggle('btn-primary',active);tab.classList.toggle('btn-secondary',!active);
        tab.classList.toggle('plantilla-tab-active',active);tab.setAttribute('aria-selected',String(active));}
    }
    if(section==='redaccion')renderReglasRedaccion_();
  }

  async function guardarPlantilla() {
    const actual = plantillaActualEditada();
    if (!actual.titulo.trim()) { toast('El título del certificado no puede quedar vacío.', true); return false; }
    if (!actual.texto.trim()) { toast('El texto de la plantilla no puede quedar vacío.', true); return false; }
    const invalidas = [...new Set([...actual.texto.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)]
      .map(m => m[1]).filter(v => !PLANTILLA_VAR_PERMITIDAS.includes(v)))];
    if (invalidas.length) { toast('Corrige las variables no reconocidas: ' + invalidas.map(v => '{' + v + '}').join(', '), true); return false; }
    const loadingToken=setLoading(true, 'Guardando plantilla...');
    try {
      const saved = await server('guardarPlantillaCertificadoConfigurable', state.plantillasTipo, actual.titulo, actual.texto,
        (state.plantillasOriginal || {})[state.plantillasTipo]);
      state.plantillasData[state.plantillasTipo] = {titulo:saved.titulo, texto:saved.texto};
      state.plantillasOriginal[state.plantillasTipo] = {titulo:saved.titulo, texto:saved.texto};
      document.getElementById('plantillas-titulo').value = saved.titulo;
      document.getElementById('plantillas-texto').value = saved.texto;
      onPlantillaEdit();
      toast('Los cambios se guardaron correctamente y se usarán en los próximos certificados.');
      return true;
    } catch (err) { toast(err.message, true); return false; }
    finally { setLoading(false,loadingToken); }
  }

  function descartarPlantilla() {
    if (!plantillasHasChanges()) return;
    if (window.confirm('Se perderán los cambios que todavía no has guardado en esta plantilla. ¿Quieres descartarlos?')) renderPlantillaEditor();
  }

  async function guardarPlantillaCorreo() {
    const asunto = document.getElementById('plantilla-correo-asunto').value.trim();
    const cuerpo = document.getElementById('plantilla-correo-cuerpo').value.trim();
    if (!asunto) { toast('El asunto predeterminado no puede quedar vacío.', true); return false; }
    if (!cuerpo) { toast('El cuerpo predeterminado del correo no puede quedar vacío.', true); return false; }
    const loadingToken=setLoading(true, 'Guardando plantilla de correo...');
    try {
      const saved = await server('guardarPlantillaCorreoConfigurable', asunto, cuerpo);
      state.plantillasCorreoOriginal = saved;
      document.getElementById('plantilla-correo-asunto').value = saved.asunto;
      document.getElementById('plantilla-correo-cuerpo').value = saved.cuerpo;
      onPlantillaCorreoEdit();
      toast('La plantilla de correo se guardó correctamente.');
      return true;
    } catch (err) { toast(err.message, true); return false; }
    finally { setLoading(false,loadingToken); }
  }

  async function restaurarPlantillaCorreo() {
    if (!window.confirm('¿Quieres restaurar el asunto y el cuerpo sugeridos por defecto?')) return;
    const loadingToken=setLoading(true, 'Restaurando plantilla de correo...');
    try {
      state.plantillasCorreoOriginal = await server('restaurarPlantillaCorreoConfigurable');
      renderPlantillaCorreo();
      toast('Se restauró la plantilla sugerida.');
    } catch (err) { toast(err.message, true); }
    finally { setLoading(false,loadingToken); }
  }


  function historialEstadoEnvio(estado) {
    const v=String(estado||'').toUpperCase();return v==='ENVIADO'?'Enviado':v==='ERROR'?'Error de envío':v==='PENDIENTE'?'En proceso':'No enviado';
  }

  function filteredHistorial() {
    const terms = claveOriginal_(state.historialFilter).trim().split(/\s+/).filter(Boolean);
    return state.historial.filter(item => {
      if (item.lote_id) return false;
      const combined = claveOriginal_([
        item.nombre_usado, item.rut_usado, item.seleccion_usada,
        item.tipo_certificado, item.correo_destino,
        item.fecha_emision,
      ].join(' '));
      return terms.every(term => combined.includes(term));
    });
  }

  function filteredCarpetas() {
    const terms=claveOriginal_(state.historialFilter).split(/\s+/).filter(Boolean);
    return (state.lotesMigrados||[]).filter(x=>{
      const combined=claveOriginal_([x.nombre,x.seleccion,x.tipo,x.actividad,x.fechaEmision,x.nombresDeportistas,x.rutsDeportistas].join(' '));
      return terms.every(t=>combined.includes(t));
    }).sort((a,b)=>String(b.fechaCreacion||b.fecha||'').replace(' ','T').localeCompare(String(a.fechaCreacion||a.fecha||'').replace(' ','T')) || Number(b.id)-Number(a.id));
  }

function gcFechaOrden_(valor) {
  const s=String(valor||'').trim();
  const es=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if(es)return new Date(+es[3],+es[2]-1,+es[1]).getTime();
  const d=Date.parse(s.replace(' ','T'));return Number.isFinite(d)?d:0;
}
function renderHistorial() {
  const individuales = filteredHistorial();
  const carpetas = filteredCarpetas();
  const combinado = [
    ...individuales.map(x=>({tipo:'cert',dato:x,fecha:gcFechaOrden_(x.fecha_creacion||x.fechaCreacion||x.createdAt||x.fecha_emision)})),
    ...carpetas.map(x=>({tipo:'lote',dato:x,fecha:gcFechaOrden_(x.fechaCreacion||x.fecha||x.fechaEmision)}))
  ].sort((a,b)=>b.fecha-a.fecha||(Number(b.dato.id)||0)-(Number(a.dato.id)||0));
  const body=document.getElementById('historial-body');
  body.innerHTML = combinado.map(({tipo,dato:x})=>tipo==='lote' ? `
    <tr onclick="MigracionUI.abrirCarpeta(${Number(x.id)})">
      <td>${escapeHtml(x.fechaEmisionVista||'—')}</td>
      <td><svg class="folder-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h6l2 2h10v12H3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg> ${escapeHtml(x.nombre||'')}</td>
      <td>—</td><td>${escapeHtml(x.seleccion||'')}</td><td>${escapeHtml(x.tipo||'')}</td>
      <td>${Number(x.cantidad||0)} certificados</td>
      <td>${escapeHtml(x.estadoEnvioResumen||'Sin verificar')}${x.estadoEnvioResumen==='Parcial'?' · '+Number(x.cantidadEnviados||0)+' de '+Number(x.cantidad||0):''}</td>
      <td><button class="btn-more" title="Acciones de carpeta" onclick="event.stopPropagation();MigracionUI.menuCarpeta(event,${Number(x.id)})">⋯</button></td>
    </tr>` : `
    <tr class="${Number(x.id)===state.selectedHistoryId?'selected-row':''}"
        onclick="App.selectHistory(${Number(x.id)})"
        ondblclick="App.openHistoryPdf(${Number(x.id)})">
      <td>${escapeHtml(x.fecha_emision)}</td>
      <td>${escapeHtml(x.nombre_usado)}</td><td>${escapeHtml(x.rut_usado)}</td>
      <td>${escapeHtml(x.seleccion_usada)}</td><td>${escapeHtml(x.tipo_certificado)}</td>
      <td>${escapeHtml('v'+(x.version||1))}</td>
      <td>${escapeHtml(historialEstadoEnvio(x.estado_envio))}</td>
      <td><button class="btn-more" title="Acciones" onclick="event.stopPropagation();App.openHistoryActions(event,${Number(x.id)})">⋯</button></td>
    </tr>`).join('');
  const vacio=document.getElementById('historial-empty');
  vacio.classList.toggle('hidden', combinado.length>0);
  if(!combinado.length)vacio.textContent=state.historialCargando?'Cargando historial…':'No hay certificados en el período seleccionado.';
  const r=state.historialResumen;
  document.getElementById('historial-resumen').textContent =
    `${state.historialTotalFiltrado} registros en el período · ${r.total||0} certificados históricos`;
  const current=state.historial.find(x=>Number(x.id)===state.selectedHistoryId);
  document.getElementById('historial-open-pdf').disabled=!(current&&current.archivo_pdf_disponible);
  document.getElementById('historial-download-pdf').disabled=!(current&&current.archivo_pdf_disponible);
  document.getElementById('historial-send-email').disabled=!(current&&current.archivo_pdf_disponible);
  const mas=document.getElementById('gc-history-more');
  if(mas){mas.hidden=!state.historialHayMas;mas.disabled=false;}
  const contador=document.getElementById('gc-history-total');
  if(contador)contador.textContent=combinado.length+' de '+state.historialTotalFiltrado+' registros';
}

  
// Compartir una consulta en curso si la vista, los filtros y la página coinciden.
// Un cambio real de período o búsqueda debe iniciar otra consulta y descartar
// la respuesta anterior, sin que sus indicadores oculten la carga nueva.
let historialConsultaEnCurso=null;
function loadHistorial(quiet=true,more=false) {
  const offset=more?state.historialSiguienteOffset:0;
  const parametros={periodo:state.historialPeriodo,offset,limite:50,busqueda:state.historialFilter};
  const clave=JSON.stringify(parametros);
  if(historialConsultaEnCurso&&historialConsultaEnCurso.clave===clave)
    return historialConsultaEnCurso.promesa;

  const request=++state.historialRequest;
  const boton=document.getElementById('gc-history-more');
  const cerrarCarga=beginPageLoading('historial',more?'Cargando más certificados...':'Cargando historial...');
  state.historialCargando=true;
  mostrarCargaHistorial_(state.historial.length||(state.lotesMigrados||[]).length?'Actualizando · mostrando últimos datos':'Cargando historial…',true);
  if(boton){boton.disabled=true;boton.textContent='Cargando...';}

  const promesa=(async()=>{
    try {
      const data=await serverQuiet('consultarHistorialVisual',parametros);
      if(request!==state.historialRequest)return;
      state.historial=more?state.historial.concat(data.items||[]):(data.items||[]);
      state.lotesMigrados=more?(state.lotesMigrados||[]).concat(data.lotes||[]):(data.lotes||[]);
      state.historialResumen=data.resumen||state.historialResumen;
      state.historialHayMas=!!data.hayMas;
      state.historialSiguienteOffset=Number(data.siguienteOffset||0);
      state.historialTotalFiltrado=Number(data.totalFiltrado||0);
      state.historialLoaded=true;
      state.historialCargando=false;
      state.historialUltimaCarga=Date.now();
      guardarResumenesLocales_();
      if(!more)state.selectedHistoryId=null;
      renderHistorial();
      mostrarCargaHistorial_('Actualizado',false);
    } catch(err) {
      if(request===state.historialRequest){
        state.historialCargando=false;
        mostrarCargaHistorial_('No se pudo actualizar · últimos datos disponibles',false);
        toast('No se pudo consultar Historial: '+err.message,true);
      }
    } finally {
      cerrarCarga();
      if(request===state.historialRequest&&boton){boton.disabled=false;boton.textContent='Mostrar más';}
      if(historialConsultaEnCurso&&historialConsultaEnCurso.request===request)
        historialConsultaEnCurso=null;
    }
  })();
  historialConsultaEnCurso={clave,promesa,request};
  return promesa;
}
function setPeriodoHistorial(periodo) {
  if(!['30','90','180','todos'].includes(periodo))return;
  state.historialPeriodo=periodo;
  state.historialLoaded=false;
  loadHistorial(true);
}
function loadMoreHistorial() {if(state.historialHayMas)return loadHistorial(true,true);}
let historialSearchTimer=null;
function buscarHistorial(valor) {
  state.historialFilter=valor||'';
  clearTimeout(historialSearchTimer);
  historialSearchTimer=setTimeout(()=>{state.historialLoaded=false;loadHistorial(true);},450);
}

    function selectHistory(id) {
    state.selectedHistoryId = Number(id);
    renderHistorial();
  }

  function openHistoryActions(event, id) {
    const menu=document.getElementById('action-menu'),rect=event.currentTarget.getBoundingClientRect();
    const n=Number(id);closeActionMenu();
    menu.innerHTML=`<button onclick="App.openHistoryVersions(${n})">▤&nbsp;&nbsp; Ver versiones</button>
        <button onclick="MigracionUI.rehacerCertificado(${n})">↗&nbsp;&nbsp; Rehacer PDF</button>
        <button onclick="MigracionUI.agruparCertificados(${n})"><svg class="folder-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h6l2 2h10v12H3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg> Agrupar certificados...</button>
        <div class="separator"></div>
        <button class="danger" onclick="App.removeHistoryItem(${n})">⌫&nbsp;&nbsp; Eliminar del historial</button>`;
    menu.classList.remove('hidden');
    const width=340,left=Math.min(window.innerWidth-width-12,Math.max(12,rect.right-width));
    let top=rect.bottom+7;
    if(top+220>window.innerHeight)top=Math.max(12,rect.top-220);
    menu.style.left=left+'px';menu.style.top=top+'px';
  }

  async function openHistoryVersions(id) {
    closeActionMenu();
    const loadingToken=setLoading(true, 'Cargando versiones...');
    try {
      const data = await server('obtenerVersionesHistorial', id);
      const subtitle = document.getElementById('history-versions-subtitle');
      subtitle.textContent = [data.nombre, data.rut].filter(Boolean).join(' · ');
      document.getElementById('history-versions-body').innerHTML = (data.versiones || []).map(v => `
        <tr>
          <td>${escapeHtml('v' + v.version)} ${v.vigente ? '<strong>(Vigente)</strong>' : ''}</td>
          <td>${escapeHtml(v.fecha_emision || '')}</td>
          <td>${escapeHtml(v.tipo_certificado || '')}</td>
          <td>${escapeHtml(historialEstadoEnvio(v.estado_envio))}</td>
          <td><button class="btn btn-secondary" ${v.disponible ? '' : 'disabled'} onclick="App.openHistoryPdf(${Number(id)}, ${Number(v.version)})">Abrir PDF</button>
          <button class="btn btn-secondary" ${v.disponible ? '' : 'disabled'} onclick="App.downloadHistoryPdf(${Number(id)}, ${Number(v.version)})">Descargar PDF</button></td>
        </tr>
      `).join('');
      document.getElementById('history-versions-backdrop').classList.remove('hidden');
    } catch (err) {
      toast(err.message, true);
    } finally {
      setLoading(false,loadingToken);
    }
  }

  function closeHistoryVersions() {
    document.getElementById('history-versions-backdrop').classList.add('hidden');
  }

  async function openHistoryPdf(id, version) {
    if (id == null) return;
    closeActionMenu();
    const loadingToken=setLoading(true, 'Abriendo PDF...');
    try {
      const data = await server('obtenerPdfDeHistorial', Number(id), version == null ? null : Number(version));
      document.getElementById('pdf-preview-filename').textContent = data.filename || 'Certificado.pdf';
      showContentPreview();
      await renderPdfPreview(data.pdfBase64);
    } catch (err) {
      closeContentPreview();
      toast(err.message, true);
    } finally {
      setLoading(false,loadingToken);
    }
  }

  function openSelectedHistoryPdf() {
    if (state.selectedHistoryId) openHistoryPdf(state.selectedHistoryId);
  }

  function downloadPdfBytes(data) {
    const raw = atob(data.pdfBase64), bytes = Uint8Array.from(raw, char => char.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], {type:'application/pdf'}));
    const link = document.createElement('a');
    link.href = url; link.download = String(data.filename || 'Certificado.pdf').replace(/[\\/]/g, '_');
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function downloadHistoryPdf(id, version) {
    if (id == null) return;
    const loadingToken=setLoading(true, 'Descargando PDF guardado...');
    try {
      const data = await server('obtenerPdfDeHistorial', Number(id), version == null ? null : Number(version));
      downloadPdfBytes(data);
    } catch (error) { toast(error.message, true); }
    finally { setLoading(false,loadingToken); }
  }

  function downloadSelectedHistoryPdf() {
    if (state.selectedHistoryId) return downloadHistoryPdf(state.selectedHistoryId);
  }

  async function removeHistoryItem(id) {
    closeActionMenu();
    if (!confirm(
      '¿Quieres eliminar este certificado del Historial?\n\n' +
      'También se eliminarán sus versiones registradas. Los archivos PDF no se borrarán de Drive.\n\n' +
      'Si provino de una solicitud, esa solicitud quedará descartada y no volverá a aparecer en Solicitudes.'
    )) return;
    const loadingToken=setLoading(true, 'Eliminando del historial...');
    try {
      const data = await server('eliminarCertificadoHistorial', id);
      state.historial = data.historial.items || [];
      state.historialResumen = data.historial.resumen || state.historialResumen;
      state.solicitudes = data.solicitudes || [];
      state.resumen = data.resumenSolicitudes || state.resumen;
      state.selectedHistoryId = null;
      renderSolicitudes();
      renderHistorial();
      toast('Registro eliminado del Historial. El PDF se conservó en Drive.');
    } catch (err) {
      toast(err.message, true);
    } finally {
      setLoading(false,loadingToken);
    }
  }

  function filteredSolicitudes() {
    const query = normalize(state.solicitudFilter).trim();
    if (!query) return state.solicitudes.slice();
    const words = query.split(/\s+/).filter(Boolean);
    const rutQuery = String(state.solicitudFilter || '').replace(/[^0-9Kk]/g, '').toUpperCase();

    return state.solicitudes.filter(s => {
      const combined = normalize([
        s.nombre_form, s.rut_form, s.correo_form, s.seleccion_form,
        s.tipo_certificado_form, s.estado
      ].join(' '));
      const textMatch = words.every(w => combined.includes(w));
      const rut = String(s.rut_form || '').replace(/[^0-9Kk]/g, '').toUpperCase();
      const rutMatch = rutQuery && rut.includes(rutQuery);
      return textMatch || rutMatch;
    });
  }

  function statusLabel(status) {
    return {
      NUEVA: 'Nueva',
      EN_REVISION: 'En revisión',
      ERROR: 'Error',
    }[status] || status || '';
  }

  function renderSolicitudes() {
    const rows = filteredSolicitudes();
    const body = document.getElementById('solicitudes-body');
    const empty = document.getElementById('solicitudes-empty');

    body.innerHTML = rows.map(s => `
      <tr ondblclick="App.openSolicitud(${Number(s.id)})">
        <td title="${escapeHtml(s.nombre_form)}">${escapeHtml(s.nombre_form)}</td>
        <td class="center">${escapeHtml(s.rut_form)}</td>
        <td title="${escapeHtml(s.seleccion_form)}">${escapeHtml(s.seleccion_form)}</td>
        <td title="${escapeHtml(s.tipo_certificado_form)}">${escapeHtml(s.tipo_certificado_form)}</td>
        <td class="center">${escapeHtml(s.fecha_solicitud)}</td>
        <td class="center"><span class="status-badge status-${String(s.estado || '').toLowerCase()}">${escapeHtml(statusLabel(s.estado))}</span></td>
        <td>
          <div class="row-actions">
            <button class="btn-view" onclick="event.stopPropagation(); App.openSolicitud(${Number(s.id)})">Ver</button>
            <button class="btn-more" onclick="event.stopPropagation(); App.openActionMenu(event, ${Number(s.id)})">⋯</button>
          </div>
        </td>
      </tr>
    `).join('');

    empty.classList.toggle('hidden', rows.length !== 0);

    const r = state.resumen;
    const start = state.solicitudFilter ? `${rows.length} resultados` : `${state.solicitudes.length} solicitudes pendientes`;
    document.getElementById('solicitudes-resumen').textContent =
      `${start} · ${r.nueva || 0} nuevas · ${r.enRevision || 0} en revisión · ${r.error || 0} con error`;
  }

  // Actualización tras un PDF o correo realmente confirmado por Deportes.
  // Retira de la vista la solicitud sin esperar otra sincronización manual.
  // No actúa si la operación institucional sigue pendiente o es incierta.
  function actualizarSolicitudesConfirmadas(solicitudId) {
    const id = Number(solicitudId || 0);
    const index = id ? state.solicitudes.findIndex(s => Number(s.id) === id) : -1;
    if (index >= 0) {
      const estado = String(state.solicitudes[index].estado || '').toUpperCase();
      state.solicitudes.splice(index, 1);
      state.resumen = Object.assign({}, state.resumen);
      state.resumen.total = Math.max(0, Number(state.resumen.total || 0) - 1);
      if (estado === 'NUEVA') state.resumen.nueva = Math.max(0, Number(state.resumen.nueva || 0) - 1);
      if (estado === 'EN_REVISION') state.resumen.enRevision = Math.max(0, Number(state.resumen.enRevision || 0) - 1);
      if (estado === 'ERROR') state.resumen.error = Math.max(0, Number(state.resumen.error || 0) - 1);
      if (state.currentSolicitudId === id) state.currentSolicitudId = null;
      renderSolicitudes();
      guardarResumenesLocales_();
    }
    // Reconciliar con la fuente oficial sin bloquear la interfaz.
    // Un fallo de lectura no vuelve a agregar artificialmente la fila.
    serverQuiet('getBootstrapData').then(data => {
      if (!data || !Array.isArray(data.solicitudes)) return;
      state.solicitudes = data.solicitudes;
      if (data.resumen) state.resumen = data.resumen;
      guardarResumenesLocales_();
      renderSolicitudes();
    }).catch(err => console.warn('La bandeja se actualizará al próximo ingreso:',err));
  }

  async function bootstrap() {
    // Mostrar primero las solicitudes ya registradas para no bloquear la entrada.
    // getBootstrapData es solo lectura: por sí mismo NO consulta Google Forms.
    const loadingToken=setLoading(true,'Cargando solicitudes...');
    let cargaInicialCorrecta=false;
    try {
      const data = await serverQuiet('getBootstrapData');
      aplicarPermisosNomina(data.permisos && data.permisos.administrarNomina, data.permisos && data.permisos.sincronizarNomina);
      aplicarPermisosFuncionarios(data.permisos && data.permisos.administrarFuncionarios);
      state.solicitudes = data.solicitudes || [];
      state.resumen = data.resumen || state.resumen;
      guardarResumenesLocales_();
      state.formsLastSync = data.syncSolicitudesAt || '';
      renderSolicitudes();
      document.getElementById('sync-status').textContent = `Última sincronización · ${state.formsLastSync || '--:--'}`;
      cargaInicialCorrecta=true;
    } catch (err) {
      toast('No se pudieron cargar las solicitudes: '+err.message, true);
      if(state.solicitudes.length===0){
        renderSolicitudes();
        document.getElementById('solicitudes-resumen').textContent='No se pudo actualizar. Último resumen disponible.';
        const vacio=document.getElementById('solicitudes-empty');
        if(vacio)vacio.textContent='No se pudieron cargar las solicitudes. Usa Actualizar para volver a intentarlo.';
      }
    } finally {
      setLoading(false,loadingToken);
    }
    // Se dispara UNA VEZ al entrar. Sincroniza la fuente real y actualiza
    // la bandeja en segundo plano, sin requerir pulsar «Actualizar».
    // Si falla la carga inicial, conservar el error y permitir reintento manual.
    if(cargaInicialCorrecta && document.visibilityState==='visible') void actualizarSolicitudesAutomaticamente();
  }

  // Una sincronización por vez: el botón manual no dispara otra consulta
  // mientras la actualización automática está en curso.
  let solicitudesSyncPromise=null;
  let siguienteSyncAuto=0;
  function actualizarSolicitudesAutomaticamente(){
    if(Date.now()<siguienteSyncAuto||document.visibilityState!=='visible' ||
       !document.getElementById('page-solicitudes')?.classList.contains('active') ||
       document.querySelector('.modal-backdrop:not(.hidden)'))return;
    siguienteSyncAuto=Date.now()+180000;
    return syncSolicitudes(true);
  }
  function syncSolicitudes(automatica=false) {
    if(solicitudesSyncPromise) return solicitudesSyncPromise;
    const button=document.getElementById('btn-sync');
    const status=document.getElementById('sync-status');
    const previous=button ? button.textContent : '';
    if(button){
      button.disabled=true;
      if(!automatica)button.textContent='Actualizando...';
    }
    if(status)status.textContent='Sincronizando con Google Forms...';
    const task=(async()=>{
      try {
        // La actualización de entrada no debe bloquear la interfaz.
        // La manual conserva su indicador de carga normal.
        const result=await (automatica
          ?serverQuiet('sincronizarSolicitudes',true)
          :server('sincronizarSolicitudes'));
        if(!result || result.ok!==true || !Array.isArray(result.solicitudes))
          throw new Error('La sincronización no devolvió solicitudes válidas.');
        state.solicitudes=result.solicitudes;
        state.resumen=result.resumen || state.resumen;
        state.formsLastSync=result.syncedAt || state.formsLastSync;
        guardarResumenesLocales_();
        renderSolicitudes();
        const omitidas=result.omitidasIdentidad||0;
        const avisoIdentidad=omitidas===1?'1 respuesta con fecha o correo contradictorios':
          `${omitidas} respuestas con fecha o correo contradictorios`;
        if(status)status.textContent=`Solicitudes actualizadas · ${state.formsLastSync || '--:--'}`+
          (omitidas?' · Revisar en Forms: '+avisoIdentidad:'');
        const fechaConfig=document.getElementById('config-forms-sync');
        if(fechaConfig)fechaConfig.textContent=state.formsLastSync || '--:--';
        if(!automatica)toast(`Sincronización lista: ${result.inserted || 0} nuevas.`+
          (omitidas?' Revisar en Forms: '+avisoIdentidad+'.':''));
        return result;
      } catch (err) {
        if(status)status.textContent=state.formsLastSync
          ?'Actualización fallida · últimos datos de '+state.formsLastSync
          :'No se pudo actualizar';
        toast((automatica?'No se pudieron actualizar las solicitudes automáticamente: ':'')+err.message,true);
        // No borrar las solicitudes previamente cargadas por un fallo de Forms.
        return null;
      } finally {
        if(button){button.disabled=false;button.textContent=previous;}
        solicitudesSyncPromise=null;
      }
    })();
    solicitudesSyncPromise=task;
    return task;
  }

  function isHttpUrl(value) {
    return /^https?:\/\/\S+$/i.test(String(value || '').trim());
  }

  function detailCard(label, value, options = {}) {
    const wide = options.wide ? ' detail-item-wide' : '';
    const raw = String(value == null || value === '' ? '—' : value);
    const content = isHttpUrl(raw)
      ? `<a class="detail-link" href="${escapeHtml(raw)}" target="_blank" rel="noopener noreferrer">Abrir documento adjunto ↗</a>`
      : escapeHtml(raw);
    return `
      <div class="detail-item${wide}">
        <div class="detail-label">${escapeHtml(label)}</div>
        <div class="detail-value">${content}</div>
      </div>
    `;
  }

  function comparisonTable(rows) {
    if (!rows || !rows.length) return '';
    return `
      <div class="comparison-table-wrap">
        <table class="comparison-table">
          <thead>
            <tr>
              <th>Dato</th>
              <th>Formulario</th>
              <th>Nómina</th>
              <th>Resultado</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(row => `
              <tr class="${row.coincide ? 'comparison-match' : 'comparison-review'}">
                <td class="comparison-field">${escapeHtml(row.campo || '')}</td>
                <td>${escapeHtml(row.formulario || 'Sin información')}</td>
                <td>${escapeHtml(row.nomina || 'Sin información')}</td>
                <td class="comparison-result">
                  <span class="comparison-pill ${row.coincide ? 'is-match' : 'is-review'}">
                    ${row.coincide ? 'Coincide' : 'Revisar'}
                  </span>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  async function openSolicitud(id) {
    state.currentSolicitudId = Number(id);
    const loadingToken=setLoading(true, 'Cargando solicitud...');
    try {
      const result = await server('obtenerSolicitudRevision', id);
      const s = result.solicitud;
      state.resumen = result.resumen || state.resumen;
      const local = state.solicitudes.find(x => Number(x.id) === Number(id));
      if (local) local.estado = s.estado;
      renderSolicitudes();

      document.getElementById('modal-kicker').textContent = `Solicitud #${s.id}`;
      document.getElementById('modal-title').textContent = s.nombre_form || 'Detalle de solicitud';
      document.getElementById('modal-subtitle').textContent = [
        s.tipo_certificado_form,
        s.seleccion_form,
        s.fecha_solicitud,
      ].filter(Boolean).join(' · ');
      document.getElementById('modal-status').textContent = statusLabel(s.estado);
      document.getElementById('modal-status').className = `review-status review-status-${String(s.estado || '').toLowerCase()}`;

      const extras = s.datos_extra || {};
      const baseFields = [
        ['Nombre', s.nombre_form],
        ['RUT', s.rut_form],
        ['Correo', s.correo_form],
        ['Selección', s.seleccion_form],
        ['Carrera', s.carrera_form],
        ['Facultad', s.facultad_form],
        ['Tipo de certificado', s.tipo_certificado_form],
        ['Fecha de solicitud', s.fecha_solicitud],
      ];

      let html = `
        <section class="review-panel">
          <div class="review-panel-heading">
            <div>
              <h3>Datos recibidos desde el formulario</h3>
              <p>Información ingresada por la persona que realizó la solicitud.</p>
            </div>
          </div>
          <div class="detail-grid review-detail-grid">
            ${baseFields.map(([label, value]) => detailCard(label, value)).join('')}
          </div>
      `;

      const seenExtraValues = new Set();
      const extraEntries = Object.entries(extras).filter(([_, value]) => {
        const key = normalize(String(value || '').trim());
        if (!key || seenExtraValues.has(key)) return false;
        seenExtraValues.add(key);
        return true;
      });

      if (extraEntries.length) {
        html += `
          <div class="review-divider"></div>
          <div class="review-subsection-heading">
            <h4>Información complementaria</h4>
            <p>Respuestas adicionales entregadas según el tipo de certificado solicitado.</p>
          </div>
          <div class="detail-grid review-detail-grid extra-detail-grid">
            ${extraEntries.map(([key, value]) => detailCard(prettyExtraLabel(key), value, { wide: true })).join('')}
          </div>
        `;
      }
      html += '</section>';

      const v = result.verificacion || { encontrado: false, ok: false, diferencias: [], comparaciones: [] };
      const diffCount = (v.diferencias || []).length;
      const verificationTitle = v.ok
        ? 'Los datos coinciden con la nómina'
        : (v.encontrado
            ? `${diffCount} ${diffCount === 1 ? 'dato requiere' : 'datos requieren'} revisión`
            : 'RUT no encontrado en la nómina');
      const verificationHint = v.ok
        ? 'Ver comparación automática'
        : (v.encontrado ? 'Abrir detalle de diferencias' : 'Abrir detalle de verificación');
      const verificationState = v.ok ? 'is-ok' : 'is-warning';

      html += `
        <section class="review-panel verification-panel verification-panel-compact">
          <details class="verification-disclosure ${verificationState}">
            <summary>
              <div class="verification-summary">
                <span class="verification-summary-icon" aria-hidden="true">${v.ok ? '✓' : '!'}</span>
                <div class="verification-summary-copy">
                  <strong>${escapeHtml(verificationTitle)}</strong>
                  <span>${escapeHtml(verificationHint)}</span>
                </div>
              </div>
              <span class="verification-chevron" aria-hidden="true"></span>
            </summary>
            <div class="verification-details">
              <div class="verification-details-heading">
                <div>
                  <h3>Verificación con nómina</h3>
                  <p>Comparación automática entre la información del formulario y el registro oficial del deportista.</p>
                </div>
                ${v.encontrado ? `<span class="verification-mini-badge ${v.ok ? 'is-ok' : 'is-warning'}">${v.ok ? 'Sin diferencias' : `${diffCount} por revisar`}</span>` : ''}
              </div>
              <div class="verification-banner ${v.ok ? 'verification-ok' : 'verification-warn'}">
                <div class="verification-icon" aria-hidden="true">${v.ok ? '✓' : '!'}</div>
                <div>
                  <strong>${escapeHtml(verificationTitle)}</strong>
                  <span>${escapeHtml(v.mensaje || '')}</span>
                </div>
              </div>
              ${v.encontrado ? comparisonTable(v.comparaciones || []) : ''}
            </div>
          </details>
        </section>
      `;

      document.getElementById('modal-content').innerHTML = html;
      document.getElementById('modal-backdrop').classList.remove('hidden');
      document.querySelector('.review-content').scrollTop = 0;
    } catch (err) {
      toast(err.message, true);
    } finally {
      setLoading(false,loadingToken);
    }
  }

  function prettyExtraLabel(key) {
    const map = {
      institucion_destino: 'Institución de destino',
      informacion_adicional: 'Información adicional',
      actividad: 'Actividad / campeonato',
      lugar: 'Lugar',
      fecha_inicio: 'Fecha de inicio',
      fecha_termino: 'Fecha de término',
      fechas_justificar: 'Fechas a justificar',
    };
    if (map[key]) return map[key];
    return String(key || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
  }

  function closeModal() {
    document.getElementById('modal-backdrop').classList.add('hidden');
  }

  function closeModalFromBackdrop(event) {
    // Intencionalmente no cierra el modal. Evita perder trabajo por clics accidentales.
  }

  function openActionMenu(event, id) {
    const menu = document.getElementById('action-menu');
    const button = event.currentTarget;
    const rect = button.getBoundingClientRect();
    menu.innerHTML = `
      <button onclick="App.changeStatus(${id}, 'REALIZADA')">✓&nbsp;&nbsp;Marcar como realizado</button>
      <button onclick="App.changeStatus(${id}, 'REALIZADA_ENVIADA')">➤&nbsp;&nbsp;Marcar como realizado y enviado</button>
      <div class="separator"></div>
      <button class="danger" onclick="App.changeStatus(${id}, 'DESCARTADA')">⌫&nbsp;&nbsp;Eliminar solicitud</button>
    `;
    menu.classList.remove('hidden');

    const width = 340;
    let left = rect.right - width;
    let top = rect.bottom + 7;
    if (left < 12) left = 12;
    if (top + 190 > window.innerHeight) top = Math.max(12, rect.top - 190);
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
  }

  function closeActionMenu() {
    document.getElementById('action-menu').classList.add('hidden');
  }

  async function changeStatus(id, status) {
    closeActionMenu();
    const prompts = {
      REALIZADA: '¿Quieres marcar esta solicitud como realizada? Desaparecerá de Solicitudes.',
      REALIZADA_ENVIADA: '¿Quieres marcar esta solicitud como realizada y enviada? Desaparecerá de Solicitudes.',
      DESCARTADA: '¿Quieres eliminar esta solicitud de la bandeja? La respuesta original de Google Forms no se modificará.',
    };
    if (!confirm(prompts[status] || '¿Confirmar?')) return;

    const loadingToken=setLoading(true, 'Actualizando solicitud...');
    try {
      const result = await server('actualizarEstadoSolicitud', id, status);
      state.solicitudes = result.solicitudes || [];
      state.resumen = result.resumen || state.resumen;
      renderSolicitudes();
      toast('Solicitud actualizada correctamente.');
    } catch (err) {
      toast(err.message, true);
    } finally {
      setLoading(false,loadingToken);
    }
  }


function filteredDeportistas() {
  const query=claveOriginal_(state.deportistasFilter).trim();
  const seleccion=claveOriginal_(state.deportistasSeleccionFilter).trim();
  if(!query&&!seleccion)return [];
  const words=query.split(/\s+/).filter(Boolean);
  return state.deportistas.filter(d=>{
    const nombre=claveOriginal_([d.nombre_completo,d.rut,d.carrera,d.facultad,(d.selecciones||[]).join(' '),d.correo].join(' '));
    const sel=claveOriginal_((d.selecciones||[d.seleccion]).join(' '));
    return (!seleccion|| (d.selecciones||[d.seleccion]).some(x=>claveOriginal_(x)===seleccion)) &&
      words.every(w=>nombre.includes(w)||nombre.replace(/ /g,'').includes(w));
  });
}
function actualizarOpcionesSelecciones_() {
  const select=document.getElementById('gc-deportistas-seleccion');if(!select)return;
  const elegido=state.deportistasSeleccionFilter;
  const opciones=new Set();state.deportistas.forEach(d=>(d.selecciones||[d.seleccion]).filter(Boolean).forEach(x=>opciones.add(x)));
  select.innerHTML='<option value="">Todas las selecciones</option>'+[...opciones].sort((a,b)=>a.localeCompare(b,'es')).map(x=>
    '<option value="'+escapeHtml(x)+'">'+escapeHtml(x)+'</option>').join('');
  select.value=elegido;
}
function renderDeportistas() {
  const results=filteredDeportistas();
  const totalPaginas=Math.max(1,Math.ceil(results.length/state.deportistasPorPagina));
  state.deportistasPagina=Math.min(Math.max(1,state.deportistasPagina),totalPaginas);
  const inicio=(state.deportistasPagina-1)*state.deportistasPorPagina;
  const rows=results.slice(inicio,inicio+state.deportistasPorPagina);
  const body=document.getElementById('deportistas-body'),empty=document.getElementById('deportistas-empty');
  body.innerHTML=rows.map(d=>`
    <tr class="${Number(state.selectedDeportistaId)===Number(d.id)?'selected-row':''}"
        onclick="App.selectDeportista(${Number(d.id)})">
      <td><button type="button" class="crear-nomina-persona" onclick="event.stopPropagation();App.selectDeportista(${Number(d.id)})"
        aria-pressed="${Number(state.selectedDeportistaId)===Number(d.id)}">${escapeHtml(d.nombre_completo)}</button></td><td>${escapeHtml(d.rut)}</td>
      <td>${escapeHtml(d.carrera)}</td><td>${escapeHtml(d.facultad)}</td>
      <td>${escapeHtml((d.selecciones||[]).join(' · ')||d.seleccion||'')}</td>
      <td>${escapeHtml(d.correo)}</td>
    </tr>`).join('');
  empty.classList.toggle('hidden',rows.length>0);
  empty.textContent=!state.deportistasFilter&&!state.deportistasSeleccionFilter ?
    'Busca un deportista o selecciona una selección para ver resultados.' :
    state.deportistasConsultaError?'No se pudo cargar la nómina. Intenta buscar nuevamente.' :
    !state.deportistasLoaded?(state.deportistasFilter.trim().length<2&&!state.deportistasSeleccionFilter?'Escribe al menos 2 caracteres para buscar.':'Buscando deportistas…'):'No se encontraron deportistas.';
  const r=state.deportistasResumen;
  document.getElementById('deportistas-resumen').textContent=`${results.length} resultados · ${r.total||0} deportistas`;
  document.getElementById('nomina-status').textContent=`Nómina actualizada · ${r.lastSync||state.nomina.lastSync||'--:--'}`;
  const warning=document.getElementById('deportistas-warning'),reviewCount=Number(r.revisar||0);
  warning.classList.toggle('hidden',reviewCount<=0);
  document.getElementById('deportistas-warning-text').textContent=reviewCount>0?
    `${reviewCount} casos por revisar en la nómina. Incluye conflictos de valores y fichas con información pendiente.`:'';
  const pager=document.getElementById('gc-deportistas-pager');
  if(pager){
    pager.hidden=results.length<=state.deportistasPorPagina;
    document.getElementById('gc-deportistas-page').textContent=`Página ${state.deportistasPagina} de ${totalPaginas} · ${results.length} resultados`;
    document.getElementById('gc-deportistas-prev').disabled=state.deportistasPagina<=1;
    document.getElementById('gc-deportistas-next').disabled=state.deportistasPagina>=totalPaginas;
  }
}
let deportistasLoadingPromise=null;
async function loadDeportistas(force=false) {
  if(state.deportistasLoaded&&!force)return;
  if(deportistasLoadingPromise)return deportistasLoadingPromise;
  deportistasLoadingPromise=(async()=>{
    const cerrarCarga=beginPageLoading('deportistas','Buscando deportistas...');
    state.deportistasConsultaCargando=true;state.deportistasConsultaError=false;renderDeportistas();
    try {
      const data=await serverQuiet('cargarPantallaDeportistas');
      state.deportistas=data.deportistas||[];
      state.deportistasResumen=data.resumen||state.deportistasResumen;
      actualizarResumenNominaLocal_(state.deportistas);
      state.nomina=data.estadoNomina||state.nomina;
      aplicarPermisosNomina(state.nomina.puedeCambiarUrl,state.nomina.puedeSincronizar);
      state.deportistasLoaded=true;
      actualizarOpcionesSelecciones_();renderDeportistas();
    } catch(err) {state.deportistasConsultaError=true;toast('No se pudo cargar la nómina: '+err.message,true);renderDeportistas();}
    finally {
      state.deportistasConsultaCargando=false;deportistasLoadingPromise=null;
      cerrarCarga();
    }
  })();
  return deportistasLoadingPromise;
}
function updateDeportistasSeleccion(valor) {
  state.deportistasSeleccionFilter=valor||'';state.deportistasPagina=1;
  if(!state.deportistasLoaded&&valor)loadDeportistas();
  renderDeportistas();
}
function deportistasCambiarPagina(delta) {
  state.deportistasPagina+=Number(delta)||0;renderDeportistas();
  document.getElementById('page-deportistas').scrollIntoView({block:'start',behavior:'smooth'});
}

    let nominaSincronizando=false;
  function aplicarPermisosNomina(puedeCambiarUrl, puedeSincronizar) {
    state.puedeModificarNomina = puedeSincronizar === true;
    state.puedeCambiarUrlNomina = puedeCambiarUrl === true;
    const boton=document.getElementById('btn-sync-nomina');
    if(boton)boton.disabled=!state.puedeModificarNomina||nominaSincronizando;
    for(const key of ['btn-save-nomina','nomina-url']){
      const el=document.getElementById(key);
      if(el)el.disabled=!state.puedeCambiarUrlNomina;
    }
  }
  function exigirCambioUrlNomina() {
    if(state.puedeCambiarUrlNomina)return true;
    toast('Solo el administrador puede cambiar la URL de la nómina.',true);
    return false;
  }
  async function syncNomina() {
    if(!state.puedeModificarNomina||nominaSincronizando)return;
    nominaSincronizando=true;
    const button = document.getElementById('btn-sync-nomina');
    button.disabled = true;
    const previous = button.textContent;
    button.textContent = 'Actualizando...';
    document.getElementById('nomina-status').textContent = 'Sincronizando nómina...';
    try {
      const result = await server('sincronizarNomina');
      state.deportistas = result.deportistas || [];
      state.deportistasResumen = result.resumen || state.deportistasResumen;
      if(result.syncedAt)state.deportistasResumen.lastSync=result.syncedAt;
      actualizarResumenNominaLocal_(state.deportistas);
      state.nomina.lastSync = result.syncedAt || '';
      cargarResumenNominaVisual_(true); // Actualiza caché compartida sin bloquear.
      state.nomina.spreadsheetName = result.spreadsheetName || '';
      state.nomina.sheetName = result.sheetName || '';
      state.deportistasLoaded = true;
      actualizarOpcionesSelecciones_();
      renderDeportistas();
      state.configLastLoaded=0;
      renderConfiguracion();
      toast('Nómina actualizada correctamente.');
    } catch (err) {
      document.getElementById('nomina-status').textContent = 'No se pudo actualizar';
      toast(err.message, true);
    } finally {
      nominaSincronizando=false;
      aplicarPermisosNomina(state.puedeCambiarUrlNomina, state.puedeModificarNomina);
      button.textContent = previous;
    }
  }

  function selectDeportista(id) {
    state.selectedDeportistaId = Number(id);
    document.getElementById('btn-crear-deportista').disabled = false;
    renderDeportistas();
  }

  async function saveNominaUrl() {
    if(!exigirCambioUrlNomina())return;
    const input = document.getElementById('nomina-url');
    const url = String(input.value || '').trim();
    if (!url) {
      toast('Pega primero la URL de la Google Sheet de la nómina.', true);
      return;
    }
    const loadingToken=setLoading(true, 'Conectando con la nómina...');
    try {
      const result = await server('guardarConfiguracionNomina', url);
      state.nomina = {
        configured: true,
        puedeModificar: state.puedeCambiarUrlNomina,
        puedeSincronizar: state.puedeModificarNomina,
        puedeCambiarUrl: state.puedeCambiarUrlNomina,
        url,
        spreadsheetName: result.spreadsheetName || '',
        sheetName: result.sheetName || '',
        lastSync: result.syncedAt || '',
      };
      state.deportistas = result.deportistas || [];
      state.deportistasResumen = result.resumen || state.deportistasResumen;
      actualizarResumenNominaLocal_(state.deportistas);
      state.deportistasLoaded = true;
      actualizarOpcionesSelecciones_();
      state.configLastLoaded=0;
      renderConfiguracion();
      renderDeportistas();
      toast('Nómina conectada y sincronizada.');
    } catch (err) {
      toast(err.message, true);
    } finally {
      setLoading(false,loadingToken);
    }
  }


  function aplicarPermisosFuncionarios(permitido) {
    state.puedeAdministrarFuncionarios=permitido===true;
    document.getElementById('config-tabs').classList.remove('hidden');
    document.getElementById('config-tab-funcionarios').classList.toggle('hidden',!state.puedeAdministrarFuncionarios);
    if(!state.puedeAdministrarFuncionarios) {
      state.funcionarios=[];state.funcionariosRevision=null;
      document.getElementById('funcionarios-lista').textContent='';
      document.getElementById('funcionarios-accesos-fijos').textContent='';
      mostrarSeccionConfiguracion('general');
    }
  }

function mostrarSeccionConfiguracion(section) {
  const s=section==='funcionarios'&&state.puedeAdministrarFuncionarios?'funcionarios':section==='apariencia'?'apariencia':'general';
  for(const name of ['general','funcionarios','apariencia']) {
    const panel=document.getElementById('config-'+name);
    const tab=document.getElementById('config-tab-'+name);
    if(panel)panel.classList.toggle('hidden',name!==s);
    if(tab){
      tab.classList.toggle('btn-primary',name===s);
      tab.classList.toggle('btn-secondary',name!==s);
      tab.setAttribute('aria-selected',String(name===s));
    }
  }
}

    function exigirAdministracionFuncionarios() {
    if(state.puedeAdministrarFuncionarios)return true;
    toast('Solo el administrador puede administrar los funcionarios autorizados.',true);return false;
  }
  function renderFuncionarios() {
    const protegidos=state.funcionariosProtegidos||[];
    document.getElementById('funcionarios-lista').innerHTML=state.funcionarios.map((email,i)=>
      '<li class="settings-row"><span>'+escapeHtml(email)+'</span><button class="btn btn-secondary" '+
      (protegidos.includes(email)||state.funcionariosCargando?'disabled ':'')+'onclick="App.quitarFuncionario('+i+')">'+(protegidos.includes(email)?'Acceso protegido':'Quitar')+'</button></li>').join('');
    const disabled=!state.puedeAdministrarFuncionarios||state.funcionariosCargando||state.funcionariosRevision===null;
    for(const id of ['funcionario-email','funcionarios-agregar','funcionarios-guardar'])document.getElementById(id).disabled=disabled;
  }
  async function switchConfiguracionSection(section) {
    if(section!=='funcionarios'){mostrarSeccionConfiguracion(section==='apariencia'?'apariencia':'general');return;}
    if(!exigirAdministracionFuncionarios())return;
    mostrarSeccionConfiguracion('funcionarios');state.funcionariosCargando=true;state.funcionariosRevision=null;renderFuncionarios();
    try {
      const data=await server('listarFuncionariosAutorizados');
      state.funcionarios=data.emails;state.funcionariosRevision=data.revision;state.funcionariosProtegidos=data.protegidos||[];
      document.getElementById('funcionarios-accesos-fijos').textContent=(data.accesosFijos||[]).length?'Propietario técnico con acceso fijo: '+data.accesosFijos.join(', '):'';
    } catch(err) {
      // Una falla de red o un timeout no modifica los permisos del funcionario.
      // El botón Guardar queda bloqueado hasta obtener una revisión válida.
      toast('No se pudo consultar Funcionarios autorizados: '+err.message,true);
    }
    finally {state.funcionariosCargando=false;renderFuncionarios();}
  }
  function agregarFuncionario() {
    if(!exigirAdministracionFuncionarios()||state.funcionariosCargando||state.funcionariosRevision===null)return;
    const input=document.getElementById('funcionario-email'),email=input.value.trim().toLowerCase();
    if(!/^[a-z0-9._%+-]+@usach\.cl$/.test(email)||email.startsWith('.')||email.includes('..')||email.includes('.@')){toast('Indica un correo institucional @usach.cl válido.',true);return;}
    if(state.funcionarios.includes(email)){toast('Ese funcionario ya está autorizado.',true);return;}
    state.funcionarios.push(email);input.value='';renderFuncionarios();
  }
  function quitarFuncionario(index) {
    if(!exigirAdministracionFuncionarios()||state.funcionariosCargando||state.funcionariosRevision===null)return;
    if(!Number.isInteger(index)||index<0||index>=state.funcionarios.length||(state.funcionariosProtegidos||[]).includes(state.funcionarios[index]))return;
    state.funcionarios.splice(index,1);renderFuncionarios();
  }
  async function guardarFuncionarios() {
    if(!exigirAdministracionFuncionarios()||state.funcionariosCargando||state.funcionariosRevision===null)return;
    state.funcionariosCargando=true;renderFuncionarios();
    try {
      const data=await server('guardarFuncionariosAutorizados',state.funcionarios,state.funcionariosRevision);
      state.funcionarios=data.emails;state.funcionariosRevision=data.revision;state.funcionariosProtegidos=data.protegidos||[];
      toast('Funcionarios autorizados guardados.');
    } catch(err) {toast(err.message,true);}
    finally {state.funcionariosCargando=false;renderFuncionarios();}
  }

  let configuracionConsultaEnCurso=false;
  async function renderConfiguracion() {
    if(state.configLastLoaded && Date.now()-state.configLastLoaded<240000)return;
    if(configuracionConsultaEnCurso)return;
    configuracionConsultaEnCurso=true;
    const cerrarCarga=beginPageLoading('configuracion','Cargando configuración...');
    try {
      const data = await serverQuiet('estadoProyecto');
      state.configLastLoaded=Date.now();
      aplicarPermisosFuncionarios(data.permisos && data.permisos.administrarFuncionarios);
      state.nomina = data.nomina || state.nomina;
      aplicarPermisosNomina(state.nomina.puedeCambiarUrl, state.nomina.puedeSincronizar);
      state.pdfConfig = data.pdf || state.pdfConfig;
      const input = document.getElementById('nomina-url');
      if (input && !input.value) input.value = state.nomina.url || '';
      document.getElementById('config-forms-sync').textContent = state.formsLastSync || '--:--';
      document.getElementById('config-nomina-state').textContent = state.nomina.configured ? 'Conectada' : 'Sin configurar';
      document.getElementById('config-nomina-state').className = state.nomina.configured ? 'ok-text' : 'warn-text';
      document.getElementById('config-nomina-sync').textContent = state.nomina.lastSync || '--:--';
      document.getElementById('config-pdf-state').textContent = state.pdfConfig.configured ? 'Lista' : 'Preparando';
      document.getElementById('config-pdf-state').className = state.pdfConfig.configured ? 'ok-text' : 'warn-text';
      const pdfTemplate = document.getElementById('config-pdf-template');
      const pdfFolder = document.getElementById('config-pdf-folder');
      if (pdfTemplate) pdfTemplate.textContent = state.pdfConfig.templateName || (state.pdfConfig.configured ? 'Plantilla automática' : 'Pendiente');
      if (pdfFolder) pdfFolder.textContent = state.pdfConfig.folderName || (state.pdfConfig.configured ? 'Certificados' : 'Pendiente');
      const detail = [];
      if (state.nomina.spreadsheetName) detail.push(`Documento: ${state.nomina.spreadsheetName}`);
      if (state.nomina.sheetName) detail.push(`Pestaña detectada: ${state.nomina.sheetName}`);
      document.getElementById('nomina-source-detail').textContent = detail.join(' · ');
      const pdfDetail = [];
      if (state.pdfConfig.rootFolderName) pdfDetail.push(`Drive: ${state.pdfConfig.rootFolderName}`);
      if (state.pdfConfig.configured) pdfDetail.push('Recursos administrados automáticamente por la aplicación');
      if (state.pdfConfig.error) pdfDetail.push(`Error: ${state.pdfConfig.error}`);
      document.getElementById('pdf-source-detail').textContent = pdfDetail.join(' · ');
    } catch (err) {
      toast('No se pudo actualizar Configuración: '+err.message, true);
    } finally {
      configuracionConsultaEnCurso=false;
      cerrarCarga();
    }
  }


  // Motor local v4.0: extracción de actividad, recinto, institución y lugar antes de redactar.
  // Las inferencias se basan exclusivamente en las respuestas del estudiante.
  // Las transformaciones dudosas no inventan instalaciones ni direcciones.
  const REDACCION_TERMINOS_ = ['Partido','Encuentro','Competencia','Torneo','Actividad'];
  const REDACCION_PREDETERMINADAS_ = [
    ['Fútbol','Partido'],['Futsal','Partido'],['Básquetbol','Partido'],
    ['Voleibol','Partido'],['Balonmano','Partido'],['Rugby','Partido'],
    ['Hockey','Partido'],['Tenis','Partido'],['Karate','Encuentro'],
    ['Taekwondo','Encuentro'],['Judo','Encuentro'],['Esgrima','Encuentro'],
    ['Atletismo','Competencia'],['Natación','Competencia'],
    ['Gimnasia','Competencia'],['Tenis de mesa','Competencia'],
    ['Remo','Competencia'],['Ciclismo','Competencia']
  ].map(([deporte,termino])=>({deporte,termino}));
  state.redaccionReglas = REDACCION_PREDETERMINADAS_.map(x=>({...x}));
  state.redaccionReglasOriginal = null;
  state.redaccionRevision = null;
  state.redaccionReglasCargando = null;
  state.redaccionSugerencias = [];
  state.redaccionIgnoradas = new Set();

  function claveRedaccion_(value) {
    return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
      .replace(/[^a-z0-9]+/g,' ').replace(/\s+/g,' ').trim();
  }
  function deporteRedaccion_(seleccion) {
    const hay=' '+claveRedaccion_(seleccion)+' ';
    return [...state.redaccionReglas].sort((a,b)=>b.deporte.length-a.deporte.length)
      .find(item=>hay.includes(' '+claveRedaccion_(item.deporte)+' '))||null;
  }
  function esRecintoRedaccion_(texto) {
    const n=claveRedaccion_(texto);
    return /^(campus|gimnasio|estadio|cancha|piscina|centro|polideportivo|complejo|club|coliseo|arena|velodromo|recinto|universidad|pontificia universidad|sede|colegio|instituto|pista|multicancha|canal de remo)\b/.test(n);
  }
  function nombrePropioRedaccion_(v) {
    const raw=String(v||'').trim().replace(/\s+/g,' ');
    const n=claveRedaccion_(raw);
    if(n==='universidad de chile'||n==='universidad chile'||n==='u de chile'||n==='uchile')return 'Universidad de Chile';
    if(n==='pontificia universidad catolica'||n==='pontifice universidad catolica'||n==='puc pontifice universidad catolica'||n==='puc pontificia universidad catolica')return 'Pontificia Universidad Católica';
    if(n==='universidad catolica')return 'Universidad Católica';
    if(n==='universidad federico santa maria')return 'Universidad Federico Santa María';
    if(n==='region metropolitana'||n==='region metropolitana de santiago')return 'Región Metropolitana';
    if(n.startsWith('centro acuatico kristel kobrich')) {
      // El segundo apellido se conserva únicamente si viene escrito.
      const segundo=/\bschimpl\b/i.test(raw)?' Schimpl':'';
      return 'Centro Acuático Kristel Köbrich'+segundo;
    }
    if(n.startsWith('club deportivo universidad san sebastian')){
      const m=raw.match(/^club deportivo universidad san sebasti[aá]n\b(.*)$/i);
      return m?'Club Deportivo Universidad San Sebastián'+m[1]:raw;
    }
    if(n==='gimnasio unab')return 'Gimnasio UNAB';
    if(n==='gimnasio uchile')return 'Gimnasio UChile';
    if(n==='san carlos de apoquindo')return 'San Carlos de Apoquindo';
    return raw;
  }
  // Separaciones explícitas y relaciones ya indicadas en el formulario.
  // Nunca asociar un recinto con una universidad por proximidad geográfica.
  function proponerRelacionInstitucionalRedaccion_(valor) {
    let original=String(valor||'').trim().replace(/\s+/g,' ');
    const n=claveRedaccion_(original);
    // Reordenar exactamente la información proporcionada; sin inferir propietario.
    let m=n.match(/^(universidad de chile|universidad chile|u de chile|uchile)\s+campus\s+(.+)$/);
    if(m){
      const campus=claveRedaccion_(m[2])==='juan gomez millas'?'Juan Gómez Millas':original.replace(/^.*?\bcampus\s+/i,'').trim();
      return 'Campus '+campus+' de la Universidad de Chile';
    }
    m=original.match(/^(universidad cat[oó]lica)\s+sede\s+(.+)$/i);
    if(m) return 'Sede '+nombrePropioRedaccion_(m[2])+' de la Universidad Católica';
    // «PUC - Pontífice Universidad Católica» contiene dos formas de la misma institución.
    if(/^puc\s*[-–—]\s*pont[ií]fic[ea]\s+universidad\s+cat[oó]lica/i.test(original)){
      return original.replace(/^puc\s*[-–—]\s*pont[ií]fic[ea]\s+universidad\s+cat[oó]lica/i,'Pontificia Universidad Católica');
    }
    const partes=original.split(/\s*(?:[,;]|\s+[–—-]\s+|\s+\/\s+)\s*/).map(x=>x.trim()).filter(Boolean);
    if(partes.length<2)return nombrePropioRedaccion_(original);
    const institucion=(s)=>/^(?:universidad\b|pontificia universidad\b|pontifice universidad\b|u\.? de chile$)/i.test(s);
    const esRecintoU=(s)=>/^(?:campus|sede|gimnasio|polideportivo|centro deportivo|complejo deportivo|piscina)\b/i.test(s);
    let recinto=partes[0],universidad=partes[1],resto=partes.slice(2);
    if(institucion(recinto)&&esRecintoU(universidad)){
      [recinto,universidad]=[universidad,recinto];
    }else if(!esRecintoU(recinto)||!institucion(universidad)){
      return partes.map((x,i)=>nombrePropioRedaccion_(x)).join(', ');
    }
    universidad=nombrePropioRedaccion_(universidad.replace(/^(?:de\s+la\s+|de\s+|la\s+)/i,''));
    recinto=nombrePropioRedaccion_(recinto.replace(/\s+(?:de la|de|del)\s*$/i,''));
    if(!recinto||!universidad)return original;
    return recinto+' de la '+universidad+(resto.length?', '+resto.map(nombrePropioRedaccion_).join(', '):'');
  }
  function instalarSugerenciasRedaccion_() {
    let panel=document.getElementById('cert-sugerencias-redaccion');
    const lugar=document.getElementById('row-cert-lugar');
    if(panel||!lugar||!lugar.parentElement)return;
    panel=document.createElement('div');
    panel.id='cert-sugerencias-redaccion';
    panel.className='gc-redaccion-sugerencias hidden';
    panel.setAttribute('aria-live','polite');
    lugar.insertAdjacentElement('afterend',panel);
  }
  // Ciudades explícitas: nunca se adivina una ciudad desde el recinto, su universidad o su dirección.
  const REDACCION_CIUDADES_ = [
    'Santiago','Valparaíso','Viña del Mar','Concepción','Talcahuano','Temuco',
    'Talca','La Serena','Coquimbo','Antofagasta','Puerto Montt','Rancagua',
    'Chillán','Iquique','Arica','Copiapó','Osorno','Valdivia','Punta Arenas',
    'Curicó','Los Ángeles','San Antonio','Quillota','Quilpué','Ñuñoa',
    'Providencia','Maipú','Macul','Estación Central'
  ];
  const REDACCION_CIUDADES_MAPA_ = new Map(REDACCION_CIUDADES_.map(x=>[claveRedaccion_(x),x]));
  function ciudadExplicitaRedaccion_(valor) {
    const n=claveRedaccion_(valor);
    return REDACCION_CIUDADES_MAPA_.get(n)||'';
  }
  function separarCiudadRecintoRedaccion_(valor) {
    const limpio=String(valor||'').trim().replace(/[.\s]+$/,'');
    const partes=limpio.split(/\s*[,;]\s*/).filter(Boolean);
    if(partes.length<2)return {recinto:limpio,ciudad:''};
    const ciudad=ciudadExplicitaRedaccion_(partes[partes.length-1]);
    return ciudad?{recinto:partes.slice(0,-1).join(', '),ciudad}:{recinto:limpio,ciudad:''};
  }
  function actividadTipoRedaccion_(valor) {
    const n=claveRedaccion_(valor);
    if(/^(partido|encuentro|competencia|competicion|torneo|campeonato)\b/.test(n))
      return n.split(' ')[0];
    return '';
  }
  function articuloRecintoRedaccion_(recinto) {
    const n=claveRedaccion_(recinto);
    if(/^(universidad|pontificia universidad|piscina|cancha|arena|pista|multicancha|sede)\b/.test(n))return 'la';
    if(/^(campus|centro|gimnasio|estadio|polideportivo|complejo|club|coliseo|velodromo|recinto|colegio|instituto|canal)\b/.test(n))return 'el';
    return '';
  }
  function agregarDeporteActividadRedaccion_(texto,deporte) {
    // No repetir «de Natación», no agregar sin selección y jamás producir «de Fútbol de Natación».
    if(!deporte || !/\b(?:LDES|FENAUDE|FISU)\b/i.test(texto))return texto;
    const normalizado=claveRedaccion_(texto);
    const otro=state.redaccionReglas.some(r=>claveRedaccion_(r.deporte)!==claveRedaccion_(deporte.deporte)
      && normalizado.includes('de '+claveRedaccion_(r.deporte)));
    if(otro || normalizado.includes('de '+claveRedaccion_(deporte.deporte)))return texto;
    return texto+' de '+deporte.deporte;
  }
  function nombreCircuitoRedaccion_(valor) {
    return String(valor||'').replace(/\bfenaude\b/ig,'FENAUDE').replace(/\bldes\b/ig,'LDES')
      .replace(/\bfisu\b/ig,'FISU').replace(/\bcnu\b/ig,'CNU').replace(/\bopen\b/ig,'Open');
  }
  // Pura: recibe los datos del formulario y devuelve cambios fiables + propuestas dudosas.
  // No altera datos personales, fechas, otros tipos de certificados ni los datos originales de Forms.
  function normalizarSolicitudRedaccion_(input) {
    const actual={actividad:String(input.actividad||'').trim(),lugar:String(input.lugar||'').trim(),
      tipoLugar:String(input.tipoLugar||'Ninguno').trim(),seleccion:String(input.seleccion||'').trim()};
    const nuevo={...actual},pendientes=[];
    const deporte=deporteRedaccion_(actual.seleccion);
    let lugar=nuevo.lugar.replace(/[.\s]+$/,'').trim();
    let ciudadPrefijo='',eventoPrefijo='',sitioDudoso=false;
    // «Competencia en Santiago: Gimnasio X, Santiago» aporta datos de 2 campos.
    const colon=lugar.match(/^([^:]{3,130}):\s*(.+)$/);
    if(colon && esRecintoRedaccion_(colon[2])) {
      const antes=colon[1].trim(),despues=colon[2].trim();
      const ciudadDirecta=ciudadExplicitaRedaccion_(antes);
      const eventoCiudad=antes.match(/^(?:(partido|encuentro|competencia|competici[oó]n|torneo|campeonato)\s+)?en\s+(.+)$/i);
      if(ciudadDirecta){ciudadPrefijo=ciudadDirecta;lugar=despues;}
      else if(eventoCiudad && ciudadExplicitaRedaccion_(eventoCiudad[2])) {
        ciudadPrefijo=ciudadExplicitaRedaccion_(eventoCiudad[2]);
        eventoPrefijo=eventoCiudad[1]||'';lugar=despues;
      } else if(actividadTipoRedaccion_(antes)){eventoPrefijo=antes;lugar=despues;}
    }
    if(eventoPrefijo && !nuevo.actividad) nuevo.actividad=eventoPrefijo;
    const liga=(s)=>{const m=claveRedaccion_(s).match(/\b(fenaude|ldes|fisu)\b/);return m?m[1]:'';};
    if(eventoPrefijo && actual.actividad && liga(eventoPrefijo) && liga(eventoPrefijo)===liga(actual.actividad) &&
       /^(partido|actividad)\s+(fenaude|ldes|fisu)(?:\s+de\s+.+)?$/.test(claveRedaccion_(actual.actividad))) {
      if(deporte && deporte.termino!=='Partido')nuevo.actividad=eventoPrefijo;
    }
    // El evento LDES Open es distinto del sitio «San Carlos de Apoquindo».
    const eventoAlInicio=lugar.match(/^(LDES\s+OPEN)\s+(San Carlos de Apoquindo)$/i);
    if(eventoAlInicio && liga(nuevo.actividad)==='ldes'){
      lugar=nombrePropioRedaccion_(eventoAlInicio[2]);
      // El tipo de competencia viene de la disciplina; no inventar un recinto deportivo.
      if(deporte && deporte.termino!=='Partido')nuevo.actividad=deporte.termino+' LDES Open';
      else nuevo.actividad='Competencia LDES Open';
    }
    // «FENAUDE UC San Joaquín, Santiago»: el prefijo es un evento, UC no identifica por sí solo un recinto.
    const prefijoLiga=lugar.match(/^(FENAUDE|LDES)\s+(UC\s+.+)$/i);
    if(prefijoLiga && liga(nuevo.actividad)===claveRedaccion_(prefijoLiga[1])) {
      lugar=prefijoLiga[2];sitioDudoso=true;
    }
    if(nuevo.actividad && deporte) {
      const nombre=claveRedaccion_(nuevo.actividad);
      const ajeno=state.redaccionReglas.find(r=>
        claveRedaccion_(r.deporte)!==claveRedaccion_(deporte.deporte)&&
        nombre.includes('de '+claveRedaccion_(r.deporte)));
      if(ajeno&&!nombre.includes('de '+claveRedaccion_(deporte.deporte))) {
        pendientes.push({rotulo:'Deporte por confirmar',actual:actual.actividad,
          propuesta:'La selección es '+deporte.deporte+' pero la actividad menciona '+ajeno.deporte+'.',cambios:{}});
      }
      if(eventoPrefijo && actividadTipoRedaccion_(eventoPrefijo) &&
          actividadTipoRedaccion_(nuevo.actividad) &&
          actividadTipoRedaccion_(eventoPrefijo)!==actividadTipoRedaccion_(nuevo.actividad) &&
          actividadTipoRedaccion_(actual.actividad)==='partido' &&
          deporte.termino!=='Partido' &&
          actividadTipoRedaccion_(eventoPrefijo)!==claveRedaccion_(deporte.termino)) {
        pendientes.push({rotulo:'Actividad contradictoria',actual:actual.actividad+' / '+eventoPrefijo,
          propuesta:'Confirma si se trata de '+eventoPrefijo.toLowerCase()+' o '+deporte.termino.toLowerCase()+'.',cambios:{}});
      }
      const m=nuevo.actividad.match(/^\s*partido\b(.*)$/i);
      if(m && deporte.termino!=='Partido' && deporte.termino!=='Actividad') {
        const ligaNombrada=!!liga(nuevo.actividad);
        const deporteExplicito=claveRedaccion_(nuevo.actividad).includes('de '+claveRedaccion_(deporte.deporte));
        if((ligaNombrada||deporteExplicito) && !ajeno){
          nuevo.actividad=deporte.termino+m[1];
        } else pendientes.push({rotulo:'Tipo de actividad',actual:nuevo.actividad,
          propuesta:deporte.termino+m[1],cambios:{'cert-actividad':deporte.termino+m[1]}});
      }
    }
    if(deporte && /^(ldes|fenaude)$/i.test(nuevo.actividad))
      nuevo.actividad=deporte.termino+' '+nuevo.actividad.toUpperCase();
    if(deporte) nuevo.actividad=agregarDeporteActividadRedaccion_(nuevo.actividad,deporte);
    nuevo.actividad=nombreCircuitoRedaccion_(nuevo.actividad);
    // Normalización del sitio en orden: institución, nombre, ciudad, región.
    lugar=proponerRelacionInstitucionalRedaccion_(lugar);
    const dividido=separarCiudadRecintoRedaccion_(lugar);
    let recinto=dividido.recinto,ciudad=dividido.ciudad;
    if(ciudadPrefijo && ciudad && claveRedaccion_(ciudadPrefijo)!==claveRedaccion_(ciudad)) {
      pendientes.push({rotulo:'Ciudad contradictoria',actual:actual.lugar,
        propuesta:'Confirma la ciudad: '+ciudadPrefijo+' o '+ciudad,cambios:{}});
      return {actual,nuevo:{...nuevo,lugar:actual.lugar},pendientes};
    }
    if(!ciudad&&ciudadPrefijo)ciudad=ciudadPrefijo;
    if(claveRedaccion_(recinto)==='republica')recinto='República';
    // Barrios explícitos junto a recinto + ciudad se conservan como «sector», nunca ciudades.
    const barrio=recinto.match(/^(.+),\s*(rep[uú]blica)$/i);
    if(barrio && ciudad){recinto=barrio[1];nuevo.lugar=nombrePropioRedaccion_(recinto)+', sector República, '+ciudad; nuevo.tipoLugar='Sede';}
    else if(claveRedaccion_(recinto)==='region metropolitana'||claveRedaccion_(recinto)==='region metropolitana de santiago'){
      nuevo.lugar='Región Metropolitana';
      nuevo.tipoLugar='Ciudad'; // etiqueta interna heredada: el renderizador la identifica como región.
    }
    else if(claveRedaccion_(recinto)==='san carlos de apoquindo'){
      nuevo.lugar='San Carlos de Apoquindo';nuevo.tipoLugar='Sede';
    }
    else if(esRecintoRedaccion_(recinto)) {
      nuevo.lugar=nombrePropioRedaccion_(recinto)+(ciudad?', '+ciudad:'');
      nuevo.tipoLugar='Sede';
    } else if(ciudadExplicitaRedaccion_(recinto) && !ciudad) {
      nuevo.lugar=ciudadExplicitaRedaccion_(recinto);
      nuevo.tipoLugar='Ciudad';
    } else if(recinto && ciudad) {
      nuevo.lugar=nombrePropioRedaccion_(recinto)+', '+ciudad;
      nuevo.tipoLugar='Sede'; // evitar el absurdo «en la ciudad de [institución desconocida]».
      pendientes.push({rotulo:'Lugar por confirmar',actual:actual.lugar,
        propuesta:'Confirma si «'+recinto+'» identifica un recinto o sector.',cambios:{}});
    } else if(lugar!==actual.lugar) {
      nuevo.lugar=nombrePropioRedaccion_(lugar);
    }
    if(/^pontificia universidad cat[oó]lica\s*\(san joaqu[ií]n\)$/i.test(nuevo.lugar)) {
      pendientes.push({rotulo:'Lugar por confirmar',actual:actual.lugar,
        propuesta:'La universidad está identificada, pero confirma si «San Joaquín» es el campus o un sector.',cambios:{}});
    }
    if(sitioDudoso && !pendientes.some(x=>x.rotulo==='Lugar por confirmar')) {
      pendientes.push({rotulo:'Lugar por confirmar',actual:actual.lugar,
        propuesta:'«UC San Joaquín» no identifica por sí solo un recinto. Confirma el lugar exacto.',cambios:{}});
    }
    if(!nuevo.lugar && actual.lugar) nuevo.lugar=actual.lugar;
    return {actual,nuevo,pendientes};
  }
  state.redaccionAlertasOrigen = [];
  state.redaccionCamposOrigen = null;
  function aplicarNormalizacionInicialRedaccion_() {
    if(!state.prepareData || state.prepareOrigin!=='solicitud'||state.prepareData.rehacerId)return [];
    const conf=certificateFieldConfig();
    if(!conf.actividad&&!conf.lugar)return [];
    const r=normalizarSolicitudRedaccion_({
      seleccion:getValue('cert-seleccion'),actividad:conf.actividad?getValue('cert-actividad'):'',
      lugar:conf.lugar?getValue('cert-lugar'):'',tipoLugar:getValue('cert-tipo-lugar')
    });
    const cambios=[];
    const campos={actividad:'cert-actividad',lugar:'cert-lugar',tipoLugar:'cert-tipo-lugar'};
    for(const [prop,id] of Object.entries(campos)) {
      if((prop==='actividad'&&!conf.actividad)||(prop!=='actividad'&&!conf.lugar))continue;
      if(r.actual[prop]!==r.nuevo[prop]) {setValue(id,r.nuevo[prop]);cambios.push(prop);}
    }
    state.redaccionAjustesAutomaticos=cambios;
    state.redaccionAlertasOrigen=r.pendientes.map(p=>({...p}));
    state.redaccionCamposOrigen={
      actividad:getValue('cert-actividad'),lugar:getValue('cert-lugar'),
      seleccion:getValue('cert-seleccion'),tipoLugar:getValue('cert-tipo-lugar')
    };
    return cambios;
  }
  function analizarRedaccionCertificado_() {
    if(!state.prepareData||state.prepareOrigin!=='solicitud')return [];
    const conf=certificateFieldConfig();
    if(!conf.actividad&&!conf.lugar)return [];
    const r=normalizarSolicitudRedaccion_({
      seleccion:getValue('cert-seleccion'),actividad:conf.actividad?getValue('cert-actividad'):'',
      lugar:conf.lugar?getValue('cert-lugar'):'',tipoLugar:getValue('cert-tipo-lugar')
    });
    const revisiones=[...r.pendientes];
    if(state.redaccionCamposOrigen){
      const snap=state.redaccionCamposOrigen;
      for(const alerta of state.redaccionAlertasOrigen||[]){
        const campos=alerta.rotulo==='Deporte por confirmar'?['actividad','seleccion']:
          alerta.rotulo==='Actividad contradictoria'?['actividad','lugar']:
          ['lugar','tipoLugar'];
        const siguePendiente=campos.every(k=>getValue({actividad:'cert-actividad',lugar:'cert-lugar',
          seleccion:'cert-seleccion',tipoLugar:'cert-tipo-lugar'}[k])===snap[k]);
        if(siguePendiente && !revisiones.some(p=>p.rotulo===alerta.rotulo))revisiones.push(alerta);
      }
    }
    const map={actividad:'cert-actividad',lugar:'cert-lugar',tipoLugar:'cert-tipo-lugar'};
    // Si el funcionario edita después, no volver a corregir: solo ofrecer revisar el campo.
    const cambios={};
    for(const [prop,id] of Object.entries(map))if(r.actual[prop]!==r.nuevo[prop]) {
      if((prop==='actividad'&&!conf.actividad)||(prop!=='actividad'&&!conf.lugar))continue;
      cambios[id]=r.nuevo[prop];
    }
    if(Object.keys(cambios).length) revisiones.unshift({rotulo:'Redacción y lugar',
      actual:[r.actual.actividad,r.actual.tipoLugar+' · '+r.actual.lugar].filter(Boolean).join(' · '),
      propuesta:[r.nuevo.actividad,r.nuevo.tipoLugar+' · '+r.nuevo.lugar].filter(Boolean).join(' · '),cambios});
    return revisiones.filter(x=>{
      const id=x.rotulo+'|'+x.actual+'|'+x.propuesta;
      x.id=id;
      return !state.redaccionIgnoradas.has(id);
    });
  }
  function mostrarSugerenciasRedaccion_() {
    instalarSugerenciasRedaccion_();
    const panel=document.getElementById('cert-sugerencias-redaccion');
    if(!panel)return;
    const propuestas=analizarRedaccionCertificado_();
    state.redaccionSugerencias=propuestas;
    panel.classList.toggle('hidden',propuestas.length===0);
    if(!propuestas.length){panel.innerHTML='';return;}
    panel.innerHTML='<div class="gc-redaccion-cabecera"><strong>Revisión de redacción</strong><span>'+
      (propuestas.length===1?'1 sugerencia':propuestas.length+' sugerencias')+'</span></div>'+
      propuestas.map((p,i)=>'<div class="gc-redaccion-item">'+
        '<div class="gc-redaccion-detalle"><strong>'+escapeHtml(p.rotulo)+'</strong>'+
        '<div><span>Original</span>'+escapeHtml(p.actual)+'</div>'+
        '<div><span>Sugerido</span>'+escapeHtml(p.propuesta)+'</div></div>'+
        '<div class="gc-redaccion-acciones">'+(Object.keys(p.cambios).length?'<button type="button" class="btn btn-primary btn-compact" onclick="App.aplicarSugerenciaRedaccion('+i+')">Aplicar</button>':'')+
        '<button type="button" class="btn btn-secondary btn-compact" onclick="App.conservarSugerenciaRedaccion('+i+')">Conservar</button></div></div>').join('');
  }
  function aplicarSugerenciaRedaccion(index) {
    const propuesta=state.redaccionSugerencias[index];if(!propuesta)return;
    Object.entries(propuesta.cambios).forEach(([id,val])=>setValue(id,val));
    updateCertificateFieldVisibility();
    if(!state.prepareTextTouched)regenerateCertificateText(false);
    else {
      invalidatePdfPreview();
      toast('Campos corregidos. Como editaste el texto manualmente, usa «Regenerar desde plantilla» si quieres actualizarlo.');
    }
    mostrarSugerenciasRedaccion_();
  }
  function conservarSugerenciaRedaccion(index) {
    const propuesta=state.redaccionSugerencias[index];if(!propuesta)return;
    state.redaccionIgnoradas.add(propuesta.id);
    mostrarSugerenciasRedaccion_();
  }
  let redaccionTimer=null;
  function actualizarSugerenciasRedaccionLuego_() {
    clearTimeout(redaccionTimer);
    redaccionTimer=setTimeout(mostrarSugerenciasRedaccion_,130);
  }

  // Editor de equivalencias por disciplina en Plantillas. Sin alterar plantillas existentes.
  function instalarEditorReglasRedaccion_() {
    const tabs=document.querySelector('#page-plantillas .plantillas-tabs');
    const correo=document.getElementById('plantilla-correo-panel');
    if(!tabs||!correo||document.getElementById('plantilla-tab-redaccion'))return;
    const boton=document.createElement('button');
    boton.type='button';boton.id='plantilla-tab-redaccion';
    boton.className='btn btn-secondary';boton.setAttribute('role','tab');
    boton.setAttribute('aria-selected','false');boton.textContent='Reglas de redacción';
    boton.addEventListener('click',()=>switchPlantillasSection('redaccion'));
    tabs.appendChild(boton);
    const panel=document.createElement('div');
    panel.id='plantilla-redaccion-panel';panel.className='hidden';
    panel.innerHTML='<div class="settings-card plantillas-panel">'+
      '<div class="plantillas-panel-header"><div><h2>Equivalencias por deporte</h2></div>'+
      '<span id="plantilla-redaccion-estado" class="plantillas-save-state">Guardado</span></div>'+
      '<div id="plantilla-redaccion-filas" class="gc-redaccion-filas"></div>'+
      '<div class="gc-redaccion-botones"><button type="button" class="btn btn-secondary" onclick="App.agregarReglaRedaccion()">Agregar disciplina</button>'+
      '<button type="button" class="btn btn-secondary" onclick="App.descartarReglasRedaccion()">Descartar cambios</button>'+
      '<button type="button" class="btn btn-primary" onclick="App.guardarReglasRedaccion()">Guardar reglas</button></div></div>';
    correo.insertAdjacentElement('afterend',panel);
  }
  function renderReglasRedaccion_() {
    const filas=document.getElementById('plantilla-redaccion-filas');if(!filas)return;
    filas.innerHTML=state.redaccionReglas.map((item,i)=>'<div class="gc-redaccion-fila">'+
      '<label><span>Deporte</span><input class="text-input" type="text" maxlength="65" value="'+escapeHtml(item.deporte)+'" oninput="App.editarReglaRedaccion('+i+',\'deporte\',this.value)"></label>'+
      '<label><span>Actividad sugerida</span><select class="text-input" onchange="App.editarReglaRedaccion('+i+',\'termino\',this.value)">'+
      REDACCION_TERMINOS_.map(x=>'<option value="'+x+'"'+(x===item.termino?' selected':'')+'>'+x+'</option>').join('')+'</select></label>'+
      '<button type="button" class="btn btn-secondary" aria-label="Quitar '+escapeHtml(item.deporte)+'" onclick="App.quitarReglaRedaccion('+i+')">Quitar</button></div>').join('');
    actualizarEstadoReglasRedaccion_();
  }
  function actualizarEstadoReglasRedaccion_() {
    const el=document.getElementById('plantilla-redaccion-estado');if(!el)return;
    el.textContent=!state.redaccionReglasOriginal?'Sin cargar':reglasRedaccionCambiaron_()?'Cambios sin guardar':'Guardado';
  }
  function reglasRedaccionCambiaron_() {
    return !!state.redaccionReglasOriginal && JSON.stringify(state.redaccionReglas)!==JSON.stringify(state.redaccionReglasOriginal);
  }
  function editarReglaRedaccion(i,campo,valor) {
    if(!state.redaccionReglas[i]||!['deporte','termino'].includes(campo))return;
    state.redaccionReglas[i][campo]=valor;
    actualizarEstadoReglasRedaccion_();
  }
  function agregarReglaRedaccion() {
    state.redaccionReglas.push({deporte:'',termino:'Actividad'});renderReglasRedaccion_();
    const campos=document.querySelectorAll('#plantilla-redaccion-filas input');
    if(campos.length)campos[campos.length-1].focus();
  }
  function quitarReglaRedaccion(i) {
    if(!state.redaccionReglas[i])return;
    state.redaccionReglas.splice(i,1);renderReglasRedaccion_();
  }
  function descartarReglasRedaccion() {
    if(!reglasRedaccionCambiaron_())return;
    state.redaccionReglas=JSON.parse(JSON.stringify(state.redaccionReglasOriginal));
    renderReglasRedaccion_();
  }
  async function cargarReglasRedaccion_() {
    if(state.redaccionReglasOriginal)return;
    if(state.redaccionReglasCargando)return state.redaccionReglasCargando;
    state.redaccionReglasCargando=(async()=>{
      const datos=await serverQuiet('consultarReglasRedaccionUSACH');
      if(!datos||!Array.isArray(datos.reglas))throw new Error('Reglas no disponibles.');
      state.redaccionRevision=datos.revision;
      state.redaccionReglas=datos.reglas.map(x=>({deporte:String(x.deporte||''),termino:String(x.termino||'Actividad')}));
      state.redaccionReglasOriginal=JSON.parse(JSON.stringify(state.redaccionReglas));
      renderReglasRedaccion_();
      if(state.prepareData)mostrarSugerenciasRedaccion_();
    })();
    try{await state.redaccionReglasCargando;}
    finally{state.redaccionReglasCargando=null;}
  }
  async function guardarReglasRedaccion() {
    if(!state.redaccionReglasOriginal){toast('No se han cargado las reglas. Revisa la conexión.',true);return false;}
    const usadas=new Set();
    for(const x of state.redaccionReglas){
      const d=x.deporte.trim(),k=claveRedaccion_(d);
      if(!d){toast('Completa el nombre de la disciplina antes de guardar.',true);return false;}
      if(usadas.has(k)){toast('Hay disciplinas repetidas: '+d,true);return false;}
      usadas.add(k);
    }
    const loadingToken=setLoading(true,'Guardando reglas de redacción...');
    try{
      const dato=await server('guardarReglasRedaccionUSACH',state.redaccionReglas,state.redaccionRevision);
      state.redaccionRevision=dato.revision;
      state.redaccionReglas=dato.reglas.map(x=>({...x}));
      state.redaccionReglasOriginal=JSON.parse(JSON.stringify(state.redaccionReglas));
      renderReglasRedaccion_();toast('Reglas de redacción guardadas.');
      return true;
    }catch(err){toast(err.message,true);return false;}
    finally{setLoading(false,loadingToken);}
  }

  async function openPrepareCertificateFromSolicitud() {
    const id = Number(state.currentSolicitudId || 0);
    if (!id) {
      toast('No se pudo identificar la solicitud.', true);
      return;
    }
    const loadingToken=setLoading(true, 'Preparando certificado...');
    try {
      const [data] = await Promise.all([
        server('obtenerDatosPrepararCertificado', id),
        cargarReglasRedaccion_().catch(()=>null)
      ]);
      state.prepareOrigin = 'solicitud';
      closeModal();
      openPrepareCertificate(data);
    } catch (err) {
      toast(err.message, true);
    } finally {
      setLoading(false,loadingToken);
    }
  }

  async function openPrepareCertificateFromSelectedDeportista() {
    const id = Number(state.selectedDeportistaId || 0);
    if (!id) {
      toast('Selecciona primero un deportista.', true);
      return;
    }
    const loadingToken=setLoading(true, 'Preparando certificado...');
    try {
      const data = await server('obtenerDatosCrearCertificadoDeportista', id);
      MigracionUI.elegirCertificado(data,'deportista');
    } catch (err) {
      toast(err.message, true);
    } finally {
      setLoading(false,loadingToken);
    }
  }

  function autoResizeTextarea(el) {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, parseFloat(getComputedStyle(el).minHeight) || 0)}px`;
  }

  function autoResizeCertificateTextareas() {
    document.querySelectorAll('#prepare-backdrop textarea.certificate-textarea').forEach(autoResizeTextarea);
  }

  function openPrepareCertificate(data) {
    state.prepareOperationId = 'cert-' + (window.crypto && window.crypto.randomUUID
      ? window.crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2));
    clearTimeout(state.prepareTimer);state.prepareTimer=null;
    state.prepareData = data;
    // Un cuerpo guardado se conserva hasta una regeneración explícita.
    state.prepareTextTouched = Boolean(data.rehacerId);
    state.prepareUpdatingText = false;
    state.redaccionAlertasOrigen=[];state.redaccionCamposOrigen=null;

    const colectivo=state.prepareOrigin==='colectivo';
    const title = data.tituloEditor || (['deportista','manual'].includes(state.prepareOrigin) ? 'Crear certificado' : 'Preparar certificado');
    document.getElementById('prepare-title').textContent = title;
    document.getElementById('cert-datos-estudiante').hidden=colectivo;
    for(const id of ['cert-save','cert-save-send'])document.getElementById(id).hidden=colectivo;
    document.getElementById('cert-confirmar-colectivo').hidden=!colectivo;
    document.getElementById('cert-plan-colectivo').hidden=!colectivo;
    const avisosPreparacion = Array.isArray(data.avisosRevision) ? data.avisosRevision.filter(Boolean) : [];
    const subtituloPreparacion = document.getElementById('prepare-subtitle');
    subtituloPreparacion.textContent = avisosPreparacion.length
      ? 'REVISIÓN NECESARIA: ' + avisosPreparacion.join(' ') + ' Revisa los datos y el texto antes de generar el PDF.'
      : data.subtituloEditor || 'Revisa los datos, completa la información necesaria y genera la vista previa antes de emitir.';
    if(avisosPreparacion.length)subtituloPreparacion.setAttribute('role','alert');
    else subtituloPreparacion.removeAttribute('role');
    const adjuntos=document.getElementById('prepare-adjuntos');
    adjuntos.replaceChildren();
    for(const archivo of data.adjuntosRevision||[]){
      const url=String(archivo.url||'');
      if(!/^https:\/\/(?:drive|docs)\.google\.com\//i.test(url))continue;
      const li=document.createElement('li'), link=document.createElement('a');
      link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.textContent=archivo.etiqueta;
      li.appendChild(link);adjuntos.appendChild(li);
    }
    adjuntos.hidden=!adjuntos.children.length;

    const e = data.estudiante || {};
    const c = data.certificado || {};
    setValue('cert-nombre', e.nombre);
    setValue('cert-rut', e.rut);
    setValue('cert-carrera', e.carrera);
    setValue('cert-facultad', e.facultad);
    setValue('cert-seleccion', e.seleccion);
    setValue('cert-genero', e.genero || '');
    setValue('cert-correo', e.correo);

    const tipoSelect = document.getElementById('cert-tipo');
    tipoSelect.innerHTML = (data.tiposCertificado || []).map(tipo =>
      `<option value="${escapeHtml(tipo)}">${escapeHtml(tipo)}</option>`
    ).join('');
    tipoSelect.value = c.tipo || 'Otro';

    setValue('cert-titulo', c.titulo);
    setValue('cert-institucion', c.institucionDestino);
    setValue('cert-organizacion', c.organizacionDeportiva);
    setValue('cert-actividad', c.actividad);
    setValue('cert-contexto',c.contextoActividad||'');
    const sede=document.querySelector('#cert-tipo-lugar option[value="Sede"]')||
      [...document.querySelectorAll('#cert-tipo-lugar option')].find(x=>x.value==='Sede');
    if(sede){sede.value='Sede';sede.textContent='Recinto';} // valor legado estable.
    setValue('cert-tipo-lugar', c.tipoLugar || 'Ninguno');
    setValue('cert-lugar', c.lugar);
    setValue('cert-fechas-original', c.fechasOriginal || 'Sin dato recibido');
    setValue('cert-fecha-inicio', c.fechaInicio);
    setValue('cert-fecha-termino', c.fechaTermino);
    setValue('cert-dias-tope', c.diasTope);
    setValue('cert-hora-inicio', c.horaInicioTope);
    setValue('cert-hora-termino', c.horaTerminoTope);
    setValue('cert-horario-diferente', c.horarioDiferente);
    setValue('cert-asignaturas', c.asignaturas);
    setValue('cert-autoridad', c.autoridad);
    setValue('cert-fecha-emision', c.fechaEmision);
    setValue('cert-observaciones', c.observaciones);

    renderCertificateAntecedentes(c);
    updateCertificateFieldVisibility();
    // Ajustes claros antes de rellenar el cuerpo: el funcionario ve un certificado listo.
    // Nunca reescribir un certificado histórico que se haya abierto para rehacer.
    if(!colectivo)aplicarNormalizacionInicialRedaccion_();
    state.prepareUpdatingText = true;
    document.getElementById('cert-texto').value = data.textoInicial || '';
    state.prepareUpdatingText = false;
    if(state.prepareOrigin==='solicitud' && !state.prepareTextTouched && !data.rehacerId &&
       certificateFieldConfig().actividad) regenerateCertificateText(false);
    updateTemplateWarning();
    state.redaccionIgnoradas = new Set();
    if(colectivo)document.getElementById('cert-sugerencias-redaccion')?.classList.add('hidden');
    else {instalarSugerenciasRedaccion_();mostrarSugerenciasRedaccion_();}
    // Carga bajo demanda; no espera ni modifica la información inicial.
    if(!colectivo&&!state.redaccionReglasOriginal){
      const vigente=state.prepareOperationId;
      cargarReglasRedaccion_().then(()=>{
        if(state.prepareOperationId===vigente)mostrarSugerenciasRedaccion_();
      }).catch(error=>console.warn('Reglas de redacción:',error.message));
    }
    invalidatePdfPreview();
    document.getElementById('cert-save').disabled = true;
    document.getElementById('cert-save-send').disabled = true;

    document.getElementById('prepare-backdrop').classList.remove('hidden');
    requestAnimationFrame(autoResizeCertificateTextareas);
    const scroll = document.querySelector('.certificate-modal-scroll');
    if (scroll) scroll.scrollTop = 0;
  }

  function setValue(id, value) {
    const el = document.getElementById(id);
    if (el) el.value = value == null ? '' : String(value);
  }

  function getValue(id) {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  }

  function closePrepareCertificate() {
    if(state.prepareOrigin==='colectivo'&&CampanasMasivasUI.ocupado())return;
    document.getElementById('prepare-backdrop').classList.add('hidden');
    if(state.prepareOrigin==='colectivo')CampanasMasivasUI.volverAlAlcance();
  }

  function closePrepareFromBackdrop(event) {
    // Intencionalmente no cierra el formulario. Solo se cierra mediante acciones explícitas.
  }

  async function backFromPrepareCertificate() {
    closePrepareCertificate();
    if (state.prepareOrigin === 'solicitud' && state.currentSolicitudId) {
      await openSolicitud(state.currentSolicitudId);
    }
  }

  function certificateFormData() {
    return {
      estudiante: {
        nombre: getValue('cert-nombre'),
        rut: getValue('cert-rut'),
        carrera: getValue('cert-carrera'),
        facultad: getValue('cert-facultad'),
        seleccion: getValue('cert-seleccion'),
        genero: getValue('cert-genero'),
        correo: getValue('cert-correo'),
      },
      certificado: {
        tipo: getValue('cert-tipo'),
        titulo: getValue('cert-titulo'),
        institucionDestino: getValue('cert-institucion'),
        organizacionDeportiva: getValue('cert-organizacion'),
        actividad: getValue('cert-actividad'),
        contextoActividad: getValue('cert-contexto'),
        tipoLugar: getValue('cert-tipo-lugar'),
        lugar: getValue('cert-lugar'),
        fechasOriginal: getValue('cert-fechas-original'),
        fechaInicio: getValue('cert-fecha-inicio'),
        fechaTermino: getValue('cert-fecha-termino'),
        diasTope: getValue('cert-dias-tope'),
        horaInicioTope: getValue('cert-hora-inicio'),
        horaTerminoTope: getValue('cert-hora-termino'),
        horarioDiferente: getValue('cert-horario-diferente'),
        asignaturas: getValue('cert-asignaturas'),
        autoridad: getValue('cert-autoridad'),
        fechaEmision: getValue('cert-fecha-emision'),
        observaciones: getValue('cert-observaciones'),
        informacionAdicional: (state.prepareData&&state.prepareData.certificado||{}).informacionAdicional||'',
      },
    };
  }

  function certificatePdfPayload() {
    const form = certificateFormData();
    form.certificado.textoFinal = String(document.getElementById('cert-texto').value || '').trim();
    form.meta = {
      solicitudId: state.prepareData && state.prepareData.solicitudId ? Number(state.prepareData.solicitudId) : null,
      deportistaId: state.prepareData && state.prepareData.deportistaId ? Number(state.prepareData.deportistaId) : null,
      origen: state.prepareOrigin || 'solicitud',
    };
    return form;
  }

  function invalidatePdfPreview() {
    if(state.prepareOrigin==='colectivo')CampanasMasivasUI.invalidar();
    state.pdfPreviewValid = false;
    state.pdfPreviewBase64 = '';
    state.pdfPreviewSignature = '';
    const send=document.getElementById('cert-save-send');
    if(send)send.disabled=true;
    const save = document.getElementById('cert-save');
    if (save) save.disabled = true;
    const status = document.getElementById('cert-preview-state');
    if (status) status.textContent = '';
  }

  function certificateFieldConfig() {
    const tipo=getValue('cert-tipo'),text=String((((state.prepareData||{}).plantillas||{})[tipo]||{}).texto||'');
    const variables=[...text.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)].map(m=>m[1]);
    const requeridas=[...text.replace(/\[\[([^\[\]]*)\]\]/g,'').matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)].map(m=>m[1]);
    const has=v=>variables.includes(v),tope=tipo==='Certificado de Justificación deportiva por tope de horario';
    return {tipo,variables,requeridas,seleccion:has('seleccion'),organizacion:has('organizacion_deportiva')||tipo==='Carta de apoyo',institucion:has('institucion_destino')||tipo==='Carta de apoyo',institucionRequerida:requeridas.includes('institucion_destino'),actividad:has('actividad'),lugar:has('lugar'),fechas:has('fecha_actividad')&&!tope,tope,just:tipo==='Certificado de justificación deportiva'||tope};
  }
  function updateCertificateFieldVisibility() {
    const conf=certificateFieldConfig();
    const colectivo=state.prepareOrigin==='colectivo';
    toggleRow('row-cert-seleccion',conf.seleccion);
    toggleRow('row-cert-institucion',conf.institucion);
    toggleRow('row-cert-organizacion',conf.organizacion);
    toggleRow('row-cert-actividad',colectivo||conf.actividad);
    toggleRow('row-cert-contexto',conf.tipo==='Certificado de justificación deportiva'&&conf.actividad);
    toggleRow('row-cert-tipo-lugar',conf.lugar);
    toggleRow('row-cert-lugar',conf.lugar);
    const lugar=document.getElementById('cert-lugar');if(lugar)lugar.disabled=tipoLugarOriginal_(getValue('cert-tipo-lugar'))==='NINGUNO';
    toggleRow('row-cert-fechas-original',state.prepareOrigin==='solicitud'&&conf.fechas&&Boolean(getValue('cert-fechas-original'))&&getValue('cert-fechas-original')!=='Sin dato recibido');
    toggleRow('row-cert-fecha-inicio',colectivo||conf.fechas);toggleRow('row-cert-fecha-termino',colectivo||conf.fechas);
    const editable=conf.tope;
    ['dias-tope','hora-inicio','hora-termino','horario-diferente','asignaturas'].forEach(k=>toggleRow('row-cert-'+k,editable));
    toggleRow('row-cert-autoridad',editable||conf.tipo==='Carta de apoyo'||conf.variables.includes('autoridad_destinataria'));
    document.getElementById('cert-observaciones-section').classList.toggle('hidden',conf.just||colectivo);
  }

  function toggleRow(id, visible) {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', !visible);
  }

  function renderCertificateAntecedentes(c) {
    const rows = [];
    const add = (label, value) => { if (String(value || '').trim()) rows.push([label, value]); };
    if(state.prepareOrigin==='solicitud'&&['Carta de apoyo','Certificado pertenencia a selección'].includes(c.tipo)) {
      add('Institución de destino',c.institucionDestino);
      if(c.tipo==='Carta de apoyo') {
        add('Organización deportiva',c.organizacionDeportiva);
        add('Actividad',c.actividad);add('Fecha de la actividad',c.fechasOriginal||[c.fechaInicio,c.fechaTermino].filter(Boolean).join(' — '));
        add('Lugar de la actividad',c.lugar);
      }
    }
    add('Días con tope', c.diasTope);
    const horario = [c.horaInicioTope, c.horaTerminoTope].filter(Boolean).join(' a ');
    add('Horario de tope', horario);
    add('Horario diferente', c.horarioDiferente);
    add('Asignaturas a justificar', c.asignaturas);
    add('Autoridad destinataria', c.autoridad);
    add('Información adicional', c.informacionAdicional);

    const section = document.getElementById('cert-antecedentes');
    section.classList.toggle('hidden', rows.length === 0);
    document.getElementById('cert-antecedentes-content').innerHTML = rows.map(([label, value]) => `
      <div class="certificate-summary-row"><strong>${escapeHtml(label)}</strong><span>${escapeHtml(value)}</span></div>
    `).join('');
  }

  function onCertificateTypeChanged() {
    if (!state.prepareData) return;
    const tipo = getValue('cert-tipo');
    const template = (state.prepareData.plantillas || {})[tipo] || (state.prepareData.plantillas || {})['Otro'] || {};
    setValue('cert-titulo', template.titulo || 'CERTIFICADO');
    state.prepareTextTouched = false;
    updateCertificateFieldVisibility();
    regenerateCertificateText(false);
    if(state.prepareOrigin!=='colectivo')mostrarSugerenciasRedaccion_();
  }

  function scheduleCertificateTextUpdate() {
    if (state.prepareTextTouched||state.prepareOrigin==='colectivo') return;
    clearTimeout(state.prepareTimer);
    state.prepareTimer = setTimeout(() => regenerateCertificateText(false), 130);
  }

  function regenerateCertificateText(force) {
    if (!state.prepareData) return;
    if (!force && state.prepareTextTouched) return;
    const form = certificateFormData();
    const template = (state.prepareData.plantillas || {})[form.certificado.tipo] || (state.prepareData.plantillas || {})['Otro'] || {};
    let text;
    try {text = state.prepareOrigin==='colectivo' ? template.texto || '' : renderCertificateTemplateClient(template.texto || '', form.estudiante, form.certificado);}
    catch (error) {
      const warning=document.getElementById('cert-template-warning');
      warning.textContent=error.message;warning.classList.remove('hidden');
      invalidatePdfPreview();
      return;
    }
    state.prepareUpdatingText = true;
    document.getElementById('cert-texto').value = text;
    autoResizeTextarea(document.getElementById('cert-texto'));
    state.prepareUpdatingText = false;
    state.prepareTextTouched = false;
    updateTemplateWarning();
    invalidatePdfPreview();
  }

// Reglas literales de adaptar_texto_genero_certificado, original v1.2.2.
const CORREO_GENERO_REGLAS = [
  [
    "\\bdel\\s*/\\s*de\\s+la\\b",
    "del",
    "de la"
  ],
  [
    "\\bde\\s+la\\s*/\\s*del\\b",
    "del",
    "de la"
  ],
  [
    "\\bdel\\s*/\\s*la\\b",
    "del",
    "la"
  ],
  [
    "\\bla\\s*/\\s*del\\b",
    "del",
    "la"
  ],
  [
    "\\bal\\s*/\\s*a\\s+la\\b",
    "al",
    "a la"
  ],
  [
    "\\ba\\s+la\\s*/\\s*al\\b",
    "al",
    "a la"
  ],
  [
    "\\bel\\s*/\\s*la\\b",
    "el",
    "la"
  ],
  [
    "\\bla\\s*/\\s*el\\b",
    "el",
    "la"
  ],
  [
    "\\bél\\s*/\\s*ella\\b",
    "él",
    "ella"
  ],
  [
    "\\bella\\s*/\\s*él\\b",
    "él",
    "ella"
  ],
  [
    "\\blo\\s*/\\s*la\\b",
    "lo",
    "la"
  ],
  [
    "\\bla\\s*/\\s*lo\\b",
    "lo",
    "la"
  ],
  [
    "\\bun\\s*/\\s*una\\b",
    "un",
    "una"
  ],
  [
    "\\buna\\s*/\\s*un\\b",
    "un",
    "una"
  ],
  [
    "\\buno\\s*/\\s*una\\b",
    "uno",
    "una"
  ],
  [
    "\\buna\\s*/\\s*uno\\b",
    "uno",
    "una"
  ],
  [
    "\\bunos\\s*/\\s*unas\\b",
    "unos",
    "unas"
  ],
  [
    "\\bunas\\s*/\\s*unos\\b",
    "unos",
    "unas"
  ],
  [
    "\\blos\\s*/\\s*las\\b",
    "los",
    "las"
  ],
  [
    "\\blas\\s*/\\s*los\\b",
    "los",
    "las"
  ],
  [
    "\\beste\\s*/\\s*esta\\b",
    "este",
    "esta"
  ],
  [
    "\\besta\\s*/\\s*este\\b",
    "este",
    "esta"
  ],
  [
    "\\bestos\\s*/\\s*estas\\b",
    "estos",
    "estas"
  ],
  [
    "\\bestas\\s*/\\s*estos\\b",
    "estos",
    "estas"
  ],
  [
    "\\bese\\s*/\\s*esa\\b",
    "ese",
    "esa"
  ],
  [
    "\\besa\\s*/\\s*ese\\b",
    "ese",
    "esa"
  ],
  [
    "\\besos\\s*/\\s*esas\\b",
    "esos",
    "esas"
  ],
  [
    "\\besas\\s*/\\s*esos\\b",
    "esos",
    "esas"
  ],
  [
    "\\baquel\\s*/\\s*aquella\\b",
    "aquel",
    "aquella"
  ],
  [
    "\\baquella\\s*/\\s*aquel\\b",
    "aquel",
    "aquella"
  ],
  [
    "\\baquellos\\s*/\\s*aquellas\\b",
    "aquellos",
    "aquellas"
  ],
  [
    "\\baquellas\\s*/\\s*aquellos\\b",
    "aquellos",
    "aquellas"
  ],
  [
    "\\balgún\\s*/\\s*alguna\\b",
    "algún",
    "alguna"
  ],
  [
    "\\balguna\\s*/\\s*algún\\b",
    "algún",
    "alguna"
  ],
  [
    "\\balgunos\\s*/\\s*algunas\\b",
    "algunos",
    "algunas"
  ],
  [
    "\\balgunas\\s*/\\s*algunos\\b",
    "algunos",
    "algunas"
  ],
  [
    "\\bningún\\s*/\\s*ninguna\\b",
    "ningún",
    "ninguna"
  ],
  [
    "\\bninguna\\s*/\\s*ningún\\b",
    "ningún",
    "ninguna"
  ],
  [
    "\\btodo\\s*/\\s*toda\\b",
    "todo",
    "toda"
  ],
  [
    "\\btoda\\s*/\\s*todo\\b",
    "todo",
    "toda"
  ],
  [
    "\\btodos\\s*/\\s*todas\\b",
    "todos",
    "todas"
  ],
  [
    "\\btodas\\s*/\\s*todos\\b",
    "todos",
    "todas"
  ],
  [
    "\\botro\\s*/\\s*otra\\b",
    "otro",
    "otra"
  ],
  [
    "\\botra\\s*/\\s*otro\\b",
    "otro",
    "otra"
  ],
  [
    "\\botros\\s*/\\s*otras\\b",
    "otros",
    "otras"
  ],
  [
    "\\botras\\s*/\\s*otros\\b",
    "otros",
    "otras"
  ],
  [
    "\\bmismo\\s*/\\s*misma\\b",
    "mismo",
    "misma"
  ],
  [
    "\\bmisma\\s*/\\s*mismo\\b",
    "mismo",
    "misma"
  ],
  [
    "\\bmismos\\s*/\\s*mismas\\b",
    "mismos",
    "mismas"
  ],
  [
    "\\bmismas\\s*/\\s*mismos\\b",
    "mismos",
    "mismas"
  ],
  [
    "\\bpropio\\s*/\\s*propia\\b",
    "propio",
    "propia"
  ],
  [
    "\\bpropia\\s*/\\s*propio\\b",
    "propio",
    "propia"
  ],
  [
    "\\bpropios\\s*/\\s*propias\\b",
    "propios",
    "propias"
  ],
  [
    "\\bpropias\\s*/\\s*propios\\b",
    "propios",
    "propias"
  ],
  [
    "\\bprofesor\\s*/\\s*profesora\\b",
    "profesor",
    "profesora"
  ],
  [
    "\\bprofesora\\s*/\\s*profesor\\b",
    "profesor",
    "profesora"
  ],
  [
    "\\bdirector\\s*/\\s*directora\\b",
    "director",
    "directora"
  ],
  [
    "\\bdirectora\\s*/\\s*director\\b",
    "director",
    "directora"
  ],
  [
    "\\btrabajador\\s*/\\s*trabajadora\\b",
    "trabajador",
    "trabajadora"
  ],
  [
    "\\btrabajadora\\s*/\\s*trabajador\\b",
    "trabajador",
    "trabajadora"
  ],
  [
    "\\bcoordinador\\s*/\\s*coordinadora\\b",
    "coordinador",
    "coordinadora"
  ],
  [
    "\\bcoordinadora\\s*/\\s*coordinador\\b",
    "coordinador",
    "coordinadora"
  ],
  [
    "\\btutor\\s*/\\s*tutora\\b",
    "tutor",
    "tutora"
  ],
  [
    "\\btutora\\s*/\\s*tutor\\b",
    "tutor",
    "tutora"
  ],
  [
    "\\bdoctor\\s*/\\s*doctora\\b",
    "doctor",
    "doctora"
  ],
  [
    "\\bdoctora\\s*/\\s*doctor\\b",
    "doctor",
    "doctora"
  ],
  [
    "\\bseñor\\s*/\\s*señora\\b",
    "señor",
    "señora"
  ],
  [
    "\\bseñora\\s*/\\s*señor\\b",
    "señor",
    "señora"
  ],
  [
    "\\bjuez\\s*/\\s*jueza\\b",
    "juez",
    "jueza"
  ],
  [
    "\\bjueza\\s*/\\s*juez\\b",
    "juez",
    "jueza"
  ],
  [
    "\\brector\\s*/\\s*rectora\\b",
    "rector",
    "rectora"
  ],
  [
    "\\brectora\\s*/\\s*rector\\b",
    "rector",
    "rectora"
  ],
  [
    "\\bautor\\s*/\\s*autora\\b",
    "autor",
    "autora"
  ],
  [
    "\\bautora\\s*/\\s*autor\\b",
    "autor",
    "autora"
  ],
  [
    "\\bsupervisor\\s*/\\s*supervisora\\b",
    "supervisor",
    "supervisora"
  ],
  [
    "\\bsupervisora\\s*/\\s*supervisor\\b",
    "supervisor",
    "supervisora"
  ],
  [
    "\\bjefe\\s*/\\s*jefa\\b",
    "jefe",
    "jefa"
  ],
  [
    "\\bjefa\\s*/\\s*jefe\\b",
    "jefe",
    "jefa"
  ],
  [
    "\\bpresidente\\s*/\\s*presidenta\\b",
    "presidente",
    "presidenta"
  ],
  [
    "\\bpresidenta\\s*/\\s*presidente\\b",
    "presidente",
    "presidenta"
  ],
  [
    "\\bpadre\\s*/\\s*madre\\b",
    "padre",
    "madre"
  ],
  [
    "\\bmadre\\s*/\\s*padre\\b",
    "padre",
    "madre"
  ],
  [
    "\\bhombre\\s*/\\s*mujer\\b",
    "hombre",
    "mujer"
  ],
  [
    "\\bmujer\\s*/\\s*hombre\\b",
    "hombre",
    "mujer"
  ],
  [
    "\\bdon\\s*/\\s*doña\\b",
    "don",
    "doña"
  ],
  [
    "\\bdoña\\s*/\\s*don\\b",
    "don",
    "doña"
  ],
  [
    "\\bactor\\s*/\\s*actriz\\b",
    "actor",
    "actriz"
  ],
  [
    "\\bactriz\\s*/\\s*actor\\b",
    "actor",
    "actriz"
  ]
];

function adaptarCorreoLoteGenero_(text, genero) {
  let out=String(text||'');
  const f=genero==='FEMENINO',m=genero==='MASCULINO';
  const casing=(model,value)=>model===model.toUpperCase()?value.toUpperCase():
    model[0]===model[0].toUpperCase()?value[0].toUpperCase()+value.slice(1):value.toLowerCase();
  if(!f&&!m) {
    return out.replace(/\bestimad(?:o\s*\/\s*a|a\s*\/\s*o|o\s*\(\s*a\s*\))/gi,'Estimada/o')
      .replace(/\bseleccionad(?:o\s*\/\s*a|a\s*\/\s*o)\b/gi,'seleccionada/o')
      .replace(/\balumn(?:o\s*\/\s*a|a\s*\/\s*o)\b/gi,'alumna/o');
  }
  CORREO_GENERO_REGLAS.forEach(([pattern,male,female])=>{
    // Python \b reconoce letras acentuadas; JavaScript \b solo ASCII.
    if(pattern.startsWith('\\b'))pattern='(?<![A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9_])'+pattern.slice(2);
    if(pattern.endsWith('\\b'))pattern=pattern.slice(0,-2)+'(?![A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9_])';
    out=out.replace(new RegExp(pattern,'gi'),match=>casing(match,f?female:male));
  });
  const letters='[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+';
  for(const [first,last,male,female] of [['o','a','o','a'],['a','o','o','a'],['os','as','os','as'],['as','os','os','as']]) {
    out=out.replace(new RegExp('\\b('+letters+')'+first+'\\s*/\\s*'+last+'\\b','gi'),
      (match,stem)=>casing(match,stem+(f?female:male)));
  }
  for(const [first,last,male,female] of [['o','a','o','a'],['a','o','o','a'],['os','as','os','as'],['as','os','os','as']]) {
    out=out.replace(new RegExp('\\b('+letters+')'+first+'\\s*\\(\\s*'+last+'\\s*\\)','gi'),
      (match,stem)=>casing(match,stem+(f?female:male)));
  }
  return out;
}
  // Tiempo verbal de las justificaciones: siempre basado en la fecha de EMISIÓN.
  // No se usa la fecha de respuesta del formulario.
  function estadoTemporalCertificadoUSACH_(c) {
    if(!c || c.tipo!=='Certificado de justificación deportiva')return 'no_aplica';
    const emision=parseDateClient(c.fechaEmision),inicio=parseDateClient(c.fechaInicio);
    const termino=String(c.fechaTermino||'').trim()?parseDateClient(c.fechaTermino):inicio;
    if(!emision||!inicio||!termino||termino<inicio)return 'indeterminado';
    const dia=d=>d.getFullYear()*10000+(d.getMonth()+1)*100+d.getDate();
    if(dia(emision)<dia(inicio))return 'futuro';
    if(dia(emision)>dia(termino))return 'finalizado';
    return 'en_curso';
  }
  function ajustarTiempoVerbalJustificacionUSACH_(template,c) {
    if(c.tipo!=='Certificado de justificación deportiva')return String(template||'');
    const contexto=contextoInstitucional_(template,c.actividad,c.contextoActividad);
    return aplicarTiempoActividad_(contexto.texto,estadoTemporalCertificadoUSACH_(c));
  }
  function renderCertificateTemplateClient(template, e, c) {
    const values = {
      nombre: e.nombre,
      rut: e.rut,
      carrera: e.carrera,
      facultad: e.facultad,
      seleccion: e.seleccion,
      institucion_destino: c.institucionDestino,
      organizacion_deportiva: c.organizacionDeportiva,
      actividad:c.tipo==='Certificado de justificación deportiva'
        ? (contextoInstitucional_(template,c.actividad,c.contextoActividad).modo==='ASISTENCIA'
          ? actividadCartaInstitucional_(c.actividad) : actividadVariableRedaccion_(c.actividad,e.seleccion))
        : c.tipo==='Carta de apoyo'?actividadCartaInstitucional_(c.actividad):c.actividad,
      lugar: formatLugarClient(c.tipoLugar, c.lugar),
      fecha_actividad: String(template||'').includes('{fecha_actividad}')
        ? formatPeriodClient(c.fechaInicio, c.fechaTermino) : '',
      dias_tope: diasOriginal_(c.diasTope),
      horario_tope: formatHorarioClient(c.horaInicioTope, c.horaTerminoTope),
      horario_diferente: c.horarioDiferente,
      asignaturas_justificar: c.asignaturas,
      autoridad_destinataria: c.autoridad,
      fecha_emision: formatLongDateClient(c.fechaEmision),
      correo: e.correo,
    };
    let out = resolverBloquesOpcionalesPlantilla_(ajustarTiempoVerbalJustificacionUSACH_(template,c), values);
    out=out.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g,(full,k)=>Object.prototype.hasOwnProperty.call(values,k)?String(values[k]||''):full);
    out = out.replace(/[ \t]+([,.;:])/g, '$1').replace(/,\s*,/g, ',').replace(/ {2,}/g, ' ').replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, '\n\n').trim();
    const gender=claveOriginal_(e.genero),g=['f','femenino','mujer','mujeres','female'].includes(gender)?'FEMENINO':['m','masculino','hombre','hombres','male'].includes(gender)?'MASCULINO':'';
    if(g)out=adaptarCorreoLoteGenero_(out,g);
    return out;
  }

  function resolverBloquesOpcionalesPlantilla_(template, values) {
    return String(template || '').replace(/\[\[([^\[\]]*)\]\]/g, (full, body) => {
      const vars = [...body.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)].map(m => m[1]);
      if (!vars.length) return full;
      return vars.every(key => String(values[key] || '').trim()) ? body : '';
    });
  }

  function normalizeActivityClient(value) {
    const raw = String(value || '').trim();
    const n = normalize(raw);
    if (!raw || /^(el|la|los|las|un|una)\s/.test(n)) return raw;
    if (n.includes('campeonato')) return `el ${raw}`;
    if (n.startsWith('partido')) return `un ${raw}`;
    return raw;
  }

/** Reglas puras trasladadas de formato_certificado_service y certificado_metadata_service v1.2.2. */
function textoOriginal_(v){return String(v??'').trim().replace(/\s+/g,' ');}
function claveOriginal_(v){return textoOriginal_(v).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();}
function institucionalOriginal_(v){
  let i=0;const conectores=new Set(['de','del','la','las','los','en','y','e','o','u','para','por','con','sin','al']);
  const acronimos=new Set(['USACH','MBA','TI','TIC','TENS','PAES']);
  return textoOriginal_(v).split(/(\s+|\/|-)/).map(t=>{
    if(!t||/^\s+$/.test(t)||t==='/'||t==='-')return t;
    const low=t.toLowerCase(),out=acronimos.has(t.toUpperCase())?t.toUpperCase():i>0&&conectores.has(low)?low:low[0].toUpperCase()+low.slice(1);i++;return out;
  }).join('');
}
function nombreOriginal_(v){return institucionalOriginal_(textoOriginal_(v).replace(/(?<=[\p{L}])0+\b/gu,''));}
function tipoLugarOriginal_(v){const n=claveOriginal_(v);return ['','ninguno','none','sin lugar'].includes(n)?'NINGUNO':['pais','country'].includes(n)?'PAIS':['sede','venue'].includes(n)?'SEDE':'CIUDAD';}
function limpiarLugarOriginal_(v){
  let out=textoOriginal_(v);
  [/^en\s+la\s+ciudad\s+de\s+/i,/^en\s+el\s+pa[ií]s\s+de\s+/i,/^en\s+la\s+sede\s+de\s+/i,/^en\s+sede\s+/i,/^sede\s+de\s+/i,/^sede\s+/i,/^en\s+/i].forEach(re=>out=out.replace(re,'').trim());
  // Solo artículos de recintos; conservar nombres propios (El Salvador, La Serena).
  return out.replace(/^(?:el|la)\s+(?=(?:centro|club|coliseo|complejo|estadio|gimnasio|polideportivo|recinto|velodromo|arena|cancha|piscina|pista)\b)/i,'');
}
function lugarOriginal_(tipo,v){
  const t=tipoLugarOriginal_(tipo),l=limpiarLugarOriginal_(v),n=claveOriginal_(l);
  if(t==='NINGUNO'||!l)return '';
  if(t==='PAIS')return 'en '+l;
  if(t==='SEDE'){
    if(/^Pista Atl[eé]tica Mario Record[oó]n,\s*Estadio Nacional,\s*[ÑN]u[nñ]oa$/i.test(l))return 'en la Pista Atlética Mario Recordón del Estadio Nacional, en Ñuñoa';
    if(/^(campus|centro|club|coliseo|complejo|estadio|gimnasio|polideportivo|recinto|velodromo|colegio|instituto)\b/.test(n))return 'en el '+l;
    if(/^(arena|cancha|piscina|pista|universidad)\b/.test(n))return 'en la '+l;
    return 'en la Sede de '+l;
  }
  return 'en la ciudad de '+l;
}
function inferirLugarOriginal_(v){
  const n=claveOriginal_(limpiarLugarOriginal_(v));if(!n)return 'Ninguno';
  const paises=['alemania','argentina','australia','bolivia','brasil','canada','chile','china','colombia','corea del sur','costa rica','cuba','ecuador','espana','estados unidos','francia','italia','japon','mexico','nueva zelanda','panama','paraguay','peru','portugal','puerto rico','reino unido','republica dominicana','sudafrica','uruguay','venezuela'];
  if(paises.includes(n))return 'País';
  return /^(arena|campus|cancha|centro|club|colegio|coliseo|complejo|estadio|gimnasio|instituto|piscina|pista|polideportivo|recinto|sede|universidad|velodromo)\b/.test(n)?'Sede':'Ciudad';
}
function horaOriginal_(v){
  const raw=textoOriginal_(v);if(!raw)return '';
  let m=raw.match(/(?<!\d)(\d{1,2})[:.]([0-5]\d)(?::[0-5]\d)?\s*([ap])\.?\s*m\.?(?!\w)/i);
  if(m){let h=Number(m[1]);if(h===12)h=0;if(m[3].toLowerCase()==='p')h+=12;return String(h).padStart(2,'0')+':'+m[2];}
  m=raw.match(/(?<!\d)([01]?\d|2[0-3])[:.h]([0-5]\d)(?!\d)/i);
  return m?String(Number(m[1])).padStart(2,'0')+':'+m[2]:raw;
}
function diasOriginal_(v){
  const raw=Array.isArray(v)?v.join(', '):textoOriginal_(v),n=claveOriginal_(raw);
  if(!n)return '';
  let dias=[['lunes','Lunes'],['martes','Martes'],['miercoles','Miércoles'],['jueves','Jueves'],['viernes','Viernes']].filter(([k])=>new RegExp('\\b'+k+'\\b').test(n)).map(([,v])=>v);
  if(!dias.length)dias=[...new Set(raw.split(/[,;/|]+/).map(x=>x.trim()).filter(Boolean))];
  dias=dias.map(x=>x.toLowerCase());return dias.length<2?dias.join(''):dias.slice(0,-1).join(', ')+' y '+dias[dias.length-1];
}
function actividadOriginal_(v,seleccion){
  const raw=textoOriginal_(v), n=claveOriginal_(raw);if(!raw)return '';
  const disciplina=textoOriginal_(seleccion).replace(/ (Hombres|Mujeres|Masculino|Femenino|Varones|Damas)$/i,'').trim();
  if(n.includes('tope')&&n.includes('horario'))return disciplina?'Entrenamientos deportivos de la Selección de '+disciplina:'Entrenamientos deportivos de su selección';
  if(n==='cnu'||n==='nacional fenaude'||n==='campeonato nacional fenaude'||n==='fenaude nacional')
    return 'Campeonato Nacional Universitario'+(disciplina?' de '+disciplina:'');
  const circuito=/\bldes\b/.test(n)?'LDES':/\bfenaude\b/.test(n)?'FENAUDE':n==='fisu'?'FISU':'';
  if(circuito && /^(?:(?:partido|competencia|encuentro|torneo)\s+)*(?:ldes|fenaude|fisu)$/.test(n) ||
     circuito && /^(?:partido\s+competencia|competencia\s+partido|partido|competencia|encuentro)\s+(?:ldes|fenaude|fisu)$/.test(n)){
    const deporte=claveOriginal_(disciplina);
    const deportesPartido=new Set(['futbol','futsal','basquetbol','voleibol','balonmano','rugby','hockey','waterpolo']);
    const deportesCompetencia=new Set(['atletismo','natacion','tenis','tenis de mesa','ciclismo','levantamiento de pesas','escalada deportiva','ajedrez','judo','karate','taekwondo','gimnasia','remo']);
    const prefijo=deportesPartido.has(deporte)?'Partido':deportesCompetencia.has(deporte)?'Competencia':'Actividad deportiva';
    return prefijo+' '+circuito+(disciplina?' de '+disciplina:'');
  }
  return raw; // Nombre oficial explícito: no inventar un torneo o campeonato.
}
function actividadVariableOriginal_(v,seleccion){
  const raw=textoOriginal_(v);if(!raw)return '';
  const a=actividadOriginal_(raw,seleccion),n=claveOriginal_(a);
  if(claveOriginal_(raw).includes('tope')&&claveOriginal_(raw).includes('horario'))return a.replace(/^Entrenamientos/,'entrenamientos');
  if(/^(el|la|los|las|un|una|unos|unas)\b/i.test(a))return a;
  if(/^(campeonato|torneo|open)\b/i.test(n))return 'el '+a;
  if(/^partido\b/.test(n))return 'un partido '+a.replace(/^partido\s+/i,'');
  if(/^competencia\b/.test(n))return 'una competencia '+a.replace(/^competencia\s+/i,'');
  if(/^encuentro\b/.test(n))return 'un encuentro '+a.replace(/^encuentro\s+/i,'');
  if(/^actividad deportiva\b/.test(n))return 'una actividad deportiva '+a.replace(/^actividad deportiva\s+/i,'');
  if(/^competicion\b/.test(n))return 'una competición '+a.replace(/^competici[oó]n\s+/i,'');
  return 'la actividad '+a;
}

  function actividadVariableRedaccion_(valor,seleccion) {
    const raw=String(valor||'').trim();
    if(/^competencia\b/i.test(raw))return 'una competencia'+raw.replace(/^competencia\b/i,'');
    if(/^competici[oó]n\b/i.test(raw))return 'una competición'+raw.replace(/^competici[oó]n\b/i,'');
    if(/^encuentro\b/i.test(raw))return 'un encuentro'+raw.replace(/^encuentro\b/i,'');
    return actividadVariableOriginal_(valor,seleccion);
  }
  function formatLugarClient(tipo,lugar) {
    if(tipoLugarOriginal_(tipo)==='SEDE' && /^sede\s+.+\s+de la universidad/i.test(String(lugar||'')))
      return 'en la '+String(lugar).trim();
    const limpio=limpiarLugarOriginal_(lugar).replace(/[.\s]+$/,'');
    if(!limpio || tipoLugarOriginal_(tipo)==='NINGUNO')return '';
    if(claveRedaccion_(limpio)==='region metropolitana')return 'en la Región Metropolitana';
    if(claveRedaccion_(limpio)==='san carlos de apoquindo')return 'en San Carlos de Apoquindo';
    if(tipoLugarOriginal_(tipo)==='SEDE') {
      if (/^Pista Atl[eé]tica Mario Record[oó]n,\s*Estadio Nacional,\s*[ÑN]u[nñ]oa$/i.test(limpio))
        return 'en la Pista Atlética Mario Recordón del Estadio Nacional, en Ñuñoa';
      const p=separarCiudadRecintoRedaccion_(limpio);
      const articulo=articuloRecintoRedaccion_(p.recinto);
      let rec=p.recinto;
      let extra='';
      const barrio=rec.match(/^(.+),\s*sector\s+(.+)$/i);
      if(barrio){rec=barrio[1];extra=', sector '+barrio[2];}
      const art=articuloRecintoRedaccion_(rec);
      if(art)return 'en '+art+' '+rec+extra+(p.ciudad?(extra?', '+p.ciudad:' en '+p.ciudad):'');
      // Recinto sin artículo identificable: no usar «ciudad de» ni inventar «sede de».
      return 'en '+rec+(p.ciudad?', '+p.ciudad:'');
    }
    return lugarOriginal_(tipo,limpio);
  }
  function formatHorarioClient(inicio, termino) {
    const a = horaOriginal_(inicio);
    const b = horaOriginal_(termino);
    if (a && b) return `de ${a} a ${b} horas`;
    if (a) return `desde las ${a} horas`;
    if (b) return `hasta las ${b} horas`;
    return '';
  }

  function parseDateClient(value) {
  const text=String(value||'').trim();
  let match=text.match(/^(\d{4})([\/-])(\d{1,2})\2(\d{1,2})$/);
  let year,month,day;
  if(match){year=Number(match[1]);month=Number(match[3]);day=Number(match[4]);}
  else {
    match=text.match(/^(\d{1,2})([\/-])(\d{1,2})\2(\d{4})$/);
    if(!match)return null;
    day=Number(match[1]);month=Number(match[3]);year=Number(match[4]);
  }
  if(year<1)return null;
  const date=new Date(year,month-1,day);
  if(year<100)date.setFullYear(year);
  return date.getFullYear()===year&&date.getMonth()===month-1&&date.getDate()===day?date:null;
}

function monthEsClient(index) {
    return ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'][index] || '';
  }

  function formatLongDateClient(value) {
    const d = parseDateClient(value);
    return d ? `Santiago, ${d.getDate()} de ${monthEsClient(d.getMonth())} de ${d.getFullYear()}` : String(value || '');
  }

  function formatPeriodClient(start,end) {
  if(!String(start||'').trim()&&!String(end||'').trim())return '';
  const a=parseDateClient(start),b=parseDateClient(end);
  if(!a)throw new Error('Fecha de inicio inválida.');
  if(String(end||'').trim()&&!b)throw new Error('Fecha de término inválida.');
  if(b&&b<a)throw new Error('La fecha de término no puede ser anterior a la fecha de inicio.');
  if(!b||a.getTime()===b.getTime()){
    const days=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
    return `el ${days[a.getDay()]} ${a.getDate()} de ${monthEsClient(a.getMonth())} de ${a.getFullYear()}`;
  }
  if(a.getFullYear()===b.getFullYear()){
    if(a.getMonth()===b.getMonth())return `entre el ${a.getDate()} y el ${b.getDate()} de ${monthEsClient(a.getMonth())} de ${a.getFullYear()}`;
    return `entre el ${a.getDate()} de ${monthEsClient(a.getMonth())} y el ${b.getDate()} de ${monthEsClient(b.getMonth())} de ${a.getFullYear()}`;
  }
  return `entre el ${a.getDate()} de ${monthEsClient(a.getMonth())} de ${a.getFullYear()} y el ${b.getDate()} de ${monthEsClient(b.getMonth())} de ${b.getFullYear()}`;
}

function updateTemplateWarning() {
    const text = document.getElementById('cert-texto').value || '';
    const missing = [...text.matchAll(/\{([^}]+)\}/g)].map(m => m[1]);
    const el = document.getElementById('cert-template-warning');
    if (!missing.length) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.classList.remove('hidden');
    el.textContent = `Faltan datos para completar la plantilla: ${missing.join(', ')}.`;
  }

  function validateCertificateForm() {
    const f=certificateFormData(),conf=certificateFieldConfig(),c=f.certificado;
    const required=[['Nombre',f.estudiante.nombre],['RUT',f.estudiante.rut],['Carrera',f.estudiante.carrera],['Facultad',f.estudiante.facultad],['Tipo de certificado',c.tipo],['Título',c.titulo],['Fecha de emisión',c.fechaEmision]];
    if(state.prepareOrigin==='solicitud')required.push(['Correo',f.estudiante.correo]);
    if(conf.seleccion)required.push(['Selección',f.estudiante.seleccion]);
    if(conf.institucionRequerida)required.push(['Institución de destino',c.institucionDestino]);
    if(conf.requeridas.includes('organizacion_deportiva'))required.push(['Organización deportiva',c.organizacionDeportiva]);
    if(c.tipo==='Carta de apoyo'&&/antecedentes\s+proporcionados\s+por\b/i.test(document.getElementById('cert-texto').value.replace(/\*/g,''))&&!c.organizacionDeportiva)return 'Completa la organización deportiva que proporciona los antecedentes de la carta.';
    if(conf.actividad)required.push(['Actividad / campeonato',c.actividad]);
    if(conf.lugar&&tipoLugarOriginal_(c.tipoLugar)!=='NINGUNO')required.push(['Lugar',c.lugar]);
    if(conf.tope)required.push(['Asignatura',c.asignaturas],['Días con tope',c.diasTope],['Hora de inicio',c.horaInicioTope],['Hora de término',c.horaTerminoTope]);
    else if(conf.fechas)required.push(['Fecha de inicio',c.fechaInicio]);
    const missing=required.filter(([,v])=>!String(v||'').trim()).map(([k])=>k);
    if(missing.length)return 'Completa: '+missing.join(', ')+'.';
    if(!parseDateClient(c.fechaEmision))return 'Fecha de emisión inválida.';
    try{if(conf.fechas)formatPeriodClient(c.fechaInicio,c.fechaTermino);}catch(error){return error.message;}
    if(conf.tope&&[c.horaInicioTope,c.horaTerminoTope].some(v=>!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(horaOriginal_(v))))return 'La hora debe tener formato HH:MM.';
    if(conf.tope&&horaOriginal_(c.horaTerminoTope)<=horaOriginal_(c.horaInicioTope))return 'La hora de término debe ser posterior a la hora de inicio.';
    if(conf.seleccion&&c.tipo!=='Otro'&&['otra','otro'].includes(normalize(f.estudiante.seleccion))&&/\b(seleccion|disciplina)( deportiva)? de otra\b/.test(normalize(document.getElementById('cert-texto').value)))return 'Revisa los antecedentes e indica la disciplina deportiva en lugar de «Otra».';
    const unresolved=[...String(document.getElementById('cert-texto').value||'').matchAll(/\{([^}]+)\}/g)].map(m=>m[1]);
    return unresolved.length?'La plantilla todavía tiene variables sin completar: '+unresolved.join(', ')+'.':'';
  }

  const CERT_PDF_LAYOUT = Object.freeze({
    pageWidth: 612,
    pageHeight: 792,
    bodyX: 85.10,
    bodyWidth: 444.35,
    bodyFirstBaselineY: 461.20,
    bodyMinY: 292,
    bodyFontSize: 11.04,
    bodyMinFontSize: 9.50,
    bodyLineHeightRatio: 1.2174,
    bodyParagraphGap: 7.92,
    dateRightX: 529.45,
    dateBaselineY: 653.25,
    dateFontSize: 12,
    titleCenterX: 306,
    titleBaselineY: 548.70,
    titleFontSize: 14.04,
  });

  let certificateFontAssetsPromise = null;
  let pdfLibLoaderPromise = null;
  let fontkitLoaderPromise = null;
  let pdfJsLoaderPromise = null;

  function makeHttpsUrl_(host, path) {
    return 'https:' + String.fromCharCode(47, 47) + host + path;
  }

  function loadExternalScript_(urls, globalTest, timeoutMs) {
    timeoutMs = timeoutMs || 12000;
    const sources = Array.isArray(urls) ? urls : [urls];
    return new Promise(function(resolve, reject) {
      if (globalTest()) { resolve(); return; }
      let index = 0;

      function tryNext() {
        if (globalTest()) { resolve(); return; }
        if (index >= sources.length) {
          reject(new Error('No se pudo cargar un componente necesario para generar el PDF.'));
          return;
        }

        const src = sources[index++];
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.crossOrigin = 'anonymous';

        let settled = false;
        let timer = null;
        function cleanup() {
          script.onload = null;
          script.onerror = null;
          if (timer) clearTimeout(timer);
        }
        function fail() {
          if (settled) return;
          settled = true;
          cleanup();
          try { script.remove(); } catch (ignore) {}
          tryNext();
        }

        timer = setTimeout(fail, timeoutMs);
        script.onload = function() {
          if (settled) return;
          settled = true;
          cleanup();
          if (globalTest()) resolve();
          else {
            try { script.remove(); } catch (ignore) {}
            tryNext();
          }
        };
        script.onerror = fail;
        document.head.appendChild(script);
      }

      tryNext();
    });
  }

  async function ensurePdfLib_() {
    if (window.PDFLib && window.PDFLib.PDFDocument) return;
    if (!pdfLibLoaderPromise) {
      pdfLibLoaderPromise = loadExternalScript_([
        makeHttpsUrl_('cdnjs.cloudflare.com', '/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js'),
        makeHttpsUrl_('unpkg.com', '/pdf-lib@1.17.1/dist/pdf-lib.min.js'),
        makeHttpsUrl_('cdn.jsdelivr.net', '/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js')
      ], function() { return Boolean(window.PDFLib && window.PDFLib.PDFDocument); });
    }
    try {
      await pdfLibLoaderPromise;
    } catch (err) {
      pdfLibLoaderPromise = null;
      throw err;
    }
  }

  async function ensureFontkitOptional_() {
    if (window.fontkit) return true;
    if (!fontkitLoaderPromise) {
      fontkitLoaderPromise = loadExternalScript_([
        makeHttpsUrl_('unpkg.com', '/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js'),
        makeHttpsUrl_('cdn.jsdelivr.net', '/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js')
      ], function() { return Boolean(window.fontkit); }, 7000).catch(function(err) {
        console.warn('Fontkit no disponible; se usará la fuente de respaldo.', err);
        return false;
      });
    }
    return Boolean(await fontkitLoaderPromise);
  }

  function base64ToBytes(base64) {
    const binary = atob(String(base64 || ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function bytesToBase64(bytes) {
    const chunk = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + chunk, bytes.length)));
    }
    return btoa(binary);
  }

  function formatIssueDateForPdf(value) {
    const m = String(value || '').trim().match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})$/);
    if (!m) return String(value || '').trim();
    let year = Number(m[3]);
    if (year < 100) year += 2000;
    const months = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
    return `Santiago, ${Number(m[1])} de ${months[Number(m[2]) - 1] || ''} de ${year}`;
  }

  function formatActivityPeriodForPdf(start, end) {
    const parse = value => {
      const m = String(value || '').trim().match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})$/);
      if (!m) return null;
      let y = Number(m[3]);
      if (y < 100) y += 2000;
      return { d: Number(m[1]), m: Number(m[2]), y };
    };
    const a = parse(start);
    const b = parse(end);
    const months = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
    if (!a) return String(start || '').trim();
    if (!b || (a.d === b.d && a.m === b.m && a.y === b.y)) return `el ${a.d} de ${months[a.m - 1]} de ${a.y}`;
    if (a.m === b.m && a.y === b.y) return `del ${a.d} al ${b.d} de ${months[b.m - 1]} de ${b.y}`;
    return `del ${a.d} de ${months[a.m - 1]} de ${a.y} al ${b.d} de ${months[b.m - 1]} de ${b.y}`;
  }

  function buildBoldMask(sourceText, payload) {
    // Igual que agregar_texto_formateado en Python: solo pares *texto*.
    // Un asterisco sin pareja permanece visible; no se añaden negritas implícitas.
    const source = String(sourceText || '');
    let plain = '', position = 0;
    const mask = [];
    const append = (text, bold) => {plain += text; for (let i=0;i<text.length;i++) mask.push(bold);};
    const pattern = /\*([^*]+)\*/g;
    let match;
    while ((match = pattern.exec(source))) {
      append(source.slice(position,match.index),false);
      append(match[1],true);
      position = pattern.lastIndex;
    }
    append(source.slice(position),false);
    return {text:plain,mask};
  }

  function splitStyledParagraphs(sourceText, payload) {
    const parsed = buildBoldMask(sourceText, payload);
    const paragraphs = [];
    let current = [];
    for (let i = 0; i < parsed.text.length; i++) {
      const ch = parsed.text[i];
      if (ch === '\n') {
        let j = i;
        while (j < parsed.text.length && parsed.text[j] === '\n') j++;
        if (j - i >= 2) {
          paragraphs.push(current);
          current = [];
          i = j - 1;
          continue;
        }
        current.push({ ch: ' ', bold: parsed.mask[i] });
        continue;
      }
      current.push({ ch, bold: parsed.mask[i] });
    }
    paragraphs.push(current);
    return paragraphs.filter(p => p.some(x => !/\s/.test(x.ch)));
  }

  function paragraphWords(chars) {
    const words = [];
    let current = '';
    let bold = false;
    let pendingSpace = false, spaceBefore = false;
    const flush = () => {
      if (!current) return;
      words.push({ text: current, bold, spaceBefore });
      current = '';
    };
    chars.forEach(item => {
      if (/\s/.test(item.ch)) {
        flush();
        pendingSpace = true;
        return;
      }
      if (current && item.bold !== bold) flush();
      if (!current) { bold = Boolean(item.bold);spaceBefore=pendingSpace;pendingSpace=false; }
      current += item.ch;
    });
    flush();
    return words;
  }

  function fontWidth(fonts, word, size) {
    const font = word.bold ? fonts.bold : fonts.regular;
    return font.widthOfTextAtSize(word.text, size);
  }

  function layoutBodyLines(paragraphs, fonts, size, maxWidth) {
    const spaceWidth = fonts.regular.widthOfTextAtSize(' ', size);
    return paragraphs.map(chars => {
      const words = paragraphWords(chars);
      // Cambiar de estilo dentro de una palabra no crea un espacio ni un
      // punto de salto: *nombre*, conserva la coma junto al nombre.
      const groups=[];
      words.forEach(word=>{
        if(!groups.length||word.spaceBefore)groups.push([]);
        groups[groups.length-1].push(word);
      });
      const lines = [];
      let line = [];
      let width = 0;
      groups.forEach(group => {
        const w = group.reduce((total,word)=>total+fontWidth(fonts,word,size),0);
        const candidate = line.length ? width + spaceWidth + w : w;
        if (line.length && candidate > maxWidth) {
          lines.push(line);
          line = group.slice();
          width = w;
        } else {
          line.push(...group);
          width = candidate;
        }
      });
      if (line.length) lines.push(line);
      return lines;
    });
  }

  function measureBodyHeight(layout, size) {
    const lineHeight = size * CERT_PDF_LAYOUT.bodyLineHeightRatio;
    let lines = 0;
    layout.forEach(p => { lines += p.length; });
    const gaps = Math.max(0, layout.length - 1) * CERT_PDF_LAYOUT.bodyParagraphGap;
    return lines * lineHeight + gaps;
  }

  function drawJustifiedLine(page, words, fonts, size, x, y, maxWidth, justify) {
    if (!words.length) return;
    const widths = words.map(w => fontWidth(fonts, w, size));
    const wordsWidth = widths.reduce((a, b) => a + b, 0);
    const normalSpace = fonts.regular.widthOfTextAtSize(' ', size);
    const gaps = words.filter((word,index)=>index>0&&word.spaceBefore).length;
    let gapWidth = normalSpace;
    if (justify && gaps > 0) {
      gapWidth = Math.max(normalSpace, (maxWidth - wordsWidth) / gaps);
    }

    let cursor = x;
    words.forEach((word, index) => {
      page.drawText(word.text, {
        x: cursor,
        y,
        size,
        font: word.bold ? fonts.bold : fonts.regular,
        color: PDFLib.rgb(0, 0, 0),
      });
      cursor += widths[index] + (index < words.length - 1 && words[index+1].spaceBefore ? gapWidth : 0);
    });
  }

  async function loadCertificateFonts(pdfDoc) {
    await ensureFontkitOptional_();
    if (!window.fontkit) throw new Error('No se pudo cargar el motor de tipografías originales. No se sustituirá Calibri.');
    pdfDoc.registerFontkit(window.fontkit);
    const resourceFonts = pdfDoc.getPages()[0].node.Resources().lookup(PDFLib.PDFName.of('Font'), PDFLib.PDFDict);
    const embedOriginal = async (resource, name) => {
      let font = resourceFonts.lookup(PDFLib.PDFName.of(resource), PDFLib.PDFDict);
      const descendants = font.lookupMaybe(PDFLib.PDFName.of('DescendantFonts'), PDFLib.PDFArray);
      if (descendants) font = descendants.lookup(0,PDFLib.PDFDict);
      const descriptor = font.lookup(PDFLib.PDFName.of('FontDescriptor'),PDFLib.PDFDict);
      const stream = descriptor.lookup(PDFLib.PDFName.of('FontFile2'),PDFLib.PDFRawStream);
      const bytes = PDFLib.decodePDFRawStream(stream).decode();
      return pdfDoc.embedFont(bytes,{subset:true,customName:name});
    };
    return {
      regular: await embedOriginal('USACHCalibriRegular','Calibri'),
      bold: await embedOriginal('USACHCalibriBold','Calibri-Bold'),
      family:'Calibri',
    };
  }

  function dibujarDestinatarioCarta(page, fonts, certificado) {
    if (certificado.tipo !== 'Carta de apoyo') return;
    const institucion = textoOriginal_(certificado.institucionDestino);
    const autoridad = textoOriginal_(certificado.autoridad);
    if (!institucion&&!autoridad) return;
    const size = CERT_PDF_LAYOUT.bodyFontSize, lines = [];
    for(const campo of [...new Set([autoridad,institucion].filter(Boolean))]){
      let current='';
      for(const word of campo.split(/\s+/)){
        if(fonts.regular.widthOfTextAtSize(word,size)>CERT_PDF_LAYOUT.bodyWidth)
          throw new Error('Un dato del destinatario es demasiado largo para el encabezado de la carta.');
        const next=current?current+' '+word:word;
        if(current&&fonts.regular.widthOfTextAtSize(next,size)>CERT_PDF_LAYOUT.bodyWidth){lines.push(current);current=word;}
        else current=next;
      }
      if(current)lines.push(current);
    }
    if(lines.length>2)throw new Error('El destinatario supera las dos líneas disponibles del encabezado. Revisa el nombre, cargo e institución.');
    [autoridad?'A la atención de':'Señores',...lines,'Presente'].forEach((line,index)=>page.drawText(line,{
      x:CERT_PDF_LAYOUT.bodyX,y:522-index*13.5,size,font:fonts.regular,color:PDFLib.rgb(0,0,0),
    }));
  }

  async function generateCertificatePdfBase64(payload, templateBase64) {
    await ensurePdfLib_();
    if (!window.PDFLib || !window.PDFLib.PDFDocument) {
      throw new Error('No se pudo cargar el motor PDF. Revisa la conexión e inténtalo nuevamente.');
    }
    const pdfDoc = await window.PDFLib.PDFDocument.load(base64ToBytes(templateBase64));
    const page = pdfDoc.getPages()[0];
    if (!page) throw new Error('La plantilla PDF no contiene ninguna página.');
    const fonts = await loadCertificateFonts(pdfDoc);

    const dateText = formatIssueDateForPdf(payload.certificado.fechaEmision);
    const dateWidth = fonts.regular.widthOfTextAtSize(dateText, CERT_PDF_LAYOUT.dateFontSize);
    page.drawText(dateText, {
      x: CERT_PDF_LAYOUT.dateRightX - dateWidth,
      y: CERT_PDF_LAYOUT.dateBaselineY,
      size: CERT_PDF_LAYOUT.dateFontSize,
      font: fonts.regular,
      color: PDFLib.rgb(0, 0, 0),
    });

    const title = String(payload.certificado.titulo || '').trim();
    const titleWidth = fonts.bold.widthOfTextAtSize(title, CERT_PDF_LAYOUT.titleFontSize);
    page.drawText(title, {
      x: CERT_PDF_LAYOUT.titleCenterX - titleWidth / 2,
      y: CERT_PDF_LAYOUT.titleBaselineY,
      size: CERT_PDF_LAYOUT.titleFontSize,
      font: fonts.bold,
      color: PDFLib.rgb(0, 0, 0),
    });

    dibujarDestinatarioCarta(page,fonts,payload.certificado);
    const paragraphs = splitStyledParagraphs(payload.certificado.textoFinal, payload);
    let fontSize = CERT_PDF_LAYOUT.bodyFontSize;
    let bodyLayout = layoutBodyLines(paragraphs, fonts, fontSize, CERT_PDF_LAYOUT.bodyWidth);
    // Usar el mismo límite que la comprobación final: antes se elegía una
    // fuente que cabía aquí, pero después se rechazaba por exceder ese límite.
    const maxBodyHeight = CERT_PDF_LAYOUT.bodyFirstBaselineY - CERT_PDF_LAYOUT.bodyMinY + 2;
    while (fontSize > CERT_PDF_LAYOUT.bodyMinFontSize && measureBodyHeight(bodyLayout, fontSize) > maxBodyHeight) {
      fontSize = Math.max(CERT_PDF_LAYOUT.bodyMinFontSize, fontSize - 0.25);
      bodyLayout = layoutBodyLines(paragraphs, fonts, fontSize, CERT_PDF_LAYOUT.bodyWidth);
    }

    // El formato original de una página permanece idéntico cuando el texto cabe.
    // Solo si excede el espacio reservado se continúa en páginas institucionales
    // adicionales, sin recortar texto ni reducirlo por debajo del tamaño mínimo.
    const needsContinuation = measureBodyHeight(bodyLayout, fontSize) > maxBodyHeight;
    if (!needsContinuation) {
      const lineHeight = fontSize * CERT_PDF_LAYOUT.bodyLineHeightRatio;
      let y = CERT_PDF_LAYOUT.bodyFirstBaselineY;
      bodyLayout.forEach((paragraphLines, pIndex) => {
        paragraphLines.forEach((line, lineIndex) => {
          const isLast = lineIndex === paragraphLines.length - 1;
          drawJustifiedLine(page,line,fonts,fontSize,CERT_PDF_LAYOUT.bodyX,y,CERT_PDF_LAYOUT.bodyWidth,!isLast);
          y -= lineHeight;
        });
        if (pIndex < bodyLayout.length - 1) y -= CERT_PDF_LAYOUT.bodyParagraphGap;
      });
    } else {
      // En varios folios se prioriza la legibilidad: se restablece la letra
      // institucional de tamaño normal en vez de achicarla indefinidamente.
      fontSize = CERT_PDF_LAYOUT.bodyFontSize;
      bodyLayout = layoutBodyLines(paragraphs, fonts, fontSize, CERT_PDF_LAYOUT.bodyWidth);
      const lineHeight = fontSize * CERT_PDF_LAYOUT.bodyLineHeightRatio;
      const maxPages = 8; // Evita cargas enormes en el navegador/Apps Script.
      const templateCopySource = await window.PDFLib.PDFDocument.load(base64ToBytes(templateBase64));
      let activePage = page;
      let y = CERT_PDF_LAYOUT.bodyFirstBaselineY;
      let pageCount = 1;

      const nextPage = async () => {
        if (pageCount >= maxPages) {
          throw new Error('El certificado supera las ocho páginas disponibles. Revisa el contenido antes de continuar.');
        }
        // Copiar el PDF base conserva tipografías, logotipos y diseño.
        const copies = await pdfDoc.copyPages(templateCopySource, [0]);
        activePage = pdfDoc.addPage(copies[0]);
        ++pageCount;
        // Fecha y título iguales en las páginas de continuación.
        activePage.drawText(dateText, {
          x: CERT_PDF_LAYOUT.dateRightX - dateWidth,
          y: CERT_PDF_LAYOUT.dateBaselineY,
          size: CERT_PDF_LAYOUT.dateFontSize,
          font: fonts.regular,
          color: PDFLib.rgb(0,0,0),
        });
        activePage.drawText(title, {
          x: CERT_PDF_LAYOUT.titleCenterX - titleWidth / 2,
          y: CERT_PDF_LAYOUT.titleBaselineY,
          size: CERT_PDF_LAYOUT.titleFontSize,
          font: fonts.bold,
          color: PDFLib.rgb(0,0,0),
        });
        y = CERT_PDF_LAYOUT.bodyFirstBaselineY;
      };

      for (let pIndex = 0; pIndex < bodyLayout.length; pIndex++) {
        const paragraphLines = bodyLayout[pIndex];
        if (pIndex > 0) {
          // Dejar separación entre párrafos, pero nunca al principio de un folio.
          if (y - CERT_PDF_LAYOUT.bodyParagraphGap < CERT_PDF_LAYOUT.bodyMinY) {
            await nextPage();
          } else {
            y -= CERT_PDF_LAYOUT.bodyParagraphGap;
          }
        }
        for (let lineIndex = 0; lineIndex < paragraphLines.length; lineIndex++) {
          if (y < CERT_PDF_LAYOUT.bodyMinY) await nextPage();
          drawJustifiedLine(activePage,paragraphLines[lineIndex],fonts,fontSize,
            CERT_PDF_LAYOUT.bodyX,y,CERT_PDF_LAYOUT.bodyWidth,
            lineIndex !== paragraphLines.length - 1);
          y -= lineHeight;
        }
      }
    }

    const bytes = await pdfDoc.save({ useObjectStreams: false, addDefaultPage: false });
    return bytesToBase64(bytes);
  }

  async function ensurePdfJs_() {
    if (!pdfJsLoaderPromise) {
      const bases = [
        makeHttpsUrl_('cdn.jsdelivr.net','/npm/pdfjs-dist@6.5.438/'),
        makeHttpsUrl_('unpkg.com','/pdfjs-dist@6.5.438/')
      ];
      pdfJsLoaderPromise = (async()=>{
        for(const base of bases){
          try {
            const lib=await import(base+'legacy/build/pdf.min.mjs');
            if(lib.version!=='6.5.438')continue;
            lib.GlobalWorkerOptions.workerSrc=base+'legacy/build/pdf.worker.min.mjs';
            return {lib,base};
          }catch(_){}
        }
        throw new Error('No se pudo cargar el visor de PDF. Comprueba la conexión y vuelve a intentar.');
      })().catch(error=>{pdfJsLoaderPromise=null;throw error;});
    }
    return pdfJsLoaderPromise;
  }

  async function renderPdfPreview(base64) {
    const container = document.getElementById('pdf-preview-pages');
    container.innerHTML = '<div class="pdf-preview-loading">Preparando vista previa…</div>';

    if (!base64) throw new Error('El PDF se generó sin contenido para la vista previa.');
    const {lib,base}=await ensurePdfJs_();
    const loadingTask = lib.getDocument({
      data:base64ToBytes(base64),cMapUrl:base+'cmaps/',cMapPacked:true,
      standardFontDataUrl:base+'standard_fonts/',wasmUrl:base+'wasm/',iccUrl:base+'iccs/'
    });
    try {
      const pdf = await loadingTask.promise;
      container.innerHTML = '';

      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        const page = await pdf.getPage(pageNumber);
        const baseViewport = page.getViewport({ scale: 1 });
        const availableWidth = Math.max(320, Math.min(860, container.clientWidth - 32));
        const cssScale = Math.min(1.45, availableWidth / baseViewport.width);
        const cssViewport = page.getViewport({ scale: cssScale });
        const outputScale = Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2.25);
        const renderViewport = page.getViewport({ scale: cssScale * outputScale });

        const pageShell = document.createElement('div');
        pageShell.className = 'pdf-preview-page';
        const canvas = document.createElement('canvas');
        canvas.setAttribute('aria-label', `Página ${pageNumber} de ${pdf.numPages}`);
        canvas.width = Math.ceil(renderViewport.width);
        canvas.height = Math.ceil(renderViewport.height);
        canvas.style.width = `${Math.ceil(cssViewport.width)}px`;
        canvas.style.height = `${Math.ceil(cssViewport.height)}px`;

        const ctx = canvas.getContext('2d', { alpha: false });
        await page.render({ canvas, canvasContext: ctx, viewport: renderViewport }).promise;
        pageShell.appendChild(canvas);
        container.appendChild(pageShell);
      }
    } finally {
      await loadingTask.destroy().catch(()=>{});
    }
  }

  function requiereRevisionCriticaRedaccion_() {
    mostrarSugerenciasRedaccion_();
    return state.redaccionSugerencias.some(p=>
      ['Ciudad contradictoria','Deporte por confirmar','Actividad contradictoria'].includes(p.rotulo));
  }
  async function previewCertificatePdf() {
    if(state.prepareOrigin==='colectivo')return CampanasMasivasUI.muestra();
    if(certificatePreviewBusy||certificateSaveBusy)return;
    if(requiereRevisionCriticaRedaccion_()) {
      toast('Hay información contradictoria. Revísala antes de generar el PDF.',true);return;
    }
    // Completar la actualización automática pendiente sin tocar texto manual.
    clearTimeout(state.prepareTimer);state.prepareTimer=null;
    if(!state.prepareTextTouched)regenerateCertificateText(false);
    const error = validateCertificateForm();
    if (error) {toast(error, true);return;}
    invalidatePdfPreview();
    const payload=certificatePdfPayload(),signature=JSON.stringify(payload),operationId=state.prepareOperationId;
    const avisoContextual=avisoContextoEmision_(payload.certificado);
    if(avisoContextual){toast(avisoContextual,true);return;}
    const vigente=()=>operationId===state.prepareOperationId&&signature===JSON.stringify(certificatePdfPayload());
    certificatePreviewBusy=true;
    const loadingToken=setLoading(true, 'Generando vista previa PDF...');
    try {
      const prepared = await server('prepararVistaPreviaPdfCertificado', payload, Boolean(state.pdfTemplateBase64));
      if (!state.pdfTemplateBase64) state.pdfTemplateBase64 = prepared.templateBase64 || '';
      if (!state.pdfTemplateBase64) throw new Error('No se pudo cargar la plantilla institucional del certificado.');
      const generatedBase64 = await generateCertificatePdfBase64(payload, state.pdfTemplateBase64);
      if(!vigente())throw new Error('Los datos cambiaron. Genera una nueva vista previa antes de guardar.');
      document.getElementById('pdf-preview-filename').textContent = prepared.filename || 'Vista previa PDF';
      showContentPreview();
      await renderPdfPreview(generatedBase64);
      if(!vigente())throw new Error('Los datos cambiaron. Genera una nueva vista previa antes de guardar.');
      state.pdfPreviewBase64=generatedBase64;state.pdfPreviewSignature=signature;
      state.pdfPreviewValid = true;
      document.getElementById('cert-preview-state').textContent = 'Vista previa PDF generada.';
      document.getElementById('cert-save').disabled = false;
      document.getElementById('cert-save-send').disabled = false;
    } catch (err) {
      if(operationId===state.prepareOperationId){closeContentPreview();invalidatePdfPreview();toast(err.message, true);}
    } finally {
      certificatePreviewBusy=false;
      setLoading(false,loadingToken);
    }
  }

  async function saveCertificatePdf() {
    if(state.prepareOrigin==='colectivo')return;
    if(certificateSaveBusy||certificatePreviewBusy)return;
    if(requiereRevisionCriticaRedaccion_()) {
      toast('Revisa los datos contradictorios antes de guardar el certificado.',true);return;
    }
    const error = validateCertificateForm();
    if (error) {toast(error, true);return;}
    const payload=certificatePdfPayload();
    if (!state.pdfPreviewValid || !state.pdfPreviewBase64 || state.pdfPreviewSignature!==JSON.stringify(payload)) {
      invalidatePdfPreview();
      toast('Genera una vista previa antes de guardar para comprobar el certificado.', true);
      return;
    }
    const operationId=state.prepareOperationId;
    certificateSaveBusy=true;
    document.getElementById('cert-save').disabled=true;document.getElementById('cert-save-send').disabled=true;
    const loadingToken=setLoading(true, 'Guardando certificado PDF...');
    try {
      const info = {payload, pdfBase64: state.pdfPreviewBase64,operationId};
      const rev=state.prepareData&&state.prepareData.rehacerId;
      const previo=state.prepareTicket?.cliente===operationId ? state.prepareTicket.servidor : '';
      recordarTicket(previo||operationId);
      const ticket = previo
        ? await server('consultarOperacionInstitucional',previo)
        : rev ? await server('guardarNuevaVersionCertificado', Object.assign({},info,{
            certificadoId:state.prepareData.rehacerId,versionActual:state.prepareData.versionActual
          }))
        : await server('guardarCertificadoPdf',info);
      reemplazarTicket(operationId,ticket.operationId);
      state.prepareTicket={cliente:operationId,servidor:ticket.operationId};
      const result=await esperarOperacionInstitucional(ticket);
      if(result.pendiente){
        document.getElementById('cert-preview-state').textContent='Guardado solicitado a Deportes. Sigue pendiente; no se duplicará al reintentar consultar.';
        document.getElementById('cert-save').disabled=false;
        document.getElementById('cert-save-send').disabled=false;
        toast('El PDF sigue en proceso institucional. Vuelve a consultar desde este formulario o revisa Historial más tarde.');
        return result;
      }
      state.solicitudes = result.solicitudes || state.solicitudes;
      state.resumen = result.resumen || state.resumen;
      // La cola institucional confirma PDF pero no incluye siempre la bandeja.
      actualizarSolicitudesConfirmadas(payload.meta && payload.meta.solicitudId);
      renderSolicitudes();
      if (state.historialLoaded) await loadHistorial();
      invalidatePdfPreview();
      closeContentPreview();closePrepareCertificate();
      toast(`Certificado guardado: ${result.filename || 'PDF generado'}`);
      return result;
    } catch (err) {
      if(operationId===state.prepareOperationId&&state.pdfPreviewValid&&state.pdfPreviewSignature===JSON.stringify(certificatePdfPayload())){
        document.getElementById('cert-save').disabled=false;document.getElementById('cert-save-send').disabled=false;
      }
      toast(err.message, true);
    } finally {
      certificateSaveBusy=false;setLoading(false,loadingToken);
    }
  }

  let previewOrigin = null;
  function showContentPreview() {
    const viewer=document.getElementById('content-preview-backdrop');
    if(!viewer.classList.contains('hidden'))return;
    const parents=[...document.querySelectorAll('.modal-backdrop:not(.hidden)')].filter(el=>el!==viewer);
    previewOrigin={focus:loadingOperations.size?loadingFocus:document.activeElement,parents:parents.map(el=>({el,inert:originalInert(el),aria:el.getAttribute('aria-hidden')}))};
    const level=parents.reduce((z,el)=>Math.max(z,Number(getComputedStyle(el).zIndex)||0),920);
    viewer.style.zIndex=String(level+10);
    parents.forEach(el=>{el.inert=true;el.setAttribute('aria-hidden','true');});
    viewer.classList.remove('hidden');
    document.getElementById('pdf-preview-close').focus();
    if(loadingOperations.size)renderLoading();
    viewer.onkeydown=event=>{
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeContentPreview();}
      if(event.key==='Tab'){
        const controls=[...viewer.querySelectorAll('button:not(:disabled),[tabindex="0"]')].filter(el=>el.getClientRects().length);
        const first=controls[0],last=controls[controls.length-1];
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
      }
    };
  }

  function closeContentPreview() {
    const viewer=document.getElementById('content-preview-backdrop');
    viewer.classList.add('hidden');viewer.style.zIndex='';viewer.onkeydown=null;
    if(previewOrigin){
      const {focus,parents}=previewOrigin;previewOrigin=null;
      parents.forEach(({el,inert,aria})=>{el.inert=loadingRoots.has(el)?true:inert;if(aria===null)el.removeAttribute('aria-hidden');else el.setAttribute('aria-hidden',aria);});
      if(focus&&focus.isConnected&&!focus.closest('[inert],.hidden'))focus.focus();
    }
    const container = document.getElementById('pdf-preview-pages');
    if (container) container.innerHTML = '';
  }

  function closeContentPreviewFromBackdrop(event) {
    // Intencionalmente no cierra la vista previa por clic fuera.
  }

  function nextPhaseNotice() {
    toast('Este flujo se conectará en la siguiente fase: generación de certificados y PDF.');
  }

  let deportistasSearchTimer=null;
  function bindEvents() {
    document.getElementById('loading').addEventListener('keydown',event=>{if(['Tab','Escape'].includes(event.key)){event.preventDefault();event.stopPropagation();}});
    document.getElementById('search-solicitudes').addEventListener('input', e => {
      state.solicitudFilter = e.target.value || '';
      renderSolicitudes();
    });
    document.getElementById('search-historial').addEventListener('input', e => {
      buscarHistorial(e.target.value);
    });
    document.getElementById('search-deportistas').addEventListener('input', e => {
      state.deportistasFilter = e.target.value || '';
      state.deportistasPagina=1;
      clearTimeout(deportistasSearchTimer);
      if(state.deportistasFilter.trim().length>=2&&!state.deportistasLoaded){
        deportistasSearchTimer=setTimeout(()=>loadDeportistas(),320);
      }
      renderDeportistas();
    });
    document.getElementById('cert-tipo').addEventListener('change', onCertificateTypeChanged);
    document.getElementById('cert-tipo-lugar').addEventListener('change', updateCertificateFieldVisibility);
    document.getElementById('cert-texto').addEventListener('input', e => {
      if (!state.prepareUpdatingText) state.prepareTextTouched = true;
      autoResizeTextarea(e.currentTarget);
      updateTemplateWarning();
      invalidatePdfPreview();
    });
    document.getElementById('cert-observaciones').addEventListener('input', e => {
      autoResizeTextarea(e.currentTarget);
      invalidatePdfPreview();
    });
    document.querySelectorAll('#prepare-backdrop input, #prepare-backdrop select, #prepare-backdrop textarea').forEach(el => {
      if (el.id === 'cert-texto' || el.id === 'cert-tipo') return;
      el.addEventListener('input', () => { invalidatePdfPreview(); scheduleCertificateTextUpdate();
        if(state.prepareOrigin==='colectivo')return;
        if(['cert-seleccion','cert-actividad','cert-lugar','cert-tipo-lugar'].includes(el.id))actualizarSugerenciasRedaccionLuego_(); });
      el.addEventListener('change', () => { invalidatePdfPreview(); scheduleCertificateTextUpdate();
        if(state.prepareOrigin==='colectivo')return;
        if(['cert-seleccion','cert-actividad','cert-lugar','cert-tipo-lugar'].includes(el.id))actualizarSugerenciasRedaccionLuego_(); });
    });
    document.addEventListener('click', e => {
      if (!e.target.closest('#action-menu') && !e.target.closest('.btn-more')) closeActionMenu();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        // No cerrar formularios/modales con Escape: evita pérdidas accidentales.
        closeActionMenu();
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    pintarTickets_();
    leerResumenesLocales_();
    instalarEditorReglasRedaccion_();
    try {
      bindEvents();
    } catch (err) {
      setLoading(false);
      toast('Error al iniciar la interfaz: ' + (err && err.message ? err.message : String(err)), true);
      return;
    }

    renderDeportistas(); // Recupera las cifras existentes sin dibujar toda la nómina.
    void window.certificadosPagesListo.then(async()=>{
      try { const preferencia=await serverQuiet('obtenerPreferenciaVisual'); GlassTema.aplicar(preferencia.tema); }
      catch(error){ console.warn('Preferencia visual no disponible.',error.message); }
      await bootstrap();
    });
  });

  return {
    navigate,
    enfocarNominaCrear,
    volverACrear,
    setPeriodoHistorial,loadMoreHistorial,buscarHistorial,updateDeportistasSeleccion,deportistasCambiarPagina,
    switchConfiguracionSection,
    agregarFuncionario,
    quitarFuncionario,
    guardarFuncionarios,
    syncSolicitudes,
    consultarOperacionesRecientes,
    openSolicitud,
    closeModal,
    closeModalFromBackdrop,
    openActionMenu,
    closeActionMenu,
    changeStatus,
    syncNomina,
    selectDeportista,
    saveNominaUrl,
    nextPhaseNotice,
    switchPlantillasSection,
    changePlantillaTipo,
    onPlantillaEdit,
    onPlantillaCorreoEdit,
    insertarVariablePlantilla,
    guardarPlantilla,
    descartarPlantilla,
    guardarPlantillaCorreo,
    restaurarPlantillaCorreo,
    agregarReglaRedaccion, quitarReglaRedaccion, editarReglaRedaccion,
    guardarReglasRedaccion, descartarReglasRedaccion,
    aplicarSugerenciaRedaccion, conservarSugerenciaRedaccion,
    resolvePlantillaPending,
    openPrepareCertificateFromSolicitud,
    openPrepareCertificateFromSelectedDeportista,
    closePrepareCertificate,
    closePrepareFromBackdrop,
    backFromPrepareCertificate,
    regenerateCertificateText,
    previewCertificatePdf,
    saveCertificatePdf,
    closeContentPreview,
    closeContentPreviewFromBackdrop,
    selectHistory,
    openHistoryActions,
    openHistoryVersions,
    closeHistoryVersions,
    openHistoryPdf,
    openSelectedHistoryPdf,
    downloadHistoryPdf,
    downloadSelectedHistoryPdf,
    removeHistoryItem,
    bridge: {state,server,serverQuiet,setLoading,toast,escapeHtml,loadDeportistas,loadHistorial,
      renderHistorial,openPrepareCertificate,closeActionMenu,generateCertificatePdfBase64,
      renderPdfPreview,showContentPreview,closeContentPreview,certificatePdfPayload,certificateFormData,saveCertificatePdf,
      renderCertificateTemplateClient,previewCertificatePdf,esperarOperacionInstitucional,
      actualizarSolicitudesConfirmadas,actualizarSolicitudesAutomaticamente,recordarTicket,olvidarTicket,reemplazarTicket},
  };
})();


// Interacciones adicionales: reutilizan los formularios, visor y estilos ya aprobados.
const MigracionUI = (() => {
  const b = App.bridge;
  let correo = null, loteConfirmado = '', enviando = false;
  let carpetaId=null,enviandoLote=false,generandoLote=false,previewLoteEnCurso=false,ejecucionLote=null;
  let cancelarLoteSolicitado=false,loteTextosIndividuales={};
  let loteApertura=0,tipoLoteRevision=0,carpetaApertura=0,revisionesLote=[],guardandoRevisionLote=false;
  const id = (key) => document.getElementById(key);
  const esc = b.escapeHtml;
  const call = (...args) => b.server(...args);
  let selectorCertificado=null;
  let preparandoManual=false;
  function cerrar(name){
    if((name==='carpeta-migrado-backdrop'&&(enviandoLote||guardandoRevisionLote))||(name==='lotes-migrado-backdrop'&&(generandoLote||previewLoteEnCurso)))return;
    id(name).classList.add('hidden');
    if(name==='lotes-migrado-backdrop')loteApertura++;
    if(name==='carpeta-migrado-backdrop'){carpetaApertura++;carpetaId=null;revisionesLote=[];}
  }
  function aviso(error){b.toast(error.message||String(error),true);}
  async function crearManual(){
    if(preparandoManual)return;
    preparandoManual=true;
    const loadingToken=b.setLoading(true,'Preparando certificado...');
    try {
      const data=await call('obtenerDatosCrearDesdeCero','Otro');
      b.state.prepareOrigin='manual';
      b.openPrepareCertificate({...data,tituloEditor:'Crear certificado desde cero'});
    }
    catch(e){aviso(e);}finally{preparandoManual=false;b.setLoading(false,loadingToken);}
  }
  function elegirCertificado(data,origen){
    selectorCertificado={data,origen};
    id('selector-certificado-titulo').textContent=origen==='manual'?'Crear certificado desde cero':'Crear certificado';
    id('selector-certificado-descripcion').textContent=origen==='manual'?
      'Usa esta opción para estudiantes que no aparecen en la nómina. Todos los datos se ingresarán manualmente.':
      'El certificado se creará directamente desde la ficha del deportista y quedará registrado en Historial.';
    id('selector-certificado-tipo').innerHTML=data.tiposCertificado.map(t=>`<option value="${esc(t)}">${esc(t)}</option>`).join('');
    id('selector-certificado-persona').textContent=[data.estudiante.nombre,data.estudiante.rut].filter(Boolean).join(' · ');
    id('selector-certificado-selecciones').innerHTML=(data.seleccionesDisponibles||[]).map(s=>`<option value="${esc(s)}">`).join('');
    id('selector-certificado-seleccion').value=(data.seleccionesDisponibles||[])[0]||data.estudiante.seleccion||'';
    id('selector-certificado-seleccion-row').classList.toggle('hidden',origen==='manual');
    id('selector-certificado-persona').classList.toggle('hidden',origen==='manual');
    id('selector-certificado-backdrop').classList.remove('hidden');
  }
  async function continuarCertificado(){
    if(!selectorCertificado)return;
    const {data,origen}=selectorCertificado,tipo=id('selector-certificado-tipo').value,seleccion=id('selector-certificado-seleccion').value.trim();
    if(origen==='deportista'&&!seleccion)return b.toast('Selecciona o escribe la selección que debe aparecer en el certificado.',true);
    const loadingToken=b.setLoading(true,'Preparando certificado...');
    try {
      const next=origen==='manual'?await call('obtenerDatosCrearDesdeCero',tipo):await call('obtenerDatosCrearCertificadoDeportista',data.deportistaId,{tipo,seleccion});
      cerrar('selector-certificado-backdrop');selectorCertificado=null;b.state.prepareOrigin=origen;b.openPrepareCertificate(next);
    }catch(error){aviso(error);}finally{b.setLoading(false,loadingToken);}
  }
  async function rehacerCertificado(certId){
    b.closeActionMenu();const loadingToken=b.setLoading(true,'Recuperando certificado...');
    try {
      const data=await call('obtenerDatosRehacerCertificado',certId);
      b.state.prepareOrigin='rehacer';b.openPrepareCertificate(data);
      id('prepare-title').textContent='Rehacer certificado';
      id('cert-preview-state').textContent='Se creará la versión v'+(data.versionActual+1);
    }catch(e){aviso(e);}finally{b.setLoading(false,loadingToken);}
  }
  async function guardarYEnviar(){
    if(!b.state.pdfPreviewValid)return b.toast('Genera la vista previa antes de guardar y enviar.',true);
    if(!id('cert-correo').value.trim())return b.toast('Completa el correo destinatario.',true);
    try {
      const result=await b.saveCertificatePdf();
      if(result&&!result.pendiente&&(result.certificadoId||result.id))await abrirCorreo(result.certificadoId||result.id);
    }catch(e){aviso(e);}
  }
  async function abrirCorreo(certId){
    if(!certId)return;
    b.closeActionMenu();const loadingToken=b.setLoading(true,'Preparando correo...');
    try {
      correo=await call('prepararCorreoCertificadoConSolicitud',Number(certId));
      correo.operationId='mail-'+(window.crypto && window.crypto.randomUUID
        ? window.crypto.randomUUID() : Date.now()+'-'+Math.random().toString(36).slice(2));
      id('mail-remitente').replaceChildren(new Option(correo.remitente || 'Cuenta institucional',correo.remitente || ''));
      id('mail-remitente').disabled=true;
      id('mail-remitente').closest('label').querySelector('span').textContent='Remitente';
      id('mail-migrado-info').textContent=correo.nombre+' · versión '+correo.version;
      id('mail-confirmar').textContent=correo.reenvioSobre?'Reenviar esta versión':'Enviar';
      if(correo.reenvioSobre)id('mail-migrado-info').textContent+=' · Ya enviada';
      if(correo.requiereRevision)id('mail-migrado-info').textContent+=' · Revisa los destinatarios propuestos antes de enviar o guardar el borrador.';
      id('mail-para').value=correo.destinatario||'';id('mail-cc').value=correo.cc||'';
      id('mail-cco').value=correo.cco||'';id('mail-asunto').value=correo.asunto||'';
      id('mail-mensaje').value=correo.mensaje||'';
      actualizarJustificacionesCorreo_(correo.antecedentesSolicitud);
      actualizarAdjuntoCorreo_(correo.archivoNombre);
      id('mail-migrado-backdrop').classList.remove('hidden');
      prepararAlturaMensajeCorreo_();
      requestAnimationFrame(ajustarAlturaMensajeCorreo_);
      if(correo.remitente&&[...id('mail-remitente').options].some(x=>x.value===correo.remitente))id('mail-remitente').value=correo.remitente;
    }catch(e){aviso(e);}finally{b.setLoading(false,loadingToken);}
  }
  function ajustarAlturaMensajeCorreo_() {
    const campo=id('mail-mensaje');
    if(!campo)return;
    campo.style.height='auto';
    campo.style.height=Math.max(180,campo.scrollHeight+3)+'px';
  }
  function prepararAlturaMensajeCorreo_() {
    const campo=id('mail-mensaje');
    if(!campo||campo.dataset.autoAlturaCorreo==='si')return;
    campo.dataset.autoAlturaCorreo='si';
    campo.addEventListener('input',ajustarAlturaMensajeCorreo_);
  }
  function actualizarJustificacionesCorreo_(datos) {
    const asunto=id('mail-asunto');
    if(!asunto)return;
    let seccion=id('mail-justificaciones-detalle');
    if(!seccion){
      seccion=document.createElement('details');
      seccion.id='mail-justificaciones-detalle';
      seccion.className='gc-mail-justificaciones';
      seccion.innerHTML='<summary><span>Justificaciones de la solicitud</span><span class="gc-mail-ver" aria-hidden="true"><span class="gc-mail-ver-cerrado">Ver</span><span class="gc-mail-ver-abierto">Ocultar</span></span></summary><div id="mail-justificaciones-contenido" class="gc-mail-justificaciones-contenido"></div>';
      asunto.closest('label').insertAdjacentElement('afterend',seccion);
    }
    seccion.open=false;
    const cont=id('mail-justificaciones-contenido');
    if(!datos||!datos.disponible){
      cont.innerHTML='<p class="gc-mail-justificaciones-vacio">'+esc(datos&&datos.mensaje||'No hay una solicitud de formulario vinculada.')+'</p>';
      return;
    }
    // Se muestran las respuestas originales. Los correos incluidos en esas
    // respuestas se conservan dentro del campo donde los escribió el alumno.
    // No agregamos una sección de correos ni alteramos los destinatarios.
    const campos=Array.isArray(datos.campos)?datos.campos:[];
    const nombres={informacion_adicional:'Información adicional',institucion_destino:'Institución de destino',
      motivo_justificacion:'Motivo de justificación',actividad:'Actividad / campeonato',
      fecha_inicio_actividad:'Fecha de inicio',fecha_termino_actividad:'Fecha de término',
      lugar_actividad:'Lugar',fechas_justificar:'Fechas a justificar',
      asignaturas_justificar:'Asignaturas a justificar',autoridad_destinataria:'Autoridad destinataria'};
    const rotulo=k=>nombres[k]||String(k||'').replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
    cont.innerHTML=campos.length?'<div class="gc-mail-justificaciones-campos">'+campos.map(item=>
      '<div class="gc-mail-justificacion-campo"><strong>'+esc(rotulo(item.clave))+'</strong><div>'+esc(item.valor)+'</div></div>').join('')+'</div>':
      '<p class="gc-mail-justificaciones-vacio">'+esc(datos.mensaje||'Sin información complementaria.')+'</p>';
  }

  function actualizarAdjuntoCorreo_(filename) {
    const mensaje=id('mail-mensaje');
    if(!mensaje)return;
    let el=id('mail-certificado-adjunto');
    if(!el){
      el=document.createElement('div');
      el.id='mail-certificado-adjunto';el.className='gc-mail-adjunto';
      el.innerHTML='<span class="gc-mail-pdf-icon" aria-hidden="true">PDF</span><strong id="mail-certificado-archivo"></strong>';
      mensaje.closest('label').insertAdjacentElement('afterend',el);
    }
    id('mail-certificado-archivo').textContent=filename||'Certificado deportivo.pdf';
  }

  function enviarSeleccionado(){
    const item=b.state.historial.find(x=>Number(x.id)===Number(b.state.selectedHistoryId));
    if(item&&item.archivo_pdf_disponible)abrirCorreo(item.id);
    else b.toast('Selecciona un certificado con PDF.',true);
  }
  async function guardarBorradorCorreo(){
    if(enviando||!correo)return;
    enviando=true;const loadingToken=b.setLoading(true,'Guardando borrador de correo...');
    try {
      const operationId=correo.operationId;
      const ticket=correo.ticket;
      const solicitudOrigen=correo.solicitudId;
      const antecedentesOriginales=correo.antecedentesSolicitud;
      correo=await call('guardarBorradorCorreoCertificado',{
        certificadoId:correo.id,version:correo.version,revisionCorreo:correo.revisionCorreo,
        remitente:id('mail-remitente').value,destinatario:id('mail-para').value,
        cc:id('mail-cc').value,cco:id('mail-cco').value,asunto:id('mail-asunto').value,mensaje:id('mail-mensaje').value});
      correo.operationId=operationId;
      correo.ticket=ticket;
      correo.solicitudId=solicitudOrigen;
      correo.antecedentesSolicitud=antecedentesOriginales;
      id('mail-para').value=correo.destinatario;id('mail-cc').value=correo.cc;id('mail-cco').value=correo.cco;
      b.toast('Borrador de correo guardado.');
    }catch(e){aviso(e);}finally{enviando=false;b.setLoading(false,loadingToken);}
  }
  async function confirmarEnvio(){
    if(enviando||!correo)return;
    const payload={certificadoId:correo.id,version:correo.version,operationId:correo.operationId,
      revisionCorreo:correo.revisionCorreo,
      remitente:id('mail-remitente').value,destinatario:id('mail-para').value,
      cc:id('mail-cc').value,cco:id('mail-cco').value,
      asunto:id('mail-asunto').value,mensaje:id('mail-mensaje').value};
    if(correo.reenvioSobre)payload.reenvioSobre=correo.reenvioSobre;
    const confirmacion=correo.reenvioSobre
      ?'Esta versión ya fue enviada. ¿Enviar otra copia a '+payload.destinatario+'?'
      :'¿Enviar el certificado adjunto a '+payload.destinatario+'?';
    if(!correo.ticket && !confirm(confirmacion))return;
    enviando=true;const loadingToken=b.setLoading(true,'Enviando correo...');
    try {
      b.recordarTicket(correo.ticket||payload.operationId);
      const ticket=correo.ticket
        ? await call('consultarOperacionInstitucional',correo.ticket)
        : await call('enviarCertificadoCorreo',payload);
      b.reemplazarTicket(payload.operationId,ticket.operationId);
      correo.ticket=ticket.operationId;
      const out=await b.esperarOperacionInstitucional(ticket);
      if(out.pendiente){
        b.toast('El correo quedó en cola institucional. No se ha confirmado su envío; consulta Historial más tarde.');
        return;
      }
      const solicitudConfirmada = correo.solicitudId;
      cerrar('mail-migrado-backdrop');correo=null;
      b.actualizarSolicitudesConfirmadas(solicitudConfirmada);
      await b.loadHistorial();b.toast('Certificado enviado desde la cuenta institucional.');
    }catch(e){aviso(e);}finally{enviando=false;b.setLoading(false,loadingToken);}
  }
  async function comprobarCorreo(){
    const loadingToken=b.setLoading(true,'Comprobando Gmail...');
    try {
      const c=await call('estadoCorreoCertificados');
      id('config-correo-estado').textContent=c.remitente+(c.habilitado?' · Envío institucional habilitado':' · Envío desactivado');
    }catch(e){aviso(e);}finally{b.setLoading(false,loadingToken);}
  }
  async function abrirConflictos(){
    const loadingToken=b.setLoading(true,'Cargando conflictos...');
    try {
      const data=await call('listarConflictosNominaMigrados');
      id('conflictos-migrado-lista').innerHTML=data.length ? data.map(x=>`
        <div class="settings-card"><strong>${esc(x.rut)} · ${esc(x.campo)}</strong>
        <div>Conservado: ${esc(x.valorConservado)}</div><div>Alternativo: ${esc(x.valorAlternativo)}</div>
        <button class="btn btn-secondary" ${b.state.puedeModificarNomina?'':'disabled'} onclick="MigracionUI.confirmarConflicto(${x.id})">Marcar como correcto</button></div>`).join(''):
        '<p>No hay conflictos pendientes.</p>';
      id('conflictos-migrado-backdrop').classList.remove('hidden');
    }catch(e){aviso(e);}finally{b.setLoading(false,loadingToken);}
  }
  async function confirmarConflicto(conflictId){
    if(!b.state.puedeModificarNomina){b.toast('Tu cuenta no tiene permiso para revisar conflictos de la nómina.',true);return;}
    if(!confirm('¿Marcar esta diferencia como revisada?'))return;
    try{await call('confirmarConflictoNominaMigrado',conflictId);await abrirConflictos();}catch(e){aviso(e);}
  }
  async function respaldo(){
    if(!confirm('¿Crear un respaldo de los registros internos en Drive?'))return;
    const loadingToken=b.setLoading(true,'Creando respaldo...');
    try {const out=await call('crearRespaldoManualMigrado');b.toast('Respaldo guardado: '+out.nombre);}
    catch(e){aviso(e);}finally{b.setLoading(false,loadingToken);}
  }
  function agruparCertificados(currentId){
    b.closeActionMenu();const items=b.state.historial.filter(x=>x.archivo_pdf_disponible&&!x.lote_id);
    id('group-name').value='';
    id('group-items').innerHTML=items.map(x=>`
      <label><input type="checkbox" class="migracion-grupo-check" value="${Number(x.id)}" ${Number(x.id)===Number(currentId)?'checked':''}>
      ${esc(x.nombre_usado)} · ${esc(x.rut_usado)}</label>`).join('');
    id('group-migrado-backdrop').classList.remove('hidden');
  }
  async function confirmarGrupo(){
    const ids=[...document.querySelectorAll('.migracion-grupo-check:checked')].map(x=>Number(x.value));
    if(ids.length<2)return b.toast('Selecciona al menos dos certificados.',true);
    const loadingToken=b.setLoading(true,'Agrupando certificados...');
    try{
      await call('agruparCertificadosMigrados',ids,id('group-name').value.trim());
      cerrar('group-migrado-backdrop');await b.loadHistorial();b.toast('Certificados agrupados.');
    }catch(e){aviso(e);}finally{b.setLoading(false,loadingToken);}
  }
  async function cargarLotes(quiet=false){
    try {b.state.lotesMigrados=await (quiet?b.serverQuiet:call)('listarLotesMigrados');}
    catch(e){b.state.lotesMigrados=[];console.warn(e.message);}
    b.renderHistorial();
  }
  async function abrirLotes(){
    if(generandoLote||previewLoteEnCurso)return;
    const apertura=++loteApertura;
    if(!b.state.deportistasLoaded)await b.loadDeportistas();
    if(apertura!==loteApertura)return;
    if(!b.state.deportistas.length)return b.toast('Primero hay que cargar la nómina.',true);
    const selections=new Set();
    b.state.deportistas.forEach(x=>(x.selecciones||[x.seleccion]).filter(Boolean).forEach(t=>selections.add(t)));
    id('lote-seleccion').innerHTML='<option value="">Selecciona una selección</option>'+[...selections].sort().map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
    id('lote-tipo').innerHTML=['Carta de apoyo','Certificado pertenencia a selección',
      'Certificado de justificación deportiva','Certificado de Justificación deportiva por tope de horario','Otro']
      .map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
    ['nombre','actividad','inicio','termino','institucion','organizacion','titulo','lugar','dias-tope','hora-inicio','hora-termino','horario-diferente','asignaturas','autoridad','busqueda'].forEach(x=>id('lote-'+x).value='');
    id('lote-emision').value=new Date().toLocaleDateString('en-GB');id('lote-tipo-lugar').value='Automático';
    id('lotes-migrado-backdrop').querySelectorAll('input,select').forEach(el=>{if(!el.dataset.invalidateBound){el.addEventListener('input',invalidarLote);el.addEventListener('change',invalidarLote);el.dataset.invalidateBound='1';}});
    ejecucionLote=null;loteConfirmado='';cancelarLoteSolicitado=false;loteTextosIndividuales={};
    id('lote-cancelar').disabled=false;id('lote-cancelar').textContent='Cancelar';
    id('lote-texto-comun').value='';id('lote-texto-individual').value='';
    id('lote-estado').textContent='';id('lote-progreso').classList.add('hidden');id('lote-progreso').value=0;
    await cambiarTipoLote();if(apertura!==loteApertura)return;
    actualizarLote();id('lotes-migrado-backdrop').classList.remove('hidden');invalidarLote();
  }
  function invalidarLote(event){
    // Un change tardío al perder foco no invalida una vista previa de los mismos datos.
    if(event&&loteConfirmado===JSON.stringify(datosLote()))return;
    loteConfirmado='';ejecucionLote=null;id('lote-generar').disabled=true;
  }
  function actualizarLote(){
    const selected=id('lote-seleccion').value;
    id('lote-deportistas').innerHTML=b.state.deportistas.filter(x=>(x.selecciones||[x.seleccion]).includes(selected))
     .map(x=>`<label data-search="${esc([x.nombre_completo||x.nombre,x.rut,x.carrera,x.facultad].join(' '))}"><input type="checkbox" class="migracion-lote-check" value="${Number(x.id)}" checked onchange="MigracionUI.cambioLote()">
     ${esc(x.nombre_completo||x.nombre||'')} · ${esc(x.rut)}</label>`).join('');
    id('lote-busqueda').value='';cambioLote();filtrarLote();
  }
  function cambioLote(){invalidarLote();conteoLote();actualizarEditorPersonasLote();}
  function conteoLote(){const n=document.querySelectorAll('.migracion-lote-check:checked').length;id('lote-conteo').textContent=n+' deportistas seleccionados';id('lote-generar').textContent='Generar '+n+' certificados';}
  function marcarLote(value){document.querySelectorAll('.migracion-lote-check').forEach(x=>x.checked=value);cambioLote();}
  function filtrarLote(){
    const norm=v=>String(v||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
    const words=norm(id('lote-busqueda').value).split(/\s+/).filter(Boolean);
    let visibles=0;
    id('lote-deportistas').querySelectorAll('label').forEach(el=>{const text=norm(el.dataset.search);el.hidden=!words.every(w=>text.includes(w));if(!el.hidden)visibles++;});
    id('lote-sin-resultados').classList.toggle('hidden',visibles>0);
    id('lote-sin-resultados').textContent=!id('lote-seleccion').value?'Selecciona una selección deportiva.':
      id('lote-deportistas').querySelector('label')?'No hay coincidencias con la búsqueda.':'Esta selección no tiene deportistas disponibles.';
  }
  function actualizarLugarLote(){id('lote-lugar').disabled=id('lote-tipo-lugar').value==='Ninguno';invalidarLote();}
  async function cambiarTipoLote(){
    const tipo=id('lote-tipo').value,revision=++tipoLoteRevision,apertura=loteApertura;
    invalidarLote();
    try{
      const conf=await call('analizarPlantillaLoteMigrado',tipo);
      if(id('lote-tipo').value!==tipo||revision!==tipoLoteRevision||apertura!==loteApertura)return;
      id('lote-titulo').value=conf.titulo||'';
      id('lote-texto-comun').value=conf.texto||'';
      loteTextosIndividuales={};actualizarEditorPersonasLote();
      ajustarTextareaLote(id('lote-texto-comun'));
      const flags={institucion:conf.institucionDestino,organizacion:conf.organizacionDeportiva,actividad:conf.actividad,'tipo-lugar':conf.lugar,lugar:conf.lugar,inicio:conf.fechas,termino:conf.fechas,'dias-tope':conf.diasTope,'hora-inicio':conf.horarioTope,'hora-termino':conf.horarioTope,'horario-diferente':conf.horarioDiferente,asignaturas:conf.asignaturas,autoridad:conf.autoridad};
      Object.entries(flags).forEach(([key,show])=>id('row-lote-'+key).classList.toggle('hidden',!show));
      actualizarLugarLote();
    }catch(error){if(apertura===loteApertura&&revision===tipoLoteRevision){aviso(error);invalidarLote();}}
  }
  function ajustarTextareaLote(el){if(!el)return;el.style.height='auto';el.style.height=Math.max(el.scrollHeight,112)+'px';}
  function actualizarEditorPersonasLote(){
    const select=id('lote-editar-persona');if(!select)return;
    const previous=select.value;
    const personas=[...document.querySelectorAll('.migracion-lote-check:checked')].map(check=>({
      id:check.value,nombre:(check.closest('label')?.textContent||'').trim()}));
    select.innerHTML=personas.map(p=>`<option value="${esc(p.id)}">${esc(p.nombre)}</option>`).join('');
    if(personas.some(p=>p.id===previous))select.value=previous;
    cambiarPersonaTextoLote();
  }
  function cambiarPersonaTextoLote(){
    const persona=id('lote-editar-persona').value;
    id('lote-texto-individual').value=loteTextosIndividuales[persona]||'';
    ajustarTextareaLote(id('lote-texto-individual'));
  }
  function editarTextoComunLote(){ajustarTextareaLote(id('lote-texto-comun'));invalidarLote();}
  function editarTextoIndividualLote(){
    const persona=id('lote-editar-persona').value;
    if(!persona)return;
    const value=id('lote-texto-individual').value;
    if(value.trim())loteTextosIndividuales[persona]=value;
    else delete loteTextosIndividuales[persona];
    ajustarTextareaLote(id('lote-texto-individual'));invalidarLote();
  }
  function restablecerTextoIndividualLote(){
    id('lote-texto-individual').value='';editarTextoIndividualLote();
  }
  function cancelarOLimpiarLote(){
    if(generandoLote){
      cancelarLoteSolicitado=true;
      id('lote-cancelar').disabled=true;
      id('lote-cancelar').textContent='Cancelación solicitada';
      id('lote-estado').textContent='Se detendrá al terminar el certificado en curso. Los PDF ya guardados se conservarán.';
    }else if(!previewLoteEnCurso){cerrar('lotes-migrado-backdrop');}
  }
  function datosLote(){
    return {ids:[...document.querySelectorAll('.migracion-lote-check:checked')].map(x=>Number(x.value)),
      tipo:id('lote-tipo').value,seleccion:id('lote-seleccion').value,nombre:id('lote-nombre').value.trim(),
      titulo:id('lote-titulo').value.trim(),institucionDestino:id('lote-institucion').value.trim(),
      organizacionDeportiva:id('lote-organizacion').value.trim(),
      actividad:id('lote-actividad').value.trim(),fechaInicio:id('lote-inicio').value.trim(),fechaTermino:id('lote-termino').value.trim(),
      tipoLugar:id('lote-tipo-lugar').value,lugar:id('lote-lugar').value.trim(),fechaEmision:id('lote-emision').value.trim(),
      diasTope:id('lote-dias-tope').value.trim(),horaInicioTope:id('lote-hora-inicio').value.trim(),horaTerminoTope:id('lote-hora-termino').value.trim(),
      horarioDiferente:id('lote-horario-diferente').value.trim(),asignaturas:id('lote-asignaturas').value.trim(),autoridad:id('lote-autoridad').value.trim(),
      textoComun:id('lote-texto-comun').value,
      textoPorDeportista:Object.fromEntries(Object.entries(loteTextosIndividuales)
        .filter(([key,txt])=>String(txt||'').trim()&&[...document.querySelectorAll('.migracion-lote-check:checked')]
          .some(check=>String(check.value)===String(key))).sort(([a],[b])=>Number(a)-Number(b)))};
  }
  async function esperarBloqueLote(tickets) {
    let activos=tickets;
    const fin=Date.now()+210000;
    let intervalo=4000;
    const fallidos=[];
    while(activos.length){
      activos=activos.filter(t=>{
        if(t.estado==='HECHO'){b.olvidarTicket(t.operationId);return false;}
        if(t.estado==='ERROR'||t.estado==='INCIERTO'||t.estado==='NO_DISPONIBLE'){
          fallidos.push(t.operationId+': '+(t.error||t.estado));
          return false;
        }
        return true;
      });
      if(!activos.length||Date.now()>=fin)break;
      await new Promise(resolve=>setTimeout(resolve,intervalo));
      intervalo=Math.min(15000,Math.round(intervalo*1.6));
      activos=await b.serverQuiet('consultarOperacionesInstitucionales',activos.map(t=>t.operationId));
    }
    return {pendientes:activos.length,fallidos};
  }
  async function previewLote(){
    if(previewLoteEnCurso||generandoLote)return;
    const form=datosLote();if(!form.ids.length)return b.toast('Selecciona por lo menos un deportista.',true);
    previewLoteEnCurso=true;id('lote-estado').textContent='Generando muestra del lote...';const loadingToken=b.setLoading(true,'Generando muestra del lote...');
    try{
      const persona=Number(id('lote-editar-persona').value)||form.ids[0];
      const valid=await call('validarLoteGeneracionMigrado',form,persona);
      if(valid.errores.length)throw new Error(valid.errores.map(x=>x.deportistaId+': '+x.error).join('\n'));
      const payload=valid.muestra||valid.primero;
      if(!b.state.pdfTemplateBase64)
        b.state.pdfTemplateBase64=(await call('prepararVistaPreviaPdfCertificado',payload)).templateBase64;
      const pdf=await b.generateCertificatePdfBase64(payload,b.state.pdfTemplateBase64);
      id('pdf-preview-filename').textContent='Vista previa: '+(id('lote-editar-persona').selectedOptions[0]?.textContent||'certificado del lote');
      b.showContentPreview();await b.renderPdfPreview(pdf);
      if(JSON.stringify(datosLote())!==JSON.stringify(form))throw new Error('Los datos cambiaron. Genera una nueva vista previa antes de emitir el lote.');
      loteConfirmado=JSON.stringify(form);id('lote-generar').disabled=false;id('lote-estado').textContent='Vista previa lista. Puedes generar el lote.';
    }catch(e){b.closeContentPreview();id('lote-estado').textContent='No se pudo preparar la vista previa: '+e.message;aviso(e);invalidarLote();}finally{previewLoteEnCurso=false;b.setLoading(false,loadingToken);}
  }
  async function generarLote(){
    if(generandoLote||previewLoteEnCurso)return;
    const form=datosLote();if(!form.ids.length)return b.toast('Selecciona al menos un deportista.',true);
    if(loteConfirmado!==JSON.stringify(form))return b.toast('Revisa la vista previa del lote antes de generar.',true);
    if(!confirm('¿Generar '+form.ids.length+' certificados del lote '+(form.nombre||form.seleccion)+'?'))return;
    generandoLote=true;cancelarLoteSolicitado=false;
    id('lotes-migrado-backdrop').dataset.detailedLoading='true';
    const controls=[...id('lotes-migrado-backdrop').querySelectorAll('input,select,textarea,button')],
      wasDisabled=controls.map(x=>x.disabled);
    controls.forEach(x=>x.disabled=true);
    id('lote-cancelar').disabled=false;id('lote-cancelar').textContent='Cancelar generación';
    const errores=[];let loteId=null,completo=false,procesados=0;
    id('lote-estado').textContent='Preparando generación segura...';
    id('lote-progreso').classList.remove('hidden');id('lote-progreso').max=form.ids.length;id('lote-progreso').value=0;
    if(!ejecucionLote)ejecucionLote='lote-ejecucion-'+(window.crypto&&window.crypto.randomUUID?window.crypto.randomUUID():Date.now()+'-'+Math.random());
    try{
      loteId=(await call('iniciarEjecucionLoteMigrado',form,ejecucionLote)).id;
      let enCurso=0;
      for(let offset=0;offset<form.ids.length;offset+=10){
        if(cancelarLoteSolicitado)break;
        const bloque=await call('prepararBloqueLoteMigrado',loteId,form,form.ids.slice(offset,offset+10));
        const tickets=[];
        for(const item of bloque){
          if(cancelarLoteSolicitado)break;
          id('lote-estado').textContent='Preparando '+(procesados+1)+' de '+form.ids.length+'...';
          try {
            if(item.error)throw new Error(item.error);
            if(item.certificadoId){
              if(!item.vinculado)await call('vincularCertificadoALoteMigrado',loteId,item.certificadoId);
            }else if(item.ticket){
              b.recordarTicket(item.ticket.operationId);
              tickets.push(item.ticket);
            }else{
              const pdf=await b.generateCertificatePdfBase64(item.payload,b.state.pdfTemplateBase64);
              if(cancelarLoteSolicitado)break;
              const operationId='lote-'+loteId+'-deportista-'+item.id;
              b.recordarTicket(operationId);
              const ticket=await call('guardarCertificadoPdf',{payload:item.payload,pdfBase64:pdf,operationId});
              b.reemplazarTicket(operationId,ticket.operationId);
              tickets.push(ticket);
            }
          }catch(error){errores.push(item.id+': '+error.message);}
          procesados++;id('lote-progreso').value=procesados;
        }
        if(tickets.length){
          if(cancelarLoteSolicitado){enCurso=tickets.length;break;}
          id('lote-estado').textContent='Esperando confirmación institucional del bloque…';
          const result=await esperarBloqueLote(tickets);
          errores.push(...result.fallidos);
          enCurso=result.pendientes;
          if(enCurso)break;
        }
      }
      if(enCurso || cancelarLoteSolicitado){
        id('lote-estado').textContent=(cancelarLoteSolicitado?'Cancelación solicitada. ':'')+
          'Las operaciones admitidas continúan. Puedes volver a abrir el mismo plan para recuperar el lote #'+loteId+'.';
        if(errores.length)id('lote-estado').textContent+='\n'+errores.join('\n');
        return;
      }
      const lotes=await call('finalizarLoteMigrado',loteId,errores.length);
      const resultado=lotes.find(x=>Number(x.id)===Number(loteId));
      if(!resultado)throw new Error('No se pudo confirmar el resultado del lote.');
      const generados=Number(resultado.cantidad)||0,omitidos=Math.max(0,form.ids.length-procesados);
      completo=!cancelarLoteSolicitado&&resultado.estado==='COMPLETADO'&&generados===form.ids.length&&!errores.length;
      id('lote-estado').textContent=completo
        ? generados+' certificados generados correctamente.'
        : (cancelarLoteSolicitado?'Cancelación solicitada. ':'')+generados+' generados, '+omitidos+' sin iniciar y '+errores.length+' fallidos. '+
          'Puedes reintentar los faltantes sin duplicar los certificados guardados.\n'+errores.join('\n');
      await b.loadHistorial();await cargarLotes();
      if(!completo&&!cancelarLoteSolicitado)b.toast('Lote parcial. Revisa el estado antes de reintentar.',true);
    }catch(error){id('lote-estado').textContent='Resultado sin confirmar: '+error.message+'\n'+errores.join('\n');aviso(error);}
    finally{
      generandoLote=false;delete id('lotes-migrado-backdrop').dataset.detailedLoading;
      controls.forEach((x,i)=>x.disabled=wasDisabled[i]);
      id('lote-cancelar').disabled=false;id('lote-cancelar').textContent='Cancelar';
      cancelarLoteSolicitado=false;
      if(completo){
        invalidarLote();cerrar('lotes-migrado-backdrop');
        b.toast(form.ids.length+' certificados institucionales generados correctamente');
        await abrirCarpeta(loteId);
      }
    }
  }

  function pintarCarpeta(out){
    id('carpeta-migrado-titulo').textContent=out.lote.nombre;
    id('carpeta-migrado-body').innerHTML=out.items.map(x=>`<tr><td>${esc(x.nombre)}</td><td>${esc(x.fecha)}</td>
      <td>${esc(x.rut)}</td><td>${esc(x.estado)}</td><td><button class="btn btn-secondary"
      onclick="App.openHistoryPdf(${Number(x.id)})" ${x.pdf?'':'disabled'}>Abrir PDF</button></td></tr>`).join('');
    const pendientes=out.items.filter(x=>String(x.estado||'').toUpperCase()!=='ENVIADO').length;
    id('carpeta-enviar').textContent=pendientes?'Enviar '+pendientes+' pendientes':'Todos enviados';
    id('carpeta-enviar').disabled=!pendientes||enviandoLote||guardandoRevisionLote;
  }
  async function abrirCarpeta(loteId){
    if(enviandoLote||guardandoRevisionLote)return;
    const apertura=++carpetaApertura;carpetaId=null;revisionesLote=[];
    id('carpeta-envio-progreso').classList.add('hidden');id('carpeta-envio-progreso').value=0;
    id('carpeta-envio-estado').textContent='';id('carpeta-revision').classList.add('hidden');
    id('carpeta-migrado-body').innerHTML='';id('carpeta-enviar').disabled=true;
    const loadingToken=b.setLoading(true,'Cargando carpeta...');
    try{
      const out=await call('obtenerCertificadosLoteMigrado',loteId);
      if(apertura!==carpetaApertura)return;
      carpetaId=Number(loteId);pintarCarpeta(out);id('carpeta-migrado-backdrop').classList.remove('hidden');
    }catch(e){if(apertura===carpetaApertura)aviso(e);}finally{b.setLoading(false,loadingToken);}
  }
  function mostrarRevisionLote(){
    const item=revisionesLote.find(x=>String(x.id)===id('carpeta-revision-persona').value)||revisionesLote[0];
    if(!item)return;
    id('carpeta-revision-persona').value=String(item.id);
    for(const [campo,key]of [['para','destinatario'],['cc','cc'],['cco','cco'],['asunto','asunto'],['mensaje','mensaje']])id('carpeta-revision-'+campo).value=item[key]||'';
    id('carpeta-revision-remitente').replaceChildren(new Option(item.remitente || 'Cuenta institucional',item.remitente || ''));
    id('carpeta-revision-remitente').disabled=true;
    if(item.remitente&&[...id('carpeta-revision-remitente').options].some(x=>x.value===item.remitente))id('carpeta-revision-remitente').value=item.remitente;
  }
  async function guardarRevisionLote(){
    if(guardandoRevisionLote||enviandoLote||!carpetaId)return;
    const item=revisionesLote.find(x=>String(x.id)===id('carpeta-revision-persona').value);if(!item)return;
    guardandoRevisionLote=true;id('carpeta-revision-guardar').disabled=true;id('carpeta-enviar').disabled=true;
    try{
      await call('guardarBorradorCorreoCertificado',{loteId:carpetaId,certificadoId:item.id,version:item.version,revisionCorreo:item.revisionCorreo,
        remitente:id('carpeta-revision-remitente').value,destinatario:id('carpeta-revision-para').value,
        cc:id('carpeta-revision-cc').value,cco:id('carpeta-revision-cco').value,
        asunto:id('carpeta-revision-asunto').value,mensaje:id('carpeta-revision-mensaje').value});
      revisionesLote=revisionesLote.filter(x=>x.id!==item.id);
      id('carpeta-revision-persona').innerHTML=revisionesLote.map(x=>`<option value="${x.id}">${esc(x.nombre)}</option>`).join('');
      if(revisionesLote.length)mostrarRevisionLote();
      else{id('carpeta-revision').classList.add('hidden');id('carpeta-envio-estado').textContent='Revisiones guardadas. Pulsa Enviar pendientes para confirmar el envío del lote.';}
    }catch(error){id('carpeta-envio-estado').textContent=error.message;aviso(error);}
    finally{guardandoRevisionLote=false;id('carpeta-revision-guardar').disabled=false;id('carpeta-enviar').disabled=false;}
  }
  async function enviarLote(){
    if(enviandoLote||guardandoRevisionLote||!carpetaId)return;
    const loteId=carpetaId,apertura=carpetaApertura;
    id('carpeta-migrado-backdrop').dataset.detailedLoading='true';
    enviandoLote=true;id('carpeta-enviar').disabled=true;id('carpeta-cerrar').disabled=true;id('carpeta-close').disabled=true;
    let enviados=0,errores=[],procesados=0,total=0,completo=false,historialActualizado=false;
    id('carpeta-envio-estado').textContent='Comprobando pendientes...';
    id('carpeta-envio-estado').scrollIntoView({block:'nearest'});
    id('carpeta-envio-progreso').classList.add('hidden');id('carpeta-envio-progreso').value=0;
    try {
      const revision=await call('prepararRevisionCorreoLoteMigrado',loteId);
      if(revision.revisiones.length){
        revisionesLote=revision.revisiones;
        id('carpeta-revision-persona').innerHTML=revisionesLote.map(x=>`<option value="${x.id}">${esc(x.nombre)}</option>`).join('');
        mostrarRevisionLote();id('carpeta-revision').classList.remove('hidden');
        id('carpeta-envio-estado').textContent='Revisa y guarda '+revisionesLote.length+' borrador(es) del lote. Todavía no se envió ningún correo.';
        id('carpeta-revision').scrollIntoView({block:'nearest'});return;
      }
      id('carpeta-revision').classList.add('hidden');
      const source=await call('prepararEnvioCorreoLoteInstitucional',loteId);total=source.pendientes.length;
      if(!total){id('carpeta-envio-estado').textContent='Todos los certificados ya están enviados.';return;}
      if(!confirm('Se solicitará a Deportes el envío de '+total+' certificados pendientes. Cada deportista recibirá su propio PDF.\n\n¿Quieres continuar?')){
        id('carpeta-envio-estado').textContent='Envío cancelado. No se encolaron correos.';return;
      }
      const progress=id('carpeta-envio-progreso');progress.max=total;progress.value=0;progress.classList.remove('hidden');
      const tickets=[];
      for(const item of source.pendientes){
        id('carpeta-envio-estado').textContent='Registrando solicitud de envío para '+item.nombre+'...';
        try {const ticket=await call('encolarCorreoPendienteLoteInstitucional',loteId,item.id);
          tickets.push({item,ticket});}
        catch(error){errores.push(item.nombre+': '+error.message);procesados++;progress.value=procesados;}
      }
      for(const {item,ticket} of tickets){
        id('carpeta-envio-estado').textContent='Esperando confirmación institucional de '+item.nombre+'...';
        try {const out=await b.esperarOperacionInstitucional(ticket,210000);
          if(out.pendiente)throw new Error('Envío pendiente de confirmación en Deportes.');
          enviados++;}
        catch(error){errores.push(item.nombre+': '+error.message);}
        procesados++;progress.value=procesados;
      }
      const actual=await call('obtenerCertificadosLoteMigrado',loteId);pintarCarpeta(actual);
      completo=procesados===total&&enviados===total&&!errores.length&&actual.items.length>0&&actual.items.every(x=>String(x.estado).toUpperCase()==='ENVIADO');
      id('carpeta-envio-estado').textContent=completo?total+' de '+total+' correos enviados por Deportes':
        enviados+' confirmados; '+errores.length+' pendientes o con error.\n'+errores.join('\n');
      await b.loadHistorial();historialActualizado=true;
      if(completo){
        await new Promise(resolve=>setTimeout(resolve,600));
        if(carpetaId===loteId&&apertura===carpetaApertura){enviandoLote=false;cerrar('carpeta-migrado-backdrop');b.toast(total+' correos enviados desde la cuenta institucional');}
      }
    }catch(error){
      id('carpeta-envio-estado').textContent='Envío detenido: '+enviados+' de '+total+' confirmados. '+error.message+'\n'+errores.join('\n');aviso(error);
    }finally{
      enviandoLote=false;
      if(total&&!historialActualizado)await b.loadHistorial();
      id('carpeta-cerrar').disabled=false;id('carpeta-close').disabled=false;
      if(carpetaId===loteId&&apertura===carpetaApertura){
        try{const actual=await call('obtenerCertificadosLoteMigrado',loteId);
          if(carpetaId===loteId&&apertura===carpetaApertura)pintarCarpeta(actual);}
        catch(error){id('carpeta-envio-estado').textContent+='\nNo se pudo actualizar la carpeta: '+error.message;}
      }
      delete id('carpeta-migrado-backdrop').dataset.detailedLoading;
    }
  }

  function menuCarpeta(event,loteId){
    b.closeActionMenu();const menu=id('action-menu'),rect=event.currentTarget.getBoundingClientRect();
    menu.innerHTML=`<button onclick="MigracionUI.abrirCarpeta(${loteId})">Abrir carpeta</button>
      <button onclick="MigracionUI.renombrarCarpeta(${loteId})">Renombrar carpeta</button>
      <button onclick="MigracionUI.desagruparCarpeta(${loteId})">Desagrupar</button>
      <button onclick="MigracionUI.eliminarCarpeta(${loteId})">Eliminar carpeta</button>`;
    menu.style.left=Math.max(12,Math.min(innerWidth-340,rect.right-320))+'px';
    menu.style.top=Math.min(innerHeight-200,rect.bottom+5)+'px';menu.classList.remove('hidden');
  }
  async function renombrarCarpeta(loteId){
    b.closeActionMenu();const lot=(b.state.lotesMigrados||[]).find(x=>x.id===loteId);
    const name=prompt('Nombre de la carpeta:',lot?lot.nombre:'');if(name===null)return;
    try{await call('renombrarLoteMigrado',loteId,name);await cargarLotes();}
    catch(e){aviso(e);}
  }
  async function desagruparCarpeta(loteId){
    b.closeActionMenu();if(!confirm('¿Desagrupar la carpeta conservando los PDFs?'))return;
    try{await call('desagruparLoteMigrado',loteId);await b.loadHistorial();await cargarLotes();}
    catch(e){aviso(e);}
  }
  async function eliminarCarpeta(loteId){
    b.closeActionMenu();if(!confirm('¿Eliminar esta carpeta y todos sus certificados y versiones del Historial? Los archivos PDF se conservarán. Las solicitudes vinculadas quedarán descartadas.'))return;
    const loadingToken=b.setLoading(true,'Eliminando carpeta...');
    try{await call('eliminarLoteHistorialMigrado',loteId);cerrar('carpeta-migrado-backdrop');await b.loadHistorial();await cargarLotes();}
    catch(error){aviso(error);}finally{b.setLoading(false,loadingToken);}
  }
  let refreshing=false;
  async function refrescarCompartido(){
    if(refreshing||document.visibilityState!=='visible')return;
    if(document.querySelector('.modal-backdrop:not(.hidden)'))return;
    refreshing=true;
    try{
      if(document.getElementById('page-solicitudes')?.classList.contains('active'))
        await b.actualizarSolicitudesAutomaticamente();
      // El historial solo se refresca si está visible y quedó desactualizado.
      // La consulta del historial ya incluye las carpetas: evitar la segunda
      // consulta a listarLotesMigrados y el segundo render innecesario.
      const historialVisible=!!document.getElementById('page-historial')?.classList.contains('active');
      const ultimaCarga=Number(b.state.historialUltimaCarga||0);
      if(historialVisible&&b.state.historialLoaded&&!b.state.historialCargando&&
         Date.now()-ultimaCarga>=60000){
        await b.loadHistorial(true);
      }
    }catch(err){console.warn('Refresco:',err.message);}finally{refreshing=false;}
  }
  document.addEventListener('DOMContentLoaded',()=>{
    setInterval(refrescarCompartido,60000);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refrescarCompartido();});
  });
  return {cerrar,crearManual,elegirCertificado,continuarCertificado,rehacerCertificado,guardarYEnviar,enviarSeleccionado,confirmarEnvio,abrirCorreo,guardarBorradorCorreo,
    comprobarCorreo,abrirConflictos,confirmarConflicto,respaldo,agruparCertificados,confirmarGrupo,
    cargarLotes,abrirLotes,actualizarLote,previewLote,generarLote,abrirCarpeta,
    editarTextoComunLote,editarTextoIndividualLote,cambiarPersonaTextoLote,restablecerTextoIndividualLote,cancelarOLimpiarLote,menuCarpeta,
    renombrarCarpeta,desagruparCarpeta,eliminarCarpeta,refrescarCompartido,enviarLote,cambiarTipoLote,actualizarLugarLote,cambioLote,marcarLote,filtrarLote,mostrarRevisionLote,guardarRevisionLote};
})();


function crearCorteMasivo() {
  let anterior='', consecutivos=0;
  return {
    exito(){anterior='';consecutivos=0;},
    fallo(error){
      const mensaje=String(error?.message||error).trim();
      const clave=mensaje.match(/MASIVA_[A-Z_]+/)?.[0] ||
        mensaje.replace(/^(?:Error|Exception):\s*/i,'').replace(/\b\d+\b/g,'#').toLowerCase();
      consecutivos=clave===anterior?consecutivos+1:1;
      anterior=clave;
      return consecutivos>=3;
    }
  };
}

const CampanasMasivasUI=(()=>{
  const b=App.bridge,id=k=>document.getElementById('masivas-'+k),esc=b.escapeHtml;
  const call=(...args)=>b.serverQuiet(...args);
  const seleccionadas=new Set(),personas=new Set();
  let ocupado=false,catalogo,plan,campana,estado,aprobados=[],panel='form',modo='todos';
  const form=()=>id('form');
  const normalizar=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  const avisar=t=>{id('estado').textContent=t;};
  function botones(){
    const vistos=estado?.resumen;
    for(const k of ['cerrar','nueva','abrir-anterior','retomar','refrescar'])
      id(k).disabled=ocupado;
    id('form').querySelector('button[type="submit"]').disabled=ocupado;
    const confirmar=document.getElementById('cert-confirmar-colectivo');
    confirmar.disabled=ocupado||!plan?.muestra;
    document.getElementById('cert-vista-previa').disabled=ocupado&&b.state.prepareOrigin==='colectivo';
    id('continuar').disabled=ocupado||!vistos?.pdf.SIN_INICIAR;
    id('revisar').disabled=ocupado||!estado?.elegibles.length;
    id('autorizar').disabled=ocupado||!aprobados.length;
  }
  function mostrar(p){
    panel=p;
    id('form').hidden=p!=='form';
    id('previas').hidden=p!=='previas';
    id('seguimiento').hidden=p!=='seguimiento';
    id('nueva').hidden=p==='form';
    id('abrir-anterior').hidden=p!=='form'||!id('lista').options.length;
  }
  async function ejecutar(accion){
    if(ocupado)return;
    ocupado=true;botones();
    try{await accion();}
    catch(e){
      if(b.state.prepareOrigin==='colectivo')editorEstado(e.message);else avisar(e.message);
      b.toast(e.message,true);
    }
    finally{ocupado=false;botones();}
  }
  const editorPlan=()=>document.getElementById('cert-plan-colectivo');
  const editorEstado=t=>{document.getElementById('cert-preview-state').textContent=t;};
  let borrador=null;
  function invalidar(){
    plan=null;
    editorPlan().replaceChildren();
    botones();
  }
  function datos(){
    const {certificado}=b.certificateFormData();
    const opcionales={institucionDestino:'institucion',organizacionDeportiva:'organizacion',
      contextoActividad:'contexto',tipoLugar:'tipo-lugar',lugar:'lugar',diasTope:'dias-tope',
      horaInicioTope:'hora-inicio',horaTerminoTope:'hora-termino',horarioDiferente:'horario-diferente',
      asignaturas:'asignaturas',autoridad:'autoridad'};
    for(const [campo,fila] of Object.entries(opcionales)){
      if(document.getElementById('row-cert-'+fila).classList.contains('hidden'))delete certificado[campo];
    }
    const recorte=modo==='selecciones'&&form().elements.integrantes.value==='elegir';
    return {...certificado,modo,selecciones:[...seleccionadas],recorte,ids:recorte?[...personas]:[],
      textoComun:document.getElementById('cert-texto').value};
  }
  function abrirEditor(event){
    event.preventDefault();
    const recorte=form().elements.integrantes.value==='elegir';
    const cantidad=modo==='todos'?catalogo.personas.length:recorte?personas.size:integrantesElegibles().length;
    if(!cantidad){avisar('Elige al menos un deportista.');return;}
    const plantillas=Object.fromEntries(catalogo.tipos.map(({tipo,titulo,texto})=>[tipo,{titulo,texto}]));
    const tipo='Certificado de justificación deportiva';
    const certificado=borrador?.certificado||{tipo,titulo:plantillas[tipo]?.titulo,
      fechaEmision:new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date()).replaceAll('-','/')};
    id('backdrop').classList.add('hidden');
    b.state.prepareOrigin='colectivo';
    b.openPrepareCertificate({estudiante:{},certificado,plantillas,tiposCertificado:Object.keys(plantillas),
      textoInicial:borrador?.texto??plantillas[tipo]?.texto??'',
      tituloEditor:modo==='todos'?'Preparar para todos los deportistas':'Preparar por selecciones',
      subtituloEditor:cantidad+' deportistas en el alcance. Completa los antecedentes comunes. Los campos entre llaves se completan para cada ficha.'});
    b.state.prepareTextTouched=Boolean(borrador);
  }
  function volverAlAlcance(){
    if(ocupado)return;
    borrador={certificado:b.certificateFormData().certificado,texto:document.getElementById('cert-texto').value};
    invalidar();
    id('backdrop').classList.remove('hidden');
    form().querySelector('button[type="submit"]').focus();
  }
  function integrantesElegibles(){
    return catalogo.personas.filter(d=>d.selecciones.some(s=>seleccionadas.has(s)));
  }
  function pintarOpciones(){
    id('selector').hidden=modo!=='selecciones';
    id('icono').hidden=modo!=='todos';
    id('conteo').hidden=modo!=='selecciones';
    id('alcance').textContent=modo==='todos'
      ? 'Se utilizará toda la nómina activa.'
      : 'Elige una o varias selecciones.';
    const previa=catalogo.revisionNomina;
    id('exclusiones-iniciales').innerHTML=modo==='todos'&&previa
      ? '<div class="campanas-totales"><div><strong>'+previa.aptas+'</strong><span>Incluidos</span></div><div><strong>'+previa.exclusiones.length+'</strong><span>Excluidos</span></div></div>'+
        detallesExclusiones(previa.exclusiones) : '';
    if(modo!=='selecciones')return;
    pintarSelecciones();
    id('grupo').hidden=form().elements.integrantes.value!=='elegir';
    pintarIntegrantes();
  }
  function pintarSelecciones(){
    const filtro=normalizar(id('filtro-seleccion').value);
    const normalizado=s=>normalizar(s).includes(filtro);
    const listado=[...new Set(catalogo.personas.flatMap(d=>d.selecciones))].sort((a,b)=>a.localeCompare(b,'es'));
    id('selecciones').innerHTML=listado.filter(normalizado).map(s=>
      '<label><input type="checkbox" value="'+esc(s)+'" '+(seleccionadas.has(s)?'checked':'')+'> '+esc(s)+'</label>').join('');
  }
  function pintarIntegrantes(){
    const filtro=id('filtro').value.trim().toLocaleLowerCase('es');
    const elegibles=integrantesElegibles(),ids=new Set(elegibles.map(d=>String(d.id)));
    for(const seleccionado of personas)if(!ids.has(seleccionado))personas.delete(seleccionado);
    const listado=elegibles.map(x=>({id:String(x.id),etiqueta:x.nombre+' · '+x.selecciones.join(', ')}));
    id('opciones').innerHTML=listado.filter(x=>x.etiqueta.toLocaleLowerCase('es').includes(filtro)).map(x=>
      '<label><input type="checkbox" value="'+esc(x.id)+'" '+(personas.has(x.id)?'checked':'')+'> '+esc(x.etiqueta)+'</label>').join('');
    const cantidad=form().elements.integrantes.value==='elegir'?personas.size:elegibles.length;
    id('conteo').textContent=seleccionadas.size+' selecciones · '+cantidad+' deportistas';
    id('marcar').disabled=!elegibles.length;
    id('desmarcar').disabled=!personas.size;
  }
  function pintarCampanas(){
    id('lista').innerHTML=catalogo.campanas.filter(c=>c.recuperable&&(modo==='todos'?c.modo==='todos':c.modo!=='todos')).map(c=>'<option value="'+esc(c.id)+'">'+
      esc(c.actividad+' · '+c.fecha+' · '+c.tipo)+'</option>').join('');
  }
  function nueva(){
    form().reset();
    seleccionadas.clear();personas.clear();id('filtro').value='';
    id('filtro-seleccion').value='';borrador=null;
    invalidar();pintarOpciones();mostrar('form');avisar('');
  }
  async function abrir(modalidad='todos'){
    if(ocupado)return;
    if(modo!==modalidad){campana=null;panel='form';}
    modo=modalidad;
    id('titulo').textContent=modo==='selecciones'?'Certificados por selecciones':'Certificados para todos los deportistas';
    id('backdrop').classList.toggle('campanas-todos',modo==='todos');
    id('backdrop').classList.remove('hidden');
    await ejecutar(async()=>{
      avisar('Cargando tipos de certificado y actividades…');
      catalogo=await call('masivaOpciones',modo);
      pintarCampanas();
      if(campana && panel==='seguimiento')await abrirEstado(campana);
      else nueva();
    });
    id('cerrar').focus();
  }
  function cerrar(){if(!ocupado)id('backdrop').classList.add('hidden');}
  function detallesExclusiones(excluidos){
    return excluidos.length?'<details><summary>Ver exclusiones</summary><ul>'+excluidos.map(e=>
      '<li>'+esc(e.nombre)+': '+esc(e.motivo)+'</li>').join('')+'</ul></details>':'';
  }
  async function muestra(){
    await ejecutar(async()=>{
      invalidar();
      const configuracion=datos();
      editorEstado('Validando personas, duplicados y antecedentes…');
      const p=await call('masivaPreparar',configuracion);
      if(p.existente){await abrirEstado(p.campanaId);mostrarSeguimiento();avisar('Esta actividad ya está registrada. Revisa su estado antes de continuar.');return;}
      const candidatos=p.grupos.reduce((n,g)=>n+g.cantidad,0);
      editorPlan().innerHTML='<p><strong>'+candidatos+' para generar</strong> · '+p.excluidos.length+' para revisión</p>'+
        '<ul>'+p.grupos.map(g=>'<li>'+esc(g.seleccion)+' · '+g.cantidad+'</li>').join('')+'</ul>'+
        detallesExclusiones(p.excluidos);
      if(!p.muestra){editorEstado('No hay fichas disponibles para generar en este plan.');return;}
      if(!b.state.pdfTemplateBase64)
        b.state.pdfTemplateBase64=(await call('prepararVistaPreviaPdfCertificado',p.muestra)).templateBase64;
      const pdf=await b.generateCertificatePdfBase64(p.muestra,b.state.pdfTemplateBase64);
      document.getElementById('pdf-preview-filename').textContent='Muestra · '+configuracion.actividad;
      b.showContentPreview();
      try{await b.renderPdfPreview(pdf);}catch(error){b.closeContentPreview();throw error;}
      if(JSON.stringify(datos())!==JSON.stringify(configuracion)){
        b.closeContentPreview();throw new Error('Cambió el formulario. Prepara una nueva muestra.');
      }
      plan={...p,configuracion,candidatos};
      editorEstado('Muestra preparada. Si la apruebas, confirma la generación.');
    });
  }
  async function abrirEstado(idCampana){
    const nuevo=await call('masivaEstado',idCampana);
    campana=idCampana;estado=nuevo;mostrar('seguimiento');
    aprobados=[];id('correo').hidden=true;
    id('actividad').textContent=estado.actividad;
    const {pdf,correo}=estado.resumen;
    id('resumen').textContent=(pdf.GUARDADO||0)+' de '+estado.total+' PDF guardados · '+
      ((pdf.PENDIENTE||0)+(pdf.PROCESANDO||0))+' en cola · '+(pdf.SIN_INICIAR||0)+' sin iniciar. Correos: '+
      (correo.ENVIADO||0)+' enviados · '+(correo.EN_COLA||0)+' en cola · '+(correo.INCIERTO||0)+' inciertos.';
    id('detalle-incidencias').hidden=!estado.incidencias.length;
    id('incidencias').innerHTML=estado.incidencias.map(m=>'<li>Ficha '+m.personaId+
      ' · PDF '+esc(m.pdf)+' · Correo '+esc(m.correo)+(m.motivo?' · '+esc(m.motivo):'')+'</li>').join('');
  }
  async function procesar(){
    const corte=crearCorteMasivo(), fallos=[];
    let cursor=0,aceptados=0,detenido=false;
    while(!detenido){
      const bloque=await call('masivaSiguienteBloque',campana,cursor);
      for(const item of bloque.items){
        try{
          if(item.error)throw new Error(item.error);
          if(!b.state.pdfTemplateBase64)
            b.state.pdfTemplateBase64=(await call('prepararVistaPreviaPdfCertificado',item.payload)).templateBase64;
          const bytes=await b.generateCertificatePdfBase64(item.payload,b.state.pdfTemplateBase64);
          const ticket=await call('masivaGuardarPdf',campana,item.loteId,item.id,item.huella,bytes);
          if(!ticket?.operationId || ['ERROR','INCIERTO'].includes(ticket.estado))throw new Error(ticket?.error||'Resultado de cola no confirmado.');
          aceptados++;corte.exito();avisar(aceptados+' PDF admitidos por la cola.');
        }catch(error){
          fallos.push('Ficha '+item.id+': '+error.message);
          if(corte.fallo(error)){detenido=true;break;}
        }
      }
      if(!bloque.hayMas)break;
      cursor=bloque.siguiente;
    }
    await abrirEstado(campana);
    if(fallos.length){
      id('detalle-incidencias').hidden=false;
      id('incidencias').innerHTML+=fallos.map(e=>'<li>'+esc(e)+'</li>').join('');
    }
    avisar((detenido?'Generación detenida tras tres errores consecutivos del mismo tipo. ':'')+
      aceptados+' PDF admitidos · '+fallos.length+' incidencias. Actualiza para confirmar los documentos guardados.');
  }
  function mostrarSeguimiento(){
    b.state.prepareOrigin='';
    App.closePrepareCertificate();
    id('backdrop').classList.remove('hidden');
  }
  function iniciar(){
    const aprobado=plan;
    if(!aprobado?.muestra||JSON.stringify(datos())!==JSON.stringify(aprobado.configuracion)||!confirm('¿Generar '+aprobado.candidatos+' certificados? Los correos se revisan por separado.'))return;
    void ejecutar(async()=>{
      const r=await call('masivaIniciar',aprobado.configuracion,aprobado.huella);
      await abrirEstado(r.campanaId);mostrarSeguimiento();
      if(!catalogo.campanas.some(c=>c.id===r.campanaId))
        catalogo.campanas.unshift({id:r.campanaId,actividad:aprobado.configuracion.actividad,
          fecha:aprobado.configuracion.fechaInicio,tipo:aprobado.configuracion.tipo,modo});
      if(!r.existente)await procesar();
      else avisar('La campaña ya estaba registrada. Revisa su estado antes de continuar.');
    });
  }
  async function revisar(){
    const elegibles=estado.elegibles.slice(),revisiones=[],errores=[];
    for(let i=0;i<elegibles.length;i+=15){
      avisar('Revisando destinatarios '+(i+1)+' de '+elegibles.length+'…');
      for(const r of await call('masivaRevisarCorreos',campana,elegibles.slice(i,i+15))){
        if(r.error)errores.push('#'+r.id+': '+r.error);else revisiones.push(r);
      }
    }
    aprobados=revisiones;
    id('correo').hidden=false;
    id('correo-nota').textContent=revisiones.length+' disponibles para autorizar · '+errores.length+' para revisión.';
    id('correo-lista').innerHTML=revisiones.map(r=>'<label><span><input type="checkbox" value="'+r.id+'" checked> <strong>'+
      esc(r.nombre)+'</strong> · versión '+r.version+' · '+esc(r.destinatario)+
      (r.cc?' · CC '+esc(r.cc):'')+(r.cco?' · CCO '+esc(r.cco):'')+'</span><small>'+esc(r.asunto)+'</small></label>').join('')+
      (errores.length?'<details><summary>Ver exclusiones de correo</summary><ul>'+errores.map(e=>'<li>'+esc(e)+'</li>').join('')+'</ul></details>':'');
    avisar('Revisa la versión y los destinatarios antes de autorizar los envíos.');
  }
  function autorizar(){
    if(ocupado)return;
    const activos=new Set([...id('correo-lista').querySelectorAll('input:checked')].map(x=>Number(x.value)));
    const elegidos=aprobados.filter(r=>activos.has(r.id)).map(({id,huella})=>({id,huella}));
    if(!elegidos.length||!confirm('¿Autorizar '+elegidos.length+' envíos en la cola institucional?'))return;
    void ejecutar(async()=>{
      let aceptados=0;const fallos=[];
      for(let i=0;i<elegidos.length;i+=15){
        const respuesta=await call('masivaAutorizarCorreos',campana,elegidos.slice(i,i+15));
        for(const item of respuesta){
          if(item.error||!item.ticket?.operationId||['ERROR','INCIERTO'].includes(item.ticket.estado))
            fallos.push('#'+item.id+': '+(item.error||item.ticket?.error||'Resultado sin confirmar.'));
          else aceptados++;
        }
        avisar(aceptados+' solicitudes de correo admitidas.');
      }
      await abrirEstado(campana);
      if(fallos.length){
        id('detalle-incidencias').hidden=false;
        id('incidencias').innerHTML+=fallos.map(e=>'<li>'+esc(e)+'</li>').join('');
      }
      avisar(aceptados+' correos admitidos en cola · '+fallos.length+' incidencias. Consulta el estado para confirmar el envío.');
    });
  }
  document.addEventListener('DOMContentLoaded',()=>{
    id('cerrar').onclick=cerrar;
    id('cancelar').onclick=cerrar;
    id('nueva').onclick=nueva;
    id('abrir-anterior').onclick=()=>{pintarCampanas();mostrar('previas');avisar(id('lista').options.length?'Elige una actividad anterior.':'Todavía no hay actividades en esta modalidad.');};
    id('retomar').onclick=()=>{if(id('lista').value)void ejecutar(()=>abrirEstado(id('lista').value));};
    id('refrescar').onclick=()=>void ejecutar(async()=>{await abrirEstado(campana);avisar('Estado actualizado desde Historial y cola.');});
    id('continuar').onclick=()=>void ejecutar(procesar);
    id('revisar').onclick=()=>void ejecutar(revisar);
    id('autorizar').onclick=autorizar;
    id('filtro-seleccion').oninput=pintarSelecciones;
    id('filtro').oninput=pintarIntegrantes;
    id('selecciones').onchange=e=>{
      if(e.target.type!=='checkbox')return;
      if(e.target.checked)seleccionadas.add(e.target.value);else seleccionadas.delete(e.target.value);
      pintarIntegrantes();invalidar();
    };
    id('marcar').onclick=()=>{integrantesElegibles().forEach(d=>personas.add(String(d.id)));pintarIntegrantes();invalidar();};
    id('desmarcar').onclick=()=>{personas.clear();pintarIntegrantes();invalidar();};
    id('opciones').onchange=e=>{
      if(e.target.type!=='checkbox')return;
      if(e.target.checked)personas.add(e.target.value);else personas.delete(e.target.value);
      id('conteo').textContent=seleccionadas.size+' selecciones · '+personas.size+' deportistas';
      id('desmarcar').disabled=!personas.size;invalidar();
    };
    form().onsubmit=abrirEditor;
    form().oninput=e=>{
      if(e.target===id('filtro')||e.target.closest('#masivas-opciones, #masivas-selecciones'))return;
      if(e.target.name==='integrantes'){id('grupo').hidden=e.target.value!=='elegir';pintarIntegrantes();}
      invalidar();
    };
  });
  return {abrir,muestra,invalidar,volverAlAlcance,confirmarDesdeEditor:iniciar,ocupado:()=>ocupado};
})();


/** Complemento puramente visual. No llama al servidor ni altera la cola, PDFs o correos. */
(function(){
  'use strict';
  const $=(q,root=document)=>root.querySelector(q);
  const $$=(q,root=document)=>[...root.querySelectorAll(q)];
  const num=x=>Number(x)||0;
  const icon=(name)=>({
    folder:'<path d="M3 8V6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v10H3z"/>',
    check:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    solicitudes:'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 4v5"/>',
    deportistas:'<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    historial:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    plantillas:'<path d="M5 3h9l5 5v13H5z"/><path d="M14 3v6h5M9 13h6M9 17h6"/>',
    configuracion:'<circle cx="12" cy="12" r="3"/><path d="M19 13.5a7 7 0 0 0 0-3l2-1.5-2-3.5-2.4 1a7 7 0 0 0-2.6-1.5L13.5 2h-3l-.5 3A7 7 0 0 0 7.4 6.5L5 5.5 3 9l2 1.5a7 7 0 0 0 0 3L3 15l2 3.5 2.4-1A7 7 0 0 0 10 19l.5 3h3l.5-3a7 7 0 0 0 2.6-1.5l2.4 1 2-3.5z"/>'
  }[name]||'');
  const svg=name=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+icon(name)+'</svg>';
  const definitions={
    solicitudes:[['Solicitudes','solicitudes'],['Nuevas','new'],['En revisión','review'],['Con error','error']],
    deportistas:[['Deportistas','deportistas'],['Completos','complete'],['Pendientes','missing'],['Selecciones','selections']],
    historial:[['Certificados','certs'],['Enviados','sent'],['Pendientes','pending'],['Carpetas','folders']]
  };
  const state={historial:'all',solicitudes:'all',sortHistorial:'default',sortSolicitudes:'default',sortDeportistas:'default'};
  const getApp=()=>typeof App!=='undefined'&&App.bridge?App.bridge.state:null;
  function setupHeader(){
    const copy=$('.brand-copy');
    if(copy && !copy.dataset.gcDone){
      // Logo y marca institucional originales se conservan; solo se simplifica la leyenda.
      const a=copy.querySelector('div:first-child'),b=copy.querySelector('div:last-child');
      if(a) a.textContent='Certificados Deportivos';
      if(b) b.textContent='USACH';
      copy.dataset.gcDone='1';
    }
    $$('.nav-tab').forEach(el=>{
      const name=el.getAttribute('data-page');
      const elIcon=$('.nav-icon',el);
      if(elIcon)elIcon.innerHTML=svg(name);
      el.setAttribute('title',(el.textContent||name||'').trim());
    });
    const head=$('.topbar');
    if(head&&!$('.gc-avatar',head)){
      // El avatar decorativo US se retiró; no aporta ninguna acción.
    }
  }
  function setupStats(page){
    const block=$('#page-'+page+' .main-card');if(!block)return;
    if($('.gc-stats',block))return;
    const heading=$('.page-heading',block);if(!heading)return;
    const wrap=document.createElement('section');wrap.className='gc-stats';wrap.setAttribute('aria-label','Resumen de '+page);
    definitions[page].forEach(([name,key],i)=>{
      const card=document.createElement('article');card.className='gc-stat '+(i===0?'gc-stat-main':i===2?'gc-stat-accent':i===1?'gc-stat-teal':'');
      const label=document.createElement('span');label.textContent=name;
      const value=document.createElement('strong');value.setAttribute('data-gc-stat',page+'-'+key);value.textContent='—';
      const ico=document.createElement('span');ico.className='gc-stat-icon';ico.setAttribute('aria-hidden','true');ico.innerHTML=svg(({solicitudes:['solicitudes','check','historial','folder'],deportistas:['deportistas','check','historial','deportistas'],historial:['plantillas','check','historial','folder']}[page]||[])[i]);
      card.append(label,value,ico);wrap.append(card);
    });
    heading.insertAdjacentElement('afterend',wrap);
  }
  function syncStats(){
    const s=getApp();if(!s)return;
    const r=s.resumen||{},d=s.deportistasResumen||{},h=s.historialResumen||{};
    const uniq=new Set((s.deportistas||[]).flatMap(x=>x.selecciones&&x.selecciones.length?x.selecciones:[x.seleccion]).filter(Boolean));
    // Sin cargar toda la nómina, mostrar la última cifra agregada disponible.
    const disponible=Boolean(s.deportistasResumenDisponible||s.deportistasLoaded);
    const selecciones=s.deportistasLoaded?uniq.size:(Number(s.deportistasSeleccionesCount)||0);
    const values={
      'solicitudes-solicitudes':(s.solicitudes||[]).length,'solicitudes-new':r.nueva,'solicitudes-review':r.enRevision,'solicitudes-error':r.error,
      'deportistas-deportistas':d.total,'deportistas-complete':d.completos,'deportistas-missing':d.pendientes,'deportistas-selections':selecciones,
      'historial-certs':h.total,'historial-sent':h.enviados,'historial-pending':h.noEnviados,'historial-folders':h.carpetas
    };
    $$('[data-gc-stat]').forEach(el=>{
      const key=el.getAttribute('data-gc-stat');const raw=values[key];
      el.textContent=(key.startsWith('deportistas-')&&!disponible)?'—':Number.isFinite(Number(raw))?num(raw).toLocaleString('es-CL'):'—';
    });
  }
  function makeChips(page,options){
    const toolbar=$('#page-'+page+' .toolbar');if(!toolbar||$('.gc-chips',toolbar))return;
    const wrap=document.createElement('div');wrap.className='gc-chips';wrap.setAttribute('aria-label','Filtros rápidos');
    for(const [key,label] of options){
      const button=document.createElement('button');button.type='button';button.className='gc-chip';button.textContent=label;button.setAttribute('aria-pressed',key==='all'?'true':'false');
      button.addEventListener('click',()=>{
        state[page]=key;$$('.gc-chip',wrap).forEach(x=>x.setAttribute('aria-pressed',x===button?'true':'false'));
        applyFilters(page);
      });
      wrap.append(button);
    }
    const search=$('.search-box',toolbar);
    if(search)search.insertAdjacentElement('afterend',wrap);else toolbar.prepend(wrap);
  }
  function makeSort(page,opts){
    const toolbar=$('#page-'+page+' .toolbar');if(!toolbar||$('.gc-sort',toolbar))return;
    const wrapper=document.createElement('label');wrapper.className='gc-sort';wrapper.title='Ordenar registros';
    const sel=document.createElement('select');sel.setAttribute('aria-label','Ordenar registros');
    for(const [v,t] of opts){const o=document.createElement('option');o.value=v;o.textContent=t;sel.appendChild(o);}
    sel.addEventListener('change',()=>{state['sort'+page.charAt(0).toUpperCase()+page.slice(1)]=sel.value;applyFilters(page);});
    wrapper.appendChild(sel);toolbar.appendChild(wrapper);
  }
function setupSettingsLayout(){
  // General conserva el orden natural del HTML: una tarjeta de ancho completo debajo de otra.
  // No reorganizar ni trasladar campos: sus identificadores y acciones se mantienen intactos.
}
function setupDeportistasSelector(){
  const bar=$('#page-deportistas .toolbar');if(!bar||$('#gc-deportistas-seleccion'))return;
  const wrap=document.createElement('label');wrap.className='gc-selection';
  const sel=document.createElement('select');sel.id='gc-deportistas-seleccion';sel.setAttribute('aria-label','Filtrar por selección');
  sel.innerHTML='<option value="">Todas las selecciones</option>';
  sel.addEventListener('focus',()=>{if(typeof App!=='undefined'&&App.bridge&&!App.bridge.state.deportistasLoaded)App.bridge.loadDeportistas();});
  sel.addEventListener('change',()=>App.updateDeportistasSeleccion(sel.value));
  wrap.appendChild(sel);
  const search=$('.search-box',bar);if(search)search.insertAdjacentElement('afterend',wrap);
}
function setupHistorialPeriodo(){
  const bar=$('#page-historial .toolbar');if(!bar||$('#gc-historial-periodo'))return;
  const wrap=document.createElement('label');wrap.className='gc-periodo';
  const sel=document.createElement('select');sel.id='gc-historial-periodo';sel.setAttribute('aria-label','Período del Historial');
  [['30','Últimos 30 días'],['90','Últimos 3 meses'],['180','Últimos 6 meses'],['todos','Todos']].forEach(([value,label])=>{
    const option=document.createElement('option');option.value=value;option.textContent=label;sel.appendChild(option);
  });
  sel.addEventListener('change',()=>App.setPeriodoHistorial(sel.value));
  wrap.appendChild(sel);bar.appendChild(wrap);
}
function resizeTemplateEditor(){
  const el=$('#plantillas-texto');if(!el||!el.offsetParent)return;
  el.style.height='auto';el.style.height=Math.min(900,Math.max(360,el.scrollHeight+5))+'px';
  el.style.overflowY=el.scrollHeight>900?'auto':'hidden';
}
function prepareHistoryRow(row){
  if(row.dataset.gcHistoryPrepared==='1')return;
  const cells=[...row.children];if(cells.length!==8)return;
  for(const i of [1,3,4,0,5,6,7,2])row.appendChild(cells[i]);
  cells[2].classList.add('gc-hidden-column');
  cells[1].classList.add('gc-cell-title');
  const folder=!!cells[1].querySelector('svg.folder-icon');
  row.dataset.gcType=folder?'folder':'file';
  if(folder)cells[1].classList.add('gc-folder');
  const labelText=cells[1].textContent.trim();
  const wrap=document.createElement('span');wrap.className='gc-title-content';
  const ico=document.createElement('span');ico.className='gc-row-icon';ico.innerHTML=svg(folder?'folder':'plantillas');
  const label=document.createElement('span');label.className='gc-row-label';label.textContent=labelText;
  wrap.append(ico,label);cells[1].replaceChildren(wrap);
  const st=cells[6].textContent.trim();
  const badge=document.createElement('span');
  badge.className='gc-status '+(/^enviado$/i.test(st)?'gc-ok':/^(pendiente|no enviado|en proceso|parcial)/i.test(st)?'gc-warn':/error/i.test(st)?'gc-error':'');
  badge.textContent=st||'—';cells[6].replaceChildren(badge);
  row.dataset.gcHistoryPrepared='1';
}
  function prepareHistory(){
    const table=$('#page-historial .historial-table');if(!table)return;
    const header=$('thead tr',table);
    if(header && !header.dataset.gcPrepared){
      const cells=[...header.children];if(cells.length===8){
        for(const i of [1,3,4,0,5,6,7,2])header.appendChild(cells[i]);
        cells[2].classList.add('gc-hidden-column');
        const titles=['Certificado / carpeta','Selección','Tipo','Emisión','Versión / cantidad','Estado','Acción'];
        [...header.children].slice(0,7).forEach((cell,i)=>cell.textContent=titles[i]);
      }
      header.dataset.gcPrepared='1';
    }
    $$('#historial-body tr').forEach(prepareHistoryRow);
  }
  function prepareSolicitudes(){
    const table=$('#page-solicitudes .data-table');if(!table)return;
    const ths=$$('thead th',table);if(ths[1])ths[1].classList.add('gc-hidden-column');
    $$('#solicitudes-body tr').forEach(row=>{
      if(row.dataset.gcPrepared)return;
      const cells=[...row.children];if(cells.length<7)return;
      cells[1].classList.add('gc-hidden-column');
      cells[0].classList.add('gc-cell-title');
      const ico=document.createElement('span');ico.className='gc-row-icon';ico.innerHTML=svg('solicitudes');
      const title=document.createElement('span');title.className='gc-row-label';title.textContent=cells[0].textContent.trim();
      const sub=document.createElement('span');sub.className='gc-rut-subtitle';sub.textContent=cells[1].textContent.trim();
      title.appendChild(sub);
      const wrap=document.createElement('span');wrap.className='gc-title-content';wrap.append(ico,title);
      cells[0].replaceChildren(wrap);row.dataset.gcPrepared='1';
    });
  }
  function prepareDeportistas(){
    $$('#deportistas-body tr').forEach(row=>{
      if(row.dataset.gcPrepared)return;
      const first=row.firstElementChild;if(!first)return;
      first.classList.add('gc-cell-title');
      const ico=document.createElement('span');ico.className='gc-row-icon';ico.innerHTML=svg('deportistas');
      const title=first.querySelector('button')||document.createElement('span');
      title.classList.add('gc-row-label');
      if(!title.textContent)title.textContent=first.textContent.trim();
      title.title=title.textContent;
      const wrap=document.createElement('span');wrap.className='gc-title-content';wrap.append(ico,title);
      first.replaceChildren(wrap);row.dataset.gcPrepared='1';
    });
  }
  const datestamp=s=>{const m=String(s||'').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);return m?Number(m[3])*10000+Number(m[2])*100+Number(m[1]):0;};
  function applyFilters(page){
    const body=$('#'+(page==='historial'?'historial-body':page==='solicitudes'?'solicitudes-body':'deportistas-body'));if(!body)return;
    if(page==='historial')prepareHistory();if(page==='solicitudes')prepareSolicitudes();if(page==='deportistas')prepareDeportistas();
    const filter=state[page]||'all';
    const rows=$$('tr',body);
    rows.forEach((row,index)=>{
      if(!row.hasAttribute('data-gc-index'))row.dataset.gcIndex=String(index);
      let ok=true;
      if(page==='historial'){
        const folder=row.dataset.gcType==='folder';const status=(row.children[5]&&row.children[5].textContent||'').trim().toLowerCase();
        ok=filter==='all'||filter==='folder'&&folder||filter==='file'&&!folder||filter==='pending'&&/^(pendiente|no enviado|parcial|en proceso|error)(?:\b|\s|$)/.test(status);
      }
      if(page==='solicitudes'){
        const status=(row.children[5]&&row.children[5].textContent||'').trim().toLowerCase();
        ok=filter==='all'||filter==='new'&&status==='nueva'||filter==='review'&&status.includes('revisi')||filter==='error'&&status.includes('error');
      }
      row.classList.toggle('gc-filtered-out',!ok);
    });
    const order=state['sort'+page.charAt(0).toUpperCase()+page.slice(1)]||'default';
    const original=rows.map((row,i)=>({row,i,idx:Number(row.dataset.gcIndex||0)}));
    original.sort((a,b)=>{
      if(order==='default')return a.idx-b.idx;
      const x=a.row,y=b.row;
      if(order==='name')return (x.children[0]?.textContent||'').localeCompare(y.children[0]?.textContent||'','es')||a.idx-b.idx;
      const col=page==='historial'?3:page==='solicitudes'?4:0;
      return datestamp(y.children[col]?.textContent)-datestamp(x.children[col]?.textContent)||a.idx-b.idx;
    });
    // No mover nodos si ya tienen el orden correcto: evita ciclos con MutationObserver.
    if(original.some((x,i)=>x.row!==rows[i]))original.forEach(x=>body.appendChild(x.row));
    const footer=$('#page-'+page+' .gc-table-footer');
    if(footer)footer.textContent=rows.filter(x=>!x.classList.contains('gc-filtered-out')).length+' registros visibles'+(page==='historial'?' · Carga por bloques':'');
  }
  function setupFooter(page){
    const card=$('#page-'+page+' .table-card');if(!card||$('.gc-table-footer',card))return;
    const f=document.createElement('div');f.className='gc-table-footer';f.textContent='0 registros visibles';card.appendChild(f);
  }
  function initTemplateList(){
    const select=$('#plantillas-tipo');const panel=$('#plantilla-certificado-panel');if(!select||!panel)return;
    panel.classList.add('gc-template-grid');
    const first=$('.settings-card',panel);if(!first)return;
    let list=$('.gc-template-list',first);
    if(!list){list=document.createElement('div');list.className='gc-template-list';first.appendChild(list);}
    const source=$$('option',select).map(o=>({v:o.value,t:o.textContent}));
    const signature=source.map(o=>o.v).join('|');
    if(list.dataset.signature!==signature){
      list.replaceChildren();
      source.forEach(o=>{
        const b=document.createElement('button');b.type='button';b.className='gc-template-option';
        const ico=document.createElement('span');ico.className='gc-template-icon';ico.innerHTML=svg('plantillas');
        const title=document.createElement('span');title.textContent=o.t;
        const arrow=document.createElement('span');arrow.className='gc-template-arrow';arrow.textContent='›';
        b.append(ico,title,arrow);
        b.addEventListener('click',async()=>{
          if(typeof App==='undefined'||typeof App.changePlantillaTipo!=='function')return;
          try{await App.changePlantillaTipo(o.v);}finally{syncTemplateSelection();}
        });
        b.dataset.value=o.v;list.appendChild(b);
      });
      list.dataset.signature=signature;
    }
    syncTemplateSelection();
    setTimeout(resizeTemplateEditor,100);
  }
  function syncTemplateSelection(){
    const select=$('#plantillas-tipo');if(!select)return;
    $$('.gc-template-option').forEach(b=>{
      const match=b.dataset.value===select.value;
      b.classList.toggle('active',match);b.setAttribute('aria-pressed',String(match));
    });
  }
  function observeTables(){
    for(const page of ['solicitudes','deportistas','historial']){
      const body=$('#'+(page==='solicitudes'?'solicitudes-body':page==='historial'?'historial-body':'deportistas-body'));
      if(!body)continue;
      let working=false;
      new MutationObserver(records=>{
        if(working||!records.some(x=>x.type==='childList'&&x.addedNodes.length))return;
        working=true;
        try{applyFilters(page);syncStats();}finally{working=false;}
      }).observe(body,{childList:true});
    }
    const select=$('#plantillas-tipo');if(select){
      new MutationObserver(()=>initTemplateList()).observe(select,{childList:true});
      select.addEventListener('change',()=>queueMicrotask(syncTemplateSelection));
    }
  }
  function init(){
    if(!$('#app')||$('#app').dataset.gcReady)return;
    $('#app').dataset.gcReady='1';
    setupHeader();
    Object.keys(definitions).forEach(setupStats);
    makeChips('solicitudes',[['all','Todas'],['new','Nuevas'],['review','En revisión']]);
    makeChips('historial',[['all','Todos'],['file','Individuales'],['folder','Lotes'],['pending','Pendientes']]);
    makeSort('solicitudes',[['default','Más recientes'],['name','Por nombre'],['date','Por fecha']]);
    setupDeportistasSelector();setupHistorialPeriodo();
    setupSettingsLayout();
    ['solicitudes','deportistas','historial'].forEach(setupFooter);
    initTemplateList();observeTables();
    const editor=$('#plantillas-texto');if(editor)editor.addEventListener('input',resizeTemplateEditor);
    const templateSelect=$('#plantillas-tipo');if(templateSelect)templateSelect.addEventListener('change',()=>setTimeout(resizeTemplateEditor,80));
    setTimeout(resizeTemplateEditor,350);
    ['solicitudes','deportistas','historial'].forEach(applyFilters);
    syncStats();
    const selectors=['solicitudes-resumen','deportistas-resumen','historial-resumen'];
    selectors.map(x=>document.getElementById(x)).filter(Boolean).forEach(el=>new MutationObserver(syncStats).observe(el,{childList:true,characterData:true,subtree:true}));
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();


const GlassTema=(()=>{
  const temas=['calido','frio','verde','claro','oscuro','lavanda'];
  let actual=document.documentElement.getAttribute('data-gc-theme')||'calido';
  let guardando=false;
  function aplicar(tema){
    if(!temas.includes(tema))tema='calido';
    document.documentElement.setAttribute('data-gc-theme',tema);actual=tema;
    document.querySelectorAll('.gc-theme-choice').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.theme===tema)));
  }
  async function seleccionar(tema){
    if(!temas.includes(tema)||guardando)return;
    const anterior=actual;aplicar(tema);guardando=true;
    const status=document.getElementById('gc-theme-status');if(status)status.textContent='Guardando...';
    try{
      await new Promise((resolve,reject)=>google.script.run.withSuccessHandler(resolve)
        .withFailureHandler(err=>reject(new Error(err&&err.message?err.message:String(err))))
        .guardarPreferenciaVisual(tema));
      if(status)status.textContent='Apariencia guardada para tu cuenta.';
    }catch(err){aplicar(anterior);if(status)status.textContent='No se pudo guardar la apariencia.';
      if(typeof App!=='undefined'&&App.bridge)App.bridge.toast(err.message,true);
    }finally{guardando=false;}
  }
  document.addEventListener('DOMContentLoaded',()=>aplicar(actual),{once:true});
  return {seleccionar,aplicar};
})();


/* El texto original de las observaciones sigue siendo visible, seleccionable y se
   incluye en el formulario, pero el funcionario no puede editarlo aquí. */
(function(){
  function establecerSoloLectura(){
    const campo=document.getElementById('cert-observaciones');
    if(!campo)return;
    campo.readOnly=true;
    campo.setAttribute('aria-readonly','true');
    campo.setAttribute('title','Observaciones recibidas desde la solicitud (solo lectura)');
  }
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',establecerSoloLectura,{once:true});
  }else establecerSoloLectura();
})();


/* v2.8 · Observaciones de la solicitud siempre en solo lectura y alto automático. */
(function(){
  function autoResize(el){
    if(!el)return;
    el.style.height='auto';
    el.style.height=Math.max(el.scrollHeight,96)+'px';
  }
  function prepararObservaciones(){
    const obs=document.getElementById('cert-observaciones');
    if(!obs)return;
    obs.readOnly=true;
    obs.setAttribute('aria-readonly','true');
    obs.addEventListener('input',()=>autoResize(obs));
    requestAnimationFrame(()=>autoResize(obs));
    setTimeout(()=>autoResize(obs),120);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',prepararObservaciones,{once:true});
  else prepararObservaciones();
})();


/* Se mueven los controles originales; no se copian, no se cambian sus ID ni sus listeners. */
(function(){
  'use strict';
  const q=(sel,root=document)=>root.querySelector(sel);
  const qa=(sel,root=document)=>Array.from(root.querySelectorAll(sel));
  const chev='<svg class="gc29-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  const personIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="3.2"/><path d="M5 20v-2a7 7 0 0 1 14 0v2"/></svg>';
  const docIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 9h8M8 13h8M8 17h6"/></svg>';
  function disclosure(section,title,summary,icon,body,id,open=false){
    const button=document.createElement('button');button.type='button';button.className='gc29-toggle';
    button.setAttribute('aria-expanded',String(open));button.setAttribute('aria-controls',id);
    button.innerHTML='<span class="gc29-toggle-main"><span class="gc29-toggle-icon">'+icon+'</span><span><span class="gc29-toggle-title"></span><span class="gc29-toggle-summary"></span></span></span>'+chev;
    q('.gc29-toggle-title',button).textContent=title;
    q('.gc29-toggle-summary',button).textContent=summary;
    body.id=id;body.classList.add('gc29-accordion-body');body.hidden=!open;
    button.addEventListener('click',()=>{
      const next=button.getAttribute('aria-expanded')!=='true';
      button.setAttribute('aria-expanded',String(next));body.hidden=!next;
      if(next) requestAnimationFrame(()=>qa('textarea',body).forEach(resize));
    });
    section.prepend(button);section.append(body);
    return {button,body,summary:q('.gc29-toggle-summary',button)};
  }
  function resize(el){if(!el)return;el.style.height='auto';el.style.height=Math.max(el.scrollHeight,el.id==='cert-texto'?180:66)+'px';}
  function labelFor(id,root=document){const el=document.getElementById(id);return el&&root.contains(el)?el.closest('.certificate-field'):null;}
  function group(fieldsRoot,key,title,ids,batch=false){
    const els=ids.map(id=>labelFor(id,fieldsRoot)).filter(Boolean);
    if(!els.length)return null;
    const shell=document.createElement('div');shell.className=(batch?'gc29-batch-group gc29-batch-':'gc29-group gc29-group-')+key;
    const heading=document.createElement('div');heading.className=batch?'gc29-batch-group-title':'gc29-group-title';heading.textContent=title;
    const grid=document.createElement('div');grid.className=batch?'gc29-batch-fields':'gc29-fields';
    els.forEach(el=>grid.append(el));shell.append(heading,grid);fieldsRoot.append(shell);
    return shell;
  }
  let prepared=false,studentDisclosure=null,refsDisclosure=null,refShell=null,refAnte=null,refObs=null;
  function setupPrepare(){
    if(prepared)return;
    const bd=q('#prepare-backdrop'),content=q('.certificate-modal-scroll',bd);if(!bd||!content)return;
    const student=q('#cert-nombre',content)?.closest('.certificate-section');
    const cert=q('#cert-tipo',content)?.closest('.certificate-section');
    const antecedents=q('#cert-antecedentes',content);
    const observations=q('#cert-observaciones-section',content);
    const text=q('#cert-texto',content)?.closest('.certificate-section');
    if(!student||!cert||!antecedents||!observations||!text)return;
    // Datos del estudiante se muestran desplegados desde la apertura.
    student.classList.add('gc29-student');
    q('h3',student)?.remove();
    const studentGrid=q('.certificate-form-grid',student);
    const studentBody=document.createElement('div');studentBody.append(studentGrid);
    studentDisclosure=disclosure(student,'Datos del estudiante','Consultar o modificar datos',personIcon,studentBody,'gc29-student-body',true);
    qa('#cert-nombre,#cert-rut,#cert-seleccion',student).forEach(el=>el.addEventListener('input',updateStudentSummary));
    // Certificado: campos reagrupados según su función, no duplicados.
    const certGrid=q('.certificate-form-grid',cert);certGrid.classList.add('gc29-certificate-grid');
    const certHeading=q('h3',cert);certHeading?.classList.add('gc29-certificate-title');
    group(certGrid,'main','Datos principales',['cert-tipo','cert-titulo','cert-institucion']);
    group(certGrid,'activity','Actividad y lugar',['cert-organizacion','cert-actividad','cert-tipo-lugar','cert-lugar']);
    group(certGrid,'dates','Fechas',['cert-fechas-original','cert-fecha-inicio','cert-fecha-termino']);
    group(certGrid,'time','Horario y datos adicionales',['cert-dias-tope','cert-hora-inicio','cert-hora-termino','cert-horario-diferente','cert-asignaturas','cert-autoridad']);
    group(certGrid,'emision','Emisión',['cert-fecha-emision']);
    // Referencias: fusionar paneles informativos y conservar sus ID para Client.
    refShell=document.createElement('section');refShell.className='certificate-section gc29-references';
    const refBody=document.createElement('div');
    refAnte=antecedents;refObs=observations;
    refBody.append(refAnte,refObs);
    refsDisclosure=disclosure(refShell,'Antecedentes y observaciones','Consultar información de la solicitud',docIcon,refBody,'gc29-ref-body',true);
    content.insertBefore(refShell,text);
    const obs=q('#cert-observaciones');if(obs){obs.readOnly=true;obs.setAttribute('aria-readonly','true');obs.addEventListener('input',()=>resize(obs));}
    q('#cert-texto')?.addEventListener('input',e=>resize(e.target));
    q('#cert-tipo')?.addEventListener('change',()=>setTimeout(syncPrepare,0));
    q('#cert-tipo-lugar')?.addEventListener('change',()=>setTimeout(syncPrepare,0));
    [refAnte,refObs,...qa('.gc29-certificate-grid > .gc29-group .certificate-field')].forEach(el=>{
      new MutationObserver(syncPrepare).observe(el,{attributes:true,attributeFilter:['class']});
    });
    new MutationObserver(()=>{
      if(!bd.classList.contains('hidden'))requestAnimationFrame(resetPrepare);
    }).observe(bd,{attributes:true,attributeFilter:['class']});
    prepared=true;syncPrepare();
  }
  function updateStudentSummary(){
    if(!studentDisclosure)return;
    const s=[q('#cert-nombre')?.value,q('#cert-rut')?.value,q('#cert-seleccion')?.value].map(x=>String(x||'').trim()).filter(Boolean);
    studentDisclosure.summary.textContent=s.length?s.join(' · '):'Consultar o modificar datos';
  }
  function syncPrepare(){
    if(!prepared)return;
    qa('.gc29-group').forEach(group=>{
      const rows=qa('.certificate-field',group);
      const visible=rows.some(el=>!el.classList.contains('hidden')&&!el.hidden);
      if(group.classList.contains('hidden')===visible)group.classList.toggle('hidden',!visible);
    });
    if(refShell){
      const visible=(!refAnte.classList.contains('hidden')&&!refAnte.hidden)||(!refObs.classList.contains('hidden')&&!refObs.hidden);
      if(refShell.classList.contains('hidden')===visible)refShell.classList.toggle('hidden',!visible);
    }
    updateStudentSummary();
  }
  function resetPrepare(){
    if(!prepared)return;
    for(const d of [studentDisclosure,refsDisclosure]){
      d.button.setAttribute('aria-expanded','true');d.body.hidden=false;
    }
    const name=q('#cert-nombre')?.value?.trim()||'';
    const selection=q('#cert-seleccion')?.value?.trim()||'';
    const subtitle=q('#prepare-subtitle');if(subtitle)subtitle.textContent=[name,selection].filter(Boolean).join(' · ')||'Completa los datos del certificado';
    const obs=q('#cert-observaciones');if(obs){obs.readOnly=true;obs.setAttribute('aria-readonly','true');}
    syncPrepare();
    requestAnimationFrame(()=>{resize(q('#cert-texto'));resize(obs);});
  }
  function patchReview(){
    const root=q('#modal-content');if(!root)return;
    const base=q(':scope > .review-panel:not(.gc29-request)',root);if(!base)return;
    const heading=q('.review-panel-heading',base);if(!heading)return;
    base.classList.add('gc29-request');
    const body=document.createElement('div');
    while(heading.nextSibling)body.append(heading.nextSibling);
    const subtitle=q('#modal-subtitle')?.textContent||'';
    heading.remove();
    disclosure(base,'Datos recibidos desde el formulario',subtitle||'Consultar información completa',docIcon,body,'gc29-review-body',true);
  }
  function setupReview(){
    const root=q('#modal-content');if(!root)return;
    new MutationObserver(patchReview).observe(root,{childList:true});
    patchReview();
  }
  let batchReady=false;
  function setupBatch(){
    if(batchReady)return;
    const grid=q('#lotes-migrado-backdrop .lote-campos');if(!grid)return;
    group(grid,'main','Datos principales',['lote-nombre','lote-titulo','lote-institucion','lote-organizacion','lote-emision'],true);
    group(grid,'activity','Actividad, lugar y fechas',['lote-actividad','lote-tipo-lugar','lote-lugar','lote-inicio','lote-termino'],true);
    group(grid,'time','Horarios y datos adicionales',['lote-dias-tope','lote-hora-inicio','lote-hora-termino','lote-horario-diferente','lote-asignaturas','lote-autoridad'],true);
    const refresh=()=>qa('.gc29-batch-group').forEach(shell=>{
      const visible=qa('.certificate-field',shell).some(el=>!el.classList.contains('hidden')&&!el.hidden);
      if(shell.classList.contains('hidden')===visible)shell.classList.toggle('hidden',!visible);
    });
    qa('.gc29-batch-group .certificate-field').forEach(el=>new MutationObserver(refresh).observe(el,{attributes:true,attributeFilter:['class']}));
    q('#lote-tipo')?.addEventListener('change',()=>setTimeout(refresh,50));
    refresh();batchReady=true;
  }
  function start(){setupPrepare();setupReview();setupBatch();}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});
  else start();
})();


(function(){
  'use strict';
  const q=(s,r=document)=>r.querySelector(s);
  function start(){
    // Mantiene los controles originales y sus IDs: no duplica ni reemplaza listeners.
    const bd=q('#lotes-migrado-backdrop');
    const body=q('.migracion-dialog-body',bd);
    if(body&&!q('.gc30-batch-config',body)){
      const config=q('.lote-config-principal',body);
      const panels=q('.lote-paneles',body);
      const people=q('.lote-panel-deportistas',panels);
      const data=q('.lote-panel-datos',panels);
      const name=q('#lote-nombre')?.closest('.certificate-field');
      if(config&&panels&&people&&data&&name){
        const section=document.createElement('section');section.className='gc30-batch-config';
        const title=document.createElement('h3');title.textContent='1. Configuración del lote';
        section.append(title);body.insertBefore(section,config);section.append(config);
        config.append(name);
        const names=q('#lote-deportistas-titulo');if(names)names.textContent='2. Deportistas';
        const cert=q('#lote-datos-titulo');if(cert)cert.textContent='3. Datos del certificado';
      }
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
