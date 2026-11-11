/**
 * Resize & center-crop a picked image in the browser before upload (profile photo 1:1, banner 4:1),
 * so the server only stores small JPEGs.
 */
export async function cropToDataUrl(file: File, width: number, height: number, quality = 0.85): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Pilih gambar JPG, PNG, atau WebP');
  if (file.size > 15 * 1024 * 1024) throw new Error('Gambar lebih dari 15 MB');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Gambar tidak bisa dibaca'));
      i.src = url;
    });
    const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
    const sw = width / scale;
    const sh = height / scale;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}
