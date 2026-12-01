// Foto de perfil: reduz para um quadrado pequeno (JPEG) e guarda como texto no Firestore.
// Assim não é preciso Firebase Storage (que exige plano pago).
export const MAX_PHOTO_CHARS = 45000;

async function loadSource(file) {
  if (window.createImageBitmap) {
    try {
      return await createImageBitmap(file);
    } catch {}
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}

export async function imageFileToAvatar(file, size = 192) {
  if (!file || !/^image\/(jpeg|png|webp|gif)$/.test(file.type)) throw new Error("Escolha uma imagem JPG, PNG ou WebP.");
  if (file.size > 10 * 1024 * 1024) throw new Error("A imagem é grande demais (máximo 10 MB).");
  let source;
  try {
    source = await loadSource(file);
  } catch {
    throw new Error("Não foi possível abrir essa imagem.");
  }
  const w = source.width || source.naturalWidth;
  const h = source.height || source.naturalHeight;
  const side = Math.min(w, h);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(source, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
  for (let quality = 0.82; quality >= 0.4; quality -= 0.1) {
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.length <= MAX_PHOTO_CHARS) return url;
  }
  throw new Error("Não foi possível reduzir essa imagem. Tente outra.");
}
