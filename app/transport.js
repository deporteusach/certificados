(() => {
  'use strict';
  const config=window.CERTIFICADOS_PAGES;
  const configurado=/^[\w.-]+\.apps\.googleusercontent\.com$/.test(config.clientId)&&
    /^[\w-]{30,}$/.test(config.deploymentId)&&config.scopes.length>0;
  let token='',vence=0,conectado=false;
  let habilitar;
  window.certificadosPagesListo=new Promise(resolve=>{habilitar=resolve;});
  const aviso=(mensaje)=>document.getElementById('pages-estado').textContent=mensaje;
  async function rpc(metodo,args){
    if(!token||Date.now()>=vence)throw new Error('La sesión de Google venció. Vuelve a conectar y consulta el estado de la operación.');
    const endpoint='https://script.googleapis.com/v1/scripts/'+encodeURIComponent(config.deploymentId)+':run';
    const resultado=await fetch(endpoint,{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({function:'certificadosPagesRpc',parameters:[metodo,args],devMode:false})});
    const data=await resultado.json();
    if(resultado.status===401){token='';document.getElementById('pages-acceso').hidden=false;}
    if(!resultado.ok||data.error)throw new Error('No se confirmó la operación. Consulta su estado antes de repetirla.');
    const respuesta=data.response?.result;
    if(!respuesta?.ok)throw new Error(respuesta?.mensaje||'La respuesta del servicio no es válida.');
    return respuesta.valor;
  }
  function runner(ok=()=>{},error=()=>{}){
    return new Proxy({}, {get(_,metodo){
      if(metodo==='withSuccessHandler')return fn=>runner(fn,error);
      if(metodo==='withFailureHandler')return fn=>runner(ok,fn);
      return (...args)=>rpc(String(metodo),args).then(ok,error);
    }});
  }
  window.google=window.google||{};
  window.google.script={get run(){return runner();}};
  document.addEventListener('DOMContentLoaded',()=>{
    const boton=document.getElementById('pages-entrar');
    if(!configurado){aviso('El acceso desde GitHub Pages requiere la configuración institucional del ejecutable de prueba.');return;}
    const gis=document.createElement('script');
    gis.src='https://accounts.google.com/gsi/client';
    gis.onerror=()=>aviso('No se pudo cargar el acceso de Google.');
    gis.onload=()=>{
      boton.disabled=false;
      const cliente=window.google.accounts.oauth2.initTokenClient({client_id:config.clientId,
      scope:config.scopes.join(' '),hd:'usach.cl',error_callback:()=>aviso('No se pudo abrir la sesión institucional.'),
      callback:async respuesta=>{
        if(respuesta.error){aviso('Google no autorizó la sesión.');return;}
        token=respuesta.access_token;vence=Date.now()+Math.max(0,Number(respuesta.expires_in)-30)*1000;
        try {
          await rpc('sesion',[]);
          document.getElementById('pages-acceso').hidden=true;
          if(!conectado){conectado=true;habilitar();}
        } catch(error){token='';aviso(error.message);}
      }});
      boton.addEventListener('click',()=>cliente.requestAccessToken());
    };
    document.head.appendChild(gis);
  });
})();
