/** Indonesian display formats (docs/foundation/07 §5). Input is the API's decimal string. */
export function formatRupiah(value: string): string {
  const [int = '0', frac] = value.replace('-', '').split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cents = frac && Number(frac) !== 0 ? `,${frac.padEnd(2, '0').slice(0, 2)}` : '';
  return `${value.startsWith('-') ? '-' : ''}Rp ${grouped}${cents}`;
}

const dateFmt = new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' });
export function formatDate(iso: string): string {
  return dateFmt.format(new Date(iso));
}
