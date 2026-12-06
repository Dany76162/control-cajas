import { redirect } from 'next/navigation';
import { getSesion } from '@/lib/auth';

export default async function Inicio() {
  const u = await getSesion();
  redirect(!u ? '/login' : u.rol === 'central' ? '/central' : '/caja');
}
