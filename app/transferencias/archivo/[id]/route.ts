import { getSesion } from '@/lib/auth';
import { q } from '@/lib/db';
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}) {
  const u=await getSesion();
  if (!u) return new Response('Ingresá de nuevo',{status:401});
  const id=Number((await params).id);
  if (!Number.isSafeInteger(id)||id<1||id>2147483647) return new Response('No encontrado',{status:404});
  const [a]=await q<{mime:string;archivo:Buffer}>('select mime,archivo from transferencias where id=$1 and ($2::boolean or usuario_id=$3)',[id,u.rol==='central',u.id]);
  if(!a)return new Response('No encontrado',{status:404});
  const ext=({'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'} as Record<string,string>)[a.mime];
  return new Response(new Uint8Array(a.archivo),{headers:{'Content-Type':a.mime,'Content-Disposition':'attachment; filename="comprobante-'+id+'.'+ext+'"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
}
