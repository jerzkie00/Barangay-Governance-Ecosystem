import { createWorker } from 'tesseract.js';
import { extractResidentIdNumber } from './resident-id-number.js';

let workerPromise;

function percentile(histogram, pixelCount, value) {
  const target = Math.ceil(pixelCount * value);
  let cumulative = 0;
  for (let index = 0; index < histogram.length; index += 1) {
    cumulative += histogram[index];
    if (cumulative >= target) return index;
  }
  return histogram.length - 1;
}

function imageDataUrlToBlob(image) {
  const prefix = 'data:image/jpeg;base64,';
  if (typeof image !== 'string' || !image.startsWith(prefix)) {
    throw new Error('The ID image could not be prepared for number recognition.');
  }

  const encoded = atob(image.slice(prefix.length));
  const bytes = new Uint8Array(encoded.length);
  for (let index = 0; index < encoded.length; index += 1) {
    bytes[index] = encoded.charCodeAt(index);
  }
  return new Blob([bytes], { type: 'image/jpeg' });
}

async function getWorker() {
  if (!workerPromise) {
    workerPromise = createWorker('eng').catch(error => {
      workerPromise = null;
      throw error;
    });
  }
  return workerPromise;
}

async function enhanceImageForOcr(image) {
  const bitmap = await createImageBitmap(imageDataUrlToBlob(image));
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Could not prepare the ID image for number recognition.');
    context.drawImage(bitmap, 0, 0);

    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
    const pixelCount = canvas.width * canvas.height;
    const luminance = new Uint8Array(pixelCount);
    const histogram = new Uint32Array(256);
    for (let index = 0; index < pixelCount; index += 1) {
      const offset = index * 4;
      const value = Math.round(
        imageData.data[offset] * 0.299 +
        imageData.data[offset + 1] * 0.587 +
        imageData.data[offset + 2] * 0.114
      );
      luminance[index] = value;
      histogram[value] += 1;
    }

    const low = percentile(histogram, pixelCount, 0.005);
    const high = percentile(histogram, pixelCount, 0.995);
    if (high - low >= 16) {
      const range = high - low;
      for (let index = 0; index < pixelCount; index += 1) {
        luminance[index] = Math.max(
          0,
          Math.min(255, Math.round(((luminance[index] - low) * 255) / range))
        );
      }
    }

    for (let y = 0; y < canvas.height; y += 1) {
      for (let x = 0; x < canvas.width; x += 1) {
        const index = y * canvas.width + x;
        const center = luminance[index];
        const sharpened = x > 0 && x < canvas.width - 1 && y > 0 && y < canvas.height - 1
          ? center * 1.5 - (
            luminance[index - 1] +
            luminance[index + 1] +
            luminance[index - canvas.width] +
            luminance[index + canvas.width]
          ) * 0.125
          : center;
        const value = Math.max(0, Math.min(255, Math.round(sharpened)));
        const offset = index * 4;
        imageData.data[offset] = value;
        imageData.data[offset + 1] = value;
        imageData.data[offset + 2] = value;
        imageData.data[offset + 3] = 255;
      }
    }

    context.putImageData(imageData, 0, 0);
    return canvas;
  } finally {
    bitmap.close();
  }
}

export async function readResidentIdNumber(image, idType = '') {
  const worker = await getWorker();
  const { data } = await worker.recognize(image);
  const originalNumber = extractResidentIdNumber(data?.text || '', idType);
  if (originalNumber) return originalNumber;

  const enhancedImage = await enhanceImageForOcr(image);
  const { data: enhancedData } = await worker.recognize(enhancedImage);
  return extractResidentIdNumber(enhancedData?.text || '', idType);
}
