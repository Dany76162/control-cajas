// Respaldo si el navegador no tiene aún el service worker activo.
export async function POST(req: Request) {
  const url = new URL('/transferencias?error=compartir', req.url);
  return new Response(null,{ status:303, headers:{ Location:url.pathname+url.search } });
}
