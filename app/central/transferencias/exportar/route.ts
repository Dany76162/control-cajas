import ExcelJS from 'exceljs';
import { getSesion } from '@/lib/auth';
import { q } from '@/lib/db';
import { esFecha,hoyAR,diaHora } from '@/lib/fecha';
export const runtime='nodejs';
export async function GET(req:Request){
  const u=await getSesion();if(!u||u.rol!=='central')return new Response('Sin permiso',{status:403});
  const sp=new URL(req.url).searchParams,desde=sp.get('desde'),hasta=sp.get('hasta');
  if(!esFecha(desde)||!esFecha(hasta)||desde>hasta||hasta>hoyAR()||(Date.parse(hasta)-Date.parse(desde))/86400000>366)return new Response('Rango inválido: máximo un año.',{status:400});
  const filas=await q('select id,fecha_operacion,creado_at,empleado_nombre,responsable_nombre,sucursal_nombre,monto,referencia,estado,nota_revision from transferencias where fecha_operacion between $1 and $2 order by fecha_operacion,id',[desde,hasta]);
  const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet('Transferencias'),res=wb.addWorksheet('Resumen');
  ws.addRow(['Registro','Fecha operación','Fecha y hora de carga','Registró','Responsable','Sucursal','Importe ARS','Referencia','Estado','Nota']);
  for(const t of filas)ws.addRow([t.id,t.fecha_operacion,diaHora(t.creado_at),t.empleado_nombre,t.responsable_nombre||t.empleado_nombre,t.sucursal_nombre,t.monto,t.referencia,t.estado,t.nota_revision||'']);
  ws.columns.forEach((c,i)=>c.width=[12,16,27,24,24,24,18,25,16,40][i]);ws.getColumn(7).numFmt='#,##0.00';ws.getRow(1).font={bold:true};ws.views=[{state:'frozen',ySplit:1}];ws.autoFilter='A1:J1';
  res.addRow(['Estado','Cantidad','Importe ARS']);
  for(const estado of ['informada','verificada','observada','anulada']){const l=filas.filter(t=>t.estado===estado);res.addRow([estado,l.length,l.reduce((a,t)=>a+Math.round(t.monto*100),0)/100]);}
  res.addRow(['Total no anulado',filas.filter(t=>t.estado!=='anulada').length,filas.filter(t=>t.estado!=='anulada').reduce((a,t)=>a+Math.round(t.monto*100),0)/100]);res.columns.forEach(c=>c.width=24);res.getColumn(3).numFmt='#,##0.00';res.getRow(1).font={bold:true};
  const bytes=await wb.xlsx.writeBuffer();
  return new Response(new Uint8Array(bytes),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="transferencias-'+desde+'_'+hasta+'.xlsx"','Cache-Control':'private, no-store'}});
}
