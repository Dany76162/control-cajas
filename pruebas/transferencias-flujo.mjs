// Solo base de prueba. Ejecutar contra una instalación con migrar + demo.
import assert from 'node:assert/strict';
import {createHash,randomBytes,createECDH} from 'node:crypto';
import http from 'node:http';
import pg from 'pg';
import {createRequire} from 'node:module';
const ece=createRequire(import.meta.url)('http_ece');
const BASE=process.env.BASE||'http://localhost:3100';
const db=new pg.Client({connectionString:process.env.DATABASE_URL});
await db.connect();
const recibidos=[];
const servidor=http.createServer((req,res)=>{
  const trozos=[];req.on('data',d=>trozos.push(d));
  req.on('end',()=>{recibidos.push(Buffer.concat(trozos));res.statusCode=201;res.end();});
});
await new Promise(r=>servidor.listen(3999,r));
const fecha=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires'}).format(new Date());
async function sesion(usuario){
  const {rows:[u]}=await db.query('select id,sucursal_id from usuarios where usuario=$1',[usuario]);
  assert.ok(u,'Se necesitan usuarios de demo');
  const token=randomBytes(32).toString('hex');
  await db.query("insert into sesiones(token_hash,usuario_id,expira_at) values($1,$2,now()+interval '1 hour')",[createHash('sha256').update(token).digest('hex'),u.id]);
  return {...u,cookie:'sesion='+token};
}
async function subir(u,ref,bytes,extras={}){
  const f=new FormData();
  for(const [k,v] of Object.entries({usuario:u.id,sucursal:u.sucursal_id,fecha,monto:'150.000,50',referencia:ref,confirmo:'si',clave:'cajero1234',...extras}))f.set(k,String(v));
  f.set('comprobante',new Blob([bytes],{type:'application/pdf'}),'prueba.pdf');
  return fetch(BASE+'/api/transferencias',{method:'POST',headers:{cookie:u.cookie,'X-Control-Cajas':'transferencia'},body:f});
}
try {
  const a=await sesion('s1c1'), b=await sesion('s2c1'), central=await sesion('central');
  const ecdh=createECDH('prime256v1');ecdh.generateKeys();const auth=randomBytes(16);
  await db.query('insert into push_subs(usuario_id,endpoint,p256dh,auth) values($1,$2,$3,$4)',[central.id,'http://localhost:3999/ok',ecdh.getPublicKey().toString('base64url'),auth.toString('base64url')]);
  const prefijo='TEST'+randomBytes(6).toString('hex');
  const archivo=Buffer.from('%PDF-1.7\n'+prefijo);
  const otro=Buffer.from('%PDF-1.7\notro '+prefijo);
  assert.equal((await subir({...a,cookie:''},prefijo,archivo)).status,401);
  assert.equal((await subir(central,prefijo,archivo)).status,401);
  assert.equal((await subir(a,prefijo,archivo,{usuario:b.id})).status,400);
  assert.equal((await subir(a,prefijo,archivo,{clave:'incorrecta'})).status,403);
  assert.equal((await subir(a,prefijo,Buffer.from('<html>no es PDF</html>'))).status,400);
  const r=await subir(a,prefijo,archivo);assert.equal(r.status,201,await r.clone().text());const {id}=await r.json();
  assert.equal((await subir(b,prefijo.toUpperCase(),otro)).status,409,'referencia global duplicada');
  assert.equal((await subir(b,prefijo+'B',archivo)).status,409,'archivo global duplicado');
  const reintento=await subir(a,prefijo,archivo);assert.equal(reintento.status,200);assert.equal((await reintento.json()).id,id);
  const parecido=await subir(b,prefijo+'C',otro);assert.equal(parecido.status,409);assert.equal((await parecido.json()).similar,true);
  const {rows:[f]}=await db.query('select usuario_id,sucursal_id,fecha_operacion::text as fecha,monto::text,archivo from transferencias where id=$1',[id]);
  assert.equal(f.usuario_id,a.id);assert.equal(f.sucursal_id,a.sucursal_id);assert.equal(f.fecha,fecha);assert.equal(f.monto,'150000.50');assert.deepEqual(f.archivo,archivo);
  const path=BASE+'/transferencias/archivo/'+id;
  assert.equal((await fetch(path)).status,401);
  assert.equal((await fetch(path,{headers:{cookie:b.cookie}})).status,404);
  const descarga=await fetch(path,{headers:{cookie:central.cookie}});assert.equal(descarga.status,200);assert.deepEqual(Buffer.from(await descarga.arrayBuffer()),archivo);
  const panel=await fetch(BASE+'/central/transferencias?fecha='+fecha,{headers:{cookie:central.cookie}});assert.equal(panel.status,200);assert.match(await panel.text(),/Cajero 1-1/);
  for(let i=0;i<100&&!recibidos.length;i++)await new Promise(r=>setTimeout(r,100));
  assert.equal(recibidos.length,1,'un solo aviso pese a duplicados');
  const aviso=JSON.parse(ece.decrypt(recibidos[0],{version:'aes128gcm',privateKey:ecdh,authSecret:auth.toString('base64url')}).toString());
  assert.match(aviso.titulo,/Cajero 1-1/);assert.match(aviso.cuerpo,/Sucursal 1/);
  const manifiesto=await (await fetch(BASE+'/manifest.webmanifest')).json();assert.equal(manifiesto.share_target.action,'/transferencias/compartir');
  console.log('Transferencias: sesión, atribución, duplicados globales, archivo privado, panel, manifiesto y aviso push OK');
} finally {servidor.close();await db.end();}
