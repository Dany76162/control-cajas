// Al arrancar el servidor queda programada la copia de seguridad automática: revisa cada hora
// y hace una si hoy todavía no hay, o si la de hoy tiene más de seis horas.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build') return;
  const a=globalThis as unknown as {__avisosTransferencias?:boolean};
  if(!a.__avisosTransferencias){
    a.__avisosTransferencias=true;
    const {enviarAvisosTransferencias}=await import('./lib/transferencias-avisos');
    const revisarAvisos=()=>enviarAvisosTransferencias().catch(e=>console.error('Avisos transferencias:',e));
    setTimeout(revisarAvisos,15_000).unref();
    setInterval(revisarAvisos,60_000).unref();
  }
  if(process.env.COPIAS_AUTOMATICAS==='0')return;
  const g = globalThis as unknown as { __copias?: boolean };
  if (g.__copias) return;
  g.__copias = true;
  const { copiaSiHaceFalta } = await import('./lib/copias');
  const revisar = () => copiaSiHaceFalta().catch((e) => console.error('No se pudo hacer la copia de seguridad:', e));
  setTimeout(revisar, 30_000).unref();
  setInterval(revisar, 3600_000).unref();
}
