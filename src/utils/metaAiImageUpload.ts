export interface UploadedMetaAiImage {
  dataUrl: string;
  base64: string;
  mimeType: string;
  fileName: string;
}

export async function compressMetaAiImageFile(
  file: File,
  maxDimension = 1024
): Promise<UploadedMetaAiImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, WebP).');
  }

  return await new Promise<UploadedMetaAiImage>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        URL.revokeObjectURL(objectUrl);
        let width = img.naturalWidth || img.width || 800;
        let height = img.naturalHeight || img.height || 600;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Could not process image.');
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        const base64 = dataUrl.split(',')[1] || '';
        if (!base64) {
          throw new Error('Failed to encode image.');
        }
        resolve({
          dataUrl,
          base64,
          mimeType: 'image/jpeg',
          fileName: file.name || 'photo.jpg',
        });
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read this image file.'));
    };
    img.src = objectUrl;
  });
}
